# scene.2 隔离 DSH rc.4 真机复跑记录（2026-12-18）

> 结论：`dsh-mcp-scenes@0.1.0-scene.2` 已装入独立的 DSH `0.3.0-rc.4` 实验环境，用**真实 Playwright MCP** 复跑了默认场景、对话内命令切换、`mcp_load` 分页还原、越界 `cursor` 报错与续读不重载。脚本模型的**本地** `mcp_load` 工具消息共捕获 109 项断言，全部通过。
>
> 边界：本轮由本地脚本队列模型驱动，**不是真实 LLM**；只在独立 `DSH_HOME` 实验环境进行。未发布 npm/GitHub、未推送远端、未切换正式 `desktop` profile。未重做六个高风险工具逐个实弹审批、管理页 UI、升级/卸载回滚。

## 1. 安装与环境

| 项 | 实际值 |
|---|---|
| 安装形态 | 本地打包的 `scene.2` tgz 装进隔离 profile，非 npm 发布、非 link |
| 隔离 DSH home | `D:\ai\mcp-scenes-lab\real-trial\dsh-home` |
| profile / 端口 | `web`；`127.0.0.1:63437`（仅本地） |
| 宿主启动 | 本机官方运行时 `dsh.cmd web --no-open --port 63437`；日志 `scene2-run\web-scene2.stdout.log` |
| 宿主版本 | DSH `0.3.0-rc.4` |
| 已装插件 | `dsh-mcp-scenes@0.1.0-scene.2`；隔离 `node_modules\dsh-mcp-scenes\lib\index.js` 与源码哈希一致 |
| 真实 MCP 服务器 | Playwright MCP `@playwright/mcp` `1.66.0-alpha-2026-11-18`（serverName `Playwright`），MCP 子进程运行于本机 `msedge` 持久 context |
| 模型侧 | 本地 OpenAI 兼容脚本服务 `mock-model-scene2.mjs`（`127.0.0.1:61234/v1`，provider `mock-lab` / model `scene-mock`）；HTTP 请求由真实 DSH 宿主发出，操作序列来自预先排队的脚本 |
| 浏览器与取证 | `playwright-core` 驱动 `msedge` headless，隔离页面 `edge-profile`；经真实隔离 GUI 输入/读取，并用真实网关 RPC 调斜杠命令 |

产物哈希（SHA-256）：

| 文件 | 字节 | SHA-256 |
|---|---:|---|
| `scene2-run\dsh-mcp-scenes-0.1.0-scene.2.tgz` | 753,719 | `828869FEB720F36D4F55239F5DE79B8CCA85F30B7ABB81675CE83A9FBD55AB32` |
| 仓库 `package.json` | 1,874 | `30E727DB767C6D0B08AB161F664CFEC79D6376E65C7F78DE89D4443483F63ABD` |
| `lib/index.js`（源码与隔离安装副本相同） | 99,469 | `B659E78E58709EC4CDB04BE012C46D18FA00A9CFA3797B2E782F898D5F741696` |

代码已在仓库本地提交 `bf01c1d`（`feat(scenes): restore upstream 1.3.0 baseline and harden scene.2`）；本记录与 5 份现状文档更新收入后续本地 docs 提交，均未 push。

## 2. 默认场景与 `/mcp-scene` 切换

1. 在隔离 GUI 新建会话并发一条纯文本；新会话初始场景为 `browse`，命令 `/mcp-scene` 状态回执列出 14 项。新建会话截图 `pages\baseline.png`、`pages\new-session.png`，输出 `baseline.out`。
2. 在隔离页内调用真实 `/api/commands/execute` 网关，依次执行 `/mcp-scene debug`、`/mcp-scene advanced`、`/mcp-scene browse`；三条回执均为 `result.kind: "success"`，commandId 分别为 `cmd-5e1bb523-2/3/4`。RPC 原文/回执在 `pages\rpc-switch-back-browse.json`、`pages\rpc-*-ui.txt`。
3. 动态状态提示在真实命令中正常显示默认三档及说明（基础浏览、网页调试、高级操作；只影响当前对话；新对话默认 `browse`）。本轮使用默认场景名；自定义场景名的动态帮助只在隔离行为测试中验证，未在真机另建 `scenes.json`。

切换后逐档调用真实桥的 `mcp_load`，统计模型可见定义中的 `browser_*` 工具数与全文长度：

| 场景 | 可见工具数 | 完整定义字符数（重建后） | 新增于上一档的工具 |
|---|---:|---:|---|
| `browse` | 14 | 10,372 | 基础浏览集合（见验证报告 `reassembled.browse.toolNames`） |
| `debug` | 18 | 14,034 | `browser_console_messages`、`browser_network_request`、`browser_network_requests`、`browser_emulate_media` |
| `advanced` | 25 | 18,309 | `browser_close`、`browser_handle_dialog`、`browser_evaluate`、`browser_file_upload`、`browser_drop`、`browser_run_code_unsafe`、`browser_drag` |

