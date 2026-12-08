import crypto from 'node:crypto';
import os from 'node:os';
import { SLOT_MAX_CHARS } from './constants.mjs';

export const DEVICE_SLOT_PREFIX = 'ts1:';

export function generateDeviceId(hostname = os.hostname()) {
  const cleanHost = String(hostname || 'device')
    .replace(/\.local$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 14) || 'device';
  const suffix = crypto.randomBytes(2).toString('hex');
  return `${cleanHost}-${suffix}`;
}

export function encodeDevicePayload({ deviceId, summary, now = new Date() }) {
  const todayKey = summary.todayKey;
  const monthKey = todayKey.slice(0, 7);
  const payload = {
    id: deviceId,
    d: todayKey,
    m: monthKey,
    t: Math.round(summary.totals.today.total || 0),
    w: Math.round(summary.totals.week.total || 0),
    mo: Math.round(summary.totals.month.total || 0),
    a: Math.round(summary.totals.all.total || 0),
    u: Math.floor(now.getTime() / 1000),
  };
  const encoded = `${DEVICE_SLOT_PREFIX}${JSON.stringify(payload)}`;
  if ([...encoded].length > SLOT_MAX_CHARS) {
    throw new Error(`设备槽位数据超出 ${SLOT_MAX_CHARS} 字符限制`);
  }
  return encoded;
}

export function parseDevicePayload(raw) {
  if (typeof raw !== 'string' || !raw.startsWith(DEVICE_SLOT_PREFIX)) {
    return null;
  }
  try {
    const obj = JSON.parse(raw.slice(DEVICE_SLOT_PREFIX.length));
    if (!obj || typeof obj.id !== 'string' || !obj.id) return null;
    if (typeof obj.a !== 'number' || !Number.isFinite(obj.a)) return null;
    return {
      id: obj.id,
      d: typeof obj.d === 'string' ? obj.d : '',
      m: typeof obj.m === 'string' ? obj.m : '',
      t: Math.max(0, Number(obj.t) || 0),
      w: Math.max(0, Number(obj.w) || 0),
      mo: Math.max(0, Number(obj.mo) || 0),
      a: Math.max(0, Number(obj.a) || 0),
      u: Number(obj.u) || 0,
    };
  } catch {
    return null;
  }
}

/**
 * Resolves the shared display slot (defaults to slots[0]) and this machine's dedicated device slot
 * from the 5 WeChat slots without clobbering other devices or unrelated user slots.
 */
export function resolveSlotsForDevice(slots, config) {
  const list = Array.isArray(slots) ? slots : [];
  if (list.length === 0) {
    return { displaySlotId: '', deviceSlotId: '', warning: '账号下没有可用槽位' };
  }

  let displaySlotId = config.slotId || '';
  if (!displaySlotId || !list.some((s) => s.id === displaySlotId)) {
    // Always default to slots[0] so multiple devices on the same WeChat account share one display slot.
    displaySlotId = list[0].id;
  }

  const deviceId = config.deviceId || generateDeviceId();
  const candidates = list.filter((s) => s.id !== displaySlotId);

  // 1. Reuse the slot already tagged with this deviceId.
  const owned = candidates.find((s) => {
    const parsed = parseDevicePayload(s.value);
    return parsed && parsed.id === deviceId;
  });
  if (owned) {
    return { displaySlotId, deviceSlotId: owned.id, deviceId, warning: null };
  }

  // 2. Reuse configured deviceSlotId if it is still empty or owned by us.
  if (config.deviceSlotId) {
    const prev = candidates.find((s) => s.id === config.deviceSlotId);
    if (prev && (!prev.value || parseDevicePayload(prev.value)?.id === deviceId)) {
      return { displaySlotId, deviceSlotId: prev.id, deviceId, warning: null };
    }
  }

  // 3. Claim the first empty slot among slots[1..4].
  const empty = candidates.find((s) => !s.value);
  if (empty) {
    return { displaySlotId, deviceSlotId: empty.id, deviceId, warning: null };
  }

  return {
    displaySlotId,
    deviceSlotId: '',
    deviceId,
    warning: '其余 4 个槽位均已被其他设备或自定义内容占用，当前仅以单设备模式运行',
  };
}

