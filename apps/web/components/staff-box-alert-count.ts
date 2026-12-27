"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api-client";

/** 系统告警页签数字（IA v2.2）。
 *
 *  口径 = 待处理系统告警数（permission 非空且 alert_state=0，0582），两个来源
 *  同源同数：
 *    ① 垫底：挂载时读 /me/badges.staff.alerts——与顶栏红点是同一个
 *       数。告警视图懒挂载，没点开过就没有列表 total；值班员一进信箱
 *       就该看到「有几条待处理」，否则只剩顶栏一个不带数字的红点。
 *    ② 精确：告警视图从列表 X-Total-Count 回传（回调必须引用稳定——
 *       子视图把它放进 useCallback 依赖，内联箭头会让父组件每次重渲染
 *       都重拉一遍告警列表；实测连发 3 次）。
 *  子视图回传 null = 当前不是缺省口径（已归档/全部/选了分类），保留
 *  已有数字不清空：页签数字的语义是「待处理数」，不随子筛选变。 */
export function useAlertTabCount() {
  const [total, setTotal] = useState<number | null>(null);
  useEffect(() => {
    api
      .get<{ staff: { alerts?: number } | null }>("/api/v1/me/badges")
      .then((b) => {
        const n = b?.staff?.alerts;
        if (typeof n === "number") setTotal((prev) => prev ?? n);
      })
      .catch(() => {});
  }, []);
  const onExact = useCallback(
    (n: number | null) => setTotal(n ?? ((prev: number | null) => prev)),
    [],
  );
  return { alertTotal: total, onAlertTotal: onExact };
}
