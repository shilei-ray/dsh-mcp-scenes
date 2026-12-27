# MCP 场景：设计与边界

> 本文件只描述本地 fork 的新增部分。上游 `dsh-skill-mcp-manager@1.3.0` 的完整设计已恢复到 [`DESIGN.zh.md`](DESIGN.zh.md)；行为与使用说明先看仓库根的 [`README.scenes.md`](../README.scenes.md)，基线验证记录见 [`专题/scene-1.3.0-baseline-validation.md`](专题/scene-1.3.0-baseline-validation.md)。

## 数据与策略

- 启动时 `apply` 读取 `<dataDir>/scenes.json`，经 `normalizeSceneSetup` 规整为 `{ defaultScene, scenes: { [name]: { label, description, allow, confirm, allowModelRegistration } } }`。缺文件（`ENOENT`）用 `DEFAULT_SCENE_SETUP`；`allowModelRegistration` 必须是布尔值且缺省为 `false`；顶层、`scenes` 或单个场景值不得是数组或 `null`；`allow`/`confirm` 可省略（规整为 `[]`），出现时必须是数组且每个元素是非空字符串（按 `trim()` 判空，重复项去重），类型或元素错误一律抛错，不得把标量/`null`/对象静默当成 `[]`，否则会丢掉 `confirm` 审批门。文件存在但读取失败、JSON 或结构无效时记录警告并切换到 `LOCKED_SCENE_SETUP`：唯一场景 `locked`（安全锁定），`allow: []`、`confirm: []`、`allowModelRegistration: false`。这是策略加载的 fail-closed，不静默回退到可用的内置场景，也不写回/覆盖用户的策略文件；修正并重启后恢复。
- profile 定位：`Config.profile` 默认空字符串，**不是**直接写死 `web`。`resolveProfile` 优先采用显式非空配置；否则依次扫描 `--profile <name>` / `--profile=<name>`，再识别 DSH Desktop 宿主实际传入的 `<DSH_HOME>/profiles/<name>` 位置参数（只接受 `profiles` 根目录的直接子目录，拒绝嵌套、越界和普通参数），最终回退 `web`。因此 bundle 挂载时即使 DSH loader 已物化 schema 默认值，`apply()` 仍按宿主真实传入的 profile（`reconcile`、状态、`prepare-uninstall`、审计哨兵）工作；显式配置仍可覆盖。
- 每条策略是一个或多个 `服务器/原始工具名` 模式。`server/*` 匹配该服务器全部工具；`*` 和 `*/*` 匹配全部；其余按完整字符串相等。工具必须命中 `allow` 才可能可见；`confirm` 单独存在不会授予可见性。
- 原生 `entry.disabledTools` 仍是第一层黑名单：先过滤禁用，再按场景过滤。
- `liveSessions` 里每个 agent 对应一个运行会话。新会话 `scene = sceneSetup.defaultScene`；运行中切场景改该会话的 `scene`，不写注册表、不写其他会话、不跨 DSH 重启持久化。
- 内置 `advanced` 只使用封闭的 Playwright 工具白名单（`browse` + 调试 + `browser_close` + 六个高风险工具，共 25 个），不再配置 `allow: ["*"]`。其他 MCP 服务器默认不出现在任何内置场景中；上游以后新增的未知工具也不会自动可见，需要在 `scenes.json` 中显式授权。
- 场景名查找使用自有属性/`Map`：`sceneOf`、切场景别名与相关判断不会被 `__proto__`、`constructor`、`toString`、`hasOwnProperty` 等原型键误导。配置里显式存在的场景名优先于别名：`scenes.json` 定义了 `basic` 或 `full` 时，`/mcp-scene basic` / `/mcp-scene full` 切到同名配置场景；只有当前配置没有该名字时，才把 `basic` 映射到 `browse`、`full` 映射到 `advanced`。

## 模型面与执行边界

