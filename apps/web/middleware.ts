import { NextResponse, type NextRequest } from "next/server";

/**
 * 站点准入（PT 惯例）：未登录只放行登录页与静态资源，其余一律 302 → /login?next=…。
 * 会话判断用 flux.session 标记 cookie。P1 收敛后真凭证是 HttpOnly flux_token
 * （根路径 /，登录 Set-Cookie 下发），JS 不可读；middleware 只做页面准入。
 */

const PUBLIC_PATHS = [
  "/login",
  "/register",
  "/forgot",
  "/reset",
  // 邮箱激活页必须匿名可达（P-108）：未激活的新用户本来就登不进（登录被
  // guard_login 拦），若准入闸门再把他弹去 /login，邮件里的链接就永远走不到
  // —— `/reset` 在表里而 `/email-verify` 漏了，等于激活链最后一步是死的。
  "/email-verify",
  // 申请制入站（0227）：本页的定位就是「匿名提交举证」，此前漏在表外，
  // 未登录访客点「申请邀请码」会被弹回登录页——申请通道等于死链。
  "/apply",
  "/offline",
  "/appeals",
  "/ban-log",
  // 自助解封（2026-12-22 IA 路由普查）：目标用户是被封账号——本来就没有
  // 有效 token，若准入闸门把他弹去 /login，封禁邮件里给的这条自救链接就
  // 永远走不到（与上方 /email-verify P-108 同一个坑）。解封接口 POST
  // /auth/self-unban 自带 require_auth，页面匿名可达不等于接口放开。
  "/self-unban",
  "/rules",
  "/faq",
  // 帮助中心（2026-12-22 IA 优化）：与 /faq、/rules 同为公开自助页，
  // 此前漏在表外——匿名访客点帮助入口被弹回登录页，而它底下的 FAQ/站规
  // 却匿名可达（help-docs 接口本身也匿名 200）
  "/help",
  "/setup", // 安装向导（U3 §8.3）：冷启动期管理员未登录也要能进入
  // 维护页（0462）：maintenance_mode=yes 时 (main) 布局把非 staff 302 到
  // 这里，它自己必须匿名可达，否则死循环重定向
  "/maintenance",
];

function isAnonymousOk(pathname: string): boolean {
  return (
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/icons/") ||
    // 自托管字体（public/fonts/*.woff2）必须匿名可达：被 307 成登录页 HTML 时
    // 浏览器只报「字体解码失败」，字库静默回退成系统字体，界面看不出破口
    pathname.startsWith("/fonts/") ||
    // 内置品牌资产（站标/字标/OG 卡）：登录页品牌区与爬虫 OG 抓取都要匿名可达，
    // 否则站标图被 307 成登录页 HTML、分享卡抓取落空
    pathname.startsWith("/brand/") ||
    // 内置背景图（0445/0447 的三张默认样图）：站长自托管在站内时，看的人正是
    // **未登录**访客（登录页背景），被 307 成登录页 HTML 后浏览器只会静默丢图
    pathname.startsWith("/backgrounds/") ||
    // 勋章图（public/medals/*）：勋章墙/勋章殿堂在未登录页也会渲染，
    // 被 307 成登录页 HTML 时浏览器只报「图片加载失败」，勋章位整片空白
    pathname.startsWith("/medals/") ||
    // 动态头像（public/avatars/*）：用户主页、评论区在未登录态也渲染头像，
    // 被 307 成登录页 HTML 时 img 静默失败、只剩首字母。目录内只有内置
    // 资产（用户上传头像走对象存储），不涉及越权读取。
    pathname.startsWith("/avatars/") ||
    // 山海经主题 CSS（2026-11-11 瘦身批从 globals.css 拆出、按需注入的
    // public/theme-css/*.css）：与 /fonts/ 同一类坑——被 307 成登录页 HTML
    // 时浏览器只报「样式表解码失败」，选山海经主题的用户整站无样式。
    pathname.startsWith("/theme-css/") ||
    pathname.startsWith("/p/") ||
    // 内嵌小游戏静态资源（public/arcade/*）：与 /fonts/ 同一类坑——HTML/CSS/JS
    // 被 307 成登录页时，挂载器只能拿到登录页 HTML，脚本静默加载失败。
    // 目录内只有游戏本体资源，不含用户数据，匿名可达安全。
    pathname.startsWith("/arcade/") ||
    [
      "/favicon.ico",
      "/manifest.webmanifest",
      "/sw.js",
      // 爬虫必读的机器文件必须匿名可达：否则准入闸门会把它们 307 到 /login，
      // 「允许收录」开关与 robots/sitemap 全成了摆设（0201 复验时抓到）
      "/robots.txt",
      "/sitemap.xml",
      // 健康检查（0224 G30）：LB/compose 探针无会话，被 307 到 /login 等于
      // 判活永远拿不到 200
      "/health",
    ].includes(pathname)
  );
}

