import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { walk } from "./lib/precompress.mjs";

const [plainDir, packedDir] = process.argv.slice(2).map((dir) => resolve(dir));
if (!plainDir) throw new Error("usage: node scripts/verify-dist.mjs <plain-dir> [<precompressed-dir>]");

const files = walk(plainDir).map((file) => relative(plainDir, file));
for (const required of ["index.html", "config/apps.json", "vendor/freddie-ui/index.html", ".nojekyll"]) if (!files.includes(required)) throw new Error(`${plainDir} lacks ${required}`);
const compressedHere = files.filter((file) => /\.(?:br|gz)$/.test(file));
if (compressedHere.length) throw new Error(`${plainDir} is the Pages artifact and must hold no precompressed variants: ${compressedHere[0]}`);

const referenced = (html) => [...html.matchAll(/(?:href|src)="([^"#?]+)"/g)].map((match) => match[1]).filter((url) => !/^(?:[a-z]+:|\/\/|data:)/i.test(url));
const missing = [];
for (const page of ["index.html", "vendor/freddie-ui/index.html"]) {
  for (const url of referenced(readFileSync(join(plainDir, page), "utf8"))) if (!existsSync(resolve(plainDir, page, "..", url))) missing.push(`${page} -> ${url}`);
}
if (missing.length) throw new Error(`dangling references:\n${missing.join("\n")}`);

if (packedDir) {
  let pairs = 0;
  for (const file of files) {
    const original = readFileSync(join(plainDir, file));
    for (const [suffix, decode] of [[".br", brotliDecompressSync], [".gz", gunzipSync]]) {
      const variant = join(packedDir, file + suffix);
      if (!existsSync(variant)) continue;
      if (!decode(readFileSync(variant)).equals(original)) throw new Error(`${file + suffix} does not decode to ${file}`);
      pairs++;
    }
    if (file !== "build-manifest.json" && !readFileSync(join(packedDir, file)).equals(original)) throw new Error(`${file} differs between ${plainDir} and ${packedDir}`);
  }
  console.log(`verified ${files.length} files and ${pairs} precompressed variants`);
} else console.log(`verified ${files.length} files`);
