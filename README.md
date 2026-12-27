<p align="center">
  <img src="docs/hero.svg" alt="多邻国助手 · Duolingo DuoHacker 简体中文本地化版" width="100%">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/版本-2026.12.27--zh-C89B2E?style=for-the-badge&labelColor=0B1A14" alt="版本">
  <img src="https://img.shields.io/badge/测试-58%20passed-1E9E5A?style=for-the-badge&labelColor=0B1A14" alt="测试">
  <img src="https://img.shields.io/badge/词条-178%20%C3%97%203%20语言-C89B2E?style=for-the-badge&labelColor=0B1A14" alt="词条">
  <img src="https://img.shields.io/badge/许可-BY--NC--ND%204.0-6B7280?style=for-the-badge&labelColor=0B1A14" alt="许可">
</p>

<p align="center">
  <a href="#安装"><b>安装</b></a> ·
  <a href="#成就墙">成就墙</a> ·
  <a href="#界面">界面</a> ·
  <a href="#验证">验证</a> ·
  <a href="#边界与风险">边界</a> ·
  <a href="#版本演进">版本</a>
</p>

---

**多邻国助手**是多邻国网页端的浏览器用户脚本，基于上游 `DuoHacker 2026.07.31` 做的简体中文本地化加强版。单个 `.user.js` 文件，不打包、不联网装依赖，所有任务在你自己的浏览器里跑。

本地化之外，这个分支重做了操作层：四个固定入口、单任务占有与可停止、只读的一键检测、可核对的连胜补签、隔离凭据的账号切换——并且把「脚本到底能不能用」写成了 58 项可复跑的测试，而不是一句"应该能用"。

> 非官方项目，仅供本地学习与自用。脚本会改动客户端状态并频繁请求多邻国接口，可能触发限流或账号限制；这里的"安全模式"只是放慢节奏，不是账号保险。

## 成就墙

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/badges/gold.svg" alt="金牌" width="210"></td>
    <td align="center" width="33%"><img src="docs/badges/wings.svg" alt="小翅膀" width="210"></td>
    <td align="center" width="33%"><img src="docs/badges/legendary.svg" alt="金色传说" width="210"></td>
  </tr>
  <tr>
    <td align="center"><sub>能跑通、能停下、能回滚</sub></td>
    <td align="center"><sub>看得清、点得准、切得动</sub></td>
    <td align="center"><sub>敢说自己没验证过的部分</sub></td>
  </tr>
</table>

三档不是装饰，是这套脚本的验收顺序：**先保证主线不被 UI 掩盖（金牌），再把表现层打磨到不误触（小翅膀），最后把"未确认"如实标出来（金色传说）**。最后一条最贵——大多数同类脚本栽在这里。

| 档位 · 已解锁 | 证据 |
| :--- | :--- |
| 🥇 **金牌** · 四入口工作流、单任务占有、停止保留在途请求、补签清单先销毁再写、错误脱敏 | 5 项工作流测试 + 任务锁测试 |
| 🪽 **小翅膀** · Apple 风格表现层、浅/深色语义令牌、键盘可达、主要文字对比度 ≥ 4.5:1 | 四组视口浏览器回归 + 对比度检查 |
| ✨ **金色传说** · 只读一键检测（GET-only、20s 单请求 / 60s 整次超时）、账号切换匿名 Bearer 与 Cookie 回滚、提交后读回 XP 才敢说成功 | 13 项检测测试 + 16 项账号测试 |

## 界面

<table>
  <tr>
    <td align="center"><img src="docs/screens/panel-home.png" alt="任务首页" width="250"><br><sub>任务 · 一次只跑一个</sub></td>
    <td align="center"><img src="docs/screens/health-check.png" alt="一键检测结果" width="250"><br><sub>一键检测 · 问题优先、正常项折叠</sub></td>
    <td align="center"><img src="docs/screens/accounts.png" alt="账号管理器" width="250"><br><sub>账号 · 验证后才切换</sub></td>
  </tr>
</table>

<p align="center"><sub>截图为测试环境的模拟账号与模拟响应，不含任何真实凭据。</sub></p>

## 功能

| 入口 · 能力 | 关键约束 |
| :--- | :--- |
| **任务** — 一键检测、XP 刷取（按数量/按分钟/持续）、宝石、练习助手、商店、联赛、月度任务、隐私开关 | 一次一个任务；停止后等待在途请求返回 |
| **连胜** — 只读扫描历史 → 生成日期清单 → 你确认 → 逐日提交 → 读回该日 XP 核对 | 清单 5 分钟失效；写入前销毁清单；结果不明立即暂停 |
| **账号** — 保存本机登录凭据、列表、验证后切换 | 目标账号请求不带当前 Cookie；写入失败尝试恢复原账号 |
| **设置** — 延迟、安全模式、语言（简中/EN/VI）、许可、更新日志 | 语言键三语对齐由测试强制 |

