# Dozy API（Cloudflare Workers + D1 + Static Assets）

MVP 1.1/1.2 后端：邮箱验证码认证、游客数据迁移、云端备份与增量同步。

## 生产架构：同域

单个 Worker `dozy` 同时承担两件事：

- `/api/*` → API（认证、迁移、push/pull）
- 其余路径 → 前端 `dist` 静态资源，未匹配路径按 SPA 回退 `index.html`

前端与 API **同源**，因此 `SameSite=Lax` 的 HttpOnly 会话 Cookie、CSRF 同源校验、CORS 全部天然成立，`VITE_API_BASE` 保持默认 `/api` 即可，无需任何跨域配置。

生产地址：`https://dozy.<账号 workers.dev 子域>.workers.dev`（Cloudflare 免费子域，无需购买域名或配置 DNS；账号子域在注册 Cloudflare 时已设定，部署输出会给出完整 URL）。如需品牌域名，在 Cloudflare 接入域名后为 Worker 绑定自定义域名即可，代码无需改动。

> Tauri 桌面端属于跨站客户端，需要额外的 `SameSite=None; Secure` 与 `APP_URL` 白名单处理，本轮部署未包含。

## 本地开发

```bash
# 0. 首次启动前先生成 dist（[assets] 需要该目录存在）
npm run build

# 1. 应用本地 D1 迁移（首次）
npm run worker:migrate

# 2. 启动 API（读 .dev.vars，DEV_MODE=1 会把验证码打印到控制台并在响应回显）
npm run worker:dev

# 3. 另开终端启动前端（Vite 的 /api 代理到 8787）
npm run dev
```

`.dev.vars` 中：
- `DEV_MODE=1`：开发模式，验证码回显在 `/auth/send-code` 响应的 `devCode` 字段
- `JWT_SECRET`：会话签名密钥（本地随意，生产必须换成强随机值）

## 首次部署到 Cloudflare

以下命令均在**项目根目录**执行：

```bash
# 1. 浏览器授权登录
npx wrangler login

# 2. 创建生产 D1 数据库，把输出的 database_id 回填到 worker/wrangler.toml
npx wrangler d1 create dozy-db

# 3. 应用生产迁移
npm run worker:migrate:remote

# 4. 写入会话签名密钥（必填！漏配会回落到开发用弱密钥，会话可被伪造）
npm run worker:secret
#    可用 node -e "console.log(require('crypto').randomBytes(32).toString('hex'))" 生成值

# 5. 构建前端并部署（worker:deploy 已内置 npm run build）
npm run worker:deploy
```

部署成功后终端会输出 `https://dozy.<子域>.workers.dev`。

**同域部署不需要设置 `APP_URL`** —— Worker 自动放行同源请求；`APP_URL` 仅为跨站客户端（如 Tauri 桌面端）预留。生产环境务必不要设置 `DEV_MODE=1`（会把验证码回显给客户端）。

## 接入 Resend（开放邮箱登录）

> **当前生产配置**：`MAIL_FROM = Dozy <no-reply@zhuxinyong.com>`（域名已在 Resend 验证）；`RESEND_API_KEY`、`JWT_SECRET` 均已写入 secret。任意邮箱都能收到验证码，注册已开放。

> **硬门槛**：Resend 要求**添加并验证至少一个你拥有的域名**才能正式发信（按页面提示在域名 DNS 中添加 DKIM / SPF 记录，DMARC 可选）。
> 未验证域名时只能用官方测试发件人 `onboarding@resend.dev`，且**只能发到注册 Resend 账号的那个邮箱**，无法给真实用户发验证码。
> `*.workers.dev` 是 Cloudflare 的域名，不能拿来做发件域名。

步骤：

