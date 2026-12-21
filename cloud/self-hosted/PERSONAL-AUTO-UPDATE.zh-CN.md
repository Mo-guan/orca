# Orca Personal 自动对齐上游并本地更新（Agent 驱动）

这里的设计由 **Orca Personal 内置的 Automations / Bot（AI Agent）** 负责执行，而不是写死的固定 `git` 脚本：

- **Agent 负责**：判断是否有新版本、在新分支/worktree 里迁移 `feature/personal-relay` 的改动、阅读并智能解决与上游新版本的冲突、修复 API/类型变化、跑定向检查与测试、**优先触发 GitHub Actions 构建**、下载产物并发布到本地更新目录，失败时保留现场并汇报原因。
- **脚本只做确定性原子步骤**：
  - `config/scripts/personal/check-upstream-release.mjs`：查询 `stablyai/orca` 最新发行版并对比当前 `package.json` 版本，输出 JSON。
  - `config/scripts/personal/publish-local-update.mjs`：计算 SHA-512 与文件大小，把 `Orca-Personal-Setup-x64.exe`（及 `.blockmap`、`stable.yml`）原子写入 `%LOCALAPPDATA%\OrcaPersonalBuild\feed\`，最后原子写入 `personal-build.json` 触发更新提示。

## 更新提示与点击安装的原理

`Orca Personal` 启动后会监听 `%LOCALAPPDATA%\OrcaPersonalBuild\feed\`（可通过环境变量 `ORCA_PERSONAL_LOCAL_FEED_DIR` 覆盖）：

1. 一旦检测到版本号高于当前运行的 `personal-build.json`，先校验 `appId === "dev.moguan.orca.personal"`、普通非软链文件、路径不越界、文件大小和 SHA-512。
2. 校验通过后在 `127.0.0.1` 随机端口和随机 token 路径上启动仅本地可访问的 HTTP feed，把内置 `autoUpdater` 指向该回环地址。
3. 复用官方原生的 `UpdateCard` 弹出**与官方 Orca 完全一致的更新提示**。
4. 点击 **Update** 后瞬间从 `127.0.0.1` 下载并校验，然后调用 `quitAndInstall()` 执行本地安装器覆盖更新并重启。
5. 如果本地 feed 目录为空或没有更新版本，则回退到检查 `Mo-guan/orca` 的 Release，不会拉取官方 `stablyai/orca` 的安装包覆盖个人版。

## 在 Orca Personal 中创建自动任务

1. 打开 Orca Personal，进入左侧 **Automations** 页面，新建一条定时自动化任务。
2. 项目/工作目录选择 `D:\workspace\orca`（建议给 Agent 启用独立工作区或让它在独立分支/worktree 中操作）。
3. 频率建议每天一次（例如 `0 9 * * *`）。
4. 将下面这段提示词粘贴进任务指令：

```text
请检查 Orca 官方仓库 stablyai/orca 是否发布了比当前仓库 package.json 更高的新稳定版：

1. 运行 `node config/scripts/personal/check-upstream-release.mjs`。
   - 如果 `hasUpdate` 为 false，直接简短汇报“已是最新”并结束，不要改代码或触发构建。

2. 如果有新版本（记为 `<latestTag>` / `<latestVersion>`）：
   - 先确认 `backup/personal-relay-<当前版本>` 分支存在作为回退点，不要覆盖历史备份分支。
   - 使用 `git fetch --depth=1 --no-tags upstream refs/tags/<latestTag>:refs/tags/<latestTag>` 获取最新发行版标签（不要全量 fetch 全部历史）。
   - 基于 `<latestTag>` 创建新分支 `feature/personal-relay-<latestTag>`，将当前个人分支相对旧基线标签的提交逐个 cherry-pick 过来。
   - 如果遇到冲突，请阅读冲突文件双方的完整上下文后智能合并：既保留上游修复与新特性，也完整保留我们的自建 Relay、桌面端互连、个人版隔离标识、个人版更新源和本地更新 feed 支持。
   - 如涉及依赖变更，更新依赖（Windows 下安装根依赖和 mobile 依赖），再运行定向验证：
     - `node config/scripts/workspace-package-build/build-workspace-packages.mjs`
     - `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json --project=config/tsconfig.tc.web.json --project=config/tsconfig.cli.json --project=mobile/tsconfig.json`
     - 对本次改动涉及的文件运行 `oxlint`
     - 运行 `src/main/updater/releases/personal-local-feed.test.ts` 与 `src/main/orca-profiles/orca-account-cloud-server-switch.test.ts`
   - 若验证失败，修复根本原因后再重跑；若同一问题修复两次仍失败，立即停止并详细汇报现场，绝不跳过验证或发布损坏的构建。

