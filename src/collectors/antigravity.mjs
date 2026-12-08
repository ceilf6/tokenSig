import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { toLocalDateKey } from '../format.mjs';
import { decodeProtobuf, getBytesField, getStringField, getVarintField } from '../protobuf.mjs';
import { querySqliteReadOnly } from '../sqlite.mjs';
import { addToBucket, walkFiles } from './helpers.mjs';

export const antigravityCollector = {
  id: 'antigravity',
  label: 'Antigravity',
  includeWal: true,

  discoverFiles(extraRoots = []) {
    const home = os.homedir();
    const roots = [
      path.join(home, '.gemini', 'antigravity-cli', 'conversations'),
      path.join(home, '.gemini', 'antigravity', 'conversations'),
      ...extraRoots,
    ];
    return walkFiles(roots, (_, name) => name.endsWith('.db'), 3);
  },

  async parseFile(filePath, options = {}) {
    const timeZone = options.timeZone || null;
    const buckets = {};
    let rows;
    try {
      rows = await querySqliteReadOnly(
        filePath,
        'SELECT metadata FROM steps WHERE metadata IS NOT NULL AND length(metadata) > 20',
        ['metadata'],
      );
    } catch {
      return buckets;
    }

    const fallbackDateKey = toLocalDateKey(fs.statSync(filePath).mtimeMs, timeZone);
    const seenResponseIds = new Set();

    for (const row of rows) {
      const buf = row.metadata;
      if (!Buffer.isBuffer(buf) || buf.length === 0) continue;

      const metaFields = decodeProtobuf(buf);
      const usageBuf = getBytesField(metaFields, 9);
      if (!usageBuf) continue;

      const usageFields = decodeProtobuf(usageBuf);
      const uncachedInput = getVarintField(usageFields, 2);
      const output = getVarintField(usageFields, 3);
      const cacheRead = getVarintField(usageFields, 5);
      const total = uncachedInput + cacheRead + output;
      if (total <= 0) continue;

      const responseId = getStringField(usageFields, 7);
      if (responseId) {
        if (seenResponseIds.has(responseId)) continue;
        seenResponseIds.add(responseId);
      }

      let dateKey = fallbackDateKey;
      const tsBuf = getBytesField(metaFields, 1);
      if (tsBuf) {
        const tsFields = decodeProtobuf(tsBuf);
        const seconds = getVarintField(tsFields, 1);
        if (seconds > 1_000_000_000) {
          dateKey = toLocalDateKey(seconds * 1000, timeZone) || fallbackDateKey;
        }
      }

      addToBucket(buckets, dateKey, {
        input: uncachedInput,
        output,
        cache: cacheRead,
        total,
      });
    }

    return buckets;
  },
};
