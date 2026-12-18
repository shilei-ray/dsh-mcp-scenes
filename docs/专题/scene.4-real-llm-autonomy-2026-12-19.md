# `scene.4` 真实 LLM 自主选择工具：隔离验收记录

> 时间：2026-12-19 01:25–01:28（Asia/Shanghai）。范围：Windows 本机、独立 `DSH_HOME`、`web` profile、本地 `file:` 安装的 `dsh-mcp-scenes@0.1.0-scene.4`、真实 DSH `0.3.0-rc.4`、真实 Playwright MCP、真实 Moonshot Kimi K3 模型。**没有脚本队列、mock 模型或人工指定工具调用**；模型自己决定调用哪个工具及参数。本轮只完成默认真实模型在 `browse` 场景的一次正向自主选择，不包含六个高风险工具实弹审批、完整管理 UI、正式 profile 切换、推送或发布。

## 环境与隔离

- 验收目录：`D:\ai\mcp-scenes-lab\real-llm-acceptance-2026-12-19`。
- `DSH_HOME` 指向该目录下的 `dsh-home`，与正式 profile 分离；模型凭据仅复制到该隔离目录 `.credentials.yaml`，未写入仓库、日志或本文。
- 插件由本地 `dsh-mcp-scenes-0.1.0-scene.4.tgz` 安装到隔离 `web` profile；安装版本实测 `dsh-mcp-scenes@0.1.0-scene.4`。
- 模型路由：`moonshotai-cn` / `kimi-k3`，端点 `https://api.moonshot.cn/v1`。真实 API 对话与工具调用由 DSH 宿主发出；日志中模型回复带真实 `responseId` 和 `replayState`。
- MCP：原先只用于实验的 `playwright` stdio 条目（Playwright MCP `1.66.0-alpha-2026-11-18`），由插件启动真实浏览器进程；模型首次自动选择 `browser_navigate` 访问公开的 `https://example.com`。
- 会话：`session-338f7099-070b-48ea-97df-26b9874f8cf3`；原始日志在 `dsh-home/sessions/.../session.v4.jsonl.zstd`。
- 结构化摘录：`D:\ai\mcp-scenes-lab\real-llm-acceptance-2026-12-19\evidence.json`；UI 文本与截图：同目录 `pages/browse-answer-ui.txt`、`pages/browse-answer.png`。

## 实际发生的事

1. 用户只给出自然语言任务：「请实际使用浏览器工具打开 `https://example.com`，然后告诉我页面的主标题和第一段文字。必须调用工具获取，不要凭记忆回答。」
2. 会话注入的目录来自 `plugin:dsh-skill-mcp-manager`，声明当前场景为 `browse（基础浏览）`，只列出该场景允许的 14 个 Playwright 工具：`browser_resize`、`browser_find`、`browser_fill_form`、`browser_press_key`、`browser_type`、`browser_navigate`、`browser_navigate_back`、`browser_take_screenshot`、`browser_snapshot`、`browser_click`、`browser_hover`、`browser_select_option`、`browser_tabs`、`browser_wait_for`。目录中没有六个高风险工具或调试工具。
3. 模型在第二轮的三个连续步骤中自主发出以下真实工具调用（均为 `moonshotai-cn` / `kimi-k3` 的 `tool-call`）：

   | 会话事件（seq） | 调用 | 参数 | 结果 |
   |---|---|---|---|
   | 29 → 31 | `mcp_load` | `{"name":"playwright"}` | 真实列表标明 `scene: browse (基础浏览)`，首分页为 10,372 字符中的 1–8323，后续可用 `peek + cursor` 续读 |
   | 34 → 36 | `mcp_call` | `{"name":"playwright","tool":"browser_navigate","args":{"url":"https://example.com"}}` | `isError: false`；返回页面 URL `https://example.com/`、Page Title `Example Domain` |
   | 39 → 41 | `mcp_call` | `{"name":"playwright","tool":"browser_snapshot","args":{}}` | `isError: false`；返回真实页面快照，含 `ref=e7` 第一段及 `Learn more` 链接 |

4. 三个工具调用均真实成功执行。随后模型因组织 RPM=3 触发 `429 rate_limit_reached_error`，原轮次没有在同一 turn 内产出最终回答；冷却后在同一会话要求「只根据刚才工具返回的页面内容回答」。模型给出的最终回答是：页面标题 **Example Domain**，第一段为 **「该域名仅用于文档示例，无需获得许可。这并非一项服务，请勿将其用于测试和监控目的。」** 并补充了多语言段落与 `iana.org` 链接。最终回答与 seq 41 的真实快照一致。

## 结论与边界

- **已补上的证据**：真实 LLM 面对自然语言任务，在默认 `browse` 场景自主选择 `mcp_load` → `browser_navigate` → `browser_snapshot`，参数由模型生成，调用经真实 DSH 宿主、插件场景过滤、真实 Playwright MCP 与真实网络完成；此前只有脚本队列模型，不能证明这一点。
- **RPM 说明**：Moonshot 返回组织级 `kimi-k3` RPM 上限 3；含寒暄、标题或重试在内的请求会占额度，因此跨过限流窗口后才完成最终文字总结。工具调用的成功结果已持久化，不依赖后续文字回答；这不是插件错误，但复跑需要留出额度或换用有额度的模型。
- **未覆盖**：只验证了一个模型、一个默认真实场景、一次正向任务；不证明所有模型都会稳定遵循目录，也不证明模型会主动尝试越权工具。`debug`/`advanced` 切换、六个高风险工具（`browser_evaluate`、`browser_run_code_unsafe`、`browser_file_upload`、`browser_drop`、`browser_drag`、`browser_handle_dialog`）逐个真实审批弹窗的允许/拒绝/重试仍未在真实模型上实弹完成；完整管理 UI、正式 profile 切换、npm registry 安装、推送和发布也未在本轮进行。
