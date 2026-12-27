const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'Duolingo-DuoHacker-2026.07.31-zh-CN.user.js'), 'utf8');
const start = source.indexOf('        const _STREAK_REPAIR_CHALLENGE_TYPES =');
const end = source.indexOf('        async function _scanAndRepairStreakGaps(', start);
assert.ok(start > 0 && end > start);

function environment(responses = []) {
    let time = 0;
    let timerId = 0;
    const timers = new Map();
    const intervals = new Map();
    const state = { requests: [], aborted: 0, notes: [], diagnostics: [] };
    const elements = new Map();
    for (const id of ['DH_StreakRepair_Btn', 'DH_StreakRepair_Lbl', 'DH_StreakRepair_Status']) {
        elements.set(id, { style: {}, disabled: false, textContent: '' });
    }
    const context = vm.createContext({
        console, Date, URLSearchParams, setTimeout: (fn, delay) => { const id = ++timerId; timers.set(id, { fn, due: time + delay }); return id; },
        clearTimeout: id => timers.delete(id), setInterval: fn => { const id = ++timerId; intervals.set(id, fn); return id; },
        clearInterval: id => intervals.delete(id),
        _jwt: 'sensitive.test.token', _hdrs: { Authorization: 'Bearer sensitive.test.token' }, _sub: '123',
        _user: { fromLanguage: 'zh', learningLanguage: 'en' }, _delay: 500,
        _running: false, _v1Running: false, _accSwitching: false, _task: null, _lessonSolving: false, _auxTask: null,
        _accountTimezone: () => 'Asia/Shanghai',
        _shiftDateKey: (key, days) => { const date = new Date(key + 'T00:00:00Z'); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); },
        _wallClockToSeconds: (_tz, y, m, d) => Date.UTC(y, m - 1, d, 4) / 1000,
        _summaryDateKey: raw => typeof raw === 'string' ? raw.slice(0, 10) : new Date(raw * 1000).toISOString().slice(0, 10),
        document: { getElementById: id => elements.get(id) || null },
        _t: key => key, _C_RED: {}, _setBtnState: () => {},
        _TIMEOUT: { request: 30000, media: 15000, streak: 30000, health: 20000, healthTotal: 60000, cookie: 15000 },
        _notif: (...args) => state.notes.push(args),
        GM_xmlhttpRequest: details => {
            state.requests.push(details);
            const next = responses.shift();
            if (next) queueMicrotask(() => details.onload(next));
            return { abort() { state.aborted++; details.onabort?.(); } };
        }
    });
    vm.runInContext(source.slice(start, end) + `
        _streakDiagnostic = (operation, error) => globalThis.diagnostics.push({ date: operation.date, stage: error.stage, status: error.status, kind: error.kind });
        globalThis.api = { _streakRequest, _streakFailure, _streakSafeText, _stopStreakRepair, _submitMinimalStreakSession, _repairStreakGaps,
            operation: () => _streakRepairOperation, idle: () => !_running && _task === null };
    `, Object.assign(context, { diagnostics: state.diagnostics }));
    return {
        ...context.api, context, state, elements,
        tick(ms) {
            time += ms;
            for (const [id, timer] of [...timers]) if (timer.due <= time) { timers.delete(id); timer.fn(); }
        },
        pendingTimers: () => timers.size + intervals.size
    };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
const success = (status, value) => ({ status, responseText: value === undefined ? '' : JSON.stringify(value) });

test('403 failure is identified at the creating stage and is never retried as a rate limit', async () => {
    const env = environment([success(403, { message: 'Access denied' })]);
    await env._repairStreakGaps(['2026-10-04', '2026-10-05']);
    assert.equal(env.state.requests.length, 1);
    assert.equal(env.state.diagnostics[0].stage, '创建练习');
    assert.equal(env.state.diagnostics[0].status, 403);
    const text = env.elements.get('DH_StreakRepair_Status').textContent;
    assert.match(text, /HTTP 403/);
    assert.doesNotMatch(text, /频率限制/);
    assert.equal(env.idle(), true);
    assert.equal(env.pendingTimers(), 0);
});

