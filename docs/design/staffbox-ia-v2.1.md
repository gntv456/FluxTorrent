# 管理组信箱 IA v2.1：三项拍板、六项修正与验收口径

- 拍板日期：2026-12-22（v2 开工前修订；与 v2 冲突处以本文为准）
- 复核基线：`master`（2026-12-27，含 0582 落地与 0583 清理迁移）
- 范围：只收敛口径与不变量；0577 已在 `cfb219e8` 入库，`alert_state` 随后按
  另取号在 0582 落地（见第五节），旧告警列与索引的清理在 0583（见第六节）；
  不改 0577 账本。

> 落地说明：v2.1 之后，v2.2/v2.3 与信箱重设计继续演进（`24019ab2` → `cfb219e8`
> → `8a0fb712` → `e485895f`）。下文同时记录 v2.1 的硬约束与当前承载位置；
> 后续重构不得破坏这些不变量。

## 一、三项拍板

| # | 拍板结论 | 红线 |
|---|---|---|
| 1 | **允许 0577 迁移**，只限 `alert_category` 列 + 回填 + 函数/触发器/索引；`alert_state` 不进 0577，留待以后另取迁移号（已在 0582 落地，见第五节） | 分类写入必须同源（DB 触发器统一派生），不能只靠回填一次 |
| 2 | **接受**「staff 数字只显示 `staffbox`，告警给红点」 | 不再把告警合并进 staffbox 数字；一个数字只表达一件事 |
| 3 | **确认** `pm` 本轮只统一命名和深链，不重构布局 | 不改 PM 列表/会话结构 |

## 二、六项必须修正

### 1. `staff.ticket` 与 `staff.staffbox` 重叠 → 删除 `staff.ticket`

- 原问题：`staff.staffbox = (answered = 0)`，而 `answered = 0` 等价于
  `ticket_status < 2`，`ticket_status IN (0, 1)` 是它的子集，两个角标实际重合。
- v2.1 口径：**删掉 `staff.ticket`**，不保留同义重复字段。`/me/badges.staff`
  只留员工队列计数 `reports` / `cheaters` / `staffbox` / `alerts`。
  - `staff.staffbox`：`answered = 0 AND permission IS NULL`（真用户来信未答复）。
  - `staff.alerts`：`answered = 0 AND permission IS NOT NULL`（待处理系统告警）。
  - 顶层 `tickets` 仍是「当前用户自己的工单待确认」数，属于会员视角，不是
    `staff.ticket`，不计入员工队列。
- 承载：`apps/api/src/auth_http/me_badges.rs`；
  `apps/web/components/mail/mail-sidebar.tsx` 的 `navCount` 分别读 `staffbox` 与 `alerts`。

### 2. `?alerts=1` 缺省必须只查未答复告警（`answered = 0`）

- 参数矩阵（`GET /api/v1/staffmessages`，`alerts=1` 面）：

  | 请求 | 口径 |
  |---|---|
  | `?alerts=1` | `permission IS NOT NULL AND answered = 0`，只查待处理告警 |
  | `?alerts=1&answered=0` | 同上 |
  | `?alerts=1&answered=1` | `permission IS NOT NULL AND answered = 1`，已归档 |
  | `?alerts=1&answered=all` | `permission IS NOT NULL`，全部（含归档） |
  | 非法 `answered` | 告警面回退缺省 `0`，不返回 400、不退化成全部 |

- 恒等式：`staff.alerts == total(?alerts=1) == total(?alerts=1&answered=0)`
  `== Σ facets(cat)`（`X-Total-Count` / `X-Facets` 与 rows 同 WHERE）。
- 归档告警只能由 `answered=1` 或 `answered=all` 取到；缺省不得漏出归档行。
- 承载：`apps/api/src/community_http/staffbox.rs`（缺省回填 `0` 的分支）、
  `apps/api/src/repo/staff_ticket_list.rs`（`answered` 进 WHERE 与 total）。

