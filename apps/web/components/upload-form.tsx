"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api-client";
import { postTorrent } from "@/components/upload-submit";
import { useI18n } from "@/i18n/client";
import { appendMeta, packSections, rejectReason } from "@/lib/upload-fields";
import { fmt } from "@/i18n/config";
import { FormRow } from "@/components/upload-form-parts";
import { UploadFilesBlock } from "@/components/upload-form-files";
import { UploadDescrBlock } from "@/components/upload-form-descr";
import { UploadQualityBlock } from "@/components/upload-form-quality";
import { FieldErrors, fieldsFrom } from "@/components/ui/form-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { toast } from "@/components/ui/toast";
import type { SectionKindMeta } from "@/components/admin-sections-shared";
import type { SiteProfile } from "@/lib/site-profile";

export type { SectionKindMeta };

/** 分类项 = /site-profile 的 categories 元素（含 0188 层级 parent_id，
 *  显示名由 catPath 拼「父 › 子」；类型不再另立一份，防两处漂移） */
export type ProfileCat = SiteProfile["categories"][number];
export interface SectionDictRow {
  id: number;
  kind: string;
  name: string;
  sort: number;
  mode_id: number | null;
}

/** 发布表单（NexusPHP 经典 rowhead/rowfollow 表格布局；分类与质量维度全部站点数据驱动）。
 *  按域拆出：parts（共用行）/ files（文件与元数据）/ descr（简介与工具条）/
 *  quality（分类与质量）；本文件只保留数据源加载、状态与提交逻辑。 */
