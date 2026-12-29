# dsh-node-one 1.5.1 复验

npm 未记录 gitHead，无法证明发布时的工作目录对应哪个提交。以下是事后重建，可独立复验。

- [原版本提交 aa1e22c](https://github.com/9558427691/dsh-node-one/tree/aa1e22c08d0b420fb8bfaf108e15171aed244320) 的源码可重建自身 plugin，但与 npm 有[三处差异](https://github.com/9558427691/dsh-node-one/actions/runs/52423339225)。npm 的 index.js 首行注释和 payload.cjs 第 1622 行 VERSION 均为 1.5.0，原提交两处均为 1.5.1。npm 的 package.json 末尾少一个 LF。其余六个文件完全相同。
- [重建提交 7096031](https://github.com/9558427691/dsh-node-one/tree/7096031749299f3e0985a8e078e4803af67ceede) 以 f7c93c8 为基础，仅替换 plugin/package.json 为 1.5.1 清单并去掉末尾 LF。方法包和运行代码沿用 1.5.0。运行时报告版本可能与包版本不同。
- [复验通过](https://github.com/9558427691/dsh-node-one/actions/runs/52423451998)。npm 官方包通过 SHA-512 校验。重建提交、重新构建后的 plugin、npm 解包内容三方共 9 个文件逐字节相同，合计 186750 字节。比较范围为路径与文件内容，不含 tar 或 gzip 头。

## 从完整克隆复验

需要 Git、Node.js 20+、Python 3.10+。在空目录执行以下命令。脚本在临时目录从固定提交导出源码，运行 node src/bundle-oss.mjs 并核对全部文件，任何差异都会返回非零退出码。

```sh
git -c core.autocrlf=false clone -b audit/npm-1.5.1 https://github.com/9558427691/dsh-node-one.git
cd dsh-node-one
python3 verify-151.py
```

Windows 可改用 py -3 verify-151.py。也可将官方 tgz 路径作为第一个参数离线复验。手工构建可在独立工作树执行以下命令。

```sh
git worktree add --detach ../npm151 7096031749299f3e0985a8e078e4803af67ceede
cd ../npm151
node src/bundle-oss.mjs
git diff --exit-code -- plugin
npm pack ./plugin --ignore-scripts
```

审计分支的 repository 字段供后续发包使用，历史快照保留 npm 原始清单。后续应先同步版本常量和清单，重建并检查差异，记录提交 SHA 和包摘要，再用实际发布包复验。
