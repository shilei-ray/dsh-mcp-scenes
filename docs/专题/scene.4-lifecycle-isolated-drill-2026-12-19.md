# scene.4 隔离环境生命周期演练（2026-12-19）

> 结论：`0.1.0-scene.4`（未发布本地候选）在独立 `DSH_HOME`、独立 `drill` profile 中完成了**安装 → 托管接管 → `prepare-uninstall` 交还原生 → 移除 → 原生环境运行 → 重装 → 回退到 `scene.2` → 升级回 `scene.4`**。这是隔离环境、本地 stdio 夹具与脚本模型下的演练，不是正式 profile 切换，也不是完整管理 UI 或真实 LLM 验收。

## 环境与边界

- Windows；本机 DSH CLI，独立 `DSH_HOME` 为本次演练目录下的 `dsh-home`，目标 profile 为 `drill`；原始证据日志留在开发者本地的 `D:\ai\mcp-scenes-lab\lifecycle-drill-2026-12-19`，不随 npm 包分发。
- 受管 MCP 条目为本地 `lifecycle-fixture` stdio 夹具，按 Playwright 的 25 个工具名生成快照；没有调用真实 Playwright 浏览器，也没有把夹具结果冒充真实 Playwright 行为验收。
- 模型侧只用本地脚本 mock 回复一条普通消息，用于确认真实 DSH Web 会话能加载插件；**不是真实 LLM 自主选择工具**。
- `prepare-uninstall` 通过隔离 profile 的 DSH Web 会话命令接口执行，不是点击正式管理页完成卸载；完整管理 UI 仍未验收。
- 全程未改正式 `desktop` profile（仍为 `scene.3`），未推送 GitHub、未发布 npm、未改 dist-tag。

## 步骤与观测

| 步骤 | 操作 | 观测结果 |
|---|---|---|
| 1. 安装 scene.4 | 隔离 profile 安装本地 `dsh-mcp-scenes-0.1.0-scene.4.tgz`，确认 profile manifest 的 `dsh.profile.bundles` 登记 `dsh-mcp-scenes`；启动 DSH | 插件加载，Web 会话可用；原生 fixture 行被吸收进托管块并置 `disabled: true`；注册表记录 `lifecycle-fixture`、`on-demand`、`managed: true`、25 个工具；插件 HTTP 数据路由返回 200 |
| 2. 交还原生 | 执行 `/mcp prepare-uninstall` | 返回成功：1 条 MCP 条目交还 `dsh-mcp-client`；托管起止标记消失，生成 “Handed back to native dsh-mcp-client” 注释块，fixture 原生行不再 disabled |
| 3. 移除插件 | 停止 DSH；`pnpm remove dsh-mcp-scenes` | 依赖被移除；**但手工写入 manifest 的 bundle 登记仍在**，此时配置检查报告 bundle 无法解析（警告，退出码仍为 0）；手工移除 bundle 登记后配置检查无该插件 |
| 4. 无插件启动 | 启动同 profile | DSH 启动成功；原生 `dsh-mcp-client` 可接管 fixture；`/skill-mcp-manager/mcp` 返回 404，插件路由不再存在 |
| 5. 重装 scene.4 | 重新安装 tgz 并恢复 manifest 的 bundle 登记；启动 | DSH 启动成功；fixture 再次被吸收为 `disabled: true` 的托管影子条目，注册表仍为 25 个工具；先前的 “Handed back…” 注释可能作为普通注释残留，不影响启动与托管块 |
| 6. 回退安装版本 | 同 profile 改装本地 `dsh-mcp-scenes-0.1.0-scene.2.tgz`；启动 | 已安装包版本为 `0.1.0-scene.2`；DSH 启动成功，托管块仍被识别，注册表条目保留 |
| 7. 升级回候选 | 同 profile 再装 `dsh-mcp-scenes-0.1.0-scene.4.tgz`；启动 | 已安装包版本为 `0.1.0-scene.4`；DSH 启动成功，注册表仍为 `lifecycle-fixture`、`on-demand`、25 个工具 |

## 发现与后续注意

- 手工 `pnpm add` / `pnpm remove` 只管理依赖，不会替用户维护 DSH profile manifest 的 `dsh.profile.bundles`。从仓库试用手工安装时须确认 bundle 已登记；手工卸载时须同时移除依赖与 bundle 登记（或使用 DSH 插件管理器的“安装/卸载”）。`prepare-uninstall` 负责交还 MCP 配置，不等于卸载包本身。
- 演练暴露并修正了 `/mcp prepare-uninstall` 成功文案：旧文案让用户去删 `skill-mcp-manager` 条目，现改为卸载 `dsh-mcp-scenes`（或移除其 bundle 登记）。
- 该演练**未**验证：DSH 插件管理器图形界面的安装/卸载/升级按钮、真实 npm registry 的 `next` 安装、registry 备份文件恢复、数据目录丢失后的恢复、跨平台行为、真实 LLM 自主选择、六个高风险工具逐个实弹审批。历史 `scene.1`/`scene.2`/`scene.3` 的真机记录保持原样。

相关：[场景与验证边界](../../README.scenes.md)、[设计与安全策略](../DESIGN.scenes.zh.md)、[变更日志](../../CHANGELOG.md)。
