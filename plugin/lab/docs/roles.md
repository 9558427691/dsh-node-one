# 生、并、退、回

角色围绕一个要回答的问题建立。先给问题一个范围，再决定是否值得增加角色。一个执行者可以承担多个相容的角色。普通小任务可直接用 decision 或 debt。

代码与示例为待检验草案，示例角色均为虚构占位符。使用时让实际执行者分别填写自己的标识，不要以同一人换名冒充独立复验。这里的交接只改变台账中的责任归属，宿主仍需把事项提供给接收者。

## 角色及责任

| hat | 主要问题 |
|---|---|
| lead 主控 | 用户现在需要做出哪项决定？ |
| builder 建造者 | 最小改动能否满足冻结的行为？ |
| critic 质疑者 | 哪个反例会推翻当前结论？ |
| verifier 复现者 | 非修复者能否复现同样的前后差异？ |
| reality 现实官 | 在真实使用条件下还有什么没得到证据？ |
| editor 收敛编辑 | 还要保留什么、停止什么、移交什么？ |

scope 对同一事项使用完全一致的字符串，例如 LG-AUTONEXT。相同范围内，建造者和复现者不得由同一 actor 承担，退位也不重置这项限制。建造和复现的未决任务只能移交给同类角色。角色记录不会给任何问题自动签字。身份、角色范围和工作量均为声明，时间与资源预算由执行者自行遵守。

## 操作速查

每次发一个请求。所有操作均带 action、id、actor。问号表示可选。

| 动作 | 额外字段 | 效果 |
|---|---|---|
| role_start | hat, scope, question, boundary, allowance, trigger, mandateId?, linked? | 建立角色和一条主问题 decision。trigger 写需要回归的条件 |
| decision | title, roleId?, linked? | 创建决策，roleId 绑定当前在岗角色 |
| debt | title, trigger, roleId?, linked? | 创建有负责人的现实债 |
| resolve / settle | note, evidence | 当前负责人用条目编号分别处理决策或现实债，写简明依据和证据位置 |
| role_merge / role_transfer | targetRole, note | 原负责人发起合并或整组移交，暂时冻结全部未决项 |
| role_accept / role_cancel | targetRole, note | 在原角色 id 下确认接收或撤回。只能由目标负责人接收，双方均可取消 |
| role_retire | note, evidence | 没有未决项和收到的交接请求时，留下凭据后退位 |
| role_return | question, allowance, note, boundary?, trigger?, mandateId?, linked? | 退位或合并后由原负责人说明触发情况，以新问题开启下一次委任 |

主问题编号默认按角色 id 加 .q1、.q2 递增。可自定义 mandateId 以避开冲突。角色在岗期间生成的附加决策或现实债必须显式传入 roleId 才归入它的责任列表。省略时直接归创建人负责。linked 只引用现有条目，不替它们做决定，也不会改变关联软件问题的负责人、状态或验收条件。

## 流光示例 · 不运行任何检查

先把“关闭后没有跳转，是否可能只是片尾没有下一集”作为主问题。以下 JSONL 每行独立使用，不能把整段当成一次调用。这些是操作草案，没有写入真实台账。

~~~jsonl
{"action":"role_start","id":"R1","actor":"example-a","hat":"critic","scope":"LG-AUTONEXT","question":"能否排除片尾没有下一集的干扰？","boundary":"只分析验收条件","allowance":"一轮","trigger":"片单逻辑改变"}
{"action":"debt","id":"D1","actor":"example-a","roleId":"R1","title":"在明确有下一集的片单中核对开关两种状态","trigger":"用户恢复验证后"}
{"action":"role_start","id":"R2","actor":"example-b","hat":"reality","scope":"LG-AUTONEXT","question":"如何区分浏览器拦截起播与用户偏好失效？","boundary":"只写观察计划","allowance":"一轮","trigger":"浏览器策略变更"}
{"action":"role_merge","id":"R1","actor":"example-a","targetRole":"R2","note":"两个问题依赖同一组真实播放条件，合并跟进。"}
{"action":"role_accept","id":"R1","actor":"example-b","targetRole":"R2","note":"接手 R1.q1 与 D1，保留等待授权的条件。"}
~~~

接收前 R1 保持 HANDING_OFF，R1.q1、D1 的责任归属不变。接收后 R1 为 MERGED，R2 同时负责 R1.q1、D1 与自己的 R2.q1。若将 role_merge 换成 role_transfer，接收后 R1 为 RETIRED。独立的 role_retire 需要所有问题办结。接收确认前不能再加新项、处理待交接项或转走接收方。未决项的 route 防止它在角色间来回转手。

将来若片单条件发生变化，原负责人可再启动 R1。以下单条示例只在触发条件真的发生时使用。

~~~json
{"action":"role_return","id":"R1","actor":"example-a","question":"新片单如何识别同一内容循环播放？","note":"片单逻辑改变，需要新的反例。","allowance":"只设计一个反例","linked":"R1.q1"}
~~~

新主问题为 R1.q2，旧问题仍由接收方负责。旧的接收记录、触发条件和历史问题可以通过角色 events、问题 route、mandateFor 和关联编号回查。
