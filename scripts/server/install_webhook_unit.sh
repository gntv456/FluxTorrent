#!/usr/bin/env bash
# 在部署机上安装 / 更新 FluxTorrent 部署 webhook 接收器的 systemd unit。幂等。
#
#   bash scripts/server/install_webhook_unit.sh          # 安装并启动
#   bash scripts/server/install_webhook_unit.sh --check  # 只报告现状
#
# 前置（接收器自身的依赖，本脚本不代劳）：
#   - /etc/flux-webhook.secret（0600）——HMAC 密钥，与 CI 的 DEPLOY_WEBHOOK_SECRET 一致
#   - nginx 把 https://<站点>/_deploy 反代到 http://127.0.0.1:8741/deploy（仅限 POST）
#
# 做的事：装 unit → daemon-reload → enable → 用 `ss` 判 8741 是否已被旧进程占着，
# 占着就先停旧的（不靠 pgrep -f：它会匹配到自己所在的命令行）→ start → 验证监听。
# 同时清掉两个历史上从没工作过的自启入口（rc.local 里的启动行、crontab @reboot 那行），
# 避免三处抢着起。rc.local 若因此变空则不删文件，只留 shebang。
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
UNIT_SRC="$HERE/flux-webhook.service"
UNIT_DST=/etc/systemd/system/flux-webhook.service
LISTEN_PORT="${FLUX_WEBHOOK_PORT:-8741}"
# 手动起的接收器在 serve_forever 的 select 里，SIGTERM 要等系统调用返回才生效——
# 2026-12-30 实测超过 5s；窗口给够，别在它正退出的瞬间判死。
KILL_WAIT="${KILL_WAIT:-15}"
MODE="${1:-install}"

log() { printf '  %s\n' "$*"; }
die() { printf '  错误：%s\n' "$*" >&2; exit 1; }

port_owner() {
  # 输出监听 LISTEN_PORT 的 pid（没有则空）。不依赖 pgrep -f。
  ss -ltnp 2>/dev/null | awk -v p=":${LISTEN_PORT}" '$4 ~ p"$" {print $6}' \
    | sed -n 's/.*pid=\([0-9]*\).*/\1/p' | head -1
}

if [ "$MODE" != "--check" ]; then
  [ "$(id -u)" = 0 ] || die "需要 root"
  [ -x /usr/bin/python3 ] || die "/usr/bin/python3 不存在"
  [ -f /etc/flux-webhook.secret ] || die "/etc/flux-webhook.secret 不存在（先放好 HMAC 密钥，0600）"
  [ -f /root/FluxTorrent/scripts/server/deploy_webhook.py ] \
    || die "接收器脚本不在 /root/FluxTorrent/scripts/server/deploy_webhook.py"
  [ -f "$UNIT_SRC" ] || die "找不到 $UNIT_SRC"
fi

echo "== 1/5 现状"
owner=$(port_owner)
if [ -n "$owner" ]; then
  log "端口 ${LISTEN_PORT} 已被 pid=$owner 占用：$(tr '\0' ' ' < "/proc/$owner/cmdline" 2>/dev/null | cut -c1-90)"
else
  log "端口 ${LISTEN_PORT} 无人监听"
fi
log "unit 文件：$( [ -f "$UNIT_DST" ] && echo 已存在 || echo 无 )"
[ "$MODE" = "--check" ] && { echo "== --check 结束"; exit 0; }

echo "== 2/5 安装 unit"
install -m 0644 "$UNIT_SRC" "$UNIT_DST"
systemctl daemon-reload
systemctl enable flux-webhook.service >/dev/null 2>&1 || true
log "已安装并 enable（$(systemctl is-enabled flux-webhook.service 2>&1)）"

echo "== 3/5 停掉手动起的旧进程（如有）"
if [ -n "$owner" ] && ! systemctl is-active --quiet flux-webhook.service; then
  log "停 pid=$owner（TERM，最多等 ${KILL_WAIT}s；仍不退则 KILL）"
  kill "$owner" 2>/dev/null || true
  waited=0
  while port_owner >/dev/null && [ "$waited" -lt "$KILL_WAIT" ]; do sleep 1; waited=$((waited + 1)); done
  if port_owner >/dev/null; then
    log "TERM 后 ${KILL_WAIT}s 仍在，发 KILL"
    kill -9 "$owner" 2>/dev/null || true
    waited=0
    while port_owner >/dev/null && [ "$waited" -lt 5 ]; do sleep 1; waited=$((waited + 1)); done
  fi
  # 中途出错也不能让接收器裸奔：此时 unit 已装好，起不来就报错退出（journal 看原因）
  port_owner >/dev/null && { systemctl start flux-webhook.service || true; die "旧进程没退出，端口仍被占用；已尝试 start unit 兜底，请查 ss -ltnp | grep :${LISTEN_PORT}"; }
  log "旧进程已退出（${waited}s）"
elif [ -n "$owner" ]; then
  log "占用者是本 unit 自己管的进程，改用 restart"
fi

echo "== 4/5 启动"
systemctl restart flux-webhook.service
for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do port_owner >/dev/null && break; sleep 0.5; done
port_owner >/dev/null || { journalctl -u flux-webhook.service --no-pager -n 15 >&2; die "服务起来了但没监听 ${LISTEN_PORT}"; }
log "监听：$(ss -ltnp 2>/dev/null | awk -v p=":${LISTEN_PORT}" '$4 ~ p"$" {print $4" "$6}')"
log "状态：$(systemctl is-active flux-webhook.service)"

echo "== 5/5 清理坏掉的自启入口"
# rc.local：只删那一行；剩下没有命令就留 shebang
if [ -f /etc/rc.local ] && grep -q 'deploy_webhook' /etc/rc.local; then
  cp -p /etc/rc.local /etc/rc.local.bak-$(date +%Y%m%d)
  grep -v 'deploy_webhook' /etc/rc.local > /etc/rc.local.new || true
  if grep -vE '^#!|^\s*$' /etc/rc.local.new | grep -q .; then mv -f /etc/rc.local.new /etc/rc.local; log "rc.local：已去掉启动行（备份 /etc/rc.local.bak-$(date +%Y%m%d)）"
  else rm -f /etc/rc.local.new /etc/rc.local; log "rc.local：只剩启动行，整文件删除（备份 /etc/rc.local.bak-$(date +%Y%m%d)）"; fi
fi
# crontab @reboot：精确删那一行，其余保留
if crontab -l 2>/dev/null | grep -q 'deploy_webhook'; then
  crontab -l > /root/crontab.bak-$(date +%Y%m%d)
  crontab -l | grep -v 'deploy_webhook' | crontab -
  log "crontab：已去掉 @reboot 行（备份 /root/crontab.bak-$(date +%Y%m%d)）"
fi
log "核对：rc.local 含 deploy_webhook=$(grep -c deploy_webhook /etc/rc.local 2>/dev/null || echo 0) 处；crontab 含 deploy_webhook=$(crontab -l 2>/dev/null | grep -c deploy_webhook || echo 0) 处"

echo "== 完成：$(systemctl is-enabled flux-webhook.service 2>&1) / $(systemctl is-active flux-webhook.service)"
