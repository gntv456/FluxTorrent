/** 本地浏览器操作验证；写请求全部在浏览器中拦截。 */
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const base = new URL(process.env.E2E_BASE_URL);
if (!["localhost", "127.0.0.1"].includes(base.hostname)) {
  throw Error("local only");
}
const out = resolve("../../_shots/hig-account/flows");
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.E2E_CHANNEL ?? "msedge",
});
const checks = [];
const check = (name, pass) => checks.push({ name, pass: !!pass });
const modes = {
  invite: { mode: "invite_only", application_signup: "open" },
  open: {
    mode: "open", reg_window: { slots_left: 7, slots_total: 10 },
  },
  soon: {
    mode: "open",
    reg_window: {
      not_started: true, closed: true, open_at: "2030-01-02T09:00:00Z",
    },
  },
  email: { mode: "email_verify" },
};
async function scenario(name, path, run, width = 390, mode = "open") {
  const page = await browser.newPage({
    locale: "zh-CN", viewport: { width, height: 844 }, hasTouch: true,
    serviceWorkers: "block", reducedMotion: "reduce",
  });
  await page.context().addCookies([
    { name: "flux.locale", value: "zh-CN", url: base.origin },
  ]);
  page.setDefaultTimeout(8000);
  const calls = [];
  page.on("pageerror", () => check(name + " · 页面异常", false));
  await page.route("**/*", route => {
    const req = route.request();
    const url = new URL(req.url());
    const reply = (data, code = 0) => route.fulfill({
      status: code ? 400 : 200,
      json: { code, message: code ? "请检查验证码" : "OK", data },
    });
    if (url.pathname === "/api/v1/register-mode") return reply(modes[mode]);
    if (url.pathname === "/api/v1/auth/email/verify") {
      return reply({ verified: true, already: false });
    }
    if (req.method() === "GET" || req.method() === "HEAD") {
      return route.continue();
    }
    calls.push(url.pathname);
    if (url.pathname === "/api/v1/auth/login") {
      const code = req.postDataJSON().totp_code;
      check("登录 · 只发送可见的验证码", calls.length === 2 ?
        code === 12345 : code == null);
      return reply(null, code == null ? 2010 : 2011);
    }
    if (url.pathname === "/api/v1/auth/email/resend") return reply({});
    check(name + " · 非预期写请求", false);
    return route.abort();
  });
  try {
    await page.goto(new URL(path, base).href);
    await page.locator(".bz-login-card").waitFor();
    await run(page, calls);
  } catch (err) {
    checks.push({ name, pass: false, error: err.message.slice(0, 240) });
  } finally {
    await page.close();
  }
}

const shot = (p, id) => p.screenshot({ path: `${out}/${id}.png` });
const focused = loc => loc.evaluate(el => document.activeElement === el);
await scenario("登录", "/login", async (p, calls) => {
  const q = s => p.locator(s);
  const pwd = q("#login-password");
  const code = q("#login-totp");
  const submit = q(".bz-submit");
  await q("#login-username").fill("Demo");
  await pwd.fill("example-only");
  await q(".bz-pwd-toggle").press("Enter");
  check("登录 · 显示密码", await pwd.getAttribute("type") === "text");
  await q(".bz-pwd-toggle").press("Space");
  check("登录 · 隐藏密码", await pwd.getAttribute("type") === "password");
  await submit.click();
  await q("#login-code-error").waitFor();
  check("登录 · 缺码后展开并聚焦", await focused(code));
  await code.fill("012345");
  await submit.click();
  await p.waitForFunction(() =>
    document.querySelector("#login-totp")?.selectionEnd === 6 &&
    document.querySelector("#login-totp")?.selectionStart === 0);
  check("登录 · 错码被选中且关联错误", await focused(code) &&
    await code.getAttribute("aria-describedby") === "login-code-error");
  await shot(p, "otp-error");
  await q(".bz-totp-toggle").press("Enter");
  check("登录 · 收起后焦点留在开关", await focused(q(".bz-totp-toggle")));
  await submit.click();
  await code.waitFor();
  check("登录 · 关闭再提交无残留值", calls.length === 3 &&
    await code.inputValue() === "");
});

