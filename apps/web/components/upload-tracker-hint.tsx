"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { Icon } from "@/components/icons";
import { toast } from "@/components/ui/toast";

interface TrackerInfo {
  announce: string;
  fallbacks?: string[];
}

/** 发布页「制种提示」：展示本人 Tracker（含 passkey）并支持一键复制。
 *  与 .torrent 下载共用 /api/v1/tracker-info 的组装口径；取数失败时
 *  静默不显示——次要提示不阻断发布表单。 */
export function UploadTrackerHint() {
  const { dict } = useI18n();
  const [announce, setAnnounce] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .get<TrackerInfo>("/api/v1/tracker-info")
      .then((r) => {
        if (alive && r.announce) setAnnounce(r.announce);
      })
      .catch(() => {
        // 次要提示：取不到就不显示，不阻断发布表单
      });
    return () => {
      alive = false;
    };
  }, []);

  if (!announce) return null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(announce);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error(dict.review.copyFailed);
    }
  }

  return (
    <div className="up-tracker">
      <p className="up-tracker__text">
        <Icon name="info" size={16} className="up-tracker__icon" />
        <span>
          <strong>{dict.upload.trackerHintLead}</strong>
          {dict.upload.trackerHint}{" "}
          <code className="up-tracker__url">{announce}</code>
        </span>
      </p>
      <button type="button" className="up-tracker__copy" onClick={copy}>
        {copied ? dict.ui.copied : dict.upload.trackerCopy}
      </button>
    </div>
  );
}
