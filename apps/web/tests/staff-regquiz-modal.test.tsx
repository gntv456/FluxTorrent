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
import { LocaleProvider } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import { zhCN } from "@/i18n/zh-CN";

const t = zhCN.stafftools;
const row: QuizRow = {
  id: 7,
  category: "rules",
  question: "注册前必须知道哪条规则？",
  options: ["选项甲", "选项乙", "选项丙"],
  answer_index: 1,
  explanation: "规则说明",
  enabled: true,
};
const flash = vi.fn();
const calls: { url: string; method: string; body?: unknown }[] = [];
let failPost: string | null = null;
let importFail: string | null = null;

function jsonResp(status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body: unknown = init?.body
      ? JSON.parse(String(init.body))
      : undefined;
    calls.push({ url, method, body });
    if (method === "GET") {
      return jsonResp(200, {
        code: 0,
        data: {
          items: [row],
          total: 1,
          stats: { days: 7, attempts: 10, passed: 8, pass_rate: 0.8 },
        },
        message: "ok",
      });
    }
    if (url.includes("/reg-quiz/import")) {
      if (importFail) {
        return jsonResp(400, {
          code: 1002,
          data: null,
          message: importFail,
        });
      }
      return jsonResp(200, {
        code: 0,
        data: { added: 2, skipped: 1, invalid: 0 },
        message: "ok",
      });
    }
    if (failPost) {
      return jsonResp(400, { code: 1002, data: null, message: failPost });
    }
    return jsonResp(200, { code: 0, data: { ok: true }, message: "ok" });
  },
);

