import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Attachment, Connection } from '../src/shared';
import { confirmUploads } from '../src/main/attachment-turns';
import { imageBatchLimit, uploadReview } from '../src/upload-sharing';
import PhotoStack, { photoProgress } from '../src/ui/photo-stack';
import { stageUploads, type UploadRow } from '../src/ui/uploads';

const model: Connection = { id: 'local', name: 'Local', kind: 'custom', url: 'http://127.0.0.1:8910/v1', model: 'reader' };
const photo = (i: number, size = 80): Attachment => ({
  id: i.toString(16).padStart(32, '0'), kind: 'image', name: 'receipt.png', mime: 'image/png', size,
});
const rows = (length: number, ready = length): UploadRow[] => Array.from({ length }, (_, i) => ({
  key: String(i), name: 'receipt.png', file: i < ready ? photo(i) : undefined,
}));

describe('local photo review', () => {
  it('keeps drop order and counts prepared and pending photos separately from documents', () => {
    const photos = Array.from({ length: 499 }, () => new File(['x'], 'receipt.png'));
    const first = stageUploads(photos, []);
    expect(first.every(row => row.stage === 'reading')).toBe(true);
    expect(new Set(first.map(row => row.key)).size).toBe(499);
    const later = stageUploads([new File(['x'], 'report.txt'), new File(['x'], 'pasted', { type: 'image/jpeg' })],
      [...first.slice(0, 498), ...rows(2)]);
    expect(later[0].error).toBeUndefined();
    expect(later[1].error).toMatch(/500 photos/);
    expect(later[1].source).toBeUndefined();
  });

  it('reports only real preparation progress and decodes at most three thumbnails while collapsed', () => {
    const photos = rows(214, 80);
    const html = renderToStaticMarkup(<PhotoStack photos={photos} open={() => {}} remove={() => {}}/>);
    expect(html).toContain('214 photos');
    expect(html).toContain('Preparing 81 to 120 of 214 on this PC');
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="80"');
    expect(html).toContain('aria-valuemax="214"');
    expect(html).not.toMatch(/Reading|Keep only/);
    expect(html.match(/\.thumb\.jpg/g)).toHaveLength(3);
    expect(html).not.toContain(photo(3).id);
    expect(photoProgress(rows(214, 213)).range).toContain('201 to 214 of 214');
    expect(photoProgress(rows(214)).range).toBeUndefined();
  });

  it('stages hundreds without authorizing even one extra file or silently trimming', () => {
    const photos = rows(214);
    const files = photos.map(row => row.file!);
    const html = renderToStaticMarkup(<PhotoStack photos={photos} open={() => {}} remove={() => {}}/>);
    expect(html).toContain('Keep only the first 10 photos');
    expect(html).toContain('Remove all 214 photos');
    const review = uploadReview(files, model)!;
    expect(review.note).toContain('214 files on this PC');
    expect(review.confirmation).toBeUndefined();
    const ten = files.slice(0, 10);
    const approved = uploadReview(ten, model)!.confirmation;
    expect(() => confirmUploads(files, model, true, approved)).toThrow(/up to 10/);
    expect(confirmUploads(ten, model, true, approved).attachments).toEqual(ten);
    expect(() => confirmUploads(ten.slice(1), model, true, approved)).toThrow(/Check the files/);
    const sent = renderToStaticMarkup(<PhotoStack photos={photos} open={() => {}}/>);
    expect(sent).not.toMatch(/Remove all|Keep only/);
  });

  it('keeps all documents and offers only a contiguous prefix within both caps', () => {
    expect(photoProgress(rows(214), 3).fit).toBe(7);
    expect(photoProgress(rows(2), 10).fit).toBe(0);
    const files = [photo(1, imageBatchLimit - 1), photo(2, 2), photo(3, 1)];
    const photos = files.map(file => ({ key: file.id, name: file.name, file }));
    expect(photoProgress(photos).fit).toBe(1);
    expect(uploadReview(files, model)?.confirmation).toBeUndefined();
    expect(photoProgress([{ ...photos[0], file: photo(4, imageBatchLimit + 1) }]).fit).toBe(0);
  });
});
