# Drive on Windows

## Check setup

In **Check Drive setup**, check the selected connection's destination before starting. Use
**Check this PC** if the Windows helper isn't starting. This checks the signed-in desktop
without capture, input or a provider request. For an online model check, use **Test connection**
in Settings.

## Open Drive quickly on Windows

In **Windows tray and shortcut**, choose either the tray menu or **Ctrl + Alt + Shift + D**.
The tray shows status without an app name, and has **Open Drive Settings** and **Stop Drive**.
These controls never start capture, recording, or input. Both are off by default and are
removed when Orbit exits. If Windows reserves the shortcut, Orbit leaves it off.

## Use a session

If you're new to Drive, open **Try Drive without sharing your screen** in Settings. Try a
Calculator highlight, a Save review or a refused system window. These examples use made-up
controls; they do not use a model, capture your screen or move the pointer.

1. Put the app you want Drive to use directly behind Orbit. In **Settings > Drive for Windows**, enable
   Drive. "Only these apps" and "Never these apps" decide where it may run; an empty "Only" list means
   any app that is not refused. Terminals, Registry Editor, Task Manager, password managers, remote
   desktop, sign-in and UAC screens and Orbit itself are always refused.
2. Enter a short request. The model sees numbered controls with their kind and a short name. Names that
   look like addresses, links, long numbers or private text are hidden, and field values, document text
   and window titles are never sent. Optional images show a masked overview.
3. Keep **Dry-run** (the default) for one proposed step with no input. **Guide** can mark up to
   three visible controls with boxes, rings or arrows, in the order listed in the companion.
   The click-through marks last up to eight seconds. Esc or moving the mouse dismisses them.
   Guide never clicks or types. For spoken guidance, choose **Read the Guide marks aloud on
   this PC** before you start. This uses an installed Windows voice and no speech provider.
   It is off by default and silence does not stop the written guide.
4. **Ask each step** waits for a physical F8 press and release for each step. **Drive** can follow a
   direct, low-risk click or scroll you name in Settings. It briefly shows the target first. Planned
   actions, typing, keystrokes and changes such as Save, Delete, Send and Pay always require F8.
   Approval is for one operation only. The F8 prompt expires after 20 seconds without granting approval.
5. The corner shows the proposal as it forms, then the final control and operation. Review the exact
   input in the Windows prompt. **Reject** ends the run. **Pause** or move the mouse to cancel the
   pending step. **Resume** reads the original window again and requires F8 for every remaining step.
   Up to three completed steps stay visible. Hovering over a button is the only time the
   companion takes clicks. It moves clear of the target.
6. **Stop** or press Esc twice to end the session, even while paused. Other physical input takes
   control back; in Guide or preview it ends the session. The original two-minute deadline and
   12-step cap still apply. Start again to change windows or after changing the display layout.

### Use a control without moving the pointer

In Windows Settings, choose **Pointer-free** and name one visible navigation button or tab,
such as “Click Back” or “Select the Home tab”. The app must be directly behind Orbit. After
the review appears, press and release F8 on the PC, or choose Reject. Orbit uses the control's
Windows accessibility action rather than moving the pointer or pressing an app key.
It stops after one control. This does not need a model, screenshot or key.

Pointer-free will stop on unsupported controls, changes such as Save or Delete, another window,
mouse movement or Stop. It never falls back to clicking and cannot be invoked from a task.

### Ask about a window

In a Windows chat, send **What’s on my screen?** on its own. Check the model and destination in
the dialog before choosing **Share once**. The helper uses preview mode for a single reading of
the window behind Orbit, not the whole desktop. The image contains a numbered layout and coarse,
masked button samples. UI Automation supplies short control names, not the document underneath.
Use an image-capable model. No search, planner, command or input runs. The screenshot is not
saved to the conversation. Phone requests and queued messages cannot start this flow.

### Fast commands

These run without a model when exactly one visible control matches, and use the same gate:

