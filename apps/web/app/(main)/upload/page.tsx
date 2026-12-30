/* 发布页窄屏样式（路由级加载，不回灌 pages.css） */
import "@/app/styles/upload-mobile.css";
import "@/app/styles/upload-tracker.css";
import "@/app/styles/ux-product.css";
import { UploadForm } from "@/components/upload-form";
import { FoldMobile } from "@/components/fold-mobile";
import { getDict } from "@/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { PublishChecklist } from "@/components/publish-checklist";
import { UploadTrackerHint } from "@/components/upload-tracker-hint";
import Link from "next/link";
import { BTN_SM_BOLD } from "@/lib/ui-classes";

export default async function UploadPage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string | string[] }>;
}) {
  const { group } = await searchParams;
  const initialName = Array.isArray(group) ? group[0] : group;
  const { dict } = await getDict();
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        eyebrow={`${dict.my.homeCrumb} / ${dict.upload.title}`}
        title={dict.upload.title}
        sub={dict.upload.subtitle}
        aside={
          <Link href="/my/torrentlist?kind=uploads" className={BTN_SM_BOLD}>
            {dict.mytl.tabUploads}
          </Link>
        }
      />
      <UploadTrackerHint />
      {/* 发布前自查是纯提示，不阻断提交——手机默认收起，首屏留给表单 */}
      <FoldMobile
        title={dict.uxOpt.publishCheckTitle}
        count={4}
        id="up-sec-check"
      >
        <PublishChecklist dict={dict} bare />
      </FoldMobile>
      <UploadForm initialName={initialName} />
    </div>
  );
}
