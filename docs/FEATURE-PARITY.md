# Feature parity: Orbit against Codex, Claude Code and Cline

This table lists the features and customization options in three tools, and where Orbit stands on each one. It is a working document, so update a row when its status changes.

**Sources.** Codex: developers.openai.com/codex (slash commands, CLI features, config reference, app features; some pages redirect to learn.chatgpt.com). Claude Code: code.claude.com/docs (slash commands, hooks, settings, permissions, checkpointing, sub-agents). Cline: docs.cline.bot (Plan & Act, checkpoints, auto-approve, rules, skills, hooks, MCP, CLI reference). Some reference pages were read as summaries, so details in the "Notes" column may be incomplete. Where a row is marked "not verified", check the live docs before relying on it.

**Status.** `done` means the feature works in this branch and has tests or a fixture. `partial` means part of it works. `planned` means it is scheduled (see `docs/ASTRA-TASK.md` for the remaining work). `skipped` means it is out of scope, with the reason.

## Chat and agent loop

| Feature | Codex | Claude Code | Cline | Orbit | Notes |
| --- | --- | --- | --- | --- | --- |
| Interactive chat with streaming replies | yes | yes | yes | done | Streaming with thinking and stop. |
| Plan mode (read-only exploration) | `/plan` | `/plan`, permission mode `plan` | Plan mode | done | Plan and Act are separate modes. History carries over. |
| Act mode (edits and commands with approval) | yes | default mode | Act mode | done | Writes and commands wait at the approval gate. |
| Approval for file writes | yes | yes | yes | done | Diff preview on the chat card before anything is written. |
| Approval for shell commands | yes | yes | yes | done | Commands run in the workspace, with risk notes. |
| Read-only tools without asking | yes | yes | yes | partial | A setting lets reads skip approval (`approveReads`). |
| Auto-approve categories (per action type) | approval policy | permission rules | per-category toggles | partial | Reads only. Edits, commands and external tools are always gated in chat. Planned: per-category toggles. |
| Full-auto / YOLO mode | `never` approval | `bypassPermissions` | YOLO | partial | Fleet has Automatic mode with a confirmation. Chat has none, on purpose. |
| Ask the user a question mid-task | yes | yes | yes | done | `ask_user` tool. |
| Checklist / task progress | plan updates | task list | focus chain | done | `update_todos` tool and the checklist card. |
| Finish signal | yes | yes | yes | done | `finish` tool. |
| Stop / cancel a reply | yes | Esc | yes | done | |
| Retry, edit and branch a message | Esc Esc edit-and-fork | rewind | yes | done | Comparison view for alternative answers. |
| Compare two answers | no | no | no | done | Orbit feature. |
| Context usage display | `/status` | `/context` | yes | done | Token count against the model's context window. |
| Auto-compact long chats | yes | `/compact`, auto | `/smol`, agentic | done | `compaction.ts`. Manual `/compact` in the composer. |
| Fork or branch a conversation | `/fork` | `/branch`, `/fork` | no | planned | Branching already exists for messages. A whole-chat fork is not built. |
| Side question without context | `/side`, `/btw` | `/btw` | no | planned | |
| Recap the session | `/recap` | `/recap` | no | planned | |
| Export chat as Markdown | `/export` | `/export` | no | planned | Chats can be copied. Export to a file is not built. |
| Resume a past chat | `/resume` | `/resume` | history | done | Library and search. |
| Search the chat | no | no | no | done | Chat search. |
| Image inputs | yes | yes | yes | done | Attachments and drag-in. |
| Document inputs (PDF, DOCX, text) | yes | yes | yes | done | `attachment-text.ts`, `docx.ts`. |
| Voice dictation | `/voice` | `/voice` | no | done | `dictation.ts`. |
| Web search | `--search` | web tools | yes | skipped | Needs a provider-side search API. The app keeps data local and does not run search itself. Revisit with a provider integration. |
| Browser control | no | Chrome extension | yes | skipped | Out of scope for a local-first chat app. |
| Computer use (desktop control) | yes | no | no | skipped | Out of scope. |

## Instructions, rules and memory

| Feature | Codex | Claude Code | Cline | Orbit | Notes |
| --- | --- | --- | --- | --- | --- |
| Project instruction file | `AGENTS.md` | `CLAUDE.md` | `.clinerules`, `AGENTS.md` | done | Reads `ORBIT.md`, `AGENTS.md`, `CLAUDE.md` and `.clinerules`. Every file that exists is used. |
| Personal instructions for all projects | `AGENTS.md` in home | `~/.claude/CLAUDE.md` | global rules | done | `ORBIT.md` in the Orbit data folder. |
| Instruction file discovery by walking up folders | yes | yes | yes | planned | Only the workspace root is read today. |
| Rules that apply only to some paths | no | path-scoped rules | `paths:` frontmatter | planned | |
| Toggle individual rules | no | no | yes | planned | |
| Memory of past work | `memories` | auto memory | no | planned | Not built. |
| Import memory from another tool | `/import` | `/import` | no | skipped | |

## Commands and shortcuts

| Feature | Codex | Claude Code | Cline | Orbit | Notes |
| --- | --- | --- | --- | --- | --- |
| Custom slash commands from Markdown files | `/prompts:` | `.claude/commands` (now skills) | `/newrule`, workflows | done | `.orbit/commands` in the project and a personal folder. |
| Built-in slash commands | about 60 | about 90 | about 5 | partial | Compaction, plan and model switching are in the composer. Most of Codex's and Claude Code's commands are out of scope for a chat app. |
| `@` file mention | yes | yes | yes | partial | The composer attaches files. Inline `@` search is planned. |
| `!` run a local shell command | yes | `!` bash mode | no | planned | |
| Keyboard shortcuts sheet | yes | `/keybindings` | no | done | `shortcuts-sheet.tsx`. |
| Customizable keybindings | yes | yes | no | planned | |
| Prompt history with Up and Down | yes | yes | yes | done | Draft cache. |
| Queue a follow-up while the model works | Tab | yes | yes | planned | Follow-up during a reply waits for the reply to finish. |

