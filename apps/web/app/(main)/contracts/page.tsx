import "@/app/styles/pt-tasks.css";
import Link from "next/link";
import { api } from "@/lib/api-client";
import { getDict } from "@/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { ReadState } from "@/components/ui/read-state";
import { ContractSignBoard, type OpenContract } from "./_parts/sign-board";
import { ContractHistory } from "./_parts/history";
import { openOfThisMonth } from "./_parts/open-of-month";

export const dynamic = "force-dynamic";

interface Tier {
  kind: string;
  label: string;
  target: number;
  reward: number;
  penalty: number;
  sort: number;
}

interface TiersResp {
  enabled: boolean;
  eligible: boolean;
  progress: null | {
    kind: string;
    target: number;
    current: number;
    recorded: number;
  };
  tiers: Tier[];
}

interface MineRow {
  id: number;
  kind: string;
  month: string;
  target: number;
  achieved: number;
  status: string;
  reward: number;
  penalty: number;
  auto_renew: boolean;
  missed_streak: number;
}

/** 月度做种契约（0424 后端 / 0498 前端收口）：档位签约 + 当月进度 + 历史。
 *  此前后端三端点完整但前端零调用——用户无法签约、不知存在（产品体检
 *  2026-11-18 A1「有后端无前端」头号断档）。本页一次收口三口。 */
export default async function ContractsPage() {
  const { dict } = await getDict();
  const t = dict.contracts;
  let tiers: TiersResp | null = null;
  let mine: MineRow[] | null = null;
  try {
    [tiers, mine] = await Promise.all([
      api.get<TiersResp>("/api/v1/contracts/tiers"),
      api.get<MineRow[]>("/api/v1/contracts/mine"),
    ]);
  } catch {
    tiers = null;
    mine = null;
  }
  // 当月进行中的契约（做种、发布各至多一份：同类型同月唯一）。
  // 按月筛的原因见 open-of-month.ts：只看 status 会把上月未结算的行
  // 也算进来，整类档位被锁死。
  const open: OpenContract[] = openOfThisMonth(mine, new Date()).map((r) => ({
    kind: r.kind,
    target: r.target,
    auto_renew: r.auto_renew,
  }));
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        eyebrow={`${dict.my.title} / ${t.title}`}
        title={t.title}
        sub={t.sub}
      />
      <nav className="pt-context" aria-label={t.title}>
        <Link href="/my/torrentlist">{dict.mytl.tabSeeding}</Link>
        <Link href="/my/torrentlist?kind=uploads">{dict.mytl.tabUploads}</Link>
        <Link href="/myhr">{dict.myhr.title}</Link>
      </nav>
      <ReadState failed={tiers === null} dict={dict} emptyTitle={t.empty}>
        {tiers && (
          <ContractSignBoard tiers={tiers} open={open} dict={dict} />
        )}
        {mine && <ContractHistory rows={mine} dict={dict} />}
      </ReadState>
    </div>
  );
}
