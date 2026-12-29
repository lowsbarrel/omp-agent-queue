# omp-agent-queue

One heavy check at a time, whatever your coding agents start.

Several agents in several repos each start `svelte-check`, `vitest` and `tsc` when they like, and one `svelte-check` alone can take over 5 GB. This [omp](https://github.com/can1357/oh-my-pi) extension makes them take turns across the whole Mac. No daemon, no wrapper command, nothing to add to your repos or prompts.

```sh
git clone https://github.com/lowsbarrel/omp-agent-queue ~/.omp/agent/extensions/agent-queue
```

Restart omp. To remove it, delete the folder and restart omp.

Needs macOS, and tools that run on Bun: `bunx --bun vitest`, not `vitest`, which its first line hands to Node. **What runs on Node is not queued.** Tried with Bun 1.4.2 and 1.5.0.

## What waits

| Lane | One at a time |
| --- | --- |
| `check` | `svelte-check`, `vitest`, `tsc`, `eslint`, `knip`, `jest`, `depcruise`, `vite build` |
| `browser` | `playwright test`, apart because a suite can run for an hour |

Whoever waits starts within a second of the lane being free, in no particular order. Dev servers and watch modes never wait, nor does what you start from your own terminal. Native tools (`cargo`, `oxlint`, `bun check`, `svelte-check-native`) and `bun test` are not queued.

## How it works

1. The extension puts `gate.ts` in `BUN_OPTIONS`, so every Bun process an agent starts loads it first, also from `eval` or deep inside a package script.
2. If the process is one of the tools above, it replaces itself with a shell that takes a `lockf` lock in `~/.cache/agent-queue`. While it waits it holds a few MB, and tells the agent who it waits for.
3. With the lock, the shell replaces itself with the tool: same PID, same exit code. When that process ends, however it ends, the kernel drops the lock.

Time in the queue counts against the agent's own deadline, so `bash` and `eval` calls that name one of these tools, run a `test`, `check`, `typecheck`, `lint` or `build` script with Bun, or `git push` (its hooks may run checks) get an hour. The price: a check that hangs can hold its lane that long. The waiting message names its PID.

## Development

`bun test`. MIT.
