const ENT = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const decode = (text) => text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ENT[name]);

const attrsOf = (raw) => {
  const out = {};
  const re = /([\w:-]+)="([^"]*)"/g;
  let m;
  while ((m = re.exec(raw))) out[m[1]] = decode(m[2]);
  return out;
};

export const parseXfconf = (text) => {
  const channel = (text.match(/<channel\b[^>]*\bname="([^"]*)"/) ?? [])[1] ?? "";
  const tagRe = /<(\/?)(property|value)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>/g;
  const stack = [];
  const rows = [];
  let m;
  while ((m = tagRe.exec(text))) {
    const [, closing, tag, attrRaw, selfClosing] = m;
    const attrs = attrsOf(attrRaw);
    if (closing) {
      const frame = stack.pop();
      if (frame && frame.tag === "property" && (frame.value !== undefined || frame.values)) {
        const path = [...stack.filter((f) => f.tag === "property").map((f) => f.name), frame.name];
        rows.push({ channel, path: path.join("/"), type: frame.type, value: frame.values ?? frame.value });
      }
      continue;
    }
    if (tag === "value") {
      const parent = stack[stack.length - 1];
      if (parent && parent.values) parent.values.push(attrs.value);
      continue;
    }
    const frame = { tag: "property", name: attrs.name, type: attrs.type, value: attrs.value, values: attrs.type === "array" ? [] : undefined };
    if (selfClosing) {
      const path = [...stack.filter((f) => f.tag === "property").map((f) => f.name), frame.name];
      if (frame.value !== undefined) rows.push({ channel, path: path.join("/"), type: frame.type, value: frame.value });
    } else {
      stack.push(frame);
    }
  }
  return rows;
};
