import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { updateConfig } from '../scripts/update-feed.mjs';

// Compile the production launcher with a tiny non-executable payload. Every invocation is
// fixture-scoped: no user profile, installed program, real registry key, app launch or release.
it.runIf(process.platform === 'win32')('updates only a marked per-user fixture and preserves its data', async () => {
  const stage = await mkdtemp(join(tmpdir(), 'orbit-update-test-'));
  const root = join(stage, 'package-smoke-' + randomUUID().replaceAll('-', ''));
  const install = join(root, 'Programs', 'Orbit');
  const setup = join(stage, 'Setup.exe');
  const options = { cwd: stage, windowsHide: true, timeout: 20_000, encoding: 'utf8' };
  function run(program, args, code = 0) {
    const result = spawnSync(program, args, options);
    expect(result.status, result.error?.message ?? (result.stdout || '') + (result.stderr || '')).toBe(code);
  }
  const windows = process.env.SystemRoot;
  const mount = ['--package-test', root];
  const update = [...mount, '--updated', '/S', '--force-run'];
  try {
    await mkdir(join(root, 'user-data'), { recursive: true });
    await writeFile(join(root, '.orbit-fixture'), 'Orbit package test fixture');
    await writeFile(join(root, 'user-data', 'sentinel'), 'keep');
    await mkdir(join(stage, 'payload', 'resources', 'app', 'dist', 'main'), { recursive: true });
    await writeFile(join(stage, 'payload', 'resources', 'app', 'dist', 'main', 'index.cjs'), '');
    await writeFile(join(stage, 'payload', 'resources', 'app-update.yml'), updateConfig);
    await writeFile(join(stage, 'payload', 'Orbit.exe'), 'fixture');
    await writeFile(join(stage, 'Uninstall.exe'), 'fixture');
    run(join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), [
      '-NoProfile', '-NonInteractive', '-Command',
      "Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory('payload', 'payload.zip')",
    ]);
    run(join(windows, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), [
      '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001', '/define:SETUP', '/out:Setup.exe',
      '/reference:System.IO.Compression.dll', '/reference:System.Windows.Forms.dll', '/reference:Microsoft.CSharp.dll',
      '/resource:payload.zip,OrbitPayload', '/resource:Uninstall.exe,OrbitUninstaller', resolve('packaging/Launcher.cs'),
    ]);
    run(setup, [...mount, '--verify-package']);
    run(setup, update, 1);
    run(setup, mount);
    expect(await readFile(join(install, '.orbit-install'), 'utf8')).toBe('Orbit Desktop');
    run(setup, [...mount, '--updated'], 2);
    await writeFile(join(install, 'Orbit.exe'), 'previous');
    run(setup, update);
    expect(await readFile(join(install, 'Orbit.exe'), 'utf8')).toBe('fixture');
    expect(await readFile(join(install, 'resources', 'app-update.yml'), 'utf8')).toBe(updateConfig);
    expect(await readFile(join(root, 'user-data', 'sentinel'), 'utf8')).toBe('keep');
    await writeFile(join(install, '.orbit-install'), 'not Orbit');
    run(setup, update, 1);
    expect(await readFile(join(install, '.orbit-install'), 'utf8')).toBe('not Orbit');
  } finally { await rm(stage, { recursive: true, force: true, maxRetries: 5 }); }
}, 60_000);
