import './styles.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

// ============ 全局状态 ============
const state = {
  loaded: false,
  currentAct: 1,
  mouse: new THREE.Vector2(0, 0),
  targetMouse: new THREE.Vector2(0, 0),
  rafId: null,
  reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
};

// ============ Scene Setup ============
const canvas = document.createElement('canvas');
document.getElementById('stage').appendChild(canvas);

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x0a1628, 0.018);

const camera = new THREE.PerspectiveCamera(
  75,
  window.innerWidth / window.innerHeight,
  0.1,
  1000
);
camera.position.set(0, 0, 12);

// ============ 粒子系统 ============
const particleCount = window.innerWidth < 768 ? 150 : 300;
const particles = new THREE.BufferGeometry();

const positions = new Float32Array(particleCount * 3);
const velocities = new Float32Array(particleCount * 3);
const scales = new Float32Array(particleCount);
const opacities = new Float32Array(particleCount);

for (let i = 0; i < particleCount; i++) {
  const i3 = i * 3;
  // 初始分布：球形随机
  const radius = 15 + Math.random() * 25;
  const theta = Math.random() * Math.PI * 2;
  const phi = Math.acos(2 * Math.random() - 1);

  positions[i3] = radius * Math.sin(phi) * Math.cos(theta);
  positions[i3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
  positions[i3 + 2] = radius * Math.cos(phi) - 10;

  velocities[i3] = (Math.random() - 0.5) * 0.015;
  velocities[i3 + 1] = (Math.random() - 0.5) * 0.015;
  velocities[i3 + 2] = (Math.random() - 0.5) * 0.012;

  scales[i] = 0.6 + Math.random() * 1.8;
  opacities[i] = Math.random();
}

particles.setAttribute('position', new THREE.BufferAttribute(positions, 3));
particles.setAttribute('velocity', new THREE.BufferAttribute(velocities, 3));
particles.setAttribute('scale', new THREE.BufferAttribute(scales, 1));
particles.setAttribute('aOpacity', new THREE.BufferAttribute(opacities, 1));

const particleMaterial = new THREE.ShaderMaterial({
  uniforms: {
    uTime: { value: 0 },
    uMouse: { value: new THREE.Vector2(0, 0) },
    uAct: { value: 1.0 },
    uColor: { value: new THREE.Color(0x5ca3fa) },
    uMouseRadius: { value: 2.5 },
  },
  vertexShader: `
    attribute float scale;
    attribute vec3 velocity;
    attribute float aOpacity;

    uniform float uTime;
    uniform vec2 uMouse;
    uniform float uAct;
    uniform float uMouseRadius;

    varying float vOpacity;

    // 每一幕是一个纯函数：给定原始位置，返回该幕的目标位置。
    // 分支必须写成函数而非 if/else 链——uAct 是补间中的连续值，
    // 阈值分支会让粒子在跨越 1.5 / 2.5 时瞬移，morph 感全失。
    vec3 morphTo(vec3 p, int act) {
      if (act <= 1) {
        // 第一幕 · 星海：保持原始球壳分布
        return p;
      } else if (act == 2) {
        // 第二幕 · 靠近：整体向中心收拢并前推
        return p * 0.7 + vec3(0.0, 0.0, 3.0);
      } else if (act == 3) {
        // 第三幕 · 关于你：塌缩成一条起伏的光环
        float angle = atan(p.y, p.x);
        float radius = length(p.xy) * 0.5 + 6.0;
        return vec3(
          cos(angle) * radius,
          sin(angle) * radius,
          sin(angle * 4.0) * 1.2
        );
      } else if (act == 4) {
        // 第四幕 · 信：压进水晶尺度的近景
        return p * 0.45 + vec3(0.0, 0.0, 5.0);
      }
      // 第五幕 · 未来：归一成星球外壳并后退
      float r = length(p);
      return normalize(p) * (r * 0.6 + 8.0) - vec3(0.0, 0.0, 2.0);
    }

    void main() {
      vec3 base = position;

      // 呼吸运动：正弦相位由自身坐标决定，避免整片粒子同步脉动
      float breathe = sin(uTime * 0.5 + base.x * 0.3 + base.y * 0.2) * 0.15;
      base += velocity * breathe * 8.0;

      // 相邻两幕之间连续插值，smoothstep 让首尾更贴合镜头缓动
      float a = clamp(uAct, 1.0, 5.0);
      int lo = int(floor(a));
      int hi = int(ceil(a));
      float t = smoothstep(0.0, 1.0, fract(a));
      vec3 pos = mix(morphTo(base, lo), morphTo(base, hi), t);

      // 鼠标排斥：在幕变换之后施加，光晕才会跟着当前构型走
      vec2 mouseWorld = uMouse * 10.0;
      float dist = distance(pos.xy, mouseWorld);
      if (dist < uMouseRadius && dist > 0.0001) {
        vec2 repel = normalize(pos.xy - mouseWorld);
        pos.xy += repel * (1.0 - dist / uMouseRadius) * 0.8;
      }

      vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
      gl_PointSize = scale * (300.0 / -mvPosition.z);
      gl_Position = projectionMatrix * mvPosition;

      // 透明度随时间呼吸
      vOpacity = aOpacity * (0.4 + sin(uTime * 0.8 + aOpacity * 6.28) * 0.35);
    }
  `,
  fragmentShader: `
    uniform vec3 uColor;
    varying float vOpacity;

    void main() {
      // 圆形粒子，边缘柔和
      vec2 center = gl_PointCoord - vec2(0.5);
      float dist = length(center);
      if (dist > 0.5) discard;

      float alpha = (1.0 - dist * 2.0) * vOpacity * 0.75;

      gl_FragColor = vec4(uColor, alpha);
    }
  `,
  transparent: true,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});

const particleSystem = new THREE.Points(particles, particleMaterial);
scene.add(particleSystem);

// ============ 环境光 ============
const ambientLight = new THREE.AmbientLight(0x4a7fb8, 0.3);
scene.add(ambientLight);

const pointLight = new THREE.PointLight(0x5ca3fa, 1.2, 50);
pointLight.position.set(0, 8, 10);
scene.add(pointLight);

// ============ 后处理 ============
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.52, // strength — 克制，不要过度
  0.75, // radius
  0.68  // threshold
);
composer.addPass(bloomPass);

