import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { aggregateUsage } from '../src/aggregator.mjs';

test('aggregateUsage computes today/week/month/all windows and hits incremental file cache', async () => {
  const dir = makeTempDir();
  try {
    const fileA = path.join(dir, 'a.jsonl');
    fs.writeFileSync(fileA, 'v1');
    const cachePath = path.join(dir, 'cache.json');

    let parseCalls = 0;
    const fakeCollector = {
      id: 'fake',
      label: 'FakeAI',
      includeWal: false,
      discoverFiles: () => [fileA],
      parseFile: async () => {
        parseCalls += 1;
        return {
          '2026-12-02': { input: 1000, cache: 2000, output: 500, total: 3500 },
          '2026-12-01': { input: 500, cache: 500, output: 100, total: 1100 },
          '2026-11-28': { input: 200, cache: 0, output: 100, total: 300 },
          '2026-10-15': { input: 400, cache: 0, output: 100, total: 500 },
        };
      },
    };

    const now = new Date(2026, 11, 2, 14, 30, 0); // local 2026-12-02
    const first = await aggregateUsage(
      { tools: { fake: true } },
      { collectors: [fakeCollector], cachePath, now },
    );
    assert.equal(parseCalls, 1);
    assert.equal(first.filesParsed, 1);
    assert.equal(first.totals.today.total, 3500);
    assert.equal(first.totals.month.total, 4600); // Dec 1 + Dec 2
    assert.equal(first.totals.week.total, 4900); // Nov 28 + Dec 1 + Dec 2
    assert.equal(first.totals.all.total, 5400);

    // Second run with unchanged file must hit cache
    const second = await aggregateUsage(
      { tools: { fake: true } },
      { collectors: [fakeCollector], cachePath, now },
    );
    assert.equal(parseCalls, 1);
    assert.equal(second.filesParsed, 0);
    assert.equal(second.totals.all.total, 5400);

    // Modifying file invalidates cache entry
    fs.writeFileSync(fileA, 'v2-longer');
    const third = await aggregateUsage(
      { tools: { fake: true } },
      { collectors: [fakeCollector], cachePath, now },
    );
    assert.equal(parseCalls, 2);
    assert.equal(third.filesParsed, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'token-sig-agg-'));
}
