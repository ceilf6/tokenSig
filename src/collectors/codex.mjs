import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { toLocalDateKey } from '../format.mjs';
import { addToBucket, walkFiles } from './helpers.mjs';

export const codexCollector = {
  id: 'codex',
  label: 'Codex CLI',
  includeWal: false,

  discoverFiles(extraRoots = []) {
    const home = os.homedir();
    const codexHome = process.env.CODEX_HOME || path.join(home, '.codex');
    const roots = [path.join(codexHome, 'sessions'), ...extraRoots];
    return walkFiles(roots, (_, name) => name.endsWith('.jsonl'), 6);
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

    const stream = fs.createReadStream(filePath, { encoding: 'utf8' });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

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
      const dOutput = Math.max(0, curOutput - prevTotal.output);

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

    return buckets;
  },
};
