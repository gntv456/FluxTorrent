#!/usr/bin/env bash
# 全站地图（2026-12-07 多站防混批）：一台宿主上所有站点的「域名→身份→健康」
# 一张表。等价于 NP 时代 grep server_name 拿 vhost 清单的动作。
#
# 用法：scripts/stack_map.sh
# 依赖：docker CLI。列出的每个站 = 一组带 site.id label 的容器。
set -u
command -v docker >/dev/null 2>&1 || { echo "没有 docker CLI" >&2; exit 2; }

# 收集全部 site.id（去重排序）
ids="$(docker ps -a --format '{{.Label "site.id"}}' | sort -u | grep -v '^$' || true)"
if [[ -z "$ids" ]]; then
  echo "本机没有任何带 site.id label 的容器（老栈未重建？docker compose up -d 一次即可打上）"
  exit 0
fi

printf '%-16s %-6s %-10s %-28s %-6s %s\n' "SITE_ID" "KIND" "ENV" "DOMAIN" "UP" "CONTAINERS"
printf '%s\n' "$(printf '%.0s-' {1..98})"
for id in $ids; do
  env_="$(docker ps --filter label="site.id=$id" --format '{{.Label "site.env"}}' | head -1)"
  kind="$(docker ps --filter label="site.id=$id" --format '{{.Label "site.kind"}}' | head -1)"
  dom="$(docker ps --filter label="site.id=$id" --format '{{.Label "site.domain"}}' | grep -v '^$' | head -1)"
  [[ -z "$dom" ]] && dom="(未设 FLUX_SITE_DOMAIN)"
  total="$(docker ps -a --filter label="site.id=$id" --format '{{.Names}}' | wc -l)"
  up="$(docker ps --filter label="site.id=$id" --format '{{.Names}}' | wc -l)"
  short="$(docker ps --filter label="site.id=$id" --format '{{.Names}}' | awk -F- 'NR<=2{printf "%s%s ", $1, ($2?"-"$2:"")}')"
  printf '%-16s %-6s %-10s %-28s %d/%-3d %s\n' "$id" "${kind:-?}" "${env_:-?}" "$dom" "$up" "$total" "$short"
done

echo
echo "定性某端口是谁：scripts/stack_fingerprint.sh <host:port>"
echo "自报家门：      curl -s http://<api>/api/v1/about   # product/version/build_sha"
