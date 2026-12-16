import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { appendFile, link, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { finalize, windowsPackage } from './windows-artifacts.mjs';

const version = '1.2.3';
const { directory, setup, zip } = windowsPackage(version);
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'orbit-package-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, directory);
  await mkdir(folder);
  const path = name => join(folder, name);
  await writeFile(path(setup), 'test installer');
  await writeFile(path(zip), 'test runtime');
  return { root, path };
}

test('receipts match the final installer bytes and only the requested download files', async t => {
  const { root, path } = await fixture(t);
  await writeFile(path('unrelated.exe'), 'excluded');
  await finalize(root, version);
  const original = await readFile(path('latest.yml'), 'utf8');
  await appendFile(path(setup), ' changed after build');
  assert.deepEqual(await finalize(root, version), { directory, setup, zip, version });
  const feed = await readFile(path('latest.yml'), 'utf8');
  const installer = await readFile(path(setup));
  const digest = createHash('sha512').update(installer).digest('base64');
  assert.notEqual(feed, original);
  assert.equal(feed.split(digest).length, 3);
  assert.ok(feed.includes('    size: ' + installer.length + '\n'));
  assert.ok(feed.includes('  - url: ' + setup + '\n'));
  assert.ok(!feed.includes(zip));
  const sums = [];
  for (const name of [setup, zip, 'latest.yml']) {
    sums.push(createHash('sha256').update(await readFile(path(name))).digest('hex') + '  ' + name);
  }
  assert.equal(await readFile(path('SHA256SUMS.txt'), 'utf8'), sums.join('\n') + '\n');
});

test('a missing or empty download fails before writing any receipts', async t => {
  const { root, path } = await fixture(t);
  await rm(path(zip));
  await assert.rejects(finalize(root, version), /Missing Windows package/);
  await writeFile(path(zip), '');
  await assert.rejects(finalize(root, version), /Missing Windows package/);
  await assert.rejects(readFile(path('latest.yml')), { code: 'ENOENT' });
});

test('reject a linked receipt and malformed version before changing anything', async t => {
  const { root, path } = await fixture(t);
  await link(path(setup), path('latest.yml'));
  await assert.rejects(finalize(root, version), /ordinary package/);
  assert.equal(await readFile(path(setup), 'utf8'), 'test installer');
  for (const value of ['../1.2.3', '1.2.3-beta', '1.2.3\nkey=test']) {
    assert.throws(() => windowsPackage(value), /stable desktop version/);
  }
});
