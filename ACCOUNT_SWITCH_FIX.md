# zh.9 账号切换修复

## 截图与代码能确认的事实

截图目标账号显示“登录已失效，请重新登录后保存”，切换按钮禁用。该原文字串由后台 HTTP 401 分支写入 authError。旧实现同时将 authError 视为不可恢复的本地错误，且后台刷新排除这类条目，因此一次失败就会永久锁住已保存凭据。

截图外观仍为旧的绿色操作层，不是 zh.8 的蓝/青/橙样式；不能仅凭截图确认具体安装版本，也不能确认真实凭据是否已被服务器撤销。

## 修正

- 确定的本地错误（格式、subject 不匹配、exp 到期）仍阻止切换。
- 旧 authError 只作提示，不等同于永久失效；显示“验证并切换”。
- 本次验证成功、返回账号 ID 一致后才写 Cookie，并清除该凭据的旧错误；账号已删除或凭据已更新时，不复活/覆盖旧条目。
- 目标账号只发送自己的 Authorization Bearer，使用 anonymous: true 禁止混入浏览器当前账号 Cookie。Tampermonkey 官方说明该选项“不发送 Cookie”，见 [GM_xmlhttpRequest](https://www.tampermonkey.net/documentation.php#api:GM_xmlhttpRequest)。
- 请求合并键增加 anonymous 标记，避免匿名验证复用携带 Cookie 的在途读取。
- 新验证失败、返回数据错误或 ID 不符时，不触碰当前登录；Cookie 写入失败仍保留原恢复流程。

Cookie 混用是旧实现中的可确认风险；没有真实网络证据证明它就是截图这次 401 的原因。这里不将所有 401 解释为脚本误判。

## 验证与限制

30 项 Node.js 模拟测试全部通过。新增 5 项覆盖旧 401 重新验证、当前 Cookie 冲突隔离、后台错误恢复、匿名 GET 合并隔离和返回账号不一致。原有凭据过期阻止、真实 401 拒绝、Cookie 写入失败恢复测试保留。

独立 Chromium 四组浅/深色视口回归通过，额外验证缓存错误账号可点“验证并切换”，新的 HTTP 401 后当前账号名称不变且仍可重新验证。所有网络及 Cookie 数据都来自模拟环境，没有读取用户浏览器凭据，也没有切换用户真实账号。

如果服务器已撤销凭据，必须在网站正常登录目标账号后重新保存；脚本不能恢复或续期该凭据。不要把 Token、Cookie 或完整 localStorage 导出给他人。

[Tampermonkey 官方 Cookie 文档](https://www.tampermonkey.net/documentation.php#api:GM_cookie) 目前注明 HttpOnly 支持限于 BETA；因此不能承诺仅安装任意“新版油猴”就能处理所有登录 Cookie。遇到管理器能力错误时应检查具体版本与权限，不建议盲目重复切换。
