/** A disposable process: exit after the recorded step, without returning its result or disposing. */
import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Fleet } from '../../src/main/fleet/fleet';
import { FleetStore } from '../../src/main/fleet/store';
import { KeyPool } from '../../src/main/fleet/keys';

const directory = process.argv.at(-1)!;
const store = new FleetStore(directory);
const fleet = new Fleet({
  pool: new KeyPool(),
  persist: task => store.saveTask(task),
  runTurn: async () => { throw new Error('No provider expected.'); },
});
fleet.load(await store.loadTasks());
fleet.runApprovedStep('task-1', async () => {
  await appendFile(join(directory, 'receipt.txt'), 'once');
  process.exit(42);
});
await fleet.drain();
