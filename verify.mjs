// 验证重构版。重点不是"有没有报错"，而是画面是否真的成立：
// shader 编译、四个展厅是否渲染出内容、水晶点击是否释放信件、镜头是否连续运动。
import { chromium } from 'playwright';

const URL = process.env.TARGET || 'http://localhost:3100/';
const errors = [];
const results = [];
const r = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-gl=angle', '--enable-unsafe-swiftshader', '--enable-webgl'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

// R3F 会持续拉取字体/环境贴图，networkidle 永远等不到，用 load + 固定等待
await page.goto(URL, { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(6000);

// React 是否挂载
const mounted = await page.evaluate(
  () => !!document.querySelector('#root canvas')
);
r('React + R3F 挂载', mounted);

// 进入
await page.click('.overture');
await page.waitForTimeout(2500);
const overtureGone = await page.evaluate(() =>
  document.querySelector('.overture')?.classList.contains('gone')
);
r('序幕淡出', overtureGone);

// shader 编译（three.js 编译失败会往 console 抛长错误）
const shaderErr = errors.filter((e) => /shader|glsl|program|compile/i.test(e));
r('GLSL 全部编译通过', shaderErr.length === 0, shaderErr[0]?.slice(0, 200) || '无报错');

// 画面是否真的有内容。
// 注意：不能用 gl.readPixels 或 drawImage(canvas) ——
// R3F 默认 preserveDrawingBuffer:false，帧结束后后缓冲即失效，两种方式都读到全黑，
// 会给出"场景没渲染"的假阴性。必须走 Playwright 截图，它抓的是合成后的真实画面。
async function frameStats() {
  // caret: 'initial' 跳过 Playwright 的字体等待——
  // 页面引用的中文字体子集是 ArrayBuffer 内联的，document.fonts 永远不会 ready，
  // 默认行为会一直等到 30s 超时。
  const buf = await page.screenshot({ type: 'png', caret: 'initial', animations: 'allow', timeout: 15000 });
  return await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const w = 240, h = 150;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    let lit = 0, sum = 0, maxL = 0;
    for (let i = 0; i < d.length; i += 4) {
      const l = (d[i] + d[i + 1] + d[i + 2]) / 3;
      sum += l;
      if (l > maxL) maxL = l;
      if (l > 12) lit++;
    }
    return { litRatio: lit / (w * h), avg: sum / (w * h), max: maxL };
  }, buf.toString('base64'));
}

async function scrollTo(p) {
  await page.evaluate((v) => {
    const max = document.documentElement.scrollHeight - innerHeight;
    scrollTo({ top: max * v, behavior: 'instant' });
  }, p);
  await page.waitForTimeout(2600);
}

// 逐个展厅取样
const rooms = [
  { name: 'Ⅰ 蓝色宇宙', p: 0.06 },
  { name: 'Ⅱ 记忆回廊', p: 0.36 },
  { name: 'Ⅲ 水晶信室', p: 0.64 },
  { name: 'Ⅳ 未来星球', p: 0.9 },
];

const shots = [];
for (const room of rooms) {
  await scrollTo(room.p);
  const s = await frameStats(room.name);
  shots.push({ room: room.name, ...s });
  r(
    `${room.name} 渲染出内容`,
    s.litRatio > 0.01 && s.max > 30,
    `亮部占比 ${(s.litRatio * 100).toFixed(1)}% · 峰值 ${s.max.toFixed(0)}`
  );
  await page.screenshot({ path: `shot-${room.p}.png` });
}

// 镜头是否持续运动（不是只在切换时动）。
// R3F v9 不再把 store 挂到 canvas 上，所以由 App 显式暴露一个只读探针。
await scrollTo(0.36);
const readCam = () =>
  page.evaluate(() => window.__cameraProbe?.() ?? null);

const camA = await readCam();
await page.waitForTimeout(1800);
const camB = await readCam();

if (camA && camB) {
  const moved = Math.hypot(camA[0] - camB[0], camA[1] - camB[1], camA[2] - camB[2]);
  r('镜头静止时仍在缓慢运动', moved > 0.02, `位移 ${moved.toFixed(3)}`);
} else {
  r('镜头静止时仍在缓慢运动', false, '探针未暴露');
}

// 水晶点击 → 信件释放
await scrollTo(0.64);
const before = await frameStats('crystal-before');
await page.mouse.click(720, 450);
await page.waitForTimeout(3200);
const after = await frameStats('crystal-after');
r(
  '点击水晶后画面改变（信件释放）',
  Math.abs(after.avg - before.avg) > 0.4 || after.litRatio > before.litRatio + 0.004,
  `亮度 ${before.avg.toFixed(1)} → ${after.avg.toFixed(1)}`
);
await page.screenshot({ path: 'shot-crystal-open.png' });

// 无横向溢出
for (const w of [320, 375, 414]) {
  await page.setViewportSize({ width: w, height: 780 });
  await page.waitForTimeout(900);
  const o = await page.evaluate(
    () => document.documentElement.scrollWidth - innerWidth
  );
  r(`移动端 ${w}px 无横向滚动`, o <= 1, `溢出 ${o}px`);
}

console.log('\n--- 各展厅亮度采样 ---');
shots.forEach((s) =>
  console.log(
    `${s.room}: 亮部 ${(s.litRatio * 100).toFixed(1)}%  均值 ${s.avg.toFixed(1)}  峰值 ${s.max.toFixed(0)}`
  )
);

console.log('\n--- 控制台错误 ---');
const real = errors.filter((e) => !/404|favicon/i.test(e));
console.log(real.length ? real.slice(0, 5).join('\n') : '无');

const failed = results.filter((x) => !x.pass);
console.log(`\n结果: ${results.length - failed.length}/${results.length} 通过`);
if (failed.length) console.log('失败: ' + failed.map((f) => f.name).join(' | '));

await browser.close();
process.exit(failed.length ? 1 : 0);
