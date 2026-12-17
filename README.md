![Orbit Desktop for Windows. Your models. One workspace.](docs/brand/orbit-banner.jpg)

**Chat with your models and run project tasks in parallel on Windows.** Drop 200 screenshots of train fares into a chat with a [supported model](docs/PHOTO-BATCHES.md#capability-check). Review the batches, then click **photo 37** in the answer to check the €17 ticket to Lyon.

<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/brand/photo-fares.png"><img width="100%" src="docs/brand/photo-fares.gif" alt="After approval, Orbit reads 20 groups of 10 fares and makes one text request. The sample answer ranks Lyon (€17), Nice (€21) and Paris (€26). Photo 37 opens the Lyon ticket."></picture>

*This 10-second demo uses fictional fares and a simulated reply. Waits are shortened.* [Still image](docs/brand/photo-fares.png)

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

[Download the installer from the latest release](https://github.com/orcaonmars/orbit-desktop/releases) when available. Until then, sign in to GitHub and extract the artifact from the latest successful [Windows package](https://github.com/orcaonmars/orbit-desktop/actions/workflows/windows-package.yml) run on `main`. Run **Orbit-Setup**. No Node.js or PowerShell needed.

If Windows shows “Windows protected your PC”, choose **More info → Run anyway** only after verifying the installer came from this repo’s Releases and matching its SHA-256 to `SHA256SUMS.txt`. Never ignore a malware or tampering alert.

**From source:** With Node.js 24 and npm 11, [download the source](https://github.com/orcaonmars/orbit-desktop/archive/refs/heads/main.zip), extract it and run `npm ci --ignore-scripts && npm run build && npm start` in Command Prompt from the project folder.
