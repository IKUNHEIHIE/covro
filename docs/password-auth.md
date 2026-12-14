# 账号密码登录（password 模式）

这是本 fork 相对上游 `yuzheng14/covro` 增加的功能：**单账号、用户名 + 密码** 登录，
用来替代 `auth.mode = "local"` 的「完全无认证」以及需要 Cloudflare 的 `cloudflare-access`。

## 它是什么

- 单账号，不是多用户：登录后仍是同一个工作区、同一份 Codex 登录、同一批项目。
- 凭据存在 `<dataDir>/auth.json`（scrypt 加盐哈希，不保存明文），文件权限 `0600`。
- 会话是 HMAC-SHA256 签名的 Cookie（`covro_session`，`HttpOnly` + `SameSite=Lax`，
  HTTPS 下自动带 `Secure`），默认 7 天，密钥在 `<dataDir>/session.key`（`0600`）。
- 只拦截 `/api/*` 和 `/ws`；静态资源和 SPA 外壳放行，这样登录页才能渲染。
- 登录接口按客户端限制：10 分钟内 8 次失败后返回 429。
- 用户名错误和密码错误都执行同一套 KDF，避免用时间差探测账号。
- 保留原有的 Host / Origin / Content-Type 校验，所以 CSRF 面没有变大。

## 配置

```json
{
  "host": "127.0.0.1",
  "port": 8787,
  "auth": { "mode": "password" }
}
```

`password` 模式和 `local` 一样要求 `host` 是回环地址（对外由反向代理负责），
反向代理必须把 `Host`、`X-Forwarded-Proto` 和 WebSocket `Upgrade` 头透传过来。

## 设置账号

```sh
covro auth set --username admin     # 交互式输入两次密码
COVRO_AUTH_PASSWORD='...' covro auth set --username admin   # 非交互
covro auth status
covro auth remove                   # 删除账号和会话密钥
```

改完密码后已签发的会话仍然有效，直到过期；要立即踢掉所有会话就 `covro auth remove`
再重新 `set`（会话密钥会被重建）。

## 反向代理要点

- `publicOrigin` 必须包含外部访问的完整 origin（例如 `https://codex.example.com`），
  否则会返回 `INVALID_HOST`。
- WebSocket 必须允许 `Upgrade`，否则审批和实时事件会用不了。
- 建议同时保留反向代理层的访问控制（IP 白名单、Tailscale、Cloudflare Access 等），
  因为 `password` 模式只有一个共享口令。

## 与上游的关系

- 上游的 `local` / `cloudflare-access` 行为未改动。
- `covro update` 仍然会从 npm 拉取上游版本，**升级会覆盖本 fork**。
  自动更新默认关闭，请不要在设置里开启；要升级请先合并上游再重新构建。
