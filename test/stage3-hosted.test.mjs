import { scenario } from "./kit/kit.mjs";

await scenario("stage3", { pageErrors: true, settle: 400 }, async ({ page, check, sleep, titles }) => {
  await page.mouse.move(683, 795);
  await sleep(400);
  await page.locator('button[title="Application Finder"]').click();
  await sleep(300);
  check("finderOpensFromDock", (await titles()).includes("Application Finder"));

  await page.keyboard.type("word");
  await sleep(150);
  const matches = await page.evaluate(() => [...document.querySelectorAll(".finder-item")].map((node) => node.dataset.app));
  check("searchFiltersToWordcraft", JSON.stringify(matches) === JSON.stringify(["wordcraft"]));

  await page.keyboard.press("Enter");
  await sleep(400);
  const after = await titles();
  check("enterLaunchesWordcraft", after.includes("WordCraft"));
  check("finderClosesAfterLaunch", !after.includes("Application Finder"));

  await page.mouse.move(683, 795);
  await sleep(400);
  await page.locator('button[title="Application Finder"]').click();
  await sleep(300);
  await page.keyboard.type("text editor");
  await sleep(150);
  await page.locator(".finder-item").first().click();
  await sleep(300);
  check("clickLaunchesFromFinder", (await page.evaluate(() => document.querySelectorAll(".editor").length)) === 1);

  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await sleep(200);

  await page.evaluate(() => window.webxfce.launch("editor"));
  await sleep(200);
  await page.evaluate(() => { document.activeElement?.blur?.(); });
  await page.keyboard.press("Control+Shift+Escape");
  await sleep(300);
  const rowsBefore = await page.evaluate(() => [...document.querySelectorAll(".taskman-row .taskman-title")].map((node) => node.textContent));
  check("taskManagerListsWindows", rowsBefore.includes("Text Editor"));
  await page.locator(".taskman-row", { hasText: "Text Editor" }).locator(".taskman-end").click();
  await sleep(300);
  check("endTaskClosesWindow", !(await titles()).includes("Text Editor") && (await titles()).includes("Task Manager"));
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await sleep(200);

  await page.locator('.desk-icon[data-app="home"]').dblclick();
  await sleep(300);
  check("homeIconOpensFileManager", (await titles()).includes("File Manager"));
  await page.locator(".fm-place", { hasText: "Documents" }).click();
  await page.locator(".fm-new-file").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("notes.js");
  await page.keyboard.press("Enter");
  await sleep(200);
  check("newFileAppears", (await page.locator('.fm-item[data-name="notes.js"]').count()) === 1);
  await page.locator('.fm-item[data-name="notes.js"]').dblclick();
  await sleep(300);
  check("fileOpensInEditor", (await titles()).includes("notes.js"));
  await page.locator(".editor").click();
  await page.keyboard.type("const answer = 42;");
  await page.keyboard.press("Control+s");
  await sleep(200);
  await page.evaluate(() => window.webxfce.windows().filter((w) => w.title === "notes.js").forEach((w) => window.webxfce.close(w.id)));
  await page.locator('.fm-item[data-name="notes.js"]').dblclick();
  await sleep(300);
  check("savedContentPersists", (await page.locator(".editor").inputValue()) === "const answer = 42;");
  await page.evaluate(() => window.webxfce.windows().filter((w) => w.title === "notes.js").forEach((w) => window.webxfce.close(w.id)));
  await sleep(150);
  await page.locator(".fm-new-folder").click();
  await page.keyboard.press("Enter");
  await sleep(200);
  check("newFolderCreated", (await page.locator('.fm-dir[data-name="New Folder"]').count()) === 1);
  await page.locator('.fm-item[data-name="notes.js"]').click();
  await page.locator(".fm-delete").click();
  await sleep(150);
  check("trashRemovesFromFolder", (await page.locator('.fm-item[data-name="notes.js"]').count()) === 0);
  await page.locator(".fm-place", { hasText: "Trash" }).click();
  check("trashHoldsDeletedFile", (await page.locator('.fm-item[data-name="notes.js"]').count()) === 1);

  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await sleep(200);

  const menuOpen = async (label) => {
    await page.click(".app-menu-button");
    await sleep(150);
    await page.locator(".popup .popup-item", { hasText: new RegExp("^.{0,4}\\s*" + label + "$") }).first().click();
    await sleep(300);
  };
  await menuOpen("Web Browser");
  check("browserOpensFromMenu", (await titles()).includes("Web Browser"));
  await page.locator(".browser-address").fill("example.org");
  await page.keyboard.press("Enter");
  await sleep(200);
  const firstSrc = await page.evaluate(() => document.querySelector(".browser-frame").getAttribute("src"));
  await page.locator(".browser-address").fill("example.com/path");
  await page.keyboard.press("Enter");
  await sleep(200);
  const secondSrc = await page.evaluate(() => document.querySelector(".browser-frame").getAttribute("src"));
  await page.locator(".browser-back").click();
  await sleep(200);
  check("browserLoadsAndGoesBack", firstSrc === "https://example.org" && secondSrc === "https://example.com/path" && (await page.evaluate(() => document.querySelector(".browser-frame").getAttribute("src"))) === "https://example.org");
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await sleep(200);

  await menuOpen("Settings");
  check("settingsOpensFromMenu", (await titles()).includes("Settings"));
  await page.locator(".sm-pane", { hasText: /^Window Manager$/ }).click();
  await page.locator(".sm-search").fill("snap_width");
  const widthInput = page.locator('input[data-row="xfconf/xfwm4:general/snap_width"]');
  await widthInput.fill("16");
  await widthInput.dispatchEvent("change");
  check("settingsPaneEditsApply", (await page.evaluate(() => window.webxfce.settings.get("xfwm4", "general/snap_width"))) === "16");
  await page.evaluate(() => window.webxfce.settings.reset());
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await sleep(200);

  await menuOpen("File Manager");
  check("fileManagerOpensFromMenu", (await titles()).includes("File Manager"));
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await menuOpen("Task Manager");
  check("taskManagerOpensFromMenu", (await titles()).includes("Task Manager"));

});
