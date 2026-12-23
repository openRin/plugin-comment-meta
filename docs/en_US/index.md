# Commenter Geo & Device

`comment-meta` (`@openrin/plugin-comment-meta`) is an official standalone OpenRin plugin built on the `#805` controlled pass-through hooks. It displays commenters' coarse geo-location, operating system, and browser on public comments (**IP addresses are never exposed publicly**), and provides optional admin-only IP retention modes (`off` / `masked` / `full`) with GDPR compliance notices and one-click IP purging.

## Screenshots

![Public comment thread displaying commenter location, OS, and browser](/screenshots/plugin-comment-meta-public.webp)

![Comment metadata privacy and IP retention settings in Admin](/screenshots/plugin-comment-meta-admin.webp)

## Installation & Setup

### 1. Install the plugin

```bash
RIN_PLUGINS="openRin/plugin-comment-meta#main"
```

> Requires `openRin/Rin` with the `#805` plugin extension hooks (sanitized `request`, `comments:hydrate-batch-plan`, and `comments:item-meta`).

### 2. Configure display and privacy policy

Open **Admin → Settings → Commenter Geo & Device**:

- **Location Granularity**: off, country code, region & country, or city & country (reads Cloudflare `request.cf`; gracefully omitted on self-hosted runtimes without it);
- **Device Toggles**: independently show/hide OS and browser;
- **Admin IP Retention**:
  - `off`: store no IP data at all;
  - `masked` (default): store masked subnet only (IPv4 `/24`, IPv6 `/48`);
  - `full`: store full IP address (displays a GDPR & legal compliance risk notice; ensure your privacy policy and local regulations permit retention);
- Use **Purge Stored IPs** anytime to clear `ip_display` across all existing rows while keeping parsed geo, OS, and browser info.

<details>
<summary>Developer Reference (Table, API & Hooks)</summary>

- `ownedTables`: `["comment_client_meta"]` (`comment_id` PK with `ON DELETE CASCADE`, `os`, `browser`, `country`, `region`, `city`, `ip_display`, `created_at`).
- Routes (`site:manage`):
  - `GET` / `PUT /api/v1/admin/comment-meta/config`
  - `POST /api/v1/admin/comment-meta/purge-ips`
- Hooks: `comment:after-create` (skips `source === "admin"`), `comments:hydrate-batch-plan` (public scope never queries or returns `ip_display`), `comment:after-delete`, `comment:after-batch`.
- SSR: `extendPageBatch("entry")` never selects `ip_display` and writes public plain-text metadata to `state.extras.commentMetaById`.

</details>
