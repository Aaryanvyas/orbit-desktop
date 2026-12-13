# Orbit Desktop

A local-first Windows app for model chat and owner-reviewed project work. Use your own model connection. Chats, checkpoints and keys stay on this PC.

![Chat in the dark theme](docs/screenshots/dark/chat.png)

## What it does

- **Chat with your own model.** Connect LM Studio, Ollama, OpenAI, Anthropic, Google Gemini, OpenRouter or any OpenAI-compatible server.
- **Plan, then Act.** Orbit inspects files in Plan. In Act, every file change shows a diff and every command shows a preview before it runs.
- **Keep work going.** One switch in Settings. Orbit restarts a reply that goes silent, carries on with unfinished steps, and shows a plain status for each chat and task: Watching, Restarted, Needs you, Paused or Done.
- **Task fleet.** Run several long tasks at once with up to 50 keys. Tasks retry with a growing wait, and a task that was running when Orbit closed continues from its checkpoint on the next launch.
- **Phone.** Paired phones can follow tasks and control fleet work. Coding tasks stay in folders you share.
- **MCP tools.** Connect Model Context Protocol servers and choose which tools may run.

![Task fleet in the dark theme](docs/screenshots/dark/task-fleet.png)

![Task controls in the dark theme](docs/screenshots/dark/task-controls.png)

## Install

Download `Orbit-Setup-0.3.0-x64.exe` for a per-user install, or `Orbit-Portable-0.3.0-x64.exe` to run without installing. The installers are unsigned. See [INSTALL-WINDOWS.md](INSTALL-WINDOWS.md).

## Build from source

Windows x64, Node 24 and npm 11 are required.

```powershell
npm ci --ignore-scripts
npm test
npm run lint
npm run build
npm start
```

Run `npm run screenshots` to capture the screens with synthetic data, and `npm run dist` to build the installers into `release-0.3.0/`.

## Documentation

- [User guide](docs/USER-GUIDE.md): tasks, commands, hooks, keys, phone pairing and MCP servers.
- [Release notes](RELEASE-NOTES.md)
- [Continuity](docs/CONTINUITY.md), [security review](docs/SECURITY-REVIEW.md) and [feature comparison](docs/FEATURE-PARITY.md)
- [Phone protocol](docs/PROTOCOL.md)

## License

Apache License 2.0. See `LICENSE`. Third-party packages are listed in `THIRD_PARTY.md` and `THIRD_PARTY_NOTICES.md`.
