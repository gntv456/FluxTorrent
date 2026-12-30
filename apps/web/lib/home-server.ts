import { cache } from "react";
import { api } from "@/lib/api-client";
import type { HomeData } from "@/components/home-data";

/** 首页和全站横幅共享同一次读取。响应含个人签到，不能在请求之间缓存。 */
export const getHomeData = cache(() =>
  api.get<HomeData>("/api/v1/home").catch(() => null),
);
