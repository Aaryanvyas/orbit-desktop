import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const updateConfig = [
  'provider: github',
  'owner: orcaonmars',
  'repo: orbit-desktop',
  'updaterCacheDirName: orbit-desktop-updater',
  '',
].join('\n');

export function installerName(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a stable desktop version.');
  return 'Orbit-Setup-' + version + '-x64.exe';
}

/** Build metadata only. Nothing here creates a release, uploads files, or writes tags. */
export async function writeUpdateFeed(directory, version) {
  const name = installerName(version);
  const path = join(directory, name);
  const { size } = await stat(path);
  const hash = createHash('sha512');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  const sha512 = hash.digest('base64');
  await writeFile(join(directory, 'latest.yml'), [
    'version: ' + version,
    'files:',
    '  - url: ' + name,
    '    sha512: ' + sha512,
    '    size: ' + size,
    'path: ' + name,
    'sha512: ' + sha512,
    "releaseDate: '" + new Date().toISOString() + "'",
    '',
  ].join('\n'));
}
