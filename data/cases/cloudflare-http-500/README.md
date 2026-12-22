# Cloudflare HTTP 500 案卷

这条案卷使用 Cloudflare 公开发布的支持文档和事故复盘，不使用该公司未公开的内部客服工单。客户工单是按公开事故里的客户可见症状重建的演示工单，组织名沿用站点上已有的 Northwind 和 Contoso。

## 公开来源

- Error 500：https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-500/
- Cloudflare 5xx：https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/
- 收集排查信息：https://developers.cloudflare.com/support/troubleshooting/general-troubleshooting/gathering-information-for-troubleshooting-sites/
- Managed Rules：https://developers.cloudflare.com/waf/managed-rules/
- 2025-11-18 事故：https://blog.cloudflare.com/18-november-2025-outage/
- 2025-12-05 事故：https://blog.cloudflare.com/5-december-2025-outage/

## 调查开始前

| 文件 | 落到站点的位置 |
| --- | --- |
| `01-product.md` | Confluence 页 |
| `02-error-500.md` | Confluence 页 |
| `03-gather-info.md` | Confluence 页 |
| `04-managed-rules.md` | Confluence 页 |
| `05-incident-2025-11-18.md` | Confluence 页，并建成已解决 Incident |
| `06-incident-2025-12-05.md` | Confluence 页，并建成已解决 Incident |
| `07-history-ticket.md` | JSM 历史工单，组织 Northwind |
| `08-bug.md` | 未关闭 Bug |

## 调查开始后

| 文件 | 落到站点的位置 |
| --- | --- |
| `09-new-ticket-northwind.md` | 第一张新工单，组织 Northwind |
| `10-new-ticket-contoso.md` | 第二家客户的同类工单，组织 Contoso |
