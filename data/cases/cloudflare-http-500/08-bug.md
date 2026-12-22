# 未关闭 Bug

产品：Cloudflare
服务：CDN 与 WAF
组件：FL1 代理
症状：网站返回 HTTP 500
错误：500
变更：关闭内部 WAF 测试工具
来源：https://blog.cloudflare.com/5-december-2025-outage/

摘要：Cloudflare FL1 代理对 execute 规则施加 killswitch 后返回 HTTP 500

这张 Bug 记录 Cloudflare 在 2025-12-05 公开复盘里已经写出的缺陷，状态保持未关闭，便于和新工单关联：

- 内部 WAF 测试规则通过 `execute` 动作调用子规则集。
- 全局配置对该 `execute` 规则施加 killswitch 后，规则被跳过。
- FL1 随后仍按 `action == "execute"` 读取 `rule_result.execute`，该对象已不存在，Lua 报错 `attempt to index field 'execute' (a nil value)`。
- 结果是部署了 Cloudflare Managed Ruleset、并由 FL1 处理的请求返回 HTTP 500。
- 同一缺陷在 FL2 的 Rust 实现里没有出现。

公开复盘给出的当场缓解是回滚这次全局配置。代码层修复没有在这篇复盘里写成已发布版本。新的客户工单应关联这张已有 Bug，不重复创建。

这张 Bug 支持“FL1 规则模块空对象”这一候选原因。单独不能代替客户验证。
