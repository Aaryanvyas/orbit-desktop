# Astra task: polish and QA for the unified desktop app

One large task for a GPT 6.3 Astra Codex run. Everything below is open. Work on `orbit/unified-desktop`, keep commits small, and do not merge or publish a release.

## Ground rules

- Commit as `orcaonmars` with the GitHub noreply address. No co-author trailers. No AI or assistant mentions in commits, PR text or docs.
- Never put a real name, a local user path or an API key in the repo, tests or screenshots. Use `key-N` placeholders.
- Run `npx tsc --noEmit`, `npm run lint`, `npx vitest run` and `npm run build` before each commit. All must stay green.

## 1. Live verification

1. Run a real chat against each provider (OpenAI, Anthropic, OpenRouter, Gemini, one OpenAI-compatible local endpoint). Check streaming, the thinking stream, tool calls in Plan and Act, and the stall watchdog on a slow endpoint.
2. Run a Fleet task with a real key from the pool. Watch the stall, rate-limit (Retry-After) and key-rotation paths. Record what happened in `HANDOFF.md`.
3. Start the app with `npm start` on a normal profile and with `--user-data-dir=<absolute folder>`. Confirm a second launch prints the "already open" message and exits with code 1.

## 2. Continuity, finish the chat side

The chat path is in `src/main/index.ts` (`respond`). Stall retry, auto-continue and loop or drift nudges exist there but have no end-to-end test.

- Write a test with a fake `streamChat` that stalls, and check the retry, the stop after two retries, and the cancel path.
- Add a Settings toggle for auto-continue (default on) and for the stall limit (default 90 seconds). Store it in `AppData` and show it under Settings.
- Show a small note on the message when an automatic continuation happens ("Continuing, step 2 of 6"). Today the step is silent.

## 3. MCP tools inside chat

`src/main/mcp/client.ts` and `src/main/mcp/registry.ts` can list and call tools. Chat cannot call them yet.

- Expose each enabled server's tools to Act mode as `mcp:<server>/<tool>`, with the server's input schema.
- Route every call through the same approval gate as `run_command`: show the server, tool and arguments on the card; Review mode asks, Automatic mode needs the confirmed setting.
- Respect `autoApprove` per tool only if the user set it in the MCP settings. Default off.
- Test with `test/fixtures/mcp-echo-server.mjs`.

## 4. Rules, commands and instructions

- Rules files: `CLAUDE.md`, `.clinerules` and `AGENTS.md` are now read. Add per-rule toggles and a conditional rule form (`paths:` frontmatter) to match Cline.
- Walk up from the workspace folder to find instruction files, like Codex and Claude Code do.
- Slash commands: add `/clear`, `/model`, `/plan`, `/act`, `/compact` and `/status` (context and usage) to the composer menu, if they are not already there. Check `src/composer.ts`.
- `!` to run a local shell command from the composer, going through the approval gate.

## 5. Models and reasoning

- A reasoning effort control (low, medium, high) per chat and per model, sent where the provider supports it (`src/main/provider.ts`, `src/main/thinking.ts`).
- A separate planning model for Plan mode, as Cline and Codex offer.

## 6. Checkpoints and undo

- A rewind menu in chat: restore files and chat, restore chat only, restore files only, and summarize from here. Build it on `src/main/journal.ts`.
- Show the checkpoint list on the message that made the change.

## 7. Sub-agents and hooks (later release if time is short)

- Sub-agent definitions as Markdown files with frontmatter (`name`, `description`, `tools`, `model`), read from `.orbit/agents/`.
- Lifecycle hooks: `PreToolUse` and `Stop` first, as command hooks with a timeout. Hooks must never run without the user having trusted the project.

## 8. Fleet to the Android app

- Expose fleet tasks through the phone bridge (`src/main/bridge/`) with the same `task.*` request shape. Add `fleet.list`, `fleet.start`, `fleet.pause`, `fleet.resume` and `fleet.stop`. Document them in `docs/PROTOCOL.md`.
- Android app: a fleet screen that shows task health (healthy, stalled, looping, drifting, finished) and the key pool summary, with no key material. The Android repo is `orbit-android` on the Desktop.

## 9. Design

- Compare each screen with Codex and Claude Code for spacing, type scale, motion and empty states. Take screenshots with `npm run screenshots` at device scale 2 and fix what looks off.
- Check the light and dark themes, the 800×600 window and the 200% zoom.
- Keep the wording calm and plain. Run `npm run lint`, which checks text style.

## 10. Accessibility and keyboard

- Confirm every new control has a name and focus ring: `node scripts/run-electron.mjs --orbit-polish-access` must pass. It takes about 20 seconds.
- Add shortcuts for the new actions to the shortcuts sheet, and check that they do not clash with the quick-ask hotkey.

## Done when

- Every row marked `planned` in `docs/FEATURE-PARITY.md` is either `done` with a test, or moved to `skipped` with a reason.
- `HANDOFF.md` is current and PR #1's summary matches the branch.
