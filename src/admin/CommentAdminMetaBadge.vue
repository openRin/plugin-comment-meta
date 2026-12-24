<script setup lang="ts">
import { useAdminI18n } from "@openrin/admin-runtime";
import { computed } from "vue";
import type {} from "../i18n/index.ts";
import { COMMENT_META_PLUGIN_ID, type CommentAdminMetaPayload } from "../lib/types.ts";

const props = defineProps<{
  comment?: {
    pluginMeta?: Record<string, unknown>;
  };
}>();

const { t } = useAdminI18n();

const ipDisplay = computed<string | null>(() => {
  const raw = props.comment?.pluginMeta?.[COMMENT_META_PLUGIN_ID] as
    | CommentAdminMetaPayload
    | undefined;
  return raw?.ipDisplay?.trim() || null;
});
</script>

<template>
  <span
    v-if="ipDisplay"
    class="rin-comment-meta-admin-ip"
    :title="t('commentMeta.adminIpTooltip')"
  >
    IP {{ ipDisplay }}
  </span>
</template>
