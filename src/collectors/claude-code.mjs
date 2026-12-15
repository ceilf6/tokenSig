import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { toLocalDateKey } from '../format.mjs';
import { addToBucket, walkFiles } from './helpers.mjs';

export const claudeCodeCollector = {
  id: 'claude',
  label: 'Claude Code',
  includeWal: false,

  discoverFiles(extraRoots = [], options = {}) {
    const home = options.homeDir || os.homedir();
    const roots = [];
    if (process.env.CLAUDE_CONFIG_DIR) {
      for (const dir of process.env.CLAUDE_CONFIG_DIR.split(path.delimiter)) {
        if (dir) roots.push(path.join(dir, 'projects'));
      }
    }
    roots.push(path.join(home, '.claude', 'projects'));
    try {
      for (const entry of fs.readdirSync(home, { withFileTypes: true })) {
        if (
          entry.name.startsWith('.claude-') &&
          (entry.isDirectory() || entry.isSymbolicLink())
        ) {
          roots.push(path.join(home, entry.name, 'projects'));
        }
      }
    } catch {}
    roots.push(path.join(home, '.config', 'claude', 'projects'), ...extraRoots);
    return walkFiles(roots, (_, name) => name.endsWith('.jsonl'), 6);
  },

  async parseFile(filePath, options = {}) {
    const timeZone = options.timeZone || null;
    const buckets = {};
    // Streaming JSONL may emit multiple chunks for one assistant message; deduplicate by message/request id.
    const byMsgId = new Map();
    const anonymous = [];

    const stream = fs.createReadStream(filePath, { encoding: 'utf8' });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

    for await (const line of rl) {
      if (!line || !line.includes('"usage"')) continue;
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        continue;
      }

      const usage = record?.message?.usage || record?.usage;
      if (!usage || typeof usage !== 'object') continue;

      const input = Number(usage.input_tokens) || 0;
      const output = Number(usage.output_tokens) || 0;
      const cache =
        (Number(usage.cache_creation_input_tokens) || 0) +
        (Number(usage.cache_read_input_tokens) || 0);
      const total = input + output + cache;
      if (total <= 0) continue;

      const ts = record.timestamp || record.createdAt || record?.message?.created_at;
      const dateKey = ts
        ? toLocalDateKey(ts, timeZone)
        : toLocalDateKey(fs.statSync(filePath).mtimeMs, timeZone);
      if (!dateKey) continue;

      const dedupKey = record?.message?.id || record?.requestId || null;
      const entry = { dateKey, input, output, cache, total };

      if (dedupKey) {
        const prev = byMsgId.get(dedupKey);
        if (!prev || entry.total >= prev.total) {
          byMsgId.set(dedupKey, entry);
        }
      } else {
        anonymous.push(entry);
      }
    }

    for (const entry of byMsgId.values()) {
      addToBucket(buckets, entry.dateKey, entry);
    }
    for (const entry of anonymous) {
      addToBucket(buckets, entry.dateKey, entry);
    }
    return buckets;
  },
};
