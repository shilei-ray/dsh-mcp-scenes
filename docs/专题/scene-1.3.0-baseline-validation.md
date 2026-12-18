# MCP 场景 fork：上游 1.3.0 基线恢复与 scene.2 验证记录

> 日期：2026-12-18（Asia/Shanghai）  
> 仓库：`D:\ai\dsh-mcp-scenes-repo`  
> 包：`dsh-mcp-scenes@0.1.0-scene.2`（本地实验，未发布）  
> 基线：`dsh-skill-mcp-manager@1.3.0`（npm 最新版；GitHub `v1.3.0` = `848447f5d74c9b0b8b1e68fbda64b8d003059630`）  
> 宿主版本：DSH `0.3.0-rc.4`（运行时只读查询）  
> 运行环境：Windows；仓库自带依赖 + 随 DSH 附带的 Node `v24.22.3`

## 1. 目标与范围

`0.1.0-scene.1` 之前只带最小副本，缺少上游的发布基线测试和完整文档。本轮做两件事：

1. 以官方 `v1.3.0` 为基线建立可追溯的本地 git 仓库，把场景实验改动导入为新提交，恢复上游测试、文档与工具目录；跑通上游显式发布基线，不修改断言、不默认放宽场景策略。
2. 修复基线测试与场景行为测试确认的缺陷，产出 `0.1.0-scene.2`，更新说明并如实记录验证边界。

不在本轮范围：重做已完成的最小副本与 `scene.1` 真机验收；发布 npm/GitHub、推送远端、切正式 `desktop` profile、修改真实注册表或配置。

## 2. 仓库与基线恢复

- 上游源码来自 GitHub 官方 tag 归档（本机 Git 直连 `github.com:443` 超时，改用 `codeload.github.com` 下载 `v1.3.0` tar.gz；归档 SHA-256 与内容校验见实验目录）。因此本仓库没有上游 git 提交历史；上游基线以单个 `vendor: import upstream v1.3.0` 快照提交固化，之后的场景改动和测试前置单独提交，便于审阅差异。
- 恢复的文件包括上游 `test/` 全套（含 `test/count-skills.mjs`、`test/e2e-playwright.mjs`、各 smoke 与 `test/security-smoke.mjs` 等）、`tools/repair-legacy-sessions.mjs`、`docs/DESIGN.zh.md`、`docs/HANDOFF.md`、`docs/专题/`、`IDEAS.md`、上游完整 `CHANGELOG.md`、`.npmignore`、`.gitignore`、`.github/` 等。
- 保留本地 fork：`lib/index.js`（场景策略与分页）、`package.json` 的实验包名/版本/描述与打包清单、`cordis.patch.yml` 与示例的插件名、`README.scenes.md`、`docs/DESIGN.scenes.zh.md`、`test/scene-smoke.mjs`、`test/fake-playwright.mjs`。
- 语言绑定：`@modelcontextprotocol/sdk`、`cross-spawn`、`yaml` 等依赖沿用上游声明；测试使用的 Node 为 DSH 运行时自带的 `v24.22.3`。

## 3. 上游发布基线对 fork 的适配

上游发布基线假定插件没有默认场景限制。fork 默认只允许 `playwright` 的 14 个 `browse` 工具，因此原本用自定义服务器名（如 `demo`、`security-smoke`、`call-guard-test`）导入插件并断言工具注册/目录/调用的测试会被场景层正确拦截。处理原则：

- 只改测试的夹具数据目录与测试专用 `scenes.json`（如 `{ "defaultScene": "browse", "scenes": { "browse": { "label": "browse", "allow": ["*"] } } }` 或对被评估服务器名精确放开），让上游功能测试仍测原功能；不改 `lib/` 里上游业务逻辑，不改断言，不改生产默认策略。
- 不能简单把测试改成 `advanced`：`advanced` 仍对 6 个 Playwright 高风险名逐次确认，而这些上游测试没有审批桩。
- 新增的测试专用策略只落在各测试自己的临时数据目录（原测试已用 `__test__` profile 哨兵与隔离 `dataDir`/`DSH_HOME`，未指向真实用户数据）。

调整的 7 个上游测试：

| 测试 | 为何需要场景前置 |
|---|---|
| `test/catalog-smoke.mjs` | 自定义 `demo` on-demand 服务器需在目录注入/压缩重注场景中可见 |
| `test/tool-disable-smoke.mjs` | 自定义 `demo` eager 服务器的允许工具需真实注册，才能断言禁用黑名单边界 |
| `test/mcp-load-schema-smoke.mjs` | `bridge`/`direct` 自定义服务器需被 `mcp_load` 与 eager 注册看见 |
| `test/mcp-call-guard-smoke.mjs` | `call-guard-test` 需真实经桥/eager 执行并返回错误上下文 |
| `test/mcp-result-smoke.mjs` | `result-probe` 需返回图片/结构化结果投影 |
| `test/session-isolate-smoke.mjs` | `session-isolate-test` 需两会话各自启动独立 stdio 进程 |
| `test/security-smoke.mjs` | `security-smoke` eager 等夹具需真实注册/调用，以验证环境过滤、审批、降级、备份等原有行为 |

