/**
 * A body can still have data queued after the request is aborted. Close pending
 * reads ourselves too, without waiting for the remote side to acknowledge cancel.
 */
export function responseReader(body: ReadableStream<Uint8Array>, signal?: AbortSignal) {
  const reader = body.getReader();
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  return {
    async read() {
      signal?.throwIfAborted();
      const part = await reader.read();
      signal?.throwIfAborted();
      return part;
    },
    close() {
      signal?.removeEventListener('abort', cancel);
      cancel();
      reader.releaseLock();
    },
  };
}
