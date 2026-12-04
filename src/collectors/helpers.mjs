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

export function walkFiles(roots, predicate, maxDepth = 8) {
  const results = [];
  const seen = new Set();

  function walk(dir, depth) {
    if (depth > maxDepth) return;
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
      } else if (entry.isFile() && predicate(fullPath, entry.name)) {
        if (!seen.has(fullPath)) {
          seen.add(fullPath);
          results.push(fullPath);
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
      if (st.isFile() && predicate(resolved, path.basename(resolved))) {
        if (!seen.has(resolved)) {
          seen.add(resolved);
          results.push(resolved);
        }
      } else if (st.isDirectory()) {
        walk(resolved, 0);
      }
    } catch {
      // Skip inaccessible paths.
    }
  }

  return results;
}
