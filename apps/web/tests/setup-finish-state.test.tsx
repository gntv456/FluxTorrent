import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SetupStepFinish } from "@/app/setup/_parts/step-finish";
import { zhCN } from "@/i18n/zh-CN";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
const t = (key: string, fallback: string) =>
  (zhCN.setup as Record<string, string>)[key] ?? fallback;
const props = {
  t, btn: "", ack: true, setAck: vi.fn(), status: null, busy: false,
  result: "", firstInvite: null, onPrev: vi.fn(), onFinish: vi.fn(),
};
const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
afterEach(() => {
  if (original) Object.defineProperty(navigator, "clipboard", original);
  else Reflect.deleteProperty(navigator, "clipboard");
});

it("安装期间不能更改确认、回退或重复提交", () => {
  render(<SetupStepFinish {...props} busy />);
  for (const el of screen.getAllByRole("button")) {
    expect(el).toHaveProperty("disabled", true);
  }
  expect(screen.getByRole("checkbox")).toHaveProperty("disabled", true);
});

it("剪贴板被拒绝后提供手动复制提示，重试成功才提示已复制", async () => {
  const writeText = vi.fn()
    .mockRejectedValueOnce(new Error("blocked"))
    .mockResolvedValueOnce(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true, value: { writeText },
  });
  const msg = zhCN.setup;
  render(<SetupStepFinish {...props} result="ok" firstInvite="ABC" />);
  const btn = screen.getByRole("button", { name: msg.copy });
  fireEvent.click(btn);
  expect((await screen.findByRole("alert")).textContent).toBe(msg.copyFailed);
  expect(screen.queryByText(msg.copied)).toBeNull();
  expect(screen.getByText("ABC")).toBeTruthy();
  fireEvent.click(btn);
  await screen.findByText(msg.copied);
  expect(writeText).toHaveBeenCalledWith("ABC");
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each(["email_verify", "closed", "open"])(
  "安装清单准确呈现注册模式 %s", (mode) => {
    render(<SetupStepFinish {...props} status={{
      done: true, has_admin: true, packs: [],
      checklist: {
        announce_local: false, smtp_unset: false, registration_mode: mode,
      },
    }} />);
    const text = screen.getByText(mode).parentElement?.textContent;
    expect(text?.includes(zhCN.setup.chkRegOpen)).toBe(mode === "open");
  },
);
