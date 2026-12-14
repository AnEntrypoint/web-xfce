import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const dry = process.env.KIT_DRY === "1";
export const sleep = (ms) => (dry ? new Promise(setImmediate) : new Promise((resolve) => setTimeout(resolve, ms)));
export const until = async (probe, ms = 30000, step = 500) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await probe();
    if (value) return value;
    await sleep(step);
  }
  return null;
};
export const readJson = (...parts) => JSON.parse(fs.readFileSync(path.join(root, ...parts), "utf8"));
export const artifact = (rel, data, indent = 2) => {
  if (dry || process.env.KIT_ARTIFACTS === "0") return;
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), JSON.stringify(data, null, indent) + "\n");
};
export const redact = (text) =>
  Object.entries(process.env)
    .filter(([name, value]) => /KEY|TOKEN|SECRET|PASSWORD/i.test(name) && value.length >= 8)
    .reduce((out, [, value]) => out.split(value).join("[redacted]"), String(text));
export const ghost = () =>
  new Proxy(function () {}, {
    get: (_, key) => (key === "then" ? undefined : key === Symbol.iterator ? function* () {} : key === Symbol.asyncIterator ? async function* () {} : key === Symbol.toPrimitive ? (hint) => (hint === "number" ? 2 : "http://ghost.invalid/") : ghost()),
    apply: () => ghost(),
    construct: () => ghost(),
  });
if (dry) globalThis.fetch = async () => ghost();
