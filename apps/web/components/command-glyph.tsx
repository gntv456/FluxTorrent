import type { SVGProps } from "react";

/**
 * ⌘ 命令面板图标（2026-12-25）：顶栏「快速导航」触发按钮专用。
 *
 * 为什么不进 icon-paths.tsx：那张表是存量超限件（676 行，只许瘦不许胖），
 * 行数与超宽两项基线都已贴顶，一个 170 字符的路径加不进去。做法与
 * mail-controls.tsx 的旗帜一致——在用处单独画；这里抽成件是因为面板
 * 触发钮要和旁边的内容搜索放大镜区分开，又只有一处消费。
 *
 * 几何：四个 2.5 半径的 270° 环 + 四条连杆一笔连成，描边外缘正好落在
 * 2px 安全区边界（bbox 2..22，光栅实测四环 1759/1759/1758/1761 墨量、
 * 四杆 700×4、中心镂空）。svg 属性与 icons.tsx 的 <Icon> 一致，线重相同。
 */
/** 绝对坐标写法（与光栅实测的那条逐字一致）。别「优化」成相对指令：2026-12-25
 *  试过一次改写，右上环缺了一块、右杆只剩 201/700 墨量，而 bbox 与镂空两项
 *  指标照样通过——坏路径会蒙混过关。四段 = 四个环，各带进入下一环的连杆。 */
const COMMAND_PATH =
  "M7.8 5.3 A2.5 2.5 0 1 0 5.3 7.8 L5.3 16.2 " +
  "A2.5 2.5 0 1 0 7.8 18.7 L16.2 18.7 " +
  "A2.5 2.5 0 1 0 18.7 16.2 L18.7 7.8 " +
  "A2.5 2.5 0 1 0 16.2 5.3 Z";

export function CommandGlyph({
  size = 18,
  className = "",
  ...rest
}: Omit<SVGProps<SVGSVGElement>, "name"> & { size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      <path d={COMMAND_PATH} />
    </svg>
  );
}
