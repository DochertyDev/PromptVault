const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { create, act } = require('react-test-renderer');

global.IS_REACT_ACT_ENVIRONMENT = true;

function loadModal() {
  const fileName = 'components/CombinedPromptModal.tsx';
  const compiled = ts.transpileModule(fs.readFileSync(fileName, 'utf8'), {
    fileName,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const modal = {};
  const load = name => name.startsWith('./') ? { CustomSelect: () => null, MarkdownEditor: () => null } :
    name.endsWith('markdownDetection') ? { hasMarkdownSyntax: () => false } : require(name);
  new Function('require', 'exports', compiled)(load, modal);
  return modal;
}

test('duplicate submits only draft fields and preserves untouched imported tags', async () => {
  const modal = loadModal();
  const prompt = {
    id: 'original', title: 'Plan', content: '**Draft** {topic}', categoryId: 'writing',
    tags: ['one, two', 'three'], isTemplate: true, isFavorite: true,
    createdAt: 1, updatedAt: 2, usageCount: 4,
  };
  let root, submitted;
  await act(() => {
    root = create(React.createElement(modal.CombinedPromptModal, {
      isOpen: true, mode: 'duplicate', categories: [], prompt,
      onSave: async data => { submitted = data; return false; },
      onClose: () => assert.fail('draft closed'),
    }));
  });
  await act(async () => { await root.root.findByType('form').props.onSubmit({ preventDefault() {} }); });
  assert.deepEqual(submitted, {
    id: undefined, title: 'Copy of Plan', content: prompt.content, categoryId: 'writing',
    tags: prompt.tags, isTemplate: true, isFavorite: false,
  });
  await act(() => root.unmount());
});

test('a pending prompt save blocks edits and a conflict unlocks the same draft', async () => {
  const modal = loadModal();
  let root, finish;
  const pending = new Promise(resolve => { finish = resolve; });
  await act(() => {
    root = create(React.createElement(modal.CombinedPromptModal, {
      isOpen: true, mode: 'edit', categories: [],
      prompt: { id: '1', title: 'Submitted', content: 'Synthetic', tags: [] },
      onSave: () => pending, onClose: () => assert.fail('draft closed'),
    }));
  });
  const title = () => root.root.findByProps({ placeholder: 'e.g., Coding Expert Persona' });
  await act(() => { root.root.findByType('form').props.onSubmit({ preventDefault() {} }); });
  assert.ok(title().props.disabled || root.root.findAllByProps({ inert: true }).length);
  await act(async () => { finish(false); await pending; });
  assert.equal(root.root.findAllByProps({ inert: true }).length, 0);
  assert.equal(title().props.value, 'Submitted');
  await act(() => root.unmount());
});
