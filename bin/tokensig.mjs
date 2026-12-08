#!/usr/bin/env node
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { aggregateUsage } from '../src/aggregator.mjs';
import { ALL_COLLECTORS } from '../src/collectors/index.mjs';
import { loadConfig, loadState, maskSecret, saveConfig, saveState } from '../src/config.mjs';
import {
  DEFAULT_GUIDE_URL,
  DEFAULT_SERVER_URL,
  DEFAULT_SYNC_INTERVAL_SECONDS,
  DEFAULT_UI_PORT,
  getConfigPath,
  TEMPLATE_PRESETS,
} from '../src/constants.mjs';
import { buildSignatureUrl, formatTokens, normalizeUnit, renderSignatureText } from '../src/format.mjs';
import {
  mergeMultiDeviceSummary,
  resolveSlotsForDevice,
  syncWithMultiDeviceSlots,
} from '../src/multi-device.mjs';
import { getScheduleStatus, installSchedule, uninstallSchedule } from '../src/scheduler.mjs';
import {
  buildServerReportPayload,
  buildServerStatsKey,
  ensureServerDeviceId,
  normalizeServerUrl,
  reportToServer,
  SERVER_DAY_TZ,
} from '../src/server-client.mjs';
import {
  checkWechatLoginStatus,
  getSlotInfo,
  pushWebhook,
  requestWechatQrCode,
  updateSlot,
} from '../src/slot-client.mjs';
import { startStudioServer } from '../src/ui-server.mjs';

const CLI_SCRIPT_PATH = fileURLToPath(import.meta.url);

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (arg === '-h') {
      flags.help = true;
    } else {
      positionals.push(arg);
    }
  }
  return { command: positionals[0] || 'ui', rest: positionals.slice(1), flags };
}

function printHelp() {
  console.log(`tokenSig — 本地全局 AI Token 统计与飞书动态签名工具

用法:
  node ./bin/tokensig.mjs [command] [options]

常用命令:
  init [--server URL]       连接云端服务（默认 https://www.wangjinghong.com）、开启每 5 分钟后台刷新并复制飞书签名短链
       [--device-name N]    自定义本机设备展示名（兼容模式可传 --garyyang 使用旧版微信槽位）
  stats [--json] [--unit U] 查看本机各 AI 工具的 Token 消耗明细
  sync [--dry-run] [--force]立即执行一次统计与同步（后台定时任务自动调用）
  link                      打印并复制当前可直接粘贴到飞书签名的短链
  stop                      停止并移除每 5 分钟后台自动刷新
  doctor                    自检配置、本机日志、远端服务与后台任务状态
  ui                        启动本地统计与配置面板（云端模式可直接在 https://www.wangjinghong.com/tokensig 在线挑动图与改文案）

已支持自动统计:
  ${ALL_COLLECTORS.map((c) => c.label).join(' / ')}
`);
}

function openBrowserBestEffort(url) {
  const cmd =
    process.platform === 'darwin'
      ? 'open'
      : process.platform === 'win32'
        ? 'cmd'
        : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = execFile(cmd, args, () => {});
    child.unref();
  } catch {
    // Fallback to manual click in terminal.
  }
}

function copyToClipboardBestEffort(text) {
  try {
    if (process.platform === 'darwin') {
      execFileSync('pbcopy', [], { input: text, stdio: ['pipe', 'ignore', 'ignore'] });
      return true;
    }
    if (process.platform === 'win32') {
      execFileSync('clip', [], { input: text, stdio: ['pipe', 'ignore', 'ignore'] });
      return true;
    }
    execFileSync('xclip', ['-selection', 'clipboard'], { input: text, stdio: ['pipe', 'ignore', 'ignore'] });
    return true;
  } catch {
    return false;
  }
}

function displayWidth(str) {
  let width = 0;
  for (const ch of String(str)) {
    const code = ch.codePointAt(0);
    width += code >= 0x1100 && (code <= 0x115f || code >= 0x2e80) ? 2 : 1;
  }
  return width;
}

function padRight(str, width) {
  const len = displayWidth(str);
  return len >= width ? String(str) : String(str) + ' '.repeat(width - len);
}

function padLeft(str, width) {
  const len = displayWidth(str);
  return len >= width ? String(str) : ' '.repeat(width - len) + String(str);
}