- `click Back`, `go back`, `open the Home tab`, `select Downloads folder`, `press OK button`
- `scroll down`, `scroll up 2` (focused control or the one document, up to 5)
- `type "some text"` into the focused field (always asks)

Anything else, or a name that matches more than one control, goes to the planner.

### Review the last session timing

A Settings run has a **Last session timing** panel after it stops. Observation, planning,
display, local review, action and settle timings help explain where it waited. Planning
includes any model wait; native execution is not a measure of when the app's pixels change.
Sessions that stop before a native acknowledgment may not have review or execution timings.
These are in-memory durations only, not saved logs or a record of window content.

### Notes for one app

In Drive Settings, save a short, non-sensitive preference for the app's exact program filename.
For example, write “Prefer the Home tab” for an editor that has one. Choose **Share the matching
app note for this request** before a run if you want the selected model to see it. Orbit
shares only the matched program's note, only when it needs a model, and resets the choice
after you start. Notes never change approvals and cannot be used by a phone, a task, or a
one-time screen question. Edit or remove the note from Settings.

### Reuse a dry-run draft

In **Saved dry runs**, give your short request a name and choose **Save current request**.
Do not save private details. Load it any time as a fresh Dry-run with images off. Orbit
doesn't save past screen contents, coordinates, recorded steps or approvals in a draft.
Check the app behind Orbit and press Start to preview it. Model-free phrases include
“zoom in” or “next tab” for an exactly named visible button, and “scroll down a little”.
These phrases still ask when acting.

### From a task

Turn on **Let tasks use Drive** in the same Settings page. An Act task can then call `drive_app` with a
goal. Each call shows an approval card in the chat and uses that chat's provider. Preview runs it as a
dry run. Every live task step waits for F8. Stopping the task or turning off task access stops Drive.

## Optional voice input

**On this PC** is the default. It uses the Windows speech recognizer installed for the chosen
speech language. Check Windows Settings > Time & language > Speech or add a speech pack if
none is listed. Voice stays on the PC: Orbit receives the text, not an audio clip. No provider
connection or key is needed to dictate. A connection is needed only if you then start a request
that uses a model.

Hold **Hold to talk** with the pointer or focus it and hold Space. Wait for the microphone
indicator. Speak one short, non-sensitive phrase and release. Windows checks it on the PC.
Rejected, uncertain or multiple phrases stop there. Check the words, then choose **Use this text**
or **Discard**. The text fills the request box but cannot start a screen session.

On a connection with a compatible audio transcription endpoint you can instead select
**With the selected connection** and choose a transcription model. Only **Send audio to
transcribe** sends the clip to that connection. Listen for background speech yourself: detection
can miss words, and no automatic filter can certify audio as safe. Never dictate credentials,
private information or secrets. No recording is sent if local recognition fails.

Recording lasts up to 12 seconds; local review lasts up to 30 seconds. Changing focus
cancels voice input. Neither the clip nor its text is written to a recording or added to chat.
If you choose provider transcription, its handling of the clip depends on the selected service.

## Implementation

Orbit uses its own Windows helper, policy checks, prompts, controls and fixtures. Electron’s main
process owns the selected provider connection. The renderer never gets raw screenshots or a
general input interface. The native helper uses physical UI Automation coordinates and verifies
the target again before input. Only the companion placement uses display-independent units.

## Live checks for a Windows PC session

These are manual checks, **not** results from CI. Use disposable windows and demo data, a standard
Windows account and a model you are allowed to use. Do not enter credentials or use private content.

1. Build and launch Orbit. Put Calculator behind it. Open Settings → Drive for Windows. Confirm
   Drive is off initially, then enable it. Dry-run “Click plus” must not change Calculator.
2. Choose Guide. Check a single direct highlight and caption, then a request that points out
   two or three Calculator controls. Verify their numbered marks match the companion and do not
   intercept input. Try Esc and mouse movement to dismiss. Repeat without moving: the marks should
   disappear after eight seconds. No input should occur in any run.
