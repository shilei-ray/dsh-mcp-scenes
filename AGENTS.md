# AGENTS — dsh-skill-mcp-manager 开发维护指南

> **公开场景分支（2026-12-19）**：仓库版本 `dsh-mcp-scenes@0.1.0-scene.6`（本地候选，未发布/未推送），基于 `dsh-skill-mcp-manager@1.3.0`。本仓库是 `github.com/shilei-ray/dsh-mcp-scenes`（公开 fork），npm 包名 `dsh-mcp-scenes`，预发布走 `next` 标签；下文面向上游 `dsh-skill-mcp-manager` 的发布流程仅说明 fork 后的同步与发版约定，**不得向上游仓库推送或发布上游包名**。两个插件注册同名 `mcp_*` 工具且接管同一批配置，不能并行启用。新增的默认策略、会话状态、审批边界见 `README.scenes.md` 与 `docs/DESIGN.scenes.zh.md`；四层隔离行为测试是 `node test/scene-smoke.mjs`（19）、`node test/scene-policy-smoke.mjs`（25）、`node test/scene-pagination-smoke.mjs`（7）、`node test/scene-profile-smoke.mjs`（20，mock 宿主 + 本地 stdio 夹具）；客户端身份回归是 `node test/client-identity-smoke.mjs`（1，校验注册 id 与 Cordis `name` 同包名一致）。上游 1.3.0 发布基线 16 项记录见 `docs/专题/scene-1.3.0-baseline-validation.md`。`scene.4` 加固默认策略：内置 `advanced` 只开放已知的 25 个 Playwright 工具（封闭白名单，不再 `allow:["*"]`）；模型工具调用 `mcp_register` 默认拒绝（场景需显式 `allowModelRegistration:true`），拒绝发生在保存/审批/试连前；无许可服务器的 `mcp_load` 在建连前拒绝；场景查找防原型名注入。`scene.5` 再加 fail-closed 与竞态收口：`scenes.json` 存在但不可读、无效或 `allow`/`confirm` 类型错误时进入拒绝全部 MCP 工具的 `locked` 场景；异步审批获得 `allowed-once` 后、执行前再次按当前会话场景检查，审批期间降级会取消调用；模型 `mcp_register` 在审批后/试连后写入前复查，`mcp_load` 在关闭旧连接/建连/拉取快照后复查，降级会取消并清理新建连接与内存元数据，不写注册表；eager 切换回滚再次失败会如实报错并保留重试；同名自定义 `basic`/`full` 优先于别名；`allow`/`confirm` 必须是字符串数组。`scene.6` 修复 DSH 0.4 客户端模块身份不一致：`client/client.js` 的模块注册 id 与 Cordis `name` 统一为包名 `dsh-mcp-scenes`，保留既有 source kind、Web Storage 键与 CSS tag 兼容。统一验证入口 `pnpm test`（`scripts/verify.mjs` + `scripts/check-package.mjs`），默认覆盖语法、上游 16 项、场景 71 checks、客户端身份 1 check 与 npm 发布面检查；真实 LLM 自主选择已在隔离 `web` profile 用真实 `kimi-k3` 完成默认 `browse` 一次正向验收（见 `docs/专题/scene.4-real-llm-autonomy-2026-12-19.md`）；六个高风险工具已在隔离 `web` profile 用本地脚本队列模型 + 真实 DSH rc.4 + 真 Playwright MCP + 真实审批 UI 完成一次新进程正向验收（见 `docs/专题/scene.4-high-risk-isolated-acceptance-2026-12-19.md`，不是真实 LLM 自主决策），真实模型在 `debug`/`advanced` 的自主选择与拒绝对抗、完整管理 UI 仍未重做；升级/卸载/回滚已在隔离 `drill` profile 用本地 tgz 演练（见 `docs/专题/scene.4-lifecycle-isolated-drill-2026-12-19.md`），未改正式 profile。历史 `scene.1`/`scene.2`/`scene.3` 真机记录仍保留在 `docs/专题/` 与 `README.scenes.md`，不重做正式切换。`mcp_load` 将场景过滤后的定义按 9,000 字符分页，页脚 `cursor` 续读不重载，硬切时保护 UTF-16 代理对。

