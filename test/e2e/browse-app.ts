// Electron-only end-to-end test of Orbit's browser. A scripted model reads each page exactly as a real model would
// (pageForModel) and picks controls by their numbers, on a made-up car rental site served from memory.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app } from 'electron';
import { pageForModel, type BrowserAction, type PageRead } from '../../src/main/browse';
import { actOnPage, browseTestHooks, closeAllPages, controlKey, openPage, openedPage } from '../../src/main/browse-window';

const site = 'rentals.sunline.example';
const folder = app.commandLine.getSwitchValue('site');
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
const prices: Record<string, [string, number]> = { eco: ['Economy', 38.5], cmp: ['Compact', 44], suv: ['Standard SUV', 71.25] };

async function serve(request: Request) {
  const url = new URL(request.url);
  if (url.host !== site) return new Response('Not here', { status: 404 });
  if (url.pathname === '/') return new Response(await readFile(join(folder, 'index.html')), { headers: { 'content-type': 'text/html' } });
  if (url.pathname === '/api/places') {
    await wait(1500); // Longer than the settle time, so only waiting for the request finds the list.
    const all = ['Phoenix Sky Harbor Airport (PHX)', 'Phoenix Downtown', 'Phoenix North', 'Tucson Airport (TUS)'];
    return json(all.filter(name => name.toLowerCase().includes((url.searchParams.get('q') ?? '').toLowerCase())));
  }
  const days = (query: URLSearchParams) => (Date.parse(query.get('back') ?? '') - Date.parse(query.get('pickup') ?? '')) / 86_400_000;
  if (url.pathname === '/api/quotes') {
    await wait(900);
    const query = url.searchParams;
    if (!query.get('place') || !(days(query) > 0)) return json({ error: 'Choose a location and both dates.' });
    const cars = Object.entries(prices).filter(([id]) => !query.get('car') || id === query.get('car'))
      .map(([id, [name, daily]]) => ({ id, name, daily: '$' + daily.toFixed(2) }));
    return json({ place: query.get('place'), cars });
  }
  if (url.pathname === '/quote') {
    const query = url.searchParams;
    const [name, daily] = prices[query.get('id') ?? ''] ?? ['Unknown', 0];
    const total = daily * days(query) + (query.get('miles') === 'true' ? 25 : 0);
    const body = `<!doctype html><title>Your quote</title><main><h1>Your quote</h1><p>${name} at ${query.get('place')}</p>`
      + `<p>${query.get('pickup')} to ${query.get('back')}, ${query.get('pay') === 'later' ? 'pay at the counter' : 'pay now'}</p>`
      + `<p>Total: $${total.toFixed(2)}</p><button>Reserve</button></main>`;
    return new Response(body, { headers: { 'content-type': 'text/html' } });
  }
  return new Response('Not found', { status: 404 });
}

/** The number of the first control whose line matches, as a model would read it off the page. */
function pick(page: string, pattern: RegExp) {
  const line = page.split('\n').find(text => /^\[\d+\] /.test(text) && pattern.test(text));
  assert.ok(line, 'No control matches ' + pattern + ' in:\n' + page);
  return Number(/^\[(\d+)\]/.exec(line)![1]);
}

const owner = 'browse-test';
let reading = '';
let steps = 0;
async function act(action: BrowserAction, element?: number, text = '', submit = false) {
  steps++;
  // As in the app, the approval is for one exact control, and the step only runs on that control.
  const control = element === undefined ? undefined : openedPage(owner)?.control(element);
  const page = await actOnPage(owner, action, element, text, submit, control ? controlKey(control) : undefined);
  reading = page ? pageForModel(page) : '';
  console.log('Step ' + steps + ': ' + action + (element ? ' ' + element : '') + (text ? ' "' + text + '"' : ''));
  return reading;
}

async function run() {
  browseTestHooks.lookup = async host => { assert.equal(host, site); return [{ address: '203.0.113.10' }]; };
  browseTestHooks.prepare = session => session.protocol.handle('https', serve);

  // Guards still hold with the test site in place.
  await assert.rejects(openPage(owner, 'http://localhost:9/'), /this computer or your local network/);

  const page: PageRead = await openPage(owner, 'https://' + site + '/');
  reading = pageForModel(page);
  assert.match(reading, /\[\d+\] combo box "Pick-up location"/);
  assert.match(reading, /date field "Pick-up date" \(type as YYYY-MM-DD\)/);
  assert.match(reading, /menu "Car class" = "Any class" options: "Any class", "Economy", "Compact", "Standard SUV"/);
  assert.doesNotMatch(reading, /Minivan/, 'Disabled choices are not offered');

  // A location list that appears while typing, after a request in the background.
  await act('type', pick(reading, /combo box "Pick-up location"/), 'Phoen');
  assert.match(reading, /option "Phoenix Downtown"/, 'The suggestions are read after they load');
  await act('click', pick(reading, /option "Phoenix Downtown"/));
  assert.match(reading, /combo box "Pick-up location" = "Phoenix Downtown"/);

  // A date field drawn by the system takes the date directly.
  await assert.rejects(act('type', pick(reading, /date field "Pick-up date"/), 'next Friday'), /written as YYYY-MM-DD/);
  await act('type', pick(reading, /date field "Pick-up date"/), '2027-01-08');
  assert.match(reading, /date field "Pick-up date" = "2027-01-08"/);

  // A date picker drawn by the site: open it, then choose a day.
  await act('click', pick(reading, /dropdown "Return date Choose a date"/));
  await act('click', pick(reading, /calendar day "January 12, 2027"/));
  assert.match(reading, /dropdown "Return date January 12, 2027"/);

  // A menu, a radio button and a checkbox.
  await assert.rejects(act('select', pick(reading, /menu "Car class"/), 'Minivan'), /no single choice/);
  await act('select', pick(reading, /menu "Car class"/), 'standard suv');
  assert.match(reading, /menu "Car class" = "Standard SUV"/);
  await act('click', pick(reading, /radio button "Pay at the counter"/));
  assert.match(reading, /radio button "Pay at the counter" = "checked"/);
  await act('click', pick(reading, /checkbox "Unlimited miles"/));
  assert.match(reading, /checkbox "Unlimited miles" = "checked"/);

  // Never into a password field, even when asked.
  await assert.rejects(act('type', pick(reading, /password field/), 'hunter2'), /never into password fields/);

  // Results load in the background and are drawn a moment later: wait for them.
  await act('click', pick(reading, /button "Search cars"/));
  if (!/View quote for Standard SUV/.test(reading)) await act('wait', undefined, 'View quote');
  assert.match(reading, /1 cars at Phoenix Downtown/);
  await act('click', pick(reading, /link "View quote for Standard SUV"/));
  assert.match(reading, /Standard SUV at Phoenix Downtown/);
  assert.match(reading, /2027-01-08 to 2027-01-12, pay at the counter/);
  assert.match(reading, /Total: \$310\.00/, 'Four days at $71.25 and unlimited miles');

  await act('back');
  assert.match(reading, /Find a car/);
  assert.equal(await act('close'), '');
  assert.equal(openedPage(owner), undefined);
  console.log('Browser end-to-end test passed in ' + steps + ' steps.');
}

app.disableHardwareAcceleration();
app.on('window-all-closed', () => undefined);
app.whenReady().then(run).then(() => { closeAllPages(); app.exit(0); }, error => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  closeAllPages();
  app.exit(1);
});
