import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { toplevel } from "../format/git.ts";
import { startServer } from "../viewer/server/server.ts";

/** Newest review directory (by manifest mtime) of the repository at cwd. */
function newestReview(cwd: string): string {
  const root = join(toplevel(cwd), ".codestory");
  const dirs = existsSync(root)
    ? readdirSync(root).map((d) => join(root, d)).filter((d) => existsSync(join(d, "manifest.json")))
    : [];
  if (!dirs.length) throw new Error("no review found; run `codestory prepare <base> <head>` first");
  return dirs.reduce((a, b) => (statSync(join(b, "manifest.json")).mtimeMs > statSync(join(a, "manifest.json")).mtimeMs ? b : a));
}

export async function open(dir: string | undefined, port: number, browser: boolean): Promise<void> {
  const s = await startServer(dir ?? newestReview(process.cwd()), port);
  console.log(`codestory: serving ${s.url}  (Ctrl-C to stop)`);
  if (browser) Bun.spawn([process.platform === "darwin" ? "open" : "xdg-open", s.url], { stdout: "ignore", stderr: "ignore" });
}
