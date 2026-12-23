import { describe, it, expect } from "vitest";
import { screen, waitFor, fireEvent, within } from "@testing-library/react";

import { zhCN } from "@/i18n/zh-CN";
import {
  stubApi,
  replaceSpy,
  mount,
  resetUrl,
  bodyOf,
} from "./staffbox-fixture";

/**
 * IA v2.3 合并页签：「咨询工作台」+「工单」→「用户来信」。
 *
 * 背景（主站 2026-12-22 实测）：两个页签是同一批 57 行的两张皮
 * （57=57，answered=1 ⇔ ticket_status∈{2,3} 100% 重合），一个只能答复、
 * 一个只能改状态/指派——staff 处理一封信要切两次页签。
 *
 * 这里钉死：
 *   ① 只有三个页签，没有「工单」页签；
 *   ② 子筛选三态：待答复 / 待确认 / 已关闭，各自请求正确的参数；
 *   ③ 表格一行同时具备答复框（待答复态）与「更新工单」（状态/优先级/
 *      指派）；
 *   ④ 行内更新提交走 /stafftickets/update，载荷只带填了的字段；
 *   ⑤ 旧链接 ?view=ticket 落用户来信、status 按语义映射；
 *   ⑥ 状态列与等待列渲染。
 * 负控（2026-12-23 实测）：待答复请求去掉 open=1 → ②红；已答复行也给
 * 答复框 → ②红；mapTicketStatus 恒回 open → ⑤红。
 */

const S = {
  NEW: "下载链接失效",
  PROG: "申请上传权限",
  WAIT_A: "账号换绑咨询",
  WAIT_B: "邀请码疑问",
  CLOSED: "旧工单已处理完",
};
const T = zhCN.staffbox;
const K = zhCN.ticket;
const tk = K;
const btn = (name: string | RegExp) => screen.getByRole("button", { name });
const deskCalls = (m: ReturnType<typeof stubApi>) =>
  m.mock.calls
    .map((c: unknown[]) => String(c[0]))
    .filter((u) => u.includes("/staffmessages?") && !u.includes("alerts=1"));
const rowOf = (subject: string) =>
  screen.getByText(subject).closest("tr") as HTMLElement;
/** 每行有两个「更新工单」钮（同一动作）：表格操作列（桌面）与
 *  details 展开区（窄屏）。jsdom 不跑媒体查询，两个都在；按 data-edit 分。 */
const updateBtns = () =>
  screen.getAllByRole("button", { name: K.updateBtn }).filter(
    (b) => b.getAttribute("data-edit") === "cell",
  );
const inlineUpdateBtns = () =>
  screen
    .getAllByRole("button", { name: K.updateBtn })
    .filter((b) => b.getAttribute("data-edit") === "inline");
const answerBoxes = () => screen.getAllByPlaceholderText(T.answerPh);
const lastUrl = (calls: string[]) => calls.at(-1) ?? "";

async function openDesk() {
  const m = stubApi();
  await mount();
  await screen.findByText(S.NEW);
  return m;
}