面向未来 AI / 人类开发者。改代码前先读这份文件 + `docs/DESIGN.zh.md`（程序架构）+ `docs/HANDOFF.md`（交接）+ `IDEAS.md`（未实现想法）。

## 项目是什么

**能力库 (Capability)** —— DeepSeek Harness 宿主级插件，把 **Skill 与 MCP 服务器**变成"可视、可管、可注入"的统一目录。

- **MCP**：三档（eager 原生注册 / on-demand 桥 / disabled），模型工具面三件套 `mcp_register` / `mcp_load(peek)` / `mcp_call`，pre-step `mcp-catalog` 注入，boot 导入并接管原生 `dsh-mcp-client` 条目。
- **Skill**：递归扫描 `customRecursiveDirs`（任意深度只认 `<dir>/SKILL.md`，避免把SKILL下的reference或其他文档也扫进去），`customExcludeDirs` 排除指定目录整棵子树（包含与排除互不冲突、排除优先），frontmatter 启停、跨平台删除、系统编辑器打开、shipped 只读护栏。

## 目录结构

```
lib/index.js    宿主主模块：MCP 三件套、连接/快照、导入接管、reconcile、预热、catalog 注入、UI RPC handlers
lib/mcp-result.js MCP 工具结果投影：与 dsh-mcp-client 相同的正文、图片准入和 structuredContent
lib/stdio-transport.js 自建 stdio 传输层（ResilientStdioTransport）：线协议与 SDK 一致，超限响应合成为 JSON-RPC 错误而不断连
lib/child-env.js 本地工具的环境：密钥与 DSH_ 不继承，$NAME 整段展开
lib/skill.js    递归 skill provider + frontmatter 编辑（setDisableModelInvocation）
lib/ui.js       HTTP 路由 + /skills /mcp 命令 + 跨平台 open/trash + 密钥打码 + entryView + 浏览器主机名检查
lib/session-audit.js 历史会话审核（一次性，只读）：切帧 + 逐帧解码检出旧版 source，唯一写入是插件自己的 session-audit.json
client/client.js 浏览器端（__ModuleLoader__.load 单文件 bundle，纯 JS React）
tools/repair-legacy-sessions.mjs 历史会话的一次性修复脚本：仓库里只此一份，issue #2 指向它；**不随 npm 包发布**（.npmignore 排除），只能从 GitHub 取
test/*.mjs      单元/冒烟测试（发布基线见下方显式清单；e2e-playwright.mjs 需真实运行时，不属于发布基线；fork 另有 scene-smoke / scene-policy-smoke / scene-pagination-smoke / scene-profile-smoke，辅助在 test/helpers/）
scripts/verify.mjs 跨平台显式验证入口（syntax/baseline/scenes/all）；scripts/check-package.mjs 发布白名单与 exports 静态检查
.github/workflows/ci.yml  push/PR 的 Ubuntu/Windows × Node 22/24 验证矩阵；publish.yml 只由版本 tag 触发，校验 tag 与版本一致后再测试/发布
IDEAS.md        未实现想法
CHANGELOG.md    已实现变更日志（最新在最上）
docs/           程序架构（DESIGN.zh.md、fork 的 DESIGN.scenes.zh.md）、交接（HANDOFF.md）、截图；专题见 docs/专题/（含基线验证 scene-1.3.0-baseline-validation.md；已实现：安全与正确性改动-2026-09-24；已归档：按会话隔离MCP实例-2026-08-31-已归档）
```

## 文档维护

- **未实现的想法**只记入 `IDEAS.md`：写用户原话与原意，标未定/需确认项；不要把实现方案写进去。
- **已实现后**：从 `IDEAS.md` 移除该条，记入 `CHANGELOG.md`（最新一节放在文件最上），并同步更新 `docs/DESIGN.zh.md`（程序架构：行为、注入、数据流、已定决策）。本文件里被改动触及的约定、测试清单、目录结构一并改。
- 不要把已落地内容留在 `IDEAS.md`，也不要只改代码不改架构文档。

