## 1.8.0

原插件已集成实验室 1.2.0-alpha.3。保留原有检查点、评审和写入保护。仅加载 dsh-node-one，勿重复加载独立实验室。设置 lab 为 false 可关闭实验室。默认关闭公开检索，台账按 sourceDir 隔离，缺省取启动目录。同一来源管理多个项目时，分别配置 lab.project 和 lab.workspace。工作区用绝对路径。详见 [实验室说明](lab/README.md)。

# 节点一代 · 备份、检查点、独立评审与写入门禁（dsh-node-one · 开源版）

> DeepSeek Harness 插件 · **1.5.0** · 开源构建（明文 payload.cjs，可选密封）· 需要 DSH `0.3.0-rc.4`

把「节点一代」角色方法装进 DeepSeek Harness，提供五类信息基础设施：

1. **方法节点备份**：守护配置的节点目录，内容稳定变化后自动生成下一代不可变快照，旧代全部保留。
2. **开发检查点**：为代码目录提供**显式、按需**的不可变检查点；可附带运行一条真实验证命令，把退出码、耗时和限长输出尾部写成与该检查点 `treeHash` 绑定的证据。代码目录不做后台轮询。
3. **独立多模型评审 + 开发控制台**：`node_one_review` 把某个检查点的限长 diff 与最新验证证据交给**独立的 reviewer 模型**做对抗式评审并留档；`node_one_console` 给出被跟踪目录的仪表盘。
4. **新手导师 + 引导工具**：注册技能 `agent-engineer-mentor`，用大白话引导零基础用户；`node_one_guide` 输出流程 / 术语讲解与某目录的当前状态和"下一步"。
5. **自动激活 + 写入门禁（1.5.0 新增）**：插件生效即注册 `agent/created` 钩子——每次会话代理创建自动注入「节点一代已激活」提示，新会话（startup）自动 followup 唤醒，**打开插件就开始调用**；guard 开启时任何工具对方法节点目录的直接写入都被拒绝，外来改动自动隔离为 pending 提案并恢复上一代，**所有写入只能经 `node_one_propose` / `node_one_evaluate` 评估通过后由节点一代自我迭代**（防写入危险方法）。

插件对活源目录始终只读（写入门禁下连工具直写都会被拒），不删除任何旧代，不自动改写节点内容或代码。它不替代 Git；它是开发闭环里的「证据点 + 退路 + 独立评审 + 方法自我演进的安全门」。

## 12 个工具

| 工具 | 用途 |
|---|---|
| `node_one_status` | 方法节点只读状态：当前代、总代数、未备份变化、轮询参数、存储位置、上次错误、门禁与隔离状态 |
| `node_one_iterate` | 有变化时立刻生成下一代（可带 note）；无变化返回 `created:false`；guard 开启时拒绝未评估改动（`needs_evaluation`） |
| `node_one_history` | 方法节点备份史；传 `generation` 看文件清单、增删改路径、note |
| `node_one_restore` | 把方法节点某一代恢复到新的或空目录；逐文件 SHA-256 校验；拒绝写活源目录 |
| `node_one_propose` | **唯一写入通道**：提交方法节点修改提案（path / content / 五段式），评估通过才写入并生成下一代 |
| `node_one_evaluate` | 对 pending 提案（含被隔离的外部写入）重新评估；通过则写入并自我迭代 |
| `node_one_checkpoint` | 为绝对路径代码目录建立 / 复用开发检查点，列出相对上一检查点的 added/modified/removed；可选 `verify` 命令及超时 |
| `node_one_checkpoint_history` | 列出被跟踪的代码目录；传 `dir` 列出检查点；传 `dir`+`checkpoint` 看改动、跳过项和最新验证证据 |
| `node_one_checkpoint_restore` | 把开发检查点恢复到新的或空目录；逐文件 SHA-256 校验；拒绝写活代码目录 |
| `node_one_review` | 把检查点（或当前状态）的限长 diff + 最新证据交给独立 reviewer 模型，返回结构化结论并留档 |
| `node_one_console` | 开发控制台仪表盘：每个被跟踪目录的当前检查点、检查点数、评审数与最新评审结论 |
| `node_one_guide` | 新手引导：大白话讲流程 / 术语；传 `dir` 显示该目录当前检查点、最近验证、评审结论与"下一步" |

技能名：**`node-one`**。内容 = 《节点一代 · 00 总纲》全文 + 工具速查（含 1.5.0 门禁与自动激活说明）。

## 写入门禁（1.5.0，防写入危险方法）

- **工具级拒绝**：guard 开启时，`write / edit / apply_patch / pwsh / bash / terminal` 等对方法节点目录（sourceDir）的直接写入被 `ctx.tools.guard` 同步拒绝，只有 `node_one_*` 工具与只读工具不受影响。
- **轮询级隔离**：即使写入绕过了工具（外部进程 / 手动编辑），轮询发现未评估的改动时自动把它隔离成 pending 提案（内容完整保留），并把方法节点恢复到上一代——**未评估的内容进不了节点**。
- **评估 → 自我迭代**：`node_one_propose({ path, content, note?, claim?, scope?, evidence?, gaps?, trigger? })` 先过确定性护栏检查（必须保留的护栏仍在 / 无实例污染 / 无危险方法表述），可选再交独立 reviewer 模型评审；通过才写入并生成下一代（trigger=`approved`），未通过则留档、方法节点原样。
- **fail-closed**：guard 默认全开；关闭（`guard:false` 等）即回到 1.4 的自动接受行为，请只在明确知情时关闭。

