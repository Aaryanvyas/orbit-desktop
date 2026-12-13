# Handoff: what is left

Branch `orbit/unified-desktop`, PR #1. The owner's instruction for this run: finish the list below, push after each milestone, then merge PR #1 into `main` with a normal merge once CI is green. No tag, no release. The installer is built locally only and is not published.

## Owner's list for this run

1. **Task Continuity Manager: done.** One switch ("Keep work going on its own"), 90 second default, retries with a 30 s, 60 s, 2 min, 4 min, then 5 min wait (`retryDelayMs` in `src/continuity-status.ts`), plain status per chat reply and fleet task (Watching, Restarted, Needs you, Paused, Done, Off), fleet tasks that were running resume from their checkpoint on launch. Comparison in `docs/CONTINUITY.md`.
   - Not done: an end-to-end test of a stalled reply through the whole main process (the wait and status are unit tested); a chat resume journal; a time budget per task.
2. **PR #1 security review: done** in `docs/SECURITY-REVIEW.md`. One defect fixed (folder names that start with `..` were refused), with tests. Known limits are listed in that file.
3. **Polish pass: partly done.** Reviewed 15 dark screens (chat, empty, fleet, fleet keys, new task, MCP, controls, compare, plan, quick ask, library, project, composer menu, agent task, checkpoint, phone, setup, settings). Fixed: duplicate fleet status text, folder label font, pairing and new-task icons. The paper, midnight and zoomed variants were not reviewed one by one.
4. **0.3.0 installer: built locally** into `release-0.3.0/` (git-ignored, not published, scanned clean of personal text). Release notes in `RELEASE-NOTES.md`; short README with dark screenshots in `README.md`; full guide in `docs/USER-GUIDE.md`; install guide fixed in `INSTALL-WINDOWS.md`.
5. **Merge PR #1 into `main`:** see the final note in the session. Requires CI green on the head commit.

## Other open work

- Live hosted-provider verification: Gemini returned HTTP 429 and the other three hosted credentials were unavailable. See `docs/ASTRA-TASK.md`, section 1.
- `docs/ASTRA-TASK.md` holds the rest: rules toggles, reasoning effort, hooks UI, fork and export, queued follow-ups, notifications, allow/ask/deny rules, and the Android fleet screen (separate feature branch in the Android repo).

## Checks on the latest checkpoint

Typecheck, lint, the production build, and the test suite (491 passed, 25 live-provider tests skipped without keys) pass locally. CI runs on each push to the PR; check the Actions tab for the head commit.
