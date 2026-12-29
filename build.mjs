import {build} from "esbuild";
import {readFile, writeFile} from "node:fs/promises";
await build({
  entryPoints: ["entry.tsx"], bundle:true, minify:true, jsx:"automatic",
  define:{"process.env.NODE_ENV":'"production"'}, outfile:"docs/board.js"
});
const css=await readFile("app/globals.css","utf8");
await writeFile("docs/style.css",css.replaceAll('"/sky.webp"', '"./sky.webp"'));