await scenario("帮助抽屉", "/login", async p => {
  const trigger = p.locator(".bz-m-help-btn");
  await trigger.press("Enter");
  const dialog = p.getByRole("dialog");
  await dialog.waitFor();
  const links = dialog.getByRole("link");
  await links.first().waitFor();
  const visible = await dialog.evaluate(el => {
    const r = el.getBoundingClientRect();
    return Math.abs(r.left) < 1 && Math.abs(r.right - innerWidth) < 1 &&
      Math.abs(r.top) < 1 && Math.abs(r.bottom - innerHeight) < 1;
  });
  check("帮助 · 遮罩覆盖视口且操作可见", visible &&
    await links.first().evaluate(el =>
      el.getBoundingClientRect().bottom <= innerHeight));
  check("帮助 · 邀请制有申请入口",
    await dialog.locator("a[href='/apply']").isVisible());
  await shot(p, "help");
  await p.keyboard.press("Shift+Tab");
  check("帮助 · 键盘焦点保留在弹层",
    await dialog.evaluate(el => el.contains(document.activeElement)));
  await p.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  check("帮助 · 关闭后焦点归还", await focused(trigger));
  await trigger.click();
  await dialog.getByRole("button", { name: "取消" }).click();
  check("帮助 · 点按取消可关闭", !await dialog.isVisible());
}, 320, "invite");

for (const mode of Object.keys(modes)) {
  const open = ["open", "email"].includes(mode);
  await scenario(mode, "/login", async p => {
    const reg = p.locator("a[href='/register']");
    await p.getByText(open ? "立即注册" : "邀请码注册", { exact: true })
      .waitFor();
    check(mode + " · 唯一注册入口", await reg.count() === 1);
    check(mode + " · 申请入口与注册状态一致",
      await p.locator(".bz-assist-desktop a[href='/apply']").isVisible()
        === (mode === "invite"));
    if (mode === "open") {
      check("开放注册 · 剩余名额",
        (await p.locator(".bz-open-reg-slots").textContent()).includes("7"));
    }
    await reg.click();
    await p.waitForURL("**/register");
    const invite = p.locator("#field-invite_code");
    await p.locator(".auth-card__desc").waitFor();
    check(mode + " · 注册页按通道状态显示申请",
      await p.locator(".auth-card__badge a[href='/apply']").isVisible()
        === (mode === "invite"));
    check(mode + " · 邀请码必填符合模式",
      await invite.evaluate(el => el.required) === !open);
    check(mode + " · 页面说明符合模式",
      (await p.locator(".auth-card__desc").innerText())
        .includes("无需邀请码") === open);
    if (mode === "soon") {
      check("预约 · 开放预告可见",
        await p.getByTestId("reg-window-soon").isVisible());
    }
    if (mode === "invite") {
      await p.locator("label[for='field-captcha']").click();
      check("注册 · 点击验证码标签聚焦答案框",
        await focused(p.locator("#field-captcha")));
    }
    await shot(p, "register-" + mode);
  }, 1280, mode);
}

await scenario("邮箱", "/email-verify", async (p, calls) => {
  const email = p.locator("#resend-email");
  await email.fill("invalid");
  await email.press("Enter");
  check("邮箱 · 格式错误不发请求", calls.length === 0 &&
    await email.evaluate(el => !el.validity.valid));
  await email.fill("demonstration@example.org");
  await email.press("Enter");
  await p.locator(".bz-login-card [role=status]").waitFor();
  check("邮箱 · 回车重发有回执", calls.length === 1);
}, 320);

await scenario("激活", "/email-verify?token=demo", async p => {
  await p.locator(".bz-login-card button[type=button]").click();
  await p.locator(".bz-login-card [role=status]").waitFor();
  check("激活 · 成功后不再显示未验证",
    !await p.locator(".auth-card__badge").count());
  check("激活 · 只留一个登录入口",
    await p.locator("a[href='/login']").count() === 1);
});
await scenario("邀请申请", "/apply", async p => {
  await p.locator("textarea").first().waitFor();
  await p.addStyleTag({ content: "html {font-size: 200% !important}" });
  const fields = p.locator(".bz-login-card :is(input, textarea)");
  check("开放申请 · 大字号四个字段可用", await fields.evaluateAll(els =>
    els.length === 4 && els.every(el => el.labels.length &&
      el.getBoundingClientRect().right <= innerWidth)));
}, 320, "invite");

await scenario("重置", "/reset?token=demo", async (p, calls) => {
  const fields = p.locator("input[type=password]");
  await fields.first().fill("example-1");
  await fields.last().fill("example-2");
  await p.locator("button[type=submit]").click();
  await p.locator("#reset-error").waitFor();
  check("重置 · 单独聚焦确认密码，不提交", calls.length === 0 &&
    await focused(fields.last()));
  await shot(p, "reset-error");
  await fields.last().fill("example-1");
  check("重置 · 修正后清除错误", !await p.locator("#reset-error").count());
});

await scenario("找回", "/forgot", async p => {
  await p.locator(".auth-card__links a[href='/help']").click();
  await p.waitForURL("**/help");
  await p.locator("main h1").waitFor();
  check("找回 · 未登录能进入帮助中心", new URL(p.url()).pathname === "/help");
});
await browser.close();
await writeFile(`${out}/results.json`, JSON.stringify(checks, null, 2));
const failed = checks.filter(c => !c.pass);
console.log({ count: checks.length, failed });
if (failed.length) process.exitCode = 1;