describe("用户来信（合并页签）", () => {
  it("只有三个页签：用户来信 / 系统告警 / 管理组私信——没有「工单」", async () => {
    await openDesk();
    for (const name of [T.deskTab, T.alertTab, T.pmTab]) {
      expect(btn(new RegExp(name))).toBeInTheDocument();
    }
    // 「工单」不再是页签（字典里的 ticket.tab 不再出现）
    const tabs = screen.getAllByRole("button").map((b) => b.textContent ?? "");
    expect(tabs.filter((x) => x.startsWith(K.tab))).toHaveLength(0);
  });

  it("缺省子筛选 = 待答复：请求带 open=1，只回新+处理中两行", async () => {
    const m = await openDesk();
    expect(deskCalls(m).at(-1)).toContain("open=1");
    expect(screen.getByText(S.PROG)).toBeInTheDocument();
    expect(screen.queryByText(S.WAIT_A)).not.toBeInTheDocument();
    expect(screen.queryByText(S.CLOSED)).not.toBeInTheDocument();
  });

  it("子筛选「待确认」：status=2 回两行；URL ?status=2；无答复框", async () => {
    const m = stubApi();
    const calls = replaceSpy();
    await mount();
    await screen.findByText(S.NEW);
    fireEvent.click(btn(K.stAnswered));
    await screen.findByText(S.WAIT_A);
    expect(deskCalls(m).at(-1)).toContain("status=2");
    expect(lastUrl(calls)).toBe("/staffbox?status=2");
    expect(screen.queryByText(S.NEW)).not.toBeInTheDocument();
    // 待确认态没有答复框（已答复，等用户确认）
    expect(screen.queryByPlaceholderText(T.answerPh)).not.toBeInTheDocument();
  });

  it("子筛选「已关闭」：status=3 回一行；URL ?status=3", async () => {
    const m = stubApi();
    const calls = replaceSpy();
    await mount();
    await screen.findByText(S.NEW);
    fireEvent.click(btn(K.stClosed));
    await screen.findByText(S.CLOSED);
    expect(deskCalls(m).at(-1)).toContain("status=3");
    expect(lastUrl(calls)).toBe("/staffbox?status=3");
  });

  it("待答复行有答复框；每行有桌面操作列 + 窄屏展开区两个「更新工单」", async () => {
    await openDesk();
    expect(answerBoxes()).toHaveLength(2);
    expect(updateBtns()).toHaveLength(2);
    expect(inlineUpdateBtns()).toHaveLength(2);
  });

  it("窄屏展开区的「更新工单」同样能打开行内表单", async () => {
    await openDesk();
    fireEvent.click(inlineUpdateBtns()[0]);
    const formRow = rowOf(S.NEW).nextElementSibling as HTMLElement;
    expect(formRow.querySelectorAll("select").length).toBe(2);
  });

  it("行内「更新工单」：表单紧贴该行，提交只带填了的字段", async () => {
    const m = await openDesk();
    fireEvent.click(updateBtns()[0]);
    const formRow = rowOf(S.NEW).nextElementSibling as HTMLElement;
    expect(formRow.querySelectorAll("select").length).toBe(2);
    // 只改状态 → 置为处理中
    const statusSel = formRow.querySelectorAll("select")[1];
    fireEvent.change(statusSel, { target: { value: "1" } });
    // 表单里的「更新工单」提交钮（行上的同名按钮是展开开关）
    fireEvent.click(
      within(formRow).getByRole("button", { name: K.updateBtn }),
    );
    await waitFor(() =>
      expect(
        m.mock.calls.some(
          (c: unknown[]) => String(c[0]).includes("/stafftickets/update"),
        ),
      ).toBe(true),
    );
    const call = m.mock.calls.find(
      (c: unknown[]) => String(c[0]).includes("/stafftickets/update"),
    ) as unknown[];
    // 指派框没动 → 不发 assign（后端把 assign:"" 当「清指派」，
    // 此前无条件发会把只改状态的那行的指派悄悄清掉）
    expect(bodyOf(call)).toEqual({ id: 11, ticket_status: 1 });
    // 成功后表单收起
    await waitFor(() =>
      expect(
        screen.queryByText(`#11 · ${K.updateBtn}`),
      ).not.toBeInTheDocument(),
    );
  });

  it("旧链接 ?view=ticket&status=2 落用户来信·待确认", async () => {
    const m = stubApi();
    resetUrl("/staffbox?view=ticket&status=2");
    await mount();
    await screen.findByText(S.WAIT_A);
    expect(deskCalls(m).at(-1)).toContain("status=2");
    expect(screen.getByText(S.WAIT_B)).toBeInTheDocument();
    expect(screen.queryByText(S.NEW)).not.toBeInTheDocument();
  });

  it("旧链接 ?view=ticket（无 status）落待答复", async () => {
    const m = stubApi();
    resetUrl("/staffbox?view=ticket");
    await mount();
    await screen.findByText(S.NEW);
    expect(deskCalls(m).at(-1)).toContain("open=1");
  });

  it("状态列与等待列渲染；状态词与用户侧「我的工单」一字不差", async () => {
    await openDesk();
    const th = (name: string) => screen.getByRole("columnheader", { name });
    expect(th(K.statusLabel)).toBeInTheDocument();
    expect(th(T.waiting)).toBeInTheDocument();
    expect(screen.getByText(K.stNew)).toBeInTheDocument();
    expect(screen.getByText(K.stProgress)).toBeInTheDocument();
    // 指派 / 优先级是两个独立维度、各占一格：处理中那行 = 指派 a + 优先级「高」
    expect(th(tk.assignedTo)).toBeInTheDocument();
    expect(th(tk.priority)).toBeInTheDocument();
    const prog = within(rowOf(S.PROG));
    expect(prog.getByText("a")).toBeInTheDocument();
    expect(prog.getByText(/高/)).toBeInTheDocument();
    // 新来信：未指派 + 优先级「紧急」（紧急及以上加粗警示）
    const fresh = within(rowOf(S.NEW));
    expect(fresh.getByText(tk.unassigned)).toBeInTheDocument();
    expect(fresh.getByText(/紧急/)).toBeInTheDocument();
    // 未指派的行显示「未指派」淡字
    expect(
      within(rowOf(S.NEW)).getByText(K.unassigned),
    ).toBeInTheDocument();
  });

  it("展开「更新工单」：指派框预填当前指派人；只改优先级不发 assign", async () => {
    const m = await openDesk();
    // 第二行（申请上传权限）在夹具里指派给 a
    fireEvent.click(updateBtns()[1]);
    const formRow = rowOf(S.PROG).nextElementSibling as HTMLElement;
    const form = within(formRow);
    expect(form.getByPlaceholderText(K.assignPh)).toHaveValue("a");
    fireEvent.change(formRow.querySelectorAll("select")[0], {
      target: { value: "0" },
    });
    fireEvent.click(form.getByRole("button", { name: K.updateBtn }));
    await waitFor(() =>
      expect(
        m.mock.calls.some(
          (c: unknown[]) => String(c[0]).includes("/stafftickets/update"),
        ),
      ).toBe(true),
    );
    const call = m.mock.calls.find(
      (c: unknown[]) => String(c[0]).includes("/stafftickets/update"),
    ) as unknown[];
    expect(bodyOf(call)).toEqual({ id: 12, priority: 0 });
  });

  it("展开「更新工单」：清空指派框再提交 = 主动取消指派（发 assign:\"\"）", async () => {
    const m = await openDesk();
    fireEvent.click(updateBtns()[1]);
    const formRow = rowOf(S.PROG).nextElementSibling as HTMLElement;
    fireEvent.change(within(formRow).getByPlaceholderText(K.assignPh), {
      target: { value: "" },
    });
    fireEvent.click(
      within(formRow).getByRole("button", { name: K.updateBtn }),
    );
    await waitFor(() =>
      expect(
        m.mock.calls.some(
          (c: unknown[]) => String(c[0]).includes("/stafftickets/update"),
        ),
      ).toBe(true),
    );
    const call = m.mock.calls.find(
      (c: unknown[]) => String(c[0]).includes("/stafftickets/update"),
    ) as unknown[];
    expect(bodyOf(call)).toEqual({ id: 12, assign: "" });
  });

  it("优先级 0 显示「低」而不是空态（合法档位）", async () => {
    stubApi();
    // 夹具里没有 priority=0 的待答复行：把 id 11 那行临时当 0 不方便，
    // 直接断言 status=2 面里的「账号换绑咨询」（priority 0）显示「低」
    resetUrl("/staffbox?status=2");
    await mount();
    await screen.findByText(S.WAIT_A);
    const cell = within(rowOf(S.WAIT_A)).getByText(K.priorityNames[0]);
    expect(cell).toBeInTheDocument();
  });

  it("答复提交走 /staffmessages/answer", async () => {
    const m = await openDesk();
    const newRow = within(rowOf(S.NEW));
    fireEvent.change(newRow.getByPlaceholderText(T.answerPh), {
      target: { value: "这是答复" },
    });
    fireEvent.click(newRow.getByRole("button", { name: T.sendBtn }));
    await waitFor(() =>
      expect(
        m.mock.calls.some(
          (c: unknown[]) => String(c[0]).includes("/staffmessages/answer"),
        ),
      ).toBe(true),
    );
  });
});
