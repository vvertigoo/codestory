// A review as one HTML file: the built client, its styles and the data inline, with no server behind it.

import type { Snapshot } from "../types.ts";

/**
 * `js` and `css` are the built client; the stylesheet already carries its fonts as data: URIs.
 * The page's policy allows that one script and nothing from the network.
 */
export function exportHtml(js: string, css: string, snap: Snapshot): string {
  // A closing tag inside a string literal of the bundle would end the element early.
  const script = js.replace(/<\/script/gi, "<\\/script");
  const hash = new Bun.CryptoHasher("sha256").update(script).digest("base64");
  // Any browser that runs the client reads woff2; the woff fallbacks are a third of the stylesheet.
  const style = css.replace(/,url\(data:font\/woff;base64,[^)]*\)\s*format\("?woff"?\)/g, "");
  const data = JSON.stringify(snap).replace(/</g, "\\u003c");
  const title = snap.view.pr.title.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="content-security-policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; font-src data:; img-src data:">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · codestory</title>
<style>${style}</style>
</head>
<body>
<div id="root"></div>
<script type="application/json" id="snapshot">${data}</script>
<script type="module">${script}</script>
</body>
</html>
`;
}
