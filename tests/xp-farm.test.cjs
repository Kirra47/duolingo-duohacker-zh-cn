const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'Duolingo-DuoHacker-2026.07.31-zh-CN.user.js'), 'utf8');
const start = source.indexOf('        async function _farmXP(txp) {');
const end = source.indexOf('        // ── Slug probe', start);
assert.ok(start > 0 && end > start, '_farmXP/_storyXP block not found');

// 假时钟：_sleep 只推进 fake.now，_xpPause 的轮询因此瞬间完成，测试不需要真的等 1.5 秒。
function environment(options = {}) {
    const fake = { now: 1_000_000 };
    const state = { notes: [], posts: [], gets: 0, aborted: 0, resets: 0, dones: 0, running: [], delays: [] };
    const intervals = new Map();
    let intervalId = 0;
    let serverGain = 0;
    const serverXp = 10_000;
    const elements = new Map();
    for (const id of ['DH_XP_Input', 'DH_XP_Input_Wrap']) elements.set(id, { style: {}, value: '', type: 'number', readOnly: false });
    const context = vm.createContext({
        console,
        Date: { now: () => fake.now },
        Promise, Number, Math, JSON, Error, Set, Map,
        setTimeout: () => 0, clearTimeout: () => {},
        setInterval: (fn) => { const id = ++intervalId; intervals.set(id, fn); return id; },
        clearInterval: id => intervals.delete(id),
        _running: true, _delay: 10, _sub: '42', _jwt: 'test.jwt.token',
        _user: { totalXp: serverXp, gems: 3 },
        document: { getElementById: id => elements.get(id) || null },
        _t: (key, ...args) => key + (args.length ? ':' + args.join('/') : ''),
        _notif: (...args) => state.notes.push(args),
        _renderUser: () => {},
        _setBtnRunning: () => {},
        _setBtnDone: () => { state.dones++; },
        _setBtnProgress: () => {},
        _resetBtn: () => { state.resets++; },
        // 推进假时钟并让出一次宏任务，否则无限模式会把微任务队列占满导致测试挂起。
        _sleep: async ms => { state.delays.push(ms); fake.now += Number(ms) || 0; await new Promise(resolve => setImmediate(resolve)); },
        _connect: () => {},
        _gm: (method, url, data) => {
            if (method === 'GET') {
                state.gets++;
                if (options.verifyThrows) return Promise.reject(new Error('网络错误'));
                const body = options.verifyMissingTotal ? { gems: 3 } : { totalXp: serverXp + serverGain, gems: 3 };
                return Promise.resolve({ status: 200, responseText: JSON.stringify(body) });
            }
            state.posts.push(data);
            const award = typeof options.award === 'function' ? options.award(data, state.posts.length) : Math.max(30, (data.happyHourBonusXp || 0) + 30);
            if (!options.neverResolve) {
                if (options.serverCounts !== false) serverGain += options.serverAdds === undefined ? award : options.serverAdds;
                return Promise.resolve({ status: 200, responseText: JSON.stringify({ awardedXp: award }) });
            }
            let rejectFn;
            const promise = new Promise((_resolve, reject) => { rejectFn = reject; });
            promise.abort = () => { state.aborted++; rejectFn(new Error('请求已取消')); };
            return promise;
        }
    });
    vm.runInContext(source.slice(start, end) + '\n;globalThis.api = { _farmXP };', context);
    return {
        ...context.api, context, state, fake, elements, intervals,
        fireIntervals() { for (const fn of [...intervals.values()]) fn(); },
        notesText: () => state.notes.map(n => n.join(' | ')).join('\n')
    };
}
const flush = async (rounds = 12) => { for (let i = 0; i < rounds; i++) await new Promise(r => setImmediate(r)); };

test('stops as soon as the server confirms the target XP', async () => {
    const env = environment();
    await env._farmXP(100);
    assert.equal(env.state.posts.length, 1);
    assert.equal(env.state.gets, 2, 'one verify + one final sync');
    assert.match(env.notesText(), /notif_xp_done_title/);
    assert.doesNotMatch(env.notesText(), /自动停止/);
    assert.equal(env.state.resets, 0);
});

test('auto-stops after three no-progress verifications instead of looping forever', async () => {
    const env = environment({ serverCounts: false });
    await env._farmXP(100);
    assert.equal(env.state.posts.length, 1, 'must not re-farm while the server confirms nothing');
    assert.equal(env.state.gets, 3, 'initial check + two retries');
    assert.match(env.notesText(), /自动停止/);
    assert.match(env.notesText(), /3 次/);
    assert.doesNotMatch(env.notesText(), /notif_xp_done_title/);
    assert.equal(env.state.resets, 1, 'button must be reset so the next run is possible');
});

test('a verify response without totalXp is treated as unavailable, not as zero progress', async () => {
    const env = environment({ verifyMissingTotal: true });
    await env._farmXP(100);
    assert.equal(env.state.posts.length, 1);
    assert.equal(env.state.gets, 2, 'one verify attempt + one final sync');
    assert.match(env.notesText(), /notif_xp_done_title/);
    assert.doesNotMatch(env.notesText(), /自动停止/);
});

test('a failing verify request falls back to the local count once', async () => {
    const env = environment({ verifyThrows: true });
    await env._farmXP(100);
    assert.equal(env.state.posts.length, 1);
    assert.equal(env.state.gets, 2, 'failed verify + final sync attempt');
    assert.match(env.notesText(), /notif_xp_done_title/);
});

test('server-confirmed partial progress re-enters the loop only for the remaining gap', async () => {
    const env = environment({ serverAdds: 60 });
    await env._farmXP(100);
    assert.equal(env.state.posts.length, 2, '60 confirmed, then top up the remaining 40');
    assert.equal(env.state.gets, 3, 'two verifies + final sync');
    assert.equal(env.state.posts[1].happyHourBonusXp, 10, 'second story asks for 40 XP (bonus = 40 - 30)');
    assert.match(env.notesText(), /notif_xp_done_title/);
});

test('stop aborts the in-flight story request immediately and exits without a done toast', async () => {
    const env = environment({ neverResolve: true });
    const pending = env._farmXP(100);
    await flush(3);
    assert.equal(env.state.posts.length, 1, 'story request is in flight');
    env.context._running = false;
    env.fireIntervals();
    await pending;
    assert.equal(env.state.aborted, 1);
    assert.equal(env.state.gets, 0, 'no verification after a manual stop');
    assert.doesNotMatch(env.notesText(), /notif_xp_done_title/);
    assert.doesNotMatch(env.notesText(), /自动停止/);
    assert.equal(env.state.resets, 1);
    assert.equal(env.intervals.size, 0, 'stop watcher must be cleared');
});

test('infinite mode keeps farming and never runs the target verification', async () => {
    const env = environment();
    const pending = env._farmXP(99999999);
    await flush(4);
    assert.ok(env.state.posts.length >= 1);
    assert.equal(env.state.gets, 0);
    env.context._running = false;
    await pending;
});
