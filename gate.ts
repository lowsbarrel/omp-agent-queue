// Preloaded into every node/bun process an agent starts. Heavy tools wait for their lane, then replace themselves:
// same PID, same exit code, and the kernel drops the lock when the process dies.
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isMainThread } from 'node:worker_threads';

const TOOL =
	/\/(vitest|svelte-check|tsc|eslint|knip|jest|depcruise|vite|playwright)(?:\.[cm]?js)?$|\/@?(playwright)(?:\/test)?\/cli\.js$/;
const PASS = ['--watch', '-w', '--ui', '--list', '--help', '-h', '--version', '-v'];
const SUBCOMMAND: Record<string, string> = { vite: 'build', playwright: 'test' };

const WAIT = `
exec 9<>"$1" || exit 75
if ! lockf -s -t 0 9; then
	echo "agent-queue: waiting for [$(cat "$1")]. Queued, it starts by itself: do not kill or retry." >&2
	lockf 9 || exit 75
fi
echo "$2" >"$1"
shift 2
exec "$@"`;

export function laneOf(script: string, args: string[]): 'browser' | 'check' | null {
	const match = TOOL.exec(script);
	const tool = match?.[1] ?? match?.[2];
	if (!tool || args.some((arg) => PASS.includes(arg))) return null;
	const only = SUBCOMMAND[tool];
	if (only && !args.includes(only)) return null;
	if (tool === 'vitest' && ['watch', 'dev', 'list'].includes(args[0] ?? '')) return null;
	// Browser suites can run for an hour: they must not hold back type checks and unit tests.
	return tool === 'playwright' ? 'browser' : 'check';
}

const [, script = '', ...args] = process.argv;
const lane = isMainThread && process.env.AGENT_QUEUE_HELD !== '1' ? laneOf(script, args) : null;
if (lane) {
	// Without execve (Windows, Node before 22.15) the queue cannot work: say so instead of running unqueued.
	if (!process.execve) throw new Error('agent-queue needs process.execve: macOS and Node 22.18 or later');
	const dir = process.env.AGENT_QUEUE_DIR ?? join(homedir(), '.cache/agent-queue');
	mkdirSync(dir, { recursive: true });
	const label = `${process.pid} ${process.cwd()}: ${script.split('/').pop()} ${args.join(' ')}`;
	const self = [process.execPath, ...process.execArgv, script, ...args];
	process.execve('/bin/sh', ['sh', '-c', WAIT, 'agent-queue', join(dir, `${lane}.lock`), label, ...self], {
		...process.env,
		AGENT_QUEUE_HELD: '1'
	});
}
