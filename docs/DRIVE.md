# Drive on Windows

## Use a session

1. Put the app you want Drive to use directly behind Orbit. In **Settings > Drive for Windows**, enable
   Drive. "Only these apps" and "Never these apps" decide where it may run; an empty "Only" list means
   any app that is not refused. Terminals, Registry Editor, Task Manager, password managers, remote
   desktop, sign-in and UAC screens and Orbit itself are always refused.
2. Enter a short request. The model sees numbered controls with their kind and a short name. Names that
   look like addresses, links, long numbers or private text are hidden, and field values, document text
   and window titles are never sent. Optional images show a masked overview.
3. Start **Dry-run** to see one proposed step without input. **Ask each step** waits for F8 on every
   step. **Drive** runs safe steps on its own (tabs, tree items, Back, scrolling, caret keys, Calculator
   arithmetic) and asks for typing, Enter and anything whose name suggests a change such as send,
   delete, save, close, sign in or pay.
4. While Drive works, a small Orbit window in the corner shows the app, the current stage, the step the
   model is writing and the step about to run, with a Stop button. Moving the mouse or pressing a key
   pauses Drive; Esc twice stops it. A paused session needs a new start.

### Fast commands

These run without a model when exactly one visible control matches, and use the same gate:

- `click Back`, `go back`, `open the Home tab`, `select Downloads folder`, `press OK button`
- `scroll down`, `scroll up 2` (focused control or the one document, up to 5)
- `type "some text"` into the focused field (always asks)

Anything else, or a name that matches more than one control, goes to the planner.

### From a task

Turn on **Let tasks use Drive** in the same Settings page. An Act task can then call `drive_app` with a
goal. Each call shows an approval card in the chat and uses that chat's provider. Preview runs it as a
dry run. Stopping the task stops Drive.

## Optional voice input

Use a configured connection with a compatible `/audio/transcriptions` endpoint and a supported
transcription model. Built-in OpenAI and compatible custom connections expose the control. No service
is selected as a fallback. The PC needs Windows speech recognition in the current language and microphone
access. The initial request vocabulary uses plain English text.

Hold **Hold to talk** with the pointer or focus it and hold Space. Wait for the microphone indicator.
Speak one short, non-sensitive phrase and release. Windows checks it on the PC. Rejected, uncertain or
multiple phrases stop there. Inspect the local preview and discard the clip if there might be private
speech or background audio. Only **Send audio to transcribe** sends the recognized phrase as audio
to the configured provider. Recognition can miss words. No automatic filter can certify arbitrary audio
as safe. Never dictate credentials, private information or secrets.

The provider transcript fills the request box for review. It cannot start a screen session. Recording
is limited to 12 seconds and local review to 30 seconds. Changing focus cancels voice input. No clip or
transcript is written to chat history or a recording file. Provider handling of submitted data depends
on the service selected.

## Public reference and scope

The [Freefall overview](https://github.com/walidboulanouar/freefall#how-it-works) describes a native client communicating with a local planning service, a separate decision layer, incremental screen and voice input and gated execution. Its [interaction overview](https://github.com/walidboulanouar/freefall#features) includes a floating companion, background and guide modes, spoken responses, shortcuts, a demo, local speech support and timing reports. The [license](https://github.com/walidboulanouar/freefall/blob/main/LICENSE) is MIT. This comparison uses public documentation. Drive uses original code, UI, prompts and tests. No third-party code, assets or protocol definitions were imported.

Orbit keeps provider access in Electron's main process. A short-lived Windows helper owns UI Automation, the screen indicator and the native session. The renderer has no generic input, screenshot or shell interface. No local network listener or remote task interface is needed. Safety decisions are deterministic and independent of model confidence.

## Next

| Order | Area | Gap and acceptance check |
| --- | --- | --- |
| 1 | Live checks | Run the list in HANDOFF.md on a real PC with real apps, microphone and a hosted provider. |
| 2 | Visual guide | Draw a pointer and explain the target without dispatching any input. Test that guide sessions have no input capability. |
| 3 | Companion controls | Pause and resume without a new start, a movable panel, keyboard access and high contrast. |
| 4 | App profiles | Per-app hints (Office ribbons, browser address bar) with redaction tests per profile. |
| 5 | Multiple monitors | Explicit display selection, mixed scaling, negative origins, hot-plug and spanning windows. |
| 6 | Voice | More transcription providers, multilingual recognition, local speech and spoken replies. |
| 7 | Latency | Median and p95 for capture, inference, approval and dispatch on synthetic workloads. |

Background interaction, continuous listening, speculative execution and remote control are outside this rollout. Do not relax the foreground, privacy or approval boundaries to match another product.