/**
 * 维护开关（0462 补漏）：middleware 跑在页面准入最前面，未登录访客
 * 此前一律 307 /login，而 /login 用纯净布局、不挂 (main) 的维护门，
 * 于是「开了维护模式仍看到登录页」。开关从公开端点 site-profile 读
 * （该端点在 API 维护闸白名单里），30s TTL + fail-open：读挂按未维护
 * 放行，避免 API 抖动把访客误关进维护页。
 */
let maintCached: { on: boolean; until: number } | null = null;

async function siteMaintaining(req: NextRequest): Promise<boolean> {
  const now = Date.now();
  if (maintCached && now < maintCached.until) return maintCached.on;
  let on = false;
  try {
    // 优先直连容器网（compose 给 web 注入 API_SERVER_URL）；缺失时
    // 回落同源 /api（经 rewrites 转发），本地开发同样可用。
    const base = process.env.API_SERVER_URL?.replace(/\/$/, "");
    const url = base
      ? `${base}/api/v1/site-profile`
      : new URL("/api/v1/site-profile", req.url).toString();
    const res = await fetch(url, {
      signal: AbortSignal.timeout(1500),
      cache: "no-store",
    });
    const body = (await res.json()) as {
      data?: { maintenance?: { on?: boolean } };
    };
    on = Boolean(body?.data?.maintenance?.on);
  } catch {
    on = false;
  }
  maintCached = { on, until: now + 30_000 };
  return on;
}

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = Boolean(req.cookies.get("flux.session")?.value);

  // API 经 rewrites 转发，不属页面路由 —— 鉴权由 API 侧 Bearer 校验，middleware 不拦
  if (pathname.startsWith("/api/")) {
    return NextResponse.next();
  }

  const publicPage =
    isAnonymousOk(pathname) || PUBLIC_PATHS.includes(pathname);
  if (hasSession || publicPage) {
    // 已登录访问登录页 → 回资源库，避免原地打转
    if (hasSession && pathname === "/login") {
      return NextResponse.redirect(new URL("/torrents", req.url));
    }
    return NextResponse.next();
  }

  // 维护中：匿名访客落维护页，而不是登录页。/login 仍在 PUBLIC_PATHS
  // 里，staff 从维护页的「登录」入口进去照常登录（文档口径）。
  if (await siteMaintaining(req)) {
    return NextResponse.redirect(new URL("/maintenance", req.url));
  }

  const login = new URL("/login", req.url);
  const next = `${pathname}${search}`;
  if (next && next !== "/") login.searchParams.set("next", next);
  return NextResponse.redirect(login);
}

export const config = {
  // 性能（2026-11-26 加速批）：matcher 负向前缀收窄 + 静态扩展名豁免。
  // 此前只排除 _next/static|_next/image，每个字体分片（public/fonts 下
  // 197 个 woff2）、牌面/勋章/主题 CSS 请求都要进 Edge runtime 解析
  // cookie、走 isAnonymousOk 白名单。这些前缀在 isAnonymousOk 里本就
  // 匿名放行（行为=next()），从 matcher 直接排除是等价且零开销的。
  // /games 特例：既是页面路由又是牌图目录（public/games），不能按前缀
  // 排除（会把玩法页摘出准入闸）；靠下面的静态扩展名正则豁免 —— 页面
  // 路由无扩展名照走闸门，/games/ddz/*.webp 这类静态件被豁免。
  // robots/sitemap/sw.js/manifest/favicon 同理：本就匿名可达，带扩展名
  // 一并豁免，不再逐请求过闸。
  matcher: [
    `/((?!_next/static|_next/image|fonts/|medals/|\
avatars/|theme-css/|arcade/|brand/|backgrounds/|\
icons/|cat-icons/|i18n/|.*\\.(?:webp|png|jpg|jpeg|\
gif|svg|ico|woff2?|ttf|css|js|mjs|json|\
webmanifest|mp4|webm|mp3|txt|xml)$).*)`,
  ],
};
