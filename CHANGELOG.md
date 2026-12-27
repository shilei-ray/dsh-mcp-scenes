# Changelog

> 公开 fork `dsh-mcp-scenes` 的变更记在最上方，按预发布版本记录。下方保留基线 `dsh-skill-mcp-manager@1.3.0` 及更早的上游发布历史，便于追溯。

## 0.1.0-scene.6 — 2026-12-27（本地候选，未发布/未推送）

### Fixed

- **DSH `0.4.0-rc.1` 客户端模块身份一致**：`client/client.js` 的模块注册 id 与 Cordis 插件 `name` 统一为包名 `dsh-mcp-scenes`，修复仍用旧上游包名 `dsh-skill-mcp-manager` 注册导致 DSH 0.4 客户端模块重复注册、设置页「能力库」入口不出现的问题。既有注入 source kind、Web Storage 键与主题 CSS tag 保留兼容。

### Tests

- 新增 `test/client-identity-smoke.mjs`：静态捕获 `window.__ModuleLoader__.load` 注册，断言注册 id、Cordis `name` 与 `package.json` 包名一致，并检查 `inject` 与 `apply`；修改前回归可复现失败，修改后通过。
- `scripts/verify.mjs` 增加 `compat` 套件，`package.json` 增加 `test:compat`，默认 `pnpm test` 纳入客户端身份回归。
- 本地验证（Windows，Node `v24.22.3`）：`node scripts/verify.mjs && node scripts/check-package.mjs` 输出 `VERIFY_OK 57/57 checks passed`、`PACKAGE_CHECK_OK 21 files whitelisted (package.json)`。
- 在全新独立 `DSH_HOME` 的 `web` profile 中安装本地 tgz 并使用真实 DSH `0.4.0-rc.1` 验证：插件详情显示 `dsh-mcp-scenes v0.1.0-scene.6` 且组件「运行中」，设置页「能力库」入口与面板恢复，只读 HTTP 路由均返回 200。记录见 [`scene.6` 与 DSH 0.4.0-rc.1 隔离验证](docs/专题/scene.6-dsh-0.4-rc.1-isolated-validation-2026-12-27.md)。未修改正式 profile，未发布。

## 0.1.0-scene.5 — 2026-12-19（未发布候选）

### Security

- **损坏的策略文件 fail-closed**：`scenes.json` 存在但无法读取、JSON 损坏或结构无效时，不再警告后回退到内置 `browse/debug/advanced`，而是进入唯一的 `locked`（安全锁定）场景。该场景不开放任何 MCP 工具、不请求审批，并拒绝模型发起的 `mcp_register`；安全锁定仅影响当前进程，不覆盖用户策略文件，修正文件并重启 DSH 后恢复。只有文件缺失（`ENOENT`）继续使用内置默认策略。
- **策略类型校验不再静默吞掉 `allow` / `confirm`**：`normalizeSceneSetup` 拒绝数组形式的顶层、`scenes` 或场景项，也拒绝非对象的场景值；`allow` / `confirm` 省略时仍为 `[]`，出现时必须是仅含非空字符串的数组（`trim()` 判空、重复项去重），否则整份策略被判无效并进入 `locked`。此前 `confirm` 误写成字符串或 `null` 会被静默吞成 `[]`，而 `allow` 仍生效，可能在无提示下移除高风险工具的逐次确认门。
- **审批竞态的二次场景检查**：`approveSceneRisk` 在异步审批返回 `allowed-once` 后、真正调用 MCP 工具前，重新按当前会话场景检查 `toolAllowedInScene`。等待审批期间用户用 `/mcp-scene` 降级到不允许该工具的场景（例如 `advanced → browse`）时，本次已点「允许一次」的调用被取消，不发送给服务器，也不再次弹审批；若切到仍允许该工具的场景，已获得的单次批准继续有效。
- **模型 `mcp_register` 在审批/试连竞态下不再越权保存**：新增 `assertModelRegistrationAllowed`，模型调用在入口、异步本地审批返回后、试连与关闭临时连接后写注册表前都按当前会话场景检查 `allowModelRegistration`。审批等待期间或最长 30 秒的试连期间切到不允许模型注册的场景，调用拒绝，不保存新条目、不同步 eager，试连连接不保留。
- **模型 `mcp_load` 在加载过程中场景降级会取消并清理**：在入口、`disposeSessionEntry` 后、`ensureConnected` 后、`snapshotTools` 完成后写状态前逐次检查 `sceneMayGrantServer`。降级时抛明确的取消错误，关闭并移除本次新建连接，把 `applyServerMetadata` 写入的内存元数据恢复为加载前值；不写 `tools`、`lastLoadAt` 或注册表，也不把该 eager 条目记为 `eagerConnectFailed`。入口即无权时保留原行为：拒绝且不启动进程、不写状态。

### Fixed

- **eager 切换回滚失败不再谎称“已恢复”**：`switchScene` 的 catch 在恢复旧场景名逐项重建旧 eager 注册时，收集并报告重建失败（服务器名与错误），将条目加入 `eagerConnectFailed` 并删除注册键，保留 `agent/pre-step`、手动加载或再次切换的重试；错误明确区分“场景名已恢复”与“原生工具重建失败”，不再吞错后声称完整恢复。
- **同名自定义 `basic` / `full` 优先于内置别名**：`/mcp-scene` 先检查 `sceneSetup.scenes` 是否有该自有属性；存在时直接切换到同名配置场景，只有不存在时才将 `basic`/`full` 映射为 `browse`/`advanced`。修复配置校验通过且被列出的同名场景无法选中或切错策略的问题。

### Tests

