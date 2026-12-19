"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api-client";
import { useI18n, apiErrorMessage } from "@/i18n/client";
import { clientUuid } from "@/lib/client-uuid";
import { useConfirm, AskDialog } from "@/components/ui/use-confirm";

/**
 * 勋章购买/佩戴/赠送（客户端交互叶子组件 §8.3.2）。
 *
 * ⚠️ 购买口径按 **get_type** 而非「有没有价格」：库里存在 `get_type=2`（站长授予型）
 * 却带 `price=30000` 的勋章（如「保种达人」），旧写法 `price === null ? 不可购买 : 购买`
 * 会渲染出一个点不动的「购买」按钮。1=魔力兑换 / 2=授予 / 3=合成。
 *
 * 0204：佩戴改多佩戴位（上限内 toggle 单枚，上限由站点设置）；赠送放开为
 * 代购式——未拥有也可送（送方付费），任意勋章（含授予/合成型）都显示赠送按钮。
 */
export function MedalActions({
  medalId,
  owned,
  wearing,
  price,
  getType,
  balance,
  giftFeeBp,
  globalGiftTaxBp,
  onWearChange,
  saleStatus,
}: {
  medalId: number;
  owned: boolean;
  wearing: boolean;
  price: number | null;
  getType: number;
  /** 售卖状态（服务端按 now() 算）：upcoming=未开售 / ended=已结束 / sold_out=售罄
   *  → 不渲染购买按钮，改为状态说明。缺省/未知按在售处理。 */
  saleStatus?: "on_sale" | "upcoming" | "ended" | "sold_out" | string | null;
  /** 当前魔力余额（null=匿名/未知：不预判，购买交后端校验）。
   *  余额 < 价格时按钮禁用并显示「余额不足」（shop BuyButton 同款口径）。 */
  balance?: number | null;
  /** per-勋章赠送手续费（基点；null = 用全站） */
  giftFeeBp?: number | null;
  /** 全站赠送税率（基点，仅用于费率提示） */
  globalGiftTaxBp?: number;
  /** 佩戴态变化回调（父层刷新「已佩戴 n/N」计数） */
  /** 佩戴态变化：on = 本次操作是否为「戴上」——父层据此增减计数，
   *  不会因「先穿后脱两次」出现 +1-1 漂移 */
  onWearChange?: (on: boolean) => void;
}) {
  const { dict } = useI18n();
  const [isOwned, setIsOwned] = useState(owned);
  const router = useRouter();
  const [isWearing, setIsWearing] = useState(wearing);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [idem] = useState(() => `web-medal-${medalId}-${clientUuid()}`);
  const buyable = getType === 1 && price !== null;
  // 未开售 / 已结束 / 售罄：不给购买按钮，改为状态说明。
  // 状态由服务端算（now() 在服务端取，避免 SSR/CSR 时钟差导致水合不一致）。
  const notOnSale =
    saleStatus === "upcoming" ||
    saleStatus === "ended" ||
    saleStatus === "sold_out";
  const saleNote =
    saleStatus === "upcoming"
      ? dict.medals.notStarted
      : saleStatus === "ended"
        ? dict.medals.saleEnded
        : saleStatus === "sold_out"
          ? dict.medals.soldOut
          : null;
  // 余额已知且不够 → 禁用购买（null 不预判，后端 4001 兜底）
  const affordable = balance == null || price == null || balance >= price;
  // P2 清偿：赠送对象采集（window.prompt 退役 → 输入槽）
  const ask = useConfirm();

  async function buy() {
    setMsg(null);
    try {
      await api.post("/api/v1/medals/buy", {
        medal_id: medalId,
        idempotency_key: idem,
      });
      setIsOwned(true);
      setMsg({ ok: true, text: dict.medals.buyOk });
      // 页头「拥有 n/总」是服务端算的——refresh 同步，否则以为没买到
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: apiErrorMessage(dict, e) });
    }
  }

  async function wear(on: boolean) {
    setMsg(null);
    try {
      // 多佩戴：显式 wear 布尔；超限时后端报「佩戴已达上限」
      await api.put("/api/v1/medals/wear", {
        medal_id: medalId,
        wear: on,
      });
      setIsWearing(on);
      setMsg({ ok: true, text: on ? dict.medals.worn : dict.medals.unworn });
      onWearChange?.(on);
    } catch (e) {
      setMsg({ ok: false, text: apiErrorMessage(dict, e) });
    }
  }

  function gift() {
    ask.open({
      title: dict.medals2.gift,
      label: dict.medals2.giftTo,
      // run 返回 false 时弹窗内可见的错误文案（原为空串 = 看不到失败原因）
      errorText: dict.review.giftFailed,
      run: (raw) => doGift(raw),
    });
  }
  async function doGift(input: string) {
    const to = input.trim();
    if (!to) {
      setMsg({ ok: false, text: dict.medals2.giftInvalid });
      return false; // 保持弹窗打开，让玩家重新输入
    }
    setMsg(null);
    try {
      const r = await api.post<{ tax: number; price: number }>(
        "/api/v1/medals/gift",
        {
          medal_id: medalId,
          to_user: to,
        },
      );
      setMsg({ ok: true, text: dict.medals2.giftOk.replace("{name}", to) });
      const tax = (r as { tax?: number }).tax ?? 0;
      if (tax > 0) {
        setMsg({
          ok: true,
          text:
            dict.medals2.giftOk.replace("{name}", to) +
            " " +
            dict.medals2.giftFeeNote.replace("{n}", String(tax)),
        });
      }
    } catch (e) {
      setMsg({ ok: false, text: apiErrorMessage(dict, e) });
      return false; // 赠送失败：弹窗不关闭，错误在弹窗内可见
    }
    return true;
  }

  const locked = (
    <span className="btn btn-sm cursor-default opacity-60">
      {getType === 2
        ? dict.medals.grantOnly
        : getType === 3
          ? dict.medals.synthOnly
          : dict.medals.notBuyable}
    </span>
  );

  // 赠送按钮：代购式（0204），未拥有也可送——独立于购买/锁定态
  const giftBtn = (
    <button
      type="button"
      onClick={gift}
      className="btn btn-sm btn-ghost"
      title={
        giftFeeBp != null
          ? dict.medals2.giftFeeRate.replace(
              "{n}",
              String(Math.round(giftFeeBp / 100)),
            )
          : globalGiftTaxBp != null
            ? dict.medals2.giftFeeRate.replace(
                "{n}",
                String(Math.round(globalGiftTaxBp / 100)),
              )
            : undefined
      }
    >
      {dict.medals2.gift}
    </button>
  );

  return (
    <div className="ml-auto flex flex-col items-end gap-1">
      <div className="flex gap-1.5">
        {isOwned ? (
          <>
            <button
              type="button"
              onClick={() => wear(!isWearing)}
              className={`btn btn-sm${isWearing ? " btn-own" : ""}`}
            >
              {isWearing ? dict.medals.wearing : dict.medals.wear}
            </button>
            {giftBtn}
          </>
        ) : notOnSale ? (
          <>
            <span className="text-xs text-sub">{saleNote}</span>
            {giftBtn}
          </>
        ) : buyable ? (
          <>
            <button
              type="button"
              onClick={buy}
              disabled={!affordable}
              className={`btn btn-sm${affordable ? " btn-primary" : ""}`}
            >
              {affordable ? dict.medals.buy : dict.medals.insufficient}
            </button>
            {giftBtn}
          </>
        ) : (
          <>
            {locked}
            {giftBtn}
          </>
        )}
      </div>
      {msg && (
        <p
          role={msg.ok ? "status" : "alert"}
          className={`text-xs ${
            msg.ok
              ? "text-[var(--success-text)]"
              : "text-[var(--danger-text)]"
          }`}
        >
          {msg.text}
        </p>
      )}
      <AskDialog {...ask} />
    </div>
  );
}
