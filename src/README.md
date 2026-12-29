# 历史源码说明

本目录保留 1.5.x 时期的源码与构建脚本，便于核对旧提交。脚本可能依赖旧目录布局，请勿用它们重新生成 1.12.2 的运行文件。

1.12.2 的入口是 [plugin/index.js](../plugin/index.js)，工程核心在 [plugin/scripts/core](../plugin/scripts/core/)，实验室在 [plugin/scripts](../plugin/scripts/)。[构建和验证步骤](../docs/build.md)使用这些文件直接打包。
