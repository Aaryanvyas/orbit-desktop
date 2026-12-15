# Handoff

Where Orbit Desktop stands after the December 2026 integration work. Nothing has been tagged or released, and the installer is built locally only. Each change below was its own pull request, merged with a normal merge once the `check` workflow passed.

## Merged

### Motion, icon and continuity

| PR | What it did |
| --- | --- |
| #19 | Stable streaming Markdown, chat follow mode and calmer motion. |
| #20 | The new Orbit app icon. |
| #21 | Chat reply recovery, chat time budgets and an Electron test that crashes and relaunches the app through each continuity status. |
| #35 | A fleet task's time budget is sent to a paired phone (Orbit Android #35 shows it). |
| #38 | Queued follow-ups survive a close or crash and are sent exactly once after relaunch. |

Task Continuity is complete:

- One switch: Settings > **Keep work going**.
- Plain statuses, with retries for silent replies.
- Fleet tasks and chats resume after a restart.
- Per-task and per-chat time budgets.
- A durable follow-up queue.

`npm run test:continuity` runs the Electron check: ten launches, six status labels, two refusals, and a queued follow-up after a crash.

### Parity with Codex, Claude Code and Cline

`docs/FEATURE-PARITY.md` has the full comparison and the gap list in order of value. Built from that list:

| PR | Gap |
| --- | --- |
| #22 | The December comparison itself. |
| #23 | Changes panel: review and commit a task's uncommitted work. |
| #24 | `/review` for uncommitted changes. |
| #25 | Fleet tasks in a separate git worktree. |
| #26 | Fleet schedules. |
| #27 | Per-chat web search through OpenRouter and OpenAI search models. |
| #28 | Import Claude Code and Codex sessions as chats. |
| #29 | `Orbit --task` runs one fleet task without a window. |
| #30 | OAuth sign-in for remote MCP servers (PKCE, loopback, encrypted tokens). |
| #31 | Add guidance to a running fleet task. |
| #32 | Review a branch's own commits when nothing is uncommitted. |
| #33 | Optional spell-check in text boxes. |
| #34 | `/model <text>` opens the model menu already searched. |
| #41 | Optional Vim keys in the message box. Task controls now load on demand, which keeps the main bundle under the 500 kB check. |
| #44 | The model reads a skill with `use_skill` when its description fits the task. |
| #46 | Web search with Anthropic and Gemini through their own APIs. |
| #48 | Sub-agents can list, read and search the task folder when the task allows reads. |
| #49 | Polish from a screen sweep (spacing of on/off options, aligned key form) and this handoff. |

### From other sessions

#36, #37, #39, #40, #42 and #43 came from parallel sessions on `codex/` branches and were merged by them:

- empty optional tool folders;
- prompting after a folder is chosen;
- PowerShell progress output;
- literal status lines in replies;
- starting Act only from the latest plan;
- retrying a locked history save.

They were not reviewed here. #48 needed one rebase over #42: the shared import line now carries both `currentPlan` and `ToolName`.

Later Codex work, merged once `check` passed:

- #45: a Fleet task continues from its next step after it reaches the turn limit.
- #47: LM Studio streams report token counts.
- #50: plans pause at the automatic continuation limit.
- #51: a final inline status line is read even without a newline.
- #52: resuming a reply doesn't repeat the last phrase.
- #53: resuming keeps the numbered list position.
- #54: Fleet pauses when a provider returns no answer or action. Merged here after review.

### Finishing the Codex handoff

The Codex sessions ran out of usage before finishing, so these were completed here:

| PR | What |
|---|---|
| #55 | Fleet runs tasks on LM Studio and Ollama with no key: no Authorization header, no secret read, the same concurrency limit, and counted in the totals. Codex built it and had a live LM Studio run pass. This PR committed, rebased and merged it. |
| #56 | `search_files` accepts a single file path. Before, it failed with "Choose a workspace folder." |
| #57 | Rejecting a step no longer brings the same approval back. The rejection tells the model not to repeat it, and an identical request before your next message is blocked without asking. |

### Live tests on a hosted provider

The first full live run used OpenRouter with a DeepSeek model (`deepseek/deepseek-v4.1-flash-1214`) and the key saved in Settings. The app ran from the build, with Task Continuity on.

| PR | What |
|---|---|
| #59 | DeepSeek returns several tool calls in one reply, and Orbit stopped with "The provider must return one identified tool call at a time." Orbit now runs the first call and asks again for the next. |
| #60 | Code, paths, commands and keyboard keys no longer turn `=>`, `!=` and `->` into ligatures. |
| #61 | Fleet can use a key saved in Settings (**Use in fleet** in Keys). The pool keeps a link, not a copy, and reads the key each turn. |

