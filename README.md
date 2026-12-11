# Dozy

**Do less. Do easy.**

一个轻量、本地优先的待办应用。打开就能用，不需要注册；数据默认留在你的设备上，想跨设备同步时再登录即可。同一套 Vue 3 代码同时交付 **Web / PWA** 与 **Windows 桌面客户端**。

## 它解决什么

大多数待办工具在"管理任务"上花的时间，比"做任务"还多。Dozy 刻意做少：一个输入框、一组视图、几个可选属性（分类 / 优先级 / 截止日期 / 备注），没有团队、看板、提醒轰炸。

设计原则：

- **Local-first**：所有读写先落 IndexedDB，断网照常使用。
- **Guest-first**：游客态即完整功能，不强制账号。
- **Cloud-ready**：登录只是把本地数据迁移上云，不覆盖已有云端任务。
- **Data ownership**：支持导出备份、从云端一键恢复。
- **Privacy-first**：邮箱验证码登录，无密码；会话签名存储，验证码只存哈希。

## 功能

| 能力 | 说明 |
| --- | --- |
| 任务视图 | 今天（含无截止日期）、即将到来、全部、已完成、按分类 |
| 任务属性 | 分类（含颜色主题）、优先级、截止日期、备注、软删除与撤销 |
| 显示偏好 | 显示/隐藏已完成任务、多种排序；设置存本地 |
| 云端同步 | 邮箱验证码登录 → 游客数据迁移 → 增量 push/pull |
| 自动同步 | 写操作防抖 2s 自动同步；启动、切回前台、网络恢复也会触发 |
| 冲突处理 | 版本乐观锁，冲突弹窗逐条裁决；按 op id 幂等去重 |
| 数据安全 | 导出 JSON 备份、从云端一键恢复（恢复前强制确认备份） |
| Web / PWA | 可安装、离线可用（Service Worker + precache） |
| 桌面客户端 | Tauri 2 + WebView2，系统托盘常驻，原生保存对话框 |
| 主题 | 奶油马卡龙配色（cream / mint / peach / butter / lilac / sky） |

## 技术栈

**前端**：Vue 3 · TypeScript · Vite 6 · Tailwind CSS 3 · Dexie 4 (IndexedDB) · vite-plugin-pwa

**桌面**：Tauri 2（Rust）· Windows NSIS 安装包 · `tray-icon` 托盘 · `dialog` / `fs` 插件

**后端**：Cloudflare Workers · D1 (SQLite) · Workers Static Assets · Resend（邮件）

> 单个 Worker 同时托管前端 `dist` 与 `/api/*`，同源部署；桌面端作为跨站客户端走 Bearer Token。

## 快速开始

### 只跑前端（游客态，不需要后端）

```bash
npm install
npm run dev          # http://localhost:5173
```

游客态下任务数据只存浏览器 IndexedDB，可完整体验本地功能。

### 本地完整链路（含登录与同步）

```bash
npm run worker:migrate   # 首次：应用本地 D1 迁移
npm run worker:dev       # 终端 A：API，http://127.0.0.1:8787
npm run dev              # 终端 B：前端，/api 自动代理到 8787
```

本地开发模式（`worker/.dev.vars` 中 `DEV_MODE=1`）会把验证码打印到 Worker 控制台，并回显在 `/auth/send-code` 的 `devCode` 字段，无需配置邮件。

### 生产部署

首次部署需创建 D1 数据库并把 `database_id` 回填到 `worker/wrangler.toml`，写入 `JWT_SECRET` / `RESEND_API_KEY` / `MAIL_FROM` 三个 secret，然后：

```bash
npm run worker:migrate:remote
npm run worker:deploy
```

完整步骤、Resend 配置与排错见 **[worker/README.md](worker/README.md)**。

当前线上地址：<https://dozy.ghostcode521.workers.dev>

### 桌面客户端

前置依赖：Rust 工具链、VS C++ Build Tools（MSVC `link.exe`）、WebView2 Runtime。NSIS 由 Tauri 自动下载。

```bash
npm run tauri:build
```

产物：`src-tauri/target/release/bundle/nsis/Dozy_0.1.0_x64-setup.exe`

