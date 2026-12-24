"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, setSessionCookie, hasSessionCookie } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import {
  formatBytes, formatRatio, avatarFrameStyle, FrameImageOverlay,
} from "@/lib/format";
import { UserTools } from "@/components/user-tools";
import { UserCheckin } from "@/components/attendance";
import { SparkChip } from "@/components/spark-chip";
import { useSparkSync } from "@/lib/spark-event";
import { useUserMenuMe } from "@/components/use-user-menu-me";
import { useMenuUnread } from "@/components/use-menu-unread";
import { MedalIcon } from "@/components/medal-icon";
import { isStaffClass } from "@/lib/domain/user-class";

/**
 * 头像弹窗（同类站布局口径，0147）：按钮弹宽下拉——摘要区（大头像+
 * 用户名+勋章+等级+{magic}+退出）/ 数据条 / 快捷链接 / 信箱工具行。
 * 未登录回落登录链接；点外部/ESC 收起。
 */
export function UserMenu({
  loginLabel,
  initialUsername,
}: {
  loginLabel: string;
  /** 服务端已拿到的用户名：首屏先渲染头像占位，避免 /me 到达前闪「登录」 */
  initialUsername?: string | null;
}) {
  const { dict, currency } = useI18n();
  // 头像图床不可达：true 回落首字母（avatar() 的 onError）；换号重置
  const [avatarFailed, setAvatarFailed] = useState(false);
  // 模块开关（G2-7）：快捷链接按模块过滤（medals/tasks/jixiao）
  const [mods, setMods] = useState<Record<string, boolean>>({});
  // 顶栏魔力 chip（0446 缺省翻转）：topbar_spark_chip 显式 yes 才显示
  const [chipOn, setChipOn] = useState(false);
  useEffect(() => {
    fetch("/api/v1/site-profile")
      .then((r) => r.json())
      .then(
        (b: {
          data?: {
            modules?: Record<string, boolean>;
            topbar_spark_chip?: boolean;
          };
        }) => {
          setMods(b?.data?.modules ?? {});
          setChipOn(b?.data?.topbar_spark_chip === true);
        },
      )
      .catch(() => setMods({}));
  }, []);  const mod = (k: string) => mods[k] !== false;
  const [spark, setSpark] = useState<number | null>(null);
  const [sparkText, setSparkText] = useState<string>("…");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const { me, meFailed } = useUserMenuMe(setSpark);
  const unread = useMenuUnread(me?.unread_messages);
  useEffect(() => setAvatarFailed(false), [me?.avatar_url]);
  useEffect(() => {
    if (spark !== null) setSparkText(Number(spark).toLocaleString());
  }, [spark]);
  // 签到回调刷新（chip 与弹窗摘要共用同一份 sparkText）
  const refreshSpark = () =>
    api
      .get<{ balance: number }>("/api/v1/me/spark")
      .then((b) => setSpark(b.balance))
      .catch(() => {});
  useSparkSync(refreshSpark);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node))
        setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function logout() {
    // 后端撤销失败也照常清理本地凭证
    await api.post("/api/v1/auth/logout", {}).catch(() => {});
    localStorage.removeItem("flux.user");
    // 三轮遗留：登出清 SW 页面缓存（含登录态 RSC 快照，防共用设备离线回看）
    navigator.serviceWorker?.controller?.postMessage("CLEAR_PAGES");
    setSessionCookie(false);
    location.href = "/login";
  }

  if (!me && meFailed && hasSessionCookie()) return null;
  if (!me) {
    /* P2：layout 已从 /me/overview 拿到用户名，首屏先画头像占位；
       /me 到达后替换成可交互按钮。避免已登录用户在 ~300ms 内看到「登录」。 */
    if (initialUsername)
      return (
        <div className="usermenu">
          <span
            className="usermenu__trigger"
            aria-label={initialUsername}
            aria-busy="true"
          >
            <span className="usermenu__avatar" aria-hidden>
              {initialUsername.slice(0, 1).toUpperCase()}
            </span>
          </span>
        </div>
      );
    return (
      <a href="/login" className="mainmenu-link usermenu-login">
        {loginLabel}
      </a>
    );
  }

  const ratio = formatRatio(me.uploaded, me.downloaded);
  const t = dict.my;
  const avatarStyle = me.avatar_frame_image
    ? undefined : avatarFrameStyle(me.avatar_frame_css);
  const avatar = (
    <>
      {me.avatar_url && !avatarFailed ? (
        // 图床不可达回落首字母，不留空白框（onError 置 avatarFailed）
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={me.avatar_url}
          alt=""
          className="h-full w-full rounded-full object-cover"
          onError={() => setAvatarFailed(true)}
        />
      ) : (
        me.username.slice(0, 1).toUpperCase()
      )}
      <FrameImageOverlay url={me.avatar_frame_image} />
    </>
  );
  return (
    <div className="usermenu" ref={rootRef}>
      {/* IA-2 ①（W-31）：头像旁魔力 chip 常显余额，点击进 /my-spark；
          开关 site_settings.topbar_spark_chip（默认开） */}
      {chipOn && <SparkChip balance={sparkText} />}
      <button
        type="button"
        className="usermenu__trigger"
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={me.username}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="usermenu__avatar relative" style={avatarStyle}>
          {avatar}
        </span>
        <span className="usermenu__caret" aria-hidden="true">
          ▾
        </span>
        {unread > 0 && (
          <span className="usermenu__dot num" aria-hidden="true">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="usermenu__drop">
          {/* ── 摘要区：大头像 + 用户名/勋章/等级 + {magic} + 退出 ── */}
          <div className="usermenu__summary">
            <a
              href={`/users/${me.id}`}
              aria-hidden
              tabIndex={-1}
              className="usermenu__avatar-lg relative"
              style={avatarStyle}
              title={me.username}
            >
              {avatar}
            </a>
            <div className="usermenu__summary-main">
              <div className="usermenu__name-row">
                <a href={`/users/${me.id}`} className="usermenu__name">
                  {me.username}
                </a>
                {(me.worn_medals ?? []).slice(0, 5).map((m) => (
                  <span key={m.name} className="medal-chip" title={m.name}>
                    <MedalIcon src={m.asset_ref} size={14} title={m.name} />
                  </span>
                ))}
                {me.class_name && (
                  <span className="sticker">{me.class_name}</span>
                )}
              </div>
              <div className="usermenu__subline">
                <a href="/my-spark" className="bonus-pill">
                  <span>{currency}：</span>
                  <b className="num">{sparkText}</b>
                </a>
                <UserCheckin />
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              className="usermenu__logout"
            >
              {t.logout}
            </button>
          </div>

          {/* ── 数据条：分享率 / 上传 / 下载 / 做种 / 下载中 ── */}
          {/* 数据条五卡同构 → 数组驱动（渲染口径单一源） */}
          <div className="usermenu__stats">
            {[
              { href: "/my", k: t.ratio, v: ratio },
              {
                href: "/my",
                k: t.uploaded,
                v: formatBytes(me.uploaded),
                cls: "seed-arrow",
              },
              {
                href: "/my",
                k: t.downloaded,
                v: formatBytes(me.downloaded),
                cls: "leech-arrow",
              },
              { href: "/my/torrentlist", k: t.seedingCount, v: me.seeding },
              { href: "/my/torrentlist", k: t.leechingLabel, v: me.leeching },
            ].map((s) => (
              <a key={s.k} href={s.href} className="userstat">
                <span>{s.k}</span>
                <strong className={`num ${s.cls ?? ""}`}>{s.v}</strong>
              </a>
            ))}
          </div>

          {/* ── 快捷链接行（一行收纳高频入口） ── */}
          <nav className="usermenu__links" aria-label={t.center}>
            <a href="/mail?v=notices">{dict.mail.title}</a>
            <a href="/my">{t.center}</a>
            <a href="/me/subscriptions?tab=bookmarks">{t.bookmarksCount}</a>
            <a href="/my/torrentlist">{dict.mytl.title}</a>
            {mod("medals") && <a href="/medals">{dict.nav.medals}</a>}
            {mod("tasks") && <a href="/tasks">{dict.nav.tasks}</a>}
            {mod("invites") && <a href="/invites">{dict.nav.invites}</a>}
            {mod("jixiao") && <a href="/jixiao">{dict.nav.jixiao}</a>}
            {isStaffClass(me.class_id) && (
              <Link
                href="/admin"
                className="usermenu__staff font-bold"
              >
                {dict.admin.panelTitle}
              </Link>
            )}
          </nav>
          {/* ── 信箱工具行（收件箱未读角标/发件箱/作弊者/举报/管理组/社交/RSS） ── */}
          <div className="usermenu__tools">
            <UserTools unread={unread} mods={mods} />
          </div>
        </div>
      )}
    </div>
  );
}