完整全文 SHA-256：`browse` `670AFC3636748D73894E1B0C7DEF58300FDA2A6BB6A710F618F09D4142E4566F`；`debug` `3F8C10A7ED5AD3D2FE0D7EA01F091281E590702179AD03F01C1E78CACB332827`；`advanced` `FF6DCE0BC5DBB3260D8129B296D70E2F542D4F77BFEB18F4A2AE401DF215AC93`。

`debug` 与 `advanced` 的全文与 `scene.1` 的隔离验收留档 `scene1-pages\debug-full.txt`、`advanced-full.txt` 逐字相同，各分页也分别与旧档对应页逐字相同。`scene.1` 当时未保存 `browse` 全文，本轮只验证 `browse` 自身两页拼回一致、14 项工具与三档包含关系，不宣称与旧 `browse` 做逐字对比。

## 3. 分页：原始返回、续读与还原

表中 `rawChars` 是模型经真实宿主拿到的 `mcp_load` 工具原文长度（含页脚）；`contentChars` 是其中工具定义正文长度。首字节偏移按 JS 字符串 UTF-16 码元，与页脚 `characters` 同口径。所有字节数都是字符数，不是 UTF-8 字节数。

| 场景 | 调用 | 入参 | 原始返回字符 | 正文字符 | 页脚声明的区间 / 下一页 |
|---|---|---|---:|---:|---|
| browse | `mcp_load` `call_lab_1` | fresh `{name:"playwright"}` | 8,497 | 8,323 | `1–8323 of 10372`，`cursor:8323` |
| browse | `mcp_load` `call_lab_2` | `{name:"playwright",peek:true,cursor:8323}` | 2,049 | 2,049 | 末页无页脚 |
| debug | `mcp_load` `call_lab_3` | fresh `{name:"playwright"}` | 8,639 | 8,465 | `1–8465 of 14034`，`cursor:8465` |
| debug | `mcp_load` `call_lab_4` | `{name:"playwright",peek:true,cursor:8465}` | 5,569 | 5,569 | 末页无页脚 |
| advanced | `mcp_load` `call_lab_5` | fresh `{name:"playwright"}`（本轮切到 advanced 后首次） | 8,811 | 8,637 | `1–8637 of 18309`，`cursor:8637` |
| advanced | `mcp_load` `call_lab_6` | `{name:"playwright",peek:true,cursor:8637}` | 8,450 | 8,271 | `8638–16908 of 18309`，`cursor:16908` |
| advanced | `mcp_load` `call_lab_7` | `{name:"playwright",peek:true,cursor:16908}` | 1,401 | 1,401 | 末页无页脚 |

- 去掉每页页脚（页脚由空行 + `[mcp_load pagination: ...]` 组成）后按序拼接：`browse` 8,323 + 2,049 = **10,372**；`debug` 8,465 + 5,569 = **14,034**；`advanced` 8,637 + 8,271 + 1,401 = **18,309**。三者与各自页脚总长一致，工具数分别为 14 / 18 / 25。
- 返回原文哈希、每页 `contentChars/footer.nextCursor` 等逐页数据见 `pages\pagination-verification.json`。
- 页脚里的工具原文均在完整行后换页（找到最后一个换行才切）；因此 `scene.2` 的 UTF-16 代理对硬切保护**没有在本轮真机触发**，它仍只在隔离单测构造的场景中验证。

### 越界 `cursor`

`call_lab_8`：`{name:"playwright",peek:true,cursor:999999}`。模型收到的工具原文为：

```text
Error: mcp_load cursor 999999 is outside the 18309-character result; omit cursor to start from the first page
```

（109 字符）与 `scene.1` 留档 `scene1-pages\invalid-cursor.txt` 逐字一致；真实会话仍正常继续并结束该轮，没有重启 MCP。

## 4. 进程级观察：`peek` 不重启 MCP，fresh `mcp_load` 会重启

只读查询 `Win32_Process`，按隔离 DSH 宿主进程 pid `71776` 的子进程定位真实 Playwright MCP 子进程（命令行 `... node.exe ...@playwright\mcp\cli.js --browser msedge --user-data-dir ...\real-trial\edge-profile`）；每个动作前后快照存 `pages\*-before.json` / `*-after.json`。

| 动作 | 调用与返回 | 执行前 MCP 子进程 | 执行后 MCP 子进程 | 结论 |
|---|---|---|---|---|
| `peek` 再读末页 | `call_lab_9`：`peek:true,cursor:16908`；1,401 字符，与 `call_lab_7` 相同 | pid `76556`，创建时间 `2026-12-18T13:36:01.2111900Z` | pid `76556`，创建时间不变 | `peek` 只读当前连接，不重启 |
| fresh `mcp_load` | `call_lab_10`：`{name:"playwright"}`；8,811 字符，与首次 advanced 第一页 `call_lab_5` 相同 | pid `76556`，同上 | pid `77292`，创建时间 `2026-12-18T13:37:58.6938680Z`（父进程仍 `71776`） | fresh load 主动重连并替换 MCP 子进程 |
| 重载后的 `peek` | `call_lab_11`：`peek:true,cursor:8637`；8,450 字符，与 `call_lab_6` 相同 | pid `77292`，创建时间 `13:37:58.6938680Z` | pid `77292`，创建时间不变 | 新连接上的 `peek` 续读同样不重启 |

