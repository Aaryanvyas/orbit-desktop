# Desktop 1.0 reliability review

The checks below use disposable data. Rankings reflect the possible effect on a person’s work, not the number of test cases.

## Connections

1. **High · Stop during a reply.** One buffered response produced both “first” and “late” after Stop at “first”. A blocked reader could also keep waiting for cancellation. Stop now detaches the reader, rejects the turn and drops further text, source cards and usage. A turn has a 15-minute ceiling even inside a longer task. Shorter task and setup limits still win.
2. **Medium · Download recovery.** A stalled local model download could block another for two hours. Cancel also left the final installed-model check running. Both parts now share cancellation. Two minutes without a progress record ends the attempt and lets the user resume it.
3. **Medium · Slow model lists.** When headers arrived but the body timed out, the app blamed the response format. A timeout now offers a retry. Hosted lists have eight seconds, local lists 1.5 seconds and the setup greeting 20 seconds. Error details get at most three seconds before the known HTTP status is used.

[Stream tests](../test/provider-stop.test.ts) cover ordinary and searched replies; [download tests](../test/ollama-setup.test.ts) exercise simulated streaming and final verification. [Diagnostics tests](../test/diagnostics.test.ts) scan the current log and both rotations with synthetic markers. No actual account or download is needed.