function diffDays(dateKeyA, dateKeyB) {
  if (!dateKeyA || !dateKeyB) return Infinity;
  const a = Date.parse(`${dateKeyA}T00:00:00Z`);
  const b = Date.parse(`${dateKeyB}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return Infinity;
  return Math.round((a - b) / 86_400_000);
}

/**
 * Merges local token stats with other devices' ts1: payloads stored in slots[1..4].
 * Handles day/month rollover cleanly so stale offline devices do not inflate today/month totals.
 */
export function mergeMultiDeviceSummary(localSummary, slots, { displaySlotId, selfDeviceId }) {
  const todayKey = localSummary.todayKey;
  const monthKey = todayKey.slice(0, 7);

  const totals = {
    today: { ...localSummary.totals.today },
    week: { ...localSummary.totals.week },
    month: { ...localSummary.totals.month },
    all: { ...localSummary.totals.all },
  };

  const devices = [
    {
      id: selfDeviceId || 'local',
      isSelf: true,
      date: todayKey,
      today: localSummary.totals.today.total,
      week: localSummary.totals.week.total,
      month: localSummary.totals.month.total,
      all: localSummary.totals.all.total,
    },
  ];

  const seenDeviceIds = new Set(selfDeviceId ? [selfDeviceId] : []);

  for (const slot of slots || []) {
    if (slot.id === displaySlotId) continue;
    const parsed = parseDevicePayload(slot.value);
    if (!parsed) continue;
    if (seenDeviceIds.has(parsed.id)) continue;
    seenDeviceIds.add(parsed.id);

    const dayGap = diffDays(todayKey, parsed.d);
    const addToday = parsed.d === todayKey ? parsed.t : 0;
    const addWeek = dayGap >= 0 && dayGap < 7 ? parsed.w : 0;
    const addMonth = parsed.m === monthKey ? parsed.mo : 0;
    const addAll = parsed.a;

    totals.today.total += addToday;
    totals.week.total += addWeek;
    totals.month.total += addMonth;
    totals.all.total += addAll;

    devices.push({
      id: parsed.id,
      slotId: slot.id,
      isSelf: false,
      date: parsed.d,
      today: addToday,
      week: addWeek,
      month: addMonth,
      all: addAll,
      updatedAt: parsed.u ? new Date(parsed.u * 1000).toISOString() : null,
    });
  }

  return {
    ...localSummary,
    totals,
    devices,
    multiDeviceCount: devices.length,
  };
}

/**
 * Syncs both the shared display slot and this device's state slot, gracefully handling
 * the 1-request/minute rate limit by alternating priority across 5-minute ticks instead of blocking.
 */
export async function syncWithMultiDeviceSlots({
  config,
  state,
  localSummary,
  slots,
  renderText,
  updateSlotFn,
  force = false,
  now = new Date(),
}) {
  const resolved = resolveSlotsForDevice(slots, config);
  const { displaySlotId, deviceSlotId, deviceId, warning } = resolved;

  const mergedSummary = mergeMultiDeviceSummary(localSummary, slots, {
    displaySlotId,
    selfDeviceId: deviceId,
  });
  const displayText = renderText(mergedSummary, config);
  const devicePayload = deviceSlotId
    ? encodeDevicePayload({ deviceId, summary: localSummary, now })
    : '';

  const remoteDisplay = (slots.find((s) => s.id === displaySlotId)?.value || '');
  const remoteDevice = deviceSlotId
    ? (slots.find((s) => s.id === deviceSlotId)?.value || '')
    : '';
  const remoteParsed = parseDevicePayload(remoteDevice);
  const localParsed = parseDevicePayload(devicePayload);
  const deviceDataSame =
    Boolean(remoteParsed && localParsed) &&
    remoteParsed.id === localParsed.id &&
    remoteParsed.d === localParsed.d &&
    remoteParsed.m === localParsed.m &&
    remoteParsed.t === localParsed.t &&
    remoteParsed.w === localParsed.w &&
    remoteParsed.mo === localParsed.mo &&
    remoteParsed.a === localParsed.a;

  const needDisplay = force || remoteDisplay !== displayText;
  const needDevice = Boolean(deviceSlotId) && (force || !deviceDataSame);

  const actions = [];
  if (needDisplay && needDevice) {
    // Alternate write-first target when a previous tick updated display first, preventing device-slot starvation under 1/min rate limits.
    if (!force && state.lastWriteTarget === 'display' && state.deviceSlotDirty) {
      actions.push(
        { kind: 'device', slotId: deviceSlotId, value: devicePayload },
        { kind: 'display', slotId: displaySlotId, value: displayText },
      );
    } else {
      actions.push(
        { kind: 'display', slotId: displaySlotId, value: displayText },
        { kind: 'device', slotId: deviceSlotId, value: devicePayload },
      );
    }
  } else if (needDisplay) {
    actions.push({ kind: 'display', slotId: displaySlotId, value: displayText });
  } else if (needDevice) {
    actions.push({ kind: 'device', slotId: deviceSlotId, value: devicePayload });
  }

  const written = [];
  let rateLimitedOnSecond = false;
  let lastWriteTarget = state.lastWriteTarget || '';

  for (let i = 0; i < actions.length; i++) {
    const act = actions[i];
    try {
      await updateSlotFn(act.slotId, act.value);
      written.push(act.kind);
      lastWriteTarget = act.kind;
    } catch (err) {
      if (err.status === 429 && i > 0) {
        rateLimitedOnSecond = true;
        break;
      }
      throw err;
    }
  }

  const deviceSlotDirty = needDevice && !written.includes('device');
  const displaySlotDirty = needDisplay && !written.includes('display');

  return {
    resolved,
    warning,
    mergedSummary,
    displayText,
    devicePayload,
    written,
    rateLimitedOnSecond,
    nextStatePatch: {
      lastValue: written.includes('display') ? displayText : (state.lastValue || remoteDisplay),
      lastWriteTarget,
      deviceSlotDirty,
      displaySlotDirty,
      lastSyncedAt: written.length > 0 ? now.toISOString() : state.lastSyncedAt,
      lastError: null,
    },
  };
}
