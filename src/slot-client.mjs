import { DEFAULT_SLOT_API_BASE, SLOT_MAX_CHARS } from './constants.mjs';

async function requestJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'User-Agent': 'feishu-token-signature/1.0',
      ...(options.headers || {}),
    },
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }

  if (!res.ok) {
    const errCode = json?.error || json?.message || res.statusText;
    const err = new Error(`HTTP ${res.status}: ${errCode}`);
    err.status = res.status;
    err.body = json;
    throw err;
  }
  return json;
}

export async function requestWechatQrCode(apiBase = DEFAULT_SLOT_API_BASE) {
  const base = apiBase.replace(/\/+$/, '');
  return requestJson(`${base}/api/slot/wechat/qrcode`, {
    method: 'POST',
  });
}

export async function checkWechatLoginStatus(apiBase = DEFAULT_SLOT_API_BASE, sceneId) {
  const base = apiBase.replace(/\/+$/, '');
  const url = `${base}/api/slot/wechat/login-status?sceneId=${encodeURIComponent(sceneId)}`;
  return requestJson(url, { method: 'GET' });
}

export async function getSlotInfo(apiBase = DEFAULT_SLOT_API_BASE, credential) {
  const base = apiBase.replace(/\/+$/, '');
  return requestJson(`${base}/api/slot/info`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${credential}`,
    },
  });
}

export async function updateSlot(apiBase = DEFAULT_SLOT_API_BASE, credential, slotId, value) {
  const base = apiBase.replace(/\/+$/, '');
  const clipped =
    [...value].length > SLOT_MAX_CHARS
      ? `${[...value].slice(0, SLOT_MAX_CHARS - 1).join('')}…`
      : value;

  return requestJson(`${base}/api/slot/update`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${credential}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ slotId, value: clipped }),
  });
}

export async function resetCredential(apiBase = DEFAULT_SLOT_API_BASE, credential) {
  const base = apiBase.replace(/\/+$/, '');
  return requestJson(`${base}/api/slot/reset`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${credential}`,
    },
  });
}

export async function pushWebhook(webhookUrl, headers = {}, payload = {}) {
  return requestJson(webhookUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(payload),
  });
}
