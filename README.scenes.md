# dsh-mcp-scenes：场景策略、管理边界与验证记录

本文是 [README.md](README.md) 的深入说明：场景如何判定、哪些地方会拦截、如何自定义，以及哪些结论经过验证、哪些还没有。项目当前仓库版本为 `0.1.0-scene.6`（本地候选，未发布/未推送；预发布目标为 `next` 轨道）；已发布历史版本见 npm。

## 设计目标

MCP 能给模型很强的能力，但“能看见工具名”不应等于“默认随时可执行”。本插件不重写浏览器工具，也不替换宿主审批，而是在原有能力库上增加一层**模型工具面的策略边界**：

1. 模型在当前场景只能看见被 `allow` 的工具；
2. 目录、桥调用、eager 原生工具在各自边界再次执行同一套检查；
3. 切场景是用户输入斜杠命令的动作，模型没有切换工具；
4. 高风险工具逐次确认，不复用本会话之前的同意；
5. 场景未授权的服务器不会因为 `mcp_load` 被顺手启动；
6. 默认禁止模型通过 `mcp_register` 改写 MCP 注册表，避免“先注册再调用”或篡改既有条目。

## 默认场景

规则按插件里的**本地服务器名** `playwright` 与服务器原始工具名匹配。

| 场景 | 可见工具（夹具共 25 个） | 内容 |
|---|---:|---|
| `browse` | 14 | 导航、前进后退、快照、查找、点击、输入、填表、按键、悬停、选项、等待、标签页、截图、调整尺寸 |
| `debug` | 18 | `browse` 全部 + 控制台消息、网络请求列表/单条详情、媒体模拟 |
| `advanced` | 25 | **仅已知的 Playwright 工具**（显式白名单）；不自动纳入其他 MCP 服务器，也不因上游新增工具而扩大 |

六个默认逐次确认的高风险工具：`browser_evaluate`、`browser_run_code_unsafe`、`browser_file_upload`、`browser_drop`、`browser_drag`、`browser_handle_dialog`。每次调用都必须由宿主返回精确的 `allowed-once`；没有确认通道时默认拒绝。

别名：`basic` → `browse`，`full` → `advanced`；如果 `scenes.json` 明确配置了同名场景，则优先使用配置的场景，不再套用别名。`/mcp-scene`、`/mcp-scene status`、`/mcp-scene list` 只读状态；切换只影响当前会话，新会话回到 `defaultScene`。

## 强制执行点

- **可见性与目录**：模型目录与 `mcp_load` 结果只列当前场景允许的工具；`mcp_load` 对分页内容按 9,000 字符分页，续读 `cursor` 不重载、硬切保护 UTF-16 代理对。
- **调用边界**：`mcp_call` 在 `tools/call` 前再次判定；eager 原生工具的 `execute` 同样判定。旧快照或旧 schema 里残留的未授权工具名不能绕过。
- **eager 注册**：按会话当前场景注册原生工具；切场景时增加或移除注册；注册中途失败会回滚，不留下半套工具。若回滚时重建旧场景工具也失败，不会谎称完整恢复：当前场景名恢复为旧值，错误中明确列出重建失败的服务器，保留重试状态，下次进入会话、重新加载或再次切换时重试。
- **加载边界**：`mcp_load` 非 `peek` 时，在断开/连接前检查该服务器在当前场景是否有至少一个有权限的工具；没有则直接拒绝，不启动进程、不改状态。关闭旧连接、建立新连接和拉取工具列表后、写入状态前都会按当前会话场景复查；等待期间被降级时取消加载，关闭本次新建的连接并恢复内存元数据，不写 `tools`、`lastLoadAt` 或注册表，也不把该条目记为 eager 连接失败。
- **模型注册边界**：模型上下文里的 `mcp_register` 在入口（保存、请求审批和试连之前）检查场景 `allowModelRegistration`，审批返回后以及试连完成并关闭临时连接后、写入注册表前还会复查；等待审批或试连期间被降级为不允许模型注册的场景时，本次调用拒绝，不保存、不保留连接，也不同步 eager。默认 `false` 即拒绝；管理页调用与没有代理上下文的管理路径不受影响。显式开启后是对该场景的信任选择，不是默认权限。
- **场景查找安全**：场景名与保留键（如 `__proto__`、`constructor`、`toString`）使用自有属性/`Map` 判定，不会被对象原型误导。

### 这套边界不做什么

