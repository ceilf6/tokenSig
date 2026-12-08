import os from 'node:os';
import path from 'node:path';

export const APP_NAME = 'tokensig';
export const LAUNCHD_LABEL = 'com.tokensig.sync';

export const DEFAULT_REPO_URL = 'https://github.com/ceilf6/tokenSig.git';
export const DEFAULT_SERVER_URL = 'https://www.wangjinghong.com';
export const DEFAULT_SLOT_API_BASE = 'https://l.garyyang.work';
export const DEFAULT_GUIDE_URL =
  process.env.TOKENSIG_GUIDE_URL || 'https://www.wangjinghong.com/tokensig';
export const DEFAULT_ICON_KEY = 'img_v3_02e1_cf42a888-b257-4f5a-9ad7-22317623e75g';
export const DEFAULT_SYNC_INTERVAL_SECONDS = 300;
export const DEFAULT_UI_PORT = 19820;
export const SLOT_MAX_CHARS = 200;

export const DEFAULT_TEMPLATE = '总计 tokens: {all} · 今日 {today}';

export const TEMPLATE_PRESETS = [
  { id: 'total_today', name: '总计 + 今日', value: '总计 tokens: {all} · 今日 {today}' },
  { id: 'minimal', name: '极简总计', value: '总计 tokens: {all}' },
  { id: 'flash', name: '今日 + 累计', value: '⚡ 今日 {today} · 累计 {all}' },
  { id: 'burn', name: '烧 Token 风', value: '🔥 今日已烧 {today} · 本月 {month}' },
  { id: 'tools', name: '多工具晒单', value: '🤖 {tools} · 今日 {today}' },
  { id: 'timed', name: '带更新时间', value: '⚡ 今日 {today} · 累计 {all} ({updated})' },
];

export function getConfigDir() {
  if (process.env.TOKENSIG_CONFIG_DIR) {
    return path.resolve(process.env.TOKENSIG_CONFIG_DIR);
  }
  const xdg = process.env.XDG_CONFIG_HOME;
  if (xdg) {
    return path.join(xdg, APP_NAME);
  }
  return path.join(os.homedir(), '.config', APP_NAME);
}

export function getConfigPath() {
  return path.join(getConfigDir(), 'config.json');
}

export function getCachePath() {
  return path.join(getConfigDir(), 'cache.json');
}

export function getStatePath() {
  return path.join(getConfigDir(), 'state.json');
}

export function getLogDir() {
  return path.join(getConfigDir(), 'logs');
}
