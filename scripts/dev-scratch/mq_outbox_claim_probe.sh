#!/bin/sh
# 在本地 PG 的临时 schema 里验证 mail_outbox 新认领语句的语义。
# 做法：直接执行认领语句本身、读它 RETURNING 的输出（= worker 的真实用法）。
# 每个用例一个独立会话、自建表、自断言。
# 只碰 mq_probe.* schema，结束即 DROP；不触碰 public 下的任何表。
set -u
PW="$(docker inspect flux-postgres --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's/^POSTGRES_PASSWORD=//p')"
ps() { docker exec -i -e PGPASSWORD="$PW" flux-postgres psql -U flux -d fluxtorrent -X -A -t -v ON_ERROR_STOP=1 2>&1; }

# 认领语句本体（CAP/BATCH 为占位，由 claim() 代入）。与 mail_outbox.rs 一致。
BODY="WITH pick AS ( \
  SELECT o.id FROM mail_outbox o \
  WHERE o.sent_at IS NULL AND o.attempts < 5 \
    AND (o.last_attempt_at IS NULL OR o.last_attempt_at < \
         now() - make_interval(secs => 60 * power(2, o.attempts)::int8)) \
    AND (CAP = 0 OR (SELECT count(*) FROM mail_outbox x \
          WHERE x.user_id = o.user_id AND x.sent_at \
            > now() - interval '24 hours') < CAP) \
  ORDER BY o.id LIMIT BATCH FOR UPDATE SKIP LOCKED \
) \
UPDATE mail_outbox o \
SET attempts = o.attempts + 1, \
    last_attempt_at = now() + make_interval(secs => 600) \
FROM pick WHERE o.id = pick.id"

SETUP="DROP SCHEMA IF EXISTS mq_probe CASCADE; CREATE SCHEMA mq_probe; SET search_path = mq_probe;
CREATE TABLE mail_outbox (
  id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL, to_email TEXT NOT NULL,
  subject TEXT NOT NULL, body TEXT NOT NULL, dedupe_key TEXT NOT NULL,
  attempts INT NOT NULL DEFAULT 0, sent_at TIMESTAMPTZ, last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), last_attempt_at TIMESTAMPTZ,
  html_part TEXT);
INSERT INTO mail_outbox (user_id, to_email, subject, body, dedupe_key)
  SELECT 1, 'a@x', 's', 'b', 'k' || g FROM generate_series(1, 5) g;"

# claim <cap> <batch>：一条顶层认领语句，RETURNING 的 id 聚成一行输出（空 = '-'）
claim() {
  b="$(printf '%s' "$BODY" | sed -e "s/CAP/$1/g" -e "s/BATCH/$2/g")"
  printf "WITH ret AS (%s RETURNING o.id) SELECT coalesce(string_agg(id::text, ',' ORDER BY id), '-') FROM ret;" "$b"
}
assert() { printf "SELECT CASE WHEN %s THEN 't' ELSE 'f' END %s;" "$1" "${2:-}"; }

FAIL=0
# 期望值：认领结果行 + 紧随其后的断言行（t/f），两者都对才算 PASS
run() {
  name="$1"; want="$2"; body="$3"
  out="$(printf '%s\n%s\n' "$SETUP" "$body" | ps)"
  got="$(printf '%s' "$out" | grep -E '^[0-9,-]+$' | tail -n1)"
  ok="$(printf '%s' "$out" | grep -E '^[tf]$' | tail -n1)"
  if [ "$got" = "$want" ] && [ "$ok" = "t" ]; then
    echo "PASS  $name  → claimed=[$got]"
  else
    echo "FAIL  $name"; echo "      期望 claimed=[$want] 断言=t"
    echo "      实际 claimed=[$got] 断言='$ok'"
    printf '%s\n' "$out" | grep -E "ERROR" | sed 's/^/      /'; FAIL=1
  fi
}

run "T1 首次认领 5 行，attempts=1 且在租期内" "1,2,3,4,5" "
$(claim 0 20)
$(assert "bool_and(attempts = 1 AND last_attempt_at > now())" "FROM mail_outbox")"

run "T2 租期内再认领 = 0 行（worker 间互斥）" "-" "
$(claim 0 20)
$(claim 0 20)
SELECT 't';"

run "T3 租期拨回后只捞那 2 行，attempts 1→2" "1,2" "
$(claim 0 20)
UPDATE mail_outbox SET last_attempt_at = now() - interval '200 seconds' WHERE id IN (1, 2);
$(claim 0 20)
$(assert "bool_and(attempts = 2)" "FROM mail_outbox WHERE id IN (1, 2)")"

run "T4 batch=3 只认领 3 行" "1,2,3" "
$(claim 0 3)
$(assert "true")"

run "T5 已发送的行不再认领" "1,2,3,4" "
UPDATE mail_outbox SET sent_at = now() WHERE id = 5;
$(claim 0 20)
$(assert "true")"

run "T6 attempts 达上限不再认领" "1,2,3,5" "
UPDATE mail_outbox SET attempts = 5 WHERE id = 4;
$(claim 0 20)
$(assert "true")"

run "T7 单用户频控 cap=2：user1 已发 2 封 ⇒ 其新行跳过，user2 照常" "7" "
UPDATE mail_outbox SET sent_at = now() WHERE id IN (1, 2);
INSERT INTO mail_outbox (user_id, to_email, subject, body, dedupe_key, last_attempt_at)
  VALUES (1, 'a@x', 's', 'b', 'u1x', now() - interval '1 day'),
         (2, 'b@x', 's', 'b', 'u2x', now() - interval '1 day');
$(claim 2 20)
$(assert "true")"

ps <<< "DROP SCHEMA IF EXISTS mq_probe CASCADE;" >/dev/null
echo "清理完成：mq_probe 已删除"
exit $FAIL
