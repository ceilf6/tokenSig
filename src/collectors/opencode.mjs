import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { toLocalDateKey } from '../format.mjs';
import { addToBucket, walkFiles } from './helpers.mjs';

export const opencodeCollector = {
  id: 'opencode',
  label: 'OpenCode',
  includeWal: false,

  discoverFiles(extraRoots = []) {
    const home = os.homedir();
    const xdgData = process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
    const roots = [path.join(xdgData, 'opencode', 'storage', 'message'), ...extraRoots];
    return walkFiles(roots, (_, name) => name.endsWith('.json'), 5);
  },

  async parseFile(filePath, options = {}) {
    const timeZone = options.timeZone || null;
    const buckets = {};
    let msg;
    try {
      msg = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      return buckets;
    }

    const tokens = msg?.tokens;
    if (!tokens || typeof tokens !== 'object') return buckets;

    const input = Number(tokens.input) || 0;
    const output = (Number(tokens.output) || 0) + (Number(tokens.reasoning) || 0);
    const cache =
      (Number(tokens.cache?.read) || 0) + (Number(tokens.cache?.write) || 0);
    const total = input + output + cache;
    if (total <= 0) return buckets;

    const ts = msg?.time?.created || msg?.time?.completed || fs.statSync(filePath).mtimeMs;
    const dateKey = toLocalDateKey(ts, timeZone);
    addToBucket(buckets, dateKey, { input, output, cache, total });
    return buckets;
  },
};