## 安装

1. 装一个支持 `GM_cookie` 的用户脚本管理器（Tampermonkey / Violentmonkey）。**HttpOnly 登录 Cookie 的读取与写入依赖管理器能力**，官方文档目前标注该支持处于 BETA。
2. 安装 [`Duolingo-DuoHacker-2026.07.31-zh-CN.user.js`](./Duolingo-DuoHacker-2026.07.31-zh-CN.user.js)。若装过原版或其他多邻国脚本，先禁用，避免重复注入。
3. 打开多邻国，确认面板底部版本为 **`v2026.12.27-zh`**，首页点「一键检测」看一遍结果，再决定要不要动任何写入功能。

## 验证

```bash
node --check Duolingo-DuoHacker-2026.07.31-zh-CN.user.js     # 语法
node --test tests/*.test.cjs                                  # 58 项单元测试
node tests/browser-smoke.cjs                                  # 四组视口 UI 回归
```

最近一次结果：`58 pass / 0 fail`（约 115 ms），浏览器回归 `1440×1000 / 1399×826 / 390×844 / 390×844 深色` 全通过。浏览器测试用独立 Chromium、完全模拟的网络响应，账号是假的，请求不出本机。

测试分布：16 项账号与性能、9 项补签请求、5 项工作流、13 项一键检测、5 项三语词条对齐、7 项经验任务循环、3 项版本号格式。

## 边界与风险

这个仓库把"没验证过"的地方写清楚，而不是等你自己踩：

- **未在真实账号上执行**账号切换、刷取与历史补签。单元与 UI 模拟通过，不代表服务器会接受历史日期。
- **历史补签可能被拒绝**。HTTP 成功 ≠ 连胜已恢复；脚本会暂停让你核对日历，不自动重试结果不明的请求。
- **XP 为零不是断签证据**，冰冻日也可能没有 XP。
- **HttpOnly Cookie 切换**取决于管理器版本，脚本检测不到能力时会明说，而不是假装成功。
- 上游接口版本（`/2017-06-30/sessions`、`/2023-05-23/users`、`/2023-05-23/shop-items`）会漂移；漂了要改的是适配层，不是文案。

## 版本演进

> 自 `2026.12.27-zh` 起，每次更新使用**当天日期 + `-zh`**（如 `2026.12.27-zh`），由 `node tools/bump-version.mjs` 写入；不再追加 `zh.N` 序号。下表 `zh.1`–`zh.13` 为历史命名。

| 版本 | 主题 |
| :--- | :--- |
| `2026.12.27-zh` | 版本号改为日期制（当天日期 + `-zh`）；经验任务到点自动停、停止即中止在途请求（当前） |
| `zh.13` | 经验任务到点自动停：服务器连续 3 次未确认新增经验即停止并说明原因；停止立即中止在途请求 |
| `zh.12` | 放宽请求超时以适配高延迟网络：普通 30 秒、补签 30 秒、检测单请求 20 秒 / 整次 60 秒 |
| `zh.11` | 补齐英文/越南语词库缺失的语言项；新增三语词条对齐测试 |
| `zh.10` | 一键只读检测：登录、账号、Cookie、课程、隐私、联赛一次看完 |
| `zh.9` | 账号切换修复：旧 401 不再永久锁死，匿名验证隔离 Cookie |
| `zh.8` | Apple 风格表现层：中性表面、分段导航、蓝/青/橙功能色 |
| `zh.7` | 工作流外壳：四入口、任务占有、只读扫描与显式确认 |

完整变更记录见脚本内「更新日志」页与 [`WORKFLOW.md`](./WORKFLOW.md)、[`UI_DESIGN.md`](./UI_DESIGN.md)、[`UI_AUDIT.md`](./UI_AUDIT.md)、[`ONE_CLICK_CHECK.md`](./ONE_CLICK_CHECK.md)、[`ACCOUNT_SWITCH_FIX.md`](./ACCOUNT_SWITCH_FIX.md)。

## 许可与声明

- 上游 **DuoHacker 2026.07.31**，作者 DuoHacker，许可 **CC BY-NC-ND 4.0**；原始快照保留在 [`upstream/`](./upstream/) 便于比对。本仓库是个人本地化副本，**不重新授权**，不用于商业用途，也不声称代表上游。
- 已移除上游的 `@downloadURL` / `@updateURL`，避免被英文原版自动覆盖。
- 账号、Cookie、Token 只存在你自己的浏览器里；仓库中不包含任何真实凭据，测试数据全部是模拟值。
