import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

import { zhCN } from "@/i18n/zh-CN";
import { LocaleProvider } from "@/i18n/client";
import { PmList } from "@/components/staff-box-pm";
import type { PmThread, PmThreadMsg } from "@/components/staff-box-shared";
import { envelope } from "./staffbox-fixture";

/**
 * 管理组私信 IA v2.4（2026-12-23 站长看线上截图反馈两条）：
 *   ① 「查看了信件也没什么变化」——每行只有对方+主题+时间，已读没读一个样；
 *   ② 「有没有回复也不知道」——单条消息平铺，root 自己群发的广播和真人来信
 *      混排，回没回从数据到界面都看不出来。
 * 现在按会话聚合：待回复的排最前并带标记、未读有可见标记、我群发的折叠在下。
 */

const t = (over: Partial<PmThread>): PmThread => ({
  other_id: 0,
  other_name: "x",
  n: 1,
  unread: 0,
  last_id: 0,
  last_subject: "s",
  last_body: "b",
  last_at: "2026-12-20T00:00:00Z",
  last_from_me: false,
  needs_reply: false,
  i_started: false,
  ...over,
});

const THREADS: PmThread[] = [
  // 待回复 + 未读：对方来信，我没回
  t({
    other_id: 7, other_name: "alice", n: 2, unread: 1,
    needs_reply: true, last_subject: "A 的来信",
  }),
  // 我群发、对方没回过
  t({
    other_id: 2, other_name: "bob", last_from_me: true,
    i_started: true, last_subject: "发布权限下调",
  }),
  // 已回复、对方没再发
  t({
    other_id: 3, other_name: "carol", n: 4,
    last_from_me: true, last_subject: "Re: C 的事",
  }),
  // 待回复（回过但对方又追问）
  t({
    other_id: 4, other_name: "dave", n: 3, unread: 2,
    needs_reply: true, last_subject: "D 追问",
  }),
];

function mount(
  rows = THREADS,
  openId: number | null = null,
  msgs: PmThreadMsg[] | null = null,
) {
  const onToggle = vi.fn();
  const onReply = vi.fn();
  render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <PmList
        rows={rows}
        openId={openId}
        msgs={msgs}
        onToggleOpen={onToggle}
        onReply={onReply}
        emptyLabel={zhCN.staffbox.empty}
      />
    </LocaleProvider>,
  );
  return { onToggle, onReply };
}

const s = zhCN.staffbox;
const row = (name: string) =>
  screen.getByText(name).closest("li") as HTMLElement;

afterEach(() => vi.unstubAllGlobals());

describe("会话列表：一眼看出谁在等我、谁没读", () => {
  it("待回复的会话排在最前，且带「待回复」标记", () => {
    mount();
    const names = screen
      .getAllByRole("button", { expanded: false })
      .map((b) => b.textContent ?? "");
    const pos = (n: string) => names.findIndex((x) => x.includes(n));
    expect(pos("alice")).toBeLessThan(pos("carol"));
    expect(pos("dave")).toBeLessThan(pos("carol"));
    expect(screen.getAllByText(s.pmNeedsReply)).toHaveLength(2);
    expect(screen.getByText(/待回复（2）/)).toBeInTheDocument();
  });

  it("未读会话带未读数标记 + 加粗的对方名；已读的没有", () => {
    mount();
    expect(screen.getByText("1 条未读")).toBeInTheDocument();
    expect(screen.getByText("2 条未读")).toBeInTheDocument();
    expect(screen.queryByText("0 条未读")).not.toBeInTheDocument();
    expect(row("alice").className).toContain("border-l-[var(--compat-orange)]");
    expect(row("carol").className).not.toContain(
      "border-l-[var(--compat-orange)]",
    );
  });

  it("摘要标出最后一句话是谁说的（我 / 对方）", () => {
    mount();
    // 摘要 span 里是多个文本节点（who + 主题 + 摘要），testing-library 的
    // 文本匹配器只在叶子文本上调用，所以直接按 textContent 找
    const texts = Array.from(document.querySelectorAll("span")).map(
      (el) => el.textContent ?? "",
    );
    // 「我说的」用已渲染的 carol（Re: C 的事，last_from_me）验；bob 在折叠区不算
    expect(texts.some((x) => /^我: Re: C 的事/.test(x))).toBe(true);
    expect(texts.some((x) => /^alice: A 的来信/.test(x))).toBe(true);
  });

  it("我发出的群发默认折叠：只显示一行入口，不占列表", () => {
    mount();
    const toggle = screen.getByRole("button", { name: /我发出的（1）/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("bob")).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("bob")).toBeInTheDocument();
  });

  it("没有待回复时不渲染「待回复」区标题", () => {
    mount(THREADS.filter((x) => !x.needs_reply));
    expect(screen.queryByText(/待回复（/)).not.toBeInTheDocument();
  });

  it("空列表显示空态文案", () => {
    mount([]);
    expect(screen.getByText(s.empty)).toBeInTheDocument();
  });
});

