import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { appendFile, lstat, readFile, realpath, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installerName, writeUpdateFeed } from './update-feed.mjs';

export function windowsPackage(version) {
  const setup = installerName(version);
  return {
    directory: version === '0.1.0' ? 'release' : 'release-' + version,
    setup,
    zip: 'Orbit-Portable-' + version + '-x64.zip',
  };
}

// A signature changes both the size and the digest. Generate every receipt
// from the finished bytes, never from the unsigned copy in the build step.
export async function finalize(root, version) {
  const { directory, setup, zip } = windowsPackage(version);
  const folder = resolve(root, directory);
  if (relative(await realpath(root), await realpath(folder)) !== directory || !(await lstat(folder)).isDirectory()) {
    throw new Error('Expected a local Windows package directory.');
  }
  for (const name of [setup, zip, 'latest.yml', 'SHA256SUMS.txt']) {
    const path = join(folder, name);
    const info = await lstat(path).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (info && (!info.isFile() || info.nlink !== 1)) throw new Error('Expected an ordinary package file: ' + name);
    if ((name === setup || name === zip) && !info?.size) throw new Error('Missing Windows package: ' + name);
  }
  await writeUpdateFeed(folder, version);
  const lines = [];
  for (const name of [setup, zip, 'latest.yml']) {
    const hash = createHash('sha256');
    for await (const data of createReadStream(join(folder, name))) hash.update(data);
    lines.push(hash.digest('hex') + '  ' + name);
  }
  await writeFile(join(folder, 'SHA256SUMS.txt'), lines.join('\n') + '\n');
  return { directory, setup, zip, version };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { version } = JSON.parse(await readFile('package.json', 'utf8'));
  const files = await finalize('.', version);
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, Object.entries(files).map(([key, name]) => key + '=' + name + '\n').join(''));
  }
}
