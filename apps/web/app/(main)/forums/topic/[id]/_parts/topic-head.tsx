import type { ReactNode } from "react";
import type { TopicDetail } from "@fluxtorrent/domain-types";
import { TagChip, MarkBadge, TopicPills } from "@/components/forum-bits";
import { Icon } from "@/components/icons";
import { TopicHeadMenu } from "./topic-head-menu";

/** 帖子页标题头（0572，2026-12-14 从 page.tsx 拆出）。
 *
 *  此前整块写在 page.tsx 里：已解决 / 公告 / 置顶 / 精华 四枚徽章、类型
 *  徽章、用户标签、标题文字**全部塞在同一个 24px 的 <h1> 里**，每枚徽章
 *  外面再包一层 inline-block 去 manually 对齐——用户：很难看。
 *
 *  现在的排布：
 *    [状态徽章] 标题文字 [属性胶囊]                      ⋯
 *    [用户标签]
 *  - 状态（公告 / 置顶 / 精华）排在标题前——「这帖被怎么处理了」；
 *  - 属性（类型 / 官窑 / 技术贴 / 已解决）跟在标题后——「这是什么帖」，
 *    与列表行同一套 TopicPills；
 *  - 用户自选的标签不是标题的一部分，单独一行。
 *
 *  菜单（关注 / 收藏 / 举报 / 编辑标题）由调用方装配后从 menu 传入：
 *  这些按钮各自是 client 组件，本组件保持服务端组件。 */
export function TopicHead({
  detail,
  menu,
  labels,
}: {
  detail: TopicDetail;
  /** TopicHeadMenu 的菜单项；空数组 = 不渲染触发器（游客） */
  menu: ReactNode[];
  labels: {
    notice: string;
    pin: string;
    ess: string;
    locked: string;
    /** topic_type 的译名（该类型没有胶囊时传 undefined） */
    typeLabel?: string;
    solved: string;
    official: string;
    tech: string;
  };
}) {
  return (
    <div className="tp-head">
      <div className="tp-head__row">
        <h1 className="tp-head__title">
          {detail.notice && <MarkBadge kind="notice" label={labels.notice} />}
          {detail.sticky && <MarkBadge kind="pin" label={labels.pin} />}
          {detail.digest && <MarkBadge kind="ess" label={labels.ess} />}
          {detail.locked && (
            <Icon name="lock" size={15} className="tp-head__lock" />
          )}
          <span className="tp-head__text">{detail.title}</span>
          <TopicPills
            topicType={detail.topic_type}
            typeLabel={labels.typeLabel}
            solved={detail.solved}
            official={detail.official}
            tech={detail.tech}
            labels={labels}
          />
        </h1>
        <TopicHeadMenu items={menu} />
      </div>
      {(detail.tags?.length ?? 0) > 0 && (
        <div className="tp-head__tags">
          {detail.tags!.map((tg) => (
            <TagChip key={tg.id} tag={tg} />
          ))}
        </div>
      )}
    </div>
  );
}
