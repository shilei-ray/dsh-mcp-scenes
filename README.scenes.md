# dsh-mcp-scenes — DSH MCP 场景实验

这是一个**公开的实验性 fork**（基线 [`dsh-skill-mcp-manager@1.3.0`](https://www.npmjs.com/package/dsh-skill-mcp-manager/v/1.3.0)），GitHub 仓库：[`shilei-ray/dsh-mcp-scenes`](https://github.com/shilei-ray/dsh-mcp-scenes)，npm 包名：`dsh-mcp-scenes`。它把 MCP 工具按用途分成场景，由用户通过 `/mcp-scene` 为**当前对话**切换，默认只开放网页阅读与基础交互。

> 状态：`0.1.0-scene.3` 是首个公开的**早期实验版（预发布）**，npm 走 `next` 标签。它修复了 bundle 安装后被 DSH Desktop 启动时仍按默认 `web` 执行 `reconcile` 的 profile 定位缺陷：`Config.profile` 默认改用自动检测（显式配置优先，其次 `--profile` / `--profile=<name>`，再识别 Electron 传入的 `<DSH_HOME>/profiles/<name>` 位置参数，最终回退 `web`）。发布前已在 Windows（Node `v24.22.3`）通过语法检查、上游 1.3.0 发布基线（16 项）以及四组场景回归共 60 个 checks。`scene.2` 在独立 DSH `0.3.0-rc.4` + 真实 Playwright + 本地脚本模型上复跑（browse/debug/advanced 的 14/18/25 个工具、分页无损还原、越界 cursor、`peek` 不重启等），见 [`scene.2` 真机复跑记录](https://github.com/shilei-ray/dsh-mcp-scenes/blob/main/docs/专题/scene.2-rc.4-real-rerun-2026-12-18.md)；`scene.3` 的本地 `file:` 切换与重启核验见 [`scene.3` 切换记录](https://github.com/shilei-ray/dsh-mcp-scenes/blob/main/docs/专题/scene.3-desktop-switch-2026-12-18.md)。**这是早期实验版，以下边界尚未验证：真实 LLM 自主选择工具（真机复跑用的是本地脚本模型）；六个高风险工具逐个实弹验收；完整管理 UI；升级、卸载、回滚。不要把它当成生产级发布或生产级安全边界。**

## 安装

npm 包：`dsh-mcp-scenes@0.1.0-scene.3`（预发布通道 `next`）。在 DSH `0.3.0-rc.4` 上验证；其他宿主版本需要自行验证。

在目标 DSH profile 目录安装精确版本并重启 DSH：

```powershell
pnpm add dsh-mcp-scenes@0.1.0-scene.3
```

包内 `cordis.patch.yml` 会以 id `mcp-scenes` 自动挂载插件。**不要与 `dsh-skill-mcp-manager` 同时启用**：两者都注册 `mcp_register` / `mcp_load` / `mcp_call` 并接管同一批 MCP 配置。若要从本地源码试用，可先在仓库根 `pnpm pack`，再在 profile 里安装生成的 tgz；升级或卸载前先备份 profile 的补丁与注册表。

## 为什么做这个实验

原来的 Playwright MCP 一次向模型展示约 25 个工具。模型即使只想看页面，也会看到任意脚本执行、上传、拖拽等高级能力。这里不是另造一套浏览器工具，而是在原插件已有的会话隔离、单工具禁用和内容目录上增加一层策略：

- 模型在当前场景看不到未授权工具；
- 即使模型从旧消息或自己拼出工具名，桥和 eager 原生工具调用前都会再次检查；
- 切场景只能由用户在输入框输入斜杠命令完成，没有给模型“切换到高级场景”的工具；
- `on-demand` 仍只在会话需要时连接；`eager` 按各会话的场景注册原生工具，切换时移除多余注册。

## 三个默认场景

规则只匹配插件里本地名称为 `playwright` 的 MCP 服务器及其原始工具名。

| 场景 | 中文 | 可见数量（夹具共 25 个工具） | 内容 |
|---|---|---:|---|
| `browse` | 基础浏览 | 14 | 导航、前进后退、快照、查找、点击、输入、填表、按键、悬停、选项、等待、标签页、截图、调整尺寸。新对话默认。 |
| `debug` | 网页调试 | 18 | 在 `browse` 基础上加控制台消息、网络请求列表/单条详情、媒体模拟。仍不含脚本执行、任意代码、文件上传、拖拽、对话框。 |
| `advanced` | 高级操作 | 25 | `playwright` 的全部工具。`browser_evaluate`、`browser_run_code_unsafe`、`browser_file_upload`、`browser_drop`、`browser_drag`、`browser_handle_dialog` 每次调用都要人工当次确认。 |

别名：`basic` → `browse`，`full` → `advanced`。`/mcp-scene`、`/mcp-scene status`、`/mcp-scene list` 只查看状态。

> 默认给 `advanced` 配的是 `allow: ["*"]`，因此高级场景也会看见其他 MCP 服务器的工具，且只有上面六个 Playwright 名称默认逐次确认。其他服务器请在自己的 `scenes.json` 里明确配置白名单/确认名单。`browse` 与 `debug` 不匹配的服务器默认完全不可见。

## 怎么用

在已启用这个 fork 的 DSH 对话里：

```text
/mcp-scene
/mcp-scene debug
/mcp-scene browse
/mcp-scene advanced
```

切换只影响当前对话，新对话回到 `defaultScene`。`eager` 工具在切换后立即重新登记；`on-demand` 已加载的连接不因切换断开，但旧场景不允许的调用会被拒绝，下一次 `mcp_load` 或模型目录会显示新场景授权的工具清单。

**边界**：切换不会抹掉模型已经看过的历史消息或工具定义。它阻止的是未授权工具继续执行，不是历史内容泄露防护。`browse` 的点击、输入、按键本身也能改变外部状态，仍应只在受控页面使用。高风险工具的“确认”只要求宿主返回精确的 `allowed-once`；没有确认通道时默认拒绝。非确认工具的宿主权限策略仍照常生效，本层不替代沙箱或审批。

隔离行为测试分三层：`test/scene-smoke.mjs` 覆盖 on-demand 的 `mcp_load` 可见清单、分页续读与越界 cursor、模型目录、`mcp_call` 拒绝与逐次确认，也覆盖 eager 原生工具按会话注册、降级移除多余工具、两个 agent 各自保留场景；`test/scene-policy-smoke.mjs` 覆盖自定义 `scenes.json`、旧快照/旧 schema 绕过尝试、审批边界和 eager 注册失败回滚；`test/scene-pagination-smoke.mjs` 覆盖多页拼接、续读不重载、无效 cursor 和 UTF-16 代理对边界。另在隔离 DSH rc.4 真机实测了 `scene.1` 的分页、审批弹窗、真实 Playwright 和重启行为；不等同于真实 LLM 自主选择工具或所有高风险工具逐个实弹。

## 自定义策略

启动时读取数据目录的 `scenes.json`。数据目录仍由原插件 `dataDir` 配置决定；默认是 `~/.dsh/skill-mcp-manager`（受 `DSH_HOME` 影响）。没有该文件就使用代码内置默认值。示例：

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
      "description": "加只读调试",
      "allow": ["playwright/*"],
      "confirm": []
    }
  }
}
```

- 场景名需匹配 `^[a-z][a-z0-9_-]{0,30}$`；至少一个场景；`defaultScene` 必须存在。
- `allow` / `confirm` 支持精确 `服务器本地名/原始工具名`、`服务器本地名/*`、`*/*` 或 `*`。
- 一个工具必须命中 `allow` 才可见/可调；命中 `confirm` 且被允许时，每次调用单独审批。
- 未知工具默认拒绝。场景策略按真实发现的工具快照评估，所以服务器新增的高风险工具不会只因旧白名单就自动在 `browse` 暴露，除非它命中该场景的允许规则。
- 文件只在插件启动时读取。改完要重载/重启才会生效；无效文件会记录警告并回退内置策略，不会让插件启动失败。
- 自定义场景名会反映在 `/mcp-scene` 的状态提示、无效参数错误和命令描述中；命令只接受场景名或 `status`/`list`，仍没有图形管理界面。

## 改了哪些地方

- `lib/index.js`：默认场景与匹配函数；每个会话的当前场景；eager 注册过滤、失败原子清理与调用前守卫；`mcp_load` 清单过滤和 9,000 字符分页/续读（硬切时不让代理对跨页）；`mcp_call` 调用前守卫；模型目录描述；`/mcp-scene` 命令（提示动态取自配置的场景名）；启动读取策略。
- `package.json`：改名为实验包 `dsh-mcp-scenes@0.1.0-scene.3`，避免被误认为原 npm 包的新版本；声明本说明进打包清单。
- `cordis.patch.yml`：bundle 自动挂载的本地插件名改为 `dsh-mcp-scenes`；示例配置同步。
- `test/fake-playwright.mjs`：只用于测试的 MCP stdio 夹具，声明 25 个工具名；不启动浏览器，不联网。`test/helpers/scene-fixture.mjs` 是策略/分页测试用的可配置工具声明夹具。
- `test/scene-smoke.mjs`：隔离冒烟，自建 mock 宿主；真实加载改后的原插件模块，通过真实 MCP SDK 连接本地夹具。`DSH_HOME`、注册表、日志全部写在仓库同级的 `mcp-scenes-lab/tmp` 临时目录，不接触真实 profile。
- `test/scene-policy-smoke.mjs` 与 `test/scene-pagination-smoke.mjs`：场景策略边界和大目录/分页回归；`test/scene-profile-smoke.mjs`：profile 定位（schema 默认值、CLI flag、Electron 位置参数、路径拒绝、显式优先、回退 `web`）及隔离真实 `apply()` 只整理目标 profile；共用 `test/helpers/scene-harness.mjs`。
- 上游 1.3.0 的 `lib/*`、`client/client.js`、测试、`tools/`、完整 `CHANGELOG.md` 与架构/交接文档已恢复到本仓库；7 个导入真实插件的上游测试为启用默认 `browse` 的 fork 显式加了测试专用 `scenes.json`/策略前置，不改生产默认策略，断言保持原样。上游其余测试未改动。

## 已验证与未验证

最终源码已运行（Windows，Node `v24.22.3`）：

```powershell
node --check lib/index.js
# 其余 lib/client/测试/夹具文件语法检查全部通过
node test/scene-smoke.mjs
node test/scene-policy-smoke.mjs
node test/scene-pagination-smoke.mjs
node test/scene-profile-smoke.mjs
```

结果：`SCENE_SMOKE_OK 19 checks`、`SCENE_POLICY_SMOKE_OK 14 checks`、`SCENE_PAGINATION_SMOKE_OK 7 checks`、`SCENE_PROFILE_SMOKE_OK 20 checks`。冒烟检查包括：真实注册与发现 25 个工具、三场景 14/18/25 的可见性与桥调用拒绝、每次高风险调用都请求确认、只放行 `allowed-once`、查看状态、无效场景不改状态、两个 agent 互不影响、eager 注册/移除及原生工具审批；另以 800 字符填充描述强制大目录，三页 8,773 / 8,637 / 6,566 字符无损拼回 23,617 字符、25 个工具，越界 cursor 被拒。策略测试覆盖自定义场景显示、旧快照/旧 schema 不越过新场景、确认名单边界、eager 切换失败恢复及中途注册失败不残留半套原生工具；分页测试覆盖页边界、无损拼接、续读不重载、越界/非法 cursor、换行优先、超长单行硬切、非 BMP 字符不被切成半个代理对、声明总长与请求长度上限；profile 测试覆盖 schema 默认空值经 loader 校验后仍能自动识别 Electron 位置参数、显式配置优先、两种 `--profile` 写法、越界/嵌套/普通参数拒绝，以及真实 `apply()` 只整理隔离 `desktop` 补丁、接管其原生行而 `web` 补丁逐字节不变。

上游 1.3.0 的 16 项发布基线按 `AGENTS.md` 显式清单逐一运行，全部通过（16/16）。其中 `test/stdio-transport-smoke.mjs` 含真实子进程的 e2e 节实际执行并通过，不是沙箱跳过。详见 [`scene-1.3.0-baseline-validation.md`](https://github.com/shilei-ray/dsh-mcp-scenes/blob/main/docs/专题/scene-1.3.0-baseline-validation.md)。

`scene.1` 的隔离 rc.4 验收覆盖加载、审批 UI、真实 Playwright 的 navigate / 调试工具 / evaluate、重试拒绝、会话隔离与重启；分页修复后复验：debug 的 18 个工具完整文本 14,034 字符，两页 8,639 / 5,569 字符；advanced 的 25 个工具完整文本 18,309 字符，三页 8,811 / 8,450 / 1,401 字符；逐页拼接与声明总长一致，越界 cursor 返回错误。`scene.2` 后来被装入开发者的正式 `desktop` 做本地 `file:` 实测，暴露出 DSH Desktop bundle 挂载时 `Config.profile` 默认值遮蔽自动检测、导致正式补丁被错误当作 `web` 的问题；由 `scene.3` 修复，切换和重启核验记录见 [`scene.3` 切换记录](https://github.com/shilei-ray/dsh-mcp-scenes/blob/main/docs/专题/scene.3-desktop-switch-2026-12-18.md)。这些真机验收的原始日志/截图保存在开发者本地，不随 npm 包分发。

`scene.2` 已在隔离 rc.4 环境追加真机复跑（109 项分页断言）：browse 14 个工具，完整文本 10,372 字符，两页返回 8,497 / 2,049 字符；debug 18 个工具，两页 8,639 / 5,569 字符（完整文本 14,034）；advanced 25 个工具，三页 8,811 / 8,450 / 1,401 字符（完整文本 18,309）；三档逐页拼回均等于页脚总长，debug/advanced 完整文本与 `scene.1` 证据逐字一致，`cursor:999999` 返回越界错误。进程级观测：`peek:true` 续读前后真实 Playwright MCP 子进程 PID 76556 与创建时间不变；一次 fresh `mcp_load` 后换成新 PID 77292，再用 `peek` 仍为 77292。详见 [`scene.2` 真机复跑记录](https://github.com/shilei-ray/dsh-mcp-scenes/blob/main/docs/专题/scene.2-rc.4-real-rerun-2026-12-18.md)。本轮模型是本地脚本队列模型，不是真实 LLM；高风险审批、管理页 UI、升级/卸载回滚未在本轮重做。

## 正式环境与未验证项

正式 `desktop` profile 的切换与重启核验是在开发者本机用本地 `file:` tgz 完成的，原始记录不随 npm 包分发；公开安装请使用上面的 npm 精确版本。两者都会注册同名 `mcp_*` 工具并接管同一批配置，不能并行启用。真实 LLM 自主选择、管理页 UI、升级/卸载回滚与六个高风险工具逐项实弹仍未重做。
