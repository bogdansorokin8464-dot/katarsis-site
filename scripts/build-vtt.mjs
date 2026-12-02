// Сборка браузерного бандла виртуального стола: client/vtt/main.tsx → web/vtt.js.
// Бандл коммитится вместе с сайтом, как и web/companion.js.
import { build } from "esbuild";

await build({
  entryPoints: ["client/vtt/main.tsx"],
  bundle: true,
  minify: true,
  target: ["es2020"],
  define: { "process.env.NODE_ENV": '"production"' },
  outfile: "web/vtt.js",
  logLevel: "info",
});
