# omp-agent-queue

One heavy check at a time, whatever your coding agents start.

Several agents in several repos each start `svelte-check`, `vitest` and `tsc` when they like, and one `svelte-check` alone can take over 5 GB. This [omp](https://github.com/can1357/oh-my-pi) extension makes them take turns across the whole Mac. No daemon, no wrapper command, nothing to add to your repos or prompts.

```sh
git clone https://github.com/lowsbarrel/omp-agent-queue ~/.omp/agent/extensions/agent-queue
```

Restart omp. To remove it, delete the folder and restart omp.

Needs macOS and Node 22.18 or later: **an older Node started by omp fails on the TypeScript preload.** Clone it as above: Node does not run TypeScript from inside `node_modules`.

## What waits

| Lane | One at a time |
| --- | --- |
| `check` | `svelte-check`, `vitest`, `tsc`, `eslint`, `knip`, `jest`, `depcruise`, `vite build` |
| `browser` | `playwright test`, apart because a suite can run for an hour |

Whoever waits starts as soon as the lane is free, in no particular order. Dev servers and watch modes never wait, nor does what you start from your own terminal. Native tools (`cargo`, `oxlint`, `bun check`) and `bun test` are not queued.

## How it works

1. The extension puts `gate.ts` in `NODE_OPTIONS` and `BUN_OPTIONS`, so every Node or Bun process an agent starts loads it first, also from `eval` or deep inside a package script.
2. If the process is one of the tools above, it replaces itself with a shell that takes a `lockf` lock in `~/.cache/agent-queue`. While it waits it holds a few MB, and tells the agent who it waits for.
3. With the lock, the shell replaces itself with the tool: same PID, same exit code. When that process ends, however it ends, the kernel drops the lock.

Time in the queue counts against the agent's own deadline, so `bash` and `eval` calls that look like checks get an hour. The price: a check that hangs can hold its lane that long. The waiting message names its PID.

## Development

`bun test`. MIT.
