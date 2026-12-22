"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, ApiError, hasSessionCookie } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { FrameShop } from "@/components/plugins";
import { StatePanel } from "@/components/ui/state-panel";
import { SkeletonRows } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/ui/page-header";

/** 头像挂件（avatar_frame 插件复刻）：佩戴/更换头像挂件，付费件扣魔力 */
export default function AvatarFramesPage() {
  const { dict, currency } = useI18n();
  const [me, setMe] = useState<{
    id: number;
    avatar_frame_id: number | null;
  } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // 挂载门控（同 /my-spark）：hasSessionCookie() 在渲染期读 document.cookie，
  // SSR 恒 false → 服务端直接出 FrameShop，客户端首帧却是骨架，
  // 两棵树不同 → React #418。
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!hasSessionCookie()) return;
    api
      .get<{ id: number; avatar_frame_id: number | null }>("/api/v1/me")
      .then(setMe)
      .catch((e) =>
        setErr(e instanceof ApiError ? e.message : dict.common.loadFailed),
      );
  }, [dict]);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        eyebrow={`${dict.my.title} / ${dict.frames.title}`}
        title={dict.frames.title}
        sub={
          <>
            {dict.frames.subtitle.replace("{magic}", currency)}{" "}
            {/* 与本页重叠的完整装扮中心（2026-12-22 IA 优化）：两处都在卖
                头像框（同一批 frame_id），这里给出通往动态头像/彩虹 ID 的出口 */}
            <Link href="/dressup" className="text-link underline">
              {dict.dressup.title} →
            </Link>
          </>
        }
      />
      {/* A3 四态：错误占位（ErrorPanel）而非裸段落；未登录=直通商店 */}
      <StatePanel
        loading={mounted && hasSessionCookie() && me === null && err === null}
        error={err}
        loadingFallback={<SkeletonRows rows={3} height={120} />}
      >
        <FrameShop
          current={me?.avatar_frame_id ?? null}
          onChange={(id) =>
            setMe((m) => (m ? { ...m, avatar_frame_id: id } : m))
          }
        />
      </StatePanel>
    </div>
  );
}
