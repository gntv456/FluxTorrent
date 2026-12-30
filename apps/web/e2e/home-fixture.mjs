/** 用法见 home-browser.mjs。独立本地 API；不连接数据库，也不读任何真实会话。 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const rust = await readFile(
  new URL("../../api/src/http/home_layout.rs", import.meta.url),
  "utf8",
);
const sections = [
  ...rust.matchAll(/key: "(\w+)",\s+span: (\d),\s+in_default: (true|false)/g),
].map(([, key, span, yes]) => ({
  key,
  span: Number(span),
  in_default: yes === "true",
}));
if (!sections.some((s) => s.key === "latest"))
  throw Error("home_sections missing");
const day = (n) =>
  new Date(Date.now() + 8 * 3600000 - n * 86400000)
    .toISOString()
    .slice(0, 10);
const categories = [
  { id: 2, name: "电影" },
  { id: 3, name: "纪录片" },
  { id: 4, name: "音乐" },
];
const series = Array.from({ length: 30 }, (_, i) => ({
  date: day(29 - i),
  ordinary: i % 5,
  official: i % 3,
  total: (i % 5) + (i % 3),
}));
const news = [
  "全站维护安排和做种提醒",
  "字幕发布细则更新",
  "新人答疑活动",
].map((title, i) => ({
  id: 30 - i,
  title,
  badge: "公告",
  date: day(i).slice(5),
  body: `<p>${title}：维护期间请保持客户端运行，恢复后会自动汇报。</p>`,
}));
const sessions = new Map();
function calendar(ym, state) {
  const [year, month] = ym.split("-").map(Number);
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length }, (_, i) => {
    const date = ym + "-" + String(i + 1).padStart(2, "0");
    const done =
      (state.checked && date === day(0)) ||
      [day(1), day(2), ...state.resubs].includes(date);
    return {
      date,
      day: i + 1,
      done,
      reward: done && !state.resubs.includes(date) ? 20 : 0,
    };
  });
}
createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const path = url.pathname.replace(/^\/api\/v1\//, "");
  const session =
    req.headers.authorization?.slice(7) ||
    req.headers.cookie?.match(/\bflux_token=([^;]+)/)?.[1] ||
    "default";
  const mode = session.split(".")[0];
  const state = sessions.get(session) ?? {
    checked: false,
    gets: [],
    writes: 0,
    resubs: [],
  };
  sessions.set(session, state);
  const send = (data, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        data,
        code: status === 200 ? 0 : 1002,
        message: "fixture",
      }),
    );
  };
  if (path === "fixture-state") return send(state);
  state.gets.push(path + url.search);
  const off = mode === "off";
  const torrents = mode === "empty" ? 0 : 721;
  const date = day(0).slice(0, 7);
  const layout = {
    hidden: ["site_data"],
    none: ["-"],
    narrow: ["cockpit", "news", "site_data", "resource_stats", "latest"],
    ordered: ["latest", "news", "cockpit", "attendance"],
  }[mode];
  const account = {
    id: 91,
    username: mode === "narrow" ? "LongUserName".repeat(5) : "潮汐",
    class_name: "User",
    class_id: ["moderator", "staff"].includes(mode) ? 99 : 1,
    uploaded: mode === "risk" ? 2 ** 30 : 2 ** 32,
    downloaded: 2 ** 33,
    spark_balance: 1234567 + (state.checked ? 20 : 0),
    seeding: 7,
    hr_unresolved: 2,
    twofa_restricted: mode === "restricted",
    unread: 0,
  };
  switch (path) {
    case "site-profile":
      return send({
        brand: "TIDE · HOME",
        site_type: "general",
        categories,
        currency_name: "贝壳",
        modules: {
          games: !off,
          attendance: !off,
          shoutbox: !off,
          showcase: !off,
        },
      });
    case "me":
    case "me/overview":
      return send(account);
    case "stats":
      return send({
        users: 3569,
        torrents,
        seed_size: 2 ** 40,
        dead: mode === "dead" ? 4 : 0,
      });
    case "me/perms":
      return send({ perms: mode === "moderator" ? ["fun.manage"] : [] });
    case "me/spark":
      return send({ balance: account.spark_balance });
    case "me/badges":
      return send({ unread: 0 });
    case "section-dict":
      return send({ kinds: [] });
    case "about":
      return send({ product: "FluxTorrent", version: "local" });
    case "shoutbox":
      if (["moderator", "staff"].includes(mode)) {
        return send([{
          id: 71, user_id: 3, username: "Alice", message: "正在保种",
          created_at: new Date().toISOString(),
        }]);
      }
      return send([]);
    case "shoutbox/bot":
      return send({ commands: [] });
    case "sticky-promos":
      return send([]);
    case "attendance":
      return send({
        recent: [day(1), day(2), ...state.resubs].map((d) => [d, 0, 0]),
        checked_today: state.checked,
      });
    case "attendance/calendar": {
      const ym = url.searchParams.get("ym") || date;
      return send({ ym, days: calendar(ym, state) });
    }
    case "attendance/resub": {
      let body = "";
      for await (const chunk of req) body += chunk;
      const { target_date: d } = JSON.parse(body);
      if (state.resubs.includes(d) || state.resubs.length >= 2) {
        return send(null, 400);
      }
      state.resubs.push(d);
      return send({ cards_left: 2 - state.resubs.length });
    }
    case "attendance/checkin":
      state.writes++;
      state.checked = true;
      return setTimeout(
        () =>
          mode === "duplicate"
            ? send(null, 400)
            : send({ reward: 20, streak: 3 }),
        120,
      );
    case "home":
      if (mode === "failure" && !state.recovered) return send(null, 503);
      return send({
        news: mode === "quiet" ? [] : news,
        lucky_draw_available: mode !== "quiet",
        home_sections: sections,
        ratio_watch_threshold: 0.5,
        home_layout: layout
          ? JSON.stringify(layout.map((key) => ({ key, span: 1 })))
          : "",
        attendance: off
          ? { off: true }
          : {
              month: date,
              total_days: (state.checked ? 9 : 8) + state.resubs.length,
              streak: state.checked ? 3 : 2,
              calendar: calendar(date, state),
              checked_today: state.checked,
              makeup_cards: 2 - state.resubs.length,
              first_reward: 100,
              today_reward: state.checked ? null : 20,
            },
        attendance_milestones: [{ day: 7, value: 50 }],
        resource_stats: {
          series,
          today: series.at(-1).total,
          avg7: series.slice(-8, -1).reduce((n, v) => n + v.total, 0) / 7,
          total30: series.reduce((n, v) => n + v.total, 0),
        },
        site_data: {
          users: 3569,
          torrents,
          peers: 2300,
          seeders: 2100,
          leechers: 200,
          warned: 0,
          banned: 0,
          unverified: 2,
          total_upload: 2 ** 50,
          total_download: 2 ** 46,
          total_size: 2 ** 40,
        },
        lucky_draw: [],
        friend_links: [],
      });
    case "torrents":
      if (mode === "latestfail" && !state.recovered) return send(null, 503);
      return send({
        items: ["empty", "dead", "hidden", "off"].includes(mode)
          ? []
          : Array.from({ length: 12 }, (_, i) => ({
              id: i + 1,
              name: `第 ${i + 1} 期 · 自然与山河 2160p UHD ` +
                (i ? "" : "WEB".repeat(24)),
              poster: mode === "covers" && i < 2 ? `/mock-${i}.svg` : null,
              rating: "8.7",
              seeders: i + 1,
              size: 2 ** 32,
            })),
        next_cursor: null,
        hidden_dead: mode === "dead" ? 4 : 0,
      });
    case "fixture-recover":
      state.recovered = true;
      return send({});
    default:
      return send([]);
  }
}).listen(18631, "127.0.0.1", () => console.log("Home fixture ready"));
