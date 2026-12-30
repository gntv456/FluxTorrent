/** 「更多 ▾」分组构造（2026-12-21 IA 收口，从 nav-menu.ts 拆出守 300 行门禁）。
 *
 *  导航配置仍是单源：defaultNav() 负责一级项，本件负责「更多」下的 7 组；
 *  两组数据在同一处 NavConfigInput 上构建，桌面 MainMenu / <lg 抽屉 /
 *  ⌘K 面板 / 山海经图鉴侧栏消费的仍是 buildNav() 的同一份产物。
 *
 *  分组（按用户任务命名）：资源发现 / 字幕与保种 / 我的魔力 / 我的成长 /
 *  娱乐 / 我的事务 / 帮助与支持。条目按 module / dim 开关过滤，关闭的
 *  模块不得出现入口。文案全部走 dict.nav，本件零字面量。
 *  2026-12-22：资源发现补「合集与系列」、帮助与支持补「帮助中心」（38 条）。 */

import type { NavGroup, NavItem, NavConfigInput } from "./nav-menu";

type Input = Pick<
  NavConfigInput,
  "nav" | "tabbar" | "currency" | "modules" | "dims" | "uxOpt"
>;

/** 模块开关开时返回单条导航项，否则空数组 */
const g = (on: boolean, item: NavItem) => (on ? [item] : []);

