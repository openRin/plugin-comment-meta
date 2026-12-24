import type { TranslationSections } from "@openrin/i18n/async";
import type {} from "./index.ts";

export async function loadCommentMetaAdminLocale(locale: string): Promise<TranslationSections> {
  switch (locale) {
    case "zh-TW":
      return (await import("./dictionaries/zh-TW.ts")).commentMetaAdmin;
    case "en":
      return (await import("./dictionaries/en.ts")).commentMetaAdmin;
    case "ja":
      return (await import("./dictionaries/ja.ts")).commentMetaAdmin;
    default:
      return (await import("./dictionaries/zh-CN.ts")).commentMetaAdmin;
  }
}
