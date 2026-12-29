import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const original = readFileSync('node_modules/highlight.js/LICENSE', 'utf8');
const published = readFileSync('dist/licenses/highlight.js.txt', 'utf8');

assert.ok(original.includes('BSD 3-Clause License'), 'Review the Highlight.js license before publishing');
assert.equal(published, original, 'Publish the complete Highlight.js license');

const fontLicense = readFileSync('public/licenses/dm-sans.txt', 'utf8');
assert.ok(fontLicense.includes('SIL OPEN FONT LICENSE Version 1.1'));
assert.equal(readFileSync('dist/licenses/dm-sans.txt', 'utf8'), fontLicense);
