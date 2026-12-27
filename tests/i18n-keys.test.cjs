const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'Duolingo-DuoHacker-2026.07.31-zh-CN.user.js'), 'utf8');

// Reads the real `var _LANGS = { ... }` literal out of the userscript without
// executing page code, so the shipped dictionary stays the single source of truth.
function extractLangTable() {
    const marker = 'var _LANGS = {';
    const start = source.indexOf(marker);
    assert.ok(start >= 0, '_LANGS table not found in the userscript');
    let depth = 0;
    let inString = null;
    let escaped = false;
    let lineComment = false;
    let blockComment = false;
    let end = -1;
    for (let i = start + marker.length - 1; i < source.length; i++) {
        const char = source[i];
        const next = source[i + 1];
        if (lineComment) { if (char === '\n') lineComment = false; continue; }
        if (blockComment) { if (char === '*' && next === '/') { blockComment = false; i++; } continue; }
        if (inString) {
            if (escaped) { escaped = false; continue; }
            if (char === '\\') { escaped = true; continue; }
            if (char === inString) inString = null;
            continue;
        }
        if (char === '/' && next === '/') { lineComment = true; i++; continue; }
        if (char === '/' && next === '*') { blockComment = true; i++; continue; }
        if (char === '"' || char === "'" || char === '`') { inString = char; continue; }
        if (char === '{') depth++;
        else if (char === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    assert.ok(end > start, '_LANGS table is unterminated');
    return new Function('return ' + source.slice(start + marker.length - 1, end + 1))();
}

const LANGS = extractLangTable();
const LANG_NAMES = Object.keys(LANGS);
const BASE = 'zh-CN';

function keysOf(lang) {
    return new Set(Object.keys(LANGS[lang]));
}

test('the language table exposes en, vi and zh-CN', () => {
    assert.deepEqual([...LANG_NAMES].sort(), ['en', 'vi', 'zh-CN']);
    assert.ok(keysOf(BASE).size > 150, 'the zh-CN dictionary should stay the reference size');
});

test('every language declares exactly the same keys', () => {
    const base = keysOf(BASE);
    const union = new Set(base);
    for (const lang of LANG_NAMES) for (const key of keysOf(lang)) union.add(key);
    for (const lang of LANG_NAMES) {
        const keys = keysOf(lang);
        const missing = [...union].filter(key => !keys.has(key));
        const unknown = [...keys].filter(key => !base.has(key));
        assert.deepEqual(missing, [], `${lang} is missing ${missing.length} key(s): ${missing.join(', ')}`);
        assert.deepEqual(unknown, [], `${lang} declares key(s) zh-CN does not: ${unknown.join(', ')}`);
    }
});

test('language selector labels resolve in every language', () => {
    for (const label of ['lang_select_label', 'lang_en', 'lang_vi', 'lang_zh_cn']) {
        for (const lang of LANG_NAMES) {
            const value = LANGS[lang][label];
            assert.equal(typeof value, 'string', `${lang}.${label} must be a string`);
            assert.ok(value.trim().length > 0, `${lang}.${label} must not be empty`);
            assert.notEqual(value, label, `${lang}.${label} must not fall back to the raw key`);
        }
    }
});

test('every _t() literal used by the script exists in the dictionary', () => {
    const used = new Set();
    const pattern = /_t\(\s*'([a-zA-Z0-9_]+)'/g;
    let match;
    while ((match = pattern.exec(source))) used.add(match[1]);
    assert.ok(used.size > 50, 'expected the script to translate a meaningful number of strings');
    const base = keysOf(BASE);
    const undefinedKeys = [...used].filter(key => !base.has(key));
    assert.deepEqual(undefinedKeys, [], `_t() call(s) without a dictionary entry: ${undefinedKeys.join(', ')}`);
});

test('zh-CN strings are always populated and never the raw key', () => {
    const broken = [];
    for (const [key, value] of Object.entries(LANGS[BASE])) {
        if (typeof value !== 'string') continue;
        if (!value.trim() || value === key) broken.push(key);
    }
    assert.deepEqual(broken, [], `zh-CN entries falling back to the key: ${broken.join(', ')}`);
});
