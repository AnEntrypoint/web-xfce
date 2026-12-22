importScripts("forward.js");

addEventListener("install", () => skipWaiting());

addEventListener("activate", (event) => event.waitUntil((async () => {
  await clients.claim();
  const windows = await clients.matchAll({ type: "window" });
  for (const name of await caches.keys()) if (name.startsWith("xfce-")) await caches.delete(name);
  await registration.unregister();
  await Promise.all(windows.filter(({ frameType }) => frameType !== "nested").map((tab) => tab.navigate(forward(new URL(tab.url).search))));
})()));
