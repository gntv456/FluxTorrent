"use client";

import { usePathname, useRouter } from "next/navigation";
import { useSparkSync } from "@/lib/spark-event";

/**
 * 余额广播的统一消费者——挂在根 layout 一次，全站生效。
 *
 * 为什么不能只靠顶栏 chip 自己重读：
 *  - 顶栏数字可被站点开关 `topbar_spark_chip` 关掉。
 *  - 个人页等直接输出服务端余额，写后需要刷新 RSC。
 *  - 顶栏和首页各自持有余额状态，收到广播直接重读 `/me/spark`。
 */
export function SparkBridge() {
  const router = useRouter();
  const path = usePathname();
  useSparkSync(() => {
    // 首页自行回读余额和签到。整页刷新可能用副本旧值覆盖刚提交的结果。
    if (path !== "/") router.refresh();
  });
  return null;
}