function buildStatsKey(summary, config) {
  return [
    summary.todayKey,
    summary.totals.today.total,
    summary.totals.week.total,
    summary.totals.month.total,
    summary.totals.all.total,
    config.template,
    normalizeUnit(config.unit),
    config.prefix,
    config.suffix,
  ].join('|');
}

async function cmdUi(flags) {
  const port = Number(flags.port) || DEFAULT_UI_PORT;
  const { url } = await startStudioServer({ cliScriptPath: CLI_SCRIPT_PATH, port });
  console.log(`\n🎨 tokenSig 可视化签名配置台已启动：${url}`);
  console.log('   （在网页中选好动图与文案、扫码绑定并点「保存同步并复制飞书签名」后，按 Ctrl+C 即可关闭本页面；后台每 5 分钟刷新会继续独立运行）\n');
  if (!flags['no-open']) {
    openBrowserBestEffort(url);
  }
}

async function cmdStats(flags) {
  const config = loadConfig();
  const unit = normalizeUnit(typeof flags.unit === 'string' ? flags.unit : config.unit);
  const summary = await aggregateUsage(config, { useCache: !flags['no-cache'] });
  const preview = renderSignatureText(summary, { ...config, unit });

  if (flags.json) {
    console.log(JSON.stringify({ ...summary, unit, signaturePreview: preview }, null, 2));
    return;
  }

  console.log(`\n📊 tokenSig 本地全局统计 (${summary.todayKey} · 单位: ${unit === 'zh' ? '万/亿' : 'K/M/B'})`);
  console.log(`   已扫描文件: ${summary.filesScanned}（本次新解析: ${summary.filesParsed}）\n`);

  const rows = [
    ['维度', '总计', 'Input', 'Cache', 'Output'],
    [
      '今日',
      formatTokens(summary.totals.today.total, unit),
      formatTokens(summary.totals.today.input, unit),
      formatTokens(summary.totals.today.cache, unit),
      formatTokens(summary.totals.today.output, unit),
    ],
    [
      '近 7 天',
      formatTokens(summary.totals.week.total, unit),
      formatTokens(summary.totals.week.input, unit),
      formatTokens(summary.totals.week.cache, unit),
      formatTokens(summary.totals.week.output, unit),
    ],
    [
      '本月',
      formatTokens(summary.totals.month.total, unit),
      formatTokens(summary.totals.month.input, unit),
      formatTokens(summary.totals.month.cache, unit),
      formatTokens(summary.totals.month.output, unit),
    ],
    [
      '累计',
      formatTokens(summary.totals.all.total, unit),
      formatTokens(summary.totals.all.input, unit),
      formatTokens(summary.totals.all.cache, unit),
      formatTokens(summary.totals.all.output, unit),
    ],
  ];

  for (let i = 0; i < rows.length; i++) {
    const [label, total, inp, cache, out] = rows[i];
    console.log(
      `  ${padRight(label, 8)} ${padLeft(total, 10)} ${padLeft(inp, 10)} ${padLeft(cache, 10)} ${padLeft(out, 10)}`,
    );
    if (i === 0) console.log('  ' + '-'.repeat(52));
  }

  console.log('\n🔧 按工具分布:');
  console.log(
    `  ${padRight('工具', 14)} ${padLeft('文件', 6)} ${padLeft('今日', 10)} ${padLeft('本月', 10)} ${padLeft('累计', 10)}`,
  );
  console.log('  ' + '-'.repeat(54));
  for (const tool of Object.values(summary.byTool)) {
    console.log(
      `  ${padRight(tool.label, 14)} ${padLeft(tool.files, 6)} ${padLeft(formatTokens(tool.today.total, unit), 10)} ${padLeft(formatTokens(tool.month.total, unit), 10)} ${padLeft(formatTokens(tool.all.total, unit), 10)}`,
    );
  }

  console.log(`\n✨ 当前签名文案预览 (${[...preview].length}/200 字):\n   ${preview}\n`);
}

function promptHiddenSecret(promptText) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      let buf = '';
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (chunk) => {
        buf += chunk;
      });
      process.stdin.on('end', () => resolve(buf.trim()));
      process.stdin.on('error', reject);
      return;
    }

    process.stdout.write(promptText);
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let value = '';
    const cleanup = () => {
      stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
      stdin.removeListener('data', onData);
    };
    const onData = (ch) => {
      if (ch === '\r' || ch === '\n') {
        cleanup();
        process.stdout.write('\n');
        resolve(value.trim());
        return;
      }
      if (ch === '\u0003') {
        cleanup();
        process.stdout.write('\n');
        reject(new Error('已取消输入'));
        return;
      }
      if (ch === '\u007f' || ch === '\b') {
        value = value.slice(0, -1);
        return;
      }
      value += ch;
    };
    stdin.on('data', onData);
  });
}

