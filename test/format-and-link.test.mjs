import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_GUIDE_URL, SLOT_MAX_CHARS } from '../src/constants.mjs';
import { buildSignatureUrl, formatTokens, renderSignatureText } from '../src/format.mjs';
import { renderStudioHtml } from '../src/studio-html.mjs';

test('formatTokens formats small, K, M, and B ranges cleanly', () => {
  assert.equal(formatTokens(0), '0');
  assert.equal(formatTokens(999), '999');
  assert.equal(formatTokens(1250), '1.3K');
  assert.equal(formatTokens(250_000), '250K');
  assert.equal(formatTokens(1_250_000), '1.25M');
  assert.equal(formatTokens(18_420_000), '18.4M');
  assert.equal(formatTokens(256_000_000), '256M');
  assert.equal(formatTokens(1_500_000_000), '1.5B');
});

test('renderSignatureText supports {all}, spaced { all_tokens }, and 200-char clipping', () => {
  const summary = {
    totals: {
      today: { input: 1000, cache: 9000, output: 500, total: 10_500 },
      week: { input: 0, cache: 0, output: 0, total: 2_500_000 },
      month: { input: 0, cache: 0, output: 0, total: 18_400_000 },
      all: { input: 100_000, cache: 18_000_000, output: 300_000, total: 18_400_000 },
    },
    byTool: {
      'Codex CLI': { all: { total: 15_000_000 } },
      Antigravity: { all: { total: 3_400_000 } },
    },
  };

  const now = new Date(2026, 11, 2, 17, 5, 0);
  assert.equal(renderSignatureText(summary, { now }), '总计 tokens: 18.4M · 今日 10.5K');
  assert.equal(
    renderSignatureText(summary, { template: '总记 tokens: { all_tokens } ({updated})', now }),
    '总记 tokens: 18.4M (17:05)',
  );

  const longText = renderSignatureText(summary, {
    prefix: 'A'.repeat(250),
    now,
  });
  assert.equal([...longText].length, SLOT_MAX_CHARS);
  assert.ok(longText.endsWith('…'));
});

test('buildSignatureUrl and renderStudioHtml produce valid links and embeddable HTML5 block', () => {
  const slotId = '550e8400-e29b-41d4-a716-446655440000';
  const res = buildSignatureUrl({ slotId, iconKey: 'img_v3_test' });

  assert.equal(res.template, `{{slot id="${slotId}"}}`);
  assert.ok(res.directUrl.includes('k=img_v3_test'));
  assert.ok(res.directUrl.includes(`u=${encodeURIComponent(DEFAULT_GUIDE_URL)}`));

  const html = renderStudioHtml({ mode: 'feishu' });
  assert.ok(html.includes('<meta name="use-iframe" content="true">'));
  assert.ok(html.includes('<meta name="html-box-height-mode" content="auto">'));
  assert.ok(Buffer.byteLength(html, 'utf8') < 100 * 1024);
});
