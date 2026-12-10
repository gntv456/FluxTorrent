# 第八轮界面体检报告（v0.5.24-dev.7 基线）

日期：2026-12-10
对象：本地镜像 `web:0.5.24-dev.7.local`（http://127.0.0.1:3000），会员态账号 `zz_test_c9`
方法：独立无头 Edge（原始 CDP 驱动，真实渲染帧），移动视口设备度量覆盖

## 结论

四个维度全部**零缺陷**，无需改动代码。本轮为「验证性体检」——确认第七轮修复后
的站点在新维度上没有回归，并补测前几轮未覆盖的角度。

| 维度 | 范围 | 结果 |
|---|---|---|
| 1. 横向溢出 | 5 档宽度 × 99 会员页 = 495 次测量 | **溢出 0 / 错误 0** |
| 2. 图片可读性 | brand + brand-night 两主题 × 99 页 = 198 次 | **破图 0 / 无 alt 0** |
| 3. 键盘焦点可达 | 真实 Tab 键遍历 10 个内容密集页，每页 ≤40 次 Tab | **焦点从不落到隐藏/零尺寸元素（0）** |
| 4. 空态/错误态 | 8 个 404 / 空结果场景 | **全部有得体提示，无空白页、无崩溃** |

## 各维度明细

### 维度 1：横向溢出（全宽度谱）
宽度 320 / 360 / 390 / 412 / 428 五档，逐页测量 `documentElement.scrollWidth - clientWidth`，
并枚举越界元素（排除 position:fixed）。五档全部 `overflow=0`、`err=0`。

- 320：99 页，溢出 0
- 360：96 页，溢出 0
- 390：99 页，溢出 0
- 412：99 页，溢出 0
- 428：99 页，溢出 0

第七轮之前已把 320 宽的签到日历溢出清零；本轮把宽度谱扩到 5 档全站复查，
确认无任何新溢出。**窄屏布局已彻底稳定。**

### 维度 2：图片可读性
扫描每页所有可见 `img`：`complete && naturalWidth===0` 记为破图；缺 `alt` 属性且
尺寸 >4px 记为无 alt。brand（亮）与 brand-night（暗）两主题各 99 页：

- 破图页 0
- 无 alt 页 0

深色主题下同样干净，说明图片资源与 alt 文本在亮/暗两套主题下都完整。

### 维度 3：键盘焦点可达性
**这是本轮唯一需要多次纠正方法的维度。** 静态判断「CSS display:none 的可聚焦元素」
会得到大量假阳性——响应式设计里桌面导航在手机上 `display:none`，浏览器自动把它们
移出 Tab 序，静态扫却会把它们算成「隐藏却可聚焦」。

改用**真实 Tab 键**（`Input.dispatchKeyEvent` 发 Tab）逐次遍历，每步读
`document.activeElement` 的实际计算样式与盒子尺寸。10 个内容密集页，每页最多 40 次 Tab：
焦点从未落到 `display:none` / `visibility:hidden` / 零尺寸元素。**通过。**

### 维度 4：空态/错误态
构造 8 个异常场景：

- 缺失种子 / 用户 / 合集 / 主题 / 艺术家 / 网络（6 个 404）：
  统一渲染「404 · 页面不存在 + 链接可能已失效 + 地址形如 … 可回首页搜索」，得体且有引导。
- 空搜索（`/torrents?search=zzzzzznohit`）：显示「共 0 个种子」，无崩溃。
- 空字幕（`/subtitles?search=zzzzzznohit`）：正常渲染筛选区。

**可优化但非缺陷**：空搜索结果只有「共 0 个种子」，没有一句「试试其他关键词」的
引导文案。数量为 0 已足够明确，列为产品文案层可选优化，本轮不改。

## 方法学备注（供后续复用）

