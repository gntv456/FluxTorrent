#!/usr/bin/env bash
#
# update.sh —— 一条命令升级 FluxTorrent（服务器侧）
#
# 做四件事：拉预构建镜像 → 核对迁移方向 → 切服务 → 健康检查，失败自动回滚。
# 全程不重建镜像（那是 15~25 分钟），正常情况下 1~3 分钟即可完成。
#
# 用法：
#   bash scripts/update.sh              # 升级到 GitHub 最新 Release
#   bash scripts/update.sh --check      # 只看不动：当前版本 / 最新版本 / 迁移方向
#   bash scripts/update.sh --tag v0.5.3 # 指定版本（填当前线上版本即空跑）
#   bash scripts/update.sh --yes        # 免确认（定时任务 / 非交互）
#   bash scripts/update.sh --skip-backup  # 跳过切换前备份（本次有新迁移时才需要）
#
# 环境变量（一般不用动）：
#   FLUX_REPO       默认 gntv456/FluxTorrent，从 GitHub 查最新 Release 用
#   FLUX_SERVICES   默认 "api worker tracker web worker-announce worker-announce2"
#   FLUX_PUBLIC_URL 健康检查的站点地址，默认按 .env 的 FLUX_WEB_PORT 拼
#                   127.0.0.1（没改端口就是 :3000）
#   FLUX_API_HEALTH 健康检查的 api 地址，默认按 .env 的 FLUX_API_PORT 拼
#                   127.0.0.1（没改端口就是 :8080/api/v1/health）
#
# 为什么有「迁移守卫」：api 启动就跑迁移，库里已应用到第 N 号而镜像里只到
# M<N 时，sqlx 直接拒绝启动（"migration N was previously applied but is
# missing"），表现为崩溃循环 + 全站接口 500。守卫在切换**之前**把方向判出来，
# 并把「怎么修」写在报错里，避免把线上弄进那个状态。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE="$ROOT/docker/docker-compose.yml"
ENVFILE="$ROOT/docker/.env"
STATE="$ROOT/docker/.flux-version"
# 2026-12-05 复查修正：announce 副本此前不在默认清单——up -d 只重建
# 这里列出的服务，worker-announce{,2} 会继续跑旧镜像。多数场景无害
# （同消费组旧代码），但 0546 这类「写入口径随迁移变化」的批次会当场
# 炸：新表 ON CONFLICT 列集变了，旧副本每条 announce 写入报错。
# announce 在 announce-scale profile 下，未启用时 compose 自动跳过，
# 列进去对单副本站点零影响。
SERVICES="${FLUX_SERVICES:-api worker tracker web worker-announce worker-announce2}"
REPO="${FLUX_REPO:-gntv456/FluxTorrent}"
# 站点前缀（2026-12-07 多站防混批）：容器名是 flux-<服务>，第二套站经
# FLUX_*_CONTAINER 改成 flux-api-b 这类时，把 FLUX_SITE_PREFIX 设成 "flux-b"
# （容器= ${PREFIX}-<服务>），升级/回滚/收尾校验才能摸对容器——硬编码
# flux-$s 在第二套站上会去查不存在的容器，健康校验恒空、 stale 检测失效。
SITE_PREFIX="${FLUX_SITE_PREFIX:-flux}"
cname() { printf '%s-%s' "$SITE_PREFIX" "$1"; }
PUBLIC_URL="${FLUX_PUBLIC_URL:-http://127.0.0.1:3000}"

# 健康检查的端口跟着 compose 走：api/web 的宿主端口是 ${FLUX_API_PORT:-8080}
# /${FLUX_WEB_PORT:-3000}，站长改过端口还硬编码 8080，健康检查必然失败，
# 脚本会把一次好端端的升级「回滚」掉——假失败比没检查更糟。
envget() { sed -n "s/^$1=//p" "$ENVFILE" 2>/dev/null | head -1 | tr -d '\r'; }
API_PORT="${FLUX_API_PORT:-$(envget FLUX_API_PORT)}"
API_HEALTH="${FLUX_API_HEALTH:-http://127.0.0.1:${API_PORT:-8080}/api/v1/health}"
WEB_PORT="${FLUX_WEB_PORT:-$(envget FLUX_WEB_PORT)}"
if [[ -z "${FLUX_PUBLIC_URL:-}" && -n "$WEB_PORT" && "$WEB_PORT" != "3000" ]]; then
  PUBLIC_URL="http://127.0.0.1:$WEB_PORT"