export function defaultGroups({
  nav,
  tabbar,
  currency,
  modules,
  dims,
  uxOpt,
}: Input): NavGroup[] {
  const t = (tpl: string) => tpl.replace("{magic}", currency);
  const funHub = uxOpt?.funHub || nav.fun;
  const socialOn = modules("social");
  // 维度开关缺省全闭：调用方漏传 dims 时条目消失（宁可少一条，不可空页）
  const dimOn = (k: string) => dims?.(k) ?? false;
  return [
    {
      group: nav.discoverRes,
      items: [
        { href: "/top", label: nav.top },
        { href: "/torrents?official=1", label: nav.official },
        // 合集与系列（2026-12-22 IA 优化）：此前零导航入口（仅详情页可达）
        { href: "/collections", label: nav.collections },
        ...(modules("requests")
          ? [{ href: "/requests", label: nav.requests }]
          : []),
        ...(modules("offers") ? [{ href: "/offers", label: nav.offers }] : []),
        // 出品方聚合页（0330）：仅当站型挂了 network 维度（纪录片站）才出现
        ...(dimOn("network")
          ? [{ href: "/networks", label: nav.networks }]
          : []),
        // 艺人聚合页（0327）：同理，仅音乐站挂 artist 维度时出现
        ...(dimOn("artist")
          ? [{ href: "/artists", label: nav.artists }]
          : []),
        // 当季新番（0334 anime）：仅挂 air_season 维度的站型出现
        ...(dimOn("air_season")
          ? [{ href: "/seasonal", label: nav.seasonal }]
          : []),
        // 课本是资源类型（IA 收口自「字幕与保种」迁入）
        ...g(modules("textbooks"), {
          href: "/textbooks", label: nav.textbooks,
        }),
      ],
    },
    {
      group: nav.discoverSubs,
      items: [
        ...(modules("subtitles")
          ? [{ href: "/subtitles", label: nav.subtitles }]
          : []),
        // 字幕组聚合（0334 anime）：挂 subtitle_group 维度的站型出现
        ...(dimOn("subtitle_group")
          ? [{ href: "/subtitle-groups", label: nav.subtitleGroups }]
          : []),
        // 两个开关独立：没有保种区下拉时，拯救区仍应有入口。
        ...g(!modules("preserve") && modules("resurrections"), {
          href: "/resurrections", label: nav.rescueZone ?? nav.resurrections,
        }),
        ...(socialOn
          ? [
              { href: "/endangered", label: nav.endangered },
              { href: "/teams", label: nav.teams },
            ]
          : []),
      ],
    },
    {
      group: t(nav.sparkGroup),
      items: [
        ...(modules("shop") ? [{ href: "/shop", label: tabbar.shop }] : []),
        ...(modules("bank") ? [{ href: "/bank", label: nav.bank }] : []),
        ...g(modules("magic_pool"), {
          href: "/magic-pool", label: nav.magicPool,
        }),
        ...(modules("tasks") ? [{ href: "/tasks", label: nav.tasks }] : []),
        // 条目名与组名分开（此前同叫「{magic}经济」，抽屉/⌘K 两行同字）
        { href: "/my-spark", label: t(nav.mySpark) },
        // C5（0226）：魔力明细（触点 #11 积分透明化）
        { href: "/me/sparks", label: nav.sparkLedger },
      ],
    },
    {
      group: nav.growth,
      items: [
        // P2（0226）：等级要求公开页（触点 #2）
        { href: "/classes", label: nav.classes },
        ...(modules("exams") ? [{ href: "/me/exams", label: nav.exams }] : []),
        { href: "/me/achievements", label: nav.achievements },
        // 复活任务已随迁保种区下拉「拯救区」（2026-11-27），组里不再重复
        ...g(modules("medals"), { href: "/medal-wall", label: nav.medalWall }),
        ...g(modules("dressup"), { href: "/avatar-frames", label: nav.frames }),
        ...(modules("medals") ? [{ href: "/medals", label: nav.medals }] : []),
      ],
    },
    {
      group: funHub,
      items: [
        ...(modules("games") ? [{ href: "/games", label: nav.games }] : []),
        ...(modules("gacha") ? [{ href: "/gacha", label: nav.gacha }] : []),
        ...(modules("farm") ? [{ href: "/farm", label: nav.farm }] : []),
        ...(modules("gomoku")
          ? [{ href: "/gomoku", label: nav.gomoku }]
          : []),
        ...(modules("contests")
          ? [{ href: "/contests", label: nav.contests }]
          : []),
        ...(modules("friends")
          ? [{ href: "/friends", label: nav.friends }]
          : []),
      ],
    },
    {
      // IA 收口：原「更多」按任务拆成「我的事务」与「帮助与支持」两组
      group: nav.myStuff,
      items: [
        ...(modules("messages")
          ? [{ href: "/mail", label: nav.messages }]
          : []),
        // H&R 入口恒可见：hr_enforce 执法独立于 exams 模块，入口随 exams
        // 关闭会形成「执法在跑、记录不可见」断链（见 /me/hr 网关注释）
        { href: "/myhr", label: nav.myhr },
        // 做种契约（0498 前端收口）：后端 0424 起零 UI
        { href: "/contracts", label: nav.contracts },
        // 追更中心（0328）：我在追的剧集进度 + 更新日历（空态非假成熟）
        { href: "/me/subscriptions", label: nav.subsCenter },
        ...g(modules("invites"), { href: "/invites", label: nav.invites }),
        ...g(modules("jixiao"), { href: "/jixiao", label: nav.jixiao }),
      ],
    },
    {
      group: nav.help,
      items: [
        // 帮助中心（2026-12-22 IA 优化）：全局入口此前只挂在首页驾驶舱/
        // 模块关闭空态，FAQ/手册/API 文档反而在它之下
        { href: "/help", label: nav.helpCenter },
        { href: "/faq", label: nav.faq },
        // 客户端指南（0423 P0-1）：DHT 泄漏是新人被封头号路径，恒可见
        { href: "/clients", label: nav.clients },
        // Wiki（0359）：多页文档（BBCode + 版本史），module_wiki 开关控制显隐
        ...(modules("wiki") ? [{ href: "/wiki", label: nav.wiki }] : []),
        ...(modules("magic_pool")
          ? [{ href: "/donate", label: nav.donate }]
          : []),
      ],
    },
  ].filter((group) => group.items.length > 0);
}
