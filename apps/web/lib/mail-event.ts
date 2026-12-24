export const MAIL_UNREAD_EVENT = "flux:mail-unread-changed";

export function maybeNotifyMailUnreadChanged(
  path: string,
  method?: string,
): void {
  if (method?.toUpperCase() !== "POST") return;
  const bare = path.split("?")[0];
  if (/^(?:\/api\/v1)?\/messages\/(markread|delete|move)$/.test(bare)) {
    window.dispatchEvent(new Event(MAIL_UNREAD_EVENT));
  }
}
