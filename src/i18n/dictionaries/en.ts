export const commentMetaAdmin = {
  commentMeta: {
    title: "Commenter Geo & Device",
    description:
      "Show commenter region, OS, and browser on public comments (IP addresses are never exposed publicly).",
    publicSection: "Public Display",
    locationLabel: "Location Granularity",
    locOff: "Hidden",
    locCountry: "Country code only",
    locRegion: "Region & country",
    locCity: "City & country",
    showOsLabel: "Show operating system",
    showBrowserLabel: "Show browser",
    privacySection: "Admin IP Retention & Privacy",
    adminIpModeLabel: "Store IP for Admin Moderation",
    ipOff: "Do not store IPs (strictest privacy)",
    ipMasked: "Store masked subnet (IPv4 /24, IPv6 /48)",
    ipFull: "Store full IP address",
    gdprNoticeMasked:
      "Masked IP subnets reduce identifiability, though some jurisdictions (such as GDPR in the EU/EEA) may still classify them as personal data. Disclose retention in your privacy policy if you serve visitors there.",
    gdprNoticeFull:
      "Legal & GDPR notice: Full IP addresses are personal data under GDPR and similar privacy laws. Enabling full IP storage carries compliance obligations (lawful basis, privacy notice, data minimization, and erasure). If you do not serve users in those regions, ensure your local regulations permit retention.",
    purgeIpsBtn: "Purge Stored IPs",
    purgeConfirmTitle: "Purge all stored IPs?",
    purgeConfirmDesc:
      "This clears all stored IP records while keeping parsed geo, OS, and browser info.",
    purgeConfirmBtn: "Purge Now",
    purgedNotice: "Cleared {{count}} stored IP record(s)",
    purgeFailed: "Failed to purge stored IPs",
    saveSettings: "Save Settings",
    savedNotice: "Comment metadata settings saved",
    saveFailed: "Failed to save comment metadata settings",
    loadFailed: "Failed to load comment metadata settings",
    cancel: "Cancel",
    adminIpTooltip: "Admin-only IP record",
  },
} as const;
