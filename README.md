# dsh-mcp-scenes

面向 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的宿主级插件：**按对话隔离的 MCP 工具场景 + 能力库管理**。它把 MCP 工具按用途收进 `browse` / `debug` / `advanced` 等场景，由用户用 `/mcp-scene` 为当前对话切换，默认只让模型看到完成网页阅读与基础交互所需的工具。

仓库：<https://github.com/shilei-ray/dsh-mcp-scenes> · npm：`dsh-mcp-scenes`（预发布走 `next` 标签）

## 当前状态

- 仓库版本：`0.1.0-scene.6`（本地候选，未发布/未推送；是否已有 npm 版本以 registry 为准，**不重发已存在版本**）。基于 `dsh-skill-mcp-manager@1.3.0` 演进，保留其 Skill / MCP 能力库，并叠加场景权限层。
- 工程基线：显式测试清单、跨平台验证入口、npm 发布白名单检查、锁文件、GitHub Actions（Ubuntu / Windows × Node 22 / 24）、安全策略与贡献指南已经补齐。
- 验证边界：默认测试为隔离夹具与 mock 宿主；官方 rc.4 真机复跑使用本地脚本模型，**不等同于真实 LLM 自主选择工具，也不等于六个高风险工具逐项实弹验收**。`scene.6` 已在独立 `DSH_HOME` 的 `web` profile 对 DSH `0.4.0-rc.1` 完成插件加载、能力库设置页与只读接口验证，未改正式 profile。安装、卸载、回滚与升级已在独立 `drill` profile 用本地夹具、脚本模型演练。详见[场景与验证边界](README.scenes.md)与[隔离生命周期演练](docs/专题/scene.4-lifecycle-isolated-drill-2026-12-19.md)。
- 安全定位：场景是**模型工具面的最小权限边界**，不是操作系统沙箱，也不是生产级安全认证。`browse` 的点击与输入同样可以改变外部状态。

## 为什么需要它

Playwright MCP 一次向模型暴露约 25 个工具，其中包含脚本执行、任意代码、上传、拖拽、对话框等强能力。用户只想读个页面时，模型不应默认看见这些工具。`dsh-mcp-scenes` 在原有会话隔离、单工具禁用和目录注入之上增加策略层：

- **场景决定可见面**：模型目录、`mcp_load` 结果、`mcp_call` 与 eager 原生工具都按当前场景过滤；从旧消息或自行拼出名字也绕不过调用前守卫。
- **默认封闭**：内置场景对 Playwright 工具使用显式白名单，服务器以后新增的工具不会自动出现在旧场景。
- **切场景只能由用户做**：没有给模型“切到高级场景”的工具，只能由用户在输入框使用 `/mcp-scene`。
- **危险操作逐次确认**：六个高风险工具每次调用都需要当次用户同意，仅接受精确的 `allowed-once`；没有确认通道时默认拒绝。
- **模型默认不能改写 MCP 配置**：模型发起的 `mcp_register` 默认被拒绝，且拒绝发生在保存、审批和试连之前；审批返回或试连完成后、写入注册表前还会按当前场景复查，等待期间被降级同样拒绝且不保留试连连接。需要时由用户在场景里显式打开 `allowModelRegistration`。
- **无关服务器不启动**：`mcp_load` 在连接/重连前检查当前场景是否存在能覆盖该服务器的允许规则；完全没有时直接拒绝，不会先拉起再隐藏。审批、关闭旧连接、建连或拉取工具期间场景降级时，会取消本次加载、关闭新建连接、恢复内存元数据，不写入工具快照或加载时间。具体工具是否匹配仍以连接后的场景过滤为准。
- **会话隔离**：每个 DSH 会话（含子代理）各自持有 MCP 进程/连接；切换场景不共享给其他会话。

## 三个默认场景

以下规则按插件中的本地服务器名 `playwright` 与原始工具名匹配：

| 场景 | 中文 | 可见工具 | 说明 |
|---|---|---:|---|
| `browse` | 基础浏览 | 14 | 导航、返回、快照、查找、点击、输入、填表、按键、悬停、选项、等待、标签页、截图、调整尺寸。新对话默认。 |
| `debug` | 网页调试 | 18 | `browse` 全部 + 控制台消息、网络请求列表/详情、媒体模拟。不含脚本执行、任意代码、上传、拖拽、对话框。 |
| `advanced` | 高级操作 | 25 | **只包含已知的 Playwright 工具**，不含其他 MCP 服务器。`browser_evaluate`、`browser_run_code_unsafe`、`browser_file_upload`、`browser_drop`、`browser_drag`、`browser_handle_dialog` 每次调用都需要人工当次确认。 |

