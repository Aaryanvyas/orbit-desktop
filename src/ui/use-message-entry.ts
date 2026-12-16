import { useLayoutEffect, useRef, type RefObject } from 'react';

type Turn = { thread?: string; pending?: string; sending: boolean; streaming: boolean; reply?: string };

/** Use the request, not a row mounting, as the trigger. Opening a chat or
 * paging through history must never replay a turn that's already on screen. */
export function enteringMessages(before: Turn, now: Turn) {
  const here = now.pending && now.pending === now.thread;
  const start = before.pending !== now.pending;
  return {
    sent: Boolean(here && start && now.sending),
    stream: Boolean(here && now.streaming && !before.streaming && (!start || now.sending)),
    // Some connections finish before the first streaming frame paints.
    saved: Boolean(!now.pending && before.pending && before.pending === now.thread && before.thread === now.thread
      && before.sending && !before.streaming && now.reply && now.reply !== before.reply),
  };
}

function enter(node: HTMLElement | null) {
  if (!node || !matchMedia('(prefers-reduced-motion: no-preference) and (forced-colors: none)').matches) return;
  node.dataset.arriving = '';
  const finish = (event: AnimationEvent) => {
    if (event.target !== node || event.animationName !== 'message-in') return;
    node.removeEventListener('animationend', finish);
    node.removeEventListener('animationcancel', finish);
    delete node.dataset.arriving;
  };
  node.addEventListener('animationend', finish);
  node.addEventListener('animationcancel', finish);
}

export function useMessageEntry(log: RefObject<HTMLDivElement | null>, { thread, pending, sending, streaming, reply }: Turn) {
  const sentEntry = useRef<HTMLDivElement>(null);
  const replyEntry = useRef<HTMLDivElement>(null);
  const previous = useRef<Turn>({ sending: false, streaming: false });
  useLayoutEffect(() => {
    const now = { thread, pending, sending, streaming, reply };
    const arrival = enteringMessages(previous.current, now);
    previous.current = now;
    if (arrival.sent) enter(sentEntry.current);
    if (arrival.stream) enter(replyEntry.current);
    if (arrival.saved && reply) enter(log.current?.querySelector<HTMLElement>('[data-message-id="' + CSS.escape(reply) + '"]') ?? null);
  }, [log, thread, pending, sending, streaming, reply]);
  return { sentEntry, replyEntry };
}
