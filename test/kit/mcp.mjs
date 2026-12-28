import path from "node:path";
import { chromePath } from "./browser.mjs";
import { root } from "./util.mjs";

export const connectMcp = async (ctx, env = {}, { stderr = "ignore", timeout } = {}) => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  const merged = { ...process.env, DESKTOP_URL: ctx.base, CHROME_BIN: chromePath(), ...env };
  for (const key of Object.keys(env)) if (env[key] === undefined) delete merged[key];
  const client = new Client({ name: ctx.name, version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(root, "mcp", "desktop-mcp.mjs")], env: merged, stderr }));
  ctx.defer(() => client.close());
  const call = (name, args = {}) => client.callTool({ name, arguments: args }, undefined, timeout && { timeout });
  const text = (result) => result.content[0].text;
  return {
    client,
    call,
    text,
    json: async (name, args) => JSON.parse(text(await call(name, args))),
    resource: async (uri) => JSON.parse((await client.readResource({ uri })).contents[0].text),
    tools: async () => (await client.listTools()).tools.map((tool) => tool.name),
  };
};

export const findNode = (node, test) => {
  if (!node) return null;
  if (test(node)) return node;
  for (const child of node.children ?? []) { const hit = findNode(child, test); if (hit) return hit; }
  return null;
};
