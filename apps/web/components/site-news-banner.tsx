import { getHomeData } from "@/lib/home-server";
import { parseHomeLayout } from "@/components/home-layout";

/** 服务端取数壳：数据取好交给 client 横幅（关闭态需 localStorage）。
 *  取数失败静默隐藏，不影响整站可用。 */
export async function SiteNewsBanner() {
  const home = await getHomeData();
  const top = home?.news?.[0];
  if (!top) return null;
  if (!parseHomeLayout(home.home_layout, home.home_sections ?? [])
    .some(({ key }) => key === "news")) return null;
  const mod = await import("./site-news-banner-client");
  return <mod.SiteNewsBanner top={{ id: top.id, title: top.title }} />;
}
