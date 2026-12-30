# 从源码核对 1.12.2 安装包

> 核对正式发布的 `.tgz` 请使用 [v1.12.2 标签](https://github.com/9558427691/dsh-node-one/tree/v1.12.2)（提交 `7cb81f3`）下的源码和 `plugin-files.sha256`。主分支后续补充了文档和显示文案，主分支清单只对应当前源码。已发布的安装包和标签保持原样。

安装包根目录是 `plugin/`。仓库顶层的 package.json 设为 private，只负责测试。插件自身的 package.json 记录 GitHub 地址和 repository.directory。发行文件均在源码树中，不需要从旧版源码生成，不需要访问 npm 注册表。

| 位置 | 用途 |
| --- | --- |
| `plugin/index.js`、`client.js`、`selector.js`、`versions.cjs` | DSH 注册、桌面选择界面、本机版本快照与加载 |
| `plugin/scripts/core/index.js`、`payload.cjs` | 工程核心入口和明文运行代码 |
| `plugin/scripts/core/contract.js`、`gate121.cjs`、`manifest121.cjs` | 输出校验、评审门禁、清单同步 |
| `plugin/scripts/` | 任务选择、台账与周反馈 |
| `tests/` | 逻辑测试、模拟界面交互和原生宿主测试 |
| `benchmarks/` | 两套合成题、冻结摘要与判定脚本 |

## 核对 npm 与 GitHub 的发行包

2026 年 12 月 30 日，[npm 1.12.2](https://www.npmjs.com/package/dsh-node-one/v/1.12.2) 发布了 [GitHub Release](https://github.com/9558427691/dsh-node-one/releases/tag/v1.12.2) 的原始安装包。对应源码为提交 [7cb81f3](https://github.com/9558427691/dsh-node-one/commit/7cb81f325b6099224b50ad294ba5955081f33b83) 的 `plugin/` 目录。包内 README 保留了 GitHub 首发时的说明。

在空目录中运行以下命令，下载指定版本并计算 SHA-256。

```sh
npm pack dsh-node-one@1.12.2 --registry=https://registry.npmjs.org/ --ignore-scripts
node -e "console.log(require('node:crypto').createHash('sha256').update(require('node:fs').readFileSync('dsh-node-one-1.12.2.tgz')).digest('hex'))"
```

文件大小为 210,767 字节。结果应与 [SHA256SUMS.txt](https://github.com/9558427691/dsh-node-one/releases/download/v1.12.2/SHA256SUMS.txt) 中的 `f3e2d29c0215239d73f18ca2d229c98f695311d7c84daa59940d45ce6b79b85b` 一致。解压后的 46 个文件还可逐项核对 [标签清单](https://github.com/9558427691/dsh-node-one/blob/v1.12.2/plugin-files.sha256)。

## 本地检查

使用 Node.js 20 或更高版本和 npm，从仓库根目录运行。不需要先安装第三方依赖。

```sh
npm test
npm run test:cases
```

完整宿主回归需要 Windows、Python 3、tar 和可在 PATH 中找到的 DSH 桌面版 dsh.cmd。测试基于 0.4.0-rc.1 的桌面安装布局，在临时目录内运行。

```sh
npm run release:check
```

该命令运行逻辑测试与题目自检，调用 DSH 的原生工具注册表核对 13 个工具、11 个技能、24 项宿主返回结果。随后离线打包并解压，对照 plugin 目录逐文件比较字节，再对解压后的插件运行同一组宿主检查。评审模型在测试中故意离线，检查服务不可用时的返回行为。桌面交互和从零安装需要在实际桌面环境另行核验。

## 生成本地文件

```sh
cd plugin
npm pack --offline --ignore-scripts
```

得到 `dsh-node-one-1.12.2.tgz`。避免把产物留在源码目录内参加下一次校验。仅生成本地压缩包，不执行发布。

仓库根目录的 `plugin-files.sha256` 列出发行文件摘要。从仓库根目录运行 `node tools/verify.cjs` 核对。对照时记下完整 Git 提交编号，压缩格式或工具版本改变时，优先核对解压后的文件。既有市场索引保留原先的版本和提交，不代表此次发行。
