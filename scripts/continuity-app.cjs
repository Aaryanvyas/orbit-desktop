// Electron-only test driver. Load the production main bundle without replacing its timers, storage or IPC.
const { app } = require('electron');
const { resolve, dirname, basename, join } = require('node:path');
const { readFile, writeFile, mkdir } = require('node:fs/promises');
const assert = require('node:assert/strict');
const root = resolve('.cache');
const profile = app.commandLine.getSwitchValue('user-data-dir');
const stage = app.commandLine.getSwitchValue('stage');
assert.ok(dirname(profile) === root && basename(profile).startsWith('continuity-test-'));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.once('browser-window-created', (_event, win) => {
  win.webContents.setBackgroundThrottling(false);
  win.setFocusable(false);
  win.setSkipTaskbar(true);
  win.setOpacity(0);
  win.webContents.once('did-finish-load', () => check(win).catch(error => {
    console.error(stage, error.message);
    app.exit(1);
  }));
});
require('../dist/main/index.cjs');

async function check(win) {
  const contents = win.webContents;
  const run = js => contents.executeJavaScript(js);
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const wait = async (condition, label, duration = 15_000) => {
    const end = Date.now() + duration;
    while (Date.now() < end) {
      if (await condition()) return;
      await delay(100);
    }
    const current = await saved();
    console.log('Checkpoint lengths', current.threads.map(t => t.messages.map(m => m.text.length)));
    console.log('Paint', await run("[document.visibilityState, document.querySelectorAll('.answer').length, document.querySelector('textarea')?.value.length]"));
    throw new Error('Missing ' + label + '. Last status was ' + await run("[...document.querySelectorAll('[data-watch]')].at(-1)?.dataset.watch"));
  };
  const until = (js, label, duration) => wait(() => run(js), label, duration);
  const status = async name => {
    await until("[...document.querySelectorAll('[data-watch]')].at(-1)?.dataset.watch === " + JSON.stringify(name), name, 72_000);
    console.log(stage + ' / ' + name);
    if (process.env.ORBIT_TEST_CAPTURE === '1') {
      const folder = join(root, 'qa-screenshots');
      await mkdir(folder, { recursive: true });
      const frame = await Promise.race([contents.capturePage(), delay(3500)]);
      if (!frame || frame.isEmpty()) throw new Error('The status frame did not paint.');
      await writeFile(join(folder, 'watch-' + stage + '-' + name.toLowerCase().replace(' ', '-') + '-midnight.png'), frame.toPNG());
    }
  };
  const click = selector => run('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const send = async name => {
    await run(`document.querySelector('textarea[aria-label="Message Orbit"]').focus()`);
    await contents.insertText('Scenario ' + name);
    await until(`!!document.querySelector('button[aria-label="Send message"]:enabled')`, 'Send');
    // A click can land while the composer is still settling. Click again only while the text is still unsent.
    for (let attempt = 0; attempt < 5; attempt++) {
      await click('button[aria-label="Send message"]');
      await delay(700);
      if (!(await run(`document.querySelector('textarea[aria-label="Message Orbit"]')?.value.includes(${JSON.stringify('Scenario ' + name)})`))) break;
    }
    // While streaming, the preview holds back an unfinished last word, so "A clear night" shows as "A clear".
    await until(`[...document.querySelectorAll('.answer')].at(-1)?.textContent.includes('A clear')`, 'first delta');
  };
  const saved = async () => JSON.parse(await readFile(join(profile, 'orbit-v1.json'), 'utf8'));
  if (stage === 'setup-connect' || stage === 'setup-skip') {
    await until("document.querySelectorAll('.provider-choice').length === 3", 'three routes');
    if (stage === 'setup-skip') {
      await click('.setup-later');
    } else {
      await click('[data-route="key"]');
      await until("!!document.querySelector('select[data-provider]')", 'provider');
      await run("(() => { const select = document.querySelector('select[data-provider]'); select.value = 'custom'; select.dispatchEvent(new Event('change', { bubbles: true })); })()");
      await until("!!document.querySelector('input[type=url]')?.value.includes('127.0.0.1')", 'isolated endpoint');
      await click('[data-test]');
      await until("!!document.querySelector('#onboard-error')", 'failed setup test');
      assert.equal(await run("document.querySelector('[data-start]') === null"), true);
      assert.equal((await saved()).firstRun, true);
      await click('[data-test]:enabled');
      await until("document.querySelector('.onboard-reply')?.textContent.includes('Hello there.')", 'successful retry');
      await click('[data-start]:enabled');
    }
    await until("!!document.getElementById('message-box')", 'opening chat');
    const data = await saved();
    assert.equal(data.firstRun, false);
    assert.equal(data.threads.length, stage === 'setup-skip' ? 0 : 1);
    if (stage === 'setup-connect') {
      assert.equal(data.threads[0].mode, 'chat');
      assert.equal(data.threads[0].messages.length, 0);
      assert.equal(data.activeConnection, 'local');
      await until("document.getElementById('message-box').value.startsWith('Help me plan a small project.')", 'editable example');
      assert.equal(await run("!!document.querySelector('button[aria-label=\"Send message\"]:enabled')"), true);
    }
    return win.close();
  }
  await until(`!!document.querySelector('textarea[aria-label="Message Orbit"]')`, 'composer');
  if (stage === 'setup-reopen') {
    assert.equal((await saved()).firstRun, false);
    assert.equal(await run("document.querySelector('.onboarding') === null"), true);
    assert.equal(await run("document.getElementById('message-box').value"), '');
    return win.close();
  }
  if (stage === 'stall') {
    await send('stall');
    await status('Watching');
    await status('Restarted');
    await status('Done');
    await send('stop');
    await status('Watching');
    await click('button[aria-label="Stop"]');
    await status('Paused');
  } else if (stage === 'off') {
    await send('off');
    await status('Off');
    await click('button[aria-label="Stop"]');
    await status('Paused');
  } else if (stage === 'budget') {
    await until(`!!document.querySelector('.chat-history-title[title="One minute"]')`, 'the budget chat');
    await click('.chat-history-title[title="One minute"]');
    await delay(250);
    await send('budget');
    await status('Watching');
    await status('Needs you');
    await run("[...document.querySelectorAll('.reply-error button')].find(b => b.textContent === 'Resume').click()");
    await status('Done');
  } else if (stage === 'queued') {
    await send('queued');
    await status('Watching');
    await run(`document.querySelector('textarea[aria-label="Message Orbit"]').focus()`);
    await contents.insertText('Scenario follow');
    contents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' });
    contents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
    await until("document.body.innerText.includes('Queued · Scenario follow')", 'the queued note');
    await wait(async () => (await saved()).threads.some(thread => thread.resume && thread.queued?.[0] === 'Scenario follow'
      && thread.messages.at(-1)?.text === 'A clear night'), 'saved queue and checkpoint');
    return app.exit(0);
  } else if (stage === 'queued-verify') {
    await wait(async () => (await saved()).threads.some(thread => !thread.resume && !thread.queued
      && thread.messages.at(-1)?.text === 'Noted.' && thread.messages.at(-1)?.status === 'done'), 'resumed reply and sent follow-up', 72_000);
  } else if (stage === 'changed' || stage === 'disabled') {
    // The saved reply must not resume: its endpoint changed, or auto-continue is off. No request may reach the provider.
    await until(`!!document.querySelector('.chat-history-title[title="Scenario close"]')`, 'the close chat');
    await click('.chat-history-title[title="Scenario close"]');
    await delay(250);
    await status('Needs you');
  } else {
    if (stage === 'crash' || stage === 'verify') {
      await status('Done');
      await until("document.body.innerText.includes('A clear night is ideal for stargazing.')", 'one recovered answer');
      // The text can show before the final save. Wait for the file to record the finished reply before closing.
      await wait(async () => (await saved()).threads.every(thread => !thread.resume && thread.messages.at(-1)?.status !== 'streaming'), 'settled save');
    }
    if (stage !== 'verify') {
      await send(stage);
      await status('Watching');
      await wait(async () => (await saved()).threads.some(thread => thread.resume &&
        thread.messages.at(-1)?.text === 'A clear night'), 'atomic checkpoint');
      if (stage === 'crash') return app.exit(0);
    }
  }
  win.close();
}
