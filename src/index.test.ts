import { describe, it, expect } from "vitest";
import { bashModeTool } from "./index.js";
import type { ExecResult } from "./index.js";
import type { ServerContext, CallToolResult } from "@modelcontextprotocol/server";

function makeCtx(signal?: AbortSignal): { mcpReq: { signal: AbortSignal } } {
  return { mcpReq: { signal: signal ?? new AbortController().signal } };
}

describe("bashModeTool", () => {
  it("returns a tuple of [config, callback]", () => {
    const result = bashModeTool();
    expect(Array.isArray(result)).toBe(true);
    expect(result).toHaveLength(2);

    const [config, callback] = result;
    expect(typeof config).toBe("object");
    expect(config).toHaveProperty("description");
    expect(config).toHaveProperty("inputSchema");
    expect(typeof callback).toBe("function");
  });

  it("executes a simple built-in command (echo)", async () => {
    const [, callback] = bashModeTool();
    const result = await callback({ command: 'echo "hello world"' }, makeCtx());
    expect(result.content).toEqual([{ type: "text", text: "hello world\n" }]);
    expect(result.isError).toBeUndefined();
  });

  it("executes pipes between built-in commands", async () => {
    const [, callback] = bashModeTool();
    const result = await callback(
      { command: 'echo -e "b\\na\\nc" | sort' },
      makeCtx(),
    );
    expect(result.content).toEqual([{ type: "text", text: "a\nb\nc\n" }]);
  });

  it("executes a custom command that returns a string", async () => {
    const [, callback] = bashModeTool({
      commands: {
        greet: {
          description: "Greet someone",
          execute: async (args: string[]) => `Hello, ${args[0] ?? "world"}!\n`,
        },
      },
    });
    const result = await callback({ command: "greet Alice" }, makeCtx());
    expect(result.content).toEqual([
      { type: "text", text: "Hello, Alice!\n" },
    ]);
    expect(result.isError).toBeUndefined();
  });

  it("executes a custom command that returns ExecResult", async () => {
    const [, callback] = bashModeTool({
      commands: {
        "status-cmd": {
          description: "Returns an ExecResult",
          execute: async (): Promise<ExecResult> => ({
            stdout: "ok\n",
            stderr: "",
            exitCode: 0,
          }),
        },
      },
    });
    const result = await callback({ command: "status-cmd" }, makeCtx());
    expect(result.content).toEqual([{ type: "text", text: "ok\n" }]);
  });

  it("handles a custom command that throws an Error", async () => {
    const [, callback] = bashModeTool({
      commands: {
        fail: {
          description: "Always fails",
          execute: async () => {
            throw new Error("boom");
          },
        },
      },
    });
    const result = await callback({ command: "fail" }, makeCtx());
    expect(result.isError).toBe(true);
    const text = (result.content[0] as { type: "text"; text: string }).text;
    expect(text).toContain("boom");
  });

  it("pipes between custom and built-in commands", async () => {
    const [, callback] = bashModeTool({
      commands: {
        "list-items": {
          description: "List items",
          execute: async () => "cherry\napple\nbanana\n",
        },
      },
    });
    const result = await callback(
      { command: "list-items | sort | head -n 2" },
      makeCtx(),
    );
    expect(result.content).toEqual([
      { type: "text", text: "apple\nbanana\n" },
    ]);
  });

  it("sets isError: true for non-zero exit codes", async () => {
    const [, callback] = bashModeTool();
    const result = await callback({ command: "false" }, makeCtx());
    expect(result.isError).toBe(true);
  });

  it("omits isError for successful commands", async () => {
    const [, callback] = bashModeTool();
    const result = await callback({ command: "true" }, makeCtx());
    expect(result.isError).toBeUndefined();
    expect("isError" in result).toBe(false);
  });

  describe("description generation", () => {
    it("generates description with commands", () => {
      const [config] = bashModeTool({
        commands: {
          "my-tool": {
            description: "Does something useful",
            execute: async () => "",
          },
        },
      });
      expect(config.description).toContain("my-tool");
      expect(config.description).toContain("Does something useful");
      expect(config.description).toContain("--help");
    });

    it("generates minimal description without commands", () => {
      const [config] = bashModeTool({ commands: {} });
      expect(config.description).toBe(
        "Execute the command string in an ephemeral Bash interpreter.",
      );
    });

    it("generates minimal description with no options", () => {
      const [config] = bashModeTool();
      expect(config.description).toBe(
        "Execute the command string in an ephemeral Bash interpreter.",
      );
    });

    it("allows custom description override", () => {
      const [config] = bashModeTool({
        description: "Custom description here",
        commands: {
          foo: {
            description: "Foo command",
            execute: async () => "",
          },
        },
      });
      expect(config.description).toBe("Custom description here");
    });
  });

  it("forwards AbortSignal (pre-aborted → exit code 124)", async () => {
    const controller = new AbortController();
    controller.abort();
    const [, callback] = bashModeTool();
    const result = await callback(
      { command: "echo hello" },
      makeCtx(controller.signal),
    );
    expect(result.isError).toBe(true);
  });

  it("creates a fresh filesystem per invocation", async () => {
    const [, callback] = bashModeTool();
    const ctx = makeCtx();

    // Write a file in call 1
    await callback({ command: 'echo "data" > /tmp/testfile.txt' }, ctx);

    // In call 2, the file should not exist (fresh Bash instance)
    const result = await callback(
      { command: "cat /tmp/testfile.txt" },
      ctx,
    );
    expect(result.isError).toBe(true);
    const text = (result.content[0] as { type: "text"; text: string }).text;
    expect(text).toContain("No such file");
  });

  it("accepts narrow context type (no ServerContext mock needed)", async () => {
    const [, callback] = bashModeTool();
    // The narrow type { mcpReq: { signal } } works directly
    const narrowCtx = { mcpReq: { signal: new AbortController().signal } };
    const result = await callback({ command: "echo works" }, narrowCtx);
    expect(result.content).toEqual([{ type: "text", text: "works\n" }]);
  });

  it("tuple type is assignable to registerTool args (compile-time check)", () => {
    // This test validates at compile time that the tuple returned by bashModeTool()
    // is compatible with McpServer.registerTool(name, config, callback).
    // We verify structural compatibility by assigning to the expected parameter types.
    const [config, callback] = bashModeTool();

    // Config must have description and inputSchema
    const _configCheck: { description: string; inputSchema: unknown } = config;

    // Callback must accept ({ command: string }, ServerContext) and return Promise<CallToolResult>
    const _cbCheck: (
      args: { command: string },
      ctx: ServerContext,
    ) => Promise<CallToolResult> = callback;

    // If the above assignments compile, the types are compatible
    expect(_configCheck).toBeDefined();
    expect(_cbCheck).toBeDefined();
  });
});