beforeEach(() => {
  calls.length = 0;
  failPost = null;
  importFail = null;
  flash.mockReset();
  fetchMock.mockClear();
  document.cookie = "flux_csrf=test; path=/";
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function wrap() {
  return render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <StaffRegQuizPanel flash={flash} />
    </LocaleProvider>,
  );
}

const listGets = () =>
  calls.filter(
    (c) =>
      c.method === "GET" && c.url.includes("/reg-quiz?limit=500"),
  ).length;

describe("注册答题题库：表单与批量导入收进弹窗", () => {
  it("默认只有列表和两个入口按钮，不渲染表单/导入", async () => {
    wrap();
    await screen.findByText(row.question);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(t.rqNote)).toBeNull();
    expect(screen.queryByText(t.rqImportLabel)).toBeNull();
    expect(screen.queryByLabelText(t.rqQuestion)).toBeNull();
    expect(
      screen.getByRole("button", { name: t.rqNew }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: t.rqImport }),
    ).toBeInTheDocument();
  });

  it("点新建开弹窗；取消/ESC 关闭后草稿清空", async () => {
    wrap();
    await screen.findByText(row.question);
    await userEvent.click(
      screen.getByRole("button", { name: t.rqNew }),
    );
    const dlg = await screen.findByRole("dialog", { name: t.rqNew });
    expect(dlg.querySelector(".cmgmt-form")).not.toBeNull();
    expect(dlg.querySelector(".brand-panel")).toBeNull();
    expect(within(dlg).getAllByText(t.rqNew)).toHaveLength(1);
    const q = within(dlg).getByLabelText(t.rqQuestion);
    await userEvent.type(q, "草稿题干");
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.rqCancel }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(
      screen.getByRole("button", { name: t.rqNew }),
    );
    const dlg2 = await screen.findByRole("dialog", {
      name: t.rqNew,
    });
    const q2 = within(dlg2).getByLabelText(t.rqQuestion);
    expect(q2).toHaveValue("");
    await userEvent.type(q2, "又一份草稿");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(
      screen.getByRole("button", { name: t.rqNew }),
    );
    const dlg3 = await screen.findByRole("dialog", {
      name: t.rqNew,
    });
    expect(within(dlg3).getByLabelText(t.rqQuestion)).toHaveValue("");
  });

  it("行内编辑回填原值，保存走 update 并关闭刷新", async () => {
    wrap();
    await screen.findByText(row.question);
    await userEvent.click(
      screen.getByRole("button", { name: t.rqEditBtn }),
    );
    const title = fmt(t.rqEditTitle, { id: row.id });
    const dlg = await screen.findByRole("dialog", { name: title });
    expect(within(dlg).getByLabelText(t.rqCategory))
      .toHaveValue(row.category);
    expect(within(dlg).getByLabelText(t.rqQuestion))
      .toHaveValue(row.question);
    expect(within(dlg).getByLabelText(t.rqOptions))
      .toHaveValue(row.options.join("\n"));
    expect(within(dlg).getByLabelText(t.rqAnswer)).toHaveValue("1");
    expect(within(dlg).getByLabelText(t.rqExplanation))
      .toHaveValue(row.explanation);
    expect(within(dlg).getByLabelText(t.rqEnabled)).toBeChecked();
    const before = listGets();
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.rqSave }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(flash).toHaveBeenCalledWith(t.rqSaved);
    const post = calls.find((c) =>
      c.url.includes("/api/v1/admin/reg-quiz/update"),
    );
    expect(post?.method).toBe("POST");
    expect(post?.body).toEqual({
      id: row.id,
      category: row.category,
      question: row.question,
      options: row.options,
      answer_index: row.answer_index,
      explanation: row.explanation,
      enabled: true,
    });
    await waitFor(() => expect(listGets()).toBeGreaterThan(before));
  });

  it("保存失败：错误提示在弹窗内可见且保留草稿", async () => {
    failPost = "题干重复";
    wrap();
    await screen.findByText(row.question);
    await userEvent.click(
      screen.getByRole("button", { name: t.rqNew }),
    );
    const dlg = await screen.findByRole("dialog", { name: t.rqNew });
    const q = within(dlg).getByLabelText(t.rqQuestion);
    const opts = within(dlg).getByLabelText(t.rqOptions);
    await userEvent.type(q, "新的题干内容");
    fireEvent.change(opts, { target: { value: "甲\n乙" } });
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.rqCreate }),
    );
    expect(await within(dlg).findByRole("alert"))
      .toHaveTextContent(failPost);
    expect(screen.getByRole("dialog", { name: t.rqNew })).toBe(dlg);
    expect(q).toHaveValue("新的题干内容");
    expect(flash).not.toHaveBeenCalled();
  });

  it("批量导入：非法 JSON 与接口失败均在弹窗内提示", async () => {
    wrap();
    await screen.findByText(row.question);
    await userEvent.click(
      screen.getByRole("button", { name: t.rqImport }),
    );
    const dlg = await screen.findByRole("dialog", { name: t.rqImport });
    expect(dlg.querySelector(".cmgmt-form")).not.toBeNull();
    expect(dlg.querySelector(".brand-panel")).toBeNull();
    expect(within(dlg).getAllByText(t.rqImport)).toHaveLength(1);
    const ta = within(dlg).getByLabelText(t.rqImportLabel);
    fireEvent.change(ta, { target: { value: "not json" } });
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.rqImportBtn }),
    );
    expect(await within(dlg).findByRole("alert"))
      .toHaveTextContent(t.rqBadJson);
    expect(calls.some((c) => c.url.includes("/import"))).toBe(false);
    importFail = "导入失败：条目格式错误";
    const payload = '[{"question":"新题","options":["A","B"]}]';
    fireEvent.change(ta, { target: { value: payload } });
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.rqImportBtn }),
    );
    await waitFor(() =>
      expect(within(dlg).getByRole("alert"))
        .toHaveTextContent("导入失败：条目格式错误"),
    );
    expect(ta).toHaveValue(payload);
    expect(flash).not.toHaveBeenCalled();
  });

  it("导入成功：关闭弹窗、刷新列表并 flash 计数；遮罩关闭重置草稿", async () => {
    wrap();
    await screen.findByText(row.question);
    await userEvent.click(
      screen.getByRole("button", { name: t.rqImport }),
    );
    let dlg = await screen.findByRole("dialog", { name: t.rqImport });
    const payload = '[{"question":"新题","options":["A","B"]}]';
    fireEvent.change(within(dlg).getByLabelText(t.rqImportLabel), {
      target: { value: payload },
    });
    fireEvent.click(screen.getByRole("presentation"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(
      screen.getByRole("button", { name: t.rqImport }),
    );
    dlg = await screen.findByRole("dialog", { name: t.rqImport });
    const ta = within(dlg).getByLabelText(t.rqImportLabel);
    expect(ta).toHaveValue("");
    fireEvent.change(ta, { target: { value: payload } });
    const before = listGets();
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.rqImportBtn }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const post = calls.find((c) =>
      c.url.includes("/api/v1/admin/reg-quiz/import"),
    );
    expect(post?.method).toBe("POST");
    expect(post?.body).toEqual({
      questions: [{ question: "新题", options: ["A", "B"] }],
    });
    expect(flash).toHaveBeenCalledWith(
      fmt(t.rqImported, { added: 2, skipped: 1, invalid: 0 }),
    );
    await waitFor(() => expect(listGets()).toBeGreaterThan(before));
  });
});
