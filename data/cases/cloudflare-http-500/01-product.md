# Cloudflare 代理、CDN 与 WAF 产品说明

产品：Cloudflare
服务：CDN 与 WAF
组件：FL1 代理
来源：https://developers.cloudflare.com/waf/managed-rules/
来源：https://blog.cloudflare.com/5-december-2025-outage/

Cloudflare 把客户网站流量接入自己的全球网络。请求先到达 Cloudflare 边缘，再由核心代理处理安全与性能策略，必要时回源。

WAF Managed Rules 在 `http_request_firewall_managed` 阶段检查请求。Cloudflare Managed Ruleset 由 Cloudflare 安全团队维护，覆盖常见攻击手法和部分零日漏洞。付费计划可以部署该规则集。

Cloudflare 公开说明里，核心代理有两代：较旧的 FL1，以及后来的 FL2。客户站点由哪一代代理处理，会影响部分故障是否出现。

支持排查时，工单应写明域名、发生时间与时区、HTTP 状态码、是否启用 Cloudflare Managed Ruleset，以及 `/cdn-cgi/trace` 或 CF-RAY。
