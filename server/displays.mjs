import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import os from "node:os";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

const FIRST_NUMBER = 100;
const LAST_NUMBER = 199;
const VNC_PORT_BASE = 25900;
const X_PORT_BASE = 6000;
const IDLE_MS = 30000;

const hostAddress = () => {
  if (process.env.XHOST) return process.env.XHOST;
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === "IPv4" && !entry.internal) return entry.address;
    }
  }
  return "127.0.0.1";
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const waitUntil = async (test, timeoutMs, label) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await test()) return;
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${label}`);
};

const portOpen = (port) =>
  new Promise((resolve) => {
    const socket = net.connect(port, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });

const killGroup = (pid) => {
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    return;
  }
};

export class Displays {
  constructor({ root }) {
    this.base = path.join(root, ".xroot");
    this.logDir = path.join(root, ".runtime", "logs");
    this.authDir = path.join(root, ".runtime", "xauth");
    this.sessions = new Map();
    fs.mkdirSync(this.logDir, { recursive: true });
    fs.mkdirSync(this.authDir, { recursive: true });
    this.env = {
      ...process.env,
      LD_LIBRARY_PATH: [
        path.join(this.base, "usr", "lib", "x86_64-linux-gnu"),
        path.join(this.base, "usr", "lib", "xorg", "modules"),
      ].join(":"),
    };
  }

  bin(name) {
    return path.join(this.base, "usr", "bin", name);
  }

  allocateNumber() {
    const used = new Set(this.sessions.keys());
    for (let number = FIRST_NUMBER; number <= LAST_NUMBER; number++) {
      if (!used.has(number) && !fs.existsSync(`/tmp/.X11-unix/X${number}`)) return number;
    }
    throw new Error("no free X display number");
  }

  logFd(number, name) {
    return fs.openSync(path.join(this.logDir, `${number}-${name}.log`), "a");
  }

  writeAuth(number, cookie) {
    const file = path.join(this.authDir, `${number}.xauth`);
    fs.rmSync(file, { force: true });
    fs.writeFileSync(file, "");
    execFileSync("xauth", ["-f", file, "add", `:${number}`, "MIT-MAGIC-COOKIE-1", cookie]);
    return file;
  }

  describe(session) {
    return {
      id: session.number,
      display: session.display,
      xDisplay: `${hostAddress()}:${session.number}`,
      xPort: X_PORT_BASE + session.number,
      port: session.port,
      app: session.app,
      width: session.width,
      height: session.height,
    };
  }

  list() {
    return [...this.sessions.values()].map((session) => this.describe(session));
  }

  get(number) {
    return this.sessions.get(number);
  }

  attach(session) {
    session.clients += 1;
    clearTimeout(session.timer);
  }

  detach(session) {
    session.clients -= 1;
    if (session.clients === 0) this.scheduleIdle(session);
  }

  scheduleIdle(session) {
    clearTimeout(session.timer);
    session.timer = setTimeout(() => this.close(session.number), IDLE_MS);
  }

  async open({ app, width, height }) {
    const number = this.allocateNumber();
    const display = `:${number}`;
    const port = VNC_PORT_BASE + number;
    const cookie = crypto.randomBytes(16).toString("hex");
    const authFile = this.writeAuth(number, cookie);
    const env = { ...this.env, XAUTHORITY: authFile };
    const log = this.logFd(number, "x");
    const children = [];
    const session = {
      number,
      display,
      port,
      app: app.id,
      width,
      height,
      children,
      listeners: new Set(),
      clients: 0,
      timer: null,
      onEnd(listener) {
        this.listeners.add(listener);
      },
    };
    this.sessions.set(number, session);
    this.scheduleIdle(session);
    try {
      const xvfb = spawn(
        this.bin("Xvfb"),
        [display, "-screen", "0", `${width}x${height}x24`, "-listen", "tcp", "-auth", authFile],
        { env, detached: true, stdio: ["ignore", log, log] },
      );
      children.push(xvfb);
      xvfb.on("exit", () => this.close(number));
      await waitUntil(() => fs.existsSync(`/tmp/.X11-unix/X${number}`), 15000, "the X server");

      const vnc = spawn(
        this.bin("x11vnc"),
        ["-display", display, "-rfbport", String(port), "-localhost", "-nopw", "-shared", "-forever", "-quiet", "-noxrecord", "-noxfixes", "-noxrandr"],
        { env, detached: true, stdio: ["ignore", log, log] },
      );
      children.push(vnc);
      vnc.on("exit", () => this.close(number));
      await waitUntil(() => portOpen(port), 15000, "the VNC endpoint");

      if (app.command) {
        const application = spawn(app.command[0], app.command.slice(1), {
          env: { ...process.env, DISPLAY: display, XAUTHORITY: authFile },
          detached: true,
          stdio: ["ignore", log, log],
        });
        children.push(application);
        application.on("exit", () => this.close(number));
        application.on("error", () => this.close(number));
      }
    } catch (error) {
      await this.close(number);
      throw error;
    }
    return { ...this.describe(session), cookie };
  }

  async close(number) {
    const session = this.sessions.get(number);
    if (!session) return;
    clearTimeout(session.timer);
    this.sessions.delete(number);
    for (const child of session.children) killGroup(child.pid);
    for (const listener of session.listeners) listener();
    fs.rmSync(`/tmp/.X11-unix/X${number}`, { force: true });
    fs.rmSync(path.join(this.authDir, `${number}.xauth`), { force: true });
  }

  async closeAll() {
    await Promise.all([...this.sessions.keys()].map((number) => this.close(number)));
  }
}
