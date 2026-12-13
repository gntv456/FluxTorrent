#!/usr/bin/env bash
# FluxTorrent 每日备份（cron 示例：0 4 * * * /path/backup.sh）
# 用法：./backup.sh [保留天数，默认 14]
# 覆盖：PostgreSQL 全量 + 附件卷（.torrent 原始文件在 DB 内，随 pg_dump 覆盖）。
# Redis（ZT81 2026-10-02 修正）：**不再是「均可再生」**——flux:announce 事件流与
# flux:announce:dlq 死信是**未计费的账**，丢了就对不上账且无证据链。故一并备份 RDB。
#
# Git Bash（Windows）注意：MSYS 会把传给 docker exec 的 /app 等绝对路径
# 改写成 C:/Program Files/Git/app 导致容器内找不到——必须在执行前关闭路径转换。
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
set -euo pipefail
KEEP_DAYS="${1:-14}"
STAMP=$(date +%F-%H%M%S)
OUT_DIR="${FLUX_BACKUP_DIR:-./backups}"
mkdir -p "$OUT_DIR"
# 容器名跟 compose 走（2026-12-12 审计）：compose 支持用 FLUX_*_CONTAINER 改名
# （同宿主第二套站），此前这里写死 flux-*，第二套站的 pg_dump 会 exec 不到
# 容器直接失败、附件/Redis 段则静默跳过——备份「成功」但没有产物。
PG_C="${FLUX_PG_CONTAINER:-flux-postgres}"
API_C="${FLUX_API_CONTAINER:-flux-api}"
REDIS_C="${FLUX_REDIS_CONTAINER:-flux-redis}"
# PG 角色名/库名同理：compose 缺省 flux/fluxtorrent，改过就要跟着给。
PGUSER_NAME="${FLUX_PG_USER:-flux}"
PGDB_NAME="${FLUX_PG_DB:-fluxtorrent}"
# 二轮遗留（2026-10-07）：dump 含 users 表（argon2 哈希/passkey/email/2FA
# secret）——umask 077 让产物仅属主可读；redis 凭据走 REDISCLI_AUTH 环境变量
# （-a 会让密码短暂出现在宿主进程列表）。
umask 077
export REDISCLI_AUTH="${REDIS_PASSWORD:-}"

# PG 全量（含 schema + 数据 + _sqlx_migrations 迁移记账；-Fc 自定义压缩格式，
# pg_restore 可选表恢复）
# 认容器而不是认名字：docker exec 对不存在的容器会报错，但这里是重定向到
# 文件，set -e 之外还可能留下一个 0 字节的 .dump——先探再导。
if ! docker ps --format '{{.Names}}' | grep -qx "$PG_C"; then
  echo "[backup] ERROR: PG 容器 $PG_C 未运行，无法导出数据库" >&2
  exit 1
fi
docker exec "$PG_C" pg_dump -U "$PGUSER_NAME" -Fc "$PGDB_NAME" > "$OUT_DIR/fluxtorrent-$STAMP.dump"
# 非空校验：pg_dump 写失败时重定向照样产出空文件，而 cron 只看退出码。
if [[ ! -s "$OUT_DIR/fluxtorrent-$STAMP.dump" ]]; then
  echo "[backup] ERROR: dump 文件为空，数据库未备份" >&2
  exit 1
fi
echo "[backup] $OUT_DIR/fluxtorrent-$STAMP.dump ($(du -h "$OUT_DIR/fluxtorrent-$STAMP.dump" | cut -f1))"

# 附件卷（attachments named volume 挂在 api 容器 /app/attachments；api 未运行时跳过）
if docker ps --format '{{.Names}}' | grep -qx "$API_C"; then
  if docker exec "$API_C" sh -c 'test -d /app/attachments' 2>/dev/null; then
    docker exec "$API_C" tar czf - -C /app attachments \
      > "$OUT_DIR/attachments-$STAMP.tar.gz"
    echo "[backup] $OUT_DIR/attachments-$STAMP.tar.gz ($(du -h "$OUT_DIR/attachments-$STAMP.tar.gz" | cut -f1))"
  fi
else
  echo "[backup] WARN: $API_C 容器未运行，本轮未备份附件卷"
fi

# Redis 事件流/DLQ 快照（BGSAVE 后拷 RDB）。计费未落库的事件在此，必须进备份。
if docker ps --format '{{.Names}}' | grep -qx "$REDIS_C"; then
  docker exec -e REDISCLI_AUTH "$REDIS_C" redis-cli --no-auth-warning \
    BGSAVE >/dev/null 2>&1 || true
  # 等 BGSAVE 落盘（最多 10s），再拷出 dump.rdb
  for _ in $(seq 1 10); do
    if docker exec -e REDISCLI_AUTH "$REDIS_C" redis-cli --no-auth-warning \
      INFO persistence 2>/dev/null | grep -q 'rdb_bgsave_in_progress:0'; then
      break
    fi
    sleep 1
  done
  if docker exec "$REDIS_C" sh -c 'test -f /data/dump.rdb' 2>/dev/null; then
    docker exec "$REDIS_C" sh -c 'cat /data/dump.rdb' \
      > "$OUT_DIR/redis-$STAMP.rdb"
    echo "[backup] $OUT_DIR/redis-$STAMP.rdb ($(du -h "$OUT_DIR/redis-$STAMP.rdb" | cut -f1))"
  fi
else
  echo "[backup] WARN: $REDIS_C 容器未运行，本轮未备份事件流"
fi

# 轮转保留
find "$OUT_DIR" -name "fluxtorrent-*.dump" -mtime +$KEEP_DAYS -delete
find "$OUT_DIR" -name "attachments-*.tar.gz" -mtime +$KEEP_DAYS -delete
find "$OUT_DIR" -name "redis-*.rdb" -mtime +$KEEP_DAYS -delete
echo "[backup] rotated, keeping last $KEEP_DAYS days"
