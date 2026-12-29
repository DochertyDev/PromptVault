const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const { IDBFactory } = require('fake-indexeddb');
const React = require('react');
const { create, act } = require('react-test-renderer');

const compiled = ts.transpileModule(fs.readFileSync('hooks/useIndexedDB.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const exportsObject = {};
new Function('require', 'exports', compiled)(require, exportsObject);
const useIndexedDB = exportsObject.default;
global.IS_REACT_ACT_ENVIRONMENT = true;

const tick = () => new Promise(resolve => setImmediate(resolve));
async function until(condition) {
  for (let i = 0; i < 100 && !condition(); i++) await act(tick);
  assert.ok(condition(), 'asynchronous storage operation did not finish');
}

function setup() {
  global.indexedDB = new IDBFactory();
  const backup = new Map();
  // CI runs Node 22, which has no native Web Locks.
  const queues = new Map();
  const locks = { request: (name, run) => {
    const result = (queues.get(name) ?? Promise.resolve()).then(run);
    queues.set(name, result.catch(() => {}));
    return result;
  } };
  global.window = { navigator: { locks }, localStorage: {
    getItem: key => backup.get(key) ?? null,
    setItem: (key, value) => backup.set(key, value),
  } };
  return backup;
}

async function databaseValue(key, value, write = false) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('PromptVaultDB', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('promptvault_store');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('promptvault_store', write ? 'readwrite' : 'readonly');
      const store = tx.objectStore('promptvault_store');
      const request = write ? store.put(value, key) : store.get(key);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

async function mount(key, initialValue, onInitial) {
  let result;
  function Probe() {
    result = useIndexedDB(key, initialValue);
    React.useEffect(() => { onInitial?.(result); }, []);
    return React.createElement('div', null, result[2] ? 'ready' : 'loading');
  }
  let root;
  await act(() => { root = create(React.createElement(Probe)); });
  return { root, latest: () => result };
}

test('hydration blocks premature writes and preserves an existing vault', async () => {
  const backup = setup();
  await databaseValue('vault', ['existing'], true);
  let initialReady;
  const probe = await mount('vault', ['sample'], result => {
    initialReady = result[2];
    result[1](['overwrite']);
  });
  assert.equal(initialReady, false);
  await until(() => probe.latest()[2]);
  assert.deepEqual(probe.latest()[0], ['existing']);
  assert.deepEqual(await databaseValue('vault'), ['existing']);
  assert.equal(backup.has('vault'), false);
  await act(() => probe.root.unmount());
});

test('batched functional updates retain both changes and persist the latest value', async () => {
  const backup = setup();
  const probe = await mount('vault', []);
  await until(() => probe.latest()[2]);
  await act(() => {
    const setValue = probe.latest()[1];
    return Promise.all([setValue(current => [...current, 'one']), setValue(current => [...current, 'two'])]);
  });
  assert.deepEqual(probe.latest()[0], ['one', 'two']);
  assert.deepEqual(JSON.parse(backup.get('vault')), ['one', 'two']);
  for (let i = 0; i < 100; i++) {
    if (JSON.stringify(await databaseValue('vault')) === '["one","two"]') break;
    await tick();
  }
  assert.deepEqual(await databaseValue('vault'), ['one', 'two']);
  await act(() => probe.root.unmount());
});

test('open failure loads the backup and settles readiness', async () => {
  const backup = setup();
  backup.set('vault', JSON.stringify(['backup']));
  indexedDB.open = () => { throw new Error('storage unavailable'); };
  const probe = await mount('vault', []);
  await until(() => probe.latest()[2]);
  assert.deepEqual(probe.latest()[0], ['backup']);
  await act(() => probe.root.unmount());
});

test('failed write transactions preserve the backup and do not poison later writes', async () => {
  const backup = setup();
  const probe = await mount('vault', []);
  await until(() => probe.latest()[2]);
  const stale = await client();
  const originalOpen = indexedDB.open.bind(indexedDB);
  let aborted = false;
  indexedDB.open = (...args) => {
    const request = originalOpen(...args);
    request.addEventListener('success', () => {
      const transaction = request.result.transaction.bind(request.result);
      request.result.transaction = (...txArgs) => {
        const tx = transaction(...txArgs);
        if (txArgs[1] === 'readwrite' && !aborted) {
          aborted = true;
          queueMicrotask(() => tx.abort());
        }
        return tx;
      };
    });
    return request;
  };
  await act(() => probe.latest()[1](['one']));
  for (let i = 0; i < 100 && !aborted; i++) await tick();
  assert.equal(aborted, true);
  assert.deepEqual(JSON.parse(backup.get('vault')).value, ['one']);
  assert.equal(await save(stale, ['stale']), false);
  assert.deepEqual((await client())()[0], ['one']);
  await act(() => probe.latest()[1](current => [...current, 'two']));
  for (let i = 0; i < 100; i++) {
    if (JSON.stringify(await databaseValue('vault')) === '["one","two"]') break;
    await tick();
  }
  assert.deepEqual(await databaseValue('vault'), ['one', 'two']);
  await act(() => probe.root.unmount());
});

test('cancelled hydration closes the connection without publishing loaded state', async () => {
  setup();
  const originalOpen = indexedDB.open.bind(indexedDB);
  let closes = 0;
  let resume;
  const gate = new Promise(resolve => { resume = resolve; });
  indexedDB.open = (...args) => {
    const actual = originalOpen(...args);
    const request = {};
    actual.onupgradeneeded = () => {
      request.result = actual.result;
      request.onupgradeneeded?.();
    };
    actual.onsuccess = async () => {
      request.result = actual.result;
      const close = actual.result.close.bind(actual.result);
      actual.result.close = () => { closes++; close(); };
      await gate;
      request.onsuccess?.();
    };
    return request;
  };
  const probe = await mount('vault', []);
  assert.equal(probe.latest()[2], false);
  await act(() => probe.root.unmount());
  resume();
  for (let i = 0; i < 100 && closes === 0; i++) await tick();
  assert.equal(closes, 1);
  assert.equal(probe.latest()[2], false);
});

async function client() {
  const probe = await mount('vault', []);
  await until(() => probe.latest()[2]);
  return probe.latest;
}

async function save(client, value) {
  let saved;
  await act(async () => { saved = await client()[1](value); });
  return saved;
}

test('hydrated clients cannot replace an addition before receiving any notification', async () => {
  setup();
  const a = await client(), b = await client();
  await save(a, ['First']);
  await save(b, ['Second']);
  assert.deepEqual((await client())()[0], ['First']);
  assert.equal(b()[3], 'conflict');
  await act(() => b()[4]());
  assert.equal(await save(b, current => [...current, 'Second']), true);
  assert.deepEqual((await client())()[0], ['First', 'Second']);
});

test('concurrent edits have one winner and stale functional updates cannot resurrect deletions', async () => {
  setup();
  await databaseValue('vault', [{id: 1}], true);
  const a = await client(), b = await client();
  let results;
  await act(async () => {
    results = await Promise.all([a()[1]([{id: 1, title: 'A'}]), b()[1]([{id: 1, title: 'B'}])]);
  });
  assert.equal(results.filter(Boolean).length, 1);
  const reopened = await client();
  assert.deepEqual(reopened()[0], [{id: 1, title: results[0] ? 'A' : 'B'}]);
  const stale = await client();
  await save(reopened, []);
  assert.equal(await save(stale, rows => [...rows, {id: 2}]), false);
  assert.deepEqual((await client())()[0], []);
});

test('backup-only clients can read but cannot verify the primary for a write', async () => {
  const backup = setup();
  backup.set('vault', JSON.stringify(['old']));
  const open = indexedDB.open;
  indexedDB.open = () => { throw new Error('storage unavailable'); };
  const a = await client(), b = await client();
  await act(async () => {
    assert.deepEqual(await Promise.all([a()[1]([]), b()[1](['old', 'extra'])]), [false, false]);
  });
  assert.deepEqual((await client())()[0], ['old']);
  assert.equal(b()[3], 'unverified');
  indexedDB.open = open;
  assert.deepEqual((await client())()[0], ['old']);
});

test('without Web Locks, IndexedDB serializes writes and backup-only saves fail closed', async () => {
  const backup = setup();
  delete window.navigator.locks;
  const a = await client(), b = await client();
  await act(async () => {
    const results = await Promise.all([a()[1](['a']), b()[1](['b'])]);
    assert.equal(results.filter(Boolean).length, 1);
  });
  assert.equal((await client())()[0].length, 1);
  indexedDB.open = () => { throw new Error('storage unavailable'); };
  const offline = await client();
  assert.equal(await save(offline, ['unsafe']), false);
  assert.equal(offline()[3], 'unverified');
  assert.equal(backup.has('vault'), false);
});

test('pending addition stays deleted when the primary returns to its previous content and backup fails', async () => {
  setup();
  const a = await client();
  await save(a, ['Seed']);
  const store = require('fake-indexeddb').IDBObjectStore.prototype;
  const put = store.put;
  try {
    store.put = () => { throw new DOMException('full', 'QuotaExceededError'); };
    assert.equal(await save(a, ['Seed', 'Ghost']), true);
  } finally {
    store.put = put;
  }
  const b = await client();
  assert.deepEqual(b()[0], ['Seed', 'Ghost']);
  window.localStorage.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  assert.equal(await save(b, ['Seed']), true);
  const reopened = await client();
  const stale = await save(a, rows => [...rows, 'Stale']);
  assert.deepEqual(reopened()[0], ['Seed']);
  assert.equal(stale, false);
  assert.deepEqual((await client())()[0], ['Seed']);
});

test('missing access to either store cannot silently supersede unseen data', async () => {
  const backup = setup();
  await databaseValue('vault', ['primary'], true);
  backup.set('vault', JSON.stringify(['older']));
  const get = window.localStorage.getItem;
  window.localStorage.getItem = () => { throw new Error('blocked'); };
  const primaryOnly = await client();
  assert.equal(await save(primaryOnly, ['unsafe']), false);
  window.localStorage.getItem = get;
  indexedDB.open = () => { throw new Error('blocked'); };
  assert.equal(await save(await client(), ['unsafe']), false);
  assert.deepEqual(JSON.parse(backup.get('vault')), ['older']);
});

test('malformed pending data cannot become an editable collection', async () => {
  const backup = setup();
  backup.set('vault', JSON.stringify({pending: true, value: {}}));
  const a = await client();
  assert.deepEqual(a()[0], []);
  assert.equal(a()[3], 'unverified');
  assert.equal(await save(a, ['unsafe']), false);
  assert.equal(await databaseValue('vault'), undefined);
});

test('a stale category aborts every dependent import, including workflows and steps', async () => {
  setup();
  const clients = [];
  for (const key of ['prompts', 'workflows', 'steps', 'categories']) {
    const probe = await mount(key, []);
    await until(() => probe.latest()[2]);
    clients.push(probe.latest);
  }
  await databaseValue('categories', ['Elsewhere'], true);
  await act(async () => {
    const updates = clients.map(latest => latest()[5](['import']));
    assert.equal(await exportsObject.commitTogether(...updates), false);
  });
  for (const key of ['prompts', 'workflows', 'steps']) assert.equal(await databaseValue(key), undefined);
  assert.deepEqual(await databaseValue('categories'), ['Elsewhere']);
  await act(() => clients[3]()[4]());
  await act(async () => {
    const updates = clients.map(latest => latest()[5]([...latest()[0], 'import']));
    assert.equal(await exportsObject.commitTogether(...updates), true);
  });
  for (const key of ['prompts', 'workflows', 'steps']) assert.deepEqual(await databaseValue(key), ['import']);
  assert.deepEqual(await databaseValue('categories'), ['Elsewhere', 'import']);
});

test('a failed dependent put rolls back the entire import without publishing partial backups', async () => {
  const backup = setup();
  const categories = await mount('categories', []);
  const prompts = await mount('prompts', []);
  await until(() => categories.latest()[2] && prompts.latest()[2]);
  const store = require('fake-indexeddb').IDBObjectStore.prototype;
  const put = store.put;
  try {
    store.put = function(value, key) {
      if (key === 'prompts') throw new DOMException('full', 'QuotaExceededError');
      return put.call(this, value, key);
    };
    await act(async () => {
      assert.equal(await exportsObject.commitTogether(
        categories.latest()[5](['new']), prompts.latest()[5](['prompt'])
      ), false);
    });
  } finally {
    store.put = put;
  }
  assert.equal(categories.latest()[3], 'error');
  assert.equal(await databaseValue('categories'), undefined);
  assert.equal(await databaseValue('prompts'), undefined);
  assert.equal(backup.size, 0);
});

test('only pending copy with a missing base record stays visible and protected', async () => {
  const backup = setup();
  const raw = JSON.stringify({pending: true, base: '[]', value: ['OnlyCopy']});
  backup.set('vault', raw);
  const probe = await mount('vault', ['sample']);
  await until(() => probe.latest()[2]);
  assert.deepEqual(probe.latest()[0], ['OnlyCopy']);
  assert.equal(await save(probe.latest, ['overwrite']), false);
  assert.equal(backup.get('vault'), raw);
  await databaseValue('vault', [], true);
  await act(() => probe.latest()[4]());
  assert.equal(probe.latest()[3], 'pending');
  await act(() => probe.latest()[6].retry());
  assert.deepEqual(await databaseValue('vault'), ['OnlyCopy']);
});

test('malformed backup leaves the valid primary visible for export and blocks writes', async () => {
  const backup = setup();
  await databaseValue('vault', ['real'], true);
  backup.set('vault', '{');
  const a = await client();
  assert.deepEqual(a()[0], ['real']);
  assert.equal(await save(a, []), false);
  assert.equal(backup.get('vault'), '{');
  backup.delete('vault');
  await act(() => a()[4]());
  assert.equal(await save(a, ['recovered']), true);
});

test('legacy backup migration and ordinary saves remain editable', async () => {
  const backup = setup();
  backup.set('vault', '["legacy"]');
  const a = await client();
  assert.deepEqual(a()[0], ['legacy']);
  assert.equal(await save(a, rows => [...rows, 'new']), true);
  assert.equal((await client())()[3], null);
  assert.deepEqual(await databaseValue('vault'), ['legacy', 'new']);
});

const full = () => { throw new DOMException('full', 'QuotaExceededError'); };

test('failed primary put survives reload and explicit retry repairs both copies', async t => {
  const backup = setup();
  const a = await client();
  await save(a, ['first']);
  const put = t.mock.method(require('fake-indexeddb').IDBObjectStore.prototype, 'put', full);
  assert.equal(await save(a, ['first', 'second']), true);
  put.mock.restore();
  const b = await client();
  assert.deepEqual(b()[0], ['first', 'second']);
  assert.equal(b()[3], 'pending');
  await act(() => b()[6].retry());
  assert.deepEqual(await databaseValue('vault'), b()[0]);
  assert.deepEqual(JSON.parse(backup.get('vault')), b()[0]);
  assert.equal((await client())()[3], null);
});

test('failed backup write reloads newer primary and can be retried', async t => {
  const backup = setup();
  const a = await client();
  await save(a, ['first']);
  const set = t.mock.method(window.localStorage, 'setItem', full);
  assert.equal(await save(a, ['second']), true);
  set.mock.restore();
  const b = await client();
  assert.deepEqual(b()[0], ['second']);
  assert.equal(b()[3], 'primary');
  await act(() => b()[6].retry());
  assert.deepEqual(JSON.parse(backup.get('vault')), ['second']);
  assert.equal((await client())()[3], null);
});

test('both writes fail honestly with attempted data available for export', async t => {
  setup();
  const a = await client();
  await save(a, ['first']);
  t.mock.method(window.localStorage, 'setItem', full);
  t.mock.method(require('fake-indexeddb').IDBObjectStore.prototype, 'put', full);
  assert.equal(await save(a, ['draft']), false);
  assert.equal(a()[3], 'error');
  assert.deepEqual(a()[6].alternative, ['draft']);
  assert.deepEqual(JSON.parse(a()[6].files.find(file => file.label === 'Unsaved JSON').data), ['draft']);
  assert.deepEqual((await client())()[0], ['first']);
  t.mock.restoreAll();
  await act(() => a()[4]());
  assert.equal(await save(a, ['draft']), true);
  assert.deepEqual((await client())()[0], ['draft']);
});

test('divergent unversioned copies remain available without guessing which is newer', async () => {
  const backup = setup();
  await databaseValue('vault', ['primary'], true);
  backup.set('vault', '["other"]');
  const a = await client();
  assert.deepEqual(a()[0], ['primary']);
  assert.deepEqual(a()[6].alternative, ['other']);
  assert.equal(await save(a, ['unsafe']), false);
  assert.equal(backup.get('vault'), '["other"]');
});

test('primary-only legacy data can be repaired but a stale retry cannot replace a newer edit', async () => {
  const backup = setup();
  await databaseValue('vault', ['primary'], true);
  const a = await client(), b = await client();
  assert.equal(a()[3], 'primary');
  assert.equal(await save(b, ['newer']), true);
  await act(() => a()[6].retry());
  assert.equal(a()[3], 'conflict');
  assert.deepEqual(JSON.parse(backup.get('vault')), ['newer']);
  assert.deepEqual(await databaseValue('vault'), ['newer']);
});

test('lost read access during a save keeps the draft and never writes blindly', async t => {
  const backup = setup();
  const a = await client();
  await save(a, ['first']);
  t.mock.method(window.localStorage, 'getItem', full);
  assert.equal(await save(a, ['draft']), false);
  assert.equal(a()[3], 'error');
  assert.deepEqual(a()[6].alternative, ['draft']);
  assert.deepEqual(await databaseValue('vault'), ['first']);
  assert.deepEqual(JSON.parse(backup.get('vault')), ['first']);
});

test('no readable copy never passes off samples as a recovered vault', async t => {
  setup();
  t.mock.method(indexedDB, 'open', full);
  const probe = await mount('vault', ['sample']);
  await until(() => probe.latest()[2]);
  assert.deepEqual(probe.latest()[0], []);
  assert.equal(probe.latest()[3], 'unverified');
  assert.equal(await save(probe.latest, ['unsafe']), false);
});

// Exercise the actual App handlers with the storage hook and fake IndexedDB.
// Child views are placeholders so tests can call their public callbacks.
const appModule = {};
const appSource = ts.transpileModule(fs.readFileSync('App.tsx', 'utf8'), {
  fileName: 'App.tsx',
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
function loadAppModule(name) {
  if (name === './hooks/useIndexedDB') return exportsObject;
  if (name.startsWith('./components/')) {
    const view = name.split('/').pop();
    return { default: view, [view]: view, Brand: 'Brand' };
  }
  if (name.startsWith('./utils/')) return { searchByQuery: () => ({ categories: [], tags: [], prompts: [] }) };
  if (name === 'uuid') return { v4: () => 'new-id' };
  return require(name);
}
new Function('require', 'exports', appSource)(loadAppModule, appModule);

const promptRow = { id: 'p', title: 'Synthetic', content: 'Text', tags: ['a; b', ' c '],
  categoryId: 'c', isFavorite: false, isTemplate: false, createdAt: 1, updatedAt: 2 };
const vault = {
  pv_prompts: [promptRow],
  pv_categories: [{ id: 'c', name: 'Category' }],
  pv_workflows: [{ id: 'w', name: 'Workflow', description: '', createdAt: 1, updatedAt: 2 }],
  pv_workflow_steps: [{ id: 's', workflowId: 'w', promptId: 'p', order: 1, notes: 'Keep' }],
};

async function mountVault(primary = {}, overrides = {}) {
  const backup = setup();
  Object.assign(window, { matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }), confirm: () => true, addEventListener() {}, removeEventListener() {} });
  for (const [key, rows] of Object.entries(vault)) {
    await databaseValue(key, primary[key] ?? rows, true);
    backup.set(key, JSON.stringify(overrides[key] ?? rows));
  }
  let root;
  await act(() => { root = create(React.createElement(appModule.default)); });
  await until(() => root.root.findAllByType('main').length > 0);
  // The recovery cases below exercise card actions, available in the optional grid.
  await act(() => root.root.findByProps({ title: 'Grid view' }).props.onClick());
  const view = name => root.root.findByType(name).props;
  const click = async name => act(() => root.root.findAllByType('button')
    .find(button => button.children.join('') === name).props.onClick());
  return { view, click, backup, root };
}

test('invalid primary records cannot hide or overwrite a readable backup', async () => {
  for (const invalid of [{}, [null], [{ ...promptRow, tags: [null] }]]) {
    const { view } = await mountVault({ pv_prompts: invalid });
    assert.deepEqual(view('PromptCard').prompt, promptRow);
    await act(() => view('PromptCard').onDelete('p'));
    assert.deepEqual(await databaseValue('pv_prompts'), invalid);
    assert.deepEqual(await databaseValue('pv_workflow_steps'), vault.pv_workflow_steps);
  }
});

test('recovery JSON keeps both prompt copies and workflows with unresolved references', async t => {
  const other = [{ ...promptRow, id: 'other' }];
  let blob;
  t.mock.method(URL, 'createObjectURL', value => { blob = value; return 'blob:test'; });
  global.document = { createElement: () => ({ click() {} }) };
  t.after(() => { delete global.document; });
  const { click } = await mountVault({}, { pv_prompts: other });
  await click('Visible JSON');
  assert.deepEqual(JSON.parse(await blob.text()), vault.pv_prompts);
  await click('Backup JSON');
  assert.deepEqual(JSON.parse(await blob.text()), other);
  const unresolved = await mountVault({ pv_prompts: [] }, { pv_prompts: [], pv_workflows: 'invalid' });
  await unresolved.click('Visible JSON');
  assert.deepEqual(JSON.parse(await blob.text()), vault.pv_workflows);
});

test('read-only dependencies prevent partial prompt, bulk, category and workflow deletion', async () => {
  const { view, click } = await mountVault({}, { pv_workflow_steps: 'invalid', pv_prompts: vault.pv_prompts });
  await act(() => view('PromptCard').onDelete('p'));
  assert.deepEqual(await databaseValue('pv_prompts'), vault.pv_prompts);
  await act(() => view('PromptCard').onSelect('p'));
  await act(() => view('BulkActionsBar').onDelete());
  assert.deepEqual(await databaseValue('pv_prompts'), vault.pv_prompts);
  await act(() => view('Sidebar').onWorkflows());
  await act(() => view('WorkflowList').onDelete('w'));
  assert.deepEqual(await databaseValue('pv_workflows'), vault.pv_workflows);
  const category = await mountVault({}, { pv_prompts: 'invalid' });
  await act(() => category.view('Sidebar').onDeleteCategory('c'));
  assert.deepEqual(await databaseValue('pv_categories'), vault.pv_categories);
});

test('healthy dependent deletions update both collections', async () => {
  const { view } = await mountVault();
  await act(() => view('Sidebar').onDeleteCategory('c'));
  assert.deepEqual(await databaseValue('pv_categories'), []);
  assert.equal((await databaseValue('pv_prompts'))[0].categoryId, '');
  await act(() => view('PromptCard').onDelete('p'));
  assert.deepEqual(await databaseValue('pv_prompts'), []);
  assert.deepEqual(await databaseValue('pv_workflow_steps'), []);
});

test('a stale category blocks assignment without rewriting the category or the prompts', async () => {
  const { view } = await mountVault();
  await databaseValue('pv_categories', [], true);
  await act(() => view('PromptCard').onSelect('p'));
  await act(() => view('BulkMoveModal').onApply('c'));
  assert.deepEqual(await databaseValue('pv_categories'), []);
  assert.deepEqual(await databaseValue('pv_prompts'), vault.pv_prompts);
  assert.equal(await databaseValue('pv_prompts:revision'), undefined);
});

test('a failed dependent deletion exports both attempted collections and preserves prior copies', async t => {
  const { view, backup, root } = await mountVault();
  const store = require('fake-indexeddb').IDBObjectStore.prototype;
  const put = store.put;
  t.mock.method(store, 'put', function(value, key) {
    if (key === 'pv_workflow_steps') full();
    return put.call(this, value, key);
  });
  await act(() => view('PromptCard').onDelete('p'));
  for (const key of ['pv_prompts', 'pv_workflow_steps']) {
    assert.deepEqual(await databaseValue(key), vault[key]);
    assert.deepEqual(JSON.parse(backup.get(key)), vault[key]);
    assert.equal(await databaseValue(key + ':revision'), undefined);
  }
  assert.equal(root.root.findAllByType('button').filter(b => b.children.includes('Unsaved JSON')).length, 2);
});

test('bad step members stay read-only and downloadable without reaching the workflow view', async () => {
  const backup = setup();
  const raw = [null, ...vault.pv_workflow_steps];
  backup.set('pv_workflow_steps', JSON.stringify(raw));
  const probe = await mount('pv_workflow_steps', []);
  await until(() => probe.latest()[2]);
  assert.equal(probe.latest()[3], 'unverified');
  assert.deepEqual(probe.latest()[0], []);
  assert.equal(await save(probe.latest, []), false);
  assert.deepEqual(JSON.parse(probe.latest()[6].files[0].data), raw);
});
