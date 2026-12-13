# Orbit Desktop 0.3.0

## Highlights

- **Keep work going.** One switch in Settings for chats and fleet tasks. Plain status for each reply and task: Watching, Restarted, Needs you, Paused, Done or Off.
- **Growing waits before retries.** A silent or failed request waits 30 seconds, then 1, 2 and up to 5 minutes before Orbit tries again. The status shows the wait.
- **Fleet tasks resume.** A task that was running when Orbit closed continues from its checkpoint on the next launch. Queued tasks stay paused until you start them.
- **MCP tools in chat.** Chats can call tools from configured MCP servers, with an approval card that shows the server, the tool and the arguments.
- **Sub-agents.** Plan and Act can hand a focused task to a named sub-agent defined in a Markdown file.
- **Phone fleet controls.** Paired phones can list, start, pause, resume and stop fleet tasks. Tasks in folders you have not shared stay hidden.

## Fixes

- A shared folder whose name starts with two dots (for example `..notes`) no longer refuses its own files.
- Shell commands run with a clean environment that still includes the variables PowerShell needs to start. Variables that look like keys, tokens or passwords are removed.
- Running Orbit a second time for the same profile now prints a clear message and exits, instead of closing silently.
- The accessibility check no longer hangs when run without the screenshot flag.

## Security

A review of phone pairing, fleet permissions, project hooks, MCP launch, key storage and approvals is in `docs/SECURITY-REVIEW.md`. One folder-check defect was fixed. Known limits are listed there.

## Known limits

- Live provider checks were not run for this release. Hosted providers need your own keys.
- Shell command review is a pattern check. Approval before a command runs is the real safeguard.
- The Android fleet screen is on a separate feature branch.
