// Local review server: 127.0.0.1 only, Host-checked, client bundle built in memory at start.

import { join } from "node:path";
import { type ReportLoad, type Review, loadReport, loadReview, loadStory } from "../../format/review.ts";
import type { Finding } from "../../format/refs.ts";
import type { Story } from "../../format/story.ts";
import { exportHtml } from "./export.ts";
import { Source } from "./source.ts";
import { parsePatch, patchState, readState } from "./state.ts";
import { buildSnapshot, buildView, fileRowsFor } from "./view.ts";

type Asset = { body: Blob; type: string };
/** `js` and `css` are the whole client: the HTML entry builds to one script and one stylesheet with the fonts inside. */
type Client = { files: Map<string, Asset>; js: Blob; css: Blob };

/** Builds the client once per process. All routes stay behind the fetch handler's Host check. */
let assets: Promise<Client> | null = null;
function clientAssets(): Promise<Client> {
  assets ??= (async () => {
    const r = await Bun.build({
      entrypoints: [join(import.meta.dir, "../client/index.html")],
      target: "browser",
      minify: true,
      define: { "process.env.NODE_ENV": '"production"' },
    });
    if (!r.success) throw new Error(`client build failed:\n${r.logs.map(String).join("\n")}`);
    const map = new Map<string, Asset>();
    for (const o of r.outputs) map.set(o.path.replace(/^\.\//, "/"), { body: o, type: o.type });
    map.set("/", map.get("/index.html")!);
    return { files: map, js: r.outputs.find((o) => o.path.endsWith(".js"))!, css: r.outputs.find((o) => o.path.endsWith(".css"))! };
  })();
  return assets;
}

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self'",
};

const json = (v: unknown, status = 200) => Response.json(v, { status, headers: SECURITY_HEADERS });

export type Started = { url: string; port: number; stop: () => void };

export async function startServer(dirArg: string, port = 0): Promise<Started> {
  const r: Review = loadReview(dirArg);
  const src = new Source(r.repo, r.manifest);
  const client = await clientAssets();

  /** Story, findings and review are re-read on every request, so edits to story.json and review.json show on reload. */
  async function current(): Promise<{ story: Story | null; findings: Finding[]; report: ReportLoad }> {
    await src.loadAll();
    const report = loadReport(r);
    const s = loadStory(r);
    if (!s.present) return { story: null, findings: [], report };
    if (s.story) {
      const ctx = s.story.nodes.flatMap((n) => (n.refs ?? []).map((x) => x.file));
      await src.loadHead(ctx);
    }
    return { story: s.story ?? null, findings: s.findings, report };
  }

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(req) {
      const host = req.headers.get("host");
      if (host !== `127.0.0.1:${server.port}` && host !== `localhost:${server.port}`) {
        return new Response("forbidden host", { status: 403 });
      }
      const url = new URL(req.url);
      try {
        if (url.pathname === "/api/view" && req.method === "GET") {
          const { story, findings, report } = await current();
          return json(buildView({ manifest: r.manifest, story, findings, report, state: readState(r.dir), src }));
        }
        if (url.pathname === "/api/rows" && req.method === "GET") {
          const path = url.searchParams.get("path") ?? "";
          const from = Number(url.searchParams.get("from")), to = Number(url.searchParams.get("to"));
          if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from) return json({ error: "bad range" }, 400);
          const { story, findings } = await current();
          const rows = fileRowsFor({ manifest: r.manifest, story, findings, src }, path, from, to);
          return rows ? json(rows) : json({ error: "unknown path" }, 404);
        }
        if (url.pathname === "/api/export" && req.method === "GET") {
          const { story, findings, report } = await current();
          const snap = buildSnapshot({ manifest: r.manifest, story, findings, report, src });
          const name = `codestory-${r.manifest.base.slice(0, 10)}-${r.manifest.head.slice(0, 10)}.html`;
          return new Response(exportHtml(await client.js.text(), await client.css.text(), snap), {
            headers: { "content-type": "text/html;charset=utf-8", "content-disposition": `attachment; filename="${name}"`, ...SECURITY_HEADERS },
          });
        }
        if (url.pathname === "/api/state" && req.method === "PUT") {
          let body: unknown;
          try { body = await req.json(); } catch { return json({ error: "expected a JSON object" }, 400); }
          const patch = parsePatch(body);
          if (typeof patch === "string") return json({ error: patch }, 400);
          patchState(r.dir, patch);
          return json({ ok: true });
        }
        const a = req.method === "GET" ? client.files.get(url.pathname) : undefined;
        if (a) return new Response(a.body, { headers: { "content-type": a.type, ...SECURITY_HEADERS } });
        return new Response("not found", { status: 404 });
      } catch (e) {
        console.error(e);
        return json({ error: (e as Error).message }, 500);
      }
    },
  });
  return { url: `http://127.0.0.1:${server.port}/`, port: server.port!, stop: () => server.stop(true) };
}
