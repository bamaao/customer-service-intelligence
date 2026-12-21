# 订单 API 504 案卷

这条案卷对应 Customer Service Intelligence 规格第 5 章的典型场景：客户升级到 3.2.1 后，订单提交接口出现 HTTP 504，订单失败。

资料先写在本目录，再按同一正文写进演示站点。调查开始前只准备知识页和历史工作项；新工单等知识编译完成后再提交。

## 产品与客户

- 产品：订单API
- 服务：结算
- 组件：APIGateway
- 版本：3.2.0 正常，3.2.1 发布后出现超时
- 客户组织：Northwind、Contoso

## 调查开始前

| 文件 | 落到站点的位置 |
| --- | --- |
| `01-product.md` | Confluence 页 |
| `02-release-3.2.1.md` | Confluence 页 |
| `03-runbook-504.md` | Confluence 页 |
| `04-history-ticket.md` | JSM 历史工单，组织 Northwind |
| `05-bug.md` | 未关闭 Bug |
| `06-incident.md` | 已解决 Incident |

## 调查开始后

| 文件 | 落到站点的位置 |
| --- | --- |
| `07-new-ticket-northwind.md` | 第一张新工单，组织 Northwind |
| `08-new-ticket-contoso.md` | 第二家客户的同类工单，组织 Contoso |

手册正文里有变更名和提交哈希。应用读不到 Bitbucket 时，页面上的代码变更保持为空。
