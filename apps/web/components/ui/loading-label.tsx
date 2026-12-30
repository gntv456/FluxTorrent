"use client";

import { useI18n } from "@/i18n/client";

/** Only the default label reads locale context. */
export function LoadingLabel() {
  return useI18n().dict.common.loading;
}
