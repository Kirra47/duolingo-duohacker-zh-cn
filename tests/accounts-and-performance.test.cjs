const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'Duolingo-DuoHacker-2026.07.31-zh-CN.user.js'), 'utf8');
function section(start, end) {
    const a = source.indexOf(start);
    const b = source.indexOf(end, a);
    assert.ok(a >= 0 && b > a, start);
    return source.slice(a, b);
}
function token(id, exp = Math.floor(Date.now() / 1000) + 3600) {
    return 'test.' + Buffer.from(JSON.stringify({ sub: id, exp, iat: exp - 3600 })).toString('base64url') + '.test';
}
function storage() {
    const map = new Map();
    return { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) };
}
function environment(options = {}) {
    const oldToken = token('old');
    const state = { cookies: [{ name: 'jwt_token', value: oldToken, domain: '.duolingo.com', path: '/', secure: true, httpOnly: true }], requests: [], notes: [], reloads: 0, renders: 0, lists: 0 };
    const panel = { inert: false };
    const document = {
        get cookie() { return state.cookies.filter(c => !c.httpOnly).map(c => c.name + '=' + c.value).join('; '); },
        getElementById: () => panel
    };
    const context = vm.createContext({
        console, setTimeout, clearTimeout, Date, Map, Set, Promise,
        atob: value => Buffer.from(value, 'base64').toString('binary'),
        document, localStorage: storage(), sessionStorage: storage(), unsafeWindow: {},
        location: { hostname: 'www.duolingo.com', pathname: '/learn' },
        window: { location: { reload() { state.reloads++; } } },
        _running: false, _task: null, _v1Running: false, _lessonSolving: false, _isInLesson: false, _auxTask: null, _healthOp: null,
        _invalidateStreakPlan: () => {},
        _streakScanning: false, _streakRepairOperation: null,
        _jwt: oldToken, _sub: 'old', _user: { id: 'old', username: 'Old' }, _hdrs: {}, _curPage: 5,
        _buildHdrs: jwt => ({ Authorization: 'Bearer ' + jwt }),
        _bestAvatarUrl: () => 'https://example.invalid/avatar',
        _notif: (...args) => state.notes.push(args), _t: key => key,
        _setConn: (...args) => { state.connection = args; },
        _renderUser: () => { state.renders++; },
        GM_cookie: {
            list(_details, callback) { state.lists++; queueMicrotask(() => callback(state.cookies.map(c => ({ ...c })), null)); },
            delete(details, callback) {
                const url = new URL(details.url);
                state.cookies = state.cookies.filter(c => !(c.name === details.name && c.domain.replace(/^\./, '') === url.hostname && c.path === url.pathname));
                queueMicrotask(() => callback(null));
            },
            set(details, callback) {
                if (options.failNewWrite && details.value !== oldToken) { queueMicrotask(() => callback('blocked')); return; }
                const cookie = { ...details, domain: details.domain || new URL(details.url).hostname, hostOnly: !details.domain };
                delete cookie.url;
                state.cookies = state.cookies.filter(c => !(c.name === cookie.name && c.domain === cookie.domain && c.path === cookie.path));
                state.cookies.push(cookie);
                queueMicrotask(() => callback(null));
            }
        },
        GM_xmlhttpRequest(details) {
            state.requests.push(details);
            if (options.manualNetwork) return;
            const jwt = details.headers?.Authorization?.replace('Bearer ', '');
            const sub = jwt ? JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url')).sub : 'old';
            const status = options.cookieConflict && !details.anonymous ? 401 : options.httpStatus || 200;
            queueMicrotask(() => details.onload({ status, responseText: JSON.stringify({ id: options.wrongProfileId || sub, username: sub }) }));
        }
    });
    const code = [
        section('        function _decodeJwt(', '        function _buildHdrs('),
        section('        // 请求超时（毫秒）', '        function _setBtnState('),
        section('        let _connectPromise =', '        function _renderUser('),
        section('        const _ACCOUNT_SWITCH_KEY =', '        function _goalHdrsLocal('),
        '_renderAccounts = function() {};',
        'globalThis.api = { _decodeJwt, _gm, _connect, _accGetAll, _accSaveCurrent, _savedAccountProblem, _accLogin, _readAccountToken, _writeAccountToken, _pendingAccountSwitch, _accRefreshAll };'
    ].join('\n');
    vm.runInContext(code, context);
    return { ...context.api, context, state, panel, oldToken };
}

