# Orbit Desktop FAQ

**Where do I get the Windows app?**

Open [Windows package](https://github.com/orcaonmars/orbit-desktop/actions/workflows/windows-package.yml?query=branch%3Amain)
while signed in to GitHub. Pick the latest successful run on `main`. Download and extract
the artifact starting with `Orbit-Windows-x64-`. Artifacts expire after 14 days.
Use Orbit-Setup for an installed copy or extract the portable ZIP.
Check the file against the included SHA256SUMS.txt before running it. The
[release download](https://github.com/orcaonmars/orbit-desktop/releases/latest) is for published builds only.

**Do I need an API key?**

No. [Use Ollama](OLLAMA.md) on this PC or sign in with an eligible plan through the
installed client. [Hosted API connections](PROVIDERS.md) use their own credentials
and can incur charges, including for a connection test.

**What leaves my PC?**

Orbit keeps chat history on the PC. A hosted model receives your request and the
context included with it. Review the destination before sharing files. If you enable
**Provider relay**, Orbit shows the next service and the exact text before you share.
Choose **Cancel** to keep that text from going to the next service.
[How Orbit protects your work](SECURITY.md)

**Can I send 200 photos to any model?**

No. [Large photo reviews](PHOTO-BATCHES.md#capability-check) need a supported direct
connection. Check the model, batches and request count before approving. A stopped
request may still be billed.

**Can I control Fleet from Android?**

[Pair a phone](PAIRING.md) and enable Fleet access. You can answer questions and
stop tasks. Approve Fleet changes on the PC. Disconnecting does not stop a task.
