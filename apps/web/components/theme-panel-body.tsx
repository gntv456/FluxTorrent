"use client";

/** 主题面板的内容（经典组 + 淡彩三组）。
 *  从 theme-toggle.tsx 拆出（行数门禁，2026-12-10 第七轮遗留清偿）：接入
 *  离场动画（usePresence）后 theme-toggle.tsx 超 300 行，把两组的调用原样
 *  搬到这里。所有值由 ThemeToggle 算好传入，本组件不持状态、无副作用。 */

import { ClassicGroup } from "@/components/theme-classic-group";
import { PastelGroups } from "@/components/theme-pastel-groups";
import type { ThemeChoice, ThemeGroup, ThemeId } from "@/lib/themes";

export function ThemePanelBody({
  classicIds,
  groups,
  byGroup,
  choice,
  customColor,
  nameOf,
  autoName,
  groupName,
  customName,
  classicLabel,
  isFamilyActive,
  onPick,
  onPickCustom,
}: {
  classicIds: ThemeId[];
  groups: ThemeGroup[];
  byGroup: (g: ThemeGroup) => ThemeId[];
  choice: ThemeChoice;
  customColor: string | null;
  nameOf: (id: ThemeId) => string;
  autoName: string;
  groupName: (g: ThemeGroup) => string;
  customName: string;
  classicLabel: string;
  isFamilyActive: (id: ThemeId) => boolean;
  onPick: (next: ThemeChoice) => void;
  onPickCustom: (hex: string) => void;
}) {
  return (
    <>
      {/* 经典组：行式（4 档 + auto，沿用原下拉选项契约） */}
      <ClassicGroup
        ids={classicIds}
        choice={choice}
        nameOf={nameOf}
        autoName={autoName}
        classicLabel={classicLabel}
        onPick={onPick}
      />

      {/* 淡彩三组：色卡网格（fresh 5 / ink 4 / dream 4）+ 自选颜色卡 */}
      <PastelGroups
        groups={groups}
        byGroup={byGroup}
        choice={choice}
        customColor={customColor}
        nameOf={nameOf}
        groupName={groupName}
        customLabel={customName}
        isActive={isFamilyActive}
        onPick={onPick}
        onPickCustom={onPickCustom}
      />
    </>
  );
}
