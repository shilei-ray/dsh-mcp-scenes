# `scene.4` 六高风险工具隔离实弹验收记录

> 时间：2026-12-19 01:32–01:38（Asia/Shanghai）。范围：Windows 本机、独立 `DSH_HOME`、`web` profile、本地安装的 `dsh-mcp-scenes@0.1.0-scene.4`、真实 DSH `0.3.0-rc.4`、真实 Playwright MCP `1.66.0-alpha-2026-11-18`，以及真实 DSH Web UI 中的人工审批。**本轮由本地脚本队列模型驱动，不是真实 LLM 自主决策；审批由人逐次点击「允许一次」，未勾选长期放行。** 只验证六个高风险工具在 `advanced` 中的真实审批闸口与成功执行路径，不包含真实模型对抗、批量/长期放行、完整管理 UI、正式 profile 切换、推送或发布。

## 环境与隔离

- 验收根目录：`D:\ai\mcp-scenes-lab\high-risk-acceptance-2026-12-19`。模型、夹具 HTTP 服务（`127.0.0.1:61235`）、DSH Web 进程、浏览器 profile 与会话日志都在此目录下；DSH 启动时工作区为隔离的 `fresh-run` 目录，没有向正式工作区写入。
- 最终一轮使用 `fresh-run\`：`DSH_HOME` 为 `fresh-run\dsh-home`，`web` 端口 `53872`，隔离插件版本实测 `dsh-mcp-scenes@0.1.0-scene.4`（本地 `file:` 拷贝）。正式 `desktop` profile 的 `scene.3` 安装未改动。
- 模型：隔离的本地脚本队列模型。它只按预设动作依次请求 `mcp_load` / `mcp_call` 等工具，不是 LLM；因此本轮证明的是宿主、场景过滤、真实审批服务、工具桥与真实 Playwright MCP 的执行链路，不是模型会如何选择或规避审批。
- 审批：真实 DSH Web UI 的审批卡片。每张卡片正文为「MCP 场景『高级操作』中的高风险工具：`playwright/<工具名>`。本次确认只允许这一次调用；请不要勾选长期放行。」，审批脚本在卡片出现后截图并仅点击「允许一次」；审批前该工具的模拟服务请求数为 0。
- 夹具页：`http://127.0.0.1:61235/lab/high-risk`，每个操作成功后把结果写进页面：`EVAL_OK`、`RUNCODE_OK`、`UPLOAD_OK hr-fixture.txt 13`、`DRAG_OK`、`DROP_OK`、`DIALOG_ACCEPTED`。上传的夹具是 13 字节纯文本 `hr-fixture.txt`。
- 会话与证据：`fresh-run\dsh-home\sessions\session-19edc4c6-2c2b-4bf2-8943-3985120ddde8`；审批记录 `fresh-run\approvals.json` 与 `fresh-run\approvals\01..06-*.png`；最终 UI 文本/截图 `fresh-run\pages\final-ui.txt`、`fresh-run\pages\final-ui.png`；工具实际请求/返回摘录 `mock-model\requests.jsonl`（#34–#45）。

## 执行经过

1. 在隔离 DSH Web 会话里发送普通消息：「请在新进程里完整执行一次六类高风险操作的隔离验收。」
2. 脚本模型先按 `advanced` 过滤后的目录执行 `mcp_load(playwright)`，再导航到夹具页。
3. 随后依次发出六个高风险工具调用。每个调用在真正到达 Playwright 前都弹出独立审批卡片；人工逐次点击「允许一次」，前一个成功后队列才进入下一个：

   | 顺序 | 工具 | 真实审批卡片时间（UTC，2026-12-18） | 本地时间 | 结果 |
   |---|---|---|---|---|
   | 1 | `playwright/browser_evaluate` | 17:37:43.008Z | 01:37:43 | `call_lab_31` 返回 `"EVAL_OK"`，页面显示 `EVAL EVAL_OK` |
   | 2 | `playwright/browser_run_code_unsafe` | 17:37:44.426Z | 01:37:44 | `call_lab_32` 返回 `"RUNCODE_OK"`，页面显示 `RUNCODE RUNCODE_OK` |
   | 3 | `playwright/browser_file_upload` | 17:37:45.827Z | 01:37:45 | 先 click 打开 file chooser（modal state 提示可由 `browser_file_upload` 处理），`call_lab_34` 真实 `fileChooser.setFiles` 后页面显示 `UPLOAD UPLOAD_OK hr-fixture.txt 13` |
   | 4 | `playwright/browser_drag` | 17:37:47.230Z | 01:37:47 | `call_lab_35` 真实 `locator('#drag-source').dragTo(locator('#drag-target'))`，页面显示 `DRAG DRAG_OK` |
   | 5 | `playwright/browser_drop` | 17:37:48.681Z | 01:37:48 | `call_lab_36` 真实 `locator('#drop-zone').drop({data:{'text/plain':'DROP_OK'}})`，页面显示 `DROP DROP_OK` |
   | 6 | `playwright/browser_handle_dialog` | 17:37:50.097Z | 01:37:50 | 先 click 打开 confirm 对话框，工具返回 modal state `["confirm" dialog with message "MCP_HIGH_RISK_DIALOG"]`；`call_lab_38` accept 后页面显示 `DIALOG DIALOG_ACCEPTED` |

