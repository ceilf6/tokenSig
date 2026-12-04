#!/usr/bin/env node
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { aggregateUsage } from '../src/aggregator.mjs';
import { ALL_COLLECTORS } from '../src/collectors/index.mjs';
import { loadConfig, loadState, maskSecret, saveConfig, saveState } from '../src/config.mjs';
import {
  DEFAULT_GUIDE_URL,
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
  ui                        启动浏览器可视化签名操作框（默认命令）
  init [--template T]       一键绑定微信槽位、同步数据、开启每 5 分钟后台刷新并复制签名链接
       [--icon K] [--url U] [--unit en|zh]
  set "<文案>" [--icon K]   修改签名文案/图标/单位/跳转链接并立即生效
       [--unit en|zh]
  unit <en|zh>              切换数字单位（en: K/M/B，zh: 万/亿）并立即同步
  icon [<iconKey>]          不带参数时打开可视化操作框挑动图；带参数时直接更换图标
  stats [--json] [--unit U] 查看本机各 AI 工具的 Token 消耗明细
  sync [--dry-run] [--force]立即执行一次统计与同步（后台定时任务自动调用）
  stop                      停止并移除每 5 分钟后台自动刷新
  link                      打印当前可直接粘贴到飞书签名的链接
  doctor                    自检配置、本机日志、远端槽位与后台任务状态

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

async function cmdSync(flags) {
  const config = loadConfig();
  const state = loadState();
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
  const res = buildSignatureUrl({
    slotId: config.slotId,
    apiBase: config.apiBase,
    iconKey: config.iconKey,
    redirectUrl: config.redirectUrl,
  });
  const copied = copyToClipboardBestEffort(res.directUrl);
  console.log(
    copied
      ? '\n📋 飞书签名链接已自动复制到剪贴板！直接粘贴到「飞书 → 头像 → 个性签名」保存（约 10 秒生效）：\n'
      : '\n📋 请复制以下链接粘贴到「飞书 → 头像 → 个性签名」保存（约 10 秒生效）：\n',
  );
  console.log(res.directUrl);
  console.log('');
}

async function cmdInit(flags) {
  const config = loadConfig();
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
  console.log(`  微信凭据:     ${maskSecret(config.credential)}`);
  console.log(`  展示槽位:     ${config.slotId || '(未绑定)'}`);
  console.log(`  多设备合并:   ${config.multiDevice !== false ? `已开启 (本机ID: ${config.deviceId || '待生成'} / 本机槽: ${config.deviceSlotId || '待分配'})` : '已关闭'}`);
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

  if (config.credential && config.multiDevice !== false) {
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
