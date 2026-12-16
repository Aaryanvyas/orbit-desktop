import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import { basename, win32 } from 'node:path';
import type { AppUpdater, UpdateInfo } from 'electron-updater';

export const updateInterval = 4 * 60 * 60_000;
type Installer = { file: string; sha512: string; size: number };
type Feed = Pick<AppUpdater, 'autoDownload' | 'allowDowngrade' | 'allowPrerelease' | 'autoInstallOnAppQuit'
  | 'disableDifferentialDownload' | 'disableWebInstaller' | 'logger' | 'setFeedURL'
  | 'checkForUpdates' | 'downloadUpdate' | 'quitAndInstall'>;

export async function installedBuild(packaged: boolean, platform: string, executable: string,
  local: string | undefined, marker = async (path: string) => readFile(path, 'utf8')) {
  if (!packaged || platform !== 'win32' || !local || !win32.isAbsolute(local)) return false;
  const expected = win32.join(local, 'Programs', 'Orbit', 'Orbit.exe');
  if (win32.normalize(executable).toLowerCase() !== expected.toLowerCase()) return false;
  // The portable launcher shares our payload, but uses a different marker and location.
  try { return await marker(win32.join(win32.dirname(executable), '.orbit-install')) === 'Orbit Desktop'; }
  catch { return false; }
}

function installer(info: UpdateInfo) {
  const version = info.version;
  const tag = (info as UpdateInfo & { tag?: string }).tag;
  if (!/^\d+\.\d+\.\d+$/.test(version) || (tag !== version && tag !== 'v' + version)
    || !Array.isArray(info.files) || info.files.length !== 1 || 'packages' in info) return;
  const asset = info.files[0];
  if (asset.url !== 'Orbit-Setup-' + version + '-x64.exe' || !asset.size || !Number.isSafeInteger(asset.size)
    || asset.size < 1 || asset.size > 2_147_483_647 || asset.isAdminRightsRequired
    || !/^[A-Za-z0-9+/]{86}==$/.test(asset.sha512) || 'sha2' in asset) return;
  return { name: asset.url, size: asset.size, sha512: asset.sha512 };
}

async function intact(update: Installer) {
  try {
    const stats = await lstat(update.file);
    if (!stats.isFile() || stats.size !== update.size) return false;
    const digest = createHash('sha512');
    for await (const bytes of createReadStream(update.file)) digest.update(bytes);
    return digest.digest('base64') === update.sha512;
  } catch { return false; }
}

/** Schedule just one lookup/download at a time. No prompts or installs on ordinary exit. */
export function watchUpdates(feed: Feed, changed: (ready: boolean) => void) {
  feed.logger = null;
  feed.allowDowngrade = false;
  feed.allowPrerelease = false;
  feed.autoInstallOnAppQuit = false;
  feed.disableDifferentialDownload = true;
  feed.disableWebInstaller = true;
  // Start the background transfer ourselves, after validating the only allowed asset.
  feed.autoDownload = false;
  feed.setFeedURL({ provider: 'github', owner: 'orcaonmars', repo: 'orbit-desktop' });

  let ready: Installer | undefined;
  let checking = false;
  let restarting = false;
  let stopped = false;
  let cancel: (() => void) | undefined;
  async function check() {
    if (checking || stopped || ready) return;
    checking = true;
    try {
      const result = await feed.checkForUpdates();
      if (stopped || !result?.isUpdateAvailable) return;
      const expected = installer(result.updateInfo);
      if (!expected) return;
      cancel = () => result.cancellationToken?.cancel();
      const [file] = await feed.downloadUpdate(result.cancellationToken);
      if (stopped || !file || basename(file) !== expected.name) return;
      const download = { file, size: expected.size, sha512: expected.sha512 };
      if (await intact(download) && !stopped) {
        ready = download;
        changed(true);
      }
    } catch { /* Offline, incomplete releases and failed transfers retry on the next check. */ }
    finally { checking = false; cancel = undefined; }
  }

  const timer = setInterval(() => void check(), updateInterval);
  timer.unref();
  const initialCheck = check();
  return {
    initialCheck,
    get ready() { return Boolean(ready); },
    async restart(busy: () => boolean) {
      if (!ready || stopped || restarting) throw new Error('No update is ready.');
      restarting = true;
      try {
        if (!await intact(ready)) {
          ready = undefined;
          changed(false);
          throw new Error('The downloaded update changed. Orbit will check again later.');
        }
        if (stopped || busy()) throw new Error('Finish or pause your work before restarting Orbit.');
        feed.quitAndInstall(true, true);
      } catch (error) {
        restarting = false;
        throw error;
      }
    },
    dispose() {
      stopped = true;
      cancel?.();
      clearInterval(timer);
    },
  };
}

export async function installedUpdater(changed: (ready: boolean) => void) {
  const { NsisUpdater } = await import('electron-updater/out/NsisUpdater.js');
  return watchUpdates(new NsisUpdater(), changed);
}
