"use client";

/**
 * 抽卡屋弹窗群拆件（从 gacha-stage.tsx 按功能拆出守行数门）：
 * rules / wallet / progress / rateSpec / export / confirm / card 七个
 * Modal 全是纯展示 + 回调，无自持状态——一个组件收编，依赖按组传 props。
 * 抽卡券直购（buyTicket）在 gacha-ticket-buy.tsx 自持数据，不在此列。
 */
import { Modal } from "@/components/gacha/gacha-modal";
import { CardFace } from "@/components/gacha/gacha-card";
import { Icon } from "@/components/gacha/gacha-icons";
import { ago, pct, RuleStep, DotMatrix } from "@/components/gacha/gacha-astro";
import type {
  DrawRow,
  ModalKind,
  StageBanner,
  StageCard,
  StageMe,
  StageRates,
  StageRecent,
} from "@/components/gacha/stage-types";
import { stageCopy, fill } from "@/i18n/gacha-stage/stage-copy";
import {
  copyCsv as copyCsvRows,
  downloadCsv as downloadCsvRows,
} from "@/components/gacha/gacha-records-export";
import { useI18n } from "@/i18n/client";

/** card 弹窗 footer 的三个动作（拆/升级/兑换）的直接依赖 */
export interface StageModalsDeps {
  modal: ModalKind | null;
  setModal: (m: ModalKind | null) => void;
  modalTitle: Record<ModalKind, string>;
  ruleSteps: React.ReactNode;
  exchangeSteps: React.ReactNode;
  targetSynth: number | null;
  targetCard: StageCard | null;
  pity: number;
  hard: number;
  hardLeft: number;
  litCount: number;
  litTotal: number;
  gainRows: StageRecent[];
  nameOfRow: (r: DrawRow) => string;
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

export function StageModals(d: StageModalsDeps) {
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
      <Modal {...modalProps("rules")}>
        <div className="rule-card">
          <h4>{t.poolRules}</h4>
          {d.ruleSteps}
        </div>
        <div className="rule-card">
          <h4>{t.exchangeRule}</h4>
          {d.exchangeSteps}
        </div>
        <p className="modal-note">
          规则随卡池切换生效；已抽结果与保底计数不回改。
        </p>
      </Modal>

      <Modal {...modalProps("wallet")}>
        {/* 2026-12-11 核对：原三条说明与系统实际规则不符——任务与银行都不发券
         * （券流水只有 daily_free / milestone / shop / grant），且写着「每周限 5 次」
         * 而商店并无次数限制。按 checkin.rs 与 economy_http/shop.rs 的真实口径改写。
         * 价格不写死：SKU 价格由后台配置，购买弹窗实时读取。 */}
        <div className="rule-card">
          <h4>{t.tickets}</h4>
          <RuleStep
            no="01"
            b={t.daily}
            span={t.dailySpan}
          />
          <RuleStep
            no="02"
            b={t.shop}
            span={t.shopSpan}
          />
        </div>
        <div className="rule-card">
          <h4>{t.shards}</h4>
          <RuleStep
            no="01"
            b="重复卡分解"
            span="抽出已持有卡自动折算碎片，无需手动操作。"
          />
          <RuleStep
            no="02"
            b={`${d.targetSynth || 520} 碎片兑换当期 ${
              d.targetCard?.rarity ?? ""
            }`.trimEnd()}
            span="每季每张限兑 1 次。"
          />
        </div>
        <a
          className="rail-link"
          href="#"
          onClick={(e) => (e.preventDefault(), d.setModal("buyTicket"))}
        >
          {t.buyTicketCta}
          <Icon name="arrow" size={12} />
        </a>
      </Modal>

      <Modal {...modalProps("progress")}>
        <div className="m-prog">
          <b>{d.hardLeft}</b>
          <span>{t.pityUnit}</span>
          <i>
            {t.hardProgress
              .replace("{a}", String(d.pity))
              .replace("{b}", String(d.hard))}
          </i>
        </div>
        <div className="bar" aria-hidden="true">
          <i style={{ width: `${Math.min(100, (d.pity / d.hard) * 100)}%` }} />
        </div>
        <div className="bar-lb">
          <span>
            {t.hardProgress
              .replace("{a}", String(d.pity))
              .replace("{b}", String(d.hard))}
          </span>
          <span>{fill(t.toHard, { n: d.hardLeft })}</span>
        </div>
        <div className="m-split">
          <b>
            图鉴点亮{" "}
            <b>
              {d.litCount} / {d.litTotal}
            </b>
          </b>
          <DotMatrix lit={d.litCount} total={d.litTotal} />
        </div>
        <div className="rule-card">
          <h4>{t.seasonGain}</h4>
          {d.gainRows.length ? (
            d.gainRows.map((r, i) => (
              <RuleStep
                key={r.seq}
                no={String(i + 1).padStart(2, "0")}
                b={`${d.nameOfRow(r as DrawRow)}${r.isNew ? " · NEW" : ""}`}
                span={
                  `${r.r ?? ""} · ${ago(r.drawnAt)}` +
                  (r.wasPity ? " · 硬保底触发" : "")
                }
              />
            ))
          ) : (
            <p className="modal-note">{t.albumEmpty}</p>
          )}
        </div>
      </Modal>
    </>
  );
}
