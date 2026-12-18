import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  // 页面级组件会把 .css 当模块 import（ux-product.css 等）。vitest 不需要
  // 样式，但 vite 的 vite:css 仍会去找 postcss.config.mjs——里面的
  // `@tailwindcss/postcss` 是 Tailwind v4 的插件形态，vite 8 认不出，
  // 整个测试文件在加载阶段就失败（account-health-page 6 例连坐）。
  // 内联空 postcss 配置 = 跳过配置文件搜索，.css 模块按空样式处理。
  css: { postcss: {} },
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    globals: true,
    // E14 覆盖率基线：只统计共享层（组件/i18n/lib——纯函数与叶子组件）。
    // app/ 页面与 RSC 由 e2e 脚本+Playwright 覆盖，不进单测覆盖率口径。
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov-only"],
      reportsDirectory: "coverage",
      // 口径：被测触达的共享层文件（不带 all——未被 import 的文件不按 0 稀释）
      include: [
        "components/**/*.{ts,tsx}",
        "i18n/**/*.{ts,tsx}",
        "lib/**/*.{ts,tsx}",
      ],
    },
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./") },
  },
});
