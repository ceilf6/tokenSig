import http from 'node:http';
import { aggregateUsage } from './aggregator.mjs';
import { loadConfig, loadState, saveConfig, saveState } from './config.mjs';
import { DEFAULT_SYNC_INTERVAL_SECONDS, DEFAULT_UI_PORT } from './constants.mjs';
import { buildSignatureUrl, formatTokens, normalizeUnit, renderSignatureText } from './format.mjs';
import { resolveSlotsForDevice, syncWithMultiDeviceSlots } from './multi-device.mjs';
import { installSchedule } from './scheduler.mjs';
import { normalizeServerUrl } from './server-client.mjs';
import { checkWechatLoginStatus, getSlotInfo, requestWechatQrCode, updateSlot } from './slot-client.mjs';
import { renderStudioHtml } from './studio-html.mjs';

function sendJson(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(obj));
}

function readBodyJson(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) reject(new Error('Body too large'));
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

export async function startStudioServer({ cliScriptPath, port = DEFAULT_UI_PORT } = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url, `http://127.0.0.1:${port}`);

      if (req.method === 'GET' && urlObj.pathname === '/') {
        const config = loadConfig();
        const summary = await aggregateUsage(config);
        const curUnit = normalizeUnit(config.unit);
        const byTool = {};
        for (const [k, t] of Object.entries(summary.byTool)) {
          byTool[k] = {
            label: t.label,
            todayFmt: formatTokens(t.today.total, curUnit),
            monthFmt: formatTokens(t.month.total, curUnit),
            allFmt: formatTokens(t.all.total, curUnit),
          };
        }
        const buildVarsForUnit = (u) => {
          const toolParts = Object.entries(summary.byTool)
            .filter(([, b]) => b.all.total > 0)
            .sort((a, b) => b[1].all.total - a[1].all.total)
            .map(([name, b]) => `${name.replace(/ CLI$/, '')} ${formatTokens(b.all.total, u)}`);
          return {
            today: formatTokens(summary.totals.today.total, u),
            week: formatTokens(summary.totals.week.total, u),
            month: formatTokens(summary.totals.month.total, u),
            all: formatTokens(summary.totals.all.total, u),
            tools: toolParts.join(' / ') || '0',
            updated: new Date().toTimeString().slice(0, 5),
          };
        };

        const html = renderStudioHtml({
          mode: 'local',
          initialState: {
            config: {
              provider: config.provider || 'garyyang',
              serverUrl: config.serverUrl || '',
              signatureUrl: config.signatureUrl || '',
              template: config.template,
              unit: curUnit,
              iconKey: config.iconKey,
              redirectUrl: config.redirectUrl,
              slotId: config.slotId,
              nickname: config.nickname,
            },
            varsByUnit: {
              en: buildVarsForUnit('en'),
              zh: buildVarsForUnit('zh'),
            },
            byTool,
          },
        });
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }

      if (req.method === 'POST' && urlObj.pathname === '/api/login/qrcode') {
        const config = loadConfig();
        const qr = await requestWechatQrCode(config.apiBase);
        sendJson(res, 200, { ok: true, ...qr });
        return;
      }

      if (req.method === 'GET' && urlObj.pathname === '/api/login/check') {
        const sceneId = urlObj.searchParams.get('sceneId');
        const config = loadConfig();
        const status = await checkWechatLoginStatus(config.apiBase, sceneId);
        if (status.status === 'confirmed') {
          config.credential = status.credential;
          config.nickname = status.user?.nickname || '';
          config.slotIds = status.user?.slotIds || [];
          const info = await getSlotInfo(config.apiBase, config.credential);
          const resolved = resolveSlotsForDevice(info.slots || [], config);
          if (resolved.displaySlotId) config.slotId = resolved.displaySlotId;
          if (resolved.deviceId) config.deviceId = resolved.deviceId;
          if (resolved.deviceSlotId) config.deviceSlotId = resolved.deviceSlotId;
          saveConfig(config);
          sendJson(res, 200, {
            ok: true,
            status: 'confirmed',
            slotId: config.slotId,
            nickname: config.nickname,
          });
          return;
        }
        sendJson(res, 200, { ok: true, status: status.status });
        return;
      }

      if (req.method === 'POST' && urlObj.pathname === '/api/apply') {
        const body = await readBodyJson(req);
        const config = loadConfig();

        if (config.provider === 'server') {
          let configPageUrl = '/tokensig';
          try {
            if (config.serverUrl) {
              configPageUrl = `${normalizeServerUrl(config.serverUrl)}/tokensig`;
            }
          } catch {
            // Keep relative fallback if serverUrl is unset or malformed.
          }
          sendJson(res, 400, {
            ok: false,
            error: `当前已切换至自建服务端模式，请前往网页配置页修改签名样式与跳转链接：${configPageUrl}`,
            configPageUrl,
            signatureUrl: config.signatureUrl || '',
          });
          return;
        }

        if (typeof body.template === 'string' && body.template.trim()) {
          config.template = body.template.trim();
        }
        if (typeof body.unit === 'string') {
          config.unit = normalizeUnit(body.unit);
        }
        if (typeof body.iconKey === 'string') {
          config.iconKey = body.iconKey.trim();
        }
        if (typeof body.redirectUrl === 'string') {
          config.redirectUrl = body.redirectUrl.trim();
        }
        saveConfig(config);

        if (!config.credential || !config.slotId) {
          sendJson(res, 400, { ok: false, error: '请先扫码绑定微信槽位' });
          return;
        }

        const summary = await aggregateUsage(config);
        const state = loadState();
        let text = renderSignatureText(summary, config);

        if (config.multiDevice !== false) {
          const info = await getSlotInfo(config.apiBase, config.credential);
          const res = await syncWithMultiDeviceSlots({
            config,
            state,
            localSummary: summary,
            slots: info.slots || [],
            renderText: renderSignatureText,
            updateSlotFn: (slotId, val) => updateSlot(config.apiBase, config.credential, slotId, val),
            force: true,
          });
          if (
            config.slotId !== res.resolved.displaySlotId ||
            config.deviceSlotId !== res.resolved.deviceSlotId ||
            config.deviceId !== res.resolved.deviceId
          ) {
            config.slotId = res.resolved.displaySlotId;
            config.deviceSlotId = res.resolved.deviceSlotId;
            config.deviceId = res.resolved.deviceId;
            saveConfig(config);
          }
          text = res.displayText;
          saveState({ ...state, ...res.nextStatePatch });
        } else {
          await updateSlot(config.apiBase, config.credential, config.slotId, text);
          saveState({
            ...state,
            lastValue: text,
            lastSyncedAt: new Date().toISOString(),
            lastError: null,
          });
        }

        try {
          installSchedule({
            cliScriptPath,
            intervalSeconds: config.intervalSeconds || DEFAULT_SYNC_INTERVAL_SECONDS,
          });
        } catch {
          // Non-fatal if scheduler cannot be registered on Windows.
        }

        const link = buildSignatureUrl({
          slotId: config.slotId,
          apiBase: config.apiBase,
          iconKey: config.iconKey,
          redirectUrl: config.redirectUrl,
        });
        sendJson(res, 200, { ok: true, text, directUrl: link.directUrl });
        return;
      }

      sendJson(res, 404, { ok: false, error: 'Not found' });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });

  return { server, url: `http://127.0.0.1:${port}` };
}
