// Run after the build. The real application only sees an isolated profile and a loopback provider.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { once } from 'node:events';

const root = resolve('.cache');
await mkdir(root, { recursive: true });
const electron = join(execFileSync(process.execPath, ['scripts/run-electron.mjs', '--prepare'], { encoding: 'utf8' }).trim(), 'electron.exe');
const profile = await mkdtemp(join(root, 'continuity-test-'));
const file = join(profile, 'orbit-v1.json');
const counts = new Map();
let unexpected = 0;
const server = createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/v1/chat/completions' || req.headers.authorization) {
    unexpected++;
    res.writeHead(400).end();
    return;
  }
  let body = '';
  for await (const chunk of req) body += chunk;
  const { model, messages } = JSON.parse(body);
  if (model !== 'Local model') {
    unexpected++;
    res.writeHead(400).end();
    return;
  }
  const name = messages.findLast(m => m.role === 'user' && m.content.startsWith('Scenario '))?.content.slice(9);
  const count = (counts.get(name) ?? 0) + 1;
  counts.set(name, count);
  console.log('Loopback stream', name, count);
  const prefix = 'A clear night';
  if (count > 1 && messages.at(-2)?.content !== prefix) {
    res.writeHead(400).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  const send = content => res.write('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n');
  if (count === 1 || name.startsWith('queued-')) { send(prefix); return; } // Leave the socket open until Orbit cancels it.
  setTimeout(() => {
    send('A clear');
    send(' night is ideal for stargazing.');
    res.end('data: [DONE]\n\n');
  }, 900);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const config = {
  firstRun: false, lastSeenVersion: '999.0.0', theme: 'midnight', activeConnection: 'local',
  quickAsk: { enabled: false, key: 'Alt+Shift+Space' },
  connections: [{ id: 'local', name: 'Observatory', kind: 'custom', model: 'Local model',
    url: 'http://127.0.0.1:' + server.address().port + '/v1' }],
  continuity: { autoContinue: true, stallSeconds: 30 }, threads: [],
};
async function stage(name, enabled = true, seed) {
  const data = seed ? structuredClone(seed) : JSON.parse(await readFile(file, 'utf8'));
  data.continuity.autoContinue = enabled;
  // The verify stage moves the default to another endpoint. Later stages must use the original one again.
  if (name === 'changed') data.connections[0].url += '/different';
  if (name === 'verify') {
    data.connections[0].model = 'New default model';
    data.connections.push({ ...data.connections[0], id: 'elsewhere', url: data.connections[0].url + '/other' });
    data.activeConnection = 'elsewhere';
  }
  if (name === 'budget') data.threads.unshift({ id: 'budget', mode: 'chat', title: 'One minute', updated: Date.now(),
    options: { budgetMinutes: 1 }, connectionId: 'local', messages: [] });
  await writeFile(file, JSON.stringify(data));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electron, [resolve('scripts/continuity-app.cjs'), '--user-data-dir=' + profile, '--stage=' + name],
    { env, stdio: 'inherit', windowsHide: true });
  const timer = setTimeout(() => child.kill(), 125_000);
  try {
    const [code] = await once(child, 'exit');
    assert.equal(code, 0, 'Electron did not finish ' + name);
  } finally { clearTimeout(timer); }
}
try {
  await stage('stall', true, config);
  await stage('off', false);
  await stage('budget');
  await stage('close');
  // Replay the same real, durable checkpoint with two independently disqualifying settings.
  const checkpoint = JSON.parse(await readFile(file, 'utf8'));
  assert.ok(checkpoint.threads.some(t => t.resume && t.messages.at(-1)?.text === 'A clear night'));
  await stage('changed', true, checkpoint);
  await stage('disabled', false, checkpoint);
  assert.equal(counts.get('close'), 1);
  assert.equal(unexpected, 0);
  await writeFile(file, JSON.stringify(checkpoint));
  await stage('crash');
  const crashed = JSON.parse(await readFile(file, 'utf8'));
  assert.ok(crashed.threads.some(t => t.resume && t.messages.at(-1)?.text === 'A clear night'));
  await stage('verify', true, crashed);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  for (const name of ['stall', 'budget', 'close', 'crash', 'stop', 'off']) {
    const thread = saved.threads.find(item => item.messages.some(m => m.text === 'Scenario ' + name));
    assert.ok(thread && !thread.resume, 'No stale bookmark for ' + name);
    const stopped = name === 'stop' || name === 'off';
    assert.equal(counts.get(name), stopped ? 1 : 2, 'Request count for ' + name);
    const index = thread.messages.findIndex(m => m.text === 'Scenario ' + name);
    const reply = thread.messages[index + 1];
    assert.equal(reply.status, stopped ? 'cancelled' : 'done');
    assert.equal(reply.text, stopped ? 'A clear night' : 'A clear night is ideal for stargazing.');
    assert.notEqual(thread.messages[index + 2]?.role, 'assistant');
  }
  assert.equal(counts.size, 6);
  // Known skip: recovery of queued follow-ups (four chats whose replies stay open) is not driven yet.
  // The app queues follow-ups per chat, so this needs its own driver. See HANDOFF.md.
  assert.equal(unexpected, 0, 'The original model and endpoint are the only permitted destinations.');
  console.log('Continuity passed across eight launches, six status labels and two refusals. Queued-reply recovery is a known skip.');
} finally {
  server.closeAllConnections();
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
