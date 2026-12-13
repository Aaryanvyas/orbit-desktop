Handoff

Start here if you are picking this branch up in a new session. Plan and status: `PLAN.md`. Feature parity with Codex, Claude Code and Cline: `docs/FEATURE-PARITY.md`. Everything still open: `docs/ASTRA-TASK.md`.

## Where things are

- `src/fleet-types.ts`: shared types and limits for keys, tasks and the snapshot shown in the UI.
- `src/main/fleet/`: the key pool (`keys.ts`), monitor rules (`monitor.ts`, shared with chat), scheduler (`fleet.ts`), durable store (`store.ts`), service wiring (`service.ts`), and text-plus-tools steps (`steps.ts`).
- `src/main/continuity.ts`: chat continuity. `continuationFor()` decides on automatic continuation from a `STATUS: CONTINUE` line. `StallWatch` detects a silent stream. `stripStatus()` hides the control line. `continuityOptions()` validates the settings.
- `src/main/index.ts` `respond()`: the chat loop. It runs the stall watchdog, automatic continuation, loop and drift nudges, MCP tools and sub-agents, and the approval gate.
- `src/main/mcp/`: `client.ts` (stdio MCP), `registry.ts` (checks, discovery and one-off calls), `names.ts` (provider-safe `mcp__server__tool` names, limits).
- `src/main/subagents.ts`: sub-agent Markdown files and the `delegate` tool behind them. A sub-agent is a plain model call with no tools.
- `src/main/tools.ts`: built-in tool definitions, validation, and the extra-tool path used by MCP and `delegate`.
- `src/main/commands.ts`: custom slash commands, and the project instruction files (`ORBIT.md`, `AGENTS.md`, `CLAUDE.md`, `.clinerules`). Every file that exists is used.
- `src/main/bridge/`: the paired phone link. `protocol.ts` has the request types, `host.ts` the desktop side (including the fleet views), `server.ts` the dispatch. `docs/PROTOCOL.md` describes every request for the Android app.
- `src/ui/fleet.tsx`: the Task fleet screen. `src/ui/settings.tsx`: the Continuity card (auto-continue and the stall limit).
- `scripts/run-electron.mjs`: the launcher for `npm start` and the QA flags.

## Verify

```powershell
npm ci --ignore-scripts
npx tsc --noEmit
npm run lint
npx vitest run          # 55 files, 435 tests at the time of writing
npm run build
node scripts/run-electron.mjs --orbit-polish-access   # renders each screen and checks named buttons (about 20 seconds)
node scripts/run-electron.mjs --orbit-screenshots     # writes PNGs to .cache/qa-screenshots
```

`npm start` exited silently because a second launch on the same profile lost the single-instance lock. Orbit now prints why and exits with code 1. A relative `--user-data-dir` is resolved against the start folder, and stopping the launcher also stops Electron.

`--orbit-polish-access` hung because the flag only worked together with `--orbit-screenshots`. Every QA flag now implies fixture mode.

## Security notes

- Secrets never enter `pool.json`, task files, the snapshot, logs, the phone views or the UI. Tests check this.
- Keys are read from encrypted storage only when a request is sent.
- Custom endpoints must be HTTPS unless they point at 127.0.0.1 or localhost.
- MCP servers get a fixed set of environment variables. Orbit's own variables are not passed on. Commands run with `shell: false`, so on Windows give the full path to the executable.
- MCP tool calls and sub-agent results follow the chat approval rules: every MCP call waits for approval in Act. A sub-agent has no tools, so it changes nothing.
- The phone can start only text fleet tasks. It cannot add keys, choose folders or approve changes for fleet tasks.

## What changed in this round

- MCP tools run from chat in Act, behind the approval gate (`0f04fa9`).
- Continuity settings: automatic continuation on or off, and a stall limit from 30 seconds to 5 minutes, in Settings.
- Phone controls for fleet tasks: `fleet.list`, `fleet.start`, `fleet.control` (`7262011`, documented in `docs/PROTOCOL.md`).
- Sub-agents with the `delegate` tool (`087e583`).
- Undo: per-checkpoint file restore and message versions already existed. They are marked done or partial in the parity table, not rebuilt.

## Open items

Everything still open is listed in `docs/ASTRA-TASK.md`. The most important ones:

1. Verify against live providers (chat and fleet). Nothing here has run against a live provider with a real key.
2. Test the stall retry inside `respond()` end to end. It is covered only through the pure helpers in `test/continuity.test.ts`.
3. Android fleet screen. The desktop side is done and documented in `docs/PROTOCOL.md`. The Android repo is on a release branch, so start a feature branch there.
4. Hooks, reasoning effort, planning model, rules toggles, fork and export, queued follow-ups, notifications, allow/ask/deny rules. Each is `planned` in the parity table.
5. Premium design pass. The screens read well in the existing screenshots. The new approval card, sub-agent step and Continuity card have no QA fixtures yet.

## Things not to do

- Do not merge or publish a release without the owner's go-ahead.
- Do not put real API keys in test fixtures. The tests use `key-N` placeholders.
- The Task Continuity Agent (`Task-Continuity-Agent`) is a separate project with its own tests. This branch does not change it.
