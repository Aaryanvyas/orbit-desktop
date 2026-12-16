import { describe, expect, it } from 'vitest';
import { enteringMessages } from '../src/ui/use-message-entry';

const idle = { thread: 'a', sending: false, streaming: false, reply: 'prior' };
const send = { ...idle, pending: 'a', sending: true };
const stream = { ...send, streaming: true };
const done = { ...idle, reply: 'answer' };
const still = { sent: false, stream: false, saved: false };

describe('chat entrances', () => {
  it('animates only a new send and the first answer frame, never a later token or its saved copy', () => {
    expect(enteringMessages(idle, send)).toEqual({ ...still, sent: true });
    expect(enteringMessages(send, stream)).toEqual({ ...still, stream: true });
    expect(enteringMessages(stream, stream)).toEqual(still);
    expect(enteringMessages(stream, done)).toEqual(still);
    expect(enteringMessages(done, send)).toEqual({ ...still, sent: true });
  });

  it('allows a complete answer without a streaming frame, but not a failed send or an old answer', () => {
    expect(enteringMessages(send, done)).toEqual({ ...still, saved: true });
    expect(enteringMessages(send, idle)).toEqual(still);
    expect(enteringMessages(send, { ...idle, reply: undefined })).toEqual(still);
    expect(enteringMessages(idle, done)).toEqual(still);
  });

  it('does not replay history, a resumed partial answer, or a request while changing views', () => {
    expect(enteringMessages(idle, { ...stream, sending: false })).toEqual(still);
    for (const thread of ['b', undefined]) {
      expect(enteringMessages({ ...send, thread }, send)).toEqual(still);
      expect(enteringMessages({ ...stream, thread }, stream)).toEqual(still);
      expect(enteringMessages(send, { ...stream, thread })).toEqual(still);
      expect(enteringMessages(send, { ...done, thread })).toEqual(still);
      expect(enteringMessages({ ...send, thread }, done)).toEqual(still);
    }
  });
});
