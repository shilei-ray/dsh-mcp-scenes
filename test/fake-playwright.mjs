// Local-only MCP server used by scene-smoke.mjs. It exposes the same 25 tool
// names as this week's Playwright MCP catalog and returns which tool was called.
// It never controls a browser and never opens a network connection.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { appendFileSync } from "node:fs";

// Opt-in startup log used by scene-pagination-smoke.mjs to prove that
// continuation pages never reload (restart) the stdio server.
if (process.env.FAKE_PLAYWRIGHT_START_LOG) {
  appendFileSync(process.env.FAKE_PLAYWRIGHT_START_LOG, `${process.pid}\n`, "utf8");
}
// Opt-in startup delay for scene-policy-smoke race tests: the process is
// alive (and its start-log entry is written) while the initialize handshake is
// still pending, giving the test a deterministic window to switch scenes.
const startDelay = Number.parseInt(process.env.FAKE_PLAYWRIGHT_START_DELAY_MS ?? "0", 10);
if (startDelay > 0) await new Promise((resolve) => setTimeout(resolve, startDelay));

const names = [
  "browser_close", "browser_resize", "browser_click", "browser_console_messages",
  "browser_drag", "browser_drop", "browser_emulate_media", "browser_evaluate",
  "browser_file_upload", "browser_find", "browser_fill_form", "browser_handle_dialog",
  "browser_hover", "browser_navigate", "browser_navigate_back", "browser_network_request",
  "browser_network_requests", "browser_press_key", "browser_run_code_unsafe",
  "browser_select_option", "browser_snapshot", "browser_take_screenshot", "browser_tabs",
  "browser_type", "browser_wait_for",
];
// Opt-in padding lets the isolated smoke test force mcp_load pagination
// without changing the ordinary, compact fixture used by the other checks.
const padding = Number.parseInt(process.env.FAKE_PLAYWRIGHT_PAD ?? "0", 10);
const paddingText = padding > 0 ? ` ${"P".repeat(padding)}` : "";
const server = new Server({ name: "fake-playwright", version: "1.0.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: names.map((name) => ({
    name,
    description: `Local fixture for ${name}${paddingText}`,
    inputSchema: { type: "object", properties: {}, additionalProperties: true },
  })),
}));
server.setRequestHandler(CallToolRequestSchema, async (request) => ({
  content: [{ type: "text", text: `called:${request.params.name}` }],
}));
await server.connect(new StdioServerTransport());
