# `scene.6` 与 DSH `0.4.0-rc.1` 隔离验证记录

> 时间：2026-12-27（Asia/Shanghai）。范围：Windows 本机、全新独立 `DSH_HOME`、`web` profile、本地 tgz 安装的 `dsh-mcp-scenes@0.1.0-scene.6`、真实 DSH `0.4.0-rc.1`。本轮只验证宿主加载、插件详情、能力库设置页与只读 HTTP 路由；**未修改正式 `desktop` profile，未推送、未发布、未改 npm dist-tag**。

## 背景与修复

- 在隔离环境先装入 `0.1.0-scene.5` 时，DSH `0.4.0-rc.1` 的插件详情页显示插件已启用，但设置中没有「能力库」入口。浏览器控制台记录 `client-modules: duplicate factory registration for "dsh-skill-mcp-manager"`；该版本的 `client/client.js` 仍以旧上游包名注册，而包清单和宿主加载 id 已是 `dsh-mcp-scenes`。
- `scene.6` 将 `client/client.js` 的 `window.__ModuleLoader__.load` 注册 id 与 Cordis `name` 统一为包名 `dsh-mcp-scenes`。既有注入 source kind、Web Storage 键与主题 CSS tag 为兼容旧会话保留，不在本次修改范围。

## 静态验证

- 在随附 Node `v24.22.3` 下执行 `node scripts/verify.mjs && node scripts/check-package.mjs`：输出 `VERIFY_OK 57/57 checks passed`、`PACKAGE_CHECK_OK 21 files whitelisted (package.json)`，退出码 0。
- 新增 `test/client-identity-smoke.mjs` 在修改前确认失败（注册 id 为 `dsh-skill-mcp-manager`，期望 `dsh-mcp-scenes`）；修改后通过。该回归同时断言工厂返回的 Cordis `name` 与包名一致、`inject` 为 `["slots"]` 且 `apply` 为函数。
- `package.json` 版本为 `0.1.0-scene.6`，`pnpm pack` 生成 `dsh-mcp-scenes-0.1.0-scene.6.tgz`（仅本地临时产物）。

## 隔离真机验证

- 使用全新的 `DSH_HOME`，通过实际 CLI `dsh plugin --profile web add <tgz>` 安装；隔离 profile 的包清单与 CLI 安装结果显示 `dsh-mcp-scenes@0.1.0-scene.6`。隔离实例启动日志只输出访问地址，无启动报错。
- 插件管理页显示 `dsh-mcp-scenes v0.1.0-scene.6`，包含组件 `mcp-scenes` 状态为「运行中」。
- 打开「设置」后出现「能力库」入口，并能打开「能力库 (Capability)」页；技能与 MCP 标签均正常渲染。这确认 `scene.5` 中缺失的客户端设置入口在 `scene.6` 已恢复。
- 只读接口 `/skill-mcp-manager/settings`、`/skill-mcp-manager/skills`、`/skill-mcp-manager/mcp` 均返回 HTTP 200 与预期 JSON；全新 profile 中无已注册 MCP 服务器、无自定义技能，因此返回空列表。
- 证据保存在隔离验证目录 `D:\ai\mcp-scenes-lab\rc1-scene6-validation-2026-12-27\`：`install.log`、`web.log`、`evidence-plugin-scene6.png`、`evidence-capability-scene6.png`。

## 未覆盖范围

- 未在正式 `desktop` profile 切换或升级；该隔离验证不等同于正式环境已完成切换。
- 未操作能力库的新增/删除/保存等写操作，未连接真实 MCP 服务器，未执行真实 LLM 对话或工具调用。
- 未推送提交/tag，未发布 npm，未修改远端分支或 dist-tag。
