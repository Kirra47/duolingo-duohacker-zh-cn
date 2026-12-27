const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'Duolingo-DuoHacker-2026.07.31-zh-CN.user.js'), 'utf8');
const start = source.indexOf('        let _healthOp = null;');
const end = source.indexOf('        function _workspaceBusy()', start);
assert.ok(start > 0 && end > start);
function environment(options = {}) {
    let timerId = 0;
    const timers = new Map();
    const state = { requests: [], aborts: 0, renders: 0, pages: [], storageWrites: 0, cookieWrites: 0 };
    const saved = options.saved || [{ id: '100', username: '当前账号', token: 'current-secret' }, { id: '200', username: '备用账号', token: 'other-secret' }];
    const context = vm.createContext({
        console, setTimeout: (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
        clearTimeout: id => timers.delete(id),
        _sub: '100', _LB_ID: 'league', _auxTask: null,
        _TIMEOUT: { request: 30000, media: 15000, streak: 30000, health: 20000, healthTotal: 60000, cookie: 15000 },
        _workspaceBusy: () => false, _workspaceSync: () => {},
        _goPage: page => state.pages.push(page),
        _accGetAll: () => saved,
        _accSetAll: () => { state.storageWrites++; throw new Error('Health check must not persist credentials'); },
        _accountBaseDomain: () => 'duolingo.com',
        _accountCookieApi: () => options.noCookieApi ? null : {
            list() {}, set() { state.cookieWrites++; }, delete() { state.cookieWrites++; }
        },
        _accountCookies: async () => [{ name: 'jwt_token' }],
        _readAccountToken: async () => options.noLogin ? null : 'current-secret',
        _decodeJwt: value => value ? { sub: '100' } : null,
        _savedAccountProblem: acc => acc.expired ? '登录已过期，请重新登录后保存账号' : '',
        _streakSafeText: value => String(value).replace(/current-secret|other-secret/g, '[已隐藏]'),
        GM_xmlhttpRequest: details => {
            state.requests.push(details);
            if (!options.manual) queueMicrotask(() => {
                let value;
                if (details.url.includes('/leaderboards/')) value = options.league ?? { active: { cohort: { rankings: [{ user_id: '100' }] } } };
                else if (details.url.includes('/privacy-settings')) value = { privacySettings: [{ id: 'disable_social', enabled: !!options.private }] };
                else {
                    const id = details.url.match(/users\/([^?\/]+)/)[1];
                    value = { id, fromLanguage: 'zh', learningLanguage: options.course || 'en' };
                }
                const status = details.url.includes('/leaderboards/') ? options.leagueStatus || 200 : options.status || 200;
                details.onload({ status, responseText: JSON.stringify(value) });
            });
            return { abort() { state.aborts++; details.onabort?.(); } };
        },
        document: { getElementById: () => null }
    });
    vm.runInContext(source.slice(start, end) + `
        _renderHealth = () => { globalThis.renders(); };
        _workspaceBusy = () => !!_healthOp;
        globalThis.api = { run: _runHealth, request: _healthRequest, league: _healthLeague, http: _healthHttp,
            report: () => _healthReport, active: () => _healthOp,
            stop: () => _healthOp && _finishHealth(_healthOp, '检测已停止') };
    `, Object.assign(context, { renders: () => state.renders++ }));
    return {
        ...context.api, state, context,
        row: id => context.api.report()?.rows.find(row => row.id === id),
        tick(ms) { for (const [id, timer] of [...timers]) if (timer.ms <= ms) { timers.delete(id); timer.fn(); } },
        timerCount: () => timers.size
    };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
test('one check covers login, cookies, course, privacy, leagues and every saved account without writes', async () => {
    const env = environment();
    await env.run();
    for (const id of ['login', 'course', 'privacy', 'league', 'saved-0', 'saved-1']) assert.equal(env.row(id).state, 'ok', id);
    assert.equal(env.row('writes').state, 'unknown');
    assert.equal(env.row('cookie').state, 'unknown', 'readability does not prove write capability');
    assert.ok(env.state.requests.every(req => req.method === 'GET' && req.anonymous === true));
    assert.equal(env.state.storageWrites + env.state.cookieWrites, 0);
    assert.equal(env.active(), null);
    assert.equal(env.timerCount(), 0);
    assert.doesNotMatch(JSON.stringify(env.report().rows), /current-secret|other-secret/);
});
test('array leaderboard responses are recognized without a join attempt', async () => {
    const env = environment({ league: [{ active: { cohort: { rankings: [{ user_id: 100 }] } } }] });
    await env.run();
    assert.equal(env.row('league').state, 'ok');
    assert.ok(env.state.requests.every(req => !req.url.includes('/stories/') && !req.url.includes('/sessions')));
});
test('missing rankings are unknown rather than incorrectly declared unjoined or banned', async () => {
    const env = environment({ league: {} });
    await env.run();
    assert.equal(env.row('league').state, 'unknown');
    assert.match(env.row('league').message, /不能直接断定/);
});
test('private profiles produce a manual recommendation and never a privacy PATCH', async () => {
    const env = environment({ private: true, league: {} });
    await env.run();
    assert.equal(env.row('privacy').state, 'action');
    assert.equal(env.row('league').action, 'settings');
    assert.ok(env.state.requests.every(req => req.method === 'GET'));
});
test('HTTP 403 is not mislabeled as a rate limit or a missing league', async () => {
    const env = environment({ leagueStatus: 403 });
    await env.run();
    assert.equal(env.row('league').state, 'unknown');
    assert.match(env.row('league').message, /HTTP 403/);
    assert.doesNotMatch(env.row('league').message, /限流|尚未加入/);
});
test('only HTTP 429 is labeled as rate limited', () => {
    const env = environment();
    assert.match(env.http(429).message, /限流/);
    assert.doesNotMatch(env.http(500).message, /限流/);
    assert.equal(env.http(401).state, 'action');
});
test('missing login skips dependent network checks and directs the user to reconnect', async () => {
    const env = environment({ noLogin: true });
    await env.run();
    assert.equal(env.row('login').state, 'action');
    assert.equal(env.row('league').state, 'unknown');
    assert.equal(env.state.requests.length, 0);
});
test('expired saved accounts are reported without sending their token', async () => {
    const env = environment({ saved: [{ id: '200', token: 'expired-secret', expired: true }] });
    await env.run();
    assert.equal(env.row('saved-0').state, 'action');
    assert.ok(env.state.requests.every(req => !req.headers.Authorization.includes('expired-secret')));
});
test('missing cookie support is reported without preventing read-only checks', async () => {
    const env = environment({ noCookieApi: true });
    await env.run();
    assert.equal(env.row('cookie').state, 'action');
    assert.equal(env.row('login').state, 'ok');
});
test('unsupported course does not pretend historical repair is ready', async () => {
    const env = environment({ course: 'chess' });
    await env.run();
    assert.equal(env.row('course').state, 'action');
    assert.equal(env.row('writes').state, 'unknown');
});
test('duplicate clicks share ownership and stopping aborts requests immediately', async () => {
    const env = environment({ manual: true });
    const pending = env.run();
    await flush();
    assert.equal(env.state.requests.length, 1);
    await env.run();
    assert.equal(env.state.requests.length, 1);
    env.stop(); await pending;
    assert.equal(env.state.aborts, 1);
    assert.equal(env.active(), null);
    assert.equal(env.timerCount(), 0);
    assert.match(env.report().summary, /已停止/);
});
test('a missing timeout callback still ends at the independent watchdog', async () => {
    const env = environment({ manual: true });
    const pending = env.run();
    await flush(); env.tick(20000); await pending;
    assert.equal(env.state.aborts, 1);
    assert.equal(env.row('login').state, 'unknown');
    assert.equal(env.active(), null);
    assert.equal(env.timerCount(), 0);
});
test('late results from a cancelled check cannot overwrite a later report', async () => {
    const env = environment({ manual: true });
    const first = env.run(); await flush();
    const old = env.state.requests[0];
    env.stop(); await first;
    const second = env.run(); await flush();
    const report = env.report();
    old.onload({ status: 200, responseText: '{"id":"100"}' });
    await flush();
    assert.equal(env.report(), report);
    assert.equal(env.row('login').state, 'checking');
    env.stop(); await second;
});
