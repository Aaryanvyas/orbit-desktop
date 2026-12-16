import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { DesktopDiagnostics, type DiagnosticEvent } from '../src/main/diagnostics';

it('rotates local diagnostics and drops unrecognized data', () => {
  const directory = mkdtempSync(join(tmpdir(), 'orbit-log-test-'));
  try {
    const log = new DesktopDiagnostics(join(directory, 'orbit.log'), 128);
    const privateText = 'C:\\Fixture\\shared\\notes.txt fake content and credentials';
    for (let index = 0; index < 30; index++) log.record('renderer-exited');
    log.record(privateText as DiagnosticEvent);
    const logs = readdirSync(directory);
    expect(logs.sort()).toEqual(['orbit.log', 'orbit.log.1', 'orbit.log.2']);
    for (const file of logs) {
      expect(statSync(join(directory, file)).size).toBeLessThanOrEqual(128);
      expect(readFileSync(join(directory, file), 'utf8').includes(privateText)).toBe(false);
    }
    expect(readFileSync(join(directory, 'orbit.log'), 'utf8')).toContain('unexpected-event');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it('never writes credential-shaped input to the active log or either rollover', () => {
  // Only impossible, in-memory canaries. On failure assert a count, never log text.
  const markers = [
    'Authorization: Bearer <fixture>', 'x-api-key: <fixture>', 'api_key=<fixture>',
    'sk-' + '<fixture>', 'AIza' + '<fixture>', 'access_token=<fixture>',
  ];
  const looksPrivate = /\bbearer\s+\S+|\b(?:x-)?api[-_]?key\s*[:=]|\b(?:sk-|AIza)\S+|\baccess_token\s*=/i;
  expect(markers.every(line => looksPrivate.test(line))).toBe(true);
  const directory = mkdtempSync(join(tmpdir(), 'orbit-safe-log-'));
  try {
    const log = new DesktopDiagnostics(join(directory, 'orbit.log'), 128);
    for (const marker of markers) {
      log.record(marker as DiagnosticEvent);
      log.record('main-rejected');
    }
    const files = readdirSync(directory);
    expect(files).toHaveLength(3);
    for (const file of files) {
      const lines = readFileSync(join(directory, file), 'utf8').trim().split('\n');
      expect(lines.filter(line => looksPrivate.test(line)).length).toBe(0);
      expect(lines.every(line => /^\S+ (?:main-rejected|unexpected-event)$/.test(line))).toBe(true);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
