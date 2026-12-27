#!/usr/bin/env node
/**
 * 通过 GitHub Git Data API 发布当前 HEAD。
 *
 * 为什么不是 git push：本机到 github.com:443 的 git 传输经常被重置
 * （curl 55 / connection reset），但 api.github.com 稳定可达。
 * 这个脚本用已登录的 gh CLI 把 HEAD 的完整文件树推上去，等价于一次
 * force push 到远端分支，历史保留父提交。
 *
 * 用法：
 *   node tools/publish.mjs                 # 发布到 origin 指向的仓库
 *   node tools/publish.mjs --repo a/b      # 显式指定仓库
 *   node tools/publish.mjs --branch main   # 指定分支，默认 main
 *   node tools/publish.mjs --dry-run       # 只打印将要做什么
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const args = process.argv.slice(2);
const getArg = (name, fallback) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const dryRun = args.includes('--dry-run');

function gh(pathname, payload, method = 'POST') {
    const argv = ['api', '--method', method, pathname];
    const options = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
    if (payload !== undefined) {
        argv.push('--input', '-');
        options.input = JSON.stringify(payload);
    }
    return JSON.parse(execFileSync('gh', argv, options) || '{}');
}

function git(command) {
    return execFileSync('git', command.split(' '), { encoding: 'utf8' });
}

const repo = getArg('repo', (() => {
    const url = git('remote get-url origin').trim();
    const match = url.match(/github\.com[:/]([^/]+)\/([^/.]+)(?:\.git)?$/);
    if (!match) throw new Error(`无法从 origin 解析仓库名：${url}`);
    return `${match[1]}/${match[2]}`;
})());
const branch = getArg('branch', 'main');

const files = git('ls-files').split('\n').filter(Boolean);
if (!files.length) throw new Error('仓库里没有已跟踪文件，先 git add');
const message = git('log -1 --pretty=%B').trim();

console.log(`仓库 ${repo} · 分支 ${branch} · ${files.length} 个文件`);

let parent = null;
try {
    parent = gh(`/repos/${repo}/git/ref/heads/${branch}`, undefined, 'GET').object.sha;
    console.log(`父提交 ${parent.slice(0, 8)}`);
} catch {
    console.log('远端分支为空，将创建根提交');
}

const tree = [];
for (const file of files) {
    if (dryRun) { console.log(`  + ${file}`); continue; }
    const content = fs.readFileSync(file).toString('base64');
    const blob = gh(`/repos/${repo}/git/blobs`, { content, encoding: 'base64' });
    tree.push({ path: file.split('\\').join('/'), mode: '100644', type: 'blob', sha: blob.sha });
}

if (dryRun) {
    console.log('dry-run：未写入任何内容');
    process.exit(0);
}

const treeSha = gh(`/repos/${repo}/git/trees`, { tree }).sha;
if (parent) {
    const parentTree = gh(`/repos/${repo}/git/commits/${parent}`, undefined, 'GET').tree.sha;
    if (parentTree === treeSha) {
        console.log('远端树与本地一致，无需发布');
        process.exit(0);
    }
}

const author = {
    name: git('config user.name').trim() || 'Kirra47',
    email: git('config user.email').trim() || 'Kirra47@users.noreply.github.com',
    date: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
};
const commit = gh(`/repos/${repo}/git/commits`, {
    message,
    tree: treeSha,
    parents: parent ? [parent] : [],
    author,
    committer: author
});
gh(`/repos/${repo}/git/refs/heads/${branch}`, { sha: commit.sha, force: true }, 'PATCH');
console.log(`已发布 ${commit.sha}`);
console.log(`https://github.com/${repo}/commit/${commit.sha}`);
