<script setup lang="ts">
import { toastApiError, useAdminI18n } from "@openrin/admin-runtime";
import { AdminSectionCard } from "@openrin/admin-ui";
import {
  RinButton,
  RinCheckbox,
  RinColumn,
  RinDialog,
  RinGrid,
  RinRow,
  RinSelect,
  type RinSelectOption,
  toast,
} from "@openrin/ui";
import { Globe2, Info, Save, ShieldAlert, Trash2 } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import type {} from "../i18n/index.ts";
import type { AdminIpMode, CommentMetaConfig, LocationGranularity } from "../lib/types.ts";
import { commentMetaApi } from "./api.ts";

const { t } = useAdminI18n();

const loading = ref(true);
const loadError = ref(false);
const saving = ref(false);
const purging = ref(false);
const purgeDialogOpen = ref(false);

const locationGranularity = ref<LocationGranularity>("city");
const showOs = ref(true);
const showBrowser = ref(true);
const adminIpMode = ref<AdminIpMode>("masked");
const baseline = ref<CommentMetaConfig | null>(null);

const isDirty = computed(() => {
  if (!baseline.value) return false;
  return (
    locationGranularity.value !== baseline.value.locationGranularity ||
    showOs.value !== baseline.value.showOs ||
    showBrowser.value !== baseline.value.showBrowser ||
    adminIpMode.value !== baseline.value.adminIpMode
  );
});

const locationOptions = computed<RinSelectOption[]>(() => [
  { value: "off", label: t("commentMeta.locOff") },
  { value: "country", label: t("commentMeta.locCountry") },
  { value: "region", label: t("commentMeta.locRegion") },
  { value: "city", label: t("commentMeta.locCity") },
]);

const ipModeOptions = computed<RinSelectOption[]>(() => [
  { value: "off", label: t("commentMeta.ipOff") },
  { value: "masked", label: t("commentMeta.ipMasked") },
  { value: "full", label: t("commentMeta.ipFull") },
]);

function applyConfig(cfg: CommentMetaConfig) {
  locationGranularity.value = cfg.locationGranularity;
  showOs.value = cfg.showOs;
  showBrowser.value = cfg.showBrowser;
  adminIpMode.value = cfg.adminIpMode;
  baseline.value = { ...cfg };
}

async function load() {
  loading.value = true;
  loadError.value = false;
  try {
    const cfg = await commentMetaApi.getConfig();
    applyConfig(cfg);
  } catch (err) {
    loadError.value = true;
    toastApiError(err, t("commentMeta.loadFailed"));
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void load();
});

async function handleSave() {
  if (loading.value || saving.value || loadError.value || !isDirty.value) return;
  saving.value = true;
  try {
    const saved = await commentMetaApi.saveConfig({
      locationGranularity: locationGranularity.value,
      showOs: showOs.value,
      showBrowser: showBrowser.value,
      adminIpMode: adminIpMode.value,
    });
    applyConfig(saved);
    toast.success(t("commentMeta.savedNotice"));
  } catch (err) {
    toastApiError(err, t("commentMeta.saveFailed"));
  } finally {
    saving.value = false;
  }
}

async function handlePurge() {
  purging.value = true;
  try {
    const res = await commentMetaApi.purgeIps();
    purgeDialogOpen.value = false;
    toast.success(t("commentMeta.purgedNotice", { count: res.purged }));
  } catch (err) {
    toastApiError(err, t("commentMeta.purgeFailed"));
  } finally {
    purging.value = false;
  }
}
</script>

