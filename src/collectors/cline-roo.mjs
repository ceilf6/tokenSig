import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { toLocalDateKey } from '../format.mjs';
import { addToBucket, walkFiles } from './helpers.mjs';

const EXTENSION_IDS = [
  'saoudrizwan.claude-dev',
  'rooveterinaryinc.roo-cline',
  'kilocode.kilo-code',
];

function getEditorGlobalStorageRoots() {
  const home = os.homedir();
  const editors = ['Code', 'Cursor', 'Windsurf', 'Trae'];
  const bases = [];

  if (process.platform === 'darwin') {
    for (const editor of editors) {
      bases.push(path.join(home, 'Library', 'Application Support', editor, 'User', 'globalStorage'));
    }
  } else if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    for (const editor of editors) {
      bases.push(path.join(appData, editor, 'User', 'globalStorage'));
    }
  } else {
    const xdgConfig = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
    for (const editor of editors) {
      bases.push(path.join(xdgConfig, editor, 'User', 'globalStorage'));
    }
  }

  const roots = [];
  for (const base of bases) {
    for (const extId of EXTENSION_IDS) {
      roots.push(path.join(base, extId, 'tasks'));
    }
  }
  return roots;
}

export const clineRooCollector = {
  id: 'cline',
  label: 'Cline/Roo',
  includeWal: false,

  discoverFiles(extraRoots = []) {
    const roots = [...getEditorGlobalStorageRoots(), ...extraRoots];
    return walkFiles(roots, (_, name) => name === 'ui_messages.json', 4);
  },

  async parseFile(filePath, options = {}) {
    const timeZone = options.timeZone || null;
    const buckets = {};
    let messages;
    try {
      messages = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      return buckets;
    }

    if (!Array.isArray(messages)) return buckets;
    const fallbackDateKey = toLocalDateKey(fs.statSync(filePath).mtimeMs, timeZone);

    for (const msg of messages) {
      if (msg?.say !== 'api_req_started' || typeof msg?.text !== 'string') continue;
      let payload;
      try {
        payload = JSON.parse(msg.text);
      } catch {
        continue;
      }

      const input = Number(payload.tokensIn) || 0;
      const output = Number(payload.tokensOut) || 0;
      const cache = (Number(payload.cacheReads) || 0) + (Number(payload.cacheWrites) || 0);
      const total = input + output + cache;
      if (total <= 0) continue;

      const dateKey = msg.ts ? toLocalDateKey(msg.ts, timeZone) : fallbackDateKey;
      addToBucket(buckets, dateKey, { input, output, cache, total });
    }

    return buckets;
  },
};