async function cmdSync(flags) {
  const config = loadConfig();
  const state = loadState();

  if (config.provider === 'server') {
    if (!config.serverUrl || !config.writeToken) {
      throw new Error('自建服务端模式尚未初始化，请先运行 `node ./bin/tokensig.mjs init --server <URL>`。');
    }
    const summary = await aggregateUsage(config, {
      useCache: !flags['no-cache'],
      timeZone: SERVER_DAY_TZ,
    });
    const deviceId = ensureServerDeviceId(config);
    if (config.deviceId !== deviceId) {
      config.deviceId = deviceId;
      saveConfig(config);
    }
    const payload = buildServerReportPayload(summary, config);
    const serverStatsKey = buildServerStatsKey(payload);

    if (flags['dry-run']) {
      console.log(`[dry-run][server] ${config.serverUrl} payload:`, JSON.stringify(payload));
      return;
    }

    if (!flags.force && state.lastServerKey === serverStatsKey && config.signatureUrl) {
      console.log(`[skip] 数据未变化，跳过上报: ${state.lastValue || config.signatureUrl}`);
      return;
    }

    try {
      const res = await reportToServer(config.serverUrl, config.writeToken, payload);
      let cfgDirty = false;
      if (res.signatureUrl && config.signatureUrl !== res.signatureUrl) {
        config.signatureUrl = res.signatureUrl;
        cfgDirty = true;
      }
      if (res.publicId && config.publicId !== res.publicId) {
        config.publicId = res.publicId;
        cfgDirty = true;
      }
      if (cfgDirty) {
        saveConfig(config);
      }

      saveState({
        ...state,
        lastValue: res.previewText || '',
        lastServerKey: serverStatsKey,
        lastSyncedAt: new Date().toISOString(),
        lastError: null,
      });

      const ignoredHint = res.ignored ? '（服务端已有更新快照，已忽略旧版本）' : '';
      const devInfo = res.deviceCount > 1 ? `（共 ${res.deviceCount} 台设备）` : '';
      console.log(`[ok] 已上报至自建服务${devInfo}${ignoredHint}: ${res.previewText}`);
      return;
    } catch (err) {
      saveState({ ...state, lastError: `${new Date().toISOString()} ${err.message}` });
      if (err.status === 429) {
        const waitSec = err.retryAfter || 60;
        console.error(`⚠️ 触发服务端限流（429），请在 ${waitSec} 秒后重试（后台任务将在下次周期自动重跑）。`);
        process.exitCode = 1;
        return;
      }
      throw err;
    }
  }

  const summary = await aggregateUsage(config, { useCache: !flags['no-cache'] });
  const text = renderSignatureText(summary, config);

  if (flags['dry-run']) {
    console.log(`[dry-run] 签名文案 (${[...text].length}/200): ${text}`);
    return;
  }

  const statsKey = buildStatsKey(summary, config);

  if (config.provider === 'webhook') {
    if (!config.webhookUrl) {
      throw new Error('webhook 模式未配置 webhookUrl');
    }
    if (!flags.force && state.lastStatsKey === statsKey) {
      console.log(`[skip] 数据未变化，跳过推送: ${state.lastValue || text}`);
      return;
    }
    await pushWebhook(config.webhookUrl, config.webhookHeaders, { text, summary });
    saveState({ lastValue: text, lastStatsKey: statsKey, lastSyncedAt: new Date().toISOString(), lastError: null });
    console.log(`[ok] 已推送到 Webhook: ${text}`);
    return;
  }

  if (!config.credential || !config.slotId) {
    throw new Error('尚未绑定槽位，请先运行 `node ./bin/tokensig.mjs init` 或 `node ./bin/tokensig.mjs ui`。');
  }

  if (config.multiDevice !== false) {
    try {
      const info = await getSlotInfo(config.apiBase, config.credential);
      const slots = info.slots || [];
      const res = await syncWithMultiDeviceSlots({
        config,
        state,
        localSummary: summary,
        slots,
        renderText: renderSignatureText,
        updateSlotFn: (slotId, val) => updateSlot(config.apiBase, config.credential, slotId, val),
        force: Boolean(flags.force),
      });

      if (
        config.slotId !== res.resolved.displaySlotId ||
        config.deviceSlotId !== res.resolved.deviceSlotId ||
        config.deviceId !== res.resolved.deviceId
      ) {
        config.slotId = res.resolved.displaySlotId;
        config.deviceSlotId = res.resolved.deviceSlotId;
        config.deviceId = res.resolved.deviceId;
        saveConfig(config);
      }

      if (res.warning) {
        console.warn(`⚠️ ${res.warning}`);
      }

      saveState({ ...state, ...res.nextStatePatch, lastStatsKey: statsKey });

      if (res.written.length === 0) {
        console.log(`[skip] 全部设备数据未变化，跳过更新: ${res.displayText}`);
        return;
      }

      const devInfo = res.mergedSummary.multiDeviceCount > 1
        ? `（已合并 ${res.mergedSummary.multiDeviceCount} 台设备）`
        : '';
      console.log(`[ok] 已同步 [${res.written.join(' + ')}]${devInfo}: ${res.displayText}`);
      if (res.rateLimitedOnSecond) {
        console.log('[info] 另一槽位命中 1 分钟限流，将在下次 5 分钟后台同步时自动补齐。');
      }
      return;
    } catch (err) {
      saveState({ ...state, lastError: `${new Date().toISOString()} ${err.message}` });
      if (err.status === 429) {
        console.error('⚠️ 触发 1 分钟限流（429），稍后后台任务会自动重试。');
        process.exitCode = 1;
        return;
      }
      throw err;
    }
  }

  if (!flags.force && state.lastStatsKey === statsKey) {
    console.log(`[skip] 数据未变化，跳过更新: ${state.lastValue || text}`);
    return;
  }

  try {
    await updateSlot(config.apiBase, config.credential, config.slotId, text);
    saveState({ ...state, lastValue: text, lastStatsKey: statsKey, lastSyncedAt: new Date().toISOString(), lastError: null });
    console.log(`[ok] 已同步签名文案: ${text}`);
  } catch (err) {
    saveState({ ...state, lastError: `${new Date().toISOString()} ${err.message}` });
    if (err.status === 429) {
      console.error('⚠️ 触发 1 分钟限流（429），稍后后台任务会自动重试。');
      process.exitCode = 1;
      return;
    }
    throw err;
  }
}

