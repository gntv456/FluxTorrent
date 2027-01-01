/** 首页公告卡海报位（M4 桌面打磨 #4）：纯品牌字占位密度低——
 *  叠加公告标题列表填充整卡；配真海报后还原纯图（外部条件控制）。 */
export function HomeNewsPoster({
  brand,
  items,
  posterUrl,
}: {
  brand: string;
  items: { id: number; title: string }[];
  /** 真海报图地址（站内相对路径或外链）；有值渲染纯图，留空回落品牌占位 */
  posterUrl?: string | null;
}) {
  if (posterUrl) {
    return (
      <div
        className="home-news__poster home-news__poster--image min-w-0"
        aria-hidden="true"
      >
        {/* 静态活动海报，尺寸小（200px 槽位的 2x 图），不必走 next/image */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={posterUrl} alt="" loading="lazy" />
      </div>
    );
  }
  return (
    <div className="home-news__poster min-w-0 wrap-anywhere" aria-hidden="true">
      <span className="home-news__poster-brand line-clamp-2">{brand}</span>
      <ul className="home-news__poster-list max-w-full">
        {items.map((n) => (
          <li className="line-clamp-2" key={n.id}>{n.title}</li>
        ))}
      </ul>
    </div>
  );
}
