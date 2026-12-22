# 历史工单

组织：Northwind
产品：Cloudflare
服务：CDN 与 WAF
组件：核心代理
症状：网站返回 HTTP 5xx
错误：500
来源：https://blog.cloudflare.com/18-november-2025-outage/

摘要：Cloudflare 代理在 2025-11-18 返回 HTTP 500，网站无法打开

Northwind 报告：2025-11-18 约 11:20 UTC 之后，站点经 Cloudflare 访问时出现 HTTP 500 或 Cloudflare 错误页。源站监控没有同步出现同等规模的应用错误。客户提供了域名和大致发生时间，当时没有附上 `/cdn-cgi/trace`。

这张历史工单按 Cloudflare 公开事故里的客户可见症状重建，用来对照后续同类报障。它证明 5xx 已经出现过，本身不是 2025-12-05 故障的已确认根因。
