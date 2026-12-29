import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { laneOf } from './gate.ts';
import { HEAVY } from './index.ts';

const GATE = join(import.meta.dirname, 'gate.ts');

/** Fake tools: they print the PID of a child they leave behind once they run, and exit when stdin closes. */
function sandbox() {
	const dir = mkdtempSync(join(tmpdir(), 'agent-queue-'));
	const bin = join(dir, 'node_modules/.bin');
	mkdirSync(bin, { recursive: true });
	for (const tool of ['vitest', 'svelte-check', 'playwright'])
		writeFileSync(
			join(bin, tool),
			`const child = require('node:child_process').spawn('sleep', ['30'], { detached: true, stdio: 'ignore' });
child.unref();
console.log(child.pid);
process.stdin.resume().on('end', () => { try { child.kill(); } catch {} process.exit(Number(process.argv.at(-1))); });`
		);
	const { AGENT_QUEUE_HELD: _, ...outside } = process.env;
	return (tool: string, ...args: string[]) => {
		const child = Bun.spawn(['bun', join(bin, tool), ...args], {
			stdin: 'pipe',
			stdout: 'pipe',
			stderr: 'pipe',
			env: {
				...outside,
				AGENT_QUEUE_DIR: dir,
				BUN_OPTIONS: `--preload=${GATE}`
			}
		});
		const [out, err] = [child.stdout.getReader(), child.stderr.getReader()];
		const text = async (reader: typeof out) => new TextDecoder().decode((await reader.read()).value);
		return { child, started: () => text(out), waiting: () => text(err) };
	};
}

test('checks take turns, say who they wait for and keep their exit code', async () => {
	const run = sandbox();
	const a = run('vitest', 'run', '3');
	await a.started();
	const b = run('svelte-check', '4');
	expect(await b.waiting()).toContain('vitest run 3');
	a.child.stdin.end();
	expect(await a.child.exited).toBe(3);
	await b.started();
	b.child.stdin.end();
	expect(await b.child.exited).toBe(4);
});

test('a browser suite does not hold back checks', async () => {
	const run = sandbox();
	const a = run('playwright', 'test', '0');
	await a.started();
	const b = run('vitest', 'run', '0');
	expect(await b.started()).not.toBe('');
	expect(a.child.exitCode).toBeNull();
	for (const { child } of [a, b]) child.stdin.end();
	await Promise.all([a.child.exited, b.child.exited]);
});

test('a killed check frees the lane while its child lives on', async () => {
	const run = sandbox();
	const a = run('vitest', 'run', '0');
	const orphan = Number(await a.started());
	a.child.kill('SIGKILL');
	const b = run('vitest', 'run', '0');
	expect(await b.started()).not.toBe('');
	process.kill(orphan);
	b.child.stdin.end();
	expect(await b.child.exited).toBe(0);
});

test('only calls that may queue get the long deadline', () => {
	for (const command of [
		'bunx --bun vitest run',
		"bun run --filter '*' typecheck",
		'bun run check:unused',
		'cd app && bunx --bun vite build',
		'await sh("bun run test:e2e")',
		'git -C ../app push -u origin main'
	])
		expect(HEAVY.test(command)).toBe(true);
	for (const command of [
		'git log --oneline --grep test',
		'rg "build" src | sort',
		'cat notes.md; ls build',
		'const ok = await tab.expect("check the box"); // test',
		'bun scripts/run.ts; echo test'
	])
		expect(HEAVY.test(command)).toBe(false);
});

test('only one-shot heavy commands are gated', () => {
	expect(laneOf('/x/node_modules/@playwright/test/cli.js', ['test'])).toBe('browser');
	expect(laneOf('/x/node_modules/vite/bin/vite.js', ['build'])).toBe('check');
	expect(laneOf('/x/node_modules/.bin/vite', ['dev'])).toBeNull();
	expect(laneOf('/x/node_modules/.bin/svelte-check', ['--watch'])).toBeNull();
	expect(laneOf('/x/node_modules/.bin/playwright', ['install'])).toBeNull();
	expect(laneOf('/x/node_modules/typescript/lib/tsserver.js', [])).toBeNull();
});