`test/fake-playwright.mjs` 与测试夹具只做了与 fork 兼容相关的调整（例如在工具声明/输出中保留所需信息），不涉及生产代码。`ui-smoke`、`import-smoke` 等其余基线测试未改，实跑通过。

## 4. 验证结果

### 4.1 语法检查

14 个文件 `node --check` 全部通过（exit 0）：上游 7 个 `lib/*`/`client/client.js` 清单文件，加 `lib/session-audit.js`，加 `test/fake-playwright.mjs`、`test/helpers/scene-fixture.mjs`、`test/helpers/scene-harness.mjs`，加 3 个场景测试文件。

### 4.2 上游 1.3.0 发布基线（16/16 通过）

按 `AGENTS.md` 显式清单逐项运行，全部 exit 0，无跳过、无豁免：

| # | 测试 | 结果 |
|---:|---|---|
| 1 | `test/smoke.mjs` | 通过 |
| 2 | `test/schema-check.mjs` | 通过 |
| 3 | `test/skill-smoke.mjs` | 通过 |
| 4 | `test/watcher-smoke.mjs` | 通过 |
| 5 | `test/import-smoke.mjs` | 通过 |
| 6 | `test/ui-smoke.mjs` | 通过 |
| 7 | `test/frontmatter-smoke.mjs` | 通过 |
| 8 | `test/catalog-smoke.mjs` | 通过 |
| 9 | `test/tool-disable-smoke.mjs` | 通过 |
| 10 | `test/session-isolate-smoke.mjs` | 通过 |
| 11 | `test/mcp-call-guard-smoke.mjs` | 通过 |
| 12 | `test/mcp-result-smoke.mjs` | 通过 |
| 13 | `test/mcp-load-schema-smoke.mjs` | 通过 |
| 14 | `test/session-audit-smoke.mjs` | 通过 |
| 15 | `test/security-smoke.mjs` | 通过 |
| 16 | `test/stdio-transport-smoke.mjs` | 通过；含真实子进程的 e2e 节实际运行（`4.1 OS pipe + oversized response recovery` 一类输出），不是沙箱跳过 |

说明：`test/e2e-playwright.mjs` 按上游约定不属于发布基线，未运行；`test/count-skills.mjs` 是统计工具，不是测试。

### 4.3 场景行为回归（19 + 14 + 7 通过）

| 测试 | 结果声明 | 覆盖摘要 |
|---|---|---|
| `test/scene-smoke.mjs` | `SCENE_SMOKE_OK 19 checks` | 真实 MCP SDK 连接本地 stdio 夹具；默认三场景 14/18/25、on-demand `mcp_load` 可见清单、模型目录、`mcp_call` 拒绝先于审批、逐次确认只放行 `allowed-once`、eager 原生工具按会话注册/降级移除、两个 agent 隔离、大目录分页回归 |
| `test/scene-policy-smoke.mjs` | `SCENE_POLICY_SMOKE_OK 14 checks` | 自定义 `scenes.json` 的规整/回退、自定义场景名提示、别名切换与回执、旧快照/旧 eager schema 不越过新场景、未知服务器/工具默认拒绝、审批返回非 `allowed-once` 拒绝、eager 切换失败恢复、注册到一半失败时原子清理 |
| `test/scene-pagination-smoke.mjs` | `SCENE_PAGINATION_SMOKE_OK 7 checks` | 多页声明与正文长度、页内不超 9,000、逐页拼接无损、续读不重载、`cursor: 0` 行为、非法/越界 cursor 报错、超长单行硬切、非 BMP 字符代理对不被切开、长工具名边界 |

