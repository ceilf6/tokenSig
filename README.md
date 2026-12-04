# tokenSig

> 把你本机（乃至多台电脑）的全局 AI Coding Token 消耗，实时展示到飞书个性签名里——支持动图表情、自定义文案与浏览器可视化配置台。

```text
⚡ AI Tokens 今日 26.4M · 累计 177M
```

---

## 核心特性

- **零第三方依赖**：纯 Node.js（>= 18）原生实现，无需 `npm install`，克隆即跑。
- **开箱支持 6 类主流 AI 编程工具**：自动只读扫描本地会话日志并做增量文件缓存（常规刷新 < 100ms），不重复计入流式分片或缓存项。
- **浏览器可视化配置台**：内置双栏配置界面，实时预览飞书名片效果、挑选 90+ 热门动图表情、点选模板变量、页面内完成扫码绑定。
- **多设备自动汇总（最多 4 台）**：复用同一微信账号下的 5 个槽位，无需自建服务器或额外账号；公司电脑 + 个人电脑扫同一个微信即可自动相加（跨天 / 跨月自动忽略离线设备过期日/月计数）。
- **轻量后台定时刷新**：通过 macOS `launchd` / Linux `cron` 每 5 分钟按需唤醒 0.1 秒，平时 **0 常驻进程、0 内存占用**；数据无变化不发请求。
- **本地隐私优先**：所有日志仅在本地只读解析，不上传任何对话内容、代码片段或文件路径，外发的仅是一行渲染后的统计数字（≤ 200 字）。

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

### 方式一：可视化配置台（推荐）

```bash
git clone https://github.com/ceilf6/tokenSig.git
cd tokenSig
node ./bin/tokensig.mjs
```

浏览器会自动打开本地配置台：
1. 挑选喜欢的**动图小图标**与**签名文案**（右侧实时预览飞书名片效果）；
2. 页面内用**微信扫一次码**绑定动态槽位（基于飞书自定义链接预览服务 `l.garyyang.work`）；
3. 点击 **「保存同步并复制飞书签名」**，会自动开启每 5 分钟后台刷新并复制签名链接；
4. 粘贴到 **飞书左上角头像 → 个性签名** 保存，等约 **10 秒** 即自动生效。

### 方式二：纯终端一键初始化

```bash
git clone https://github.com/ceilf6/tokenSig.git
cd tokenSig
node ./bin/tokensig.mjs init
```

也可传参一步到位：

```bash
node ./bin/tokensig.mjs init --template "tokens: {all} · 今日 {today}" --url "https://github.com/ceilf6/tokenSig"
```

---

## 常用命令

```bash
node ./bin/tokensig.mjs                              # 打开浏览器可视化配置台（支持 K/M/B 与 万/亿 单位切换）
node ./bin/tokensig.mjs stats [--unit zh]            # 查看本机各 AI 工具消耗明细（支持 --json）
node ./bin/tokensig.mjs set "tokens: {all}"          # 一行修改签名文案并立即同步（可加 --unit zh）
node ./bin/tokensig.mjs unit zh                      # 切换数字单位为中文 万/亿（如 1.77亿）；en 切回 K/M/B
node ./bin/tokensig.mjs icon                         # 打开可视化面板更换动图图标
node ./bin/tokensig.mjs link                         # 重新复制当前飞书签名链接
node ./bin/tokensig.mjs sync                         # 手动触发一次统计与同步（支持 --dry-run / --force）
node ./bin/tokensig.mjs stop                         # 停止并移除每 5 分钟后台自动刷新
node ./bin/tokensig.mjs doctor                       # 一键自检本机工具、槽位、多设备明细与定时任务状态
```

---

## 签名文案模板与变量

```bash
# 示例
node ./bin/tokensig.mjs set "🔥 今日已烧 {today} · 累计 {all} ({updated})"
```

| 占位符 | 含义 | 示例 |
| --- | --- | --- |
| `{all}` / `{all_tokens}` | 累计总 Tokens | `177M` |
| `{today}` / `{today_tokens}` | 今日总 Tokens | `26.4M` |
| `{week}` / `{week_tokens}` | 近 7 天总 Tokens | `89.5M` |
| `{month}` / `{month_tokens}` | 本月总 Tokens | `177M` |
| `{tools}` | 各工具累计分布 | `Claude Code 89.5M / Codex 44.6M / Antigravity 42.5M` |
| `{updated}` | 最近同步本地时间 | `17:45` |

---

## 多设备自动汇总

默认开启多设备汇总，只需在每台电脑上用**同一个微信扫码**即可，无需改飞书签名：

- **槽位 0**：全部设备共享的飞书签名展示槽；
- **槽位 1~4**：每台设备自动认领一个空闲槽保存带 `ts1:` 前缀的紧凑统计（最多支持 4 台设备，不覆盖其他自定义槽位）；
- 任意一台设备定时同步时，会自动读取其余设备的槽位求和并刷新槽位 0；若命中 1 分钟写入限流会自动在下次 5 分钟同步中补齐。

运行 `node ./bin/tokensig.mjs doctor` 可随时查看每台设备的贡献明细。

---

## 前提说明 & 常见问题

- **飞书租户要求**：依赖飞书「自定义链接预览」能力（默认使用公共回调 `https://l.garyyang.work`）。如果粘贴到飞书签名 30 秒后仍是原始长链接，说明所在企业飞书租户尚未为 `l.garyyang.work` 启用自定义链接预览（可参考 [l.garyyang.work/editor](https://l.garyyang.work/editor) 中的租户配置指引，或在配置中切为 `provider: "webhook"` 对接自建回调服务）。
- **为什么电脑聊天顶栏和个人名片数字偶尔不一致？** 飞书客户端对签名链接预览的「聊天顶栏」与「个人名片」维护独立缓存：点开名片会即时拉取最新值，聊天顶栏最长约 1 天（或重启客户端后）自动刷新。
- **兼容性**：Node.js >= 22.5 原生使用 `node:sqlite` 读取 Antigravity 数据库；Node.js 18–22 自动降级调用系统自带的 `python3` 只读查询。

## 测试

```bash
npm test
```

## License

[MIT](./LICENSE)
