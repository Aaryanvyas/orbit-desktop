# Drive on Windows

## Use a session

1. Put the app you want Drive to use directly behind Orbit. In **Settings > Drive for Windows**, enable
   Drive. "Only these apps" and "Never these apps" decide where it may run; an empty "Only" list means
   any app that is not refused. Terminals, Registry Editor, Task Manager, password managers, remote
   desktop, sign-in and UAC screens and Orbit itself are always refused.
2. Enter a short request. The model sees numbered controls with their kind and a short name. Names that
   look like addresses, links, long numbers or private text are hidden, and field values, document text
   and window titles are never sent. Optional images show a masked overview.
3. Keep **Dry-run** (the default) for one proposed step with no input. **Guide** draws a
   click-through outline and “Click here” caption for up to eight seconds. You do the clicking.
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

### From a task

Turn on **Let tasks use Drive** in the same Settings page. An Act task can then call `drive_app` with a
goal. Each call shows an approval card in the chat and uses that chat's provider. Preview runs it as a
dry run. Every live task step waits for F8. Stopping the task or turning off task access stops Drive.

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
2. Choose Guide. Check the border and caption, move to dismiss and confirm no click occurred.
   Repeat without moving: it should disappear after eight seconds.
3. In Ask each step, review a Calculator operation. Move during the F8 prompt: the old step must
   not run. Resume from the lower button; only a fresh F8 press and release may run the new step.
   Use Pause and Stop separately. Check that Esc twice works even while paused.
4. With an approved model, use a harmless multi-step Calculator goal. Check streaming in the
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
9. Use push-to-talk in a quiet room with the test phrase “click plus”. Discard once. Repeat and
   send the reviewed clip to the configured transcription service. Confirm the transcript only
   fills the request box and that leaving Settings turns Drive off.

Record the Windows version, display layout and scaling, app, observed result and any failures.
Keep screenshots, voice clips, private labels and provider details out of the test record.
