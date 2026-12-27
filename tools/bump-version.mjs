#!/usr/bin/env node
/**
 * 版本号规则（2026-12-27 起）：每次更新 = 当天日期 + "-zh"，例如 2026.12.27-zh。
 * 不再追加 -zh.13 / -zh.14 这类序号；同一天多次更新共用同一个版本号。
 *
 * 用法：
 *   node tools/bump-version.mjs                    # 只把版本写成今天（Asia/Shanghai）
 *   node tools/bump-version.mjs --note "修复 xxx"   # 同时给当天版本追加一条更新日志，可重复传多个 --note
 *   node tools/bump-version.mjs --date 2026-12-28  # 指定日期（补发/预发时用）
 *
 * 会同步三处：@version、面板底部版本文本、_CHANGELOG 首条（同日已有则追加 changes）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(here, '..', 'Duolingo-DuoHacker-2026.07.31-zh-CN.user.js');
const args = process.argv.slice(2);
const getArg = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const notes = [];
for (let i = 0; i < args.length; i++) if (args[i] === '--note' && args[i + 1]) notes.push(args[i + 1]);

function todayShanghai() {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const pick = t => parts.find(p => p.type === t).value;
    return `${pick('year')}-${pick('month')}-${pick('day')}`;
}
const date = getArg('date') || todayShanghai();
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { console.error(`日期格式应为 YYYY-MM-DD：${date}`); process.exit(1); }
const version = date.replace(/-/g, '.') + '-zh';

let src = fs.readFileSync(file, 'utf8');
const q = s => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

// 1) @version
const headerRe = /^\/\/ @version\s+\S+$/m;
if (!headerRe.test(src)) { console.error('找不到 // @version 行'); process.exit(1); }
src = src.replace(headerRe, `// @version             ${version}`);

// 2) 面板底部版本文本
const panelRe = /(id="DH_Version_Txt"[^>]*>v)([^<]+)(<\/p>)/;
if (!panelRe.test(src)) { console.error('找不到 DH_Version_Txt 版本节点'); process.exit(1); }
src = src.replace(panelRe, `$1${version}$3`);

// 3) _CHANGELOG 首条：换日则新开一条；同日则追加 changes
const logRe = /const _CHANGELOG = \[\{\s*\n\s*version: '([^']+)',\s*\n\s*changes: \[/;
const m = src.match(logRe);
if (!m) { console.error('找不到 _CHANGELOG 首条'); process.exit(1); }
if (m[1] === version) {
    if (notes.length) src = src.replace(logRe, mm => mm + '\n' + notes.map(n => `                ${q(n)},`).join(''));
} else {
    const body = notes.length ? notes : [`更新至 ${version}`];
    const indent = '                ';
    const entry = `const _CHANGELOG = [{\n            version: '${version}',\n            changes: [\n${body.map(n => indent + q(n) + ',').join('\n')}\n            ]\n        }, {\n            version: '${m[1]}',\n            changes: [`;
    src = src.replace(logRe, entry);
}

fs.writeFileSync(file, src);
console.log(`版本 -> ${version}（${notes.length ? '已追加 ' + notes.length + ' 条更新日志' : '无新日志'}）`);