版本号改为 `0.1.0-scene.2` 后的最终复跑记录（未入库）：`D:\ai\mcp-scenes-lab\validation\p2-final-2026-12-18\`（每项独立日志 + `summary.json`；33 步 = 14 项语法检查 + 16 项上游基线 + 3 项场景回归，全部通过）。此后 `scene.2` 还在隔离 DSH rc.4 追加了真实 Playwright 复跑，与本文的 mock/夹具/基线验证分开记录于 [`scene.2-rc.4-real-rerun-2026-12-18.md`](scene.2-rc.4-real-rerun-2026-12-18.md)。

## 5. 本轮发现与修复

| 问题 | 触发 | 处理 |
|---|---|---|
| 上游基线缺失 | 最小副本只有 `scene-smoke` | 以官方 tag 恢复全部测试/工具/文档并跑通 16/16 |
| 7 个上游测试在默认 `browse` 下被正确拦截 | 默认策略生效导致原夹具工具不可见 | 测试专用 `scenes.json` 放开夹具服务器，生产默认策略不放宽 |
| `ensureEager` 中途注册失败会留下半套新场景原生工具 | 策略测试把注入失败点放在会话第 2 个 debug 工具上，旧逻辑清不干净 | 先登记本次 disposer 集合并 try/catch；失败时只释放本次已登记项并清除映射；`switchScene` 继续恢复旧场景 |
| 自定义场景名仍显示默认提示 | `sceneDeniedMessage`、`sceneStatusText` 与命令描述硬编码 browse/debug/advanced | 从 `sceneSetup.scenes` 动态生成，默认输出保持不变 |
| `mcp_load` 硬切超长单行可能切开 UTF-16 代理对 | 无换行边界时按 8800 码元直切，落在 emoji 等代理对中间 | 切点在高低代理之间时回退 1 个码元，再截页；仍守 9,000 字符上限 |

测试代码自身也修正过两处：直接调用 `mcp_call` 的返回值是 MCP 投影对象，不能读 `.text`；分页首请求默认用 `peek: true` 避免误触发重连断言。最终结果以全绿数据为准。

## 6. 明确未验证 / 未执行

- 本文的基线验证只覆盖隔离 mock 宿主、真实 MCP SDK 本地 stdio 夹具与恢复后的上游发布基线。改动前的 `scene.1` 已在独立 DSH `0.3.0-rc.4` + 真实 Playwright + 本地脚本模型环境验收：`scene.0` 的 browse/debug/advanced、审批弹窗/允许一次/逐次确认/拒绝、会话隔离、重启复位，以及 `scene.1` 分页修复后的 debug 两页 8,639 / 5,569（总 14,034）、advanced 三页 8,811 / 8,450 / 1,401（总 18,309）与越界 cursor 报错。记录见 `D:\ai\mcp-scenes-lab\real-trial\VALIDATION-2026-12-18.md` 与 `DELIVERY-2026-12-18.md`。
- **`scene.2` 的 rc.4 真机复跑范围**见 [`scene.2-rc.4-real-rerun-2026-12-18.md`](scene.2-rc.4-real-rerun-2026-12-18.md)：在独立实验 DSH home 默认 browse、命令切换三档、真实 Playwright 可见数 14/18/25、browse/debug/advanced 分页全文还原（10,372 / 14,034 / 18,309 字符）、越界 cursor 报错，以及 `peek` 续读不重启 MCP 子进程而 fresh load 会替换 PID。该轮用本地脚本队列模型，不是真实 LLM；**未重做六个高风险工具逐个审批实弹、管理页 UI、升级/卸载回滚，也未切正式 profile**。
- 真实 LLM 自主选择工具、所有高风险工具逐个实弹确认、管理页图形界面变更、升级/卸载回滚未验证；本 fork 未改管理页 UI。
- 未发布 npm/GitHub，未 push 到任何远端；本仓库当前为本地 git 仓库。真实 `desktop` profile、已装插件、正式注册表与配置均未改动。
- 上游 1.3.0 之后的更新不在本轮范围；基线固定为 `v1.3.0`（检查时为 npm 最新）。

## 7. 复现命令

在仓库根、用带依赖的 Node 环境：

```powershell
# 语法检查（示例）
node --check lib/index.js
node --check lib/mcp-result.js
node --check lib/stdio-transport.js
node --check lib/child-env.js
node --check lib/skill.js
node --check lib/ui.js
node --check lib/session-audit.js
node --check client/client.js
node --check test/scene-smoke.mjs
node --check test/scene-policy-smoke.mjs
node --check test/scene-pagination-smoke.mjs

# 上游 1.3.0 基线 16 项（见 AGENTS.md 显式清单）
node test/smoke.mjs
node test/schema-check.mjs
node test/skill-smoke.mjs
node test/watcher-smoke.mjs
node test/import-smoke.mjs
node test/ui-smoke.mjs
node test/frontmatter-smoke.mjs
node test/catalog-smoke.mjs
node test/tool-disable-smoke.mjs
node test/session-isolate-smoke.mjs
node test/mcp-call-guard-smoke.mjs
node test/mcp-result-smoke.mjs
node test/mcp-load-schema-smoke.mjs
node test/session-audit-smoke.mjs
node test/security-smoke.mjs
node test/stdio-transport-smoke.mjs

# 场景三层回归
node test/scene-smoke.mjs
node test/scene-policy-smoke.mjs
node test/scene-pagination-smoke.mjs
```
