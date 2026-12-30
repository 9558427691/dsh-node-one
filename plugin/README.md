# 节点一代 · DSH 插件 1.12.2

**一个插件整合内置 Skill 和工程工具，让 AI 能根据实际结果改进做法。** 你可以让它挑选已有技能、对比验收方法，或在授权后从工作台账中提出自优化建议。需要复用的做法先做对照，再交由未参与者复核。

[内置技能与方法评审](https://github.com/9558427691/dsh-node-one/blob/main/docs/methods.md) · [离线演示](https://github.com/9558427691/dsh-node-one/blob/main/examples/method-review.mjs) · [版本演进](https://github.com/9558427691/dsh-node-one/blob/main/plugin/CHANGELOG.md) · [测试结果](https://github.com/9558427691/dsh-node-one/blob/main/docs/benchmarks.md)

实验室已内置，只需安装 `dsh-node-one`。默认注册 13 个工具与 11 个 Skill。8 个实验室 Skill 负责规划、组织、实现、评审、反思、演进、交接和回答。其余三个分别提供节点方法、新手指导与用户主动换版。

## 安装与验证

使用 Node.js 20 或更高版本。本次宿主检查使用 Windows 上的 DSH 0.4.0-rc.1。

1. 在空目录运行 `npm pack dsh-node-one@1.12.2` 获取 [npm 安装包](https://www.npmjs.com/package/dsh-node-one/v/1.12.2)，或从 [GitHub Release](https://github.com/9558427691/dsh-node-one/releases/tag/v1.12.2) 下载安装包或源码。将文件解压到准备长期保留的位置。
2. 打开 DSH 的「插件 → 添加插件 → 安装第三方插件」，安装包 `.tgz` 填入解压后 `package` 目录的绝对路径，源码 ZIP 填入 `plugin` 子目录的绝对路径。这一层包含 `package.json` 和 `cordis.patch.yml`。仓库顶层是开发项目。
3. 核对包名 `dsh-node-one` 和版本 `1.12.2`，确认安装。若已装有同名包，请先保留旧版与设置副本。按宿主提示重新加载或重启。
4. 在「插件 → 我的」确认节点一代已启用。在会话中请助手调用 `node_one_status`，核对运行版本为 `1.12.2`。

## 第一次用，先让 AI 评审一条做法

> 我们一直靠“设置页显示成功”验收。请用节点一代查找相关技能和历史反例，比较“只看设置”和“到使用方核对”两种做法。先给方案，标明缺少的证据，不要直接修改规则。

`node_one_lab` 是实验室入口。同一项任务可以按需组合以下操作。

| 你的问题 | 可以调用的操作 | 需要留意 |
| --- | --- | --- |
| 已有什么能力可用？ | `route`、`catalog`、`recall` | 模型能直接处理时，可以少走步骤。 |
| 现在的验收方法管用吗？ | `frame`、`forecast`、`observe`、`rethink` | 对任务结果和方法收益分别取证。 |
| 别的插件有什么可借鉴？ | `radar`、`study`、`harvest` | 默认查本地索引，检索不会安装或执行外部插件。 |
| 下次怎样减少返工？ | `weekly_check`、`weekly_decide`、`weekly_report` | 先经用户本次同意，建议包含证据、最小改动和复验指标。 |
| 怎样让建议成为技能？ | `skill_propose`、`skill_plan`、`skill_sample`、`skill_adopt` | 预先固定基线并采样，达标后还需要独立复核。 |

可先调用 `node_one_lab` 并传 `{"action":"help","topic":"skill_plan"}` 查看一次技能对照需要哪些输入。技能卡只保存操作建议，不会自动改代码。实验室正式验收需要配置 `lab.lineage` 指向真实的检查点记录目录。独立规划模式仍能做方法复盘。

## 用工程工具留下证据

在一个可试验的项目目录中，告诉助手以下内容，将目录和命令换成该项目实际使用的值。

> 请先用 node_one_checkpoint 为当前项目建立检查点。只执行我指定的验证命令 npm test，报告检查点编号、退出码和断言覆盖情况。缺少预期值时标明未确定，先不改文件。

只运行你信任的项目命令。检查点、命令输出和台账以明文保存在本机。先排除凭据、私密文件和不应归档的目录。使用模型评审前，请核对评审服务和允许共享的差异内容。

| 用途 | 工具 |
| --- | --- |
| 查看状态、配置与下一步 | `node_one_status`、`node_one_console`、`node_one_guide` |
| 保存、比较和恢复方法文档 | `node_one_iterate`、`node_one_history`、`node_one_restore` |
| 保存项目、复查验证与恢复副本 | `node_one_checkpoint`、`node_one_checkpoint_history`、`node_one_checkpoint_restore` |
| 请求独立评审、提出和评估变更 | `node_one_review`、`node_one_propose`、`node_one_evaluate` |
| 记录工作证据、复盘与周反馈 | `node_one_lab` |

## 选择本机版本

进入「插件 → 节点一代 · 技能」，勾选默认关闭的「切换版本」，按版本号和记录号选择，点击「确认切换」。按 Esc 或取消会保留原选择。弹窗关闭时自动取消勾选。安装层保留选择入口，切换只改变运行引擎，项目和台账维持原状。

首次加载时只登记本机安装的版本。已有可信的旧版插件目录时，可在仓库根目录运行以下命令。目录中应包含 dsh-node-one 自身的 package.json、入口与插件配置。登记后重载插件。

```sh
node plugin/versions.cjs record "/path/to/older/plugin" "本地保留的稳定版"
node plugin/versions.cjs list
```

请确保命令行与 DSH 使用同一个 `DSH_HOME`。版本目录默认为 `~/.dsh/node-one-versions`，其中 `changes.jsonl` 保存版本索引，`runtime.jsonl` 记录加载结果。命令行的 active 表示安装包，实际运行版本以 `node_one_status` 为准。登记的代码可以执行，校验值只能检测登记后的改动。只导入来源可信的插件。图形界面需要宿主提供设置服务及对应的配置模块。

## 方法文档和反馈

- `sourceDir` 默认为空。要启用方法文档的自动代际和写入保护，请在插件配置中指定单独的工作副本。启用前先备份，避免把普通代码目录当作方法节点。门禁可能隔离外部改动并恢复已有代际。
- 只预览提案时，在 `node_one_propose` 或 `node_one_evaluate` 中明确传 `dryRun: true`。需要独立评审的提案在评审不可用时保持待确认状态。
- 工作区已有台账时，符合条件的实验室调用每七天最多提示一次。用户同意后才提供最近七天最多 50 项摘要，最多保存 3 条带证据的建议。建议不会自动应用。可设置 `lab.weeklyFeedback: false` 关闭提示。
