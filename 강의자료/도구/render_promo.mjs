// 홍보영상_30초.html을 프레임 단위로 캡처해 MP4로 만든다.
// 사용: node 강의자료/도구/render_promo.mjs [출력.mp4] [--fps 30]
// 필요: ffmpeg, playwright-core, Playwright Chromium (PLAYWRIGHT_CORE·CHROMIUM 환경변수로 경로 지정 가능)
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const html = path.resolve(here, "../홍보/홍보영상_30초.html");
const out = path.resolve(process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : path.resolve(here, "../홍보/홍보영상_30초.mp4"));
const fpsArg = process.argv.indexOf("--fps");
const FPS = fpsArg > 0 ? Number(process.argv[fpsArg + 1]) : 30;
const DURATION = 30;

function loadPlaywright() {
  const req = createRequire(import.meta.url);
  const npx = path.join(homedir(), ".npm/_npx");
  const cached = existsSync(npx) ? readdirSync(npx).map(d => path.join(npx, d, "node_modules/playwright-core"))
    .filter(existsSync) : [];
  const candidates = [process.env.PLAYWRIGHT_CORE, "playwright-core", ...cached].filter(Boolean);
  for (const c of candidates) { try { return req(c); } catch {} }
  throw new Error("playwright-core를 찾지 못했습니다. PLAYWRIGHT_CORE 환경변수로 경로를 지정하세요.");
}
function findChromium() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const base = path.join(homedir(), "Library/Caches/ms-playwright");
  for (const d of readdirSync(base).filter(d => /^chromium-\d+$/.test(d)).sort().reverse()) {
    for (const arch of ["chrome-mac-arm64", "chrome-mac"]) {
      const p = path.join(base, d, arch, "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
      if (existsSync(p)) return p;
    }
  }
  return undefined;
}

const { chromium } = loadPlaywright();
const browser = await chromium.launch({ executablePath: findChromium() });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(html).href + "?capture");
await page.evaluate(() => window.ready);

const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-i", "-",
  "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16", "-preset", "slow", "-movflags", "+faststart", out],
  { stdio: ["pipe", "inherit", "inherit"] });

const total = Math.round(DURATION * FPS);
for (let f = 0; f < total; f++) {
  await page.evaluate(t => window.render(t), f / FPS);
  const png = await page.screenshot({ type: "png" });
  if (!ff.stdin.write(png)) await new Promise(r => ff.stdin.once("drain", r));
  if (f % FPS === 0) process.stdout.write(`\r${f / FPS}s / ${DURATION}s`);
}
ff.stdin.end();
await new Promise((res, rej) => ff.on("close", c => (c === 0 ? res() : rej(new Error("ffmpeg 종료 코드 " + c)))));
await browser.close();
console.log(`\n저장: ${out}`);
