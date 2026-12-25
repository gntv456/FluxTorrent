import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

import { zhCN } from "@/i18n/zh-CN";
import { parseDataSize, previewDataSize } from "@/components/data-size";
import { DataSizeField } from "@/components/data-size-field";

/**
 * 带单位的数据量输入（2026-12-23 站长反馈：管理设置上传/下载量只能填
 * 字节，给 50 GB 得自己算 53687091200）。
 *
 * 钉死：① 换算口径（二进制 1024³，与 fmtBytes 同尺）；② 负数/小数/全角
 * /空白都认；③ 非法输入回 null 而不是 0；④ 输入过程的中间态（`1.`、`-`）
 * 不被反算覆盖——否则小数和负号打不进去；⑤ 换单位数值不跳变、字节不变。
 */

const GB = 1024 ** 3;

function mount(initial = 0) {
  const onChange = vi.fn();
  render(
    <DataSizeField
      label="上传量增量"
      bytes={initial}
      onChange={onChange}
      dict={zhCN}
      invalidLabel={zhCN.dataSize.invalid}
    />,
  );
  return onChange;
}
const box = () => screen.getByLabelText("上传量增量");

describe("parseDataSize：数字 + 单位 → 字节", () => {
  it("二进制口径：50 GB = 53687091200，1 TB = 1024 GB，1 MB = 1048576", () => {
    expect(parseDataSize("50", "GB")).toBe(53687091200);
    expect(parseDataSize("1", "TB")).toBe(1024 * GB);
    expect(parseDataSize("1", "MB")).toBe(1048576);
  });

  it("负数（减少）与小数都认；四舍五入到整数字节", () => {
    expect(parseDataSize("-1.5", "GB")).toBe(-1.5 * GB);
    expect(parseDataSize("0.1", "GB")).toBe(Math.round(0.1 * GB));
    expect(parseDataSize(".5", "MB")).toBe(524288);
  });

  it("全角数字/小数点/负号、首尾空白都认（中文输入法误触）", () => {
    expect(parseDataSize(" ５０ ", "GB")).toBe(50 * GB);
    expect(parseDataSize("１．５", "GB")).toBe(1.5 * GB);
    expect(parseDataSize("－２", "GB")).toBe(-2 * GB);
  });

  it("空串 = 0；非法输入 = null（绝不当 0 发出去）", () => {
    expect(parseDataSize("", "GB")).toBe(0);
    expect(parseDataSize("   ", "GB")).toBe(0);
    const bad = [
      "abc", "1.2.3", "1,5", "--1", "1e9", "Infinity", "NaN", "50GB",
    ];
    for (const b of bad) {
      expect(parseDataSize(b, "GB")).toBeNull();
    }
  });

  it("超出安全整数范围按非法处理（后端是 i64）", () => {
    expect(parseDataSize("99999999", "TB")).toBeNull();
  });
});

describe("previewDataSize", () => {
  const fmt = (n: number) =>
    n >= GB ? `${(n / GB).toFixed(2)} GB` : `${(n / 1024 ** 2).toFixed(2)} MB`;
  it("0 显示 0；不足 1 KB 显示字节；负数带负号", () => {
    expect(previewDataSize(0, fmt)).toBe("0");
    expect(previewDataSize(512, fmt)).toBe("512 B");
    expect(previewDataSize(50 * GB, fmt)).toBe("50.00 GB");
    expect(previewDataSize(-1.5 * GB, fmt)).toBe("-1.50 GB");
  });
});

