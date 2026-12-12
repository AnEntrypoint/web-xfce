const net = require("net");

let stage = "start";
const watchdog = setTimeout(() => {
  console.log(JSON.stringify({ error: "timeout at " + stage }));
  process.exit(1);
}, 25000);
watchdog.unref();

const parseDisplay = (text) => {
  const match = /^(.*):(\d+)(?:\.\d+)?$/.exec(text);
  if (!match) throw new Error("bad DISPLAY " + text);
  return { host: match[1] || "127.0.0.1", number: Number(match[2]) };
};

const pad4 = (n) => (4 - (n % 4)) % 4;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const connect = (host, port) =>
  new Promise((resolve, reject) => {
    const socket = net.connect({ host, port, family: 4 });
    socket.once("connect", () => resolve(socket));
    socket.once("error", reject);
  });

const reader = (socket) => {
  let buffer = Buffer.alloc(0);
  let waiting = null;
  let failure = null;
  const flush = () => {
    if (!waiting) return;
    if (buffer.length >= waiting.size) {
      const { size, resolve } = waiting;
      waiting = null;
      const out = buffer.subarray(0, size);
      buffer = buffer.subarray(size);
      resolve(out);
    } else if (failure) {
      const { reject } = waiting;
      waiting = null;
      reject(failure);
    }
  };
  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    flush();
  });
  socket.on("error", (error) => {
    failure = error;
    flush();
  });
  socket.on("close", () => {
    failure = failure || new Error("X connection closed");
    flush();
  });
  return (size) =>
    new Promise((resolve, reject) => {
      waiting = { size, resolve, reject };
      flush();
    });
};