## 自动激活（1.5.0，打开即开始调用）

- 每次会话代理创建（`agent/created`）自动注入「节点一代已激活」的执行提示（先 `node_one_status`、改前检查点、改后同一条复现、方法节点改动走 `node_one_propose`）。
- 新会话（startup）额外 `followup` 唤醒，本轮第一步就进入节点一代工作流；resume / clear / compact 只注入不唤醒。配置 `activateFollowup: always | startup | never`。

## 开发中怎么用（推荐闭环）

```text
1. 改前：node_one_checkpoint({ dir: "<代码根绝对路径>", note: "before: <要修的问题>" })
2. 做最小修改；改后用同一条真实验证命令：
   node_one_checkpoint({ dir, note: "after: <改动假设>", verify: "<最小复现或测试命令>", verifyTimeoutMs: 120000 })
3. 失败时读 verify 的退出码与输出尾部；修后用同一条 verify 再存一次；对比 before/after，不删失败证据。
4. 要退路：node_one_checkpoint_restore({ dir, checkpoint: "cp-0002", targetDir: "<新的或空目录>" })
5. 方法节点要改：node_one_propose({ path, content, claim, evidence, ... }) → 评估通过自动成新一代。
```

`verify` 语义：仅传入时才运行一条 shell 命令；真实记录 exitCode / signal / timedOut / durationMs / 输出尾部；失败照记；超时终止进程树。`passed` 只表示退出码 0 且未超时。

## 配置（cordis.patch.yml 的 config）

| 字段 | 默认 | 说明 |
|---|---|---|
| `sourceDir` | 空 | 方法节点目录绝对路径；空则方法备份工具报告未配置（技能仍注册） |
| `storeDir` | `%DSH_HOME%/node-one` | 所有快照、清单、证据、台账、pending 提案所在 |
| `auto` / `pollMs` / `debounceMs` | `true` / `3000` / `1500` | 方法节点自动轮询快照；开发代码目录从不轮询 |
| `maxFileBytes` | `16777216` | 单文件上限（方法节点与开发检查点共用） |
| `ignore` / `devIgnore` | `[]` | 方法节点 / 开发检查点的额外精确忽略名 |
| `devMaxFiles` / `devMaxTotalBytes` | `20000` / `268435456` | 单次开发检查点的文件数与内容字节上限 |
| `reviewer{...}` | 默认 `deepseek-account` / `deepseek-flash` | 独立评审模型（默认与主智能体不同） |
| `registerSkill` | `true` | 是否登记 `node-one` 技能 |
| `guard` / `guardTools` / `guardQuarantine` / `guardReviewer` | 全 `true` | 写入门禁总开关 / 工具级拒绝 / 轮询级隔离 / 提案交 reviewer 模型 |
| `activate` / `activateFollowup` | `true` / `startup` | 自动激活注入 / followup 时机（always / startup / never） |

## 载荷与可选加密

- `index.js` 只是加载器：**先看 `payload.enc`**——存在则按 AES-256-GCM + Brotli 解密（32 字节密钥在 `%DSH_HOME%\keys\dsh-node-one.key`，可用 `DSH_NODE_ONE_KEY_FILE` 覆盖）；**没有则直接读明文 `payload.cjs`**。
- 开源默认分发明文载荷；`seal.mjs` 密封为可选构建步骤（见开源包根 README）。静态加密只提高直接拷贝门槛，不是 DRM；密钥丢失密文不可解密。
- **不加密**：方法节点快照、开发检查点、证据、manifest、journal、pending 提案、locale、README。开发检查点会复制代码内容，敏感目录请自行规避。

## 构建与测试

```powershell
node src\bundle-oss.mjs            # 生成明文 payload.cjs + method.generated.mjs + plugin/index.js
node src\test.mjs plugin\index.js  # 35 项行为检查（26 项基础 + 9 项门禁/激活）
node src\seal.mjs plugin\payload.cjs plugin\payload.enc   # 可选：密封为加密载荷
```

1.5.0 实测：**35/35 PASS**（含：guard 拒绝直写、危险提案拒绝、实例污染拒绝、评估通过自我迭代、外来写入隔离并恢复、隔离提案重评通过、激活注入与 startup followup、iterate 的 needs_evaluation 门）。

## 已知限制

- 文件系统轮询只针对方法节点；代码检查点完全显式，不会自动保存。
- 写入门禁挡住的是"绕过节点一代的写入"，不是坏意图的真人管理员——关闭 guard 配置即可直写（请知情后再关）。
- 不是 Git：没有分支合并、历史编辑、垃圾回收、远端备份或并发写锁。单 Host 单实例使用同一 `storeDir`。
- 快照为完整副本，磁盘随检查点数量线性增长；需自行清理。
- 默认忽略是保守名单而非安全扫描器；明文存储可能包含敏感代码。
- 验证命令由用户 / 模型显式给出；插件只如实记录退出码与限长输出，不判断测试是否充分、是否独立。
- 静态快照与证据不能替代生产备份、代码审查或独立复验。

## 许可

MIT（代码）· 方法文档见开源包 `方法包/`（CC BY 4.0）· © 2026 张程 <1697248559@qq.com>
