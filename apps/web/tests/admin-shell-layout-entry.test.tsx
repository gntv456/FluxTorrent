import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

import { AdminShell, type PanelEntry } from "@/components/admin-shell";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

/** 导航以权限过滤后的条目为准。高等级也不能绕过个人撤权和模块开关。 */
function mount(
  classId: number | undefined,
  entries: PanelEntry[] = [],
  tool = "homelayout",
) {
  render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <AdminShell
        entries={entries}
        tool={tool}
        onTool={() => {}}
        badges={{}}
        role="administrator"
        classId={classId}
      >
        <div />
      </AdminShell>
    </LocaleProvider>,
  );
}

const navBtn = (name: string) =>
  screen.queryByRole("button", { name });

describe("管理工具只展示服务端授权的条目", () => {
  it.each([95, 98, 99])("%i 档不能重新补回被撤销的工具", classId => {
    mount(classId, [], "ops");
    expect(navBtn(zhCN.homeLayout.title)).toBeNull();
    expect(navBtn(zhCN.viewLayout.title)).toBeNull();
    expect(navBtn(zhCN.adminops.entry)).toBeNull();
    expect(screen.queryAllByRole("button", { expanded: true })).toHaveLength(0);
  });

  it("后端已返回条目时不重复补注（99 档只有一条）", () => {
    mount(99, [
      {
        section: "system",
        name: zhCN.homeLayout.title,
        url: "/admin?tool=homelayout",
        info: zhCN.homeLayout.hint,
        tab_key: "homelayout",
        min_class: 98,
      },
    ]);
    const btns = screen.getAllByRole("button", {
      name: zhCN.homeLayout.title,
    });
    expect(btns).toHaveLength(1);
  });

  it("组内条目全未登记子分类时不双份渲染（loose 回退不再叠 items）", () => {
    // 0421 旧形：section=content，而 content 子分类没登记 homelayout
    mount(99, [
      {
        section: "content",
        name: zhCN.homeLayout.title,
        url: "/admin?tool=homelayout",
        info: zhCN.homeLayout.hint,
        tab_key: "homelayout",
        min_class: 98,
      },
    ]);
    expect(
      screen.getAllByRole("button", { name: zhCN.homeLayout.title }),
    ).toHaveLength(1);
  });

  it("身份未加载（classId 缺省）不补注，避免闪现打不开的入口", () => {
    mount(undefined);
    expect(navBtn(zhCN.homeLayout.title)).toBeNull();
    expect(navBtn(zhCN.viewLayout.title)).toBeNull();
  });
});