## 架构

### Host ↔ Client

- 插件是**打包插件**（非 cordis 动态插件）：Host 走 `lib/index.js`，Client 走 `dsh.client` 声明的 `client/client.js`（`__ModuleLoader__.load({id, factory})` 格式，`require("react")`）。
- **RPC = 同源 HTTP 路由**：Host 用 `ctx.webServer.register({kind:"exact", path, handler})`，Client 用 `fetch("/skill-mcp-manager/...")`。
  - `webServer` 是**惰性注册**的服务：必须用 `ctx.inject(["webServer"], (hostCtx) => ...)` 等待，不能同步 `ctx.get("webServer")`（会取到 undefined，路由不注册 → 浏览器拿到 SPA fallback 而非 JSON）。
  - `webServer.register` 对重复 `(kind, path)` 抛错：**GET 和 POST 不能各注册一条同 path 路由**，要合并成一条、handler 内按 `request.method` 分发（见 `/settings` 的实现）。
- 浏览器发起的路由（请求带 `Origin`）无论读还是写，都要同源，并且主机名是 localhost、本机名或 IP 字面量；局域网主机名走设置里的允许名单。**不带 `Origin` 的请求一律放行**：CSRF 威胁面只在带 `Origin` 的浏览器写请求上，新版 DSH Desktop 的转发层会删掉 `Origin`/`Host`，若仍按旧逻辑对无 Origin 的 POST 校验 `sameOrigin`（依赖 Origin）会必然 403，管理页所有写操作失效。`readJsonBody` 读 body，`sendJson` 统一 JSON 响应。

### 数据

- `~/.dsh/skill-mcp-manager/registry.json` —— MCP 注册表（权威）。
- `~/.dsh/skill-mcp-manager/settings.json` —— 插件设置（`customRecursiveDirs`、`customExcludeDirs`、`toolDescriptionMaxLength`、`stdioMaxBufferSizeMb`、`localCommandApproval`、`lanHostAllowlist`）。技能目录两项由 AI 直接改这个文件，不进 RPC 也不进设置页 UI；后两项只在设置页改，不进安装配置；`stdioMaxBufferSizeMb` 同样只在设置页改。
- `~/.dsh/profiles/<profile>/cordis.patch.yml` —— 被 reconcile 的 patch：全部 MCP 行收敛进托管块（`MANAGED_MARKER` 与 `MANAGED_END_MARKER` 之间），由注册表整体重生成，每条目一行 `disabled: true`。

### 每次启动顺序（lib/index.js 的 apply → startup）

1. `loadRegistry(dataDir)`
2. 读 settings.json（覆盖 `toolDescriptionMaxLength`、`stdioMaxBufferSizeMb`、`localCommandApproval`、`lanHostAllowlist`）
3. `reconcile()` —— 吸收 + 托管块整体重生成：扫描**整个补丁文件**的 dsh-mcp-client 行，未认领的按行 id 吸收进注册表；托管块由注册表整体重生成（每条目恰好一行、disabled、重复 id 拒绝写盘），托管块外被认领的原生行从原位置移除
4. `warmSnapshots()` —— 无缓存或 `metaFetchedAt` 为空的条目一次性试连、抓工具快照 + 服务器元信息后关闭，不留下运行实例
5. eager 实例改到各会话首次 `agent/pre-step` 时在该会话 `agent.ctx` 上启动

## 关键设计决策（改动前务必遵守）

