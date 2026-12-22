# Cloudflare Managed Ruleset 说明

产品：Cloudflare
服务：WAF
组件：Cloudflare Managed Ruleset
来源：https://developers.cloudflare.com/waf/managed-rules/

Cloudflare Managed Ruleset 由 Cloudflare 安全团队维护，用于拦截已知攻击和部分零日漏洞。规则集会频繁更新。

可用性：

- Free 计划可使用 Free Managed Ruleset
- Pro、Business、Enterprise 可部署 Cloudflare Managed Ruleset
- 已部署 Cloudflare Managed Ruleset 时，不必再部署 Free Managed Ruleset

Managed Rules 会检查请求正文，检查长度受计划限制。Enterprise 默认上限是 128 KB。超出部分可能不会被完整分析。

Managed Rules 在 HTTP DDoS、Custom Rules、Rate Limiting 之后执行。前面阶段若已给出终止动作，Managed Rules 不再评估该请求。

2025-12-05 的公开事故复盘写明：受影响客户需要同时满足两件事——站点由较旧的 FL1 代理处理，并且部署了 Cloudflare Managed Ruleset。未部署该规则集、或不走 FL1 的流量，以及中国网络上的客户流量，当时没有受到同一影响。
