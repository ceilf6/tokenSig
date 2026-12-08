import fs from 'node:fs';
import {
  DEFAULT_GUIDE_URL,
  DEFAULT_ICON_KEY,
  DEFAULT_SERVER_URL,
  DEFAULT_SLOT_API_BASE,
  DEFAULT_SYNC_INTERVAL_SECONDS,
  DEFAULT_TEMPLATE,
  getConfigDir,
  getConfigPath,
  getStatePath,
} from './constants.mjs';

export function defaultConfig() {
  return {
    provider: 'server',
    apiBase: DEFAULT_SLOT_API_BASE,
    serverUrl: DEFAULT_SERVER_URL,
    writeToken: '',
    publicId: '',
    signatureUrl: '',
    deviceName: '',
    credential: '',
    slotId: '',
    slotIds: [],
    multiDevice: true,
    deviceId: '',
    deviceSlotId: '',
    nickname: '',
    webhookUrl: '',
    webhookHeaders: {},
    template: DEFAULT_TEMPLATE,
    unit: 'en',
    prefix: '',
    suffix: '',
    iconKey: DEFAULT_ICON_KEY,
    redirectUrl: DEFAULT_GUIDE_URL,
    intervalSeconds: DEFAULT_SYNC_INTERVAL_SECONDS,
    tools: {
      claude: true,
      codex: true,
      antigravity: true,
      gemini: true,
      opencode: true,
      cline: true,
    },
    extraPaths: {},
  };
}

export function ensureConfigDir() {
  const dir = getConfigDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

export function loadConfig() {
  const configPath = getConfigPath();
  const base = defaultConfig();
  if (!fs.existsSync(configPath)) {
    return base;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const inferredProvider =
      raw.provider ||
      (raw.writeToken || raw.serverUrl
        ? 'server'
        : raw.slotId || raw.credential
          ? 'garyyang'
          : base.provider);
    return {
      ...base,
      ...raw,
      provider: inferredProvider,
      serverUrl:
        inferredProvider === 'server'
          ? raw.serverUrl || base.serverUrl
          : raw.serverUrl || '',
      tools: { ...base.tools, ...(raw.tools || {}) },
      extraPaths: { ...base.extraPaths, ...(raw.extraPaths || {}) },
      webhookHeaders: { ...base.webhookHeaders, ...(raw.webhookHeaders || {}) },
    };
  } catch (err) {
    throw new Error(`配置文件解析失败 (${configPath}): ${err.message}`);
  }
}

export function saveConfig(config) {
  ensureConfigDir();
  const configPath = getConfigPath();
  const tmpPath = `${configPath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmpPath, configPath);
  try {
    fs.chmodSync(configPath, 0o600);
  } catch {
    // Ignore on non-POSIX filesystems.
  }
  return configPath;
}

export function loadState() {
  const statePath = getStatePath();
  if (!fs.existsSync(statePath)) {
    return {
      lastValue: '',
      lastStatsKey: '',
      lastWriteTarget: '',
      deviceSlotDirty: false,
      displaySlotDirty: false,
      lastSyncedAt: null,
      lastError: null,
    };
  }
  try {
    return JSON.parse(fs.readFileSync(statePath, 'utf8'));
  } catch {
    return {
      lastValue: '',
      lastStatsKey: '',
      lastWriteTarget: '',
      deviceSlotDirty: false,
      displaySlotDirty: false,
      lastSyncedAt: null,
      lastError: null,
    };
  }
}

export function saveState(state) {
  ensureConfigDir();
  const statePath = getStatePath();
  const tmpPath = `${statePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmpPath, statePath);
}

export function maskSecret(secret) {
  if (!secret) return '(未绑定)';
  if (secret.length <= 8) return '****';
  return `${secret.slice(0, 4)}...${secret.slice(-4)}`;
}