3. In Ask each step, review a Calculator operation. Move during the F8 prompt: the old step must
   not run. Resume from the lower button; only a fresh F8 press and release may run the new step.
   Use Pause and Stop separately. Check that Esc twice works even while paused.
4. In Calculator, choose Pointer-free and “Click plus.” Confirm F8 activates only the single
   named control, with the pointer still in its original spot. Reject once and try an unsupported
   or risky control to confirm neither runs. Separately, use an approved model for a harmless multi-step goal. Check streaming in the
   corner, reject a proposal, and verify it never runs. In a second run, check the last three steps,
   button-only hit areas and that an intended target is never covered by the companion.
5. Arrange two monitors with one to the left or above the primary. Repeat Guide and an approved
   harmless click at 125%, 150% and 200%, with Calculator on each monitor and across the seam.
   Confirm the same control lights up and receives the click. Change the layout between reading
   and approval and confirm the old target is refused.
6. In a blank Notepad window, check that typing harmless sample text waits for F8. Select a Save
   control for review and reject it. Put Calculator in Never and confirm it cannot be read or driven.
   Check a built-in blocked app with a dry run only, without entering any text into that app.
7. In Chat, ask “What’s on my screen?” Cancel once, then share a demo Calculator window once.
   Check for a text answer about visible controls, no saved screenshot and no input. Stop another
   request during the reply and verify it does not retry.
8. Enable task access. Check the local approval card and preview before a harmless task. Stop it
   during review, then repeat with task access turned off mid-review. Neither may run the old step.
9. Test **On this PC** with “click plus” and an installed second speech language. Confirm no
   provider request, discard once and then use the reviewed text. If testing provider transcription,
   explicitly select it and send a harmless reviewed clip. Neither path starts Drive. Leaving Settings
   cancels recording or review.

Record the Windows version, display layout and scaling, app, observed result and any failures.
Keep screenshots, voice clips, private labels and provider details out of the test record.

## Freefall parity

