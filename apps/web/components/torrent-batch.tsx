"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiErrorMessage, useI18n } from "@/i18n/client";
import { api, ApiError } from "@/lib/api-client";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

/**
 * 列表页批量下载（阶段三「最强」：UNIT3D 都没有的能力）。
 *
 * 状态不引状态库：复选框把选中态留在 DOM，操作条订阅 `batch-change` 事件
 * 读 `input.batch-ck:checked` —— 与 hotkeys 同一套「server 渲染 + DOM 协作」思路，
 * 避免为一次多选引入 context/全局 store。
 *
 * 下载走同源 `/api/v1/...`（Next rewrites 代理，HttpOnly cookie 自动携带），
 * 拿到 zip 二进制后用 object URL 触发浏览器下载。
 */

/** 每行的选择框（值 = 种子 id），供 TorrentTr 渲染 */
export function BatchCheckbox({ id }: { id: number }) {
  return (
    <input
      type="checkbox"
      className="batch-ck"
      data-batch-id={id}
      aria-label={`select-${id}`}
      onChange={() =>
        document.dispatchEvent(new CustomEvent("batch-change"))
      }
    />
  );
}

/** 表头全选：作用于当前页全部 `.batch-ck` */
export function BatchCheckAll() {
  const { dict } = useI18n();
  return (
    <input
      type="checkbox"
      className="batch-all"
      aria-label={dict.torrents.batchSelectAll}
      title={dict.torrents.batchSelectAll}
      onChange={(e) => {
        const on = e.currentTarget.checked;
        for (const el of document.querySelectorAll<HTMLInputElement>(
          "input.batch-ck",
        )) {
          el.checked = on;
        }
        document.dispatchEvent(new CustomEvent("batch-change"));
      }}
    />
  );
}

/** 批量操作条：仅在有选中项时出现 */
export function TorrentBatchBar() {
  const { dict, currency } = useI18n();
  const t = dict.torrents;
  const [ids, setIds] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [quote, setQuote] = useState<Record<string, number> | null>(null);
  const selection = useRef(0);
  const failure = (e: unknown) =>
    e instanceof ApiError ? apiErrorMessage(dict, e) : dict.common.networkError;

  const sync = useCallback(() => {
    selection.current += 1;
    setQuote(null);
    setMsg(null);
    const checked = document.querySelectorAll<HTMLInputElement>(
      "input.batch-ck:checked",
    );
    const all = document.querySelector<HTMLInputElement>("input.batch-all");
    if (all) {
      const total = document.querySelectorAll("input.batch-ck").length;
      all.checked = checked.length > 0 && checked.length === total;
      all.indeterminate = checked.length > 0 && checked.length < total;
    }
    setIds(Array.from(new Set(
      Array.from(checked)
        .map((el) => Number(el.dataset.batchId))
        .filter((n) => Number.isSafeInteger(n) && n > 0),
    )));
  }, []);

  useEffect(() => {
    document.addEventListener("batch-change", sync);
    // 表格由 RSC 渲染，可能晚于本组件挂载 → 挂载后再同步一次
    sync();
    return () => document.removeEventListener("batch-change", sync);
  }, [sync]);

  const clear = () => {
    for (const el of document.querySelectorAll<HTMLInputElement>(
      "input.batch-ck",
    )) {
      el.checked = false;
    }
    document.dispatchEvent(new CustomEvent("batch-change"));
  };

  async function download() {
    if (!ids.length || busy) return;
    const current = selection.current;
    setBusy(true);
    setMsg(null);
    try {
      const priced = (await api.post<{
        prices: Record<string, number>;
      }>("/api/v1/torrents/batch-download", { quote_ids: ids })).prices;
      if (current !== selection.current) return;
      if (!priced || typeof priced !== "object" || Array.isArray(priced) ||
        Object.entries(priced).some(([key, price]) =>
          !ids.includes(Number(key)) || !Number.isSafeInteger(price) ||
          price < 0,
        )) {
        setMsg(dict.readState.failDesc);
        return;
      }
      setQuote(priced);
    } catch (e) {
      if (current === selection.current) setMsg(failure(e));
    } finally {
      setBusy(false);
    }
  }

  async function confirmDownload() {
    if (!ids.length || busy || !quote) return;
    const current = selection.current;
    setBusy(true);
    setMsg(null);
    try {
      // 走统一客户端：POST 必须带 x-csrf-token（缺则 csrf_mw 直接 403/2003）
      const r = await api.postBlob("/api/v1/torrents/batch-download", {
        ids,
        expected_prices: quote,
      });
      const url = URL.createObjectURL(new Blob([r.data]));
      const a = document.createElement("a");
      a.href = url;
      // 按**实际拿到的件数**起名（旧的按请求数：选 2 拿 1 也写 2items）
      a.download = `fluxtorrent-${ids.length - r.skipped}items.zip`;
      a.click();
      URL.revokeObjectURL(url);
      if (current === selection.current) clear();
      if (r.skipped > 0) {
        setMsg(t.batchSkipped.replace("{n}", String(r.skipped)));
      }
    } catch (e) {
      // 原因走 apiErrorMessage（P-305）：CSRF / 未登录 / 限流各有其名
      setMsg(failure(e));
    } finally {
      setQuote(null);
      setBusy(false);
    }
  }

  if (ids.length === 0) {
    return msg ? <p role="status">{msg}</p> : null;
  }
  return (
    <>
      <div className="tsb-batch" role="status">
        <span className="num tsb-batch__n">
          {t.batchSelected.replace("{n}", String(ids.length))}
        </span>
        <button
          type="button"
          className="tsb-batch__go"
          disabled={busy}
          onClick={download}
        >
          {busy ? "…" : t.batchDownload}
        </button>
        <button type="button" className="tsb-batch__clear" onClick={clear}>
          {t.batchClear}
        </button>
        {msg && <span className="tsb-batch__msg">{msg}</span>}
      </div>
      <ConfirmDialog
        open={quote !== null}
        busy={busy}
        onClose={() => setQuote(null)}
        onConfirm={() => void confirmDownload()}
        title={t.batchDownload}
        message={t.batchConfirm.replace(
          "{n}",
          Object.values(quote ?? {}).reduce((a, n) => a + n, 0)
            .toLocaleString(),
        ).replace("{magic}", currency)}
        confirmLabel={t.batchDownload}
      />
    </>
  );
}
