import crypto from 'node:crypto';
import os from 'node:os';

export const SERVER_DAY_TZ = 'Asia/Shanghai';
export const DEVICE_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;

export function normalizeServerUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('缺少服务端地址（例如 https://www.wangjinghong.com）');
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`无效的服务端地址: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`服务端地址仅支持 http:// 或 https://: ${rawUrl}`);
  }
  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
}

export function ensureServerDeviceId(config) {
  if (typeof config?.deviceId === 'string' && DEVICE_ID_RE.test(config.deviceId)) {
    return config.deviceId;
  }
  const hostSlug = (os.hostname() || 'device')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'device';
  const suffix = crypto
    .createHash('sha256')
    .update(`${os.hostname()}|${os.homedir()}|${os.platform()}|${os.arch()}`)
    .digest('hex')
    .slice(0, 8);
  return `${hostSlug}-${suffix}`;
}

export function buildServerReportPayload(summary, config = {}) {
  const deviceId = ensureServerDeviceId(config);
  const deviceName = String(config.deviceName || os.hostname() || deviceId).trim().slice(0, 80);
  const todayDate = summary.todayKey;
  const monthKey = todayDate.slice(0, 7);

  const recentDays = {};
  const sourceRecent = summary.recentDays || {};
  const sortedDates = Object.keys(sourceRecent).sort().slice(-7);
  for (const key of sortedDates) {
    const val = Math.max(0, Math.round(Number(sourceRecent[key]) || 0));
    if (val > 0) {
      recentDays[key] = val;
    }
  }

  const byTool = {};
  const toolEntries = Object.entries(summary.byTool || {})
    .map(([label, bucket]) => [
      String(label).trim().slice(0, 40),
      Math.max(0, Math.round(Number(bucket?.all?.total) || 0)),
    ])
    .filter(([label, val]) => label && val > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20);
  for (const [label, val] of toolEntries) {
    byTool[label] = val;
  }

  const parsedTs = Date.parse(summary.generatedAt);
  const collectedAtMs = Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : Date.now();

  return {
    deviceId,
    deviceName,
    dayTz: SERVER_DAY_TZ,
    todayDate,
    recentDays,
    monthKey,
    monthTokens: Math.max(0, Math.round(Number(summary.totals?.month?.total) || 0)),
    allTokens: Math.max(0, Math.round(Number(summary.totals?.all?.total) || 0)),
    byTool,
    collectedAtMs,
  };
}

export function buildServerStatsKey(payload) {
  return JSON.stringify({
    deviceId: payload.deviceId,
    todayDate: payload.todayDate,
    recentDays: payload.recentDays,
    monthKey: payload.monthKey,
    monthTokens: payload.monthTokens,
    allTokens: payload.allTokens,
    byTool: payload.byTool,
  });
}

export async function reportToServer(serverUrl, writeToken, payload, { fetchImpl = fetch } = {}) {
  const base = normalizeServerUrl(serverUrl);
  const token = String(writeToken || '').trim();
  if (!token) {
    throw new Error('缺少上报密钥（writeToken），请运行 `node ./bin/tokensig.mjs init --server <URL>` 重新配置。');
  }

  const endpoint = `${base}/api/tokensig/report/`;
  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  let data = null;
  const rawText = await res.text();
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = { raw: rawText };
  }

  if (!res.ok) {
    const detail = data?.message || data?.detail || data?.error || rawText || res.statusText;
    const err = new Error(`上报失败 (HTTP ${res.status}): ${detail}`);
    err.status = res.status;
    err.code = data?.error || '';
    if (res.status === 429) {
      const headerRetry = Number(res.headers.get('retry-after'));
      err.retryAfter = Number.isFinite(headerRetry) && headerRetry > 0
        ? headerRetry
        : Number(data?.retryAfter) || 60;
    }
    throw err;
  }

  return data;
}
