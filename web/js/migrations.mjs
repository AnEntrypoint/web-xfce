import { valueOf } from "./settings.mjs";

const PLAN = [
  ["xfce4-panel", "configver", 2],
  ["xfce4-desktop", "last-settings-migration-version", 1],
];

export const runMigrations = (settings) =>
  PLAN.map(([channel, key, current]) => {
    const from = Number(valueOf(settings, channel, key, current));
    if (from < current) settings.set(channel, key, String(current));
    return { channel, key, from, to: Math.max(from, current) };
  });
