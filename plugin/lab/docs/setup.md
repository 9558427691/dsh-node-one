# 接入与数据

以下命令留待允许使用时执行。所有路径均以解压后的 node-one-lab 目录为工作起点。无需安装第三方依赖。使用 UTF-8 JSON。命令可用于 Windows 或 Linux 的 Node.js 20+ 终端。

## 单独使用

独立规划配置 config.local.json 使用 project、revision 和 workspace。项目编号只用字母、数字、点、短横线、下划线，以字母或数字开头。revision 是手动填写的背景标签，没有文件指纹。改变背景版本需同步更新此标签。命令行按配置文件所在目录展开相对路径。项目内演示数据请勿随包再次发布。

~~~sh
node cli.mjs help
node cli.mjs help forecast
node cli.mjs config.local.json examples/liuguang/01-frame.json
node cli.mjs config.local.json examples/liuguang/02-forecast.json
node cli.mjs config.local.json examples/liuguang/03-debt.json
node cli.mjs config.local.json examples/liuguang/04-route.json
node cli.mjs config.local.json handoff
node cli.mjs config.local.json inspect M-01
node cli.mjs config.local.json report handoff.local.html
~~~

每份请求只提交一次。重复使用已登记编号创建新条目会报错。用 - 代替文件名可从标准输入接收一个 JSON 对象。report 生成内嵌数据的只读页面，不覆盖已有文件。直接打开 lab.html 可加载 ledger-v2.json 或 CLI 的 status JSON。原始台账不会重读原插件，过去的签字可能已过期。报告包含项目详情，请仅在合适的范围内使用。

## 连接节点一代

1. 参考 config.example.json 另存 config.json。lineage 指向一代 storeDir/dev 下对应项目的目录，先按 meta.json 里的 sourceDir 确认项目。需要有当前检查点与 manifests。实验室读取 evidence.ndjson 和 reviews.ndjson，原记录缺失时不能据此验收。
2. workspace 指向单独的项目数据目录，放在一代存储目录、项目源码和方法节点之外。不填 lineage 时才使用独立模式。两个模式请使用不同目录。规划模式的记录不得通过手改 lineage 伪装成一代证据。
3. CLI 可用 node cli.mjs config.json status。接入 DSH 时让宿主的本地插件解析器找到 dsh-node-one-lab 包，入口 index.js，声明在 package.json 与 cordis.patch.yml。在插件配置填绝对路径。未发布 npm，仅用隔离的 headless 配置加载；不同宿主可能需要调整本地包加载方式。勿用同一名称同时加载旧版实验室。
4. 注册的工具 node_one_lab 与一代 node_one_* 并存。help 不要求配置目录。默认另有回答入口 node-lab-answer。其余七个可调用的技能入口为 node-lab-plan、node-lab-reflect、node-lab-organize、node-lab-slice、node-lab-review、node-lab-evolve、node-lab-handoff。它们由宿主选择调用；不会自动开新会话。
5. 使用本版的 inspect、handoff、review_plan 判断证据边界。对原插件的独立性、旧评审与截断问题只在本实验室内采取保守处理，不会改变原版界面。

## 从早期版本过渡

若 workspace 中仅有早期 ledger.json，本版读取相同 lineage 的 version 1 数据。首次成功写操作将全部条目与历史复制到 ledger-v2.json。之后只读写新文件，旧版新增内容不会自动合并。请先保留备份并关闭旧版写入者。新记录中的旧式提交可能需要重新提交和复签。没有独立的 methodMetric 的旧轮次请先 pause 或 defer 再另行比较。旧版 keep 结论不会自动变为在用技能。

## 数据责任

一个 workspace 绑定一个项目，单机本地文件系统使用。写入时使用独占 .lab.lock 和同目录临时文件替换。异常退出留下锁时，应先确认没有任何写入进程，做好备份再人工处理。expectedSeq 可拒绝陈旧写入。一代与扩展不共享事务，无法在所有并发情形下保证一致性。语义层面的身份、范围和证据均依赖如实填写。台账保存了历史请求，删除可见条目不代表清除了历史，请勿在请求中填写秘密。定期对项目台账做独立备份。