- `test/scene-policy-smoke.mjs` 由 19 增至 **25 checks**：原“无效文件回退内置策略”改为覆盖 7 种损坏文件进入 `locked`、状态不列内置场景、无法切换/加载/调用/注册、无审批；新增审批等待期间 `mcp_call` 降级的竞态回归（真实 `mcp_call` + 可挂起的审批桩）；并新增契约级/运行期回归：严格策略数组类型与锁定、`mcp_register` 审批等待与试连中降级、`mcp_load` 连接等待中降级后清理并重可加载、恢复旧 eager 工具再次失败如实报错且 pre-step 可重试、自定义 `basic`/`full` 优先别名。
- `test/helpers/scene-harness.mjs` 的 `approvalMode` 支持设为函数并返回 Promise，保持原字符串模式兼容。
- `test/fake-playwright.mjs` 支持可选 `FAKE_PLAYWRIGHT_START_DELAY_MS`，在写启动日志后延迟初始化握手，稳定构造 `mcp_load` 连接中的场景切换窗口。
- 场景回归合计 **71 checks**：`scene-smoke` 19、`scene-policy-smoke` 25、`scene-pagination-smoke` 7、`scene-profile-smoke` 20；上游 1.3.0 基线 16 项保持通过。
- 本地验证（Windows，Node `v24.22.3`）：`node scripts/verify.mjs all` 输出 `VERIFY_OK 55/55 checks passed`（语法、上游基线 16 文件、场景四组 71 checks）；`node scripts/check-package.mjs` 输出 `PACKAGE_CHECK_OK 21 files whitelisted (package.json)`。本轮为自动化与隔离桩验证，未重新跑真实 LLM / 真机高风险验收；真实验收记录仍对应提交 `dccd217` 的 `scene.4` 候选。

## 0.1.0-scene.4 — 2026-12-19（未发布候选）

### Security

- 内置 `advanced` 场景改为**封闭白名单**：只开放已知的 25 个 Playwright 工具名，不再使用 `allow: ["*"]`；未知工具、其他服务器的工具以及未来新增的工具都不会自动进入默认 advanced。
- 模型工具 `mcp_register` 在内置场景中**默认拒绝**（自定义场景可显式 `allowModelRegistration: true` 开启）；拒绝发生在保存、审批和试连之前。`mcp_load` 对当前场景没有任何允许规则覆盖的服务器**在建连前拒绝**，不再先拉起进程/连接再过滤。
- 场景名查找改为原型安全的自有属性访问，拒绝 `__proto__` / `constructor` 等原型名作为场景名或输入，避免原型注入影响当前场景与策略判断。

### Tests

- `test/scene-policy-smoke.mjs` 由 14 增至 **19 checks**：覆盖默认 advanced 封闭白名单、原型名注入、模型注册默认拒绝、自定义场景显式 opt-in、无许可服务器建连前拒绝。
- 场景回归合计 **65 checks**：`scene-smoke` 19、`scene-policy-smoke` 19、`scene-pagination-smoke` 7、`scene-profile-smoke` 20；上游 1.3.0 基线 16 项保持通过。
- 新增统一验证入口 `pnpm test`（`scripts/verify.mjs` + `scripts/check-package.mjs`）：语法、上游基线 16 项、场景四组 65 checks 与发布面检查。`scripts/check-package.mjs` 校验 files 白名单、exports 目标、lib 覆盖与开发资料排除。
- 本地验证（Windows，Node `v24.22.3`，`pnpm test`）：`VERIFY_OK 55/55 checks passed`；`PACKAGE_CHECK_OK 21 files whitelisted (package.json)`；总耗时约 25 秒。另用本地 `pnpm pack` 核对实际 tarball 内容为白名单中的 21 个文件（临时产物已清理，未发布）。
- 隔离生命周期演练（独立 `DSH_HOME` / `drill` profile、本地 stdio 夹具、脚本模型）：完成本地 tgz `scene.4` 安装、`/mcp prepare-uninstall` 交还 1 条原生配置、移除插件后原生环境启动、重装 `scene.4`、回退 `scene.2`、升级回 `scene.4`；每一步均确认目标已安装版本与 DSH 启动。记录见 [`scene.4` 隔离生命周期演练](docs/专题/scene.4-lifecycle-isolated-drill-2026-12-19.md)。
- 隔离真实模型验收（独立 `DSH_HOME` / `web` profile、真实 DSH `0.3.0-rc.4`、真实 Playwright MCP、Moonshot `kimi-k3`）：无脚本队列时，模型在默认 `browse` 自主选择 `mcp_load` → `mcp_call(browser_navigate)` → `mcp_call(browser_snapshot)`，三个真实工具调用全部成功，并依据真实页面结果答出标题与首段。受 `kimi-k3` 组织 RPM=3 限流影响，最终文字回答在冷却后的同一会话补完；只覆盖默认真实场景一次正向任务，不代表高风险审批或全部管理面。记录见 [`scene.4` 真实 LLM 自主选择验收](docs/专题/scene.4-real-llm-autonomy-2026-12-19.md)。
- 六高风险工具隔离实弹验收（独立 `DSH_HOME` / `web` profile、真实 DSH `0.3.0-rc.4`、真实 Playwright MCP、真实 Web 审批 UI、本地脚本队列模型）：在 `advanced` 中逐个触发 `browser_evaluate`、`browser_run_code_unsafe`、`browser_file_upload`、`browser_drag`、`browser_drop`、`browser_handle_dialog` 的真实审批卡片，六次均只点击「允许一次」；全新 DSH 进程的一轮执行最终快照同时显示 `EVAL_OK`、`RUNCODE_OK`、`UPLOAD_OK hr-fixture.txt 13`、`DRAG_OK`、`DROP_OK`、`DIALOG_ACCEPTED`。首轮上传因夹具超出 Playwright MCP `allowed roots` 被拒、同进程复跑出现 drag 超时与对话框等待失配，均已保留记录且不计入通过；最终通过证据来自清空会话与浏览器 profile 的新进程运行。驱动方是脚本模型，不是真实 LLM；只覆盖正向允许路径，拒绝与长期放行未在真实 UI 逐个实弹。记录见 [`scene.4` 六高风险工具隔离实弹验收](docs/专题/scene.4-high-risk-isolated-acceptance-2026-12-19.md)。

### Added

- 包元数据与工程文件：版本号升至 `0.1.0-scene.4`（仅本地候选，未发布）、`engines.node >= 22`、锁文件纳入版本控制；新增 `SECURITY.md`、`CONTRIBUTING.md`；补充 GitHub Actions CI（Ubuntu/Windows × Node 22/24）。
- 发版工作流限定为本 fork 的 `dsh-mcp-scenes`：tag 校验与包版本一致后执行 `pnpm test`，已发布版本跳过，新版本使用 `next` 预发布标签并带 provenance。未经主人明确授权，不推送、不发布、不改 dist-tag。
- 文档重构：重写面向用户的 `README.md` 与深入的 `README.scenes.md`，更新 `docs/DESIGN.scenes.zh.md` 与 `AGENTS.md`，删除过时的上游 `README.zh.md`。
- 安装/卸载文档明确：手工 `pnpm add` 后须确认 profile `package.json` 的 `dsh.profile.bundles` 登记，手工 `pnpm remove` 也须移除该登记；`/mcp prepare-uninstall` 只交还 MCP 配置、不卸载插件。同步修正该命令成功提示里仍指向旧包名的文案。

