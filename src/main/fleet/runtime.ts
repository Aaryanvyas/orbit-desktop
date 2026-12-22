import { createServer } from 'node:net';

const firstPort = 42_000;
/** Ports a worker can count up from, for tools that start more than one server. */
const width = 10;
const slots = 100;

/** Nobody listens on this port on this PC right now. */
export const portFree = (port: number) => new Promise<boolean>(done => {
  const server = createServer();
  server.once('error', () => done(false));
  server.listen({ port, host: '127.0.0.1', exclusive: true }, () => server.close(() => done(true)));
});

/** Gives each worker its own small range of ports, kept for as long as it is working. */
export class WorkerPorts {
  readonly #taken = new Map<string, number>();
  constructor(readonly free = portFree) {}

  /** `working` says which earlier workers still need theirs. */
  async port(id: string, working: (id: string) => boolean) {
    for (const other of this.#taken.keys()) if (other !== id && !working(other)) this.#taken.delete(other);
    const kept = this.#taken.get(id);
    if (kept !== undefined) return firstPort + kept * width;
    for (let slot = 0; slot < slots; slot++) {
      if ([...this.#taken.values()].includes(slot)) continue;
      // Held before the check, so two workers that start together can't get the same one.
      this.#taken.set(id, slot);
      if (await this.free(firstPort + slot * width)) return firstPort + slot * width;
    }
    this.#taken.delete(id);
  }

  release(id: string) { this.#taken.delete(id); }
}