### 3. 视图/筛选参数：禁止一个 `status` 同时表示 desk 子页签与 ticket 状态

- v2.1 原始口径（desk 与 ticket 两视图并存时）：
  - `?view=desk&answered=0|1`：咨询工作台未答复/已答复；
  - `?view=ticket&status=0..3`：工单四态；
  - `?view=alerts&answered=0|1|all&cat=…`；
  - `?view=pm`；
  - 非法值各自回退本视图缺省；`answered` 与 `status` 不跨视图复用。
- 落地收敛（v2.3，`8a0fb712`）：工单页签并入「用户来信」，前端只剩
  `desk | alerts | pm` 三视图，原来的两套语义不再并存：
  - 用户来信子筛选：缺省 `open`（`ticket_status IN (0,1)`，请求 `open=1`），
    待确认 `status=2`，已关闭 `status=3`；`open` 优先于 `status`；
  - 告警面忽略 `status`/`open`，只认 `answered` / `cat`；
  - 旧深链 `?view=ticket&status=0..3` 由 `mapTicketStatus` 映射到新的用户来信
    子筛选（0/1→`open`，2→`2`，3→`3`），不把 0/1 再塞回 `status`；
  - `status` 在用户来信面只表达工单状态（`ticket_status` 单值）；告警面数字
    与筛选只走 `answered`。若日后恢复独立 ticket 视图，必须按 v2.1 原始口径
    拆 `view`，不得复用单一 `status`。
- 承载：`apps/web/lib/staffbox-view.ts`、`apps/api/src/community_http/staffbox.rs`、
  `apps/api/src/repo/staff_ticket_list.rs`。

### 4. 告警行绝不能被工单写口改状态

- 告警行（`permission IS NOT NULL`）不进工单状态机；所有工单写口必须带
  `permission IS NULL` 守卫，或统一走带守卫的 helper。
- 告警归档是独立写口，只碰 `permission IS NOT NULL`，且只把 `answered`
  从 0 置 1（不动 `ticket_status`、不删记录）。
- 覆盖清单（全部在 `apps/api/src/repo/staff_ticket.rs`）：

  | 写口 | 调用场景 | 守卫 |
  |---|---|---|
  | `advance` | 单条答复、工单状态推进、关闭单重开 | `permission IS NULL` |
  | `advance_many` | 批量标记已答复 | `permission IS NULL` |
  | `confirm_close` | 用户确认关闭（2→3） | `permission IS NULL` 且本人 |
  | `reopen_on_note` | 用户追问回退（2→1） | `permission IS NULL` 且本人 |
  | `lock_answer_target` / `lock_status` | 答复/推进前 `FOR UPDATE` 预检 | `permission IS NULL` |
  | `set_fields` | 只改优先级/指派 | `permission IS NULL` |
  | `archive_alerts_many` | 告警批量归档 | `permission IS NOT NULL` |

- `apps/api/src/community_http/staff_answer.rs`、`ticket.rs`、`my_tickets.rs`、
  `ticket_note.rs` 的 handler 均只调上表 helper，不再各自写 SQL。

### 5. 「`SET answered` 只出现在 helper」的范围与门禁

- 门禁：`scripts/staffmsg_write_guard.mjs`（已挂 `scripts/ci_local.sh` 与 CI）。
  - 扫描 `apps/api/src/**/*.rs`、`apps/worker/src/**/*.rs`、`apps/tracker/src/**/*.rs`；
    排除 `/migrations/` 与测试（`tests/`、`tests.rs`、`*_test.rs`、`#[cfg(test)]` 块）。
  - 白名单写死仅 `apps/api/src/repo/staff_ticket.rs`。
  - 拦 `SET answered = …` 与 `SET ticket_status = …`（含跨行、多列、无 WHERE 的 UPDATE）；
    `answered_by` / `answered_at` / `answer`、WHERE/ORDER BY 里的比较不算赋值。