1. `mcp_load` 的模型清单、pre-step 的 `mcp-catalog` 文本都经过 `toolsInScene(session, entry, tools)`。目录仍使用原 `plugin:dsh-skill-mcp-manager` source kind，保证旧目录判等/替换兼容，不新增迁移格式。
   - `mcp_load` 返回给模型的原始文本可能被宿主截到 12,000 字符，因此先渲染同一份场景过滤结果，再按 9,000 字符上限分页；预留页脚空间，优先在完整行后换页。页脚给出字符总数和下一次调用（`peek:true` + 不透明递增整数 `cursor`）。长度与 `cursor` 都是 JS 字符串的 UTF-16 码元偏移；遇到没有换行可断的超长单行必须硬切时，若切点在代理对中间则退 1 个码元，保证不把 emoji 等非 BMP 字符拆成两个孤立代理项。页脚仍计入 9,000 上限。`cursor` 非 0 且非缺失即续读，直接读取同一会话的活跃连接（无连接时读快照），不调用 `dispose`/`ensureConnected`，不重载；`cursor: 0` 且未 `peek` 等同从头加载。拼接各页正文得到完整原文本。隔离 rc.4 对 `scene.1` 真机实测：debug 18 个工具完整文本 14,034 字符，两页 8,639 / 5,569；advanced 25 个工具完整文本 18,309 字符，三页 8,811 / 8,450 / 1,401；按字符偏移拼接还原到声明总长，越界 cursor 报错。`scene.2` 在同一隔离 rc.4 环境用真实 Playwright + 本地脚本模型复跑：browse 14 工具全文 10,372 字符（原始返回 8,497 / 2,049），debug 与 advanced 全文和 `scene.1` 逐字一致，越界 `cursor:999999` 仍报同一错误；真实 Playwright MCP 子进程 PID 在 `peek` 前后不变，而 fresh load 会换成新 PID。真实返回页均在换行处切分；`scene.2` 新增的代理对保护只在隔离单测中构造硬切场景验证，未在真机触发。
2. `mcp_call` 先场景准入，再确认，再进入原 `callTool`。被场景拒绝时不会弹审批，也不会向服务器发 `tools/call`。
3. `eager` 的原生注册集合也经过 `toolsInScene`；每次执行在禁用检查后再次做场景检查与必要确认。因此注册后即使模型留着旧 schema，也不能越过新场景。注册键追加 `::scene=<name>`，切换会重新注册并使旧 disposer 清理多余工具。`ensureEager` 在注册循环开始前先把本次 `disposers` 登记到会话映射；任一工具注册抛错时，立即逐个释放本次已注册的工具并删除该映射再抛出。这样注册失败不会留下半套新场景原生工具。`switchScene` 失败时先恢复旧场景名，再尽力逐个重建旧 eager 工具；若恢复阶段任一重建仍失败，不能吞掉错误或声称完整恢复，需从会话删除该条目的注册键并加入进程内 `eagerConnectFailed`，错误中明确“场景名已恢复，但原生工具重建失败（服务器与原因）”，下次 `agent/pre-step`、手动加载或再次切换可重试。未发生恢复失败时仍报`已恢复 "<previous>"`及原始错误。
4. `approveSceneRisk` 只接受精确 `allowed-once`。没有审批服务、用户拒绝或返回其他结果都抛错，不发送工具调用。审批请求是异步的；拿到 `allowed-once` 后在执行前再次用当前会话的场景检查 `toolAllowedInScene`，若等待审批期间用户已用 `/mcp-scene` 切到不再允许该工具的场景（如 `advanced → browse`），抛场景拒绝错误并取消这次调用，不进入 `callTool`、不再次弹审批；若升级到仍允许该工具的场景，已获得的单次批准仍有效。
5. `mcp_register` 的模型调用边界：检测到 `exec.agent`（模型工具调用上下文）时，`assertModelRegistrationAllowed` 在入口（保存注册表、请求审批与试连之前）、`approveLocalExecution` 返回后、试连与关闭临时连接后且写入注册表前，分别检查该会话当前场景的 `allowModelRegistration`。入口拒绝时无副作用；等待审批/试连期间被降级为不允许的场景时，本次调用拒绝，不写注册表、不同步 eager，试连连接已在 `finally` 关闭且不保留。管理页 RPC 与无 `agent` 上下文的管理路径不受此开关限制。显式 `allowModelRegistration: true` 表示用户愿意让模型在该场景内新增或修改 MCP 条目，这是明示信任选择；注册仍需通过试连并受其它既有约束。`sceneMayGrantServer(session, serverName)` 复用场景匹配规则，不再另写一套匹配。
6. `mcp_load` 的加载边界：`peek` 或非 0 `cursor` 续读只读快照/活跃连接，不触发加载。新加载在断开/连接前检查 `sceneMayGrantServer(session, entry.name)`：当前场景下该服务器没有任何允许工具时直接拒绝并报错，不生成会话运行标记、不启动子进程。加载途中在 `await disposeSessionEntry` 后、`await ensureConnected` 后、`await snapshotTools` 完成后且写状态前各复查一次；被降级时抛“loading was cancelled...”错误，取消本次加载、关闭并移除本次新建连接、将 `applyServerMetadata` 改动的元数据恢复为加载前值，不写 `tools`/`lastLoadAt`/注册表，也不把 eager 条目记为连接失败。只有全部复查通过才保存快照并更新时间。已经成功加载的 on-demand 连接仍按既有策略不因之后切场景自动断开。
7. `/mcp-scene` 是用户命令，不是模型工具。空输入/`status`/`list` 返回各场景在当前已发现工具中的数量；参数无效时不改变状态，错误里列出配置中的可用场景名。状态栏的切换提示、无效参数错误和命令描述里的可选场景名都从当前 `sceneSetup.scenes` 动态生成（默认仍显示 browse/debug/advanced）。切换 eager 注册失败则恢复旧场景并重建旧注册；恢复阶段失败按第 3 条如实报告并保留重试状态。

