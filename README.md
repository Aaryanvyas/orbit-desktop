![Orbit Desktop for Windows. Your models. One workspace.](docs/brand/orbit-banner.jpg)

**[Download](https://github.com/orcaonmars/orbit-desktop/releases/latest)** (when released) · [Install](#install-on-windows-x64) · [简体中文](README.zh-CN.md) · [FAQ](docs/FAQ.md)

**Chat and run project tasks side by side on Windows.** Connect to OpenAI, Anthropic, Gemini or OpenRouter. Run local models with Ollama.

Connect directly to a [supported OpenAI model](docs/PHOTO-BATCHES.md#capability-check) and drop 200 train fare screenshots into chat. Approve the batches, then click **photo 37** in the answer to check the €17 ticket to Lyon.

<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/brand/photo-fares.png"><img width="100%" src="docs/brand/photo-fares.gif" alt="After approval, Orbit reads 20 groups of 10 fares and makes one text request. The sample answer ranks Lyon (€17), Nice (€21) and Paris (€26). Photo 37 opens the Lyon ticket."></picture>

*This 10-second demo uses fictional fares and a simulated reply. Waits are shortened.* [Still image](docs/brand/photo-fares.png)

<p align="center"><a href="docs/screenshots/showcase/chat.png"><img src="docs/screenshots/showcase/chat.png" width="49%" alt="A chat calculates a field study total with Python and shows a table"></a>
  <a href="docs/screenshots/showcase/fleet.png"><img src="docs/screenshots/showcase/fleet.png" width="49%" alt="A Fleet task investigating retries, with a checkpoint and guidance for the next turn"></a>
  <br>
  <a href="docs/screenshots/showcase/settings.png"><img src="docs/screenshots/showcase/settings.png" width="49%" alt="Settings with the model connection and its test button"></a>
  <a href="docs/screenshots/showcase/drive.png"><img src="docs/screenshots/showcase/drive.png" width="49%" alt="Drive for Windows with lists of permitted and excluded apps"></a></p>

## Why Orbit Desktop

- Give parallel Fleet tasks separate Git branches without disturbing the files you’re editing.
- [Steer a task](docs/ENGINEERING.md) from a paired Android phone. Review changes on your PC.
- By default, Act asks before editing files or running commands. Drive can preview a step in a Windows app without clicking.

## Install on Windows x64

- Download the installer from the latest release when available. For the current build, sign in to GitHub, open the latest successful [Windows package](https://github.com/orcaonmars/orbit-desktop/actions/workflows/windows-package.yml) run on `main`, download and extract **Orbit-Windows-x64** and run **Orbit-Setup**.
- If Windows shows “Windows protected your PC”, choose **More info → Run anyway** only for a trusted installer from this repo’s Releases after matching its SHA-256 to `SHA256SUMS.txt`. Never ignore malware or tampering alerts.
- **From source:** With Node.js 24 and npm 11, extract the [source ZIP](https://github.com/orcaonmars/orbit-desktop/archive/refs/heads/main.zip) and run `npm ci --ignore-scripts && npm run build && npm start` in Command Prompt from the project folder.
