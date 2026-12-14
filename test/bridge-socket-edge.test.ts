import { connect } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { DeskBridge, defaultBridgeConfig } from '../src/main/bridge/server';
import { DeskClient } from '../src/main/bridge/client';
import { frame } from '../src/main/bridge/frames';
import { PhoneHost, type HostDeps } from '../src/main/bridge/host';
import { generateKeyPair } from '../src/main/bridge/noise';
import { decodeQr } from '../src/main/bridge/protocol';

const shared = process.platform === 'win32' ? 'C:\\Work\\site' : '/work/site';
const bridges: DeskBridge[] = [];
const clients: DeskClient[] = [];
afterEach(async () => {
  for (const client of clients.splice(0)) client.close();
  for (const bridge of bridges.splice(0)) await bridge.close();
});

async function setup() {
  let bridge: DeskBridge;
  const deps: HostDeps = {
    name: () => 'TEST-PC', version: () => '0.3.0', threads: () => [], busy: () => false,
    allows: path => bridge.allows(path),
    async create() { throw new Error('not used'); },
    async send() { /* not used */ }, async act() { /* not used */ }, async decide() { /* not used */ },
    stop: () => undefined, publish: (task, event) => bridge.publish(task, event),
  };
  const logs: Record<string, unknown>[] = [];
  bridge = new DeskBridge({
    identity: generateKeyPair(), host: new PhoneHost(deps), bind: '127.0.0.1', addresses: () => ['192.168.1.20'],
    config: { ...defaultBridgeConfig(), enabled: true, port: 0, folders: [{ id: 'site', name: 'site', path: shared }] },
    save: async () => undefined, log: entry => logs.push(entry as Record<string, unknown>),
  });
  bridges.push(bridge);
  await bridge.start();
  return { bridge, logs };
}

function client(bridge: DeskBridge, options: { deskKey?: Buffer; identity?: ReturnType<typeof generateKeyPair>; pair?: boolean } = {}) {
  const offer = decodeQr(bridge.createOffer().qr);
  const value = new DeskClient({ host: '127.0.0.1', port: bridge.port!, deskKey: options.deskKey ?? offer.key,
    identity: options.identity ?? generateKeyPair(), ...(options.pair === false ? {} : { pair: { id: offer.pairing, code: offer.code } }) });
  clients.push(value);
  return value;
}

/** Opens a plain socket, writes bytes and resolves true once the desk closes it. */
function rawClosed(port: number, bytes: Buffer, timeout = 8000) {
  return new Promise<boolean>(done => {
    const socket = connect({ host: '127.0.0.1', port });
    socket.on('error', () => undefined);
    const timer = setTimeout(() => { socket.destroy(); done(false); }, timeout);
    socket.once('connect', () => socket.write(bytes));
    socket.once('close', () => { clearTimeout(timer); done(true); });
  });
}

const reasons = (logs: Record<string, unknown>[]) => logs.filter(entry => entry.event === 'closed').map(entry => entry.reason);

describe('bridge sockets', () => {
  it('closes a socket that sends garbage instead of a handshake', async () => {
    const { bridge, logs } = await setup();
    expect(await rawClosed(bridge.port!, frame(Buffer.alloc(48, 7)))).toBe(true);
    expect(reasons(logs)).toContain('damaged');
  }, 15_000);

  it('closes a socket that sends an empty frame', async () => {
    const { bridge, logs } = await setup();
    expect(await rawClosed(bridge.port!, Buffer.from([0, 0]))).toBe(true);
    expect(reasons(logs)).toContain('damaged');
  }, 15_000);

  it('fails the handshake when the phone expects a different desk key', async () => {
    const { bridge, logs } = await setup();
    const phone = client(bridge, { deskKey: generateKeyPair().publicKey });
    await expect(phone.connect()).rejects.toThrow();
    expect(await phone.closedSoon(5000)).toBe(true);
    expect(reasons(logs)).toContain('damaged');
  }, 15_000);

  it('closes a session whose first sealed request is not hello', async () => {
    const { bridge, logs } = await setup();
    const phone = client(bridge);
    await phone.connect();
    await expect(phone.request('ping')).rejects.toThrow('closed');
    expect(reasons(logs)).toContain('no-hello');
  }, 15_000);

  it('closes a session that says hello with another protocol version', async () => {
    const { bridge, logs } = await setup();
    const phone = client(bridge);
    await phone.connect();
    await expect(phone.request('hello', { protocol: 99 })).rejects.toThrow('closed');
    expect(reasons(logs)).toContain('unsupported-version');
  }, 15_000);

  it('rejects pending requests when the phone disconnects and lets the saved phone reconnect', async () => {
    const { bridge } = await setup();
    const identity = generateKeyPair();
    const deskKey = decodeQr(bridge.createOffer().qr).key;
    const phone = client(bridge, { identity });
    await phone.connect();
    await phone.request('hello', { protocol: 1 });
    const pending = phone.request('ping');
    phone.close();
    await expect(pending).rejects.toThrow('closed');
    const again = client(bridge, { identity, deskKey, pair: false });
    expect(await again.connect()).toMatchObject({ name: 'TEST-PC' });
    await again.request('hello', { protocol: 1 });
    await expect(again.request('ping')).resolves.toEqual({});
  }, 15_000);

  it('refuses an unpaired phone with a readable error and no session', async () => {
    const { bridge } = await setup();
    const phone = client(bridge, { pair: false });
    expect(await phone.connect()).toMatchObject({ error: 'not-paired' });
    expect(await phone.closedSoon(5000)).toBe(true);
  }, 15_000);
});
