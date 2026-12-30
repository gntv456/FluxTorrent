// 全站共享的 Tailwind 类串常量（行宽门禁友好 + 单点改样式）。
// 从 66 个组件中重复 >=3 次的 className 收编而来；新组件优先用这里的常量，
// 而不是复制粘贴长类串。命名规则：<用途>_<形态>。

/** 次要按钮：36px 胶囊描边（小号内边距 + 禁用态） */
export const BTN_SM_GHOST =
  "min-h-[36px] rounded-full border border-line px-3 disabled:opacity-40";

/** 次要按钮：36px 胶囊描边（粗体小字） */
export const BTN_SM_BOLD =
  "min-h-[36px] rounded-full border border-line px-4 text-xs font-bold";

/** 危险次要按钮：红字粗体小字胶囊 */
export const BTN_SM_DANGER =
  "min-h-[36px] rounded-full border border-line px-4 text-xs" +
  " font-bold text-danger disabled:opacity-50";

/** 主按钮：36px 天蓝实底胶囊。
 *  字色取 --text-on-accent（随表面位翻转，与下方 BTN_LG_SKY 同口径）：原写死
 *  text-white，.bg-sky 接表面位后，玄墨档是白字压薄荷底只有 2.7
 *  （2026-12-20 HIG 全路由实测）。 */
export const BTN_SM_SKY =
  "min-h-[36px] rounded-full bg-sky px-4 text-xs font-bold" +
  " text-[var(--text-on-accent)] disabled:opacity-50";

/** 主按钮：40px 天蓝大字胶囊（字色同 BTN_SM_SKY） */
export const BTN_MD_SKY =
  "min-h-[40px] rounded-full bg-sky px-5 text-sm font-bold" +
  " text-[var(--text-on-accent)] disabled:opacity-50";

/** 主按钮：44px 天蓝实底（整行提交位） */
export const BTN_LG_SKY =
  "min-h-[44px] rounded-full bg-sky font-bold text-[var(--text-on-accent)]" +
  " active:scale-[0.97] disabled:opacity-50";

/** 次级按钮：44px 胶囊描边，hover 转橙（邀请「魔力兑换」等并列主按钮的次选）。
 *  2026-10-16 从 invite-manager.tsx 的 199 字符 Tailwind 串抽成常量。 */
export const BTN_MD_GHOST_SKY =
  "min-h-[44px] rounded-full border border-[var(--compat-line)]" +
  " px-5 text-sm text-sky-deep hover:border-[var(--compat-orange)]" +
  " hover:text-[var(--sky-text)] disabled:opacity-50";

/** 迷你按钮：32px 胶囊描边 */
export const BTN_XS_GHOST =
  "min-h-[32px] rounded-full border border-line px-3 text-xs font-bold";

/** 主按钮：36px 主蓝**小圆角**（与 40px 输入框同排时的方角形态，非胶囊） */
export const BTN_SM_SQUARE =
  "min-h-[36px] rounded-[var(--r-sm)] bg-sky px-4 text-sm font-bold" +
  " text-[var(--text-on-accent)] disabled:opacity-50";

/** 输入框：40px 圆角小方块 */
export const INPUT_MD =
  "min-h-[40px] rounded-[var(--r-sm)] border border-line px-2";

/** 输入框：40px 定宽（w-32） */
export const INPUT_W32 =
  "min-h-[40px] w-32 rounded-[var(--r-sm)] border border-line px-2";

/** 输入框：40px 占满（flex-1） */
export const INPUT_GROW =
  "min-h-[40px] flex-1 rounded-[var(--r-sm)] border border-line px-2";

/** 输入框：40px 卡片底色 + 聚焦描边 */
export const INPUT_CARD =
  "min-h-[40px] rounded-[var(--r-sm)] border border-line" +
  " bg-[var(--surface-card)] px-2";

/** 输入框：40px 云底 + sky 聚焦 */
export const INPUT_CLOUD =
  "min-h-[40px] rounded-[var(--r-sm)] border border-line bg-cloud" +
  " px-3 text-sm outline-none focus:border-sky";

/** 输入框：44px 卡片底 + 聚焦环 */
export const INPUT_LG =
  "min-h-[44px] rounded-[var(--r-sm)] border border-line" +
  " bg-[var(--surface-card)] px-3 outline-none focus:ring-2 focus:ring-sky/40";

/** 面板：大圆角卡片（r-lg） */
export const PANEL_LG =
  "rounded-[var(--r-lg)] border border-line" +
  " bg-[var(--surface-card)] p-4 shadow-[var(--shadow-card)]";

/** 面板：中圆角卡片（r-md） */
export const PANEL_MD =
  "rounded-[var(--r-md)] border border-line" +
  " bg-[var(--surface-card)] p-4 shadow-[var(--shadow-card)]";

/** 面板：中圆角卡片（无阴影） */
export const PANEL_MD_FLAT =
  "rounded-[var(--r-md)] border border-line"
  + " bg-[var(--surface-card)] p-4";

/** 面板：大圆角 + 纵向布局（表单/信息块） */
export const PANEL_LG_COL =
  "flex flex-col gap-3 rounded-[var(--r-lg)] border border-line" +
  " bg-[var(--surface-card)] p-4 shadow-[var(--shadow-card)]";

/** 面板：居中提示卡（空态/说明） */
export const PANEL_CENTER =
  "rounded-[var(--r-md)] border border-line bg-[var(--surface-card)]" +
  " p-6 text-center text-sm text-sub";

/** 表格单元格：卡片底次级文字 */
export const CELL_CARD_SUB =
  "border border-line bg-[var(--surface-card)] text-sub";

