export const AVATAR_EVENT = "flux:avatar-changed";

export function maybeNotifyAvatarChanged(path: string, method?: string): void {
  const bare = path.split("?")[0].replace(/^\/api\/v1/, "");
  if (
    (bare === "/me/avatar-frame" && method?.toUpperCase() === "PUT") ||
    (bare === "/dressup/wear" && method?.toUpperCase() === "POST")
  ) {
    window.dispatchEvent(new Event(AVATAR_EVENT));
  }
}
