import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import type { BigIntStats } from 'node:fs';
import { isSecret, requiresReview, Workspace } from '../workspace';
import { Bucket } from './policy';
import { phoneText } from './privacy';
import { ProtocolError, type Request } from './protocol';
import type { BridgeFolder } from './server';

const ticketMs = 60_000, refMs = 300_000, maxEntries = 50, maxPreview = 16_384;
const denied = () => new ProtocolError('denied', 'This item was not shared. Check the folder and review the request on your PC.');
const expired = () => new ProtocolError('not-found', 'This request ended. Choose the item again.');
type Start = Extract<Request, { type: 'files.list' | 'files.preview' }>;
type Item = { folder: BridgeFolder; path: string; kind: 'file' | 'folder'; stamp: string; expires: number };
export type ReviewFiles = (request: {
  fingerprint: string; folder: string; item: string; preview: boolean; signal: AbortSignal;
}) => Promise<boolean>;

interface Ticket {
  id: string; expires: number; timer?: NodeJS.Timeout; controller: AbortController;
  state: 'pending' | 'approved' | 'declined' | 'reading';
  folder: BridgeFolder; item?: Item; current: () => boolean;
}

export function shareableName(name: string) {
  return name.length > 0 && name.length <= 128 && name === name.trim() && !name.startsWith('.') && !name.endsWith('.')
    && !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>:"/\\|?*]/u.test(name)
    && !isSecret(name) && !requiresReview(name) && phoneText(name) === name
    && !/(?:^|[-_. ])(?:auth|passwords?|secrets?|tokens?|credentials?|private[-_ ]?key)(?:$|[-_. ])/i.test(name);
}

function stamp(stat: BigIntStats | undefined, kind: Item['kind']) {
  if (!stat || (kind === 'folder' ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1n || stat.size > BigInt(maxPreview))) {
    throw denied();
  }
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
}

/** The session object, not a phone-supplied id, owns all references and one-use receipts. */
export class FileReviews {
  readonly #receipts = new Map<object, Ticket>();
  readonly #refs = new WeakMap<object, Map<string, Item>>();
  readonly #prompts: Bucket;

  constructor(private readonly review: ReviewFiles, private readonly now: () => number) {
    this.#prompts = new Bucket(4, 0.2, now);
  }

  clear(session: object) {
    this.#refs.delete(session);
    this.finish(session);
  }

  private finish(session: object) {
    const ticket = this.#receipts.get(session);
    if (!ticket) return;
    this.#receipts.delete(session);
    clearTimeout(ticket.timer);
    ticket.controller.abort();
  }

  private check(ticket: Ticket) {
    if (ticket.controller.signal.aborted || ticket.expires <= this.now()) throw expired();
    if (!ticket.current() || (ticket.item && ticket.item.expires <= this.now())) throw denied();
  }

  private async scope(ticket: Ticket) {
    this.check(ticket);
    const { folder, item } = ticket;
    if (!folder.workspaceId) throw denied();
    const workspace = await Workspace.open(folder.path, folder.workspaceId);
    if (workspace.directory !== folder.path) throw denied();
    if (item && stamp((await workspace.resolve(item.path)).stat, item.kind) !== item.stamp) throw denied();
    this.check(ticket);
    return workspace;
  }

  start(session: object, request: Start, folder: BridgeFolder, fingerprint: string, current: () => boolean) {
    const ref = request.type === 'files.preview' ? request.file : request.directory;
    const item = ref ? this.#refs.get(session)?.get(ref) : undefined;
    if (!current() || (ref && (!item || item.folder !== folder || item.expires <= this.now()
        || item.kind !== (request.type === 'files.preview' ? 'file' : 'folder')))) throw denied();
    for (const [owner, ticket] of this.#receipts) {
      if (ticket.expires <= this.now()) this.finish(owner);
      else if (owner === session || ticket.state === 'pending') throw new ProtocolError('busy', 'Finish the current file request first.');
    }
    if (!this.#prompts.take()) throw new ProtocolError('rate-limited', 'Wait a moment before asking for another file.');
    const ticket: Ticket = { id: randomUUID(), expires: this.now() + ticketMs, controller: new AbortController(),
      folder, item, current, state: 'pending' };
    this.#receipts.set(session, ticket);
    ticket.timer = setTimeout(() => this.finish(session), ticketMs).unref();
    // Never hold the phone's request channel open while the owner decides.
    void this.scope(ticket).then(() => this.review({
      fingerprint, folder: folder.name, item: item?.path ?? '', preview: request.type === 'files.preview',
      signal: ticket.controller.signal,
    })).then(approved => {
      this.check(ticket);
      ticket.state = approved === true ? 'approved' : 'declined';
    }).catch(() => { ticket.state = 'declined'; });
    return { ticket: ticket.id, expiresInMs: ticketMs };
  }

  async result(session: object, request: Extract<Request, { ticket: string }>) {
    const ticket = this.#receipts.get(session);
    if (!ticket || ticket.id !== request.ticket) throw expired();
    if (ticket.expires <= this.now()) { this.finish(session); throw expired(); }
    if (request.type === 'files.cancel') { this.finish(session); return {}; }
    if (ticket.state === 'pending') return { state: 'pending' };
    if (ticket.state === 'reading') throw expired();
    try {
      if (ticket.state !== 'approved') throw denied();
      ticket.state = 'reading';
      // Read only on an explicit check, never in response to approval alone.
      const workspace = await this.scope(ticket);
      if (ticket.item?.kind === 'file') {
        const text = await workspace.text(ticket.item.path, maxPreview);
        if (phoneText(text) !== text || /-----BEGIN [^-]*PRIVATE KEY-----|[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/i.test(text)) throw denied();
        await this.scope(ticket);
        this.check(ticket);
        return { state: 'preview', name: posix.basename(ticket.item.path), text };
      }
      return await this.list(session, workspace, ticket);
    } catch (error) {
      if (error instanceof ProtocolError) throw error;
      throw denied();
    } finally {
      if (this.#receipts.get(session) === ticket) this.finish(session);
    }
  }

  private async list(session: object, workspace: Workspace, ticket: Ticket) {
    const directory = ticket.item?.path ?? '.';
    const paths = await workspace.list(directory, maxEntries + 1, false);
    const next = new Map<string, Item>();
    const entries = [];
    for (const { path, kind } of paths.slice(0, maxEntries)) {
      this.check(ticket);
      const name = posix.basename(path);
      if (posix.dirname(path) !== directory || !shareableName(name) || path.length > 512) continue;
      if (kind === 'file' && !/\.(?:txt|md|markdown|rst|csv|tsv|ts|tsx|js|jsx|kt|java|py|css|html)$/i.test(name)) continue;
      if (paths.some(other => other.path !== path && other.path.normalize().toLowerCase() === path.normalize().toLowerCase())) continue;
      try {
        const identity = stamp((await workspace.resolve(path)).stat, kind);
        const ref = randomUUID();
        next.set(ref, { folder: ticket.folder, path, kind, stamp: identity, expires: this.now() + refMs });
        entries.push({ ref, name, kind });
      } catch { /* Skip unavailable or unsupported entries. */ }
    }
    await this.scope(ticket);
    this.check(ticket);
    const refs = this.#refs.get(session) ?? new Map<string, Item>();
    for (const [ref, item] of refs) if (item.expires <= this.now()) refs.delete(ref);
    for (const [ref, item] of next) refs.set(ref, item);
    while (refs.size > 256) refs.delete(refs.keys().next().value!);
    this.#refs.set(session, refs);
    return { state: 'listed', entries, limited: paths.length > maxEntries };
  }
}
