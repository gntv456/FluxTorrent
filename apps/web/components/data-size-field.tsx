"use client";

import { useId, useState } from "react";

import {
  DATA_SIZE_UNITS,
  DEFAULT_DATA_SIZE_UNIT,
  parseDataSize,
  previewDataSize,
  type DataSizeUnit,
} from "@/components/data-size";
import { fmtBytes } from "@/components/admin-user-detail-shared";
import type { useI18n } from "@/i18n/client";

type Dict = ReturnType<typeof useI18n>["dict"];

/** 数字框：占满剩余宽度，且**允许收缩到 0**（min-w-0）——`<input>` 的固有
 *  宽度约 208px，放在 150px 的表格子里若不许收缩，就会压到右边的
 *  单位下拉和邻格上（2026-12-23 站长反馈「输入框重叠」，四种屏宽全中）。 */
const NUMBER_INPUT = "min-w-0 w-full flex-1 min-h-[40px] rounded-[var(--r-sm)] "
  + "border border-line px-2";
/** 单位下拉：固定窄宽，不参与收缩。 */
const UNIT_SELECT = "min-h-[40px] w-16 shrink-0 rounded-[var(--r-sm)] "
  + "border border-line px-1";

const UNIT_BYTES: Record<DataSizeUnit, number> = {
  MB: 1024 ** 2,
  GB: 1024 ** 3,
  TB: 1024 ** 4,
};

/** 字节 → 某单位下的显示文本（最多两位小数，去掉尾随 0）。 */
function toUnitText(bytes: number, unit: DataSizeUnit): string {
  return String(Number((bytes / UNIT_BYTES[unit]).toFixed(2)));
}

/** 数据量输入：数字框 + 单位下拉（MB / GB / TB）+ 实时换算预览。
 *
 *  对父级而言它就是一个「字节」字段：回写的都是字节数，所以后端的
 *  i64 字节契约与提交逻辑零改动。
 *
 *  两样东西都由本组件自持，不依赖父级回传：
 *  · 字节数是**事实**，单独存一份 state（初值取自 bytes prop）——换单位
 *    时从它反算文本。它绝不能从文本里重新解析出来：文本被截到两位
 *    小数，`0.05 TB` 解析回的字节 ≠ 原 50 GB，来回换几次单位数字就漂
 *    （实测 50 GB → MB → TB → GB 变成 51.2）。
 *  · 数字框文本只在「合法输入 / 换单位」时改写——输入过程中的中间态
 *    （`-`、空串、打错的字母）原样保留，否则负号根本打不进去。
 *  非法输入回写 NaN 让父级禁提交，绝不悄悄当 0。 */
export function DataSizeField({
  label,
  bytes,
  onChange,
  dict,
  invalidLabel,
  className,
}: {
  label: string;
  /** 初始字节数（父级 state） */
  bytes: number;
  onChange: (bytes: number) => void;
  dict: Dict;
  invalidLabel: string;
  /** 外层容器附加类（父级用来指定在栅格里占几格） */
  className?: string;
}) {
  const id = useId();
  const t = dict.dataSize;
  const [unit, setUnit] = useState<DataSizeUnit>(DEFAULT_DATA_SIZE_UNIT);
  const [text, setText] = useState(() =>
    Number.isNaN(bytes) ? "" : toUnitText(bytes, unit),
  );
  // 字节事实（合法输入的最新值）；null = 当前输入非法
  const [exact, setExact] = useState<number | null>(
    Number.isNaN(bytes) ? null : bytes,
  );
  // 父级把非法写回 NaN；重挂载时 text 为空也不能把它误判成合法的 0。
  const invalid = Number.isNaN(bytes) || exact === null
    || parseDataSize(text, unit) === null;

  function pick(next: DataSizeUnit) {
    setUnit(next);
    // 非法输入时别动用户正在打的内容；合法时从字节事实反算显示
    if (exact !== null) setText(toUnitText(exact, next));
  }

  return (
    <div className={`flex flex-col gap-1 text-xs ${className ?? ""}`}>
      <label htmlFor={id}>{label}</label>
      <div className="flex gap-1">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const v = parseDataSize(e.target.value, unit);
            setExact(v);
            onChange(v ?? NaN);
          }}
          aria-invalid={invalid || undefined}
          className={NUMBER_INPUT}
        />
        <select
          aria-label={t.unitLabel}
          value={unit}
          onChange={(e) => pick(e.target.value as DataSizeUnit)}
          className={UNIT_SELECT}
        >
          {DATA_SIZE_UNITS.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </div>
      <span className={invalid ? "text-warn" : "text-sub"} aria-live="polite">
        {invalid
          ? invalidLabel
          : `${t.equals} ${previewDataSize(exact ?? 0, fmtBytes)}`}
      </span>
    </div>
  );
}