- **on-demand 桥 = 前缀零失效**：on-demand 条目不注册原生 schema，模型只看到 `mcp_load/mcp_call/mcp_register`。eager 才原生注册。
- **MCP 运行实例按会话隔离**：同一配置在每个 DSH 会话（含子代理）各自创建/销毁 stdio 子进程或 HTTP 连接。eager 工具注册到该会话的 `agent.ctx`，不写入 Host 全局工具表。配置（注册表、档位、黑名单、密钥、备注）仍全局共享。
- **名称语义**：`entry.name`（本地名）= 模型命名空间，必须 `[A-Za-z0-9_-]{1,32}`（拼进 `mcp__<name>__<tool>`）；`entry.serverName`（服务器自报名）= 只读元信息，来自 `serverInfo.name`，可与本地名不同。
- **本地 `description` 已删除**：描述完全来自服务器自报 `serverDescription`；`mcp_register` 无 `description` 参数。`notes` 是用户维护，永不被覆盖。
- **元信息字段**：`serverName / serverVersion / serverTitle / serverDescription / websiteUrl / instructions / capabilities / metaFetchedAt`，由 `applyServerMetadata(entry, connection)` 在连接时填充，只读。
- **接管 = 全量合并 + id 主键**：`cordis.patch.yml` 的 MCP 配置全部收敛进托管块，每次启动由注册表整体重生成（一个 MCP 一行、disabled；重复 loader id 拒绝写盘）。吸收按**行 id（systemEntryId）**对账，名字（serverName）不参与——改名、手写新行、serverName 漂移都不会产生重复条目或重复 id。吸收的行保留原始 config（`rawConfig`），`mcp_register` 修改后按字段模型重生成。
- **管理页 Skill 列表要带 preset scope**：内建 `dsh-skill-filesystem` 挂在 agent preset 层。`ctx.skills.list()` 不传 `scope` 只看全局层（本插件递归 provider）；AI 目录注入传 `scope: agent` 所以能看到 `~/.dsh/skills`。Host UI 用 `ctx.get("agentPresets")?.standingKeyFor()` 作为 scope。
- **shipped 技能只读**：路径含 `node_modules` 或 `app.asar` 的技能（如 cordis preset 的）只能查看/打开，禁止启停/删除（`isReadonlySkillPath`）。
- **托管块外零残留**：`reconcile` 只重写 `MANAGED_MARKER`…`MANAGED_END_MARKER` 之间的内容；托管块外被注册表认领的 dsh-mcp-client 行从原位置移除（空的 `- insert:` 块一并清理），未认领行原样保留，非 MCP 内容 byte-for-byte 保留。夹在中间的非 MCP 行挪到结束标记之后。旧文件只有起始标记时，起始之后能认出的 MCP 当中间、认不出的当后缀，并补上结束标记。写前 `.bak-<ts>` 备份，只留最近 5 份。
- **注入零双重标准（2026-09-07）**：任何注入到模型的消息，GUI「上下文注入」卡片展开后人类看到的就是模型收到的原文——插件注入**不声明宿主的结构化 form**（缺省/未知 form 由宿主 OpaqueBody 渲染模型正文原文），且 **source 不携带正文之外的冗余数据**（OpaqueBody 的 SourceFields 会显示 source 每个字段，携带 entries 会把同一信息渲染两遍）。source = `{kind:"plugin:dsh-skill-mcp-manager"}`（卡片来源标签就是这个 kind 原样显示，`kind` 本身在 SourceFields 里永远隐藏）。
- **注入 source 只用内核已认识的形状（2026-09-11 事故、2026-09-28 事故教训）**：released 迁移边用**封闭集合**审计 message source——v2→v3 的 `SOURCE_KINDS` 只认 15 个内置 kind，v0→v1 的 `pluginSourceValue` 对 `plugin` 源只放行 `{kind, plugin}` + `form`/`sections`/`summary`；自定义 kind 或 `digest` 成员会让**历史日志在下一次格式换代时整体打不开**（本机 552/574 个 v0 会话因此失效；v3 新会话却一切正常，因为 v3 读写不审计 kind）。**反向的坑在 v4**：会话格式 v4 的**写入端**废弃了裸 `kind:"plugin"` + `plugin` 组合，`dsh-session-format-v3-to-v4` 的 `source()` 只收非空且不等于 `"plugin"` 的 kind，命中即抛 `format v4 message requires a producer-owned source kind`——2026-09-28 升级到内核 0.1.7-rc.2 后，本插件每轮注入的目录消息因此在 `encodeEvent` 落盘时被拒，**每一轮对话都失败**。现在的形状是生产者自有 kind `plugin:<插件名>`，它同时是内核 v3→v4 边对未登记第三方插件名的回退产物（`producerKind()` → `` `plugin:${plugin}` ``；`RENAMED_PRODUCERS` / `RELEASED_SAME_NAME_PRODUCERS` 里没有本插件），所以旧日志迁移后与新写入逐字相同。改动 kind 前先确认这两条边：迁移边吃 `{kind:"plugin", plugin}`，v4 写入端只吃 `plugin:<名>`。
- **目录注入按正文判等 + eventAt 倒序**：entries 投影（name/tier/description/notes/启用工具 name+description）唯一决定模型可见正文；该正文已随消息 content 持久化，故不再另存 digest（source 只有 `kind` 一个成员，也没有放 digest 的位置）。可见性判定用 `session.eventAt` 倒序遍历持久日志、取 surface 上仍可见的最新一条本插件目录消息，把它的正文与此刻渲染的正文**逐字比对**，判据只看 `source.kind`（宿主 Session 无 `events` 属性——公开 API 是 `eventAt`/`seq`/`snapshotEvents`，不要读 `session.events`；source 不是本插件归属、或正文缺失/损坏的记录视为「非本插件目录」）。正文变了才重新注入（追加替换，不改历史）；是否已注入看会话 surface 上可见的目录消息（对齐内建 `skill-catalog`），不要用进程内 WeakMap：压缩会把旧目录移出 surface，正文未变也必须重注。测试 mock 必须模拟真机 Session 形状（`seq` + `eventAt` + `surface.nodes`）并回写**完整 message（content + source）**，不要模拟 `session.events`，也不要只回写 source。
- **MCP 单工具禁用 = 黑名单 + 双调用边界**：`entry.disabledTools` 保存原始工具名，新工具默认启用；禁用工具从 eager 注册、目录和 `mcp_load` 隐藏，但安全保证来自 eager `execute` 与 `mcp_call` 在 `tools/call` 前再次拒绝。`mcp_register` 不提供黑名单修改参数，只有管理 UI 可改。已开始的调用不强制中断。
- **MCP 工具结果与宿主 `dsh-mcp-client` 同一套投影**：eager 和 `mcp_call` 的返回值保留原始 `content` / `structuredContent`；模型正文由 `render` 加 `finalizeContent` 生成。图片只按宿主的格式、模型输入和附件库准入后交出去，文案不另写。`mcp_register` / `mcp_load` 仍只回文本。实现在 `lib/mcp-result.js`。
- **mcp_call 参数形状守卫 + 错误上下文**：`mcp_call` 入口运行时校验 `tool`（非空字符串）与 `args`（对象或省略），报错附正确形状，**只报错不自动解包**；工具调用失败（协议错误与 `isError` 结果两类）的错误消息统一附加 server/tool 与实参 JSON（协议错误另附 inputSchema，各截断 2000 字符），桥与 eager `execute` 共用此实现。**真机实测（2026-09-07）**：DSH 宿主会对 `required` 违例调用先清洗参数，真实环境下守卫主要走"缺 tool"分支，嵌套形状识别是防御性冗余（mock 直调 handler 可达）；不要假设宿主会替插件做参数校验。
- **stdio 超限响应优雅拒绝，不自设天花板**：SDK 的 `StdioClientTransport` 在单条消息超过读缓冲上限（默认 10 MiB）时抛错并 close——一个发大响应的服务器让整条连接报废、所有在途调用死成 `-32000 Connection closed`。本插件所有 stdio 连接改用 `lib/stdio-transport.js`（`ResilientStdioTransport`，线协议与 SDK 逐字一致）：超限消息只留前 1 KB 恢复 JSON-RPC id，其余字节计数排空到帧换行（内存峰值是上限而非消息大小，流保持对齐），再向协议层喂一条合成 JSON-RPC 错误响应（`-32603`，`data: {received, limit}`，文案提示可调大 `stdioMaxBufferSizeMb` 后重新 `mcp_load`）——恰好那次调用拿到结构化报错，连接与子进程存活。通知（带 `method`）与 id 恢复失败的消息丢弃不回复。设置 `stdioMaxBufferSizeMb`（settings.json，正整数 MB，null = SDK 默认）**不设天花板——对齐 SDK 官方语义**（官方 `maxBufferSize` 是无校验的自由数值），只在管理页改，仅作用于 stdio 条目，对之后 `mcp_load` 的连接生效。治标定位：服务端仍应做单笔响应总量控制；DSH 原生 `dsh-mcp-client` 通道不经本插件、不受保护。**维护约定（fork 漂移是本方案的主要长期成本）**：升级 `@modelcontextprotocol/sdk` 时须人工 diff 官方 `dist/esm/client/stdio.js` 与本副本——副本只抄 SDK 1.30.0 的 stdio 实现，官方后续修 bug 或改行为不会自动跟过来；契约验证靠 `test/stdio-transport-smoke.mjs` 的 e2e 节（真 SDK Client + 真 spawn 全流程，SDK 侧接口变化会直接红），改传输层后须在真实终端跑一次该节（沙箱内 spawn EPERM 自动跳过，勿把「跳过」当「通过」）。
- **不声明 `@deepseek-ai/dsh-*` peer，宿主版本门控永不拦截**（2026-10-03）：宿主启动门控（`dsh-app-boot` 的 `evaluatePluginCompatibility`）对 `peerDependencies` 里每个 `@deepseek-ai/dsh-*` 条目做 `semver.satisfies(runtime, range, {includePrerelease:true})`，范围外即判「与当前 dsh 不兼容」，安装/加载全被拒。宿主 rc 迭代快，任何具体范围都会在下次跨界时把明明可用的插件挡死（1.2.0→1.2.1 实际发生过）。本插件 import 的宿主 API 面很小且稳（`dsh-llm` 的 `createUserMessage`、`dsh-tools` 的 `assertSupportedJsonSchema`、可选的 `dsh-subprocess` `scrubbedParentEnv`），**peerDependencies 里不放任何 `@deepseek-ai/dsh-*` 条目；真不兼容以运行时报错暴露**。开发/测试需要的 dsh 包放 `devDependencies`（门控不查 devDeps）。`@deepseek-ai/cordis`、`@deepseek-ai/schemastery`、`react` 不在门控检查范围，可留 peer。

