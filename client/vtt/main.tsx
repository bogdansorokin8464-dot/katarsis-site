// Точка входа виртуального стола: монтирует оболочку в #vtt-root.
import { createRoot } from "react-dom/client";
import { App } from "./App";

const root = document.getElementById("vtt-root");
if (root) {
  root.replaceChildren();
  createRoot(root).render(<App />);
}
