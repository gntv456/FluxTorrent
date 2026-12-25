"use client";

import { avatarFrameStyle, FrameImageOverlay } from "@/lib/format";
import { useI18n } from "@/i18n/client";
import type { FrameRow } from "./admin-props-shared";

/** 头像框库列表（从 admin-props-frames.tsx 拆出，守住行数与行宽门禁）。 */
export function FramesTable({
  frames,
  busy,
  onEdit,
  onDel,
}: {
  frames: FrameRow[];
  busy: boolean;
  onEdit: (f: FrameRow) => void;
  onDel: (id: number) => void;
}) {
  const { dict } = useI18n();
  const at = dict.adminProps;
  return (
    <table className="nexus-table text-xs">
      <thead>
        <tr>
          <th scope="col" className="colhead">{at.thId}</th>
          <th scope="col" className="colhead">{at.thPreview}</th>
          <th scope="col" className="colhead">{at.thName}</th>
          <th scope="col" className="colhead">{at.thPrice}</th>
          <th scope="col" className="colhead">{at.thSort}</th>
          <th scope="col" className="colhead">{at.thWorn}</th>
          <th scope="col" className="colhead">{at.thStyle}</th>
          <th scope="col" className="colhead text-right">{at.thAction}</th>
        </tr>
      </thead>
      <tbody>
        {frames.map((f) => (
          <tr key={f.id}>
            <td className="num">{f.id}</td>
            <td>
              <span
                className="avatar-frame-demo relative"
                style={f.image_url ? undefined : avatarFrameStyle(f.css)}
                aria-hidden
              >
                🙂
                <FrameImageOverlay url={f.image_url} />
              </span>
            </td>
            <td className="font-bold">{f.name}</td>
            <td className="num">{f.price}</td>
            <td className="num">{f.sort}</td>
            <td className="num">{f.worn_count}</td>
            <td className="max-w-[220px] truncate font-mono">
              {f.image_url ? `${at.imgPrefix} ${f.image_url}` : f.css}
            </td>
            <td className="text-right">
              <button
                type="button"
                className="cmgmt-act"
                onClick={() => onEdit(f)}
              >
                {at.edit}
              </button>
              <button
                type="button"
                className="cmgmt-act cmgmt-act--danger"
                disabled={busy}
                onClick={() => onDel(f.id)}
              >
                {at.del}
              </button>
            </td>
          </tr>
        ))}
        {frames.length === 0 && (
          <tr>
            <td colSpan={8} className="py-6 text-center text-sub">
              {at.framesEmpty}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}
