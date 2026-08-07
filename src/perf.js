/**
 * 性能档位。她大概率用手机打开，所以基准按中端手机定，桌面端再往上加。
 * 判定放在模块加载时做一次——运行期切换档位会导致 shader 重编译和可见的卡顿。
 */

const ua = navigator.userAgent;
const coarse = matchMedia('(pointer: coarse)').matches;
const narrow = Math.min(innerWidth, innerHeight) < 820;
const lowCores = (navigator.hardwareConcurrency || 4) <= 4;

export const isMobile = coarse && narrow;
export const isIOS = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Mac') && coarse);

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * 三档配置。tier 只影响"画多少"和"算多细"，不影响构图与叙事——
 * 手机上看到的必须是同一部片子，只是分辨率低一些。
 */
function resolveTier() {
  if (isMobile) return lowCores ? 'low' : 'mid';
  return 'high';
}

export const tier = resolveTier();

const PRESETS = {
  low: {
    starCount: 2600,
    dustCount: 700,
    shardCount: 7,
    nebulaSteps: 10,
    dpr: [1, 1.5],
    // transmission 在移动 GPU 上每帧要额外渲染一遍场景，分辨率必须压到最低档
    transmissionResolution: 128,
    transmissionSamples: 2,
    enableDof: false,
    enableGodRays: false,
    bloomMips: 4,
    shadows: false,
  },
  mid: {
    starCount: 4200,
    dustCount: 1100,
    shardCount: 9,
    nebulaSteps: 14,
    dpr: [1, 2],
    transmissionResolution: 256,
    transmissionSamples: 4,
    enableDof: false,
    enableGodRays: true,
    bloomMips: 5,
    shadows: false,
  },
  high: {
    starCount: 9000,
    dustCount: 2400,
    shardCount: 11,
    nebulaSteps: 26,
    dpr: [1, 2],
    transmissionResolution: 512,
    transmissionSamples: 8,
    enableDof: true,
    enableGodRays: true,
    bloomMips: 6,
    shadows: true,
  },
};

export const perf = PRESETS[tier];
