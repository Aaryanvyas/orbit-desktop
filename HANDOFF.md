# Handoff

Start here if you are picking this branch up in a new session. Plan and status: `PLAN.md`.

## Where things are

- `src/fleet-types.ts`: shared types and limits for keys, tasks and the snapshot shown in the UI.
- `src/main/fleet/keys.ts`: `KeyPool`. Leases, cooldowns, outcomes, Retry-After parsing, pasted-key parsing.
- `src/main/fleet/monitor.ts`: pure rules. `assess()` returns stalled, looping, drifting or finished, and `nudgeFor()` picks the instruction to send.
- `src/main/fleet/fleet.ts`: `Fleet` scheduler. `tick()` monitors running turns and starts queued tasks. `runTurn` is injected, so tests use fakes.
- `src/main/fleet/store.ts`: saves tasks as one JSON file each, and the pool as `pool.json`, under `<userData>/fleet/`. Tasks that were running at shutdown come back paused.
- `src/main/fleet/service.ts`: connects the pool, fleet, encrypted secrets (`Storage.storeKey`) and the real `streamChat` call. Exposed to the UI through the `fleet*` IPC channels in `src/main/index.ts` and `src/preload.ts`.
- `src/ui/fleet.tsx`: the Task fleet screen, reached from the sidebar. Polls the snapshot every 1.5 seconds.
- `src/main/mcp/client.ts`: MCP over stdio. `test/fixtures/mcp-echo-server.mjs` is the test server.
- `src/main/provider.ts`: `HttpStatusError` now carries the HTTP status and Retry-After, which the pool uses.

## Verify

```powershell
npm ci --ignore-scripts
npx tsc --noEmit
npm run lint
npx vitest run          # 48 files, 382 tests at the time of writing
npm run build
node scripts/run-electron.mjs --orbit-polish-access   # renders each screen, including fleet, and checks named buttons
```

`npm start` against an isolated `--user-data-dir` exited immediately on this machine with no app output. `--orbit-screenshots` runs normally, so the renderer and main process boot, and it writes `fleet-night.png` (and `fleet-paper.png`) to `.cache/qa-screenshots` with synthetic keys and tasks. Check `npm start` on a normal profile before merging.

`--orbit-polish-access` never finishes on this machine. The same hang happens on the unmodified `origin/main`, so it predates this branch. It was not investigated further.

## Security notes

- Secrets never enter `pool.json`, task files, the snapshot, logs or the UI. The test "keeps secrets out of what it saves or shows" and the store round-trip test check this.
- Keys are read from encrypted storage only when a request is sent.
- Custom endpoints must be HTTPS unless they point at 127.0.0.1 or localhost.
- MCP servers get a fixed set of environment variables (PATH, temp and profile folders, and similar). Orbit's own variables are not passed on. Commands run with `shell: false`, so on Windows give the full path to the executable (for example `node.exe` or `C:\...\server.exe`), not `npx`.

## Open items, in priority order

1. Verify against live providers. The key pool, monitor and scheduler are covered by fake-runner tests. The OpenAI-compatible calls for Anthropic, OpenRouter and Gemini have not been run against the live services.
2. Fleet tasks with a folder are text-plus-tools: `src/main/fleet/steps.ts` runs one `orbit-tool` call per turn (reads, edits, writes, confined commands). Review mode parks each change or command as an approval on the task card; Automatic mode applies them and needs a confirmed warning. Still missing: general shell commands (only the confined set in `command.ts`), native tool-calling providers (text protocol only), and a way to answer `ask_user` questions in the UI beyond resuming.
3. Wire MCP into the agent. The status card is on the Fleet screen (`McpRegistry`, channels `mcpStatus` and `mcpCheck`, read-only). Tool calls are not made yet. Route them through the same approval gate as fleet and chat commands before enabling them.
4. Expose fleet tasks to the phone bridge (`src/main/bridge/`) with the same `task.*` request shape used for coding tasks.
5. Live test of the Fleet screen with a real key, watching the stall and rate-limit paths. The unit tests cover them with fakes.

## Things not to do

- Do not merge or publish a release without the owner's go-ahead.
- Do not put real API keys in test fixtures. The tests use `key-N` placeholders.
- The Task Continuity Agent (`Task-Continuity-Agent`) is a separate project with its own tests. This branch does not change it.
