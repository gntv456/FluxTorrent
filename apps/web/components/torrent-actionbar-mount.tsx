"use client";

import { useTorrentDownload } from "@/components/use-torrent-download";
import { TorrentMobileActionBar } from "@/components/torrent-mobile-actionbar";
import { toast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/client";

/** 详情页移动操作条客户端壳（M3）：把桌面 DownloadButton 的下载逻辑
 *  （blob 保存，含付费扣费提示）与收藏/复制链接触到 44px 底条上。
 *  下载复用 /api/v1/torrents/{id}/download 的 blob 流（与桌面同一接口、
 *  同一 Bearer 凭证）；只分享详情地址，排除编辑状态和页内定位。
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
  labels: { copy: string; download: string };
}) {
  const { dict, currency } = useI18n();
  const { busy, download, dialog } = useTorrentDownload(
    torrentId, name, { price, purchased, is_owner: isOwner },
  );
  const charged = (price ?? 0) > 0 && !purchased && !isOwner;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/torrent/${torrentId}`,
      );
      toast.success(dict.torrent.linkCopied);
    } catch {
      // 非安全上下文下 clipboard 不可用：明确告知而非静默
      toast.error(dict.review.copyFailed);
    }
  };
  // 付费时把金额直接摆到按钮上。
  const priceTag = charged ? ` ${price}${currency}` : "";
  return (
    <>
      <TorrentMobileActionBar
        torrentId={torrentId}
        onDownload={download}
        busy={busy}
        onCopyLink={copy}
        labels={{ ...labels, download: `${labels.download}${priceTag}` }}
      />
      {dialog}
    </>
  );
}
