import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { BrowserWindow, session } from 'electron';
import { browseLimits, checkBrowseUrl, isPrivateAddress, type PageRead } from './browse';

/** Fails when a site name resolves to this computer or the local network, so a public name can't point inward. */
async function checkHost(url: string) {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  const addresses = await lookup(host, { all: true, verbatim: true }).catch(() => { throw new Error('Orbit could not find that site.'); });
  if (!addresses.length || addresses.some(entry => isPrivateAddress(entry.address))) {
    throw new Error('Orbit does not open pages on this computer or your local network.');
  }
}

// Runs inside the page after it loads. It reads only what a person would see, plus the page's links.
const extractor = `(() => {
  const hidden = element => { for (let node = element; node && node.nodeType === 1; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || node.getAttribute('aria-hidden') === 'true' || node.hidden) return true;
  } return false; };
  const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IFRAME', 'OBJECT', 'CANVAS']);
  const block = /^(P|DIV|SECTION|ARTICLE|LI|UL|OL|H[1-6]|TR|TABLE|BR|HEADER|FOOTER|MAIN|NAV|ASIDE|PRE|BLOCKQUOTE|DT|DD|FIGCAPTION)$/;
  const parts = [];
  let size = 0;
  const walk = node => {
    if (size > ${browseLimits.text * 2}) return;
    if (node.nodeType === 3) { parts.push(node.nodeValue); size += node.nodeValue.length; return; }
    if (node.nodeType !== 1 || skip.has(node.tagName) || hidden(node)) return;
    if (block.test(node.tagName)) parts.push('\\n');
    if (/^H[1-6]$/.test(node.tagName)) parts.push('#'.repeat(Number(node.tagName[1])) + ' ');
    for (const child of node.childNodes) walk(child);
    if (block.test(node.tagName)) parts.push('\\n');
  };
  // Prefer the page's main content over its menus when the page marks it.
  const main = [...document.querySelectorAll('main, [role="main"], article')].find(node => !hidden(node) && node.innerText.trim().length > 200);
  const root = main || document.body;
  if (root) walk(root);
  const links = [];
  const seen = new Set();
  for (const anchor of document.querySelectorAll('a[href]')) {
    if (links.length >= ${browseLimits.links} || hidden(anchor)) continue;
    const href = anchor.href;
    if (!/^https?:/i.test(href) || seen.has(href)) continue;
    seen.add(href);
    links.push({ text: (anchor.innerText || anchor.getAttribute('aria-label') || '').slice(0, 300), url: href.slice(0, 2048) });
  }
  return { url: location.href, title: document.title.slice(0, 500), text: parts.join(''), links };
})()`;

/**
 * Opens one page in a hidden, offscreen window with its own empty session and returns what it shows.
 * The page can't open windows, ask for permissions, download files or reach this computer or the
 * local network, and nothing it stores outlives the read.
 */
export async function readPage(address: string, signal?: AbortSignal): Promise<PageRead> {
  const checked = checkBrowseUrl(address);
  if ('error' in checked) throw new Error(checked.error);
  await checkHost(checked.url);
  signal?.throwIfAborted();
  const partition = 'orbit-browse-' + randomUUID();
  const pageSession = session.fromPartition(partition, { cache: false });
  pageSession.setPermissionRequestHandler((_contents, _permission, decide) => decide(false));
  pageSession.setPermissionCheckHandler(() => false);
  pageSession.setDevicePermissionHandler(() => false);
  pageSession.on('will-download', event => event.preventDefault());
  pageSession.webRequest.onBeforeRequest((details, decide) => {
    const allowed = details.url.startsWith('data:') || details.url.startsWith('blob:') || !('error' in checkBrowseUrl(details.url));
    decide({ cancel: !allowed });
  });
  const window = new BrowserWindow({
    show: false, width: 1280, height: 900, paintWhenInitiallyHidden: false,
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: true,
      partition, webviewTag: false, spellcheck: false, images: false, autoplayPolicy: 'user-gesture-required' },
  });
  const contents = window.webContents;
  contents.setAudioMuted(true);
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-attach-webview', event => event.preventDefault());
  const guard = (event: Electron.Event, url: string) => { if ('error' in checkBrowseUrl(url)) event.preventDefault(); };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);
  let timer: NodeJS.Timeout | undefined;
  const abort = () => contents.stop();
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const loaded = contents.loadURL(checked.url, { userAgent: contents.getUserAgent().replace(/\s*(Electron|orbit[-\w]*)\/\S+/gi, '') });
    await Promise.race([
      loaded,
      new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('The page took too long to load.')), browseLimits.timeoutMs); }),
      new Promise<never>((_resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('Stopped.')), { once: true })),
    ]).catch(error => {
      // A page that started rendering is still worth reading. A page that never arrived is not.
      if (signal?.aborted || !contents.getURL() || contents.getURL() === 'about:blank') throw error instanceof Error && /ERR_/.test(error.message) ? new Error('Orbit could not open that page.') : error;
    });
    clearTimeout(timer);
    await new Promise(resolve => { timer = setTimeout(resolve, browseLimits.settleMs); });
    signal?.throwIfAborted();
    const page = await contents.executeJavaScript(extractor, false) as PageRead;
    return { url: String(page.url).slice(0, 2048), title: String(page.title ?? ''), text: String(page.text ?? ''),
      links: Array.isArray(page.links) ? page.links.filter(link => !('error' in checkBrowseUrl(String(link.url)))) : [] };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    if (!window.isDestroyed()) window.destroy();
    void pageSession.clearStorageData().catch(() => undefined);
  }
}
