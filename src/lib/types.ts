import * as v from "@openrin/contracts/validate";

export const COMMENT_META_PLUGIN_ID = "comment-meta" as const;
export const COMMENT_META_SETTING_KEY = "comment_meta.config" as const;
export const COMMENT_META_EXTRAS_KEY = "commentMetaById" as const;

export const COMMENT_META_TABLE_PROVENANCE = {
  table: "comment_client_meta",
  entityTagPrefix: "comments",
  entityIdColumns: ["comment_id"],
  publicColumns: ["os", "browser", "country", "region", "city"],
  privateFallback: true,
} as const;

export const LOCATION_GRANULARITIES = ["off", "country", "region", "city"] as const;
export type LocationGranularity = (typeof LOCATION_GRANULARITIES)[number];

export const ADMIN_IP_MODES = ["off", "masked", "full"] as const;
export type AdminIpMode = (typeof ADMIN_IP_MODES)[number];

export interface CommentMetaConfig {
  locationGranularity: LocationGranularity;
  showOs: boolean;
  showBrowser: boolean;
  adminIpMode: AdminIpMode;
}

export interface CommentMetaItem {
  label: string;
  title?: string;
  key?: string;
}

export interface CommentClientMetaRow {
  comment_id: number;
  os: string | null;
  browser: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  ip_display?: string | null;
}

export interface CommentAdminMetaPayload {
  os: string | null;
  browser: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  ipDisplay: string | null;
}

export const DEFAULT_COMMENT_META_CONFIG: CommentMetaConfig = {
  locationGranularity: "city",
  showOs: true,
  showBrowser: true,
  adminIpMode: "masked",
};

export function normalizeCommentMetaConfig(raw: unknown): CommentMetaConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_COMMENT_META_CONFIG };
  }
  const src = raw as Partial<CommentMetaConfig>;
  const locationGranularity: LocationGranularity =
    src.locationGranularity &&
    (LOCATION_GRANULARITIES as readonly string[]).includes(src.locationGranularity)
      ? src.locationGranularity
      : "city";
  const adminIpMode: AdminIpMode =
    src.adminIpMode && (ADMIN_IP_MODES as readonly string[]).includes(src.adminIpMode)
      ? src.adminIpMode
      : "masked";
  return {
    locationGranularity,
    showOs: src.showOs !== false,
    showBrowser: src.showBrowser !== false,
    adminIpMode,
  };
}

export function parseCommentMetaConfigJson(raw: string | null | undefined): CommentMetaConfig {
  if (!raw) return { ...DEFAULT_COMMENT_META_CONFIG };
  try {
    return normalizeCommentMetaConfig(JSON.parse(raw));
  } catch (err) {
    console.warn("[comment-meta] corrupt config JSON, failing closed to adminIpMode=off:", err);
    return { ...DEFAULT_COMMENT_META_CONFIG, adminIpMode: "off" };
  }
}

export const CommentMetaConfigSchema = v.object({
  locationGranularity: v.picklist(LOCATION_GRANULARITIES),
  showOs: v.boolean(),
  showBrowser: v.boolean(),
  adminIpMode: v.picklist(ADMIN_IP_MODES),
});

function parseIpv4Octets(raw: string): [number, number, number, number] | null {
  const parts = raw.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

function expandIpv6Hextets(raw: string): number[] | null {
  const zoneIdx = raw.indexOf("%");
  const addr = zoneIdx >= 0 ? raw.slice(0, zoneIdx) : raw;
  if (!addr.includes(":")) return null;

  const halves = addr.split("::");
  if (halves.length > 2) return null;

  const parseSide = (side: string, allowTrailingV4: boolean): number[] | null => {
    if (!side) return [];
    const tokens = side.split(":");
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i]!;
      if (tok.includes(".")) {
        if (!allowTrailingV4 || i !== tokens.length - 1) return null;
        const v4 = parseIpv4Octets(tok);
        if (!v4) return null;
        out.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(tok)) return null;
        out.push(Number.parseInt(tok, 16));
      }
    }
    return out;
  };

  if (halves.length === 1) {
    const groups = parseSide(halves[0]!, true);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSide(halves[0]!, false);
  const right = parseSide(halves[1]!, true);
  if (!left || !right) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 1) return null;
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

