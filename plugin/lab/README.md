# 节点一代实验室 1.2.0-alpha.3

Windows 已安装 DeepSeek Harness 时，可在本目录执行 `node verify-dsh.mjs` 验证宿主注册。脚本使用临时 DSH_HOME，不修改桌面配置，不向模型发送任务。版本声明保留 0.3 系列兼容范围，本轮只实测 0.4.0-rc.1。

在运行时目录执行 `node --test`。用 `node cli.mjs config.dev.json brief 验收` 读取指定范围的研究与复盘。通过配置文件和标准输入调用时可传 `{"action":"brief","scope":"验收","id":"K","body":"必要答复。"}`。省略 id 时按台账条目顺序取末尾最多 12 条，omitted 表示截断数。省略 body 时以第一条记录为正文。brief 不写台账，不发起研究。

汇总中的正确数按基线→候选/样本总数排列。预测结果与方法效用分别展示。REVIEW 只表示待复核，身份由记录人自报。对外仅转述 answer，records 可供本地核对证据、限制和复测条件。研究状态不代表已在宿主启用。按范围调用 harvest 时，空闲结果也只返回同范围的研究线索。

## 回答模块

本版在 1.1 基础上增加 node-lab-answer。能自行解决的延伸问题先求解，只给出有增量的结论与依据。保留改变判断的事实、边界和行动，省去重复、空泛展望与结尾邀请。没有新增信息就结束。遇到真实授权或缺失的关键输入时仍须澄清，不能代用户猜测。

- DSH 模式使用 agent/created 注入回答约定，并注册一份技能。answerPolicy 设为 false 可关闭自动提示和该技能。已在 Windows DSH 0.4.0-rc.1 headless 验证注册与只读调用，未测试真实模型会话注入。
- 独立模式从包目录运行 node cli.mjs answer examples/answer.json，或通过标准输入传 JSON。无需配置、网络或台账。DSH 可用 node_one_lab 的 answer 动作。
- body 放必要内容，原样保留。additions 放可选结论，kind 可取 fact、decision、boundary、action；repeat 和 invitation 会丢弃。conclusion 是可公开的新信息，basis 与 impact 分别是公开依据和删除损失的简短说明。输出只向读者展示 answer。warnings 供宿主重审正文，不擅自改写用户原文。
- 语义判断由宿主模型完成，程序做有限的句式和重复检查。不能验证依据真假、识别所有同义改写或强制截获宿主最终输出。没有把模型私下推理写入台账。避免提交敏感内容，宿主可能保留工具调用日志。

本次 Linux 独立环境运行 node --test，通过 41 项，含 5 项回答测试。以下保留上一版方法研究说明及原实验记录。

# 节点一代实验室 1.1 · 方法研究版

本版将外部方法研究接入原有的能力缺口、技能版本、独立复核、回退和交接流程。独立 CLI 已在 Linux 上做小范围试验。DSH 验证范围见上文。

## 从流光看效果

打开 [流光只读交接页](pilot/flow.html)，或阅读 [本轮研究记录](pilot/README.md)。问题是播放器跳到下一页是否就算成功。常规组和保留组都出现过页面跳转成功、影片仍然没有播放的情况。四次观察不足以证明普遍有效，实际候选 K1 保持 REVIEW。示例数据与默认用户目录分开，安装不自动启用它。

## 最短使用路径

Node.js 20+，依赖均为内置模块。解压后在包目录使用。命令行配置的相对路径以配置文件为准。

~~~sh
node cli.mjs help
node cli.mjs config.local.json radar
node cli.mjs config.local.json harvest Codex
node cli.mjs config.local.json catalog
node --test
~~~

默认配置为空工作区，无开放缺口时 harvest 返回 idle。要重走演示，从下列离线请求开始，使用全新工作区。数据来自随附实例，重放并不产生新的真实观察。

~~~sh
node cli.mjs config.local.json pilot/gap.json
node cli.mjs config.local.json pilot/study.json
node cli.mjs config.local.json pilot/plan.json
node cli.mjs config.local.json pilot/replay.json
node cli.mjs config.local.json inspect K1
~~~

现场使用由宿主根据任务触发 harvest 或 study，二者择一。harvest 每次挑一个未研究的开放缺口，自动生成研究编号。study 适合显式指定编号。没有常驻任务、自动付费调用、外部发布、安装第三方插件或执行第三方代码。规则只处理有限的可观察判断，语义研究、实验设计、采集和真正的独立复核仍依赖宿主或其他实际参与者。

## 导航

- [六个新动作和实验规则](docs/research.md)
- [角色、任务与原动作](docs/actions.md) · [证据边界](docs/evidence.md) · [技能版本管理](docs/evolution.md)
- [基础接入](docs/setup.md) · [整体取舍](docs/design.md)
- [单元与集成测试输出](pilot/tests.txt) · [上版的长期验收清单](docs/validation.md)

上版文档中的暂缓状态属于当时的交付，当前检验范围以本页和 pilot 为准。保留 ledger-v2.json 格式。升级前备份数据，老版本无法解释新的研究条目，勿同时对同一工作目录写入。独立配置与接入一代的配置继续分离。
