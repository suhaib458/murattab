import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const video = await readFile("public/brand/splash.mp4");
const manifest = JSON.stringify({ splashVersion: createHash("sha256").update(video).digest("hex").slice(0, 20) }, null, 2) + "\n";
await mkdir("src/generated", { recursive: true });
let previous = "";
try { previous = await readFile("src/generated/brand-assets.json", "utf8"); } catch { /* First build. */ }
if (previous !== manifest) await writeFile("src/generated/brand-assets.json", manifest);
console.log("Versioned splash cache manifest ready; media bytes unchanged.");
