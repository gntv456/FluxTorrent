# FluxTorrent 第五轮 · PT 下载、筛选与求助体验

2026-12-26 · 本地 Web 生产构建 `XMlGK65oMzeSnDk7tYjdA` → `DNGh5eoU6TsulZRiu1g2O` · Edge 159.0.4402.55。

[交互验收表](../../_shots/hig-flow/index.html) · [五组对比图](../../_shots/hig-flow/compare.png) · [前测](../../_shots/hig-flow/before/results.json) · [复测](../../_shots/hig-flow/after/results.json)

本轮按 PT 任务组织审查：找到种子，设置条件，核对代价，下载或收藏，回查做种，必要时求助。网站沿用 TIDE 的色彩和界面组件。保留了已有的一步免费筛选、站点动态 H&R 规则和主导航位置。

## 发现与修改

|优先级与路径|可复现问题|修改与证据|
|---|---|---|
|高 · 手机行操作|真实左滑后右边空白，按钮中心不可命中。对被隐藏的旧按钮直接调用 DOM click，拦截到 1 次下载，未出现确认。|修正左右滑动和关闭逻辑，增加可点击的更多操作；展开后按钮占据本行，收起时退出焦点顺序。模拟收费 75 魔力，触屏点击后出现资源名、价格和取消按钮，确认前下载为 0，确认后为 1。|
|高 · 下载一致性|精简列表可能没有价格或个人购买态。免费促销与标价不是同一字段，按免费促销判定免扣魔力会误导用户。|列表点下载才查 `/torrents/:id/detail`，缺失或非法价格停止；桌面和手机的列表、详情共用一个确认和保存流程。模拟免费、已购、本人、连续点击、Esc、点取消、失败重试、成功归还焦点。未修改后端计费。|
|高 · 资源搜索|原先依赖右下角图标，另有全站搜索。输入 Tide42，范围选简介、模式选准确，再打开高级面板，原版重载后面板消失，三个值变成空、0、0。|列表顶部常显“搜索资源”；“高级搜索”取代齿轮。利用分类数据在首次展开时生成选项，减少重载和草稿丢失。实测保留 Tide42、1、2，重开后表单各字段只有一个值。|
|中 · 调整筛选|手机必须回到弹层看条件。按文件范围搜索时摘要可能显示 5。|关键词与促销直接可移除。删除关键词仍保留 `?promo=free&view=card`，后退再清空保留 `?view=card`；文件范围显示本地化名称。|
|中 · 做种与求助|基线 8 个关联链接中首屏仅账户健康可点，且它依赖策略版本；常见问题在 y≈1573。|H&R → 做种、账户健康、帮助；契约 → 做种、我的发布、H&R；帮助 → 常见问题和联系管理组。8 个链接均在首屏可点并完成打开和返回；常见问题 y=177。消息停用时不展示工单。我的种子补充 H&R、契约和客户端指南。|
|中 · 响应式|768px 搜索按钮被强制压到 32px；320px 英文大字时收起按钮撑宽抽屉。详情下载文字断词，滚动悬浮键与展开操作可能重叠。|搜索触屏按钮至少 44 CSS px；大字布局换行、下载独占一排，英文底栏精简为 Home / Browse / Post / Mail / Me；操作露出时避开底栏和滚动键。|

## 依据与工程取舍

对照 Apple Design 技能中保存的 HIG 原文，按 Web 组件和项目令牌实施：

- `searching.md › Best practices`：“Clearly display the current scope of a search.” 区分站内与当前资源搜索，显示已选条件。
- `accessibility.md › Mobility`：“Offer alternatives to gestures.” 左滑只是捷径，另有行尾按钮和键盘入口。
- `alerts.md › Buttons`：“Create succinct, logical button titles.” 确认键写明下载和金额，允许取消。
- `offering-help.md › Best practices`：“Let your app’s tasks inform the types of help people might need.” 帮助放在保种任务旁边。
- `accessibility.md › Vision`：“Support larger text sizes.” 测试 200% 根字号；44/28 CSS px 分别是本项目触屏和桌面的验收下限，非原生 pt 等值声明。

PT 价格判断来自 `apps/api/src/publish_http/download.rs` 和 `apps/api/src/torrents/charge.rs`，并非 Apple 的业务规则。对比选取的是问题清单，不代表真实用户满意度。新增顶部搜索占用约 52px，换取可辨认的入口与无遮挡的列表。列表下载增加一次只读核价，未增加逐行预取。
## 验收范围与限制

- 同口径 18 条判据通过数由 1 到 18。复测共 46 项流程断言，另有 36 组布局、118 个可见控件实例。分辨率宽度 320、390、768、1440 CSS px，含中文、英文、亮色、深色和 200% 根字号抽样，不是全排列。
- 109 条固定路径与 15 种动态路由样本，共 300 次访问。检查响应、页面空白、横向越界、浏览器异常及部分导航控件；并非逐页每个业务操作。教育停用，艺人、合集、作品无可用实体，只核对缺失状态。另有 21 项导航回归、11 项工程检查、227 个测试文件、1,278 项单测。构建通过，仍有既有的 lint 提示。
- 首次与全站并发验收时有一次触屏点击未等到确认框，未观察到意外下载。保留 [首次记录](../../_shots/hig-flow/after/first-run.json)。在同一构建上增加事件记录，[单独复测](../../_shots/hig-flow/after/baseline.json)及完整流程均记录了 pointerdown、pointerup、click 和核价，未再复现。未确定偶发超时的根因。
- 浏览器拦截资源 512、核价、下载、写请求及英文账户偏好。未执行真实扣费、实际文件保存、收藏持久化、签约或工单提交；不证明后端事务、核价后临时改价、真实设备、Safari、VoiceOver、所有角色权限或模块组合。使用本地测试账号，没有招募用户研究。

## 复查方法

在 `apps/web` 中用本地测试栈构建并启动，设置 `E2E_BASE_URL` 为本机 127.0.0.1 服务和本地测试账户。运行 `node e2e/hig-flow.mjs after`（任务与布局）、`node e2e/ia-journeys.mjs after`（配置 `IA_OUT`）、`node e2e/hig-pages.mjs after`（配置 `HIG_OUT`，`HIG_NO_SHOTS=1`），以及 `node node_modules/vitest/vitest.mjs run --maxWorkers=4`。原始记录与选定截图在同轮 ZIP。报告中的 Apple 引文取自本地 apple-design 技能 `references/hig/` 对应章节。
