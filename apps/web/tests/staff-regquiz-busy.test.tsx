import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StaffRegQuizPanel } from "@/components/staff-tools-regquiz";
import type { QuizRow } from "@/components/staff-tools-regquiz-parts";
import { zhCN } from "@/i18n/zh-CN";

const t = zhCN.stafftools;
const flash = vi.fn();
const row: QuizRow = {
  id: 7,
  category: "rules",
  question: "注册前必须知道哪条规则？",
  options: ["选项甲", "选项乙", "选项丙"],
  answer_index: 1,
  explanation: "规则说明",
  enabled: true,
};
let pendingPost: Promise<Response> | null = null;

function jsonResp(status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
function ok(data: unknown) {
  return jsonResp(200, { code: 0, data, message: "ok" });
}
function fail(message: string) {
  return jsonResp(400, { code: 1002, data: null, message });
}

beforeEach(() => {
  pendingPost = null;
  flash.mockReset();
  document.cookie = "flux_csrf=test; path=/";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET") {
        return ok({
          items: [row],
          total: 1,
          stats: { days: 7, attempts: 10, passed: 8, pass_rate: 0.8 },
        });
      }
      if (pendingPost) return pendingPost;
      return ok({ ok: true });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function wrap() {
  return render(<StaffRegQuizPanel flash={flash} />);
}

describe("注册答题题库：在途请求期间弹窗不可关闭", () => {
  it("保存 pending：ESC/遮罩/取消不能关，入口禁用；成功后才关", async () => {
    wrap();
    await screen.findByText(row.question);
    await userEvent.click(
      screen.getByRole("button", { name: t.rqNew }),
    );
    const dlg = await screen.findByRole("dialog", { name: t.rqNew });
    const q = within(dlg).getByLabelText(t.rqQuestion);
    await userEvent.type(q, "新题干内容");
    fireEvent.change(within(dlg).getByLabelText(t.rqOptions), {
      target: { value: "甲\n乙" },
    });
    let release!: (r: Response) => void;
    pendingPost = new Promise<Response>((r) => { release = r; });
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.rqCreate }),
    );
    expect(
      within(dlg).getByRole("button", { name: t.rqCancel }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: t.rqNew })).toBeDisabled();
    expect(screen.getByRole("button", { name: t.rqImport }))
      .toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("presentation"));
    await waitFor(() => expect(screen.getByRole("dialog")).toBe(dlg));
    expect(q).toHaveValue("新题干内容");
    expect(within(dlg).getByLabelText(t.rqOptions)).toHaveValue("甲\n乙");
    release(ok({ ok: true }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(flash).toHaveBeenCalledWith(t.rqSaved);
    expect(screen.getByRole("button", { name: t.rqNew })).toBeEnabled();
  });

  it("导入 pending：ESC/遮罩/取消不能关，失败 alert 留在 dialog", async () => {
    wrap();
    await screen.findByText(row.question);
    await userEvent.click(
      screen.getByRole("button", { name: t.rqImport }),
    );
    const dlg = await screen.findByRole("dialog", { name: t.rqImport });
    const ta = within(dlg).getByLabelText(t.rqImportLabel);
    const payload =
      '[{"question":"新题","options":["A","B"]}]';
    fireEvent.change(ta, { target: { value: payload } });
    let release!: (r: Response) => void;
    pendingPost = new Promise<Response>((r) => { release = r; });
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.rqImportBtn }),
    );
    expect(
      within(dlg).getByRole("button", { name: t.rqCancel }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: t.rqNew })).toBeDisabled();
    expect(screen.getByRole("button", { name: t.rqImport }))
      .toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("presentation"));
    await waitFor(() => expect(screen.getByRole("dialog")).toBe(dlg));
    expect(ta).toHaveValue(payload);
    release(fail("导入失败：条目格式错误"));
    expect(await within(dlg).findByRole("alert"))
      .toHaveTextContent("导入失败：条目格式错误");
    expect(screen.getByRole("dialog", { name: t.rqImport })).toBe(dlg);
    expect(ta).toHaveValue(payload);
    expect(flash).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: t.rqImport }))
      .toBeEnabled();
  });
});
