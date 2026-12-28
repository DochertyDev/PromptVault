const { test } = require('node:test');
const assert = require('node:assert/strict');
const { importWorkflowsFromCSV } = require('../utils/workflowImport.ts');
const { exportAllWorkflowsAsCsv } = require('../utils/workflowExport.ts');
const { parseCSV } = require('../utils/csvImport.ts');

const prompt = (id, content, isTemplate = false) => ({
  id, title: 'Review', content, isTemplate, isFavorite: false,
  categoryId: '', tags: [], createdAt: 1, updatedAt: 1,
});
const read = (csv, prompts = []) => importWorkflowsFromCSV(csv, [], [], prompts, []);
const resolved = ({ prompts, workflowSteps }) =>
  workflowSteps.map(step => prompts.find(p => p.id === step.promptId));
const header = 'workflow_name,step_order,prompt_title,prompt_content';

test('legacy #14 preserves both bodies and reuses the same definition across workflows', () => {
  const data = read(header + '\nPair,1,Review,Alpha\nPair,2,Review,Beta\nNext,1,Review,Alpha');
  const [a, b, shared] = resolved(data);
  assert.deepEqual([a.content, b.content], ['Alpha', 'Beta']);
  assert.equal(a, shared);
  assert.equal(data.result.promptsCreated, 2);
});

test('export preserves distinct identities, template flags, order and sharing in either destination', async t => {
  const prompts = [prompt('a', 'Alpha'), prompt('b', 'Beta'), prompt('c', 'Beta', true), prompt('d', 'Alpha')];
  const flows = ['Pair', 'Reuse', 'Zero'].map(name => ({ id: name, name, createdAt: 1, updatedAt: 1 }));
  const steps = ['a','b','c','d','c'].map((promptId, i) => ({
    workflowId: i === 4 ? 'Reuse' : 'Pair', promptId, order: i + 1,
  })).reverse();
  let blob;
  t.mock.method(URL, 'createObjectURL', value => { blob = value; return 'blob:test'; });
  global.document = { createElement: () => ({ style: {}, click() {} }), body: { appendChild() {}, removeChild() {} } };
  t.after(() => { delete global.document; });
  exportAllWorkflowsAsCsv(flows, steps, prompts, []);
  const csv = await blob.text();
  const rows = parseCSV(csv);
  assert.ok(rows.every(row => row.length === rows[0].length));
  for (const destination of [[], [prompt('a', 'Unrelated'), prompt('local', 'Beta', true)]]) {
    const data = read(csv, destination);
    const copies = resolved(data);
    assert.deepEqual(copies.map(p => [p.content, p.isTemplate]),
      [['Alpha', false], ['Beta', false], ['Beta', true], ['Alpha', false], ['Beta', true]]);
    assert.notEqual(copies[0], copies[3]);
    assert.equal(copies[2], copies[4]);
    if (destination.length) assert.equal(copies[2], destination[1]);
    assert.equal(data.workflows.length, 3);
  }
});

test('legacy references consider later definitions and warn before guessing a title or template', () => {
  const data = read(header + ',prompt_is_template\nPair,1,Review,,\nPair,2,Review,Alpha,\nNext,1,Review,Alpha,true',
    [prompt('local', 'Alpha')]);
  assert.deepEqual(resolved(data).map(p => p.isTemplate), [true]);
  assert.equal(data.result.warnings.filter(w => /ambiguous/i.test(w)).length, 2);
});

test('a unique legacy title-only link is reported and a missing title match is skipped', () => {
  const data = read('workflow_name,prompt_title\nPair,Review\nPair,Unknown', [prompt('local', 'Alpha')]);
  assert.deepEqual(data.workflowSteps.map(s => s.promptId), ['local']);
  assert.equal(data.result.warnings.length, 2);
});

test('conflicting file IDs cannot bind to destination IDs or overwrite earlier definitions', () => {
  const data = read(header + ',prompt_id\nPair,2,Review,Beta,x\nPair,1,Review,Alpha,x\nNext,1,Review,Beta,x',
    [prompt('x', 'Other')]);
  const [a, b, shared] = resolved(data);
  assert.deepEqual([a.content, b.content], ['Alpha', 'Beta']);
  assert.equal(b, shared);
  assert.match(data.result.warnings.join(' '), /conflict/i);
});

test('repeated legacy definitions share a fresh copy when destination duplicates are ambiguous', () => {
  const data = read(header + ',prompt_is_template\nPair,1,Review,Alpha,false\nOther,1,Review,Alpha,false',
    [prompt('a', 'Alpha'), prompt('b', 'Alpha')]);
  assert.equal(data.result.promptsCreated, 1);
  assert.equal(resolved(data)[0], resolved(data)[1]);
  assert.match(data.result.warnings.join(' '), /ambiguous/i);
});

test('a partial file reference cannot guess between conflicting settings or use a local ID', () => {
  const data = read(header + ',prompt_id,prompt_is_template\nPair,1,Review,Alpha,x,true\nPair,2,Review,Alpha,x,false\nPair,3,Review,Alpha,x,\nPair,4,Review,,local,',
    [prompt('local', 'Other')]);
  assert.deepEqual(resolved(data).map(p => p.isTemplate), [true, false]);
  assert.equal(data.result.warnings.filter(w => /ambiguous/i.test(w)).length, 2);
});

const mixedHeader = 'workflow_name,prompt_title,prompt_content,prompt_id';
const x = 'x,Review,Alpha,x';
const y = 'y,Review,Alpha,y';
const legacy = 'Legacy,Review,Alpha,';

for (const rows of [[x, legacy, y], [x, y, legacy], [legacy, y, x]]) {
  test(`ambiguous legacy step is skipped regardless of position (${rows.indexOf(legacy) + 1})`, () => {
    const data = read([mixedHeader, ...rows].join('\n'));
    const names = data.workflowSteps.map(step => data.workflows.find(w => w.id === step.workflowId).name);
    assert.deepEqual(names.sort(), ['x', 'y']);
    assert.equal(new Set(resolved(data)).size, 2);
    assert.match(data.result.warnings.join(' '), /Legacy.*ambiguous.*skipped/i);
  });
}

test('a legacy template flag cannot preempt two ID definitions with missing flags', () => {
  const data = read([mixedHeader + ',prompt_is_template', x + ',', legacy + ',false', y + ','].join('\n'));
  assert.match(data.result.warnings.join(' '), /Legacy.*ambiguous/i);
  assert.equal(new Set(resolved(data)).size, 3);
});

test('legacy row shares a unique ID-backed definition across workflows', () => {
  const data = read([mixedHeader, legacy, x, 'Shared,Review,Alpha,x'].join('\n'));
  assert.equal(data.result.stepsImported, 3);
  assert.equal(data.result.promptsCreated, 1);
  assert.equal(new Set(resolved(data)).size, 1);
  assert.deepEqual(data.result.warnings, []);
});
