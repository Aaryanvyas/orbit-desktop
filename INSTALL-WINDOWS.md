# Install Orbit Desktop on Windows

Orbit Desktop 0.3.0 is a Windows x64 app. The installers are not signed yet, so Windows may warn before they run.

1. Get `Orbit-Setup-0.3.0-x64.exe` (per-user install) or `Orbit-Portable-0.3.0-x64.exe` (no install). Check the SHA-256 hash against the value published with the release.
2. Open the installer as your normal Windows user. Choose **Yes** to install for your account. On a managed PC, ask the administrator if Windows blocks the file.
3. Open **Orbit** from the Start menu. Choose your provider under **Model setup**, select a model, and run the test message. To use a local service, start LM Studio or Ollama first and load a model there.

![Model setup in the dark theme](docs/screenshots/dark/setup.png)

4. The portable edition prepares an app cache for your Windows account on its first launch, under `%LOCALAPPDATA%\Orbit\portable`. Later launches reuse that cache for the same version.

## Uninstall

1. Close Orbit.
2. Open **Uninstall Orbit** from the Start menu, or find **Orbit Desktop** in **Settings**, then **Apps**, then **Installed apps**.
3. At the data prompt, choose **No** to keep chats, keys and settings. Choose **Yes** only to remove that profile.
4. For the portable edition, close Orbit, remove the EXE, and optionally delete `%LOCALAPPDATA%\Orbit\portable`.
