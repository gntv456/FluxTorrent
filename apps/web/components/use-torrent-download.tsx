"use client";

import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n, apiErrorMessage } from "@/i18n/client";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";

type Offer = {
  price?: number;
  purchased?: boolean;
  is_owner?: boolean;
};

/** 详情有个人购买态；列表（含做种记录、作品）只有公共快照，按需查主库。
 *  免流促销与标价无关，缺价不能当 0。 */
export function useTorrentDownload(
  id: number, name: string, offer?: Offer, onSaved?: () => void,
) {
  const { dict, currency } = useI18n();
  const [busy, setBusy] = useState(false);
  const [noauth, setNoauth] = useState(false);
  const [ask, setAsk] = useState<{ id: number; price: number } | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const pending = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function start(approved?: number) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setAsk(null);
    setNoauth(false);
    try {
      if (approved == null) {
        const info = offer?.price != null ? offer :
          await api.get<Offer>(`/api/v1/torrents/${id}/detail`);
        if (!active.current) return;
        const price = info?.price;
        if (price == null || !Number.isSafeInteger(price) || price < 0) {
          toast.error(dict.readState.failTitle, {
            desc: dict.readState.failDesc,
          });
          return;
        }
        if (price > 0 && !info.purchased && !info.is_owner) {
          setAsk({ id, price });
          return;
        }
      }
      // 免费、自有及已购均未授权扣费，价格快照过期时也只能按零元交付。
      const suffix = `?expected_price=${approved ?? 0}`;
      const data = await api.getBlob(
        `/api/v1/torrents/${id}/download${suffix}`,
      );
      const url = URL.createObjectURL(
        new Blob([data], { type: "application/x-bittorrent" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `${name}.torrent`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(dict.review.downloadStarted, { desc: name });
      onSaved?.();
    } catch (e) {
      const login = e instanceof ApiError && e.code === 2001;
      setNoauth(login);
      toast.error(
        login ? dict.torrent.downloadNoauth : apiErrorMessage(dict, e),
        { requestId: e instanceof ApiError ? e.requestId : undefined },
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const dialog = ask?.id === id && (
    <ConfirmDialog
      open
      title={dict.torrents.download}
      message={`${name} · ${dict.review.downloadWillCharge
        .replace("{n}", String(ask.price)).replace("{magic}", currency)}`}
      confirmLabel={`${dict.torrents.download} · ${ask.price} ${currency}`}
      onClose={() => {
        setAsk(null);
        trigger.current?.focus({ preventScroll: true });
      }}
      onConfirm={() => void start(ask.price)}
      busy={busy}
    />
  );
  function download() {
    // 核价时按钮暂时禁用，浏览器会把焦点移到 body；提前记住触发源。
    if (pending.current) return;
    const el = document.activeElement;
    trigger.current = el instanceof HTMLButtonElement ? el : null;
    void start();
  }
  return { busy, noauth, dialog, download };
}