fi

TAG=""
CHECK=0
YES=0
WITH_ROLLBACK=1
SKIP_BACKUP=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --check) CHECK=1 ;;
    --yes|-y) YES=1 ;;
    --tag) TAG="${2:-}"; shift ;;
    --no-rollback) WITH_ROLLBACK=0 ;;
    --skip-backup) SKIP_BACKUP=1 ;;
    -h|--help) sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "未知参数: $1（--help 看用法）" >&2; exit 2 ;;
  esac
  shift
done

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
ok()  { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn(){ printf '  \033[33m!\033[0m %s\n' "$*"; }
die() { printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

[[ -f "$COMPOSE" ]] || die "找不到 $COMPOSE（脚本要在仓库的 scripts/ 下）"
[[ -f "$ENVFILE" ]] || die "找不到 $ENVFILE（先按 docker/.env.example 配一份）"
docker compose version >/dev/null 2>&1 || die "没有 docker compose v2"

dc() { docker compose -f "$COMPOSE" --env-file "$ENVFILE" "$@"; }
# 把 compose 的三个版本键一起指到 $1 再执行 compose。
# ⚠️ 三个键必须同动（2026-12-05 dev.5 升级实测）：compose 里 tracker 用
# ${FLUX_TRACKER_VERSION}、web 用 ${FLUX_WEB_VERSION}，只有这两个键没设时才
# 回落到 FLUX_VERSION。旧写法只注入 FLUX_VERSION，.env 里若显式写了这两个键
# （主站就是），tracker/web 被 recreate 却仍是旧镜像，脚本照样报「升级完成」。
# shell 环境变量优先于 --env-file，所以这里注入即可覆盖 .env 的值。
ver_env() { # $1=版本, 其余=compose 子命令
  local v="$1"; shift
  FLUX_VERSION="$v" FLUX_TRACKER_VERSION="$v" FLUX_WEB_VERSION="$v" \
    dc "$@"
}
# 把 .env 里的三个版本键钉到 $1（文件里没有的键追加在末尾）。
# 不写回的后果（2026-12-05 实测）：脚本只在切换那一刻临时注入，.env 仍是旧版，
# 之后任何只读 .env 的 `docker compose up -d`（看门狗/手工）都会把服务回退到
# 旧版——那次 api 被退回 dev.4 约 2 分钟。写前备份到 .env.bak-pre-<版本>。
pin_env() {
  local v="$1" f="$ENVFILE" tmp crlf=0
  [[ -f "$f" ]] || return 0
  cp -p "$f" "$f.bak-pre-$v" 2>/dev/null || true
  tmp="$(mktemp)"
  # 行尾与平台无关：先把文件规范成 LF 再处理，原文件是 CRLF 则写回前还原。
  # （Windows 的 awk 在文本模式下会静默剥掉 \r，Linux 的不会——不显式处理，
  #   同一份脚本在两处写出的行尾不同。）用 od 判定，不用 grep：Git Bash 下
  # grep -c $'\r' 的 $'\r' 不生效，会把每一行都数进去。
  if od -An -c "$f" | grep -q '\\r'; then crlf=1; fi
  # 已有的键原位改写（保注释、保其它行）；缺失的键补在末尾
  tr -d '\r' < "$f" | awk -v v="$v" '
    index($0, "FLUX_VERSION=") == 1        { print "FLUX_VERSION=" v;        s1=1; next }
    index($0, "FLUX_TRACKER_VERSION=") == 1 { print "FLUX_TRACKER_VERSION=" v; s2=1; next }
    index($0, "FLUX_WEB_VERSION=") == 1    { print "FLUX_WEB_VERSION=" v;    s3=1; next }
    { print }
    END {
      if (!s1) print "FLUX_VERSION=" v
      if (!s2) print "FLUX_TRACKER_VERSION=" v
      if (!s3) print "FLUX_WEB_VERSION=" v
    }' > "$tmp" || { rm -f "$tmp"; warn "写 $f 失败（awk）"; return 1; }
  # 只在结果完整时才覆盖：三个键各恰好一行
  if [[ "$(grep -cE '^FLUX_VERSION=' "$tmp")" -eq 1 &&
        "$(grep -cE '^FLUX_TRACKER_VERSION=' "$tmp")" -eq 1 &&
        "$(grep -cE '^FLUX_WEB_VERSION=' "$tmp")" -eq 1 ]]; then
    if [[ $crlf -eq 1 ]]; then
      sed 's/$/\r/' "$tmp" > "$f"
    else
      cat "$tmp" > "$f"
    fi
  else
    rm -f "$tmp"
    warn "写回结果不是三个键各一行，放弃改写 $f（原文件未动）"
    return 1
  fi
  rm -f "$tmp"
}

# 把 PG 数据卷里 postgresql.conf 的 max_connections 对齐到 compose 命令行的值。
#
# 为什么（2026-12-05 双站实测）：compose 用 `-c max_connections=150` 覆盖，而镜像
# 出厂的 postgresql.conf 该行仍是 100。每次 reload PG 重读文件得到 100、再叠加
# 命令行的 150，对 postmaster 级参数做变更检查就报
#   parameter "max_connections" cannot be changed without restarting the server
#   configuration file "..." contains errors; unaffected changes were applied
# 且 pending_restart=true。**运行值一直是 150、从未失效**——纯日志噪音，但会
# 让人误以为有配置没生效（排查时被它误导过两次）。用这份 compose 的任何部署
# 都有，数据卷重建后也会回来，所以放进升级脚本顺手做。
#
# ⚠ 这是锦上添花的自检，**绝不能成为升级失败的原因**：任何一步读不到就静默
# 跳过；失败只返回非零供调用方提示，调用方不 die。以 postgres 用户写（文件属主
# 是它）；只 reload 不重启——运行值本来就对，改文件只为消除噪音。
align_pg_maxconn() {
  local pg="${FLUX_PG_CONTAINER:-flux-postgres}" want have
  docker inspect "$pg" -f '{{.State.Running}}' 2>/dev/null | grep -qx true \
    || return 0
  # 从容器的命令行参数里取 -c max_connections=N。
  # ⚠ Cmd 是**参数数组**，每个元素一行：`-c` 和 `max_connections=150` 是两个
  #   独立元素，不是 YAML 折叠块里写的 `-c max_connections=150` 那种同一行。
  #   （2026-12-05 实测：按「同一行」解析得空值 → 函数永远走跳过分支却返回 0。
  #    桩测试全绿是因为桩也是按同一个错误假设写的。）
  # 兼容两种形态：独立元素（docker 实际存储）与同一行（极少数入口）。
  want="$(docker inspect "$pg" -f '{{range .Config.Cmd}}{{println .}}{{end}}' \
    2>/dev/null | awk '
      $0 == "-c" { nxt = 1; next }
      nxt && /^max_connections=[0-9]+$/ { sub(/^[^=]*=/, ""); print; exit }
      /^-c[[:space:]]+max_connections=[0-9]+$/ { sub(/^[^=]*=/, ""); print; exit }
      { nxt = 0 }' | head -n1)"
  [[ "$want" =~ ^[0-9]+$ && "$want" -gt 0 ]] || return 0
  # 当前生效行（非注释、行首）——同一个文件里只认第一条
  have="$(docker exec "$pg" sh -c \
    "grep -E '^max_connections[[:space:]]*=[[:space:]]*[0-9]+' \$PGDATA/postgresql.conf" \
    2>/dev/null | head -n1 | sed -E 's/^[^0-9]*([0-9]+).*$/\1/')"
  [[ "$have" =~ ^[0-9]+$ ]] || return 0
  [[ "$have" == "$want" ]] && return 0
  docker exec -u postgres "$pg" sh -c "
    f=\"\$PGDATA/postgresql.conf\" t=\"\$f.tmp-maxconn\"
    cp -p \"\$f\" \"\$f.bak-maxconn\" || exit 1
    # 只改**第一条**非注释 max_connections 行里的数字（行尾的制表符与注释
    # 原样保留），其余行逐字节不动。
    # ⚠ 不能用 GNU sed 的 \"0,/re/\" 首次匹配地址：PG 镜像里是 BusyBox sed，
    #   它不报错、退出码 0，却一个字都不改（2026-12-05 在容器内实测）。
    awk -v w=\"$want\" '
      !done && /^[[:space:]]*max_connections[[:space:]]*=[[:space:]]*[0-9]+/ {
        sub(/[0-9]+/, w); done=1
      }
      { print }
    ' \"\$f\" > \"\$t\" || { rm -f \"\$t\"; exit 1; }
    grep -qE \"^max_connections[[:space:]]*=[[:space:]]*$want([[:space:]]|\$)\" \"\$t\" \\
      || { rm -f \"\$t\"; exit 1; }
    cat \"\$t\" > \"\$f\"; rm -f \"\$t\"
  " || return 1
  docker exec "$pg" psql -U "${FLUX_PG_USER:-flux}" -d postgres -A -t -c \
    'SELECT pg_reload_conf();' >/dev/null 2>&1 || true
  return 0
}
api_ok() { curl -fsS --max-time 5 "$API_HEALTH" >/dev/null 2>&1; }
web_ok() { curl -fsS --max-time 5 "$PUBLIC_URL/login" >/dev/null 2>&1; }

# 切换前备份（2026-12-12 审计）：回滚只回镜像、**不回迁移**——新 api 启动时
# 跑过的迁移已经落库，含 DROP/改列的那类一旦切换后出事，旧镜像起不来、
# 数据也已不在。所以「本次会应用新迁移」时必须在切换**之前**有一份库。
# 没有新迁移的空跑（同版本重部署、只换 web）不需要等这一下。
#
# 判据用上面迁移守卫刚算出的 DB_MIG / IMG_MIG：IMG > DB 才备份。
# 备份脚本不在、或它自己失败 ⇒ 中止升级（宁可不升，不可裸升）。
# 想跳过：--skip-backup（已手工备过、或确认无破坏性迁移时用）。
pre_upgrade_backup() {
  local sh_script="$ROOT/scripts/backup.sh" d
  if [[ "$SKIP_BACKUP" -eq 1 ]]; then
    warn "已按 --skip-backup 跳过切换前备份"
    return 0
  fi
  [[ -x "$sh_script" || -f "$sh_script" ]] || die \
    "找不到 $sh_script —— 无法在切换前备份，已中止（确实不要备份用 --skip-backup）"
  say "切换前备份（本次将应用 $((IMG_MIG - DB_MIG)) 个新迁移）"
  # backup.sh 的 FLUX_BACKUP_DIR 缺省 ./backups 相对当前目录；统一落到仓库根，
  # 与手工执行、文档里的路径一致。
  d="$ROOT/backups"
  mkdir -p "$d"
  if ! (cd "$ROOT" && FLUX_BACKUP_DIR="$d" bash "$sh_script"); then
    die "切换前备份失败 —— 未切换任何服务。排查后再升级（磁盘满 / 容器名、
     角色名与 .env 不符是最常见原因），或确认无风险后 --skip-backup。"
  fi
  ok "备份完成：$d"
}

current_tag() {
  docker inspect "$1" -f '{{.Config.Image}}' 2>/dev/null \
    | awk -F: 'NF>1{print $NF}' || true
}

registry_path() { # $1=服务名 → 镜像全名
  local prefix name="$1"
  prefix="$(sed -n 's/^FLUX_IMAGE_PREFIX=//p' "$ENVFILE" | head -1)"
  prefix="${prefix:-ghcr.io/gntv456/fluxtorrent}"
  # announce 副本是 compose 服务名，不是镜像名：它们复用 worker 镜像
  # （compose `worker-announce` 的 image 就是 worker:${FLUX_VERSION}）。
  # 2026-12-05 dev.5 升级实测：SERVICES 纳入副本后这里按服务名拼出
  # `worker-announce:<tag>` 去拉，GHCR 上不存在该包 → 主站升级在预检
  # 阶段中止（没有名为 worker-announce 的镜像，报错文案却指向
  # 「私有包 / 版本不存在」，两头都指错）。服务名→镜像名只在此处换算。
  case "$name" in worker-announce|worker-announce2) name=worker ;; esac
  printf '%s/%s:%s' "$prefix" "$name" "$TAG"
}

img_max_mig() {
  docker run --rm --entrypoint sh "$1" -c \
    'ls /app/migrations/ 2>/dev/null \
     | grep -oE "^[0-9]+" | sort -n | tail -1'
}

db_max_mig() {
  dc exec -T postgres psql -U flux -d fluxtorrent -tAc \
    'SELECT COALESCE(max(version),0) FROM _sqlx_migrations' \
    2>/dev/null | tr -d ' \r'
}

say "1/6 预检"
# 站点定性预检（2026-12-07 多站防混批）：升级前先确认目标栈「是谁」。
# 同宿主多套容器共存时，update.sh 若被拷到别的站执行（或 cwd 指错栈），
# 此前的第一道提示是「flux-api 没在跑」——不够早也不够明白。这里直接
# 打 about 自报家门口：不是 FluxTorrent 立刻停手并给指纹，防呆成本一行 curl。
FP_API_HOST="127.0.0.1:${API_PORT:-8080}"
# 退出码要单独取：写成一行 `FP="$(... || true)"; FP_EXIT=$?` 拿到的是 true 的
# 0，「不可达/不是 FluxTorrent」两个分支永远是死代码（预检形同虚设）。
FP_EXIT=0
FP="$(bash "$ROOT/scripts/stack_fingerprint.sh" "$FP_API_HOST" 2>/dev/null)" || FP_EXIT=$?
if [[ ! -f "$ROOT/scripts/stack_fingerprint.sh" ]]; then
  # 旧部署目录没同步到该脚本：不阻塞升级，退回只认容器名
  warn "缺 scripts/stack_fingerprint.sh —— 跳过 about 指纹预检（建议同步仓库 scripts/）"
elif [[ $FP_EXIT -eq 1 ]]; then
  die "预检目标 ${FP_API_HOST} 不是 FluxTorrent：${FP}
     停手核对：这台机上的 FLUX_API_PORT 指到了哪个栈？别把异站升了。"
elif [[ $FP_EXIT -eq 2 ]]; then
  warn "about 探针不可达（api 未起？）——继续按容器名预检，风险自担"
else
  ok "$FP"
fi
PREV_API="$(current_tag "$(cname api)" || true)"
[[ -n "$PREV_API" ]] \
  || die "$(cname api) 没在跑 —— 首次安装请用 scripts/quick-deploy.sh（或核对 FLUX_SITE_PREFIX 与容器名是否对得上）"
ok "当前线上 api 镜像 tag：$PREV_API"
if [[ "$PREV_API" == "latest" ]]; then
  warn "线上跑的是移动标签 latest —— 回滚目标不可靠，也无法复现。
     本次升级会把它固定成具体版本，之后回滚才有意义。"
fi
[[ -f "$STATE" ]] && ok "上次记录的目标版本：$(cat "$STATE")"

if [[ -z "$TAG" ]]; then
  say "2/6 查询最新 Release"
  JSON="$(curl -fsSL --max-time 20 \
    "https://api.github.com/repos/$REPO/releases/latest" 2>/dev/null || true)"
  if [[ -n "$JSON" ]]; then
    TAG="$(printf '%s' "$JSON" \
      | grep -o '"tag_name"[^,]*' | grep -o '"[^"]*"$' | tr -d '"')"
  fi
  if [[ -z "$TAG" ]]; then
    warn "查不到 Release（离线/私有库/GitHub 抖动），退到 :latest"
    TAG="latest"
  fi
else
  say "2/6 使用指定版本"
fi
# Release tag 带 v（v0.5.3），CI 发的镜像 tag 不带（publish-images 用
# ${TAG#v}，GHCR 上只有 0.5.3 / 0.5.3-amd64 / 0.5.3-arm64）。不剥这层 v，
# 拉镜像必然 404，而报错文案指向「私有包/版本不存在」——两头都指错。
TAG="${TAG#v}"
ok "目标版本：$TAG"
if [[ "$TAG" == "$PREV_API" ]]; then
  ok "线上已经是这个版本"
  [[ $CHECK -eq 1 ]] && exit 0
  if [[ $YES -eq 0 ]]; then
    read -r -p "仍要重跑一次（会重启四个服务）？[y/N] " a
    [[ "$a" == [yY] ]] || exit 0
  fi
fi

say "3/6 迁移守卫"
if [[ $CHECK -eq 0 ]]; then
  ok "拉取镜像（不重建，通常 10~60 秒）"
  for s in $SERVICES; do
    img="$(registry_path "$s")"
    if ! docker pull "$img" >/dev/null 2>&1; then
      die "拉取 $img 失败。常见原因只有两种：
       ① 包是私有的 —— 在 GitHub → Packages → 该包 → Package settings
          把可见性改成 Public；或在服务器上 docker login ghcr.io -u 用户名
          -p <带 read:packages 的 PAT>。未登录读私有包会表现成 not found。
       ② 版本不存在 —— CI 只在推 v* tag 时发镜像，核对 Releases 有没有该 tag。"
    fi
    ok "$s"
  done
  IMG_API="$(registry_path api)"
else
  # --check 不拉镜像；目标 tag 若本地已有，就按**目标镜像**判方向 ——
  # 这才是真正要问的问题：我要切过去的那个包，会不会把 api 弄崩。
  IMG_API="$(registry_path api)"
  if ! docker image inspect "$IMG_API" >/dev/null 2>&1; then
    warn "--check：目标镜像本地没有，只能按当前线上镜像判断"
    IMG_API="$(docker inspect "$(cname api)" -f '{{.Config.Image}}')"
  fi
fi

IMG_MIG="$(img_max_mig "$IMG_API" || true)"
DB_MIG="$(db_max_mig || true)"
[[ -n "$DB_MIG" ]] || die "读不到库里的迁移版本（postgres 容器没起？）"
# 迁移文件名是 0001 这类零填充串，直接进 [[ -gt ]] 会被当八进制（0448 的 8
# 非法 ⇒ "value too great for base"）。统一剥成十进制再比。
[[ -n "$IMG_MIG" ]] && IMG_MIG=$((10#$IMG_MIG))
DB_MIG=$((10#$DB_MIG))
ok "库里已应用到：$DB_MIG"
ok "目标镜像含到：${IMG_MIG:-?}（$IMG_API）"
if [[ -n "$IMG_MIG" && "$DB_MIG" -gt "$IMG_MIG" ]]; then
  die "目标镜像比库还旧（库 $DB_MIG > 镜像 $IMG_MIG）。
     启动后 sqlx 会拒绝跑 → api 崩溃循环、全站 500。
     正解：换一个 ≥$DB_MIG 的版本 tag；若已误降级，先把库恢复到对应版本。"
elif [[ -n "$IMG_MIG" && "$IMG_MIG" -gt "$DB_MIG" ]]; then
  warn "将应用 $((IMG_MIG - DB_MIG)) 号新迁移（服务启动时自动执行）"
elif [[ -z "$IMG_MIG" ]]; then
  # 「读不到上界」不是「方向安全」：守卫判不出就必须停手，否则这条
  # 门禁在它最该起作用的时候（镜像残缺/没有 sh/没拉下来）正好沉默。
  if [[ $CHECK -eq 1 ]]; then
    warn "读不到目标镜像 $IMG_API 的迁移上界——方向无法判定，别照这句话的绿去升级"
  else
    die "读不到目标镜像 $IMG_API 里 /app/migrations 的上界。
     判不出迁移方向就不切换：库里已应用到 $DB_MIG，而 sqlx 遇到
     「库比镜像新」会直接崩溃循环、全站 500。
     先确认镜像是完整的（docker pull $IMG_API，再看
     docker run --rm --entrypoint sh $IMG_API -c 'ls /app/migrations | tail -1'）。"
  fi
else
  ok "迁移方向安全（无新增、无回退）"
fi

if [[ $CHECK -eq 1 ]]; then
  say "--check 结束"
  printf '  当前 %s → 目标 %s\n' "$PREV_API" "$TAG"
  exit 0
fi

say "4/6 确认"
printf '  服务：%s\n  当前：%s\n  目标：%s\n' \
  "$SERVICES" "$PREV_API" "$TAG"
if [[ $YES -eq 0 ]]; then
  read -r -p "  继续切换？[y/N] " a
  [[ "$a" == [yY] ]] || { echo "  已取消"; exit 0; }
fi

say "5/6 切换"
# 有新迁移才备份（判据是第 3 步算好的 IMG_MIG > DB_MIG）；备份失败即中止，
# 此时线上仍是旧版本、一行迁移都没跑。
if [[ -n "$IMG_MIG" && "$IMG_MIG" -gt "$DB_MIG" ]]; then
  pre_upgrade_backup
fi
ver_env "$TAG" up -d --no-build $SERVICES

say "6/6 健康检查"
healthy=0
for _ in $(seq 1 30); do
  if api_ok && web_ok; then healthy=1; break; fi
  sleep 5
done

if [[ $healthy -eq 1 ]]; then
  # 收尾校验：清单里正在运行的服务必须都跑在目标版本上。缺这一道，版本键
  # 没对齐时会出现「部分服务仍是旧镜像、脚本却报升级完成」（2026-12-05
  # dev.5 实测：tracker/web 留在 dev.4 近 5 分钟）。未启用的服务（如单副本
  # 站点的 announce 副本）容器不存在，自然跳过。
  local_stale=""
  for s in $SERVICES; do
    c="$(cname "$s")"
    running="$(docker inspect "$c" -f '{{.State.Running}}' 2>/dev/null || true)"
    [[ "$running" == "true" ]] || continue
    [[ "$(current_tag "$c")" == "$TAG" ]] || local_stale="$local_stale $c"
  done
  if [[ -n "$local_stale" ]]; then
    warn "健康检查通过，但这些服务仍不是 $TAG：$local_stale"
    warn "请核对 docker-compose.yml 里这些服务的 image 行用的是哪个版本键。"
    die "升级未完成：请人工核对后再宣布成功（容器见上）"
  fi
  if pin_env "$TAG"; then
    ok ".env 三个版本键已钉到 $TAG（原文件备份 .env.bak-pre-$TAG）"
  else
    warn ".env 版本键未能写回：容器已是 $TAG，但 .env 仍是旧值——"
    warn "之后任何只读 .env 的 up -d 会把服务回退，请手工对齐三个版本键。"
  fi
  printf '%s\n' "$TAG" > "$STATE"
  # PG 配置对齐（可选自检，失败只提示、绝不影响升级结论）
  if ! align_pg_maxconn; then
    warn "PG postgresql.conf 的 max_connections 未能对齐到 compose 值（不影响本次升级；"
    warn "    仅 reload 时会多一条 contains errors 日志，运行值不受影响）"
  fi
  ok "api 健康 + 站点 200"
  say "升级完成：$PREV_API → $TAG"
  exit 0
fi

warn "健康检查失败（150 秒内 api / 站点未就绪）"
docker logs --tail 40 "$(cname api)" 2>&1 | sed 's/^/    /' || true
if [[ $WITH_ROLLBACK -eq 1 && -n "$PREV_API" && "$PREV_API" != "$TAG" ]]; then
  say "回滚到 $PREV_API"
  ver_env "$PREV_API" up -d --no-build $SERVICES || true
  sleep 20
  if api_ok; then
    ok "已回滚，api 恢复健康"
    die "本次升级失败，线上已回到 $PREV_API（日志见上）"
  fi
  die "回滚后仍不健康 —— 需人工介入（docker logs $(cname api)）"
fi
die "升级失败且未回滚（--no-rollback 或无上一版本记录）"
