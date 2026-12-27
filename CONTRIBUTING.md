# 参与贡献

感谢你愿意改进 `dsh-mcp-scenes`。这是一个运行在 DSH 宿主里的单包插件：Host 使用纯 ESM JavaScript，Client 是 `React.createElement` 单文件 bundle，没有 TypeScript/JSX 构建步骤。

## 开发环境

- Node.js 22 或更新版本；
- pnpm 11.x（CI 固定 `11.28.5`，锁文件为 `pnpm-lock.yaml`）；
- 可选：本机可运行的 DSH 宿主，用于 `pnpm test:e2e` 手动端到端验证。

```bash
pnpm install --frozen-lockfile
pnpm test
```

`pnpm test` 依次执行：

1. `pnpm test:syntax`：检查 `lib/`、`client/client.js`、`test/`、`scripts/` 的语法；
2. `pnpm test:baseline`：上游 1.3.0 的 16 项回归；
3. `pnpm test:scenes`：场景可见性/审批、策略绕过、分页、profile 隔离四组回归；
4. `pnpm test:compat`：客户端 bundle 注册 id 与 Cordis 名称同包名一致性回归；
5. `pnpm test:package`：校验 npm 发布白名单覆盖全部运行时模块且不含开发资料。

需要真实运行时的测试与默认验证分开运行：

```bash
pnpm test:e2e
```

## 改动约束

- 修改前先读 `AGENTS.md` 与 `docs/DESIGN.scenes.zh.md`；行为、数据流、配置或测试清单变化要同步更新文档。
- 新增 `lib/*.js` 必须同时加入 `package.json` 的 `files`，否则发布包会缺模块。
- 测试不能读写真实 `~/.dsh/profiles`；用 `profile: "__test__"`、`importNativeMcp: false` 与临时目录。
- 不要把密钥、Cookie、会话日志或本机绝对路径写进源码、测试、文档和截图。
- 不修改上游 `alone-tree/dsh-skill-mcp-manager`；本仓库的 `upstream` 只读。
- 不为过时的 DSH 版本硬加 `@deepseek-ai/dsh-*` peer 范围；本地开发依赖按当前宿主精确 pin，升级时同步验证。
- 模型可见性、审批与注册边界的改动必须带正反两类测试：允许路径通过，拒绝路径要验证没有产生副作用。

## 提交与发布

提交请保持一个主题一个 commit，并在说明中写清用户可见行为与验证命令。发布由维护者按 `AGENTS.md` 的流程在版本号、`CHANGELOG.md` 与 git tag 对齐后手动触发；普通贡献无需也不应在 PR 中发布 npm 包或修改发布凭据。
