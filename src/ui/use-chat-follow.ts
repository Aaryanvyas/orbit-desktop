import { useLayoutEffect, useRef, type RefObject } from 'react';

/** Follow changes in the rendered height, never the network token rate. */
export function useChatFollow(log: RefObject<HTMLDivElement | null>, thread: string | undefined, view: string, hasContent: boolean) {
  const following = useRef(true);
  useLayoutEffect(() => {
    const pane = log.current;
    const messages = pane?.querySelector('.messages');
    if (!pane || !messages || !hasContent) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const duration = parseFloat(getComputedStyle(pane).getPropertyValue('--motion-follow'));
    let frame = 0;
    let previous = 0;
    let target = 0;
    let from = 0;
    let start = 0;
    function tick(now: number) {
      const t = reduced.matches ? 1 : Math.min(1, Math.max(0, now - start) / duration);
      pane!.scrollTop = from + (target - from) * (1 - (1 - t) ** 3);
      frame = t < 1 ? requestAnimationFrame(tick) : 0;
    }
    function resize() {
      if (!following.current) return;
      const bottom = Math.max(0, pane!.scrollHeight - pane!.clientHeight);
      if (target === bottom && frame) return;
      target = bottom;
      from = pane!.scrollTop;
      cancelAnimationFrame(frame);
      start = performance.now();
      if (target - from > 1 && !reduced.matches) frame = requestAnimationFrame(tick);
      else { pane!.scrollTop = target; frame = 0; }
    }
    function scroll() {
      const top = pane!.scrollTop;
      if (pane!.scrollHeight - pane!.clientHeight - top < 2) following.current = true;
      else if (top < previous) {
        following.current = false;
        cancelAnimationFrame(frame);
        frame = 0;
      }
      previous = top;
    }
    // Establish the correct position before the first paint, including returning from settings.
    following.current = true;
    pane.scrollTop = pane.scrollHeight;
    previous = pane.scrollTop;
    pane.addEventListener('scroll', scroll);
    const observer = new ResizeObserver(resize);
    observer.observe(messages);
    observer.observe(pane);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      pane.removeEventListener('scroll', scroll);
    };
  }, [log, thread, view, hasContent]);
  return following;
}
