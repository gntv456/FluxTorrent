"use client";

/**
 * 后台「卡牌内容编辑」pane（2026-11-30 站长拍板破 admin-gacha 头注释
 * 「不做编辑器」例，范围仅限文案与上架位五项：art_asset/name/name_i18n/
 * enabled/sort）。稀有度与经济参数联动奖池档位权重（0533 逐卡展开），
 * 仍走 SQL/内容包，不在本 pane。
 * 列表 GET /admin/gacha/cards，保存 PUT /admin/gacha/cards/{id}
 * （CSRF 由 api-client 写前自动续期）。
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError } from "@/lib/api-client";

interface AdminCard {
  id: number;
  key: string;
  name: string;
  nameI18n: Record<string, string>;
  rarity: string;
  seriesValue: number | null;
  artAsset: string | null;
  enabled: boolean;
  sort: number;
}

const input =
  "w-full rounded border border-border bg-surface px-2 py-1.5 text-sm";

export function AdminGachaCards() {
  const [cards, setCards] = useState<AdminCard[]>([]);
  const [edit, setEdit] = useState<AdminCard | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [err, setErr] = useState(false);

  const load = useCallback(async () => {
    try {
      setCards(await api.get<AdminCard[]>("/api/v1/admin/gacha/cards"));
      setErr(false);
    } catch {
      setCards([]);
      setErr(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return cards;
    return cards.filter(
      (c) =>
        c.key.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q),
    );
  }, [cards, query]);

  const save = useCallback(async () => {
    if (!edit) return;
    setMsg(null);
    setBusy(true);
    try {
      await api.put(`/api/v1/admin/gacha/cards/${edit.id}`, {
        name: edit.name,
        nameI18n: edit.nameI18n,
        artAsset: edit.artAsset,
        enabled: edit.enabled,
        sort: edit.sort,
      });
      setMsg({ ok: true, text: `已保存 ${edit.key}` });
      await load();
    } catch (e) {
      setMsg({
        ok: false,
        text: e instanceof ApiError ? e.message : String(e),
      });
    } finally {
      setBusy(false);
    }
  }, [edit, load]);

  const i18nText = edit
    ? JSON.stringify(edit.nameI18n, null, 0)
    : "";

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold">卡牌内容（文案与上架位）</h3>
        <input
          className={input + " max-w-56"}
          placeholder="按 key/名称过滤"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className="text-xs text-muted">
          {shown.length} / {cards.length}
        </span>
      </div>
      {err && (
        <div className="card p-2 text-sm text-destructive">
          卡牌列表加载失败——检查权限或稍后重试
        </div>
      )}
      {msg && (
        <div className={`card p-2 text-sm ${msg.ok ? "" : "text-destructive"}`}>
          {msg.text}
        </div>
      )}
      <div className="flex flex-col gap-1 overflow-y-auto max-h-96 text-sm">
        {shown.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`flex items-center gap-3 rounded border px-3 py-1.5 ${
              edit?.id === c.id ? "border-primary" : ""
            }`}
            onClick={() => {
              // 切到另一张卡时清掉上一张的保存提示，否则「已保存 A」
              // 会跟着 B 的面板一起显示，看起来像 B 也存过了。
              setMsg(null);
              setEdit({ ...c });
            }}
          >
            <span className="text-xs text-muted w-24 shrink-0">{c.key}</span>
            <span className="text-xs w-10 shrink-0">{c.rarity}</span>
            <span className="truncate flex-1">{c.name}</span>
            {!c.enabled && (
              <span className="text-xs text-destructive">下架</span>
            )}
            {c.artAsset ? (
              <span className="text-xs text-muted">图✓</span>
            ) : (
              <span className="text-xs text-muted">图—</span>
            )}
          </button>
        ))}
      </div>
      {edit && (
        <form
          className="card flex flex-col gap-2 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="flex items-center gap-2 text-sm">
            <b>{edit.key}</b>
            <span className="text-xs text-muted">
              {edit.rarity} · 档位与经济走 SQL 不在此改
            </span>
          </div>
          <label className="flex flex-col gap-1 text-xs">
            名称
            <input
              className={input}
              value={edit.name}
              onChange={(e) => setEdit({ ...edit, name: e.target.value })}
              required
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            卡面外链（留空 = 回退符号 SVG；http(s) ≤300 字符）
            <input
              className={input}
              value={edit.artAsset ?? ""}
              onChange={(e) =>
                setEdit({ ...edit, artAsset: e.target.value || null })
              }
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            多语名 JSON（键 zh-CN/zh-TW/en/ja，值为字符串）
            <textarea
              // key 必须绑卡 id（2026-12-01 审计）：defaultValue 只在挂载时
              // 生效，不重挂的话切到另一张卡仍显示上一张的多语 JSON，
              // 一次 onBlur 就把 A 的译文写进 B。
              key={edit.id}
              className={input + " font-mono"}
              rows={2}
              defaultValue={i18nText}
              onBlur={(e) => {
                try {
                  setEdit({
                    ...edit,
                    nameI18n: JSON.parse(e.target.value || "{}"),
                  });
                  setMsg(null);
                } catch {
                  setMsg({ ok: false, text: "多语名 JSON 解析失败" });
                }
              }}
            />
          </label>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={edit.enabled}
                onChange={(e) =>
                  setEdit({ ...edit, enabled: e.target.checked })
                }
              />
              上架
            </label>
            <label className="flex items-center gap-1">
              排序
              <input
                className={input + " w-20"}
                inputMode="numeric"
                value={edit.sort}
                onChange={(e) =>
                  setEdit({ ...edit, sort: Number(e.target.value) || 0 })
                }
              />
            </label>
            <button className="btn btn-primary text-sm" disabled={busy}>
              保存
            </button>
            <button
              type="button"
              className="btn text-sm"
              onClick={() => setEdit(null)}
            >
              取消
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
