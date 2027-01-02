# 更新日志（Changelog）

## [0.5.25-dev.47] - 2027-01-02

定位：**AI 管理中枢——A 只读辅助扩至 10 项 + B 站长授权范围内的 AI 代管**
（A 与 B 双轨落地）。B 类默认**总开关与四个管理范围全部关闭**，由站长在
**站点设定 → AI 助手**（「执行范围与权限」卡片）逐范围决定启用，并选择
「先出提案，人工确认后执行」或「范围内自动执行」档位。**迁移 0590**
（新增 7 个设置项、`min_class=98`，新建 `ai_action_runs` 运行记录表，幂等）。

### A 只读辅助：10 项（`POST /admin/ai/run`）

- 原有 4 项：群发文案起草、审种辅助（单条种子 ID）、作弊巡检解读、裁决辅助。
- 新增 6 项：
  * **运营日报解读**：近 7 天（UTC+8 站点日）注册/发种趋势、活种率、队列积压与 24h 流量；
  * **工单积压摘要**：未结用户来信归类卡点与回复要点（截断喂入，防超 token）；
  * **求种缺口分析**：开放求种按悬赏/加注人数/挂出天数给补种优先级与活动玩法；
  * **系统异常日志摘要**：近 24h `runtime_logs` 中 ERROR/WARN 聚合 Top 20 判影响面；
  * **搜索热词选品**：`search_term_stats` 排行推断需求缺口与选品方向；
  * **多语翻译草稿**：中文文案输出繁体中文 / English / 日本語三段译文。
- 面板改为下拉分组选择（文案创作 / 审核与风控 / 运营与运维洞察）。

### B AI 代管：4 个站长授权范围（默认全关）

- 四个可授权管理范围：**审种管理**（通过/拒绝待审种子）、**举报裁决**
  （裁决 pending 举报，采纳会下架被举报种）、**站务工单**（回信发私信并置
  已答复 / 关闭已答复单）、**反作弊协同**（认领/释放案件、写核查备注）。
- 三种控制旋钮：**AI 代管总开关**、**执行档位（confirm / auto）**、
  **单次最大动作数（默认 5，1~20）**；四个范围开关各自独立。
- 端点：
  * `POST /admin/ai/agent`：分析候选并出提案；仅当 `execute=true` 且
    总开关、auto 档、对应范围三者皆开时才当轮自动执行；
  * `POST /admin/ai/agent/execute`：确认执行口（不调 LLM），对前端回传
    的选中提案重新走 `plan_actions` 与最新候选白名单复核后执行；
  * `GET /admin/ai/agent/history`：返回当前授权策略摘要与最近 15 次运行记录。
- 安全护栏（写死，不随档位放宽）：
  * **幻觉/越界 ID 拦截**：动作目标 id 必须在本轮服务端喂入的候选列表内；
  * **白名单动作 + 必填字段**：拒绝/回信/备注必须有正文，裁决必须带 accept；
  * **复用原业务写口**：审种走 `services::review_decide::decide_one`
    （自审拦截、并发守卫、信用分、日志与通知全部保留，`by_auto=true` 如实标注
    自动裁决模板）；工单走 `staff_ticket` 唯一写口（锁行 → 发站内私信 →
    `advance` 置已答复同事务；关闭仅限已答复且无未答追问）；裁决事务逻辑
    与 `trump_resolve` 同口径；
  * **高危权限永不开放**：封禁、停权、扣流量/资金、改站点设置均不在动作表内；
    动作另受触发管理员自身的域权限约束（`torrent.review` / `torrent.manage` /
    `staff.message` / `cheat.cases.moderate`）。
- 全程留痕：每条代管动作记审计（`ai.agent.run` 与 `ai.*` / `trump.resolve`，
  附 `via: ai_agent`），运行记录落 `ai_action_runs`，面板底部可折叠回看。

### 验证

- 本地起 API + mock OpenAI 上游做 A+B E2E（真实 Postgres）：6 个新只读任务
  SQL 全部执行成功返回 code=0；默认全关时 `execute=true` 也只出 preview 且
  提案 ineligible；confirm 执行口拦截幻觉 ID（业务行零改动）；cheat 备注真实
  写库、落 `ai_action_runs`、history 可回看（测试行已清理）；auto 档当轮直接执行。
- `cargo fmt --check`、`cargo check --workspace --all-targets`、`flux-api` 852
  项测试全过；web `eslint` 0 error、`tsc`、`next build` 通过、vitest 全量
  253 文件 1436 项（含新代管面板测试）通过；CI 静态门禁（line_limit、layer、
  audit_action、staffmsg_write、fake_switch、validation_i18n、route_manifest、
  design 系列、i18n 系列、admin_nav_align 等）全部通过。

## [0.5.25-dev.46] - 2027-01-02

定位：**AI 助手入口与权限可见性热修**——dev.45 上线后反馈「没找到入口」，
排查出三处叠加原因并修正（两站线上库已先行热执行同等幂等 SQL，本包固化迁移
与前端挂载位）。api / web 必升，worker / tracker 同批；**迁移 0589**
（纯幂等 UPDATE，无 schema 变更）。

### 修正内容（0589 + 前端）

- **字段可写门槛对齐 98**：`llm_base_url` / `llm_api_key` / `llm_route` 的
  `settings_meta.min_class` 在 0587 漏写而吃了列默认值 99（`payment_key` 与
  「站点设定」入口均为 98），导致 class 98 的站长有 `settings.manage` 能看到
  字段却保存被拒。0589 统一改为 **98**。
- **导航挪到「运营 → 站点配置」子组紧跟「站点设定」**：此前挂在 `system`
  组末尾松散区且组默认折叠；现 DB `section='ops'`、`sort=105`，前端
  `NAV_SUBGROUPS.opsSettings` 把 `ai` 登记在 `settings` 之后。
- **面板顶部新增直达配置按钮**：「前往配置大模型接入（站点设定 → AI 助手）」
  一键直达 `/admin/settings?group=ai`（深链直达该分区，不用在 26 个分区里滚）。
- **文案对齐真实菜单名**：左侧栏叫「站点设定」而非「设置中心」，四语
  `adminAi.intro`、新增 `adminAi.configLink` 与 `adminNav.ai`、以及后端
  「AI 未配置」提示（同步 TSV 译文）统一改为「站点设定 → AI 助手」。
- 清理 `OPS_TABS` 中冗余的 `ai` 项（面板本就走 `renderSimpleTool` 直排分流）。

### 验证

- 两站线上库先行执行 0589 同语句后复查：`section='ops'`、`sort=105`、三键
  `min_class=98`；`/admin/staffpanel` 返回含 `ai`。
- tsc、panel/i18n vitest 21 项、`validation_i18n`、line_limit、
  migrations_frozen（已登记 0589）、`admin_nav_align_guard`、`design_guard`、
  `design_cov`、ui_design 门禁及 `llm` / `ai` rust 单测全部通过。

## [0.5.25-dev.45] - 2027-01-02

定位：**管理后台 AI 助手上线 + 接入配置进设置中心 + 全站弹窗收口**——后台新增
「AI 助手」工具页（`?tool=ai`，权限 `settings.manage`），四个只读辅助任务；
LLM 接入不再只能改 `.env` 重启，站长可直接在 **设置中心 → AI 助手** 配置，
保存即时生效。api / web / worker 同批升级；**新增迁移 0586 / 0587 / 0588**
（均为新增行/新增幂等语句，不改存量行，已登记迁移冻结基线）。

### 全站弹窗收口（93565ff8）

- 弹窗统一 portal 化渲染、补焦点陷阱与层级令牌、触控目标对齐最小尺寸规范。

### 管理后台 AI 助手（`?tool=ai`，迁移 0586）

- 四个任务：**群发文案起草**（要点 → 文案）、**审种辅助**（种子 ID → 分类 /
  简介完整度 / 技术信息审核提示）、**作弊巡检解读**（近 10 条案件共性风险与
  核查顺序）、**裁决队列辅助**（pending 举报类型分布与处理顺序建议）。
- `POST /admin/ai/run` 走 `staff()` 门卫与统一信封 `dto::ok`，任务白名单校验，
  prompt 由服务端拼装；结果只是辅助意见，面板与提示词均明示「最终判断由管理员
  做出」，端点只读不改任何数据。

### 设置中心可配 AI 接入（迁移 0587 / 0588）

- 新分区 **设置中心 → AI 助手** 三键：`llm_base_url`、`llm_api_key`、
  `llm_route`。**DB 非空优先、环境变量兜底**（`LLM_BASE_URL` / `LLM_API_KEY` /
  `LLM_ROUTE`），每次调用读库无缓存，保存后下次调用即生效；`route` 全空回落
  `openai/gpt-4o-mini`。
- `llm_api_key` 为 `password + secret`：GET 回掩码、审计不记明文、**留空保持**。
- 顺手修复存量坑：单项 `PUT /admin/settings` 此前对密文不做留空保持，会把
  `payment_key` 等密钥清空——现已与批量口同口径（留空跳过写入）。
- 0588 把 `ai` 分区插进存量站 `settings_group_order` 的 `payment` 之后（幂等，
  不覆盖自定义顺序）。适配器侧 `host.llm_chat` 仍只读环境变量，行为不变。

### 验证

- 本地起 API（18099）+ mock OpenAI 上游 E2E：未配置文案、DB 配置生效、路由
  缺省、密钥掩码、留空保持、torrent 命中/404、非法 task 全通过。
- `cargo fmt --all --check` / `cargo check --workspace --all-targets` /
  `cargo test --workspace` 全过；web `eslint` 0 error、`tsc`、`next build`
  通过、vitest 全量 253 文件 1435 项通过；CI 全套静态门禁（含 validation i18n、
  route manifest、design_cov、theme_tokens 壁纸门禁）本地全绿。
- 主题令牌表重导（源指纹 `494d250e2e937e36`），仅指纹变化、30 档令牌值未变；
  壁纸对比度硬门槛与棘轮均通过。

## [0.5.25-dev.44] - 2027-01-01

定位：**磨砂玻璃不透明度下限站点级可调**——元旦底图拉满后站长希望卡片再透
一些，但品牌等主题自带 `--glass-floor: 0.94` 可读性下限，会把调低的
`glass_alpha` 钳回 94%（实测 `max(0.88, .94)` → 0.94）。新增设置让站长可下调
该下限，卡片真正透底图。api / web 必升，worker 同批切换；**迁移 0585**
（纯新增设置项，幂等）。

### 玻璃不透明度下限（0585，外观与主题）

- 新设置 `glass_floor`（0~100%，默认 94 = 现行主题下限）：`/site-profile`
  的 `glass` 增 `floor` 字段（API 夹紧 0~100）；`lib/site-glass.ts` 在 floor
  非默认时写 `--glass-floor` 内联变量覆盖主题下限（inline 优先级高于
  `[data-theme]` 块），等于默认时不写、行为逐字不变。
- `glass.css` 公式 `max(var(--glass-alpha), var(--glass-floor))` 不变，未设置
  时各主题仍按自带 0.94 兜底；调低站点自担正文对比度余量，hint 建议 ≥75。
- 上线后好学 / 百灵把 `glass_alpha` 与 `glass_floor` 同设 80：卡片 80% 不透明
  + 12px 磨砂，底图透过卡面约 20%，其余站点默认不受影响。

### 验证

