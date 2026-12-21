# 两台电脑与手机的自建 Orca Relay

分支 `feature/personal-relay` 基于 Orca v1.4.313，手机部分移植自 [lexasoft123 的 PR #46239](https://github.com/stablyai/orca/pull/46239)（e809ec4d4）。桌面互连使用额外的 Node 进程，在两台电脑之间转发 Orca WebSocket 帧。两个入口共用域名，分别认证。中继不保存离线消息。连接丢失后，原有请求可能需要重试。

## 服务端

1. 使用有域名、可信 HTTPS 证书和 Docker Compose 的主机。按 [部署说明](README.md) 将 `.env.example` 复制为同目录的 `.env`，填写域名、邮箱和两个独立的服务密钥。仅将 80、443 用于公网入口。Android 真机需要可信证书。
2. 启用电脑互连时，在服务器上分别运行两次 `openssl rand -hex 32`，结果分别填入 `DESKTOP_A_KEY`、`DESKTOP_B_KEY`。只给每台电脑分发属于它的密钥。留空两项会禁用电脑互连。不要提交任何实际配置、配对码或登录信息。
3. 在 `cloud/self-hosted` 运行 `docker compose build relay relay-auth`，再运行 `docker compose up -d`。检查 `docker compose ps` 和 `https://你的域名/healthz`，后者只检测登录服务。切勿开放 6768、16768 或 8090 到公网。

## 手机

两台电脑使用本分支构建的桌面应用。先在独立测试配置中进入 Settings → Mobile → Your own relay，登录和中继两个地址都填 `https://你的域名`，客户端 ID 为 `orca-desktop`。测试连接并应用配置，登录后分别扫码添加主机。手机重连修复需要由本分支构建的手机应用。切换登录服务器会注销账号并撤销旧 Relay 配对，先保留现有直连方式。

## 电脑互连

两台电脑均使用 Node 24.14 以上和 pnpm 12.18，在仓库根目录运行 `pnpm --dir cloud install --frozen-lockfile`。在仓库外建立仅当前用户可读的配置文件，例如用户目录的 `orca-desktop.env`。

```dotenv
DESKTOP_ORIGIN=wss://relay.example.com
DESKTOP_ID=a
DESKTOP_KEY=替换为当前设备的64位十六进制密钥
ORCA_LOCAL_PORT=6768
```

电脑 B 使用小写 `b` 和 B 的密钥。确认本机 Orca 正在对应端口监听，并保持下列进程运行。

```powershell
node --env-file="$HOME/orca-desktop.env" cloud/apps/relay/desktop/companion.mjs
```

在 A 上执行 `orca pair --environment local --address ws://127.0.0.1:16768`，将生成的桌面访问链接私下交给 B，在 B 的 Remote Orca Servers 中添加。反向使用时交换角色再做一次。链接可能授予终端访问权限。这里的 16768 是访问端本地进程的端口，它经中继连到对端的 Orca。主机上运行配对命令可能扩大监听范围，请保持主机防火墙仅允许预期访问。桌面中继只校验这对设备并转发数据，仍需 Orca 自身授权。

## 验证与回退

在仓库根目录运行 `node --test cloud/apps/relay/desktop/smoke.mjs`，用回环模拟端点测试双向并发、拒绝错误密钥和重新连接。实际验收需逐台确认远端身份，读取会话，切换手机网络后再次读取，并检查另一台电脑在中继重启后能否重新查询。未完成前保留原有连接。回退时关闭两个连接进程，选择原有主机记录。服务端可用 `docker compose stop` 暂停，保留持久卷。
