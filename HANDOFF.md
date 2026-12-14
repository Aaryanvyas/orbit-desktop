# Handoff: what is left

`main` holds the unified desktop (PR #1), the accessibility, empty-state and test work (PRs #2 to #4), and the burst below. No tag, no release. The installer is built locally only and is not published.

## Burst of 13 December 2026: merged into `main`

Each item was its own branch (`orbit/burst-<name>`), merged with a normal merge after typecheck, lint, tests, build and the license check, and CI green on the merged result.

1. **continuity-e2e.** `test/continuity-e2e.test.ts` runs a whole chat reply through `respond()` with a silent fake provider. It found and fixed two bugs: a silent reply restarted even with the switch Off, and a retried reply lost its restart count, so the Restarted and Done statuses did not show.
2. **custom-fonts.** Settings > Appearance: interface font, code font (Default, fonts that ship with Windows, or any installed font by name) and code size. Names are checked and quoted before they reach CSS.
3. **fleet-budget.** Optional time budget per fleet task (0.1 to 72 hours). When it runs out the task pauses with "Time budget used."; Resume grants a fresh budget. The task row shows the time left. The phone does not see the budget yet.
4. **skills.** `SKILL.md` folders in `.orbit/skills` and the personal skills folder appear in the `/` menu. Explicit use only: nothing loads automatically and no file in a skill folder runs.
5. **mcp-http.** MCP servers over Streamable HTTP (`"type": "http"` in `mcp.json`, https except on localhost, optional static headers, fresh session per check or call). No OAuth.
6. **rewind.** "Rewind to here" on user messages: chat only, files only, or both, with a confirmation. Saved history now accepts a parent with no active child; an older Orbit release skips a rewound chat when it loads history.

## Open work

- **Flaky tests on a busy machine.** `bridge-host` "shortens very large diffs for the phone" fails locally under load (its diff has a 100 ms budget); it passes in CI. The MCP stdio timeout test had the same problem; its budget is now 1000 ms.
- **Continuity.** A chat resume journal (a run in flight does not resume after the app quits). The phone does not show the fleet time budget.
- **Skills** are explicit only. Automatic loading by description would need its own trust rules.
- **MCP over HTTP** has no OAuth. Header values sit in `mcp.json` as plain text, like `env` values for local servers.
- **Polish.** The paper, midnight and zoomed theme variants were not reviewed one by one.
- **Live provider checks.** See `docs/ASTRA-TASK.md`: hosted chat, Plan, Act and fleet runs need authorized credentials; Gemini returned HTTP 429.
- Rows still marked partial or skipped are in `docs/FEATURE-PARITY.md`.
