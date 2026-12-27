#!/usr/bin/env bash
# 本地等价闸门：CI 黑掉时（private 仓库分钟数耗尽、runner 配额、网络）也能一条命令
# 跑完 build-test + e2e-smoke 的核心门。2026-09-25 四审复验期间 master CI 已连续
# 数日 4~5 秒判失败、无日志，而所谓「e2e 全绿」其实只在本地成立——这个脚本就是
# 把那份「本地成立」变成可交接、可复跑的闸门。
#
#   bash scripts/ci_local.sh                # 编译/测试/类型/门禁脚本
#   bash scripts/ci_local.sh --with-install # 追加空库装站链（会清库！仅测试实例）
#   bash scripts/ci_local.sh --with-pt      # 追加 PT 经济/安全不变式（需栈在跑）
set -euo pipefail
cd "$(dirname "$0")/.."

step() { printf '\n=== %s ===\n' "$*"; }

step "cargo fmt --check"
cargo fmt --all --check

step "cargo check --workspace --all-targets"
cargo check --workspace --all-targets

step "cargo test --workspace"
cargo test --workspace

step "web: tsc --noEmit"
(cd apps/web && npx tsc --noEmit)

step "仓库门禁脚本（行数/宽度、i18n 基线、模块键/首页板块/术语规则单源、类型契约、迁移校验和、迁移冻结）"
node scripts/line_limit_guard.mjs
node scripts/i18n_guard.mjs
node scripts/zh_cn_variant_guard.mjs
node scripts/feature_visibility_guard.mjs
node scripts/home_sections_guard.mjs
node scripts/module_keys_guard.mjs
node scripts/prop_wiring_guard.mjs
node scripts/fake_switch_guard.mjs
node scripts/user_pref_guard.mjs
node scripts/job_catalog_guard.mjs
node scripts/long_tick_first_run_guard.mjs
node scripts/gacha_math_guard.mjs
node scripts/gacha_pack_guard.mjs
node scripts/terms_guard.mjs
node scripts/check_type_drift.mjs
node scripts/openapi_cov_guard.mjs
node scripts/audit_action_guard.mjs
node scripts/migrations_frozen_guard.mjs
python3 scripts/validation_i18n_guard.py
python3 scripts/audit_migration_checksums.py
python3 scripts/psql_stdin_guard.py

# 2026-11-19 荆棘门禁审计补齐：以下 14 项此前只在 CI 跑（预清偿漏跑导致
# dev.23 八轮红的根因之一）。本地闸门至此与 CI web job 完全镜像。
step "CI 镜像批（UI/UX 四棘轮 + 分层/路由/卫生/回归边界/错误注册/设计系统）"
node scripts/check_tap_target.mjs
node scripts/check_tiny_text.mjs
node scripts/check_light_contrast.mjs
node scripts/check_dark_contrast.mjs
# 壁纸壳垫门禁（2026-12-22）：壳垫强度是写在元素上的 calc()，上面两道静态配对门禁看不到
# 壁纸场景。守「净底 ≥ 安全线的配对在极端壁纸下仍达标」+ 余量债只减不增。
# 令牌表 scripts/theme_tokens.json 带源指纹：改了主题 CSS 必须重导，否则这里红。
node scripts/check_wallpaper_contrast.mjs
node scripts/design_guard.mjs
node scripts/design_cov_guard.mjs
node scripts/ui_design_guard.mjs
node scripts/layer_guard.mjs
# 归位残留：审计脚本/前端工具按路径读旧目录会读空，cargo 查不出来。
# 映射表 scripts/stale_path_map.json 随归位批次更新（git log --diff-filter=R）。
python3 scripts/stale_path_guard.py
node scripts/route_manifest.mjs --check
node scripts/repo_hygiene_guard.mjs
node scripts/rsc_boundary_guard.mjs
node scripts/error_registry.mjs --check
node scripts/view_layout_guard.mjs
python3 scripts/sql_comment_guard.py apps
python3 scripts/sql_continuation_guard.py apps
# staffmessages 工单状态写口门禁（IA v2.1/v2.2，2026-12-22）：answered/ticket_status
# 只许 repo/staff_ticket.rs helper 写（规则声明在 community_http/staff_write.rs）；
# 系统告警行不进工单状态机。
node scripts/staffmsg_write_guard.mjs
# 五问评审门禁（R1~R12）。2026-12-09 补：它是 CI web job 里唯一没被本脚本
# 镜像的一步——第四轮发版 push 后 CI 才报 R4（裸 toast.error 只减不增），
# 本地 31 项全绿却漏了它。脚本按自身位置定位仓库根，直接从根跑即可。
node scripts/ui_review_guard.mjs

if [ "${1:-}" = "--with-install" ]; then
  step "空库装站闸门（会 down -v 清掉本地数据卷）"
  (cd docker && docker compose down -v >/dev/null && docker compose up -d >/dev/null)
  python scripts/install_e2e.py
fi

if [ "${1:-}" = "--with-pt" ]; then
  # 需要栈已在跑（api/worker/tracker/postgres/redis），不清库；探针自清
  step "PT 经济与安全不变式（0285：announce 回放/补量持久/passkey/审计/举报去重）"
  python scripts/e2e_pt_economy_invariants.py
  step "对外接口面与经济玩法不变式（0285 二批：缓存越权/RSS 匿名/禁言/令牌撤销/商店重放）"
  python scripts/e2e_surface_economy_invariants.py
  step "H&R 可信度与运维不变式（0286：手动冻结不被自动放开 / enable_hr 真生效 / 促销落账）"
  python scripts/e2e_hr_ops_invariants.py
  step "发种/审种动线不变式（0288：审核通知/队列分页/被拒自助/校验时序/结构校验/可见性闸门/批量裁决/最低标准）"
  python scripts/pt_audit_d_review_flow.py
  step "道具发放面不变式（0291：单发/券/勋章/批量幂等/回收/台账，含「购买不可退」口径）"
  python scripts/pt_audit_e_grant.py
  step "法币套餐发放面不变式（0341：文案与消费点对得上/发放量随标题数字/数量非法扣款前拒单）"
  python scripts/pt_audit_donate_plans.py
  step "announce 协议面不变式（.torrent 分 tier / stopped 不被限流吞 / 计费事件不静默丢 / 双栈端点）"
  python scripts/pt_audit_tracker_events.py
  step "权益与到期不变式（0295：待遇读时判定/券拦截与过期/任务手触真实性/写来源闸三态）"
  python scripts/pt_audit_f_entitlement.py
  step "考核处置菜单不变式（0397：未知权限位不炸结算/流量扣减走流水不被对账抹平/实扣文案/站内信告知）"
  python scripts/pt_audit_exam_penalty.py
fi

printf '\n本地闸门通过。\n'
