#!/usr/bin/env bun
import { prepare } from "./prepare.ts";
import { validate } from "./validate.ts";
import { open } from "./open.ts";

const USAGE = `usage:
  codestory prepare <baseRef> <headRef> [--no-run]
  codestory validate <reviewDir> [--review] [--json]
  codestory open [<reviewDir>] [--port N] [--no-browser]`;

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const flags = new Set(rest.filter((a) => a.startsWith("--")));
  const pos = rest.filter((a, i) => !a.startsWith("--") && rest[i - 1] !== "--port");
  switch (cmd) {
    case "prepare":
      if (pos.length !== 2) break;
      console.log(prepare(process.cwd(), pos[0]!, pos[1]!, { run: !flags.has("--no-run") }));
      return 0;
    case "validate":
      if (pos.length !== 1) break;
      return validate(pos[0]!, flags.has("--json"), flags.has("--review"));
    case "open": {
      if (pos.length > 1) break;
      const pi = rest.indexOf("--port");
      const port = pi >= 0 ? Number(rest[pi + 1]) : undefined;
      if (pi >= 0 && !Number.isInteger(port)) break;
      await open(pos[0], port, !flags.has("--no-browser"));
      return -1; // keep serving
    }
  }
  console.error(USAGE);
  return 2;
}

try {
  const code = await main(process.argv.slice(2));
  if (code >= 0) process.exit(code);
} catch (e) {
  console.error(`codestory: ${(e as Error).message}`);
  process.exit(1);
}
