"use client";

import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n, apiErrorMessage } from "@/i18n/client";
import { clientUuid } from "@/lib/client-uuid";
import { toast } from "@/components/ui/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

/**
 * 购买按钮（§8.2：写操作带幂等键；错误按 code 映射文案）。
 * 「余额不足」态：`affordable=false` 时按钮禁用并显示差额（RSC 侧用 /me 的
 * spark_balance 预判），把无效点击与报错挡在点击之前。
 * 0207：点开改为覆盖式弹窗——可叠加类（config.stackable）可选数量 1-100，
 * 一口价/装扮类固定 1 件；提交前展示总价预判（余额不足时按总额禁用）。
 * W-18 表单协议试点：确认弹窗换 ConfirmDialog（焦点陷阱/Esc/遮罩语义
 * 统一），购买失败走 toast.error + request_id（余额不足 4001 等可诊断）。
 * 0421：赠礼类（gift）多一个接收人用户名输入——提交带 `to`，后端把
 * 效果记到接收方而不是买家本人（旧前端无此输入，赠礼 SKU 名不副实）。
 */
export function BuyButton({
  itemId,
  unitPrice,
  stackable = false,
  affordable = true,
  shortBy = null,
  balance,
  gift = false,
  onBought,
  featured = true,
}: {
  itemId: number;
  /** 单价（0207：按钮内按数量算总价，不再依赖外层预判单个价格） */
  unitPrice: number;
  /** 该商品可否叠加数量（后端 config.stackable 同口径） */
  stackable?: boolean;
  /** 余额是否足够买 1 件（余额未知时传 true，交给后端校验） */
  affordable?: boolean;
  /** 差额文案（如「还差 20,000」）；缺省不显示 */
  shortBy?: string | null;
  /** 当前余额（null=未知）：弹窗内按总价实时预判 */
  balance: number | null;
  /** 赠礼类（gift_spark）：弹窗内要填接收人用户名，提交带 to */
  gift?: boolean;
  /** 购买成功回调（0207b：父层刷新余额/拥有态） */
  /** 购买成功回调，回传**实际总价**（单价×件数）——调用方据此扣本地余额，
   *  否则可叠加商品只扣一件钱，余额虚高、「余额不足」预判失效。 */
  onBought?: (total: number) => void;
  /** 是否作为主操作呈现（实底主色）。缺省 true；商店目录里只有「超值」
   *  卡传 true——31 件商品全实底时没有任何一件突出（2026-12-17 UI 审查 #12） */
  featured?: boolean;
}) {
  const { dict, currency } = useI18n();
  const t = dict.buyDialog;
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState(1);
  const [toName, setToName] = useState("");
  // 0525 赠礼留言：gift 类可选，随 to 一起提交（后端 trim ≤100 字校验）
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [bought, setBought] = useState(false);
  // 0479：购买成功后 10s 倒计时回退到「购买」——stackable 可连买，
  // 非叠加品期间父层 onBought 已刷新拥有态/库存，回退后按钮状态与
  // 服务端一致（此前 bought 永不复位，按钮卡死在「已购买」）
  const [cooldown, setCooldown] = useState(0);
  const cdTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(
    () => () => {
      if (cdTimer.current) clearInterval(cdTimer.current);
    },
    [],
  );
  function startCooldown() {
    setCooldown(10);
    if (cdTimer.current) clearInterval(cdTimer.current);
    cdTimer.current = setInterval(() => {
      setCooldown((c) => {
        if (c <= 1) {
          if (cdTimer.current) clearInterval(cdTimer.current);
          setBought(false);
          return 0;
        }
        return c - 1;
      });
    }, 1000);
  }
  // 幂等键：每次打开弹窗生成一次，弹窗内重试复用（§8.2 幂等语义）；
  // 购买成功后换新键（0207b：连买两单不再被幂等挡）
  const [idem, setIdem] = useState(() => `web-${itemId}-${clientUuid()}`);

  const total = unitPrice * qty;
  const totalOk = balance === null || balance >= total;
  const toOk = !gift || toName.trim().length > 0;

  async function buy() {
    if (busy || !totalOk) return;
    // 赠礼类必须先落接收人（后端同口径；这里提前拦，少一次无效请求）
    if (gift && !toName.trim()) {
      toast.error(t.giftToNeed);
      return;
    }
    setBusy(true);
    try {
      await api.post("/api/v1/shop/buy", {
        item_id: itemId,
        qty: stackable ? qty : 1,
        idempotency_key: idem,
        ...(gift ? { to: toName.trim() } : {}),
        // 0525：留言可选，trim 后非空才带上（后端同口径）
        ...(gift && note.trim() ? { note: note.trim() } : {}),
      });
      // 成功反馈落在卡片按钮「已购买 ✓」（10s 倒计时后回退「购买」）+
      // 父层刷新的余额上（0207b）；换新幂等键，连买第二单不被上一单的键挡住
      setBought(true);
      setOpen(false);
      setIdem(`web-${itemId}-${clientUuid()}`);
      startCooldown();
      onBought?.(total);
    } catch (err) {
      // W-18：购买失败（余额不足 4001 等）走全局 toast——错误需要用户
      // 记住且可报障（request_id 芯片一键复制），行内 msg 承担不了
      toast.error(apiErrorMessage(dict, err), {
        requestId: err instanceof ApiError ? err.requestId : undefined,
      });
    } finally {
      setBusy(false);
    }
  }

  const label = busy
    ? dict.shop.buying
    : bought
      ? cooldown > 0
        ? `${dict.shop.bought} ${cooldown}s`
        : dict.shop.bought
      : affordable
        ? dict.shop.buy
        : dict.shop.insufficient;

  return (
    <div className="flex flex-col items-end gap-1">
      {!affordable && shortBy && (
        <span className="unit is-short">{shortBy}</span>
      )}
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={busy || bought || cooldown > 0 || !affordable}
        className={`btn btn-sm${
          affordable && featured ? " btn-primary" : ""
        }`}
      >
        {label}
      </button>
      <ConfirmDialog
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        onConfirm={() => void buy()}
        title={t.title}
        message={
          stackable
            ? `${t.noRefund}（${qty} × ${unitPrice.toLocaleString()} = ${
                total.toLocaleString()
              } ${currency}）`
            : `${t.fixedOne}（${total.toLocaleString()} ${currency}）`
        }
        busy={busy}
        confirmDisabled={!totalOk || !toOk}
        confirmLabel={
          !totalOk
            ? dict.shop.insufficient
            : !toOk
              ? t.giftTo
              : t.confirm
        }
      >
        {/* 数量选择（可叠加类）：ConfirmDialog 消息区下方的内容槽 */}
        {stackable ? (
          <div
            role="group"
            aria-label={t.qty}
            className="mt-3 flex flex-wrap items-center justify-between
              gap-2 text-sm"
          >
            <span className="text-sub">{t.qty}</span>
            <span className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                disabled={busy || qty <= 1}
                aria-label={t.decrease}
                className="size-[var(--tap-min)] shrink-0 rounded-full
                  border border-line text-lg
                  font-bold disabled:opacity-40"
              >
                −
              </button>
              <input
                type="number"
                min={1}
                max={100}
                value={qty}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) {
                    setQty(Math.min(100, Math.max(1, Math.trunc(v))));
                  }
                }}
                disabled={busy}
                className="min-h-[var(--tap-min)] w-20 min-w-0
                  rounded-[var(--r-sm)] border border-line bg-transparent
                  text-center text-base tabular-nums"
                aria-label={t.qty}
              />
              <button
                type="button"
                onClick={() => setQty((q) => Math.min(100, q + 1))}
                disabled={busy || qty >= 100}
                aria-label={t.increase}
                className="size-[var(--tap-min)] shrink-0 rounded-full
                  border border-line text-lg
                  font-bold disabled:opacity-40"
              >
                +
              </button>
            </span>
          </div>
        ) : null}
        {/* 赠礼接收人（0421）：gift 类必填——后端把效果记到接收方 */}
        {gift ? (
          <>
            <label className="mt-3 flex flex-col gap-1 text-sm">
              <span className="text-sub">{t.giftTo}</span>
              <input
                type="text"
                required
                autoComplete="off"
                value={toName}
                onChange={(e) => setToName(e.target.value)}
                disabled={busy}
                placeholder={t.giftToPh}
                className="min-h-[var(--tap-min)] w-full min-w-0
                  rounded-[var(--r-sm)] border border-line bg-transparent
                  px-2 text-base"
              />
            </label>
            {/* 0525 赠礼留言：可选，随系统信送达接收方 */}
            <label className="mt-3 flex flex-col gap-1 text-sm">
              <span className="text-sub">{t.giftNote}</span>
              <input
                type="text"
                value={note}
                maxLength={100}
                onChange={(e) => setNote(e.target.value)}
                disabled={busy}
                placeholder={t.giftNotePh}
                className="min-h-[var(--tap-min)] w-full min-w-0
                  rounded-[var(--r-sm)] border border-line bg-transparent
                  px-2 text-base"
              />
            </label>
          </>
        ) : null}
        <p
          aria-live="polite"
          className="mt-3 flex flex-wrap items-baseline justify-between
            gap-x-2 border-t border-line pt-3 text-sm"
        >
          <span className="text-sub">{t.total}</span>
          <b className={totalOk ? "" : "text-[var(--danger-text)]"}>
            {total.toLocaleString()}{" "}
            <span className="text-xs font-normal text-sub">{currency}</span>
          </b>
        </p>
        {!totalOk && balance !== null && (
          <p role="status" className="text-sm text-[var(--danger-text)]">
            {t.shortTotal.replace(
              "{n}",
              (total - balance).toLocaleString(),
            )}
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}
