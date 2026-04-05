# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

`mcp-bash-mode` is a library that addresses MCP's "tool bloat" problem by exposing a single `exec_bash` tool via the Model Context Protocol instead of many individual tools. It uses Vercel's `just-bash` as an in-process Bash interpreter (with a virtual filesystem) and wraps the MCP TypeScript SDK v2. Custom commands are registered as Bash commands that the LLM discovers through `--help` flags rather than consuming context window space with separate tool definitions.

## Commands

- `npm run build` — compile TypeScript (`tsc`)
- `npm run check` — type-check without emitting (uses `tsconfig.check.json`, which includes test files)
- `npm test` — run tests (`vitest run`)
- `npm run lint` — lint with oxlint
- `npm run format` — format with oxfmt

Run a single test by name: `npx vitest run -t "test name pattern"`

## Architecture

The entire library is a single file: `src/index.ts`. It exports one function: `bashModeTool()`.

`bashModeTool(options?)` returns a `[config, callback]` tuple designed to be spread directly into `McpServer.registerTool()`:

```typescript
server.registerTool('exec_bash', ...bashModeTool({ commands: { ... } }));
```

- **config** contains the `description` (auto-generated from command descriptions, or overridable) and `inputSchema` (a Zod schema: `{ command: string }`).
- **callback** creates a fresh `Bash` instance per invocation (ensuring an isolated virtual filesystem), executes the command string, forwards the MCP `AbortSignal`, and converts the result to an MCP `CallToolResult`.

Custom command `execute` functions can return either a `string` (becomes stdout) or an `ExecResult` (from `just-bash`). The `wrapExecute` helper normalizes strings into `ExecResult` objects.

## Key Design Decisions

- **Narrow context type**: The callback uses `{ mcpReq: { signal: AbortSignal } }` instead of the full `ServerContext` type to avoid mocking difficulties in tests. A compile-time `AssertExtends` check ensures `ServerContext` always satisfies this narrow type.
- **`skipLibCheck: true`**: Required because both `just-bash` and `@modelcontextprotocol/server` currently ship broken type declarations.
- **Two tsconfigs**: `tsconfig.json` excludes test files (for build). `tsconfig.check.json` extends it and includes test files (for type-checking).
