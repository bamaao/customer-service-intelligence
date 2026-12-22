# 新工单 Contoso

组织：Contoso
产品：Cloudflare
服务：CDN 与 WAF
组件：FL1 代理
症状：网站返回 HTTP 500
错误：500
来源：https://blog.cloudflare.com/5-december-2025-outage/

摘要：Cloudflare 代理返回 HTTP 500，Contoso 网站无法打开

Contoso 报告：2025-12-05 08:48 UTC 之后，站点经 Cloudflare 访问返回 HTTP 500，错误页正文含有 cloudflare-nginx。源站健康检查正常。站点部署了 Cloudflare Managed Ruleset。客户附上了失败 URL 和发生时间，尚未提供 CF-RAY。

客户影响：Contoso 的站点访客在该时间窗内看到 500。

症状、错误码和时间窗与 Northwind 的报障相同。这张工单应关联到同一个 Problem，并复用已有 Bug，不重复创建。
