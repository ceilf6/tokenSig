import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { toLocalDateKey } from '../format.mjs';
import { addToBucket, walkFiles } from './helpers.mjs';

export const geminiCliCollector = {
  id: 'gemini',
  label: 'Gemini CLI',
  includeWal: false,

  discoverFiles(extraRoots = []) {
    const home = os.homedir();
    const roots = [path.join(home, '.gemini', 'tmp'), ...extraRoots];
    return walkFiles(
      roots,
      (fullPath, name) =>
        name.endsWith('.json') &&
        (name.startsWith('session-') || fullPath.includes(`${path.sep}chats${path.sep}`)),
      5,
    );
  },

  async parseFile(filePath, options = {}) {
    const timeZone = options.timeZone || null;
    const buckets = {};
    let session;
    try {
      session = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      return buckets;
    }

    const messages = Array.isArray(session?.messages) ? session.messages : [];
    const fallbackDateKey = toLocalDateKey(
      session?.startTime || session?.lastUpdated || fs.statSync(filePath).mtimeMs,
      timeZone,
    );

    for (const msg of messages) {
      const tokens = msg?.tokens;
      if (!tokens || typeof tokens !== 'object') continue;

      const cache = Number(tokens.cached) || 0;
      const rawInput = Number(tokens.input) || 0;
      const uncachedInput = Math.max(0, rawInput - cache);
      const output =
        (Number(tokens.output) || 0) +
        (Number(tokens.thoughts) || 0) +
        (Number(tokens.tool) || 0);
      const total =
        typeof tokens.total === 'number' && tokens.total > 0
          ? tokens.total
          : uncachedInput + cache + output;

      if (total <= 0) continue;

      const dateKey = msg.timestamp ? toLocalDateKey(msg.timestamp, timeZone) : fallbackDateKey;
      addToBucket(buckets, dateKey, {
        input: uncachedInput,
        output,
        cache,
        total,
      });
    }

    return buckets;
  },
};