1. 在 [resend.com](https://resend.com) 注册并创建 API Key（`re_...`）。
2. Resend → **Domains** 添加你的域名，按其提示在 DNS 添加 DKIM / SPF（TXT / CNAME）记录，等待状态变为 Verified。
3. 写入密钥（secret 运行时读取，写入后无需重新部署）：

   ```bash
   npm run worker:secret:mail     # 输入 RESEND_API_KEY
   npm run worker:secret:from     # 输入 MAIL_FROM，例如 Dozy <no-reply@yourdomain.com>
   ```

4. 验证：打开部署 URL → 设置 → 云端同步 → 输入邮箱 → 收到验证码 → 登录成功 → 创建任务后同步到 D1。

**未配置时的行为**：`/api/auth/send-code` 返回 `503 MAIL_NOT_CONFIGURED`，不会再出现「返回成功但永远收不到验证码」。
**发送失败时的行为**：返回 `502 MAIL_FAILED`，同时撤销刚生成的验证码记录以免被 60 秒重发限流卡住；Resend 的详细错误只写进 Worker 日志，用 `npx wrangler tail dozy` 查看。

### Resend 常见错误码排查

先用 Key 直接打 Resend API 定位问题（比看 Worker 日志快）：

```bash
curl -i -X POST https://api.resend.com/emails \
  -H "Authorization: Bearer <KEY>" -H 'Content-Type: application/json' \
  -d '{"from":"onboarding@resend.dev","to":["delivered@resend.dev"],"subject":"probe","text":"probe"}'
```

| 响应 | 含义 | 处理 |
| --- | --- | --- |
| `200 {"id":...}` | Key 有效、发信链路正常 | 继续配置 `MAIL_FROM` |
| `401 restricted_api_key` | Key 是「仅发信」受限权限，无法调用 `/domains`、`/api-keys` 等管理接口 | 正常，不影响发信；域名状态需到 Resend Dashboard 查看 |
| `422 Invalid 'to' field` | 账号尚未验证域名，收件人只能是官方测试地址或账号注册邮箱 | 去 Domains 验证域名；自测可发到 `delivered@resend.dev` |
| `403 The <domain> domain is not verified` | 自定义 `from` 域名未验证 | 添加并验证该域名，或暂用 `onboarding@resend.dev` |

> 受限 Key 无法查询账号邮箱和已验证域名列表，只能靠试发判断状态。
> 生产 secret 写入后运行时立即生效，**不需要重新部署**；但 `MAIL_FROM` 未配置时代码默认 `onboarding@resend.dev`，仅供自测。

## Tauri 桌面端（跨站会话）

Tauri WebView 的 Origin 与 Worker 域名跨站，`SameSite=Lax` Cookie 不会被携带，且现代浏览器逐步收紧第三方 Cookie。因此桌面端采用 **Bearer Token 为主、SameSite=None Cookie 为辅** 的双保险；Web 端行为完全不变。

| 端 | 会话方式 | Cookie | 请求 |
| --- | --- | --- | --- |
| Web / PWA（同域） | HttpOnly Cookie | `SameSite=Lax` | `credentials: include` |
| Tauri 桌面端（跨站） | Bearer Token（localStorage） | `SameSite=None`（备用） | `Authorization: Bearer <token>`、`credentials: omit` |

**后端行为**
- `http.ts` 内置放行 `http://tauri.localhost`（Windows/Linux）与 `tauri://localhost`（macOS）；`APP_URL` 可逗号分隔追加其他跨站 Origin。
- 白名单 Origin 精确回显 `Access-Control-Allow-Origin`；`Access-Control-Allow-Headers` 包含 `authorization`。
- 兼容 `Origin: null`（部分平台 Tauri 自定义协议会发送），同样按跨站客户端处理；Web 端 Cookie 仍是 `SameSite=Lax`，不受影响。
- 登录时若请求来自跨站客户端，`/api/auth/verify` 额外返回 `token` 字段并签发 `SameSite=None` Cookie；**同源 Web 不返回 token**（保持 HttpOnly 的 XSS 防护）。
- `authenticate` 同时接受 Cookie 与 `Authorization: Bearer`，两者都做 HMAC 签名 + `sessions` 表校验。
- 桌面端 token 存于 localStorage（本地打包资源，XSS 面小），退出登录时清除。

**构建**

```bash
npm run tauri:build      # 自动执行 build:desktop（vite --mode desktop）
```

`vite.config.ts` 在 desktop 模式下注入 `VITE_API_BASE` 与 `VITE_DESKTOP=1`，并禁用 Service Worker（离线能力由 IndexedDB 提供）。要换 API 域名，改 `DESKTOP_API_BASE` 常量。`tauri dev` 走 Vite 代理同域 `/api`，仍是 Web 的 Cookie 模式，不受影响。

**验证**：桌面端登录后「设置 → 云端同步」应显示已登录；创建任务后可用 `wrangler d1 execute dozy-db --remote --command "SELECT count(*) FROM todos"` 查到。

## 验证清单

> **本机代理坑**：在 WorkBuddy 沙箱内执行 curl 时，默认代理是 `127.0.0.1:54596`（sandbox-cli），它会拒绝 `CONNECT *.workers.dev` 并返回 502；去掉代理变量直连则超时。需显式指定 FlClash 端口绕过：
> `curl --proxy http://127.0.0.1:7890 https://dozy.ghostcode521.workers.dev/`
> 浏览器走系统代理（本机为 `127.0.0.1:7890`），不受此限制，可直接访问。`wrangler` 命令走 `api.cloudflare.com`，保持默认即可。

- 打开部署 URL → 应显示 Dozy 前端（PWA manifest / SW 可正常注册）
- `curl https://<域名>/api/auth/me` → 401（游客态，符合预期）
- 前端发起登录 → 收到验证码 → 登录成功 → 创建任务后 D1 可查到
- `npx wrangler d1 execute dozy-db --remote --command "SELECT count(*) FROM todos"`

## API

| 接口 | 方法 | 说明 |
| --- | --- | --- |
| `/api/auth/send-code` | POST | 发送邮箱验证码（60 秒限流） |
| `/api/auth/verify` | POST | 验证并登录，签发 HttpOnly 会话 Cookie |
| `/api/auth/logout` | POST | 退出登录并撤销会话 |
| `/api/auth/me` | GET | 当前登录用户 |
| `/api/sync/migrate` | POST | 游客数据迁移（需登录，按 UUID 去重、不覆盖已有） |
| `/api/todos` | GET | 全量拉取（新设备恢复） |
| `/api/sync/push` | POST | 增量上传（operation id 幂等 + version 乐观锁） |
| `/api/sync/pull` | GET | 增量拉取（cursor 游标） |

安全设计：
- `user_id` 与 `guest_id` 分离；所有数据接口以会话授权，绝不信任客户端传来的 guest_id
- 验证码只存 HMAC 哈希，5 分钟过期，最多 5 次尝试，验证成功即作废
- 会话 token 为 `userId.random.hmac`，服务端只存 SHA-256 哈希，支持主动撤销
- Origin 同源校验防 CSRF；CORS 白名单为同源 / APP_URL / localhost，绝不使用 `*` + credentials
- 按 user_id 隔离数据
