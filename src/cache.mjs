import fs from 'node:fs';
import { getCachePath } from './constants.mjs';
import { ensureConfigDir } from './config.mjs';

const CACHE_VERSION = 1;

export class FileStatsCache {
  constructor(cachePath = getCachePath()) {
    this.cachePath = cachePath;
    this.data = { version: CACHE_VERSION, files: {} };
    this.dirty = false;
    this.load();
  }

  load() {
    if (!fs.existsSync(this.cachePath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.cachePath, 'utf8'));
      if (parsed && parsed.version === CACHE_VERSION && parsed.files && typeof parsed.files === 'object') {
        this.data = parsed;
      }
    } catch {
      this.data = { version: CACHE_VERSION, files: {} };
    }
  }

  get(key, fingerprint) {
    const entry = this.data.files[key];
    if (!entry || entry.fingerprint !== fingerprint) {
      return null;
    }
    return entry.buckets;
  }

  set(key, fingerprint, buckets) {
    this.data.files[key] = { fingerprint, buckets };
    this.dirty = true;
  }

  prune(activeKeys) {
    const activeSet = activeKeys instanceof Set ? activeKeys : new Set(activeKeys);
    for (const key of Object.keys(this.data.files)) {
      if (!activeSet.has(key)) {
        delete this.data.files[key];
        this.dirty = true;
      }
    }
  }

  save() {
    if (!this.dirty) return;
    ensureConfigDir();
    const tmpPath = `${this.cachePath}.tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.data));
    fs.renameSync(tmpPath, this.cachePath);
    this.dirty = false;
  }
}

export function getFileFingerprint(filePath, includeWal = false) {
  const st = fs.statSync(filePath);
  let fp = `${Math.floor(st.mtimeMs)}:${st.size}`;
  if (includeWal) {
    const walPath = `${filePath}-wal`;
    if (fs.existsSync(walPath)) {
      try {
        const walSt = fs.statSync(walPath);
        fp += `|wal:${Math.floor(walSt.mtimeMs)}:${walSt.size}`;
      } catch {
        // Ignore transient WAL disappearance between stat calls.
      }
    }
  }
  return fp;
}