- 不抹掉模型已读过的历史消息与旧工具定义；它阻止的是未授权工具继续执行。
- 不把 `browse` 变成只读沙箱：点击、输入、按键同样可以改变网页或外部状态。
- 不替代宿主的沙箱、审批与权限系统；它是叠加的一层。
- 不是操作系统级隔离，也不防御已取得宿主进程或本机账户权限的攻击者。详见 [SECURITY.md](SECURITY.md)。

## 自定义 `scenes.json`

文件位置：`<dataDir>/scenes.json`，`dataDir` 默认 `~/.dsh/skill-mcp-manager`（受 `DSH_HOME` 影响）。只在插件启动时读取；改完重载或重启生效。**文件缺失**才使用内置 `browse/debug/advanced`；文件存在但无法读取、JSON 损坏或结构无效时（包括场景表/场景项/`allow`/`confirm` 类型错误、`allow`/`confirm` 不是数组或混入非字符串/空字符串），插件记录警告并进入**安全锁定 `locked` 场景**：不开放任何 MCP 工具、不弹审批、拒绝模型 `mcp_register`，也不能用命令切到其他场景。修正文件并重启后恢复；锁定不会让插件启动失败。

```json
{
  "defaultScene": "browse",
  "scenes": {
    "browse": {
      "label": "基础浏览",
      "description": "只读页面与基础交互",
      "allow": ["playwright/browser_navigate", "playwright/browser_snapshot"],
      "confirm": []
    },
    "debug": {
      "label": "网页调试",
      "description": "浏览加只读调试",
      "allow": ["playwright/*"],
      "confirm": []
    },
    "lab": {
      "label": "受控实验",
      "description": "显式允许指定服务器注册与调用，高风险逐次确认",
      "allow": ["playwright/*", "local-docs/*"],
      "confirm": ["playwright/browser_evaluate"],
      "allowModelRegistration": true
    }
  }
}
```

- 场景名：`^[a-z][a-z0-9_-]{0,30}$`；至少一个场景；`defaultScene` 必须存在。
- `allow` / `confirm`：可选，缺省为 `[]`；出现时必须是由非空字符串组成的数组，否则整份策略无效并进入 `locked`。模式为精确 `服务器本地名/原始工具名`、`服务器本地名/*`、`*/*` 或 `*`；重复项会去重。
- 工具必须命中 `allow` 才可见、可调；同时在 `confirm` 里时每次调用单独审批。未命中默认拒绝。
- `allowModelRegistration`：布尔值，缺省 `false`；校验失败的文件不会被接受。
- 自定义场景名会反映在 `/mcp-scene` 状态、无效参数错误与命令描述中；`basic`、`full` 也可以作为自定义场景名，已配置的同名场景优先于内置别名。目前没有图形化场景编辑器。
- 想要 `advanced` 兼容自定义服务器，必须在自己的 `scenes.json` 里显式写出；默认策略不再使用 `allow: ["*"]`。

## 能力库功能

本仓库保留了 `dsh-skill-mcp-manager@1.3.0` 的完整能力库：

- **MCP 三档**：`eager` 原生注册；`on-demand` 仅目录摘要、按需 `mcp_load`；`disabled` 不启用。
- **会话级实例**：每个会话（含子代理）各自创建/销毁 stdio 子进程或 HTTP 连接；注册表、档位、黑名单、密钥、备注全局共享。eager 工具只注册到该会话的 `agent.ctx`。
- **单工具禁用**：安全保证来自 eager `execute` 与 `mcp_call` 调用前的再次拒绝，不只是隐藏。
- **结果投影**：eager 与 `mcp_call` 保留原始 `content` / `structuredContent`；图片按宿主准入，文本由宿主渲染器生成。
- **stdio 超限优雅拒绝**：`ResilientStdioTransport` 对超限响应合成 JSON-RPC 错误并排空对齐流，避免整条连接报废；设置 `stdioMaxBufferSizeMb` 只在管理页改，作用于后续 `mcp_load`。
- **Skill 管理**：递归扫描任意深度的 `<dir>/SKILL.md`，`customExcludeDirs` 排除优先；shipped 技能只读；删除走回收站。
- **原生接管与退出**：启动时吸收原生 `dsh-mcp-client` 行到托管块并保持 disabled；`/mcp prepare-uninstall` 交还原生并启用。**不能与 `dsh-skill-mcp-manager` 并行启用**。

完整管理页（Settings → Capability）与配置项见 [README.md](README.md)。

## 测试与自动化验证

### 本地 / CI 默认基线

```bash
pnpm install --frozen-lockfile
pnpm test
```

