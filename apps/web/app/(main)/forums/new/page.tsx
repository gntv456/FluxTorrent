import { TopicComposer } from "@/components/forum-composer";
import { getDict } from "@/i18n/server";
// tp-comp / tp-edcard（编辑卡：页签、正文区、预览区）的样式都在
// forums-home.css。本页不在 (shell) 路由树内、继承不到那边的 import，
// 与 topic/[id]/page.tsx 同样在页面级补一份——此前这页的编辑卡一直
// 没加载到自己的样式（页签 20px 高、正文区无边框）。2026-12-06 手机版审计。
import "@/app/styles/forums-home.css";

/** 发新主题入口（2026-11-20 五问评审 P1）：此前这里只 redirect 回论坛
 *  首页，但论坛首页的发帖入口是**弹窗触发器**，用户点"发新主题"被甩回
 *  首页后还得自己再找一遍按钮。改成与版块页同构：直接渲染发帖弹窗宿主，
 *  由页面 loading 自动打开（TopicComposer 无 forumId 时自带版块选择器）。 */
export default async function NewTopicPage() {
  const { dict } = await getDict();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="sr-only">{dict.forums2.searchGoPost}</h1>
      <TopicComposer autoOpen />
    </div>
  );
}
