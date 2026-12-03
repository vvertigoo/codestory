// Latin subsets only: other scripts fall back to system fonts, which keeps the bundle small.
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "@fontsource/jetbrains-mono/latin-600.css";
import "@fontsource/jetbrains-mono/latin-700.css";
import "./styles.css";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import { fetchView } from "./api.ts";
import type { Snapshot } from "../types.ts";

const root = createRoot(document.getElementById("root")!);
/** An exported page carries its data in this element; the live viewer asks its server. */
const snapshot = document.getElementById("snapshot");
if (snapshot) {
  const s = JSON.parse(snapshot.textContent!) as Snapshot;
  root.render(<App data={s.view} rows={s.rows} />);
} else {
  root.render(<div className="loading">Loading review…</div>);
  fetchView().then(
    (data) => root.render(<App data={data} />),
    (e: Error) => root.render(<div className="loading">Could not load the review: {e.message}</div>),
  );
}
