# Cloudflare 支持排查信息收集

产品：Cloudflare
服务：客户支持
来源：https://developers.cloudflare.com/support/troubleshooting/general-troubleshooting/gathering-information-for-troubleshooting-sites/

Cloudflare 支持文档要求：诊断站点问题并提交支持请求时，尽量收集完整证据。Cloudflare 支持不能代客户改配置。

HTTP 4xx / 5xx 优先用 curl 判断错误来自 Cloudflare 还是源站。做法是绕过 Cloudflare 代理，直接请求源站 IP。若直连源站也失败，应联系主机商。

CF-RAY 用来在 Cloudflare 日志里定位单次请求，提交支持时应一并提供。

其他常用证据：

- HAR：页面显示异常、资源失败、加载缓慢
- 浏览器控制台：JavaScript 或 CORS 错误
- traceroute / MTR：超时、丢包、部分网络不可达

HAR 可能含密码或支付信息，提交前应脱敏。Cloudflare 支持不接收 ZIP 等压缩包。