## 编码约定

- **纯 JavaScript**：Host 与 Client 都不经过 TS/JSX/bundler 转换。Client 用 `React.createElement(...)`，**禁止 JSX / TypeScript / import / require**（client.js 里唯一的外部依赖是 `require("react")`）。
- 模块为 ESM（`type: module`）。
- 错误处理：handler 抛错 → 路由层统一 `400 {ok:false,error}`；拒绝/校验失败用 `throw`，不用返回 `{ok:false}` 的 200。

## 开发 / 测试 / 安装

```bash
# 依赖（锁文件已纳入版本控制，CI 使用 --frozen-lockfile）
pnpm install --frozen-lockfile

# 统一验证入口（本地与 CI 共用；测试显式清单在 scripts/verify.mjs）
pnpm test                 # 语法 + 上游 16 项 + 场景四组 + 客户端身份 + 包检查
pnpm test:syntax
pnpm test:baseline
pnpm test:scenes
pnpm test:compat
pnpm test:package
pnpm test:e2e             # 需真实 DSH 运行时与浏览器，不在默认 CI 中

# 单独跑场景回归（前面 16 项按 fork 的测试前置运行）
node test/scene-smoke.mjs          # 场景冒烟：可见性/审批/会话隔离/eager 刷新/显式模型注册（19 checks）
node test/scene-policy-smoke.mjs   # 自定义策略严格校验/旧快照与旧 schema 绕过/默认拒模型注册/加载边界/封闭白名单/原型注入/无效策略锁定/审批、试连与加载竞态/回滚二次失败/别名优先同名（25 checks）
node test/scene-pagination-smoke.mjs # mcp_load 分页、续读不重载、非法 cursor、UTF-16 代理对（7 checks）
node test/scene-profile-smoke.mjs  # profile 定位：schema 默认自动、flag/位置参数/拒绝/回退、隔离 apply 只动目标 profile（20 checks）
node test/client-identity-smoke.mjs # 客户端模块注册 id / Cordis name 与包名一致（1 check）

# 装进目标 profile（web / desktop 按需选择）—— 单源切换约定：同一时间只装一种形态，日常 npm 托管，开发时临时切 link:、开发完切回，切换后重启 DSH
# 日常默认 npm 托管的理由：宿主内核升级后本机行为 = 普通用户行为，插件挂了才需要修补代码
# 切换优先走 DSH 插件管理器；shell 里的 pnpm 版本较旧（store v10），直接 add 会与 profile 的 store v11 冲突被拒
# link: 形态教训（2026-11-09）：仓库 node_modules 里锁死的旧版 dev 依赖副本会在宿主内核升级后劈叉——dsh-tools@0.1.0-rc.6 向新 dsh-llm 要已删除的 CallId 导致插件无法加载；因此仓库内 @deepseek-ai/dsh-* 按当前宿主内核精确 pin，宿主升级后需同步更新
cd ~/.dsh/profiles/<目标profile>
pnpm add "dsh-mcp-scenes@<精确版本>"                  # 托管模式（日常发布形态）
pnpm add "link:<本仓库绝对路径>"                       # link: 开发模式（改源码后重启 DSH 即生效）
# 每次切换后用 node_modules 里 package.json 的版本 + LinkType（Junction 即 link:）核对实际形态
# 然后重启 DSH
```

