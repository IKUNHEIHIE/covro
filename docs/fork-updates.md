# Fork 的发布与更新来源

本 fork 不使用上游 npm 包 `@covro/covro` 发布，更新只认 **本仓库的 GitHub Release**。

## 更新链路

```
registry/covro                    ← 版本清单（versions + dist-tags）
registry/tags/latest|beta|dev     ← 各渠道当前版本（含 covroCommit、covroCodex）
GitHub Release v<version>         ← 附件 covro-<version>.tgz（可直接 npm install -g）
```

`src/updates/registry.ts` 的 `registry` 常量指向
`https://raw.githubusercontent.com/IKUNHEIHIE/covro/main/registry`；
安装步骤从 release 附件取 tgz，依赖仍然走 npm 官方源。
`src/updates/worker.ts` 里的包身份校验（name / version / covroCommit / covroCodex）
和上游一致，所以升级前后的一致性检查全部保留。

## 发布新版本

```sh
# 1. 改版本号（fork 约定：X.Y.Z-ikun.N，走 stable 渠道）
# 2. 构建
pnpm build
# 3. 提交并推送代码
git add -A && git commit -m "chore: ..." && git push origin main
# 4. 打包含元数据 + 建 release + 上传附件 + 推送 registry
GITHUB_TOKEN=<token> pnpm release:fork
```

脚本会：

1. 用当前 HEAD 作为 `covroCommit`，临时写入 package.json 后 `npm pack`，随后还原；
2. 更新 `registry/covro` 与 `registry/tags/<channel>`；
3. 创建 tag / GitHub Release，上传 `covro-<version>.tgz`；
4. 提交并推送 registry 元数据。

`--dry-run` 只更新 registry 不建 release。

## 在服务器上升级

网页「设置 → 更新」或：

```sh
covro update status
covro update
```

自动更新默认关闭；开启后它同样只认本仓库的 release。
注意升级会替换 `/www/node-global/lib/node_modules/@covro/covro`，
账号数据和 `/www/covro` 下的配置不受影响。

## 服务器上的实测限制（本机）

`covro update` 能读到本仓库的版本、下载并安装候选包，但**激活阶段会中断**：
更新器关闭实例后由 systemd 重新拉起时，交接标识（`launch-<id>.json`）没有随
`COVRO_RESTART_ID` 传回，运行记录停在 `stopping`，之前的版本还会在启动时崩溃。

本 fork 已做两处加固：

1. `update.initialize_failed` 只记录并隔离坏记录，**不再阻止网关启动**；
2. 提供 `scripts/server-update.sh`：读取 `registry/tags/latest`、安装对应 release
   附件并重启 systemd 单元，实测可用。

```sh
/www/covro/update.sh --check   # 只看版本
/www/covro/update.sh           # 升级并重启
```

所以当前部署的更新路径是：**版本检查走 fork release，安装走 server-update.sh**。
