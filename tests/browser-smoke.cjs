// Isolated UI smoke test: every URL is mocked; no real Duolingo account is used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.DH_PLAYWRIGHT || 'playwright');
const root = path.join(__dirname, '..');
const script = fs.readFileSync(path.join(root, 'Duolingo-DuoHacker-2026.07.31-zh-CN.user.js'), 'utf8');

async function checkContrast(page) {
    const results = await page.evaluate(() => {
        const channels = color => color.match(/[\d.]+/g).slice(0, 3).map(Number);
        const luminance = rgb => rgb.map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
            .reduce((total, v, i) => total + v * [.2126, .7152, .0722][i], 0);
        const body = getComputedStyle(document.querySelector('#DH_Main'));
        return ['#DH_UName', '#DH_UXP', '#DH_UGems', '#DHR_JobText', '#DH_Gem_Btn .DH_Btn_Label', '.DHR_TaskNote'].map(selector => {
            const node = document.querySelector(selector);
            const color = getComputedStyle(node).color;
            const bgNode = node.closest('button') || document.querySelector('#DH_Main');
            const background = getComputedStyle(bgNode).backgroundColor;
            const a = luminance(channels(color)), b = luminance(channels(background));
            return { selector, ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05), color, background };
        });
    });
    for (const row of results) assert.ok(row.ratio >= 4.5, JSON.stringify(row));
}

