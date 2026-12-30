"use client";

/** 固定抽签页·类型与领取表单（0520 拆件守 300 行门禁）。
 *  主组件在 ./_inner.tsx。 */

import { useState } from "react";
import { BTN_MD_SKY, INPUT_CARD } from "@/lib/ui-classes";
import { fmt } from "@/i18n/config";

export type ListRow = {
  code: string;
  title: string;
  status: string;
  trigger: string;
  drawAt: string | null;
  ticketPrice: number;
  voided: boolean;
  joined: boolean;
};

export type Prize = {
  id: number;
  sortOrder: number;
  name: string;
  quantity: number;
  rewardKind: string;
  rewardConfig: Record<string, unknown>;
};

export type Detail = {
  code: string;
  title: string;
  intro: string;
  status: string;
  trigger: string;
  startsAt: string | null;
  drawAt: string | null;
  fallbackAt: string | null;
  threshold: number | null;
  ticketPrice: number;
  participants: number;
  joined: boolean;
  drawMeta: Record<string, unknown> | null;
  prizes: Prize[];
  myPrize: {
    winnerId: number;
    prizeName: string;
    slotNo: number;
    status: string;
    rewardKind: string;
    claimStatus: string | null;
    rejectReason: string | null;
    submission: Record<string, unknown> | null;
  } | null;
  winners: {
    username: string;
    prizeName: string;
    slotNo: number;
    position: number;
    status: string;
  }[];
};

export function statusKey(st: string): string {
  const map: Record<string, string> = {
    pending: "statusPending",
    fulfilled: "statusFulfilled",
    satisfied: "statusSatisfied",
    failed: "statusFailed",
    claimed: "statusClaimed",
  };
  return map[st] ?? "statusPending";
}

/** 只有自定义奖需要领取资料；approved 之后不能再改写审核结果。 */
export function claimFormVisible(
  p: Detail["myPrize"],
): p is NonNullable<Detail["myPrize"]> {
  return p?.rewardKind === "custom"
    && p.claimStatus !== "approved"
    && p.claimStatus !== "expired";
}

/** 自定义奖的状态口径与发放类奖不同，不能直接用 statusKey。 */
export function prizeStatusText(
  p: NonNullable<Detail["myPrize"]>,
  t: Record<string, string>,
): string {
  if (p.rewardKind !== "custom") {
    return t[statusKey(p.status)] ?? t.statusPending;
  }
  switch (p.claimStatus) {
    case "approved":
      return t.claimApproved;
    case "pending_review":
      return t.claimSubmitted;
    case "rejected":
      return fmt(t.claimRejected, { reason: p.rejectReason ?? "" });
    case "expired":
      return t.claimExpired;
    default:
      return t.claimToSubmit;
  }
}

type ClaimField = { key: string; label?: string; required?: boolean };

export function ClaimForm(props: {
  t: Record<string, string>;
  busy: boolean;
  onSubmit: (fields: Record<string, unknown>) => void;
  submission: Record<string, unknown> | null;
  config?: Record<string, unknown>;
}) {
  const schema = props.config?.fields;
  const fields = Array.isArray(schema)
    ? schema.filter((f): f is ClaimField =>
        !!f && typeof f === "object" &&
        typeof (f as ClaimField).key === "string" &&
        !!(f as ClaimField).key.trim())
    : [];
  const [text, setText] = useState(() =>
    props.submission ? JSON.stringify(props.submission, null, 2) : "");
  const [invalid, setInvalid] = useState(false);
  const label = props.t.claimTitle;
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (props.busy) return;
    if (fields.length) {
      const data = new FormData(e.currentTarget);
      props.onSubmit(Object.fromEntries(fields.map(f =>
        [f.key, String(data.get(f.key) ?? "").trim()])));
      return;
    }
    let values: unknown;
    try {
      values = text.trim() ? JSON.parse(text) : {};
    } catch {
      setInvalid(true);
      return;
    }
    if (!values || typeof values !== "object" || Array.isArray(values)) {
      setInvalid(true);
      return;
    }
    props.onSubmit(values as Record<string, unknown>);
  }
  return (
    <form className="mt-3" onSubmit={submit}>
      <h3 className="text-sm font-bold">{label}</h3>
      {fields.length ? fields.map(f => (
        <label key={f.key} className="mt-2 block text-sm">
          {typeof f.label === "string" && f.label ? f.label : f.key}
          {f.required && <span aria-hidden="true"> *</span>}
          <input
            name={f.key}
            required={!!f.required}
            pattern={f.required ? ".*\\S.*" : undefined}
            disabled={props.busy}
            defaultValue={String(props.submission?.[f.key] ?? "")}
            maxLength={500}
            className={INPUT_CARD + " mt-1 w-full"}
          />
        </label>
      )) : (
        <textarea
          aria-label={label}
          className={INPUT_CARD + " mt-1 h-20 w-full text-sm"}
          placeholder='{"field": "value"}'
          disabled={props.busy}
          value={text}
          onChange={e => { setText(e.target.value); setInvalid(false); }}
        />
      )}
      {invalid && <p role="alert">{props.t.claimInvalidJson}</p>}
      <button
        type="submit"
        className={BTN_MD_SKY + " mt-2 w-full"}
        disabled={props.busy}
      >
        {props.submission ? props.t.claimResubmit : props.t.claimSubmit}
      </button>
    </form>
  );
}
