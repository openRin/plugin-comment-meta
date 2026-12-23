# 评论者属地与设备

`comment-meta`（`@openrin/plugin-comment-meta`）是 OpenRin 官方独立插件，基于 `#805` 的受控透传扩展钩子，在公开评论区展示评论者的粗粒度属地（城市/省州/国家）、操作系统与浏览器（**前台绝不暴露任何 IP 信息**），并在管理后台提供可选的三档 IP 留存策略（关闭 / 脱敏网段 / 完整 IP）、GDPR 风险提示与一键清理工具。

## 界面预览

![公开评论区展示评论者属地、操作系统与浏览器](/screenshots/plugin-comment-meta-public.webp)

![后台设置中的属地粒度、IP 留存策略与 GDPR 合规提示](/screenshots/plugin-comment-meta-admin.webp)

## 安装与配置

### 1. 安装插件

```bash
RIN_PLUGINS="openRin/plugin-comment-meta#main"
```

> 需要 `openRin/Rin` 已包含 `#805` 插件扩展钩子（脱敏 `request`、`comments:hydrate-batch-plan`、`comments:item-meta`）。

### 2. 配置展示与隐私策略

前往 **管理后台 → 站点设置 → 评论者属地与设备**：

- **属地展示粒度**：隐藏 / 仅国家代码 / 省州与国家 / 城市与国家（依赖 Cloudflare `request.cf`；自托管无该字段时自动省略）；
- **设备信息开关**：按需开启操作系统（OS）与浏览器（Browser）展示；
- **后台审核 IP 留存策略**：
  - `off`：不存储任何 IP（最严格隐私）；
  - `masked`（默认）：仅存储脱敏网段（IPv4 `/24`、IPv6 `/48`）；
  - `full`：存储完整 IP 地址（开启后设置页将提示 GDPR 与法律合规风险，站长需自行确认适用法规与隐私告知义务）；
- 点击 **一键清理已存 IP** 可随时清空所有历史记录的 `ip_display` 字段，保留属地与设备解析结果。

<details>
<summary>开发者参考（存储表、API 与钩子）</summary>

- `ownedTables`：`["comment_client_meta"]`（`comment_id` 主键外键级联删除、`os`、`browser`、`country`、`region`、`city`、`ip_display`、`created_at`）。
- 路由（需 `site:manage`）：
  - `GET` / `PUT /api/v1/admin/comment-meta/config`
  - `POST /api/v1/admin/comment-meta/purge-ips`
- 钩子：`comment:after-create`（跳过 `source === "admin"`）、`comments:hydrate-batch-plan`（公开响应不查不吐 `ip_display`）、`comment:after-delete`、`comment:after-batch`。
- SSR：`extendPageBatch("entry")` 显式不查询 `ip_display`，通过 `state.extras.commentMetaById` 注入公开纯文本元信息。

</details>
