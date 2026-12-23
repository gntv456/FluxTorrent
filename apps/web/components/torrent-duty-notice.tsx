import Link from "next/link";
import type { Dict } from "@/i18n/zh-CN";
import { Badge } from "@/components/ui/badge";
import { FoldMobile } from "@/components/fold-mobile";
import { reportComposeHref } from "@/lib/mail-redirect";

/** PM2-1：下载前风险告知。PT 新用户最容易在「不知道 H&R」的情况下
 *  下载后删种而受罚；本卡把 obligations 前置到决策点，并给出求助入口。
 *  纯展示 + 站内链接，不新增请求、不改任何后端语义。
 *
 *  2026-12-06 站长拍板「显示重点内容」：手机端（<768）收成一行——
 *  促销徽标 + 「举报」常显；H&R 两条细则与另两个链接交给 FoldMobile
 *  （手机默认收起、桌面恒开，与详情页分区同范式）。
 *  **举报入口不进折叠**：它是治理动作，埋起来等于没有。 */
export function TorrentDutyNotice({
  dict,
  torrentId,
  promotionLabel,
}: {
  dict: Dict;
  torrentId: number;
  promotionLabel: string;
}) {
  const u = dict.uxOpt;
  return (
    <aside className="ux-duty" aria-label={u.dutyTitle}>
      <div className="ux-duty__bar">
        <p className="ux-duty__promo">
          <span>{u.dutyPromoLabel}</span>
          <Badge tone="brand" size="sm">{promotionLabel}</Badge>
        </p>
        <Link
          className="ux-duty__report"
          href={reportComposeHref("torrent", torrentId)}
          data-ux-event="report_open"
          data-ux-label="torrent-detail"
        >
          {u.reportTorrent} ›
        </Link>
      </div>
      <FoldMobile title={u.dutyTitle} id="ux-duty-title">
        <ul className="ux-duty__list">
          <li>{u.dutyHr}</li>
          <li>{u.dutyKeep}</li>
        </ul>
        <div className="ux-duty__links">
          <Link
            href="/help#survival"
            data-ux-event="guide_open"
            data-ux-label="torrent-duty"
          >
            {u.dutyLink} ›
          </Link>
          <Link href="/myhr">{u.dutyMyhr} ›</Link>
        </div>
      </FoldMobile>
    </aside>
  );
}