- helper 覆盖：单条答复（`advance` + `lock_answer_target`）、批量标记
  （`advance_many`）、状态推进（`advance`）、用户确认关闭（`confirm_close`）、
  用户追问回退（`reopen_on_note`）、告警归档（`archive_alerts_many`）。
- 规则声明在 `apps/api/src/community_http/staff_write.rs`（零 SQL），SQL 全在
  `apps/api/src/repo/staff_ticket.rs`。

### 6. 0577 分类写入必须同源：DB 触发器唯一派生

- 0577（`apps/api/migrations/0577_staffmessages_alert_category.sql`）只含：
  `alert_category text NOT NULL DEFAULT 'other'` 列、`flux_alert_category`
  规则函数、回填、`BEFORE INSERT OR UPDATE OF permission, subject, alert_category`
  触发器、部分索引 `(permission, alert_category, answered, id DESC) WHERE permission IS NOT NULL`。
  不含 `alert_state`。
- 单一来源：触发器无条件用 `flux_alert_category(NEW.permission, NEW.subject)`
  覆盖 `NEW.alert_category`。任何应用层显式写该列也会被纠正；`permission` /
  `subject` 变化自动重算；新 subject 未登记落 `other` 桶并在 facets 中显形。
- 告警写入点（worker `staff_alert.rs`、api `review_auto.rs` / `cheat_appeals.rs` /
  `leak_bot.rs` 等）都只 INSERT 原列，不写 `alert_category`；`consult` 仅给
  `permission IS NULL` 的用户来信占位，列表筛选只认告警面的 6 个类。
- 验证：`_scratch/ia_v2_db_assert.py` B4/B5（函数回填一致、INSERT 自动分类、
  改 subject/permission 重算、显式写被覆盖）。

## 三、验收证据的三点补充

1. **固定时间窗用 UTC 边界**，不依赖 DB session timezone。以 +08 的
   2026-12-21 当日为例：
   `created_at >= '2026-12-20T16:00:00Z'::timestamptz AND created_at < '2026-12-21T16:00:00Z'::timestamptz`。
2. **`Σ cats` 必须有 `other` 兜底桶**：`alert_category NOT NULL` + 触发器
   `ELSE 'other'`，facets 按真实值分组，`Σfacets == total(alerts=1)`；
   `other` 有行时必出现在 chips 末尾。
3. **分页对拍固定排序键**（SQL 的 ORDER BY 与对拍脚本必须同口径，拼页不得重复/漏行）：
   - 告警面：`answered` 已在 WHERE 固定，实际按 `id DESC` 全序（`X-Total-Count` 同 WHERE）；
   - 用户来信面：`answered ASC, COALESCE(last_note_at, created_at) DESC, id DESC`
     （0578 追问把老单按最后活动时间顶回队列，`id DESC` 是最终唯一 tie-break）；
   - `/stafftickets`：`ticket_status ASC, priority DESC, id DESC`。
   - 早期「固定 `answered, id DESC`」被 0578 追问活动时间排序替代；稳定性由
     `id DESC` 最终 tie-break 保证，验收脚本按当前 ORDER BY 对拍。

## 四、承载与复核入口

- 迁移：`apps/api/migrations/0577_staffmessages_alert_category.sql`、
  `apps/api/migrations/0582_staffmessages_alert_state.sql`、
  `apps/api/migrations/0583_staffmessages_alert_legacy_cleanup.sql`（均冻结，勿改）。
- API：`community_http/staffbox.rs`、`community_http/staff_answer.rs`、`community_http/ticket.rs`、
  `community_http/staff_write.rs`、`repo/staff_ticket.rs`、`repo/staff_ticket_list.rs`、
  `auth_http/me_badges.rs`。
- Web：`lib/staffbox-view.ts`、`components/staff-box*.tsx`（旧 `/staffbox` 现转发 `/mail`；
  `components/mail/*` 承接三视图）。
