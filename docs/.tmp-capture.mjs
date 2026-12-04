import { spawn } from "node:child_process";
import { writeFileSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9233;
const OUT_DIR = "f:\\antigravity\\web design\\folio-site\\assets";
const USER_DIR = "f:\\antigravity\\web design\\folio-site\\.tmp-chrome-profile";

mkdirSync(OUT_DIR, { recursive: true });

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--window-size=1360,850",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${USER_DIR}`,
    "about:blank",
  ],
  { stdio: "ignore" }
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDevTools() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === "page");
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {}
    await sleep(250);
  }
  throw new Error("DevTools not ready");
}

async function run() {
  const wsUrl = await waitForDevTools();
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res, { once: true });
    ws.addEventListener("error", rej, { once: true });
  });

  let id = 1;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message));
      else res(msg.result);
    }
  });

  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const cur = id++;
      pending.set(cur, { res, rej });
      ws.send(JSON.stringify({ id: cur, method, params }));
    });

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1360,
    height: 850,
    deviceScaleFactor: 1.5,
    mobile: false,
  });

  const themes = [
    { id: "liquid-glass", file: "app-theme-liquid.png" },
    { id: "parchment", file: "app-theme-parchment.png" },
    { id: "retro-poster", file: "app-theme-poster.png" },
    { id: "dark-glass", file: "app-theme-dark.png" },
    { id: "retro-hifi", file: "app-theme-hifi.png" },
  ];

  // First load to set onboarding seen
  await send("Page.navigate", { url: "http://127.0.0.1:1420/" });
  await sleep(1800);
  await send("Runtime.evaluate", {
    expression: `localStorage.setItem("folio-onboarding-seen-v1", "1");`,
  });

  for (const t of themes) {
    await send("Runtime.evaluate", {
      expression: `localStorage.setItem("folio-theme-v3", ${JSON.stringify(t.id)});`,
    });
    await send("Page.reload", { ignoreCache: false });
    await sleep(1600);
    // Try clicking any demo sample button if visible so the workbench shows a rich bilingual document
    await send("Runtime.evaluate", {
      expression: `(() => {
        const btns = [...document.querySelectorAll('button')];
        const demo = btns.find(b => /示例|演示|Demo|样例|加载/i.test(b.textContent || ''));
        if (demo) demo.click();
        return demo ? demo.textContent : 'none';
      })()`,
    });
    await sleep(1400);
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    const outPath = join(OUT_DIR, t.file);
    writeFileSync(outPath, Buffer.from(data, "base64"));
    console.log("Captured:", t.file);
  }

  ws.close();
}

try {
  await run();
} finally {
  chrome.kill();
  await sleep(500);
  try {
    rmSync(USER_DIR, { recursive: true, force: true });
  } catch {}
}
