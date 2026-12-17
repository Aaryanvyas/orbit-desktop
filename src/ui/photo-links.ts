import { photoReference } from '../upload-sharing';
import type { Element, ElementContent, Root } from 'hast';
import { maxDraftPhotos, maxDraftUploads, type Attachment, type Message } from '../shared';

export type PhotoLinks = ReadonlyMap<number, Attachment>;

/** Resolve each answer against its own earlier turns, not today's composer, folder or current model. */
export function photoLinks(chat: string, messages: readonly Message[]) {
  const answers = new Map<string, PhotoLinks>();
  if (!messages.some(turn => turn.photoSources)) return answers;
  const earlier = new Map<string, Message>();
  for (const [index, answer] of messages.entries()) {
    const batch = answer.photoBatch === true;
    if (answer.inherited || Boolean(answer.displayOnly) !== batch || answer.status !== 'done') continue;
    if (answer.role === 'user' && answer.uploadReceipt) earlier.set(answer.id, answer);
    const sources = answer.photoSources;
    if (answer.role !== 'assistant' || answer.search || answer.toolCalls?.length ||
      !sources || sources.chat !== chat || !answer.model || sources.model !== answer.model ||
      !Array.isArray(sources.groups) || (batch ? sources.groups.length !== 1 : sources.groups.length > 6)) continue;
    const files = new Map<number, Attachment>();
    const valid = sources.groups.every(group => {
      const user = earlier.get(group?.turn);
      const photos = user?.attachments?.filter(file => file.kind === 'image');
      if (Boolean(user?.photoBatch) !== batch || !photos?.length || (batch
        ? user !== messages[index - 1] || group.first !== 1 || photos.length <= maxDraftUploads || photos.length > maxDraftPhotos
        : photos.length > maxDraftUploads) || !Array.isArray(group.ids) || photos.length !== group.ids.length ||
        !Number.isSafeInteger(group.first) || group.first < 1 || user?.firstPhoto !== group.first || user.uploadReceipt !== group.receipt) return false;
      for (const [index, file] of photos.entries()) {
        const number = group.first + index;
        if (files.has(number) || file.id !== group.ids[index] || !/^[a-f0-9]{32}$/.test(file.id)) return false;
        files.set(number, file);
      }
      return true;
    });
    if (valid && files.size) answers.set(answer.id, files);
  }
  return answers;
}

const prose = new Set(['p', 'em', 'strong', 'del', 'blockquote', 'ol', 'ul', 'li', 'table', 'thead', 'tbody',
  'tr', 'th', 'td', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

/** Transform text nodes only. No HTML parsing, dynamic href, inline script or file path. */
export function linkPhotos(photos: PhotoLinks) {
  return () => (root: Root) => {
    function visit(parent: Element) {
      if (!prose.has(parent.tagName) || parent.children.some(child => child.type !== 'text' && child.type !== 'element')) return;
      parent.children = parent.children.flatMap((child): ElementContent[] => {
        if (child.type === 'element') visit(child);
        if (child.type !== 'text') return [child];
        let start = 0;
        const parts: ElementContent[] = [];
        for (const match of child.value.matchAll(photoReference)) {
          if (!photos.has(Number(match[1]))) continue;
          if (match.index > start) parts.push({ type: 'text', value: child.value.slice(start, match.index) });
          parts.push({ type: 'element', tagName: 'button', properties: { value: match[1] },
            children: [{ type: 'text', value: match[0] }] });
          start = match.index + match[0].length;
        }
        if (!start) return [child];
        if (start < child.value.length) parts.push({ type: 'text', value: child.value.slice(start) });
        return parts;
      });
    }
    for (const child of root.children) if (child.type === 'element') visit(child);
  };
}
