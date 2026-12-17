import { parentPort, workerData } from 'node:worker_threads';
import { readPickedHistory } from './history-file';

readPickedHistory(workerData.source, workerData.ids).then(
  batch => parentPort!.postMessage({ batch }),
  error => parentPort!.postMessage({ error: error.message }),
);
