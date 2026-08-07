/**
 * 生成字体子集。全量 Noto Serif SC 是 11.5 MB，而整部作品只用到约 213 个字——
 * 子集化后是几十 KB，可以直接内联进单文件，不依赖任何外部字体 CDN。
 *
 * 上一版正是因为硬编码了一个 404 的 gstatic 字体 URL，
 * drei <Text> 加载失败挂在 Suspense 里，导致整个场景一片黑。
 *
 * 用法：node scripts/build-font.mjs <源字体路径>
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const { SCENES, LETTER, MEMORIES, CODA } = await import(
  new URL('../src/content.js', import.meta.url).href
);

// 收集作品里出现的全部字符
let corpus = '';
for (const s of SCENES) {
  corpus += s.label;
  for (const l of s.lines) corpus += l.text;
}
corpus += LETTER.salutation + LETTER.sign + LETTER.paragraphs.join('');
for (const m of MEMORIES) corpus += m.text + m.detail;
corpus += CODA;

// UI 文案不在 content.js 里，单独补上
corpus += '在蓝色星海里，认真遇见你轻触进入水晶';
// 标点与罗马数字兜底，避免个别字形缺失导致渲染空白
corpus += '·，。：、—　ⅠⅡⅢⅣ';

const chars = [...new Set([...corpus])].filter((c) => c.trim()).sort().join('');

const src = process.argv[2];
if (!src) {
  console.error('用法: node scripts/build-font.mjs <源字体.otf>');
  process.exit(1);
}

const buf = await readFile(src);
// troika-three-text 用的 opentype 解析器不支持 woff2，必须输出 TTF。
// 子集后只有 200 多个字形，TTF 未压缩也很小，且 gzip 后与 woff2 差距有限。
const out = await subsetFont(buf, chars, { targetFormat: 'truetype' });

await mkdir(resolve(root, 'src/assets'), { recursive: true });
const dest = resolve(root, 'src/assets/serif-subset.ttf');
await writeFile(dest, out);

console.log(`字符数 ${chars.length}`);
console.log(`${(buf.length / 1024 / 1024).toFixed(1)} MB → ${(out.length / 1024).toFixed(1)} KB`);
console.log(`写入 ${dest}`);
