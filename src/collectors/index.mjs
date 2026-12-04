import { antigravityCollector } from './antigravity.mjs';
import { claudeCodeCollector } from './claude-code.mjs';
import { clineRooCollector } from './cline-roo.mjs';
import { codexCollector } from './codex.mjs';
import { geminiCliCollector } from './gemini-cli.mjs';
import { opencodeCollector } from './opencode.mjs';

export const ALL_COLLECTORS = [
  claudeCodeCollector,
  codexCollector,
  antigravityCollector,
  geminiCliCollector,
  opencodeCollector,
  clineRooCollector,
];

export function getCollectors(config) {
  const enabledMap = config?.tools || {};
  return ALL_COLLECTORS.filter((c) => enabledMap[c.id] !== false);
}
