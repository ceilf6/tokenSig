import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { toLocalDateKey } from '../format.mjs';
import { addToBucket, walkFiles } from './helpers.mjs';

function canonicalizeIfExists(filePath) {
  try {
    return fs.realpathSync(filePath);
  } catch {
    return path.resolve(filePath);
  }
}

function openRolloutLineStream(filePath) {
  if (!filePath.endsWith('.zst')) {
    const stream = fs.createReadStream(filePath, { encoding: 'utf8' });
    return {
      stream,
      verify: () => Promise.resolve(),
      cleanup() {
        stream.destroy();
      },
    };
  }

  if (typeof zlib.createZstdDecompress === 'function') {
    const source = fs.createReadStream(filePath);
    const decompressor = zlib.createZstdDecompress();
    decompressor.setEncoding('utf8');
    source.on('error', (err) => decompressor.destroy(err));
    source.pipe(decompressor);
    return {
      stream: decompressor,
      verify: () => Promise.resolve(),
      cleanup() {
        source.destroy();
        decompressor.destroy();
      },
    };
  }

  const child = spawn('zstd', ['-dc', filePath], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  child.stdout.setEncoding('utf8');
  child.on('error', (err) => child.stdout.destroy(err));
  const done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`zstd exited with code ${code}`));
    });
  });
  done.catch(() => {});
  return {
    stream: child.stdout,
    verify: () => done,
    cleanup() {
      if (!child.killed) child.kill();
      child.stdout.destroy();
    },
  };
}

export const codexCollector = {
  id: 'codex',
  label: 'Codex CLI',
  includeWal: false,

  discoverFiles(extraRoots = [], options = {}) {
    const home = options.homeDir || os.homedir();
    const codexHome = options.codexHome || process.env.CODEX_HOME || path.join(home, '.codex');
    const roots = [path.join(codexHome, 'sessions'), ...extraRoots];
    const discovered = walkFiles(
      roots,
      (_, name) => name.endsWith('.jsonl') || name.endsWith('.jsonl.zst'),
      6,
    );
    // Codex compresses older `.jsonl` rollouts into `.jsonl.zst`; skip the archive if an uncompressed sibling still exists.
    const plainCanonicals = new Set();
    for (const filePath of discovered) {
      if (filePath.endsWith('.jsonl')) {
        plainCanonicals.add(canonicalizeIfExists(filePath));
      }
    }
    return discovered.filter((filePath) => {
      if (!filePath.endsWith('.jsonl.zst')) return true;
      return !plainCanonicals.has(canonicalizeIfExists(filePath.slice(0, -4)));
    });
  },

  async parseFile(filePath, options = {}) {
    const timeZone = options.timeZone || null;
    const buckets = {};
    let prevTotal = {
      input: 0,
      cached: 0,
      cacheWrite: 0,
      output: 0,
    };

    const { stream, verify, cleanup } = openRolloutLineStream(filePath);
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

    try {
      for await (const line of rl) {
        if (!line || !line.includes('"token_count"')) continue;
        let record;
        try {
          record = JSON.parse(line);
        } catch {
          continue;
        }

        if (record?.type !== 'event_msg' || record?.payload?.type !== 'token_count') {
          continue;
        }

        const info = record.payload.info;
        const totalUsage = info?.total_token_usage;
        if (!totalUsage || typeof totalUsage !== 'object') continue;

        const curInput = Number(totalUsage.input_tokens) || 0;
        const curCached = Number(totalUsage.cached_input_tokens) || 0;
        const curCacheWrite = Number(totalUsage.cache_write_input_tokens) || 0;
        const curOutput = Number(totalUsage.output_tokens) || 0;

        // Monotonic delta avoids double counting repeated status/rate-limit token_count events.
        const dInputRaw = Math.max(0, curInput - prevTotal.input);
        const dCached = Math.max(0, curCached - prevTotal.cached);
        const dCacheWrite = Math.max(0, curCacheWrite - prevTotal.cacheWrite);
        const dOutput = Number.isFinite(curOutput) ? Math.max(0, curOutput - prevTotal.output) : 0;

        prevTotal = {
          input: Math.max(prevTotal.input, curInput),
          cached: Math.max(prevTotal.cached, curCached),
          cacheWrite: Math.max(prevTotal.cacheWrite, curCacheWrite),
          output: Math.max(prevTotal.output, curOutput),
        };

        if (dInputRaw === 0 && dOutput === 0) continue;

        // In OpenAI/Codex usage, input_tokens already includes cached_input_tokens and cache_write_input_tokens.
        const cache = Math.min(dInputRaw, dCached + dCacheWrite);
        const uncachedInput = Math.max(0, dInputRaw - cache);
        const total = uncachedInput + cache + dOutput;

        const dateKey = record.timestamp
          ? toLocalDateKey(record.timestamp, timeZone)
          : toLocalDateKey(fs.statSync(filePath).mtimeMs, timeZone);
        addToBucket(buckets, dateKey, {
          input: uncachedInput,
          output: dOutput,
          cache,
          total,
        });
      }
      await verify();
    } catch {
      return {};
    } finally {
      rl.close();
      cleanup();
    }

    return buckets;
  },
};
