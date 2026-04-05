# MCP Bash Mode (`mcp-bash-mode`)

- Intended to address MCP's "tool bloat" problem (wherein MCP tool definitions take up too much of the context window) by leveraging progressive disclosure and LLM's extensive RL training on Bash.

- Inspired by Cloudflare's [Code Mode](https://blog.cloudflare.com/code-mode/) execution layer for MCP.

- Uses Vercel's [`just-bash`](https://github.com/vercel-labs/just-bash) library as a Bash interpreter.

- Wraps the official MCP [TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) -- specifically, the not-yet-released v2 of the SDK, which is being developed in its `main` branch.

- `mcp-bash-mode` provides a simplified way to register tools.  Something like:

    ```typescript
    // NOTE: `McpServer` is imported from the MCP TypeScript SDK
    const server = new McpServer({ name: 'my-server', version: '1.0.0' });

    server.registerTool(
      'exec_bash',
      // NOTE: `mcp-bash-mode` would provide `bashModeTool()`
      ...bashModeTool({
        commands: {
          "my-command": {
            description: "Use for foobar when bazqux is true and ...",
            // NOTE: `CommandContext` and `ExecResult` are imported from `just-bash`
            execute: async (args: string[], ctx: CommandContext): Promise<string | ExecResult> {
              // Command implementation
              // - can parse `args` manually or use any JavaScript CLI library (e.g., `minimist` or `vercel/arg`)
              //    - NOTE: per `just-bash`, `args` contains _only_ the arguments, not the command name
              // - can return a string that becomes the stdout value for the command
              // - can return an `ExecResult` object, with stdout and stderr values
              // - can throw an `Error`, which `just-bash` will catch and turn into a stderr value for the command
              // - the command **SHOULD** support a `--help` arg, which cause it to return CLI-style help output
            }
          },
        }
      }),
    );
    ```

  - In the above example, the MCP server exposes one tool to the LLM: `exec_bash`.  The tool definition object and callback function are returned by the `bashModeTool()` function.

- The tool definition object returned by the `bashModeTool()` function includes a `description` field to instruct the LLM.  The description is generated / managed by `mcp-bash-mode`, but (as an escape-hatch) can be entirely replaced by passing a `description` option to `bashModeTool()`.  By default, the description would be something like:

    ```markdown
    Execute the command string in an ephemeral Bash interpreter. In addition to standard Bash commands (such as `grep`) and utilities (such as `jq`), the following commands are available:

    - `my-command`: Use for foobar when bazqux is true and ...

    For more information about a particular command, run it with a `--help` flag.
    ```

  - Edge case: if, for some reason, no commands are defined, the tool description should be just `Execute the command string in an ephemeral Bash interpreter.`.

- The tool definition object returned by the `bashModeTool()` function also includes `inputSchema: z.object({ command: z.string() })` for the tool input schema.  The `command` string is a Bash command to run (including support for command pipelines, etc.).

- The callback function returned by the `bashModeTool()` function accepts the input string (as `{ command }`) and passes it to the `just-bash` interpreter, which executes commands such as `my-command` (or any other built-in commands, such as `head` or `grep` -- see `just-bash` for more details).  Each invocation of the callback function creates a new interpreter instance in order to have a fresh virtual filesystem.  The callback function converts the return value of the `just-bash` interpreter into MCP tool result with `text` content by concatenating the `stdout` and `stderr` strings (e.g., `stdout + stderr`).  Additionally, if the return value of the `just-bash` interpreter indicates a non-zero exit code, the MCP tool result will have `isError: true`.
  - For reference, see the expected type signature of the callback function for `McpServer.registerTool()` in the MCP TypeScript SDK.

- The MCP TypeScript SDK will also pass a `ctx` argument of type `ServerContext` to the callback function returned by the `bashModeTool()`.  (Note: that is different than the other `ctx` argument of type `CommandContext` from `just-bash`!)  `ServerContext.mcpReq.signal` is an `AbortSignal` instance controlled by the MCP TypeScript SDK.  The callback function should forward it to `Bash.exec()` so that `just-bash` can respect the signal.
  - IMPLEMENTATION NOTE: `ServerContext` is difficult to mock for tests.  Therefore, let's define a type like `{ mcpReq: { signal: AbortSignal } }` and use that type in the callback function signature so that we don't have to mock `ServerContext` in our unit tests.  We just need to ensure that `ServerContext` always satisfies that type in order to catch any breaking changes from the upstream MCP TypeScript SDK.  Something like:

    ```typescript
    type AssertExtends<T, _U extends T> = never;
    type NarrowServerContext = { mcpReq: { signal: AbortSignal } };
    type _ServerContextCheck = AssertExtends<NarrowServerContext, ServerContext>;
    ```

- In order to provide nicer DX, `mcp-bash-mode` allows command `execute` functions to return either a string or an `ExecResult` (defined by `just-bash`).  `mcp-bash-mode` does so by creating a wrapper function for each `execute` function.  The wrapper function always returns an `ExecResult`.  If an `execute` function returns a string, the wrapper function creates an `ExecResult` using the string as `stdout`.

- The project should use modern, up-to-date tooling and dependencies:
  - latest Node.js LTS (probably v24, but must check!)
  - latest stable version of TypeScript
  - Vitest for testing
  - Oxc toolchain (e.g., oxlint for linting, oxfmt for formatting) [NOTE: Oxc toolchain is maintained by the makers of Vitest]
  - latest release of `just-bash` (must check!)
  - MCP TypeScript v2 from `main` branch of https://github.com/modelcontextprotocol/typescript-sdk (but switch to npm package upon release)
  - NOTE: as of this writing, both `just-bash` and `@modelcontextprotocol/server` have broken type declarations in their published packages.  The TypeScript config should use `skipLibCheck: true` to work around this until the upstream packages are fixed.