export function UploadForm({ initialName }: { initialName?: string }) {
  const { dict, currency } = useI18n();
  // 分类/元数据源以 /site-profile 为准；tmdb（0358）为档案缺省兜底第五源
  const [profileCats, setProfileCats] = useState<ProfileCat[] | null>(null);
  const [metaSources, setMetaSources] = useState<string[]>([
    "imdb", "douban", "bangumi",
    "indienova", "mediainfo", "tmdb",
  ]);
  useEffect(() => {
    api
      .get<{ categories: ProfileCat[]; metadata_sources?: string[] }>(
        "/api/v1/site-profile",
      )
      .then((p) => {
        setProfileCats(p.categories);
        if (p.metadata_sources) setMetaSources(p.metadata_sources);
      })
      .catch(() => setProfileCats([]));
  }, []);
  const fileRef = useRef<HTMLInputElement>(null);
  const nfoRef = useRef<HTMLInputElement>(null);
  const descrRef = useRef<HTMLTextAreaElement>(null);
  const [fileName, setFileName] = useState("");
  const [name, setName] = useState(initialName ?? "");
  const [imdb, setImdb] = useState("");
  const [douban, setDouban] = useState("");
  const [tmdb, setTmdb] = useState("");
  const [ptgenUrl, setPtgenUrl] = useState("");
  const [ptgenBusy, setPtgenBusy] = useState(false);
  const [categoryId, setCategoryId] = useState(0);
  // 默认分类不硬编码 2（P2-11）：换包后 id=2 可能不存在，统一取档案首个分类。
  useEffect(() => {
    if (!profileCats?.length) return;
    setCategoryId((cur) =>
      cur !== 0 && profileCats.some((c) => c.id === cur)
        ? cur
        : profileCats[0].id,
    );
  }, [profileCats]);
  const [smallDescr, setSmallDescr] = useState("");
  const [descr, setDescr] = useState("");
  const [poster, setPoster] = useState("");
  const [mediainfo, setMediainfo] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  // 0424 发布者 H&R 惩罚开关（同类站对标 A1）：受罚者免罪时本发布者得分成
  const [hrPunish, setHrPunish] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  // P1-4：文件缺失的可见错误条（提交前置校验，不依赖原生气泡）
  const [fileErr, setFileErr] = useState(false);
  // W-18：字段级错误（后端 1002 信封；multipart 走裸 fetch 手工解）
  const [fieldErrs, setFieldErrs] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  // 标签（0160 P2）：字典多选，官方标签仅 staff；groups 与 dict 下标对齐
  type TagRow = { id: number; name: string; kind: string };
  const [tagDict, setTagDict] = useState<TagRow[]>([]);
  const [tagGroups, setTagGroups] = useState<string[]>([]);
  const [tagSel, setTagSel] = useState<number[]>([]);
  useEffect(() => {
    api
      .get<
        | { tags: TagRow[] | [number, string, string][]; groups?: string[] }
        | TagRow[]
        | [number, string, string][]
      >("/api/v1/tags-dict")
      .then((r) => {
        // 0160 起返回 { tags, groups }；旧形态（裸数组）兼容
        const rows = Array.isArray(r) ? r : (r.tags ?? []);
        const groups = Array.isArray(r) ? [] : (r.groups ?? []);
        setTagDict(
          rows.map((row) =>
            Array.isArray(row)
              ? { id: row[0], name: row[1], kind: row[2] }
              : row,
          ),
        );
        setTagGroups(groups);
      })
      .catch(() => {
        setTagDict([]);
        setTagGroups([]);
      });
  }, []);
  // 价格（0086）：下载者支付，发布者得 (100-税)%，0 = 免费
  const [price, setPrice] = useState(0);
  // 推荐位（0089，NP 挑选 口径）：置顶位置/截止 + 推荐影片，需管理组权限
  const [posState, setPosState] = useState(0);
  const [posUntil, setPosUntil] = useState("");
  const [pickType, setPickType] = useState(0);
  // 质量维度（0085）：清单与标签来自 section_kinds，站方可自建
  const [secDict, setSecDict] = useState<Record<string, SectionDictRow[]>>({});
  const [secKinds, setSecKinds] = useState<SectionKindMeta[]>([]);
  const [secVals, setSecVals] = useState<Record<string, string>>({});
  useEffect(() => {
    // 归属模式决定可填维度：换分类必须重取。categoryId=0 不取——后端拿
    // 不到 mode_id 会按「无模式=全可见」返回全站维度，首屏先铺满再收窄。
    if (!categoryId) return;
    api
      .get<Record<string, unknown>>(
        `/api/v1/section-dict?category_id=${categoryId}`,
      )
      .then((d) => {
        const ks = (d.kinds as SectionKindMeta[] | undefined) ?? [];
        setSecKinds(ks);
        const rest: Record<string, SectionDictRow[]> = {};
        for (const [k, v] of Object.entries(d)) {
          if (k !== "kinds" && k !== "modes") rest[k] = v as SectionDictRow[];
        }
        setSecDict(rest);
        // 被模式隐藏/换批后不存在的字典项：残留取值不能再被提交
        setSecVals((prev) => {
          const kept: Record<string, string> = {};
          for (const [k, v] of Object.entries(prev)) {
            if (v && (rest[k] ?? []).some((r) => String(r.id) === v)) {
              kept[k] = v;
            }
          }
          return kept;
        });
      })
      .catch(() => setSecDict({}));
  }, [categoryId]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) {
      // P1-4：原生 required 的气泡锚在 1×1 sr-only input 上，页面看不到提示。
      // 表单加 noValidate 后由这里接管：顶部可见错误条 + 焦点落到文件选择块。
      setFileErr(true);
      setMsg(null);
      fileRef.current?.closest("label")?.focus();
      return;
    }
    setFileErr(false);
    setBusy(true);
    setMsg(null);
    setFieldErrs({});
    let submitted = false; // 成功后保持 busy 到跳转，防 2.5s 内重复发种
    try {
      const form = new FormData();
      form.append("file", file);
      const nfoFile = nfoRef.current?.files?.[0];
      if (nfoFile) form.append("nfo", nfoFile);
      // 0288：元数据走 multipart 文本字段（塞 URL 时简介上限受请求行长度限制）。
      appendMeta(form, {
        category_id: categoryId,
        anonymous,
        hr_punish: hrPunish,
        name,
        imdb,
        douban, tmdb,
        price,
        small_descr: smallDescr,
        descr,
        poster,
        mediainfo,
        sections: packSections(secVals, secKinds),
        tags: tagSel,
        pos_state: posState,
        pos_state_until: posUntil ? new Date(posUntil).toISOString() : "",
        pick_type: pickType,
      });
      const posted = await postTorrent(form, {
        noPermission: dict.upload.noPermission,
        failStatus: (s) => fmt(dict.upload.submitFailStatus, { status: s }),
      });
      if (!posted.ok) return void setMsg(posted.msg);
      const body = posted.body;
      if (body.code !== 0) {
        // W-18：1002 字段级信封 → FieldErrors 按字段渲染；其余按码走字典
        const errs = fieldsFrom(body.data);
        if (body.code === 1002 && Object.keys(errs).length > 0) {
          const asArr = Object.entries(errs).map(([f, v]) => [
            f,
            Array.isArray(v) ? v : [v],
          ]);
          setFieldErrs(Object.fromEntries(asArr));
        } else {
          const reason = rejectReason(body, dict);
          setErrMsg(reason);
        }
      } else {
        // 发布成功直接进详情页预览（0159）：待审种对本人可见
        const gs = body.data?.group_suggest;
        const newId = body.data?.id ?? 0;
        // 0284 P1-4：同源提示（group_suggest.same_source）优先于普通成功文案
        if (gs?.same_source) {
          setMsg(
            fmt(dict.upload.sameSource, {
              id: gs.torrent_id ?? 0,
              name: gs.name ?? "",
            }),
          );
        } else {
          setMsg(fmt(dict.upload.success, { id: newId }));
        }
        toast.success(dict.review.publishAwaitReview);
        submitted = true;
        // 900ms 一闪而过且被跳转吞掉，玩家不知道发成功没有；给 2.5s 读完
        setTimeout(() => {
          window.location.href = `/torrent/${newId}`;
        }, 2500);
      }
    } catch {
      setMsg(dict.upload.networkError);
    } finally { if (!submitted) setBusy(false); }
  }

  return (
    <>
    <form onSubmit={submit} id="upload-form" noValidate>
      {fileErr ? (
        <p
          role="alert"
          className="mb-3 rounded-[var(--r-sm)] border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger-text)]"
        >
          {dict.upload.chooseFile}
        </p>
      ) : null}
      <div className="brand-wide-table-scroll">
      <table className="nexus-table nexus-form">
        <thead>
          <tr><td className="colhead" colSpan={2}>{dict.upload.title}</td></tr>
        </thead>
        <tbody>
          <UploadFilesBlock
            fileRef={fileRef}
            nfoRef={nfoRef}
            fileName={fileName}
            setFileName={setFileName}
            name={name}
            setName={setName}
            smallDescr={smallDescr}
            setSmallDescr={setSmallDescr}
            imdb={imdb}
            setImdb={setImdb}
            douban={douban} setDouban={setDouban}
            tmdb={tmdb} setTmdb={setTmdb}
            ptgenUrl={ptgenUrl} setPtgenUrl={setPtgenUrl}
            ptgenBusy={ptgenBusy} setPtgenBusy={setPtgenBusy}
            setDescr={setDescr}
            mediainfo={mediainfo} setMediainfo={setMediainfo}
            poster={poster} setPoster={setPoster}
            price={price} setPrice={setPrice}
            setMsg={setMsg}
            setFileErr={setFileErr}
            metaSources={metaSources}
            secVals={secVals} secDict={secDict}
          />
          <UploadDescrBlock
            descr={descr}
            setDescr={setDescr}
            descrRef={descrRef}
          />
          <UploadQualityBlock
            profileCats={profileCats}
            categoryId={categoryId}
            setCategoryId={setCategoryId}
            secKinds={secKinds}
            secDict={secDict}
            secVals={secVals}
            setSecVals={setSecVals}
            tagDict={tagDict}
            tagGroups={tagGroups}
            tagSel={tagSel}
            setTagSel={setTagSel}
            posState={posState}
            setPosState={setPosState}
            posUntil={posUntil}
            setPosUntil={setPosUntil}
            pickType={pickType}
            setPickType={setPickType}
          />
          <FormRow label={dict.upload.anonymous}>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={anonymous}
                onChange={(e) => setAnonymous(e.target.checked)}
                className="h-4 w-4 accent-[var(--compat-orange)]"
              />
              {dict.upload.anonymous}
            </label>
          </FormRow>
          <FormRow label={dict.upload.hrPunish}>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={hrPunish}
                onChange={(e) => setHrPunish(e.target.checked)}
                className="h-4 w-4 accent-[var(--compat-orange)]"
              />
              {dict.upload.hrPunishHint}
            </label>
          </FormRow>
          <tr>
            <td className="rowfollow" colSpan={2}>
              {/* W-18：字段级错误汇总（1002 信封）+ SubmitButton 生命周期 */}
              <div className="flex flex-wrap items-center gap-3">
                {errMsg && (
                  <p role="alert" className="text-sm text-[var(--danger-text)]">
                    {dict.review.publishFailedTitle}：{errMsg}
                  </p>
                )}
                <FieldErrors fields={fieldErrs} />
                <SubmitButton
                  busy={busy}
                  label={dict.upload.submit}
                  busyLabel={dict.upload.busy}
                />
                {msg && (
                  <p role="status" className="text-sm text-ink">{msg}</p>
                )}
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      </div>
      </form>
      {/* M5.5：<md 固定提交条（长表单底部可达；≥md 不渲染；同源 busy） */}
      <button
        type="submit"
        form="upload-form"
        disabled={busy}
        className="up-submitbar md:hidden"
      >
        {busy ? dict.upload.busy : dict.upload.submit}
      </button>
    </>
  );
}
