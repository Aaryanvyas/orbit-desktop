import { expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm, writeFile, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeHistory } from '../src/main/history-codec';
import { Storage } from '../src/main/storage';
import { providerBinding } from '../src/main/provider';

vi.mock('electron', () => ({ safeStorage: {
  getSelectedStorageBackend: () => 'gnome_libsecret',
    isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (value: string) => Buffer.from(value).reverse(),
  decryptStringAsync: async (value: Buffer) => ({ result: Buffer.from(value).reverse().toString(), shouldReEncrypt: false }),
} }));

it('binds a protected credential to the account slot, provider and canonical endpoint', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orbit-credentials-'));
  const storage = new Storage(dir);
  const base = providerBinding({kind: 'custom', url: 'https://service.example/v1/'});
  const other = providerBinding({kind: 'custom', url: 'https://other.example/v1'});
  try {
    await storage.storeKey('site', 'synthetic', base);
    expect(await storage.key('site', providerBinding({kind: 'custom', url: 'https://service.example/v1'}))).toBe('synthetic');
    await expect(storage.key('site', other)).rejects.toThrow('unlock');
    await copyFile(join(dir, 'credential-site.bin'), join(dir, 'credential-other.bin'));
    await expect(storage.key('other', base)).rejects.toThrow('unlock');
    await storage.storeKey('phone-identity', 'synthetic');
    await expect(storage.key('phone-identity', base)).rejects.toThrow('model credential');
    await expect(storage.storeKey('PHONE-IDENTITY', 'other', base)).rejects.toThrow('model credential');
    expect(await storage.key('phone-identity')).toBe('synthetic');
    const path = join(dir, 'credential-old.bin');
    await writeFile(path, Buffer.from('synthetic').reverse());
    expect(await storage.key('old', base)).toBe('synthetic');
    expect((await readFile(path)).toString()).not.toContain('synthetic');
    await expect(storage.key('old', other)).rejects.toThrow('unlock');
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});

it('keeps identity and fleet slots out of saved chat connections', () => {
  const result = decodeHistory(JSON.stringify({
    connections: ['Phone-Identity', 'fleet-1234', 'chat'].map(id => ({
      id, kind: 'custom', name: 'Local', url: 'https://service.example/v1', model: 'example',
    })),
  }));
  expect(result.data.connections.map(item => item.id)).toEqual(['chat']);
  expect(result.problem?.settingsReset).toBe(true);
});