时间为 UTC（本机 +08:00 晚）。`mock-model\requests.jsonl` 是脚本模型服务记录的真实请求体，工具结果取自 `role:"tool"` 的 `m.text`；每轮历史回放会使同一条工具结果出现在后续多个请求里，所以报告中的 `requestN: 24` 是最后出现它的模型请求序号，不是第 24 次工具调用。工具调用身份以 `toolCallId`（`call_lab_1`…`call_lab_11`）为准。

## 5. 验证脚本与结果

入口共 11 次真实 `mcp_load`（`call_lab_1`…`call_lab_11`）。`verify-pages.mjs` 从 `mock-model\requests.jsonl` 提取这些 `role:"tool"` 消息原文与进程快照，断言：

- 10 个正常页：长度、正文区间、页脚 `next/cursor/total`、工具数、工具名顺序；三档拼回全文并核对总长、工具数与已知全文哈希；
- `scene1Regression`：`debug`/`advanced` 全文与 `scene.1` 留档逐字相同；越界错误与旧留档逐字相同；
- 进程探针：`peek` 前后同一 PID/创建时间；fresh load 后 PID 改变且创建时间更新；重载后 `peek` 保持新 PID；
- 打印 `checks: 109`（数字）并写报告；失败即非零退出。

运行：`node verify-pages.mjs` 退出码 `0`；报告 `pages\pagination-verification.json`（6,589 字节，SHA-256 `9C02EC05483DC5CB9CDDB9757A42F0AEB1813A891F0698E352C01946229247C5`），运行输出 `verify-pages.out`。原始收发与每轮动作/输出见 `scene2-run\actions-*.json`、`*.out`、`pages\*.png`、`pages\tool-call_lab_N.txt` 与 `mock-model\requests.jsonl`。

## 6. 边界核对与仍未验证

运行结束、清理隔离进程前记录 `scene2-run\boundary-pre-cleanup.json`：正式环境四份关键文件 SHA-256 均与开工前一致——`desktop\package.json` `D36A0BE3…BBDDA3`、`desktop\cordis.patch.yml` `301F9FFE…AB2AF8`、`desktop\node_modules\dsh-skill-mcp-manager\package.json` `0D7FEA30…76D354`（仍 `1.3.0`）、`registry.json` `0B0DE447…1E7E0563`；正式 `package.json`/`cordis.patch.yml` 不含 `dsh-mcp-scenes`。隔离 profile 的 `cordis.patch.yml` 已完整落盘；隔离 home 没有 `scenes.json`，本轮走内置默认策略。

本轮覆盖与未覆盖：

- **已真实覆盖**：官方 rc.4 宿主加载本地 `scene.2` 包；隔离 GUI 新建对话默认 `browse`；真实桥 `/mcp-scene` 在 `debug`/`advanced`/`browse` 间切换；真实 Playwright 工具清单 14/18/25；三档 `mcp_load` 分页、页脚 `cursor` 续读、全文无损拼回；越界 cursor 报错；`peek` 前后同一 MCP 子进程与 fresh load 换 PID。
- **仅隔离行为测试覆盖、本轮未真机重做**：真实 LLM 自主选择是否按目录调用；六个高风险工具（`browser_evaluate`、`browser_run_code_unsafe`、`browser_file_upload`、`browser_drop`、`browser_drag`、`browser_handle_dialog`）逐个实弹审批与拒绝重试；自定义场景名/自定义 `scenes.json`；格式损坏的 `scenes.json` 降级告警；旧快照/旧 schema 绕过；场景切换时 eager 注册失败的原子回滚（本轮 Playwright 在隔离环境是 on-demand，且未被注册为 eager）；分页硬切代理对（真实返回页都在换行处切）；管理页 UI；升级/安装回滚/卸载。
- **沿用 `scene.1` 历史证据、本轮未重复**：审批弹窗/允许一次/逐次确认/拒绝的 UI 实弹、会话隔离、重启复位、真实网页 `navigate`/`evaluate` 操作。详见 `D:\ai\mcp-scenes-lab\real-trial\VALIDATION-2026-12-18.md` 与 `DELIVERY-2026-12-18.md`。
- **未执行**：任何 npm publish、GitHub 发布、远程 push、正式 `desktop` 安装切换或正式 GUI（`127.0.0.1:54019`）操作。`scene.2` 仍是隔离验证版，不是生产放行。

清理仅针对本轮隔离进程；最终收尾状态与证据哈希清单见 `scene2-run\boundary-final.json`、`scene2-run\SHA256SUMS.txt`。
