import ts from "typescript";
import fs from "node:fs";
const base = "./";
let out =
  "const modules=Object.create(null);\nmodules['node:crypto']={randomUUID:()=>crypto.randomUUID(),randomBytes(n){const b=crypto.getRandomValues(new Uint8Array(n));return {toString(f){return f==='hex'?Array.from(b,c=>c.toString(16).padStart(2,'0')).join(''):btoa(String.fromCharCode(...b)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')}}}};\n";
for (const name of [
  "types",
  "copy",
  "understand",
  "model",
  "tms",
  "help",
  "gemini",
  "dialogue",
  "engine",
  "demo",
]) {
  let source = fs.readFileSync(base + "src/" + name + ".ts", "utf8");

  const js = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText;

  out +=
    "((exports,require)=>{\n" +
    js +
    '\n})(modules["./' +
    name +
    '.ts"]={},key=>modules[key]);\n';
}
const assets = {};
for (const f of "start.html start.css start.js app.js index.html style.css pattern.svg art.svg icon.svg desk.html desk.js desk.css metrics.js pilot.json".split(
  " ",
)) {
  assets[f] = fs.readFileSync(base + "web/" + f, "utf8");
}
out +=
  "const assets=" +
  JSON.stringify(assets) +
  ";\n" +
  ["runtime.js", "src/report.js", "src/support.js", "src/feed.js"]
    .map((f) => fs.readFileSync(f, "utf8"))
    .join("\n");
fs.writeFileSync("worker/index.js", out);
