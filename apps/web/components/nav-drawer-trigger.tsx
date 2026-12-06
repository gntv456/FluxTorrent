"use client";

/** 汉堡触发按钮（受控）：44px 触控目标。从 nav-drawer 拆出（300 门禁）。 */
export function NavDrawerTrigger({
  onClick,
  label,
  expanded,
}: {
  onClick: () => void;
  label: string;
  /** 抽屉开合态（2026-12-06 手机版审计）：此前缺 aria-expanded，读屏用户
   *  得不到「抽屉已打开」。有弹窗语义的触发钮须回填开合状态。 */
  expanded: boolean;
}) {
  return (
    <button
      type="button"
      className="navdrawer-trigger"
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      onClick={onClick}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      >
        <path d="M4 7h16M4 12h16M4 17h10" />
      </svg>
    </button>
  );
}