test('watchdog terminates requests even when the request API never invokes its timeout callback', async () => {
    const env = environment();
    const pending = env._repairStreakGaps(['2026-10-04']);
    env.tick(30000);
    await pending;
    assert.equal(env.state.aborted, 1);
    assert.equal(env.state.requests.length, 1);
    assert.match(env.elements.get('DH_StreakRepair_Status').textContent, /超过 30 秒/);
    assert.equal(env.idle(), true);
    assert.equal(env.pendingTimers(), 0);
});

test('stop aborts a pending request immediately and no completion write follows', async () => {
    const env = environment();
    const pending = env._repairStreakGaps(['2026-10-04']);
    env._stopStreakRepair();
    await pending;
    assert.equal(env.state.aborted, 1);
    assert.equal(env.state.requests.length, 1);
    assert.match(env.elements.get('DH_StreakRepair_Status').textContent, /已停止/);
    assert.equal(env.idle(), true);
    assert.equal(env.pendingTimers(), 0);
});

test('stopping just after creation prevents PUT from being sent', async () => {
    const env = environment();
    const pending = env._repairStreakGaps(['2026-10-04']);
    env.state.requests[0].onload(success(201, { id: 'session' }));
    env._stopStreakRepair();
    await pending;
    assert.equal(env.state.requests.length, 1);
    assert.equal(env.idle(), true);
});

test('201 creation and 204 completion are accepted, then the target date is verified', async () => {
    const env = environment([
        success(201, { id: 'session' }), success(204),
        success(200, { summaries: [{ date: '2026-10-04', gainedXp: 10 }] })
    ]);
    const pending = env._repairStreakGaps(['2026-10-04']);
    await flush();
    env.tick(1200);
    await pending;
    assert.deepEqual(env.state.requests.map(r => r.method), ['POST', 'PUT', 'GET']);
    assert.match(env.state.requests[2].url, /startDate=2026-10-04/);
    assert.match(env.elements.get('DH_StreakRepair_Status').textContent, /已确认 1\/1/);
    assert.equal(env.idle(), true);
    assert.equal(env.pendingTimers(), 0);
});

test('accepted submissions with unchanged historical XP pause instead of reporting restoration', async () => {
    const env = environment([
        success(200, { id: 'session' }), success(200, {}),
        success(200, { summaries: [{ date: '2026-10-04', gainedXp: 0 }] })
    ]);
    const pending = env._repairStreakGaps(['2026-10-04', '2026-10-05']);
    await flush();
    env.tick(1200);
    await pending;
    assert.equal(env.state.requests.length, 3);
    const text = env.elements.get('DH_StreakRepair_Status').textContent;
    assert.match(text, /已确认 0\/2/);
    assert.match(text, /已接受提交 1 次/);
    assert.equal(env.state.diagnostics[0].kind, 'unconfirmed');
    assert.equal(env.idle(), true);
});

test('a timed out completion is flagged as uncertain and is not repeated', async () => {
    const env = environment([success(200, { id: 'session' })]);
    const pending = env._repairStreakGaps(['2026-10-04']);
    await flush();
    env.tick(30000);
    await pending;
    assert.equal(env.state.requests.length, 2);
    assert.match(env.elements.get('DH_StreakRepair_Status').textContent, /可能已被服务器处理/);
    assert.equal(env.state.diagnostics[0].stage, '提交历史日期');
    assert.equal(env.pendingTimers(), 0);
});

test('malformed creation responses are reported explicitly and never submitted', async () => {
    const env = environment([{ status: 200, responseText: '<html>verification</html>' }]);
    await env._repairStreakGaps(['2026-10-04']);
    assert.equal(env.state.requests.length, 1);
    assert.equal(env.state.diagnostics[0].kind, 'format');
    assert.equal(env.idle(), true);
});

test('only explicit HTTP 429 is called a rate limit; diagnostic messages redact credentials', () => {
    const env = environment();
    assert.match(env._streakFailure('提交', 429, '').message, /频率限制/);
    assert.doesNotMatch(env._streakFailure('提交', 400, '').message, /频率限制/);
    const text = env._streakFailure('提交', 400, JSON.stringify({ message: 'sensitive.test.token Bearer other.token.value test@example.com' })).message;
    assert.doesNotMatch(text, /sensitive\.test\.token|other\.token\.value|test@example.com/);
});
