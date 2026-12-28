import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

export const COMPRESSIBLE = /\.(?:html|m?js|css|json|svg|webmanifest|txt|wasm|xml)$/i;
const MIN_BYTES = 128;

export const walk = (dir, out = []) => {
  for (const name of readdirSync(dir).sort()) {
    const file = join(dir, name);
    if (statSync(file).isDirectory()) walk(file, out);
    else out.push(file);
  }
  return out;
};

export const brotli = (bytes, text = true) =>
  brotliCompressSync(bytes, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_LGWIN]: 24,
      [constants.BROTLI_PARAM_MODE]: text ? constants.BROTLI_MODE_TEXT : constants.BROTLI_MODE_GENERIC,
      [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
    },
  });

export const gzip = (bytes) => gzipSync(bytes, { level: 9 });

export const precompress = (dir) => {
  const table = [];
  for (const file of walk(dir)) {
    if (!COMPRESSIBLE.test(file)) continue;
    const bytes = readFileSync(file);
    if (bytes.length < MIN_BYTES) continue;
    const br = brotli(bytes, !file.endsWith(".wasm"));
    const gz = gzip(bytes);
    const kept = { br: br.length < bytes.length, gz: gz.length < bytes.length };
    if (kept.br) writeFileSync(file + ".br", br);
    if (kept.gz) writeFileSync(file + ".gz", gz);
    table.push({ file: relative(dir, file).split("\\").join("/"), raw: bytes.length, gzip: gz.length, brotli: br.length });
  }
  return table;
};