async function ensureWechatLogin(config, rl, { openQr = true } = {}) {
  console.log(`\n🔐 正在获取微信扫码登录二维码（用于绑定飞书动态槽位）...`);
  const qr = await requestWechatQrCode(config.apiBase);
  console.log(`\n请用微信扫描已打开的二维码（或手动打开链接）：\n  ${qr.qrcodeUrl}\n`);
  if (openQr) {
    openBrowserBestEffort(qr.qrcodeUrl);
  }

  while (true) {
    await rl.question('微信扫码确认后请按回车继续...');
    const status = await checkWechatLoginStatus(config.apiBase, qr.sceneId);
    if (status.status === 'confirmed') {
      config.credential = status.credential;
      config.nickname = status.user?.nickname || '';
      config.slotIds = status.user?.slotIds || [];
      break;
    }
    if (status.status === 'expired') {
      throw new Error('二维码已过期，请重新运行命令。');
    }
    console.log(`当前状态: ${status.status}（请在手机上点确认后再按回车）`);
  }

  const info = await getSlotInfo(config.apiBase, config.credential);
  const slots = info.slots || [];
  const resolved = resolveSlotsForDevice(slots, config);
  if (!resolved.displaySlotId) {
    throw new Error(resolved.warning || '未获取到可用槽位');
  }
  config.slotId = resolved.displaySlotId;
  config.deviceId = resolved.deviceId;
  config.deviceSlotId = resolved.deviceSlotId;
  saveConfig(config);
  console.log(
    `✅ 绑定成功（账号: ${config.nickname || '微信用户'}，展示槽: ${config.slotId}${config.deviceSlotId ? `，本机槽: ${config.deviceSlotId}` : ''}）`,
  );
  if (resolved.warning) {
    console.warn(`⚠️ ${resolved.warning}`);
  }
}

