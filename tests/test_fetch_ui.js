const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const script = fs.readFileSync(path.join(__dirname, '../static/js/fetch-source.js'), 'utf8');

function harness(replies, initial = 'opendota', saved = new Map()) {
  const calls = [];
  let reloads = 0;
  const buttons = ['opendota', 'stratz'].map(source => ({
    dataset: {source}, disabled: false, active: source === initial,
    addEventListener(_, fn) { this.click = fn; },
    classList: {toggle() {}}
  }));
  buttons.forEach(b => b.classList.toggle = (_, active) => { b.active = active; });
  const fetchButton = {disabled: false, addEventListener(_, fn) { this.click = fn; }};
  const toggle = {
    querySelectorAll() { return buttons; },
    querySelector() { return buttons.find(b => b.active); }
  };
  const status = {textContent: '', className: ''};
  const label = {textContent: initial === 'stratz' ? 'Stratz' : 'OpenDota'};
  const elements = {'source-toggle': toggle, 'fetch-source-label': label,
                    'fetch-status': status, 'fetch-now': fetchButton};
  const storage = {getItem: k => saved.get(k), setItem: (k, v) => saved.set(k, v), removeItem: k => saved.delete(k)};
  const context = {document: {getElementById: id => elements[id]}, sessionStorage: storage,
                   window: {location: {reload: () => { reloads++; }}},
                   fetch: async (url, options) => { calls.push({url, ...options}); return replies.shift()(); },
                   console};
  vm.runInNewContext(script, context);
  return {buttons, fetchButton, status, label, calls, get reloads() { return reloads; }};
}

for (const source of ['opendota', 'stratz']) {
  test(`import ${source} and reload once, preserving success message`, async () => {
    const saved = new Map();
    const ui = harness([() => ({ok: true, json: async () => ({status: 'success', message: 'Добавлено 3'})})], source, saved);
    await ui.fetchButton.click();
    assert.equal(ui.calls[0].url, '/api/fetch');
    assert.equal(ui.calls[0].body, `source=${source}&max=50`);
    assert.equal(ui.reloads, 1);
    const afterReload = harness([], source, saved);
    assert.equal(afterReload.status.textContent, 'Добавлено 3');
    assert.equal(saved.size, 0);
  });
}

test('server and network errors do not reload and allow retry', async () => {
  const ui = harness([
    () => ({ok: true, json: async () => ({status: 'error', message: 'Не удалось загрузить'})}),
    () => { throw new Error('offline'); }
  ]);
  await ui.fetchButton.click();
  assert.equal(ui.reloads, 0);
  assert.equal(ui.status.textContent, 'Не удалось загрузить');
  assert.equal(ui.fetchButton.disabled, false);
  await ui.fetchButton.click();
  assert.equal(ui.reloads, 0);
  assert.equal(ui.status.textContent, 'offline');
  assert.equal(ui.fetchButton.disabled, false);
});

test('source choice is confirmed before activating; failures preserve previous choice', async () => {
  const ui = harness([
    () => ({ok: true, json: async () => ({status: 'success', source: 'stratz'})}),
    () => ({ok: false, json: async () => ({status: 'error', message: 'Ошибка'})})
  ]);
  await ui.buttons[1].click();
  assert.equal(ui.calls[0].url, '/api/fetch-source');
  assert.equal(ui.label.textContent, 'Stratz');
  assert.equal(ui.buttons[1].active, true);
  await ui.buttons[0].click();
  assert.equal(ui.label.textContent, 'Stratz');
  assert.equal(ui.buttons[1].active, true);
  assert.equal(ui.status.textContent, 'Ошибка');
});

test('busy fetch ignores repeated clicks and blocks source changes', async () => {
  let finish;
  const response = new Promise(resolve => { finish = resolve; });
  const ui = harness([() => response]);
  const first = ui.fetchButton.click();
  await ui.fetchButton.click();
  await ui.buttons[1].click();
  assert.equal(ui.calls.length, 1);
  assert.equal(ui.buttons[1].disabled, true);
  finish({ok: true, json: async () => ({status: 'success', message: 'Готово'})});
  await first;
  assert.equal(ui.reloads, 1);
});

test('successful check with no new matches still refreshes the page', async () => {
  const ui = harness([() => ({ok: true, json: async () => ({status: 'success', added: 0, message: 'Добавлено 0'})})]);
  await ui.fetchButton.click();
  assert.equal(ui.reloads, 1);
  assert.match(ui.status.textContent, /Добавлено 0/);
});
