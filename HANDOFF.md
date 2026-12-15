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

## What's left

- **Browser control** (gap 8). All three tools now ship it. It needs a separate browser profile, approval for each site, and defences against instructions planted in pages before it is safe to add. Not started.
- **Plugins** (gap 9). Distributing third-party code needs a trust model first: signing, per-plugin permissions and updates. Not started.
- **OS-level sandbox.** Orbit confines tools to the task folder and reviews every command, but it has no Windows sandbox such as AppContainer. Codex and Claude Code have one.
- **Native web search, live check.** The Anthropic and Gemini search paths are tested against recorded stream shapes, not live keys. A long Anthropic search that stops with `pause_turn` ends where it paused rather than continuing.
- **MCP servers that need a client registered by hand** can't sign in yet. Only dynamic registration is supported.
- **Steering from the phone.** Guidance can be added on the desktop only; the bridge has no `fleet.steer` call.
- **Flaky test under load.** `bridge-host` "shortens very large diffs for the phone" has a 100 ms budget and can fail on a busy machine. It passes in CI.
- **Live provider checks.** See `docs/ASTRA-TASK.md`. Hosted chat, Plan, Act and fleet runs need authorized credentials. Fleet on local servers had one live LM Studio pass. Ollama and the hosted providers in Fleet are unverified.
- **Local Fleet servers use the preset addresses.** A Fleet task on LM Studio or Ollama always goes to the default loopback address. Fleet has no way to set a custom address for them yet.

## Checking a change

```
npm run typecheck && npm run lint && npm test && npm run build
npm run screenshots          # every fixture screen in both themes, in .cache/qa-screenshots
npm run test:continuity      # the Electron crash-and-relaunch check
```