## Models and reasoning

| Feature | Codex | Claude Code | Cline | Orbit | Notes |
| --- | --- | --- | --- | --- | --- |
| Model picker | `/model` | `/model` | yes | done | `model-menu.tsx`. |
| Multiple providers | OpenAI | Anthropic | many | done | OpenAI, Anthropic, OpenRouter, Gemini, and OpenAI-compatible endpoints. |
| Reasoning / thinking effort | `model_reasoning_effort` | `/effort`, `effortLevel` | `--thinking` | partial | Thinking stream is shown. Effort control is planned. |
| Separate model for planning | `plan_mode_reasoning_effort` | plan mode | Plan and Act models | planned | |
| Fast mode | `/fast` | `/fast` | no | skipped | Depends on a provider tier that Orbit does not expose. |
| Model fallback | `fallbackModel` | `fallbackModel` | no | planned | |
| Key pool across many keys | no | no | no | done | Up to 50 keys, least-used selection, cooldowns, Retry-After. Fleet only. |

## Settings and customization

| Feature | Codex | Claude Code | Cline | Orbit | Notes |
| --- | --- | --- | --- | --- | --- |
| Settings screen | `/config` | `/config` | settings panel | done | |
| Themes | `/theme`, custom themes | `/theme` | theme | done | Dark, light and midnight. |
| Accent colors and fonts | yes | yes | yes | partial | Accent and reading font exist. Custom fonts are not built. |
| Output style | no | `outputStyle` | no | planned | |
| Status line | `/statusline` | `/statusline` | no | skipped | The desktop window has its own status display. |
| Notifications when a reply finishes | yes | yes | yes | partial | Fleet and quick-ask notifications. Chat notifications are planned. |
| Sandbox / permission profile | `sandbox_mode` | `/sandbox`, permissions | auto-approve | partial | Workspace confinement and command review. No OS sandbox. |
| Allow/ask/deny rules per tool | yes | `permissions.allow/ask/deny` | auto-approve | planned | |

## Hooks, skills and extensions

| Feature | Codex | Claude Code | Cline | Orbit | Notes |
| --- | --- | --- | --- | --- | --- |
| Lifecycle hooks | `hooks` (inline) | 34 events | `.cline/hooks` | planned | Next after continuity: PreToolUse and Stop first. |
| Skills (folders with SKILL.md) | yes | yes | yes | planned | |
| Sub-agents | `[agents]` roles | `.claude/agents` | `spawn_agent` | partial | Markdown definitions in `.orbit/agents` or the owner's folder. The `delegate` tool runs one task as a plain model call with no tools, so no approval is needed. Sub-agents cannot edit files or run commands. |
| Workflows (saved multi-step procedures) | no | `/workflows` | `/workflows` | planned | |
| MCP servers (stdio) | yes | yes | yes | done | `src/main/mcp/client.ts`, tested against a fixture server. |
| MCP servers over HTTP | yes | yes | yes | planned | |
| MCP tools inside chat | yes | yes | yes | done | Act mode offers each server's tools as `mcp__server__tool`. Every call shows its arguments and waits for approval. Tested with the echo fixture. |
| Plugins / marketplace | yes | yes | yes | skipped | Not planned for this release. |
| Scheduled tasks (automations) | yes | `/schedule` | cron | planned | |

## Code review and version control

| Feature | Codex | Claude Code | Cline | Orbit | Notes |
| --- | --- | --- | --- | --- | --- |
| Diff review of changes | `/diff` | `/diff` | yes | done | Diff view on each proposed change. |
| Review a change set | `/review` | `/code-review` | no | planned | |
| Checkpoints of files and chat | no | yes | yes | done | Each change is checkpointed. Restore a checkpoint's files from the activity list. |
| Restore files only, or chat only | no | yes | yes | partial | Files: per-checkpoint restore. Chat: retry, edit and version branches keep the earlier reply. A separate rewind command is not built. |
| Git worktrees for parallel tasks | yes | `/batch` | `--worktree` | planned | |
| Commit and PR helpers | yes | `/ship` | no | skipped | Orbit does not push or open PRs for the user. |

## Continuity (Task Continuity Agent, ported)

| Feature | Source | Orbit | Notes |
| --- | --- | --- | --- |
| Stall detection (no reply for a time limit) | Task Continuity | done for fleet and chat | Chat waits 30 seconds to 5 minutes, set in Settings. Fleet waits two minutes. |
| Loop detection (same reply three times) | Task Continuity | done for fleet | |
| Drift detection (replies ignore the goal) | Task Continuity | done for fleet, partial for chat | |
| Auto-continue on `STATUS: CONTINUE` | Task Continuity | done for fleet and chat | Chat has a Settings switch. Fleet always continues. |
| Escalation after repeated corrections | Task Continuity | done for fleet | |

## Phone and fleet

| Feature | Orbit | Notes |
| --- | --- | --- |
| Android pairing (Noise, QR) | done | `src/main/bridge/`, `docs/PROTOCOL.md`. |
| Approve and drive chat tasks from the phone | done | Shares the desktop approval gate. |
| Fleet visible from the phone | done (desktop side) | `fleet.list` in `docs/PROTOCOL.md`. The Android screen is open in `docs/ASTRA-TASK.md`. |
| Start fleet tasks from the phone | done (desktop side) | `fleet.start`, text only, shares the coding-task rate limit. |
| Pause, resume and stop fleet tasks from the phone | done (desktop side) | `fleet.control`. |