## 已知边界

- 这是执行准入和工具可见性控制，不是历史擦除、浏览器沙箱、数据防泄漏或对恶意插件的隔离。模型已经看过的工具说明仍在对话历史里。
- `browse` 的点击、输入等会产生真实外部副作用，不等于只读。`advanced` 默认只开放已知的 Playwright 工具，不包含其他 MCP 服务器；默认只对六个 Playwright 高风险名称逐次确认。自定义场景显式使用 `*` 或 `*/*` 时，用户要自行承担扩大可见面的后果。
- `on-demand` 已加载的连接不因场景切换断开；服务器仍可能已运行。工具发现快照属于会话连接，不是每个场景各起一个进程。
- 默认名单绑定 `playwright` 的现有 25 个工具名；真实上游若改名/增删工具，封闭白名单不会自动接纳新名字，需要维护者更新默认策略并重跑夹具；自定义 `scenes.json` 也应重看。行为测试用本地夹具；真实 DSH `0.3.0-rc.4` + 真 Playwright 的隔离验收见 [`scene.2` 真机复跑记录](https://github.com/shilei-ray/dsh-mcp-scenes/blob/main/docs/专题/scene.2-rc.4-real-rerun-2026-12-18.md) 与 [`scene.3` 切换记录](https://github.com/shilei-ray/dsh-mcp-scenes/blob/main/docs/专题/scene.3-desktop-switch-2026-12-18.md)。`scene.2` 装入正式 `desktop` 暴露出的 profile 定位缺陷由 `scene.3` 修复。`scene.4` 已在隔离环境用真实 Moonshot `kimi-k3` 完成默认 `browse` 的一次自主工具选择（`mcp_load` → 导航 → 快照），见 [`scene.4` 真实 LLM 自主选择验收](专题/scene.4-real-llm-autonomy-2026-12-19.md)；六个高风险工具另在隔离真实宿主用本地脚本队列模型 + 真实审批 UI 完成一次新进程正向验收（六次「允许一次」后六项页面结果全成功），见 [`scene.4` 六高风险工具隔离实弹验收](专题/scene.4-high-risk-isolated-acceptance-2026-12-19.md)。脚本模型验收不等同于真实 LLM 自主使用或拒绝/长期放行对抗；真实模型在 `debug`/`advanced` 的自主选择、高权拒绝路径与多模型稳定性仍未在真实宿主重做。`scene.6` 仅修复客户端模块身份并在隔离 DSH `0.4.0-rc.1` 验证加载与能力库设置页，见 [`scene.6` 隔离验证](专题/scene.6-dsh-0.4-rc.1-isolated-validation-2026-12-27.md)，不改变上述场景边界。
- 无场景图形管理 UI；控制入口只有 `/mcp-scene` 命令与启动时读取的 `scenes.json`。自定义场景名会出现在状态提示、错误和命令描述中；策略文件和可用工具集变化仍需重载/重启。

## 隔离测试桩

四层隔离测试：

- `test/scene-smoke.mjs`：在导入模块前设置临时 `DSH_HOME`，用 mock ctx 加载真实插件代码；通过真实 MCP SDK stdio 客户端连接 `test/fake-playwright.mjs`。测试自己的 `scenes.json` 显式设置三内置场景并开启 `allowModelRegistration` 以覆盖注册链路（不改变生产默认值）。审批桩记录所有请求，因此可断言“拒绝发生在审批/服务器调用前”以及“每次允许需单独确认”。两个 agent 各自的工具表是分开的内存 Map，用来验证会话隔离与 eager 注册刷新。
- `test/scene-policy-smoke.mjs`：直接调用 `normalizeSceneSetup` 校验策略规整（含严格数组/元素类型、拒绝嵌套数组与非法值并进入 `locked`），并通过 mock 宿主验证自定义场景的运行期行为：旧快照/旧 schema 不能绕过新场景、桥和 eager 调用前各自检查与确认、`allowed-once` 之外的结果拒绝、`ensureEager` 中途失败清理；同时覆盖封闭白名单与未知工具隐藏、原型名注入无效、browse/advanced 默认拒绝模型 `mcp_register` 且无审批/注册表变化、显式 opt-in 才放开、无许可服务器 `mcp_load` 在建连前被拒且不留标记、损坏策略文件进入 `locked` 且不能切换/加载/调用/注册、异步审批期间场景降级会取消已确认调用、模型注册在审批等待与试连等待期间降级均不保存、`mcp_load` 在连接等待期间降级会关闭连接并保持注册表与快照不变、自定义 `basic`/`full` 冲突时优先同名场景、恢复旧 eager 注册再次失败时错误如实报告且 `agent/pre-step` 可重试。审批桩的 `approvalMode` 可设为返回 Promise 的函数，用于模拟审批弹窗等待期间用户切场景；`test/fake-playwright.mjs` 支持可选 `FAKE_PLAYWRIGHT_START_DELAY_MS` 延迟初始化握手，用于构造加载竞态。
- `test/scene-pagination-smoke.mjs`：复用 mock 宿主和可配置的 `test/helpers/scene-fixture.mjs` 工具声明，验证大目录多页拼接无损、续读不触发重连/重载、非法和越界 cursor、换行优先与超长单行硬切、代理对不被切开、页脚和 9,000 字符上限。
- `test/scene-profile-smoke.mjs`：替换 `DSH_HOME`/`process.argv` 模拟 DSH Desktop 调用形状，校验 schema 默认值、显式优先、两种 `--profile` 写法、位置参数识别与越界/嵌套拒绝、回退 `web`；并以 loader 同形校验后的 Config 驱动真实 `apply()`，断言只整理隔离的 `desktop` 补丁（接管 `mcp-desktop-native`）且 `web` 补丁逐字节不变。
- `test/client-identity-smoke.mjs`：不启动宿主，以桩捕获 `window.__ModuleLoader__.load` 注册，再用桩 `require("react")` 调用插件工厂；断言模块注册 id 与 Cordis `name` 都等于 `package.json` 的包名，且 `inject` 为 `["slots"]`、`apply` 为函数，防止客户端因沿用旧包名在 DSH 0.4 被重复挂载。

前三个场景测试共用 `test/helpers/scene-harness.mjs`；它们不能替代真实 DSH 宿主或 Playwright 集成测试，也不能替代真实 LLM 的自主选择验证。

## 工程化与发布边界

- `scripts/verify.mjs` 是本地与 CI 共用的显式测试入口：`syntax` 动态检查 JS/MJS 语法，`baseline` 固定上游 16 个测试文件，`scenes` 固定四个场景回归，`compat` 运行客户端身份回归，默认全部跑完并返回非零退出码。
- `scripts/check-package.mjs` 校验 `package.json` 元数据、`files` 白名单与 `exports` 对应文件存在；所有 `lib/*.js` 与 `client/client.js` 必须在发布白名单内，测试、工具脚本、CI 与 `node_modules` 不得混入。
- `pnpm-lock.yaml` 纳入版本控制，CI 以 `--frozen-lockfile` 安装，并运行 Ubuntu / Windows × Node 22 / 24 矩阵。`test/e2e-playwright.mjs` 需要真实运行时，不纳入默认 CI 清单。
- 发布只由版本 tag 触发：`publish.yml` 先校验 `v<tag>` 与 `package.json` 版本一致，再运行完整 `pnpm test`；npm 上该版本已存在时跳过，不重发；新版本走 `next` 预发布与 provenance。本地仓库版本 `0.1.0-scene.6` 是本地候选，未发布/未推送；发布仍需维护者显式授权与推送 tag。
