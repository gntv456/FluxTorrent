"use client";

/**
 * 新建奖品（后台写侧）。
 *
 * 从 admin-arcade-items 拆出：目录表负责「改已有」，这里负责「造新的」——
 * 两件事的校验面不同（新建要管 key 唯一与初值，编辑要管跨池 EV 回查），
 * 叠在一个文件里既看不清也会撞行数上限。
 *
 * 走的是同一个 upsert 端点：站长给一件新虚拟奖品定价是正常动作，
 * 所以 anchor_src 记 `declared`（运营自估），服务端保存时仍会按新值
 * 跨池回查 EV，不合法整体回滚 —— 可配不等于没闸。
 * 表单收进 Modal：平时只留一个「新建奖品」按钮，点开才填，关闭即重置。
 */

import { useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import { api, ApiError } from "@/lib/api-client";
import { Modal } from "@/components/modal";

interface Draft {
  key: string;
  name: string;
  kind: string;
  anchor: number;
  icon: string;
  per_user: number;
  stock: number;
  unlimited: boolean;
  use_kind: string;
  use_ref: string;
}

const EMPTY: Draft = {
  key: "",
  name: "",
  kind: "cosmetic",
  anchor: 0,
  icon: "🎁",
  per_user: 5,
  stock: 0,
  unlimited: true,
  use_kind: "collect",
  use_ref: "",
};

const CELL =
  "w-full rounded-[var(--r-sm)] border border-line " +
  "bg-[var(--surface-card)] px-1.5 py-1 text-xs";

const BTN =
  "rounded-full border border-line px-3 py-1 text-xs " +
  "font-bold disabled:opacity-50";

const FIELD_GRID = "grid gap-2 sm:grid-cols-3";

export function AdminArcadeItemsNew({
  onCreated,
  busy,
}: {
  onCreated: (key: string) => void;
  busy: boolean;
}) {
  const { dict } = useI18n();
  const t = dict.adminArcade.items;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [msg, setMsg] = useState<string | null>(null);
  const [busySelf, setBusySelf] = useState(false);
  const busyRef = useRef(false);

  function openNew() {
    if (busyRef.current || busy) return;
    setDraft({ ...EMPTY });
    setMsg(null);
    setOpen(true);
  }

  function close() {
    if (busyRef.current) return;
    setOpen(false);
    setDraft({ ...EMPTY });
    setMsg(null);
  }

  async function create() {
    if (busyRef.current || busy) return;
    busyRef.current = true;
    setBusySelf(true);
    setMsg(null);
    try {
      await api.post("/api/v1/admin/arcade/items", {
        ...draft,
        anchor_src: draft.anchor > 0 ? "declared" : "n/a",
        enabled: true,
      });
    } catch (err) {
      busyRef.current = false;
      setBusySelf(false);
      setMsg(err instanceof ApiError ? err.message : t.saveFail);
      return;
    }
    const key = draft.key;
    busyRef.current = false;
    setBusySelf(false);
    setOpen(false);
    setDraft({ ...EMPTY });
    setMsg(null);
    onCreated(key);
  }

  return (
    <>
      <button
        type="button"
        className="brand-button"
        aria-haspopup="dialog"
        disabled={busy || busySelf}
        onClick={openNew}
      >
        {t.newTitle}
      </button>
      <Modal open={open} onClose={close} title={t.newTitle}>
        <div className="cmgmt-form">
          {msg && (
            <p
              role="alert"
              className={
                "rounded-[var(--r-md)] bg-[var(--sun-soft)] p-3 " +
                "text-sm text-ink"
              }
            >
              {msg}
            </p>
          )}

          <div className={FIELD_GRID}>
            <label>
              key
              <input
                className={CELL}
                placeholder="key"
                data-autofocus
                value={draft.key}
                onChange={(e) =>
                  setDraft({ ...draft, key: e.target.value })
                }
              />
            </label>
            <label>
              {t.colName}
              <input
                className={CELL}
                placeholder={t.colName}
                value={draft.name}
                onChange={(e) =>
                  setDraft({ ...draft, name: e.target.value })
                }
              />
            </label>
            <label>
              {t.colKind}
              <select
                className={CELL}
                value={draft.kind}
                onChange={(e) =>
                  setDraft({ ...draft, kind: e.target.value })
                }
              >
                {(["economic", "voucher", "cosmetic"] as const).map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t.colIcon}
              <input
                className={CELL}
                placeholder={t.colIcon}
                value={draft.icon}
                onChange={(e) =>
                  setDraft({ ...draft, icon: e.target.value })
                }
              />
            </label>
            <label>
              {t.colAnchor}
              <input
                type="number"
                className={CELL + " text-right"}
                placeholder={t.colAnchor}
                value={draft.anchor}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    anchor: Number(e.target.value) || 0,
                  })
                }
              />
            </label>
            <label>
              {t.colPerUser}
              <input
                type="number"
                className={CELL + " text-right"}
                placeholder={t.colPerUser}
                value={draft.per_user}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    per_user: Number(e.target.value) || 1,
                  })
                }
              />
            </label>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <label className="w-full sm:w-52">
              {t.colUse}
              <select
                className={CELL}
                value={draft.use_kind}
                onChange={(e) =>
                  setDraft({ ...draft, use_kind: e.target.value })
                }
              >
                <option value="collect">{t.useCollect}</option>
                <option value="spark">{t.useSpark}</option>
                <option value="sku">{t.useSku}</option>
                <option value="game">{t.useGame}</option>
                <option value="resub">{t.useResub}</option>
              </select>
            </label>
            {draft.use_kind === "sku" && (
              <label className="w-full sm:w-40">
                {t.colUseRef}
                <input
                  className={CELL}
                  placeholder={t.colUseRef}
                  value={draft.use_ref}
                  onChange={(e) =>
                    setDraft({ ...draft, use_ref: e.target.value })
                  }
                />
              </label>
            )}
            <div className="flex min-h-10 items-center gap-2">
              <input
                id="arcade-new-item-unlimited"
                type="checkbox"
                className="h-4 w-4"
                style={{
                  minHeight: 0,
                  padding: 0,
                  border: 0,
                  background: "transparent",
                }}
                checked={draft.unlimited}
                onChange={(e) =>
                  setDraft({ ...draft, unlimited: e.target.checked })
                }
              />
              <label htmlFor="arcade-new-item-unlimited">
                {t.colUnlimited}
              </label>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="brand-button"
              disabled={busy || busySelf || !draft.key.trim()}
              onClick={() => void create()}
            >
              {busySelf ? t.saving : t.create}
            </button>
            <button
              type="button"
              className={BTN}
              disabled={busy || busySelf}
              onClick={close}
            >
              {dict.common.cancel}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
