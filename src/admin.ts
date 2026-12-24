import { defineAdminPlugin } from "@openrin/plugin-kernel/admin";
import { defineAsyncComponent } from "vue";
import { loadCommentMetaAdminLocale } from "./i18n/admin-async.ts";

const CommentMetaSettingsSection = defineAsyncComponent(
  () => import("./admin/CommentMetaSettingsSection.vue"),
);
const CommentAdminMetaBadge = defineAsyncComponent(
  () => import("./admin/CommentAdminMetaBadge.vue"),
);

export const commentMetaAdminPlugin = defineAdminPlugin({
  id: "comment-meta",
  inject: ["admin"],
  apply(ctx) {
    const admin = ctx.require("admin");
    ctx.onDispose(admin.addLocaleLoader(loadCommentMetaAdminLocale));
    ctx.onDispose(
      admin.addSlot("settings:sections", {
        id: "comment-meta-settings",
        component: CommentMetaSettingsSection,
        order: 36,
        titleKey: "commentMeta.title",
        group: "content",
        keywords: [
          "comment",
          "comments",
          "geo",
          "location",
          "ip",
          "ua",
          "device",
          "browser",
          "os",
          "privacy",
          "gdpr",
        ],
      }),
    );
    ctx.onDispose(
      admin.addSlot("comments:item-meta", {
        id: "comment-meta-admin-ip",
        component: CommentAdminMetaBadge,
        order: 10,
      }),
    );
  },
});

export default commentMetaAdminPlugin;
