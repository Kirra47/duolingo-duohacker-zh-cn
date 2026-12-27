const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'Duolingo-DuoHacker-2026.07.31-zh-CN.user.js'), 'utf8');
const header = source.match(/^\/\/ @version\s+(\S+)\s*$/m);

test('@version uses the date-based scheme YYYY.MM.DD-zh', () => {
    assert.ok(header, 'lack // @version line');
    assert.match(header[1], /^\d{4}\.\d{2}\.\d{2}-zh$/, `unexpected version: ${header[1]} (expected today's date + -zh, no -zh.N serial)`);
});

test('panel version text matches @version', () => {
    const m = source.match(/id="DH_Version_Txt"[^>]*>v([^<]+)<\/p>/);
    assert.ok(m, 'lack DH_Version_Txt node');
    assert.equal(m[1], header[1]);
});

test('the newest changelog entry matches @version', () => {
    const m = source.match(/const _CHANGELOG = \[\{\s*\n\s*version: '([^']+)'/);
    assert.ok(m, 'lack changelog head');
    assert.equal(m[1], header[1]);
});
