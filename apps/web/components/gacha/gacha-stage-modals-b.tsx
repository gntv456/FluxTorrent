"use client";

/**
 * 抽卡屋弹窗群·下半（rateSpec 概率公示 / export 导出 / confirm 兑换确认 /
 * card 卡片详情）——StageModals 461 行超新文件 300 上限再拆，与
 * gacha-stage-modals.tsx（rules/wallet/progress）同构纯展示件。
 */
import { Modal } from "@/components/gacha/gacha-modal";
import { CardFace } from "@/components/gacha/gacha-card";
import type {
  ModalKind,
  StageBanner,
  StageCard,
  StageMe,
  StageRates,
  StageRecent,
} from "@/components/gacha/stage-types";
import { stageCopy } from "@/i18n/gacha-stage/stage-copy";
import { pct } from "@/components/gacha/gacha-astro";
import {
  copyCsv as copyCsvRows,
  downloadCsv as downloadCsvRows,
} from "@/components/gacha/gacha-records-export";
import { useI18n } from "@/i18n/client";

export interface StageModalsBDeps {
  modal: ModalKind | null;
  setModal: (m: ModalKind | null) => void;
  modalTitle: Record<ModalKind, string>;
  recent: StageRecent[];
  ssrRows: StageRecent[];
  avg: string;
  rates: StageRates | null;
  banner: StageBanner | null;
  shards: number;
  confirm: { card: StageCard; cost: number } | null;
  setConfirm: (c: { card: StageCard; cost: number } | null) => void;
  busyCard: number | null;
  modalCard: StageCard | null;
  ownedById: Map<number, NonNullable<StageMe["cards"]>[number]>;
  starsOf: (r?: string | null) => number;
  act: (
    path: "dismantle" | "exchange" | "levelup",
    card: StageCard,
    reuse?: boolean,
  ) => Promise<void>;
  setNote: (n: string | null) => void;
}

export function StageModalsB(d: StageModalsBDeps) {
  const { locale } = useI18n();
  const t = stageCopy(locale);
  const close = () => d.setModal(null);
  const mc = d.modalCard;
  const modalProps = (kind: Exclude<ModalKind, "buyTicket">) => ({
    open: d.modal === kind,
    kind,
    title: d.modalTitle[kind],
    onClose: close,
    closeLabel: t.closeAria,
    closeText: t.close,
  });

  return (
    <>
      <Modal {...modalProps("rateSpec")}>
        <div className="spec-card">
          <div className="spec-hd">
            <h4>{t.modalSpec}</h4>
            <span>
              <i />
              {d.rates?.banner.key ?? ""}
            </span>
          </div>
          <div className="spec-row">
            <b>{t.thBase}</b>
            <span>单抽独立概率，未含任何保底补正</span>
          </div>
          <div className="spec-row">
            <b>{t.thComp}</b>
            <span>含软保底爬升与硬保底的长期期望值</span>
          </div>
          <div className="spec-row">
            <b>周期</b>
            <span>
              {d.rates ? d.rates.cycle : "—"} · 硬保底单抽命中{" "}
              {pct(d.rates?.hardProb ?? 0)}
            </span>
          </div>
          <div className="spec-row">
            <b>复核接口</b>
            <span>
              <code>GET /api/v1/gacha/banner/{d.banner?.id ?? 0}/rates</code> ·
              只读公开
            </span>
          </div>
        </div>
        <div className="spec-card">
          <div className="spec-hd">
            <h4>实测对照</h4>
            <span>{d.recent.length} 抽样本</span>
          </div>
          <div className="spec-row">
            <b>SSR 出货</b>
            <span>
              {d.ssrRows.length} 张 · 实测{" "}
              {d.recent.length ? pct(d.ssrRows.length / d.recent.length) : "—"}
              （综合 {pct(d.rates?.rows.find((r) => r.r === "SSR")?.comp ?? 0)}
              ）
            </span>
          </div>
          <div className="spec-row">
            <b>保底触发</b>
            <span>
              {d.recent.filter((r) => r.wasPity).length} 次 · 平均 {d.avg} 抽
            </span>
          </div>
        </div>
        <div className="spec-card">
          <div className="spec-hd">
            <h4>公示承诺</h4>
            <span>只读留痕</span>
          </div>
          <div className="spec-row">
            <b>同源</b>
            <span>前端口径与 GET /rates 逐项一致，不额外推算</span>
          </div>
          <div className="spec-row">
            <b>不改写</b>
            <span>概率调整仅在卡池切换时生效，记录不可回溯</span>
          </div>
        </div>
      </Modal>

      <Modal
        {...modalProps("export")}
        footer={
          <>
            <button
              type="button"
              className="btn btn-ghost ft-know"
              onClick={close}
            >
              {t.close}
            </button>
            <button
              type="button"
              className="btn ft-go"
              onClick={() => downloadCsvRows(d.recent)}
            >
              CSV
            </button>
            <button
              type="button"
              className="btn btn-gold ft-go"
              onClick={() =>
                void copyCsvRows(
                  d.recent,
                  () => d.setNote(t.copied),
                  () => d.setNote(t.loadFailed),
                )
              }
            >
              {t.copyCsv}
            </button>
          </>
        }
      >
        <p className="modal-note">
          导出近 30 抽原始行，字段与 <code>POST /gacha/draw</code> 的{" "}
          <code>rows[]</code> 一致，不做二次加工。
        </p>
        <div className="spec-card">
          <div className="spec-row">
            <b>seq</b>
            <span>本池内抽序号，自 1 递增</span>
          </div>
          <div className="spec-row">
            <b>type / r</b>
            <span>档位与稀有度，取自 rarities 表</span>
          </div>
          <div className="spec-row">
            <b>wasPity / isNew</b>
            <span>是否保底触发 / 是否首次点亮</span>
          </div>
          <div className="spec-row">
            <b>shards</b>
            <span>本次结算碎片，重复卡才有值</span>
          </div>
        </div>
      </Modal>
    </>
  );
}