test('switch replaces duplicate host/domain cookies and verifies the intended account after reload', async () => {
    const env = environment();
    env.state.cookies.push({ name: 'jwt_token', value: env.oldToken, domain: 'www.duolingo.com', hostOnly: true, path: '/', httpOnly: false });
    const target = token('next');
    env.context.localStorage.setItem('dh2_accounts', JSON.stringify([{ id: 'next', token: target }]));
    await env._accLogin('next');
    assert.equal(env.state.reloads, 1);
    assert.equal(env.state.cookies.length, 1);
    assert.equal(env.state.cookies[0].value, target);
    assert.equal(env._pendingAccountSwitch().id, 'next');
    assert.equal(await env._readAccountToken(), target);
    assert.equal(env.panel.inert, true);
});

test('a failed cookie write restores the previous login and does not reload', async () => {
    const env = environment({ failNewWrite: true });
    env.context.localStorage.setItem('dh2_accounts', JSON.stringify([{ id: 'next', token: token('next') }]));
    await env._accLogin('next');
    assert.equal(env.state.reloads, 0);
    assert.equal(env.state.cookies.length, 1);
    assert.equal(env.state.cookies[0].value, env.oldToken);
    assert.equal(env.panel.inert, false);
    assert.match(env.state.notes.at(-1)[1], /切换失败/);
});

test('expired or mismatched credentials stop before any account request or cookie write', async () => {
    const env = environment();
    const expired = token('next', 1);
    assert.match(env._savedAccountProblem({ id: 'next', token: expired }), /过期/);
    assert.match(env._savedAccountProblem({ id: 'wrong', token: token('next') }), /无效/);
    env.context.localStorage.setItem('dh2_accounts', JSON.stringify([{ id: 'next', token: expired }]));
    await env._accLogin('next');
    assert.equal(env.state.requests.length, 0);
    assert.equal(env.state.cookies[0].value, env.oldToken);
    assert.equal(env.state.reloads, 0);
});

test('saving an already saved account refreshes the token instead of keeping the expired one', () => {
    const env = environment();
    env.context.localStorage.setItem('dh2_accounts', JSON.stringify([{ id: 'old', token: token('old', 1), authError: 'expired' }]));
    env._accSaveCurrent();
    const saved = env._accGetAll();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].token, env.oldToken);
    assert.equal(env._savedAccountProblem(saved[0]), '');
});

test('HTTP authentication failure leaves the existing login unchanged', async () => {
    const env = environment({ httpStatus: 401 });
    env.context.localStorage.setItem('dh2_accounts', JSON.stringify([{ id: 'next', token: token('next') }]));
    await env._accLogin('next');
    assert.equal(env.state.cookies[0].value, env.oldToken);
    assert.equal(env.state.reloads, 0);
    assert.equal(env.panel.inert, false);
});

test('a manager without cookie support reports the limitation without changing login', async () => {
    const env = environment();
    delete env.context.GM_cookie;
    env.context.localStorage.setItem('dh2_accounts', JSON.stringify([{ id: 'next', token: token('next') }]));
    await env._accLogin('next');
    assert.equal(env.state.reloads, 0);
    assert.equal(env.state.cookies[0].value, env.oldToken);
    assert.equal(env.panel.inert, false);
    assert.match(env.state.notes.at(-1)[2], /Tampermonkey/);
});

test('account cookies use the active Duolingo domain instead of always writing .com', async () => {
    const env = environment();
    env.context.location.hostname = 'www.duolingo.cn';
    env.state.cookies[0].domain = '.duolingo.cn';
    const target = token('next');
    await env._writeAccountToken(target);
    assert.equal(env.state.cookies[0].domain, '.duolingo.cn');
    assert.equal(env.state.cookies[0].value, target);
});

test('post-reload account mismatch is reported instead of a false successful switch', async () => {
    const env = environment();
    env.context.sessionStorage.setItem('dh2_pending_account', JSON.stringify({ id: 'next', time: Date.now() }));
    await env._connect();
    assert.equal(env.state.requests.length, 0);
    assert.equal(env.state.connection[0], 'error');
    assert.match(env.state.notes.at(-1)[1], /未生效/);
});

test('GET requests share an in-flight response but different credentials and writes never merge', async () => {
    const env = environment({ manualNetwork: true });
    const a = env._gm('GET', 'https://www.duolingo.com/example', null, { Authorization: 'a' });
    const b = env._gm('GET', 'https://www.duolingo.com/example', null, { Authorization: 'a' });
    const c = env._gm('GET', 'https://www.duolingo.com/example', null, { Authorization: 'b' });
    const d = env._gm('PUT', 'https://www.duolingo.com/example', {});
    const e = env._gm('PUT', 'https://www.duolingo.com/example', {});
    assert.equal(a, b);
    assert.notEqual(a, c);
    assert.equal(env.state.requests.length, 4);
    for (const r of env.state.requests) r.onload({ status: 200 });
    await Promise.all([a, b, c, d, e]);
    const again = env._gm('GET', 'https://www.duolingo.com/example', null, { Authorization: 'a' });
    assert.equal(env.state.requests.length, 5);
    env.state.requests.at(-1).onload({ status: 200 });
    await again;
});

