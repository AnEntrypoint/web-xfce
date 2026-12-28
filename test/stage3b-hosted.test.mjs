import { scenario } from "./kit/kit.mjs";

await scenario("stage3b", { clear: true, pageErrors: true, ignoreErrors: /localStorage/ }, async ({ page, check, sleep, wins }) => {
  const vfs = (op, ...args) => page.evaluate(([name, values]) => window.webxfce.vfs[name](...values), [op, args]);
  const fm = (selector) => page.locator(".window:has(.fm-list) " + selector);
  const item = (name) => fm('.fm-item[data-name="' + name + '"]');
  await page.evaluate(() => { window.webxfce.vfs.write("/home/user/Documents/alpha.txt", "alpha body"); window.webxfce.vfs.write("/home/user/Downloads/placeholder.txt", "x"); window.webxfce.launch("filemanager"); });
  await sleep(300);
  await fm('.fm-place[data-path="/home/user/Documents"]').click({ force: true });
  await item("alpha.txt").click({ force: true });
  await page.keyboard.press("F2");
  await fm(".fm-rename-input").fill("beta.txt");
  await page.keyboard.press("Enter");
  await sleep(150);
  check("renameWorks", (await vfs("exists", "/home/user/Documents/beta.txt")) && !(await vfs("exists", "/home/user/Documents/alpha.txt")));

  await item("beta.txt").click({ force: true });
  await page.keyboard.press("Control+c");
  await fm('.fm-place[data-path="/home/user/Downloads"]').click({ force: true });
  await page.keyboard.press("Control+v");
  await sleep(150);
  check("copyPasteCopies", (await vfs("exists", "/home/user/Downloads/beta.txt")) && (await vfs("exists", "/home/user/Documents/beta.txt")) && (await vfs("read", "/home/user/Downloads/beta.txt")) === "alpha body");

  await item("beta.txt").click({ force: true });
  await page.keyboard.press("Control+x");
  await fm('.fm-place[data-path="/home/user/Pictures"]').click({ force: true });
  await page.keyboard.press("Control+v");
  await sleep(150);
  check("cutPasteMoves", (await vfs("exists", "/home/user/Pictures/beta.txt")) && (await vfs("exists", "/home/user/Downloads/beta.txt")) === false);

  await item("beta.txt").click({ button: "right", force: true });
  await page.locator(".popup-item", { hasText: "Move to Trash" }).click();
  await sleep(150);
  check("contextMenuTrashes", (await vfs("exists", "/home/user/Pictures/beta.txt")) === false);
  await fm('.fm-place[data-path="/.trash"]').click({ force: true });
  check("trashListsItem", (await item("beta.txt").count()) === 1);
  await item("beta.txt").click({ force: true });
  await fm(".fm-restore").click();
  await sleep(150);
  check("restoreReturnsToOrigin", await vfs("exists", "/home/user/Pictures/beta.txt"));

  await fm('.fm-place[data-path="/home/user/Documents"]').click({ force: true });
  await item("beta.txt").click({ force: true });
  await page.keyboard.press("Delete");
  await fm('.fm-place[data-path="/.trash"]').click({ force: true });
  await item("beta.txt").click({ force: true });
  await page.keyboard.press("Shift+Delete");
  await sleep(150);
  check("deleteInTrashIsPermanent", (await item("beta.txt").count()) === 0);
  await page.evaluate(() => window.webxfce.vfs.write("/home/user/Documents/gamma.txt", "g"));
  await fm('.fm-place[data-path="/home/user/Documents"]').click({ force: true });
  await item("gamma.txt").click({ force: true });
  await page.keyboard.press("Delete");
  await fm('.fm-place[data-path="/.trash"]').click({ force: true });
  await fm(".fm-empty-trash").click();
  await sleep(150);
  check("emptyTrashClears", (await fm(".fm-item").count()) === 0);
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));

  await page.evaluate(() => window.webxfce.launch("editor"));
  await sleep(300);
  await page.locator(".editor").fill("draft text");
  check("editorMarksUnsaved", (await wins())[0].title.endsWith("*"));
  await page.locator(".editor").press("Control+s");
  await page.locator(".editor-save-path").fill("/home/user/Documents/draft.txt");
  await page.locator(".editor-save-path").press("Enter");
  await sleep(150);
  check("saveAsWritesFile", (await vfs("read", "/home/user/Documents/draft.txt")) === "draft text");
  check("savedTitleIsFileName", (await wins())[0].title === "draft.txt");
  await page.locator(".editor").fill("draft text two");
  await page.locator(".editor").press("Control+s");
  await sleep(150);
  check("saveOverwritesKnownFile", (await vfs("read", "/home/user/Documents/draft.txt")) === "draft text two" && (await wins())[0].title === "draft.txt");
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));

  await page.evaluate(() => { window.webxfce.launch("editor"); window.webxfce.launch("taskmanager"); });
  await sleep(300);
  const editor = (await wins()).find((w) => w.title === "Text Editor");
  await page.evaluate((id) => window.webxfce.minimize(id), editor.id);
  await page.locator('.taskman-row[data-window="' + editor.id + '"] .taskman-switch').click();
  await sleep(150);
  const after = (await wins()).find((w) => w.id === editor.id);
  check("taskManagerSwitchesTo", after.focused && !after.minimized);

  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await page.evaluate(() => window.webxfce.launch("browser"));
  await sleep(300);
  await page.locator(".browser-address").fill("example.org");
  await page.locator(".browser-go").click();
  await page.locator(".browser-bookmark").click();
  await page.locator(".browser-address").fill("");
  await page.locator(".browser-bookmarks").click();
  await page.locator(".popup-item", { hasText: "https://example.org" }).click();
  await sleep(150);
  check("bookmarkReloadsPage", (await page.locator(".browser-address").inputValue()) === "https://example.org");
  const popupPromise = page.waitForEvent("popup", { timeout: 5000 }).catch(() => null);
  await page.locator(".browser-external").click();
  check("openInRealTab", Boolean(await popupPromise));

  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  const iconFolder = async (app) => {
    await page.locator('.desk-icon[data-app="' + app + '"]').dblclick();
    await sleep(300);
    const path = await page.locator(".window:has(.fm-list) .fm-path").last().textContent();
    await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
    return path;
  };
  check("homeIconOpensHome", (await iconFolder("home")) === "/home/user");
  check("fileSystemIconOpensRoot", (await iconFolder("filesystem")) === "/");
  check("trashIconOpensTrash", (await iconFolder("trash")) === "/.trash");
});