This is a product-behavior inventory, not a compatibility claim. Reviewed upstream
[`e369e3ecf673`](https://github.com/walidboulanouar/freefall/commit/e369e3ecf6733df6e6de389d2050f487c8f361cf) and its
[v0.2.0 release](https://github.com/walidboulanouar/freefall/releases/tag/v0.2.0)
on 16 December 2026. Sources: [README](https://github.com/walidboulanouar/freefall/blob/e369e3ecf6733df6e6de389d2050f487c8f361cf/README.md),
[Windows preview](https://github.com/walidboulanouar/freefall/blob/e369e3ecf6733df6e6de389d2050f487c8f361cf/clients/windows/README.md),
[client notes](https://github.com/walidboulanouar/freefall/blob/e369e3ecf6733df6e6de389d2050f487c8f361cf/clients/README.md), [privacy](https://github.com/walidboulanouar/freefall/blob/e369e3ecf6733df6e6de389d2050f487c8f361cf/SECURITY.md),
[protocol and saved routines](https://github.com/walidboulanouar/freefall/blob/e369e3ecf6733df6e6de389d2050f487c8f361cf/protocol/README.md),
[benchmarks](https://github.com/walidboulanouar/freefall/blob/e369e3ecf6733df6e6de389d2050f487c8f361cf/BENCHMARKS.md) and the upstream
[desktop controls](https://github.com/walidboulanouar/freefall/blob/e369e3ecf6733df6e6de389d2050f487c8f361cf/app/Sources/FreefallApp/SettingsView.swift),
[task history](https://github.com/walidboulanouar/freefall/blob/e369e3ecf6733df6e6de389d2050f487c8f361cf/app/Sources/FreefallApp/HistoryView.swift) and
[command menu](https://github.com/walidboulanouar/freefall/blob/e369e3ecf6733df6e6de389d2050f487c8f361cf/app/Sources/FreefallApp/PopoverView.swift).
These are descriptions of independently written behavior; Orbit does not use Freefall code,
assets, installers, models or wire protocol.

**In Drive** means available on Windows with the existing policy. **Adapt** is the Windows
parity work, not a claim that it already ships. **Different** explains why the upstream
behavior is not a fit. Physical Windows checks are separate from automated fixture coverage.

### Session and controls

| Freefall behavior | Orbit on Windows |
| --- | --- |
| Menu bar status, lightweight typed command entry, configurable keyboard shortcuts, optional startup at login | **Adapt:** expose a conscious Drive entry with its live status and controls. Orbit already has Quick Ask and existing desktop startup policy; a shortcut must not silently activate capture or input. |
| Push-to-talk from another app, optional floating microphone, sound/visual listening feedback | **In Drive:** held Space or pointer in Settings, visual recording, release, text review or discard. **Adapt:** one explicit local mic session. No background or hidden listening. |
| One-click Stop, dedicated stop shortcut, double Escape, held input release | **In Drive:** Stop and double Esc work during review and pause. Single-step bounded input rather than sustained held gestures. |
| Takeover on real keyboard or mouse input, pause, optional assistive pointer tolerance | **In Drive:** physical input cancels pending work; resume requires a fresh reading and approval. **Different:** do not relax takeover detection to tolerate drift. |
| Dry-run, foreground Drive, app-targeted Background, and Guide | **In Drive:** Dry-run by default, Ask each step, Drive and read-only Guide. **Adapt:** a cursor-free semantic interaction for one visible verified control with affirmative review. No unseen-window or raw background input. |
| Confirm/cancel UI with countdown, configurable wait and permission to turn off confirmations | **In Drive:** exact-step F8, Reject or stop; timeout rejects. **Different:** confirmations cannot be disabled; approval never comes from elapsed time, a model or a phone. |
| Custom companion appearance, reduce motion, pointer travel/speed/trails, idle cursor following, permission to see the overlay | **In Drive:** fixed corner companion, themed states, streaming proposals, click-through, automatic move away from targets. **Adapt:** readable status without cursor animation or capturing the overlay. |
| Command box answer card, rich written replies, copy and insert | **In Drive:** read-only screen answers in Chat with one-time consent. **Adapt:** written visual guidance and copy only. Insertion is not a side effect of receiving an answer. |
| Guide points out controls and draws boxes, circles, arrows, highlights, numbers, labels, notes or freehand marks; Escape clears marks | **In Drive:** click-through outline for a verified control. **Adapt:** bounded numbered guidance and written captions. No arbitrary coordinates, credential targets or untrusted overlay content. |

### Voice, visibility and privacy

| Freefall behavior | Orbit on Windows |
| --- | --- |
| Microphone selection, short held clips, voice activity, partial and final transcripts, clear transcription errors | **In Drive:** system input, bounded local validation and clear failure. **Adapt:** on-device transcript review; no planning from partial speech. |
| WAV input and CLI input source selection | **Different:** no file ingestion into a live Drive session. Dictate or paste text consciously into Settings. |
| Cloud transcription through more than one provider, model/language choice, local loopback speech server | **In Drive:** reviewed cloud clip to explicitly configured audio endpoint. **Adapt:** Windows speech recognition with selected installed language as the keyless local path. No fallback or second recipient. |
| Optional downloaded on-device speech models, show progress, reuse or remove weights | **Adapt:** use Windows speech packs managed by Windows, not a second kit or model installer. |
| Spoken answers, local/cloud engine, select voice and rate, test, interrupt and avoid hearing itself | **Adapt:** off by default; local installed voice, test/stop, no cloud voice or listening while speaking. |
| Whole display or private app capture; continuous changed frames; exclude app IDs, hide own windows; user disclosure | **In Drive:** exact foreground window, read-only masked changed frames only on request, app lists and visible indicator; per-screen answer recipient consent. **Adapt:** make the selected destination and data clearly visible before a session. **Different:** no whole-display or unattended stream. |
| UI Automation/Accessibility metadata, password omission, target identity and visibility, multi-display/DPI support | **In Drive:** app preflight, secure controls excluded, physical coordinates per monitor, verify target and layout again. No private field values, document text or credentials go to a model. |
| Off-screen rendering, window capture border, native platform permissions and app identity | **In Drive:** Windows helper, mixed-scale geometry and its own visible read indicator. Does not change UAC, Windows privacy permissions or signing policy. |
| Scoped app notes, optional local recent memory, manual clear | **Adapt:** owner-written app-scoped notes with explicit use and reconsideration at each app boundary. **Different:** do not build automatic cross-app memory from screen or speech. |
| Local task book, recent actions and timings, Copy log, Replay in dry-run | **In Drive:** last three completed steps in the companion. **Adapt:** ephemeral sanitized summaries, dry-run review and timing without recording prompts, images or audio. |
| Save confirmed named routines from successful tasks and run against matching accessibility labels | **Adapt:** user-saved request text or a dry-run template, not a replay of recorded commands. Any live input still gets fresh verification and consent. |
| Local timing logs and replay, synthetic latency benchmark and optional live benchmark, no telemetry | **Adapt:** local mock readiness check and aggregate phase timings only; no content logs or CI on an actual keyboard, microphone or screen. |

### Planning, providers and distribution

| Freefall behavior | Orbit on Windows |
| --- | --- |
| Pick hosted, router, compatible self-hosted or local models; use existing ChatGPT plan through signed-in CLI | **In Orbit:** shared provider list, keyless local setup and installed-client sign-in. Drive follows configured image capabilities and never opens CLI auth files. |
| Account management, credentials in OS store, redacted errors, disclose provider and routing | **In Orbit:** OS-protected credentials, provider bindings and reviewed connections. **Adapt:** a Drive-specific preflight; no credentials in processes not using them, logs or fixtures. |
| Provider/model catalog and readiness checks, offline model list, opt-in provider ping, explain fixes | **In Orbit:** Settings checks a selected connection and lists Ollama models. **Adapt:** a Drive checklist and offline demo; no general scan or chargeable checks just by opening Drive. |
| Scripted offline model and dry-run during onboarding; repeat setup and native permission prompts | **Adapt:** Drive demo with synthetic controls, no permission prompts, capture, keys, network or input; main onboarding stays independent. |
| Instant commands for current UI, scroll/repeat, typing, app/folder/link launch, key combos | **In Drive:** named current control, focused scroll and quoted literal text. **Adapt:** narrow current-window phrases that remain inside the same gate. **Different:** no launches, arbitrary shortcuts, external destinations or shell commands from a screen agent. |
| Line-by-line plans, fresh observations, accessibility references, coordinate fallback, drag/right/double clicks and held inputs | **In Drive:** one plan line per current snapshot with bounded streamed preview, revalidation and local rejection. **Different:** no arbitrary coordinates, continuous gestures or model-supplied control sequences. |
| Separate decision model for addressing, risk, staleness, completion and a speed/settle control | **In Drive:** strict local validation, foreground and freshness checks. **Adapt:** measure observation and planning stages without granting a decision provider approval or sharing a second copy. |
| Optional pointer grounding model or computer-use provider for pixel actions, fast local/remote planner backend | **Different:** only identified, visible UI Automation controls; no remote pointer or coordinate executor. Local providers remain selectable. |
| Always-on realtime voice and screen, start acting while user talks, delegated tool calls and second-model planning | **Different:** one user-started session, completed text and explicit review. No always-on audio/visibility and no unreviewed or delegated autonomy. |
| Brain server, external client control, MCP tools, status, agent start/stop and raw observations | **Different:** no new external Drive surface. The existing local task path previews by default and requires local approval and local F8. |
| Terminal runner, connection/permission doctor, headless sample, fixture clients and test exports | **In Orbit:** existing headless text runner. **Adapt:** local Drive fixture reserved for tests and an offline Settings demo. No headless Windows capture/input. |
| macOS installer, signature permissions, release checks and rollback, Windows MSI and Linux preview packages | **In Orbit:** Windows installer, portable artifact and GitHub update integration are separate from Drive. No copied packaging, Linux/macOS port, release or tag in this work. |