const outputPass = new OutputPass();
composer.addPass(outputPass);

// 移动端禁用后处理，省电 + 避免性能问题
const isMobile = window.innerWidth < 768;
const useComposer = !isMobile && !state.reducedMotion;

// ============ 平滑滚动 ============
const lenis = new Lenis({
  duration: 1.4,
  easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
  smooth: true,
});

// Lenis 接管了滚动位置，ScrollTrigger 必须由它驱动，
// 否则分幕触发会滞后于实际画面（浏览器原生 scroll 事件已不再是真相来源）。
lenis.on('scroll', ScrollTrigger.update);
ScrollTrigger.defaults({ invalidateOnRefresh: true });

// ============ 载入流程 ============
const preloader = document.getElementById('preloader');
const enterBtn = document.getElementById('enterBtn');
const preloaderBar = document.querySelector('.preloader-bar span');

// 模拟资源加载
let progress = 0;
const loadInterval = setInterval(() => {
  progress += Math.random() * 15 + 8;
  if (progress >= 100) {
    progress = 100;
    clearInterval(loadInterval);
    enterBtn.classList.add('ready');
  }
  preloaderBar.style.width = `${progress}%`;
}, 180);

enterBtn.addEventListener('click', () => {
  preloader.classList.add('done');
  state.loaded = true;

  // GSAP ticker 已在全局启动，无需手动调 animate()

  // 触发所有 reveal 元素的显示
  setTimeout(() => {
    document.querySelectorAll('.reveal').forEach((el) => {
      observer.observe(el);
    });
  }, 400);
});

// ============ Scroll-triggered Animations ============
ScrollTrigger.create({
  trigger: '#act-1',
  start: 'top top',
  end: 'bottom top',
  onEnter: () => updateAct(1),
  onEnterBack: () => updateAct(1),
});

ScrollTrigger.create({
  trigger: '#act-2',
  start: 'top center',
  end: 'bottom top',
  onEnter: () => updateAct(2),
  onEnterBack: () => updateAct(2),
});

ScrollTrigger.create({
  trigger: '#act-3',
  start: 'top center',
  end: 'bottom top',
  onEnter: () => updateAct(3),
  onEnterBack: () => updateAct(3),
});

ScrollTrigger.create({
  trigger: '#act-4',
  start: 'top center',
  end: 'bottom top',
  onEnter: () => updateAct(4),
  onEnterBack: () => updateAct(4),
});

ScrollTrigger.create({
  trigger: '#act-5',
  start: 'top center',
  end: 'bottom top',
  onEnter: () => updateAct(5),
  onEnterBack: () => updateAct(5),
});

// 隐藏滚动提示
ScrollTrigger.create({
  trigger: '#act-2',
  start: 'top bottom',
  onEnter: () => {
    document.querySelector('.scroll-hint').classList.add('hide');
  },
  onLeaveBack: () => {
    document.querySelector('.scroll-hint').classList.remove('hide');
  },
});

