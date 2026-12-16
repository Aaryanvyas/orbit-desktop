import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { DriveDemoPanel } from '../src/ui/drive-demo';

it('clearly labels the demo as offline and keeps it separate from a live start', () => {
  const html = renderToStaticMarkup(<DriveDemoPanel/>);
  expect(html).toContain('Try Drive without sharing your screen');
  expect(html).toContain('No model, screen capture, microphone or input is used.');
  expect(html).toContain('Run demo');
  expect(html).not.toContain('Start Drive');
});