describe("展开会话：看往来、回复给对方", () => {
  const MSGS: PmThreadMsg[] = [
    // ⚠ 对方 uid 用 7、我用 99：若两者相等，「回复给 receiver 还是给会话对方」
    //   的断言会自己比自己（负控不红）
    {
      id: 11, sender_id: 7, sender_name: "alice",
      receiver_id: 99, receiver_name: "root", subject: "A",
      body: "第一条", created_at: "2026-12-20T01:00:00Z",
      read_at: null, unread: true, from_me: false,
    },
    {
      id: 12, sender_id: 99, sender_name: "root",
      receiver_id: 7, receiver_name: "alice", subject: "Re: A",
      body: "我回的", created_at: "2026-12-20T02:00:00Z",
      read_at: null, unread: false, from_me: true,
    },
  ];

  it("展开后显示往来消息，我发的带标记", () => {
    mount(THREADS, 7, MSGS);
    expect(screen.getByText("第一条")).toBeInTheDocument();
    expect(screen.getByText("我回的")).toBeInTheDocument();
    expect(document.querySelector('[data-from-me="1"]')).toBeInTheDocument();
  });

  it("消息还在拉取时：展开区存在、里面是占位而不是空态文案", () => {
    mount(THREADS, 7, null);
    const box = document.querySelector('[data-pm-open="7"]') as HTMLElement;
    expect(box).toBeInTheDocument();
    expect(box.textContent?.trim()).toBe("…");
  });

  it("回复的接收人永远是会话对方——对着对方发来的那条点回复也不是发给自己", () => {
    // ⚠ 用「对方发来的」那条（id 11）验：此时 m.receiver_id = 99 = 我自己。
    //   若组件错用 receiver_id 当接收人，就会变成发给自己。
    //   （对着「我发的」那条验不出来：那条的 receiver_id 本来就是对方。）
    const { onReply } = mount(THREADS, 7, MSGS);
    const theirs = document.querySelector(
      '[data-from-me="0"] button',
    ) as HTMLElement;
    fireEvent.click(theirs);
    expect(onReply).toHaveBeenCalledWith(
      7,
      "alice",
      expect.objectContaining({ id: 11 }),
    );
  });
});

describe("hook：请求参数", () => {
  it("拉的是会话视图（?view=threads），不是老的平铺列表", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        return envelope([]);
      }),
    );
    const { useStaffPm } = await import("@/components/staff-box-pm-hook");
    const { renderHook } = await import("@testing-library/react");
    const { result } = renderHook(() => useStaffPm("net", "fail"), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <LocaleProvider dict={zhCN} locale="zh-CN">{children}</LocaleProvider>
      ),
    });
    result.current.load();
    await waitFor(() => expect(result.current.threads).toEqual([]));
    expect(
      calls.some((u) => u.includes("/messages/staff?view=threads")),
    ).toBe(true);
  });
});
