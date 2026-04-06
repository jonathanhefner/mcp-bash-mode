# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

`mcp-bash-mode` is a library that reduces MCP tool bloat by exposing tools as commands in a Bash interpreter (powered by `just-bash`). Instead of registering many MCP tools, consumers register one `exec_bash` tool and define custom commands. The LLM composes commands with pipes, redirects, and standard Unix utilities.

Built on [`just-bash`](https://github.com/vercel-labs/just-bash) and the [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) v2 (alpha).

## Commands

- `npm run build` — compile TypeScript (`tsc`)
- `npm run check` — type-check including test files (`tsc --noEmit -p tsconfig.check.json`)
- `npm test` — run tests (`vitest run`)
- `npm run lint` — lint with oxlint (`oxlint src/`)
- `npm run format` — format with oxfmt (`oxfmt src/`)

## Architecture

Single-module library: all source is in `src/index.ts` with tests in `src/index.test.ts`.

**`bashModeTool(options?)`** is the sole public API. It returns a `[config, callback]` tuple designed to be spread into `McpServer.registerTool()`. Key internals:

- `wrapExecute` — adapts user-provided `execute` functions (which can return `string | ExecResult`) into the `ExecResult`-only signature that `just-bash`'s `defineCommand` expects.
- `generateDescription` — auto-generates the tool description listing available commands. When no commands are defined, it falls back to a minimal description.
- The callback creates a fresh `Bash` instance per invocation (isolated virtual filesystem each call), forwards the MCP `AbortSignal` to `bash.exec()`, and converts the result to MCP's `CallToolResult` format (concatenating stdout+stderr, setting `isError` on non-zero exit).

**Type narrowing pattern**: The callback uses a narrow context type `{ mcpReq: { signal: AbortSignal } }` instead of the SDK's `ServerContext` to avoid mocking complexity in tests. A compile-time check at the bottom of `index.ts` verifies `bashModeTool()` remains compatible with `McpServer.registerTool()`.

## Build Notes

- Two tsconfig files: `tsconfig.json` excludes test files (for the `dist/` build), `tsconfig.check.json` extends it but includes everything (for type-checking).
- `skipLibCheck: true` is intentional — works around broken type declarations in upstream `just-bash` and `@modelcontextprotocol/server` packages.
- ESM-only (`"type": "module"` in package.json, `"module": "Node16"` in tsconfig).
