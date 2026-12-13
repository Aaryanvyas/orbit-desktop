# Astra task: finish the unified desktop app

One large task for a GPT 6.3 Astra Codex run. Work on `orbit/unified-desktop`, keep commits small, and do not merge or publish a release. This file lists only what is still open. Done items are in `HANDOFF.md` and `docs/FEATURE-PARITY.md`.

## Ground rules

- Commit as `orcaonmars` with the GitHub noreply address. No co-author trailers. No AI or assistant mentions in commits, PR text or docs.
- No real names, local user paths or API keys in the repo, tests or screenshots. Use `key-N` placeholders.
- Before each commit, `npx tsc --noEmit`, `npm run lint`, `npx vitest run` and `npm run build` must pass.
- Edit files as UTF-8 with LF or CRLF as they already are. The working copy uses CRLF.

## 1. Live verification (needs real keys, so do it on the owner's machine)

1. Chat against each provider (OpenAI, Anthropic, OpenRouter, Gemini, one local OpenAI-compatible endpoint). Check streaming, thinking, Plan and Act tool calls, and the stall watchdog on a slow endpoint.
2. Fleet task with a real key from the pool. Watch the stall, Retry-After and key-rotation paths.
3. `npm start` on a normal profile and with `--user-data-dir=<absolute folder>`. A second launch must print the "already open" message and exit with code 1.

## 2. Continuity: end-to-end test

- `respond()` in `src/main/index.ts` has no test for the stall retry or for the "stop after two retries" path. Add a test that fakes `streamChat` (move the call behind an injectable function) and checks: a silent attempt is retried with the stall nudge, the third silent attempt ends in an error message, and cancel still reports cancelled.
- Show a short note on the message when an automatic continuation runs ("Continuing, step 2 of 6").

## 3. Chat tools

- MCP servers are started for each call and stopped again. Stateful servers lose state between calls. Decide whether to keep one process per server for a chat, with a clear stop.
- Per-tool auto-approve for MCP tools, off by default, in the MCP settings.
- Hooks (see section 6).

## 4. Rules and instructions

- Per-rule on/off toggles, and conditional rules with `paths:` frontmatter, as Cline offers.
- Walk up from the workspace folder to find instruction files, as Codex and Claude Code do.
- Composer: `!` runs a local shell command through the approval gate. `@` opens a file search.
- Composer slash commands: check `src/composer.ts` and add `/clear`, `/model`, `/plan`, `/act`, `/compact` and `/status` where missing.

## 5. Models, reasoning and planning

- Reasoning effort (low, medium, high) per chat and model, sent where the provider supports it. Start in `src/main/provider.ts` and `src/main/thinking.ts`.
- A separate model for Plan mode.
- Fallback model when the main provider is rate limited.

## 6. Hooks

- Command hooks in `.orbit/hooks.json`: `PreToolUse` (can block a tool call) and `Stop` (can continue a run). Each command has a timeout and gets JSON on stdin.
- A project's hooks run only after the owner trusts that project. Show the hook command before trusting.

## 7. Chat features from the comparison table

- Fork a whole chat, export a chat as Markdown (with a save dialog), recap, and a side question that does not add to the context.
- Queue a follow-up while the model is working, as Codex does with Tab.
- Desktop notification when a long reply or a fleet task finishes and the window is not focused.
- Allow, ask and deny rules per tool (Claude Code's `permissions.allow/ask/deny`).

## 8. Fleet and phone

- Android app: a fleet screen with the `fleet.list`, `fleet.start` and `fleet.control` requests from `docs/PROTOCOL.md`. Show task health (healthy, stalled, looping, drifting, finished) and the status. Do not show key material. The Android repo is `orbit-android`, on `release/v0.3.4-alpha`. Make a feature branch from there, not a release branch.
- Fleet: general shell commands for folder tasks (only the confined set in `command.ts` runs now) and native tool-calling providers (text protocol only).
- Fleet: answer `ask_user` questions in the UI, not only by resuming.

## 9. Design pass (premium, Codex and Claude Code level)

The screens look calm and consistent in the dark theme, and the fleet cards read well. The remaining pass:

1. Screenshots of the new approval card for external tools (`mcp__...`), the sub-agent step and the Continuity settings card. None of these is in the QA fixtures yet, so add fixtures for them in `src/main/polish-fixture.ts` and `src/main/fixtures.ts`.
2. Check the Continuity card and the select control in both themes and at 800×600 and 200% zoom.
3. Tighten spacing on the fleet cards: the Pause, Stop and Remove buttons need one clear primary action per card.
4. Motion: one short transition for the approval card and the activity list. Respect `prefers-reduced-motion`.
5. Light theme (paper) pass on every screen.
6. Empty states for the fleet, MCP and sub-agent lists, with one sentence on what to do next.

## 10. Accessibility and keyboard

- `node scripts/run-electron.mjs --orbit-polish-access` must still pass (about 20 seconds). It names every button, so give each new control an accessible name.
- Add shortcuts for the new actions (send after a continuation, export, fork) to the shortcuts sheet, and check that none clashes with the quick-ask hotkey.

## Done when

- Every row in `docs/FEATURE-PARITY.md` marked `planned` is `done` with a test, or `skipped` with a reason.
- `HANDOFF.md` is current, and PR #1's summary matches the branch.
