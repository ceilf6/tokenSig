import { FileStatsCache, getFileFingerprint } from './cache.mjs';
import { getCollectors } from './collectors/index.mjs';
import { emptyBucket } from './collectors/helpers.mjs';
import { toLocalDateKey } from './format.mjs';

function mergeBucket(target, src) {
  target.input += src.input || 0;
  target.output += src.output || 0;
  target.cache += src.cache || 0;
  target.total += src.total || 0;
}

function emptyWindow() {
  return {
    today: emptyBucket(),
    week: emptyBucket(),
    month: emptyBucket(),
    all: emptyBucket(),
  };
}

function buildDateRangeContext(now, timeZone = null) {
  const todayKey = toLocalDateKey(now, timeZone);
  const monthPrefix = todayKey.slice(0, 7); // YYYY-MM

  // Step backward from UTC noon of todayKey so calendar days never drift across DST boundaries.
  const [y, m, d] = todayKey.split('-').map(Number);
  const baseUtcMs = Date.UTC(y, m - 1, d, 12, 0, 0);
  const weekKeys = new Set();
  for (let i = 0; i < 7; i++) {
    const dayDate = new Date(baseUtcMs - i * 86_400_000);
    const key = [
      dayDate.getUTCFullYear(),
      String(dayDate.getUTCMonth() + 1).padStart(2, '0'),
      String(dayDate.getUTCDate()).padStart(2, '0'),
    ].join('-');
    weekKeys.add(key);
  }

  return { todayKey, monthPrefix, weekKeys };
}

function accumulateDailyBuckets(windowObj, dailyBuckets, ctx) {
  for (const [dateKey, bucket] of Object.entries(dailyBuckets)) {
    mergeBucket(windowObj.all, bucket);
    if (dateKey === ctx.todayKey) {
      mergeBucket(windowObj.today, bucket);
    }
    if (ctx.weekKeys.has(dateKey)) {
      mergeBucket(windowObj.week, bucket);
    }
    if (dateKey.startsWith(ctx.monthPrefix)) {
      mergeBucket(windowObj.month, bucket);
    }
  }
}

export async function aggregateUsage(config, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const timeZone =
    options.timeZone !== undefined
      ? options.timeZone
      : config?.provider === 'server'
        ? 'Asia/Shanghai'
        : null;
  const tzTag = timeZone || 'local';
  const useCache = options.useCache !== false;
  const collectors = options.collectors || getCollectors(config);
  const cache = useCache ? new FileStatsCache(options.cachePath) : null;
  const ctx = buildDateRangeContext(now, timeZone);

  const totals = emptyWindow();
  const byTool = {};
  const byDate = {};
  const activeKeys = new Set();
  let filesScanned = 0;
  let filesParsed = 0;

  for (const collector of collectors) {
    const extra = config?.extraPaths?.[collector.id];
    const extraRoots = Array.isArray(extra) ? extra : extra ? [extra] : [];
    const files = collector.discoverFiles(extraRoots);

    const toolWindow = emptyWindow();
    const toolMeta = {
      id: collector.id,
      label: collector.label,
      files: files.length,
      ...toolWindow,
    };

    for (const filePath of files) {
      filesScanned += 1;
      const cacheKey = `${tzTag}:${collector.id}:${filePath}`;
      activeKeys.add(cacheKey);

      let fingerprint;
      try {
        fingerprint = getFileFingerprint(filePath, collector.includeWal);
      } catch {
        continue;
      }

      let dailyBuckets = cache ? cache.get(cacheKey, fingerprint) : null;
      if (!dailyBuckets) {
        filesParsed += 1;
        try {
          dailyBuckets = await collector.parseFile(filePath, { timeZone });
        } catch {
          dailyBuckets = {};
        }
        if (cache) {
          cache.set(cacheKey, fingerprint, dailyBuckets);
        }
      }

      accumulateDailyBuckets(toolMeta, dailyBuckets, ctx);
      accumulateDailyBuckets(totals, dailyBuckets, ctx);

      for (const [dateKey, bucket] of Object.entries(dailyBuckets)) {
        if (!byDate[dateKey]) {
          byDate[dateKey] = emptyBucket();
        }
        mergeBucket(byDate[dateKey], bucket);
      }
    }

    byTool[collector.label] = toolMeta;
  }

  if (cache) {
    cache.prune(activeKeys);
    cache.save();
  }

  const recentDays = {};
  for (const dateKey of ctx.weekKeys) {
    const total = Math.round(byDate[dateKey]?.total || 0);
    if (total > 0) {
      recentDays[dateKey] = total;
    }
  }

  return {
    generatedAt: now.toISOString(),
    timeZone: tzTag,
    todayKey: ctx.todayKey,
    recentDays,
    filesScanned,
    filesParsed,
    totals,
    byTool,
    byDate,
  };
}
