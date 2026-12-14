import { materialize, pin, readLock } from "./lib/artifacts.mjs";

const [command, name, flag, value] = process.argv.slice(2);
const names = name && !name.startsWith("--") ? [name] : Object.keys(readLock().artifacts);

if (command === "status") {
  for (const each of Object.keys(readLock().artifacts)) {
    const entry = readLock().artifacts[each];
    console.log(`${each.padEnd(10)} ${entry.tag ? `${entry.repo}@${entry.tag} ${entry.sha256.slice(0, 12)}` : `unpinned, builds from ${entry.fallback}`}`);
  }
} else if (command === "fetch") {
  for (const each of names) console.log(`${each}: ${(await materialize(each)).source}`);
} else if (command === "pin" && name && flag === "--tag" && value) {
  const entry = await pin(name, value);
  console.log(`${name}: pinned ${entry.repo}@${entry.tag} sha256 ${entry.sha256}`);
} else {
  console.error("usage: node scripts/artifacts.mjs status | fetch [name] | pin <name> --tag <tag>");
  process.exit(2);
}
