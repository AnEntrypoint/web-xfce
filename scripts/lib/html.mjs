import { transform } from "esbuild";

const RAW = /<(script|style|pre|textarea)\b[^>]*>[\s\S]*?<\/\1>/gi;

const minifyInline = async (html) => {
  const parts = [];
  const pattern = /<(script|style)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let last = 0;
  for (const match of html.matchAll(pattern)) {
    parts.push(html.slice(last, match.index));
    const [whole, tag, attributes, body] = match;
    const json = /type\s*=\s*["']?(?:importmap|application\/json)/i.test(attributes);
    let minified = body;
    if (body.trim() && json) minified = JSON.stringify(JSON.parse(body));
    else if (body.trim() && tag.toLowerCase() === "script") minified = (await transform(body, { loader: "js", minify: true, target: "es2022", format: /type\s*=\s*["']?module/i.test(attributes) ? "esm" : undefined })).code.trim();
    else if (body.trim()) minified = (await transform(body, { loader: "css", minify: true })).code.trim();
    parts.push(`<${tag}${attributes}>${minified}</${tag}>`);
    last = match.index + whole.length;
  }
  parts.push(html.slice(last));
  return parts.join("");
};

export const minifyHtml = async (html) => {
  const inlined = await minifyInline(html);
  const raws = [];
  const masked = inlined.replace(RAW, (block) => `\u0000${raws.push(block) - 1}\u0000`);
  const squeezed = masked
    .replace(/<!--(?!\[if)[\s\S]*?-->/g, "")
    .replace(/>\s+</g, "><")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+(\/?>)/g, "$1")
    .trim();
  return squeezed.replace(/\u0000(\d+)\u0000/g, (_, index) => raws[Number(index)]);
};