export function maskIpAddress(rawIp: string | null | undefined): string | null {
  const ip = typeof rawIp === "string" ? rawIp.trim().slice(0, 64) : "";
  if (!ip || ip === "anon") return null;

  // Reject plain IPv4 first if valid -> /24
  const v4 = parseIpv4Octets(ip);
  if (v4) {
    return `${v4[0]}.${v4[1]}.${v4[2]}.*`;
  }

  // Strictly expand IPv6 (rejects ip:port and malformed addresses)
  const hextets = expandIpv6Hextets(ip);
  if (!hextets) return null;

  // IPv4-mapped (::ffff:a.b.c.d / hex) or IPv4-compatible (::a.b.c.d) -> mask as IPv4 /24
  const isLeadingZero =
    hextets[0] === 0 &&
    hextets[1] === 0 &&
    hextets[2] === 0 &&
    hextets[3] === 0 &&
    hextets[4] === 0;
  if (isLeadingZero && (hextets[5] === 0xffff || hextets[5] === 0)) {
    const a = (hextets[6]! >> 8) & 0xff;
    const b = hextets[6]! & 0xff;
    const c = (hextets[7]! >> 8) & 0xff;
    return `${a}.${b}.${c}.*`;
  }

  // Standard IPv6 -> /48 (first 3 validated 16-bit hextets)
  return `${hextets
    .slice(0, 3)
    .map((h) => h.toString(16))
    .join(":")}::*`;
}

export function formatStoredIp(rawIp: string | null | undefined, mode: AdminIpMode): string | null {
  if (mode === "off") return null;
  const ip = typeof rawIp === "string" ? rawIp.trim().slice(0, 64) : "";
  if (!ip || ip === "anon") return null;
  return mode === "full" ? ip : maskIpAddress(ip);
}

export function formatLocationLabel(
  row: Pick<CommentClientMetaRow, "country" | "region" | "city">,
  granularity: LocationGranularity,
): string | null {
  if (granularity === "off") return null;
  const country = row.country?.trim() || "";
  const region = row.region?.trim() || "";
  const city = row.city?.trim() || "";
  if (country === "UNKNOWN" || country === "XX") return null;

  if (granularity === "country") {
    return country || null;
  }
  if (granularity === "region") {
    if (region && country && region !== country) return `${region}, ${country}`;
    return region || country || null;
  }
  // city
  if (city && country) return `${city}, ${country}`;
  if (region && country && region !== country) return `${region}, ${country}`;
  return city || region || country || null;
}

/** Public metadata items strictly exclude any IP information (raw or masked). */
export function buildPublicCommentMetaItems(
  row: Pick<CommentClientMetaRow, "os" | "browser" | "country" | "region" | "city">,
  config: CommentMetaConfig,
): CommentMetaItem[] {
  const items: CommentMetaItem[] = [];
  const location = formatLocationLabel(row, config.locationGranularity);
  if (location) {
    const titleParts =
      config.locationGranularity === "country"
        ? [row.country].filter(Boolean)
        : config.locationGranularity === "region"
          ? [row.country, row.region].filter(Boolean)
          : [row.country, row.region, row.city].filter(Boolean);
    items.push({
      key: "geo",
      label: location.slice(0, 64),
      ...(titleParts.length > 0 ? { title: titleParts.join(" · ").slice(0, 160) } : {}),
    });
  }
  if (config.showOs && row.os?.trim()) {
    items.push({ key: "os", label: row.os.trim().slice(0, 64) });
  }
  if (config.showBrowser && row.browser?.trim()) {
    items.push({ key: "browser", label: row.browser.trim().slice(0, 64) });
  }
  return items;
}
