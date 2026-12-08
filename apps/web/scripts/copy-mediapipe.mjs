// Copies the background-effects engine (MediaPipe WebAssembly) into public/ at build time,
// so browsers load it from our own site instead of a third-party CDN.
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
// The package hides package.json from "exports", so find its folder from its main file
let dir = path.dirname(createRequire(require.resolve("@livekit/track-processors")).resolve("@mediapipe/tasks-vision"));
while (!existsSync(path.join(dir, "wasm")) && path.dirname(dir) !== dir) dir = path.dirname(dir);
const src = path.join(dir, "wasm");
const dest = path.join(process.cwd(), "public", "mediapipe");
mkdirSync(dest, { recursive: true });
for (const f of readdirSync(src)) copyFileSync(path.join(src, f), path.join(dest, f));
console.log(`copied MediaPipe wasm -> ${dest}`);
