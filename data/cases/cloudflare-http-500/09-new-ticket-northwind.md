# 新工单 Northwind

组织：Northwind
产品：Cloudflare
服务：CDN 与 WAF
组件：FL1 代理
症状：网站返回 HTTP 500
错误：500
来源：https://blog.cloudflare.com/5-december-2025-outage/

摘要：Cloudflare 代理返回 HTTP 500，Northwind 网站无法打开

Northwind 报告：2025-12-05 08:47 UTC 之后，访客打开站点得到 HTTP 500。错误页正文含有 cloudflare。同一时段直接访问源站仍然正常。站点已部署 Cloudflare Managed Ruleset。`/cdn-cgi/trace` 仍可打开。客户没有改 Page Rules，也没有发布 Workers。

客户影响：Northwind 公开站点在该时间窗内无法完成页面访问。

请支持团队按手册 Cloudflare500 收集域名、时间与时区、`/cdn-cgi/trace` 和 CF-RAY，并对照已有的相似工单、Bug 和 2025-12-05 事故记录。
