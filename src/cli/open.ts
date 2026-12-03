import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { toplevel } from "../format/git.ts";
import { startServer } from "../viewer/server/server.ts";

/** A fixed port keeps the viewer at one address from run to run; the browser keeps the viewer's settings per address. */
const DEFAULT_PORT = 7421;

/** Newest review directory (by manifest mtime) of the repository at cwd. */
function newestReview(cwd: string): string {
  const root = join(toplevel(cwd), ".codestory");
  const dirs = existsSync(root)
    ? readdirSync(root).map((d) => join(root, d)).filter((d) => existsSync(join(d, "manifest.json")))
    : [];
  if (!dirs.length) throw new Error("no review found; run `codestory prepare <base> <head>` first");
  return dirs.reduce((a, b) => (statSync(join(b, "manifest.json")).mtimeMs > statSync(join(a, "manifest.json")).mtimeMs ? b : a));
}

/** Without `port`, serves on DEFAULT_PORT, or on a free port while another viewer holds that one. */
export async function open(dir: string | undefined, port: number | undefined, browser: boolean): Promise<void> {
  const review = dir ?? newestReview(process.cwd());
  const s = await (port === undefined
    ? startServer(review, DEFAULT_PORT).catch((e: { code?: string }) => {
      if (e.code !== "EADDRINUSE") throw e;
      console.log(`codestory: port ${DEFAULT_PORT} is in use; serving on another port, where the viewer keeps its settings separately`);
      return startServer(review, 0);
    })
    : startServer(review, port));
  console.log(`codestory: serving ${s.url}  (Ctrl-C to stop)`);
  if (browser) Bun.spawn([process.platform === "darwin" ? "open" : "xdg-open", s.url], { stdout: "ignore", stderr: "ignore" });
}