4. 六次审批的截图均在点击前采集，均看到「拒绝」与「允许一次」两个按钮可用；六次均只点击一次「允许一次」。最终 `browser_snapshot`（`call_lab_39`）的页面正文确认同时存在六项成功标记，随后同一轮给出脚本模型结束文本，UI 显示「已完成，用时 15秒」。

## 失败尝试与修正（保留记录，不当作通过）

- **首轮上传被真实 MCP 拒绝**：最初把夹具放在验收根目录，Playwright 返回 `File access denied: ... is outside allowed roots. Allowed roots: D:\ai\.mcp\playwright-mcp\.playwright-mcp, D:\ai\.mcp\playwright-mcp`。由于 file chooser modal 未关闭，后续拖拽、drop、对话框等调用也被 modal state 阻断。修正为把测试夹具复制到允许根 `D:\ai\.mcp\playwright-mcp\hr-fixture.txt` 后继续；首轮证据保留在 `approvals-attempt1.json`、`approvals-attempt1/`。
- **第二轮补齐六项成功**：在同一 DSH 进程继续执行剩余四个高风险操作（drag、drop、handle_dialog 及使用允许根路径的 file_upload），四次均重新弹出审批卡片并点击「允许一次」，随后六项标记在页面上全部出现。这一轮保存于 `approvals-attempt2.json`。
- **同进程第三次复跑不全绿**：再次从导航开始重放时，`browser_drag` 出现 `TimeoutError: ... waiting for locator('#drag-source') ... attempting move and up action`，页面停在 `DRAG_PENDING`；随后 `browser_handle_dialog` 报 `Error: The tool "browser_handle_dialog" can only be used when there is related modal state present.`，页面停在 `DIALOG_PENDING`。该次审批闸口仍逐个弹出且仅放行一次，但工具执行没有全部成功，**不计入六项通过证据**。
- **最终以全新 DSH 进程单轮通过**：为排除上一轮残留页面/连接状态，复制隔离 home 并清空会话与浏览器 profile 后启动新 DSH Web 进程，用 `actions-fresh.json` 一次跑完；即上表与最终快照所引用的证据。这次没有修改插件代码来绕过任何失败。

## 结论与边界

- **已补上的验证**：`advanced` 场景下六个高风险工具在真实 DSH rc.4 宿主中分别触发了真实的逐次审批 UI，人工六次分别点击「允许一次」后，六个工具都真正执行并在真实 Playwright 页面上留下对应结果；最终一次干净的新进程运行全部成功。
- **同时保留的限制**：
  - 驱动方是本地脚本队列模型，不是真 LLM；不能据此声称真实模型会稳定请求/等待审批，或不会尝试越权。
  - 本轮只走正向「允许一次」路径；虽然每张卡片都看到「拒绝」按钮，但未在真实 UI 逐个测试拒绝、长期放行或连续拒绝后的行为（这些由隔离单元测试覆盖）。
  - 这仍是对 Playwright MCP 与场景审批链路的验证，不证明浏览器沙箱、防数据外泄或对恶意工具的隔离；上传权限由 Playwright MCP 自身 `allowed roots` 约束，并非本插件实现。
  - 完整管理 UI、真实模型 `debug`/`advanced` 自主切换、正式 `desktop` profile 的升级/回滚/切换、npm registry 安装与发布均不在本轮。
- 结论指向：到 `scene.4` 本地候选为止，默认真实 `browse` 自主选择有一次真实 `kimi-k3` 记录（见[真实 LLM 自主选择验收](scene.4-real-llm-autonomy-2026-12-19.md)），六个高风险工具的隔离真实审批正向链路有本记录；二者是不同实验，不能合并表述为「真实 LLM 已完成六高风险验收」。
