# 节点一代（NODE-01）· 开源发布包

> v1.5.0 · 2026-12-27 · 提供人：张程 <1697248559@qq.com>
>
> **一句话**：把"岗位分工"换成"问题所有权"；把"一次交付"换成"有限回合里的无限演进"。
> **一句主张**：让 AI 思考该如何思考。

本包是「节点一代」角色方法与 DeepSeek Harness 插件 **dsh-node-one（1.5.0）** 的开源发布。

**1.5.0 新增（本轮修复）**：
- **自动激活**：插件生效即注册 `agent/created` 钩子——每次会话代理创建自动注入激活提示，新会话自动 followup 唤醒，**打开插件就开始调用**（修复"开发/修 bug 不调用插件"的现实缺口）。
- **写入门禁**：guard 开启时，任何工具对方法节点目录的直接写入被拒绝；绕过工具的外来改动自动隔离为 pending 提案并恢复上一代；**所有写入只能通过 `node_one_propose` / `node_one_evaluate` 评估（确定性护栏 + 可选独立 reviewer 模型）通过后由节点一代自我迭代**——防止写入危险方法。

## 包里有什么

| 目录 | 内容 | 许可 |
|---|---|---|
| `方法包/` | 可独立使用的方法文档：总纲 / 角色卡 / 提示词 / 工作单 / README / 发布说明 / **优缺点与改进点**，附 `MANIFEST.sha256` | CC BY 4.0 |
| `src/` | 插件源码：index.mjs、loader.mjs、dev.mjs、seal.mjs、build.mjs、bundle-oss.mjs、test.mjs（构建生成 method.generated.mjs） | MIT |
| `plugin/` | 安装就绪的插件目录：index.js（加载器，明文 / 密封双模式）、payload.cjs（明文载荷）、package.json、cordis.patch.yml、locale、icon | MIT |
| `LICENSE` / `LICENSE-DOCS` | 代码 / 文档许可 | — |

## 快速上手

1. **只读方法**：打开 `方法包/00_总纲.md` 的 §0 与 §7「五分钟起步」（约 10 分钟）。
2. **安装插件**：把 `plugin/` 目录安装为 DSH 插件（包名 `dsh-node-one`）；在 `cordis.patch.yml` 里把 `sourceDir` 指向你的方法节点目录（留空则只用工具、不启用自动备份）。需要 DSH `0.3.0-rc.4`、Node ≥ 20。
3. **开发闭环**：改前 `node_one_checkpoint({ dir, note: "before: …" })` → 最小修改 → 改后用同一条真实验证命令再存 → 失败照记 → `node_one_review` 独立评审 → 要退路用 `node_one_checkpoint_restore`。
4. **修改方法节点**：只用 `node_one_propose`（评估通过自动自我迭代）；工具直写会被 guard 拒绝，绕过的写入会被隔离。

## 构建与测试（无需 esbuild、无需网络）

```powershell
node src\bundle-oss.mjs                    # 读 方法包/00_总纲.md → 生成 method.generated.mjs 与 plugin/payload.cjs，并把 loader 复制为 plugin/index.js
node src\test.mjs plugin\index.js          # 35 项行为检查（26 项基础 + 9 项门禁/激活），1.5.0 实测 35/35 PASS
```

可选密封（私有分发、防静态分析 / 防改动）：

```powershell
node src\seal.mjs plugin\payload.cjs plugin\payload.enc
# 密钥自动生成于 %DSH_HOME%\keys\dsh-node-one.key（可用 DSH_NODE_ONE_KEY_FILE 覆盖）
# 之后可删除 plugin\payload.cjs 只保留 payload.enc；密钥绝不进包 / 进仓库
```

## 加密与开源的关系（此前的做法与现在的选择）

- **1.4.0 闭源发布时**：index.js 只是加载器，全部插件逻辑密封为 payload.enc（AES-256-GCM + Brotli），32 字节密钥在包外。这是静态加密，**不是 DRM**。
- **开源版**：源码与明文载荷公开；密封降为**可选构建步骤**，密钥由构建者自持。本开源包不含 payload.enc、不含密钥。
- **完整性**用 SHA-256（zip 的 `.sha256` 与包内 `MANIFEST.sha256`）保证；机密性只存在于可选密封场景。

## 优缺点 / 改进点 / 注意事项

方法层面的完整清单见 `方法包/优缺点与改进点.md`。摘要：

- **"插件不调用就不生效"的缺口已在 1.5.0 修复**：自动激活 + startup followup 让会话一打开就开始调用；无插件环境（纯文档用法）仍依赖手动自律（见注意事项第 1 条）。
- **写入门禁（1.5.0）**：防写入危险方法——直写被拒、绕写被隔离、只有评估通过的提案才能自我迭代；门禁是防"绕过节点一代的写入"，不是防知情管理员（关闭 `guard` 配置即直写）。
- **插件层面已知限制**：代码检查点完全显式（不轮询）；不是 Git；快照为明文完整副本（线性占盘）；单机单实例；评审是模型评审，不是真人审计。

## 许可

- 代码（`src/`、`plugin/`）：MIT © 2026 张程
- 方法文档（`方法包/`）：CC BY 4.0 © 2026 张程
- 允许自由使用、修改、再分发；保留署名；修改方法建议另起新节点名。
- 联系：张程 <1697248559@qq.com>