- **语法**：`lib/*.js`、`client/client.js`、`test/**/*.mjs`、`scripts/**/*.mjs` 全部 `node --check`。
- **上游 1.3.0 基线**：显式 16 个测试文件，从 `test/smoke.mjs` 到 `test/stdio-transport-smoke.mjs`，不用通配符扫目录，不包含需真实运行时的 `test/e2e-playwright.mjs`。
- **场景回归**：四组共 71 checks：
  - `test/scene-smoke.mjs`（19）：三场景可见性、桥拒绝、逐次确认、会话隔离、eager 注册/降级、分页与大目录、显式允许模型注册。
  - `test/scene-policy-smoke.mjs`（25）：自定义策略严格类型校验与旧快照/旧 schema 绕过、确认边界、eager 注册失败回滚及回滚再次失败时如实报错并可重试；封闭白名单与未知工具隐藏；原型名注入不生效；browse/advanced 默认拒模型注册且无审批/注册表副作用；显式 opt-in 才允许；无权限服务器 `mcp_load` 拒绝且不生成运行时标记；无效策略文件安全锁定；审批弹窗等待期间切场景降级会取消已确认调用；模型 `mcp_register` 在审批等待、试连期间降级时不保存；`mcp_load` 在连接等待期间降级时取消并关闭连接、不写状态；自定义 `basic`/`full` 优先于内置别名。
  - `test/scene-pagination-smoke.mjs`（7）：多页拼接、续读不重载、非法/越界 cursor、换行优先、超长行硬切、非 BMP 字符代理对、声明总长上限。
  - `test/scene-profile-smoke.mjs`（20）：schema 默认值、`--profile` 两种写法、Electron 位置参数、非法参数拒绝、显式优先、回退 `web`；隔离真实 `apply()` 只整理目标 profile 且 `web` 补丁逐字节不变。
- **客户端身份回归**：`test/client-identity-smoke.mjs`（1）校验客户端 bundle 的模块注册 id 与 Cordis `name` 与 `package.json` 包名一致，避免 DSH 0.4 将同一插件按两个包身份挂载；由 `pnpm test:compat` 单独运行，并纳入默认 `pnpm test`。
- **包检查**：`node scripts/check-package.mjs` 校验 `package.json` 的元数据、`files` 白名单覆盖全部运行时模块、不夹带 test/tools/scripts/.github/node_modules、exports 目标存在且受发布白名单覆盖、patch/LICENSE/README.scenes/SECURITY 在包内。
- **CI**：`.github/workflows/ci.yml` 在 ubuntu-latest / windows-latest × Node 22 / 24 上执行 `pnpm test`。`.github/workflows/publish.yml` 只在 `v*` tag 触发，先核对 tag 与 `package.json` 版本一致，再运行同一套 `pnpm test`，已发布版本跳过，新版本以 `--provenance --access public --tag next` 发布。

测试隔离约定：不读写真实 `~/.dsh/profiles`；`profile: "__test__"` 哨兵、临时目录、死端口（`http://127.0.0.1:1/`）与本地 stdio 夹具。`test/stdio-transport-smoke.mjs` 的 e2e 节需要真实 spawn，在受限环境可能自动跳过——**跳过不算通过**，需在真实终端单独跑并记录。

### 需要真实运行时的端到端测试

```bash
pnpm test:e2e
```

该测试不属于默认 CI 基线，需要真实 DSH 运行时与浏览器。结果必须写明环境与执行范围；mock 宿主、夹具与脚本模型通过不能表述为真实 LLM 自主验收。

## 已验证结论与未验证项

### 已在开发者 Windows 环境完成的验证

