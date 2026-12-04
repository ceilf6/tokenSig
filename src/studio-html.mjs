import { DEFAULT_GUIDE_URL, DEFAULT_ICON_KEY, DEFAULT_REPO_URL, DEFAULT_TEMPLATE, TEMPLATE_PRESETS } from './constants.mjs';
import { ICON_GROUPS } from './icons.mjs';

export function renderStudioHtml({ mode = 'feishu', initialState = null } = {}) {
  const payload = {
    mode,
    repoUrl: DEFAULT_REPO_URL,
    defaultGuideUrl: DEFAULT_GUIDE_URL,
    defaultIconKey: DEFAULT_ICON_KEY,
    defaultTemplate: DEFAULT_TEMPLATE,
    presets: TEMPLATE_PRESETS,
    iconGroups: ICON_GROUPS,
    initial: initialState,
  };

  const safeJson = JSON.stringify(payload).replace(/<\//g, '<\\/');

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="use-iframe" content="true">
  <meta name="html-box-height-mode" content="auto">
  <meta name="description" content="tokenSig 飞书动态 Token 签名可视化操作框：挑选动图图标、编辑文案模板并一键启用">
  <title>tokenSig 签名配置台</title>
  <style>
    :root {
      --bg: #ffffff;
      --panel: #f7f8fa;
      --border: #e5e6eb;
      --border-strong: #d0d3d6;
      --text: #1f2329;
      --muted: #646a73;
      --subtle: #8f959e;
      --blue: #1456f0;
      --blue-hover: #3370ff;
      --blue-soft: #ebf2ff;
      --green: #00b42a;
      --radius: 12px;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: ${mode === 'local' ? '24px 16px' : '4px 0'};
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      color: var(--text);
      background: ${mode === 'local' ? '#f2f3f5' : 'transparent'};
      line-height: 1.5;
    }
    .studio-shell {
      width: 100%;
      max-width: ${mode === 'local' ? '920px' : '100%'};
      margin: 0 auto;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 16px;
      box-shadow: ${mode === 'local' ? '0 8px 28px rgba(31,35,41,0.06)' : '0 2px 10px rgba(31,35,41,0.04)'};
    }
    .studio-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.25fr) minmax(260px, 0.9fr);
      gap: 16px;
      align-items: start;
    }
    @media (max-width: 680px) {
      .studio-grid { grid-template-columns: 1fr; }
    }
    .form-row {
      display: grid;
      grid-template-columns: 68px minmax(0, 1fr);
      gap: 10px;
      align-items: center;
      margin-bottom: 10px;
    }
    .form-label {
      font-size: 13px;
      font-weight: 500;
      color: var(--muted);
    }
    .input-wrap {
      position: relative;
      display: flex;
      align-items: center;
    }
    .text-input {
      width: 100%;
      padding: 8px 30px 8px 11px;
      font-size: 13px;
      color: var(--text);
      background: var(--panel);
      border: 1px solid transparent;
      border-radius: 8px;
      outline: none;
      transition: border-color 0.15s, background 0.15s;
    }
    .text-input:focus {
      background: #fff;
      border-color: var(--blue);
      box-shadow: 0 0 0 2px rgba(20, 86, 240, 0.12);
    }
    .clear-btn {
      position: absolute;
      right: 7px;
      width: 18px;
      height: 18px;
      border: none;
      border-radius: 50%;
      background: #c9cdd4;
      color: #fff;
      font-size: 12px;
      line-height: 1;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0;
    }
    .clear-btn:hover { background: #86909c; }
    .var-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin: -2px 0 12px 78px;
    }
    @media (max-width: 680px) {
      .var-bar { margin-left: 0; }
    }
    .var-chip {
      padding: 2px 8px;
      font-size: 11.5px;
      color: var(--blue);
      background: var(--blue-soft);
      border: 1px solid rgba(20, 86, 240, 0.18);
      border-radius: 999px;
      cursor: pointer;
      user-select: none;
      transition: background 0.15s;
    }
    .var-chip:hover { background: #dce8ff; }

    .tabs {
      display: flex;
      gap: 18px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 10px;
      padding: 0 2px;
    }
    .tab-btn {
      padding: 7px 2px;
      font-size: 13px;
      font-weight: 500;
      color: var(--muted);
      background: none;
      border: none;
      border-bottom: 2px solid transparent;
      cursor: pointer;
      margin-bottom: -1px;
    }
    .tab-btn.active {
      color: var(--blue);
      border-bottom-color: var(--blue);
    }
    .scroll-box {
      height: 250px;
      overflow-y: auto;
      padding-right: 4px;
    }
    .group-title {
      display: inline-block;
      font-size: 12px;
      font-weight: 600;
      color: var(--blue);
      background: var(--blue-soft);
      padding: 2px 8px;
      border-radius: 5px;
      margin: 8px 0 6px;
    }
    .icon-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 8px;
    }
    .icon-cell {
      width: 34px;
      height: 34px;
      border-radius: 7px;
      border: 1px solid transparent;
      background: var(--panel);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 4px;
      transition: all 0.12s;
    }
    .icon-cell:hover {
      background: var(--blue-soft);
      border-color: rgba(20, 86, 240, 0.3);
    }
    .icon-cell.selected {
      background: var(--blue-soft);
      border-color: var(--blue);
      box-shadow: 0 0 0 1px var(--blue);
    }
    .feishu-tint {
      width: 20px;
      height: 20px;
      object-fit: contain;
      /* Matches Feishu client blue link-preview icon mask while preserving GIF animation */
      filter: brightness(0) saturate(100%) invert(24%) sepia(93%) saturate(3589%) hue-rotate(218deg) brightness(96%) contrast(98%);
    }
    .preset-list {
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .preset-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      padding: 8px 11px;
      border-radius: 8px;
      background: var(--panel);
      border: 1px solid transparent;
      cursor: pointer;
      text-align: left;
      font-size: 12.5px;
    }
    .preset-item:hover {
      border-color: var(--blue);
      background: var(--blue-soft);
    }
    .preset-name {
      font-weight: 600;
      color: var(--text);
      white-space: nowrap;
    }
    .preset-val {
      color: var(--muted);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* Right column: Feishu profile card preview */
    .profile-card {
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
      background: #fff;
    }
    .card-banner {
      height: 92px;
      background: linear-gradient(165deg, #2b5876 0%, #4e4376 45%, #6a93cb 100%);
      position: relative;
      overflow: hidden;
    }
    .card-banner svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    .card-body {
      padding: 0 16px 16px;
      position: relative;
    }
    .avatar-ring {
      width: 58px;
      height: 58px;
      border-radius: 50%;
      background: #fff;
      padding: 3px;
      margin-top: -29px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.08);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .user-name {
      margin-top: 8px;
      font-size: 16px;
      font-weight: 600;
      color: var(--text);
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .sig-preview-line {
      margin-top: 6px;
      min-height: 24px;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 7px;
      margin-left: -7px;
      border-radius: 6px;
      color: var(--blue);
      font-size: 13px;
      text-decoration: none;
      cursor: pointer;
      transition: background 0.15s;
      word-break: break-all;
    }
    .sig-preview-line:hover {
      background: var(--blue-soft);
    }
    .sig-preview-line img {
      width: 17px;
      height: 17px;
      flex-shrink: 0;
    }
    .action-btn {
      margin-top: 12px;
      width: 100%;
      padding: 9px 14px;
      border-radius: 8px;
      border: 1px solid transparent;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      transition: all 0.15s;
    }
    .btn-primary {
      background: var(--blue);
      color: #fff;
    }
    .btn-primary:hover { background: var(--blue-hover); }
    .btn-secondary {
      margin-top: 8px;
      background: var(--panel);
      color: var(--text);
      border-color: var(--border);
      font-weight: 500;
    }
    .btn-secondary:hover { background: #eef0f4; }
    .cmd-box {
      margin-top: 10px;
      background: #1e222a;
      color: #e6edf3;
      border-radius: 8px;
      padding: 8px 10px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11.5px;
      line-height: 1.45;
      word-break: break-all;
      max-height: 82px;
      overflow-y: auto;
      user-select: all;
    }
    .mode-switch {
      display: flex;
      gap: 6px;
      margin-top: 10px;
    }
    .mini-pill {
      flex: 1;
      padding: 4px 6px;
      font-size: 11.5px;
      text-align: center;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--panel);
      color: var(--muted);
      cursor: pointer;
    }
    .mini-pill.active {
      background: var(--blue-soft);
      border-color: var(--blue);
      color: var(--blue);
      font-weight: 600;
    }
    .status-banner {
      margin-top: 10px;
      padding: 8px 10px;
      border-radius: 8px;
      background: var(--blue-soft);
      color: #1d39c4;
      font-size: 12px;
      line-height: 1.45;
    }
    .qr-box {
      margin-top: 10px;
      padding: 10px;
      border: 1px dashed var(--blue);
      border-radius: 8px;
      text-align: center;
      background: #fafcff;
    }
    .qr-box img {
      width: 156px;
      height: 156px;
      border-radius: 6px;
      margin: 6px auto;
      display: block;
    }
    .stats-mini-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
    }
    .stats-mini-table th, .stats-mini-table td {
      padding: 6px 8px;
      border-bottom: 1px solid var(--border);
      text-align: left;
    }
    .stats-mini-table th { color: var(--muted); font-weight: 500; }
  </style>
</head>
<body>
  <div class="studio-shell">
    <div class="studio-grid">
      <!-- Left: Controls -->
      <div>
        <div class="form-row">
          <div class="form-label">跳转目标</div>
          <div class="input-wrap">
            <input id="urlInput" class="text-input" type="text" placeholder="点击签名跳转的文档链接" />
            <button class="clear-btn" title="清空" onclick="setField('urlInput','')">×</button>
          </div>
        </div>

        <div class="form-row">
          <div class="form-label">签名文案</div>
          <div class="input-wrap">
            <input id="tplInput" class="text-input" type="text" placeholder="例如：总计 tokens: {all}" />
            <button class="clear-btn" title="恢复默认" onclick="setField('tplInput', DATA.defaultTemplate)">×</button>
          </div>
        </div>

        <div class="var-bar">
          <span class="var-chip" onclick="insertVar('{all}')">+ 累计 {all}</span>
          <span class="var-chip" onclick="insertVar('{today}')">+ 今日 {today}</span>
          <span class="var-chip" onclick="insertVar('{month}')">+ 本月 {month}</span>
          <span class="var-chip" onclick="insertVar('{week}')">+ 7天 {week}</span>
          <span class="var-chip" onclick="insertVar('{tools}')">+ 工具 {tools}</span>
          <span class="var-chip" onclick="insertVar('{updated}')">+ 时间 {updated}</span>
        </div>

        <div class="form-row">
          <div class="form-label">数字单位</div>
          <div class="mode-switch" style="margin-top:0">
            <button id="unit-en" type="button" class="mini-pill" onclick="setUnit('en')">K / M / B</button>
            <button id="unit-zh" type="button" class="mini-pill" onclick="setUnit('zh')">万 / 亿</button>
          </div>
        </div>

        <div class="form-row">
          <div class="form-label">图标过滤</div>
          <div class="input-wrap">
            <input id="filterInput" class="text-input" type="text" placeholder="搜索图标（如：奥特曼 / 666 / 牛 / 啤酒）" oninput="renderIcons()" />
            <button class="clear-btn" title="清空" onclick="setField('filterInput','');renderIcons()">×</button>
          </div>
        </div>

        <div class="tabs">
          <button id="tab-icons" class="tab-btn active" onclick="switchTab('icons')">动图图标</button>
          <button id="tab-presets" class="tab-btn" onclick="switchTab('presets')">文案预设</button>
          ${mode === 'local' ? '<button id="tab-stats" class="tab-btn" onclick="switchTab(\'stats\')">本机统计</button>' : ''}
        </div>

        <div id="pane-icons" class="scroll-box"></div>
        <div id="pane-presets" class="scroll-box" style="display:none"></div>
        ${mode === 'local' ? '<div id="pane-stats" class="scroll-box" style="display:none"></div>' : ''}
      </div>

      <!-- Right: Live Feishu Card Preview -->
      <div>
        <div class="profile-card">
          <div class="card-banner">
            <svg viewBox="0 0 400 110" preserveAspectRatio="none">
              <defs>
                <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#8ab6d6"/>
                  <stop offset="65%" stop-color="#c5dced"/>
                  <stop offset="100%" stop-color="#5b84a8"/>
                </linearGradient>
              </defs>
              <rect width="400" height="110" fill="url(#sky)"/>
              <polygon points="0,80 75,38 155,75 240,28 335,68 400,42 400,110 0,110" fill="#46698a" opacity="0.55"/>
              <polygon points="40,86 135,45 225,84 310,46 400,82 400,110 0,110" fill="#2c4a67" opacity="0.72"/>
              <rect y="84" width="400" height="26" fill="#3a668c" opacity="0.65"/>
            </svg>
          </div>
          <div class="card-body">
            <div class="avatar-ring">
              <svg width="46" height="46" viewBox="0 0 48 48" fill="none">
                <circle cx="24" cy="24" r="24" fill="#eef3ff"/>
                <path d="M12 15.5c0-1 .9-1.7 1.8-1.3l13.6 5.9c1.2.5 2 1.7 2 3v9.8L14.3 25c-1.4-.7-2.3-2.2-2.3-3.8v-5.7Z" fill="#00d6b9"/>
                <path d="M36 21.5c0-1-.9-1.7-1.8-1.3l-15.4 6.8v7.4c0 1.4 1.3 2.4 2.7 1.9l12.3-4.7c1.3-.5 2.2-1.8 2.2-3.2v-6.9Z" fill="#3370ff"/>
              </svg>
            </div>
            <div class="user-name" id="previewNickname">飞书用户</div>

            <a id="previewLink" class="sig-preview-line" target="_blank" rel="noopener">
              <span id="previewIconSlot"></span>
              <span id="previewTextSlot"></span>
            </a>

            <div id="actionArea"></div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <script>
    const DATA = ${safeJson};
    const DEFAULT_LINK_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" style="flex-shrink:0"><path d="M18.85 2.7a5.04 5.04 0 0 0-7.1.97L8.97 7.37a4.78 4.78 0 0 0 .96 6.7l.97.73a1 1 0 0 0 1.2-1.6l-.97-.73a2.78 2.78 0 0 1-.56-3.9l2.78-3.7a3.04 3.04 0 1 1 4.8 3.72l-1.43 1.79a1 1 0 1 0 1.56 1.25l1.43-1.79a5.04 5.04 0 0 0-.86-7.14Z" fill="currentColor"/><path d="M5.15 21.3a5.04 5.04 0 0 0 7.1-.97l2.78-3.7a4.78 4.78 0 0 0-.96-6.7L13.1 9.2a1 1 0 0 0-1.2 1.6l.97.73a2.78 2.78 0 0 1 .56 3.9l-2.78 3.7a3.04 3.04 0 1 1-4.8-3.72l1.43-1.79a1 1 0 0 0-1.56-1.25l-1.43 1.79a5.04 5.04 0 0 0 .86 7.14Z" fill="currentColor"/></svg>';

    let state = {
      iconKey: (DATA.initial && DATA.initial.config && DATA.initial.config.iconKey !== undefined)
        ? DATA.initial.config.iconKey
        : DATA.defaultIconKey,
      template: (DATA.initial && DATA.initial.config && DATA.initial.config.template) || DATA.defaultTemplate,
      unit: (DATA.initial && DATA.initial.config && DATA.initial.config.unit) || 'en',
      redirectUrl: (DATA.initial && DATA.initial.config && DATA.initial.config.redirectUrl !== undefined)
        ? DATA.initial.config.redirectUrl
        : DATA.defaultGuideUrl,
      cmdMode: 'init',
      varsByUnit: (DATA.initial && DATA.initial.varsByUnit) || {
        en: {
          today: '26.4M',
          week: '89.5M',
          month: '177M',
          all: '177M',
          tools: 'Claude Code 89.5M / Codex 44.6M',
          updated: new Date().toTimeString().slice(0, 5),
        },
        zh: {
          today: '2640万',
          week: '8950万',
          month: '1.77亿',
          all: '1.77亿',
          tools: 'Claude Code 8950万 / Codex 4460万',
          updated: new Date().toTimeString().slice(0, 5),
        },
      },
      boundSlotId: (DATA.initial && DATA.initial.config && DATA.initial.config.slotId) || '',
      nickname: (DATA.initial && DATA.initial.config && DATA.initial.config.nickname) || '',
      sceneId: '',
    };

    function imgUrl(k) {
      return 'https://open.feishu.cn/open-apis/block-kit/image/' + encodeURIComponent(k);
    }

    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function shellQuote(s) {
      return '"' + String(s).replace(/(["\\\\\`$])/g, '\\\\$1') + '"';
    }

    function formatPreview(tpl) {
      const v = state.varsByUnit[state.unit] || state.varsByUnit.en;
      const map = {
        today: v.today, today_tokens: v.today,
        week: v.week, week_tokens: v.week,
        month: v.month, month_tokens: v.month,
        all: v.all, all_tokens: v.all, total: v.all, total_tokens: v.all,
        tools: v.tools,
        updated: v.updated,
      };
      return (tpl || '').replace(/\\{\\s*([a-z0-9_]+)\\s*\\}/gi, (m, k) => {
        const lk = k.toLowerCase();
        return Object.prototype.hasOwnProperty.call(map, lk) ? map[lk] : m;
      }).trim() || ' ';
    }

    function setField(id, val) {
      const el = document.getElementById(id);
      el.value = val;
      syncFromInputs();
    }

    function insertVar(token) {
      const el = document.getElementById('tplInput');
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? el.value.length;
      el.value = el.value.slice(0, start) + token + el.value.slice(end);
      el.focus();
      el.selectionStart = el.selectionEnd = start + token.length;
      syncFromInputs();
    }

    function switchTab(tab) {
      ['icons', 'presets', 'stats'].forEach((t) => {
        const btn = document.getElementById('tab-' + t);
        const pane = document.getElementById('pane-' + t);
        if (btn) btn.classList.toggle('active', t === tab);
        if (pane) pane.style.display = t === tab ? 'block' : 'none';
      });
    }

    function renderIcons() {
      const q = (document.getElementById('filterInput').value || '').trim().toLowerCase();
      const pane = document.getElementById('pane-icons');
      let html = '<div class="group-title">基础图标</div><div class="icon-grid">';
      html += '<button type="button" class="icon-cell ' + (state.iconKey === '' ? 'selected' : '') + '" title="默认飞书链接图标" onclick="pickIcon(\\'\\')">' + DEFAULT_LINK_SVG + '</button>';
      html += '</div>';

      for (const g of DATA.iconGroups) {
        const list = q ? g.images.filter((i) => (i.d || '').toLowerCase().includes(q) || i.k.toLowerCase().includes(q)) : g.images;
        if (!list.length) continue;
        html += '<div class="group-title">' + escapeHtml(g.name) + '</div><div class="icon-grid">';
        for (const item of list) {
          const sel = state.iconKey === item.k ? 'selected' : '';
          html += '<button type="button" class="icon-cell ' + sel + '" title="' + escapeHtml(item.d || item.k) + '" onclick="pickIcon(\\'' + item.k + '\\')">' +
            '<img class="feishu-tint" loading="lazy" src="' + imgUrl(item.k) + '" alt="" />' +
          '</button>';
        }
        html += '</div>';
      }
      pane.innerHTML = html;
    }

    function renderPresets() {
      const pane = document.getElementById('pane-presets');
      pane.innerHTML = '<div class="preset-list">' + DATA.presets.map((p) =>
        '<button type="button" class="preset-item" onclick="applyPreset(' + JSON.stringify(p.value).replace(/"/g, '&quot;') + ')">' +
          '<span class="preset-name">' + escapeHtml(p.name) + '</span>' +
          '<span class="preset-val">' + escapeHtml(p.value) + '</span>' +
        '</button>'
      ).join('') + '</div>';
    }

    function renderStatsPane() {
      const pane = document.getElementById('pane-stats');
      if (!pane || !DATA.initial || !DATA.initial.byTool) return;
      const tools = Object.values(DATA.initial.byTool);
      pane.innerHTML = '<table class="stats-mini-table"><thead><tr><th>AI 工具</th><th>今日</th><th>本月</th><th>累计</th></tr></thead><tbody>' +
        tools.map((t) => '<tr><td>' + escapeHtml(t.label) + '</td><td>' + escapeHtml(t.todayFmt) + '</td><td>' + escapeHtml(t.monthFmt) + '</td><td><b>' + escapeHtml(t.allFmt) + '</b></td></tr>').join('') +
      '</tbody></table>';
    }

    function pickIcon(k) {
      state.iconKey = k;
      renderIcons();
      updatePreview();
    }

    function applyPreset(val) {
      document.getElementById('tplInput').value = val;
      syncFromInputs();
    }

    function syncFromInputs() {
      state.redirectUrl = document.getElementById('urlInput').value.trim();
      state.template = document.getElementById('tplInput').value;
      updatePreview();
    }

    function buildCliCommand() {
      const iconFlag = state.iconKey ? ' --icon ' + shellQuote(state.iconKey) : ' --icon ""';
      const unitFlag = state.unit === 'zh' ? ' --unit zh' : '';
      const urlFlag = state.redirectUrl ? ' --url ' + shellQuote(state.redirectUrl) : '';
      if (state.cmdMode === 'set') {
        return 'cd ~/tokensig && node ./bin/tokensig.mjs set ' + shellQuote(state.template) + iconFlag + unitFlag + urlFlag;
      }
      return 'git clone ' + DATA.repoUrl + ' ~/tokensig && cd ~/tokensig && node ./bin/tokensig.mjs init --template ' + shellQuote(state.template) + iconFlag + unitFlag + urlFlag;
    }

    function setUnit(u) {
      state.unit = u === 'zh' ? 'zh' : 'en';
      updatePreview();
    }

    async function copyText(text, btnEl, okLabel) {
      let copied = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          copied = true;
        }
      } catch {}
      if (!copied) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { copied = document.execCommand('copy'); } catch {}
        document.body.removeChild(ta);
      }
      if (btnEl) {
        const old = btnEl.textContent;
        btnEl.textContent = copied ? (okLabel || '✅ 已复制！粘贴到终端运行即可') : '请手动全选下方代码块复制';
        setTimeout(() => { btnEl.textContent = old; }, 2200);
      }
    }

    async function startLocalQr() {
      const box = document.getElementById('qrContainer');
      box.innerHTML = '<div class="qr-box">正在获取微信登录二维码...</div>';
      const res = await fetch('/api/login/qrcode', { method: 'POST' }).then((r) => r.json());
      if (!res.ok) {
        box.innerHTML = '<div class="qr-box" style="color:#d03050">' + escapeHtml(res.error || '获取失败') + '</div>';
        return;
      }
      state.sceneId = res.sceneId;
      box.innerHTML = '<div class="qr-box">' +
        '<div style="font-size:12px;font-weight:600">用微信扫码绑定动态签名槽位</div>' +
        '<img src="' + escapeHtml(res.qrcodeUrl) + '" alt="WeChat QR" />' +
        '<button type="button" class="action-btn btn-primary" style="margin-top:6px" onclick="confirmLocalQr(this)">我已扫码，点击确认</button>' +
      '</div>';
    }

    async function confirmLocalQr(btn) {
      btn.textContent = '正在检查登录状态...';
      const res = await fetch('/api/login/check?sceneId=' + encodeURIComponent(state.sceneId)).then((r) => r.json());
      if (res.status === 'confirmed') {
        state.boundSlotId = res.slotId;
        state.nickname = res.nickname || '';
        updatePreview();
      } else {
        btn.textContent = '尚未确认（状态: ' + res.status + '），点此重试';
      }
    }

    async function saveAndCopyLocal(btn) {
      const orig = btn.textContent;
      btn.textContent = '正在同步并开启每 5 分钟刷新...';
      const res = await fetch('/api/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          template: state.template,
          unit: state.unit,
          iconKey: state.iconKey,
          redirectUrl: state.redirectUrl,
        }),
      }).then((r) => r.json());
      if (!res.ok) {
        btn.textContent = '❌ ' + (res.error || '保存失败');
        setTimeout(() => { btn.textContent = orig; }, 2600);
        return;
      }
      await copyText(res.directUrl, btn, '✅ 已复制飞书签名！去飞书粘贴即可');
      const box = document.getElementById('localUrlBox');
      if (box) box.textContent = res.directUrl;
    }

    function setCmdMode(m) {
      state.cmdMode = m;
      updatePreview();
    }

    function updatePreview() {
      const enBtn = document.getElementById('unit-en');
      const zhBtn = document.getElementById('unit-zh');
      if (enBtn) enBtn.classList.toggle('active', state.unit !== 'zh');
      if (zhBtn) zhBtn.classList.toggle('active', state.unit === 'zh');

      document.getElementById('previewNickname').textContent = state.nickname || '飞书用户';
      const iconSlot = document.getElementById('previewIconSlot');
      iconSlot.innerHTML = state.iconKey
        ? '<img class="feishu-tint" src="' + imgUrl(state.iconKey) + '" alt="" />'
        : DEFAULT_LINK_SVG;
      document.getElementById('previewTextSlot').textContent = formatPreview(state.template);
      const link = document.getElementById('previewLink');
      link.href = state.redirectUrl || DATA.defaultGuideUrl;

      const area = document.getElementById('actionArea');
      if (DATA.mode === 'local') {
        if (!state.boundSlotId) {
          area.innerHTML =
            '<button type="button" class="action-btn btn-primary" onclick="startLocalQr()">🔐 第一步：微信扫码绑定槽位</button>' +
            '<div id="qrContainer"></div>';
        } else {
          area.innerHTML =
            '<button type="button" class="action-btn btn-primary" onclick="saveAndCopyLocal(this)">📋 保存同步并复制飞书签名</button>' +
            '<div class="status-banner">✅ 已绑定槽位，点击上方按钮自动开启每 5 分钟后台刷新并复制签名链接：</div>' +
            '<div id="localUrlBox" class="cmd-box">点击上方按钮生成签名链接</div>';
        }
      } else {
        const cmd = buildCliCommand();
        area.innerHTML =
          '<div class="mode-switch">' +
            '<button type="button" class="mini-pill ' + (state.cmdMode === 'init' ? 'active' : '') + '" onclick="setCmdMode(\\'init\\')">首次安装启用</button>' +
            '<button type="button" class="mini-pill ' + (state.cmdMode === 'set' ? 'active' : '') + '" onclick="setCmdMode(\\'set\\')">已装过 · 改配置</button>' +
          '</div>' +
          '<button type="button" class="action-btn btn-primary" onclick="copyText(buildCliCommand(), this)">📋 复制上方效果的一键命令</button>' +
          '<div class="cmd-box" id="cmdPreview">' + escapeHtml(cmd) + '</div>' +
          '<div class="status-banner">💡 选好喜欢的动图与文案后，复制上方命令到终端回车：扫一次码即自动把飞书签名链接复制到剪贴板，并开启每 5 分钟自动刷新。</div>';
      }
    }

    document.getElementById('urlInput').value = state.redirectUrl;
    document.getElementById('tplInput').value = state.template;
    document.getElementById('urlInput').addEventListener('input', syncFromInputs);
    document.getElementById('tplInput').addEventListener('input', syncFromInputs);

    renderIcons();
    renderPresets();
    renderStatsPane();
    updatePreview();
  </script>
</body>
</html>`;
}
