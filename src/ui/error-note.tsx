import { friendlyError } from '../friendly-error';

/** Shows an error as a short, calm sentence, with the original text kept in the tooltip. */
export function ErrorNote({ error, name, className = 'error' }: { error: string; name?: string; className?: string }) {
  const { message, detail } = friendlyError(error, name);
  return <p className={className} role="status" title={detail && detail !== message ? detail : undefined}>{message}</p>;
}
