import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { antigravityCollector } from '../src/collectors/antigravity.mjs';
import { claudeCodeCollector } from '../src/collectors/claude-code.mjs';
import { clineRooCollector } from '../src/collectors/cline-roo.mjs';
import { codexCollector } from '../src/collectors/codex.mjs';
import { geminiCliCollector } from '../src/collectors/gemini-cli.mjs';
import { opencodeCollector } from '../src/collectors/opencode.mjs';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'token-sig-test-'));
}

function encodeVarint(value) {
  let v = BigInt(value);
  const bytes = [];
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v > 0n) b |= 0x80;
    bytes.push(b);
  } while (v > 0n);
  return Buffer.from(bytes);
}

function pbVarint(field, value) {
  return Buffer.concat([encodeVarint((field << 3) | 0), encodeVarint(value)]);
}

function pbBytes(field, buf) {
  return Buffer.concat([encodeVarint((field << 3) | 2), encodeVarint(buf.length), buf]);
}

test('claudeCodeCollector deduplicates streaming chunks by message.id', async () => {
  const dir = makeTempDir();
  try {
    const file = path.join(dir, 'session.jsonl');
    const lines = [
      JSON.stringify({
        timestamp: '2026-12-02T08:00:00.000Z',
        message: {
          id: 'msg_1',
          usage: {
            input_tokens: 100,
            output_tokens: 10,
            cache_creation_input_tokens: 200,
            cache_read_input_tokens: 500,
          },
        },
      }),
      // Later streaming chunk with higher output_tokens for the same message.id
      JSON.stringify({
        timestamp: '2026-12-02T08:00:05.000Z',
        message: {
          id: 'msg_1',
          usage: {
            input_tokens: 100,
            output_tokens: 60,
            cache_creation_input_tokens: 200,
            cache_read_input_tokens: 500,
          },
        },
      }),
      JSON.stringify({
        timestamp: '2026-12-02T08:05:00.000Z',
        message: {
          id: 'msg_2',
          usage: {
            input_tokens: 50,
            output_tokens: 25,
            cache_read_input_tokens: 1000,
          },
        },
      }),
    ];
    fs.writeFileSync(file, lines.join('\n') + '\n');

    const buckets = await claudeCodeCollector.parseFile(file);
    const all = Object.values(buckets);
    assert.equal(all.length, 1);
    assert.deepEqual(all[0], {
      input: 150,
      cache: 1700,
      output: 85,
      total: 1935,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('codexCollector computes monotonic deltas and avoids double counting cached tokens', async () => {
  const dir = makeTempDir();
  try {
    const file = path.join(dir, 'rollout.jsonl');
    const lines = [
      JSON.stringify({
        timestamp: '2026-12-02T08:00:00.000Z',
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: {
            total_token_usage: {
              input_tokens: 20000,
              cached_input_tokens: 15000,
              cache_write_input_tokens: 0,
              output_tokens: 300,
              total_tokens: 20300,
            },
          },
        },
      }),
      // Duplicate event with identical cumulative usage should contribute 0
      JSON.stringify({
        timestamp: '2026-12-02T08:00:01.000Z',
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: {
            total_token_usage: {
              input_tokens: 20000,
              cached_input_tokens: 15000,
              cache_write_input_tokens: 0,
              output_tokens: 300,
              total_tokens: 20300,
            },
          },
        },
      }),
      // Next turn
      JSON.stringify({
        timestamp: '2026-12-02T08:01:00.000Z',
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: {
            total_token_usage: {
              input_tokens: 45000,
              cached_input_tokens: 30000,
              cache_write_input_tokens: 0,
              output_tokens: 700,
              total_tokens: 45700,
            },
          },
        },
      }),
    ];
    fs.writeFileSync(file, lines.join('\n') + '\n');

    const buckets = await codexCollector.parseFile(file);
    const all = Object.values(buckets);
    assert.equal(all.length, 1);
    assert.deepEqual(all[0], {
      input: 15000,
      cache: 30000,
      output: 700,
      total: 45700,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('antigravityCollector parses protobuf metadata from SQLite and deduplicates response_id', async () => {
  const dir = makeTempDir();
  try {
    const dbPath = path.join(dir, 'conv.db');
    const tsSeconds = Math.floor(new Date('2026-12-02T08:00:00Z').getTime() / 1000);

    const tsMsg = pbVarint(1, tsSeconds);
    const usage1 = Buffer.concat([
      pbVarint(2, 4000),
      pbVarint(3, 200),
      pbVarint(5, 10000),
      pbBytes(7, Buffer.from('resp_abc')),
    ]);
    const stepMeta1 = Buffer.concat([pbBytes(1, tsMsg), pbBytes(9, usage1)]);

    const usage2 = Buffer.concat([
      pbVarint(2, 1000),
      pbVarint(3, 50),
      pbVarint(5, 14000),
      pbBytes(7, Buffer.from('resp_def')),
    ]);
    const stepMeta2 = Buffer.concat([pbBytes(1, tsMsg), pbBytes(9, usage2)]);

    const py = `
import base64, sqlite3, sys
con = sqlite3.connect(sys.argv[1])
con.execute("CREATE TABLE steps (idx INTEGER PRIMARY KEY, metadata BLOB)")
b1 = base64.b64decode(sys.argv[2])
b2 = base64.b64decode(sys.argv[3])
con.execute("INSERT INTO steps VALUES (1, ?)", (b1,))
con.execute("INSERT INTO steps VALUES (2, ?)", (b1,))  # duplicate response_id
con.execute("INSERT INTO steps VALUES (3, ?)", (b2,))
con.commit()
con.close()
`;
    execFileSync('python3', ['-c', py, dbPath, stepMeta1.toString('base64'), stepMeta2.toString('base64')]);

    const buckets = await antigravityCollector.parseFile(dbPath);
    const all = Object.values(buckets);
    assert.equal(all.length, 1);
    assert.deepEqual(all[0], {
      input: 5000,
      cache: 24000,
      output: 250,
      total: 29250,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('geminiCliCollector, opencodeCollector, and clineRooCollector parse their formats accurately', async () => {
  const dir = makeTempDir();
  try {
    const geminiFile = path.join(dir, 'session-1.json');
    fs.writeFileSync(
      geminiFile,
      JSON.stringify({
        startTime: '2026-12-02T09:00:00Z',
        messages: [
          {
            timestamp: '2026-12-02T09:00:10Z',
            tokens: { input: 5000, cached: 3000, output: 400, thoughts: 100, tool: 0, total: 5500 },
          },
        ],
      }),
    );
    const gBuckets = await geminiCliCollector.parseFile(geminiFile);
    assert.deepEqual(Object.values(gBuckets)[0], {
      input: 2000,
      cache: 3000,
      output: 500,
      total: 5500,
    });

    const ocFile = path.join(dir, 'msg_1.json');
    fs.writeFileSync(
      ocFile,
      JSON.stringify({
        time: { created: new Date('2026-12-02T09:00:00Z').getTime() },
        tokens: { input: 1200, output: 300, reasoning: 150, cache: { read: 800, write: 200 } },
      }),
    );
    const ocBuckets = await opencodeCollector.parseFile(ocFile);
    assert.deepEqual(Object.values(ocBuckets)[0], {
      input: 1200,
      cache: 1000,
      output: 450,
      total: 2650,
    });

    const clineFile = path.join(dir, 'ui_messages.json');
    fs.writeFileSync(
      clineFile,
      JSON.stringify([
        {
          ts: new Date('2026-12-02T09:00:00Z').getTime(),
          say: 'api_req_started',
          text: JSON.stringify({ tokensIn: 900, tokensOut: 100, cacheReads: 400, cacheWrites: 50 }),
        },
      ]),
    );
    const clineBuckets = await clineRooCollector.parseFile(clineFile);
    assert.deepEqual(Object.values(clineBuckets)[0], {
      input: 900,
      cache: 450,
      output: 100,
      total: 1450,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('codexCollector discovers and parses .jsonl.zst rollouts without double counting paired .jsonl', async () => {
  const dir = makeTempDir();
  try {
    const day1Dir = path.join(dir, 'sessions', '2026', '12', '02');
    const day2Dir = path.join(dir, 'sessions', '2026', '12', '04');
    fs.mkdirSync(day1Dir, { recursive: true });
    fs.mkdirSync(day2Dir, { recursive: true });

    const sampleLine = (inputTokens, cachedTokens, outputTokens) =>
      JSON.stringify({
        timestamp: '2026-12-02T08:00:00.000Z',
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: {
            total_token_usage: {
              input_tokens: inputTokens,
              cached_input_tokens: cachedTokens,
              cache_write_input_tokens: 0,
              output_tokens: outputTokens,
              total_tokens: inputTokens + outputTokens,
            },
          },
        },
      });

    const zstOnlyPath = path.join(day1Dir, 'rollout-a.jsonl.zst');
    const zstContent = `${sampleLine(10000, 6000, 500)}\n${sampleLine(25000, 18000, 1200)}\n`;
    const compressed =
      typeof zlib.zstdCompressSync === 'function'
        ? zlib.zstdCompressSync(Buffer.from(zstContent, 'utf8'))
        : execFileSync('zstd', ['-c'], { input: zstContent });
    fs.writeFileSync(zstOnlyPath, compressed);

    const pairedPlainPath = path.join(day2Dir, 'rollout-b.jsonl');
    const pairedZstPath = path.join(day2Dir, 'rollout-b.jsonl.zst');
    fs.writeFileSync(pairedPlainPath, `${sampleLine(5000, 2000, 100)}\n`);
    fs.writeFileSync(pairedZstPath, compressed);

    const discovered = codexCollector.discoverFiles([], { codexHome: dir });
    assert.equal(discovered.length, 2);
    assert.ok(discovered.includes(zstOnlyPath));
    assert.ok(discovered.includes(pairedPlainPath));
    assert.ok(!discovered.includes(pairedZstPath));

    const buckets = await codexCollector.parseFile(zstOnlyPath, { timeZone: 'Asia/Shanghai' });
    assert.deepEqual(buckets['2026-12-02'], {
      input: 7000,
      cache: 18000,
      output: 1200,
      total: 26200,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('codexCollector returns empty buckets on corrupted .jsonl.zst without throwing', async () => {
  const dir = makeTempDir();
  try {
    const brokenZst = path.join(dir, 'corrupted.jsonl.zst');
    const plainJsonLine = JSON.stringify({
      timestamp: '2026-12-02T08:00:00.000Z',
      type: 'event_msg',
      payload: {
        type: 'token_count',
        info: {
          total_token_usage: {
            input_tokens: 1000,
            cached_input_tokens: 0,
            cache_write_input_tokens: 0,
            output_tokens: 100,
          },
        },
      },
    });
    fs.writeFileSync(brokenZst, Buffer.from(`${plainJsonLine}\n`, 'utf8'));
    const buckets = await codexCollector.parseFile(brokenZst);
    assert.deepEqual(buckets, {});
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('claudeCodeCollector discovers ~/.claude-* profile directories and deduplicates overlapping roots', () => {
  const homeDir = makeTempDir();
  try {
    const defaultProj = path.join(homeDir, '.claude', 'projects', 'repo-a');
    const mtProj = path.join(homeDir, '.claude-mt', 'projects', 'repo-b');
    fs.mkdirSync(defaultProj, { recursive: true });
    fs.mkdirSync(mtProj, { recursive: true });

    const fileA = path.join(defaultProj, 'a.jsonl');
    const fileB = path.join(mtProj, 'b.jsonl');
    fs.writeFileSync(fileA, '{}\n');
    fs.writeFileSync(fileB, '{}\n');

    fs.symlinkSync(path.join(homeDir, '.claude-mt'), path.join(homeDir, '.claude-mt-link'));

    const prevEnv = process.env.CLAUDE_CONFIG_DIR;
    delete process.env.CLAUDE_CONFIG_DIR;
    try {
      const files = claudeCodeCollector.discoverFiles(
        [path.join(homeDir, '.claude-mt', 'projects')],
        { homeDir },
      );
      assert.equal(files.length, 2);
      const realFiles = files.map((f) => fs.realpathSync(f)).sort();
      assert.deepEqual(realFiles, [fs.realpathSync(fileA), fs.realpathSync(fileB)].sort());
    } finally {
      if (prevEnv !== undefined) process.env.CLAUDE_CONFIG_DIR = prevEnv;
    }
  } finally {
    fs.rmSync(homeDir, { recursive: true, force: true });
  }
});
