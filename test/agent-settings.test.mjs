import { scenario } from "./kit/kit.mjs";

await scenario("agent-settings", { serve: "desktop", viewport: { width: 1280, height: 800 }, pageErrors: true }, async ({ page, check, until }) => {
  await page.evaluate(() => window.webxfce.launch("settings"));
  await until(() => page.evaluate(() => Boolean(document.querySelector(".sm-pane"))), 5000);
  check("agentPaneListed", await page.evaluate(() => [...document.querySelectorAll(".sm-pane")].some((button) => button.dataset.pane === "Agent")));
  await page.locator('.sm-pane[data-pane="Agent"]').click();
  check("agentPaneShowsAStatus", Boolean(await until(() => page.evaluate(() => Boolean(document.querySelector(".sm-agent-status")?.textContent)), 5000)));
  check("searchHiddenOnAgentPane", await page.evaluate(() => document.querySelector(".sm-search").hidden));
  await page.locator('.sm-pane[data-pane="Appearance"]').click();
  check("searchBackOnOtherPanes", await page.evaluate(() => !document.querySelector(".sm-search").hidden));

  const result = await page.evaluate(async () => {
    const { agentSettingsForm } = await import("/js/agent-settings.mjs");
    const saved = [];
    let current = { apiKey: "••••abcd", model: "m1", provider: "p1", baseUrl: "https://x/v1", fallbackModels: "m2" };
    const listeners = [];
    const stub = { contentWindow: { THEBIRD_SETTINGS: { get: () => current, save: (patch) => saved.push(patch), subscribe: (listener) => (listeners.push(listener), () => listeners.splice(listeners.indexOf(listener), 1)) } } };
    const root = agentSettingsForm({ frame: () => stub });
    document.body.append(root);
    await new Promise((resolve) => setTimeout(resolve, 600));
    const form = root.querySelector("form");
    const read = Object.fromEntries([...form.querySelectorAll("input")].map((input) => [input.name, input.value]));
    const placeholder = form.querySelector('input[name="apiKey"]').placeholder;
    const submit = () => form.dispatchEvent(new Event("submit", { cancelable: true }));
    form.querySelector('input[name="model"]').value = "m9";
    submit();
    form.querySelector('input[name="apiKey"]').value = "k-test";
    submit();
    current = { apiKey: "••••wxyz", model: "m7", provider: "p7", baseUrl: "https://y/v1", fallbackModels: "m8" };
    listeners.forEach((listener) => listener(current));
    const followed = { model: form.querySelector('input[name="model"]').value, provider: form.querySelector('input[name="provider"]').value, placeholder: form.querySelector('input[name="apiKey"]').placeholder };
    root.remove();
    listeners.forEach((listener) => listener(current));
    return { hidden: form.hidden, read, placeholder, saved, followed, listenersLeft: listeners.length };
  });
  check("formFillsFromTheEngine", !result.hidden && result.read.model === "m1" && result.read.provider === "p1" && result.read.fallbackModels === "m2" && result.read.apiKey === "");
  check("keyShownMaskedNeverInTheField", result.placeholder === "••••abcd");
  check("blankKeyIsLeftOutOfTheSave", result.saved.length === 2 && result.saved[0].model === "m9" && !("apiKey" in result.saved[0]));
  check("typedKeyIsSaved", result.saved[1].apiKey === "k-test");
  check("paneFollowsChangesMadeElsewhere", result.followed.model === "m7" && result.followed.provider === "p7" && result.followed.placeholder === "••••wxyz");
  check("detachedPaneUnsubscribes", result.listenersLeft === 0);

  const chosen = await page.evaluate(async () => {
    const { agentSettingsForm } = await import("/js/agent-settings.mjs");
    const saved = [];
    const presets = [{ id: "one", name: "One", baseUrl: "https://one.example/v1", model: "m-one" }, { id: "two", name: "Two", baseUrl: "https://two.example/v1", model: "m-two" }];
    const stub = { contentWindow: { THEBIRD_SETTINGS: { get: () => ({ apiKey: "not set", model: "", provider: "", baseUrl: "", fallbackModels: "" }), save: (patch) => saved.push(patch), providers: () => presets } } };
    const root = agentSettingsForm({ frame: () => stub });
    document.body.append(root);
    await new Promise((resolve) => setTimeout(resolve, 600));
    const select = root.querySelector("select");
    const before = select.selectedOptions[0].textContent;
    select.value = "two";
    select.dispatchEvent(new Event("change"));
    root.querySelector('input[name="apiKey"]').value = "k-two";
    root.querySelector("form").dispatchEvent(new Event("submit", { cancelable: true }));
    root.remove();
    return { before, saved };
  });
  check("choosingAProviderFillsItsAddressAndModel", chosen.before === "Choose a provider" && chosen.saved[0]?.baseUrl === "https://two.example/v1" && chosen.saved[0].model === "m-two" && chosen.saved[0].provider === "Two" && chosen.saved[0].apiKey === "k-two", JSON.stringify(chosen));
});
