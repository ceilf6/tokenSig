# tokenSig

> 把你本机（乃至多台电脑）的全局 AI Coding Token 消耗，实时展示到飞书个性签名里——支持 90+ 飞书动图表情、自定义文案、上海时区多设备自动聚合与企业租户 3 分钟自助接入。

```text
⚡ 总计 tokens: 4.98亿 · 今日 1.83亿
```

---

## 核心特性

- **零第三方依赖**：纯 Node.js（>= 18）原生实现，无需 `npm install`，克隆即跑。
- **开箱支持 6 类主流 AI 编程工具**：自动只读扫描本地会话日志并做增量文件缓存（常规刷新 < 100ms），不重复计入流式分片或缓存项。
- **在线动图与文案配置工坊（`wangjinghong.com/tokensig`）**：免微信扫码，邮箱验证登录即可生成专属签名短链与一次性写入密钥；在线挑选 90+ 分类飞书动图表情、点选模板变量、切换 `K/M/B` 与 `万/亿`、实时预览飞书名片并随时修改点击跳转地址。
- **多设备自动聚合（最多 20 台）**：公司电脑 + 个人电脑填同一串 `writeToken`，服务端统一按 `Asia/Shanghai` 自然日与自然月去重汇总，离线设备跨天/跨月自动归零不残留旧计数。
- **任意企业飞书租户 3 分钟自助接入**：提供纯只读、无状态的飞书 `url.preview.get` 回调，在所在企业飞书开放平台建空壳链接预览应用即可生效，无需站主人工介入。
- **轻量后台定时刷新**：通过 macOS `launchd` / Linux `cron` 每 5 分钟按需唤醒 0.1 秒，平时 **0 常驻进程、0 内存占用**；数据无变化不发请求。
- **本地隐私优先**：所有日志仅在本地只读解析，不上传任何对话内容、代码片段或文件路径，外发的仅是按工具汇总的整数计数。

---

## 支持的 AI 工具

| 工具 | 默认扫描路径 | 去重与口径 |
| --- | --- | --- |
| **Claude Code** | `~/.claude/projects/**/*.jsonl`、`~/.config/claude/projects/**/*.jsonl` | 按 `message.id` 去重，`input + cache_read + cache_write + output` |
| **Codex CLI** | `~/.codex/sessions/**/*.jsonl`（支持 `CODEX_HOME`） | 按 `total_token_usage` 单调增量去重，避免重复计入缓存项 |
| **Antigravity (`agy`)** | `~/.gemini/antigravity-cli/conversations/*.db` | 只读 WAL-safe SQLite，按 `response_id` 去重 |
| **Gemini CLI** | `~/.gemini/tmp/*/chats/session-*.json` | `input + output + thoughts + tool` |
| **OpenCode** | `~/.local/share/opencode/storage/message/**/*.json` | `input + output + reasoning + cache` |
| **Cline / Roo / Kilo** | VS Code / Cursor / Windsurf / Trae `globalStorage` | 解析 `api_req_started` 的 `tokensIn / tokensOut / cache` |

> 扩展新工具只需在 `src/collectors/` 下新增一个收集器并在 `src/collectors/index.mjs` 注册。

---

## 1 分钟快速上手

### 第一步：在线开通并挑选动图与文案