function printAndCopyLink(config) {
  let directUrl;
  if (config.provider === 'server') {
    if (!config.signatureUrl) {
      throw new Error('自建服务端模式尚未获取签名短链，请先运行 `node ./bin/tokensig.mjs sync --force`。');
    }
    directUrl = config.signatureUrl;
  } else {
    const res = buildSignatureUrl({
      slotId: config.slotId,
      apiBase: config.apiBase,
      iconKey: config.iconKey,
      redirectUrl: config.redirectUrl,
    });
    directUrl = res.directUrl;
  }
  const copied = copyToClipboardBestEffort(directUrl);
  console.log(
    copied
      ? '\n📋 飞书签名链接已自动复制到剪贴板！直接粘贴到「飞书 → 头像 → 个性签名」保存（约 10 秒生效）：\n'
      : '\n📋 请复制以下链接粘贴到「飞书 → 头像 → 个性签名」保存（约 10 秒生效）：\n',
  );
  console.log(directUrl);
  console.log('');
}

async function cmdInitServer(config, flags) {
  const serverUrl = normalizeServerUrl(flags.server);
  let writeToken = String(process.env.TOKENSIG_WRITE_TOKEN || '').trim();
  if (!writeToken) {
    writeToken = await promptHiddenSecret('请粘贴站点签发的 writeToken（输入已隐藏，回车确认）: ');
  }
  if (!writeToken) {
    throw new Error('writeToken 不能为空。请先在网页端开通并复制 writeToken，或通过环境变量 TOKENSIG_WRITE_TOKEN 传入。');
  }

  config.provider = 'server';
  config.serverUrl = serverUrl;
  config.writeToken = writeToken;
  config.deviceId = ensureServerDeviceId(config);
  if (typeof flags['device-name'] === 'string' && flags['device-name'].trim()) {
    config.deviceName = flags['device-name'].trim().slice(0, 80);
  } else if (!config.deviceName) {
    config.deviceName = os.hostname() || config.deviceId;
  }

  const summary = await aggregateUsage(config, { timeZone: SERVER_DAY_TZ });
  console.log(
    `\n🚀 tokenSig 本机扫描完成 (${SERVER_DAY_TZ})：今日 ${formatTokens(summary.totals.today.total)} · 本月 ${formatTokens(summary.totals.month.total)} · 累计 ${formatTokens(summary.totals.all.total)}`,
  );

  saveConfig(config);
  await cmdSync({ force: true });

  if (!flags['no-schedule']) {
    const sched = installSchedule({
      cliScriptPath: CLI_SCRIPT_PATH,
      intervalSeconds: config.intervalSeconds || DEFAULT_SYNC_INTERVAL_SECONDS,
    });
    if (sched.manualCommand) {
      console.log(`\n⏱️ Windows 请运行以下命令开启每 5 分钟自动刷新：\n  ${sched.manualCommand}`);
    } else {
      console.log('⏱️ 已开启后台每 5 分钟自动刷新！');
    }
  }

  const freshConfig = loadConfig();
  printAndCopyLink(freshConfig);
  console.log(`💡 签名文案、图标、单位与点击跳转请前往网页在线编辑：${serverUrl}/tokensig\n`);
}

