import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import { zhCN } from "@/i18n/zh-CN";
import { LocaleProvider } from "@/i18n/client";
import { MessageCards } from "@/components/message-center-cards";
import {
  MessageTable,
  type MessageRow,
} from "@/components/message-center-table";

/**
 * 站内信（2026-12-23 站长反馈两条）：
 *   ① 「删除邮件也不能批量删除」——手机卡片视图此前**没有勾选框**，
 *      「⋯」面板里的批量删除只能靠「全选」一刀切，没法挑着删；
 *   ② 「邮件有没有阅读过看不出来」——未读/已读只差主题加粗 + 一个 emoji。
 * 这里钉死：手机卡片每条都有可点的勾选框并回传；未读与已读在卡片和
 * 桌面表格上都带不同的视觉类（未读 = 高亮底/左条）。
 */

const ROWS: MessageRow[] = [
  {
    id: 1,
    counterpart: "alice",
    subject: "第一条未读",
    body: "x",
    read_at: null,
    created_at: "2026-12-20T00:00:00Z",
    unread: true,
  },
  {
    id: 2,
    counterpart: "bob",
    subject: "第二条已读",
    body: "y",
    read_at: "2026-12-19T00:00:00Z",
    created_at: "2026-12-19T00:00:00Z",
    unread: false,
  },
];

function mountCards(selected: number[] = [], onToggle = vi.fn()) {
  render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <MessageCards
        box="inbox"
        rows={ROWS}
        selected={selected}
        onToggle={onToggle}
        openId={null}
        onOpen={vi.fn()}
        onReply={vi.fn()}
        onForward={vi.fn()}
      />
    </LocaleProvider>,
  );
  return onToggle;
}

const card = (subject: string) =>
  screen.getByText(subject).closest("li") as HTMLElement;

describe("手机卡片：每条都能勾选（批量删除的前提）", () => {
  it("每张卡片都有一个以主题为可达名的勾选框", () => {
    mountCards();
    expect(screen.getByRole("checkbox", { name: "第一条未读" })).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "第二条已读" }),
    ).toBeInTheDocument();
  });

  it("有状态的父级：勾上回传 true、再点一下回传 false（能勾也能取消）", () => {
    const onToggle = vi.fn();
    function Host() {
      const [selected, setSelected] = React.useState<number[]>([]);
      return (
        <LocaleProvider dict={zhCN} locale="zh-CN">
          <MessageCards
            box="inbox"
            rows={ROWS}
            selected={selected}
            onToggle={(id, on) => {
              onToggle(id, on);
              setSelected((s) =>
                on ? [...s, id] : s.filter((x) => x !== id),
              );
            }}
            openId={null}
            onOpen={vi.fn()}
            onReply={vi.fn()}
            onForward={vi.fn()}
          />
        </LocaleProvider>
      );
    }
    render(<Host />);
    const box = screen.getByRole("checkbox", { name: "第一条未读" });
    fireEvent.click(box);
    expect(onToggle).toHaveBeenLastCalledWith(1, true);
    expect((box as HTMLInputElement).checked).toBe(true);
    fireEvent.click(box);
    expect(onToggle).toHaveBeenLastCalledWith(1, false);
    expect((box as HTMLInputElement).checked).toBe(false);
  });

  it("父级选中的卡片带选中底色", () => {
    mountCards([2]);
    expect(card("第二条已读").className).toContain("bg-[var(--sky-soft)]");
    expect(card("第一条未读").className).not.toContain("bg-[var(--sky-soft)]");
  });
});

describe("已读 / 未读：一眼可辨", () => {
  it("手机卡片：未读 = 左侧橙条 + 加粗；已读 = 整卡淡化", () => {
    mountCards();
    const unread = card("第一条未读");
    const read = card("第二条已读");
    expect(unread.className).toContain("border-l-[var(--compat-orange)]");
    expect(read.className).not.toContain("border-l-[var(--compat-orange)]");
    expect(read.className).toContain("text-[var(--text-faint)]");
    expect(unread.className).not.toContain("text-[var(--text-faint)]");
    const title = screen.getByText("第一条未读");
    expect(title.className).toContain("font-bold");
  });

  it("桌面表格：未读行铺高亮底色，已读行不铺", () => {
    render(
      <LocaleProvider dict={zhCN} locale="zh-CN">
        <MessageTable
          box="inbox"
          rows={ROWS}
          selected={[]}
          onToggle={vi.fn()}
          openId={null}
          onOpen={vi.fn()}
          onReply={vi.fn()}
          onForward={vi.fn()}
        />
      </LocaleProvider>,
    );
    const tr = (subject: string) =>
      screen.getByText(subject).closest("tr") as HTMLElement;
    expect(tr("第一条未读").className).toContain("bg-[var(--sky-soft)]");
    expect(tr("第二条已读").className).not.toContain("bg-[var(--sky-soft)]");
    // 文字标签仍在（读屏/无色觉用户的第二通道）
    expect(screen.getByText(zhCN.messages.unreadTag)).toBeInTheDocument();
    expect(screen.getByText(zhCN.messages.readTag)).toBeInTheDocument();
  });

  it("发件箱里不标未读（发出去的没有「未读」概念）", () => {
    render(
      <LocaleProvider dict={zhCN} locale="zh-CN">
        <MessageCards
          box="sent"
          rows={ROWS}
          selected={[]}
          onToggle={vi.fn()}
          openId={null}
          onOpen={vi.fn()}
          onReply={vi.fn()}
          onForward={vi.fn()}
        />
      </LocaleProvider>,
    );
    expect(card("第一条未读").className).not.toContain(
      "border-l-[var(--compat-orange)]",
    );
  });
});
