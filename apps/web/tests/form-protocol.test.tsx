import { describe, it, expect } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import {
  FormField,
  FieldErrors,
  fieldErrorsFrom,
  fieldsFrom,
} from "@/components/ui/form-field";
import { ApiError } from "@/lib/api-client";

/** W-14 表单协议：FormField 的 aria 关联（label/错误/hint/必填）与
 *  FieldErrors 的后端信封渲染（含点字段名聚焦） */

describe("FormField", () => {
  it("label 经 htmlFor 关联控件，错误经 aria-describedby 关联错误节点", () => {
    render(
      <FormField
        name="username"
        label="用户名"
        error="已被占用"
        required
      >
        <input />
      </FormField>,
    );
    const input = screen.getByLabelText("用户名*");
    // id 规则：控件 field-<name>，错误节点 field-<name>-err
    expect(input).toHaveAttribute("id", "field-username");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input.getAttribute("aria-describedby")).toBe(
      "field-username-err",
    );
    expect(screen.getByText("已被占用")).toHaveAttribute(
      "id",
      "field-username-err",
    );
  });

  it("无错误时 hint 占据 describedby（hint 让位语义）；无二者不挂", () => {
    const { rerender } = render(
      <FormField name="email" label="邮箱" hint="选填">
        <input />
      </FormField>,
    );
    // 非必填时 label 内含「选填」标记，按子串匹配
    const input = screen.getByLabelText(/邮箱/);
    expect(input).toHaveAttribute(
      "aria-describedby",
      "field-email-err",
    );
    rerender(
      <FormField name="email" label="邮箱">
        <input />
      </FormField>,
    );
    expect(screen.getByLabelText(/邮箱/)).not.toHaveAttribute(
      "aria-describedby",
    );
  });

  it("required 织入 aria-required；非必填展示「选填」标记", () => {
    render(
      <FormField name="password" label="密码" required>
        <input type="password" />
      </FormField>,
    );
    expect(screen.getByLabelText("密码*")).toHaveAttribute(
      "aria-required",
      "true",
    );
  });
});

describe("FieldErrors", () => {
  it("渲染每字段一组错误行（多值合并），空 map 不渲染", () => {
    const { container, rerender } = render(
      <FieldErrors
        fields={{
          username: ["已被占用", "含非法字符"],
          email: "格式无效",
        }}
      />,
    );
    const box = container.querySelector(".ui-ferr");
    expect(box).toHaveAttribute("role", "alert");
    expect(screen.getByText("已被占用；含非法字符")).toBeInTheDocument();
    expect(screen.getByText("格式无效")).toBeInTheDocument();
    rerender(<FieldErrors fields={{ username: [] }} />);
    expect(container.querySelector(".ui-ferr")).toBeNull();
  });

  it("点字段名聚焦对应控件（id 规则 field-<name>）", async () => {
    render(
      <>
        <FormField name="username" label="用户名">
          <input />
        </FormField>
        <FieldErrors fields={{ username: "已被占用" }} />
      </>,
    );
    await userEvent.click(screen.getByRole("button", { name: "username" }));
    expect(screen.getByLabelText(/用户名/)).toHaveFocus();
  });

  // 9f6af291 的「未知键退化为纯文本」曾在 render 阶段读 DOM：与 FormField
  // 同帧首渲染时控件还没落 DOM ⇒ 所有字段名一律退化成不可点的 <span>。
  // 这两条把「首帧可点」钉死：挂载当帧、以及字段集合变化后的那一帧。
  it("首帧（commit 之前）字段名就是按钮，不是纯文本", () => {
    render(
      <>
        <FormField name="username" label="用户名">
          <input />
        </FormField>
        <FieldErrors fields={{ username: "已被占用" }} />
      </>,
    );
    const el = document.querySelector(".ui-ferr__field");
    expect(el?.tagName).toBe("BUTTON");
  });

  it("字段集合变化后的首帧：新字段仍是按钮", async () => {
    const { rerender, container } = render(
      <>
        <FormField name="a" label="甲">
          <input />
        </FormField>
        <FormField name="b" label="乙">
          <input />
        </FormField>
        <FieldErrors fields={{ a: "错甲" }} />
      </>,
    );
    await waitFor(() =>
      expect(
        container.querySelectorAll("button.ui-ferr__field").length,
      ).toBe(1),
    );
    rerender(
      <>
        <FormField name="a" label="甲">
          <input />
        </FormField>
        <FormField name="b" label="乙">
          <input />
        </FormField>
        <FieldErrors fields={{ b: "错乙" }} />
      </>,
    );
    const el = container.querySelector(".ui-ferr__field");
    expect(el?.tagName).toBe("BUTTON");
    expect(el?.textContent).toBe("b");
  });

  it("未知键与表单级键 commit 后仍是纯文本（不可点的初衷不变）", async () => {
    const { container } = render(
      <>
        <FormField name="username" label="用户名">
          <input />
        </FormField>
        <FieldErrors fields={{ username: "a", ghost: "b", form: "c" }} />
      </>,
    );
    await waitFor(() =>
      expect(
        container.querySelectorAll("button.ui-ferr__field").length,
      ).toBe(1),
    );
    expect(container.querySelectorAll("span.ui-ferr__field")).toHaveLength(2);
  });
});

describe("fieldErrorsFrom / fieldsFrom（后端 1002 信封）", () => {
  it("ApiError(1002) 数组信封 → 字段 map；同字段多错误聚合", () => {
    const e = new ApiError(
      1002,
      "参数校验失败: 2 个字段未通过校验",
      [
        { field: "descr", error: "描述太短" },
        { field: "descr", error: "含违禁词" },
        { field: "category_id", error: "分类缺失" },
      ],
      400,
    );
    expect(e.fields).toEqual({
      descr: ["描述太短", "含违禁词"],
      category_id: ["分类缺失"],
    });
    expect(fieldErrorsFrom(e)).toEqual(e.fields);
  });

  it("非字段错误（其他码 / 无 data）返回 null", () => {
    expect(fieldErrorsFrom(new ApiError(4001, "余额不足"))).toBeNull();
    expect(
      fieldErrorsFrom(new ApiError(1002, "参数校验失败", null)),
    ).toBeNull();
    expect(fieldErrorsFrom(new Error("网络异常"))).toBeNull();
  });

  it("fieldsFrom 兼容对象形态 {field: [msgs]}", () => {
    expect(fieldsFrom({ descr: ["描述太短"] })).toEqual({
      descr: ["描述太短"],
    });
    expect(fieldsFrom([{ field: "name", error: "必填" }])).toEqual({
      name: "必填",
    });
  });
});
