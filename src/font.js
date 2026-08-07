/**
 * 字体。子集化的 Noto Serif SC（仅含本作品用到的 215 个字，约 70 KB），
 * 由 scripts/build-font.mjs 生成并随构建内联——不依赖任何字体 CDN。
 *
 * 必须是 TTF：troika-three-text 内部的解析器不支持 woff2。
 * 这里集中导出而不是各处硬编码字符串：上一版把一个 404 的 gstatic URL
 * 抄在三个文件里，drei <Text> 加载失败挂死 Suspense，整个场景渲染为黑屏。
 */
import serifSubset from './assets/serif-subset.ttf';

export const FONT = serifSubset;
