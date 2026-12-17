import { nameChips } from "@/lib/release-name";
import { Badge } from "@/components/ui/badge";

/**
 * 种子行的技术规格胶囊（资源库列表 / 手机行卡片共用）。
 *
 * 编码身份此前只藏在标题字符串里（`…2026-10-28.1080p.WEB-DL.x264-FLUX`），
 * 用户得自己读发布名；这里把它拆成可扫读的分色胶囊，与作品页的种子行
 * 同一套解析（`lib/release-name.ts`）和同一套样式类（`works.css` 的
 * `.wk-c*`）——同一颗种子在两处显示相同规格。
 *
 * 字幕文案走 `dict.works.chipSubs`（四语齐），不新增字典键。
 */
export function TorrentSpecs({
  name,
  subsLabel,
  max = 5,
}: {
  name: string;
  subsLabel: string;
  /** 最多渲染几枚（手机行卡片传 3）；超出不渲染——不猜、不截断文字 */
  max?: number;
}) {
  const chips = nameChips(name, subsLabel);
  if (chips.length === 0) return null;
  return (
    <span className="torrents-specs">
      {chips.slice(0, max).map((c) => (
        <Badge key={c.cls + c.text} size="lg" className={c.cls}>
          {c.text}
        </Badge>
      ))}
    </span>
  );
}