3. 构建策略（优先 GitHub Actions）：
   - 先推送验证通过的分支到 `origin`（注意不要强制覆盖用户未检查的远程改动；如推送到 `feature/personal-relay`，确保先保留旧分支备份），然后运行：
     `gh workflow run personal-installers.yml --repo Mo-guan/orca --ref <目标分支>`
   - 用 `gh run list` / `gh run watch` 等待构建完成，再通过 `gh run download <run-id> --repo Mo-guan/orca --name personal-windows --dir <temp-dir>` 下载 `Orca-Personal-Setup-x64.exe`（以及如需要可一并下载 `personal-android` APK，并使用本地 `AppData\Local\OrcaPersonalBuild\android.p12` 签名校验）。
   - 仅当 GitHub Actions 不可用、额度受限或发生与代码无关的 runner 故障时，才回退到本地构建（Windows: `pnpm run build:release` + `pnpm run ensure:electron-runtime` + `electron-builder --config config/electron-builder.personal.cjs --win nsis --x64 --publish never`）。

4. 发布到本机更新目录以弹出官方样式更新提示：
   - 对下载（或本地构建）好的 `Orca-Personal-Setup-x64.exe` 运行：
     `node config/scripts/personal/publish-local-update.mjs --installer <exe路径> --version <latestVersion> --upstream-tag <latestTag>`
   - 确认输出 `ok: true` 且 `%LOCALAPPDATA%\OrcaPersonalBuild\feed\personal-build.json` 已更新。

5. 自动发布 GitHub Release（供其他使用 `Mo-guan/orca` 的设备自动更新）：
   - 桌面端 Release（**不要**加 `--prerelease`，避免影响 `releases/latest`）：
     - 标签：`v<latestVersion>`
     - 必需附件：`Orca-Personal-Setup-x64.exe`、`Orca-Personal-Setup-x64.exe.blockmap`、`stable.yml`（先检查 `gh release view v<latestVersion> --repo Mo-guan/orca`；不存在则 `gh release create`，已存在则用 `gh release upload --clobber`）。
     - 示例：
       `gh release create "v<latestVersion>" "<winDir>\Orca-Personal-Setup-x64.exe" "<winDir>\Orca-Personal-Setup-x64.exe.blockmap" "<winDir>\stable.yml" --repo Mo-guan/orca --target <commit-sha> --title "Orca Personal v<latestVersion>" --notes "Aligned with stablyai/orca <latestTag> (self-hosted relay & personal builds)."`
   - 手机端 Release（**必须**加 `--prerelease`，避免覆盖桌面端 `releases/latest`；手机端只按 `android-v*` 标签查找含 `.apk` 附件的非草稿 Release）：
     - 读取 `mobile/app.json` 中的 `expo.version`（记为 `<mobileVersion>`），标签为 `android-v<mobileVersion>`。
     - 若从 GitHub Actions 下载了 `personal-android` 未签名/调试签名 APK，先用本机 `AppData\Local\OrcaPersonalBuild\android.p12`（别名 `orca-personal`，密码通过 DPAPI 读取且**绝不打印**）执行 `zipalign` 与 `apksigner sign --v2-signing-enabled true --v3-signing-enabled true`，并通过 `apksigner verify` 校验后命名为 `Orca-Personal-arm64.apk`。
     - 仅当 `android-v<mobileVersion>` 尚不存在（或 APK 有更新）时发布：
       `gh release create "android-v<mobileVersion>" "<apkDir>\Orca-Personal-arm64.apk" --repo Mo-guan/orca --target <commit-sha> --prerelease --title "Orca Personal Android v<mobileVersion>" --notes "Aligned with stablyai/orca <latestTag>."`
   - 不要提交任何 `.env`、密钥、密码、签名证书或配对信息。最后简洁汇报迁移的提交、冲突处理摘要、构建方式（GitHub Actions 还是本地回退）、本地 feed 状态以及已发布的 GitHub Release 链接。
```

## 注意事项

- 如果 `git push`、`gh workflow run` 或 `gh release create` 需要凭据，确保本机 `gh auth status` 保持登录为 `Mo-guan`（需 `repo` / `workflow` 权限）。
- 手机版 APK 的签名私钥 `android.p12` 和 `android.password.dpapi` 必须始终留在本地，绝不上传到 GitHub；这样所有用户以后都能保持同一签名平滑覆盖升级。
- 手机端自动安装是可选步骤：如需自动安装，可在第 5 步后追加“若 adb 已连接，用签名后的 `Orca-Personal-arm64.apk` 执行 `adb install -r`”。
- 若某次更新导致问题，原来的 Orca 官方数据目录（`%APPDATA%\orca`）与备份目录仍完整保留。