<template>
  <AdminSectionCard
    :title="t('commentMeta.title')"
    :description="t('commentMeta.description')"
    :gap="4"
  >
    <template #icon>
      <Globe2 :size="16" />
    </template>

    <RinColumn :gap="4">
      <RinColumn :gap="3">
        <span class="rin-text" data-size="sm" data-weight="semibold">
          {{ t("commentMeta.publicSection") }}
        </span>
        <RinGrid :cols="2" :gap="4">
          <RinSelect
            id="cm-loc-granularity"
            :model-value="locationGranularity"
            :label="t('commentMeta.locationLabel')"
            :options="locationOptions"
            @update:model-value="locationGranularity = $event as LocationGranularity"
          />
          <RinRow :gap="4" align="end" wrap style="padding-bottom: 0.375rem;">
            <RinCheckbox
              id="cm-show-os"
              v-model="showOs"
              :label="t('commentMeta.showOsLabel')"
            />
            <RinCheckbox
              id="cm-show-browser"
              v-model="showBrowser"
              :label="t('commentMeta.showBrowserLabel')"
            />
          </RinRow>
        </RinGrid>
      </RinColumn>

      <RinColumn :gap="3">
        <span class="rin-text" data-size="sm" data-weight="semibold">
          {{ t("commentMeta.privacySection") }}
        </span>
        <RinSelect
          id="cm-admin-ip-mode"
          :model-value="adminIpMode"
          :label="t('commentMeta.adminIpModeLabel')"
          :options="ipModeOptions"
          @update:model-value="adminIpMode = $event as AdminIpMode"
        />

        <div
          v-if="adminIpMode !== 'off'"
          class="cm-privacy-note"
          :data-tone="adminIpMode === 'full' ? 'warning' : 'muted'"
        >
          <ShieldAlert v-if="adminIpMode === 'full'" :size="15" class="cm-privacy-icon" />
          <Info v-else :size="15" class="cm-privacy-icon" />
          <p class="rin-text" data-size="xs" style="margin: 0; line-height: 1.55;">
            {{
              adminIpMode === "full"
                ? t("commentMeta.gdprNoticeFull")
                : t("commentMeta.gdprNoticeMasked")
            }}
          </p>
        </div>
      </RinColumn>

      <RinRow justify="between" align="center" wrap :gap="2">
        <RinButton
          variant="secondary"
          size="sm"
          :disabled="loading || purging"
          @click="purgeDialogOpen = true"
        >
          <Trash2 :size="14" />
          <span>{{ t("commentMeta.purgeIpsBtn") }}</span>
        </RinButton>
        <RinButton
          size="sm"
          :disabled="loading || saving || loadError || !isDirty"
          @click="handleSave"
        >
          <Save :size="14" />
          <span>{{ t("commentMeta.saveSettings") }}</span>
        </RinButton>
      </RinRow>
    </RinColumn>
  </AdminSectionCard>

  <RinDialog
    v-model:open="purgeDialogOpen"
    :title="t('commentMeta.purgeConfirmTitle')"
    size="sm"
  >
    <RinColumn :gap="4">
      <p class="rin-text" data-size="sm" data-tone="muted" style="margin: 0; line-height: 1.55;">
        {{ t("commentMeta.purgeConfirmDesc") }}
      </p>
      <RinRow justify="end" :gap="2">
        <RinButton variant="secondary" size="sm" @click="purgeDialogOpen = false">
          {{ t("commentMeta.cancel") }}
        </RinButton>
        <RinButton variant="danger" size="sm" :disabled="purging" @click="handlePurge">
          {{ t("commentMeta.purgeConfirmBtn") }}
        </RinButton>
      </RinRow>
    </RinColumn>
  </RinDialog>
</template>

<style scoped lang="less">
.cm-privacy-note {
  display: flex;
  align-items: flex-start;
  gap: 0.625rem;
  padding: 0.75rem 0.875rem;
  border-radius: var(--rin-radius-md);
  border: 1px solid var(--rin-border);
  background: var(--rin-surface);
  color: var(--rin-text-muted);

  &[data-tone="warning"] {
    background: color-mix(in srgb, var(--rin-warning, #d97706) 8%, var(--rin-surface));
    border-color: color-mix(in srgb, var(--rin-warning, #d97706) 28%, var(--rin-border));
    color: var(--rin-text);
  }
}

.cm-privacy-icon {
  flex-shrink: 0;
  margin-top: 2px;
}
</style>
