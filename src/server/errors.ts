import type { SupportedLocale } from "@openrin/contracts/lite";
import type { AssertExactFlatKeys } from "@openrin/i18n";
import { registerServerErrors } from "@openrin/i18n/errors";

const COMMENT_META_ERRORS_EN = {
  "commentMeta.invalidConfig": "Invalid comment metadata settings payload",
} as const;

export type CommentMetaServerErrorKey = keyof typeof COMMENT_META_ERRORS_EN;

const COMMENT_META_ERRORS_ZH_CN = {
  "commentMeta.invalidConfig": "评论属地与设备配置参数无效",
} as const;

const COMMENT_META_ERRORS_ZH_TW = {
  "commentMeta.invalidConfig": "評論屬地與裝置設定參數無效",
} as const;

const COMMENT_META_ERRORS_JA = {
  "commentMeta.invalidConfig": "コメント地域・端末情報の設定パラメータが無効です",
} as const;

type _AssertZhCn = AssertExactFlatKeys<
  typeof COMMENT_META_ERRORS_EN,
  typeof COMMENT_META_ERRORS_ZH_CN
>;
type _AssertZhTw = AssertExactFlatKeys<
  typeof COMMENT_META_ERRORS_EN,
  typeof COMMENT_META_ERRORS_ZH_TW
>;
type _AssertJa = AssertExactFlatKeys<typeof COMMENT_META_ERRORS_EN, typeof COMMENT_META_ERRORS_JA>;

export type _CommentMetaServerErrorParityChecked = [_AssertZhCn, _AssertZhTw, _AssertJa];

declare module "@openrin/i18n" {
  interface ServerErrorKeyRegistry extends Record<CommentMetaServerErrorKey, true> {}
}

export const COMMENT_META_SERVER_ERRORS: Record<
  SupportedLocale,
  Record<CommentMetaServerErrorKey, string>
> = {
  en: COMMENT_META_ERRORS_EN,
  "zh-CN": COMMENT_META_ERRORS_ZH_CN,
  "zh-TW": COMMENT_META_ERRORS_ZH_TW,
  ja: COMMENT_META_ERRORS_JA,
};

let registered = false;

export function registerCommentMetaServerErrors(): void {
  if (registered) return;
  registered = true;
  registerServerErrors("en", COMMENT_META_ERRORS_EN);
  registerServerErrors("zh-CN", COMMENT_META_ERRORS_ZH_CN);
  registerServerErrors("zh-TW", COMMENT_META_ERRORS_ZH_TW);
  registerServerErrors("ja", COMMENT_META_ERRORS_JA);
}
