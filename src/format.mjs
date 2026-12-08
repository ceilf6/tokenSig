import { DEFAULT_GUIDE_URL, DEFAULT_SLOT_API_BASE, DEFAULT_TEMPLATE, SLOT_MAX_CHARS } from './constants.mjs';

export function normalizeUnit(unit) {
  const u = String(unit || '').trim().toLowerCase();
  if (['zh', 'cn', 'zh-cn', 'yi', 'wan', '亿', '万', '中文'].includes(u)) {
    return 'zh';
  }
  return 'en';
}

export function formatTokens(count, unit = 'en') {
  const n = Math.max(0, Number(count) || 0);
  if (normalizeUnit(unit) === 'zh') {
    if (n >= 100_000_000) {
      const decimals = n >= 10_000_000_000 ? 1 : 2;
      return `${trimTrailingZero((n / 100_000_000).toFixed(decimals))}亿`;
    }
    if (n >= 10_000) {
      const decimals = n >= 1_000_000 ? 0 : 1;
      return `${trimTrailingZero((n / 10_000).toFixed(decimals))}万`;
    }
    return String(Math.round(n));
  }
  if (n >= 1_000_000_000) {
    return `${trimTrailingZero((n / 1_000_000_000).toFixed(2))}B`;
  }
  if (n >= 1_000_000) {
    const decimals = n >= 100_000_000 ? 0 : n >= 10_000_000 ? 1 : 2;
    return `${trimTrailingZero((n / 1_000_000).toFixed(decimals))}M`;
  }
  if (n >= 1_000) {
    const decimals = n >= 100_000 ? 0 : 1;
    return `${trimTrailingZero((n / 1_000).toFixed(decimals))}K`;
  }
  return String(Math.round(n));
}

function trimTrailingZero(str) {
  return str.replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
}

const dateFormatterCache = new Map();

function getDateKeyFormatter(timeZone) {
  let fmt = dateFormatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dateFormatterCache.set(timeZone, fmt);
  }
  return fmt;
}

export function toLocalDateKey(input, timeZone = null) {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return null;
  if (timeZone) {
    const parts = getDateKeyFormatter(timeZone).formatToParts(date);
    let year = '';
    let month = '';
    let day = '';
    for (const part of parts) {
      if (part.type === 'year') year = part.value;
      else if (part.type === 'month') month = part.value;
      else if (part.type === 'day') day = part.value;
    }
    return year && month && day ? `${year}-${month}-${day}` : null;
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatLocalTimeHHMM(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function renderSignatureText(summary, options = {}) {
  const template = options.template || DEFAULT_TEMPLATE;
  const unit = normalizeUnit(options.unit);
  const prefix = options.prefix || '';
  const suffix = options.suffix || '';
  const now = options.now instanceof Date ? options.now : new Date();

  const toolParts = Object.entries(summary.byTool || {})
    .filter(([, bucket]) => bucket.all.total > 0)
    .sort((a, b) => b[1].all.total - a[1].all.total)
    .map(([name, bucket]) => `${name.replace(/ CLI$/, '')} ${formatTokens(bucket.all.total, unit)}`);

  const todayVal = formatTokens(summary.totals.today.total, unit);
  const weekVal = formatTokens(summary.totals.week.total, unit);
  const monthVal = formatTokens(summary.totals.month.total, unit);
  const allVal = formatTokens(summary.totals.all.total, unit);

  const vars = {
    today: todayVal,
    today_tokens: todayVal,
    week: weekVal,
    week_tokens: weekVal,
    month: monthVal,
    month_tokens: monthVal,
    all: allVal,
    all_tokens: allVal,
    total: allVal,
    total_tokens: allVal,
    today_in: formatTokens(summary.totals.today.input, unit),
    today_out: formatTokens(summary.totals.today.output, unit),
    today_cache: formatTokens(summary.totals.today.cache, unit),
    all_in: formatTokens(summary.totals.all.input, unit),
    all_out: formatTokens(summary.totals.all.output, unit),
    all_cache: formatTokens(summary.totals.all.cache, unit),
    tools: toolParts.join(' / ') || '0',
    updated: formatLocalTimeHHMM(now),
  };

  // Support both {all} and { all_tokens } with optional inner spaces.
  const body = template.replace(/\{\s*([a-z0-9_]+)\s*\}/gi, (match, rawKey) => {
    const key = rawKey.toLowerCase();
    return Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match;
  });

  const combined = `${prefix}${body}${suffix}`.replace(/\s+/g, ' ').trim();
  if ([...combined].length <= SLOT_MAX_CHARS) {
    return combined;
  }
  return `${[...combined].slice(0, SLOT_MAX_CHARS - 1).join('')}…`;
}

export function buildSignatureUrl({
  slotId,
  apiBase = DEFAULT_SLOT_API_BASE,
  iconKey = '',
  redirectUrl = DEFAULT_GUIDE_URL,
  handlebarsTemplate = '',
}) {
  if (!slotId && !handlebarsTemplate) {
    throw new Error('生成签名链接需要提供 slotId 或 handlebarsTemplate');
  }
  const base = apiBase.replace(/\/+$/, '');
  const tpl = handlebarsTemplate || `{{slot id="${slotId}"}}`;

  const params = [];
  if (iconKey) {
    params.push(`k=${encodeURIComponent(iconKey)}`);
  }
  params.push(`t=${encodeURIComponent(tpl)}`);
  if (redirectUrl) {
    params.push(`u=${encodeURIComponent(redirectUrl)}`);
  }

  const directUrl = `${base}/?${params.join('&')}`;
  const editorUrl = `${base}/editor?${params.join('&')}`;
  return {
    directUrl,
    editorUrl,
    template: tpl,
    length: directUrl.length,
  };
}
