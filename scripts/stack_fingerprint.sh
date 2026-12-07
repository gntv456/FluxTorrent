#!/usr/bin/env bash
# 站点定性探针（2026-12-07 多站防混批）。
# 跨栈动手前的「先 pwd 再干活」：打目标 host:port 的公开口，判定它是不是
# FluxTorrent、是哪站、哪个版本——防止对错栈操作（deploy 论坛项目 405 误判教训）。
#
# 用法：
#   scripts/stack_fingerprint.sh 127.0.0.1:3000     # 经 web 代理
#   scripts/stack_fingerprint.sh 127.0.0.1:8080     # 直打 api
#   scripts/stack_fingerprint.sh https://example.com
#
# 退出码：0=FluxTorrent；1=可达但不是；2=网络不可达。
set -u
TARGET="${1:?用法: stack_fingerprint.sh <host:port|URL>}"
case "$TARGET" in
  http*) BASE="$TARGET" ;;
  *)    BASE="http://$TARGET" ;;
esac

# 公开口优先 /api/v1/about（不要求登录、回产品名+版本+构建 sha）；
# about 不存在时回落 /api/v1/health 与 401 错误码形状双重判定。
about_json="$(curl -sf --max-time 8 "${BASE}/api/v1/about" 2>/dev/null)"
health_json="$(curl -sf --max-time 8 "${BASE}/api/v1/health" 2>/dev/null)"
if [ -z "${about_json}" ] && [ -z "${health_json}" ]; then
  # 401 形状兜底（about/health 被站长改造时）：FluxTorrent 未认证=code 2001
  me_code="$(curl -s --max-time 8 "${BASE}/api/v1/me" 2>/dev/null \
    | grep -o '"code":[0-9]*' | head -1 | grep -o '[0-9]*$')"
  case "${me_code}" in
    "2001")
      echo "是 FluxTorrent（me 401 形状 2001 命中；about/health 不可用，版本未知）"
      exit 0 ;;
    "") echo "不可达：${BASE}"; exit 2 ;;
    *)  echo "不是 FluxTorrent（me code=${me_code} ≠ 2001）: ${BASE}"; exit 1 ;;
  esac
fi

product="$(printf '%s' "${about_json}" | grep -o '"product":"[^"]*"' | cut -d'"' -f4)"
version="$(printf '%s' "${about_json}" | grep -o '"version":"[^"]*"' | cut -d'"' -f4)"
sha="$(printf '%s' "${about_json}" | grep -o '"build_sha":"[^"]*"' | cut -d'"' -f4)"
site="$(printf '%s' "${about_json}" | grep -o '"site_name":"[^"]*"' | cut -d'"' -f4)"
if [ "${product}" = "FluxTorrent" ]; then
  echo "是 FluxTorrent ✓"
  echo "  站名: ${site:-<未取到>}"
  echo "  版本: ${version:-?}  构建: ${sha:-unknown}"
  echo "  版本口径: ${BASE}"
  exit 0
fi
echo "不是 FluxTorrent（product=${product:-<无 about>}）: ${BASE}"
exit 1
