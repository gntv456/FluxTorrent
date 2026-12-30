"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, isRetryableNetError } from "@/lib/api-client";
import { clientUuid } from "@/lib/client-uuid";
import type {
  BankDeposit, BankInterestRecord, BankLoanHistoryItem, BankOverview,
} from "@/lib/data";
import { toast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/client";

// 与空数组区分：总览失败时子表不能掩盖错误，子表失败时其余功能仍可用。
async function read<T>(path: string) {
  try {
    return await api.get<T>(`/api/v1/bank/${path}`);
  } catch {
    return null;
  }
}

async function snapshot() {
  const [ov, deposits, loanHistory, interest] = await Promise.all([
    read<BankOverview>("overview"),
    read<BankDeposit[]>("deposits"),
    read<BankLoanHistoryItem[]>("loans"),
    read<BankInterestRecord[]>("interest/records"),
  ]);
  return { ov, deposits, loanHistory, interest };
}

export function useBankData() {
  const { dict } = useI18n();
  const [data, setData] = useState<Awaited<ReturnType<typeof snapshot>>>();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const keys = useRef(new Map<string, string>());

  // 同一笔存取/还款在网络异常后重试必须沿用请求键。
  async function transfer<T>(
    path: string,
    body: { amount?: number; term_days?: number },
  ) {
    const signature = `${path}:${body.amount ?? ""}:${body.term_days ?? ""}`;
    const key = keys.current.get(signature) ?? clientUuid();
    keys.current.set(signature, key);
    const result = await api.post<T>(`/api/v1/bank/${path}`, {
      ...body, idempotency_key: key,
    });
    keys.current.delete(signature);
    return result;
  }

  const act = useCallback(async (write?: () => Promise<string>) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      if (write) {
        try {
          toast.success(await write());
        } catch (e) {
          const apiErr = e instanceof ApiError ? e : null;
          toast.error(apiErr?.message || dict.common.networkError, {
            requestId: apiErr?.requestId,
          });
          if (!isRetryableNetError(e)) return;
        }
      }
      setData(await snapshot());
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, [dict.common.networkError]);
  useEffect(() => { void act(); }, [act]);

  return { data, busy, act, transfer };
}
