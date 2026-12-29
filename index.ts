import { join } from 'node:path';
import type { ExtensionAPI } from '@oh-my-pi/pi-coding-agent';

const GATE = join(import.meta.dirname, 'gate.ts');
// What may end up in the queue: the tools by name, package scripts run with Bun, and pushes, whose hooks run checks.
export const HEAVY =
	/\b(vitest|svelte-check|tsc|eslint|knip|jest|depcruise|playwright|vite build)\b|\bbun\b[^\n;|&]*\b(test|check|typecheck|lint|build)\b|\bgit\b[^\n;|&]*\bpush\b/;

export default function (pi: ExtensionAPI) {
	pi.setLabel('Agent queue');
	const now = process.env.BUN_OPTIONS ?? '';
	// The factory runs again for every subagent.
	if (!now.includes(GATE)) process.env.BUN_OPTIONS = `${now} --preload=${GATE}`.trim();

	// Time in the queue counts against the tool deadline (bash 300 s, eval 30 s).
	pi.on('tool_call', (event) => {
		const input = event.input as Record<string, unknown>;
		if (event.toolName !== 'bash' && event.toolName !== 'eval') return;
		if (input.name || input.timeout === 0 || !HEAVY.test(String(input.command ?? input.code))) return;
		return { input: { ...input, timeout: 3600 } };
	});
}