## 发布（fork 的 GitHub ↔ npm 必须同步）

以下流程只针对 `shilei-ray/dsh-mcp-scenes` 与 npm 包 `dsh-mcp-scenes`，**不要操作上游 `alone-tree/dsh-skill-mcp-manager`**。

- **版本号必须一致**：`package.json` 的 `version` 与 Git tag 相同（当前本地候选 `0.1.0-scene.6` / `v0.1.0-scene.6`，未发布/未推送）；npm 同一版本号**不能重复发布**。预发布使用 npm dist-tag `next`，稳定版才发 `latest`。**未经主人明确授权不推送、不发布、不改 dist-tag、不重发已有版本。**
- **为什么 npm 不能漏**：DSH 市场与托管安装从 npm registry 取包，并要求已发布且版本号精确；只更新 GitHub 而不发 npm，用户装不到。
- **发布认证**：npm 包建好后，在 npmjs.com 的 `dsh-mcp-scenes` 包设置里配置 Trusted Publisher（GitHub 仓库 `shilei-ray/dsh-mcp-scenes`，工作流文件名 `publish.yml`）。首次发布可由维护者本地登录后执行 `pnpm publish --access public --tag next`（本地首发的这一版不带 provenance）；**不要把 token 写进仓库或交给第三方**。
- **自动发布工作流**：`.github/workflows/publish.yml` 在推送 `v*.*.*` tag 时先校验 tag（去掉 `v`）与 `package.json` 版本一致，再执行 `pnpm test`（语法、上游 16 项、场景回归、包检查）；若该版本尚未发布，再执行 `npm publish --provenance --access public --tag next`。已由维护者本地首发的版本，tag 工作流会验证通过后跳过发布，便于复用 tag/重跑而不报版本冲突。测试必须显式列出，不要用 `node test/*.mjs`（`e2e-playwright.mjs` 需要真实运行时，不纳入）。CI 另见 `.github/workflows/ci.yml`。
- **流程（每次发版）**：
  1. 修改 `package.json` 的 `version` 与 `CHANGELOG.md`
  2. 运行 `pnpm test`（语法、上游 16 项基线、四个场景回归、客户端身份与包检查）
  3. 提交并推送 `main`（`git push origin main`）
  4. 创建并推送同名 tag（`git tag vX.Y.Z && git push origin vX.Y.Z`）
  5. 等待 GitHub Actions 成功，并确认 `https://registry.npmjs.org/dsh-mcp-scenes` 返回该精确版本，`dist-tags` 指向正确通道
