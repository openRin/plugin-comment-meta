import type { TranslationSections } from "@openrin/i18n/async";
import type {} from "./index.ts";

export async function loadCommentMetaAdminLocale(locale: string): Promise<TranslationSections> {
  let dict: Record<string, string>;
  switch (locale) {
    case "zh-TW":
      dict = (await import("./dictionaries/zh-TW.ts")).commentMetaAdmin;
      break;
    case "en":
      dict = (await import("./dictionaries/en.ts")).commentMetaAdmin;
      break;
    case "ja":
      dict = (await import("./dictionaries/ja.ts")).commentMetaAdmin;
      break;
    default:
      dict = (await import("./dictionaries/zh-CN.ts")).commentMetaAdmin;
      break;
  }
  return { commentMeta: dict };
}