打开 **[https://www.wangjinghong.com/tokensig](https://www.wangjinghong.com/tokensig)**：
1. 使用邮箱验证登录并点击 **「开通 tokenSig 服务」**，复制页面一次性展示的 `writeToken`（`ts_live_...`）；
2. 在页面在线挑选喜欢的**动图图标**、**签名文案**、**数字单位（`K/M/B` 或 `万/亿`）**与**点击签名后跳转链接**，点击保存。

### 第二步：本机终端一键初始化并自动同步

```bash
git clone https://github.com/ceilf6/tokenSig.git
cd tokenSig
node ./bin/tokensig.mjs init
```

按提示粘贴刚才复制的 `writeToken`（输入隐藏，不落入命令行历史），即可自动完成首次上报、开启后台每 5 分钟自动刷新，并将你的专属飞书签名短链复制到剪贴板。

> 多台电脑接入：在新电脑上同样运行 `node ./bin/tokensig.mjs init` 并粘贴同一串 `writeToken` 即可自动合并统计。

### 第三步：粘贴到飞书签名

打开 **飞书左上角头像 → 个性签名** 粘贴短链并保存，约 **10 秒** 即自动渲染为动态图标 + 实时 Token 文案。

---

## 常用命令

```bash
node ./bin/tokensig.mjs init                         # 初始化并连接默认服务（https://www.wangjinghong.com），开启每 5 分钟刷新
node ./bin/tokensig.mjs init --device-name "MacStudio" # 指定本机在网页设备列表中的展示名
node ./bin/tokensig.mjs stats [--unit zh]            # 查看本机各 AI 工具消耗明细（支持 --json）
node ./bin/tokensig.mjs sync                         # 手动触发一次统计与上报（支持 --dry-run / --force）
node ./bin/tokensig.mjs link                         # 重新打印并复制当前飞书签名短链
node ./bin/tokensig.mjs stop                         # 停止并移除每 5 分钟后台自动刷新
node ./bin/tokensig.mjs doctor                       # 一键自检本机配置、AI 工具日志与后台任务状态
```

---

## 签名文案模板与变量

在 **[wangjinghong.com/tokensig](https://www.wangjinghong.com/tokensig)** 修改文案与动图保存后实时生效，无需重新修改飞书签名短链：

| 占位符 | 含义 | 示例 |
| --- | --- | --- |
| `{all}` / `{all_tokens}` / `{total}` | 累计总 Tokens | `4.98亿` / `498M` |
| `{today}` / `{today_tokens}` | 今日总 Tokens（上海时区） | `1.83亿` / `183M` |
| `{week}` / `{week_tokens}` | 近 7 天总 Tokens | `3.12亿` / `312M` |
| `{month}` / `{month_tokens}` | 本月总 Tokens | `4.98亿` / `498M` |
| `{tools}` | 各工具累计分布 | `Claude Code 3.2亿 / Codex 1.78亿` |
| `{updated}` | 预览刷新时间（上海时区） | `19:42` |

---

## 企业飞书租户 3 分钟自助接入

若所在企业飞书租户尚未配置链接预览应用，任何同学均可在自己企业的飞书开放平台自助创建空壳应用（无需站主人工介入）：

1. 在企业飞书开放平台创建企业自建应用；
2. 启用「链接预览」能力，添加 URL 匹配规则：`https://www.wangjinghong.com/api/tokensig/u/*`；
3. 在「事件与回调 → 回调配置」选择「将回调发送至开发者服务器」，请求地址填 `https://www.wangjinghong.com/api/tokensig/feishu/callback/`（**不开启 Encrypt Key**），并订阅 `url.preview.get`；
4. 创建版本、设置企业可用范围并发布上线。

---

## 进阶与兼容说明

- **自建其他后端地址**：运行 `node ./bin/tokensig.mjs init --server https://your-domain.example.com` 即可指向任意兼容后端。
- **旧版槽位/Webhook 兼容**：已有旧版配置会自动识别保留；如需显式使用旧版槽位模式可传 `node ./bin/tokensig.mjs init --garyyang`。
- **为什么电脑聊天顶栏和个人名片数字偶尔不一致？** 飞书客户端对签名链接预览的「聊天顶栏」与「个人名片」维护独立缓存：点开名片会即时拉取最新值，聊天顶栏会按客户端缓存周期或重启后自动刷新。
- **运行环境兼容性**：Node.js >= 22.5 原生使用 `node:sqlite` 读取 Antigravity 数据库；Node.js 18–22 自动降级调用系统自带 `python3` 只读查询。

## 测试

```bash
npm test
```

## License

[MIT](./LICENSE)
