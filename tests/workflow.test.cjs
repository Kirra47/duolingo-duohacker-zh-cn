const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'Duolingo-DuoHacker-2026.07.31-zh-CN.user.js'), 'utf8');
function section(a, b) { const start = source.indexOf(a); return source.slice(start, source.indexOf(b, start)); }
function runner(overrides = {}) {
    const state = { notes: [], starts: 0 };
    let finish;
    const context = vm.createContext({
        _task: null, _running: false, _streakScanning: false, _v1Running: false,
        _lessonSolving: false, _accSwitching: false, _auxTask: null, _healthOp: null,
        _streakRepairOperation: null, _user: {}, _t: x => x,
        _notif: (...args) => state.notes.push(args), _resetBtn: () => {},
        _farmXP: async () => { state.starts++; await new Promise(resolve => { finish = resolve; }); },
        ...overrides
    });
    vm.runInContext(section('        async function _run(type, val)', '        const _ACCOUNT_SWITCH_KEY =') + ';globalThis.run = _run;', context);
    return { context, state, run: context.run, finish: () => finish?.() };
}

test('another task does not silently stop the current owner', async () => {
    const env = runner({ _task: 'gem', _running: true });
    await env.run('xp', 30);
    assert.equal(env.context._running, true);
    assert.equal(env.context._task, 'gem');
    assert.equal(env.state.starts, 0);
});
test('a stopped task keeps ownership until its pending request completes', async () => {
    const env = runner();
    const pending = env.run('xp', 30);
    await env.run('xp', 0);
    assert.equal(env.context._running, false);
    assert.equal(env.context._task, 'xp');
    await env.run('xp', 30);
    assert.equal(env.state.starts, 1);
    env.finish(); await pending;
    assert.equal(env.context._task, null);
});
test('scanning, account switching, practice and auxiliary writes exclude new tasks', async () => {
    for (const field of ['_streakScanning', '_accSwitching', '_lessonSolving', '_v1Running', '_auxTask', '_healthOp']) {
        const env = runner({ [field]: true });
        await env.run('xp', 30);
        assert.equal(env.state.starts, 0, field);
    }
});
test('a read-only scan cannot call the write adapter or a native confirm dialog', () => {
    const scan = section('        async function _scanAndRepairStreakGaps()', '        function _renderStreakPlan()');
    assert.doesNotMatch(scan, /_repairStreakGaps\(|window\.confirm|_gm\('POST'/);
    assert.match(scan, /_fetchXpSummaries/);
    assert.match(scan, /_streakPlan =/);
});
test('a plan is consumed before writes, and account, course, timezone and expiry are checked', () => {
    const plan = section('        function _renderStreakPlan()', '        async function _farmStreak(');
    assert.match(plan, /_streakPlan.context !== _planContext\(\)/);
    assert.match(plan, /Date.now\(\) - _streakPlan.created > 300000/);
    assert.ok(plan.indexOf('_invalidateStreakPlan();\n                await _repairStreakGaps(dates)') > 0);
    assert.match(section('        function _planContext()', '        function _invalidateStreakPlan()'), /_sub.*fromLanguage.*learningLanguage.*_accountTimezone/);
});
