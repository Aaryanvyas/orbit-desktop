import { describe, expect, it } from 'vitest';
import { PhoneStream, phoneJson, phoneText } from '../src/main/bridge/privacy';

// Made-up values built at run time so that no file holds anything shaped like a real credential.
const filler = 'Ab1-_'.repeat(4);
const token = (prefix: string) => prefix + filler;

describe('phoneText', () => {
  it.each(['sk-', 'gsk_', 'AIza', 'ghp_', 'gho_', 'ghu_', 'ghs_', 'ghr_', 'github_pat_', 'xoxb-', 'xoxp-'])(
    'hides a %s token in running text', prefix => {
      expect(phoneText('use ' + token(prefix) + ' here')).toBe('use [hidden] here');
    });

  it('leaves short or unknown prefixes alone', () => {
    expect(phoneText('sk-short')).toBe('sk-short');
    expect(phoneText('ghx_' + filler)).toBe('ghx_' + filler);
  });

  it('does not hide words that only contain a prefix', () => {
    expect(phoneText('risk-assessment-template')).toBe('risk-assessment-template');
    expect(phoneText('task-' + filler)).toBe('task-' + filler);
    expect(phoneText('token=' + token('sk-'))).toBe('token=[hidden]');
    expect(phoneText('"' + token('sk-') + '"')).toBe('"[hidden]"');
  });

  it('hides labelled values and keeps the label', () => {
    expect(phoneText('Authorization: Bearer abc.def')).toBe('Authorization: Bearer [hidden]');
    expect(phoneText('password=hunter2;')).toBe('password=[hidden];');
    expect(phoneText('API_KEY: "value123"')).toBe('API_KEY: "[hidden]"');
    expect(phoneText('{"client_secret": "value"}')).toBe('{"client_secret": "[hidden]"}');
    expect(phoneText('auth-token = one two')).toBe('auth-token = [hidden] two');
    expect(phoneText('access_token:x, next')).toBe('access_token:[hidden], next');
  });

  it('does not touch ordinary words that contain a label', () => {
    expect(phoneText('The password field is empty.')).toBe('The password field is empty.');
    expect(phoneText('bearer')).toBe('bearer');
  });

  it('replaces pairing codes', () => {
    expect(phoneText('code orbit-desk:1:abc_DEF-123 now')).toBe('code [pairing code] now');
  });

  it('leaves empty text and plain text unchanged', () => {
    expect(phoneText('')).toBe('');
    expect(phoneText('Build passed in 3.2 s')).toBe('Build passed in 3.2 s');
  });
});

describe('phoneJson', () => {
  it('filters every string in nested values and keeps other types', () => {
    const value = { a: [token('sk-'), 1, null, true], b: { c: 'password: x' }, [token('ghp_')]: 'key' };
    const parsed = JSON.parse(phoneJson(value).toString('utf8'));
    expect(parsed.a).toEqual(['[hidden]', 1, null, true]);
    expect(parsed.b).toEqual({ c: 'password: [hidden]' });
    // Object keys are not passed through the filter, only values.
    expect(Object.keys(parsed)).toContain(token('ghp_'));
  });

  it('encodes UTF-8', () => {
    expect(phoneJson({ text: 'café ✓' }).toString('utf8')).toBe('{"text":"café ✓"}');
  });
});

describe('PhoneStream', () => {
  it('holds the unfinished word until whitespace or the end', () => {
    const stream = new PhoneStream();
    expect(stream.push('hello wor')).toBe('hello ');
    expect(stream.push('ld and')).toBe('world ');
    expect(stream.push('', true)).toBe('and');
  });

  it('hides a token that arrives one character at a time', () => {
    const stream = new PhoneStream();
    let out = '';
    for (const char of 'key ' + token('sk-') + ' done') out += stream.push(char);
    out += stream.push('', true);
    expect(out).toBe('key [hidden] done');
  });

  it('holds a label with its value when they arrive apart', () => {
    const stream = new PhoneStream();
    let out = stream.push('Authorization: Bearer ');
    expect(out).toBe('Authorization: ');
    out += stream.push('abc');
    out += stream.push('def ');
    expect(out).toBe('Authorization: Bearer [hidden] ');
  });

  it('drops a word that never ends instead of holding it forever', () => {
    const stream = new PhoneStream();
    expect(stream.push('start ')).toBe('start ');
    expect(stream.push('x'.repeat(9000))).toBe('[hidden]');
    expect(stream.push('y'.repeat(100))).toBe('');
    expect(stream.push('z after')).toBe(' ');
    expect(stream.push('', true)).toBe('after');
  });
});
