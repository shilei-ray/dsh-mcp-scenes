# MCP 场景实验：设计与边界

> 本文件只描述本地 fork 的新增部分。上游 `dsh-skill-mcp-manager@1.3.0` 的完整设计已恢复到 [`DESIGN.zh.md`](DESIGN.zh.md)；行为与使用说明先看仓库根的 [`README.scenes.md`](../README.scenes.md)，基线验证记录见 [`专题/scene-1.3.0-baseline-validation.md`](专题/scene-1.3.0-baseline-validation.md)。

## 数据与策略

- 启动时 `apply` 读取 `<dataDir>/scenes.json`，经 `normalizeSceneSetup` 规整为 `{ defaultScene, scenes: { [name]: { label, description, allow, confirm } } }`。缺文件用 `DEFAULT_SCENE_SETUP`；JSON 或结构无效时记录警告并回退默认策略。
- profile 定位：`Config.profile` 默认空字符串，**不是**直接写死 `web`。`resolveProfile` 优先采用显式非空配置；否则依次扫描 `--profile <name>` / `--profile=<name>`，再识别 DSH Desktop 宿主实际传入的 `<DSH_HOME>/profiles/<name>` 位置参数（只接受 `profiles` 根目录的直接子目录，拒绝嵌套、越界和普通参数），最终回退 `web`。因此 bundle 挂载时即使 DSH loader 已物化 schema 默认值，`apply()` 仍按宿主真实传入的 profile（`reconcile`、状态、`prepare-uninstall`、审计哨兵）工作；显式配置仍可覆盖。
- 每条策略是一个或多个 `服务器/原始工具名` 模式。`server/*` 匹配该服务器全部工具；`*` 和 `*/*` 匹配全部；其余按完整字符串相等。工具必须命中 `allow` 才可能可见；`confirm` 单独存在不会授予可见性。
- 原生 `entry.disabledTools` 仍是第一层黑名单：先过滤禁用，再按场景过滤。
- `liveSessions` 里每个 agent 对应一个运行会话。新会话 `scene = sceneSetup.defaultScene`；运行中切场景改该会话的 `scene`，不写注册表、不写其他会话、不跨 DSH 重启持久化。

## 模型面与执行边界

1. `mcp_load` 的模型清单、pre-step 的 `mcp-catalog` 文本都经过 `toolsInScene(session, entry, tools)`。目录仍使用原 `plugin:dsh-skill-mcp-manager` source kind，保证旧目录判等/替换兼容，不新增迁移格式。
   - `mcp_load` 返回给模型的原始文本可能被宿主截到 12,000 字符，因此先渲染同一份场景过滤结果，再按 9,000 字符上限分页；预留页脚空间，优先在完整行后换页。页脚给出字符总数和下一次调用（`peek:true` + 不透明递增整数 `cursor`）。长度与 `cursor` 都是 JS 字符串的 UTF-16 码元偏移；遇到没有换行可断的超长单行必须硬切时，若切点在代理对中间则退 1 个码元，保证不把 emoji 等非 BMP 字符拆成两个孤立代理项。页脚仍计入 9,000 上限。`cursor` 非 0 且非缺失即续读，直接读取同一会话的活跃连接（无连接时读快照），不调用 `dispose`/`ensureConnected`，不重载；`cursor: 0` 且未 `peek` 等同从头加载。拼接各页正文得到完整原文本。隔离 rc.4 对 `scene.1` 真机实测：debug 18 个工具完整文本 14,034 字符，两页 8,639 / 5,569；advanced 25 个工具完整文本 18,309 字符，三页 8,811 / 8,450 / 1,401；按字符偏移拼接还原到声明总长，越界 cursor 报错。`scene.2` 在同一隔离 rc.4 环境用真实 Playwright + 本地脚本模型复跑：browse 14 工具全文 10,372 字符（原始返回 8,497 / 2,049），debug 与 advanced 全文和 `scene.1` 逐字一致，越界 `cursor:999999` 仍报同一错误；真实 Playwright MCP 子进程 PID 在 `peek` 前后不变，而 fresh load 会换成新 PID。真实返回页均在换行处切分；`scene.2` 新增的代理对保护只在隔离单测中构造硬切场景验证，未在真机触发。
