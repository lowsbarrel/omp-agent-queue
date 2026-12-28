import { join } from 'node:path';
import type { ExtensionAPI } from '@oh-my-pi/pi-coding-agent';

const GATE = join(import.meta.dirname, 'gate.ts');
const HEAVY = /\b(vitest|svelte-check|tsc|eslint|knip|jest|depcruise|playwright|test|check|typecheck|lint|build)\b/;

export default function (pi: ExtensionAPI) {
	pi.setLabel('Agent queue');
	for (const [name, flag] of [
		['NODE_OPTIONS', '--require'],
		['BUN_OPTIONS', '--preload']
	]) {
		const now = process.env[name] ?? '';
		// The factory runs again for every subagent.
		if (!now.includes(GATE)) process.env[name] = `${now} ${flag}=${GATE}`.trim();
	}

	// Time in the queue counts against the tool deadline (bash 300 s, eval 30 s).
	pi.on('tool_call', (event) => {
		const input = event.input as Record<string, unknown>;
		if (event.toolName !== 'bash' && event.toolName !== 'eval') return;
		if (input.name || input.timeout === 0 || !HEAVY.test(String(input.command ?? input.code))) return;
		return { input: { ...input, timeout: 3600 } };
	});
}