`basic` 是 `browse` 的别名，`full` 是 `advanced` 的别名；如果 `scenes.json` 明确配置了同名自定义场景，则优先使用该场景。`/mcp-scene`、`/mcp-scene status`、`/mcp-scene list` 只查看状态。其他 MCP 服务器请在自己的 `scenes.json` 里明确写规则，默认不会出现在任何内置场景中。

## 使用

在启用本插件的 DSH 对话里：

```text
/mcp-scene
/mcp-scene debug
/mcp-scene browse
/mcp-scene advanced
```

切换只影响当前对话，新对话回到 `defaultScene`。eager 工具在切换后重新登记或降级；on-demand 已加载的连接不会因切换断开，但旧场景不允许的调用会被拒绝，下一次 `mcp_load` 或模型目录会显示新场景授权的工具清单。

> 边界：切换不会删除模型已经看过的历史消息或工具定义；它阻止的是未授权工具继续执行。非确认工具的宿主权限策略照常生效，本层不替代沙箱或审批。

## 安装

要求：DSH `0.3.0-rc.4` 或自行验证过的更新版本；Node.js 22+；pnpm 11.x。安装到目标 DSH profile 并重启 DSH：

```powershell
# 预发布通道，仅在目标版本已发布到 next 后可用；正式使用请固定精确版本
pnpm add dsh-mcp-scenes@next
```

包内 `cordis.patch.yml` 会以 id `mcp-scenes` 自动挂载，前提是目标 profile 的 `package.json` 中 `dsh.profile.bundles` 已登记 `dsh-mcp-scenes`（DSH 插件管理器/市场会维护这份登记；手工 `pnpm add` 时需自行确认）。**不能与 `dsh-skill-mcp-manager` 同时启用**：两者注册同名 `mcp_*` 工具并接管同一批 MCP 配置。

从本仓库试用时，可先 `pnpm pack` 生成 tgz，再在 profile 中安装该 tgz 并确认 bundle 登记。注意本地 tgz/`file:` 安装是文件副本，改仓库源码不会自动进入 profile；升级前先停止 DSH，备份 profile 的 `package.json`、`cordis.patch.yml` 与数据目录（默认 `~/.dsh/skill-mcp-manager`，含 `registry.json`、`settings.json`、`scenes.json`）。

**卸载与回滚**：

1. 执行 `/mcp prepare-uninstall`，把托管的 MCP 条目交还原生 `dsh-mcp-client` 并启用；已禁用档位的条目不交还。该命令只处理 MCP 配置，**不会卸载插件本身**。
2. 停止 DSH，用 DSH 插件管理器卸载 `dsh-mcp-scenes`；若手工 `pnpm remove dsh-mcp-scenes`，还要同时从 profile `package.json` 的 `dsh.profile.bundles` 移除 `dsh-mcp-scenes`。只删依赖会留下失效的 bundle 登记。
3. 重启 DSH；原生 `dsh-mcp-client` 应继续加载已交还的服务器。确认稳定前保留 `registry.json`、`scenes.json` 与 patch 备份，便于重新接管或回滚。
4. 回滚安装版本：停止 DSH，安装旧的精确版本/tgz（而不是改版本号重发），重启并确认加载版本；卸载/升级前备份的 `package.json`、patch 与数据目录可用于恢复。隔离演练覆盖本地 tgz 的 `scene.4 → 移除 → scene.4 → scene.2 → scene.4`，未覆盖正式管理 UI、npm registry 安装或备份文件恢复；重要环境请先在独立 profile 演练。详见[隔离生命周期演练](docs/专题/scene.4-lifecycle-isolated-drill-2026-12-19.md)。

## 配置

`cordis.patch.yml` 中可配置的字段：

| 字段 | 默认值 | 含义 |
|---|---|---|
| `dataDir` | `~/.dsh/skill-mcp-manager` | 注册表、设置、`scenes.json` 的目录；支持 `~` 展开。 |
| `profile` | `""`（自动，最终回退 `web`） | 要维护的 profile。非空为显式指定；空值依次识别 `--profile` / `--profile=<name>` / Electron 传入的 `<DSH_HOME>/profiles/<name>` 位置参数，最后回退 `web`。 |
| `trialTimeoutMs` | `30000` | `mcp_register` / `mcp_load` 的试连超时。 |
| `toolCallTimeoutMs` | `60000` | 单次 `tools/call` 超时。 |
| `catalogDescriptionMaxLength` | `500` | 目录里服务器描述的截断长度。 |
| `toolDescriptionMaxLength` | `150` | 目录里单个工具描述的截断长度（管理页可调）。 |
| `importNativeMcp` | `true` | 启动时吸收原生 `dsh-mcp-client` 行并接管。 |

