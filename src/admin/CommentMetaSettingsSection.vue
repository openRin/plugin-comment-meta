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
import type { AdminIpMode, LocationGranularity } from "../lib/types.ts";
import { commentMetaApi } from "./api.ts";

const { t } = useAdminI18n();
const tk = (key: string, params?: Record<string, unknown>) =>
  t(`commentMeta.${key}` as never, params as never);

const loading = ref(true);
const saving = ref(false);
const purging = ref(false);
const purgeDialogOpen = ref(false);

const locationGranularity = ref<LocationGranularity>("city");
const showOs = ref(true);
const showBrowser = ref(true);
const adminIpMode = ref<AdminIpMode>("masked");

const locationOptions = computed<RinSelectOption[]>(() => [
  { value: "off", label: tk("locOff") },
  { value: "country", label: tk("locCountry") },
  { value: "region", label: tk("locRegion") },
  { value: "city", label: tk("locCity") },
]);

const ipModeOptions = computed<RinSelectOption[]>(() => [
  { value: "off", label: tk("ipOff") },
  { value: "masked", label: tk("ipMasked") },
  { value: "full", label: tk("ipFull") },
]);

async function load() {
  loading.value = true;
  try {
    const cfg = await commentMetaApi.getConfig();
    locationGranularity.value = cfg.locationGranularity;
    showOs.value = cfg.showOs;
    showBrowser.value = cfg.showBrowser;
    adminIpMode.value = cfg.adminIpMode;
  } catch (err) {
    toastApiError(err, tk("loadFailed"));
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void load();
});

async function handleSave() {
  saving.value = true;
  try {
    const saved = await commentMetaApi.saveConfig({
      locationGranularity: locationGranularity.value,
      showOs: showOs.value,
      showBrowser: showBrowser.value,
      adminIpMode: adminIpMode.value,
    });
    locationGranularity.value = saved.locationGranularity;
    showOs.value = saved.showOs;
    showBrowser.value = saved.showBrowser;
    adminIpMode.value = saved.adminIpMode;
    toast.success(tk("savedNotice"));
  } catch (err) {
    toastApiError(err, tk("saveFailed"));
  } finally {
    saving.value = false;
  }
}

async function handlePurge() {
  purging.value = true;
  try {
    const res = await commentMetaApi.purgeIps();
    purgeDialogOpen.value = false;
    toast.success(tk("purgedNotice", { count: res.purged }));
  } catch (err) {
    toastApiError(err, tk("purgeFailed"));
  } finally {
    purging.value = false;
  }
}
</script>

<template>
  <AdminSectionCard :title="tk('title')" :description="tk('description')" :gap="4">
    <template #icon>
      <Globe2 :size="16" />
    </template>

    <RinColumn :gap="4">
      <RinColumn :gap="3">
        <span class="rin-text" data-size="sm" data-weight="semibold">
          {{ tk("publicSection") }}
        </span>
        <RinGrid :cols="2" :gap="4">
          <RinSelect
            id="cm-loc-granularity"
            :model-value="locationGranularity"
            :label="tk('locationLabel')"
            :options="locationOptions"
            @update:model-value="locationGranularity = $event as LocationGranularity"
          />
          <RinRow :gap="4" align="end" wrap style="padding-bottom: 0.375rem;">
            <RinCheckbox id="cm-show-os" v-model="showOs" :label="tk('showOsLabel')" />
            <RinCheckbox
              id="cm-show-browser"
              v-model="showBrowser"
              :label="tk('showBrowserLabel')"
            />
          </RinRow>
        </RinGrid>
      </RinColumn>

      <RinColumn :gap="3">
        <span class="rin-text" data-size="sm" data-weight="semibold">
          {{ tk("privacySection") }}
        </span>
        <RinSelect
          id="cm-admin-ip-mode"
          :model-value="adminIpMode"
          :label="tk('adminIpModeLabel')"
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
            {{ adminIpMode === "full" ? tk("gdprNoticeFull") : tk("gdprNoticeMasked") }}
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
          <span>{{ tk("purgeIpsBtn") }}</span>
        </RinButton>
        <RinButton size="sm" :disabled="loading || saving" @click="handleSave">
          <Save :size="14" />
          <span>{{ tk("saveSettings") }}</span>
        </RinButton>
      </RinRow>
    </RinColumn>
  </AdminSectionCard>

  <RinDialog v-model:open="purgeDialogOpen" :title="tk('purgeConfirmTitle')" size="sm">
    <RinColumn :gap="4">
      <p class="rin-text" data-size="sm" data-tone="muted" style="margin: 0; line-height: 1.55;">
        {{ tk("purgeConfirmDesc") }}
      </p>
      <RinRow justify="end" :gap="2">
        <RinButton variant="secondary" size="sm" @click="purgeDialogOpen = false">
          {{ tk("cancel") }}
        </RinButton>
        <RinButton variant="danger" size="sm" :disabled="purging" @click="handlePurge">
          {{ tk("purgeConfirmBtn") }}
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
