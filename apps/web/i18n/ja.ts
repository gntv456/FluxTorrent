/** 日本語辞書
 *
 *  ほとんどのセグメントは 8 つのパートファイルにあり、ここで合成する。
 *  review / uxOpt / auditLabels / termsPanel は独立ファイル（三語並記・typeof 強制）。
 *  型は DeepPartial<Dict>（段級フォールバック互換）。
 *  ⚠ カバレッジの真偽は scripts/ja_coverage.mjs（段名のみ）でなく、
 *  キー単位の apps/web/tests/dict-key-coverage.test.ts で確認すること。
 */

import type { Dict } from "./zh-CN";
import { auditLabelsJa } from "./audit-labels";
import { reviewJa } from "./review";
import { termsPanelJa } from "./terms-panel";
import { uxOptJa } from "./ux-opt";
import { jaPart1 } from "./ja-part-1";
import { jaPart2 } from "./ja-part-2";
import { jaPart3 } from "./ja-part-3";
import { jaPart4 } from "./ja-part-4";
import { jaPart5 } from "./ja-part-5";
import { jaPart6 } from "./ja-part-6";
import { jaPart7 } from "./ja-part-7";
import { jaPart8 } from "./ja-part-8";

export const ja: DeepPartial<Dict> = {
  ...jaPart1,
  review: reviewJa,
  ...jaPart2,
  ...jaPart3,
  ...jaPart4,
  ...jaPart5,
  ...jaPart6,
  ...jaPart7,
  ...jaPart8,
  // siteNews 段（zh-CN 有、此前 ja 缺）：缺段会让 ja_coverage 门禁红
  siteNews: {
    label: "サイトのお知らせ",
  },
  profileStats: {
    title: "シードプロフィール",
    seedingLine: "シード中 {n} 件 · {size} · 累計 {hours} 時間",
    catsTitle: "カテゴリ構成（容量別）",
    bucketsTitle: "シード時間の分布",
  },
  // classes セグメント（/classes レベル要件ページ）。zh-CN にあるセグメントは
  // ja にも必要（ja_coverage ゲートで検査。siteNews と同じ扱い）
  classes: {
    title: "レベル要件",
    autoPromoteNote:
      "すべての条件を満たすと自動的に昇格します（数分で反映、申請不要）。「降格あり」のレベルは条件を下回ると自動的に降格します。",
    current: "現在",
    demotable: "降格あり",
    grantedLine:
      "付与レベル（寄付・任命による付与で、自動昇格の対象外）：{names}",
    staffLine: "役職レベル（サイト管理者による任命）：{names}",
    days: "{n} 日",
    progress: "自分の進捗：{cur} → {next}",
    metCount: "{met}/{total} 項目を達成",
    met: "✓ 達成",
    allMetNote:
      "すべての項目を達成済みです。レベルはバックグラウンド処理により自動で調整されます（数分程度）。申請は不要です。",
    notAllMetNote:
      "すべての条件を満たすと自動的に昇格します（申請不要）。「降格あり」のレベルは条件を下回ると自動的に降格します。",
    maxLevel:
      "🎉 最高レベル（{name}）に到達しました。シードと共有こそが次の栄誉です。",
    dimUploaded: "アップロード量",
    dimDownloadCount: "完了数",
    dimSeedHours: "シード時間",
    dimAccountAge: "登録からの日数",
    dimDownloaded: "ダウンロード量",
    dimSeedVolume: "シード容量",
    dimSeedCount: "シード数",
    dimRatio: "シェア率",
    colClass: "レベル",
    colDemote: "降格",
    gapBytes: "あと {n} {unit}",
    gapHours: "あと {n} 時間",
    gapDays: "あと {n} 日（約 {m} か月）",
    gapCount: "あと {n} 件",
  },
  // UX オプション段：2026-12-12 に全訳（ux-opt.ts の uxOptJa）。
  // それまでここにあった 11 キーは同じ訳文ごと uxOptJa に移した。
  uxOpt: uxOptJa,
  // 以下の 3 段は「三語を並べて typeof で強制」の独立ファイル（audit-labels.ts /
  // terms-panel.ts）に日本語分を追加したもの。2026-12-13 までは ja が持たず、
  // 簡体字中国語へフォールバックしていた。
  auditLabels: auditLabelsJa,
  termsPanel: termsPanelJa,
  // 二段階認証（アカウント設定）。2026-12-13 追加：それまで ja に無く簡体字
  // 中国語へフォールバックしていた。usercp の twofaOn/twoStep と同じ呼び方。
  security2fa: {
    statusOn: "有効",
    statusOff: "無効",
    statusLoading: "確認中…",
    setup: "2FA シークレットを生成",
    qrHint: "認証アプリで QR コードをスキャンするか、下のシークレットを手動入力してください",
    qrAlt: "二段階認証の設定用 QR コード",
    secretLabel: "シークレット（認証アプリに手動入力する場合）",
    codeLabel: "認証アプリの 6 桁コード",
    enable: "有効にする",
    disable: "二段階認証を無効にする",
    enabledOk: "二段階認証を有効にしました",
    disabledOk: "二段階認証を無効にしました",
    requiredBanner:
      "このアカウントは管理権限を持っているため、続行するには二段階認証を有効にする必要があります。",
    requiredBannerLink: "セキュリティ設定へ",
  },
};

/** 深い部分型（段落フォールバック互換のため残す） */
export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};
