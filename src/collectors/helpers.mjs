import fs from 'node:fs';
import path from 'node:path';

export function emptyBucket() {
  return { input: 0, output: 0, cache: 0, total: 0 };
}

export function addToBucket(buckets, dateKey, delta) {
  if (!dateKey || !delta) return;
  const input = Math.max(0, Number(delta.input) || 0);
  const output = Math.max(0, Number(delta.output) || 0);
  const cache = Math.max(0, Number(delta.cache) || 0);
  const total =
    typeof delta.total === 'number' && delta.total > 0
      ? Math.max(0, delta.total)
      : input + output + cache;

  if (total === 0) return;

  if (!buckets[dateKey]) {
    buckets[dateKey] = emptyBucket();
  }
  const b = buckets[dateKey];
  b.input += input;
  b.output += output;
  b.cache += cache;
  b.total += total;
}

function canonicalizePath(targetPath) {
  try {
    return fs.realpathSync(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

export function walkFiles(roots, predicate, maxDepth = 8) {
  const results = [];
  const seenFiles = new Set();
  const seenDirs = new Set();

  function recordFile(filePath, fileName) {
    if (!predicate(filePath, fileName)) return;
    const realFile = canonicalizePath(filePath);
    if (!seenFiles.has(realFile)) {
      seenFiles.add(realFile);
      results.push(filePath);
    }
  }

  function walk(dir, depth) {
    if (depth > maxDepth) return;
    const realDir = canonicalizePath(dir);
    if (seenDirs.has(realDir)) return;
    seenDirs.add(realDir);

    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        recordFile(fullPath, entry.name);
      } else if (entry.isSymbolicLink()) {
        try {
          const targetStat = fs.statSync(fullPath);
          if (targetStat.isDirectory()) {
            walk(fullPath, depth + 1);
          } else if (targetStat.isFile()) {
            recordFile(fullPath, entry.name);
          }
        } catch {
          continue;
        }
      }
    }
  }

  for (const root of roots) {
    if (!root) continue;
    const resolved = path.resolve(root);
    if (!fs.existsSync(resolved)) continue;
    try {
      const st = fs.statSync(resolved);
      if (st.isFile()) {
        recordFile(resolved, path.basename(resolved));
      } else if (st.isDirectory()) {
        walk(resolved, 0);
      }
    } catch {
      // Skip inaccessible paths.
    }
  }

  return results;
}