async function cmdInit(flags) {
  const config = loadConfig();
  if (!flags.garyyang) {
    const targetServer =
      typeof flags.server === 'string' && flags.server.trim()
        ? flags.server
        : config.serverUrl || DEFAULT_SERVER_URL;
    await cmdInitServer(config, { ...flags, server: targetServer });
    return;
  }
  config.provider = 'garyyang';
  const hasPresetFlags =
    typeof flags.template === 'string' ||
    typeof flags.icon === 'string' ||
    typeof flags.url === 'string';

  if (typeof flags.template === 'string' && flags.template.trim()) {
    config.template = flags.template.trim();
  }
  if (typeof flags.icon === 'string') {
    config.iconKey = flags.icon.trim();
  }
  if (typeof flags.url === 'string') {
    config.redirectUrl = flags.url.trim();
  }
  if (typeof flags.unit === 'string') {
    config.unit = normalizeUnit(flags.unit);
  }

  const summary = await aggregateUsage(config);
  console.log(
    `\n🚀 tokenSig 本机扫描完成：今日 ${formatTokens(summary.totals.today.total)} · 本月 ${formatTokens(summary.totals.month.total)} · 累计 ${formatTokens(summary.totals.all.total)}`,
  );

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    if (!config.credential || !config.slotId || flags.relogin) {
      await ensureWechatLogin(config, rl, { openQr: !flags['no-open'] });
    }

    if (!hasPresetFlags) {
      console.log('\n可选签名文案风格：');
      TEMPLATE_PRESETS.forEach((p, idx) => {
        const sample = renderSignatureText(summary, { ...config, template: p.value });
        console.log(`  [${idx + 1}] ${padRight(p.name, 12)} → ${sample}`);
      });
      const ans = (await rl.question('\n选择编号或直接输入自定义文案 [回车默认 1]: ')).trim();
      if (ans) {
        const idx = Number(ans);
        if (Number.isInteger(idx) && idx >= 1 && idx <= TEMPLATE_PRESETS.length) {
          config.template = TEMPLATE_PRESETS[idx - 1].value;
        } else {
          config.template = ans;
        }
      }
      config.redirectUrl = config.redirectUrl || DEFAULT_GUIDE_URL;
    }

    saveConfig(config);

    await cmdSync({ force: true });

    const sched = installSchedule({
      cliScriptPath: CLI_SCRIPT_PATH,
      intervalSeconds: config.intervalSeconds || DEFAULT_SYNC_INTERVAL_SECONDS,
    });
    if (sched.manualCommand) {
      console.log(`\n⏱️ Windows 请运行以下命令开启每 5 分钟自动刷新：\n  ${sched.manualCommand}`);
    } else {
      console.log(`⏱️ 已开启后台每 5 分钟自动刷新！`);
    }

    printAndCopyLink(config);
  } finally {
    rl.close();
  }
}

async function cmdSet(rest, flags) {
  const config = loadConfig();
  if (config.provider === 'server') {
    const pageUrl = config.serverUrl ? `${normalizeServerUrl(config.serverUrl)}/tokensig` : '/tokensig';
    console.log(`ℹ️ 当前为自建服务端模式，签名文案、图标、单位与跳转链接由服务端托管，请前往网页编辑：${pageUrl}`);
    return;
  }
  const tplArg = rest.join(' ').trim() || (typeof flags.template === 'string' ? flags.template.trim() : '');
  let linkChanged = false;

  if (tplArg) {
    config.template = tplArg;
  }
  if (typeof flags.unit === 'string') {
    config.unit = normalizeUnit(flags.unit);
  }
  if (typeof flags.icon === 'string') {
    config.iconKey = flags.icon.trim();
    linkChanged = true;
  }
  if (typeof flags.url === 'string') {
    config.redirectUrl = flags.url.trim();
    linkChanged = true;
  }
  saveConfig(config);

  await cmdSync({ ...flags, force: true });
  if (linkChanged && config.slotId) {
    console.log('ℹ️ 图标或跳转链接已变更，请将新生成的签名链接重新粘贴到飞书个性签名：');
    printAndCopyLink(config);
  }
}

async function cmdUnit(rest, flags) {
  const raw = rest[0];
  if (!raw) {
    const config = loadConfig();
    const cur = normalizeUnit(config.unit);
    console.log(`当前数字单位: ${cur} (${cur === 'zh' ? '万/亿' : 'K/M/B'})`);
    console.log('切换用法: node ./bin/tokensig.mjs unit zh   # 或 en');
    return;
  }
  await cmdSet([], { ...flags, unit: raw });
}

async function cmdIcon(rest, flags) {
  if (rest[0] !== undefined) {
    await cmdSet([], { ...flags, icon: rest[0] });
    return;
  }
  await cmdUi(flags);
}

async function cmdStop() {
  const res = uninstallSchedule();
  if (res.manualCommand) {
    console.log(`请在终端运行：\n  ${res.manualCommand}`);
  } else {
    console.log('✅ 已停止并移除后台每 5 分钟自动刷新任务。');
  }
}

async function cmdLink() {
  const config = loadConfig();
  if (config.provider === 'server') {
    if (!config.signatureUrl) {
      throw new Error('自建服务端模式尚未获取签名短链，请先运行 `node ./bin/tokensig.mjs init --server <URL>`。');
    }
    printAndCopyLink(config);
    return;
  }
  if (!config.slotId) {
    throw new Error('尚未绑定槽位，请先运行 `node ./bin/tokensig.mjs init` 或 `node ./bin/tokensig.mjs ui`。');
  }
  printAndCopyLink(config);
}

