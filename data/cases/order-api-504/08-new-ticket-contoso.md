# 新工单 Contoso

组织：Contoso
产品：订单API
服务：结算
组件：APIGateway
版本：3.2.1
环境：prod-cn
症状：超时
错误：504

摘要：订单API 升级到 3.2.1 后，Contoso 订单提交返回 504

Contoso 报告：生产环境 `prod-cn` 升级到 3.2.1 之后，提交订单返回 HTTP 504，订单没有生成。失败大约出现在提交后 30 秒。查询接口仍然正常。

客户影响：Contoso 有 5 笔订单失败。

症状、版本、环境和错误码与 Northwind 的报障相同。这张工单应关联到同一个 Problem，并复用已有 Bug，不重复创建。
