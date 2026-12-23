export interface ParsedClientDevice {
  os: string | null;
  browser: string | null;
}

interface RequestHeaderReader {
  header?(name: string): string | undefined;
  headers?: Readonly<Record<string, string>>;
}

function readHeader(req: RequestHeaderReader, name: string): string {
  const raw =
    typeof req.header === "function" ? req.header(name) : req.headers?.[name.toLowerCase()];
  return typeof raw === "string" ? raw.trim().slice(0, 512) : "";
}

function stripQuotes(val: string): string {
  return val.replace(/^["']+|["']+$/g, "").trim();
}

function parseClientHintPlatform(req: RequestHeaderReader): string | null {
  const platform = stripQuotes(readHeader(req, "sec-ch-ua-platform")).toLowerCase();
  if (!platform || platform === "unknown") return null;
  if (platform.includes("macos") || platform === "mac os x") return "macOS";
  if (platform.includes("windows")) return "Windows";
  if (platform.includes("android")) return "Android";
  if (platform.includes("ios")) return "iOS";
  if (platform.includes("chrome os") || platform.includes("chromeos")) return "ChromeOS";
  if (platform.includes("linux")) return "Linux";
  return null;
}

function parseClientHintBrowser(req: RequestHeaderReader): string | null {
  const ch = readHeader(req, "sec-ch-ua");
  if (!ch) return null;
  const lower = ch.toLowerCase();
  if (lower.includes('"microsoft edge"')) return "Edge";
  if (lower.includes('"brave"')) return "Brave";
  if (lower.includes('"opera"')) return "Opera";
  if (lower.includes('"vivaldi"')) return "Vivaldi";
  if (lower.includes('"google chrome"')) return "Chrome";
  if (lower.includes('"chromium"')) return "Chromium";
  return null;
}

function parseOsFromUa(ua: string): string | null {
  if (!ua) return null;
  const lower = ua.toLowerCase();
  if (lower.includes("iphone") || lower.includes("ipod")) return "iOS";
  if (lower.includes("ipad")) return "iPadOS";
  if (lower.includes("android")) return "Android";
  if (lower.includes("cros")) return "ChromeOS";
  if (lower.includes("windows nt 10.0")) return "Windows";
  if (lower.includes("windows nt")) return "Windows";
  if (lower.includes("mac os x") || lower.includes("macintosh")) return "macOS";
  if (lower.includes("ubuntu")) return "Ubuntu";
  if (lower.includes("fedora")) return "Fedora";
  if (lower.includes("linux")) return "Linux";
  return null;
}

function parseBrowserFromUa(ua: string): string | null {
  if (!ua) return null;
  const lower = ua.toLowerCase();
  if (lower.includes("edg/") || lower.includes("edga/") || lower.includes("edgios/")) return "Edge";
  if (lower.includes("opr/") || lower.includes("opera/")) return "Opera";
  if (lower.includes("vivaldi/")) return "Vivaldi";
  if (lower.includes("brave/")) return "Brave";
  if (lower.includes("samsungbrowser/")) return "Samsung Browser";
  if (lower.includes("firefox/") || lower.includes("fxios/")) return "Firefox";
  if (lower.includes("chrome/") || lower.includes("crios/")) return "Chrome";
  if (lower.includes("safari/") && lower.includes("version/")) return "Safari";
  if (lower.includes("micromessenger/")) return "WeChat";
  return null;
}

/** Zero-dependency, ReDoS-safe device & browser detector using Client Hints then User-Agent. */
export function parseClientDevice(req: RequestHeaderReader): ParsedClientDevice {
  const ua = readHeader(req, "user-agent");
  const os = parseClientHintPlatform(req) ?? parseOsFromUa(ua);
  const browser = parseClientHintBrowser(req) ?? parseBrowserFromUa(ua);
  return { os, browser };
}
