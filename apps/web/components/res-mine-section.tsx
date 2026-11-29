"use client";

/**
 * 拯救区「我的复活任务」标签内容（2026-11-29 标签化拆出，折叠岛退役）：
 * 服务端取数改由 RSC 页传入；本件只做取数后渲染——读失败显式报错，
 * 不演成空表（P-314 口径）。
 */
import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { EmptyState } from "@/components/ui/empty-state";
import {
  ResurrectionMine,
  type MineRow,
} from "@/components/resurrection-mine";

export function ResMineSection() {
  const { dict } = useI18n();
  const [mine, setMine] = useState<MineRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api
      .get<MineRow[]>("/api/v1/resurrections/mine")
      .then(setMine)
      .catch(() => setFailed(true));
  }, []);
  if (failed) {
    return (
      <div className="py-8">
        <EmptyState icon="info" title={dict.common.loadFailed} compact />
      </div>
    );
  }
  return <ResurrectionMine mine={mine} />;
}
