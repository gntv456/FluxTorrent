"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";

/** null URL 表示当前工具不需要此数据；切工具、重试后丢弃迟到的响应。 */
export function useAdminRead<T>(url: string | null) {
  const [value, setValue] = useState<T>();
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const retry = useCallback(() => setVersion(n => n + 1), []);
  useEffect(() => {
    let live = true;
    setValue(undefined);
    setFailed(false);
    if (url) api.get<T>(url).then(v => {
      if (!live) return;
      if (v == null) setFailed(true);
      else setValue(v);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [url, version]);
  return { value, failed, retry, loading: !!url && !failed && value == null };
}

export function AdminReadStatus({ failed, retry, label }: {
  failed: boolean; retry: () => void; label?: string;
}) {
  const { dict } = useI18n();
  return (
    <div role={failed ? "alert" : "status"} aria-busy={!failed}
      className="brand-panel flex flex-wrap items-center gap-2 p-3 text-sm">
      {label && <b>{label}</b>}
      {failed ? dict.common.loadFailed : dict.common.loading}
      {failed && (
        <button className="ui-btn ui-btn--secondary" onClick={retry}>
          {dict.common.retry}
        </button>
      )}
    </div>
  );
}
