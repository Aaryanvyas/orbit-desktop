import { execFile } from 'node:child_process';
import { join } from 'node:path';
import type { DriveSetup } from '../../drive-types';
import { isKeylessProvider, isLocalProvider, requiresProviderKey, type Connection } from '../../shared';
import { providerUrl } from '../provider';

function probeDesktop() {
  return new Promise<boolean>(resolve => {
    execFile(join(__dirname, 'OrbitDrive.exe'), ['--check-desktop'], { windowsHide: true, encoding: 'utf8',
      timeout: 3500, maxBuffer: 1024, env: { SystemRoot: process.env.SystemRoot } },
    (error, text) => resolve(!error && text.trim() === '{"desktop":true}'));
  });
}

/** Reads only the selected connection configuration. The probe checks the Windows desktop, not its contents. */
export async function driveSetup(connection: Connection | undefined, check: boolean, windows: boolean,
  probe = probeDesktop): Promise<DriveSetup> {
  const desktop = windows ? check ? await probe().catch(() => false) ? 'ready' : 'unavailable' : 'unchecked' : 'unsupported';
  if (!connection?.model.trim()) return { desktop, model: 'missing-model' };
  try {
    const recipient = isKeylessProvider(connection.kind) && !isLocalProvider(connection.kind) ? 'ChatGPT through your installed client'
      : new URL(providerUrl(connection.kind, connection.url)).origin;
    return { desktop, model: requiresProviderKey(connection.kind) && !connection.keyMask ? 'missing-key' : 'ready', recipient };
  } catch { return { desktop, model: 'invalid-destination' }; }
}