/** 旧版包子皮肤输入框（兼容） */
export const INPUT_BRAND =
  "min-h-[32px] rounded-[var(--r-sm)] border border-[var(--compat-line)]" +
  " bg-[var(--compat-paper)] px-2 text-sm text-ink outline-none" +
  " focus:border-[var(--compat-orange)]";

/** 旧版包子皮肤面板（兼容） */
export const PANEL_BRAND =
  "rounded-[var(--r-md)] border border-[var(--compat-line-soft)]" +
  " bg-[var(--compat-paper)] p-4 shadow-[var(--shadow-card)]";

// ---- 术语后台（0386 自 staff-terms.tsx 抽出：那个文件被治理面板顶到
// 300 行门禁，样式常量按既有惯例集中到本文件而不是各写一份）----

export const TERMS_FLD =
  "min-h-[38px] w-full rounded-[var(--r-sm)] border border-line " +
  "bg-cloud px-2 text-sm outline-none focus:border-sky";

export const TERMS_BTN_PRIMARY =
  "rounded-full bg-sky px-4 py-1.5 text-sm font-bold " +
  "text-[var(--text-on-accent)] " +
  "disabled:opacity-50";

export const TERMS_BTN_GHOST =
  "rounded-full border border-line px-4 py-1.5 text-sm font-bold";

// ---- Wiki（0495 分组目录升级；语义色类按护栏口径集中在本文件）----

/** Wiki 目录检索框：44px 胶囊输入 */
export const WIKI_SEARCH_INPUT =
  "h-11 w-full rounded-full border border-line bg-cloud px-4 pr-10 " +
  "text-sm outline-none focus:border-sky";

/** Wiki 目录卡片行：hover 天蓝描边 + 浅天蓝底 */
export const WIKI_CARD_LINK =
  "flex h-full min-h-11 flex-col justify-between rounded-[var(--r-sm)] " +
  "border border-line bg-cloud px-3 py-2 transition-colors " +
  "hover:border-sky hover:bg-sky/5";

/** Wiki 左栏同组页面行 */
export const WIKI_SIDE_LINK =
  "block rounded-[var(--r-sm)] px-2 py-1.5 text-sm text-link " +
  "hover:bg-cloud hover:underline";

/** Wiki 右栏 TOC 行（h3 缩进由调用处 pl-3 控制） */
export const WIKI_TOC_LINK =
  "block rounded-[var(--r-sm)] px-2 py-1 text-xs text-sub " +
  "hover:bg-cloud hover:text-link";

/** 游戏域「结果未知/重试」胶囊按钮（scratch/fishing/jgg/capsule/bigsmall/
 *  gacha-draw/gacha-album 同款；44px 触达高） */
export const BTN_RETRY_PILL =
  "mt-1 min-h-11 rounded-full bg-sky px-3 font-bold " +
  "text-[var(--text-on-accent)]";

/** 游戏域结果未知提示面板（compat-orange 描边小字面板） */
export const PANEL_WARN_ORANGE =
  "rounded-[var(--r-sm)] border border-[var(--compat-orange)] "
  + "p-2 text-xs text-ink";

/** 渔场「完整玩法」小徽（pond 页与 fishing 主页同款浅蓝胶囊）。
 *  原先裸写两枚 hex（= sweet 域 sky 裸值）——design_cov 非豁免 hex
 *  超基线，改令牌派生：bg 用 --sky-soft、字用 --sky-deep，
 *  夜场皮肤下自动换血不炸眼。
 *  2026-12-20：字色改 --sky-text——--sky-deep 是调色板本体，夜场皮肤把它提亮成亮蓝
 *  当装饰色，压 --sky-soft 淡染底在 13 个淡彩夜档只有 2.15；--sky-text 是已对淡染底
 *  拟合的文字位（30 档 × --sky-soft 实测最差 5.63）。 */
export const CHIP_POND_BADGE =
  "rounded-full bg-[var(--sky-soft)] px-2 py-0.5 text-[0.625rem] "
  + "text-[var(--sky-text)]";

/** 游戏舞台下方「统计细条」：今日局数 / 票价 / 剩余次数等横排一行小字。
 *  布局优化（2026-11-23）把原先的三格统计卡（SwStatRow，63px）压成
 *  这一行（16px）——数值本身在余额条/侧栏已有，卡片占高不划算。
 *  scratch/wheel/mole/bigsmall/slot/fruit/fishing 同款。 */
export const STAGE_STAT_LINE =
  "flex w-full flex-wrap items-center justify-center gap-x-5 gap-y-1 "
  + "text-xs text-sub pro-stat-line";

/** 拯救区认领钮（claim 橙描边胶囊；色类真源在此，组件层零直写） */
export const RES_CLAIM_BTN =
  "min-h-11 rounded-full border " +
  "border-[var(--compat-orange-dark)] px-3 " +
  "text-xs font-bold text-[var(--compat-orange-dark)] " +
  "disabled:opacity-50";

/** 拯救区已认领文案（成功绿；同上） */
export const RES_CLAIMED_TXT = "text-xs font-bold text-mint";

/** 管理后台动作结果条（通过/拒绝/暂缓等操作后的回执；从 admin/page.tsx
 *  抽出——那个文件贴着 458 行门禁，常量按惯例集中到这里）。
 *  底色走 --sky-soft 令牌，不直写语义色类（design 门禁）。 */
export const ADMIN_MSG =
  "mb-3 rounded-[var(--r-md)] bg-[var(--sky-soft)] p-3 text-sm text-ink";
