import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { downloadArtifact } from '@electron/get';
import { copyReleaseNotices } from './release-notices.mjs';

const { version, devDependencies } = JSON.parse(await readFile('package.json', 'utf8'));
const mac = process.platform === 'darwin';
if ((!mac && process.platform !== 'linux') || !['arm64', 'x64'].includes(process.arch) || !/^\d+\.\d+\.\d+$/.test(version))
  throw new Error('Run the native package build on macOS or Linux.');
const archive = await downloadArtifact({ version: devDependencies.electron, artifactName: 'electron', platform: process.platform, arch: process.arch });
const stage = await mkdtemp(join(tmpdir(), 'orbit-native-'));
const out = resolve('native-artifacts');
const run = (name, args) => execFileSync(name, args, { stdio: 'inherit' });
try {
  await mkdir(out, { recursive: true });
  const root = join(stage, 'root');
  const runtime = mac ? stage : join(root, 'opt', 'orbit-desktop');
  await mkdir(runtime, { recursive: true });
  if (mac) run('ditto', ['-x', '-k', archive, runtime]); else run('unzip', ['-q', archive, '-d', runtime]);
  const appRoot = join(root, 'Applications', 'Orbit Desktop.app');
  if (mac) {
    await mkdir(join(root, 'Applications'), { recursive: true });
    run('ditto', [join(stage, 'Electron.app'), appRoot]);
  }
  const resources = mac ? join(appRoot, 'Contents', 'Resources') : join(runtime, 'resources');
  await rm(join(resources, 'default_app.asar'), { force: true });
  const app = join(resources, 'app');
  await mkdir(app, { recursive: true });
  await cp('dist', join(app, 'dist'), { recursive: true });
  await copyReleaseNotices(app, version);
  await cp('LICENSE', join(app, 'LICENSE'));
  await writeFile(join(app, 'package.json'), JSON.stringify({ name: 'orbit-desktop', productName: 'Orbit Desktop', version, main: 'dist/main/index.cjs' }));
  if (mac) {
    const plist = join(appRoot, 'Contents', 'Info.plist');
    for (const [key, value] of Object.entries({ CFBundleIdentifier: 'io.github.orcaonmars.orbit.desktop',
      CFBundleName: 'Orbit Desktop', CFBundleDisplayName: 'Orbit Desktop', CFBundleShortVersionString: version, CFBundleVersion: version }))
      run('/usr/libexec/PlistBuddy', ['-c', 'Set :' + key + ' ' + value, plist]);
    // Ad hoc signing restores local bundle integrity. This is not a Developer ID signature or notarization.
    run('codesign', ['--force', '--deep', '--sign', '-', appRoot]);
    run('codesign', ['--verify', '--deep', '--strict', appRoot]);
    const pkg = join(out, 'Orbit-Desktop-' + version + '-' + process.arch + '.pkg');
    run('pkgbuild', ['--root', root, '--identifier', 'io.github.orcaonmars.orbit.desktop.pkg', '--version', version, '--install-location', '/', pkg]);
    const listing = execFileSync('pkgutil', ['--payload-files', pkg], { encoding: 'utf8' });
    if (!listing.includes('Orbit Desktop.app/Contents/Resources/app/dist/main/index.cjs')) throw new Error('App missing from installer.');
  } else {
    const arch = process.arch === 'x64' ? 'amd64' : 'arm64';
    await mkdir(join(root, 'DEBIAN'));
    await writeFile(join(root, 'DEBIAN', 'control'), ['Package: orbit-desktop', 'Version: ' + version, 'Architecture: ' + arch,
      'Maintainer: Orcaonmars <338427511+orcaonmars@users.noreply.github.com>',
      'Depends: libgtk-3-0 | libgtk-3-0t64, libnss3, libgbm1, libasound2 | libasound2t64, libxss1, libxtst6, libdrm2, libxkbcommon0, libatspi2.0-0 | libatspi2.0-0t64',
      'Description: Orbit Desktop chat and project workspace', ''].join('\n'));
    const apps = join(root, 'usr/share/applications');
    await mkdir(apps, { recursive: true });
    await writeFile(join(apps, 'orbit-desktop.desktop'), '[Desktop Entry]\nType=Application\nName=Orbit Desktop\nExec=/opt/orbit-desktop/electron\nTerminal=false\nCategories=Utility;\n');
    const deb = join(out, 'orbit-desktop_' + version + '_' + arch + '.deb');
    run('dpkg-deb', ['--root-owner-group', '--build', root, deb]);
    const extracted = join(stage, 'inspect');
    run('dpkg-deb', ['--extract', deb, extracted]);
    const manifest = JSON.parse(await readFile(join(extracted, 'opt/orbit-desktop/resources/app/package.json'), 'utf8'));
    if (manifest.version !== version || manifest.main !== 'dist/main/index.cjs') throw new Error('App manifest mismatch.');
    await readFile(join(extracted, 'opt/orbit-desktop/resources/app', manifest.main));
  }
} finally {
  await rm(stage, { recursive: true, force: true });
}