- 本机 tsc 0 错；改动文件 eslint 0 错；vitest site-glass 5 例过；
  `cargo check -p flux-api` 过；干净快照 `next build` 过、门禁批复跑通过
  （未改 styles/*.css，theme_tokens 指纹不变、无需重导）。

## [0.5.25-dev.43] - 2027-01-01

定位：**背景透出上限站点级可调**——站长反馈元旦底图「看不清」：内容壳垫层
把壁纸透出量钉死在 3.5%（透明度调高会被自适应垫层抵消），登录左栏纱同理
（5.5%）。新增设置项让两站把上限调高，底图真正可见。api / web 必升，
worker 同批切换；**迁移 0584**（纯新增设置项，幂等）。

### 背景透出上限（0584，外观与主题）

- 新设置 `site_bg_clarity`（0.5~100%，默认 3.5 = 现行可读性安全值）：
  内容壳垫层与登录左栏纱的安全值 k 改由 `--bg-k` 按站写入，公式不变
  （`垫 = 1 − k / max(w, k)`），调高 k 垫层变薄、底图更清晰。
- `base.css` / `layout.css` 公式改 `var(--bg-k, 默认)` 形态，未设置时
  行为逐字不变；`(main)/layout.tsx` 与 `auth-canvas.tsx` 写入 `--bg-k`；
  `/site-profile` 的 `backgrounds.site` 增 `clarity` 字段（API 夹紧 0.5~100）。
- 壁纸壳垫门禁同步解析新公式，**按默认 k=3.5% 校验**（基线不变、债务零
  增长）；调高站点自担极端壁纸下的对比度余量，设置 hint 建议 ≤25。
- 上线后好学 / 百灵把 `site_bg_clarity` 设 20：内容页与登录左栏底图
  清晰可见，其余站点默认不受影响。

### 验证

- 本机 tsc 0 错；改动文件 eslint 0 错；vitest site-background + home-news
  8 例过；`cargo check -p flux-api` 过；干净快照 `next build` 过、门禁批
  复跑通过；`theme_tokens.json` 重导（令牌逐值零变化）。

## [0.5.25-dev.42] - 2027-01-01

定位：**2027 元旦主题背景三件套**——全站背景、登录页左栏背景、首页「社区
新鲜事」海报位换真图。web 必升，api / worker 同批切换；**无迁移**。

### 元旦主题背景（好学 / 百灵两站）

- `apps/web/public/backgrounds/` 新增三张图：`site-newyear2027.jpg`
  （1792×1024，310KB，全站背景）、`login-intro-newyear2027.jpg`
  （1024×1280，170KB，登录左栏品牌区）、`home-news-newyear2027.jpg`
  （400×500，54KB，公告海报位 200px 槽的 2x 图）。
- `home-news-poster.tsx` 新增 `posterUrl` 属性：有值渲染纯图
  （`object-fit: cover` 填满槽位、随右侧内容拉伸不变形），留空回落既有
  品牌字占位；`home-news-panel.tsx` 传入元旦海报路径，活动结束后删该行
  即还原。样式新增 `.home-news__poster--image`（layout.css）。
- 背景两图升级后在后台「外观与主题」把 `site_bg_url` / `login_bg_url`
  设为对应站内路径启用（留空 = 不启用，存量行为不变；0456 起支持站内
  相对路径，同源加载不绕公网）。

### 验证

- 本机 vitest `home-news` 4 例过；tsc 0 错；eslint 0 错（49 存量 warning）；
  `next build` 过；web 静态门禁批在干净快照复跑通过（工作区另有并行会话
  WIP，三处棘轮红均出自 WIP 文件，不在本次提交集）。

## [0.5.25-dev.41] - 2026-12-30

> 原编号 dev.40 的 `publish-images` 在 api 镜像构建红了：Dockerfile 每次构建都从
> hf-mirror.com 拉 DouZero 模型，镜像站对 `landlord.onnx` 返回了坏内容（sha256
> 守卫拦下，另两个正常），随后整站 502。发布链兜底未产出镜像与 Release，tag
> 删除后以 dev.41 重发。两版业务内容相同（员工待办指示器三态）。

定位：**发版链去外部单点**——api 镜像的斗地主模型不再依赖 HF 镜像站。api / web
必升，worker 同批切换；**无迁移**。

### api 镜像：DouZero 模型从上版镜像复用，不再每次外网拉取

- `docker/api.Dockerfile`：构建上下文带 `docker/models/doudizhu/*.onnx` 时走
  `COPY`（零外网）；上下文没有才走原来的 wget 下载分支。**sha256 守卫两条
  路径都原样跑**，错一个字节仍断构建。哨兵 `docker/models/.gitkeep` 入库
  保证目录非空——BuildKit 不传空目录，通配 `COPY` 零文件会 `lstat` 失败
  （本机实测踩到），所以 `COPY` 的是整个 `docker/models/`、搬运在 `RUN` 里做。
- `.github/actions/reuse-models`（新 composite）：`publish-images` 的 amd64 与
  arm64 两个 api job 构建前，从 `latest` 镜像抠出上版经守卫的三件模型放进
  构建上下文；抠取/校验任何一环失败则清空目录走下载分支，不阻断发布。
  哈希单一真值 = Dockerfile 里钉的三行（grep 出来，不在 workflow 手抄）。
- 实证（真实 Dockerfile 的 COPY+RUN 块）：有模型走搬运分支三件 `OK`、零外网；
  只有哨兵走下载分支、镜像不可达时 `exit 4` 断构建；BuildKit 前端检查无警告；
  本机三文件哈希与 Dockerfile 钉值逐字一致。

## [0.5.25-dev.40] - 2026-12-30

定位：**员工待办指示器补一态**——待办为 0 时显示低调图标。api / web 必升；
worker 同批切换；**无迁移**。

### 顶栏员工待办指示器：队列空时可见但低调

- dev.39 的指示器只在有待办时渲染。站长反馈「没看到红色药丸」：核实当时
  三项待办（来信 / 举报 / 告警）全为 0，不渲染是设计行为，但员工分不清
  「功能没生效」与「真没待办」。
- 现在：持 `staff.message` 的账号在任意页面顶栏都能看到盾牌图标——
  **有待办**：红色药丸 + 数字（>99 折 `99+`）；**队列空**：低调灰色小盾牌
  （透明底、无数字、不播报），悬停提示「当前没有待处理项」，点击进后台。
  普通用户仍然什么都看不到。
- 数据口径随之改三态：SSE 帧 `staff` 字段对非员工推 `null`（此前推 0），
  员工推数字（含 0）——前端此前分不出「不是员工」和「员工没待办」。

### 验证

- 本机：`cargo test -p flux-api message_stream` 5 过（含新增 `null` 帧契约）；
  删 `tsbuildinfo` 后 fresh tsc 0 错；eslint 0 错；vitest 指示器 7 例 +
  既有 SSE 2 例；门禁批 41/41；`theme_tokens.json` 重导（令牌逐值零变化）。
- 浏览器注入 SSE 帧实测 14/14：`null` 不渲染 / `0` 低调态 / `7` 红药丸 /
  `7→0` 切低调 / 桌面 + 手机。

## [0.5.25-dev.39] - 2026-12-30

> 原编号 dev.38 推送后 CI `build-test` 的 web job 在 `tsc` 步骤红了（新测试
> 文件漏传 `LocaleProvider` 的必填 `locale`；本机 `tsc` 因增量缓存假绿），发布
> 链兜底未产出镜像与 Release，tag 删除后以 dev.39 重发。两版内容相同。

定位：**两处站长反馈的后台 / 员工体验修复**——侧栏点菜单不再把页面拽回顶部；
顶栏常驻员工待办指示器。api / web 必升，worker 同批切换；**无迁移**。

### 管理后台：侧栏点菜单不再回顶

- dev.37 的整改批给工具切换加了无条件 `scrollTo(0)`，侧栏点任何菜单项都把
  页面拽回顶部；再点一次已选中的项也回顶。现在：鼠标切换同页工具不动视口、
  不抢焦点；再点当前工具什么都不做；键盘（↑↓ 移动后回车）仍把视口送到顶
  并把焦点交给新工具的标题。整页跳转的菜单项（用户来信 / 系统告警等）不受
  影响。

### 顶栏常驻员工待办指示器

- 待办（未答复用户来信 + 待处理举报 + 待处理系统告警）此前只有进后台、或
  打开头像下拉才看得到。现在持 `staff.message` 的账号在**任意页面**的顶栏
  都能看到一个红色药丸（数字 = 三项之和，>99 折 `99+`），点进后台；没有
  待办时不渲染，顶栏平时不多东西。
- 数据走既有的站内信 SSE 流（`/me/messages/stream`）的 `staff` 字段：此前
  恒 0 占位，现在是对员工会话的真实计数，15 秒一查、变化即推；普通用户恒 0。
  顺带把该流的两个计数查询下沉到 repo 层（H 层 sqlx 存量 5→4）。

### 验证

- 本机：`cargo fmt / check / test -p flux-api`（843 过）；tsc 0 错；eslint
  0 错；vitest 249 文件 / 1417 项；门禁批 41/41，另在 LF worktree 复跑
  38/38；`theme_tokens.json` 重导（令牌逐值零变化）。
- 浏览器实测：侧栏修复 12/12（鼠标 / 再点 / 键盘 / 整页跳转项）；指示器
  11/11（注入 SSE 帧：出现 / 消失 / 99+ / 桌面 + 手机 / 44px 热区）。

## [0.5.25-dev.37] - 2026-12-30

> 原编号 dev.36 推送后 CI `build-test` 的 web job 在 `design_guard` 红了
> （本版新改的门禁脚本在 LF 检出下误判，见「门禁与基线」），发布链兜底未产出
> 镜像与 Release，tag 删除后以 dev.37 重发。两版内容相同。

定位：**Apple HIG 九轮 + IA 审查 + 全产品专项验收的整改批**——付费下载链路
（先出文件后扣费 + 价格确认 + 批量报价）、首页数据口径、后台控制台、种子库
搜索筛选、账户页与游客页、触控与可读性、街机「pro」皮肤。api / web 必升，
worker 同批切换；**无迁移**（台账仍 570 / 583）。446 文件，+22.8k / −7.0k。

### 付费下载：先出文件后扣费 + 价格确认 + 批量报价

- 单种下载改为**先构建 `.torrent` 字节、再扣费**（此前先扣费，原始文件缺失时
  会留下「已购买却没文件」的记录）。新参数 `?expected_price=`，与当前价格不符
  返回 1002「种子价格已变化，请刷新后重新确认」。
- `charge_for_download` 整条扣费路径放进一个事务：先取 `users … FOR UPDATE`
  行锁再重读 `torrent_purchases`，关掉同一用户并发双扣的窗口；
  `upload_price_tax` 读失败改为报错，不再静默按 30% 算。
- 占位的下载 snatch 记录挪到构建 + 扣费都成功之后（`record_delivered()`）：
  失败 / 余额不足的下载不再出现在「已下载」列表里。
- 批量下载：新增 `quote_ids`（只报价不出包，返回 `{prices:{id:price}}`）与
  `expected_prices`（逐个校价，没列到的按 0 元算，任何收费种都对不上就整单
  拒绝而不是静默扣费）。前端：选中变化即作废旧报价 → 确认总价 → 带
  `expected_prices` 下载；全选显示半选态。
- 付费确认框从 4 个组件各渲染一份收进共享 hook `useTorrentDownload`。

### H&R 自助免罪 / 求种 / 银行：价格确认与并发修正

- `POST /me/hr/pardon` 接受可选 `expected_price`（不符 → 1002「免罪价格已变化，
  请重新确认」）；扣费 + 快照更新 + 两处副作用写进一个事务，去掉独立的退款路径。
  `GET /me/hr` 新增 `pardon_price`（不可报价时为 null），前端没有报价就不显示
  付费免罪按钮。
- 求种加价：`UPDATE … RETURNING bounty` 加上 `status = 0 AND 30 天内` 条件，
  过期或已处理的返回 1002「该求种已处理或已过期，无法加价」；`request_fulfill`
  按锁定后的终值结算并同样受 30 天窗口约束。
- **求种列表默认筛选口径变化**：默认不再包含「待处理且已超 30 天」的求种
  （此前包含），它们归入 `ing` 筛选。
- 银行还款：幂等键与事务在区分部分 / 全额之前就定下——此前同金额重试可能从
  部分还款翻成全额结清键造成双扣。活期取款把不加锁的 `EXISTS` 重放预检换成
  事务内先锁后查，关掉并发重试双付的窗口。

### 首页数据口径

- `/home` 共享缓存键 `v3 → v4`（旧 Redis 条目作废，升级后首次加载重算）；
  缓存条目跨日（UTC+8）即丢弃。`resource_stats` 只对图表的 30 天求和，
  `avg7` 不含今天（加了单测）。
- 站点数据计数修正：「警告中」= `warned_until > now()`（此前把禁言算进去）、
  「封禁」排除已注销、「未验证」= 切到邮箱验证模式之后注册的成员。
- 大转盘动态改读真实开奖记录 `arcade_pool_rounds`（此前按流水备注模糊匹配），
  尊重 `privacy <> 'strong'`；新增 `wheel_minclass`、`lucky_draw_available`，
  按会员等级控制是否下发。
- 签到：`first_reward` = 首签规则值（规则读不到为 null）；新增 `today_reward`
  按当前连签天数算，修正老会员看到的「+N」显示成首签值的问题。
  `attendance_milestones` 从共享段挪到按用户响应。新参数 `after_attendance=1`
  让签到后的回读走主库。
- 头条按 `COALESCE(published_at, created_at)` 排序，定时公告不再被埋。

### 安装向导：校验前移

- 全部输入校验与站点包查找现在都在 `purge_demo_data()`（不可逆）**之前**执行。
- `announce_url` 改为真实 URL 解析：仅 http/https，拒绝账号密码 / 查询串 /
  片段 / 反斜杠 / 空白 / 端口 0，拒绝 `localhost`、`*.localhost`、回环与
  未指定地址（含 IPv4 映射的 `::ffff:127.x`）。

### 板块字典缓存

- `section_mode_update` 对每个 `section_kinds` 行都写 `mode_kinds`（可见性 =
  是否在该模式里），此前只写 `true` 的行——「显式全关」被读成「从未配置 =
  全开」。分类删除 / 套餐应用 / 回滚后补上缓存失效。

### 前端：种子库、后台、IA、账户页、触控

- **种子库搜索筛选**：手机端常驻搜索栏（取代悬浮按钮）；可移除的已选条件
  chip + 「清空」（桌面 / 手机共用）；「免费」一键 chip 不自动展开高级面板；
  高级面板首次打开时客户端渲染（不再 `adv=1` 硬跳转，草稿保留）；列设置挪进
  共享 `Modal`，「勾选即显示」语义（四语的 `colSettingsHint` 一并修正）。
- **后台 / 职工控制台**（67 文件）：用户菜单与手机抽屉列出有权访问的职工链接
  （论坛 / 保种值班的角色不用 `staff.panel` 也能进自己的页面）；工具搜索按
  名称 / 路径 / 键优先、多词 AND、IME 安全，`Ctrl/⌘+K` 在后台归它；总览 =
  有权的队列在前再加快捷入口；审核队列读真实总数（修正 50 上限，暂缓单列）；
  用户详情的页签与操作按权限过滤、丢弃过期响应；拒绝对话框允许不依赖字典的
  自由文本理由。
- **信息架构与导航**：快速导航的命中（可见名优先、别名）；分类链接带
  `category_id` + `official=1`；手机抽屉「更多」组展开并设 `aria-current`；
  模块关闭的入口被过滤；修 `/torrents/{id}` 与 `/user/{id}` 死链；绩效台账
  `thead` 挪出 `tbody`（修水合错误 #418）；会话线程接口 404 时信箱回落到
  `/messages` + `/sent`。
- **账户页 / 404 / 游客页 / API 客户端**：注册单一入口、主动作独占一行、
  填写后 label 保留、OTP 字段 `autocomplete="one-time-code"`；自助解封页没有
  token 时隐藏无效按钮；公开的帮助 / FAQ / 申诉 / 封禁记录页不再探测会员接口。
  `api-client`：并发首写共享一次 CSRF 续期（5s 超时）；非 JSON 或
  `code:0` + HTTP 错误的响应体按 `ApiError(1000)` 拒绝并保留 `request_id`；
  会话过期跳转挪进 catch（抛出的 401 也会触发）。
- **首页组件**：三处签到入口共用提交锁；签到 / 补签后 `after_attendance=1`
  主库回读；UTC+8 跨日刷新；加载失败显示重试而不是「加载中」；最新资源按
  `created` 显式排序、12 条带名字；海报飘带（`PosterRibbon` / 生成式兜底）
  换成常显名字 + 体积 + 做种数的 `HomeLatest`；最近浏览与引导状态按会员 id
  隔离； shoutbox 草稿失败不丢、表情面板独立 Esc / 焦点。
- **触控 / 可读性 / 街机皮肤**：28 个样式文件；新 `pt-tasks.css`
  （H&R / 合同 / 帮助 / 我的 / 绩效 / 我的种子的共用任务头）；
  `components/ui/loading-label.tsx` + 11 个 `loading.tsx` 的骨架本地化标签；
  种子详情页规格在标题下、页签 `role=tab` + 方向键、`library-return.tsx`
  回列表还原筛选、新 `torrent-bookmark.tsx`（`PUT /torrents/:id/bookmark`）；
  **街机「pro」皮肤**：`arcade-pro{,-games,-lounge,-stage}.css`（3018 行），
  `games/layout.tsx` 挂 `pro-arcade`，新 `game/scene-lounge.tsx`、
  `game/pet-avatar.tsx`，7 个游戏页重写；游戏大厅去掉 `.gc-quick` 五格快捷行
  与独立的外链行（链接挪进页脚）。
- **斗地主**：叫分阶段从首个叫分者座位开始（此前写死 0）；加倍阶段按 3 次
  `double` 事件结束（此前 `turn == 2`）；残局自动出牌在轮到对手时先跑 AI 段、
  空手按真 pass 处理、托管着法同步到两个镜像视图（此前对端会卡在 `Double`）。

### 门禁与基线

- `design_guard.mjs` 的 `<PageHeader` 判定改为行尾也算（`(?=[\s>]|$)`）：
  开标签独占一行是多行 JSX 的惯用写法，LF 检出下原正则匹配不到，报
  `appeals` / `help` 两页「h1 消失」。本机工作区是 CRLF，`\r` 被 `\s` 吃掉
  所以本机绿、CI 红——这是 dev.36 作废的原因。
- 门禁修复：`validation_details.tsv` 补 5 条新校验文案（zh / zh-TW / en）；
  `cargo fmt` 4 文件 6 处；`scripts/theme_tokens.json` 重导（源指纹
  `5afc889b → 6e123564`，30 档 × 102 令牌逐值零变化）。
- `ui_review_baseline.json`：`<FormField` 8 → 7（注册验证码字段改为手写
  `ui-field`，`aria-describedby` 同时指向题面与错误节点，a11y 属性齐全）；
  `ConfirmDialog` 109 → 105（付费下载确认框去重进共享 hook、应求确认去重进
  `request-actions.tsx`；全站原生 `confirm()` 0 处）。两条都是计数下降、
  下限收紧，不是放宽。
- 债务净减少：触摸目标基线 320 → 16（7 文件）；小字号 166 → 152；硬编码串
  14619 → 14599；行数债条目 599 → 584；design palette 554 → 547。
  `design_guard` 的 `h1First` 规则接受 `<PageHeader>` 用法。

### 文档

- 13 份审查 / 验收报告入库（`docs/ux/`：Apple HIG 九轮、IA 审计、全产品 /
  首页专项验收）。`docs/ops/` 与 `docs/webmaster/` 四篇去掉真实主机名 / 域名
  示例，`security.md` 补高权限强制 2FA、`COOKIE_SECURE`、自助解封令牌等行，
  `upgrade.md` 新增「版本号与镜像」一节。

### 验证

- 本机镜像 CI：`cargo fmt --check` / `cargo check --workspace --all-targets` /
  `cargo test --workspace`（6 套件 1158 过 / 0 失败）全过；`tsc --noEmit` 0 错；
  `eslint` 0 错（49 警告全在本批未触碰的文件）；vitest **248 文件全过**
  （含 21 个新测试文件）；`next build` 成功；仓库门禁批 **41/41**。
- `clippy -D warnings` 50 条全部在本批未触碰的文件（CI 对 clippy 为信息性）。

## [0.5.25-dev.35] - 2026-12-27

定位：**系统告警状态拆分（0582 / 0583）+ `/mail` 告警筛选接回 + 工单写口
门禁加固**。api / web 必升，worker 同批切换；**含 2 个迁移**。

### 0582 / 0583：系统告警独立状态 `alert_state`

- 告警此前借用 `answered` 表达归档，而 `answered` 同时是用户来信工单状态
  （`ticket_status>=2`）的物化投影——两套语义共用一列。0582 把告警状态拆到
  独立列 `alert_state`（0=待处理，1=已归档），按告警行旧的 `answered=1` 回填。
- 0583 退役 0577 的旧告警索引 `idx_staffmessages_alert_category`、清零告警行
  遗留的 `answered` / `ticket_status`，并加 CHECK 钉死两个域（用户来信
  `alert_state=0`；告警 `answered=0 AND ticket_status=0`）。
- 应用层只允许 `repo/staff_ticket.rs::archive_alerts_many` 写 `alert_state`，
  `staffmsg_write_guard` 与 `answered` / `ticket_status` 同守。
- **上线约束**：只有 api 在启动时跑迁移，worker / tracker 不跑；会向告警行写
  旧状态列的写口只有 api 与 worker，`update.sh` 默认清单一次切换全部服务，
  没有新旧二进制混跑窗口。0583 之后不要回滚到 0582 之前的二进制。
- 迁移冻结基线登记 0582 / 0583；契约测试 11 项（含 0583 不误删用户来信
  索引）。

### `/mail` 系统告警：状态 + 分类筛选，旧深链原样带入

- 新参数 `/mail?v=alerts&state=0|1|all&cat=cheat|traffic|infra|torrent|security|other`；
  缺省 `state=0`（待处理）不写 URL。旧别名 `answered=0|1|all` 仍可解析。
- 旧 `/staffbox?view=alerts&answered=…&cat=…` 深链映射为
  `/mail?v=alerts&state=…&cat=…`，不再降级提示。
- 新增 `components/mail/alerts-filter.ts`（解析 / 查询串 / `fetchAllAlertPages`）
  与 `components/mail/mail-alert-filters.tsx`（状态页签 + 分类 chips）。
- 告警总数与各分类计数改读响应头 `X-Total-Count` / `X-Facets`，按总数翻完
  所有页；不再用 `rows.length` 当总数或分类数。
- 列表未读按 `alert_state` 判；已归档告警的「归档」按钮禁用；归档数为 0
  不再弹「已归档 0 条」。切换视图时清空告警筛选参数。
- 拆出 `components/mail/mail-state-types.ts` 保持 `use-mail-state.ts` 在行数
  门禁内。

### 工单写口门禁加固

- `staffmsg_write_guard.mjs`：对 `answered` / `ticket_status` / `alert_state`
  赋值的拦截补上大小写、跨行、无 WHERE 的 UPDATE、同一条 UPDATE 里多列的
  后续赋值；白名单写死在脚本内。新增 `--selftest` 红/绿夹具（拆在
  `staffmsg_write_guard_cases.mjs`，10 例）。

### 验证

- mail / staffbox 测试 23 个文件、167 项全过（新增 `mail-alert-filters.test.tsx`）；
  `tsc --noEmit` 通过；改动文件 ESLint 通过。
- `cargo test -p flux-api staff_ticket::tests`：11 项通过。
- `line_limit_guard` 3290 文件全绿（基线 586 条）；写口门禁 10 例 + 1096 文件；
  i18n 门禁通过。

## [0.5.25-dev.34] - 2026-12-25

定位：**一处顶栏图标 + 一处仓库卫生**。只改 web；api / worker / tracker
只有版本号，**无迁移**。web 必升；其余三个服务可按常规一起升。

### 顶栏「快速导航」改用 ⌘ 图标

- 顶栏上并排的两个放大镜按钮其实是两个不同的入口，只是图标撞了：
  左边 `GlobalSearch` 搜**内容**（种子 / 论坛主题，走接口）；右边
  `CommandPalette` + `Ctrl K` 搜**入口**（页面导航，纯本地）。命令面板当初
  拿 `search` 图标，是因为图标库 94 个图标里没有表达「命令 / 导航」的。
  两个同图标并排，用户看不出区别，只会觉得重复。
- 右边按钮改用 **⌘**（新增 `components/command-glyph.tsx`，四个 2.5 半径的
  270° 环 + 四条连杆，描边外缘贴 2px 安全区；线重与 `<Icon>` 一致）。
  面板内的输入框仍是放大镜；该按钮在 ≤1024px 与触屏隐藏，手机不受影响。
- 图标没有进 `icon-paths.tsx`：那张表行数与超宽两项基线都已贴顶（只许瘦
  不许胖），做法与 `mail-controls.tsx` 的旗帜一致——在用处单独画。

### 清掉设计门禁基线的 12 个悬空条目

- `design_guard_baseline.json` 以「文件 + 行号」登记存量豁免。12 个文件
  早已删除，它们的条目永远匹配不到任何代码，只是让基线数字与实际命中
  对不上（palette 基线 571 vs 命中 551）。
- 纯文本删除 96 行，其余 821 个条目逐字节不动、键序不变。palette 基线
  571 → 554、color 777 → 776——方向是变小，没有抬高任何基线。
- 反向对照：往存活文件注入一个真的语义色类，门禁立刻红，还原后绿——
  清理没有削弱拦截能力。

### 验证

- 本机按 CI web job 逐步镜像执行：pre-build **25 项** + Rust job 中不依赖
  本机编译器的 **12 项** 全过，另加 `Next build` 与 tsc。
  `cargo check / test / clippy` 本机编译器不可用，交 CI（本版无 Rust 源码
  改动）。
- 图标光栅实测：四个环墨量 1759 / 1759 / 1758 / 1761，四条连杆 700 × 4，
  中心镂空，外接框 2..22。
- 浏览器实测（生产构建）：⌘K 按钮带 ⌘ 路径、无放大镜圆圈，与内容搜索
  放大镜同行相邻、尺寸不变；点开面板焦点落输入框，Esc 关闭后焦点回到
  按钮；点放大镜打开的是内容搜索弹窗，两者互不干扰。

## [0.5.25-dev.33] - 2026-12-25

定位：**页面体验批**（三处站长反馈）+ **发布链机制修复**。只改 web 与
CI；api / worker / tracker 只有版本号，**无迁移**。web 必升；其余三个
服务可按常规一起升。

### 教育资源页：接入资源库同款工具条

- `/education` 的列表此前写死「卡片 × 每页 20」，没有视图切换、每页条数
  与列设置（保种区 / 拯救区在 2026-11-29 已按「与资源库同款」补齐，本页
  当时未一起改）。现接入同一套共用部件：**列表 / 卡片 / 海报墙**、
  **每页 20 / 50 / 100**、**列设置**（列表视图下）。
- **缺省保持卡片 × 20**，与改动前的观感一致；缺省值不写进 URL，页面
  地址不变。视图与条数写进 URL（`view` / `limit`），可分享、可回退。
- 切换视图 / 条数、点「搜索」、点「全部清除」、翻页时，学段 / 年级 /
  科目 / 搜索词与展示态互不丢失。
- 作品聚合与「仅官种」两个轴**不接**：本页没有作品聚合端点，官种走学段
  体系——与保种区 / 拯救区同一取舍。
- 四语文案全部复用资源库既有键，未新增字典键。

### 拯救区：去掉搜索框上方的「关键词」字样

- `/resurrections` 筛选条的搜索框不再显示「关键词」标签，只保留占位
  文案「搜索标题或简介」；以 `aria-label` 保留可访问名称。
- 保种区（`/preserve`）的同名标签**未改动**（两处共用一个字典键，只改了
  拯救区的渲染）。实测输入框宽高逐像素不变，筛选条整体矮 23.4px。

### 求种区：搜索框从页底挪到筛选行最右

- `/requests` 的搜索此前在页面**最底部**（照搬参考站旧布局），与筛选
  按钮隔了整张表，要滚到底才能搜。现挪到筛选行末尾：宽屏与「添加求种 /
  查看所有 / …」同一行并伸到行尾；放不下时整块换行并撑满，右边缘始终
  与筛选行对齐——不靠断点，各宽度连续。
- 页底只留「1 - N」条数计数。搜索仍是 400ms 防抖 + URL 同步
  （`?finished=…&search=…`），切筛选按钮时搜索词保留，行为与改动前一致。
- 搜索框补 `type="search"` 与 `aria-label`（原先是无名称的裸输入框）。
- `request-board.tsx` 行数持平基线（359），未抬基线。
- 顺带重导 `scripts/theme_tokens.json`：壁纸对比度门禁的源指纹覆盖整个
  `app/styles/`，改了 `requests.css` 即过期。重导前后 **3060 个令牌值
  逐项一致**，该文件只变指纹一行。

### 发布链：镜像构建改为 `build-test` 成功后才触发

- 此前 `publish-images` 由 tag push **直接触发、不依赖 `build-test`**：
  门禁红了镜像照样构建并发出去。dev.10 / dev.16 / dev.31 三次都是
  「先打 tag、后看 CI」，dev.31 只能抢在 manifest 合并前取消再删 tag。
- 现改为结构性依赖：`build-test` 在 `rust` + `web` 都成功后才产出
  `release-tag` artifact（`git tag --points-at` 找出指向该提交的 `v*`
  tag）；`publish-images` 由 `build-test` 的 `workflow_run` 触发，新增
  `resolve` job 先查后下取 tag，取不到就让下游全部跳过；四个镜像的
  manifest 全部合并成功后由 `release-handoff` 交接给 `release-automation`
  建 Release。「tag 指向的提交必须先在 master 上过 `build-test`」从此
  是机制保证，不再靠人记住顺序。
- **本版即这套机制的首次真实运行。** 手动发布通道 `workflow_dispatch`
  保留。
- 仍需注意：`workflow_run` 事件下 `GITHUB_REF` / `GITHUB_SHA` /
  `GITHUB_REF_NAME` 都解析成默认分支，tag 与提交只能由 artifact 传入。

### 验证

- 本机按 CI web job 逐步镜像执行 **30 项全过**（含 `Next build`
  62/62 静态页、`design_guard`、i18n / 简繁异体守卫）；Rust job 中不依赖
  本机编译器的 **12 项全过**（`cargo fmt`、迁移冻结、OpenAPI 覆盖等）。
  求种区改动后重跑受影响的 11 项（行数行宽、设计 / 覆盖率 / 五问、
  点击目标、小字、浅色 / 深色 / 壁纸对比度、仓库卫生）全过。
  `cargo check / test / clippy` 本机编译器不可用，交 CI（本版无 Rust
  源码改动）。
- 拯救区改动浏览器实测：1280 / 390 / 360 / 320 四档宽度，输入框尺寸与
  改动前逐像素一致。
- 求种区改动浏览器实测：1280 / 1024 / 900 / 800 / 768 / 700 / 390 / 320
  八档宽度，搜索框在筛选行内且右边缘逐档对齐；1280 / 1024 与筛选按钮
  同行，其余换行撑满；真实输入后 URL 同步 `search=`，切筛选按钮后
  搜索词保留；390 宽无横向溢出。
- **教育资源页未做浏览器实测**：本地栈站型为 `ebook` 且无教育分类树，
  该页在本地按设计返回 404。本版上线后在生产站补测，结论另记。

## [0.5.25-dev.32] - 2026-12-25

定位：**发版前审查修复批**（覆盖 dev.16 → dev.30 的已发布改动）+ 两处
工具修复。改 api + worker + web；tracker 只有版本号。**带迁移 0581**
（水位线 0580 → 0581）。**api + worker + web 必升，且必须同版**——0581 的
触发器与 worker 读写的新列互相依赖，单升一端会出错。

> 本版原编号 dev.31：镜像构建到一半时 CI 的 `design_guard` 报红（后台
> 弹窗化那批有 25 处语义色类按行号基线被记为新增），已取消发布、镜像
> 未合并、两站未升级，tag 已删除。随后修正门禁并以 dev.32 重发，内容
> 即本节。

### 迁移 0581：自助解封令牌生命周期 + 风险通知闩

- `users` 新增触发器 `trg_users_self_unban_token_status`：任何对
  `status` 的写入（管理员恢复 / 再封、批量与 worker 路径、同状态重写）
  都会焚掉旧的解封令牌，核销入口不再留下可用凭据。迁移开头先清掉已
  过期的存量令牌。
- `user_risk_scores` 新增列 `notified_band`（`text NOT NULL DEFAULT
  'none'`），按现有 `band` 回填——风险档位通知的滞回状态从此独立存储。
- **上线前存量（两站实测）**：解封令牌 0 枚（触发器不会焚掉任何人的
  凭据）；主站 1669 条风险行全部为 `none` 档（回填后无通知洪峰）。

### 信箱 / 开放 API

- **草稿串会话**：写信、新建工单、举报弹窗按会话 / 工单实体的 `key`
  重挂——A 的草稿、在途发送的回包不再写进 B 的草稿。提交中禁止关闭与
  取消。
- **迟到请求覆盖当前视图**：删除 / 发送等旧动作完成后不再把导航倒回
  旧页、不再把旧视图数据写回；「已发送」视图内发信与转发后刷新列表。
- **会话分页**：`/messages/with`、`/messages/staff?with` 补 `offset`；
  前端循环取全量并去重（25 页上限），全量加载后一次标记所有跨页未读，
  按服务端 `updated` 计数；超大截断有明确提示。
- **显示与语义**：会话内消息按时间升序；thread 计数由实际行计算；通知
  与全部私信、勾选批量已读拆分文案与成功提示；员工权限改用
  `/me/badges` 的权限结果而不是只看 `class_id`；`/staffbox` 旧深链补齐
  `pm → replies`、`status → f` 与 alerts 降级提示。
- **工单状态**：没有真实答复的状态变更（关闭、置已答复、重开）不刷新
  `last_answer_at / answered_by`；存在未答复追问时不吞掉 `note_pending`。
- **未读口径**：`/messages/inbox` 的 SELECT 与 COUNT 补上自发自收过滤；
  `X-Has-More` 改按 `offset + returned < total` 计算。

### API / Worker：数据一致性

- **自助解封核销**：改为按 token 哈希一条条件 `UPDATE … RETURNING id`，
  移除「先查 uid 再核销」的入口。
- **清空流量并发双扣**：`clear_user_traffic` 先拿与 worker 点刷同一把
  `announce:user_flush` 事务级咨询锁，再锁用户行、在新语句里读最新权威
  值。修复前两个并发 clear 各写一条 `-amount`，合计扣两倍。
- **风险广播滞回**：档位通知改用独立的 `notified_band` 闩（+4 / −4 死区），
  不再拿展示档位当通知历史——此前第一 Tick 越线后就丢掉记忆。
  退出评分归零时闩一并清零。
- **Speed 告警**：去掉 `alarm.max(credit)` 与 `held > 0` 的前置条件，按
  原始增量 / 真实秒数与独立告警线判定。
- **BitThief**：去掉 leecher 侧 `connectable = 1` 的错误要求（保留 seeder
  侧）；默认未测值不据此自动重罚。
- **作弊事件折叠**：`GET /admin/cheat-events` 新增 `grouped = 1`，待办
  返回全部匹配事件及真实 `total`；`user_id = 0` 的系统事件按 agent 分组，
  不渲染 `/users/0`。修复单个用户 50 行把其他用户全部挤出页的问题。
- **`risk_retire`**：`shadow_breakdown` 为 NULL 的行归零时备注整条丢失
  （`NULL || jsonb` 仍是 NULL），加 `COALESCE` 兜底。

### 头像框权益：删除守卫

管理员删框、素材包导入 / 回滚时，若存在有效 `user_dressups`（含已购买
未佩戴、未过期）则整体拒绝并列出被阻挡的用户数；先锁 frame / SKU 再
校验。上线前主站只读核对：价格不一致 0、孤立展示列 0、过期装扮权益 0、
重复 active SKU 映射 0——未改已应用的 0580，未做回填。

### 后台弹窗化与页面

勋章、道具、头衔、任务、Tracker、考试、抽奖、街机、员工安全工具等
后台表单改为弹窗；弹窗保存后焦点归还触发钮；勋章上传带会话 token 与
中止控制。保种区 / 拯救区：手机端英文标题与主数字重叠、320px 搜索框被
压窄、种源接力链接的可读文案已修。

### 工具

- `scripts/pt_ci_migration_chain.py`：每条迁移各自包进一个事务（与 sqlx
  同口径，`-- no-transaction` 开头的迁移除外）。此前用非事务 psql 灌库，
  0580 的 `CREATE TEMP TABLE … ON COMMIT DROP` 建完即销毁，门禁在 0580
  处假红。
- **设计门禁**：后台弹窗化新加的 6 处提示框（`bg-sky-soft`）改为
  `bg-[var(--sky-soft)]`（同一个变量，明暗主题照常跟随，视觉不变）；
  其余 19 处是拆件后行号平移，`design_guard --touch` 定向重新对位 10 个
  文件。基线 palette 总数 **571 → 571**，未抬高。
- `packageManager` **pnpm 12.3.4 → 12.10.0**：修 GHSA-jg5c-8mvg-5wph
  （pnpm < 12.10.0 global-virtual-store 路径穿越，critical）。CI 的
  `pnpm audit` 因此转绿；`apps/web` 的生产依赖本身无通报。

### 验证

- 实库（一次性 PG 16.15，与生产启动同一条 `sqlx::migrate::Migrator`）：
  0001 → 0581 **568 / 568**，台账 `all_success = true`。
- 新增 `#[ignore]` 实库用例 **10 / 10**：`self_unban` 4、`user_traffic`
  2、头像框删除守卫 2、`risk_retire` 1、worker 共享锁 1。负控：禁用
  0581 触发器 → 用例红；`risk_retire` 还原为修复前语句 → 用例红。
- `cargo test --workspace`：**1145 passed / 0 failed**（api 830、shared 47、
  tracker 123、worker 145；Docker 卷内编译）；web `tsc --noEmit` 通过、
  vitest 全量 1272 例通过。
- CI `build-test` 的 web job 共 22 个检查步骤，本机按 workflow 原样逐条
  执行 **23 / 23 通过**（含 `Next build` 62/62 静态页、`design_guard`、
  RSC 边界、路由清单、分层、UI 设计 / 五问 / 覆盖率、主题对比度）。

### 已知未修（沿用上一批的结论）

- 已应用的 0579 回填不可重跑：它无法区分「发件人删除的 `saved = 0`」
  与「未开启保存的 `saved = 0`」，已回填的 933 行是既成数据，是否撤回
  待产品决策。
- 头像框两个放大场景留后续：多条 active SKU 时选到首个售罄行；默认
  `connectable = 1` 与「已实测可达」未完全分离。当前生产无受影响数据。
- `nearcap` 的 `uploaded = 0` 长尾召回取舍保留（低误报版本）。

## [0.5.25-dev.30] - 2026-12-24

定位：**开放 API 未读列表口径修复**（dev.29 发版后端到端实测时发现）。
只改 api 一个文件；web / worker / tracker 源码无改动，无迁移（水位线仍为
0580）。**api 必升**。

### 现象

dev.29 上线后用临时令牌对开放 API 做端到端实测：同一令牌、同一时刻，
`/open/me/overview` 报 `unread_messages = 22`，`/open/me/messages?unread=1`
却返回 `total = 140`。差的 118 封全是 `location = 0`——**用户已经删掉的
信**。dev.29 只把这个列表的判据从 `read_at` 换成了 `unread`，没把
`location` / `folder` / 自发自收条件补上。依赖开放 API 的工具（Prowlarr、
移动壳、自写脚本）因此会一直看到已删除的「未读」，且永远消不掉。

另外列表每一项的 `"unread"` 字段仍按 `read_at.is_none()` 算：`unread = true`
但 `read_at` 已写的行会被列进未读列表却标 `false`（主站 2,331 行，
涉及 87 个持令牌用户）。

### 修法

- 未读谓词提成常量 `UNREAD_PRED`，`/open/me/overview` 与
  `/open/me/messages?unread=1` 共用同一份——两处各写一套正是成因。
- `me_messages` 多取一列 `m.unread`，项字段 `"unread"` 用它的真值。
- 两个无库单测：谓词四要件（`unread` / `location` / `folder` / 自发自收与
  通知）缺一即红；谓词里不得出现 `read_at`。

### 验证

- 生产数据（主站）：探针用户列表 140 → **22**，与 overview 一致；同一谓词
  在两处逐用户比对，不一致 **0**；受影响的持有效令牌用户 **111 人**，
  共 879 封被多列出的信。
- `cargo test --workspace` 1129 passed / 0 failed（api 817，+2）。

## [0.5.25-dev.29] - 2026-12-24

定位：两批合发——**信箱（/mail）分页与未读口径修复**、**保种区页面改版**。
改 api + web；worker / tracker 无改动，**无新迁移**（水位线仍为 0580）。
api + web 两端必升。

### 信箱：分页与未读口径

- **列表分页**：私信 / 会话 / 通知 / 工单 / 员工队列改为服务端分页，列表与
  计数同口径。跨页批量操作（全选、全部已读）由前端 `fetch-all.ts` 续拉，
  有页数上限（50 页）与「本页零新增即停」两道闸。
- **未读判据统一**为 `unread AND location = 1 AND folder IS NULL`，并排除
  自发自收的行（`sender_id IS DISTINCT FROM receiver_id`，系统通知的
  `sender_id` 为空、靠 `kind IS NOT NULL` 保留）。此前各入口各写一套：
  有的看 `unread`、有的看 `read_at IS NULL`，红点与列表对不上。
  `read_at` 只是展示用的已读时间——生产库里有 2,331 行 `unread = true`
  但 `read_at` 已写，两列并不等价。
- **开放 API 同步修正**：`/open/me/overview` 的未读数与
  `/open/me/messages?unread=1` 原先按 `read_at IS NULL` 判，与站内不一致，
  影响 2,875 个用户。**（`/open/me/messages` 的列表口径在 dev.30 才完全
  对齐，见上一节。）**
- **文件夹语义**：自定义文件夹里的私信不再混入会话视图。会话按对方聚合，
  文件夹是按封归档，两者混排会让同一个人的对话被拆散。
  （主站现有 0 行在自定义文件夹里，无存量影响。）
- **并发**：置已读 / 删除 / 移动改用 `FOR UPDATE` 行锁 + `clock_timestamp()`，
  批量操作与单条操作并发时不再丢更新。
- **工单**：`answered_by` 落库（谁答复的）；指派「未改不发」——后端把空串
  当清指派，只改优先级时不能把指派悄悄清掉。
- **发信限流**改为原子占位（`message_flood.rs`），并发写信不再超发。
- **删除计数**：后端对不存在 / 已删的 id 只回 `{deleted: 0}`，前端不再把
  「已删除 0 封」当成功提示。
- 论坛帖子被编辑后的通知落 `kind = 'system'`（此前落成私信，混进会话）。
- 拆件：发信入库逻辑独立为 `community_http/message_compose.rs`。

### 信箱：发版前审查修掉的 4 处前端缺陷

- 写操作（删除 / 移动 / 标已读）后重拉列表会清空数据源，**阅读窗格随之
  卸载，正在写的回复草稿丢失**。改为静默重拉，窗格不卸载。
- 员工侧工单的追问（`staffmessage_notes`）拉取失败时被写成空数组，
  **「加载失败」显示成「没有追问」**。改为复用会员侧同一个 hook，失败
  给重试按钮。
- 单条删除失败时阅读窗格仍然被关掉。改为删除成功后才关。
- `mail-read-staff.tsx` 改为复用 `useTicketNotes`（313 → 300 行）。

### 保种区页面改版

- 新增英雄区（`preserve-hero.tsx`）：在区 / 保种中 / 今日进出四个数字 +
  三步流程说明 + 可折叠的完整规则；样式独立为 `preserve-stage.css`。
- 筛选器抽成 `_parts/preserve-filter.tsx`（`page.tsx` 330 → 249 行）。
- 两处写死的中文（接力卡标签、`N 项条件已生效`）补进四语字典
  （`preserve.rescueTag` / `preserve.filtersActive`）——此前日 / 英 / 繁
  用户看到的是中文。
- 5 处 11px / 10px 字号对齐到 12px：都是手机断点把桌面态 12px 再缩小的
  规则（步骤编号、eyebrow 标签、接力卡副标），手机上反而比桌面小。
- `theme_tokens.json` 重导：新增样式文件改变了源指纹，**3,060 个令牌值
  零变化**（仅指纹更新）。

### 迁移冻结基线补登记

- `0578_staffmessage_notes.sql`、`0579_pm_sender_visibility.sql` 随 dev.27
  上线时未登记冻结值（合并时只登记了 0580）。本次补上；登记值与两个生产站
  `_sqlx_migrations.checksum` 及 git blob 逐字符一致。
- 0579 的回填**已随 dev.27 执行**：主站 933 行真私信 `saved` 0 → 1
  （百灵站无私信，0 行）。回填条件此刻命中 0 行。是否撤回这批回填仍待
  产品决策，本次未改动。

### 测试 / 门禁

- cargo test --workspace：1127 passed / 0 failed（api 815、worker 142、
  tracker 123 等）；web vitest 1151 passed / 1 failed（既有的
  `ia-nav-optimize` ⌘K「举报」用例，与本批无关）；tsc 通过。
- 行数 / 行宽 / 小字 / i18n / design / layer / wallpaper-contrast /
  migrations-frozen 门禁全部通过。小字门禁回到基线（css 159），
  冻结门禁未登记数 2 → 0。
- `audit_migration_checksums.py` 本机因 Docker 未启动未执行；替代核验：
  两站库内 checksum 与 git blob 对拍（见上）。

## [0.5.25-dev.28] - 2026-12-24

定位：**反作弊风险评分「退出评分即冻结」缺陷修复**。只改 worker；
api / web / tracker 无改动，无迁移。

### 根因

- `risk_score.rs` 的重算只覆盖 `class_id < 90 AND status < 2` 的账号（职员 /
  停权 / 墓碑不评分，方向是对的），但那个筛选是「JOIN users 之后整体过滤」：
  账号一旦退出可评分集合就从结果里消失，**既不算分，也不走归零路径**。
  「被打出高分 → 之后升为管理组」的人因此分数永久冻结在升职前那一刻。
- 线上实例（主站）：2026-11 ghost 误报洪水期 11 个当时的普通用户被打出
  25~94 分（含 94 分 critical、62 分 high 两人，其中一人是站长），之后陆续
  升为管理组，观察名单挂了一个多月；此刻存活证据全是 0、应得分全是 0。
- 历史 3,460 条「风险评分档位变化」告警是误报洪水期进出观察名单的回响；
  当前正常用户带分的只有 1 人（abolande 19 分，证据真实：零上传 +
  不可连接 + 从未下完）。

### 修法

- 新增 `jobs/risk_retire.rs`：每轮评分前先把退出评分账号的残留分归零
  （`user_risk_scores` + `cheat_shadow_scores` 镜像行，并清 `would_open`）。
  不发档位广播——这是纠正陈旧数据，不是档位事件；幂等，两张表各自用谓词
  不依赖对方执行结果。`SCORING_FILTER` 常量唯一真值源（定义在
  `risk_retire.rs`，`risk_score.rs` 引用），`EXCLUDED` 是其反面，单测机械
  比对两者（阈值改动即红）。
- 拆件：`risk_score.rs` 的脏用户聚合 SQL 搬到 `risk_score/query.rs`；
  行数基线 421 → 384 同步下调。
- 线上处置（主站，已备份）：11 行冻结分归零（备份表
  `_fix_risk_frozen_20261224_scores` / `_shadow`），观察名单 4 → **0**、
  `would_open` 3 → **0**；审计两条，哈希链完好。
- 测试 / 门禁：worker 142 passed（+2）；cargo test --workspace 1125 passed
  / 0 failed；负控已验（阈值改 100 即红）。

## [0.5.25-dev.27] - 2026-12-24

定位：五个功能批合发——**头像框权益链路重做（迁移 0580）**、教育资源库、
保种区 RSS、拯救区改版、信箱/顶栏未读收口。**带迁移 0580；api + web 两端必升**
（0580 与购买/佩戴在 api，页面在 web）；worker / tracker 无改动。

### 头像框（迁移 0580）

- **头像框有独立槽位**，可以叠在静态或动态头像上——此前两者共用 `avatar`
  槽，戴了动态头像的人再戴框会把头像顶掉。槽位互斥改到数据库触发器
  （`dressup_one_per_slot`，按 `kind` 判头像框槽，不再依赖 SKU 的 `slot` 配置）。
- **购买 / 佩戴 / 摘下走同一条事务**，同一把用户行锁串行：佩戴未拥有的框
  会就地下单（订单 + 流水 + 权益一气呵成，没有给 worker 重试的中间态）；
  已拥有同款再买被拦（「你已拥有该装扮，无需重复购买」）。通用商店购买口
  对头像框分流到新链路，且**只许买一件**。
- **头像框与商店 SKU 自动对账**：后台新建框 / 改价 → 触发器自动补 SKU、同步
  价格（已下架的 SKU 保持下架）。
- **旧端点的购买补发权益**：此前旧 `/avatar-frames` 购买口只扣款、只写展示列，
  **不写 `user_dressups`**——主站有 2 人（bonech、風萧萧兮）买了框却查不到
  拥有记录。迁移按流水特征回填。百灵站无头像框数据，迁移为空操作。
- **展示只认有效权益**（视图 `worn_avatar_frames`）：`/me`、`/users/{id}`、
  排行榜三处读点改读该视图。**线上影响（主站，升级后实测）**：12 个
  「展示列有框」的用户**全部保留**，无一人框消失。迁移的佩戴回填看的是
  「有没有该框的有效权益」，不看旧的佩戴标记——所以 5 个旧佩戴标记为
  false 的用户（clayton / vilage / 54771314 / leeting / cccccc）也保留了框；
  他们都有付费权益。其中 4 人同时戴着动态头像，这正是本版「框可叠在动态
  头像上」要支持组合。旧端点购买者（bonech / 風萧萧兮）的权益行已补上。
- 彩虹描边款换新 CSS（只替换未被改过的出厂种子）。

### 教育资源库

- 新路由 **`/education`**：按学段 / 年级 / 学科浏览教育资源，顶栏一级入口带
  三级下拉。入口显隐跟随教育分类是否存在（综合站导入了教育子分类也会出现；
  电子书站不出现）。`site-profile` 新增分类 `key` 与 `torrent_dicts.education_grades`。
- 分类与字典读取下沉 `repo/categories.rs`（分层宪法 ①：H 层不再内联 SQL）；
  字典读取失败由静默变空改为向上报错。

### 保种区 RSS

- 保种区一键生成专属 RSS 链接（`/rss/tokens` + `preserve=1&showrows=200`），
  链接可复制。

### 拯救区

- 复活页改版：「我的认领」拆成独立区块，三种视图（表格 / 卡片 / 海报）都能
  直接认领；越界页码纠正到最后一页；搜索接入。
- 列表与计数统一走同一筛选（过审 + 未占用复活槽 + 搜索词），后端下发
  `can_claim`（发布者本人不能认领自己的种）。

### 信箱 / 顶栏

- 顶栏未读数与「我」的资料拆成独立 hook（`use-menu-unread` / `use-user-menu-me`），
  `user-menu.tsx` 327 → 门禁线以下。`/me/badges` 新增 `notices_unread`（未读里
  通知占多少），私信侧栏徽标 = 未读 − 通知。
- **通知判定口径统一**：`is_system` = `sender_id IS NULL OR kind IS NOT NULL`
  （与 0579 的发现一致：生产的广播 / 通知带 `kind`，真私信 `kind` 为 NULL）。
  「全部已读」分私信 / 通知两档。
- 已发送列表按会话展示时带阅读状态（对方来信 · 已读 / 未读）。

### 后端校验串 i18n

- 新增 5 条进 `validation_details.tsv`（zh-CN / zh-TW / en）：已拥有装扮、
  头像框限购一件、订单处理中、动态头像未配图、订单键已用。

### 发版前审查与门禁清偿

- 两路并行审查（后端 + 迁移 / 前端）共提约 20 条，用代码与生产数据逐条复核：
  **阻塞项 0**。被推翻的初判：已发送会话「对方来信」前缀（有意的消歧，非写反）、
  `/education` 缺模块门控（教育库是分类投影，与导航入口同条件）。迁移的
  回填查询在生产实测 **146 ms**（286 万行流水，分区裁剪 + 并行扫描），
  远低于 1 分钟 `statement_timeout`。
- 门禁清偿：`profile_bits.rs` SQL 下沉 repo（`layer_guard` 11 → 5 处）；
  `/education` 补 `loading.tsx`（路由加载态 73/73）；5 条校验串进表
  （已译 415 → 420）；主题令牌表重导（指纹随 css 改动更新，**令牌值 0 变化**）；
  i18n / design 两处基线为行号平移的假红，定向跟随（条数不变）。
- 生产库已应用迁移 checksum 核对：两站 566/566 一致。

## [0.5.25-dev.26] - 2026-12-24

定位：**反作弊 reset / nearcap 误报根治**。站长反馈「作弊者信箱人太多、
误判居多」——用生产数据逐类反推，待办 125 行里 124 行是误判。本版只改
worker；api / web / tracker 无改动，无迁移。

### 判据修正

- **reset 留痕要有证据**（95 条待办，误判率 ≈100%）：`anchor_for` 把「读数
  下降到近零且 24h 内第二次」也判成 refused，和真搬基线（800 GiB→500 GiB）
  共用同一条留痕。前者是客户端累计读数在 0/非零之间抖动（qBittorrent
  辅种 / recheck 的常态）——95 条里 94 条「认可过重置」、83 条此刻读数双侧
  为 0，没有一条在吃增量。现在频次闸拒绝时只有「上报值本身 > RESET_ACCEPT」
  才留痕；锚点钉死 + 按 0 入账的防线照常。
- **nearcap 加「零上传」必要条件**（11 条待办，10 条误判）：「汇报间隔贴
  容忍上限」单独不构成假做种证据——命中者 10 颗在做种 8 颗有真实上传。
  临时挂盘的本质是「声称做种却从不喂人」，有上传的就是真做种。全站只剩
  1 条（零上传 + 从未下完 + 不可连接）。

### 线上处置

- 主站 124 行已证实的误报标记 fp 并备份到 `_cleanup_ce_20261224`；待办
  **125 → 1**。百灵待办本为 0。
- 回滚：`UPDATE cheat_events ce SET resolved_at=NULL, false_positive=NULL
  FROM _cleanup_ce_20261224 b WHERE ce.id=b.id`。

### 测试 / 门禁

- worker 140 passed（+4 reset 判据单测：正常路径不记 / 真搬基线记 /
  频次闸近零不记 / 频次闸大值记）；行数门禁绿（`ledger_guard.rs` 293）。

## [0.5.25-dev.25] - 2026-12-24

定位：两批——**反作弊 speed 留痕误报根治 + 作弊事件按用户折叠**（cf66c33e +
审查修复 a9f1118c）；**信箱 IA v2.5 私信会话化 + v2.6 举报进信箱**（0b618e39 +
审查修复 18c9c8d3）。**带迁移 0579**；**api + web + worker 三端都要升**
（0579 与会话接口在 api；折叠与信箱在 web；speed 判据在 worker）；tracker 无改动。

### 反作弊

- **speed 留痕改按告警线判定**：旧判据「入账钳制 held>0 即记」把两条线混为
  一谈——`traffic_credit_max_bps × secs_cap` 是防沉默铸币的**入账**防线，
  被它扣留一截是正常工作；`speed_alarm_bps` 才是「超物理速率」判定线。
  主站 236 条 speed 事件用流水反推，真实速率最高 128 MB/s，无一到 2 GiB/s
  告警线（站长本人 9 颗种全中）。现在只有折算速率 ≥ 告警线才留痕，折算按
  真实间隔（不按 2h 封顶）；入账钳制原样保留。
- **告警线缺省 2 GiB/s + 防倒挂**：告警线被清空时不再回落到入账线（那会让
  「被扣留」自动等于「超速」）；取 `max(告警线, 入账线)`。两条线一次查询读出，
  随 `GuardOutcome` 下发，每条 announce 零额外查询。
- **作弊事件按用户折叠**：后端一行 = (user, torrent) 事件，辅几百颗种的用户
  会刷出几百行待办（线上 73% 待办来自 2 人）。信箱默认一行一个用户
  （`reset ×15 · speed ×2`），点开看明细；处置/开案在明细行。
- 代码拆件：`ledger_guard/alarm.rs`（两条线读取 + 判据）、`outcome.rs`
  （`GuardOutcome`），主文件 332→282 行。

### 信箱（IA v2.5 / v2.6）

- **私信会话化**：`pm`/`sent` 主列表按会话展示，阅读窗格底部内联回复；
  新接口 `GET /messages/threads`、`GET /messages/with?other=`；
  `markread {all:true}`（只清私信，通知红点不动——文案改「全部私信已读」）。
- **发出的信对自己始终可见**（迁移 0579）：`save_pm` 默认关 ⇒ 99% 用户的
  「已发送」是空的。回填发件人 `save_pm=false` 的真私信（主站 799 行 / 82 人）；
  **只回填 `kind IS NULL` 的私信**——员工触发的广播/通知不碰（原规则会翻
  4045 行，其中 3234 行是 12-07 的 system 广播）。设置页「保存短讯至发件箱」
  假开关移除。
- **会话列表挡广播**：`pm_threads`/`pm_with` 只收私信——否则 12-07 那批广播会让
  **每个会员**的私信列表凭空多出一个「root 会话」（主站 3233 人）。
- **举报提交进信箱 / 处理队列进工作台**：提交举报 → `/mail?compose=report`；
  `/reports` 改薄转发；`ReportQueue` 作 `/cheaterbox` 第六面板。员工旗帜与
  转发带 `?panel=reports` 直达该页签（`CheaterBox` 读/写 `?panel=`）。

### 发版前审查修掉的问题

- 0579 回填范围过宽（见上）；会话混入广播（见上）。
- 会话视图删一条消息，时间线拉到删除前的数据（`remove` 丢了 Promise）。
- 会话标题的用户名链接 404（`/users/[id]` 只认数字 id）→ 用 `other_id`。
- 员工举报旗帜落在「事件」页签 → `?panel=reports` 深链。

### 测试 / 门禁

- worker 136（+5 告警线 / +4 留痕判据）；api 813；web tsc / `next build` /
  vitest 绿（含折叠纯函数 7 条）；四 python 守卫绿；行数/行宽门禁绿。
- 已知遗留（不在本版）：`sent` 会话 >100 时按 `n_mine` 前端过滤可能截断；
  单封视图 `mail-read-pm.tsx` 的用户名链接同款 404（行数据无 id）。

## [0.5.25-dev.24] - 2026-12-23

定位：信箱重设计——按 HIG 三栏分栏方案，一个路由 `/mail` 收编旧
`/messages`、`/notifications`、`/staffbox`、`/contactstaff` 四页；同时
落地「会员在工单里直接追问管理组」（新后端）。**带迁移 0578**；
**api + web 必须同升**（新接口与 /mail 界面）；worker / tracker 无改动。

### 信箱（/mail）

- **一路由三栏**：侧栏 232 / 列表 372 / 阅读窗格；`?v=` 选视图、`?id=` 选中行、
  `?f=` 员工「用户来信」子筛选（待答复/待确认/已关闭）、`?box=`/`?q=` 自建
  文件夹与搜索。窄屏：顶部横向胶囊条 + 推入式阅读（返回钮清 `?id=`）。
- **按身份出侧栏**：会员 5 项（私信/通知/已发送/我的工单/管理组回信），员工
  多 2 项队列（用户来信/系统告警）；手机同样是胶囊条且含管理组项。身份由
  RSC 从 `/me` 的 `class_id` 首帧传入；员工专属视图对会员/未知回落「我的
  工单」——会员带 `?v=inbox` 不会先吃一口 403。
- **统一行型两行**：标题+副标题+徽标+时间 / 摘要；未读 = 左侧 3px 色条 +
  加粗；计数带单位（N 未读 / N 待答复 / N 待确认 / N 已关闭 / N 待处理）。
- **我的工单**：时间线（来信 → 追问 → 答复，按最新答复分两侧）、追问框
  （状态 1/2 且无未答复追问才可写，上限 2000 字）、确认关闭、新建工单。
- **员工队列**：用户来信子筛选、等待时长徽标（从追问时间起算）、被追问行
  摘要换成追问内容（「追问：」前缀）+「追问 N」；答复/优先级/指派/关闭/
  重开；系统告警归档。
- **选择模式**：工具条选择钮 → 行首勾选框 + 批量条（私信类 标已读/移动/
  删除；用户来信 标记已答复/删除；告警 归档）。
- **入口收口**：user-tools 三枚合一枚「信箱」；user-menu「通知中心」、
  TabBar、导航、零散 5 处联系入口改 `/mail` 对应视图；旧四路由转发
  （`/messages?box=sent` → `/mail?v=sent` 等）。

### 后端（0578 工单追问）

- 迁移 `0578_staffmessage_notes.sql`：`staffmessage_notes` 子表 +
  `staffmessages.last_answer_at`（每次答复刷新；`answered_at` 保留首次
  答复时间）。
- `POST /api/v1/me/staffmessages/note`：来信人追问（状态 1/2 且无未答复
  追问才可；状态 2 追问会 2→1 回处理中并重进员工待答队列；不另发私信）。
  `GET /api/v1/me/staffmessages/notes?id=`：本人追问时间线。
- `GET /api/v1/staffmessages/notes?id=`：员工侧读口（需 STAFF_MESSAGE；
  告警行 404）。
- `/staffmessages` 行体随带 `note_n / note_pending / last_answer_at /
  note_last_body / last_note_at`（原 x-notes 响应头已删）；用户来信面排序
  改按最后活动时间（追问把老单顶回队列）。

### 测试 / 门禁

- 单测 813；vitest 65；e2e 47/47（真库，场景 A–D）；生产构建浏览器走查
  322/322（5 账号 × 桌面/手机 × 明暗，含选择模式 20 条）。
- 门禁 32 步全绿；`theme_tokens.json` 重导（新增 pages/mail.css）；
  `design_guard_baseline` 4 个转发页 h1First→null（定向 touch）。
- 走查抓到的真 bug 已修：24 处接口路径漏 `/api/v1` 前缀 → 加源码守卫；
  会员 `?v=inbox` 先 403 再回落；员工队列行缺 `last_answer_at`；员工读不到
  追问正文；列表两列 grid 把摘要挤到标题右边 → flex 两行；手机胶囊条隐藏
  管理组项。

## [0.5.25-dev.23] - 2026-12-23

定位：站长看 dev.22 线上截图后的两条反馈——「查看了信件也没什么变化」
「有没有回复也不知道」。上一版只改了用户来信和站内信，**管理组私信**这块
没动。**零迁移**；**api + web 必须同升**（新查询参数 `view=threads` /
`with=` 在 api，界面在 web）；worker / tracker 无改动。

### 信息架构（IA v2.4）

- **管理组私信按会话聚合**：一行 = 我与某位管理组成员的往来（此前是单条
  消息平铺——root 自己群发的广播「发布权限下调」38 人、「工资已发放」
  19 人和真人来信混排，真正等回复的会话被淹没）。
- **待回复一眼可见**：对方最后发言晚于我 ⇒ 单独一区排最前 + 「待回复」
  标记。判据是时序而不是主题的 `Re:` 前缀——历史数据里「回复」与
  「新私信」无法区分。
- **未读一眼可见**：左侧色条 + 「N 条未读」标记。此前 `/messages/staff`
  的 SQL 连 `unread` 列都没查。
- **我发出的群发折叠**在最下（「我发出的（N）——对方未回」），默认不占列表。
- **展开才看往来**：点会话拉该会话消息，我发的靠右带浅底；对方发来的未读
  随之标已读——但「待回复」保留（读了不等于回了）。
- **回复带 `reply_to`**：此前前端不传、后端也只用来拼主题不落库。现在
  回复请求带上被回复的消息 id，主题 `Re:` 与引用原文由后端生成。

### 修复

- 回复的接收人按**会话对方**算。若按消息的 `receiver_id` 算，对着自己
  发的那条点回复会变成发给自己。
- 第一版样式写了不存在的 `--warn-soft` 令牌和无效的 `text-warn` 类——
  单测全绿（只断言了类名），浏览器一量底色透明；改用 `Badge` 原语后实测
  「待回复」5.66:1、「未读」9.38:1、区标题 6.39:1。未读色条改用自建边框
  容器（`.brand-panel` 自带的 1px border 会把它盖成 1px）。
- 会话聚合 SQL 的两个边界（对方从未发过 / 我从未发过）用 `COALESCE`
  兜底——裸比较得 NULL，「对方来信、我一条没回」这个最该标待回复的场景
  反而会漏（本地夹具实测抓到）。

### 兼容

- `GET /messages/staff` **不带参数时形状不变**（既有消费方无感），只是
  多了 `unread` 字段；新视图走 `?view=threads` / `?with=<uid>`。
- `with=` 对非管理组成员返回空，不泄露他人消息。

### 测试

- 新增 `staffbox-pm-threads` 10 例；负控 8 处有效。其中「回复接收人」
  第一版是假测试（夹具里对方 uid 与我发那条的 `receiver_id` 相等、改坏
  也不红），改用「对方发来的那条」验才红。
- 浏览器实测（本地真实二进制）：会话分区 / 待回复标记 / 未读色条 /
  展开 → markread → 回复 POST 带 `reply_to` → 会话从待回复区移到其它区。

## [0.5.25-dev.22] - 2026-12-23

定位：站长 2026-12-23 以值班员/管理员身份实测后的四项整改——管理组信箱
IA v2.3、调整流量带单位输入、清空上传/下载量、站内信已读区分与批量删除。
**零迁移**，**api + web 必须同升**（新路由 `POST /admin/users/traffic/clear`
只在 api；调用它的按钮在 web）；worker / tracker 无改动。四个独立提交
可分别回滚。

### 信息架构（IA v2.3）

- **「工单」页签并入「用户来信」**：两个页签是同一批数据
  （`permission IS NULL`）的两种切法，主站实测 57 = 57 完全重叠。现在
  三个页签：用户来信 / 系统告警 / 管理组私信；用户来信内按状态筛选
  （待处理 / 处理中 / 待确认，`?view=desk&status=`）。
- **系统告警批量归档**：`POST /staffmessages/alerts/archive`
  （审计 `staffmsg.alerts.archive`），SQL 下沉
  `repo/staff_ticket.rs::archive_alerts_many`（唯一写口不变）。
- **工单编辑修正**：受理人预填现值、仅变更时下发（此前空串会清空受理人）；
  优先级「低」不再显示成「—」；390 宽下编辑面板不再被横向裁切。
- **通知中心卡片按身份路由**（`/me/badges.staff` 非空 = 管理组），total
  并入用户来信数字（此前 4001 条里 2733 条被重复计数）。

### 新增

- **管理操作「清空上传量 / 清空下载量」**：`POST /admin/users/traffic/clear`。
  此前只有增量，把几 TB 的账号归零得自己算负数、还会被 adjust 的单次
  ±1 TiB 上限拒掉。护栏与 adjust 同族（USER_ADJUST + 严格高于目标等级）；
  走 `traffic_ledger` 流水（reason 前缀 `admin-clear:`）+ 审计
  `user.traffic.clear` + 变更日志，三处留痕。
  **差额按 worker 同一公式算**（`balance_baseline + SUM(traffic_ledger)`），
  不按 `users` 快照——快照与权威值不一致时按快照扣会漏，下一次 announce
  就把差额复活。差额由服务端按库算，只会归到 0，不受 ±1 TiB 上限约束。
- **调整上传/下载量带单位输入**（数字 + MB / GB / TB + 实时预览
  「≈ 50.00 GB」）。后端零改动（仍收字节）。字节事实单独存 state：
  文本截两位小数，若换单位时用文本反解的字节回写，`50 GB → MB → TB →
  GB` 会漂成 51.2。

### 修复

- **调整面板输入框重叠**（站长报）：`flex-1` 的数字框保住固有宽度 208px，
  塞进 144~168px 的格子里溢出 100~159px 压到邻格。现在数字框
  `min-w-0`、单位 `w-16 shrink-0`、字段占整行；1280 / 1024 / 768 / 390
  四宽度实测溢出 0（手机上输入框 76px → 228px）。
- **站内信已读 / 未读一眼可辨**（站长报「看不出来」）：此前只差主题加粗
  + 一个 emoji。现在未读 = 整行浅底（`--sky-soft`）+ 加粗，手机卡片
  另加左侧色条，已读整卡淡化。实测未读行主题 9.4:1、发件人/时间 10.4:1。
  ⚠ 第一版用了 `--accent-surface`，单测全绿（只断言类名），浏览器一量它在
  brand 主题是深藏青实底，铺满整行后对比度 1.1:1——已换令牌。
- **站内信可挑着批量删除**（站长报「不能批量删除」）：手机卡片此前没有
  勾选框，「⋯」里的批量删除只能靠「全选」一刀切。现在每条带勾选框
  （44×44 热区），与桌面表格共用选择状态。

### 测试

- 净增 41 例。新文件 33：`data-size` 13、`message-center-list` 6、
  `staffbox-merge` 14；既有套件补 8：`staffbox-alerts` +4（归档）、
  `notifications-page` +4（身份路由）。`staffbox-*` 六套 +
  `notifications-page` 共 75 例全绿。
- 负控均红（实测）：站内信 7 处（可达名 / 未读左条 / 已读淡化 / 表格底色 /
  发件箱不标 / 选中底色 / onToggle 回传）；数据量 4 处（1000³ / 非法当 0 /
  换单位改写字节事实 / 每帧反算文本）。
- 清空流量接口负控：双 false → 1002、note 超长 → 1002、用户不存在 →
  1004、非 staff → 2001，状态均不变。
- 门禁基线只降不升：`staff-box*` 三文件宽行清零、`message-center.tsx`
  宽行 2 → 0；`admin-user-detail-actions.tsx` 301 行的处罚区拆出
  `admin-user-detail-punitive.tsx`（按域拆件，非抬基线）。

## [0.5.25-dev.21] - 2026-12-22

定位：管理组信箱 IA v2.2 的浏览器实测补丁——值班员进信箱时**告警页签
直接显示待处理数**。纯前端，零迁移，零 compose 变更。

### 修复

- **告警页签数字在信箱打开时即可见**：告警视图是懒挂载的，dev.20 之前
  没点开过就没有列表 total，页签上没有数字，值班员只剩顶栏一个不带数字
  的红点（2026-12-22 百灵站浏览器实测抓到：4 条待处理告警，页签无数字）。
  现在信箱挂载时读 `/me/badges.staff.alerts` 垫底（与顶栏红点同源同口径：
  permission 非空且 answered=0），打开告警视图后被列表 `X-Total-Count`
  精确值覆盖；切到「已归档/全部/选分类」时保留已有数字不清空（页签数字
  的语义是「待处理数」，不随子筛选变）。

### 测试

- 新增 3 条（`staffbox-tabs`）：badges 垫底可见 / 精确值不被垫底或非缺省
  口径覆盖 / 进入告警视图只拉一次列表。三条负控均红（实测）：去掉垫底 →
  ①红；去掉 null 保留 → ②红；去掉 `useCallback` → ③红（`expected 2 to be
  1`，连发 3 次——子视图把 `onTotal` 放进 `useCallback` 依赖，父组件传
  内联箭头会让每次重渲染都重拉告警列表）。
- 测试拆件：共享夹具抽到 `tests/staffbox-fixture.tsx`；原 `staffbox-tabs`
  按主题拆成 `staffbox-tabs`（数字口径 6 条）+ `staffbox-alerts`（URL 深链
  与分类 chips 7 条），守 300 行门禁。

## [0.5.25-dev.20] - 2026-12-22

定位：管理组信箱信息架构 IA v2.2——四视图 URL 深链、计数口径统一、工单状态
唯一写口、系统告警分类。**含迁移 0577**（staffmessages 加 `alert_category`
一列 + 函数 + 触发器 + 部分索引，幂等）。两个独立提交可分别回滚。

### 信息架构（IA v2.2）

- **四视图 URL 深链**：`/staffbox?view=desk|alerts|ticket|pm`，子筛选各自独立
  参数（desk/alerts 用 `answered`，ticket 用 `status`，alerts 另有 `cat`），
  不共用一个 `status`。解析与生成各只有一个纯函数（`lib/staffbox-view.ts`），
  非法值回退各自缺省，缺省值不进 URL，浏览器前进/后退跟回。
- **页签数字与角标一律取 `X-Total-Count`**（同过滤全表 count），不再拿
  `rows.length` 当总数——主站 8500+ 条告警只取回 50 行，此前页签会显示 50。
  `/me/badges` 新增 `staff.alerts`（= 系统告警缺省 total），**只画红点、
  不并入 staffbox 数字**（一个数字四种含义已证明对不上）。
- **系统告警缺省只看待处理**（answered=0）；`answered=1` 归档、`all` 全部。
- **工单状态唯一写口**：`answered` / `ticket_status` 只许
  `repo/staff_ticket.rs` 写（规则在 `community_http/staff_write.rs` 声明，
  两处同义含 3→1 重开）；系统告警行不进工单状态机（三个写口全挡）。
  新门禁 `scripts/staffmsg_write_guard.mjs` 扫 api/worker/tracker，白名单
  写死在脚本里。
- **系统告警分类（0577）**：`permission` 不是类别（`cheater` 一个值装了反
  作弊 / 流量审计 / 系统运维三种）。`alert_category` 由触发器统一派生
  （cheat/traffic/infra/torrent/security，`other` 兜底），应用层不写该列。
  `?cat=` 过滤 + `X-Facets` 头（与 total 同 WHERE，Σfacets == total）；
  chips 带数字，`other` 永远排最后。

### 修复（本轮断言抓到的真 bug）

- SQL 守卫漏 `3→1` 重开：规则层放行、SQL 只写 `<=` 把它拒了。
- `ticket_update` 空载荷 `{id}` 对存在的来信误判 404。
- `rawFetchHelpers.base` 是函数，漏 `()` 把函数拼进 URL（真实浏览器同样会坏）。
- 0577 触发器只声明 `permission, subject` 时，显式写 `alert_category` 不触发
  会绕过规则——已加进触发列。

### 门禁

- 新增 `staffmsg_write_guard.mjs`（挂 ci_local + CI），两轮红测（单行 / 跨行
  多列 / H 层塞回）均拦。
- 单测 +25：`staffbox-view-state`（15）/ `staffbox-tabs`（10）。

## [0.5.25-dev.19] - 2026-12-22

定位：管理组信箱「全是风险评分档位变化」根治——系统告警与用户咨询分栏 +
档位广播滞回降噪。**纯代码 + 线上数据清理，无迁移、不改 compose、不改依赖。**

### 修复

- **管理组信箱分栏**：`GET /staffmessages` 的咨询工作台（未答复/已答复）与
  `GET /stafftickets` 工单列表只列 `permission IS NULL` 的真用户咨询；系统
  告警（`permission` 非空：`staff_alert` 自动告警、申诉通知等）单列到
  `GET /staffmessages?alerts=1`（管理组信箱新「系统告警」页签，只读留档）。
  此前 8500+ 条自动告警与 57 条用户咨询混排、`ORDER BY answered ASC, id DESC
  LIMIT 100` 被告警占满，真实咨询被挤出前 100。
- **角标/个人工单同口径**：`/me/badges` 的 staffbox 未答复计数、tickets 待确认
  计数，以及 `/me/staffmessages` 我的工单，全部排除 `permission` 非空的系统
  告警（系统署名挂 root 时不再出现在 root 的「我的工单」里）。
- **风险评分档位广播滞回**（worker `risk_score.rs`）：跨 watch+ 线加 ±4 分
  滞回——分数在 watch 线（40）附近 39↔42 抖动不再每轮发信，真升档/真降档
  （越过阈值 ±4 分）仍通知；升入 critical 照旧。此前 30 天 42 封里 37 封是
  39↔42 边界抖动（watch→low 也发信）。
- **线上数据清理**（2026-12-22）：
  - 百灵：12-15/16 极限压测造的 16,690 个临时用户触发 16,690 封「风险评分
    档位变化」，压测后用户与证据已清但信箱记录残留——已备份至
    `staffmessages_bak_risk_20261222` 后删除，剩 4 条真告警（3 DLQ + 1 审计）。
  - 主站：未答复 40 条系统告警（39 档位 + 1 流量差额）备份至
    `staffmessages_bak_pending_20261222` 后批量归档（answered=1 / 待确认态），
    未答复清零。

### 新增

- 管理组信箱「系统告警」页签（`staff-box-alerts.tsx` + 四语字典
  `alertTab` / `emptyAlerts`）。

## [0.5.25-dev.18] - 2026-12-22

定位：信息架构（IA）四轮审计收口 + 自助解封令牌化。**含迁移 0576**（users 加两列一索引，幂等）。

### 修复

- **自助解封链路打通（0576，令牌认人）**：`POST /auth/self-unban` 自 0226 起就存在但从未可达——登录口
  过滤 `status < 2`、`require_auth` 对 `status >= 2` 一律拒，被封账号拿不到 token，handler 的解封分支是死路。
  现照 0369 申诉令牌模式：封禁邮件签发一次性令牌（仅「功能开 + 本人被封 + 机会未用」三者成立时），
  明文只进邮件；用户点 `/self-unban?token=…` 匿名提交，事务内 status 2→0 + 标记已用 + 焚令牌。
  **登录口与 require_auth 的封禁拦截一字未动**（防枚举口径不变）。无效/过期/已焚/未被封一律同一文案，
  按 IP 限流 10 次/分。
- **封禁邮件 CTA 死链**：原指 `/appeal`，前端只有 `/appeals`——被封用户点邮件里唯一的出口是 404。
- **`/self-unban` 不在 middleware 白名单**：目标用户没有 token，闸门把他弹回登录页（与 `/email-verify`
  P-108 同一个坑）。现匿名可达；页面补「申诉通道」「查看封禁记录」两个出口。
- **BitThief 误报根治**（worker `collusion.rs`）：旧判据 `last_port > 0` 是客户端自报端口，与回连可达无关
  ——不可连接做种者零上传率 43.5%，可连接的 4.7%。改两侧都要求 `connectable = 1`（NAS 做种用户申诉）。
- **发布页 Tracker 提示**：`tracker_info.rs` 的 SQL 下沉 `repo::magnet::passkey`（layer_guard 新文件零容忍）。
- **写口审计台账漂移**（`pt_audit_write_unknown_field.py`）：`capsule→slot` 目录改名后 V2 崩、`ThankBody`
  路径漂移 V1 红，V2 载荷对账从改名起没跑过。修三处登记 + 两处扫描器误报（子串匹配、`tests/` 打桩），
  新登记房间制下注口 `/games/bigsmall/room/bet`。

### 信息架构（IA）

- **导航入口补齐**：`/help` 入帮助与支持、`/collections` 入资源发现、页脚补帮助中心/会员列表；⌘K 增
  「常用页面」分组（12 条）+ 修 9 条死别名（`/frames` `/user` `/settings` 等指向不存在的路由）。
- **页头统一**：资源发现组 5 页（collections/artists/networks/subtitle-groups/endangered）+ 头像挂件 +
  17 个手画眉标页 → `PageHeader`，眉标口径「首页 / 本页标题」；修 `{magic}` 占位符泄漏。
- **详情页返回路径**：用户主页→会员列表、字幕详情→字幕区、种子详情分类可点（`/torrents?category_id=`）、
  帮助文档 `/p/help-*` 面包屑「帮助中心 › 分组」且不再打「自定义页面」眉标。
- **两条孤儿子页补入口**：`/games/bigsmall/road`（侧栏路单 tab）、`/games/pet/log` 此前全站零入口。
- **游戏页 tab 与 URL 同步**（`useGameTab`，10 页）：`?tab=records` 可深链/刷新保持/切回默认摘参数；
  写回用 `history.replaceState`——Next 的 `router.replace` 是真导航，实测触发 1 次 RSC 往返。
- **移动端抽屉加语言切换**（单语站隐藏）；首页快捷宫格按模块闸过滤。
- **死代码清理**：`games/bigsmall/_inner.tsx`（420 行，房间制 `_room.tsx` 取代后全仓零引用）、
  `components/game/subpage-link.tsx`（零使用）。三基线悬空键同步清除。

### 新增（门禁）

- `tests/ia-round3-orphan-routes.test.ts`：孤儿清单不回升 + 匿名自救页白名单守卫（`/self-unban`
  `/email-verify` `/appeals` `/ban-log` 必须在 `PUBLIC_PATHS`）。
- `tests/ia-use-game-tab.test.tsx`：深链/非法值回落/写回/摘参数/保留其它 query/类型联合。
- Rust：`repo::self_unban` DB 级 3 测（签发→核销→重放 0 行；重签替换 + 过期；未封/已用拒）；
  模板 2 测（CTA 指向真实路由 + 解封链接进信息块）。
- 上线后站长需在后台把 `self_unban_cooldown_hours` 设为 >0，封禁邮件才会带解封链接（0 = 关，不签发）。

## [0.5.25-dev.17] - 2026-12-22

定位：主题对比度余量收口批——dev.16 遗留的三项全部处理；**纯前端 + 门禁脚本，无迁移、不改 compose、不改依赖。**

### 修复

- **实心底上的白字余量加厚（30 档）**：`--*-surface` 十个表面位令牌（薄荷 / 天蓝 / 靛蓝 / 珊瑚 /
  糖果 / 琥珀 / 成功 / 警示 / 危险 / 亮成功）此前只卡在 4.5 线上（4.52~4.86）。两轮同色相压深后，
  **29 个白字档 × 14 个表面位 = 406 组全部 ≥5.2**（浏览器解析值逐组核）。受益元素：贴纸、勋章角标、
  种子标签 / 审核状态标、实心徽章、`.bg-*` 工具类、通鉴选中格等。
  - 别名回落（`--mint-surface: var(--mint)` 这类 13 档 + 宣纸）改成定值——此前只随上游令牌走，4.52~5.09。
  - 宣纸档补 `--mint-surface`（此前漏定，4.65）。
  - 实心徽章上原先叠的一层「向黑混 5%」撤掉：令牌本体已达标，不再双重压深，底色与贴纸/角标一致。
- **玄墨档 soft 警示徽章**（管理页冷启动清单等 5 处）：`--warning` 同时是 soft 底的色相源，
  亮琥珀字压「凸起面 + 同色 12% 淡染」只剩 4.47（藏字法实测）。新增琥珀文本位 `--warning-text`
  `#e0b04c`、`--tone-warn` 接它，同色相提亮一档 → **5.24**；`--warning` 本体不动，soft 底 / 边框不变。

### 新增（门禁）

- **壁纸壳垫门禁** `scripts/check_wallpaper_contrast.mjs`（已挂 CI 与 `ci_local`）：内容壳垫强度是写在
  元素上的 `calc()`，原有静态配对门禁看不到壁纸场景，此前只有本地一次性核算。现守两件事——
  净底 ≥5.1 的字/底配对在极端壁纸（纯黑 / 纯白 × 透明度 5~100，30 档共 575,320 组合）下仍 ≥4.5；
  净底 4.5~5.1 的「余量债」按配对只减不增（本批 **114 → 94**）。配套 `export_theme_tokens.mjs`
  用真实浏览器导出 30 档令牌表，表带源指纹——改了主题 CSS 没重导即红。

## [0.5.25-dev.16] - 2026-12-22

定位：功能批 + 界面体检收口——种子列表行编码胶囊与行尾四键、作品页版本面板、全站信息架构收口、
30 档主题文字对比度与弹层/浮层的全量整改；附带后端 `features/` 模块化重组。
**带两个迁移（0574 / 0575）、不改 compose、不改依赖。**

### ⚠ 升级注意（两个迁移）

- **0574**：`torrents` 新增物化列 `work_key`（作品键：`g<组> / i<imdb> / m<tmdb> / d<douban> / n<标题md5>`），
  由触发器在写入时重算（UPDATE 仅在 `group_id / imdb_id / media_info / name` 变化时才重算，
  announce 的高频 peer 计数更新不付代价）。**迁移内含一次存量回填**（`UPDATE torrents … WHERE work_key IS NULL`，
  单事务）——种子量大的站升级时该表会短暂持锁，`update.sh` 的迁移步骤会比平时慢。
- **0575**：管理端导航 IA 收口——5 条跨组归位、83 行 `sort` 重编，带事务与**防呆断言**：
  列出的 83 个 `tab_key` 若在线上库缺失，迁移抛异常、API 起不来。升级前请核对 `staff_panel_entries`
  里这 83 个 `tab_key` 齐全（尤其是被改名/删除过的站）。

### 新增

- **种子列表行（PR1）**：行内编码胶囊（画质 / 编码等规格）；行尾四键——下载 / 收藏 / 复制直链 / 更多，
  收藏与复制直链从「⋮」菜单提为直接入口；详情页头加作品页入口。
- **作品页版本面板（PR2）**：按画质档分组，每组默认 4 条折叠，支持排序与勾选 2~4 条并排比较。
- **作品键物化（0574）**：作品键从「每次请求全表逐行求值」（0548 发版时实测 works 语句均值 2.6s）
  改为 `torrents.work_key` 物化列 + 部分索引，`/works/{key}` 走索引（本地实测 0.168ms）；
  相关推荐加「同作品键」一臂，同 IMDb / TMDB 的版本互相能找到。
- **种子详情页加审核条**：审核 / 一键通过。
- **全站信息架构收口**：签到升一级；「更多」按任务拆 7 组；管理端导航 0575 跨组归位
  （`trumps` / `autoreview` 归审核，`homelayout` / `viewlayout` / `menu` 归运营）。

### 修复

- **30 档主题文字对比度**：文字位与表面位令牌拆开，明暗主题实测不足 137 → 0；
  身份卡深渐变、基础色当字色接文字位、淡字按全部表面拟合。
- **站点壁纸 / 登录页配置图在任意透明度下可读**：内容壳垫层与登录左栏文字纱改成按透明度自适应
  （壁纸 25%→垫 86%、100%→96.5%），不再只保证默认量级。实测黑/白 × 25~100% 六场景，
  30 档 × 全路由 28 档不足 0（另两档的残留是量具读不到裁切字的伪影，专项校验 8.03）。
- **`tone="brand"` 实心徽章**：CSS 类名写错（`--compat`），组件从不生成 → 「官种」徽章是白字透明底，
  日档 1.17 看不见。已修，并把白字档四个彩色实心底余量从 4.6 提到 5.19。
- **弹层与浮层**：手机 8 代表页 × 30 档 11,699 行不足 0（修前不足 116、最差 1.13）——
  购买置顶、退出登录项、收件箱角标、用户菜单统计标签、导航下拉高亮项。
- **两个浮层功能缺陷**：命令面板遮罩被 `backdrop-filter` 截成 144×124（改 portal 到 body，
  点外面可关）；聊天室「机器人命令 / 快捷表情」面板被卡片 `overflow:hidden` 裁掉、
  前 3 条看不到点不到。
- **发布页「字体颜色」色板**：8 个亮色块白字读不出（1.38~3.90），字色改深。
- **顶栏放大文字不重叠**：菜单可再收一档，站名放不下就收成站标。
- **字典 preload 的 href 被套进两个 URL**：线上每页一个 404。
- **表单错误字匿名首帧不可见 + 顶栏魔力 4 个窗口不刷新**。
- **功能回归审查五处**：收藏假开关 / 标题键词推荐 / 作品列表头丢失与升降序失效。
- **保种区缺席排序补回 DESC**；手写模式 Tab 圆定；表单错误字匿名首帧。

### 变更

- **字号 px → rem**：文字可放大到 200% 不丢内容。
- **后端 `features/` 模块化重组**（五批，零行为变化）：按 `modules.rs` 的模块键把散落在
  4~7 个顶层目录的文件归到 `features/<模块>/`（每个 feature = `domain/` + `http/` + `repo/`）；
  顶层 glob 按实际依赖收口。
- 清掉 25 个既有失败用例（vitest 配置 + 过期断言对齐现状）。
- 审计脚本：19 个脚本钉死的失效 SHA 换成真实修复提交（正控全部转绿）；
  新增 `stale_path_guard` 并接进 `ci_local`。

## [0.5.25-dev.15] - 2026-12-17

定位：单点修复——worker announce 消费与 6 小时对账在 `users` 表上的死锁。
**不带新迁移、不改 compose、不改依赖。**

### 修复

- **对账全表 `UPDATE users` 与 announce 点刷死锁**：主站 worker 低频（约十几个小时 1 次）
  报 `deadlock detected`，上下文恒为 `while updating tuple … in relation "users"`，
  其中一次落在发版重启后第 2 秒。自愈、无数据丢失，但会刷 ERROR。
  根因由主站开 `log_error_verbosity=verbose` 抓到的现场定死（不是推断）：对手方是
  `reconcile_snapshots` 的**无 WHERE 全表 `UPDATE users`**（每 6h，且 worker 每次启动
  首轮就跑；单语句 1.4~6 秒、持有全部 4,696 行的行锁），被回滚方是 announce 点刷语句。
  点刷的咨询锁只管点刷之间，管不到对账。病根是对账给不需要写的行也加了锁——
  主站实测同一时刻全表只有 2~3 行的快照与流水不一致。
  修法（三处）：① 对账只写漂移行（`IS DISTINCT FROM`），锁面 4,696 → 个位数，语义不变；
  ② 对账与点刷共用同一把咨询锁（对账阻塞等、点刷仍 try-lock 让出），剩余行撞上也不互等；
  ③ 两个相关子查询改为一次 LATERAL 聚合，主站只读实测 62ms（旧写法均值 1,393ms）。
  验证：修前同一编排在本地库第 0 回合即复现；修后 400 回合 0 死锁且漂移行被纠正；
  新旧写法在主站 4,696 行上逐行比对对称差为 0。

## [0.5.25-dev.14] - 2026-12-17

定位：种子审核台「先看后审」+ 列表审核状态徽标全态显示 + 持权者看匿名种不再
同显「真名 + 匿名」。**不带新迁移、不改 compose、不改依赖。**

### 新增

- **审核台点「通过 / 拒绝 / 看详情」先弹种子详情**：此前队列里的裁决按钮直接提交，
  审核员要另开详情页。新增 `admin/_parts/review-detail-dialog.tsx`：弹窗内拉
  `/api/v1/torrents/{id}/aggregate`，展示标题、大小、做种/下载数、发布者、副标、
  分型维度、简介正文、文件列表，底部直接给「通过 / 拒绝」。拒绝仍走拒因输入
  （字典拒因免输入，与原行为一致）。取数走 `StatePanel`：加载中 / 失败带重试。
- **批量审核确认框列出本批种子**：`useConfirm` 加 `detail` 槽，「本页全过 / 全拒」
  的确认框里逐行列出名称 · 大小 · 上传者 · 副标，每行「看详情」打开同一个详情弹窗。
- **列表每颗种都带审核状态徽标**：此前「审核通过(1)」不显示，默认列表里一条徽标
  都看不到。现在四态全显：待审核（琥珀）/ 审核通过（绿）/ 未通过（红）/ 暂缓（灰），
  表格与卡片视图同步；四语新增 `torrents.statusApproved`，「审核中」改称「待审核」。

### 修复

- **持 `torrent.view_anonymous` 权限者看匿名种，详情页同显「真名 + 匿名」**：
  SQL 侧早已给真名，但 `anonymous` 标原样回传，前端把两者一起渲染。取回后一并清掉。

### 界面

- **审核台按钮改走 `.ui-btn` 令牌按钮族**（通过 / 拒绝 / 暂缓 / 恢复 / 看详情）：
  此前直写 `bg-mint` / `bg-coral` / `border-sun` 语义色类，明暗主题下不自动适配。

### 文档

- `docker/nginx/lb.conf.sample`：补 tracker 兼容层配方（整段注释、默认不生效）——
  老种子的 `announce.php?passkey=` 形态桥接到 `/announce/{passkey}`，以及经 LB 代理时
  `TRUST_PROXY` / `X-Forwarded-For` 用 `$remote_addr` 覆盖而非追加的做法。

## [0.5.25-dev.13] - 2026-12-17

定位：第三轮渗透测试残留三项 + 受限会话引导 + 2FA 扫码绑定 + 装站向导断链修复 +
2026-12-17 UI 审查 15 项。**不带新迁移、不改 compose、不改依赖。**

### 修复

- **受限会话把详情页变成「数据加载异常」错误页**：持高危权限却未开两步验证的账号
  （V-08 受限会话）访问论坛主题页时报全站错误页。根因是页面的二次探测只认 404，
  受限会话的 400/1002 被当成后端故障抛了出去。新增 `components/session-gate.tsx`
  守卫：论坛主题页 / 种子详情 / 用户主页在取数前判定受限态，改为渲染
  「需先开启两步验证」引导与前往安全设置的出口。后端闸门不动。页顶受限横幅改走
  同一个 React `cache()` 取数源，同请求只发一跳。
- **找回密码限流可被空白变体绕过**（R3-03）：限流键用未 trim 的邮箱、查库用 trim 后的，
  「a@b.c 」「 a@b.c」每个变体都是一个新桶，可无限触发重置邮件、打满 SMTP 配额。
  键改用与查库同一份归一化邮箱。
- **远程包文件拉取无出网判据**（R3-05，U-04 残留）：按条目 url 拉包文件这一步漏了闸，
  `reqwest::Client::new()` 默认跟随 10 跳重定向，可借 api 容器身份摸内网 / 云元数据。
  拆到 `pack_catalog/remote.rs`，与索引拉取同一把尺：过 `egress_allowed`、禁重定向、
  大小边读边限。
- **`.env` 权限位被发版覆盖**（R3-02）：自动发版 webhook 写 `.env` 时按 umask 得到 644，
  站长设的 600 每发一版被覆盖一次。改为先读旧文件 mode 再显式创建。
- **装站向导的写请求被安装闸门拦成「无权限」**：CSRF 签发口进白名单 + 前端续期兜底；
  `setup.csrfDenied` 四语补齐。装站链负控的方向原先写反（等于没测），已修正并与
  生产中间件同一把尺；e2e 补只靠会话 cookie 的浏览器形态复刻。

### 新增

- **2FA 绑定页加二维码**：此前只给一串手抄密钥，验证器 App 的扫码主路径走不通。
  零依赖 QR 编码器（`lib/qr-*.ts` 拆件）把 `otpauth_uri` 画成 176×176 SVG；
  颜色固定黑白不跟主题（ISO 18004 要求深色模块明显暗于浅色，夜间反相后多数验证器读不出）。

### 界面

- **2026-12-17 UI 审查 15 项**：资源库标题成为行里唯一要读的东西（15px、数字列定宽
  靠右、降为 500/muted）、封面回退块改浅底中性图标、手机端工具行被裁一侧渐隐、
  搜索 FAB 改 44×44 纯图标；详情页主标题加粗、操作区分两档、无海报空块改浅底图标、
  `TorrentDutyNotice` 收进主栏；论坛首页引导卡改浅底 + 左竖线；商店只有「超值」卡主钮
  实底；会员页左下卡撑满本行。

## [0.5.25-dev.12] - 2026-12-17

定位：第二轮渗透测试（登录后接口 + 代码面全量 + 主机面）的应用层修复批。
**不带新迁移。** 完整报告在仓库 `_pentest/FINAL-REPORT-R2.md`（不随仓库分发）。

### 这一轮测了什么、结论是什么

- 与线上同一构建（dev.11 / `3920c0b5`）在本地库上做动态测试：918 条路由逐条匿名请求
  （905 条可达），900 条路由 × 三个档位（1 / 93 / 99 级）的越权矩阵。
- **应用层没有发现越权、注入或鉴权绕过**：匿名请求全部被拦或落在设计公开的接口；
  最低权限账号没有任何一条触达他人私有数据或管理写操作；SQL 拼接 87 处、
  `ORDER BY` 插值 9 处全部是参数化片段 / 整数 / 白名单映射；6 个 HTML 注水点后端
  都过 ammonia 白名单。
- 风险集中在运维层（主机 / 反代 / 数据库角色），那部分不走发版，见处置文档。

### 变更

- **海报代理 `/works/poster-proxy`（中危）**：① 出站客户端禁跟随重定向——白名单只校验
  首跳 host，图床上一个 302 就能把请求带到内网（与 `iyuu_icon` / `ops_webhook` 同口径）；
  ② 大小上限改为「Content-Length 预判 + 边读边判」，旧写法先把整个响应读进内存再判 2MB；
  ③ 加匿名限流每 IP 每分钟 30 次（此前无任何限流，随机路径可把站点当出站放大器）。
- **内容包市场索引抓取 `pack_catalog`（低危，第一轮遗留 U-04）**：过 `egress_allowed`
  + 禁重定向。顺带把远程拉取拆到 `settings_http/pack_catalog/remote.rs`、
  setting 读取下沉 `repo/pack_catalog.rs`（原文件 452 行 → 359 行）。
- **`GET /gomoku/games/{id}`**：原先无鉴权、id 可枚举，改为要求登录。
- **`POST /shoutbox/clear`**：`class_id < 90` 硬编码改走 `fun.manage` 权限键
  （默认授 90 级，现网行为不变；站长从此可在权限矩阵里收回）。
- **compose 接线 `COOKIE_SECURE`（第一轮遗留 R-01）**：dev.10 发的「`COOKIE_SECURE=1`
  无条件标 Secure」此前没接进 `docker-compose.yml`，`.env` 写了也不生效。
- **web**：`poweredByHeader: false`（不再回 `X-Powered-By: Next.js`）。

### 没有改的（有意）

- `GET /openapi.json` 匿名可读：这是产品设计——站内 `/api-docs` 浏览页与
  「开放 API」文档依赖它。保持公开。

### 升级须知

- `.env` 里写 `COOKIE_SECURE=1` 从本版起才真正生效。两站生产 compose 已同步接线；
  **百灵的 nginx 另已补 `X-Forwarded-Proto`（线上实测 cookie 此前不带 `Secure`，
  补头后已带）**，所以即使不填这个键 cookie 也会标 Secure；填上是无条件标的第二道保险。
- 海报代理加了限流：正常浏览（一页几十张、每 IP 每分钟 30 次）不受影响；
  用脚本批量抓海报墙的客户端会收到 429。

### 验证

- `cargo test -p flux-api`：**800 passed / 0 failed**。新增 4 条单测：
  `size_cap_is_checked_incrementally`、`declared_length_over_cap_is_rejected_without_reading`、
  `poster_client_does_not_follow_redirects`（上游 302 → 代理原样返回 302，跳转目标零请求）、
  `default_client_follows_redirects_control`（对照组：reqwest 默认客户端在同一场景下会跟随——
  证明上一条有区分力）。
- 本地真实二进制动态验证 8/8：同一分钟桶内匿名 30 次放行、第 31 次 429；非白名单域仍被拒；
  `GET /gomoku/games/{id}` 匿名 2001；`POST /shoutbox/clear` 对 1 级 2003 且行数不变、
  对 93 级放行；`GET /openapi.json` 仍公开。
- `scripts/ci_local.sh` 的 37 项非 cargo 门禁全部通过；两个基线只降不升
  （`line_limit`：`pack_catalog.rs` 452 → 359；`layer`：该文件 SQL 引用 7 → 6）。
- 没有改任何路由形状（`route_manifest_guard` 通过）。

## [0.5.25-dev.11] - 2026-12-17

定位：`0.5.25-dev.10` 的回归修复（只动 V-08 受限会话，其余内容与 dev.10 相同）。
**不带新迁移；dev.10 的升级须知仍然适用，请一并阅读。**

### dev.10 哪里出了问题

dev.10 发布后 CI 的 `e2e-smoke` 转红（dev.9 及之前一直绿）。根因是 V-08「高危权限
强制两步验证」与既有闸门的组合没有逐一走通，共三处：

1. **与「临时密码强制改密」闸门互相排斥成死锁**。受限清单没放行 `/me/password*`：
   改密要先开两步验证、开两步验证要先改密。空库首启的 root（99 级 + 临时密码 +
   无 TOTP）、被管理员重置密码的高危账号都会中招——**新装站点装不起来**。
2. **装站向导 `POST /setup` 被受限态挡下**（修掉第 1 条后暴露）。
3. **CI / 开发环境整套冒烟跑不通**：各步骤以 root 登录后直接调 `/admin/*`。

**线上影响**：两站 `must_reset_password = true` 的活跃账号均为 0，没有任何人被锁；
百灵自动升级到的 dev.10 站点运行正常、对外服务未受影响。受影响的只有「新装站点」
与「给高危账号重置密码」这两条路径。

### 变更

- 受限清单 = 强制改密清单 ∪ 两步验证自救清单。两个闸门的路径判定收到同一处
  （`http/auth_infra/twofa_gate.rs`），改密需要旧密码，不扩大攻击面。
  **受限会话现在放行：`POST /me/2fa/setup`、`POST /me/2fa/enable`、`GET /me/overview`、
  `GET /me`、`POST /auth/logout`、`/me/password*`**。
- 站点未装完（`site_settings.setup_done <> 'done'`，口径同既有的装站闸门）时
  受限判定恒为假——并入同一条状态行查询，仍零新增往返；`POST /setup` 置位后
  失效操作者的状态缓存，约束立即恢复。
- `FLUX_DEV=1` 时整体豁免（与 `main.rs` 的演示口令随机化 / CORS 放宽同口径），
  `AuthUser.twofa_restricted` 同时归零，前端不出横幅。
  **两站生产 `.env` 均不设 `FLUX_DEV`，线上防护不受影响。**
- 新增单测 `no_deadlock_when_both_gates_apply`、`restricted_superset_of_must_reset`。

### 验证
- `e2e-smoke`：先在修复分支 `workflow_dispatch` 转绿，合入 master 后再跑一次仍绿
  （23 步全 success，含「空库装站闸门」及其后 11 个冒烟步骤）。
- 本地真实二进制三场景 12/12：生产口径（已装完 + 非 dev）受限行为与 dev.10 一致、
  死锁消失；未装完站时业务 API 的拦截来自既有装站闸门而非 V-08；`FLUX_DEV=1`
  完全不受限且标志归零。V-08 端到端回归 36/36。
- `cargo test` 796 passed；`ci_local` 37 项门禁脚本全过。

### 流程教训
PR 的 checks 列表**不包含** `e2e-smoke`（它只在 push master / tag 时触发）。dev.10
是 PR 四项全绿就合并、9 分钟后打 tag，而 e2e-smoke 在合并那一刻就已经红了。
今后：合并后先等 master 上全部 workflow 完成且全绿，再打 tag；改动触及
`require_auth` / 迁移 / 装站链时，先在分支上 `workflow_dispatch` 跑 e2e-smoke。

## [0.5.25-dev.10] - 2026-12-16

定位：渗透测试修复批（2026-12-16，对两站做授权渗透测试后的「把找到的问题
都解决」）。**带迁移 0573；有一处运行时行为变更；升级后一批管理账号会进入
受限会话——升级前务必读「升级」一节。**

### 升级（先读这一节）

1. **备份先行**：本版带迁移 0573（新增站点设置 `twofa_required_perms` 与其
   `settings_meta` 行）。按带迁移发版的惯例，打 tag 前两站各留一份库备份。
   迁移本身幂等（两条 `ON CONFLICT`），本地实测可重入。
2. **升级后这些账号会被要求开两步验证**（默认值下用同一条判定实查）：
   主站 6 人——root（99）、gntv / Maicoo / wzxsoft（98）、graduate1412 / ll168（94）；
   百灵 2 人——root（99）、gntv（98）。共 8 人，均未开 TOTP。
   他们登录后只能进「两步验证设置 / 登出 / 自身信息」，开启 TOTP 后**立即**恢复；
   不会收到任何通知，需要在升级前或升级后由站长告知。
   若不想强制：后台把 `twofa_required_perms` 清空即全站不强制（该键 `min_class=99`）。
3. **页面登录闸开始真正生效**：`middleware.ts` 的 `matcher` 原表达式开头是
   `((!` 而非 `(?!`，旧版对页面一条不命中（只命中静态资源），页面准入实际由各
   `(main)` 布局自己完成。Next 15.5 要求 matcher 是字面量，合并后改正为 `(?!`。
   实测受保护页面 307、公开页面 200、静态资源 200；但这是本版唯一改变运行时
   行为的地方，升级后请留意页面准入。
4. **`COOKIE_SECURE=1`（建议配置）**：新增环境变量，设了之后会话 cookie 与 CSRF
   cookie 一律带 `Secure`，不再看 `X-Forwarded-Proto`。两站都在 TLS 反代后面，
   建议在 `.env` 加上并重建 api。不加则行为与旧版相同。
5. 三版本键（`FLUX_VERSION` / `FLUX_WEB_VERSION` / `FLUX_TRACKER_VERSION`）
   都要指到 `0.5.25-dev.10`：`require_auth` 的状态行查询在 api，`AuthUser`
   结构体新增字段——api 与其它组件同版发。

### 变更

**高危权限强制两步验证（V-08，迁移 0573）**
- 新增站点设置 `twofa_required_perms`：逗号分隔的权限键，持有其中任意一个且
  未开 TOTP 的用户进入**受限会话**。默认值
  `settings.manage,user.adjust,user.amountbonus,user.class,user.resetpass`；留空不强制。
- 按**权限**而不是按等级号强制——等级号各站含义不同，权限键表达「这个账号能
  做什么」，跨站一致。判定逐键走 SQL 函数 `user_can`（含用户级覆盖），与全站
  权限判定同源。
- 受限会话只放行：`POST /me/2fa/setup`、`POST /me/2fa/enable`、`GET /me/overview`、
  `GET /me`、`POST /auth/logout`。`setup` 自身还要密码复核，所以光偷到会话
  cookie 走不完这条路。`disable` 不在清单里。
  > **dev.11 更正**：这份清单漏了 `/me/password*`，会与「临时密码强制改密」闸门
  > 互相排斥成死锁。dev.11 起清单为「改密清单 ∪ 上面几条」，并新增
  > 「站点未装完不生效」「`FLUX_DEV=1` 豁免」两条例外，详见 dev.11。
- 判定并入 `require_auth` 原有的那一次 `users` 行查询，每请求**零新增往返**，
  仍走 5s 状态缓存；开启/关闭 TOTP 的 handler 写后立即失效缓存（开启后立即
  解除受限、关闭后立即重新受限）。
- `/me` 与 `/me/overview` 回传 `twofa_restricted`；`(main)` 布局据此在页顶渲染
  引导横幅（四语），复用布局已有的 overview 请求。

**越权**
- 论坛：任意用户可取消他人置顶（V-04）——`post_unpin` 改走与置顶相同的 `pin_allowed`。
- `amountbonus`（V-05）：单用户发放加 `ensure_outranks`；全员发放在 SQL 里排除
  自己与不低于自己等级的账号。
- 抽卡发放（U-02）：`admin/gacha/grant` 与 `/grant-shards` 加 `ensure_outranks`。
- 种子管理（V-10）：`log_adjust`、`preview_add`、`preview_remove` 三处硬编码
  `class_id` 比较改走 `torrent.manage` 权限键（该键授 class/90 且为阈值语义，
  现网行为不变，此后可按站配置/按人撤销）。

**登录与会话**
- 登录限流键与锁定键统一 `trim().to_lowercase()`（V-09）：大小写变体不再绕过。
- PoW 校验失败不再计入账号锁定（U-01）：匿名不再能锁任意账号 15 分钟。
- passkey 登录（U-03）：验签后补休眠/归档与邮箱激活闸门；写 `login_events`；
  下发 HttpOnly 会话 cookie。
- 邮箱重发验证限流只按邮箱（V-13）：1 次/分、5 次/时、10 次/天，换 IP 不再绕过。
- Cookie `Secure`（V-14）：**六**处签发/清除口统一走 `csrf::cookie_secure`
  （`csrf.rs`、`login.rs`、`passkey_login.rs`、`logout.rs`、`me_security.rs`、
  `me_sessions.rs`；dev.11 更正，原文误写「五处」漏了 passkey 登录口），
  新增 `COOKIE_SECURE=1` 显式强制（见「升级」第 4 条）。
- 登录 `next=`（U-06）：新增 `lib/safe-next.ts`，拒绝含反斜杠、控制字符、空白的值。

**依赖**
- `next` 15.3.8 → **15.5.29**、`sharp` → 0.35.6、`postcss` → 8.5.35、
  `tailwindcss` / `@tailwindcss/postcss` → 4.3.5、`eslint-config-next` → 15.5.29（V-02）。
  `sharp` / `postcss` 用 `pnpm-workspace.yaml` 的 `overrides` 钉住（pnpm 12 不读
  `package.json` 的 `pnpm` 字段）。`pnpm audit --prod` 45 → 0。
- CI：`security-audit.yml` 新增 `pnpm-audit` job，并补全触发路径（V-07）。

### 拆件（行数门禁）
- `http/auth_infra.rs` → `auth_infra/{user_status,twofa_gate}.rs`；
  `csrf.rs` → `csrf/secure.rs`；`auth_http/login.rs` → `login_event.rs`、
  `passkey_login_gates.rs`；`twofa_http.rs` → `twofa_http/totp_toggle.rs`；
  repo 新增 `login_events.rs`、`twofa.rs`。对外路径经 `pub use` 保持不变。

### 未处理（另行评估）
- V-06 Rust 依赖 74 条通告：`wasmtime` 49.0.4 → 49.0.11、`zstd-safe` 7 → 8 属跨版本。
- U-04 内容包市场 SSRF、U-05 `egress_allowed` 不解析 DNS：low / 需 admin 权限。
- dev 依赖 40 条通告（`@lhci/cli` 等），不进生产镜像。
- V-12 旧哈希：主站 625 个迁移后从未用密码登录的账号仍是双层 SHA-256（百灵 0 个）。
  密码登录成功即透明升级 argon2id，机制正常；这批账号 90 天内仅 1 次密码登录成功，
  无在线利用面，属拖库后的离线破解面，未做强制重置。

### 验证
- `cargo test` 793 passed / 0 failed；PR #39 CI 四项全绿（`rust` / `web` /
  `pnpm-audit` / `cargo-audit`，干净检出）。
- web 经 `docker/web.Dockerfile` 完整构建通过（`pnpm install --frozen-lockfile`
  + `next build`）。
- 受限会话端到端（新 release 二进制 + 本地 PG + 迁移 0573）：连续 4 轮 36/36。
  含自救路全程、开关即时生效、按权限而非按等级、设置留空无人受限。
- `scripts/ci_local.sh` 的 37 项门禁脚本全部通过。

## [0.5.25-dev.9] - 2026-12-16

定位：两组极限压测（百灵 4 核 8G，12-15/16，站长：「压测验证找出我们的边界」
「遇到问题需要修」「两个极限都需要测，现有配置极限，服务器承受的极限」）里
撞出来的三处修复。**零迁移；compose 有两处变更（见「升级」）。**
完整数据见 `docs/ops/capacity-limits.md`。

### 结论（两组极限，同一台机器）

| 配置 | 可用到 | 墙 |
|---|---|---|
| 现有配置（tracker 1g / Redis 512mb） | **≈97 万 peer** | tracker 换页抖动，失败率 2% → 7% → 整分钟 100%；**不可逆**、不 OOM、healthcheck 仍 healthy |
| 抬高后（tracker 2g / Redis 1gb） | **≈186 万**（测到的最高值，仍在服务） | tracker 贴 2GB 顶后阵发劣化 2~4%；整机内存到头 |

快照闸（Redis `maxmemory` 决定）：512mb → 47.6 万，1gb → 85.9 万。

### 变更
- **对刷检测 `self_deal_check` 不再叠加拖垮 PG**（`apps/worker/src/jobs/`）。
  修复前：同 IP 多用户形态下 40 万档单次跑 4 分钟+、70 万档 50 分钟不结束；
  `JOB_HARD_TIMEOUT_SECS` 只掐 worker 侧等待，PG 上那条 SELECT 继续跑，下一轮
  再起一条 ⇒ 3 条叠加、PG 381%，直到手动 `pg_cancel_backend`。修复：
  - `per_group` 加组大小上限 20——超过的是一个 NAT 出口后面的真实人群，
    不是双账号对刷；**顺带消掉整组误报**（30 账号对照数据 227 对误报 → 2 对真命中）。
  - 一遍聚合产出「做过种 / 下过载的账号」数组，**全程不回表** `announce_ips`
    （PG 对 CTE 行数低估 200 倍 ⇒ 选 Nested Loop ⇒ 18 万次回表）。
  - 整条查询包在事务里设事务级 `statement_timeout`（30s，`set_config(…, true)`）：
    超时由 PG 自己取消，连接干净、**不叠加**。
  - 在正常形态的组上与原查询逐行相同。
- **tracker 的 PG 连接池可配**：`ANN_DB_POOL_MAX`（缺省 8）、`ANN_DB_ACQUIRE_MS`
  （缺省 30000），compose 已列出，改 `.env` 即生效。此前硬编码——重启后
  passkey 冷缓存 + 8 个连接 ⇒ 约 55 秒的 announce 拒绝窗口。
- **tracker healthcheck 发真实 HTTP 请求**：此前只 `</dev/tcp` 连端口，tracker
  被换页拖到「announce 整分钟 100% 超时」时内核照样 accept，一直报 healthy。
  现在等到 HTTP 状态行才算健康（`/` 回 404，要的是应用层在应答）。
- 新增 `docs/ops/capacity-limits.md`（容量边界报告）与 `scripts/loadtest/`
  （压测工具：`flux_ident` / `flux_load` / `flux_seed`）。

### 取舍
- **没做 passkey 回源去重**（同一用户并发未命中只查一次）：改的是鉴权热路径的
  并发语义，池调大后收益明显下降，留给单独一批带并发测试再做。
- 对刷检测在压测的极端形态下**仍会偶尔 30 秒超时放弃一轮**（3 小时 2 次，不叠加）；
  真实主站形态同查询 0.8~3.7 秒，碰不到。修的是「叠加 + 拖垮 PG + 误报」。

### 升级
- **无迁移。**
- **compose 两处变更，升级前先同步 `docker/docker-compose.yml`**：
  tracker 的 `healthcheck.test` 与新增的 `ANN_DB_POOL_MAX` / `ANN_DB_ACQUIRE_MS`
  （缺省值与代码内置值相同）。新旧 compose 与新旧镜像任意组合都兼容，但顺序
  仍是「先同步 compose、再 `update.sh`」。
- **worker 与 tracker 会重建**：tracker 重启有约 1 分钟的 announce 拒绝窗口
  （冷启动 passkey 缓存 + PG 池），客户端在一个 interval 内重试，不丢计费。
- 百灵与主站升级后如需调池：`ANN_DB_POOL_MAX=32`（先确认 PG `max_connections`
  留得下，api / worker 各自另有池）。
- 回滚到 dev.8：compose 的三个变更保留无害（旧镜像不读 `ANN_DB_*`；新探针对
  旧镜像同样可用）。

## [0.5.25-dev.8] - 2026-12-15

定位：论坛版块页手机端「以帖子为主」（站长 12-15：「论坛板块这里好浪费空间，
需要设计，要主要显示帖子，上面那些太占地方了」）。**纯前端，零迁移、零部署
文件变更。**

### 变更
- **手机端版块页页头压成两行**：原结构渲染出来是五行（返回链接、24px 版块名、
  筛选胶囊、被挤到下一行的关注按钮、再接版主栏）。现在是
  `← 版块名 ………… ＋关注` / `[最新|热门] [全部话题|公告|置顶|精华]`。
  工具条到首帖 357 → 143px（360px 及以上宽度）。
- **手机端版主栏跟着任务状态走**：原来九个按钮 + 一个下拉常驻，折成五行
  （218px，320 宽 270px）一直压在帖子上。现在没选帖子时只留一行入口
  （46px：标题 · 已选数 · 「全选本页」），勾选后操作按钮自动展开，取消后收回。
  桌面端始终全显示。
- **手机端版块页不再显示「回复 / 浏览数」栏**（更正 dev.7）：dev.7 只隐藏了
  首页的「最后回复」，版块页同一个位置的「回复 / 浏览数」被当作另一类信息
  留下了——其实是同一个问题。版块页行首还多一个 44px 的版主勾选框，
  390px 宽标题只剩 148px。隐藏后主体列 252px，20 行标题 / 作者行零截断。
- **窄屏筛选胶囊字号流式收紧**：两组胶囊 12px 时合计 340px，360px 宽放不下
  （差 4px）会折行。字号改为 `clamp(11px, 3.06vw, 12px)`，360px 及以上并排；
  320px 宽仍折行。未新增断点（门禁只许 640/768/1024/1280）。

### 仅手机端（<768px）
- 桌面端页头与版主栏布局逐像素不变（768 / 1280 宽下版主栏 11 个控件坐标
  逐项核对一致）；两页的右栏（最后回复 / 回复浏览数）照常显示。

### 取舍
- 页头第一行的关注钮与版主栏按钮 44 → 36px（口径同 dev.7 的资源库下拉 /
  站内消息工具条：横向并排无法外扩点击区，是真缩高）。操作按钮在展开后
  仍是 44px。全局 `--tap-min` 未改。
- 英文 / 日文版筛选胶囊文案更长（395~433px），手机上折成两行，无溢出，
  不为其压字号。

### 升级
- 无迁移、无 compose 变更。
- 升级后手机端如仍显示旧样式，是 Service Worker 缓存：关掉标签页重开，
  或强刷一次。

## [0.5.25-dev.7] - 2026-12-15

定位：论坛标签醒目化 + 手机端间距收紧（站长 12-15 反馈：「标签不够醒目」
「手机上不需要显示最后回复」「这四个按钮太占地方」「板块之间、功能之间
不需要留白太多」）。**纯前端，零迁移、零部署文件变更。**

### 变更
- **论坛标签胶囊更醒目**：原实现六种都是「淡底 + 同色字」，胶囊底与页面底的
  对比度只有 1.08~1.17:1，几乎看不出色块。现分两档——**版主认定**（已解决 /
  官窑 / 技术贴）实色底 + 卡片色字；**发帖类型**（投票 / 抽奖 / 悬赏）中性描边。
  30 套主题逐个实测，六种全部达到 AA（4.5:1）。dev.6 遗留的「官窑 28/30」
  一并解决：官窑改用 `--danger-text`（山海经两档专门的压底文字位）。
- **手机端（<768px）论坛首页不再显示「最后回复」栏**：右栏固定占 92px，
  把标题 / 作者 / 发布时间挤到只剩 190px，常被省略号截断。隐藏后主体列
  294px，30 行零截断。版块页的「回复 / 浏览数」是另一类信息，不受影响。
- **手机端论坛工具条压扁**：四个按钮看得见的胶囊 44 → 30px，点击区仍是 44px。
- **手机端论坛帖子行收紧**：行高 63 → 55px（30 行省约 240px），表头 39 → 33px。
  标题点击区随之从 44 缩到 34px（见「取舍」）。
- **手机端全站间距收紧**：顶栏到内容的留白 12 → 4px、页面内各块间距 12 → 8px
  （每页）；资源库三个下拉与「筛选」条、站内消息工具条的控件 44 → 36px。
  桌面端（≥768px）不受影响。

### 取舍（站长知情后选择）
- 控件高度 44 → 36px（资源库下拉、站内消息工具条）与标题点击区 44 → 34px，
  低于 44px 的触控建议值，也覆盖了 2026-12-06 手机审计把其中一批控件改到 44
  的结论。独立成行的控件（论坛工具条、资源库筛选条）用「点击区 44 / 脸面缩小」
  两头兼顾；横向并排的控件无法外扩点击区，是真把高度收到 36。
- 方形图标钮（「列设置」「⋯」）保持 44×44，未压扁。
- 全局触控下限令牌 `--tap-min` 未改——控件高度的收紧只落在具体组件上，
  每处可单独回退。

### 升级
- 无迁移、无 compose 变更。
- 升级后手机端如仍显示旧样式，是 Service Worker 缓存：关掉标签页重开，
  或强刷一次。

## [0.5.25-dev.6] - 2026-12-15

定位：论坛主题标签胶囊（站长 12-14 反馈：「已解决」标签很难看、要放到主题后面，
并新增两种版主可设的标签）。**含迁移 0572**（`topics` 加两列，幂等）。

### 变更
- **标签胶囊排到主题标题后面**：此前「已解决」是标题前面的一枚状态徽章，和
  公告 / 置顶 / 精华挤在一起。现在按两类分开排——**状态**（公告 / 置顶 / 精华）
  仍在标题前，**属性**（投票 / 抽奖 / 悬赏 / 已解决 / 官窑 / 技术贴）跟在标题
  后面。详情页头部与列表行共用同一套胶囊（顺序、配色只此一处）。
- **新增「官窑」「技术贴」两种标签**（版主 / 管理设置）：详情页的版主工具行多
  了两个开关；设了之后详情页标题后、版块列表、首页论坛流都会显示胶囊。
  与「已解决」不同，这两种**只有版主能改**——接口上带了这两个键就按版主权限校验，
  楼主改不了。
- 详情页标题头拆成独立部件（原页面文件贴着行数门禁）；七条同构的 UPDATE 语句
  收成一条。

### 已知问题
- 带颜色的胶囊在全部 30 套主题下的对比度：技术贴（中性字）30/30 达标；官窑
  （靛紫）28/30，不达标的两个是「山海经·浅色」与「lilac-night」。这是
  0542「已解决」徽章起就存在的既有问题（同一组配色在山海经浅色档下本就偏低），
  本次没有扩大。要让全部带色胶囊在所有主题达标，需要新增主题级语义色令牌，
  属设计系统改动，另行处理。

### 升级
- **含迁移 0572**：`topics` 表加 `official` / `tech` 两列（`ADD COLUMN IF
  NOT EXISTS`，默认 false，重跑无副作用）。api 启动时自动应用。
- 升级请用 `update.sh`（本次有迁移，脚本会先备份再切换）。
- 回滚到 dev.5：两列留在表里无害，旧代码不读它们。
- 无 compose 变更。

## [0.5.25-dev.5] - 2026-12-15

定位：tracker / worker 容量优化批（目标：活跃 peer 从 13 万量级撑到 40 万+）。
**无迁移。** 三个服务都有改动，必须**同版上线、同版回滚**（见「升级」）。

### 变更
- **tracker peer 快照改成分块形态**：旧形态是整张 peer 表序列化成一个 JSON 值
  （主站 13 万 peer 实测 41.9MB），每次落盘都要整表克隆 + 序列化，且单个
  大命令会阻塞 Redis 主线程。现在每个 swarm 一个 Hash，攒批写入（一轮 ≈ 0.5s，
  批内克隆上限 ≈ 2000 个 peer），a/b 两个空间交替、全部写完才切换游标。
  - 详情页「在线 peer」面板跟着改：每次请求只取当前种子那一个桶（旧形态每次
    都要拉整张表）。
  - Redis 占用：主站规模 42MB → 60MB。
- **tracker 重启后端口先监听、peer 表在后台恢复**：旧实现恢复完才监听端口。
  批量读取后主站规模恢复耗时 375ms（旧 218ms）。恢复不会覆盖恢复期间新进的
  announce。
- **announce 响应单遍扫描**：原来做种数/下载数/peer 列表各扫一遍表，现在一次。
  单次 announce 的响应耗时不再随全站 peer 总数增长。
- **worker 消费 announce 事件支持续拉**：一批拉满且时间预算未用尽时在同一轮
  继续拉。13 万 peer 下用不上，40 万以上才有区别。
- **announce 幂等键清理从每分钟 3 次降到约每 10 分钟 3 次**：原来这条 DELETE
  每次扫完默认分区的整个主键索引（主站均值 636ms、最大 7.6s），实际满足条件的
  只有几百行。
- **tracker 内存上限可经 `.env` 调整**（`FLUX_TRACKER_MEM`，缺省 1g 不变）。

### 保护
- **快照写入前先做内存预估**：Redis 打满后会拒绝一切写命令，包括计费事件流。
  快照装不下时整轮跳过并打一条告警（「peer 快照装不下」），不再硬写。
  当前 512mb 的上限安全到约 45 万活跃 peer；超过后请调大 `maxmemory`。

### 升级
- **tracker、api、worker 三个镜像必须同版上线，回滚也要三个一起回**。只回滚
  api 会让详情页在线面板在 30 分钟后变空；只回滚 tracker 会让面板显示 0 人。
- **compose 有改动**（tracker 内存参数化 + Redis 注释），两站需按行合并后再升级。
  缺省值不变，不设 `FLUX_TRACKER_MEM` 时行为与之前相同。
- 升级后可看一眼 tracker 日志，不应出现「peer 快照装不下」；出现了说明 Redis
  实际占用比预估高，需要查。
- `FLUX_TRACKER_SNAPSHOT_SECS` 保持缺省 60，不要调大。

## [0.5.25-dev.4] - 2026-12-14

定位：两处界面修复，均为纯前端改动。**无迁移、无接口变更、无部署文件变更。**

### 修复
- **顶栏「更多」的三级菜单向左弹出**：顶栏收纳上线后，「更多」在宽屏下一项不收、
  停在屏幕中间（1280 宽下右边还空着 616px），它的子菜单却仍按「我是最右一项」
  向左弹，与屏幕宽度无关，1920 宽下同样如此。现在子菜单的方向按真实位置判定：
  向右弹会超出屏幕才向左。「更多」面板自身的右缘对齐（防出屏）保持不变。
- **页脚周边留白**（接 dev.3，站长反馈「还是空得大」「手机上页尾太高」）：
  - 桌面：内容到页脚之间原是三层留白叠加，合计 114~146px。dev.3 只收了其中
    一层（72px 起）；现在去掉内容区底部内边距、页脚上外边距 40 → 24，合计
    66~98px（7 个页面实测）。页脚内到首行文字的 42px 是卡片自身留白，保留。
  - 手机：页脚 226px → 143px（资源库页 255 → 143）。版权行靠左、宽度到中间
    「发布」圆钮左缘为止，不再靠垫高避让底部菜单、圆钮、搜索钮和右下角悬浮
    按钮；放不下时日期掉到第二行，不截断。「Powered by FluxTorrent …」在手机端
    不再显示——版权行本身就是进「关于」页的链接，入口没有丢。
  - 平板（768–1023）的页脚未动。

### 已知问题
- 视觉回归基线图未重拍：该测试用的主题名（`brand`）与仓库里基线文件的命名
  （`baozi-*`）早已对不上，属既有问题，不在本版处理。

### 升级
- 无迁移。按常规流程升级即可，升级前备份照常。

## [0.5.25-dev.3] - 2026-12-13

定位：12-12 审计批的落地修复 + 两处站长反馈。**无迁移**。其中三件是线上正在
发生的问题：日任务停摆、站内信重复发送、娱乐屋夜场皮肤不生效。

### 修复
- **8 个日任务在主站静默停摆约 9 天**：worker 的日任务调度写了「首轮跳过」，而
  计时器的第一次触发是立即的——跳掉之后要等进程连续运行 24 小时才会跑第一轮。
  每次发版 worker 都会重启，所以分区维护、风险评分日轮、注册清理、匿名统计、
  自动审种日报、**月度契约结算**、反作弊回测、IYUU 辅种缓存清理这几项自 12-03 起
  一次都没运行，且没有任何报错。现在进程启动 90 秒后补跑第一轮。
  - 连带修复：announce 日分区自 12-07 起一个没建出来，900 多万行全落在默认分区，
    清理变慢。分区创建逻辑已改，断更后能自己补回来。
- **站内信被重复发送**：线上有 3 个 worker 进程。旧的取信方式在语句结束时就
  释放了锁，三个进程每轮捞到同一批待发邮件、各发一遍；已发出的信下一轮还会
  再发。现在改成原子认领加租期，一封信同一时间只会被一个进程处理。
- **娱乐屋夜场皮肤从来没有生效过**：那张样式表里 56 条规则的写法有误（选择器
  顺序写反），在所有夜间主题下一条都不命中。已改正。
- **升降级在极端分享率下整批回滚**：上传/下载比超过约 21.5 万 : 1 的用户会让
  一条覆盖全站的计算溢出报错，整条升降级更新回滚、升降级与降级预告停摆。
- **卡牌碎片余额为负时抽卡永久报错**：历史补发没写流水或手工改过余额的用户，
  碎片行写入触发约束报错，抽卡 / 合成 / 升级 / 分解全部 500。
- **做种契约页**（站长反馈「想把契约改成 2T 怎么弄」）：当月已签的档位是改不了的
  ——后端只翻自动续约、不换档——但页面上两个按钮照常可点，还都提示「签约成功」。
  点 2TB 想升档的人以为签上了，实际只是把 1TB 的自动续约关了。现在：
  - 已签的那一档换成「关闭 / 开启自动续约」两个按钮，写明档位已锁定；
  - 同类型的其他档位去掉按钮，写明「当月已签 X，换档需等下月重新签约」；
  - 站长停用或改过已签档位时，页面顶部补一张带开关的卡，保证还能关掉自动续约；
  - 「当月」按月份判断（只看「进行中」会把上月还没结算的契约也算进来，导致
    当月想签也签不了）。
- **详情页付费下载一点就扣费**：此前只有列表行有二次确认，详情页手机操作条上
  点一下直接扣魔力。现在与列表行一致：先弹确认，按钮上直接显示价格。
- **发种可重复提交**：提交成功后按钮没有保持禁用，2.5 秒内再点会发出两条请求。
- 桌面端内容与页脚之间的空档从 136px 收到 72px（内容容器底部留白 96→32）。
  手机与平板的留白未动。
- 消息中心只有一页时不再渲染空的分页条。
- 淡彩夜间主题的链接文字对比度从 2.13:1 提到最差 7.27:1。

### 运维
- **升级前自动备份**：回滚只回镜像、不回迁移。升级脚本现在在「本次会应用新
  迁移」时先备份，备份失败则中止升级（线上保持旧版本）。本次无迁移，不会触发。
- 备份脚本按 compose 的容器名取容器（此前写死，站点改名后会静默漏掉附件卷）。
- compose 给 api 服务补上 JWT 算法相关的四个环境变量（缺省空，行为不变）。
  此前只注入了 worker，RS256 站点的 api 与 worker 签名算法会对不上。
- nginx 示例配置的上传体积上限 1MB → 16MB（附件上传默认允许 8MB）。

### 已知问题（本版未改）
- 视觉回归基线截图的是内容容器，底部留白变化后现有 20 张基线图需要重新生成。
- 夜场皮肤生效后暴露：娱乐屋顶部「今日好运已刷新」卡片里的按钮，文字与底色
  相撞，看不清。
- 桌面窗口较窄（约 1280px）时，滚到页面最底部，右下角悬浮的「至顶端 / 至底端」
  会压住页脚的版权行。

### 升级
- 无迁移。web / api / worker / tracker 四个镜像都有变化：api（两处查询修正）、
  worker（调度、发件箱、升降级）、web（其余全部）。
- 升级后请核对后台任务面板：上述 8 个日任务的「上次运行」应更新到升级后的时间。

## [0.5.25-dev.2] - 2026-12-11

定位：一处交互修复。站长反馈「抽卡结果页没有关闭入口」。

### 修复
- **抽卡结果页没有关闭入口**：十连 / 单抽的结果页上，右上角唯一的按钮是「跳过演出」，
  而牌全部翻开后它已经无事可做——点了没有任何反应。想回卡池只能点顶部页签
  （此时高亮的是「卡池」，不像一个关闭动作），或点左上角返回箭头直接离开整个抽卡页。
  - 同一位置改为二选一：**演出中显示「跳过演出」**（只负责翻牌），**牌全翻开后自动
    变成「完成」**，点击回到卡池。
  - 「完成」用页头购买按钮同一套金色（实心），与描边的次要按钮区分主次；高度与
    同排控件一致（32px）。
  - 实测（真实抽卡 + 真实鼠标点击，五个视口 1280 / 1024 / 768 / 390 / 360，31 项全过）：
    抽完瞬间按钮为「跳过演出」→ 翻开后为金色「完成」（61×33，完整在视口内）→
    点击后回到卡池。

### 已知问题（本版未改）
- 结果页点「再抽十连 / 单抽」时的「抽卡券不足」提示条会压在卡面上。它是为卡池页
  （底部有按钮栏）设计的悬浮提示，结果页没有那个栏。单抽时那张大卡本身就延伸到
  标题栏下方，标题栏和卡之间没有放提示条的空间——需要把它改成结果页内的占位
  元素，改动比本次大，单独处理。

### 升级
- 无迁移，纯前端改动（web 镜像）。为保持版本口径一致，api / worker / tracker 同步
  升版本号，内容无变化。

## [0.5.25-dev.1] - 2026-12-11

定位：抽卡券购买链路修复。站长反馈「商店的抽卡券不需要限制购买数量，卡牌页面
也没有购买抽卡券的地方」——排查下来是三个各自独立的问题叠在一起，其中第三个
比反馈的更严重：卡牌页的购买入口**点了没有任何反应**，自 11-27 抽卡屋重制起如此。

### 修复
- **卡牌页买不了抽卡券（购买弹窗从未渲染）**：`TicketBuyModal` 组件只被 import、
  从未放进页面——`setModal("buyTicket")` 把状态置上了，却没有对应的弹窗。页头
  的 `+`、右栏的「魔力商店 → 购买」三处入口全是死的。现已在舞台里渲染。
  实测对照（同一账号，真实鼠标点击）：修复前点入口无任何弹窗；修复后五个视口
  （1280 / 1024 / 768 / 390 / 360）三个入口均打开「购买抽卡券」弹窗。
- **十连包一次只能买 1 份**：商店 SKU 的「可否叠加购买」由 `config.stackable`
  决定，缺省 false——对装扮 / 头衔这类唯一性道具是对的，但抽卡券是消耗品。
  线上「抽卡券 · 十连包（10 张）」因此每次只能买 1 包，想买 50 张要下单 5 次。
  - 后端：`kind=gacha_ticket` 一律按可叠加处理，不再依赖这个易漏的标记
    （`domain::shop::stackable_allowed`，新增 2 条单测）。其余类规则不变。
  - 前端同口径：卡牌页购买弹窗与商店列表原先各写一遍 `config.stackable === true`，
    后端放行而前端不渲染数量控件就会漂回「一次只能买一份」。现统一走
    `lib/domain/shop-stackable.ts`——此后即便新建券 SKU 忘配 `stackable` 也不限购。
  - 数据：迁移 **0571** 把现有抽卡券 SKU 的 `stackable` 置为 true，让存量数据
    与规则一致（补数据；前端显隐已不依赖它）。
  - 实测：真实请求「十连包 qty=3」修复前 `400 该商品不可叠加购买，数量固定为 1`，
    修复后 `200`，券 +30、扣 13,500 火花、流水一包一条；`qty=101` 仍被拒、
    装扮类 `stackable=false` 买 2 件仍被拒。页面上：数量可选 1–100，选 3 后
    总价实时变为「3 × 4,500 = 13,500 魔力」。
- **卡牌页购买弹窗按实际总价扣火花**：数量放开后暴露的连带问题——成功回调原先
  只按单价扣本地余额、提示固定写「+10 抽卡券」，买 3 包只扣一包的钱，弹窗里余额
  虚高、下一单的「余额不足」预判失准。现按 `BuyButton` 回传的实际总价扣减，
  提示张数按实际购买量（3 包 = +30）。

### 界面（卡牌页）
- **购买入口看得见了**：此前唯一能点的是页头一个 32×32、没有文字的 `+` 图标，
  和旁边的 `i` 同款——等于没有入口。现在：页头新增金色文字按钮「＋ 购买抽卡券」；
  券余额药丸本身可点开购买（末尾带 `+`），此前它打开的是说明弹窗。
- **「获取抽卡券」面板恢复显示**：它在 ≤1280 被两条 CSS 整块隐藏，原设计的
  替代件 `.src-line` 从未实现。已移除隐藏规则与死代码；手机上整个右栏本就不显示，
  入口由页头承担。
- 「获取抽卡券」里的说明**全部与事实不符**，已按代码与券流水（只有
  `daily_free` / `milestone` / `shop` / `grant`）改写：
  - 原「完成 3 项当日任务 +1 券，每日 04:00 刷新」→ 任务并不发券。改为
    「每日签到 +1 券；连签达到档位的当天额外 +1」。
  - 原「1200 魔力兑换 1 券，**每周限 5 次**」→ 实为 500 火花 / 张、十连包
    4,500，且**没有任何次数限制**。改为「用火花购买，单张或十连包，购买数量不限」
    （价格不写死，由购买弹窗实时读取）。
  - 原「每 5000 魔力利息结算 1 券，上限 10 券 / 月」→ 银行从不发券，**删除**。
  - 面板对应行：「每日任务 +1」改为「每日签到 +1」并直链 `/checkin`；
    「银行结算 +1」删除。四语字典同步（`daily` 改值、`bank` 键移除，
    新增 `dailySpan` / `shopSpan` 两条说明文案）。
- **券来源说明弹窗（「券从哪来」）**：同样把「任务 / 每周限 5 次 / 银行结算」
  三条不实说明改为签到与商店两条真实来源，文字走字典（四语）。

### 升级
- 本版含 **1 个迁移**（0571，纯数据：只改 `kind=gacha_ticket` 且 `stackable`
  不是 true 的行）。隔离库实测全表 34 个商品只有「十连包」1 行变化，价格 /
  `qty` / 配额未动，重跑无变化。
- 0571 的条件只看 `kind`，**不看站点是否启用抽卡**：百灵虽然抽卡未启用，库里
  同样有两行券 SKU，「十连包」也会被置为 true（各站 UPDATE 1 行）。这与后端
  新规则一致，抽卡未启用的站点没有用户能买卖券，无实际影响。
- 升级后请核对：台账 571、`shop_items` 里两个抽卡券 SKU 的 `config.stackable`
  均为 true。

### 未在本版范围
- 抽卡屋其余硬编码中文（`gacha-stage-modals*.tsx` 的规则 / 概率 / 兑换 / 战绩
  说明，现存 4 处）未走 i18n 字典——存量问题，本版只迁走了本次新写的券来源
  两条，并修正了与事实不符的几条说明。

## [0.5.24] - 2026-12-11

定位：**正式版**——收编 0.5.23-dev.1 ~ 0.5.24-dev.7 八个预发布版与其后的两项改动
（第八轮界面体检的宽屏控件收紧、抽卡「百美千娇」108）。本版**后端 Rust 源码零改动**
（`apps/api`、`apps/worker`、`apps/tracker`、`crates` 相对 0.5.22 只变了版本号行），
改动集中在前端样式与组件、一条数据迁移、一条 CI 修复，外加新增的抽卡内容。

### 界面（八轮体检，明细见各预发布段）
- **手机端**：公告条 + 页头让出首屏（dev.1）；勋章图鉴去空高、排行榜去内部术语
  （dev.3）；头像挂件 / 出品方改两列（dev.4）；页头降级惠及 36 页、保种区 /
  娱乐屋 hero 重排、统计条三列（dev.5）；可点目标 153 → 40 处、签到日历 320 宽
  溢出清零、下拉入场与按压反馈（dev.6）；字体 404 清零、下拉离场动画、夜间主题
  对比度、长尾小目标（dev.7）。
- **桌面 / 平板（≥768px）功能按钮纵向收紧**（第八轮）：切换标签、快捷金额、行内
  操作等 12 个按钮类高度 44 → 32px，**字号一律不变**；手机档（<768px）不受影响，
  仍守 44px 触控底线。页高：魔力商店 −138px、银行 −33px、种子列表 −12px。
- 签到页「近 12 个月」说明文字 9.6 → 12px。
- 聊天室改为最新在上（新 → 旧）。
- 百灵站左上角站点 logo 破图修复。

### 新增
- 抽卡：**百美千娇 108**——传统四大美人、后妃命妇、秦淮名伎、神话仙姬、侠义侠女、
  才女诗姬与古典小说女性形象。迁移 **0569**（卡牌 + 专属卡池，经济参数与红楼 /
  三国池逐位同源）与 **0570**（卡面缩略图直链回填；原图不入库）。卡册整页 108 张
  吃缩略图，不占本站带宽。

### 数据
- 迁移 **0568**：`gacha_series` 西游的 key 由 `xiyou-60` 改为 `xiyou-108`（纯展示
  串，卡与系列靠 id 关联，不影响任何数据）。

### 修复（CI）
- `release-automation` 的 Release 正文改为走环境变量注入——此前正文含反引号 /
  括号时内联展开被 bash 当语法解析，整步失败（0.5.22 的 Release 因此没能自动转正）。

### 仓库
- `.gitignore` 补「百美」原画目录；`.dockerignore` 补 `apps/web/public/gacha/`
  ——此前从工作区本地构建 web 镜像会把约 1.5GB 卡面原画烤进镜像层（本地镜像
  6.69GB，CI 正式镜像 610MB）。只影响本地构建，不影响线上镜像。

### 升级
- 本版相对两站在跑的 0.5.24-dev.7 新增 **2 个迁移**（0569 / 0570）；相对上一个正式版
  0.5.22 共 **3 个**（另有 0568，已随 0.5.23-dev.1 上线）。均为纯数据写入、无表结构
  变更，秒级完成。
- ⚠ 两站库目前停在 0568，本次补跑 2 个（0569 / 0570）。sqlx 按版本号顺序补齐，已在
  隔离库里用「台账停在 568、抽卡已启用」和「台账停在 568、抽卡未启用」两种形态各
  实测一遍；升级后请核对台账里 569 / 570 均为 success、主站抽卡多出「百美千娇」
  108 张卡。
- 抽卡未启用的站点（百灵）：0569 / 0570 的站点守卫会整段跳过，只记台账、不写
  任何抽卡数据。

## [0.5.24-dev.7] - 2026-12-10

定位：第七轮——清偿第六轮留下的四项遗留。全部改动只在 <768 手机档与「深底浅
强调色」主题下生效，桌面端逐项零变化。

### 遗留清偿（均为最终镜像实测）
- **字体 404**：`fonts-tide.css` 里 101 条 Noto Serif SC 声明指向 11f80679 已删的
  分片——那次只删了文件、没重新生成 CSS。每页导航都带 3 ~ 9 个必然失败的字体
  请求。实测补回分片的代价是全站每页多下 100 ~ 400KB（品牌名与 sr-only 标题
  在 400 字重也会命中 700 面），故删除声明：每页字体请求 4 ~ 10 → 1、404 → 0；
  中文衬线继续走系统字体栈，观感与线上一致。生成器 `tide-fonts.py` 同步摘族。
- **下拉离场动画**：主题 / 语言下拉关闭时原先是节点当场移除。新增
  `usePresence` 把「是否渲染」与「是否打开」拆开，离场 120ms 播完才卸载
  （`animationend` 132ms 触发卸载，240ms 超时兜底，余量 108ms）；关闭后立刻重开
  不会被旧定时器卸掉。动效检查严重项 ✗ 1 → 0。
- **夜间主题 chip 选中态**：14 套夜间主题（brand-night + 13 套淡彩夜款）的
  `--sky-deep` 是浅色，白字压上去只有 1.2 ~ 2 : 1；另山海经的 `--text-on-accent`
  是深墨却被写死的 `#fff` 覆盖。改为：文字色走 `--text-on-accent`，夜间主题底与
  字成对换成 `--sky-soft` + `--text-strong` + `--sky-deep` 描边。
  30 套主题实测：不达标 15 → 0 套（最低 1.18 → 5.52，最高 13.54）。
- **荣誉墙「主页」链接**：`--sky-text` 在 13 套夜间淡彩里未定义，回落到为白底
  设计的深蓝。改用主题主文字色 + 下划线。30 套实测：不达标 16 → 0 套
  （最低 1.58 → 7.63）。
- **长尾小目标**：新增显式工具类 `.tapx`（矮链接）/ `.tapx--x`（窄链接）/
  `.tapx-row`（整行 flex 容器），逐处挂载 21 处，另补 BBCode 工具栏单字母钮宽度、
  保种 / 拯救区标签药丸、抽卡屋「详情」、/subtitles 三个行内原生下拉（26px）。
  360 宽可点目标 **44 → 1 处（22 → 1 页）**；320 宽 45 → 4 处。剩下的 1 处是
  /subtitles 搜索框的视觉隐藏 `<label>`（1×1，屏幕阅读器专用，用户看不到也
  不需要点，探针把它算作小目标属口径问题，不为它改无障碍实现）。

### 全站对比（基线镜像 dev.6 vs 最终镜像，同一浏览器 / 账号 / 等待时间）
- 360 宽 93 页 + 4 页单量：页高变化 ≥24px 的 **变矮 0 页 / 变高 0 页**；横向
  溢出 0 → 0；首屏占用 29.1% → 29.1%；空框 20 → 20。扩靶全部靠内边距 + 等量
  负外边距，排版零变化。
- 320 宽 34 个内容最密的页：横向溢出 0 → 0。
- 桌面 1280 宽 34 页：页高 / 溢出 / 首屏占用 / 空框逐项零变化。

### 门禁
- ci_local 全量 EXIT=0（三轮）；tsc、eslint 通过。
- 三个基线文件随行号平移定向重登记、计数不变：`line_limit`（fonts-tide.css
  超宽 225 → 24、tide-fonts.py 2 → 1，并清掉 3 条指向已删文件的悬空条目）、
  `design_guard`（3 个文件 +3 行）、`i18n`（locale-switcher +2 行，
  全仓命中 14664 → 14664）。未抬任何阈值。

### 本轮自查出并修掉的问题（都发生在发布前）
- 离场超时首版 160ms，与「点击 → 动画开始」的 React 提交延迟（约 30ms）+
  120ms 动画只差 10ms，慢设备上兜底会先砍节点、截断离场。调到 240ms。
- `.tapx--x` 的宽度改了两版才对：首版只有 `min-width`，对表格单元格里的行内
  链接无效（display:inline 不认 min-width）；二版只留横向内边距，又被
  「flex: 0 1 auto + 省略号」的标题链接挤掉（/forums 仍 25px）。两版都是全站
  扫描抓出来的。终版两条声明并存，覆盖 inline / block / flex 子项三种环境。
- /subtitles 的三个下拉：一度把顶部的 40px 筛选下拉当成了目标（选择器取到了
  第一个 `select[aria-label]`），误判「已达标」并撤掉了有效的高度类。逐帧量
  尺寸 + 列出全部 select 才分清：矮的是上传表单的语言下拉与字幕卡里的评分。
- 清理实验文件时通配符 `plexmono--F6*` 误删 10 个已跟踪的等宽字体分片，
  从 HEAD 恢复后改用精确文件名。
- 两处尺寸类（/api-docs 按钮、/subtitles 评分下拉）首版未包进手机档，
  桌面对比时发现后收回。
- 测量方法本身踩的坑（结论因此反复过，均以最终镜像复测为准）：不可见窗口里
  改 `data-theme` 后样式不重算、CSS 动画与定时器被冻结 / 节流；页面内探针
  用正则解析 `color(srgb … / 0.94)` 会读错；对比度算式丢了 alpha。
  可复现的做法：独立无头浏览器 + 每套主题真实重载 + 读真实元素的计算样式。

### 遗留（未改，待定）
- 底部标签栏文字对比度：16 套主题在 3.88 ~ 4.46 : 1（13 套夜间淡彩 + sprout /
  summer / dragon），略低于 4.5。换任何一个现有文字令牌都不改善（这些主题里
  `--text-sub` 与 `--text-muted` 同源），需要动主题级令牌或标签栏底色，
  会波及全站次要文字，建议单独立项。
- 桌面端长尾小目标（1280 宽约 444 处 <32px）不在触屏口径内，本轮未动。

## [0.5.24-dev.6] - 2026-12-10

定位：第六轮界面体检——在 dev.5 之上以「资深 PT 用户 + 设计团队」视角逐页看
真实画面，并用机器截图 + 动效检查复核。重点是手机上点不中的小目标、空态白板、
以及几处「一行一个」的平铺。除 3 条动效规则外全部只动 <768 手机档。

### 可点目标（手机上 <32px 的链接 / 按钮数，同口径探针）
- **153 → 40 处（31 → 19 页）**@360 宽；**154 → 42 处（32 → 20 页）**@320 宽；
  没有任何一页变多。清零的页面：/users（25）、/ban-log（20）、/medal-wall（18）、
  /tasks（6）、/links/apply（5）、/offers /reports /medals /apply /self-unban。
- 修法是通用件从源头改，不是逐页打补丁：主按钮 28 → 36、表格右对齐操作列
  链接 17 → 32、用户名链接、荣誉墙用户名与档案链接、控制面板入口、友链站点名、
  页头返回、登录页「返回登录」。

### 调整（均为最终镜像实测）
- **签到日历 320 宽横向溢出 6 → 0**（悬了两轮的遗留）：干支「廿三己酉」四字
  放不下时自动折成两行，信息不丢；360 / 390 / 414 / 768 / 1024 / 1280 逐项不变。
- **等级要求 /classes 进度卡**：4 个指标单列 → 两列，365 → 161px。
- **荣誉墙 /medal-wall**：恰好 4 格的统计条排成一行 115 → 52；筛选 chip 与
  排序下拉 44 → 36；首张荣誉卡 472 → 393。
- **封禁记录 /ban-log 查状态表单**：标题 / 输入框 / 通栏按钮三行 140 → 一行 60
  （320 宽按钮自然换到第二行）。
- **空态白板 .ui-empty**：167 → 111（普通档，如 /collections 223 → 167）；
  紧凑档再收一档到 84（/jixiao /invites）。
- **魔力商店 /shop**：工具行里那排纯装饰图标（不参与筛选）360 宽折成两行
  占约 100px，改单行横滚，高度 46。
- **宽表横滚提示**：会员侧宽表（/users 要横滚 656px、/donate 569、/classes 456）
  右缘画 14px 渐隐；只在真溢出时出现，滚到头自动消失（纯 CSS 滚动驱动，
  不支持的浏览器无提示也无副作用）。
- **PWA 安装条**：「安装」按钮原先没写文字色，继承了条上的深色正文，在 tide
  主题族下深字压深底（对比度 1.57 : 1）→ 改用 `--text-on-accent`（11.1 : 1）；
  两个按钮命中区 24 → 32px，条高不变。

### 动效（oil-motion-effect 检查，登录页 390 宽）
- 主题下拉、语言下拉：打开时由直接闪现改为上浮淡入（200ms，走 `--motion-*`
  令牌）；开启「减少动态效果」时整条关闭。
- 登录、两步验证两个按钮：补上按压反馈（原先只有 hover / focus）。
- 机器检查的严重项 ✗ 2 → 1；剩余 1 项（下拉关闭无离场动画）见下方遗留。

### 全站对比（基线镜像 vs 最终镜像，同一浏览器 / 账号 / 等待时间）
- 360 宽 97 页：可点目标 153 → 40；横向溢出 0 → 0；空框 26 → 20；
  变矮 8 页（合计 −546px），全部是本轮改过的页面。
- 320 宽 98 页：可点目标 154 → 42；横向溢出 **1 → 0**；空框 27 → 21。
- 桌面 1280 宽 98 页：页高 / 溢出 / 首屏占用 / 空框**逐项零变化**。
- 30 个主题：本轮改动的组件对比度与基线逐项相同（0 项变化）。
- 变高的 3 页是可点性取舍，均无重叠：/ban-log 申诉链接 17 → 32（+160 / +212）、
  /tasks 领取按钮 28 → 36（+48）、/checkin 日历 320 宽干支折行（+51）。

### 本轮自查出并修掉的问题（都发生在发布前）
- 为过行宽把一条 CSS 选择器拆成两行，压缩后换行变成「后代」组合器，规则失效
  且页面比原先更糟。该规则改为页面专有类名 `.banlog-lookup`。
- 「块级链接外扩」首版写成全局选择器，命中 /subtitle-groups /networks 共 40 个
  自带内边距的卡片链接，把它们压成 22px 上下重叠——页面总高反而变矮，在对比
  报告里看起来像优化。已收窄为 `.linkapply-list`。
- 空态通用规则首版把紧凑变体撑高了 4px；安装按钮内边距算法只有 28px 而注释
  写 32px；下拉入场首版在「减少动态效果」下仍在位移。均已修正。

### 门禁
- ci_local 全量 EXIT=0；tsc、eslint 通过；六个样式门禁全部 exit=0。
- `design_guard`：ban-log/page.tsx 两处存量代码因表单加类名行号 +3（106/125 →
  109/128），定向重登记，计数不变（纯行号平移）。未抬任何阈值。
- `ui_design_guard` 曾拦下一次野断点（`@media (max-width: 340px)`）：日历改为
  不依赖断点的解法后回到基线 10 处。

### 遗留（未改，待定）
- 13 套「夜间淡彩」主题下筛选 chip（1.2 ~ 2.2 : 1）、荣誉墙档案链接
  （2.4 ~ 2.6 : 1）、底部标签栏文字（2.85 ~ 2.99 : 1）对比度偏低。与本轮之前
  完全相同，属主题令牌存量；涉及 13 个主题的取值，未动。
- 主题 / 语言下拉关闭时仍是直接消失（离场动画需组件层延迟卸载）。
- 长尾小目标 40 处（每页 1 ~ 5 处，多为文字型链接：帖子标题、用户名、BBCode 钮）。
- `fonts-tide.css` 声明的 102 个 `'Noto Serif SC'` 700 字重切片文件不存在
  （线上 404），标题中文回退系统字体。

## [0.5.24-dev.5] - 2026-12-09

定位：第五轮界面体检——在 dev.4 之上先量全站基线（99 页 × 360 宽），再按
数据从高到低修。共 8 项修复，全部只动 <768 手机档，桌面（≥1024）零变化。

### 调整（均为最终镜像实测，360 宽，主体内容第一条的起始位置）
- **页头 PageHeader 手机降级（ui.css 一处，36 个页面同时受益）**：眉标与
  标题同行，副标题独占一行。无右侧槽的页 87 → 67px；窄右侧槽
  （/invites /me/achievements）87 → 67、119 → 85；宽右侧槽（/about /api-docs
  /my-spark）119 → 97。实测 10 页 × 320/360/390 零相交、零出框。
- **保种区 / 复活区 hero 重排**（preserve-pm.css）：图标与眉标不再占位，
  6 个统计项 3 列 × 2 行。hero 379 → 207px（320 宽 453 → 243），列表起始
  位置 635 → 464。
- **娱乐屋首页**（arcade-sweet.css / arcade-fx.css）：hero 眉标与标题同行
  175 → 144px；五个快捷入口由 2 行（155px）排成 1 行（69px）。首张游戏卡
  起始位置 514 → 397。
- **统计条 .pgstats 两列 → 三列**（layout.css）：5 格 215 → 115px，3 格
  144 → 58px。/myhr /my-spark /me/achievements /medal-wall /jixiao 等共用。
- **API 文档（/api-docs）**：手机上说明段收进折叠壳，端点列表 435 → 351。
- **关于本站（/about）**：手机上技术栈介绍排到信息卡之后，主体 364 → 215。
- **友链申请（/links/apply）**：标签与输入同行，每字段 104 → 66px，
  表格 912 → 684；提交按钮统一到 44px。
- **dev.1 两处疏漏**：删掉 layout.css 里恒被覆盖的 `#main-content`
  padding-top 死规则；公告条注释改为与实际一致（32px，非 36px）。

### 全站对比（同口径探针，基线镜像 vs 最终镜像，99 页 × 360 宽）
- 主体上移 >3px：37 页；基本不变：41 页；下移：0 页
- 首屏占用 ≥28% 的页：36 → 28；≥35% 的页：15 → 12
- 新增横向溢出 / 文字裁切 / 横滚容器：0
- 桌面回归（1280 / 768 × 10 页逐项对比）：页头、统计条、娱乐屋、友链表单
  全部与基线一致；30 个主题 × 4 页无相交、无出框、无溢出

### 核实（非缺陷，不改）
- 「一行一个」计数最高的 /faq（45）是探针把收起的 `<details>` 答案算进去了
  （用户看不到）；/friends（12）是投票选项，本就该一行一个；/upload、
  /appeals 是表单，字段独占一行是正确形态。探针已修正（排除关闭的
  details）。
- 全站表单表格 `tr` 改 flex 的方案实测否决：控制面板「默认分类」多选行
  842 → 874、级联行 514 → 688（富控件被挤窄反而变高）。只修 /links/apply。
- 游戏页（/gacha 及各玩法页）的舞台是内容本身，上方占用不改。
- 11 个未识别主体的页面（/offers /artists /textbooks /forums/new /seasonal
  /self-unban 等）全是空态或短页，无需改。

### 门禁
- `design_guard` 在 dev.4 上本就是红的（dev.1~dev.4 四笔提交造成的行号
  平移，非新增违规）：已对 4 个文件定向重登记，全库违规总数
  1359 → 1355（只降不升）。
- ci_local 全量 EXIT=0；tsc、eslint 通过。

### 遗留（需站长拍板）
- /checkin 在 320 宽下万年历向右溢出 6px（0.5.22 把干支行提到 10px 的
  副作用：7 列 × 39px 干支 + 卡内边距 > 320px）。360 及以上为 0 溢出。
  纯 CSS 无解，需在「字号 / 卡内边距 / 极窄屏隐藏干支」间取舍。
- 保种区、复活区在 320 宽下「列设置」按钮文字省略（基线即有）。

## [0.5.24-dev.4] - 2026-12-09

定位：第三轮界面体检——把两处「一行一个」的方卡列表在手机上改成两列网格，
省纵向、突出内容密度。桌面档不动。

### 调整
- **头像挂件（/avatar-frames）手机端改两列**：原 FRAME_GRID 强制 max-md 单列，
  每个挂件占一整行（头像+名+价+按钮本是方卡）。360 宽两列完全放得下，
  卡内边距同步收紧——首屏可见挂件数翻倍，桌面（≥md）仍自适应多列不变。
- **出品方（/networks）手机端改两列**：原 `sm:grid-cols-2` 在 <640 走单列，
  出品方卡片只有「名称 + 收录数」一行，单列即一行一个长龙（14 家滑很长）。
  手机改 grid-cols-2、卡内边距 max-sm 收紧，14 家一屏收拢。

### 核实（非缺陷，不改）
- /offers、/subtitles 表格：包在 .brand-wide-table-scroll(overflow-x:auto) 内，
  窄屏在容器内横滑，页面本身零横向溢出——是设计内的横滚，不是破版。
- /dressup 装扮为「图标+多行文案+按钮」横排卡，非方卡，保持单列更可读。
- /clients 客户端指南为长文本卡，单列正确。

### 验证
- 真机实测（Playwright 登录态，水合后）：avatar-frames 手机 2 列/桌面 6 列；
  networks 手机 2 列（14 家、卡高 42px）。40+ 页全量扫描 ovx 均为 0。
- 门禁全绿：ui_design/ui_review/dom/hex/view_layout/明暗对比/tap/tiny/
  design_cov/i18n/line_limit/repo_hygiene 全 exit 0；next build + tsc 通过。
## [0.5.24-dev.3] - 2026-12-09

定位：第二轮全站界面体检（手机 360 / 桌面 1280 逐页真机实测），清理余下
的「巨卡/平铺」空高与用户界面里的内部术语。桌面档一律不动。

### 调整
- **勋章图鉴（/medals）手机端卡片去空高**：单卡原约 330–350px，空高来自
  描述行的 44px 触控下限（描述是不可点说明文字）、卡片内边距与页脚。
  手机档收 :描述 min-height 0、内边距与间距各收一档——单卡实测降到
  218px（省约 120px/卡），二十枚少滑三四屏。桌面（≥768）仍是完整规格表。
- **排行榜（/top）页头去掉内部术语**：副标题原文「Top Charts · 六榜口径
  （top.php）」把源码文件名与「口径」暴露在用户界面；四语言统一改为
  面向用户的一句话（如「总魔力 · 上传 · 下载 · 做种 · 发种，六类榜首实力榜」）。

### 验证
- 真机实测（Playwright 登录态，水合完成后）：勋章卡 218px、排行副标题已改；
  /donate、/messages、/my、/shop、/bank、/ 等页无横向溢出。
- 本轮另核实：/upload 自查清单、/subtitles 表格——水合后均正确折叠/卡片化，
  是首帧（SSR 桌面口径）欲盖的瞬时态，非缺陷，不改。
- 门禁全绿：ui_design/ui_review/dom/hex/view_layout/明暗对比/tap/tiny/
  design_cov/i18n/line_limit/repo_hygiene 全 exit 0；next build + tsc 通过。
## [0.5.24-dev.2] - 2026-12-09

定位：修复百灵站（ft.ptang.top）左上角站点 logo 破图（/brand/bailing-logo.png 404）。

### 修复
- **百灵站 logo 404**：站点设置 site_logo=/brand/bailing-logo.png、
  site_favicon=/icons/bailing-favicon.ico，但这两个文件从未进入 web 镜像的
  public/（镜像只含 hxpt-logo.png 等通用图），故恒 404。非本轮升级引入——
  旧镜像 0.5.23-dev.1 同样缺该文件；后经对照两站配置定位到构建链只打包
  apps/web/public。现把百灵自有品牌图补齐进仓库：
  public/brand/bailing-logo.png、public/icons/bailing-favicon.ico，随镜像发布。
  好学站 site_logo=/brand/hxpt-logo.png 本就在镜像内，不受影响。
## [0.5.24-dev.1] - 2026-12-09

定位：**手机端首屏占用与「平铺 / 一行一个」体检整改**——以资深 PT 用户
+ 设计团队视角，用真浏览器（360×780 手机视口）逐页实测，改的全是
「重点内容之上白占的高度」和「手机端参差平铺」，桌面档一律不动。

### 调整（手机端首屏占用：把高度让给重点内容）
- **公告条 + 页头在手机端吃掉 114px 才到正文**：公告条单行字因链接/
  关闭钮的 44px 最小高撑到 57px。手机档收到 36px 行高、公告条上下外距
  收紧；主容器上边距 pt-6→pt-3。实测 360×780：顶到 main 的 114px 降到
  94px（省 20px），每条页面首屏整体上移。
- **页面标题卡（PageHeader，银行/签到/我的魔力等 17 页共用）手机端再压
  一档**：h1 24→20px、副标题上距与卡内边距各收一档。实测 .pghd 95→87px。
- **签到 hero 卡（已签态）手机端压缩**：原来大 ✓（34px）独占一列、active
  区空转、周期刻度三行堆叠，卡高 ~262px、日历被挤到 y≈470。手机档把
  卡内边距、已签态 ✓ 字号（34→22px，与「今日已签到」同行）、块间距收一档，
  卡高降到 152px，**万年历首屏即可见**（y≈372）。未签态的大数字保持大字。

### 调整（手机端去「平铺 / 一行一个」）
- **「我的魔力」四个去向按钮**：原 flex-wrap 下宽度不等的按钮被挤成
  参差的「2+2」两行（兑换邀请（50,000）明显更宽）。手机改 **2×2 等宽
  网格**（实测四钮各 164px 对齐），桌面(md+)仍是自动换行的行内按钮。

### 验证
- 真浏览器实测（Playwright + 登录态）：手机 360×780 与桌面 1280 两档，
  逐页量 computed 高度 + 截图对照；桌面重排、银行双栏、资源库筛选/表格
  均无回归。
- UI/UX 门禁全绿：ui_design_guard / ui_review_guard / dom / hex /
  view_layout / light+dark 对比度 / tap_target / tiny_text / design_cov
  全 exit 0，无基线回潮。
## [0.5.23-dev.1] - 2026-12-09

定位：清偿 v0.5.22 发版时记下的遗留项，外加聊天室排序调整。

### 调整
- **聊天室改为最新在上（新 → 旧）**：接口本来就按「新 → 旧」返回，前端又
  翻转了一次成了旧的在上。现在直接按接口顺序渲染；机器人回话是刚产生的，
  一并放到最上面。

### 修复
- **警告色 / 成功色对比度不达标（默认主题）**：警告色白底 3.70:1、软底
  3.27:1；成功色软底 4.34:1（均低于 WCAG AA 的 4.5:1）。同色相加深一档，
  各表面 ≥4.8:1。
- **对比度门禁一直在量「用不到的值」**：`check_light_contrast` /
  `check_dark_contrast` 只读 `base.css`，而 `theme-tide.css` 晚导入、覆盖了
  默认主题的 79 个令牌——门禁报「警告/卡片 4.98 OK」，用户实际看到的是
  3.70。两个门禁改为按真实导入顺序取级联后的生效值（新增
  `scripts/theme_cascade.mjs`）。改完后明暗各 25 组全部达标。
- **签到页「热力足迹」月份标签看不清，且大半月份要横滚**：标签 10px 加
  60% 透明；标题和色块条左右排，320 宽下色块条只剩 146px、内容 282px。
  改为标题在上、色块均分整行（零横滚），标签 12px 不透明。
- **种子列表「评论」列没有列名**：只显示一个 15×15 的气泡图标。改为与
  同排其它列一致——宽屏显示文字、窄屏收起。
- **帖子「回复 / 打赏」按钮桌面端只有图标**：原断点方向是反的（手机显示
  文字、桌面反而只有图标）。改为桌面显示文字、手机收起。

### 数据
- 迁移 **0568**：西游系列的标识 `xiyou-60` 与实际卡数（108）对齐，改为
  `xiyou-108`。只改标识，卡与系列的绑定、系列名都不变；没上西游卡的站
  不受影响。

### 仓库
- 24 个已上线但未登记的迁移补登记进冻结台账（登记前已核对：文件与两站
  库里的校验和一致），台账 530 → 555，未登记 0 个。

## [0.5.22] - 2026-12-09

定位：**正式版——第四轮「以各等级成员身份实测链路 + UI/UX」整改**，收编
dev.13 ~ dev.16 与其后的抽卡 / 详情页 / 编辑口三批。本轮在第三轮「逐模块
鉴权」之上，改走**端到端业务链路**（发布 → 审核 → 下载 → 论坛发帖 → 回复 →
通知）并逐页看手机端与桌面端界面；修复后全部以真实请求 / 真实 worker 作业
/ 浏览器实测复验。回归 597 条断言全过，`cargo test` 1034 条全过。

### 修复（同一类根因：Rust 字符串续行被写坏，波及 4 个文件 30 行 SQL）
- **根因**：Rust 字符串里行尾一个 `\` 才是续行；写成两个 `\\` 是一个**字面量
  反斜杠字符**。这些 SQL 于是带着反斜杠送进 PostgreSQL（`syntax error at or
  near "\"`），而调用处的失败又被 `unwrap_or_default` / `let _ =` 吞掉，表面
  一切正常。
- **过审自动促销规则（`/admin/auto-promo-rules`）增删改查恒 500**；运营
  工作台三个数据口用 `Promise.all` 并取，任一失败整块清空。
- **后台新建趣味投票恒 500**。续行修好后真实请求又暴露出第二层：0016 用
  显式 id 播种了两道题却没推进序列，`nextval` 发出的 id 直接撞主键——迁移
  **0567** 把序列对齐（只升不降、幂等、空表安全）。
- **娱乐屋周榜派奖（欧皇 / 渔王）从未发出过奖励**：作业每轮都失败、每轮
  都显示成功。两处修：作业代码里的 17 处续行（`apps/worker`）；以及
  **0566**——榜单 SQL 存在库表 `arcade_board_kinds` 里，是 0507 迁移按同样
  的错误写法播种的，库里带着 8 / 10 个字面量反斜杠，任何一条都执行不了。
  现在派奖按上周榜真实入账并发站内信；两站现网上周榜单为空，无人漏发。
- **竞赛结算通知从未发出**：同病，且通知排在事务提交之后、失败被吞——钱
  到了、获奖者不知道。现在通知与入账同事务。
- **作业不再「静默成功」**：两个作业里任何一笔奖励未能入账都会 `error!`
  出声并让 `job_status.last_ok` 置 false。
- 新增门禁 `scripts/sql_continuation_guard.py`（已接入 CI 与 ci_local）：
  扫描多行 Rust 字符串里行尾的两个反斜杠，本次 30 行全部命中、修后 0 处。

### 修复（链路）
- **下载了种子，「下载记录」与「我的 → 已下载」却是空的**：抓取记录只由
  worker 处理 tracker 汇报时写入，客户端连上来之前这一环是断的。四个下载
  口（网页单击 / 批量 / 凭证直链 / NexusPHP 兼容）统一补一行幂等占位记录
  （未完成、未做种、不进 H&R 与任何考核；tracker 汇报到达后覆盖）。
- **论坛帖子右栏「收藏」点了没收藏**：它是一个锚点链接，地址却被传成了
  回复框的锚点——点「收藏」只是滚到回复框。改为真实按钮，与头部收藏钮
  同接口、同状态，失败回滚并提示。

### 修复（手机端界面，逐项在浏览器里量过）
- **菜单中间「发布」圆钮压住贴底操作条**：圆钮向上凸出 23px，详情页底条
  与上传页提交条都按菜单高度贴底，按钮下沿被压住 13px。新增
  `--tabbar-safe`（菜单高度 + 27px），两条贴底条与页脚统一改避它
  （实测 320 / 360 / 390 宽下详情页底条与圆钮间隙 14px、上传条 4px）。
- **大转盘「余额 / 今日净收」被裁成「499,…」**：三格并排时每格扣掉图标与
  内边距只剩 53px。手机上改 2 列 + 第三格整行；逐宽度实测，320 宽下九位
  负数也能整串放下。
- **7 处窄屏适配从上线起就没生效过**：`(max-width <= 380px)` 这种写法里
  range 运算符只能配 `width`，配 `max-width` 时整个条件恒假（实测 390 宽
  下 `matchMedia` 返回 false）。转盘、骰宝、水果机三处文件的窄屏降档统一
  改为有效的 `(width <= Npx)`。`base.css` 里推荐的具名断点写法
  `@media (--bp-md)` 同样不可用，注释已更正。
- 黄历明细两处 9.5px 小字提到 10.5px；签到页标题与卡片大标题重复，改为
  说明副标题；个人中心「魔力余额」加千分位；个人中心 8 个页签在手机上
  只露 3 个半且看不出能滑，加两侧渐隐；论坛手机操作条四个按钮在 320 宽
  下折行，改为等比列 + 不换行；无权限用户进后台设置页误报「加载失败」，
  改为「无权限」且不再渲染空的身份药丸，同一句提示不再叠弹四条；
  发帖页抽奖四个输入框补无障碍名称；发布页一句繁体提示改简体；抽卡页
  手机端卡名截断、留白过大收紧。

### 收编自 dev.13 ~ dev.16（两站已在线运行）
- 第二轮各组身份实测 6 项：薪资撤销后重登记 / 补领窗口、删帖收回火花、
  判重墓碑复活、论坛入口（0559）、webhook 三键同写、作业 NULL 解码
- 银行：活期利率改年化 1%（0560）、定期阶梯封顶 3% + 活期年化列（0561，
  0554 / 0555 重算口径延续）
- 第三轮各等级身份实测 10 项：活期存取 500、好友单向补齐（0565）、签到
  统计 500、自动审核静默 0、管理写口权限分层等（详见 0.5.21-dev.13 ~ 16）

### 新增
- 抽卡：红楼·金陵全谱 108 + 三国·群雄逐鹿 108 + 西游扩展 48（迁移
  0550 / 0558 / 0562 / 0563 / 0564，卡面缩略图直链；原图不入库）

### 升级
- 本版含 **11 个迁移**（0550 ~ 0567 中除已上线的 0559 / 0560 / 0561 /
  0565 外，两站将补跑 7 个）：0566 / 0567 是数据修正，抽卡 5 个是纯
  数据写入（无表结构变更），均在秒级完成。
- ⚠ 两站库目前停在 0565，本次会**补跑编号更小的** 0550 / 0558 / 0562 /
  0563 / 0564（抽卡批提交晚于 dev.16 发版）。sqlx 按版本号补齐未应用的
  迁移，本地在同样的「库已到 0565」状态下实测全部成功；升级后请核对
  台账里这 7 个版本均为 success。
- 升级后 `fun_polls` 序列会被对齐，后台「新建趣味投票」恢复可用。

## [0.5.21-dev.16] - 2026-12-08

定位：**第三轮「以各等级成员身份逐模块实测」整改** dev 版。以 16 个身份
（Peasant / User / Nexus / 贵宾 / 养老 / 发布员 91 / 论坛版主 92 / 总版主 93 /
管理员 94 / 主管 95 / 维护开发 98 / 站长 99 + 5 个职能角色）对用户侧 199 条
路由（3,582 次请求）、管理端写口鉴权、银行 / 签到 / 邀请 / 商店 / 私信 /
工单 / 众筹 / 好友 / 游戏抽卡 / 字幕 / 举报 / H&R 走真实业务流，修掉 10 项
缺口。回归 597 条断言全过，`cargo test` 1034 条全过。

### 修复（资金 / 数据正确性）
- **活期存取 500（dev.15 引入的回归，影响面最大）**：活期「余额变动前先结清
  累积利息」的 SQL 里 `(CURRENT_DATE - last_interest_date)` 在 PostgreSQL
  返回 `integer`，而 Rust 按 `i64` 解码 ⇒ 已开户用户的活期**存入、支取整条
  500**（首次开户那一次不受影响）。主站 807 个存量活期账户全部中招（96 个
  有余额、合计 3.3 亿魔力取不出来）。加 `::bigint` 修复；已验证累积利息按
  旧余额结清、资金守恒。
- **抽卡券播种在特定账本状态下 500**：`ensure_ticket_row` 按流水净额建快照
  行，净额为负时 INSERT 违反 `CHECK (balance >= 0)`——`ON CONFLICT DO NOTHING`
  只吞唯一键冲突、吞不了检查约束，于是**哪怕行已存在也报错**，该用户抽卡
  永久 500。播种值夹到 ≥0。两站现网暂无净额为负的账户，属潜伏缺陷。
- **自动审核「发布者近 90 天通过 / 被拒数」恒为 0**：两条 `count(*)`（PG
  返回 `bigint`）按 `i32` 解码必败，又被 `unwrap_or(0)` **静默**吞成 0，无任何
  日志 ⇒ 软规则 S1/S3 拿到的永远是 (0, 0)。加 `::int`（实测某发布者真实值
  为 191，修前读到 0）。

### 修复（500）
- **`GET /admin/attendance-stats` 恒 500**：`avg(streak)` 返回 `numeric`，按
  `f64` 解码失败。加 `::float8`。

### 修复（功能）
- **好友接受后只有一方看得到对方**：`friendships` 一段关系需要两行，界面上
  的「接受」按钮走 `/friends/action accept`（正确），但「收到申请后直接回加
  对方」这条路径只把对方那行转正、从不补「我 → 对方」⇒ 接受方好友列表里
  永远没有这个人。主站 33 条好友行**全部**是这种单向行。两个接受入口改为
  同口径落库；迁移 **0565** 补齐存量（幂等；反向行若已是拉黑 / 待处理状态
  则不动）。

### 收紧（管理组内部的权限分层）
以下写口原先只查「面板入口」或按数字等级硬判，与权限表的分级不一致：
- `POST /admin/claims/release`（把种子移出保种区）→ 加 `freeleech.manage`（98+）。
  修前 91 级版主即可操作。
- `POST /admin/fundings/cancel`（取消众筹并给全体出资人退款）→ 改
  `user.adjust`（93+）。修前 91 级版主可取消任意众筹并触发退款。
- `POST /admin/auto-review/replay` → 加 `torrent.review`（与兄弟口同级）。
- 反作弊域 9 条路由（开案 / 认领 / 备注 / 事件处置 + 5 条读口）从硬判
  `class >= 90` 改为查 `cheat.cases.moderate`。覆盖面不变（该键配在 91+），
  但从此**权限表管得到**：显式拒绝、角色限定都能生效（修前被硬判绕过）。

### 备注
- 迁移水位 561 → 565（0562 / 0563 / 0564 为并行卡牌批次占号，见
  `repo_hygiene_guard` 的 KNOWN_GAPS；sqlx 按版本号记账，跳号不影响）。
- 行数 / 行宽基线只降不升：`friend.rs::wide` 4 → 3。

## [0.5.21-dev.15] - 2026-12-08

定位：**魔力银行二次调整 + 页面重做** dev 版。站长拍板：定期阶梯封顶 3%
（原封顶 4%）、活期年化 1%、贷款维持年化 18%。随批修掉 3 个资金口径 bug
（违约后罚息停计、小额活期永久零息、活期「攒天数换大余额」套利），并把
银行页从「全平铺」改成「净资产条 + 三页签」。

### 变更（利率）
- **定期阶梯改 0.5 / 0.8 / 1.2 / 2 / 3%**（7/30/90/180/365 天，原 1/1/2/3/4%）：
  每档严格递增——存期更短利率不比更长的高，长存才有意义。
- **活期改按年化计息**：新增整数列 `bank_demand_accounts.annual_rate_bp`
  （100 = 1%/年），API/worker 全链路读它；日息 = floor(余额 × 年化 / 3,650,000)。
- 贷款维持年化 18%（0554），未改动。

### 变更（迁移 0561）
- **定期重算**（只改「到期应计利息」，不动任何资金）：现网 585 笔在投存单
  逐笔按新阶梯重算，**220 笔下调、合计 853,158；365 笔不变；0 笔上调**；
  到期利息总额 3,177,959 → 2,324,801。已发利息不追回。
- 活期列兜底：`daily_rate_bp` 无条件拉回 `integer`（0560 放宽成 NUMERIC 而
  Rust 侧是 `i32`，解码即 500），使迁移在「手工修过 / 没修过」的库上都收敛。
- 违约贷款的计息游标收口到当天（不追溯历史罚息）。
- 旧日利率设置键 `bank_demand_rate_bp` 从后台面板摘除（已无任何代码读它，
  后台可写但无人读 = 假开关）。

### 修复（资金口径）
- **违约贷款罚息停计**：`bank_overdue_penalty` 只捞 `status='active'`，而同
  一条语句末尾会把严重逾期的行翻成 `defaulted` ⇒ 翻转后再也不被捞起，罚息
  停计（现网 #15 违约后欠款冻结 32 天），而翻转时发给用户的站内信却写着
  「将继续按日计罚息」。现 `active` + `defaulted` 都计。
- **小额活期永久零息**：旧口径「利息为 0 也推游标」，年化 1% 下余额
  < 36,500 的账户每天算出 0 且天数被吞掉 ⇒ 永远拿不到利息（现网 96 个有
  余额账户里 25 个在此区间）。现零息不推游标，攒够 1 魔力那次结清。
- **活期套利**：零息不推游标后，小额账户的游标停在几天前，直接改余额会让
  当晚按「新余额 × 旧天数」付息（先存 100 攒 30 天、再存 100 万，白得约
  1000 魔力）。现在活期存入/支取的事务内、改余额之前先按旧余额结清累积
  天数（`repo/bank.rs`），worker 批量结息加 `seen_date` CAS 防并发双付。

### 变更（银行页重做）
- 结构从「站点横幅 + 6 格资产 + 全平铺长列表」改为：**净资产条**（首屏唯一
  焦点，四格可点跳转）→ **存款 / 贷款 / 记录** 三页签。
- 存款页签：利率表与存入表单左右联动（点哪档选哪档）、实时到期本息、
  提前支取手续费按本单实算；存单表利息拆成「存期内已发 / 到期再收」两列
  （老单到期利息为 0 时不再看着像出错），到期未结清的排最前并高亮。
- 贷款页签：有贷时还款卡置顶，逾期转红色警示并标 `role=alert`。
- 记录页签：按日分组 + 类型筛选；贷款计提/罚息是负数，如实显示「−」
  （旧版无条件写「+」，读起来像白拿了钱）。
- 手机端：净资产条 2×2、存单表改为每笔两层的卡片布局（表格 8 列在 390px
  下被静默裁切）。全部可点控件 ≥ 44px。
- 存单列表 `LIMIT 50 → 200`（现网单人最多 100 笔，之前被截断）。

### 修复（银行页自身缺陷）
- 流水 `kind='loan_penalty'` 不在前端查表里，命中即整页崩溃（0048 建表即有
  的第 4 种 kind；罚息停计修好后才会开始产生）。
- 加载中借用「暂无定期存款」文案（首屏闪错误空态）。
- 「站点银行」弹层写死「今日已完成结息」，与「结息待运行」状态自相矛盾，
  且待运行时仍显示绿色。
- 逾期贷款文案说「随每日计息增加」，实际逾期后增加的是罚息。
- 记录页筛选后合计不随筛选变、筛选无结果时显示「暂无定期存款」。

## [0.5.21-dev.14] - 2026-12-08

定位：**dev.13 双站验收挖出的后台作业崩溃修复**（作业层，不涉及前台模块）。

### 修复（后台作业）
- **`multi_ip_check` / `leak_scan` 遇到空用户事件就整条失败**：`login_events.user_id`
  可空（登录失败 / 用户不存在的事件就是 NULL），两个作业都 `GROUP BY user_id`
  后按 `i64` 解列 0 ⇒ 只要窗口内有 NULL 用户事件凑够阈值，整条作业报
  「error occurred while decoding column 0: unexpected null」并记 `last_ok=false`。
  2026-12-08 主站实测：近 24h 有 14 行 NULL 用户事件，`multi_ip_check` 自 01:01
  起持续失败（本地用 8 行 NULL 事件复现，两个作业同时炸）。内层 WHERE 加
  `user_id IS NOT NULL`。

## [0.5.21-dev.13] - 2026-12-08

定位：**第二轮「以各组身份实测 → 全量整改」dev 版**。薪资全生命周期 + 论坛 /
发种 / 用户管理 / 站点设定四大模块实测后修 6 项，其中两项是资金与可用性硬伤
（删帖从不收回火花、作者删种后永远发不回去）。

### 修复（薪资系统）
- **撤销后无法重新登记**：移除（撤销）过的考核登记行仍占着
  `UNIQUE(user_id, type_id, period)`，单人登记口恒回「该用户本期已登记此考核
  岗位」、批量口把成员静默塞进 `skipped_dup`——误登记一次就把该岗位本期永久
  锁死。登记改走 UPSERT：冲突行是撤销行才覆盖（清结算痕迹 + 按本次定薪重设
  金额与基线快照），`xmax <> 0` 区分「复活」与「新建」，批量口回 `revived`。
- **补领窗口比页面多放行一天**：读侧按「今天是本月第几天 ≤ 窗口」隐藏补领
  按钮，接口按「本月已过天数 > 窗口」判定，两把尺差 1 ⇒ 窗口 7 天时第 8 天
  页面不显示但接口照样发钱。现两侧同日关闭（`elapsed >= window`）。

### 修复（论坛）
- **删主题/删帖从不收回火花**：`granted_by_idem` 用 `sum(amount)`（Postgres
  返回 numeric）解成 `i64` 恒报类型不匹配，收回链整条静默跳过、只留一条 WARN
  ——楼主/回帖人删掉内容后奖励全额保留。现显式 `::bigint`，按当年实际发放额
  收回（删主题 / 删帖 / 级联回帖同一口径）。
- **后台「论坛管理」入口门槛 98 → 93（0559）**：`forums.manage` 配在 93，面板项
  `min_class=98` 却把总版主(93)/管理员(94)/主管(95) 挡在导航外——有权限没入口，
  只能手敲 `/admin/forums`。现与权限键对齐（92 级与 forum_mod 角色仍无入口）。

### 修复（发种链路）
- **作者删种后永远发不回去**：`stamp_source` 把 `info_hash` / `raw_info_hash`
  双写成盖戳后的 hash，而判重查询在盖戳**之前**按原始 hash 查 ⇒ 永远查不到
  既有行，墓碑复活（P0-4）与异主墓碑 reports 兜底全失效，只剩唯一索引兜底回
  「种子重复」。现先盖戳再判重、且盖戳前后两种 hash 都查（兼容盖戳功能上线前
  的老行）；判重 SQL 下沉到 `repo/torrent/dedupe.rs`（H 层禁 SQL）。

### 修复（部署链路）
- **百灵自动升级只升一半**：`deploy_webhook.py` 的 `pin_version` 只钉
  `FLUX_VERSION`，站点 `.env` 显式钉着 `FLUX_TRACKER_VERSION` /
  `FLUX_WEB_VERSION` 时 tracker/web 留在旧 tag、`.flux-version` 不更新，
  `update.sh` 走 stale 分支直接 die。现三键同写（只改已存在的键，不给靠回落
  兜底的站点新增硬钉）。

### 实测覆盖（本轮）
- 权限矩阵 414 路由 × 14 身份：0 不符；薪资全生命周期 37 项；论坛 / 发种 /
  用户管理 / 站点设定 115 项（修前 10 项 FAIL，其中 4 项为测试脚本口径问题）。

## [0.5.21] - 2026-12-08

定位：**正式版——薪资系统补全 + 权限矩阵收口 + 多站防混 + 性能三轮收编**
（收编 dev.1 ~ dev.12 与其后两批；两站此前已运行 dev.12，本版在其上新增
薪资/权限/多站防混/编辑保存四类修复与迁移 0557）。

### 修复（薪资系统：以各组身份实测后补齐）
- **登记定薪真正生效**：管理组给成员登记的「定薪」此前只存库、不参与发薪
  （底薪 5000 定薪 3000，实发 7500）。自领 / 月末自动结算 / 管理端手动发薪
  三条路径统一按「定薪优先，未定薪回落岗位底薪」计算，连续达标加成同基数。
- **岗位底薪上下限**：底薪需在 0~1000 万之间（此前可建 9999 亿底薪岗位，
  登记后自领即凭空铸币）；加成规则「每几个月 ≥1、每档 0~100%」入库校验
  （周期 0 此前会让加成计算除零）。
- **手动发薪覆盖额防线**：负数此前被静默当成「发 0」并推进登记状态，现明确
  报错；上限对齐岗位底薪上限。
- **成员面板缺省实发额对齐**：批量登记行的金额恒为 0，手动发薪弹框却拿它
  当底薪显示（写「发 0」、确认后按底薪发）；现按发薪同口径显示缺省实发额。
- **未达标行补领文案**：worker 判未达标（未发钱）的登记行，本人再点领取
  此前提示「本期工资已发放」；现按终态分别提示（已发放 / 未达标 / 已撤销）。
- **考核配置入口解绑模块开关（0557）**：「考核配置」面板项不再被前台
  「新人考核/绩效考核」模块开关连坐而消失（百灵实证：关模块后无法配底薪）。

### 修复（权限矩阵：2100 次请求实测）
- **论坛版主角色（forum_mod）**：管理端论坛版块 / 版主 / 嵌入规则共 14 处
  守卫此前多套了一道「管理面板」门槛，持该角色的版主一律 403；现只校验
  论坛管理权限，其它权限不外溢（审计日志等仍 403）。
- **置顶管理权限键化**：2 处硬编码「等级 < 90 拒绝」改为校验种子管理权限键
  （行为对现网等级不变，权限口径回到单一真源）。

### 修复（用户反馈）
- **编辑种子点保存没反应**：保存请求因 SQL 续行吞掉空格而 500，且错误提示
  渲染在弹窗遮罩之下看不见；两处均已修（保存恢复 200，错误提示进弹窗内）。
- **编辑页清空豆瓣 / TMDB 不生效**：清空后保存回成功，但库里旧编号原样
  保留（合并写法等于没做）；现改为显式摘键，清豆瓣不影响 TMDB 与封面。

### 新增（多站防混：同宿主多套站点区分）
- 容器统一挂站点身份 label（`site.id` / `site.env` / `site.domain` /
  `site.kind`），`docker ps --filter label=site.id=…` 按站点名；只挂无状态
  服务，postgres / redis 不挂（避免有状态容器被重建）。
- `/api/v1/about` 新增 `build_sha`（镜像构建指纹，CI 出品与本地重建可区分）。
- 新脚本：`scripts/stack_fingerprint.sh`（三态探针：是 / 不是 / 不可达）、
  `scripts/stack_map.sh`（一台宿主上全部站点的「域名→身份→健康」一张表）。
- `scripts/update.sh`：升级前先打 about 指纹确认目标栈；容器名前缀可配
  （`FLUX_SITE_PREFIX`），第二套站不再摸错容器。

### 收编自 dev.1 ~ dev.12（两站已在线运行）
- 性能三轮：取种索引 / 搜索分区 / 保种常驻 / 告警接通 / 成就计数器 /
  用户快照点刷 / 做种里程碑 / announce 日分区退役接线 / H&R 快照物化
- 成就达成站内信自某版起静默失败修复；月度日志体检（列表慢查询、RSS、
  自动解决索引、tasks/overview 类型门）
- 银行利率改革（定期阶梯封顶 4%、贷款年化 18%、存量定期重算，0554/0555）
- 手机版 UI 审计九轮；海报墙卡面三签定稿；有声书/单曲 Newznab 分类归位
- 运维：update.sh 三版本键同动并写回 .env、PG max_connections 对齐、
  cargo/rustup 默认源切官方（终结发版 504 循环）

### 升级
- 本版含 1 个新迁移（0557，仅改后台面板配置行，秒级完成）。
- **部署目录的 `docker/docker-compose.yml` 与 `scripts/` 需同步到本版**：
  update.sh 的指纹预检依赖新脚本 `stack_fingerprint.sh`（缺失时跳过预检并提示）。

## [0.5.19-dev.44] - 2026-11-24

定位：**娱乐屋新玩法——固定抽签（对标 tangpt fixed-lottery 全量）**。

### 新增（固定抽签 fixed_lottery）
- **报名-开奖-固定名额**：管理员建活动（≤5 奖项、每奖项 1-1000 名额）
  → 用户报名（可配票价，默认免费，PK 幂等）→ 定时或人数达标开奖，
  0 人报名正常流拍（draw_meta.voided）。
- **可复算公平**：开奖瞬间生成 32B CSPRNG seed，候选人排序键 = 
  HMAC-SHA256(seed, cid:uid) 升序取前 N（bottom-k 不放回，天然限中一次
  + 唯一约束双保险）；seed/候选快照哈希落 draw_meta，第三方可离线重放。
- **奖励全量**：火花/邀请名额/上传量GB/VIP/免广告/彩虹ID/改名卡
  （走 flux_shared::apply_item_effect 商城同款口）/勋章（ON CONFLICT
  幂等）/娱乐屋物品（idem 锚）/自定义领取（动态表单+审核）。
- **两段式履约**：开奖事务只落 pending 行；发放走 fulfill 用例，
  失败按 1/5/15/60/360 分钟退避重试，耗尽转人工（管理口可手动重试）。
- **worker 双 job**：flx_settle（到期/达标/保底扫描 CAS 开奖）+
  flx_fulfill（退避重试+领取超期翻转），60s tick，目录已登记可手触。
- **前台 /games/lottery**：列表双 tab + 详情（奖项/倒计时/参与数/
  中奖名单）+ 报名 + 领取资料提交；管理面板含活动 CRUD/发布/取消/
  立即开奖/履约状态/领取审核队列。

本文件记录面向部署者的显著变更。格式参照 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)；
版本号在首个语义化 tag（v0.x）发布后启用。

## [0.5.19-dev.35] - 2026-11-20

定位：**运营能力批——生命周期触达链 + 行为奖励接线 + 促销规划化**。

### 新增（生命周期触达——体检六轮触点图三大缺口）
- **新人跟进 job**（`onboarding_followup`，hourly）：day-3 未首下提醒
  （新手流失集中首周，事实判定复用 onboarding_facts 口径）+ 首做种
  达成祝贺（引导契约）；锚 notice_marker 与站内信同语句 CTE 原子落，
  重跑天然去重。
- **恢复正反馈两件**：H&R 下载权限恢复（restore_hr_locks 改
  RETURNING）与作弊停权到期解除（sanction_sweep）此前全静默——
  恢复是召回黄金窗口，现各发必达 PM。
- **升级信权益提示**随既有 class_promo 文案（/classes 引导）。

### 新增（行为奖励接线——0034 播种的 NP 死卡开始生效）
- **saythanks / receivethanks**：感谢行为双方奖励（thanks POST 事务内，
  重放不发、自谢不发，幂等锚 thanks 行时间戳；thanks_spark 增
  earn_in_tx 入账腿）。后台「行为奖励」面板改值即生效。
- **addcomment**：种子评论奖励（幂等锚评论 id，删评不追回）。
- **首种奖励**：`upload_first_bonus_pct`（0=关）——作者首个过审种按
  常规发种奖励百分比加发，兑现迎新 PM 的「上传第一颗种子」承诺。

### 改进（促销规划化）
- **admin 促销表单补预约**：FreeleechPanel 加 datetime 开始时间字段
  （API 的 starts_at 一直支持、UI 从未暴露——「可规划」升级单点）。
- **促销播报扩面**：announce_site_promos 从只播 global 扩到
  official/non_official/category 四类站点级（对齐 10-26 设计口径）。
- **复活奖励键化**：`resurrection_reward`（缺省 5000 保持现网）——
  认领价目与落库两处此前硬编码，运营无法调档。

## [0.5.19-dev.37] - 2026-11-20

定位：**运营台账全清批——活动系统能力补全 + 生命周期梯度 + 内容激励**。

### 新增（运营台账 #1-#7 全清）
- **tasks 周常档**：period 补 `weekly`（迁移 0503 放行 CHECK＋白名单
  同步＋三语 periods）——奖励型周常任务运营位此前做不了。
- **竞赛运营补全**：admin CRUD（建/编辑/关闭赛，SETTINGS_MANAGE）+
  结算 job `contest_settle`（到期赛按上传竞速口径回写分数、按 prizes
  JSONB 名次发火花+PM，settled_at 幂等）。迁移 0503 补 prizes/settled_at
  两列。此前 contests 是无建赛/无计分/无结算的空转骨架。
- **促销效果归因**：`GET /admin/promo-effect`（近 10 场促销窗口内完成
  下载/独立用户，scope 匹配口径与展示同源）+「运营工作台」面板
  （promoops，staffpanel 导航行 0504）——站长此前只能跨表 SQL。
- **过审自动促销规则管理面**：`/admin/auto-promo-rules` CRUD 四端点
  （规则此前只能 SQL 打库）。
- **官方投票建口**：`POST /admin/fun-polls` + `PUT .../{id}/close`
  （POLLS_MANAGE）——趣味盒投票此前官方无法发起。
- **娱乐屋周榜派奖**：`arcade_week_prize` job——欧皇/渔王上周 TOP3
  自动发火花+PM（`arcade_week_prize_1/2/3` 三键，0=关；幂等键防重）。
  此前周榜「只读不派奖」。
- **生命周期梯度触达**：`lifecycle_touch` job——30 天软召回/60 天
  防沉睡/注册周年 PM（此前唯一触点在第 136 天威胁式警告）。

### 改进
- docs/user 新增第 8 篇「做种契约：把贡献变成奖励」（可 import 导入
  帮助中心——契约概念文此前缺失）。
- qBittorrent 客户端卡从 2 条要点深化为 5 步实操（防泄漏三连/导入
  passkey/限速/做种纪律/迁移）。

## [0.5.19-dev.33] - 2026-11-19## [0.5.19-dev.33] - 2026-11-19

定位：**体验盲区批——空结果引导链 + 公告触达断裂 + push 展示链补齐**。

### 新增
- **空结果引导链五件**：顶栏全局搜索空态补双出口（发求种/全站精搜，
  此前一句「无匹配结果」即死胡同）；torrents 搜索空态补求种出口；
  论坛搜索空态补「发新帖问」；works 聚合空态两态化（筛选致空给清筛选
  出口，与非聚合四态对齐）；users 空态补清筛选按钮（emptyAction 槽
  首用）；requests 空板补「发第一个求种」（弹窗同源触发）。
- **全站公告横幅**：news 此前只在首页渲染，深逛列表页用户对规则变更/
  封禁公示零感知。SiteNewsBanner 服务端组件挂 (main)/layout（RSC 零
  JS、失败静默、revalidate 300s）。
- **维护页联系出口**：footer 补可点链接——走 /appeals（middleware
  白名单内游客可达；contactstaff 不在白名单）。

### 修复
- **SW push 展示链补齐**：订阅侧（pushManager/三类偏好/VAPID）一直
  完整，但 sw.js 无 push/notificationclick handler——后台通知静默丢。
  补双 handler（tag 去重+点击聚焦/开窗），VERSION v3→v4 强制重装。
- error 页补报修凭据链：digest 此前只进 console——页面展示错误编号
  ＋联系入口。
- 签到规则卡里程碑文案补「1 张抽卡券」（dev.24 发券但规则只提魔力，
  用户签前不可知）。
- PWA 安装引导 iOS 判定补 iPadOS 13+ 桌面 UA（maxTouchPoints 兜底）。

### 附注
- 本地开发库迁移欠账 7 版（495→502）已补齐并真机核验（契约面板行/
  评分列/采样表落库）。生产链不受影响（随版本自动 apply）。

## [0.5.19-dev.25] - 2026-11-19

定位：**链路正确性批——投递本体修复 + 评分死链改活源 + dev.24 断链自纠**。

### 修复（投递链——dev.22/23 只装修饰面，本体这轮才修）
- **massmail 投递改 mail_outbox 入队**（P0）：同步逐户直发在圈选几千人
  时必超反代 60s、失败即断无续发、重试重发无幂等。改走
  `enqueue_mail_outbox`（dedupe 锚 `mass:{批次}:{uid}`）——worker 消费
  自带幂等/退避/死信告警/单用户频控全套；响应语义改「已入队 N 封」
  （三语文案同步），失败断连/中途 break/实发不符三类问题一次消灭。
- **massmail 收件人补 email_bans 过滤**：与注册/邀请同口径（完整/
  域名/前缀三式匹配）——此前群发与 outbox 都不查，被封邮箱仍收群发信。
- **worker webhook 超时收口**（P1，「webhook 超时存量坏」记忆条目真身）：
  `webhook_broadcast` 的 reqwest 默认无总超时，Discord/TG 黑洞时告警链
  陪着挂。对齐 api 侧 `webhook_timeout_secs` 键（缺省 10s、clamp 1-60），
  拆 audit_webhook.rs。

### 修复（评分死链——「UI 有入口、谓词在、数据源恒空」三层完整死链）
- `rating_min` 谓词改读 `work_meta.rating`（活数据源，TMDB/豆瓣写入）：
  `media_info->>'rating'` 全仓零写入者，用户筛「7.5 分以上」永远得
  0 行且 UI 不提示——误导性最强的一类死链。EXISTS 半连接（复用 WK
  归一化常量，真机 EXPLAIN 3ms；不筛时谓词短路零开销），torrents 与
  works 两场景一并修好。
- works 聚合展示评分改 `COALESCE(wm.rating, r.rating)`：作品卡/列表的
  评分列此前恒空，现在优先活源。
- 种子详情页/海报墙的 rating 死键保留自掩（有值才渲染，不误导），
  待后续 torrents 物化 rating 列时一并切换。

### 修复（dev.24 断链自纠）
- **签到券反馈断链**：后端一直下发 `gacha_ticket`/`gacha_ticket_milestone`，
  前端三个签到调用点全部只读 reward/streak——用户命中里程碑不知道
  多得了券（每日券的反馈缺失是存量问题被 dev.24 放大）。补 `lib/checkin-msg.ts`
  共享件（`withTicketNote` + `CheckinResp` 类型），三调用点统一接入，
  四语文案 `checkinTicket`/`checkinTicketMilestone`。
- help 生存速览第五卡孤行：`last-child:nth-child(odd)` 通栏（2+2+1
  的半宽空缺收口）。

### 附注
- Node 运行时升级（20→24）经查已于 10-26 落地（4834b1fb），记忆
  「待拍板」过时，已更正。
- 0499 迁移由并行批热修（面板行 99→98）重登记 frozen checksum。

## [0.5.19-dev.24] - 2026-11-19

定位：**P2 清偿批——获取通道扩展 + 经济仪表盘双侧结构 + 通知面收尾**。

### 新增
- 签到里程碑送抽卡券：命中连签档位（10/20/30 天，站长可调）当天除加送
  火花外再送 1 张抽卡券（`gacha_ticket_ledger` kind=`milestone`，幂等键
  带日期；跨周期循环命中可反复领）——抽卡券获取通道从「每日 1 张+商店」
  两条扩到三条（0418 挂账的「通道偏窄」收口）。签到响应新增
  `gacha_ticket_milestone` 字段。
- 经济仪表盘消耗侧分解：`GET /admin/economy-dashboard` 新增
  `kind_burn_30d`（近 30 天按 kind 聚消耗侧 TOP20）+ 前端「消耗结构
  分解」表——产出有结构、消耗只有 SKU 榜的不对称收口，平衡表两侧对齐。
- help 新手生存速览补第五卡「做种契约」（进阶玩法从生存卡直达，
  ux-opt 三语文案）。

### 修复（通知面收尾）
- 贷款违约通知：`bank_overdue_penalty` 的 defaulted 翻转此前静默——
  CTE 加 RETURNING 后同语句发必达信（剩余欠款/罚息在涨/还款入口），
  幂等靠状态翻转天然防重。
- 保种组队退出留痕信：扣信誉虽在同步响应可见，但退出是低频重决策
  动作，补「扣了多少/为什么/如何恢复」凭据信（失败不回滚主流程）。

### 改进
- 日语字典补三段：contracts/pubboard/checkin.heat（dev.22 新段此前
  回落 zh-CN，日语用户看中文——高露出段补齐日译）。
- GET /attendance 状态口拆至 checkin/status.rs（359→238+130 行，
  行数门禁）；里程碑券与 daily_free 同事务同账本。

## [0.5.19-dev.32] - 2026-11-19

定位：**硬编码色同族问题专项清偿（全站扫描：浮层底全干净，真问题四处全修）**。

### 修复
- 全站专项扫描结论：所有弹窗/浮层底色均走 --surface-card（跟主题）；
  真问题集中在四处的「深头上装饰件/工具钮/令牌缺失」。
- usermenu 弹窗胶囊收尾：名字 hover 浅蓝、签到胶囊 hover 蓝系、已签到
  绿胶囊、签到成功提示、退出钮 hover 粉红——五处改 accent/success/
  danger 派生（上次修复的残留同屏件）。
- 弹窗内信箱工具钮（.userbar-tool）令牌化：纯白底/浅蓝边/蓝字全套
  旧皮肤改语义令牌——夜间/山海经弹窗内不再刺眼白块。
- 顶栏级联下拉（--nvc-* 令牌族）默认块派生化：该族此前仅 4 套主题
  有覆盖，淡彩 13 色系/tide 下拉全回落硬编码蓝白——根因修复，未覆盖
  主题自动协调，已覆盖四主题视觉不变。
- 公告弹窗遮罩与资源统计图灰柱令牌化（对齐其余弹窗遮罩口径）。

## [0.5.19-dev.30] - 2026-11-19

定位：**头像弹窗跟随主题配色（站长反馈：切主题后弹窗不变色）**。

### 修复
- 弹窗主体的卡片底/边框本就走 `--surface-card`（跟主题）；不跟的是
  摘要区渐变头（硬编码 #0f2a4a→#1e3a5f 深蓝）与头上的等级金胶囊/
  魔力金胶囊/签到蓝胶囊（rgba 金蓝系硬编码）——非默认主题下弹窗顶
  着一贴「默认主题的深蓝头」。
- 渐变头改 `--accent` 派生（color-mix 34%/22% 混深底，任何主题
  accent 下都得到足够深的头图）；三组胶囊的底/边/字全部改 accent
  派生 + `--tone-on-accent` 文字。山海经下弹窗呈石青头、淡彩下随
  粉族 accent，对比度门禁双主题 AA 复验通过。

## [0.5.19-dev.29] - 2026-11-19

定位：**紧凑密度切换「看不到变化」修复——令牌零消费根因收口**。

### 修复
- 根因：密度切换器写 `html[data-density]` 正常，但紧凑档定义的四个
  间距令牌（--space-row/--card-pad/--section-gap/--font-min）全站
  零消费——组件间距全是 Tailwind 类（gap-3/p-4…），切换等于空转。
- 修法：紧凑档下按属性选择器把 11 个高频间距类（gap-2/3/4、
  p-3/4、py-3/4/6/8、space-y-3/4，合计 1700+ 处使用）各降一档，
  全局一处生效；触控目标与 a11y 类不碰。切换即时可见：
  卡片更薄、行距更密、一屏多看约三成内容。

## [0.5.19-dev.28] - 2026-11-19

定位：**等级编辑器单位后缀补齐（站长反馈：没有量纲提示无从配置）**。

### 改进
- 「等级要求」后台全部阈值输入框带单位后缀：上传量/下载量/做种体积
  = **GB**、完成下载数/做种颗数 = **个**、做种时长 = **小时**、账龄
  = **天**、分享率 = **如 1.25**（直观值，内部存万分比）。
- 编辑原语（必填格/可空格）拆 `admin-classes-fields.tsx`——可空格
  空输入=清除该维度（占位符「—」提示），与 0501 的 NULL 语义对齐。

## [0.5.19-dev.26] - 2026-11-19

定位：**等级门槛四维扩展——站长反馈补齐下载量/做种体积/做种颗数/分享率**。

### 新增
- `class_rules` 四新列（0501）：`min_downloaded`/`min_seed_volume`/
  `min_seed_count`/`min_ratio_bp`，**全可空=不参与判定**——升级后
  存量站点行为零变化，站长按需开维度。分享率内部万分比（125=1.25），
  downloaded=0 视为∞放行（与全站 ratio 口径一致）。
- 升降级双侧引擎（class_adj/class_demote）+ impact-preview 影响预览
  三处谓词同步扩展（seed CTE 聚合在种体积/颗数，与 snatches.seeding
  同源）。
- 后台「等级要求」编辑器四列：空输入=清除该维度；字节维度按 GB、
  分享率按 1.25 直观编辑；负值拦截。
- 公开页 /classes：阶梯表四新列（未启用显 —）+「我的进度」卡
  4→8 维动态矩阵（未启用维度不进达标统计与差值文案）。
- GET/PUT /admin/classes、GET /classes 读写口全字段贯通；三语表头。

## [0.5.19-dev.23] - 2026-11-19

定位：**体检二轮整改——资金静默清零 + dev.22 自造断档收口 + 新手旅程补链**。

### 修复（资金静默——用户被扣钱必须知道）
- 契约结算通知（P0，文件注释自证「投诉源」）：奖/罚两侧结算信——奖励侧
  走 `contract_settle` 通知偏好（可关），罚侧必达（惩罚类不给关，同 H&R
  超限口径）；带达成明细（月/类型/达成/目标/金额），幂等锚
  `contract-notice:{uid}:{月}:{r|p}` 落 notice_marker 防手触重发。
  余额不足罚金挂账场景也发（用户必须知道罚了、为何罚）。
- 商城履约失败退款通知（P1）：worker release() 此前只写运维日志——
  用户看到的是「扣了钱没到货」。退款信必达，带订单号/失败原因/退款额。
- 通知白名单收编三处越界键（发送侧已用 u_notice_enabled 但不在白名单
  = 用户关不掉也看不见）：`class_demote`/`request_bid`/`funding_closed`；
  新增 `contract_settle`。DEFAULT_ON/KEYS 两数组 + 三语 noticePrefs 同步。

### 修复（dev.22 自造断档——本批自查自纠）
- massmail audience 管理控件：后端圈选五档上线即不可达（表单恒发 all）。
  补人群下拉 + class:N 数字输入（非法回退 all），历史表加人群列；
  后端 audience 落库（mass_mails 新列，0499 迁移）+ 预统计套圈选
  （recipients 反映目标人群而非全员）。
- economy-dashboard kind_mint_30d 渲染：产出结构分解表（按来源 TOP20 +
  占比条 + 15 个高频 kind 人话标签）——「平衡表算不准」的看板半边。
- 设置页 'mail' 分区标签：group_label/DEFAULT_GROUP_ORDER/三语
  settingGroups 登记（此前显示英文原名排尾部）。
- 可见性门禁补 admin 条目：kind_mint_30d/audience/contract-stats 三条
  入登记表（门禁射程扩到本批触达的 admin 面——「门禁没防住自己批内
  问题」的补课）。

### 新增
- 契约运营视图（B1）：`GET /admin/contract-stats` + 后台「契约运营」
  面板（当月签约概览/签约率、近六月结算走势含达标率与奖罚额、档位
  分布）——admin 此前零读口，站长只能直连 DB。staffpanel 导航行 +
  adminNav 三语标签 + tool-map/switch 挂载。
- 契约采样保留策略：`contract_samples_retain_months` 键（缺省 13 月），
  contract_sample job 顺手清超窗旧采样（0496 建表后单调增长的卫生收口）。

### 改进（新手旅程）
- 注册落地从 `/torrents`（裸奔）改 `/account-health`——事实版新手清单
  是新人第一周唯一护栏（10-26 P0-1 口径回归）。
- 新手清单完成态进阶出口：契约/保种/考核三链接（四语文案）——此前
  完成后只有一枚徽章，「生存」到「贡献」断链。
- 后台新手运营模板页补 `newbie_grace_days` 参数行（后端已返回但
  PARAM_LABELS 无键渲染不到）。

## [0.5.19-dev.22] - 2026-11-19

定位：**产品体检「全部补齐」批——前端收口 + 契约计量升级 + 通道频控圈选**。

### 新增
- 月度做种契约前端收口（体检 A1 头号断档）：`/contracts` 页三件
  （签约台/当月进度条/我的契约历史表），后端三端点 0424 起存在、此前
  零 UI。进度口 `GET /contracts/tiers` 响应新增 `progress`（seed=采样
  日均、publish=月内过审数），计量口径随卡公示。导航「成长荣誉」组
  新入口，三语字典同批。
- 契约计量升级（0496）：弃用「结算时刻快照 × 活跃占比」近似——新增
  `seed_contract_samples` 日采样表 + `contract_sample` 小时任务（站点日
  幂等，catalog/手触同步登记），结算改月内日均真均值（旧契约行自动
  回落旧式，无迁移负担）。
- 发布者看板（A1）：my-spark 新「发布者看板」标签——免罪分成累计
  （消费 `/me/spark/ledger?kind=hr_pardon_share`，0424 起有口无 UI）
  + 三档种龄加成口径卡。
- 签到足迹热力图（A1）：`GET /attendance` 补 `heatmap` 字段（近 12 月
  逐月天数，home 板块同款分桶独立下发），签到页挂四级色阶条形图
  （tone 令牌 + reduced-motion 降级）。
- 作品页评分来源徽标（A5）：豆瓣/TMDB 同列互覆必须可见——
  `work_meta.source` 已有，本批补 UI 消费（「9.2 豆瓣」）。
- 功能可见性 CI 门禁（A1 根治）：`scripts/feature_visibility_guard.mjs`
  + 登记表——用户面后端端点必须能在前端找到消费证据，防「有后端无
  前端」断档第四次发生。CI（build-test web job）与 ci_local.sh 同接。
- 等级降级预告信（A6）：升级有祝贺信、降级零通知的历史收口——
  demote 带回执值，事后告知 + 恢复路径，幂等锚防重发（拆
  class_demote.rs）。
- 身份型 sink SKU（A6）：商店上「发布者之光」限定头衔（200,000 火花，
  custom_title 效果臂直设，NOT EXISTS 幂等）——高净值火花消耗口。
- 经济仪表盘产出面分解（A6）：`/admin/economy-dashboard` 新增
  `kind_mint_30d`（按 kind 聚产出侧 TOP20）——重算平衡表的数据基础。
- massmail 圈选（A4）：`POST /admin/massmail` 新增 `audience` 字段
  （all/active30/dormant90/vip/class:N，白名单枚举拼 SQL，缺省 all
  保持旧行为），响应回显 `audience`。召回闭环最后一段接通。
- mail_outbox 单用户频控（A2）：`mail_user_daily_cap` 键（缺省 5、
  0=不限），发送轮 24h 滚动窗内超限行推迟不重试（拆 mail_outbox.rs）。
- 从严新手模板真落地 `newbie_grace_days=7`（A3）：0423 注释声称「从严
  模板置 7」但 `setup_apply_onboarding` 从未写入——本批补上（宽进模板
  不写=关，保持原设计）。

### 改进
- tag 参与默认搜索（A5）：`syn_search` 默认范围补 `tag_dict.name`
  EXISTS 匹配（EXISTS 不重复计数；短词分层与 IMDb 分支不受影响）。

## [0.5.19-dev.20] - 2026-11-18

定位：**「回连不可达 213 颗」误报收口 + PTD「积分」列数据源补齐**。

### 修复
- 用户反馈「PTD v0.0.6.2132 适配好学后不显示积分，PTD 维护者归因站点
  API 未返回对应数据」。经线上访问日志 + PT-depiler 源码核实属实：
  插件用户卡「积分」列第二行（做种积分，IPtppUserInfo.seedingPoints /
  NP 口径 seedingBonus）在 `ptppUserInfo` 与 `user.json` 两口均未下发。
- 两口补 `seedingPoints`（驼峰）+ `seed_points`（蛇形，user.json），
  口径与档案页做种时间行完全一致（`sum(snatches.seeded_seconds)/3600`，
  1 积分 = 1 小时做种）。本地探针：双口对 ai43377 均回 570，与库内逐位
  一致。PTD 侧 FluxTorrent schema 尚未映射该行，字段已备好待其跟进
  （服务端先行；插件不发版用户仍看不到——双端各半）。
- 用户反馈「217 颗做种暂无上传量：端口未开放 4 · 回连不可达 213，
  每个用户都有不连通的种子也不对吧」。全链排查定性：
  ① 探测本身准确（对照实验铁证：服务器直测 DEAD 组 10/10 端口全
  CLOSED、OK 对照组 5/5 全 OPEN，判定与物理现实一致）；
  ② 「上传巨大却不可达」是 CGNAT/无端口映射的家宽常态（主动出站
  能传、被动入站不通），收益一分不少（gate=off 恒放行）；
  ③ 真病灶=展示层「未计收益」的 unreach 分类漏了 worker 第三支
  （`connectable_gate<>'hard'` 恒放行），把正在计收益的 CGNAT 冷种
  报成「未计收益」——用户对流水即认为站点算错。
- SPLIT_SQL 与 excluded_detail 两处 unreach 分类补 `AND gate='hard'`
  （与 worker seeding.rs 逐字对齐）。线上验证：igo 78 颗全部归
  earning、unreach 归零；该提示框今后只在站点显式开 hard 档时出现。

## [0.5.19-dev.18] - 2026-11-18

定位：**dev.14-17 深查收口 + 未计收益明细可查**。

### 新增
- 「我的魔力」页未计收益提示框新增**种子明细折叠入口**：port/unreach/
  stale 三类分组列出每颗种子名（链接直达种子页），封顶 200 条。
  `/me/spark` 响应补 `excluded_detail: [{torrent_id, name, cat}]`；
  SQL 居 repo 层 spark_ledger（FRAME §2 H 层棘轮不抬）；四语文案。
  工单诉求：「回连不可达 65→34 颗」用户要能看到是哪 34 颗。

### 修复
- 反作弊留痕：已定性 `false_positive` 的行不再累计 hits——跨种/二传
  用户被批量定性 fp 后判据仍永远命中（线上 713 人 × 每 24h 刷一笔，
  1.1 万行化石持续膨胀）；三口 UPSERT（ghost/corr/speed）补
  `AND false_positive IS NOT TRUE`，fp 行冻结、新组合照常留痕
- theme-css 生成资产 CRLF 污染根治：生成器改 LF 规范化 hash（同内容
  跨平台同名），`.gitattributes` 锁 styles/*.css 与 theme-css/* 恒 LF；
  重生成资产补上 11-15 山海经修复（滚动条静止隐藏/图标居中——此前
  源码改了 28 行但漏跑生成器，线上一直发旧资产）
- dev.14 批四个新组件零 ui 原语 import 触发 design_cov 棘轮
  （38.6→38.4%）：drawer 空态收编 EmptyState、核销起始钮收编
  SubmitButton（补 type/onClick 透传），采用率回 38.7%
- 路由清单两笔补登（/wiki/search、invite status 拆件）——build-test
  曾因清单过期带病发版 dev.16

### 运维
- 升级路径与 dev.17 相同：改 `/opt/fluxtorrent/docker/.env` 的
  `FLUX_VERSION=0.5.19-dev.18` 后 `docker compose up -d` 拉起；
  升级后照例 curl 探针 + 扫 Created 僵尸容器

## [0.5.19-dev.19] - 2026-11-18

定位：**邮件中继通道上线（A 方案落地）**——机房封 25/465/587 时走
2525 STARTTLS 中继（Brevo relay 已实测投递成功）。

### 新增
- `build_smtp` 三方言：`smtps`=隐式 TLS 465；`smtp`=**STARTTLS**
  （587/2525 中继必需，旧实现明文连不上）；`smtp-plain`=明文中继
- `encryption=tls` 映射 STARTTLS（端口缺省仍 587）；`plain` 方言缺省
  2525；Brevo 类中继配置=host `smtp-relay.brevo.com` + port 2525 +
  encryption tls + accountname 用中继专属 login（如
  `xxx@smtp-brevo.com`）+ accountpassword 用 xkeysib/xsmtpsib key
- `smtp_config` 装配移居 `mailer/probe.rs`（配置与探测同域，
  mod.rs 行数门禁）

### 运维（好学站已配置）
- SMTP 全链实测：2525/STARTTLS/认证/投递 QQ 邮箱收件全通

## [0.5.19-dev.17] - 2026-11-18

定位：**邀请邮件「点了没反应」止血（B 方案）**——SMTP 不通时秒级明确报错。

### 修复
- 好学站实测：SMTP 配置齐全但机房封禁 25/465/587，发送邀请进
  lettre TCP 黑洞挂 120s 才吐 500，用户侧即「点了不行」
- 发送口前置 4s NOOP 可达性探测（复用 mailer::probe）：不通秒回
  「邮件服务器无法连接…请复制邀请码手动发送」并登记收件人
- `/invites/status` 新增 `smtp_ready`（60s 内存缓存，防轮询打探针）；
  发信弹层据此警示并禁发，引导直接复制邀请码
- status handler 拆 invite_http/status.rs（300 行门禁）

### 运维
- 根治仍是打通邮件出口（机房解封 SMTP 或换 HTTP API 发信服务），
  本版只保证「失败得快、说得清、有活路」

## [0.5.19-dev.16] - 2026-11-18

定位：**dev.14 自纠二连**——Wiki 目录卡片 SSR 直出。

### 修复
- 目录页分组卡片原为 client 组件，SSR 直出被 React 流式 defer
  （flight data 只有懒引用），无 JS 环境（爬虫/禁 JS 用户）看不到任何
  卡片：改为 RSC 服务端直出；检索框改按 data-wiki-card 数据属性做
  DOM 渐进增强过滤——JS 失效时目录全量可见

## [0.5.19-dev.15] - 2026-11-17

定位：**dev.14 自纠热修**——Wiki 搜索路由顺序。

### 修复
- `/wiki/search` 被 `/wiki/{slug}` 先注册遮蔽恒 404（actix 按注册顺序
  匹配）：search 挪到 page 之前注册

## [0.5.19-dev.14] - 2026-11-17

定位：**Wiki 知识库升级**——从平铺清单到分组文档中心（迁移 0495）。

### 新增
- **分组目录**：wiki_pages 加 `section` 列，前台目录页按「快速上手 /
  玩转站点 / 制度与规则 / 软件与 API / 未分组」五组卡片展示，
  每组带描述与页数；后台编辑面板与列表同步补分组字段
- **Wiki 检索**：`GET /api/v1/wiki/search?q=`（标题命中优先、%/_ 按
  字面转义、上限 20）；目录页检索框即时过滤（全量目录本地筛）
- **正文页三栏**：左=同组页面导航、中=正文（longform 排版）、
  右=本页目录（复用论坛 extractToc 口径）；平板 TOC 落底、
  手机单列——不藏任何一栏（与论坛两翼的弹窗折叠口径刻意不同）
- **页脚入口**：帮助区加 Wiki 链接，按 module_wiki 开关过滤

### 运维
- 升级带迁移 0495（wiki_pages 加列，秒级）；wiki 模块开关为 no 的站
  前台仍 4101，开启后在 site_settings.module_wiki 置 yes

## [0.5.19-dev.13] - 2026-11-17

定位：**dev.12 深查自纠**——主题面板回归热修 + 开放 API 文档 passkey 旧口径全面纠正。

### 修复
- **主题面板经典组暗色档误滤**（dev.12 回归，当天自纠）：isLightTheme
  过滤把 classic 组也滤了——brand-night 与山海经暗色档是**独立主题档**
  （非淡彩孪生），被抹出面板后用户无法手选暗色经典主题。过滤收窄到
  淡彩三组（fresh/ink/dream），classic 组保持 4 档全列
- **开放 API 文档 passkey 旧口径**（v0.5.11 收口后从未更新，照接必
  404/401）：`docs/integrations/open-api.md` 八处对照代码实况纠正——
  凭据表补 fxr_ RSS/下载 Token 行、RSS/下载/别名端点参数改 token=、
  ptppUserInfo 与 user.json 响应示例删已不存在的 passkey 字段（补
  0.5.19 新增 bonusPerHour/uploads）、Torznab enclosure 凭据实为
  fxo_ Token、PT-Plugin-Plus 收录取值链（原指已删除的
  data.passkey，拼空值必 401，改用户配置位手填 fxr_ token）

## [0.5.19-dev.12] - 2026-11-17

定位：**两天批（dev.1–dev.11）深查清偿**——四 P1 + 三 P2 修复，含 dev.10 休眠预提醒误发链（发信前拦截）。

### 修复
- **休眠预提醒三处错**（dev.10 的 0492 首版，PG 探针实证后实修）：
  ① 窗口绑错参——`warn_days=14` 被当「未登录天数」，未登录两周即发
  「即将休眠」而实际阈值 150 天（全站长假用户误报）；② 窗口不等式
  方向反（窗口内用户被排除）；③ 邮件文案 `GREATEST` 两档取大——零流量
  档用户（闲置 80 天）会看到假数字「已超过 136 天」。正确口径：
  `last_seen ∈ (now()-阈值, now()-(阈值-warn)]` 双档各套前置，
  文案按命中档位取真实天数
- **staff_alert 主题窗闸实效归零**（dev.6 遗留）：`make_interval` 绑
  i64 缺 `::int` 强转，每调必报 42883 被静默吞成「没告警过」→ 闸恒开，
  黑白名单/差额审计/邮件死信三口去重失效（每次命中照发）。补强转 +
  查询失败显式 warn
- **主题面板色卡翻倍+双亮勾**（dev.4 遗留）：byGroup 未滤 scheme，
  13 款夜间孪生全进面板变 26 卡、日/夜同名卡并排且同组双亮勾。
  补 `isLightTheme()` 只列日款（与 no-flash PL 列表同口径）
- **「预计时积分」前端展示缺失**（dev.9 承诺未落地）：后端字段与三语
  键已在但页面从未渲染（键成死键）。补 my-spark pill + 统计第五格，
  旧响应缺省时不显示；ja 段旧口径四键同步新译
- **nearcap 事件永不过期**：过期清单 agent 等值匹配，实际写入带
  `:{torrent_id}` 后缀——等值永不命中。改 `LIKE 'nearcap:%'`
- **ghost 探测口补成熟期**（dev.2 遗留对齐）：第二发射口 t=0 就记
  ghost，补 `total_announces >= 48` 同尺前置（与主口径同常量）
- **对刷共现门槛键补播种**（迁移 0494）：`collusion_deal_min_swarms`
  代码在读、CHANGELOG 承诺可调，但键从未入库后台不可见——补
  site_settings + settings_meta 双写（min_class 显式 98，不重制
  0493 刚修的拉平）

## [0.5.19-dev.11] - 2026-11-17

定位：**维护开发员设置写权拉平**（迁移 0493）——「管理后台大多数不能配置」收口。

### 修复
- 站长报：维护开发员（98）账号在管理后台大多数不能配置。三层排查：
  role_permissions 矩阵 98=99 零差集（0472/0483 已拉平）、staff_panel
  56 面板 user_can(98) 全通——唯一硬闸是 **settings_meta 338 键
  min_class=99**（0039 建表缺省 + 历代迁移沿用，设置写口逐键卡 98）。
  迁移 0493 全量拉平 99→98；min_class=60/93 的 13 键（职能组长档）
  不动，站长 99 不受影响

## [0.5.19-dev.10] - 2026-11-17

定位：**账号保留策略落地**——公示口径（0135）与休眠机制对齐（方向 A）。

### 变更
- dormant_mark 对齐 0135 公示承诺（迁移 0492 三键，后台可热调）：
  `inactivity_days`（缺省 150，对齐「连续 150 天未登录」）、
  `inactivity_zero_traffic_days`（缺省 90，上传下载全 0 账号适用更短
  阈值，对齐「回收期更短」）、`inactivity_warn_days`（缺省 14）
- 新增**预提醒环节**：距阈值 14 天内未提醒者发邮件（mail_outbox，
  dedupe_key 幂等）+ 站内信，兑现「回收前通过邮件与站内消息提醒」
- 豁免族补齐：贵宾 20 / 养老组 21 明确豁免（0056 身份档=公示的
  「高等级账号长期保留」；原条件 class<90 只豁职员档）；捐赠者/
  在做种者/当月保种契约者豁免保持
- dormant_mark 自 achv_dormant.rs 拆出独立 jobs/dormant.rs（300 行门禁）
- 「回收」动作仍走 inactivity_policy 三档（mark/demote/archive，
  线上现值 mark 仅打标拦截），不物理删号；archive 即公示「回收」语义

## [0.5.19-dev.9] - 2026-11-17

定位：**做种积分释义**——副注 hover 说清「度量非货币」。

### 变更
- 档案页「≈N 积分」副注加 title 提示：做种积分 = 做种时长（1 积分 =
  1 小时），是考核与升级用的**度量、不能消费**；每小时收益引导到
  「我的魔力」页（hourly_estimate 结算镜像口径）。防止用户把度量
  误当可花货币。三语新增 users.seedPointsNote

### 门禁
- worker/jobs/seeding.rs 超宽基线 10→11 收编（fc22a0ab 提交时漏跑
  --touch 的欠账，工作区与 HEAD 一致非新违例）

## [0.5.19-dev.8] - 2026-11-17

定位：**做种积分直观化**——档案页做种时间行内给出积分换算。

### 变更
- 用户公开主页「传输与做种」卡的「做种时间」行追加副注 `≈ N 积分`
  （1 积分 = 1 小时做种，task_jobs P1-6 口径实时换算；不满 1 小时
  不显示，避免「≈0 积分」挫败感）——做种积分此前只在考核/绩效面
  以增量形态出现，用户在自己档案页看不到「我有多少做种积分」。
  三语新增 `seedPointsUnit`（积分/積分/pts）

## [0.5.19-dev.6] - 2026-11-16

定位：**聊天室命令候选收编**——按钮墙改「/」弹出钮，还输入行以空间。

### 变更
- 聊天室机器人命令候选从「每条一行常驻在输入框上方」改为与快捷表情
  同款交互：输入行左端一枚「/」触发钮，点开候选面板（命令+说明），
  选完即关；/me 动作仍填输入框待补参数。命令按钮墙此前随命令数增长
  常驻占掉 N 行版面，现在输入区恒定一行。三语文案同步
  （commandsHint 不再指「下方按钮」，新增 commandsTitle）

## [0.5.19-dev.5] - 2026-11-16

定位：**默认导航六项定稿 + 发布权限基线回补**。

### 变更
- 默认导航一级改为站长定稿顺序：**首页 / 论坛 / 资源库 / [教育] /
  保种区 / 发布**（「更多」下拉承接其余入口）——保种区从「字幕与保种」
  组升一级（该组内不再重复），论坛提前到资源库之前。好学站已按同序
  落库自定义菜单（`menu_items`），线上即时生效；本改动是**全部新建站
  的默认口径**，建站后站长仍可在后台「菜单管理」自行调整

### 修复
- 发布权限基线回补（迁移 0491）：`torrent.upload` 按 0054 基线应授
  class ≥1 全员，0472 矩阵重整时误收成只剩 98/99/uploader——普通用户
  全都发不了种（好学站实报「是不是没开放发布」）。补回 class 1 行
  （>=1 全员继承），免审（`torrent.approval.auto`）与受限类别
  （`torrent.upload_special`）仍留在 98+/uploader 不动
- 邀请关系断链回填（好学站数据修正）：11-01~11-05 窗口内 10 名注册用户
  邀请码已核销（invites.status=1 + used_by）但 `users.invited_by` 未回填
  （879b910f 带码注册分支上线初期与站方注册节奏交叠的遗留），邀请人
  「我的被邀请人」面板看不到人。已按已核销码（权威源）回填 10 条，
  断链清零；注册链路现行代码核销+回填同事务，无需改码

## [0.5.19-dev.4] - 2026-11-16

定位：**主题系统两批**——13 款淡彩配色补齐夜间变体 + 山海经支持自选配色。

### 修复
- 13 款淡彩配色不再强切日间：此前全部 `scheme=light`，夜间用户一选色卡
  就被带到日间。现每款带 `-night` 孪生档（注册表末尾，auto 深色档仍落
  brand-night 零回归），手选跟随系统明暗族落孪生、系统明暗翻转实时互切；
  面板仍 13 张色卡明暗同名（themeNameKey 剥 `-night`，i18n 零新增键）
- 「自选颜色」在山海经族生效：此前 custom 恒落 brand 亮底，选色即被拽
  回日间品牌蓝。现按 `data-theme` 判族——山海经（玄墨/宣纸）保持山海经
  档，只覆写用户色相主干位（26 键），岩彩底/墨字/金环/金箔/纱层身份位
  不碰；实心钮文字口径对齐山海经墨字（非 brand 白字）

### 技术
- 夜间变体 CSS：theme-pastel.css +987 行（夜间共享结构块 + 13 夜款块，
  表面系 color-mix 色相混暗底与日间同构反转），文本对比度按卡面实测
  全部 ≥4.5（迭代求值）；usermenu.css 补 13 张夜款色卡 swatch
- 自选色 L 值按 WCAG 迭代求达标（固定 L 在深绿/金等原色上失守）；
  派生双实现（TS 运行时 + ES5 no-flash 内联）逐键同构门禁扩到 shj
  模式（9 样本 × 2 档），18 组对比度组合实测全过

## [0.5.19-dev.3] - 2026-11-16

定位：**幽灵成熟期门槛**——新辅种宽限期，消除定义级误报。

### 修复
- ghost 留痕加成熟期门槛：刚辅种上新种时「未下载/未喂出/无佐证」是
  每个跨种者的必经态（数据来自外站），t=0 就记 ghost 是对辅种经济的
  定义级误伤。现要求该做种声明稳定汇报 ≥48 次（≈24h）仍 unproven 才记
  （`Evidence::mature`）；宽限期内不记 ghost、也不给在种资格（收益照旧
  需过三通路）

## [0.5.19-dev.2] - 2026-11-16

定位：**self_deal 规则校准**——CGNAT 网络上热门种共现假阳根治
（线上 125/967 人被标 = 规则在该网络失效）。

### 修复
- self_deal 判定门槛：同账号对须在 30 分钟窗内 ≥3 颗种同向共现才记
  （site_settings: `collusion_deal_min_swarms`，出厂 3，可调 1..50）——
  真对刷是持续流量搬移，必跨多种；CGNAT 陌生共现集中在一两颗热门种
- `peer_ip` 证据列修复：旧写法把 info_hash 绑进 peer_ip，证据面板
  看到的一直是哈希不是 IP（collusion.rs 待修项收口）
- near_cap/down_under/bitthief/self_deal 四处留痕同加 24h 去重闸
  （job 每 10 分钟一轮，条件持续即 hits 每 10 分钟 +1）
- deal 并入探测型 7 天自然过期名单（信号是共现观察，断流即嫌疑消失）

## [0.5.19-dev.1] - 2026-11-16

定位：**反作弊留痕去重**——reset/speed/corr/ghost 四个计账伴生留痕口
统一加 24h 去重闸，同 (user,torrent) 一天只记一笔。

### 修复
- 留痕 24h 去重闸：refused 锚点钉死后客户端每次 announce 都继续低于
  锚点、高带宽盒子持续超速率钳，旧写法每 30 分钟 hits+1 永不自愈
  （实测单用户 1197 hits ≈ 一颗种子闹 25 天）。证据按天积累、钳制照常
  每笔生效，只杀信箱洪水；ghost 探测发射口（三前置后为高精度真信号）
  保持每笔累加

## [0.5.18] - 2026-11-15

定位：**0.5.18 稳定版**——聚合 0.5.18-dev.1..30 全部变更（补签窗口
30 天、多主题 13 款配色、前端瘦身四轮、IYUU 辅种八项、娱乐屋三波、
论坛三栏改版等，详见下方各 dev 条目）。本版收官新增反作弊误伤治理
与运营面四件。

### 修复
- **反作弊收益解耦（站长拍板）**：未处置探测事件（ghost/speed/reset）
  不再停发做种收益——原 `NOT EXISTS` 闸因 `false_positive` 三值陷阱
  （该列从未被写入）上线以来从未生效，修复后实测会拦 60 人且假阳率
  94% 级；收益停发收归案件停权（`cheat_banned_until`，员工处置产生）。
  `seeding_est` 口径同步
- ghost 规则三前置：私网 IP 豁免（NAT/代理后 conn 探测不可信）+
  swarm 近 7 天有活跃 leecher（冷种保种零上传是正常行为）+ 种子
  owner 豁免（发布者首发做种，实测假阳画像含「0 下载 87TB 上传」
  的合法发布大户）
- 探测型事件 7 天自然过期：bitthief/nearcap/ghost 冷种断流自动结案
  （不打 false_positive，不污染准确率分母）；reset/speed 刻意不进——
  累计读数证据断流≠洗白
- 告警两级去重：每用户每日闸（新公共助手 `alerted_within_24h`）+
  原 7 天前缀闸叠加——此前每 (user,agent)/band 前缀各一封，三天灌
  8161 封
- `IS NOT TRUE` 三值修复同步五处（seeding/cheat_enforce/seeding_est×2/
  cheat_accuracy），申诉证据面板此前恒空

### 新增
- `GET /me/badges` 工具行角标聚合 + 头像下拉六工具角标（懒取，
  员工侧三队列无权置 null 不演清零）
- 作弊者信箱五面板页签化（懒挂载，切到才拉数据）
- 改名卡核销口 `POST /me/rename`（P-477 收口，rename_card 解封售卖）

## [0.5.18-dev.30] - 2026-11-15

定位：**补签窗口放宽**——对齐旧站 30 天口径，消除「日历说明 30 天 /
实际闸门 7 天」的文案矛盾（工单 8221：断签一个月无力回天，补签卡
发放量与窗口不匹配）。

### 修复
- 补签窗口 7 → 30 天：后端闸门（`gaps_http/misc.rs` `1..=30`）、
  前端弹层日期列表、zh-CN/zh-TW/en 三语 `attResub2` 提示文案同步

## [0.5.17] - 2026-11-09

定位：**计费链路 P0 修复**——0477 引入的 worker 种子缓存在命中处提前
`return`，把幂等键/snatches/流水/做种时长整条计费链路短路；同 hash
TTL 1h 内只有第一条 announce 事件入账，其余静默丢。影响面（11-07 20:02
起约 30 小时）：全站在种数虚低、流量计费按 ~1/小时·hash 取样、做种
收益停发。修复后缓存只省一次 SELECT，计费漏斗一环不少；流量增量因
差值锚点口径（客户端累计读数）在下一次真实入账时自动补齐，做种时长
与 seeding 标记的窗口损失不可追溯。

### 修复
- **P0**：`process_event` 缓存命中不再提前返回——announce_seen 幂等键、
  snatches upsert、traffic_ledger 流水、seeded_seconds 累计恢复全量执行
- 同批：辅种通路三重收口（5f8c6087：proven 第三通路 uploaded_total、
  幽灵留痕加需求门槛、证据取数拆 prove）

## [0.5.16] - 2026-11-09

定位：**运维与可观测性**——监控栈首次真正可跑、tracker 快照间隔可调、
compose 内存参数化；UI 对比度/触摸目标补漏；ja 字典 my 段补全。

### 功能
- tracker peer 快照全量落盘周期可调：`FLUX_TRACKER_SNAPSHOT_SECS`
  （10-3600s，缺省 60 不变；大表站点设 300 降写放大，崩溃多丢 ≤5min
  peer 增量，客户端 30min 重 announce 自愈）
- 监控栈（prometheus/grafana，`--profile monitoring`）首次真正可跑：
  yml 结构修正（scrape_interval 入 global）+ Bearer token 入口 sed 注入
  （prometheus 无 yml 变量展开）+ ENTRYPOINT 清空 + 内存限额参数化

### 修复
- UI 对比度两处漏改：金色角标/勋章稀有度 `#6b4e00` → `var(--on-sun)`
  （2.09 → 5.2:1）
- 触摸目标收尾三处：筛选 chip / 游戏节点 / 立即签到钮命中区补足 44px
- ja 字典 my 段补全：44 个界面文案 + 30 个火花流水 kinds 日译
  （原仅 1 键，段级回落致日文用户全看中文）
- compose pg/worker 内存上限参数化（`FLUX_PG_MEM`/`FLUX_WORKER_MEM`），
  部署栈免改文件、消除独立副本漂移

### 文档
- CHANGELOG 补 0.5.5-0.5.9/0.5.11 五个历史版本条目（按 tag 段回溯）
- 运维日历 / 老用户公告草稿 / 召回圈选与评分口径实施方案（_doc/）

## [0.5.15] - 2026-11-08

定位：**权限与审计治理**——维护开发员提为全权、用户变更日志全链、
考核错发收回、举报误报清零；油猴转种链路文件名收口。

### 功能
- 维护开发员（class 98）全权：user_can 实时继承 class/99 授权，
  矩阵快照漂移根除（0483）；提权封顶「操作者 −1」护栏不变
- 用户详情「变更日志」tab + 公开主页「变更记录」tab；
  审计点全量补前后值，从「做了什么」到「改前改后」（0482 系）
- 工作组成员管理：移除 / 手动发薪；举报红点清零
  （空案批量结案 + false_positive 全链豁免）（0482e/f）
- 考核记录收回：撤下错发 + 已发奖励自动追回，两本账对平（0481）
- 教育资源改经典级联逐级展开，宽度随层级自适应（0478）

### 修复
- 商店购买 10s 倒计时回退 + 右侧抽屉滚动 + 权限接入状态刷新（0479）
- 侧栏境界签渲染真头像——图床死链收口（0480）
- 主菜单导航画布体验收口：一级直进 + 面板贴宽防溢出 + 键盘承诺兑现
- 油猴转种链路文件名收口（2.1.1.4.15）：[源站]前缀多组连剥 +
  竖条/色块装饰符家族 + b64 快路径补同款清洗（0474）

## [0.5.14] - 2026-11-08

本版为好学站迁入后的首个综合正式版：页码跳转、教育四级导航、任务指标
可视化配置、CPU 六层性能修复、双状态与误报治理、并行会话导航卷轴画布。

### 性能（CPU 满载治理，load 55 → 3-6 稳态）
- PG shared_buffers 128MB → 1GB；搜索 trgm 四件套索引 + 短词分层（0470/0476）
- worker 种子查询进程内缓存 + OR 双口径改 UNION（0477 系）
- tracker 事件合并窗上限 900 → 1800s；日志表 autovacuum 分块调参

### 功能
- 资源页页码跳转 + 精确总数（0468，list_count_cap 可配）
- 教育资源四级导航（学段 → 年级 → 科目，15 号回填脚本年级 2793/科目 2108）
- admin 任务指标可视化勾选配置（GB/小时/计数，0472）
- 任务五档改名（0469）；头像框 9 款 + 动态头像 4 款迁入
- 山海经宣纸配色修复 + 侧栏整栏折叠（0470）+ 子菜单级联/钻取重设计（0474）
- 并行会话合入：nav-canvas 导航卷轴画布、0471-0473 权限三迁移

### 修复
- 帖子详情空白（posts.root_id 首帖语义，148 行归位）
- 「做种+下载中」双状态（0471 状态与资格判定解耦，清洗 2.7 万行）
- 「流量记录异常提醒」误报治理（存量豁免 + L1 阈值 50）
- NexusPHP 旧链接 301 兼容（nginx legacy-redirects，20 条规则）

## [0.5.13] - 2026-11-06

定位：**旧站密码迁移兼容**——好学站（NexusPHP/Laravel）用户整体迁入时
密码哈希无感续用，无需全员重置。

### 兼容性：旧站 bcrypt 密码迁移（好学站 HxPT）

从 NexusPHP/Laravel 站迁入的用户密码（bcrypt `$2a/$2b/$2y$` 哈希）原样
落在 `users.pass_hash`，`verify_password` 按前缀分流：bcrypt 前缀走
bcrypt 验证，argon2 走原路径。**登录成功即透明升级 argon2id**（失败静默，
下次登录重试），存量用户无感知。非迁移部署零行为差异。

## [0.5.12] - 2026-11-06

定位：**全站维护模式**——对标 NexusPHP `site_online` /
Unit3D `artisan down` 的 PT 特有口径，站长从此可以在后台一键把站点切进
维护态，不必再停容器或改反代。**含迁移 0462（1 个），api 启动时自动执行**。

### 新功能：全站维护模式

后台「站点设定 → 运维」卡三键：

- **maintenance_mode**：`yes` = 维护中。非管理组（等级 ≥90 之外）的访问
  一律显示维护页（API 503 / 错误码 4104）；管理组穿透照常使用，可随时关闭
- **maintenance_message**：维护公告文案（空 = 默认文案，支持换行）
- **maintenance_until**：预计恢复时间（RFC3339）。填了维护页才显示倒计时；
  留空不显示——不承诺做不到的时间

口径（两个标杆项目共同验证过的 PT 特有设计）：

- **tracker / RSS / torznab / getrss 别名不拦**——维护期间做种与下载不
  中断；把全站 peer 的做种打断，恢复后 H&R、魔力结算全是事故
- 登录/登出、改密自救口、健康探针在维护中仍可用（staff 要能登进来关闭）
- 白名单放行 site-profile（维护页自身要渲染品牌与公告文案）

### 升级必读

- **开启维护的入口**：后台设置「运维」卡（或 `PUT /admin/settings/groups`
  改 `maintenance_mode`）。开启即时生效（API 侧 30s 缓存），**关闭后 web
  侧最长 60 秒恢复**（档案缓存设计权衡，刷新即可）
- 站长误把 `maintenance_until` 填成非法格式：后端直接拒收（下发 null），
  维护页不显示倒计时，不会渲染错乱时间

## [0.5.11] - 2026-11-05

定位：**passkey 暴露面收口**——RSS/兼容下载改只认 fxr_ 令牌；订阅页 token 制；
Tracker 域名批量迁移工具；邮件 outbox 三收口（0461）。

### 功能
- passkey 暴露面收口：RSS / 兼容下载不再吃 passkey，只认 fxr_ 令牌（e3031859）
- getRSS 订阅页改 token 制：创建/轮换 fxr_ 后生成订阅链接（321408f0）
- Tracker 域名批量迁移工具（qB Web API / Transmission RPC，1f470265）
- 邮件未完成项三收口：Reply-To 配置键 + 匿名收件人 i18n + outbox 拆列（e63e9d0d）

### 修复
- zh-CN 简繁清单移除同形字「宣」误判（a21958ff）；审计脚本/门禁/文档
  迁移到 fxr_ token 契约（0d663f9c）

## [0.5.10] - 2026-11-04

14 个提交（feat 2 / fix 5 / test·ci·chore 其余）。定位：两轮全站深测
（游客→管理八面 + 计费/求种/促销/安全纵深）修出的两个真缺陷收口，外加
山海经主题全量落地与 UI 审计三批修复。**含迁移 0458–0459（2 个），api
启动时自动执行**。

### ⚠️ 升级前必读

- **升级自 0.5.9 前版本的库先核对 0448 校验和**：11-03 的山海经批
  （9de2c10e）改写过已 apply 的 0448 迁移注释，若库里登记的是旧字节
  sha384（`38636ffe…`），新镜像启动即 `migration 448 modified` 崩溃循环。
  本站已对齐；其它实例升级前执行
  `SELECT encode(checksum,'hex') FROM _sqlx_migrations WHERE version=448;`
  读到 `029773f5…` 开头即安全，否则先跑
  `scripts/align_migration_checksums_0453_0454.sql` 同款手法对齐。
- **0459 会把 `module_showcase` 守卫式翻回 `yes`**：仅翻转「值仍为 no 且
  时间戳还是 0178 批量落库时刻」的行——站长后来显式改过的不动。确要关
  首页海报墙的，升级后在后台排版编辑把 latest 移出 home_layout。

### 修复

- **tracker：leecher↔seeder 跃迁不再被事件合并窗吞掉**（cbdf97c2）。
  会员下载完成的瞬间（left→0，无 event）落在合并窗内时事件被并，worker
  最长 900s 看不到 seeder 翻转——做种数、保种时长起算、H&R 面板全慢
  半拍。现在跨越 0 边界的 announce 视同事件语义立即投递，纯周期心跳
  照旧被并（防风暴语义不变）。
- **首页「最新资源」区块在新站不渲染**（2def49ab + 0459）：海报墙挂在
  `module_showcase` 上而该键缺省关，与排版层默认包含 latest 自相矛盾。
  缺省翻转为开（三处代码 + 迁移守卫式翻转存量）。
- 分类图标解撞三组（0458）：短剧/有声书/综艺不再与剧集/音乐同脸；
  资源库三级菜单陪亮与自动弹高级筛选两症状（623b91a6）。

### 新增

- **山海经「岩彩长卷」主题全量落地**（9de2c10e）：独立令牌层 + 结构层，
  含分类位图双图标集（aurora / 山海经，1aa538d0）。
- 后台用户筛选体验批：即时搜索 + 生效快照语义（bb8b34c1）、重置按钮
  （36c30c71）、<1280 默认收起 + chips 摘要（387df481）。

### 其他

- UI 审计修复三批（6db1d420 / 387df481 / 7f2d644f）：令牌层级联、匿名
  申诉 401 拦截、后台 403 专用空态、danger 文本位拆分（`--danger-text`）。
- 契约与门禁跟齐：route-manifest 836 条、design 基线多批、posterSrc
  五断言（f6253375）。

## [0.5.9] - 2026-11-03

定位：**豆瓣海报代理**。豆瓣图床收紧防盗链（无 Referer 即 418）致聚合海报
全挂——外链改走 api 代理出站（白名单 + Referer 注入 + Redis 缓存）（b9926396）。

### 修复
- 海报代理批两红灯：五个校验串进 tsv + http/mod.rs 行数回基线（dc241055）

## [0.5.8] - 2026-11-03

v0.5.7 的 web 镜像构建失败，换新 tag 重发（8399fbe9）。

### 修复
- 折叠标记乱码 + 规则页重复目录块（73afd795）

## [0.5.7] - 2026-11-03

定位：**手机端八页优化**（邀请/勋章/消息/任务看板/发布页/商店/规则/排行榜/FAQ/我的/用户主页）。

### 功能
- 手机端三页优化（任务看板/发布页/商店，79f6fde2）+ 五页优化
  （规则/排行榜/FAQ/我的/用户主页，4dfbc5ef）
- 用户主页 torrentlist 支持 offset 翻页（c326a95d）

### 修复
- 三页实测收尾：摘要行桌面漏显 + 消息列表并发覆盖（a391e657）

## [0.5.6] - 2026-11-02

定位：**手机端首页重设计 + 签到万年历**。

### 功能
- 手机端首页重设计：仪表盘/公告头条/快捷宫格/两列数据/弹层（2d56dd58）
- 签到日历接万年历：农历/干支/宜忌/建除/彭祖（a04efb22）
- 首页下发分享率处置线与签到里程碑（f4bcc417）

### 修复
- 主菜单悬停桥：鼠标下移即收起（c13095f4）

## [0.5.5] - 2026-11-02

定位：**站型三类扩容 + 豆瓣锚点**。

### 功能
- 综合站补三类：短剧/有声书/教育资源（8eb77b07）
- 背景图改收站内相对路径 url_or_path（3288effb）

### 修复
- 作品回查优先级翻正：豆瓣第一锚点（PT 发种主流），TMDB/IMDb 兜底（fd4108ef）
- 资源库下拉超上限的分类补「更多分类…」明路（45e2bfbd）
- 电子书包杂志/漫画科号回 7010/7030（5e9e71f5）；449 撞号让位 0456（c16dfd17）

## [0.5.4] - 2026-11-02

20+ 个提交（feat 4 / fix 10 / refactor 1 / test 1 / ci·chore 其余）。定位：官种从
「判定规则」补成「有数据可判」的闭环，外加把这两天新长的发版链纠偏、标签芯片隐形配色
收口。**含迁移 0450–0457（8 个），api 启动时自动执行**（0451 已于 11-02 11:37 +08
随一次重建应用；0452 是站型包字典的唯一约束，11-02 12:16 +08 应用；0455 于
11-02 14:39 +08 应用，综合站三类已在库里）。

### ⚠️ 升级前必读

- **已发布的 0.5.3 镜像只到迁移 0449**。库里若已应用 0450+（本站即如此），把
  `FLUX_VERSION` 设回 0.5.3 会让 api 拒绝启动、崩溃循环、全站 500。
  `scripts/update.sh` 现在会在切换**之前**把方向判出来并停手。
- **0450 这个版本号被复用过一次**：11-01 晚间曾有一版 `0450_work_subscriptions.sql`
  （同一分钟建又 revert，见「变更」段）。任何库里若留着那条登记，同号现在指向
  另一个文件 ⇒ sqlx 校验和不符、api 起不来。升级前先查
  `SELECT description FROM _sqlx_migrations WHERE version = 450;`
  读到的必须是 `0450 team sections refresh official`。
- **449 也曾撞过一次号，现已让号为 `0456_bg_url_or_path.sql`**：3288effb 把背景图
  规则改造命名成 0449，而台账里 449 的校验和精确等于 `official team rules`。同号
  两个文件时 sqlx 走 `MigrateError::VersionMismatch(449)`（干净安装则在第二次 apply
  撞主键）⇒ api 启动即退出。直接从 `3288effb` 构建镜像会踩；从 master 构建已无此问题。

### 新增

- **官种可按制作组名单判定**（0449/0450/0451/0452 一条闭环）：后台
  「站点设定 → 资源/官种」勾选哪些制作组算官种，挂上这些组的种子自动进
  `official_tag`——促销 scope、发布自动置顶、首页统计、NexusPHP 兼容口读的都是
  同一列，派生只住在 SQL 函数 `refresh_official_tag` 里一份。
  · 0450：制作组维度自身的三条写路径（发种/编辑/批量）也重算
  · 0451：名单**增行/删行**同样重算（0449 只挂 AFTER UPDATE，
    而 `DELETE FROM site_settings` 在册两处，删行会让旧列值永远挂着）
  · 0453：按标题字面匹配自动挂制作组（结尾 `-组名`、或 `[组名]`/`【组名】`/
    `(组名)` 整块），并回填存量种。此前 team 维在现网**挂载 0 行**——该维非必填、
    历史种也没回填路径，站长勾完名单看不到任何变化，缺的是数据不是规则。
    增量走 `torrents` 的 AFTER INSERT 触发器，所以上传口、NP 兼容口、批量导入、
    内容包写入都覆盖到；会员显式选过的组不会被派生覆盖。
- 「仅官种」从高级筛选里升为列表页一等开关；资源库下拉三级子菜单
  （全部 / 资源(非官种) / 官种 × 站型分类）。
- **综合站补三类：短剧 / 有声书 / 教育资源**（0455）。包载荷、当前站点物化行、
  发布表单的维度模式、对外分类号四处一起改；「有声书」的 Newznab 号从借用的
  3030(Audio/MP3) 归一到标准树的 3020(Audio/AudioBook)，电子书包同步。连带把
  资源库导航的分类上限从 12 提到 14——综合站加到 13 类后「教育资源」会被旧上限
  从下拉里截掉；审计 M5 钉住「包分类数 ≤ 导航上限」。
- RSS `?since=` 增量游标（RFC3339 或 YYYY-MM-DD），刷流器不必每次拉满再自己比对。
- **`scripts/update.sh`**：一条命令升级站点——拉预构建镜像 → 迁移方向守卫 →
  切换 → 健康检查，失败自动回滚，全程不重建镜像（1~3 分钟）。
- 发版自动化：打 `v*` tag → CI → 自动发 GitHub Release → HMAC 通知部署端自动更新；
  e2e-smoke 分层（tag 必跑，master 只在后端面变化时跑，PR 交给 build-test）。
- **作品中文名回查新增豆瓣主源**：公共 PTGen 实例已下线，此前回链只认
  TMDB/IMDb 锚点、豆瓣锚点被弃置；现走 m.douban.com 移动接口取中文正名/年份/
  评分/海报，带 60s LRU + 连续 403·429 十分钟退避 + 负缓存三层反爬防护，
  并新增 `POST /admin/works/backfill-meta` 存量批量回填（分批 20、批间 3s 节流，
  遇反爬即中止并如实上报）。

### 修复

- **电子书包「杂志 / 漫画」的对外分类号回 7010 / 7030**（0457）。0455 重写包载荷
  时把这两行一起压成 7020（Books/EBook），而 `categories` 里仍是 0325 起的号
  ⇒ 包声明与表实存分叉。表侧现在还是对的，坏在下一步：切站型、保存包、内容包导入
  都按包重物化，会把错的号转正，`?cat=7010` / `?cat=7030` 直接归零。审计新增 M7
  把包与表逐字段对账（name / sort / icon_key / bg_color / newznab_id）。
- **Torznab caps 里三条分类同名 `Other`**：`cat_map.rs` 的名字表漏了库里在用的
  2030 / 7010 / 7030 / 100010 / 100020 五支号，未命中的全落 `_ => "Other"`。
  现网实测 `<cat id="7010" name="Other">`、`<cat id="7030" name="Other">` 与
  `8000 Other` 并列——工具按名字挑目录会挑错，站长按名字也看不出映射漏了。
  补名 + 审计新增 M6（库里每个 distinct 分类号都必须在名字表里有名）。
- **背景图保存口的接受集与渲染器对齐**（0456 那条 `rule=url_or_path`）：保存口
  直接复用 `looks_like_url`，会收下浏览器根本用不了的值（裸 `host:port`、含空格
  的 `/a b.jpg`、超 2048 的长串），症状是「存了、界面回显了、背景就是不出现」。
  现按前端 `lib/site-background.ts` 的拒绝集同尺校验，钉两个单测（另一条正控
  保证 `rule=url` 的 host:port 宽松口径没被顺手改掉）。
- **资源库下拉不再静默丢掉分类**（`apps/web/lib/nav-menu.ts`）：merge 模式下站点
  把历史各包的分类都留着（现网顶级 70 条），而导航只取前 `LIB_CAT_CAP=14` 条——
  后面的分类后台在册、列表页能筛，唯独导航里一个入口都没有，读起来的症状就是
  「综合站加了三类却没见到」。现超上限就在每组末尾补一条「更多分类…」落回列表页
  （那里带全量分类筛选），三档过滤各带自己的查询串。上面 0455 那批的 12→14 只解决
  「内置最大包被截」，这条解决「累加后的全集没有入口」。新增字典键 `nav.moreCats`
  （zh-CN / zh-TW / en 三语齐）。
- **「记住登录」补齐其余四个登录出口**：79c993a8 只接了密码登录，passkey、
  注册后自动登录、装机向导两处仍把会话标记写死 12h——`flux.session` 是
  middleware 判登录态的唯一依据（它读不到 HttpOnly 的 flux_token），票还活着
  人却被当游客弹回登录页，站点把 `jwt_ttl_hours` 调大时尤其明显。
- PoW 自动重提失败时不再弹一条一个字都没有的错误条（`??` 把空串当有效值）。
- 资源库下拉「资源/官种」下的『全部』不再 404（`/torrents&official=1` 缺问号）。
- **标签芯片隐形（官种 / 合集 / 完结 / 官方）**：`tag_dict.color` 的列默认值是白色，
  预设「背后一定有底色」；而站型包导入建标签只写 name/kind/scope，底色与字色全落默认
  ⇒ 存进来就是「空底 + 白字」，后台标签字典的预览框、编辑预览与论坛标签芯片里
  **连字都看不见**。现网 9 条里 4 条中，含被 10 颗种引用的「官种」——不是某几条漏配，
  是每个站型包带进来的标签都这个形状。三层各收一层：渲染侧新增一把尺
  `lib/tag-style.ts`（字色跟着底色走，没底色就整套交回主题，保护所有已存在的库）；
  数据侧迁移 0454 抹平矛盾值并把列默认改成空串（「没配色」就该存成什么都没写）；
  建口侧 `POST /admin/tags-dict` 的 color 缺省不再填白色。新增常驻闸门 TZ。
- 猜大小走势看板 `/games/bigsmall/trend` 不再 100% 500：`arcade_pool_rounds.rarity`
  基表是 smallint，代码按 i32 解码，只要有一条开奖行就当场失败（上线即坏，
  现网 26 行）。已实测新旧版本同请求 200/500 对照。
- 三条 worker 任务在运维面板**有按钮但点必失败**（catalog 登记了、`run_named`
  没有分派臂）：`announce_site_promos`、`consume_xreport`、`contract_settle`。
  接的是 worker 本体同一函数、同一把 advisory 锁，不复刻第二份 SQL。

### 质量与门禁

- 常驻闸门 **OF**（官种派生唯一口径：函数/键/触发器在册、Rust 侧不许有第二份
  就地派生、八步行为流转、回滚不留痕）；会话标记全仓普查判据；空错误条承重判据。
- **两道一直只在 `ci_local.sh` 里的门接进 CI**（`job_catalog_guard`、
  `psql_stdin_guard`）——此前 master 绿不代表这两条过。
- psql stdin 吞错误门收紧并清账：`docker exec -e ON_ERROR_STOP=1` 是设给 docker 的
  环境变量，psql 不读——语句报错照样 rc=0 且继续跑下一句，20 支闸门正中了这一招
  （含 CI 分支那条，e2e-smoke 作业会假绿）。判据同时从整文件降到调用点级，
  不再让一处合规洗白另一处裸跑。
- Cargo.lock 跟齐 0.5.4（版本 bump 那笔只改了四份清单，会让发布镜像锁定的
  依赖树不在 git 里）。

## [0.5.3] - 2026-11-01

27 个提交。**含迁移 0449，升级自动执行**。

### 新增

- 「记住登录」接成真功能：勾选把会话（JWT exp 与 cookie Max-Age 同一变量）延长到
  30 天；`session_ttl` 单一来源，避免「票还活着、cookie 先过期」。
- 手机版认证页重设计（潮汐底 + 品牌带 + 磨砂抽屉，含双折/三折叠档）。
- 官种制作组名单（0449）+ 后台勾选控件（从维度字典取词表，不再手抄 ID）。
- RSS 时间与排序改用**可见时间**（`COALESCE(approved_at, created_at)`）：
  下午提交、半夜过审的种不再被演成「下午的新条目」。

### 变更 / 回退

- **作品追更订阅整条作废并 revert**（`/me/work-subs` 三件套、订阅表、
  `work_update` 通知档）：本站早就有 `WorkWatchButton → wishlist → worker 每小时
  wishlist_notify` 的追更链，新的一套是平行第二套，读者只有一份。
  ⚠️ 该 revert 释放了 `0450` 这个版本号（本版的镜像文件里曾短暂出现
  `0450_work_subscriptions.sql`），0.5.4 复用了它——见 0.5.4「升级前必读」。
- zstd 依赖双线处置：actix 升级线（actix-http 3.20 → zstd 0.14 / zstd-safe 8.2）
  修掉 RUSTSEC-2026-0402/0406，wasmtime 线（钉 49.0.x → zstd-safe 7.3，无补丁版）
  经暴露面评估后进 `.cargo/audit.toml` 豁免并写清复查条件。

## [0.5.2] - 2026-11-01

131 个提交。**含迁移 0422–0448（27 个，api 启动时自动执行）**，其中 0428 撞号已由
`0429_class_name_np_elite` 让号解决、0446 撞号由「登录页主背景改号 0447」解开。

### ⚠️ 许可变更

- **MIT → GPL-3.0-only**（版权人重许可）。分发或对外提供修改版时按 GPL-3.0 的
  源码开放义务处理；自用部署不受影响。LICENSE / README / Cargo.toml /
  docs/ops/security.md / docs/customize/adapters.md 同步。

### 新增

- **板块磨砂玻璃**：不透明度与磨砂半径两档站长可调（`site-glass` 单一来源，
  令牌层落在 `html` 作用域，portal 出去的输入框也吃得到）；`--cloud` 纳入玻璃族。
  这一块连着修了五处令牌级问题（别名层缺失导致实心色追不回、同元素自引用成环
  塌成全透明、手写 `-webkit-` 前缀在构建后被丢、默认值写在令牌层盖掉内联值）。
- 站点与登录页可配背景图 + 透明度；登录页主背景独立一层；内置两套共六张样图
  并修掉两处让它们真能生效。
- 资源页作品聚合三形态（列表 / 卡片 / 海报墙）对齐参照站，接同源筛选与作品键
  归一化，促销徽标带剩余倒计时（免费 7H / 长期 62D），网格最小列宽 360px。
- 资源库三级子菜单；顶栏搜索改弹窗、魔力 chip 缺省关、考试胶囊改环形进度。
- `auto_feed` 油猴适配版（详情页转出 / 发布页自动填充）+ 发布表单 `name` 锚点
  （转种契约）+ 站点 generator 指纹供其识别。

### 修复

- 注册链路三件：验证码驱动归一（未知/大小写/脏值一律回落 none，前端至少渲染
  算术题）、邮件可达性从「配置键非空」收紧为 SMTP NOOP 探测（4s 超时）、
  设定枚举校验兼容 `[{l,v}]` 与 `{options:[{label,value}]}` 两形态——后者此前
  allowed 为空导致**任意值都能存**（`captcha_provider=bogus` 照样 200）。
- 4103 文案三语同步（「邮件服务当前不可用」）并刷新错误码注册表。
- 制作组词表收敛为 PT 官组后缀口径、补全候选并去重（编码/媒介两代词表）。
- PWA 安装条不再与主菜单重叠。

### 治理

- 资源页批的 CI 红灯清偿：作品种子行读口下沉 `torrents` 域（H 层禁 sqlx）、
  校验串入译文表、`list.rs` 分类展开归一 repo 口径、行数基线随拆件收缩。
- 设置页全面收口方案与五批执行记录入 docs。

## [0.5.1] - 2026-10-26

v0.5.0 之后的 13 个提交（fix / ci / docs / chore，无 feat、无迁移）。定位：发布后
回读发现的 CI 红账清偿 + 依赖安全补丁版。**无数据库迁移，升级即拉镜像重启。**

### 修复（对 0.5.0 已知问题的清偿）

- **wasmtime 49.0.3→49.0.4**：RUSTSEC-2026-0379（aarch64 大 `br_table` 跳错目标，
  9.9 critical）——0.5.0 已知问题里点名的承重面告警，本版落账
- **rustls-webpki 0.103.15→0.103.16 / webpki-roots 1.0.9→1.0.11**：证书验证可接受
  不受信中间证书 / 内置根信任 emSign 不受信中间证书（RUSTSEC-2026-0382/0381）
- **api 挂 GeoLite2 只读卷**：CI 构建的镜像内无 GeoLite2 库，GeoIP 归属地静默变空
  （本地构建有库而 CI 版没有，部署后才发现）；compose 已补卷挂载
- **e2e/闸门口令依赖收口**：装机步随机化 root 口令后，处置闸门改自铸职员令牌、
  e2e 作业改写死凭据口径，不再按口令登 root（避免把真 root 推进防爆破锁定）

### 治理

- **两支守门的红账清偿**（v0.5.0 的 524 commit 带入、此前被 CI 早停在 Fmt/Line
  limit 掩盖，fmt 清零后才首次跑到）：`ui_design` 野断点 2 处真修（works.css 860px
  收窄到 md 档 768px、ui.css 767px 改 `not all and (min-width:768px)` 等价写法），
  色值 +14 / z-index +5 系续补漏交源文件带入的存量，按实登记基线；
  `validation_i18n` 30 条静态串补译进 `validation_details.tsv`（覆盖率 27.5%→31.1%），
  动态 format! 串 229→245 按实登记（H&R 三档/加价/赠礼等新功能带入）
- cargo fmt 归一（49 处→0）、路由清单刷新、line/layer 存量按实登记——
  六支守门本地全 rc=0
- **crypto-bigint（RUSTSEC-2026-0387）进 `.cargo/audit.toml` 豁免清单**：修复需
  p256 0.13→0.14（semver-breaking，牵动 passkey 登录 + WebPush crypto），属迁移级
  变更不塞补丁版；暴露面评估与复查条件已写进豁免注释，p256 升级批一并移除
- tokio unsound 警告（RUSTSEC-2026-0386）与 wasmtime medium 条目维持观察（无承重面）

### 发布前置已验

`cargo check --workspace --all-targets` rc=0；`cargo fmt --all --check` rc=0；
`ui_design_guard` / `validation_i18n_guard` 本地 rc=0；Cargo.lock 仅 3 成员版本 +
2 个 webpki 升级，无其他漂移。

## [0.5.0] - 2026-10-26

524 个提交（feat 14 / fix 359 / test 86 / docs 15 / chore 42）：自动审种全批落地、
作品域与论坛引用种子、可见性与资金守恒两族深测收官。**含迁移 0393–0421（29 个），
升级自动执行**（api 启动时跑）。上一版 v0.4.0（10-18）未在此记档，本段起点即 v0.4.0 之后。

### 新增

- **自动审种全批**：规则内核 + 影子引擎（只判不改）+ 裁决同尺 + 管理面 + 邮件 outbox，
  通知四要素与风暴闸
- **作品域**：`/works` 读口与 `work_meta` 缓存；作品门面 + 种子行 + 单行相关推荐
- **论坛**：帖子/回帖引用种子卡片（`!torrent(id)`）；系统播报默认迁出 shoutbox，
  独立 `site_activity` 动态流
- **商城**：赠送魔力真正可赠（接收人参数 + 效果记在收礼方）
- **推送**：三档逐类开关，接上此前「只存不拨」的档位
- **域名库**：面板「从文件导入」，大清单不再受 JSON 文本框长度限制
- web 路由骨架全覆盖：补齐 32 个 `loading.tsx`

### 修复

- **可见性一族**：相关种/同组口不再对不可见种放行、感谢口拒坏载荷与隐种、字幕上传补
  准入门（P-643~P-645）；收藏与详情同口径 + 角标等于点进去看到的条数（P-439）；
  RSS/Torznab 不再向外部客户端广告无存档种（P-433，两出口共用 `HAS_ARCHIVE_CLAUSE`）
- **资金守恒一族**：批量收种链补 CSRF（浏览器整条 403 的洞）、商店两段写与落空退款
  改业务口径（P-434）、抽奖奖池参与不足额时不再静默蒸发、写口幂等键三种错法收口
- **口径分叉**：IMDb 检索读幻键 + 漏 `imdb_id` 列（P-436）、邮箱大小写两侧不同尺导致
  混合大小写邮箱永久收不到重置信（P-437）、等级写口整对象 PUT 省略字段即静默反做
- **tracker**：含空格字节的 `info_hash` announce 恒 unregistered（裸 `+` 未
  percent-decode）

### 治理

- 常驻深测闸门 265 支 `scripts/pt_audit_*.py`；本批新增 TV（可见性 oracle）/
  TW（感谢金额）/ TX（受限版块读口 **17 条**，含 `/forums/side` 侧栏双榜与
  数据层 A/B 负控）。条数一律按运行时 `[PASS]` 行数计——闸门里的 `ok()` 大多
  写在循环内，静态数不出来。升级后 13 支常驻闸门在现网复跑：
  **235 条断言全绿、0 红、残料 0**（`forums=9 / topics=47 / posts=54` 前后逐字一致）。
- 新增漏交文件守门 `scripts/repo_hygiene_guard.mjs`（mod 可解析 / 迁移无断档 /
  `include_*!` 字面路径 / tsconfig references 四口径）

### 已知问题（不影响运行，影响 CI）

推送后回读实测，`build-test` 的两个作业都**在守门之前就更早停止**：rust 作业停在
`Fmt`（`cargo fmt --all --check` 现存 49 处 diff，本批未碰其中任一文件），web 作业停在
`Line limit guard`（55 条超宽/超限）。⇒ 本地量出的 `layer_guard` 57 条与
`route_manifest` 5 条差异，这两步**在 CI 里根本没被执行到**。

`security-audit` 同时报红：6 条 RUSTSEC 告警，其中一条是 **wasmtime 9.9 critical**
（RUSTSEC-2026-0379：Cranelift 后端在 aarch64 上处理大 `br_table` 可跳到错误目标；
修复 `>=49.0.4`）。本站 `adapter_seed.rs:13` 直接内置 douban wasm 适配器、
`adapter_runtime.rs:106` 起 wasmtime 引擎，而发布 CI 又构建 arm64 镜像
（`publish-images.yml` 双平台矩阵）⇒ 这条告警落在承重面上，不是纸面风险。
当前 `Cargo.lock` 为 wasmtime 49.0.3，只差一个补丁版本；**本版未随发版改依赖**，
建议单独一笔 `cargo update -p wasmtime --precise 49.0.4` 后复跑 cargo check + 闸门。
其余五条：`crypto-bigint`（定时无变性，需 `>=0.7.6`）、`rustls-webpki`（可接受
已被不信任的中间证书）、`webpki-roots` 1.0.9（内置根信任 emSign 中间证书，需 `>=1.0.10`）、
`tokio` 1.53.1（`AsyncFd::new` 违反 I/O safety，unsound 警告）、
wasmtime 另一条 medium（component model stream 降级 panic）。

发布前置两条已验：`cargo check --workspace --all-targets` rc=0；`_sqlx_migrations`
415 行与 `apps/api/migrations` 415 个文件双向求差为空。

## [0.3.2] - 2026-10-04

10 个提交：部署可观测、NP 口径对齐、邮箱后缀策略。**含迁移 0276–0282（7 个），升级自动执行。**

### 新增

- 后台「检查更新」：运维卡一键比对 GitHub 最新 Release（离线不影响使用）
- 匿名使用统计（opt-in 默认关）：站长开启后每日上报匿名版本与规模计数
- 页脚「Powered by FluxTorrent」链到 `/about` 版本页（程序版本/开源仓库/建站文档）
- 注册/邀请邮箱后缀策略（0282）：不限制/白名单/黑名单三模式；受限后缀发邀请时按钮实时禁用+提示
- `/api/v1/health` 附版本号，报障对齐口径
- CI 可选同步镜像到 Docker Hub（配 `DOCKERHUB_*` 密钥后生效，公开拉取计数）

### 改进

- **默认等级体系对齐 NexusPHP 官方**（0277）：Peasant→Nexus Master 十级 + NP 门槛梯度（50G/4周→3TB/100周）；已运营站可后台改回
- **经济默认值对齐 NP**（0278）；**商店实跑价目定稿**（0279–0281）：NP 相对结构 + 本站 ×10 水位维持饥饿感；邀请/自定义头衔高定价
- 猜大小三区 tie→triple（豹子）口径；九宫格返本档不占灯格

### 修复

- 等级要求页「页面出错了」：`/classes` 双路由冲突，数组形态抢占了对象形态接口
- compose 不再默认挂宿主迁移目录（v0.3.1 升级实测踩坑：旧目录遮住镜像内新迁移）

## [未发布] - 2026-10-04

### 新增

- 一键部署脚本：端口冲突自动避让；向导期间自动开放 3000、装完自动收回
- 反向代理一键补全脚本（宝塔/系统 Nginx 通用）
- 安装向导：Tracker 地址智能建议与收尾指引
- 站内帮助中心 `/help`；对外文档站 [wiki.ptang.top/ft](https://wiki.ptang.top/ft/)

### 改进

- 宝塔部署手册重排：全程地图、每步完成标志、向导四屏对照

## [0.3.0] - 2026-10-03

151 个提交：娱乐屋全生态、抽卡收藏、多机部署、UDP tracker、四语化。**含迁移 0227–0272（46 个），升级自动执行。**

### 升级注意

- `JWT_ALG=rs256` 须挂载密钥（hs256 默认用户零感知）
- 对外列表（兼容层/Torznab/RSS）默认含零做种新种
- `.env` 的 `CORS_ORIGINS` 生产必须改为自己的域名
- 0230 起流水归档可配；论坛帖永不归档

### 新增

- 娱乐屋九款玩法（钓鱼/猜大小/九宫格/刮刮乐/大转盘/扭蛋/农场/牧场/宠物）+ 经济安全三闸 + 运营后台面板
- 抽卡与收藏册：十连真实单抽、碎片分解兑换、个人收藏页
- 多机部署：计费流消费者组、worker 分片、tracker 挂 LB（三机配方已实证）
- UDP tracker 首次真可用（修复 BEP-15 魔数，此前静默丢弃全部标准客户端）
- 四语化（zh-CN/en/ja 段级回落）；passkey/WebAuthn 第二通道；可插拔验证码
- 开放 API 深化 + `openapi.json`（4→27 路径）+ 第三方工具维护者对接页
- 深度运维：读库分流、流水月分区归档、余额基线表、监控告警、升级演练脚本

### 修复

- PT 硬度深测四轮修复：tracker 种子白名单、`sum()` numeric 归零、H&R 三口径统一、RSS 付费种过滤等
- UI 深色模式完全失效等四 P0；品牌资产全套重制
- 生态兼容复测：RSS 直链、Torznab caps、Prowlarr/Jackett 添加索引器修复

## [0.2.0] - 2026-09-27

竞品对比行动批（C 批）。**含迁移 0226，升级自动执行。**

### 新增

- 文档中心 `docs/` 四册 22 篇（站长/用户/自定义/运维）；README 全量重写
- 仓库卫生：根目录 520+ 开发残留清出（`_attic/` 本地化，不入库）
- 版本号全仓统一 0.2.0，首个语义化 tag `v0.2.0`
