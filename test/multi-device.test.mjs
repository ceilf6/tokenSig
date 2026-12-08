import assert from 'node:assert/strict';
import test from 'node:test';
import { renderSignatureText } from '../src/format.mjs';
import {
  encodeDevicePayload,
  mergeMultiDeviceSummary,
  parseDevicePayload,
  resolveSlotsForDevice,
  syncWithMultiDeviceSlots,
} from '../src/multi-device.mjs';

function makeSummary(todayKey, { today = 0, week = 0, month = 0, all = 0 }) {
  return {
    todayKey,
    totals: {
      today: { input: 0, cache: 0, output: 0, total: today },
      week: { input: 0, cache: 0, output: 0, total: week },
      month: { input: 0, cache: 0, output: 0, total: month },
      all: { input: 0, cache: 0, output: 0, total: all },
    },
    byTool: {},
  };
}

test('encodeDevicePayload and parseDevicePayload round-trip cleanly under 200 chars', () => {
  const summary = makeSummary('2026-12-04', {
    today: 12_000_000,
    week: 50_000_000,
    month: 175_000_000,
    all: 250_000_000,
  });
  const encoded = encodeDevicePayload({
    deviceId: 'work-mbp-a1b2',
    summary,
    now: new Date('2026-12-04T06:00:00Z'),
  });

  assert.ok(encoded.startsWith('ts1:'));
  assert.ok([...encoded].length < 200);

  const parsed = parseDevicePayload(encoded);
  assert.equal(parsed.id, 'work-mbp-a1b2');
  assert.equal(parsed.d, '2026-12-04');
  assert.equal(parsed.m, '2026-12');
  assert.equal(parsed.a, 250_000_000);
  assert.equal(parseDevicePayload('tokens: 175M'), null);
});

test('resolveSlotsForDevice shares slots[0] across devices and skips occupied slots', () => {
  const workPayload = encodeDevicePayload({
    deviceId: 'work-mac-1111',
    summary: makeSummary('2026-12-04', { all: 100_000_000 }),
  });
  const slots = [
    { id: 'slot_0', value: 'tokens: 100M' },
    { id: 'slot_1', value: workPayload },
    { id: 'slot_2', value: 'my custom non-tokensig slot' },
    { id: 'slot_3', value: '' },
    { id: 'slot_4', value: '' },
  ];

  // Second machine logging in fresh must attach to slot_0 (display) and claim slot_3 (first empty),
  // leaving slot_1 (work mac) and slot_2 (user custom) untouched.
  const homeRes = resolveSlotsForDevice(slots, { deviceId: 'home-mac-2222' });
  assert.equal(homeRes.displaySlotId, 'slot_0');
  assert.equal(homeRes.deviceSlotId, 'slot_3');
  assert.equal(homeRes.warning, null);

  // First machine re-resolves its own existing slot_1.
  const workRes = resolveSlotsForDevice(slots, { deviceId: 'work-mac-1111', slotId: 'slot_0' });
  assert.equal(workRes.displaySlotId, 'slot_0');
  assert.equal(workRes.deviceSlotId, 'slot_1');
});

test('mergeMultiDeviceSummary sums multiple devices with accurate day/month rollover', () => {
  const local = makeSummary('2026-12-04', {
    today: 10_000_000,
    week: 20_000_000,
    month: 30_000_000,
    all: 40_000_000,
  });

  const yesterdayDevice = encodeDevicePayload({
    deviceId: 'home-mac-2222',
    summary: makeSummary('2026-12-03', {
      today: 5_000_000, // yesterday -> must NOT be added to Dec 4 today!
      week: 15_000_000, // within 7 days -> added
      month: 25_000_000, // same month 2026-12 -> added
      all: 60_000_000, // always added
    }),
  });

  const lastMonthDevice = encodeDevicePayload({
    deviceId: 'old-linux-3333',
    summary: makeSummary('2026-11-15', {
      today: 3_000_000,
      week: 8_000_000,
      month: 12_000_000, // Nov -> must NOT be added to Dec month!
      all: 50_000_000, // always added
    }),
  });

  const slots = [
    { id: 'slot_0', value: 'tokens: 100M' },
    { id: 'slot_1', value: encodeDevicePayload({ deviceId: 'work-mac-1111', summary: local }) },
    { id: 'slot_2', value: yesterdayDevice },
    { id: 'slot_3', value: lastMonthDevice },
    { id: 'slot_4', value: 'unrelated text' },
  ];

  const merged = mergeMultiDeviceSummary(local, slots, {
    displaySlotId: 'slot_0',
    selfDeviceId: 'work-mac-1111',
  });

  assert.equal(merged.multiDeviceCount, 3);
  assert.equal(merged.totals.today.total, 10_000_000);
  assert.equal(merged.totals.week.total, 35_000_000);
  assert.equal(merged.totals.month.total, 55_000_000);
  assert.equal(merged.totals.all.total, 150_000_000);
});