function updateAct(act) {
  if (state.currentAct === act) return;
  state.currentAct = act;

  // 更新粒子 uniform
  gsap.to(particleMaterial.uniforms.uAct, {
    value: act,
    duration: 1.8,
    ease: 'power2.inOut',
  });

  // 更新章节指示器
  document.querySelectorAll('.chapter-dot').forEach((dot, i) => {
    dot.setAttribute('aria-current', i + 1 === act ? 'true' : 'false');
  });

  // 镜头运动
  const cameraTargets = {
    1: { x: 0, y: 0, z: 12, fov: 75 },
    2: { x: -1.5, y: 1, z: 10, fov: 68 },
    3: { x: 0, y: -0.5, z: 9, fov: 62 },
    4: { x: 0.8, y: 0, z: 7, fov: 58 },
    5: { x: 0, y: 0.5, z: 14, fov: 72 },
  };

  const target = cameraTargets[act];
  if (target && !state.reducedMotion) {
    gsap.to(camera.position, {
      x: target.x,
      y: target.y,
      z: target.z,
      duration: 2.2,
      ease: 'power2.inOut',
    });

    gsap.to(camera, {
      fov: target.fov,
      duration: 2.2,
      ease: 'power2.inOut',
      onUpdate: () => camera.updateProjectionMatrix(),
    });
  }

  // 粒子颜色微调
  const colors = {
    1: 0x5ca3fa,
    2: 0x4a8fd8,
    3: 0x68b2ff,
    4: 0x72b8ff,
    5: 0x5ca3fa,
  };

  gsap.to(particleMaterial.uniforms.uColor.value, {
    r: new THREE.Color(colors[act]).r,
    g: new THREE.Color(colors[act]).g,
    b: new THREE.Color(colors[act]).b,
    duration: 1.5,
  });
}

// ============ 鼠标跟踪 ============
window.addEventListener('mousemove', (e) => {
  state.targetMouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  state.targetMouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
});

// ============ Intersection Observer for reveals ============
const observer = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('in');
        observer.unobserve(entry.target);
      }
    });
  },
  { threshold: 0.18, rootMargin: '0px 0px -80px 0px' }
);

// ============ 光点交互 ============
document.querySelectorAll('.orb').forEach((orb) => {
  orb.addEventListener('click', () => {
    const isExpanded = orb.getAttribute('aria-expanded') === 'true';

    // 关闭其他光点
    document.querySelectorAll('.orb').forEach((other) => {
      if (other !== orb) {
        other.setAttribute('aria-expanded', 'false');
      }
    });

    orb.setAttribute('aria-expanded', isExpanded ? 'false' : 'true');
  });
});

// ============ 章节导航 ============
document.querySelectorAll('.chapter-dot').forEach((dot) => {
  dot.addEventListener('click', () => {
    const chapter = parseInt(dot.dataset.chapter);
    const target = document.querySelector(`[data-act="${chapter}"]`);
    if (target) {
      lenis.scrollTo(target, { duration: 1.8 });
    }
  });
});

// ============ 渲染循环 ============
// 单一 RAF 驱动 Lenis + GSAP + WebGL。分成多个循环会让三者在同一帧里
// 读到不一致的时间戳，滚动与镜头之间出现可见的抖动。
const clock = new THREE.Clock();

gsap.ticker.lagSmoothing(0);
gsap.ticker.add((time) => {
  lenis.raf(time * 1000);

  if (!state.loaded) return;

  const elapsedTime = clock.getElapsedTime();

  // 平滑鼠标位置
  state.mouse.x += (state.targetMouse.x - state.mouse.x) * 0.08;
  state.mouse.y += (state.targetMouse.y - state.mouse.y) * 0.08;

  // 更新 uniforms
  particleMaterial.uniforms.uTime.value = elapsedTime;
  particleMaterial.uniforms.uMouse.value.copy(state.mouse);

  // 粒子系统轻微旋转
  if (!state.reducedMotion) {
    particleSystem.rotation.y = elapsedTime * 0.015;
    particleSystem.rotation.x = Math.sin(elapsedTime * 0.02) * 0.05;
  }

  if (useComposer) {
    composer.render();
  } else {
    renderer.render(scene, camera);
  }
});

// ============ 响应式 ============
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

// ============ 清理 ============
window.addEventListener('beforeunload', () => {
  gsap.ticker.remove();
  renderer.dispose();
  composer.dispose();
  particles.dispose();
  particleMaterial.dispose();
  lenis.destroy();
});

// ============ 可访问性：键盘导航 ============
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.orb[aria-expanded="true"]').forEach((orb) => {
      orb.setAttribute('aria-expanded', 'false');
    });
  }
});

console.log('🌊 在蓝色星海里，认真遇见你 — 已加载');
