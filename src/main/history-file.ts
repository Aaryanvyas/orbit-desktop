import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { basename, isAbsolute, relative } from 'node:path';
import { historyImportBytes, readHistoryExport } from './history-import';

const choose = 'Choose conversations.json or a numbered conversation file on this PC.';
const unreadable = 'Orbit couldn’t read that file. Extract the export and choose the conversation file again.';

/** The source comes only from the native picker. No archive traversal, adjacent files or URL reads. */
export async function readPickedHistory(source: string, ids: string[]) {
  if (!isAbsolute(source) || /^[\\/]{2}/.test(source) || !/^conversations(?:[._ -]?\d+| ?\(\d+\))?\.json$/i.test(basename(source))) {
    throw new Error(choose);
  }
  const bytes = await readFileBytes(source).catch(() => undefined);
  if (!bytes) throw new Error(unreadable);
  if (bytes === 'large') throw new Error('Choose a conversation file no larger than 128 MB.');
  return readHistoryExport(bytes, ids);
}

async function readFileBytes(source: string) {
  const before = await lstat(source, { bigint: true });
  if (!before.isFile() || before.nlink !== 1n || relative(source, await realpath(source))) return;
  if (before.size > BigInt(historyImportBytes)) return 'large' as const;
  const handle = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const same = async () => {
      const stat = await handle.stat({ bigint: true });
      return stat.isFile() && before.ino === stat.ino && before.dev === stat.dev && before.size === stat.size &&
        before.mtimeNs === stat.mtimeNs && before.ctimeNs === stat.ctimeNs && stat.nlink === 1n;
    };
    if (!await same()) return;
    const bytes = Buffer.alloc(Number(before.size));
    for (let offset = 0; offset < bytes.length;) {
      const part = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!part.bytesRead) return;
      offset += part.bytesRead;
    }
    if (await same()) return bytes;
  } finally { await handle.close(); }
}