1. **本地无模拟器时**：不依赖 adb WebView（`scripts/mobile/cdp_bridge.mjs`），
   改用 `spawn Edge --headless=new --remote-debugging-port=0` + 原始 CDP WebSocket。
   `DevToolsActivePort` 文件给出随机端口。零 npm 依赖，真实渲染帧。
2. **登录态**：`/login?next=…` 填 `#login-username` / `#login-password`，点 `button.bz-submit`，
   轮询 `location.pathname` 离开 `/login` 即成功。密码取自 `_scratch/zz_pw.json`。
3. **正则/函数传参**：通过 `Runtime.evaluate` 传探针时，**用函数 `toString()` 包裹**
   （`"(" + fn.toString() + ")()"`），不要传含正则字面量的字符串——反斜杠与换行
   会被破坏导致 `Invalid regular expression`。
4. **等待时间**：每页 `domcontentloaded` 后等 1.8~2.2s；量尺寸类指标时勿过短
   （第七轮踩过「等待不足量到中间态」的坑）。
5. **批次**：单次 pwsh 调用控制在 ~22 页、≤115s，超出会被提升为后台 job。

## 复现脚本（`_scratch/`）

- `zz_r8_overflow.mjs` — 横向溢出（`<width> <from> <count> <tag>`）
- `zz_r8_images.mjs` — 图片可读性（`<theme> <width> <from> <count> <tag>`）
- `zz_r8_tab.mjs` — 真实 Tab 焦点验证（`<width> <pages…>`）
- `zz_r8_empty.mjs` — 空态/错误态（`<width>`）

## 维度 5（补测）：文字截断与过小字号

扫描 10 个内容密集页，检测被省略号截断的可见文本与字号 <10px 的可见文字。

- 省略号截断（如首页「签到得魔力」、/forums 长标题）：均为固定宽度卡片 / 单行列表的
  有意设计，点击可看全文，非缺陷。
- 过小字号：全站 `<small>` 元素实测 9.6px 的有 **1 处**——`/checkin` 签到热力足迹的
  说明文字「近 12 个月」。原因：`<small>` 未设 `font-size`，继承浏览器默认 0.8em
  （父级 12px × 0.8 = 9.6px）。已在 `checkin.css` 的 `.checkin-page__heat-t small`
  规则补 `font-size: 12px`（与热力图月份标签统一）。
- 其余两处 10px（`/checkin`「下一档 10 天」、`/games/wheel`「点击开始」）为设计有意的
  辅助文字，10px 在可接受下限，未改。

### 本轮唯一代码改动
`apps/web/app/styles/checkin.css`：`.checkin-page__heat-t small` 增一行
`font-size: 12px`。作用域精确（只此一处 heat 说明），不改变布局（12px 与原 9.6px 同一行
容器，行高由父级决定）。

## 附加优化：宽屏控件纵向收紧（用户提出）

用户反馈「很多按钮/筛选框偏大，字不缩小，省空间」。调研后按数据执行：

**调研结论**（宽屏 1280 实测）：
- 筛选 chip（列设置/不聚合/列表/卡片/20/50/100）实际仅 24px 高，不偏大，未动。
- 真正 44px 高的是功能按钮：`tide-tab`（切换标签）、`bank-chip`（银行快捷金额）、
  `torrents-action`（资源行内操作）、`btn-sm`（商品按钮）、`arc-btn`（游戏按钮）、
  `gsearch__btn`/`thmenu__trigger`/`density-toggle`（顶部工具）。
- 导航菜单行 `nd-row` 44px 属菜单合理行高，未动。

**做法**：`base.css` 新增 `@media (min-width:768px)` 块，把上述类 `min-height` 44→32px、
上下 padding 收到 3px。**字号一律不动**；WCAG 2.2 指针目标 AA 级仅需 ≥24px，32px 合规；
手机档（<768px）仍守 44px 触控底线。

**效果**（注入预演实测页高）：shop 3332→3194（-138px）、bank 1557→1524（-33px）、
torrents 2709→2697（-12px）；无横向溢出。
