import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Displays } from "../server/displays.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const displays = new Displays({ root });
const session = await displays.open({ app: { id: "x-protocol-test" }, width: 320, height: 240 });
try {
  const out = execFileSync(process.execPath, [path.join(root, "web", "xclient", "xclient.cjs")], {
    env: { ...process.env, DISPLAY: session.xDisplay, XCOOKIE: session.cookie },
    encoding: "utf8",
  });
  const result = JSON.parse(out.trim().split("\n").pop());
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.background === "0x3a6ea5" && result.filled === "0xff8800" && result.filledSecond === "0xff8800" ? 0 : 1;
} finally {
  await displays.close(session.id);
}