(async () => {
    const browser = await chromium.launch({ headless: true, ...(process.env.DH_BROWSER ? { executablePath: process.env.DH_BROWSER } : {}) });
    try {
        for (const [width, height, colorScheme] of [[1440, 1000, 'light'], [1399, 826, 'light'], [390, 844, 'light'], [390, 844, 'dark']]) {
            const suffix = width + (colorScheme === 'dark' ? '-dark' : '');
            const context = await browser.newContext({ viewport: { width, height }, colorScheme });
            await context.route('**/*', route => {
                if (route.request().isNavigationRequest()) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><head><meta charset="utf-8"></head><body><h1>本地模拟页面</h1></body></html>' });
                if (route.request().resourceType() === 'image') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="32" fill="#d9ebdc"/><text x="32" y="42" font-size="32" text-anchor="middle" fill="#206436">A</text></svg>' });
                return route.abort();
            });
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.goto('https://www.duolingo.com/learn');
            await page.evaluate(() => {
                const jwt = id => 'test.' + btoa(JSON.stringify({ sub: id, exp: Math.floor(Date.now() / 1000) + 3600 })).replace(/=+$/, '') + '.test';
                window.unsafeWindow = window;
                window.GM_addStyle = css => { const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style); };
                window.mockRequests = [];
                window.GM_cookie = { list: (_opts, cb) => cb([{ name: 'jwt_token', value: jwt('100'), domain: '.duolingo.com', path: '/' }], null) };
                window.GM_xmlhttpRequest = opts => {
                    window.mockRequests.push(opts.url);
                    (window.mockMethods ||= []).push(opts.method);
                    (window.mockOptions ||= []).push({ method: opts.method, anonymous: opts.anonymous });
                    if (window.healthHang && opts.anonymous && opts.url.includes('/users/100?')) {
                        return { abort() { window.healthAborted = true; opts.onabort?.(); } };
                    }
                    if (window.healthAccountDenied && opts.anonymous && opts.url.includes('/users/200?')) {
                        queueMicrotask(() => opts.onload({ status: 401, responseText: '{}' }));
                        return { abort() {} };
                    }
                    if (opts.url.includes('/privacy-settings')) {
                        queueMicrotask(() => opts.onload({ status: 200, responseText: JSON.stringify({ privacySettings: [{ id: 'disable_social', enabled: false }] }) }));
                        return { abort() {} };
                    }
                    if (opts.url.includes('/leaderboards/')) {
                        queueMicrotask(() => opts.onload({ status: 200, responseText: JSON.stringify([{ active: { cohort: { rankings: [{ user_id: '100', score: 100 }] } } }]) }));
                        return { abort() {} };
                    }
                    if (window.accountCheckDenied && opts.anonymous && opts.url.includes('/users/200?')) {
                        window.lastAccountCheckAnonymous = opts.anonymous;
                        queueMicrotask(() => opts.onload({ status: 401, responseText: '{}' }));
                        return { abort() {} };
                    }
                    if (window.streakScenario && opts.url.includes('/xp_summaries')) {
                        const date = offset => { const d = new Date(); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
                        queueMicrotask(() => opts.onload({ status: 200, responseText: JSON.stringify({ summaries: [
                            { date: date(-5), gainedXp: 20 }, { date: date(-3), gainedXp: 20 }
                        ] }) }));
                        return { abort() {} };
                    }
                    if (window.streakScenario && opts.url.endsWith('/sessions')) {
                        if (window.streakScenario === 'deny') queueMicrotask(() => opts.onload({ status: 403, responseText: JSON.stringify({ message: '<img src=x onerror="window.streakXss=true"> Access denied' }) }));
                        return { abort() { window.repairAborted = true; opts.onabort?.(); } };
                    }
                    const id = opts.url.match(/users\/(\d+)/)?.[1] || '100';
                    const data = opts.url.includes('shop-items') ? { shopItems: [] } : {
                        id, username: id === '100' ? '测试账号 A' : '测试账号 B', totalXp: 100, gems: 20, streak: 4,
                        fromLanguage: 'zh', learningLanguage: 'en', timezone: 'Asia/Shanghai'
                    };
                    queueMicrotask(() => opts.onload?.({ status: 200, responseText: JSON.stringify(data) }));
                    return { abort() {} };
                };
                localStorage.setItem('dh2_accounts', JSON.stringify([
                    { id: '100', username: '测试账号 A', token: jwt('100') },
                    { id: '200', username: '测试账号 B', token: jwt('200') }
                ]));
            });
            await page.addScriptTag({ content: script });
            await page.waitForFunction(() => document.getElementById('DH_Conn_Txt')?.textContent === '已连接');
            assert.equal(await page.locator('#DH_XP_Btn').isEnabled(), false, 'empty target is not runnable after connection');
            assert.deepEqual(errors, []);
            assert.equal(await page.evaluate(() => window.mockRequests.some(url => /shop-items|goals-api|greasyfork|LICENSE|leaderboards/.test(url))), false);
            const checkStart = await page.evaluate(() => ({ index: window.mockOptions.length, saved: localStorage.getItem('dh2_accounts') }));
            await page.evaluate(() => { window.healthAccountDenied = true; });
            await page.locator('#DHR_Check_Btn').click();
            await page.waitForFunction(() => document.getElementById('DHR_CheckSummary')?.textContent.startsWith('检测完成'));
            assert.match(await page.locator('#DHR_CheckResults').textContent(), /HTTP 401/);
            assert.match(await page.locator('#DHR_CheckResults').textContent(), /未实测写入/);
            assert.match(await page.locator('#DHR_CheckResults').textContent(), /已读取到你的联赛排名/);
            assert.equal(await page.locator('.DHR_CheckPassed').evaluate(node => node.open), false, 'successful checks are collapsed');
            assert.equal(await page.locator('#DHR_CheckResults button').filter({ hasText: '打开账号处理' }).count(), 1, 'same next-step action is not repeated');
            await page.locator('.DHR_CheckPassed summary').focus();
            await page.keyboard.press('Enter');
            assert.equal(await page.locator('.DHR_CheckPassed').evaluate(node => node.open), true);
            await page.keyboard.press('Enter');
            assert.equal(await page.evaluate(index => window.mockOptions.slice(index).every(req => req.method === 'GET' && req.anonymous), checkStart.index), true, 'one-click check is read-only and anonymous');
            assert.equal(await page.evaluate(() => localStorage.getItem('dh2_accounts')), checkStart.saved, 'check never rewrites saved credentials');
            await page.locator('#DH_Main').screenshot({ path: path.join(__dirname, `health-result-${suffix}.png`) });
            await page.locator('#DHR_CheckAgain').scrollIntoViewIfNeeded();
            await page.locator('#DH_Main').screenshot({ path: path.join(__dirname, `health-actions-${suffix}.png`) });
            await page.evaluate(() => { window.healthAccountDenied = false; window.healthHang = true; });
            await page.locator('#DHR_CheckAgain').click();
            await page.waitForFunction(() => document.getElementById('DHR_Job')?.dataset.busy === 'true');
            await page.locator('#DHR_Stop').click();
            await page.waitForFunction(() => document.getElementById('DHR_CheckSummary')?.textContent.startsWith('检测已停止'));
            assert.equal(await page.evaluate(() => window.healthAborted), true);
            await page.evaluate(() => { window.healthHang = false; });
            await page.locator('#DHR_Nav button[data-page="1"]').click();
            assert.equal(await page.locator('#DH_Main').evaluate(node => getComputedStyle(node).backdropFilter), 'none', 'no expensive glass filter');
            assert.equal(await page.locator('#DH_Conn_Btn').evaluate(node => getComputedStyle(node).outlineStyle), 'none', 'connection is not a framed banner');
            await page.locator('#DHR_Nav button[data-page="5"]').focus();
            await page.keyboard.press('Enter');
            await page.locator('#DH_Page_5.active').waitFor();
            await page.locator('#DHR_Nav button[data-page="1"]').click();
            await checkContrast(page);
            await page.locator('#DH_Main').screenshot({ path: path.join(__dirname, `apple-home-${suffix}.png`) });
            await page.locator('#DH_AccSettings_Btn').click();
            await page.locator('#DH_Page_5.active').waitFor();
            assert.equal(await page.locator('.DH_Acc_Card').count(), 2);
            assert.equal(await page.locator('.DH_Acc_Btn.login').textContent(), '切换');
            const bounds = await page.locator('#DH_Main_Box').boundingBox();
            assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1, JSON.stringify(bounds));
            await page.locator('#DH_Main').screenshot({ path: path.join(__dirname, `apple-accounts-${suffix}.png`) });
            await page.locator('#DHR_Nav button[data-page="4"]').click();
            await page.locator('#DH_Page_4.active').waitFor();
            await page.locator('#DH_Main').screenshot({ path: path.join(__dirname, `apple-settings-${suffix}.png`) });
            await page.locator('#DHR_Nav button[data-page="1"]').click();
            await page.locator('#DH_Page_1.active').waitFor();
            await page.locator('#DH_Hide_Btn').click();
            await page.waitForFunction(() => document.getElementById('DHR_Body').hidden);
            await page.locator('#DH_Hide_Btn').click();
            await page.waitForFunction(() => !document.getElementById('DHR_Body').hidden);
            await page.locator('#DHR_Nav button[data-page="STREAK"]').click();
            await page.evaluate(() => { window.streakScenario = 'deny'; });
            await page.locator('#DH_StreakRepair_Btn').click();
            await page.locator('#DHR_Submit').waitFor();
            await page.locator('#DHR_Confirm').check();
            assert.equal(await page.locator('#DHR_Submit').evaluate(node => getComputedStyle(node).color), 'rgb(255, 255, 255)');
            await page.evaluate(() => { window.realDateNow = Date.now; Date.now = () => window.realDateNow() + 300001; });
            await page.locator('#DHR_Submit').click();
            await page.evaluate(() => { Date.now = window.realDateNow; });
            assert.equal(await page.locator('#DHR_Submit').count(), 0, 'expired plan cannot write');
            assert.equal(await page.evaluate(() => window.mockMethods.includes('POST')), false);
            await page.locator('#DH_StreakRepair_Btn').click();
            await page.locator('#DHR_Submit').waitFor();
            assert.equal(await page.evaluate(() => window.mockMethods.includes('POST')), false, 'scan must never write');
            assert.equal(await page.locator('#DHR_Submit').isEnabled(), false);
            await page.locator('input[name="DHR_Date"]').uncheck();
            await page.locator('#DHR_Confirm').check();
            assert.equal(await page.locator('#DHR_Submit').isEnabled(), false, 'no dates selected');
            await page.locator('input[name="DHR_Date"]').check();
            await page.locator('#DHR_Confirm').uncheck();
            await page.locator('#DHR_Range').selectOption('30');
            assert.equal(await page.locator('#DHR_Submit').count(), 0, 'range changes invalidate plan');
            await page.locator('#DH_StreakRepair_Btn').click();
            await page.locator('#DHR_Submit').waitFor();
            await page.locator('#DH_Main').screenshot({ path: path.join(__dirname, `apple-streak-${suffix}.png`) });
            await page.locator('#DHR_Confirm').check();
            await page.locator('#DHR_Submit').click();
            await page.waitForFunction(() => document.getElementById('DH_StreakRepair_Status')?.textContent.includes('HTTP 403'));
            assert.equal(await page.locator('#DH_StreakRepair_Diagnostic').getAttribute('open'), '');
            assert.match(await page.locator('#DH_StreakRepair_Diagnostic pre').textContent(), /阶段：创建练习/);
            assert.equal(await page.evaluate(() => !!window.streakXss), false);
            const failureBounds = await page.locator('#DH_Main_Box').boundingBox();
            assert.ok(failureBounds.y >= 0 && failureBounds.y + failureBounds.height <= height, JSON.stringify(failureBounds));
            await page.locator('#DH_Main').screenshot({ path: path.join(__dirname, `apple-failure-${suffix}.png`) });
            await page.evaluate(() => { window.streakScenario = 'hang'; });
            await page.locator('#DH_StreakRepair_Btn').click();
            await page.locator('#DHR_Confirm').check();
            await page.locator('#DHR_Submit').click();
            await page.waitForFunction(() => document.getElementById('DH_StreakRepair_Lbl')?.textContent === '停止');
            await page.waitForFunction(() => document.getElementById('DH_Main_Box').inert);
            const writes = await page.evaluate(() => window.mockMethods.filter(method => method !== 'GET').length);
            await page.locator('#DHR_Nav button[data-page="1"]').click();
            await page.locator('#DH_Gem_Btn').evaluate(button => button.click());
            assert.equal(await page.evaluate(() => window.mockMethods.filter(method => method !== 'GET').length), writes, 'cannot start another write task');
            await page.locator('#DH_Main').screenshot({ path: path.join(__dirname, `apple-running-${suffix}.png`) });
            await page.locator('#DHR_Nav button[data-page="STREAK"]').click();
            await page.locator('#DHR_Stop').click();
            await page.waitForFunction(() => document.getElementById('DH_StreakRepair_Status')?.textContent.startsWith('已停止'));
            assert.equal(await page.evaluate(() => window.repairAborted), true);
            assert.equal(await page.locator('#DH_StreakRepair_Btn').isEnabled(), true);
            await page.locator('#DHR_Nav button[data-page="1"]').click();
            await page.locator('#DHR_XPMode').selectOption('time');
            assert.equal(await page.locator('#DH_XP_Input').getAttribute('min'), '1');
            await page.locator('#DHR_XPMode').selectOption('infinity');
            assert.equal(await page.locator('#DH_XP_Input').isVisible(), false);
            await page.locator('#DHR_XPMode').selectOption('hash');
            const colors = await page.evaluate(() => ({
                xp: getComputedStyle(document.querySelector('[data-kind="xp"] .DH_Input_Btn')).backgroundColor,
                gem: getComputedStyle(document.querySelector('[data-kind="gem"] .DH_Input_Btn')).backgroundColor
            }));
            assert.notEqual(colors.xp, colors.gem, 'task category colors are distinct');
            await page.evaluate(() => {
                const all = JSON.parse(localStorage.getItem('dh2_accounts'));
                const target = all.find(account => account.id === '200');
                target.authError = '登录已失效，请重新登录后保存';
                localStorage.setItem('dh2_accounts', JSON.stringify(all));
                window.accountCheckDenied = true;
            });
            await page.locator('#DHR_Nav button[data-page="5"]').click();
            const retry = page.locator('.DH_Acc_Btn.login');
            assert.equal(await retry.textContent(), '验证并切换');
            assert.equal(await retry.isEnabled(), true, 'cached HTTP error does not disable revalidation');
            await retry.click();
            await page.waitForFunction(() => [...document.querySelectorAll('.DH_Notif_Box')].some(node => node.textContent.includes('HTTP 401')));
            assert.equal(await page.evaluate(() => window.lastAccountCheckAnonymous), true);
            assert.equal(await page.locator('#DH_UName').textContent(), '测试账号 A', 'denied target leaves current login unchanged');
            assert.equal(await retry.isEnabled(), true);
            if (width === 390 && colorScheme === 'light') {
                await page.emulateMedia({ reducedMotion: 'reduce' });
                assert.equal(await page.locator('#DHR_Nav button').first().evaluate(node => getComputedStyle(node).transitionDuration), '0s');
                await page.evaluate(() => { document.querySelector('#DH_Main').style.fontSize = '20px'; });
                const scaled = await page.locator('#DH_Main_Box').evaluate(node => ({ width: node.clientWidth, scrollWidth: node.scrollWidth }));
                assert.ok(scaled.scrollWidth <= scaled.width + 1, JSON.stringify(scaled));
            }
            assert.deepEqual(errors, []);
            console.log(`PASS ${suffix}: one-click read-only diagnostics, collapsed passes, next steps, cancellation, account revalidation, navigation and repair regression`);
            await context.close();
        }
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
