# AGENTS.md — plugin-comment-meta

Standalone official OpenRin plugin (`@openrin/plugin-comment-meta`).

- Never import `@openrin/blog-core` (private to `openRin/Rin`).
- NEVER expose raw or masked IP addresses in public SSR, public API, or `CommentDTO.meta`.
- Use `chunkArray(ids, 80)` for all D1 `IN (...)` queries.
- Never use left accent borders, `innerHTML`, `waitUntil()`, or unexplained empty `catch {}`.
- Keep all 4 locale dictionaries (`en`, `zh-CN`, `zh-TW`, `ja`) in strict key parity.
- Verify with `bun run lint && bun run check && bun run test`.