### Verification boundary

- 本轮验证为本地自动化、隔离夹具、独立 `drill` profile 生命周期演练（本地 tgz、脚本模型、命令接口），另补独立 `web` profile 的真实 `kimi-k3` 默认 `browse` 一次自主往返，以及独立 `web` profile 的六高风险工具逐项真实审批正向验收（本地脚本队列模型，不是真实 LLM；含首轮/复跑失败记录与最终新进程全绿证据）；未验收完整管理 UI、真实 LLM 在 `debug`/`advanced` 的自主选择与拒绝/长期放行对抗、DSH 插件管理器图形按钮、npm registry 安装或备份文件恢复。正式 desktop profile 仍为 `scene.3`，本轮未做正式切换、未推送、未发布。

## 0.1.0-scene.3 — 2026-12-18

- 修复 bundle 安装后被 DSH Desktop 启动时仍按默认 `web` 做 `reconcile` 的 profile 定位缺陷：`Config.profile` 默认改为空（自动检测），显式配置仍优先；`--profile <name>` / `--profile=<name>` 保留 CLI 支持，并识别 DSH Desktop 宿主实际传入的 `<DSH_HOME>/profiles/<name>` 位置参数。位置参数只接受 `profiles` 根目录的直接子目录，嵌套路径、越界路径和普通参数不会被误认；全部无法识别时保持 `web` 回退。由此启动时的 `reconcile`、日志、`prepare-uninstall` 与启动审计哨兵都作用于真实所在 profile。
- 新增 `test/scene-profile-smoke.mjs`（20 checks）：覆盖 schema 默认值、显式优先、两种 `--profile` 写法、Electron 位置参数、拒绝嵌套/越界/非路径参数、缺省回退，以及用 loader 同形校验后的 config 驱动真实 `apply()`，确认只整理隔离的 `desktop` 补丁并接管其中的原生行、`web` 补丁逐字节不变。
- 本地验证（Windows，Node `v24.22.3`）：语法检查通过；上游 1.3.0 基线 16/16；场景测试 `scene-smoke` 19 checks、`scene-policy-smoke` 14 checks、`scene-pagination-smoke` 7 checks、`scene-profile-smoke` 20 checks 全部通过。该版本的摘要见 [`scene.3` 切换记录](https://github.com/shilei-ray/dsh-mcp-scenes/blob/main/docs/专题/scene.3-desktop-switch-2026-12-18.md)。
- 发布前在开发者的正式 `desktop` profile 做本地 `file:` tgz 的 `scene.2 → scene.3` 切换与重启核验：启动日志显示就绪于真实 `desktop`，`web` 补丁未变、`desktop` 补丁完成接管，DSH 界面可见 `/mcp-scene`。本轮未重做真实 LLM 自主选择或高风险工具逐项审批实弹。

## 0.1.0-scene.2 — 2026-12-18

- 恢复上游 `dsh-skill-mcp-manager@1.3.0` 的发布基线测试、完整变更历史、架构/交接文档和工具目录；在隔离测试中按 fork 默认 `browse` 策略为 7 个导入插件的上游测试补齐测试专用场景前置，不改生产默认策略、不改它们的断言。上游 16 项发布基线实测 16/16 通过。
- 新增 `test/scene-policy-smoke.mjs`（14 checks）与 `test/scene-pagination-smoke.mjs`（7 checks），原 `test/scene-smoke.mjs` 保持 19 checks；覆盖自定义策略、旧快照/旧 schema 绕过、审批边界、eager 切换/注册失败恢复、多页无损拼接、续读不重载、非法 cursor 与代理对边界。
- `ensureEager` 改为先登记本次 disposer 集合再逐个注册；任一工具注册失败时立即释放本次已登记的原生工具并清除映射，不再留下半套新场景工具。`switchScene` 可据此恢复旧场景。
- `mcp_load` 分页硬切超长单行时若切点落在 UTF-16 代理对中间，回退 1 个码元，避免把非 BMP 字符拆成孤立代理项；9000 字符页长、游标偏移与页脚格式不变。
- `/mcp-scene` 状态切换提示、无效参数错误与命令描述里的可选场景名改为从配置动态生成；默认配置下仍显示 `browse`/`debug`/`advanced`。
- 追加隔离 DSH `0.3.0-rc.4` + 真实 Playwright + 本地脚本模型的真机复跑：默认 browse；`/mcp-scene debug/advanced/browse` 切换成功；三档可见工具 14/18/25；browse 全文 10,372 字符分两页（返回 8,497 / 2,049），debug 18 工具全文 14,034 字符分两页（8,639 / 5,569），advanced 25 工具全文 18,309 字符分三页（8,811 / 8,450 / 1,401），逐页拼回与页脚总长一致且 debug/advanced 全文与 `scene.1` 证据逐字一致，越界 cursor 返回错误。进程级观测确认 `peek` 续读不重启真实 Playwright MCP 子进程，而 fresh `mcp_load` 会替换它。仍是隔离环境、脚本模型，未重做六个高风险工具审批实弹；该版本当时未切换正式 desktop profile。详见 [`scene.2` 真机复跑记录](https://github.com/shilei-ray/dsh-mcp-scenes/blob/main/docs/专题/scene.2-rc.4-real-rerun-2026-12-18.md)；[上游基线验证](https://github.com/shilei-ray/dsh-mcp-scenes/blob/main/docs/专题/scene-1.3.0-baseline-validation.md)。

## 0.1.0-scene.1 — 2026-12-18

- 修复隔离真机验收发现的 `mcp_load` 截断：对场景过滤后的完整定义按字符分页，每页不超过 9,000 字符；提供 `cursor` 续读，续读不重连、不重载，也保住了 JSON 定义中间不会硬切在宿主 12,000 字符封顶处。
- 新增大目录夹具回归（单页 8773/8637/6566 字符，三页无损拼回 23,617 字符、25 个工具）；`scene-smoke.mjs` 19 项通过。
- 修复后隔离 DSH `0.3.0-rc.4` 真机复验通过：debug 18 个工具、14,034 字符，分为 8,639 / 5,569 字符两页；advanced 25 个工具、18,309 字符，分为 8,811 / 8,450 / 1,401 字符三页；按序拼接的总长与页脚声明一致，越界 cursor 被拒绝。该版本当时只在独立 DSH home 验证。
- `0.1.0-scene.0` 的“尚未在真实 DSH 验证”已由隔离 rc.4 验收补充；旧的截断问题及修复后证据均保留在验收记录和交付说明中。

## 0.1.0-scene.0 — 2026-12-18

- 基于 `dsh-skill-mcp-manager@1.3.0` 建包 `dsh-mcp-scenes`（当时未发布、未安装）。
- 为每个 DSH agent/session 增加默认 `browse` 的可切换 MCP 场景，内置 `browse`（14）、`debug`（18）、`advanced`（25）三档；统计以测试夹具 25 个 Playwright 工具名为准。
- `mcp_load` 清单、模型目录、eager 注册集合按当前场景过滤；`mcp_call` 与 eager 原生执行前再验权限，`advanced` 六个高风险 Playwright 名称逐次要求 `allowed-once`。
- 新增用户命令 `/mcp-scene`，只切当前会话；支持 `<dataDir>/scenes.json` 自定义。
- 新增隔离 `scene-smoke.mjs` 与无浏览器测试夹具，18 项通过；未在真实 DSH/Playwright 上验证。

---

> 以下为上游 `dsh-skill-mcp-manager` 发布历史（继承自 1.3.0 源码包）。

All notable changes to dsh-skill-mcp-manager (能力库 / Capability) are documented here.

## [1.3.0] — 2026-11-19

### Added

- **外接技能目录支持排除子目录**：`settings.json` 新增 `customExcludeDirs`（路径数组）。扫描时先按 `customRecursiveDirs` 收集，遇到排除路径本身或其子树就整棵跳过；包含与排除互不冲突，可同时「加入 global-skills」并「排除其中的 someskills」。路径用 `resolve` 规范化、Windows 上不区分大小写后比较，子孙判定按路径层级。watcher 不变。由 AI 改配置即可，不新增 UI 编辑入口。测试：`test/skill-smoke.mjs` 增「包含根 + 排除嵌套子树」场景。
- **SKILL 管理页加了一条说明**：告诉人类用户「添加技能库或排除某个文件夹，告诉AI帮你改配置即可」，附包含+排除的具体例子。纯静态文案，不加输入框或按钮，避免把配置开发做复杂。
- **SKILL 管理页加可折叠的「技能库概览」卡片**：默认收起不占空间，展开时才首次请求统计（每次展开刷新）。两块内容：挂载的技能库（每个显示路径、库内 bundle 总数、实际纳入数；整库被排除也标注），排除的技能库（每个显示路径、库内 bundle 数），多个库全部列出。计数复用 provider 的 `scanRoot`/`readSkillFile` 口径（只认 `<dir>/SKILL.md`），通过新 GET 路由 `/skill-mcp-manager/skill-libraries` 返回。测试：`test/skill-smoke.mjs`（统计口径）、`test/ui-smoke.mjs`（路由）。

### Fixed

- **兼容新版 DSH Desktop：管理页写操作不再报 `untrusted origin`**。新版 DSH 的转发层（`forwardWebRequest`）把 `dsh-app://app` 页面请求转发给后端 host 时会删掉 `Origin` 和 `Host` 头；插件的 `browserGuard` 原本对「无 Origin 的 POST」仍要求 `sameOrigin`，而该函数依赖 `Origin`，必然返回 false → 403，导致关闭/打开 skill、改档位、改设置等所有写操作失败（列表 GET 走宽松分支，所以能显示）。现在改为按 `Origin` 是否存在分流：带 `Origin` 的真实浏览器请求仍做同源 + 主机名严格校验（CSRF 防线原样保留），无 `Origin` 的转发/非浏览器请求放行。旧版浏览器请求照走严格分支，兼容不变。测试：`test/ui-smoke.mjs` 增「无 Origin 的 POST 到达 handler」「跨域 POST 仍 403 untrusted origin」两条。

## [1.2.2] — 2026-10-03

### Changed

- **撤掉 `@deepseek-ai/dsh-*` peer 声明，宿主版本门控永不拦截本插件**：宿主启动门控（`dsh-app-boot` 的 `evaluatePluginCompatibility`）对 `peerDependencies` 里每个 `@deepseek-ai/dsh-*` 条目做 semver 比对，范围外的宿主版本直接判「与当前 dsh 不兼容」并拒绝安装/加载。1.2.1 的放宽只是把上界往外推——宿主下次跨出声明范围时会原样再拦一次。本插件实际 import 的宿主 API（`dsh-llm` 的 `createUserMessage`、`dsh-tools` 的 `assertSupportedJsonSchema`、`dsh-subprocess` 的 `scrubbedParentEnv`——最后一个本就不在 peer 里且是可选导入）都是小而稳的面，**不再声明宿主版本：真不兼容时以运行时报错暴露，而不是明明可用却被版本号挡住**。两个声明挪进 `devDependencies`（门控不检查 devDeps），本地开发/测试的 `pnpm install` 照常安装。`@deepseek-ai/cordis`、`@deepseek-ai/schemastery`、`react` 不以 `@deepseek-ai/dsh-` 开头，不在门控检查范围，保留原位。

## [1.2.1] — 2026-10-03

### Fixed

- **peer 声明放宽，兼容 dsh 内核 0.2.0-rc 系列**：`@deepseek-ai/dsh-llm` 与 `@deepseek-ai/dsh-tools` 两个 peer 从 `^0.1.0-rc.6` 放宽为 `^0.1.0-rc.6 || ^0.2.0-rc.1`。宿主启动门控对每个 `@deepseek-ai/dsh-*` peer 做 `semver.satisfies(runtime, range, { includePrerelease: true })` 比对，caret 上界 `<0.2.0-0` 把 `0.2.0-rc.2` 挡在门外——DSH Desktop 2.0.17（内核 `0.2.0-rc.2`）上 1.2.0 每次启动都被静默跳过（激活报告显示「已安装，与当前 dsh 不兼容」，重启也无法加载），SKILL/MCP 管理整体失效。仅放宽声明、不改任何代码；0.1.x 与 0.2.x 两个系列都覆盖。

## [1.2.0] — 2026-09-28

### Added

- **stdio 超限响应优雅拒绝，不再整条连接报废**：MCP 官方 SDK 的 stdio 传输在单条消息超过读缓冲上限（默认 10 MB）时直接报错并关闭连接——一个发大响应的服务器（如把 base64 图片内联进单笔回复的 MCP）会让该连接上所有在途调用一起死成 `-32000 Connection closed`，必须 `mcp_load` 重建。新增 `lib/stdio-transport.js`（`ResilientStdioTransport`，线协议与 SDK 完全一致）：超限消息只保留前 1 KB 用于恢复 JSON-RPC id，其余字节排空到帧换行（内存峰值是上限而非消息大小，字节流保持对齐），然后向协议层喂一条合成的 JSON-RPC 错误响应（`-32603`，`data` 带 `received`/`limit`，文案报出「收到 x MB > 上限 y MB」并提示可在设置调大 `stdioMaxBufferSizeMb` 后重新 `mcp_load`）——恰好发起那次调用拿到结构化报错，连接与子进程存活，其余调用不受影响。通知（无 id）与恢复不出 id 的消息直接丢弃、不合成回复。
- **新设置 `stdioMaxBufferSizeMb`（管理页 MCP tab）**：stdio 连接的读缓冲上限，单位 MB，正整数，留空 = SDK 默认 10 MB；**不设额外天花板，完全对齐 SDK 语义**（官方 `maxBufferSize` 本就是不设校验的自由数值，PR modelcontextprotocol/typescript-sdk#2239；gRPC 的 int32 上限在单进程 Node 里只是假保护，不采）。改动对之后 `mcp_load` 建立的连接生效。仅作用于 stdio 条目（streamable-http 无此参数）。测试：`test/stdio-transport-smoke.mjs`（流状态机单元节 + 需真实运行时的 e2e 节，沙箱内 spawn EPERM 时自动跳过）、`test/ui-smoke.mjs`（settings 路由 round-trip）。

### Fixed

- **注入 source 改用 v4 的生产者自有 kind，每一轮对话不再整轮失败**：会话格式 v4 的**写入端**废弃了裸 `kind:"plugin"` + `plugin` 组合——`dsh-session-format-v3-to-v4` 的 `source()` 只收非空且不等于 `"plugin"` 的 kind，命中就在 `encodeEvent` 落盘时抛 `format v4 message requires a producer-owned source kind`（写入链没有再包一层 try/catch，错误直接上抛成 `agent turn failed`）。本插件每轮 pre-step 注入的目录消息用的正是这个形状，因此只要 registry 里有非 disabled 条目，**每一轮对话都会在落盘阶段失败**（DSH Desktop 2.0.15 / 内核 `@deepseek-ai/dsh-* 0.1.7-rc.2`，2026-09-28 实测当日 42 次报错，手动会话 turn 1 step 1 与定时任务 turn 1 step 0 同样中招；同一轮次里另一个元凶是 `@opendsh/dsh-plugin-scheduled-tasks`，不属本仓库）。现在 source 是 `{kind:"plugin:dsh-skill-mcp-manager"}`：它正是内核 v3→v4 边对未登记第三方插件名的回退产物（`producerKind()` → `` `plugin:${plugin}` ``；`RENAMED_PRODUCERS` / `RELEASED_SAME_NAME_PRODUCERS` 里都没有本插件），所以旧日志迁移后与新写入逐字同形。`visibleCatalogText` / `pendingCatalogText` 的判据同步改为**只比 `source.kind`**（不再读 `source.plugin`）——否则旧会话里已被迁移的目录消息认不出来，会退化成每轮重复注入。GUI 上唯一可见变化：上下文注入卡片的来源标签由 `plugin` 变成 `plugin:dsh-skill-mcp-manager`，SourceFields 里那行 `plugin = dsh-skill-mcp-manager` 随之消失（`kind` 本身照旧永远隐藏）。测试：`test/catalog-smoke.mjs` 增两条回归守卫（kind 不得是裸 `"plugin"`、source 不得带 `plugin` 成员）。

## [1.1.7] — 2026-09-24

### Security

- **本地程序不再继承这台电脑上的密钥和 `DSH_` 变量**。stdio 子进程的环境与自带客户端的 `scrubbedParentEnv` 对齐：名字匹配 `KEY|PASSWORD|SECRET|TOKEN` 的变量、以及 `DSH_` 前缀（大小写不敏感）不继承。这个工具上特意填写的值仍会盖过同名项。远程地址的工具不走这条路。
- **配置里的 `$NAME` 在启动本地工具时换成环境真值**。只认整段就是 `$NAME` 的写法；环境里没有这个名字时换成空字符串，不把原文交出去。带前缀、后缀或 `${NAME}` 的仍按字面值。
- **管理页的读和写都拒绝来路不明的浏览器**。带 `Origin` 的请求必须同源，并且主机名是 localhost、本机名或直接写的 IP。局域网主机名要写进插件设置里的允许名单，默认空。不带 `Origin` 的调用保持原样。名单和「模型登记本地程序」的三档开关都在能力库设置页，不进安装配置。
- **模型新加或修改要执行的本地命令时先问人**。默认跟随当前对话的 DSH 权限：完全权限直接放行，工作区可写和只读先问。另两档是每次都问、始终放行。问的时候能看到程序、参数，以及之后还会再被启动。没有询问通道就保持静默放行；通道在但本会话把审批关掉时，宿主的拒绝会导致不保存、不启动。改备注、只改档位、换远程地址、从系统配置导入、在管理页里改，都不问。

### Fixed

- **MCP 工具结果不再把图片换成占位文本**。eager 和 `mcp_call` 改用宿主 `dsh-mcp-client` 的同一套投影：返回值保留原始 `content` 和 `structuredContent`；模型正文只放文本、`resource_link` 的名字和 URI，音频和内嵌 resource 用宿主那句说明。图片只在格式、当前模型的图像输入和附件库都通过时，按原位置交给模型；否则说明原因，原始数据留在返回值里。`isError` 里的图片不送进模型。`mcp_register` / `mcp_load` 仍只回文本。测试：`test/mcp-result-smoke.mjs`。
- **`/mcp prepare-uninstall` 会真正把托管条目交还原生客户端**，效果与 `/prepare-uninstall` 相同。`/mcp` 后面写了认不出的话会提示用法，不再静默列出服务器。不带参数的 `/mcp` 仍是列出服务器。
- **连不上的常驻工具不再每句话都重试**。配置没变且本会话已经挂好时，这一轮不再拆掉重挂。这一轮没连上就记为连接失败，档位仍是常驻，管理页标明按按需处理，后续回合不再干等。刷新快照或在对话里加载成功后恢复自动挂载。人改了命令、参数、环境或工作目录后会清掉失败状态并马上再试。只影响常驻。
- **系统配置备份只留最近 5 份**。
- **对外报的 MCP 客户端版本改为 `package.json` 的发行版本**，不再写死 `0.1.0`。
- **测试不再写死 `D:/Github/...`**。`session-audit` 原本已经换过。
- **删除条目不再被自己的影子行吸回来**。以前删掉后，同一次 reconcile 会把补丁里还没重写的托管行当成新手写配置，以「关闭」档重新加入。被删行的 id 在本次进程内不再吸收。

## [1.1.6] — 2026-09-23

### Fixed

- **npm 包缺 `lib/session-audit.js`，1.1.5 安装即无法加载（issue #5）**：1.1.5 的 `files` 白名单漏了当版新增的 `lib/session-audit.js`，而 `lib/index.js` 顶层 import 它——所有从 npm 安装的 1.1.5 启动即报 `ERR_MODULE_NOT_FOUND .../lib/session-audit.js`，整棵插件树加载失败（本地 `link:` 安装与仓库内测试都感知不到，文件在源目录里存在）。现把该文件补进 `files`。publish.yml 同步补上发布基线清单里已有、但工作流漏列的 `session-audit-smoke.mjs`。

## [1.1.5] — 2026-09-14

### Added

- **历史会话审核（只扫描提示，不修复）**：改掉写入格式只能保证"以后不再产生坏数据"，救不回已经落盘的旧会话。审核只读扫描 `~/.dsh/sessions` 里 v0 命名的日志，**由第一个 UI 请求触发**——启动路径里什么都不排：一次全量扫描本机 30–136 秒、单帧解压最长卡主线程 1.1 秒，而桌面端 host 的 `host-boot` 看门狗约 120 秒，插件的加载又发生在启动早期，所以 `await` 与 `setTimeout(8000)` **两种排法都落在窗口内、都会把 DSH 打进安全模式**（2026-09-14 两次实际发生）。以请求为触发点则天然安全：页面在问就说明 App 已经起来；`kick()` 每进程只跑一次，客户端在扫描进行期间轮询（答案落地即停）。检出受影响会话后在「设置 → 能力库」顶部显示提示、并弹浮层通知。浮层按状态分三种：**扫描中**报"正在检查、若历史会话较多请耐心等待、一次性动作"，并提醒**扫描期间历史会话目录可能暂时打不开**（可关闭，**关掉不中止检查**）；**有问题**报"有 N 个会话受影响"，设置页横幅同时展开完整说明；**没问题**报"没有会话受影响，请放心使用"，让这一次检查有始有终。**"结果"只在"本次进程里真的扫过"之后报一次**（宿主回报 `checked`，客户端据此判断；不写宿主状态，也不靠浏览器标记——浏览器每次重启都是全新会话存储，"已报过"跨不过一次重启），否则退休之后每次开机都会把"没有会话受影响"这个旧结论当新闻再报一遍（2026-09-14 真机踩到）。**三种提示各用各的"已展示"标记，绝不共用**：横幅与浮层是两个各自持有状态的组件，共用同一个标记会互相抵消——先挂载的那个写下标记，另一个读到时就被判成"已经报过"，于是两边都不显示（2026-09-14 真机踩到：只有"正在检查"，结果与横幅都没有）；横幅的显示只由宿主状态决定。关闭写在浏览器会话存储里而不是组件内存里，所以"本次不再显示"关掉后刷新真的不会又冒出来。整个机制只有记录文件里的一个布尔 `check`：只有显式的 `true` 才扫；扫到受影响就保持为真并重新提示；扫到 0 就把它改假、以后不再扫，但仍报一次"没有受影响"——这一条同时让"已修好"和"从来没有过旧日志"的机器都不再付扫描成本。宿主明确回报 `scanning` / `done` / `checked`；没有前两个的区分，"还在扫"和"永远不会再扫"在界面上一样，一台从没出现过旧日志的新装机就会被显示成"正在检查"并且永远等不到结果。schema-1 老记录按 `dismissedAt` **迁移**而不是丢弃：丢弃会让已经答复过的机器重启重扫，而一个重到会被杀死的扫描又写不完记录，就是死循环。只读，绝不写任何会话日志。**插件到提示为止：不附带修复脚本、不提供修复命令、不做自动修复**——修一批已落盘的会话是一次性、临时的活儿，为它往插件里塞可执行物会把一次性需求变成永久复杂度；修复由用户把报错交给 AI、由 AI 动手。修复脚本只放**仓库**一份（`tools/repair-legacy-sessions.mjs`），由 issue #2 指向它，**不随 npm 包发布**（`.npmignore` 排除，实测 `npm pack` 里没有任何 `tools/` 条目）：要修的人从 GitHub 取原文，装插件的人不会顺带得到它。测试：`test/session-audit-smoke.mjs`（含启动路径回归守卫、`running()`/`checked()` 三态断言、客户端"只报本次真扫过的结果 + 各用各的标记"守卫、老记录迁移）。
- **修复指引 issue**：https://github.com/alone-tree/dsh-skill-mcp-manager/issues/2 —— 含报错原文（供 AI/搜索命中）、根因与交给 AI 的处理说明；设置页横幅指向它。

### Fixed

- **注入 source 改用内核已认识的插件归属形态，历史会话不再整体打不开**：`mcp-catalog` 是插件自定义的 `source.kind`，既不在内核 released 迁移边的封闭集合（v2→v3 `SOURCE_KINDS`，15 个内置 kind）里，也不在 v0→v1 `pluginSourceValue` 允许的成员集内。DSH 桌面端 2.0.9 起打开旧会话必然走 v0→v3 迁移链，因此本机 574 个 v0 会话中 **552 个整体打不开**（`cannot safely transform unclassified message source`），而插件在 v3 新会话里一切正常——被拒的只有迁移这一条路径，因为 v3 读写不审计 kind（2026-09-11 事故）。现改为 `source: {kind:"plugin", plugin:"dsh-skill-mcp-manager"}`：`plugin` 是内核 `MessageSourceMap` 里正式建模的第三方插件形态，只带 `kind`/`plugin` 两个成员，落在每一条 released 迁移边的准入集合内。

### Changed

- **目录注入的判据从 digest 改为注入正文本身**：`plugin` 源只放行 `{kind, plugin}` + `form`/`sections`/`summary`，`digest` 无处安放；而 digest 本就只是 entries 投影的哈希形式，正文（同一份 entries 渲染而来）已随消息 content 持久化，属冗余副本。现在可见性判定取会话 surface 上仍可见的最新一条本插件目录消息，把它的正文与此刻渲染出的正文逐字比对，相同则跳过。业务行为不变：该注入才注入、压缩后重新追加、人类展开看到的仍是模型原文。副作用：2026-09-11 就地修复过的 552 个历史日志正是本形态，插件重新认得它们，续聊不再多注入一次目录。测试 mock 改为回写完整 message（content + source），并新增「source 无正文不得算可见」「他人 source 不得算本插件目录」「已修复的历史日志必须认得」三个用例。

## [1.1.4] — 2026-09-07

### Fixed

- **mcp-catalog 每轮重注（真机 bug）**：可见性判定读取了宿主 Session 上不存在的 `events` 属性（公开 API 是 `eventAt`/`seq`/`snapshotEvents`），导致 `visibleCatalogDigest` 恒为空、每轮对话都重新注入目录。现对齐内建 skill-catalog 模式：`session.eventAt` 倒序遍历持久日志、对 surface 上仍可见的最新 `mcp-catalog` 读 digest 字段对比（digest 缺失/损坏的记录视为「非本插件目录」）。测试 mock 同步改为真机 Session 形状——此前 mock 模拟了不存在的 `session.events` 数组，测试绿而真机每轮失效。

### Changed

- **注入零双重标准**：mcp-catalog 不再声明宿主的结构化 `form: "catalog"`（该表单只渲染 name+description 两列瘦摘要，且多数服务器无自报描述，人类展开只看到一列名字）——缺省/未知 form 由宿主 OpaqueBody 渲染模型正文原文，人类展开「上下文注入」卡片看到的就是模型收到的原文。source 收缩为 `{kind, digest}`：OpaqueBody 的 SourceFields 会显示 source 全部字段，此前携带的 entries JSON 会把同一信息渲染两遍（人类比模型多看一遍冗余）。注入正文与 digest 由同一份 entries 投影派生。升级后首轮会重新注入一次，之后恢复按需注入。

## [1.1.3] — 2026-09-07

### Added

- **`mcp_call` 参数形状守卫**：`tool` 缺失/非字符串、`args` 非对象（含数组/null）在桥接入口直接拒绝，报错附正确调用形状 `{"name","tool","args"}`，不做自动解包。真机实测：当前 DSH 宿主会对未通过工具 schema `required` 校验的调用先清洗参数再传给 handler，所以真实环境下主要由"缺 `tool`"分支拦截；"工具名嵌进 args"的错位形状识别保留为防御性分支（mock 测试直接调 handler 可达）。背景：issue #1（-32602 Invalid request parameters）的根因是调用参数形状错误而非桥接信封 bug——旧宿主+旧插件组合下 `{tool, args}` 被原样塞进 `arguments`，`params.name` 序列化丢失。
- **工具调用错误附上下文**：两类失败路径的错误消息统一追加 `called MCP tool: <server>/<tool>` 与实际发送的 `arguments` JSON（各截断 2000 字符）：① 协议层失败（-32602/-32603/超时等，另附该工具 `inputSchema`）；② 服务端 `isError` 业务错误结果（如"未知工具"——真机实测 Tavily 对未知工具走的就是这条路径，不附 inputSchema，模型刚 `mcp_load` 过已有 schema）。on-demand 桥与 eager 原生 `execute` 两条路径均生效，模型可对照"实际发送了什么"自我修正。代价：单次失败响应最多附加约 4 KB。测试：`test/mcp-call-guard-smoke.mjs`（新增，发布基线同步更新）。

### Fixed

- **`mcp_load` 返回与工具快照补回 `inputSchema`**：`snapshotTools` 与 eager `ensureEager` 此前把工具快照裁剪成 `{name, description}`，导致 `mcp_load`（load/peek 两条路径）与 `registry.json` 持久化快照自 M0 起永远不含参数结构——工具 description 声称 "parameter schemas"、设计文档写明 "return 完整定义"，但渲染层拿不到数据，模型只能靠调用报错反推参数（多动作型工具受影响最重）。现在快照保留服务器自报 `inputSchema`，`mcp_load` 逐工具渲染参数结构，`registry.json` 同步持久化；`mcp-catalog` 目录注入保持只含名称+描述不变。测试：`test/mcp-load-schema-smoke.mjs`（新增，发布基线同步更新）。

## [1.1.2] — 2026-09-02

### Added

- 技能管理页头部计数显示模型可见数量：「N 个技能 · 模型可见 M 个」。M 由前端按每条 Skill 的 `modelInvocable` 过滤得出，随启停操作刷新，关闭部分技能后不再只显示总数。

### Fixed

- Skill 模型可见性开关成功后仅局部更新对应行，不再全量刷新列表或显示成功提示，滚动位置保持不变。

## [1.1.1] — 2026-08-31

### Fixed

- MCP 接管改为**全量合并架构**：吸收阶段扫描整个补丁文件并按行 id（systemEntryId）认领，未认领行吸收进注册表；托管块由注册表整体重生成（每条目恰好一行、disabled，重复 loader id 拒绝写盘），托管块外被认领的原生行从原位置移除（空 insert 块一并清理，非 MCP 内容原样保留）。修复"重命名 MCP 后重启出现同 id 双 insert、DSH 无法启动"的故障类——改名、手写新行、serverName 漂移均安全。测试：`test/import-smoke.mjs`（新增改名安全与重复 id 自检用例）。
- `prepare-uninstall` 把托管块整体交还：所有条目以完整、启用的 insert 写回，disabled 档保留 disabled，不再遗漏。

## [1.1.0] — 2026-08-31

### Added

- MCP 按会话隔离运行实例：同一配置在每个 DSH 会话（含子代理）各自启动 stdio 子进程或 HTTP 连接；eager 工具注册到该会话的 `agent.ctx`。`mcp_load` / `mcp_call` 只作用于当前会话的实例。真机验证：双会话独立进程、并发读取互不干扰、子代理实例随会话自动回收。测试：`test/session-isolate-smoke.mjs`。
- 管理页删除「已连接」「断开」，原「加载」改为「刷新快照」：一次性试连并更新 `registry.json`，不留下运行实例。
- README 补充按会话隔离特性与工具面会话级语义说明。

## [1.0.1] — 2026-08-28

### Added

- MCP 单工具启停：每个条目以 `disabledTools` 黑名单持久保存禁用工具，新发现工具默认启用。管理页在每个工具名前增加“启用/禁用”二档下拉框，禁用项文字变灰。
- 禁用工具不进入 eager 原生注册、`mcp-catalog` 或 `mcp_load`/peek 返回；`mcp_call` 与 eager `execute` 在实际调用前强制检查黑名单，历史工具名或旧 schema 无法绕过。已开始的调用不强制中断。测试：`test/tool-disable-smoke.mjs`。

### Fixed

- 上下文压缩后 `mcp-catalog` 不再注入：改为按会话 surface 上可见的 digest 判断是否重注（对齐内建 `skill-catalog`），不再用进程内 WeakMap。压缩把旧目录移出 surface 后会重新追加。测试：`test/catalog-smoke.mjs`。
- 管理页 Skill 列表看不到 AI 能看到的 Skill（如经 `~/.dsh/skills` Junction 接入的 `capability-entry`）：内建 `dsh-skill-filesystem` 挂在 agent preset 层，`listSkills` 改为用 `agentPresets.standingKeyFor()` 作为 `ctx.skills.list/get` 的 scope。

## [1.0.0] — 2026-08-19

### Added

- **Client UI (能力库 / Capability)**:
  - A single Settings section ("能力库") with **SKILL** and **MCP** tabs.
  - SKILL management: frontmatter model-visibility switch, open in system editor, cross-platform delete (recycle bin / trash). Shipped/read-only skills (under `node_modules`/`app.asar`) are view-only.
  - MCP management: tier switching, entry details, secret masking/reveal, load / peek / disconnect, delete entry. Adjustable **tool-description truncation** in the UI (persisted to `settings.json`, hot for the catalog).
- **Native MCP import + takeover** (`importNativeMcp`, default on): on boot, every `@deepseek-ai/dsh-mcp-client` row in the profile's `cordis.patch.yml` is imported into the registry (on-demand by default; already-disabled stays disabled) and taken over via an id-targeted `disabled: true` override — the capability library becomes the single entry point after one restart.
- **Boot warm-up**: entries without a cached snapshot (or without fetched metadata) are connected once, concurrently, to capture real tool names/descriptions — the catalog is useful from the first session.
- **Server metadata capture**: the initialize handshake's `serverName / serverVersion / serverTitle / serverDescription / websiteUrl / instructions / capabilities` are stored per entry (read-only) and surfaced in `mcp_load` and the UI. `metaFetchedAt` tracks when metadata was last attempted.
- **Tool descriptions in the catalog**: each tool is listed with its (truncated) description — the model can see what a tool does without `mcp_load`. Truncation default 150 chars (`toolDescriptionMaxLength`).
- **Removed the local `description` field**: `mcp_register` no longer takes a `description`; descriptions come from the server (`serverDescription`). `notes` is documented as user-maintained and never overwritten.
- Documentation: `AGENTS.md`, screenshots in README, `CHANGELOG`.

### Fixed

- `webServer` is acquired via `ctx.inject(["webServer"], …)` (it is provided lazily); a synchronous `ctx.get("webServer")` returned `undefined`, so routes never registered and the browser received the SPA fallback instead of JSON.
- `webServer.register` rejects duplicate `(kind, path)`: the `GET`/`POST /skill-mcp-manager/settings` routes are now one handler dispatching on method (previously the POST returned 405).
- Tests now run against an isolated profile (`__test__`) with `importNativeMcp: false`, so they no longer mutate the real web/desktop `cordis.patch.yml`; the import test uses a local dead-port URL to avoid real network calls.

## [0.1.2] — M1/M2 backend

### Added

- **M1 Skill**: recursive skill provider that scans `customRecursiveDirs` for `<dir>/SKILL.md` at any depth (including the root directory itself), parses YAML frontmatter (mirroring dsh-skill-filesystem), and derives kebab-case names from the relative path when `name` is absent.
- **Watcher**: `fs.watch` on configured roots with a 200ms debounce → `control.invalidate()`, so added/edited/deleted skills are re-discovered without a restart.
- **M2 reconcile**: writes a `disabled: true` shadow entry per active (non-disabled) registry entry into the profile's `cordis.patch.yml`, so config survives uninstalling the plugin as a static dsh-mcp-client fallback. Writes only on change, with a `.bak-<timestamp>` backup.
- **`/prepare-uninstall` command**: hands managed entries back to the native dsh-mcp-client (drops `disabled: true`) before uninstalling the plugin. Registered via `ctx.commands` when available.

### Fixed

- Discovered a skill located at the recursive root itself (e.g. `global-skills/SKILL.md`), which the initial scan missed.

## [0.1.0] — M0

### Added

- `registry.json` (version 1) as the authoritative MCP registry.
- Three tiers: `eager` / `on-demand` / `disabled`.
- Model-facing tools: `mcp_register` (trial-connect + persist), `mcp_load {name, peek?}` (load/hot-reload), `mcp_call {name, tool, args}` (on-demand bridge).
- Pre-step `mcp-catalog` injection (digest-driven, append-only).
- Eager native registration as `mcp__<server>__<tool>`; on-demand via the `mcp_call` bridge (prefix-stable).
