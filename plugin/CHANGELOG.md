## 1.8.0

原插件已集成实验室 1.2.0-alpha.3。保留原有检查点、评审和写入保护。仅加载 dsh-node-one，勿重复加载独立实验室。设置 lab 为 false 可关闭实验室。默认关闭公开检索，台账按 sourceDir 隔离，缺省取启动目录。同一来源管理多个项目时，分别配置 lab.project 和 lab.workspace。工作区用绝对路径。详见 [实验室说明](lab/README.md)。

# CHANGELOG · dsh-node-one

## 1.7.0 — 2026-12-28

- **写入门禁路径边界修复**：判定从「参数文本子串包含」升级为「路径边界判定」——只有目标真正位于方法节点目录内（或就是它本身）才拒绝；兄弟目录（如 `节点一代_对外发布`、本地安装目录）不再被误伤；无法解析的路径仍保守拒绝（fail-closed）。
- 新增独立回归测试 `tests/guard-boundary.mjs`（7 项：节点内直写拒绝 / shell 带节点路径拒绝 / 兄弟目录直写放行 / shell 带兄弟路径放行 / workdir=兄弟目录放行 / 只读放行 / 未知工具保守拒绝）。
- 新增《插件优化工程》记录 `docs/优化工程.md`（按节点一代方法：轮次卡、六帽加池、冻结单与轮内 ADR、减法单、现实债、五段式声明、三增量、接力页与触发清单）。
- README / locale（zh/en）/ package.json（描述、files 白名单）同步更新。
- 验证：35/35 行为套件 + 7/7 门禁边界回归，DSH 0.4.0-rc.1 真机复现（同一条复现 before → after）。

## 1.6.1 — 2026-12-27

- 适配 DSH 0.4.0：自动激活改走 `ctx.systemPrompt.section`（`agent/created` 注入与 followup 在 0.4.0 语义已变）；section `order` 改为固定有限数值，规避未注册名称导致 order 校验失败。
- `inject` 声明补 `systemPrompt`（0.4.0 访问 `ctx.systemPrompt` 需先声明）。

## 1.6.0 — 2026-12-27

- DSH 0.4.0 适配轮：注入/唤醒路径切换与回归验证。

## 1.5.1 — 2026-12-27

- 精简描述、与 npm 版本对齐；新增 Gitee 市场索引（format-1，国内直连）。

## 1.5.0 — 2026-12-26

- 开源首发：MIT（代码）+ CC BY 4.0（方法文档）。
- 自动激活（agent/created 注入 + startup followup，打开即开始调用）。
- 写入门禁（工具级拒绝 + 轮询级隔离 + `node_one_propose`/`node_one_evaluate` 评估→自我迭代）。
- 方法节点自动代际备份、开发检查点 + 真实验证证据、独立多模型评审、开发控制台、新手导师。
- 35/35 行为检查通过（明文与密封双模式）。
