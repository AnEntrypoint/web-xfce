const PAD = (n) => (4 - (n % 4)) % 4;

const hexBytes = (text) => {
  const bytes = new Uint8Array(text.length / 2);
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = parseInt(text.slice(index * 2, index * 2 + 2), 16);
  return bytes;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class XView {
  constructor({ canvas, url, cookie, status }) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    this.url = url;
    this.cookie = cookie;
    this.status = status;
    this.pending = new Uint8Array(0);
    this.waiters = [];
    this.failure = null;
    this.stopped = false;
    this.frames = 0;
  }

  async start() {
    this.socket = new WebSocket(this.url, ["binary"]);
    this.socket.binaryType = "arraybuffer";
    this.socket.onmessage = (event) => {
      const chunk = new Uint8Array(event.data);
      const next = new Uint8Array(this.pending.length + chunk.length);
      next.set(this.pending);
      next.set(chunk, this.pending.length);
      this.pending = next;
      this.flush();
    };
    this.socket.onclose = () => this.fail(new Error("the X session ended"));
    this.socket.onerror = () => this.fail(new Error("the X session could not be reached"));
    await new Promise((resolve, reject) => {
      this.socket.onopen = resolve;
      this.socket.addEventListener("error", reject, { once: true });
    });
    await this.setup();
    this.loop().catch((error) => this.fail(error));
  }

  stop() {
    this.stopped = true;
    this.socket?.close();
  }

  fail(error) {
    this.failure = error;
    this.flush();
    this.status?.(error.message);
    this.stopped = true;
  }

  flush() {
    while (this.waiters.length) {
      const waiter = this.waiters[0];
      if (this.failure && this.pending.length < waiter.size) {
        this.waiters.shift();
        waiter.reject(this.failure);
        continue;
      }
      if (this.pending.length < waiter.size) return;
      this.waiters.shift();
      const out = this.pending.subarray(0, waiter.size);
      this.pending = this.pending.subarray(waiter.size);
      waiter.resolve(out);
    }
  }

  take(size) {
    return new Promise((resolve, reject) => {
      this.waiters.push({ size, resolve, reject });
      this.flush();
    });
  }

  send(bytes) {
    this.socket.send(bytes);
  }

  sequence = 0;

  async reply() {
    for (;;) {
      const first = await this.take(32);
      if (first[0] === 0) throw new Error("X error " + first[1] + " for request opcode " + first[10]);
      if (first[0] === 1) {
        const view = new DataView(first.buffer, first.byteOffset, first.byteLength);
        const extra = view.getUint32(4, true) * 4;
        return { first, body: extra ? await this.take(extra) : new Uint8Array(0) };
      }
    }
  }

  async setup() {
    const name = new TextEncoder().encode("MIT-MAGIC-COOKIE-1");
    const cookie = hexBytes(this.cookie);
    const head = new Uint8Array(12 + name.length + PAD(name.length) + cookie.length + PAD(cookie.length));
    const view = new DataView(head.buffer);
    head[0] = 0x6c;
    view.setUint16(2, 11, true);
    view.setUint16(4, 0, true);
    view.setUint16(6, name.length, true);
    view.setUint16(8, cookie.length, true);
    head.set(name, 12);
    head.set(cookie, 12 + name.length + PAD(name.length));
    this.send(head);
    const first = await this.take(8);
    const firstView = new DataView(first.buffer, first.byteOffset, first.byteLength);
    const body = await this.take(firstView.getUint16(6, true) * 4);
    if (first[0] !== 1) throw new Error("X setup refused: " + new TextDecoder().decode(body).replace(/\0/g, "").trim());
    const bodyView = new DataView(body.buffer, body.byteOffset, body.byteLength);
    const vendorLength = bodyView.getUint16(16, true);
    const formats = body[21];
    const screen = 32 + vendorLength + PAD(vendorLength) + formats * 8;
    this.resourceBase = bodyView.getUint32(4, true);
    this.root = bodyView.getUint32(screen, true);
    this.width = bodyView.getUint16(screen + 20, true);
    this.height = bodyView.getUint16(screen + 22, true);
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.status?.(null);
  }

  getImageRequest() {
    const request = new Uint8Array(20);
    const view = new DataView(request.buffer);
    request[0] = 73;
    request[1] = 2;
    view.setUint16(2, 5, true);
    view.setUint32(4, this.root, true);
    view.setInt16(8, 0, true);
    view.setInt16(10, 0, true);
    view.setUint16(12, this.width, true);
    view.setUint16(14, this.height, true);
    view.setUint32(16, 0xffffffff, true);
    return request;
  }

  paint(pixels) {
    const image = this.context.createImageData(this.width, this.height);
    const out = image.data;
    for (let index = 0; index < this.width * this.height; index += 1) {
      const at = index * 4;
      out[at] = pixels[at + 2];
      out[at + 1] = pixels[at + 1];
      out[at + 2] = pixels[at];
      out[at + 3] = 255;
    }
    this.context.putImageData(image, 0, 0);
  }

  async loop() {
    while (!this.stopped) {
      this.send(this.getImageRequest());
      const image = await this.reply();
      this.paint(image.body);
      this.frames += 1;
      this.canvas.dataset.frames = String(this.frames);
      await sleep(80);
    }
  }
}