- 门禁/测试：`node scripts/staffmsg_write_guard.mjs`（含 `--selftest`）、
  `node scripts/migrations_frozen_guard.mjs`、`cargo test -p flux-api staff_ticket::tests`、
  `pnpm --filter @fluxtorrent/web exec vitest run tests/staffbox-*.test.* tests/staffbox-view-state.test.ts`。

## 五、后续落地：0582 `alert_state` 拆分（2026-12-27）

0578 已是 `staffmessage_notes`，`alert_state` 按「另取迁移号」落在
`apps/api/migrations/0582_staffmessages_alert_state.sql`（只新增、不改历史迁移）：

- **列**：`alert_state smallint NOT NULL DEFAULT 0 CHECK (alert_state IN (0, 1))`；
  `0=待处理`，`1=已归档`。
- **回填**：`permission IS NOT NULL AND answered = 1` 的告警置
  `alert_state = 1`；其余默认 0。**不重写**告警行旧 `answered` /
  `ticket_status`（线上已有 `answered=1` 且 `ticket_status=3` 的历史告警行，
  旧列仅作历史遗留，新旧逻辑都不再把它们当告警状态；0583 稳定后清零并加约束）。
- **索引**：`idx_staffmessages_alert_state ON staffmessages
  (alert_state, alert_category, id DESC) WHERE permission IS NOT NULL`；
  0577 的旧部分索引在 0582 阶段保留但不再服务新告警查询，0583 退役。
- **写口**：`repo/staff_ticket.rs::archive_alerts_many` 只做
  `alert_state 0 → 1`（`permission IS NOT NULL`），不碰 `answered` /
  `ticket_status`；`staffmsg_write_guard` 同拦 `SET alert_state = …`，白名单
  仍只有 `repo/staff_ticket.rs`。告警行仍不进工单状态机。
- **读口**：`StaffMessageRow` 带 `alert_state`；告警面 WHERE / total / facets /
  `pending_alerts` 全部按 `alert_state`。`GET /staffmessages?alerts=1` 缺省
  `alert_state=0`；规范参数 `state=0|1|all`，`answered=0|1|all` 保留为兼容
  别名（`state` 优先）；非法值回退 0，不退化成全部。用户来信面 `answered` /
  `status` 语义不变。
- **Web**：`StaffRow.alert_state?`；`isAlertPending` 对告警读
  `alert_state`（旧后端无该列时回退 `answered`）；用户来信仍只看 `answered`。
  告警列表不再复用 `ticket_status` 画工单徽标 / 追问等待态。
- **契约测试**：`migration_0582_splits_alert_state`、更新后的
  `every_ticket_write_port_guards_user_mail_only` / `alerts_default_to_unanswered`；
  `mail-logic` 增系统告警 `alert_state` 口径用例（防旧 `answered=1` 与
  `ticket_status=3` 串味）。

## 六、清理迁移 0583（0582 全量升级稳定后）

`apps/api/migrations/0583_staffmessages_alert_legacy_cleanup.sql`：

- **退役旧索引**：`DROP INDEX IF EXISTS idx_staffmessages_alert_category`
  （0577 的 `(permission, alert_category, answered, id DESC)` 部分索引已被
  0582 的 `idx_staffmessages_alert_state` 替代）。
- **清零遗留值**：告警行（`permission IS NOT NULL`）的 `answered` /
  `ticket_status` 统一置 0；旧列从此只属于用户来信（`permission IS NULL`）。
- **双域 CHECK**：`staffmessages_state_split_check`：
  - 用户来信：`alert_state = 0`；
  - 系统告警：`answered = 0 AND ticket_status = 0`。
  旧二进制若再对告警写 `answered` / `ticket_status` 会违反约束；因此
  **上线顺序必须是 0582 代码全量稳定 → 再应用 0583**。0583 后不回滚到
  0582 之前的二进制（告警状态只以 `alert_state` 为准）。
- 不删除 `answered` / `ticket_status` 列，也不动 `idx_staffmessages_answered`
  / `idx_staffmsg_ticket`（用户来信还在用）。
- 契约测试：`migration_0583_retires_legacy_alert_state_columns`。