const run = async () => {
  const { host, number } = parseDisplay(process.env.DISPLAY || "");
  const cookie = Buffer.from(process.env.XCOOKIE || "", "hex");
  const holdMs = Number(process.env.HOLD_MS || 0);
  stage = "connect";
  const socket = await connect(host, 6000 + number);
  const read = reader(socket);
  stage = "setup";
  const name = Buffer.from("MIT-MAGIC-COOKIE-1");
  const setup = Buffer.alloc(12);
  setup[0] = 0x6c;
  setup.writeUInt16LE(11, 2);
  setup.writeUInt16LE(0, 4);
  setup.writeUInt16LE(name.length, 6);
  setup.writeUInt16LE(cookie.length, 8);
  socket.write(Buffer.concat([setup, name, Buffer.alloc(pad4(name.length)), cookie, Buffer.alloc(pad4(cookie.length))]));
  const head = await read(8);
  const body = await read(head.readUInt16LE(6) * 4);
  if (head[0] !== 1) throw new Error("X setup refused: " + body.toString("latin1").replace(/\0/g, "").trim());
  const vendorLength = body.readUInt16LE(16);
  const formats = body[21];
  const vendor = body.subarray(32, 32 + vendorLength).toString("latin1");
  const screen = 32 + vendorLength + pad4(vendorLength) + formats * 8;
  const resourceBase = body.readUInt32LE(4);
  const root = body.readUInt32LE(screen);
  const screenInfo = {
    width: body.readUInt16LE(screen + 20),
    height: body.readUInt16LE(screen + 22),
    rootVisual: body.readUInt32LE(screen + 32),
    rootDepth: body[screen + 38],
  };

  let sequence = 0;
  const send = (buffer) => {
    sequence += 1;
    socket.write(buffer);
  };
  const reply = async () => {
    for (;;) {
      const first = await read(32);
      if (first[0] === 0) throw new Error("X error " + first[1] + " for request opcode " + first[10]);
      if (first[0] === 1) {
        const extra = first.readUInt32LE(4) * 4;
        return { first, body: extra ? await read(extra) : Buffer.alloc(0) };
      }
    }
  };
  const sync = async () => {
    const request = Buffer.alloc(4);
    request[0] = 43;
    request.writeUInt16LE(1, 2);
    send(request);
    await reply();
  };

  const wid = (resourceBase | 1) >>> 0;
  const gc = (resourceBase | 2) >>> 0;
  const width = 200;
  const height = 120;
  const background = 0x3a6ea5;
  const rectangles = [[20, 20, 60, 40], [100, 50, 50, 40]];

  const createWindow = Buffer.alloc(40);
  createWindow[0] = 1;
  createWindow.writeUInt16LE(10, 2);
  createWindow.writeUInt32LE(wid, 4);
  createWindow.writeUInt32LE(root, 8);
  createWindow.writeInt16LE(10, 12);
  createWindow.writeInt16LE(10, 14);
  createWindow.writeUInt16LE(width, 16);
  createWindow.writeUInt16LE(height, 18);
  createWindow.writeUInt16LE(1, 22);
  createWindow.writeUInt32LE(0x802, 28);
  createWindow.writeUInt32LE(background, 32);
  createWindow.writeUInt32LE(0x8000, 36);
  send(createWindow);

  const mapWindow = Buffer.alloc(8);
  mapWindow[0] = 8;
  mapWindow.writeUInt16LE(2, 2);
  mapWindow.writeUInt32LE(wid, 4);
  send(mapWindow);

  const createGC = Buffer.alloc(20);
  createGC[0] = 55;
  createGC.writeUInt16LE(5, 2);
  createGC.writeUInt32LE(gc, 4);
  createGC.writeUInt32LE(wid, 8);
  createGC.writeUInt32LE(0x4, 12);
  createGC.writeUInt32LE(0xff8800, 16);
  send(createGC);

  const changeGC = (color) => {
    const request = Buffer.alloc(16);
    request[0] = 56;
    request.writeUInt16LE(4, 2);
    request.writeUInt32LE(gc, 4);
    request.writeUInt32LE(0x4, 8);
    request.writeUInt32LE(color, 12);
    return request;
  };

  const fillRectangles = () => {
    const fill = Buffer.alloc(12 + rectangles.length * 8);
    fill[0] = 70;
    fill.writeUInt16LE(fill.length / 4, 2);
    fill.writeUInt32LE(wid, 4);
    fill.writeUInt32LE(gc, 8);
    rectangles.forEach(([x, y, w, h], index) => {
      const at = 12 + index * 8;
      fill.writeInt16LE(x, at);
      fill.writeInt16LE(y, at + 2);
      fill.writeUInt16LE(w, at + 4);
      fill.writeUInt16LE(h, at + 6);
    });
    return fill;
  };

  stage = "requests";
  send(fillRectangles());

  const getImage = Buffer.alloc(20);
  getImage[0] = 73;
  getImage[1] = 2;
  getImage.writeUInt16LE(5, 2);
  getImage.writeUInt32LE(wid, 4);
  getImage.writeInt16LE(0, 8);
  getImage.writeInt16LE(0, 10);
  getImage.writeUInt16LE(width, 12);
  getImage.writeUInt16LE(height, 14);
  getImage.writeUInt32LE(0xffffffff, 16);
  send(getImage);
  const image = await reply();

  const pixel = (x, y) => image.body.readUInt32LE((y * width + x) * 4) & 0xffffff;
  const result = {
    vendor,
    root: "0x" + root.toString(16),
    screen: screenInfo,
    window: "0x" + wid.toString(16),
    requests: sequence,
    background: "0x" + pixel(5, 5).toString(16),
    filled: "0x" + pixel(40, 40).toString(16),
    filledSecond: "0x" + pixel(125, 70).toString(16),
    imageBytes: image.body.length,
  };
  if (holdMs > 0) {
    clearTimeout(watchdog);
    console.log(JSON.stringify({ stage: "drawn", ...result }));
    stage = "hold";
    const palette = [0xff8800, 0x33cc66, 0xcc3366, 0x3366ff];
    const until = Date.now() + holdMs;
    for (let step = 1; Date.now() < until; step += 1) {
      send(changeGC(palette[step % palette.length]));
      send(fillRectangles());
      await sync();
      await sleep(250);
    }
  }
  socket.end();
  return result;
};

run().then(
  (result) => console.log(JSON.stringify(result)),
  (error) => {
    console.log(JSON.stringify({ error: String((error && error.message) || error) }));
    process.exitCode = 1;
  },
);
