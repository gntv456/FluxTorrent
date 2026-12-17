import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { TwoFactorSetup } from "@/components/twofa-setup";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

/**
 * P-496：签发 2FA 密钥前必须复核密码。
 *
 * 后端已把 setup 改成「密码必对才发密钥」，界面这一侧要同步两件事：
 * ① 生成按钮旁要有密码输入，且请求体带 password；
 * ② 密码错时**不能**再把状态翻成「已启用」——旧 catch 把任何错误都当成
 *    「已启用」的提示，接上新校验后输错密码就会看到「✅ 已启用」。
 */

const S = zhCN.usercp.security;
const T = zhCN.security2fa;
let setupBody: Record<string, unknown> | null = null;
let enableBody: Record<string, unknown> | null = null;

function res(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => "application/json" },
    json: async () => body,
  } as unknown as Response;
}

function stub(api: { setupFail?: boolean }) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/me/overview")) {
        return res({ code: 0, data: { totp_enabled: false }, request_id: "t" });
      }
      if (init?.method === "POST" && url.endsWith("/me/2fa/setup")) {
        setupBody = JSON.parse(String(init.body ?? "{}"));
        if (api.setupFail) {
          return res(
            {
              code: 1002,
              message: "参数校验失败: 启用 2FA 未执行：凭证无效",
              data: null,
              request_id: "t",
            },
            400,
          );
        }
        return res({
          code: 0,
          data: { secret: "JBSWY3DPEHPK3PXP", otpauth_uri: "otpauth://totp/x" },
          request_id: "t",
        });
      }
      if (init?.method === "POST" && url.endsWith("/me/2fa/enable")) {
        enableBody = JSON.parse(String(init.body ?? "{}"));
        return res({ code: 0, data: { enabled: true }, request_id: "t" });
      }
      return res({ code: 0, data: null, request_id: "t" });
    }),
  );
}

beforeEach(() => {
  setupBody = null;
  enableBody = null;
  document.cookie = "flux.session=1; path=/";
  document.cookie = "flux_csrf=abc123; path=/";
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function mount() {
  return render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <TwoFactorSetup />
    </LocaleProvider>,
  );
}

describe("2FA 自助签发（P-496）", () => {
  it("密码为空时按钮不可点；填密码后 setup 请求体带 password", async () => {
    stub({});
    mount();
    const btn = await screen.findByRole("button", { name: T.setup });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(
      screen.getByPlaceholderText(S.oldPassword),
      "s3cret-pass",
    );
    expect((btn as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(btn);
    await waitFor(() => expect(setupBody).not.toBeNull());
    expect(setupBody).toEqual({ password: "s3cret-pass" });
    expect(await screen.findByText(/JBSWY3DPEHPK3PXP/)).toBeTruthy();
  });

  it("密码被拒时不把状态翻成「已启用」，并显示后端那句中文", async () => {
    stub({ setupFail: true });
    mount();
    await screen.findByText(/未启用/);
    await userEvent.type(
      screen.getByPlaceholderText(S.oldPassword),
      "wrong-pass",
    );
    await userEvent.click(screen.getByRole("button", { name: T.setup }));
    expect(
      await screen.findByText("启用 2FA 未执行：凭证无效"),
    ).toBeTruthy();
    expect(screen.queryByText(new RegExp(T.statusOn))).toBeNull();
    expect(screen.getByText(/未启用/)).toBeTruthy();
  });

  it("确认启用仍按 6 位码提交整数", async () => {
    stub({});
    mount();
    await userEvent.type(
      screen.getByPlaceholderText(S.oldPassword),
      "s3cret-pass",
    );
    await userEvent.click(await screen.findByRole("button", { name: T.setup }));
    await screen.findByText(/JBSWY3DPEHPK3PXP/);
    await userEvent.type(screen.getByPlaceholderText(T.codeLabel), "012345");
    await userEvent.click(screen.getByRole("button", { name: T.enable }));
    await waitFor(() => expect(enableBody).not.toBeNull());
    expect(enableBody).toEqual({ code: 12345 });
  });
});

/**
 * 二维码：setup 返回的 otpauth_uri 要画成可扫的码，且排在手动密钥上方
 * （扫码是主路径，手输是备路径）。颜色固定黑白不跟主题——夜间反相后
 * 多数验证器读不出。
 */
describe("2FA 绑定二维码", () => {
  const URI =
    "otpauth://totp/FluxTorrent:donna?secret=JBSWY3DPEHPK3PXP" +
    "&issuer=FluxTorrent";

  function stubWithUri() {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/me/overview")) {
          return res({
            code: 0,
            data: { totp_enabled: false },
            request_id: "t",
          });
        }
        if (init?.method === "POST" && url.endsWith("/me/2fa/setup")) {
          return res({
            code: 0,
            data: { secret: "JBSWY3DPEHPK3PXP", otpauth_uri: URI },
            request_id: "t",
          });
        }
        return res({ code: 0, data: null, request_id: "t" });
      }),
    );
  }

  async function reachSetup() {
    stubWithUri();
    mount();
    await userEvent.type(
      screen.getByPlaceholderText(S.oldPassword),
      "s3cret-pass",
    );
    await userEvent.click(await screen.findByRole("button", { name: T.setup }));
    return screen.findByRole("img", { name: T.qrAlt });
  }

  it("setup 后渲染带无障碍名称的二维码与提示文案", async () => {
    const qr = await reachSetup();
    expect(qr.tagName.toLowerCase()).toBe("svg");
    // 'a' 之外的 otpauth URI 落在 v4：33 模块 + 两侧各 4 静区 = 41
    expect(qr.getAttribute("viewBox")).toBe("0 0 41 41");
    expect(screen.getByText(T.qrHint)).toBeTruthy();
  });

  it("二维码里确有深色模块（不是空图）", async () => {
    const qr = await reachSetup();
    const d = qr.querySelector("path")?.getAttribute("d") ?? "";
    expect(d.startsWith("M")).toBe(true);
    // v4 自动掩码 2：527 个深色模块，每个一条 M…h1v1h-1z 路径
    expect(d.match(/h1v1h-1z/g)).toHaveLength(527);
  });

  it("二维码排在手动密钥上方", async () => {
    const qr = await reachSetup();
    const secret = screen.getByText("JBSWY3DPEHPK3PXP");
    // compareDocumentPosition：后继节点含 FOLLOWING 位（4）
    expect(
      qr.compareDocumentPosition(secret) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText(T.secretLabel + "：")).toBeTruthy();
  });

  it("二维码启用前不出现", async () => {
    stubWithUri();
    mount();
    await screen.findByText(/未启用/);
    expect(screen.queryByRole("img", { name: T.qrAlt })).toBeNull();
  });
});
