// Remembers which control opened a dialog or full page screen so focus can go back to it on close.
let restored: HTMLElement | undefined;

export function rememberOpener(): () => void {
  if (typeof document === 'undefined') return () => {};
  const active = document.activeElement;
  const opener = active instanceof HTMLElement && active !== document.body ? active : undefined;
  return () => {
    if (!opener?.isConnected) return;
    opener.focus();
    restored = opener;
  };
}

/** Returns the control focus went back to, once, if it still holds focus. */
export function takeRestoredFocus(): HTMLElement | undefined {
  const value = restored;
  restored = undefined;
  return value?.isConnected && document.activeElement === value ? value : undefined;
}
