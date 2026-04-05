import { z } from "zod";
import { Bash, defineCommand } from "just-bash";
import type { ExecResult, CommandContext } from "just-bash";
import type { ServerContext, CallToolResult } from "@modelcontextprotocol/server";

// Re-export for consumer convenience
export type { ExecResult, CommandContext } from "just-bash";

// --- Compile-time check: NarrowServerContext must be satisfiable by ServerContext ---
type AssertExtends<T, _U extends T> = never;
type NarrowServerContext = { mcpReq: { signal: AbortSignal } };
type _ServerContextCheck = AssertExtends<NarrowServerContext, ServerContext>;

// Suppress unused-type warnings
void (undefined as unknown as _ServerContextCheck);

// --- Public types ---

export interface CommandConfig {
  description: string;
  execute: (args: string[], ctx: CommandContext) => Promise<string | ExecResult>;
}

export interface BashModeToolOptions {
  commands?: Record<string, CommandConfig>;
  description?: string;
}

// --- Internals ---

const inputSchema = z.object({ command: z.string() });

function wrapExecute(
  execute: CommandConfig["execute"],
): (args: string[], ctx: CommandContext) => Promise<ExecResult> {
  return async (args, ctx) => {
    const result = await execute(args, ctx);
    if (typeof result === "string") {
      return { stdout: result, stderr: "", exitCode: 0 };
    }
    return result;
  };
}

function generateDescription(commands: Record<string, CommandConfig>): string {
  const entries = Object.entries(commands);
  if (entries.length === 0) {
    return "Execute the command string in an ephemeral Bash interpreter.";
  }

  const commandList = entries
    .map(([name, config]) => `- \`${name}\`: ${config.description}`)
    .join("\n");

  return [
    "Execute the command string in an ephemeral Bash interpreter. In addition to standard Bash commands (such as `grep`) and utilities (such as `jq`), the following commands are available:",
    "",
    commandList,
    "",
    "For more information about a particular command, run it with a `--help` flag.",
  ].join("\n");
}

// --- Main export ---

type ToolConfig = {
  description: string;
  inputSchema: typeof inputSchema;
};

type ToolCallback = (
  args: { command: string },
  ctx: NarrowServerContext,
) => Promise<CallToolResult>;

export function bashModeTool(
  options: BashModeToolOptions = {},
): [ToolConfig, ToolCallback] {
  const commands = options.commands ?? {};

  const customCommands = Object.entries(commands).map(([name, config]) =>
    defineCommand(name, wrapExecute(config.execute)),
  );

  const description =
    options.description ?? generateDescription(commands);

  const config: ToolConfig = { description, inputSchema };

  const callback: ToolCallback = async ({ command }, ctx) => {
    const bash = new Bash({ customCommands });
    const result = await bash.exec(command, { signal: ctx.mcpReq.signal });
    const text = result.stdout + result.stderr;

    if (result.exitCode !== 0) {
      return { content: [{ type: "text", text }], isError: true };
    }
    return { content: [{ type: "text", text }] };
  };

  return [config, callback];
}