2. `mcp_call` 先场景准入，再确认，再进入原 `callTool`。被场景拒绝时不会弹审批，也不会向服务器发 `tools/call`。
3. `eager` 的原生注册集合也经过 `toolsInScene`；每次执行在禁用检查后再次做场景检查与必要确认。因此注册后即使模型留着旧 schema，也不能越过新场景。注册键追加 `::scene=<name>`，切换会重新注册并使旧 disposer 清理多余工具。`ensureEager` 在注册循环开始前先把本次 `disposers` 登记到会话映射；任一工具注册抛错时，立即逐个释放本次已注册的工具并删除该映射再抛出。这样注册失败不会留下半套新场景原生工具，`switchScene` 的 catch 可以恢复旧场景并重建旧注册。
4. `approveSceneRisk` 只接受精确 `allowed-once`。没有审批服务、用户拒绝或返回其他结果都抛错，不发送工具调用。
5. `/mcp-scene` 是用户命令，不是模型工具。空输入/`status`/`list` 返回各场景在当前已发现工具中的数量；参数无效时不改变状态，错误里列出配置中的可用场景名。状态栏的切换提示、无效参数错误和命令描述里的可选场景名都从当前 `sceneSetup.scenes` 动态生成（默认仍显示 browse/debug/advanced）。切换 eager 注册失败则恢复旧场景并尽力重建旧注册。

## 已知边界

- 这是执行准入和工具可见性控制，不是历史擦除、浏览器沙箱、数据防泄漏或对恶意插件的隔离。模型已经看过的工具说明仍在对话历史里。
- `browse` 的点击、输入等会产生真实外部副作用，不等于只读。`advanced` 默认允许 `*`，所以其他 MCP 服务器也可在那里出现；默认只对六个 Playwright 高风险名称逐次确认。
- `on-demand` 已加载的连接不因场景切换断开；服务器仍可能已运行。工具发现快照属于会话连接，不是每个场景各起一个进程。
- 默认名单绑定 `playwright` 的现有 25 个工具名；真实上游若改名/增删工具，需重看 `scenes.json`。行为测试用本地夹具；真实 DSH `0.3.0-rc.4` + 真 Playwright 的隔离验收见 [`scene.2` 真机复跑记录](https://github.com/shilei-ray/dsh-mcp-scenes/blob/main/docs/专题/scene.2-rc.4-real-rerun-2026-12-18.md) 与 [`scene.3` 切换记录](https://github.com/shilei-ray/dsh-mcp-scenes/blob/main/docs/专题/scene.3-desktop-switch-2026-12-18.md)。`scene.2` 装入正式 `desktop` 暴露出的 profile 定位缺陷由 `scene.3` 修复。未做真实 LLM 自主决策测试；高风险工具逐个实弹仍未重做。
- 无场景图形管理 UI；控制入口只有 `/mcp-scene` 命令与启动时读取的 `scenes.json`。自定义场景名会出现在状态提示、错误和命令描述中；策略文件和可用工具集变化仍需重载/重启。

## 隔离测试桩

四层隔离测试：

- `test/scene-smoke.mjs`：在导入模块前设置临时 `DSH_HOME`，用 mock ctx 加载真实插件代码；通过真实 MCP SDK stdio 客户端连接 `test/fake-playwright.mjs`。审批桩记录所有请求，因此可断言“拒绝发生在审批/服务器调用前”以及“每次允许需单独确认”。两个 agent 各自的工具表是分开的内存 Map，用来验证会话隔离与 eager 注册刷新。
- `test/scene-policy-smoke.mjs`：直接调用 `normalizeSceneSetup` 校验策略规整，并通过 mock 宿主验证自定义场景的运行期行为：旧快照/旧 schema 不能绕过新场景、桥和 eager 调用前各自检查与确认、`allowed-once` 之外的结果拒绝、`ensureEager` 中途失败清理。
- `test/scene-pagination-smoke.mjs`：复用 mock 宿主和可配置的 `test/helpers/scene-fixture.mjs` 工具声明，验证大目录多页拼接无损、续读不触发重连/重载、非法和越界 cursor、换行优先与超长单行硬切、代理对不被切开、页脚和 9,000 字符上限。
- `test/scene-profile-smoke.mjs`：替换 `DSH_HOME`/`process.argv` 模拟 DSH Desktop 调用形状，校验 schema 默认值、显式优先、两种 `--profile` 写法、位置参数识别与越界/嵌套拒绝、回退 `web`；并以 loader 同形校验后的 Config 驱动真实 `apply()`，断言只整理隔离的 `desktop` 补丁（接管 `mcp-desktop-native`）且 `web` 补丁逐字节不变。

前三个场景测试共用 `test/helpers/scene-harness.mjs`；它们不能替代真实 DSH 宿主或 Playwright 集成测试，也不能替代真实 LLM 的自主选择验证。
