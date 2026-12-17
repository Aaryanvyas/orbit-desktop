import type { ReactNode } from 'react';
import { PassThrough } from 'node:stream';
import { renderToPipeableStream } from 'react-dom/server';

// Unlike renderToStaticMarkup, wait for all lazy boundaries before inspecting rich content.
export function renderReady(node: ReactNode) {
  return new Promise<string>((resolve, reject) => {
    const result = new PassThrough();
    let markup = '';
    result.setEncoding('utf8');
    result.on('data', chunk => { markup += chunk; });
    result.on('end', () => resolve(markup));
    result.on('error', reject);
    const stream = renderToPipeableStream(node, {
      onAllReady() { stream.pipe(result); },
      onError: reject,
    });
  });
}
