import path from "node:path";
import { scenario } from "../kit/kit.mjs";

const verdict = { background: "0x3a6ea5", filled: "0xff8800", filledSecond: "0xff8800" };

await scenario("x-direct", { browser: false, verdict }, async ({ results, root, xdisplay, run }) => {
  const session = await xdisplay("x-protocol-test");
  const out = run(process.execPath, [path.join(root, "web", "xclient", "xclient.cjs")], { env: { ...process.env, DISPLAY: session.xDisplay, XCOOKIE: session.cookie } });
  Object.assign(results, JSON.parse(out.trim().split("\n").pop()));
});