async function cmdDoctor() {
  const config = loadConfig();
  const state = loadState();
  const sched = getScheduleStatus();
  const summary = await aggregateUsage(config);

  console.log('\n🩺 tokenSig 状态自检\n');
  console.log(`  配置文件:     ${getConfigPath()} (${fs.existsSync(getConfigPath()) ? '已配置' : '未初始化'})`);
  console.log(`  服务源模式:   ${config.provider || 'server'}`);
  if (config.provider === 'server') {
    console.log(`  服务端地址:   ${config.serverUrl || '(未配置)'}`);
    console.log(`  上报密钥:     ${maskSecret(config.writeToken)}`);
    console.log(`  签名短链:     ${config.signatureUrl || '(待首次上报生成)'}`);
    console.log(`  本机标识:     ${config.deviceId || '(待生成)'} (${config.deviceName || os.hostname()})`);
  } else {
    console.log(`  微信凭据:     ${maskSecret(config.credential)}`);
    console.log(`  展示槽位:     ${config.slotId || '(未绑定)'}`);
    console.log(`  多设备合并:   ${config.multiDevice !== false ? `已开启 (本机ID: ${config.deviceId || '待生成'} / 本机槽: ${config.deviceSlotId || '待分配'})` : '已关闭'}`);
  }
  const unit = normalizeUnit(config.unit);
  console.log(`  当前模板:     ${config.template}`);
  console.log(`  数字单位:     ${unit === 'zh' ? 'zh (万/亿)' : 'en (K/M/B)'}`);
  console.log(`  当前图标:     ${config.iconKey || '(默认链接图标)'}`);
  console.log(`  点击跳转:     ${config.redirectUrl || '(无)'}`);
  console.log(`  后台自动刷新: ${sched.installed ? (sched.loaded ? '运行中 (每 5 分钟)' : '已安装未加载') : '未开启'}`);
  console.log(`  上次同步:     ${state.lastSyncedAt || '(无)'} ${state.lastValue ? `→ ${state.lastValue}` : ''}`);

  console.log('\n  已检测本机 AI 工具:');
  for (const tool of Object.values(summary.byTool)) {
    const status = tool.files > 0 ? `✅ ${tool.files} 文件 / 累计 ${formatTokens(tool.all.total, unit)}` : '⚪ 无本地记录';
    console.log(`    - ${padRight(tool.label, 12)} ${status}`);
  }

  if (config.provider !== 'server' && config.credential && config.multiDevice !== false) {
    try {
      const info = await getSlotInfo(config.apiBase, config.credential);
      const merged = mergeMultiDeviceSummary(summary, info.slots || [], {
        displaySlotId: config.slotId,
        selfDeviceId: config.deviceId,
      });
      console.log(`\n  多设备汇总（共 ${merged.multiDeviceCount} 台设备，总累计 ${formatTokens(merged.totals.all.total, unit)}）:`);
      for (const dev of merged.devices) {
        const tag = dev.isSelf ? '本机' : '远端';
        console.log(
          `    - ${padRight(dev.id, 18)} [${tag}] 今日 ${formatTokens(dev.today, unit)} · 本月 ${formatTokens(dev.month, unit)} · 累计 ${formatTokens(dev.all, unit)}`,
        );
      }
    } catch (err) {
      console.log(`\n  远端多设备查询失败: ${err.message}`);
    }
  }
  console.log('');
}

async function main() {
  const { command, rest, flags } = parseArgs(process.argv.slice(2));
  if (flags.help || command === 'help') {
    printHelp();
    return;
  }

  switch (command) {
    case 'ui':
    case 'web':
      await cmdUi(flags);
      break;
    case 'init':
      await cmdInit(flags);
      break;
    case 'set':
      await cmdSet(rest, flags);
      break;
    case 'unit':
      await cmdUnit(rest, flags);
      break;
    case 'icon':
      await cmdIcon(rest, flags);
      break;
    case 'stats':
      await cmdStats(flags);
      break;
    case 'sync':
      await cmdSync(flags);
      break;
    case 'stop':
      await cmdStop();
      break;
    case 'link':
      await cmdLink();
      break;
    case 'doctor':
      await cmdDoctor();
      break;
    default:
      console.error(`未知命令: ${command}\n`);
      printHelp();
      process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`❌ ${err.message}`);
  process.exitCode = 1;
});
