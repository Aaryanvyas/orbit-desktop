# Handoff: what is left

Branch `orbit/unified-desktop`, PR #1 (open, not merged). Owner's instruction for this run: work through the list below without stopping, push after each milestone, then merge PR #1 into `main` with a normal merge once review and CI are green. No tag, no release, no published installer.

## Owner's list for this run

1. **Task Continuity Manager (first pass pushed).** Compared with the original `task-continuity-agent`; see `docs/CONTINUITY.md`.
   - Done: one switch ("Keep work going on its own") with a 90 second default; plain status words per chat reply and fleet task (Watching, Restarted, Needs you, Paused, Done, Off) from `src/continuity-status.ts`; tests in `test/continuity-status.test.ts`.
   - Left: end-to-end test of a stalled reply in the main process; decide on a time budget; resume journal for chat runs.
2. **PR #1 security review.** Not started. Scope: pairing, Fleet permissions, rules, hooks, MCP launch, key storage and redaction, approvals. Start with `src/main/bridge/privacy.ts`, `src/main/fleet/service.ts`, `src/main/mcp/registry.ts`, `src/main/tools.ts`. Fix what is found, with tests.
3. **Polish pass.** Not started. Screenshot every screen (dark theme), fix anything off. Scope in `docs/ASTRA-TASK.md`, section 9.
4. **Windows 0.3.0 installer built locally (not published), release notes, short README with dark screenshots.** Not started.
5. **Merge PR #1 into `main`** (normal merge) after steps 2 to 4 and green CI. Not started.

## Other open work

- Live hosted-provider verification: Gemini returned HTTP 429 and the other three hosted credentials were unavailable. Follow `docs/ASTRA-TASK.md`, section 1.
- `docs/ASTRA-TASK.md` holds the rest: rules toggles, reasoning effort, hooks, fork and export, queued follow-ups, notifications, allow/ask/deny rules, and the Android fleet screen (separate feature branch in the Android repo).

## Checks on the latest checkpoint

Typecheck, lint, 484 tests (25 live-provider tests skipped without keys) and the production build pass.