describe("DataSizeField 组件", () => {
  it("默认单位 GB；输入 50 → 回写 53687091200 字节；预览 ≈ 50.00 GB", () => {
    const onChange = mount();
    fireEvent.change(box(), { target: { value: "50" } });
    expect(onChange).toHaveBeenLastCalledWith(53687091200);
    expect(screen.getByText(/≈\s*50\.00 GB/)).toBeInTheDocument();
  });

  it("中间态 `-` 不被吞：文本保留、字节回写 NaN、预览报非法", () => {
    const onChange = mount();
    fireEvent.change(box(), { target: { value: "-" } });
    expect((box() as HTMLInputElement).value).toBe("-");
    expect(onChange).toHaveBeenLastCalledWith(NaN);
    expect(screen.getByText(zhCN.dataSize.invalid)).toBeInTheDocument();
    expect(box()).toHaveAttribute("aria-invalid", "true");
  });

  it("中间态 `1.`：文本原样保留（不被反算成 1），字节按 1 GB 回写", () => {
    const onChange = mount();
    fireEvent.change(box(), { target: { value: "1." } });
    expect((box() as HTMLInputElement).value).toBe("1.");
    expect(onChange).toHaveBeenLastCalledWith(GB);
  });

  it("接着把 `1.5` 打完 → 合法，回写 1.5 GB", () => {
    const onChange = mount();
    const b = box();
    fireEvent.change(b, { target: { value: "1." } });
    fireEvent.change(b, { target: { value: "1.5" } });
    expect(onChange).toHaveBeenLastCalledWith(1.5 * GB);
    expect(screen.queryByText(zhCN.dataSize.invalid)).not.toBeInTheDocument();
  });

  it("换单位是纯显示换算：字节不变、不回写（50 GB → 51200 MB → 0.05 TB）", () => {
    const onChange = mount();
    fireEvent.change(box(), { target: { value: "50" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    const sel = screen.getByLabelText(zhCN.dataSize.unitLabel);
    fireEvent.change(sel, { target: { value: "MB" } });
    expect((box() as HTMLInputElement).value).toBe("51200");
    // 换单位不许悄悄改掉站长要给的量：回写次数仍是 1
    expect(onChange).toHaveBeenCalledTimes(1);
    fireEvent.change(sel, { target: { value: "TB" } });
    expect((box() as HTMLInputElement).value).toBe("0.05");
    expect(onChange).toHaveBeenCalledTimes(1);
    // 换回 GB，显示回到 50
    fireEvent.change(sel, { target: { value: "GB" } });
    expect((box() as HTMLInputElement).value).toBe("50");
  });

  it("非法输入时换单位：不清空用户正在输入的文本", () => {
    mount();
    fireEvent.change(box(), { target: { value: "abc" } });
    fireEvent.change(screen.getByLabelText(zhCN.dataSize.unitLabel), {
      target: { value: "MB" },
    });
    expect((box() as HTMLInputElement).value).toBe("abc");
  });

  it("初值 0：显示 0、预览 ≈ 0，下拉三项 MB/GB/TB", () => {
    mount(0);
    expect((box() as HTMLInputElement).value).toBe("0");
    expect(screen.getByText(/≈\s*0$/)).toBeInTheDocument();
    const opts = within(
      screen.getByLabelText(zhCN.dataSize.unitLabel),
    ).getAllByRole("option");
    expect(opts.map((o) => o.textContent)).toEqual(["MB", "GB", "TB"]);
  });
  it("非法值卸载重挂载后仍显示 error，不伪装成合法 0", () => {
    function Harness() {
      const [open, setOpen] = useState(true);
      const [bytes, setBytes] = useState(0);
      return (
        <>
          {open ? (
            <DataSizeField
              label="上传量增量"
              bytes={bytes}
              onChange={setBytes}
              dict={zhCN}
              invalidLabel={zhCN.dataSize.invalid}
            />
          ) : null}
          <button type="button" onClick={() => setOpen((v) => !v)}>
            切换面板
          </button>
        </>
      );
    }
    render(<Harness />);
    fireEvent.change(box(), { target: { value: "abc" } });
    expect(screen.getByText(zhCN.dataSize.invalid)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "切换面板" }));
    fireEvent.click(screen.getByRole("button", { name: "切换面板" }));
    expect(box()).toHaveAttribute("aria-invalid", "true");
    expect((box() as HTMLInputElement).value).toBe("");
    expect(screen.getByText(zhCN.dataSize.invalid)).toBeInTheDocument();
    fireEvent.change(box(), { target: { value: "1" } });
    expect(box()).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByText(zhCN.dataSize.invalid)).not.toBeInTheDocument();
  });
});