- 当前仓库基线：语法检查、上游 16 个测试文件、场景四组 71 checks、客户端身份 1 check、包检查（以 `pnpm test` 运行结果为准，详见 CHANGELOG）。
- [`scene.6` 与 DSH `0.4.0-rc.1` 隔离验证](docs/专题/scene.6-dsh-0.4-rc.1-isolated-validation-2026-12-27.md)：独立 `DSH_HOME`/`web` profile、本地 tgz 安装、真实 DSH `0.4.0-rc.1`；插件详情显示 `v0.1.0-scene.6` 且组件「运行中」，设置页「能力库」入口与面板恢复，只读接口返回 HTTP 200。未改正式 profile、未发布。
- 历史真机记录（公开副本链接；原始日志与截图在开发者本地，不随 npm 包分发）：
  - [`scene.1` 隔离 rc.4 验收](https://github.com/shilei-ray/dsh-mcp-scenes/blob/main/docs/专题/scene.2-rc.4-real-rerun-2026-12-18.md)：隔离 DSH `0.3.0-rc.4` + 真实 Playwright + 本地脚本模型，覆盖加载、审批 UI、navigate/debug/evaluate、重试拒绝、会话隔离、重启与分页。
  - [`scene.2` 真机复跑记录](https://github.com/shilei-ray/dsh-mcp-scenes/blob/main/docs/专题/scene.2-rc.4-real-rerun-2026-12-18.md)：browse/debug/advanced 14/18/25 个工具；peek 不重启真实 Playwright 进程；109 项分页断言。
  - [`scene.3` 本地切换记录](https://github.com/shilei-ray/dsh-mcp-scenes/blob/main/docs/专题/scene.3-desktop-switch-2026-12-18.md)：修复 Desktop bundle 挂载时 `profile` 默认值遮蔽自动检测；完成隔离切换与重启核验。
  - [`scene.4` 隔离生命周期演练](docs/专题/scene.4-lifecycle-isolated-drill-2026-12-19.md)：独立 `DSH_HOME`/`drill` profile、本地 stdio 夹具与脚本模型；本地 tgz 安装、`/mcp prepare-uninstall` 交还原生、移除后原生启动、重装、回退 `scene.2`、升级回 `scene.4`。
  - [`scene.4` 真实 LLM 自主选择验收](docs/专题/scene.4-real-llm-autonomy-2026-12-19.md)：独立 `DSH_HOME`/`web` profile、真实 DSH rc.4、真实 Playwright 与真实 Moonshot `kimi-k3`；默认真实 `browse` 场景下模型自行调用 `mcp_load` → `browser_navigate` → `browser_snapshot`，并从真实页面结果答出标题与正文。
  - [`scene.4` 六高风险工具隔离实弹验收](docs/专题/scene.4-high-risk-isolated-acceptance-2026-12-19.md)：独立 `DSH_HOME`/`web` profile、真实 DSH rc.4、真实 Playwright MCP 与真实 Web 审批 UI；本地脚本队列模型逐个请求 `browser_evaluate`、`browser_run_code_unsafe`、`browser_file_upload`、`browser_drag`、`browser_drop`、`browser_handle_dialog`，人工六次点击「允许一次」后六项页面结果全部成功。脚本模型不是真实 LLM；不覆盖拒绝、长期放行或真实模型对抗。
  - [上游 1.3.0 基线验证](https://github.com/shilei-ray/dsh-mcp-scenes/blob/main/docs/专题/scene-1.3.0-baseline-validation.md)：16/16，`stdio-transport` 真实子进程节实际执行。

### 尚未验证 / 不应过度声称

- **真实 LLM 自主选择工具**：隔离 `scene.4` 已用真实 `kimi-k3` 完成一次默认 `browse` 正向往返；历史 `scene.1`/`scene.2` 真机复跑仍用的是本地脚本队列模型。尚未覆盖多模型稳定性、`debug`/`advanced` 自主切换或拒绝对抗。
- **六个高风险工具逐个实弹验收**：已在隔离真实宿主中完成一次新进程正向验收，六个工具逐个弹出真实审批卡片并分别点击「允许一次」后执行成功；驱动方是本地脚本队列模型，不是真实 LLM，且未逐个实弹拒绝/长期放行。详见[六高风险隔离实弹验收](docs/专题/scene.4-high-risk-isolated-acceptance-2026-12-19.md)；真实 LLM 自主验收仍只走 `browse`，未触发高风险审批。
- **完整管理 UI**：`scene.6` 仅在隔离 DSH `0.4.0-rc.1` 验证了能力库入口与只读页面渲染；能力库的写入操作、真实 MCP 连接/审批以及正式 profile 的完整管理 UI 仍未在本轮覆盖。
- **正式 profile 与管理 UI 的升级 / 卸载 / 回滚**：隔离演练只覆盖手工 `pnpm` + bundle 登记、本地 tgz 与命令接口；未覆盖正式 profile、npm registry 安装、DSH 插件管理器图形按钮、备份文件恢复。
- **跨平台实测**：当前本地验证在 Windows；CI 工作流已声明 Ubuntu / Windows 与 Node 22 / 24 矩阵，但首次远端运行结果以 GitHub Actions 为准。
- **npm 发布状态**：`0.1.0-scene.6` 为本地候选，未发布/未推送；不要重复发布已存在版本，也不要把本地验证当作已发布证据。

## 历史与致谢

本插件衍生自 `shilei-ray/dsh-skill-mcp-manager@1.3.0`（上游 `alone-tree/dsh-skill-mcp-manager` 仅作只读对照；上游包名与发布流程与本 fork 无关）。完整变更史见 [CHANGELOG.md](CHANGELOG.md)，程序架构见 [docs/DESIGN.scenes.zh.md](docs/DESIGN.scenes.zh.md)。

## License

MIT