What passed:

- **Chat:** answers, Markdown lists and code blocks.
- **Code task:** seven approved steps added a function and six tests; `node --test` passed 7 of 7.
- **Rejecting a step:** the model didn't ask for it again, and it finished after the next approval.
- **Stop and continue:** Stop kept the partial reply. "Continue from where you stopped" picked up from there.
- **Long task with Task Continuity:** 17 approved steps built a small CLI with tests and a README; 13 of 13 tests passed. Orbit was killed partway through a reply. After relaunch it resumed in under 10 seconds and finished the same message.
- **Fleet:** three tasks on the linked key at once:
  - a text task;
  - a task in review mode with three approvals;
  - a task in automatic mode in a separate copy.

  Both coding tasks reached their turn limit and finished after Resume. The copy's work stayed on its own branch, and the owner's folder was unchanged.

Notes from the run:

- One key serves one request at a time, so Fleet tasks sharing a single key take turns.
- A step approved at the turn limit gets one extra turn. Fleet used to show the limit one higher afterwards; #69 keeps the limit as set, and #73 does the same for Resume.
- The windows stayed hidden for the whole run, so nothing was judged by eye. The next pass with a visible window should look at chat, Fleet and the approval cards.

### Polish after the live run

| PR | What |
|---|---|
| #63 | Each tool step is named by what it touched (the file, folder or command) instead of the tool's name. |
| #64 | A note the model writes before a tool step stays next to that step. |
| #65 | The checklist folds away once every item is done. |
| #66 | An empty Fleet offers the key saved in Settings, and confirmations use calm wording. |
| #67 | Turning on phone pairing shows one note instead of several. |
| #68 | `Orbit --task` can use pool keys linked from Settings. |
| #69 | Fleet keeps the turn limit as the owner set it, also after a step approved at the limit. |
| #70 | Dark theme pass: inputs, selects, toggles, scrollbars and disabled buttons match the rest of the app. |
| #71 | `Orbit --task` falls back to the keys saved in Settings when no fleet key fits. The run links them into its own copy of the pool, so the app's pool isn't changed. |

Live checks:

- **Headless on OpenRouter:** `Orbit --task` with `--provider openrouter` and a DeepSeek model, on a profile whose fleet had no keys, ran on the Settings key and exited 0 with the expected answer.
- **Ollama:** not installed on this machine, so it was not run.

### December 15

| PR | What |
| --- | --- |
| #73 | Resume keeps `maxTurns` as the owner set it and records the extra turns in `turnGrant`. The phone still reads `maxTurns`. |
| #74 | `Orbit --task --provider lmstudio` or `ollama` runs without a key. Before, it stopped at "No key is ready". |
| #75 | Dark theme pass from offscreen renders: regular-weight Settings fields, themed Appearance menus, themed checkboxes, primary buttons in the Fleet forms, a themed chevron on Add guidance, and a stable scrollbar gutter so Fleet tabs don't shift. |
| #76 | Fleet's final answer comes without "Step:" and "Result:" labels. A headless run that stops before a command names the command and says why. |
| #77 | Bridge request `fleet.steer`: a paired phone adds guidance to a fleet task, with the same gates as the other fleet requests. Orbit Android #48 sends it. |
| #79 | Bridge request `fleet.answer`, and fleet task views carry the waiting `question`. A paired phone answers a task that asked something. Orbit Android #50 sends it. Approvals still stay on the desktop. |
| #80 | Browser control, reading only: the `browse_page` tool opens one public page in a hidden offscreen window with its own empty session, after approval. Off until *Let tasks open public web pages* is on in Settings. Local and private addresses are refused, also after DNS; page text reaches the model marked as untrusted. |
| #81 | Local plugins: a folder with `orbit-plugin.json` adds skills and sub-agents (instructions only, never code). Library > Plugins reviews before install, copies only those files, pins a digest and switches a plugin off if they change. |
| #84 | Browser actions: the page `browse_page` opens stays open for the task, and `browser_action` clicks, types (with optional Enter), scrolls, goes back or closes it. Controls are numbered in each reading, so text-only models can act. Clicks and typing ask first and name the exact control; the step is refused if the page changed. |
| #82 | Opt-in Windows sandbox: approved PowerShell commands, in Act and Fleet, run under a write-restricted token that can only write in the task folder and Orbit's sandbox temp folder. |

Notes on #80 to #82:

- **Web pages.** Live in a hidden Electron window: example.com read in about 1 s, a Wikipedia article in about 1.4 s; `localhost`, `169.254.169.254` and a public name that resolves to 127.0.0.1 were refused. Pages with a `<main>` or `<article>` are read from there, which drops menus. Fleet and the phone don't get the tool.
- **Plugins.** The window only ever sends back the digest the owner agreed to; the folder path stays in the main process and install refuses if the folder changed since review. The Plugins tab is lazy-loaded to keep the main bundle near 496 kB, close to the 500 kB check.
- **Sandbox.** `CreateRestrictedToken(DISABLE_MAX_PRIVILEGE | WRITE_RESTRICTED)` with restricting SIDs: Orbit's sandbox SID, RESTRICTED, Everyone and the logon SID. Without the logon SID the process fails with `0xC0000142`; without Everyone PowerShell's runtime fails with `0x80070005`; the token's default DACL must list the same SIDs. Capability SIDs (`S-1-15-3-…`) are rejected as restricting SIDs, so the sandbox SID is a fixed custom `S-1-5-21-…` SID. `test/sandbox.test.ts` runs real sandboxed commands and CI runs on Windows.

Live checks on OpenRouter (`deepseek/deepseek-v4.1-flash-1214`, Settings key), headless from the build, no window:

- **Text task:** "Name three moons of Jupiter, one per line, nothing else." Before #76 the answer came wrapped in `Step:` and `Result:`; after, exactly `Io`, `Europa`, `Ganymede`, exit 0.
- **Coding task with `--folder` and `--auto`:** it added `clamp` to `math.js` and wrote `math.test.js` (6 of 6 pass by hand), then stopped with exit 2 before `node --test`. That is by design: Fleet runs only commands that read files on its own, even in automatic mode.
- **Ollama:** still not installed here, so not run.

The Android branch `orbit/release-lead-20261207` had five polish commits on the remote that the local copy held as rebased copies with the same code. They were merged in with the local tree kept, so the internal worklog those copies carried stays removed.

## What's left

- **Browser control, what's missing** (gap 8). #80 and #84 open, read, click, type and scroll on public pages. Not supported: signed-in pages (the session keeps nothing on purpose), screenshots for vision models, canvas-heavy apps and drag-and-drop. Fleet and the phone don't get the browser tools. Live-checked in a hidden window, but not yet run end to end with a model choosing the actions.
- **Plugins, beyond local skills and sub-agents** (gap 9). No marketplace, publisher signing, or plugin code such as MCP servers and hooks. Code needs verified publishers and per-plugin permissions first.
- **Sandbox, beyond writes.** #82 limits writes only, and only for approved PowerShell commands. Reads and network are not limited, and project hooks and the built-in inspections don't use it. It is off by default until it has seen more real projects; turning it on by default is the next step once it has.
- **Native web search, live check.** The Anthropic and Gemini search paths are tested against recorded stream shapes, not live keys. A long Anthropic search that stops with `pause_turn` ends where it paused rather than continuing.
- **MCP servers that need a client registered by hand** can't sign in yet. Only dynamic registration is supported.
- **Approving from the phone.** The phone can add guidance (#77) and answer a question (#79), but approvals stay on the desktop by design: the phone shows no diff or command review.
- **Flaky tests under load.** `bridge-host` "shortens very large diffs for the phone" has a 100 ms budget and can fail on a busy machine. It passes in CI. `test/command.test.ts` "runs the fixed PowerShell reader and streams bounded output" timed out at 60 s in four CI runs on December 15, the first at 16:28 before the plugins and sandbox merges; each rerun passed. It is the first PowerShell start in that file, so a cold runner is the likely cause, but a real hang in `runApprovedCommand` hasn't been ruled out. On Android, `AnthropicMetadataCancellationTest.leavingModelDiscoveryClosesTheRequest` failed once in CI on a loopback socket timing and passed on rerun.
- **Live provider checks.** OpenRouter passed chat, Act, approvals, continuity and Fleet (above). Fleet also had one live LM Studio pass. The headless CLI passed text and file tasks on OpenRouter with the Settings key; a command in a headless run still needs Task fleet to approve it. Ollama (not installed here) and the other hosted providers (OpenAI, Anthropic, Gemini) have not been run live. See `docs/ASTRA-TASK.md`.
- **Local Fleet servers use the preset addresses.** A Fleet task on LM Studio or Ollama always goes to the default loopback address. Fleet has no way to set a custom address for them yet.

## Checking a change

```
npm run typecheck && npm run lint && npm test && npm run build
npm run screenshots          # every fixture screen in both themes, in .cache/qa-screenshots
npm run test:continuity      # the Electron crash-and-relaunch check
```
