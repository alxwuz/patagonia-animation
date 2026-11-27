#!/usr/bin/env node
/*
 * Frame-exact MP4 render of the spot.
 *
 *   node tools/render-mp4.js [out.mp4] [fps] [WxH]
 *   node tools/render-mp4.js backpacks-spot.mp4 30 1920x1080
 *
 * Opens index.html?capture in headless Chromium (Playwright), calls
 * window.ad.renderAt(t) for every frame and pipes JPEG frames into ffmpeg.
 * Because each frame is a pure function of time, the result is smooth
 * regardless of how fast the machine renders. Requires `playwright` and
 * `ffmpeg` on PATH.
 */
const path = require('path');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');
const { chromium } = require('playwright');

const [, , out = 'backpacks-spot.mp4', fpsArg = '30', size = '1920x1080'] = process.argv;
const fps = Number(fpsArg);
const [vw, vh] = size.split('x').map(Number);
const page = pathToFileURL(path.join(__dirname, '..', 'index.html')).href + '?capture';

(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined;
  const browser = await chromium.launch({ proxy });
  const tab = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
  tab.on('pageerror', (e) => console.error('page error:', e.message));
  await tab.goto(page);
  await tab.waitForFunction(() => window.ad && window.ad.ready);
  const duration = await tab.evaluate(() => window.ad.duration);

  const ff = spawn('ffmpeg', [
    '-loglevel', 'error', '-y',
    '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'medium',
    '-movflags', '+faststart', out,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });

  const frames = Math.round(duration * fps);
  for (let i = 0; i < frames; i++) {
    await tab.evaluate((t) => window.ad.renderAt(t), i / fps);
    const jpg = await tab.screenshot({ type: 'jpeg', quality: 92 });
    if (!ff.stdin.write(jpg)) await new Promise((r) => ff.stdin.once('drain', r));
    if (i % fps === 0) process.stdout.write(`\r${Math.round((i / frames) * 100)}%`);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  await browser.close();
  console.log(`\rwrote ${out} (${frames} frames @ ${fps} fps, ${vw}x${vh})`);
})();
