# Keep work going: Orbit compared with Task-Continuity-Agent

The original is `orcaonmars/task-continuity-agent`, a Windows app that keeps a task going across silent models, worker restarts and long jobs. This note records what Orbit now takes from it, and what it deliberately leaves out.

## What Orbit has now

- **One switch.** Settings → Keep work going → "Keep work going on its own". Off means Orbit only sends what you ask. The stall limit sits under the switch and is disabled when it is off.
- **Good defaults.** On, with a 90 second silence limit. Orbit restarts a silent reply up to twice.
- **Automatic steps.** Plan and Act replies end with a STATUS line. Orbit continues unfinished work up to six automatic steps, then stops and says so. A stop hook can add a next step for trusted projects.
- **Plain status words.** Each chat reply and each fleet task shows one of: Watching, Restarted, Needs you, Paused, Done, or Off. The words and detail lines come from `src/continuity-status.ts`, which the chat, the fleet screen and the tests all share.
- **Looping and drift checks** for fleet tasks, reused from `src/main/fleet/monitor.ts`.

## What the original does that Orbit does not (yet)

| Original | Orbit | Why not yet |
| --- | --- | --- |
| Durable task folder per task; runs resume after the app or worker restarts | Chats are saved, but a run that was in flight does not resume after the app quits | Needs a resume journal for chat turns; fleet tasks already persist |
| Time budget per task (0.1 to 72 hours), with a fresh budget on Resume | Fleet tasks take an optional time budget (0.1 to 72 hours). Active time counts against it; when it runs out the task pauses with "Time budget used." and Resume grants a fresh budget. The task row shows the time left. Chat keeps its step limits (7 turns, 6 automatic steps) | Chat runs are short and the step limits keep their cost predictable |
| Progress measured from durable output changes; scratch files do not count | Progress is the model's STATUS line plus silence detection | Output-change tracking needs per-task file hashing |
| Background jobs tracked by PID and survive restarts | No detached jobs in chat | Large change; fleet shell commands are the nearest equivalent |
| Acceptance check: required files and review evidence tied to file hashes | Not present | Needs a per-task definition of done |

## Next steps

1. End-to-end test of a stalled reply in the main process (the restart path is covered by status tests, not yet by a full run).
2. Decide whether a time budget belongs in Orbit or stays a step limit.
3. Resume journal for chat runs, if the owner wants runs to continue after a restart.
