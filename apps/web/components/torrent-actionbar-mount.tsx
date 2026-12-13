"use client";

import { useState } from "react";
import { TorrentMobileActionBar } from "@/components/torrent-mobile-actionbar";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { useI18n, apiErrorMessage } from "@/i18n/client";

/** 详情页移动操作条客户端壳（M3）：把桌面 DownloadButton 的下载逻辑
 *  （blob 保存，含付费扣费提示）与收藏/复制链接触到 44px 底条上。
 *  下载复用 /api/v1/torrents/{id}/download 的 blob 流（与桌面同一接口、
 *  同一 Bearer 凭证）；复制链接取 location.href。
 *  反馈通道（W-21）：失败走 toast（带 request_id 芯片），收藏成功
 *  走 toast 确认——此前 alert / 静默均不符合反馈协议。
 *  付费口径（2026-12-12）：此前 price 只当 key 用——手机上点一下就扣魔力，
 *  既看不到金额也没有确认。现与桌面 DownloadButton 同口径：真会扣费
 *  （price>0 且未购、非本人）时先弹确认，按钮上直接显示价格。 */

export function TorrentActionBarMount({
  torrentId,
  name,
  price,
  purchased,
  isOwner,
  labels,
}: {
  torrentId: number;
  name: string;
  price?: number;
  purchased?: boolean;
  isOwner?: boolean;
  labels: { fav: string; copy: string; download: string };
}) {
  const { dict, currency } = useI18n();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const charged = (price ?? 0) > 0 && !purchased && !isOwner;
  const download = async () => {
    const { api, ApiError } = await import("@/lib/api-client");
    setBusy(true);
    try {
      const data = await api.getBlob(
        `/api/v1/torrents/${torrentId}/download`,
      );
      const blob = new Blob([data], { type: "application/x-bittorrent" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${name}.torrent`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(dict.review.downloadStarted, { desc: name });
    } catch (e) {
      // W-21：裸 alert → toast.error（request_id 芯片可复制报障）
      // 文案走 apiErrorMessage 这一条口径（P-305）：后端把「该怎么办」写在
      // 信封 message 的标签尾巴上（下载权限已暂停 / 火花不足 / 种子未存档），
      // 直接抛 e.message 会把「参数校验失败: 」这层冗余标签一起摊给用户。
      toast.error(apiErrorMessage(dict, e), {
        requestId: e instanceof ApiError ? e.requestId : undefined,
      });
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success(dict.torrent.linkCopied);
    } catch {
      // 非安全上下文下 clipboard 不可用：明确告知而非静默
      toast.error(dict.review.copyFailed);
    }
  };
  const favorite = () => {
    // 收藏走心愿单关键词接口（与 WishlistButton 同源）；移动端复用
    // 桌面按钮所在行为——这里直接触发同接口的轻量封装
    import("@/lib/api-client").then(({ api }) => {
      api
        .post("/api/v1/wishlist", { keyword: name })
        .then(() => toast.success(dict.wishlist.addedOk))
        .catch((e) => toast.error(apiErrorMessage(dict, e)));
    });
  };
  // 付费时把金额直接摆到按钮上（此前只有一个 ⬇，用户看不到要扣多少）
  const priceTag = charged ? ` ${price}${currency}` : "";
  return (
    <>
      <TorrentMobileActionBar
        torrentId={torrentId}
        onDownload={() => (charged ? setAsk(true) : void download())}
        onFavorite={favorite}
        onCopyLink={copy}
        labels={{ ...labels, download: `${labels.download}${priceTag}` }}
      />
      <ConfirmDialog
        open={ask}
        onClose={() => setAsk(false)}
        onConfirm={() => {
          setAsk(false);
          void download();
        }}
        title={dict.torrents.download}
        message={dict.review.downloadWillCharge
          .replace("{n}", String(price ?? 0))
          .replace("{magic}", currency)}
        confirmLabel={dict.torrents.download}
        busy={busy}
      />
    </>
  );
}
