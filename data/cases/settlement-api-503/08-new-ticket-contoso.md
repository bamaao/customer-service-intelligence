# 新工单 Contoso

组织：Contoso
产品：结算API
服务：清分
组件：PayGateway
版本：4.1.1
环境：prod-cn
症状：超时
错误：503

摘要：结算API 升级到 4.1.1 后，Contoso 结算提交返回 503

Contoso 报告：生产环境 `prod-cn` 升级到 4.1.1 之后，提交结算单返回 HTTP 503，结算单没有生成。失败大约出现在提交后 20 秒。查询接口仍然正常。

客户影响：Contoso 有 4 笔结算单失败。

症状、版本、环境和错误码与 Northwind 的报障相同。这张工单应关联到同一个 Problem，并复用已有 Bug，不重复创建。
