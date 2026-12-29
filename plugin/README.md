# 节点一代 · DSH 插件 1.12.2

在 DeepSeek Harness 中保存项目检查点、执行验证、请求独立评审，并在本机选择已登记的插件版本。代码采用 MIT 许可。[项目主页与源码](https://github.com/9558427691/dsh-node-one) · [测试方法](https://github.com/9558427691/dsh-node-one/blob/main/docs/benchmarks.md)

## 安装与验证

使用 Node.js 20 或更高版本。本次宿主检查使用 Windows 上的 DSH 0.4.0-rc.1。

1. 从 GitHub 下载源码 ZIP 并解压到一个准备长期保留的位置。
2. 打开 DSH 的「插件 → 添加插件 → 安装第三方插件」，填入解压后的 `plugin` 子目录的绝对路径。这一层包含 `package.json` 和 `cordis.patch.yml`。仓库顶层是开发项目。
3. 核对包名 `dsh-node-one` 和版本 `1.12.2`，确认安装。若已装有同名包，请先保留旧版与设置副本。按宿主提示重新加载或重启。
4. 在「插件 → 我的」确认节点一代已启用。在会话中请助手调用 `node_one_status`，核对运行版本。此版本仅在 GitHub 发布，npm 和其他索引的版本可能不同。

## 第一个检查点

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