### 自定义场景：`scenes.json`

启动时读取 `<dataDir>/scenes.json`；不存在则使用内置策略。文件只在启动时读取，改完需重载/重启。文件存在但无法读取、JSON 损坏或结构无效时，插件会记录警告并进入**安全锁定 `locked` 场景**（不开放任何 MCP 工具或模型注册），不会静默回退到可用的内置场景；修正文件并重启后恢复。锁定场景不会让插件启动失败。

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
    "lab": {
      "label": "受控实验",
      "description": "显式开放指定服务器；高风险操作逐次确认",
      "allow": ["playwright/*", "local-docs/*"],
      "confirm": ["playwright/browser_evaluate"],
      "allowModelRegistration": true
    }
  }
}
```

- 场景名匹配 `^[a-z][a-z0-9_-]{0,30}$`；至少一个场景；`defaultScene` 必须存在。
- `allow` / `confirm` 必须是非空字符串组成的数组（省略时按 `[]`）；任一存在但不是数组、或混入非字符串/空字符串，整份文件都判为无效并进入安全锁定。模式支持精确 `服务器本地名/原始工具名`、`服务器本地名/*`、`*/*` 或 `*`。工具必须命中 `allow` 才可见/可调；命中 `confirm` 且被允许时，每次调用单独审批。
- `allowModelRegistration` 缺省 `false`。只有显式 `true` 的场景才允许**模型发起的** `mcp_register` 新增或修改条目；`/mcp-scene` 切换只能由用户输入。管理页/无代理上下文的管理操作不受此开关限制。
- 未知工具默认拒绝；场景策略按真实发现的工具快照评估。找不到精确匹配的 Playwright 工具时，对应的内置默认工具也不会凭空出现。

## 管理能力（继承自能力库）

- **管理页**：Settings → Capability。Skill 页支持可见性开关、系统编辑器打开、删除（shipped 技能只读）；MCP 页支持调整档位、查看命令/环境/请求头/工具、单工具禁用、密钥打码/显示、刷新快照、删除与描述截断设置。**完整管理页尚未在本轮真机验收**，使用前请在隔离环境确认。
- **MCP 档位**：`eager`（原生注册）、`on-demand`（按需桥 + 目录提示）、`disabled`。on-demand 不把完整 schema 塞进上下文；需要时由模型 `mcp_load`。
- **模型工具**：`mcp_register`、`mcp_load({ name, peek? })`、`mcp_call({ name, tool, args? })`。`peek` 只读快照、不连接/断开；`mcp_load` 按 9,000 字符分页并保护 UTF-16 代理对，续读不重载。参数形状错误与调用失败会附上正确的形状/服务器/工具/实参。
- **技能与导入**：递归发现任意深度的 `<dir>/SKILL.md`，支持包含/排除目录；启动时接管现有原生 MCP 行，退出前可 `/mcp prepare-uninstall` 交还。

## 开发与验证

```bash
pnpm install --frozen-lockfile
pnpm test
```

- `pnpm test:syntax`：检查 `lib/`、`client/client.js`、`test/`、`scripts/` 全部 JS/MJS 文件语法。
- `pnpm test:baseline`：上游 1.3.0 发布基线 16 个测试文件。
- `pnpm test:scenes`：场景四组回归，共 71 checks（19 + 25 + 7 + 20）。
- `pnpm test:compat`：客户端身份回归，1 check，校验 `client/client.js` 的注册 id 与 Cordis 名称同 `package.json` 包名一致。
- `pnpm test:package`：静态校验包元数据、发布白名单覆盖全部运行时模块且不夹带测试/工具/CI。
- `pnpm test:e2e`：需要真实 DSH 运行时与浏览器，不纳入默认 CI 基线，必须单独报告环境与结果。

GitHub Actions 在 Ubuntu 与 Windows、Node 22 与 24 上执行 `pnpm test`；发布工作流只在版本 tag 与 `package.json` 一致时运行同一套验证，已存在版本会跳过发布，新版本走 `next` 预发布与 provenance。本地与 CI 都不读取真实 profile，不联网调用外部 MCP 服务。

更详细的设计、历史验证记录与未验证项见 [README.scenes.md](README.scenes.md)、[架构说明](docs/DESIGN.scenes.zh.md)、[CHANGELOG.md](CHANGELOG.md)、[SECURITY.md](SECURITY.md) 与 [CONTRIBUTING.md](CONTRIBUTING.md)。

## License

MIT
