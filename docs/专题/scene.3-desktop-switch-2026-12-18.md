# scene.3 正式 desktop 切换与重启核验（2026-12-18）

> 范围：把 `dsh-mcp-scenes` 从 `0.1.0-scene.2` 换成修复桌面端 profile 定位后的 `0.1.0-scene.3`，只在本机做本地 `file:` 安装与重启核验。**没有发布到 npm/GitHub，没有 `git push`，没有推送 tag。** 本轮没有在正式环境重跑真实 LLM 对话或六个高风险工具的逐项审批实弹。

## 1. 为什么切 scene.3

scene.2 装上正式 desktop 后，GUI 确实能加载并默认使用 browse，但磁盘上被 reconcile 改写的却是 **web** profile 的补丁，而不是 desktop 的。根因是 Desktop 的 bundle 挂载层给 `Config.profile` 注入了默认值 `web`，覆盖了插件原本靠进程参数做的自动检测。

scene.3 的修复（详见 [DESIGN.scenes.zh.md](../DESIGN.scenes.zh.md)）：

- `Config.profile` 默认值改为空字符串，表示自动检测；显式配置仍然优先。
- 自动检测顺序：`--profile <name>` / `--profile=<name>` → Electron 位置参数 `<DSH_HOME>/profiles/<name>` → 回退 `web`。
- 位置参数只接受 `profiles` 的直接子目录，拒绝越界或伪造路径。
- 新增 `test/scene-profile-smoke.mjs`（20 checks），覆盖 schema 默认、各参数形态、显式优先、拒绝与回退，以及隔离 `apply` 只改目标 profile。

本轮验证脚本 `D:\ai\mcp-scenes-lab\validation\run-scene3.mjs` 的结果为 **35 PASS / 0 FAIL**：语法检查 15 项、上游 1.3.0 发布基线 16/16、`scene-smoke` 19、`scene-policy-smoke` 14、`scene-pagination-smoke` 7、`scene-profile-smoke` 20。证据在 `D:\ai\mcp-scenes-lab\validation\scene3-2026-12-18\summary.json`。

## 2. 打包与正式安装

