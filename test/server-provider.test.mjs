import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { aggregateUsage } from '../src/aggregator.mjs';
import { codexCollector } from '../src/collectors/codex.mjs';
import { defaultConfig, loadConfig, saveConfig } from '../src/config.mjs';
import {
  buildServerReportPayload,
  DEVICE_ID_RE,
  reportToServer,
} from '../src/server-client.mjs';
import { startStudioServer } from '../src/ui-server.mjs';

test('switching from local timezone cache to server (Asia/Shanghai) re-buckets unmodified logs into Shanghai date', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tokensig-tz-'));
  try {
    const logDir = path.join(tmpDir, 'codex');
    fs.mkdirSync(logDir, { recursive: true });
    // 2026-11-30T16:30:00Z = 2026-12-01 00:30 Asia/Shanghai, 2026-11-30 08:30 America/Los_Angeles
    const logFile = path.join(logDir, 'session.jsonl');
    fs.writeFileSync(
      logFile,
      JSON.stringify({
        type: 'event_msg',
        timestamp: '2026-11-30T16:30:00.000Z',
        payload: {
          type: 'token_count',
          info: {
            total_token_usage: {
              input_tokens: 1000,
              cached_input_tokens: 200,
              output_tokens: 500,
            },
          },
        },
      }) + '\n',
    );

    const cachePath = path.join(tmpDir, 'cache.json');
    const now = new Date('2026-12-01T01:00:00.000Z');
    const baseCfg = {
      extraPaths: { codex: [logDir] },
      tools: { claude: false, codex: true, antigravity: false, gemini: false, opencode: false, cline: false },
    };

    const isolatedCollector = {
      ...codexCollector,
      discoverFiles: () => [logFile],
    };

    // 1. Simulate previous run on Los Angeles timezone (populates cache under America/Los_Angeles)
    const laSummary = await aggregateUsage(
      { ...baseCfg, provider: 'garyyang' },
      { now, timeZone: 'America/Los_Angeles', cachePath, collectors: [isolatedCollector] },
    );
    assert.equal(laSummary.filesParsed, 1);
    assert.equal(laSummary.byDate['2026-11-30']?.total, 1500);
    assert.equal(laSummary.byDate['2026-12-01'], undefined);

    // 2. Switch to provider: 'server' WITHOUT modifying the log file -> must miss LA cache and bucket to 2026-12-01 (Shanghai)
    const shSummary = await aggregateUsage(
      { ...baseCfg, provider: 'server' },
      { now, cachePath, collectors: [isolatedCollector] },
    );
    assert.equal(shSummary.timeZone, 'Asia/Shanghai');
    assert.equal(shSummary.filesParsed, 1);
    assert.equal(shSummary.todayKey, '2026-12-01');
    assert.equal(shSummary.totals.today.total, 1500);
    assert.equal(shSummary.totals.month.total, 1500);
    assert.equal(shSummary.recentDays['2026-12-01'], 1500);

    // 3. Second run in server mode hits cache cleanly
    const shSummary2 = await aggregateUsage(
      { ...baseCfg, provider: 'server' },
      { now, cachePath, collectors: [isolatedCollector] },
    );
    assert.equal(shSummary2.filesParsed, 0);
    assert.equal(shSummary2.totals.today.total, 1500);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('defaultConfig uses wangjinghong.com server provider while loadConfig preserves un-migrated legacy slot configs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tokensig-cfg-'));
  const prevConfigDir = process.env.TOKENSIG_CONFIG_DIR;
  process.env.TOKENSIG_CONFIG_DIR = tmpDir;
  try {
    const fresh = defaultConfig();
    assert.equal(fresh.provider, 'server');
    assert.equal(fresh.serverUrl, 'https://www.wangjinghong.com');

    fs.writeFileSync(
      path.join(tmpDir, 'config.json'),
      JSON.stringify({ slotId: 'slot_legacy_1', credential: 'cred_legacy_1' }),
    );
    const legacy = loadConfig();
    assert.equal(legacy.provider, 'garyyang');
  } finally {
    if (prevConfigDir === undefined) {
      delete process.env.TOKENSIG_CONFIG_DIR;
    } else {
      process.env.TOKENSIG_CONFIG_DIR = prevConfigDir;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('buildServerReportPayload matches contract and preserves scan-start generatedAt for interleaved scans', () => {
  const scanA = {
    generatedAt: '2026-12-08T01:00:00.000Z',
    todayKey: '2026-12-08',
    recentDays: { '2026-12-08': 100 },
    totals: { today: { total: 100 }, week: { total: 100 }, month: { total: 100 }, all: { total: 100 } },
    byTool: { 'Claude Code': { all: { total: 100 } } },
  };
  const scanB = {
    generatedAt: '2026-12-08T01:00:10.000Z',
    todayKey: '2026-12-08',
    recentDays: { '2026-12-08': 120 },
    totals: { today: { total: 120 }, week: { total: 120 }, month: { total: 120 }, all: { total: 120 } },
    byTool: { 'Claude Code': { all: { total: 120 } } },
  };

  // Even if scanB is built and sent first, scanA retains its earlier scan-start collectedAtMs
  const payloadB = buildServerReportPayload(scanB, { deviceId: 'mac-office-01', deviceName: 'Office Mac' });
  const payloadA = buildServerReportPayload(scanA, { deviceId: 'mac-office-01', deviceName: 'Office Mac' });

  assert.ok(DEVICE_ID_RE.test(payloadA.deviceId));
  assert.equal(payloadA.dayTz, 'Asia/Shanghai');
  assert.equal(payloadA.monthKey, '2026-12');
  assert.equal(payloadA.collectedAtMs, Date.parse(scanA.generatedAt));
  assert.equal(payloadB.collectedAtMs, Date.parse(scanB.generatedAt));
  assert.ok(payloadA.collectedAtMs < payloadB.collectedAtMs);
});

test('reportToServer parses 429 Retry-After header cleanly', async () => {
  const fakeFetch = async () =>
    new Response(JSON.stringify({ error: 'rate_limited', retryAfter: 45 }), {
      status: 429,
      headers: { 'Content-Type': 'application/json', 'Retry-After': '42' },
    });

  await assert.rejects(
    () =>
      reportToServer(
        'https://www.wangjinghong.com',
        'ts_live_test',
        { deviceId: 'dev-1' },
        { fetchImpl: fakeFetch },
      ),
    (err) => {
      assert.equal(err.status, 429);
      assert.equal(err.retryAfter, 42);
      return true;
    },
  );
});

test('studio UI server in server mode directs edits to web page without touching garyyang slots', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tokensig-ui-'));
  const prevConfigDir = process.env.TOKENSIG_CONFIG_DIR;
  process.env.TOKENSIG_CONFIG_DIR = tmpDir;
  let server;
  try {
    saveConfig({
      provider: 'server',
      serverUrl: 'https://www.wangjinghong.com',
      writeToken: 'ts_live_abc',
      signatureUrl: 'https://www.wangjinghong.com/api/tokensig/u/u_1234567890/',
      credential: 'legacy_wechat_cred',
      slotId: 'legacy_slot_0',
      apiBase: 'http://127.0.0.1:1', // unreachable if accidentally called
    });
    const started = await startStudioServer({ port: 0 });
    server = started.server;
    const addr = server.address();
    const res = await fetch(`http://127.0.0.1:${addr.port}/api/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ template: 'should not write legacy slot' }),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.configPageUrl, 'https://www.wangjinghong.com/tokensig');
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (prevConfigDir === undefined) {
      delete process.env.TOKENSIG_CONFIG_DIR;
    } else {
      process.env.TOKENSIG_CONFIG_DIR = prevConfigDir;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