test('syncWithMultiDeviceSlots handles 429 on second write and alternates on next tick', async () => {
  const local = makeSummary('2026-12-04', { today: 10_000_000, month: 50_000_000, all: 100_000_000 });
  const homePayload = encodeDevicePayload({
    deviceId: 'home-mac-2222',
    summary: makeSummary('2026-12-04', { today: 5_000_000, month: 20_000_000, all: 25_000_000 }),
  });

  const slots = [
    { id: 'slot_0', value: 'tokens: 90M' },
    { id: 'slot_1', value: '' },
    { id: 'slot_2', value: homePayload },
  ];

  // Simulate per-account 1-min rate limit: 1st write succeeds, 2nd throws 429.
  const calls1 = [];
  const res1 = await syncWithMultiDeviceSlots({
    config: { slotId: 'slot_0', deviceId: 'work-mac-1111', template: 'tokens: {all}' },
    state: {},
    localSummary: local,
    slots,
    renderText: renderSignatureText,
    updateSlotFn: async (slotId, val) => {
      calls1.push({ slotId, val });
      if (calls1.length === 2) {
        const e = new Error('HTTP 429: rate_limited');
        e.status = 429;
        throw e;
      }
      const target = slots.find((s) => s.id === slotId);
      if (target) target.value = val;
    },
  });

  assert.equal(res1.displayText, 'tokens: 125M');
  assert.deepEqual(res1.written, ['display']);
  assert.equal(res1.rateLimitedOnSecond, true);
  assert.equal(res1.nextStatePatch.deviceSlotDirty, true);
  assert.equal(slots[0].value, 'tokens: 125M');

  // Next tick (5 min later): even if local stats grew again, device slot is prioritized first!
  const local2 = makeSummary('2026-12-04', { today: 15_000_000, month: 55_000_000, all: 105_000_000 });
  const calls2 = [];
  const res2 = await syncWithMultiDeviceSlots({
    config: { slotId: 'slot_0', deviceSlotId: 'slot_1', deviceId: 'work-mac-1111', template: 'tokens: {all}' },
    state: res1.nextStatePatch,
    localSummary: local2,
    slots,
    renderText: renderSignatureText,
    updateSlotFn: async (slotId, val) => {
      calls2.push({ slotId, val });
      const target = slots.find((s) => s.id === slotId);
      if (target) target.value = val;
    },
  });

  assert.deepEqual(res2.written, ['device', 'display']);
  assert.equal(calls2[0].slotId, 'slot_1');
  assert.equal(calls2[1].slotId, 'slot_0');
  assert.equal(slots[0].value, 'tokens: 130M');
  assert.ok(slots[1].value.startsWith('ts1:'));
  assert.equal(res2.nextStatePatch.deviceSlotDirty, false);

  // Third tick later with identical token counts must NOT rewrite device slot just because timestamp changed.
  const calls3 = [];
  const res3 = await syncWithMultiDeviceSlots({
    config: { slotId: 'slot_0', deviceSlotId: 'slot_1', deviceId: 'work-mac-1111', template: 'tokens: {all}' },
    state: res2.nextStatePatch,
    localSummary: local2,
    slots,
    renderText: renderSignatureText,
    now: new Date(Date.now() + 600_000),
    updateSlotFn: async (slotId, val) => {
      calls3.push({ slotId, val });
    },
  });
  assert.deepEqual(res3.written, []);
  assert.equal(calls3.length, 0);
});
