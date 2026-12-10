import { getDict } from "@/i18n/server";
import { rawFetchHelpers } from "@/lib/api-client";
import { fmt } from "@/i18n/config";
import { PageHeader } from "@/components/ui/page-header";
import { FoldMobile } from "@/components/fold-mobile";
import { ReadState } from "@/components/ui/read-state";
import {
  codesLine,
  groupEndpoints,
  paramsLine,
  unwrapSpec,
  type Endpoint,
} from "@/lib/openapi-groups";

export const dynamic = "force-dynamic";

/**
 * 开放 API 文档（0283 P2）：直挂 openapi.json 的只读浏览页。
 * 不引外域 CDN（CSP script-src 'self' 且离线部署友好）——按 tag 分组成
 * 端点表，右上角链接直指 JSON 源文件。
 */

function MethodBadge({ method }: { method: string }) {
  const cls = `apidocs-badge apidocs-badge--${method.toLowerCase()}`;
  return <span className={cls}>{method}</span>;
}

interface Spec {
  title: string;
  version: string;
  groups: { tag: string; items: Endpoint[] }[];
  total: number;
  failed: boolean;
}

/** openapi.json 也走全站统一的 ok() 信封 ⇒ 规范本体在 `data` 里。
 *
 *  旧写法读的是 `json.paths` / `json.info`：信封下这两个键恒为 undefined，
 *  于是现网 163 个 operation 被算成 0 个，整页只剩一句「API 暂不可达」。
 *  拆出去的 unwrapSpec + groupEndpoints（lib/openapi-groups.ts）由
 *  tests/openapi-envelope.test.ts 钉住「带信封 / 不带信封 / 非动词键」
 *  三种输入，防止这类漏剥再被静默吞掉。 */
async function loadSpec(ungrouped: string): Promise<Spec> {
  const empty: Spec = {
    title: "",
    version: "",
    groups: [],
    total: 0,
    failed: true,
  };
  try {
    const base = rawFetchHelpers.base();
    const res = await fetch(`${base}/api/v1/openapi.json`, {
      cache: "no-store",
    });
    if (!res.ok) return empty;
    const spec = unwrapSpec(await res.json());
    const { groups, total } = groupEndpoints(spec, ungrouped);
    return {
      title: spec.info?.title ?? "",
      version: spec.info?.version ?? "",
      groups,
      total,
      failed: false,
    };
  } catch {
    return empty;
  }
}

export default async function ApiDocsPage() {
  const { dict } = await getDict();
  const t = dict.apidocs;
  const spec = await loadSpec(t.ungrouped);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        eyebrow={t.eyebrow}
        title={t.title}
        sub={t.sub}
        aside={
          <span className="sticker">
            {fmt(t.badgeCount, { n: spec.total, g: spec.groups.length })}
          </span>
        }
      />

      <div className="flex flex-wrap items-center gap-3 text-xs text-sub">
        <span>{t.intro}</span>
        {spec.version !== "" && (
          <span className="num">OpenAPI {spec.version}</span>
        )}
        <a href="/api/v1/openapi.json" className={LINK_SRC}>
          {t.viewSource}
        </a>
      </div>

      {/* 样图 § api-docs 顶部那条灰底说明：讲清这页的数据从哪来、
          徽章按方法分、展开里有什么。
          2026-12-09 第五轮界面体检：手机上收进折叠壳。实测 360 宽这段
          104px，端点列表被压到 y=435；收起后只剩一行「使用说明」。
          ⚠ 桌面保留原来的 <p>，不用 FoldMobile：它的桌面态带卡片外壳 +
          「使用说明」标题行，说明段 46 → 103px（实测），违反「桌面观感
          不动」。两段都渲染、靠 md: 显隐——屏读器只读可见的那份。 */}
      <p className={`${HOWTO_P} hidden md:block`}>{t.howTo}</p>
      <div className="md:hidden">
        <FoldMobile title={t.howToToggle}>
          <p className="text-xs leading-relaxed text-sub">{t.howTo}</p>
        </FoldMobile>
      </div>

      <ReadState
        failed={spec.failed}
        empty={spec.total === 0}
        dict={dict}
        emptyTitle={t.emptyTitle}
        emptyDesc={t.emptyDesc}
        emptyIcon="doc"
      >
        <div className="flex flex-col gap-3">
          {spec.groups.map((g) => (
            <section key={g.tag} className="brand-panel overflow-hidden">
              <div className="brand-panel__head">
                <h2>{g.tag}</h2>
                <span className="text-xs text-sub">
                  {fmt(t.groupCount, { n: g.items.length })}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="apidocs-table">
                  <thead>
                    <tr>
                      <th>{t.colMethod}</th>
                      <th>{t.colPath}</th>
                      <th>{t.colSummary}</th>
                      <th className="w-[10%] text-right">{t.colDetail}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.items.map((e) => (
                      <tr key={`${e.method}-${e.path}`}>
                        <td>
                          <MethodBadge method={e.method} />
                        </td>
                        <td className="apidocs-path">{e.path}</td>
                        <td>{e.summary || "—"}</td>
                        <td className="text-right">
                          {/* details 而非按钮 + state：本页是 RSC，没有水合
                              也照样能点开（样图那格「展开」的用意就在这） */}
                          <details className="apidocs-detail">
                            <summary>{t.expand}</summary>
                            <div className="px-1 py-2 text-left text-xs">
                              <p className="text-sub">
                                {paramsLine(e.detail.params, t.noParams)}
                              </p>
                              <p className="mt-1 text-sub">
                                {codesLine(
                                  e.detail.codes,
                                  t.noResponses,
                                  t.responsesLabel,
                                )}
                              </p>
                            </div>
                          </details>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      </ReadState>
    </div>
  );
}

const LINK_SRC =
  "tapx-row rounded-full border border-line px-3 py-1 font-bold " +
  "hover:border-[var(--sky)] hover:text-[var(--sky-text)]";
/* 说明段（桌面态）：原灰底卡皮的类名，2026-10 起未变 */
const HOWTO_P =
  "brand-panel px-4 py-3 text-xs leading-relaxed text-sub";
