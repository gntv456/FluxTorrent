import { api } from "@/lib/api-client";
import { ErrorPanel } from "@/components/ui/error-panel";
import { normalizeError } from "@/lib/render-error";
import {
  ResurrectionMine,
  type MineRow,
} from "@/components/resurrection-mine";

export async function renderResMineSection(retryHref: string) {
  try {
    const mine = await api.get<MineRow[]>("/api/v1/resurrections/mine");
    return <ResurrectionMine mine={mine} />;
  } catch (error) {
    return (
      <ErrorPanel error={normalizeError(error)} retryHref={retryHref} />
    );
  }
}
