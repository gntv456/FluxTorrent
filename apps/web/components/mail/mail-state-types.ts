/** /mail 状态 hook 与列表组件共享的类型（从 use-mail-state.ts 拆出守行数门禁）。 */

import type { AlertCat, AlertStateFilter } from "./alerts-filter";
import type {
  Badges,
  MailView,
  PmBox,
  PmRow,
  StaffRow,
  ThreadRow,
  TicketRow,
} from "./types";

/** 列表当前页的原始行（阅读窗格按 id 从这里取，不另发请求） */
export type RawRows =
  | { kind: "pm"; rows: PmRow[] }
  | { kind: "tickets"; rows: TicketRow[] }
  | {
      kind: "staff";
      rows: StaffRow[];
      /** 告警面当前 state 下的分类 facets（X-Facets）；非告警面无 */
      alertFacets?: Record<string, number>;
    }
  | { kind: "threads"; rows: ThreadRow[] }
  | null;

/** 员工「用户来信」的子筛选：待答复(0+1) / 待确认(2) / 已关闭(3) */
export type InboxFilter = "open" | "2" | "3";

export interface MailState {
  view: MailView;
  /** 员工视角（class_id ≥ 90 ⇔ badges.staff !== null，与头像工具行同一枚开关） */
  isStaff: boolean;
  badges: Badges | null;
  boxes: PmBox[];
  boxId: number | null;
  search: string;
  selectedId: number | null;
  raw: RawRows;
  /** 列表标题旁的计数（未读 / 待答复 / 待确认，按视图取） */
  count: number | null;
  /** 员工「用户来信」子筛选（URL `?f=`，缺省 open=待答复） */
  inboxFilter: InboxFilter;
  setInboxFilter: (f: InboxFilter) => void;
  /** 系统告警状态（URL `?state=`，缺省 0 待处理） */
  alertState: AlertStateFilter;
  /** 系统告警分类（URL `?cat=`，缺省空串=全部） */
  alertCat: AlertCat | "";
  loading: boolean;
  error: string | null;
  selectView: (v: MailView) => void;
  selectBox: (id: number | null) => void;
  setSearch: (q: string) => void;
  selectRow: (id: number | null) => void;
  reload: () => void;
  /** 重拉但不清空旧 raw：阅读窗格不卸载，员工答复草稿不会被刷没 */
  reloadQuiet: () => void;
  refreshBadges: () => void;
  /** 本地改行（置已读 / 删一行），不发请求不重拉 */
  patchRaw: (fn: (r: RawRows) => RawRows) => void;
  /** 会话消息置已读成功后，同步列表与角标 */
  markThreadRead: (thread: ThreadRow, readN: number) => void;
}
