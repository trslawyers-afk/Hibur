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

// Noise suppression (RNNoise): the audio worklet and its WebAssembly, also served from our own site
const noiseDir = path.join(path.dirname(require.resolve("@sapphi-red/web-noise-suppressor")));
const noiseDest = path.join(process.cwd(), "public", "noise");
mkdirSync(noiseDest, { recursive: true });
copyFileSync(path.join(noiseDir, "rnnoise", "workletProcessor.js"), path.join(noiseDest, "rnnoise-worklet.js"));
for (const f of ["rnnoise.wasm", "rnnoise_simd.wasm"]) copyFileSync(path.join(noiseDir, f), path.join(noiseDest, f));
console.log(`copied RNNoise -> ${noiseDest}`);
