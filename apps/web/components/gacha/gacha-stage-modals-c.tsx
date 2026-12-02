"use client";

/**
 * 抽卡屋弹窗群·卡操作组（confirm 兑换确认 / card 卡片详情）——
 * StageModalsB 超 300 上限再拆；三个拆件同构纯展示 + 回调。
 */
import { Modal } from "@/components/gacha/gacha-modal";
import { CardFace } from "@/components/gacha/gacha-card";
import type {
  ModalKind,
  StageBanner,
  StageCard,
  StageMe,
  StageRecent,
} from "@/components/gacha/stage-types";
import { stageCopy } from "@/i18n/gacha-stage/stage-copy";
import { useI18n } from "@/i18n/client";

export interface StageModalsCDeps {
  modal: ModalKind | null;
  setModal: (m: ModalKind | null) => void;
  modalTitle: Record<ModalKind, string>;
  banner: StageBanner | null;
  shards: number;
  recent: StageRecent[];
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
}

export function StageModalsC(d: StageModalsCDeps) {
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
      <Modal
        {...modalProps("confirm")}
        footer={
          <>
            <button
              type="button"
              className="btn btn-ghost ft-know"
              onClick={close}
            >
              {t.cancel}
            </button>
            <button
              type="button"
              className="btn btn-gold ft-go"
              disabled={!!d.busyCard}
              onClick={() => {
                if (!d.confirm) return;
                void d.act("exchange", d.confirm.card);
                d.setModal(null);
              }}
            >
              {t.confirmExchange}
            </button>
          </>
        }
      >
        <p className="modal-note">
          兑换后本季该卡不可再兑，碎片立即扣除且不可退回。
        </p>
        <div className="spec-card">
          <div className="spec-row">
            <b>目标</b>
            <span>
              {d.confirm
                ? `${d.confirm.card.rarity} · ${d.confirm.card.name}`
                : "—"}
            </span>
          </div>
          <div className="spec-row">
            <b>消耗</b>
            <span>
              {d.confirm?.cost ?? 0} {t.shards}（当前 {d.shards}）
            </span>
          </div>
          <div className="spec-row">
            <b>结果</b>
            <span>图鉴点亮 +1 · 卡面标记「本季已兑换」</span>
          </div>
        </div>
      </Modal>

      <Modal
        {...modalProps("card")}
        footer={
          mc ? (
            <>
              <button
                type="button"
                className="btn btn-ghost ft-know"
                disabled={!d.ownedById.get(mc.id) || d.busyCard === mc.id}
                onClick={() => void d.act("dismantle", mc)}
              >
                {t.dismantle}
              </button>
              <button
                type="button"
                className="btn btn-ghost ft-know"
                disabled={
                  !d.ownedById.get(mc.id) ||
                  d.busyCard === mc.id ||
                  (d.ownedById.get(mc.id)?.lv ?? 0) >=
                    (d.ownedById.get(mc.id)?.lvMax ?? 1)
                }
                onClick={() => void d.act("levelup", mc)}
              >
                {t.levelup}
              </button>
              <button
                type="button"
                className="btn btn-gold ft-go"
                disabled={
                  !d.ownedById.get(mc.id) ||
                  !!d.ownedById.get(mc.id)?.exchanged ||
                  d.shards < mc.synthShards
                }
                onClick={() => {
                  d.setConfirm({ card: mc, cost: mc.synthShards });
                  d.setModal("confirm");
                }}
              >
                {t.exchange}
              </button>
            </>
          ) : null
        }
      >
        {mc && (
          <>
            <div className="m-card">
              <CardFace
                name={mc.name}
                rarity={mc.rarity}
                stars={d.starsOf(mc.rarity)}
                tag={
                  d.ownedById.get(mc.id)?.exchanged ? t.exchangedTag : undefined
                }
                art={mc.artAsset ?? null}
              />
            </div>
            <div className="spec-card">
              <div className="spec-row">
                <b>档位</b>
                <span>
                  {mc.rarity} · {d.starsOf(mc.rarity)} 星
                </span>
              </div>
              <div className="spec-row">
                <b>持有</b>
                <span>
                  ×{d.ownedById.get(mc.id)?.held ?? 0} · Lv.
                  {d.ownedById.get(mc.id)?.lv ?? 0}/
                  {d.ownedById.get(mc.id)?.lvMax ?? mc.lvMax}
                </span>
              </div>
              <div className="spec-row">
                <b>分解</b>
                <span>重复卡可拆 +{mc.dupeShards} 碎片</span>
              </div>
              <div className="spec-row">
                <b>兑换</b>
                <span>
                  {mc.synthShards} 碎片 ·{" "}
                  {d.ownedById.get(mc.id)?.exchanged
                    ? "本季已兑换"
                    : "本季可兑 1 次"}
                </span>
              </div>
              <div className="spec-row">
                <b>来源</b>
                <span>{d.banner?.name ?? ""}</span>
              </div>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
