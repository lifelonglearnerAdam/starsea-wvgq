// 用本机 Chrome 驱动页面，验证 shader 编译、五幕切换、光点交互与移动端布局。
// 判定依据是控制台错误 + 真实 DOM/WebGL 状态，不是"截图看起来没问题"。
import { chromium } from 'playwright';

const URL = 'http://localhost:3000/';
const errors = [];
const results = [];

function check(name, pass, detail = '') {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-gl=angle', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(URL, { waitUntil: 'networkidle' });

// 1. WebGL 上下文是否真的建立
const glOk = await page.evaluate(() => {
  const c = document.querySelector('#stage canvas');
  if (!c) return { ok: false, why: 'no canvas' };
  const gl = c.getContext('webgl2') || c.getContext('webgl');
  return { ok: !!gl, why: gl ? 'ok' : 'no context', w: c.width, h: c.height };
});
check('WebGL 上下文建立', glOk.ok, `${glOk.w}x${glOk.h}`);

// 2. 进入按钮出现并可点击
await page.waitForSelector('.enter-btn.ready', { timeout: 15000 });
check('载入完成 · 进入按钮就绪', true);

await page.click('#enterBtn');
await page.waitForTimeout(1500);

const preloaderGone = await page.evaluate(
  () => document.getElementById('preloader').classList.contains('done')
);
check('序幕消隐', preloaderGone);

// 3. shader 是否编译成功 —— 编译失败 three.js 会往 console 抛错
const shaderErrors = errors.filter((e) =>
  /shader|glsl|program|compile/i.test(e)
);
check('GLSL shader 编译', shaderErrors.length === 0, shaderErrors[0] || '无报错');

// 4. 首幕文字是否 reveal
const heroVisible = await page.evaluate(() => {
  const el = document.querySelector('#act-1 .title-block');
  return el?.classList.contains('in') && getComputedStyle(el).opacity === '1';
});
check('第一幕文案 reveal', heroVisible);

// 5. 逐幕滚动，确认 uAct 与章节指示器同步推进
const actLog = [];
for (let act = 2; act <= 5; act++) {
  await page.evaluate((a) => {
    document.querySelector(`[data-act="${a}"]`).scrollIntoView({ behavior: 'smooth' });
  }, act);
  await page.waitForTimeout(2600);

  const current = await page.evaluate(() => {
    const dots = [...document.querySelectorAll('.chapter-dot')];
    return dots.findIndex((d) => d.getAttribute('aria-current') === 'true') + 1;
  });
  actLog.push(`act${act}->dot${current}`);
  check(`第${act}幕 · 章节指示器同步`, current === act, `当前=${current}`);
}

// 6. 第三幕光点点击展开
await page.evaluate(() =>
  document.querySelector('[data-act="3"]').scrollIntoView()
);
await page.waitForTimeout(1200);
await page.click('.orb:first-child');
await page.waitForTimeout(700);
const orbOpen = await page.evaluate(() => {
  const orb = document.querySelector('.orb:first-child');
  const body = orb.querySelector('.orb-body > div');
  return {
    expanded: orb.getAttribute('aria-expanded') === 'true',
    height: body.getBoundingClientRect().height,
  };
});
check('光点点击展开', orbOpen.expanded && orbOpen.height > 20, `内容高度 ${Math.round(orbOpen.height)}px`);

// 7. 信件文案完整渲染
const letterOk = await page.evaluate(() => {
  const t = document.querySelector('.letter')?.innerText || '';
  return {
    hasSalutation: t.includes('小乖'),
    hasKey: t.includes('你不是一个随时可以被替代的人'),
    len: t.length,
  };
});
check('第四幕 · 信件内容完整', letterOk.hasSalutation && letterOk.hasKey, `${letterOk.len} 字`);

// 8. 桌面端无横向溢出
const deskOverflow = await page.evaluate(
  () => document.documentElement.scrollWidth - window.innerWidth
);
check('桌面端无横向滚动', deskOverflow <= 1, `溢出 ${deskOverflow}px`);

// 9. 移动端三档宽度
for (const w of [320, 375, 414]) {
  await page.setViewportSize({ width: w, height: 780 });
  await page.waitForTimeout(600);
  const o = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  check(`移动端 ${w}px 无横向滚动`, o <= 1, `溢出 ${o}px`);
}

// 10. 移动端信件可读性
const mobileLetter = await page.evaluate(() => {
  const el = document.querySelector('.letter');
  const r = el.getBoundingClientRect();
  return { w: Math.round(r.width), fits: r.width <= window.innerWidth };
});
check('移动端信件不溢出', mobileLetter.fits, `宽 ${mobileLetter.w}px`);

await page.screenshot({ path: 'verify-mobile.png', fullPage: false });

await page.setViewportSize({ width: 1440, height: 900 });
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(1500);
await page.screenshot({ path: 'verify-desktop.png' });

console.log('\n--- 章节推进 ---');
console.log(actLog.join('  '));
console.log('\n--- 控制台错误 ---');
console.log(errors.length ? errors.join('\n') : '无');

const failed = results.filter((r) => !r.pass);
console.log(`\n结果: ${results.length - failed.length}/${results.length} 通过`);
if (failed.length) {
  console.log('失败项: ' + failed.map((f) => f.name).join(' | '));
}

await browser.close();
process.exit(failed.length ? 1 : 0);