- **不要混淆**：上游 `alone-tree/dsh-skill-mcp-manager` 的 Trusted Publisher、npm 包与远端仓库与本 fork 无关；本仓库的 `upstream` remote 仅用于只读对照。

## 常见坑

- **启动看门狗约 120 秒：`apply()` 里既不能 `await` 慢操作，也不能用短延时定时器绕开**（2026-09-14 两次把 DSH 打进安全模式）：桌面端 host 对 `host-boot` 阶段有约 123 秒看门狗（实测 `lifecycle-events/startup.jsonl` 的 `stage.failed durationMs=123058`），超时即判失败进安全模式。插件的 `apply()` 发生在**启动早期**，所以"`await` 进 `apply()`"和"`setTimeout(8000)` 之后跑"**都落在这个窗口里**——本插件的一次 30–136 秒历史会话审计两种排法都试过，两次都进安全模式；而且扫描重到会被看门狗杀掉，记录写不进去，下次启动又重扫，形成死循环。排查信号：host 日志里**连 `skill-mcp-manager: ready` 都没有**。规则：启动路径只做必要且快的事；任何重活都不要按"启动后 N 秒"排，要挂到**明确晚于 boot 的事件**上（本插件用的是第一个 UI 请求）。同类坑还有 2026-09-11 的"单个插件加载失败 → 整棵插件树失败 → 安全模式"。
- **`file:` 依赖是拷贝，改源码后重启 DSH 完全无效**（2026-09-11 实际踩到，本机一度跑着一周前的代码）：profile 里 `file:` 装的插件是**真实文件副本**，仓库源码改动不会跟过去。本机 desktop profile 在 `link:`（Junction，改源码后重启 DSH 即生效）与 npm 托管的精确版本之间来回切过多次——**切换后两边的描述都容易过时，动手前先用 `Get-Item` 看 `LinkType`（Junction 即 link:）和版本号核对实际形态**。`link:` 两点注意：① `link:` 后插件从**源目录**解析依赖，仓库自己的 `node_modules` 必须装齐（含 peerDeps，用 `pnpm install --config.auto-install-peers=true`），宿主的 `@deepseek-ai/*` 仍由 DSH 加载器按 specifier 提供，不受物理位置影响；② pnpm 会把该插件的依赖树从 profile 的锁文件里移除（本机实测 779 行删除 / 2 行新增），属预期。
- **测试不能碰真实 profile**：测试里 `profile` 用 `"__test__"`（不存在）且 `importNativeMcp: false`，否则 `importNative`/`reconcile` 会读写真实 `~/.dsh/profiles/web|desktop/cordis.patch.yml`（历史上污染过一次）。同一个 `__test__` 哨兵也被历史会话审核用来跳过扫描——否则每个调用 `apply()` 的测试都会去读真实的 `~/.dsh/sessions`（本机实测每个测试多花 30–50 秒，且违反隔离约定）。
- **import-smoke 的 MCP URL 用本地死端口**（`http://127.0.0.1:1/`）：预热会尝试连接，别让它真连外部服务。
- **前端加了新的 GET+POST 同 path 路由**：必须合并成单条 handler（见上文）。
- **bundle 自动挂载 + 用户补丁旧 insert 行 = 组合无法启动**（2026-08-28 实际发生过）：包自带的 `cordis.patch.yml`（`dsh.bundle.patch`）会自动 insert 挂载行；从手动挂载时代升级过来的 profile 若还留着同 id 的手写 insert 行，组合里出现两行同 id，所有插件更新的 trial 校验都会失败回滚，且**下次重启无法启动**。修复：用户补丁里改成同 id 的纯配置覆盖行（不写 insert）。本机 desktop profile 已于 2026-08-28 修复并校验通过。
- **新增配置项**：记得同步 `Config` schema、`cordis.patch.example.yml`、README 配置表。
