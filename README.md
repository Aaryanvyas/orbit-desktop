# Orbit Desktop

Orbit Desktop is a Windows app for chatting with a model, running project tasks in parallel and reviewing changes before they land.

<p align="center">
  <a href="docs/screenshots/showcase/chat.png"><img src="docs/screenshots/showcase/chat.png" width="49%" alt="A chat calculates a field study total with Python and shows a table"></a>
  <a href="docs/screenshots/showcase/fleet.png"><img src="docs/screenshots/showcase/fleet.png" width="49%" alt="A Fleet task investigating retries, with a checkpoint and guidance for the next turn"></a>
  <br>
  <a href="docs/screenshots/showcase/settings.png"><img src="docs/screenshots/showcase/settings.png" width="49%" alt="Settings with the model connection and its test button"></a>
  <a href="docs/screenshots/showcase/drive.png"><img src="docs/screenshots/showcase/drive.png" width="49%" alt="Drive for Windows with lists of permitted and excluded apps"></a>
</p>

## Why Orbit Desktop

**Give each task its own copy.** Fleet can put two tasks on separate Git branches without disturbing the files you’re editing. [Steer a task](docs/ENGINEERING.md) from a paired Android phone and review the proposed changes on your PC.

**See the next step first.** Plan inspects your project. Act shows edits and commands for review by default. For a Windows app, Drive can preview a step without clicking anything.

## Install on Windows x64

[Download the installer from the latest release](https://github.com/orcaonmars/orbit-desktop/releases) and run **Orbit-Setup**. Until the first release, sign in to GitHub, open the latest successful [Windows package](https://github.com/orcaonmars/orbit-desktop/actions/workflows/windows-package.yml) run on `main` and extract its artifact. No Node.js or PowerShell needed.

**Build from source:** With Node.js 24 and npm 11, [download the source](https://github.com/orcaonmars/orbit-desktop/archive/refs/heads/main.zip), extract it and run `npm ci --ignore-scripts && npm run build && npm start` in Command Prompt from the folder containing `package.json`.
