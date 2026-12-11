"use client";

/**
 * 抽卡券直购拆件（0418 SKU 前装，从 gacha-stage.tsx 拆出守行数门）：
 * 打开时懒拉 /shop/items 里 kind=gacha_ticket 的 SKU 与 /me/spark 余额，
 * 复用 BuyButton 全套（数量/总价/幂等键/余额不足禁用/toast），成功后
 * 回刷 /gacha/me 券余额并本地扣火花——后端零改动，纯前端拼装。
 */
import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { stackableAllowed } from "@/lib/domain/shop-stackable";
import { BuyButton } from "@/components/buy-button";
import { toast } from "@/components/ui/toast";
import { Modal } from "@/components/gacha/gacha-modal";
import { Icon } from "@/components/gacha/gacha-icons";
import { stageCopy, fill } from "@/i18n/gacha-stage/stage-copy";

/** 商店 /shop/items 里 kind=gacha_ticket 的行（口径 0418） */
interface TicketSku {
  id: number;
  name: string;
  price: number;
  qty: number;
  stackable: boolean;
  stockLeft: number | null;
}
interface TicketSkuRaw {
  id: number;
  name: string;
  kind: string;
  price: number;
  config?: { qty?: number; stackable?: boolean } | null;
  stock_left?: number | null;
}

export function TicketBuyModal({
  open,
  onClose,
  onBought,
}: {
  open: boolean;
  onClose: () => void;
  /** 购买成功（任一 SKU）：父层回刷 /gacha/me 券余额 */
  onBought: () => void;
}) {
  const { locale } = useI18n();
  const t = stageCopy(locale);
  const [skus, setSkus] = useState<TicketSku[] | null>(null);
  const [sparkBal, setSparkBal] = useState<number | null>(null);

  useEffect(() => {
    if (!open || skus) return;
    api
      .get<TicketSkuRaw[]>("/api/v1/shop/items")
      .then((rows) =>
        setSkus(
          rows
            .filter((r) => r.kind === "gacha_ticket")
            .map((r) => ({
              id: r.id,
              name: r.name,
              price: r.price,
              qty: Number(r.config?.qty ?? 1),
              stackable: stackableAllowed(r.kind, r.config?.stackable),
              stockLeft: r.stock_left ?? null,
            })),
        ),
      )
      .catch(() => setSkus([]));
    api
      .get<{ balance?: number }>("/api/v1/me/spark")
      .then((r) =>
        setSparkBal(typeof r.balance === "number" ? r.balance : null),
      )
      .catch(() => setSparkBal(null));
  }, [open, skus]);

  return (
    <Modal
      open={open}
      kind="wallet"
      title={t.buyTicketTitle}
      onClose={onClose}
      closeLabel={t.closeAria}
      closeText={t.close}
    >
      {skus === null ? (
        <p className="modal-note">{t.buyTicketLoading}</p>
      ) : skus.length === 0 ? (
        <p className="modal-note">{t.buyTicketEmpty}</p>
      ) : (
        skus.map((sku) => (
          <div className="rule-card" key={sku.id}>
            <h4>
              {sku.name}
              <span className="arr" style={{ marginLeft: 8 }}>
                {sku.price.toLocaleString()} {t.buyTicketUnit}
              </span>
            </h4>
            <BuyButton
              itemId={sku.id}
              unitPrice={sku.price}
              stackable={sku.stackable}
              balance={sparkBal}
              affordable={sparkBal === null || sparkBal >= sku.price}
              shortBy={
                sparkBal !== null && sparkBal < sku.price
                  ? fill(t.buyTicketShort, {
                      n: (sku.price - sparkBal).toLocaleString(),
                    })
                  : null
              }
              onBought={(total) => {
                // 按实际总价（单价 × 件数）扣本地火花：只扣单价会让余额虚高，
                // 下一单的「余额不足」预判失准（BuyButton 回传 total 即为此）。
                setSparkBal((b) => (b === null ? null : b - total));
                toast.success(t.buyTicketDone, {
                  desc: fill(t.buyTicketDoneSub, {
                    n: sku.qty * Math.max(1, Math.round(total / sku.price)),
                  }),
                });
                onBought();
              }}
            />
          </div>
        ))
      )}
      <p className="modal-note">{t.buyTicketNote}</p>
    </Modal>
  );
}
