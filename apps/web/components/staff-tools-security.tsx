"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";
import type { ToolTab } from "@/components/staff-tools";
import { StaffSecPanels } from "./staff-tools-security-panels";
import { StaffEmailDomainsPanel } from "./staff-tools-security-domains";
import { BanFormModal } from "./staff-tools-security-ban-form";
import { MailFormModal } from "./staff-tools-security-mail-form";
import type {
  BanItem,
  EmailBan,
  MailItem,
} from "./staff-tools-security-shared";
import { audLabel } from "./staff-tools-security-shared";

/** 安全域面板（从 staff-tools.tsx 按域拆出，300 行门禁）：
 *  封禁系统（bans）/ 批量邮件（mail）/ 邮箱黑白名单（emailbans）/ IP 测试（testip）
 *  / 一次性邮箱域名库（emaildomains，0370 M4）。
 *  黑白名单与 IP 测试拆至 ./staff-tools-security-panels.tsx；
 *  域名库拆至 ./staff-tools-security-domains.tsx；
 *  类型拆至 ./staff-tools-security-shared.ts。 */

export function StaffSecurityPanel({
  tab,
  flash,
}: {
  tab: ToolTab;
  flash: (m: string) => void;
}) {
  const { dict, locale } = useI18n();
  const t = dict.stafftools;
  const [bans, setBans] = useState<BanItem[]>([]);
  const [mails, setMails] = useState<MailItem[]>([]);
  const [emailBans, setEmailBans] = useState<EmailBan[]>([]);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  // P-619：三张表取数失败曾被演成「暂无封禁/暂无发送/暂无规则」——
  // 复核人员会以为现网零封禁、零群发。失败只换那一格文案。
  const [failed, setFailed] = useState(false);

  // 只拉当前 tab 需要的数据——本组件对全部 SECURITY_TABS 挂载，
  // 无条件三连拉会让「IP 测试」「域名库」这类无列表页白付 2-3 个请求。
  const load = useCallback(async () => {
    setFailed(false);
    try {
      if (tab === "bans") {
        setBans(await api.get<BanItem[]>("/api/v1/admin/bans"));
      } else if (tab === "mail") {
        setMails(await api.get<MailItem[]>("/api/v1/admin/massmail"));
      } else if (tab === "emailbans") {
        setEmailBans(await api.get<EmailBan[]>(
          "/api/v1/admin/emailbans"
        ));
      }
    } catch {
      if (tab === "bans") setBans([]);
      else if (tab === "mail") setMails([]);
      else if (tab === "emailbans") setEmailBans([]);
      setFailed(true);
    }
  }, [tab]);
  useEffect(() => {
    load();
  }, [load]);

  function setSharedBusy(next: boolean) {
    busyRef.current = next;
    setBusy(next);
  }

  async function guard(fn: () => Promise<void>, ok: string) {
    if (busyRef.current) return;
    setSharedBusy(true);
    try {
      await fn();
      flash(ok);
      await load();
    } catch (e) {
      flash(e instanceof ApiError ? e.message : dict.common.networkError);
    } finally {
      setSharedBusy(false);
    }
  }

  return (
    <>
      {/* 封禁系统 */}
      {tab === "bans" && (
        <>
          <BanFormModal
            reload={load}
            flash={flash}
            locked={busy}
            onBusyChange={setSharedBusy}
          />
          <table className="nexus-table">
            <thead>
        <tr>
        <th scope="col" className="colhead">
        {t.fldIp}
        </th>
        <th scope="col" className="colhead">
        {t.fldReason}
        </th>
        <th scope="col" className="colhead">
        {t.banBy}
        </th>
        <th scope="col" className="colhead text-right">
        {dict.cmgmt.colActions}
        </th>
        </tr>
        </thead>
      <tbody>
              {bans.map((b) => (
                <tr key={b.id}>
                  <td className="font-mono">{b.ip}</td>
                  <td>{b.reason ?? "—"}</td>
                  <td>{b.banned_by ?? "—"}</td>
                  <td className="text-right">
                    <button
                      className="cmgmt-act cmgmt-act--ok"
                      disabled={busy}
                      onClick={() =>
                        guard(async () => {
                          await api.del(`/api/v1/admin/bans/${b.id}`);
                        }, t.unbanned)
                      }
                    >
                      {t.btnUnban}
                    </button>
                  </td>
                </tr>
              ))}
              {bans.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-sub">
                    {failed ? dict.common.loadFailed : t.banEmpty}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </>
      )}

      {/* 批量邮件 */}
      {tab === "mail" && (
        <>
          <MailFormModal
            reload={load}
            flash={flash}
            locked={busy}
            onBusyChange={setSharedBusy}
          />
          <table className="nexus-table">
            <tbody>
              <tr>
                <th scope="col" className="colhead">
                  {t.fldSubject}
                </th>
                <th scope="col" className="colhead">
                  {t.fldAudience}
                </th>
                <th scope="col" className="colhead">
                  {t.mailRecipients}
                </th>
                <th scope="col" className="colhead">
                  {t.mailSender}
                </th>
                <th scope="col" className="colhead">
                  {t.mailAt}
                </th>
              </tr>
              {mails.map((m) => (
                <tr key={m.id}>
                  <td>{m.subject}</td>
                  <td className="text-xs text-sub">
                    {audLabel(m.audience, t)}
                  </td>
                  <td className="num">{m.recipients}</td>
                  <td>{m.sender ?? "—"}</td>
                  <td className="text-xs text-sub">
                    {new Date(m.created_at).toLocaleString(dateLocale(locale))}
                  </td>
                </tr>
              ))}
              {mails.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-sub">
                    {failed ? dict.common.loadFailed : t.mailEmpty}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </>
      )}

      {/* 邮箱黑白名单/IP 测试（拆至 panels 文件） */}
      {(tab === "emailbans" || tab === "testip") && (
        <StaffSecPanels
          tab={tab}
          emailBans={emailBans}
          failed={failed}
          busy={busy}
          guard={guard}
          flash={flash}
          reload={load}
          onBusyChange={setSharedBusy}
        />
      )}

      {/* 一次性邮箱域名库（0370 M4 注册治理第 ④ 道闸） */}
      {tab === "emaildomains" && <StaffEmailDomainsPanel flash={flash} />}
    </>
  );
}