test('multiple reconnects share one request and startup does not preload unrelated pages', async () => {
    const env = environment();
    const first = env._connect();
    const second = env._connect();
    assert.equal(first, second);
    await first;
    assert.equal(env.state.requests.length, 1);
    assert.equal(env.state.connection[0], 'connected');
    assert.equal(env.state.renders, 1);
});

test('account refresh is bounded to three requests and cannot restore an entry removed while loading', async () => {
    const env = environment({ manualNetwork: true });
    env.context.localStorage.setItem('dh2_accounts', JSON.stringify(Array.from({ length: 5 }, (_, i) => ({ id: String(i), token: token(String(i)) }))));
    const pending = env._accRefreshAll();
    assert.equal(env.state.requests.length, 3);
    env.context.localStorage.setItem('dh2_accounts', JSON.stringify(env._accGetAll().filter(a => a.id !== '0')));
    const reply = r => {
        const id = r.url.match(/users\/(\d+)/)[1];
        r.onload({ status: 200, responseText: JSON.stringify({ id, username: 'user ' + id }) });
    };
    env.state.requests.slice(0, 3).forEach(reply);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(env.state.requests.length, 5);
    env.state.requests.slice(3).forEach(reply);
    await pending;
    assert.equal(env._accGetAll().length, 4);
    assert.equal(env._accGetAll().some(a => a.id === '0'), false);
    await env._accRefreshAll();
    assert.equal(env.state.requests.length, 5);
});

test('a cached 401 is not a permanent ban: a new valid check permits switching', async () => {
    const env = environment();
    const acc = { id: 'next', token: token('next'), authError: '登录已失效，请重新登录后保存' };
    env.context.localStorage.setItem('dh2_accounts', JSON.stringify([acc]));
    assert.equal(env._savedAccountProblem(acc), '');
    await env._accLogin('next');
    assert.equal(env.state.requests.length, 1);
    assert.equal(env.state.reloads, 1);
    assert.equal(env._accGetAll()[0].authError, '');
});

test('target-account validation isolates current browser cookies', async () => {
    const env = environment({ cookieConflict: true });
    env.context.localStorage.setItem('dh2_accounts', JSON.stringify([{ id: 'next', token: token('next') }]));
    await env._accLogin('next');
    assert.equal(env.state.requests[0].anonymous, true);
    assert.equal(env.state.requests[0].headers.Authorization, 'Bearer ' + token('next'));
    assert.equal(Object.keys(env.state.requests[0].headers).some(key => key.toLowerCase() === 'cookie'), false);
    assert.equal(env.state.reloads, 1);
});

test('cached failures are rechecked during background refresh and successful checks clear them', async () => {
    const env = environment();
    env.context.localStorage.setItem('dh2_accounts', JSON.stringify([{ id: 'next', token: token('next'), authError: 'old 401' }]));
    await env._accRefreshAll();
    assert.equal(env.state.requests.length, 1);
    assert.equal(env.state.requests[0].anonymous, true);
    assert.equal(env._accGetAll()[0].authError, '');
});

test('anonymous credential checks never merge with cookie-bearing reads', async () => {
    const env = environment({ manualNetwork: true });
    const headers = { Authorization: 'same' };
    const a = env._gm('GET', 'https://www.duolingo.com/example', null, headers);
    const b = env._gm('GET', 'https://www.duolingo.com/example', null, headers, { anonymous: true });
    assert.notEqual(a, b);
    assert.equal(env.state.requests.length, 2);
    assert.equal(env.state.requests[0].anonymous, false);
    assert.equal(env.state.requests[1].anonymous, true);
    for (const req of env.state.requests) req.onload({ status: 200 });
    await Promise.all([a, b]);
});

test('a fresh check returning a different profile must not modify login', async () => {
    const env = environment({ wrongProfileId: 'wrong' });
    env.context.localStorage.setItem('dh2_accounts', JSON.stringify([{ id: 'next', token: token('next') }]));
    await env._accLogin('next');
    assert.equal(env.state.reloads, 0);
    assert.equal(env.state.cookies[0].value, env.oldToken);
    assert.match(env.state.notes.at(-1)[2], /不一致/);
});
