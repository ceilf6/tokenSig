import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SYNC_INTERVAL_SECONDS, getLogDir, LAUNCHD_LABEL } from './constants.mjs';

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function getLaunchdPlistPath() {
  return path.join(os.homedir(), 'Library', 'LaunchAgents', `${LAUNCHD_LABEL}.plist`);
}

export function buildLaunchdPlist({
  nodePath = process.execPath,
  cliScriptPath,
  intervalSeconds = DEFAULT_SYNC_INTERVAL_SECONDS,
}) {
  const logDir = getLogDir();
  const stdoutLog = path.join(logDir, 'sync.out.log');
  const stderrLog = path.join(logDir, 'sync.err.log');
  const envPath = process.env.PATH || '/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin';

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${escapeXml(LAUNCHD_LABEL)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${escapeXml(nodePath)}</string>
    <string>${escapeXml(cliScriptPath)}</string>
    <string>sync</string>
  </array>
  <key>StartInterval</key>
  <integer>${Math.max(60, Math.round(intervalSeconds))}</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${escapeXml(envPath)}</string>
    <key>HOME</key>
    <string>${escapeXml(os.homedir())}</string>
    <key>NODE_USE_ENV_PROXY</key>
    <string>1</string>
  </dict>
  <key>StandardOutPath</key>
  <string>${escapeXml(stdoutLog)}</string>
  <key>StandardErrorPath</key>
  <string>${escapeXml(stderrLog)}</string>
</dict>
</plist>
`;
}

export function installSchedule({ cliScriptPath, intervalSeconds = DEFAULT_SYNC_INTERVAL_SECONDS }) {
  const logDir = getLogDir();
  fs.mkdirSync(logDir, { recursive: true });

  if (process.platform === 'darwin') {
    const plistPath = getLaunchdPlistPath();
    fs.mkdirSync(path.dirname(plistPath), { recursive: true });
    fs.writeFileSync(
      plistPath,
      buildLaunchdPlist({ cliScriptPath, intervalSeconds }),
      'utf8',
    );

    const uid = typeof process.getuid === 'function' ? process.getuid() : '';
    try {
      execFileSync('launchctl', ['bootout', `gui/${uid}`, plistPath], { stdio: 'ignore' });
    } catch {
      // Not previously loaded.
    }
    execFileSync('launchctl', ['bootstrap', `gui/${uid}`, plistPath], { stdio: 'pipe' });
    return { platform: 'darwin', plistPath, intervalSeconds };
  }

  if (process.platform === 'linux') {
    const minutes = Math.max(1, Math.round(intervalSeconds / 60));
    const marker = '# feishu-token-sig-sync';
    const logPath = path.join(logDir, 'sync.out.log');
    const cronLine = `*/${minutes} * * * * "${process.execPath}" "${cliScriptPath}" sync >> "${logPath}" 2>&1 ${marker}`;

    let existing = '';
    try {
      existing = execFileSync('crontab', ['-l'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      existing = '';
    }
    const filtered = existing
      .split('\n')
      .filter((line) => line.trim() && !line.includes(marker));
    filtered.push(cronLine);

    execFileSync('crontab', ['-'], {
      input: filtered.join('\n') + '\n',
      stdio: ['pipe', 'ignore', 'pipe'],
    });
    return { platform: 'linux', cronLine, intervalSeconds: minutes * 60 };
  }

  const minutes = Math.max(1, Math.round(intervalSeconds / 60));
  return {
    platform: process.platform,
    manualCommand: `schtasks /Create /SC MINUTE /MO ${minutes} /TN "FeishuTokenSigSync" /TR "\\"${process.execPath}\\" \\"${cliScriptPath}\\" sync" /F`,
    intervalSeconds: minutes * 60,
  };
}

export function uninstallSchedule() {
  if (process.platform === 'darwin') {
    const plistPath = getLaunchdPlistPath();
    const uid = typeof process.getuid === 'function' ? process.getuid() : '';
    try {
      execFileSync('launchctl', ['bootout', `gui/${uid}`, plistPath], { stdio: 'ignore' });
    } catch {
      // Already unloaded.
    }
    if (fs.existsSync(plistPath)) {
      fs.unlinkSync(plistPath);
    }
    return { platform: 'darwin', removed: plistPath };
  }

  if (process.platform === 'linux') {
    const marker = '# feishu-token-sig-sync';
    let existing = '';
    try {
      existing = execFileSync('crontab', ['-l'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return { platform: 'linux', removed: false };
    }
    const filtered = existing
      .split('\n')
      .filter((line) => line.trim() && !line.includes(marker));
    execFileSync('crontab', ['-'], {
      input: filtered.length ? filtered.join('\n') + '\n' : '',
      stdio: ['pipe', 'ignore', 'pipe'],
    });
    return { platform: 'linux', removed: true };
  }

  return {
    platform: process.platform,
    manualCommand: 'schtasks /Delete /TN "FeishuTokenSigSync" /F',
  };
}

export function getScheduleStatus() {
  if (process.platform === 'darwin') {
    const plistPath = getLaunchdPlistPath();
    const exists = fs.existsSync(plistPath);
    let loaded = false;
    if (exists) {
      try {
        const out = execFileSync('launchctl', ['list'], { encoding: 'utf8' });
        loaded = out.includes(LAUNCHD_LABEL);
      } catch {
        loaded = false;
      }
    }
    return { platform: 'darwin', installed: exists, loaded, plistPath };
  }

  if (process.platform === 'linux') {
    let existing = '';
    try {
      existing = execFileSync('crontab', ['-l'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      existing = '';
    }
    const line = existing.split('\n').find((l) => l.includes('# feishu-token-sig-sync')) || null;
    return { platform: 'linux', installed: Boolean(line), loaded: Boolean(line), cronLine: line };
  }

  return { platform: process.platform, installed: false, loaded: false };
}