> Windows 上建议用 PowerShell 执行（`link.exe` 与 Git Bash 自带 `link` 同名会冲突）。
> 桌面端行为：点窗口 ✕ 会**隐藏到系统托盘**而非退出；左键托盘图标切换显示，右键菜单可「退出 Dozy」。已启用单实例：重复启动（如点击任务栏固定图标）不会开出第二个窗口，而是把已有窗口恢复并置前。安装向导为中文简体界面，字体改为微软雅黑并对长文案断行，避免中文排版拥挤。

## 常用命令

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 启动前端开发服务器 |
| `npm run typecheck` | 仅运行 `vue-tsc` 类型检查 |
| `npm run build` | 类型检查 + 构建 Web/PWA 产物 |
| `npm run build:desktop` | 构建桌面前端（禁用 Service Worker） |
| `npm run worker:dev` | 本地 Workers API（D1 local） |
| `npm run worker:migrate` / `:remote` | 应用本地 / 生产 D1 迁移 |
| `npm run worker:secret` 等 | 写入 `JWT_SECRET` / `RESEND_API_KEY` / `MAIL_FROM` |
| `npm run worker:deploy` | 构建前端并部署到 Cloudflare Workers |
| `npm run tauri:build` | 构建 NSIS 安装包（自动执行 `build:desktop`） |

## 项目结构

```text
src/                       前端
  components/              UI 组件（列表、设置、登录、冲突、恢复…）
  composables/             状态与逻辑（todos / categories / settings / auth / sync / autoSync）
  db/                      Dexie schema 与所有写操作（写操作统一入 sync_queue）
  api/                     HTTP 客户端与 API 封装
  utils/                   日期、id、主题、文件保存
worker/                    Cloudflare Workers 后端（详见 worker/README.md）
  migrations/0001_init.sql D1 表结构
  src/                     auth / sync / crypto / http / index
  wrangler.toml            Worker、D1、静态资源配置
src-tauri/                 Tauri 桌面端（Rust、托盘、下载、权限 capabilities）
public/                    PWA 图标与 manifest 资源
```

## 同步是怎么工作的

1. 任意本地增改删都会写入 `sync_queue`，每条操作带唯一 op id 与递增 `version`。
2. 自动同步防抖 2s 后执行 `push + pull`；启动、切回前台、网络恢复也会触发（5s 节流）。
3. 服务端按 op id 幂等去重、按 `version` 乐观锁判冲突；软删除以完整墓碑记录同步。
4. `pull` 用 `sync_changes` 的自增游标做增量拉取；失败保留本地队列，下次触发时重试。
5. 冲突进入 `ConflictDialog` 逐条裁决；自动同步发现的冲突同样会弹窗，按 op id 去重避免反复打扰。
6. 游客态 / 离线不发送任何同步请求，数据照常写本地，登录后迁移上云。

## 配置说明

- `.env.example`：API 地址说明。Web/PWA 保持同域 `/api`，无需配置；桌面端由 `vite.config.ts` 在 desktop 模式下注入 `VITE_API_BASE`。
- `worker/.dev.vars`（已 gitignore）：本地开发用的 `DEV_MODE` 与 `JWT_SECRET`。
- `worker/wrangler.toml`：D1 绑定与静态资源；如需追加跨站 Origin，设置 `[vars] APP_URL`（逗号分隔）。
- 生产密钥一律通过 `wrangler secret put` 写入，不要提交到仓库。

## 注意事项

- **Web 端更新**：PWA 使用 `autoUpdate`，若仍看到旧界面请 Ctrl+F5 强刷或在 DevTools → Application → Service Workers 注销一次。
- **桌面端更新**：需关闭旧窗口后覆盖安装。桌面版禁用 Service Worker，并在启动时一次性清理早期 PWA 遗留的 SW / CacheStorage（不触碰 IndexedDB / Local Storage，任务数据不会丢）。
- **同名 exe 图标缓存**：Windows 可能缓存旧图标，重启资源管理器或清除 `IconCache` 即可。
- **代理环境**：验证 `*.workers.dev` 时若遇到 502，多为企业/沙箱代理拒绝 CONNECT，需显式指定可用代理端口。

## License

私有项目，暂未开源。
