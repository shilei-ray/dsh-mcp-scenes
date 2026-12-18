# MCP 场景实验：设计与边界

> 本文件只描述本地 fork 的新增部分。上游完整设计文档不在本次最小实验副本中；行为与使用说明先看仓库根的 `README.scenes.md`。

## 数据与策略

- 启动时 `apply` 读取 `<dataDir>/scenes.json`，经 `normalizeSceneSetup` 规整为 `{ defaultScene, scenes: { [name]: { label, description, allow, confirm } } }`。缺文件用 `DEFAULT_SCENE_SETUP`；JSON 或结构无效时记录警告并回退默认策略。
- 每条策略是一个或多个 `服务器/原始工具名` 模式。`server/*` 匹配该服务器全部工具；`*` 和 `*/*` 匹配全部；其余按完整字符串相等。工具必须命中 `allow` 才可能可见；`confirm` 单独存在不会授予可见性。
- 原生 `entry.disabledTools` 仍是第一层黑名单：先过滤禁用，再按场景过滤。
- `liveSessions` 里每个 agent 对应一个运行会话。新会话 `scene = sceneSetup.defaultScene`；运行中切场景改该会话的 `scene`，不写注册表、不写其他会话、不跨 DSH 重启持久化。

## 模型面与执行边界

1. `mcp_load` 的模型清单、pre-step 的 `mcp-catalog` 文本都经过 `toolsInScene(session, entry, tools)`。目录仍使用原 `plugin:dsh-skill-mcp-manager` source kind，保证旧目录判等/替换兼容，不新增迁移格式。
   - `mcp_load` 返回给模型的原始文本可能被宿主截到 12,000 字符，因此先渲染同一份场景过滤结果，再按 9,000 字符上限分页；预留页脚空间，优先在完整行后换页。页脚给出字符总数和下一次调用（`peek:true` + 不透明递增整数 `cursor`）。`cursor` 非 0/缺失即续读，直接读取同一会话快照或活跃连接，不调用 `dispose`/`ensureConnected`，不重载。拼接各页正文得到完整原文本。隔离 rc.4 真机实测：debug 18 个工具完整文本 14,034 字符，两页 8,639 / 5,569；advanced 25 个工具完整文本 18,309 字符，三页 8,811 / 8,450 / 1,401；按字符偏移拼接还原到声明总长，越界 cursor 报错。
2. `mcp_call` 先场景准入，再确认，再进入原 `callTool`。被场景拒绝时不会弹审批，也不会向服务器发 `tools/call`。
3. `eager` 的原生注册集合也经过 `toolsInScene`；每次执行在禁用检查后再次做场景检查与必要确认。因此注册后即使模型留着旧 schema，也不能越过新场景。注册键追加 `::scene=<name>`，切换会重新注册并使旧 disposer 清理多余工具。
4. `approveSceneRisk` 只接受精确 `allowed-once`。没有审批服务、用户拒绝或返回其他结果都抛错，不发送工具调用。
5. `/mcp-scene` 是用户命令，不是模型工具。空输入/`status`/`list` 返回各场景在当前已发现工具中的数量；参数无效时不改变状态。切换 eager 注册失败则恢复旧场景并尽力重建旧注册。

## 已知边界

- 这是执行准入和工具可见性控制，不是历史擦除、浏览器沙箱、数据防泄漏或对恶意插件的隔离。模型已经看过的工具说明仍在对话历史里。
- `browse` 的点击、输入等会产生真实外部副作用，不等于只读。`advanced` 默认允许 `*`，所以其他 MCP 服务器也可在那里出现；默认只对六个 Playwright 高风险名称逐次确认。
- `on-demand` 已加载的连接不因场景切换断开；服务器仍可能已运行。工具发现快照属于会话连接，不是每个场景各起一个进程。
- 默认名单绑定 `playwright` 的现有 25 个工具名；真实上游若改名/增删工具，需重看 `scenes.json`。行为测试用本地夹具；真实 DSH rc.4 + 真 Playwright 已做隔离验收，见 `D:\ai\mcp-scenes-lab\real-trial\VALIDATION-2026-12-18.md`，未做真实 LLM 自主决策测试，也未切换正式环境。
- 无场景管理 UI；控制入口只有命令与启动时 JSON。`/mcp-scene` 文案仍写默认三个场景名，即使配置已改名。

## 隔离测试桩

`test/scene-smoke.mjs` 在导入模块前设置临时 `DSH_HOME`，用 mock ctx 加载真实插件代码；通过真实 MCP SDK stdio 客户端连接 `test/fake-playwright.mjs`。审批桩记录所有请求，因此可断言“拒绝发生在审批/服务器调用前”以及“每次允许需单独确认”。两个 agent 各自的工具表是分开的内存 Map，用来验证会话隔离与 eager 注册刷新。它不能替代真实 DSH 宿主或 Playwright 集成测试。
