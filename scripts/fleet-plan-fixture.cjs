// Drive the real renderer; the picker and clipboard are isolated and no Fleet task may start.
const assert = require('node:assert/strict');
const { dialog, ipcMain } = require('electron');

module.exports = async ({ win, run, click, until }) => {
  const folder = 'D:\\Projects\\Example';
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  let copy;
  ipcMain.removeHandler('orbit:copy');
  ipcMain.handle('orbit:copy', (_, text) => { copy = text; return { ok: true }; });
  const fill = async (selector, text) => {
    await run(`(() => {
      const node = document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(node, ${JSON.stringify(text)});
      node.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
  };
  await until("[...document.querySelectorAll('.sidebar-row')].some(n => n.textContent === 'Task fleet')", 'Fleet navigation');
  await run("[...document.querySelectorAll('.sidebar-row')].find(n => n.textContent === 'Task fleet').click()");
  await until("!!document.querySelector('[data-fleet=plan]')", 'local plan tab');
  await click('[data-fleet=plan]');
  await until("!!document.querySelector('#plan-goal')", 'goal');
  await fill('#plan-goal', 'Export selected receipts');
  assert.equal(await run("document.querySelector('.fleet-plan .primary').disabled"), true);
  await click('.fleet-plan .fleet-folder-row button');
  const ready = "!!document.querySelector('.fleet-plan .primary:enabled')";
  await until(ready, 'project chosen');
  await click('.fleet-plan .primary');
  await until("document.querySelectorAll('.fleet-plan fieldset').length === 3", 'editable tasks');
  const path = '.fleet-plan fieldset label:nth-child(2) input';
  await fill(path, 'test');
  await until("document.querySelector('.fleet-plan .error')?.textContent.includes('overlap')", 'overlap surfaced');
  assert.equal(await run(ready), false);
  await fill(path, 'src/receipts');
  await click('.fleet-plan input[type=checkbox]');
  await click('[data-fleet=tasks]');
  await click('[data-fleet=plan]');
  await until(ready, 'draft preserved');
  await click('.fleet-plan .primary');
  await until("document.querySelectorAll('.fleet-plan h3').length === 3", 'three ordered steps');
  await until("document.activeElement.id === 'plan-heading'", 'preview focus');
  win.setContentSize(800, 600);
  win.webContents.setZoomFactor(2);
  await until("innerWidth <= 405 && matchMedia('(forced-colors:active)').matches", 'compact high contrast');
  assert.equal(await run("document.querySelector('.fleet').scrollWidth <= document.querySelector('.fleet').clientWidth + 1"), true);
  await click('.fleet-plan .primary');
  await until("document.querySelector('.fleet-plan [role=status]')?.textContent.includes('Copied')", 'local copy');
  assert.match(copy, /src\/receipts/);
  assert.ok(!copy.includes(folder));
  // Local discovery and the review are mocked. Nothing can start, even if the renderer regresses.
  const models = ['local/' + 'a'.repeat(120), 'local/second'];
  const checks = [];
  let forgotten = 0;
  let starts = 0;
  for (const name of ['probeLocal', 'fleetCheckGoal', 'fleetForgetGoal', 'fleetStartGoal']) ipcMain.removeHandler('orbit:' + name);
  ipcMain.handle('orbit:probeLocal', (_, kind) => ({ ok: kind === 'lmstudio', value: models }));
  ipcMain.handle('orbit:fleetCheckGoal', (_, checked, model) => {
    checks.push({ checked, model });
    return { ok: true, value: { id: 'fixture', commit: 'a'.repeat(40) } };
  });
  ipcMain.handle('orbit:fleetForgetGoal', () => { forgotten++; return { ok: true }; });
  ipcMain.handle('orbit:fleetStartGoal', () => { starts++; return { ok: false, error: 'Fixture only.' }; });
  const choose = index => run('(() => { const select = document.querySelector(".fleet-plan-local select"); select.selectedIndex = ' +
    index + '; select.dispatchEvent(new Event("change", { bubbles: true })); })()');
  await click('.fleet-plan-local .secondary');
  await until("!!document.querySelector('.fleet-plan-local select:enabled')", 'mock models');
  assert.equal(await run("document.querySelector('.fleet-plan-local select').value"), '');
  const check = async index => {
    await choose(index);
    await until("!!document.querySelector('.fleet-plan-local .secondary:last-child:enabled')", 'project check');
    await click('.fleet-plan-local .secondary:last-child:enabled');
    await until("!!document.querySelector('.fleet-plan-local .primary:enabled')", 'explicit start available');
    assert.equal(checks.at(-1).checked.tasks[0].scope, 'src/receipts');
    assert.equal(checks.at(-1).model, models[index - 1]);
  };
  await check(1);
  assert.equal(await run("document.querySelector('.fleet').scrollWidth <= document.querySelector('.fleet').clientWidth + 1"), true);
  await choose(2);
  await until("!document.querySelector('.fleet-plan-local .primary')", 'model invalidates receipt');
  await check(2);
  await click('.fleet-plan-local .secondary');
  await until("!document.querySelector('.fleet-plan-local .primary') && document.querySelector('.fleet-plan-local select:enabled')?.value === ''", 'refresh resets choice');
  assert.equal(forgotten, 2);
  assert.equal(starts, 0);
  await click('.fleet-plan .secondary');
  await until("!!document.querySelector('.fleet-plan fieldset') && !document.querySelector('.fleet-plan h3')", 'preview dismissed');
  await fill('#plan-goal', 'Export receipts in order');
  assert.equal(await run("document.querySelector(" + JSON.stringify(path) + ").value"), 'src/receipts');
  await fill(path, 'test');
  await until("document.querySelector('.fleet-plan .primary')?.disabled", 'earlier preview no longer valid');
  assert.equal(await run("window.orbit.fleetSnapshot().then(reply => reply.value.tasks.length)"), 0);
  win.webContents.setZoomFactor(1);
  return win.close();
};
