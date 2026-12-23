import { apiRequest, mutateJson } from "@openrin/admin-runtime";
import type { CommentMetaConfig } from "../lib/types.ts";

export const commentMetaApi = {
  getConfig: () => apiRequest<CommentMetaConfig>("/api/v1/admin/comment-meta/config"),
  saveConfig: (config: CommentMetaConfig) =>
    mutateJson<CommentMetaConfig>("PUT", "/api/v1/admin/comment-meta/config", config),
  purgeIps: () =>
    mutateJson<{ ok: boolean; purged: number }>("POST", "/api/v1/admin/comment-meta/purge-ips", {}),
};
