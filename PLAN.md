# Plan: unified Orbit desktop

Branch: `orbit/unified-desktop` (from `origin/main`).

## Goal

One desktop app that combines:

1. Orbit Desktop (this repo): chat, Plan/Act coding tasks, diff approvals, checkpoints, and the phone link for Orbit Android.
2. Ideas from Cline (Apache-2.0): plan/act flow, approval before every write, checkpoints, and MCP tool servers.
3. Task Continuity Agent (`Task-Continuity-Agent`, a separate MIT project): long-running work with durable state, stall recovery, and continuation.

## Status

| Workstream | Status | Where |
| --- | --- | --- |
| Android phone link merged (pairing, approvals) | Done, merged from `feat/phone-pairing` | `src/main/bridge/`, `docs/PROTOCOL.md` |
| Key pool: up to 50 keys across providers, least-used selection, cooldowns, Retry-After, rejected keys switched off, per-key usage | Done, tested | `src/main/fleet/keys.ts` |
| Monitoring: stall, loop, drift, finished, escalation after repeated corrections | Done, tested | `src/main/fleet/monitor.ts` |
| Fleet scheduler: concurrency limit, one key per running task, round-robin, pause/resume/stop, durable tasks | Done, tested | `src/main/fleet/fleet.ts`, `store.ts` |
| Fleet wired to the app: IPC, encrypted key storage, Fleet screen | Done, builds, renders in audit mode | `src/main/fleet/service.ts`, `src/ui/fleet.tsx` |
| MCP stdio client: handshake, tools list (paged), tools call, config parsing, scrubbed environment | Done, tested against a fixture server | `src/main/mcp/client.ts` |
| MCP tools inside the chat agent, behind the approval gate | Done | Act offers stdio tools with configurable review in Task fleet |
| Fleet tasks that edit files and run commands through approvals | Done | Folder tasks use native or text calls and approval cards |
| Android app driving fleet tasks | Done | Android companion branch `orbit/android-fleet` |

## Decisions

- Base on `orbit-desktop`. It already has the phone link, Plan/Act, approvals and checkpoints, so those are not rewritten.
- Cline's code is not vendored. Its monorepo is large and tied to VS Code and its SDK. The design ideas are credited in `THIRD_PARTY.md`.
- Task Continuity's Python code is not embedded. Its stall, continuation and drift rules are ported to TypeScript as pure functions with tests.
- Keys are stored with Windows encryption (`safeStorage`). The pool and task files hold only metadata and a fingerprint.
- Fleet tasks are capped at 200 turns and 50 concurrent tasks. Each running task holds one key.

## Next

See `HANDOFF.md` for remaining live verification.