- 本地提交：`27ed108 fix(scenes): detect desktop profile for scene.3 and verify baseline`（分支 `feat/mcp-scenes`，未 push）。本记录单独作为其后的文档提交。
- 打包命令：bundled Node v24.22.3 + pnpm，`pnpm --dir D:\ai\dsh-mcp-scenes-repo pack --pack-destination D:\ai\plugins`。
- 产物：`D:\ai\plugins\dsh-mcp-scenes-0.1.0-scene.3.tgz`，756,597 B，SHA-256 `1E35096F37DB93A3F400E865FEAC110CC42961F8CC038D770BF78C669223DBCC`，20 个文件。
- 安装方式：把正式 `desktop` profile 的依赖从 `file:D:/ai/plugins/dsh-mcp-scenes-0.1.0-scene.2.tgz` 改为 scene.3 的 tgz，再执行 bundled Node v24.22.3 + bundled pnpm（实际版本 11.28.5；`--dir C:\Users\23935\.dsh\profiles\desktop install --offline --ignore-scripts`）。pnpm 输出 `Packages: +1 -43`，锁文件从 scene.2 切到 scene.3。
- 切换前备份与清单：`D:\ai\mcp-scenes-lab\scene3-switch-2026-12-18\backup\`、`before-manifest.json`。

安装后的磁盘状态：

| 文件 | 结果 |
|---|---|
| `desktop\node_modules\dsh-mcp-scenes\package.json` | `dsh-mcp-scenes@0.1.0-scene.3`，真实目录（`LinkType` 为空，符合本地 `file:` tgz 的拷贝形态） |
| `desktop\node_modules\dsh-mcp-scenes\lib\index.js` | 100,774 B，SHA-256 `0B1A854F28F7EFC88458D61A36A29DE60B802B4D47A6354147530178C6CB0D10`，与仓库源码一致 |
| `desktop\package.json` | SHA-256 `4DA446DD78DA02A97E9986D0DA9726BB433188CD94517D5989C1D3E605CEBE89`，1888 B，mtime 21:58:15 |
| `desktop\pnpm-lock.yaml` | SHA-256 `0D7F1596289302738BB1BCA3887303883A17E88304864A8DB074414DA78872F9`，229,357 B，锁中 5 处引用 scene.3 |

## 3. 重启过程的异常（如实记录）

本轮用了一个独立 PowerShell helper：先对旧 Electron 主进程发 `CloseMainWindow`，等它退出后再启动新实例。实际结果是：

1. 21:59:03 helper 启动（PID 66964）；21:59:13 开始关闭旧主进程 PID 33876，`CloseMainWindow` 返回 `True`。
2. 等 20 秒后旧主进程仍在（`WaitForExit(20000)` → `False`），说明它没有响应优雅关闭。
3. 21:59:34 第一次 `taskkill /PID 33876 /T` 没带 `/F`，只能杀掉部分子进程；21:59:38 改用 `taskkill /PID 33876 /T /F`，进程树被强制结束。
4. helper 的日志到此中止，PID 66964 已消失；`restart-result.json` 仍停在中间态 `status: waiting`。说明它也被连带的进程清理带走了，没有走到“启动新实例”这一步。
5. 从 21:59:38 到 22:01:52 桌面窗口消失了约 2 分 14 秒。新实例是**用户手动重新打开**的，不是 helper 的成果。

日志保留在 `scene3-switch-2026-12-18\restart-helper.log`；`restart-result.json` 是陈旧的中间状态，不能当成成功结果引用。教训：不要从待关闭应用的子进程树里强杀整棵树；要么让用户手动重启，要么由明显不在该进程树里的独立启动者来做，并且重启后的结论只以独立观察到的进程和磁盘状态为准。

## 4. 用户重开后的真实状态（独立核验）

观察时间：2026-12-18 22:02:18–22:02:26（Asia/Shanghai）。结构化记录：`D:\ai\mcp-scenes-lab\scene3-switch-2026-12-18\post-restart-verification.json`。

| 核验项 | 实测结果 |
|---|---|
| 新 Electron 主进程 | PID **65044**，启动时间 22:01:52 |
| 新 desktop host | PID **51180**，启动时间 22:01:52，命令行参数含 `...\dsh-desktop-host\lib\index.js ... C:\Users\23935\.dsh\profiles\desktop ...` |
| 旧进程 | PID 33876 / 62828 已不存在 |
| 新 GUI 监听 | `127.0.0.1:59843`（旧地址是 62905）；新会话为 22:02 之后的 `http://127.0.0.1:59843` |
| 加载的桌面 bundle | 安装目录中 `dsh-mcp-scenes@0.1.0-scene.3`，`lib/index.js` 哈希与提交源码一致 |
| desktop `cordis.patch.yml` | 大小 7098 → **7258 B**；SHA-256 从 `301F9FFE6DA2F29952068071963E8ACB80B22E7FE539AABDCCEBE9EC11AB2AF8` 变为 **`8B13A0BBBD73AEF2F57B38E5D20C8E708AFCDD78909C6AB16569BD273F922176`**；mtime `2026-12-18T22:01:55.7267748+08:00` |
| 写入内容 | 补丁第 225–243 行出现插件托管块 `# ── Managed MCP servers (dsh-skill-mcp-manager, disabled shadow entries) ──` … `# ── End managed MCP servers ...`；里面只有一条 `id: mcp-playwright`、`name: "@deepseek-ai/dsh-mcp-client"` 的 shadow insert，`disabled: true`，param 保留 node/ playwright cli / msedge / profile / cwd 等原配置；托管块之外不再有原生 `id: mcp-playwright` insert |
| 插件自动备份 | `desktop\cordis.patch.yml.bak-1797602515719`（7098 B，mtime 22:01:55），即 reconcile 前内容 |
| web `cordis.patch.yml` | SHA-256 仍为 `96C6B04B4D67A143B0B2408F992DF5475A77A9736A199B608E9C8CC867220EB6`，2527 B，mtime 仍是 2026-12-04T23:44:07；**没有被本轮启动改写** |
| `skill-mcp-manager\registry.json` | SHA-256 仍为 `0B0DE447EF40D647C219C8DB7BD1ABC5F3630E043E6CCEF7D57CF9191E7E0563`，内容仍是 playwright 一条（tier `on-demand`，25 个工具，disabledTools 空，metaFetchedAt `2026-12-17T13:50:36.459Z`） |
| desktop `cordis.yml` | SHA-256 仍为 `C300DCF2EBC5F02062D6591268D29D3DB6FE45E0CB138F5467276FE2BA06076E` |

### 结论与边界

- **已证实**：重启后的正式 desktop 进程加载了 scene.3，并首次在启动时把 reconcile 指向 desktop profile；桌面端原有的 Playwright MCP 注册配置被收进插件托管块，web profile 未再被本轮启动误改，用户原有模型/主题等桌面补丁内容保留。
- **未做**：本轮没有在正式 desktop 里重跑真实 LLM 对话或工具调用；正式环境的实际工具可见性/命令切换没有重新录制。scene.2 之前观察到的 GUI 未加载场景插件、默认 browse 可见数 14 等现象不再与本版本等同。高风险 `evaluate`/`run_code_unsafe`/`file_upload`/`drop`/`drag`/`handle_dialog` 的逐项实弹也没有重做；不要把这轮磁盘级核验当成完整生产验收。
- **未发布**：`dsh-mcp-scenes` 仍未发 npm/GitHub，仓库没有 push，也没有新 tag。

## 5. 回退线索

- `scene3-switch-2026-12-18\backup\desktop\`：切换前的 `package.json`、`cordis.patch.yml`、`cordis.yml`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`。
- `scene3-switch-2026-12-18\backup\web\cordis.patch.yml`、`backup\registry-before.json`：切换前的 web 补丁与注册表。
- `scene3-switch-2026-12-18\backup\installed-dsh-mcp-scenes-scene2\`：切换前正式 desktop 实际安装的 scene.2 拷贝目录。
- 回退时应先退出 DSH 并确认进程已退出，再恢复包依赖、安装 scene.2 tgz 并还原补丁；不要在多实例运行时改。更早的 scene.1 及原始 `dsh-skill-mcp-manager` 形态备份在 `~/.dsh` 的 `dsh-mcp-scenes-2026-12-17` 等目录中，可进一步对比。
