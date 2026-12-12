import { useRef, useState, useEffect, useMemo, Suspense } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Text, Environment, AdaptiveDpr, Preload } from '@react-three/drei';
import {
  EffectComposer,
  Bloom,
  DepthOfField,
  Vignette,
  Noise,
  SMAA,
} from '@react-three/postprocessing';
import { BlendFunction, KernelSize } from 'postprocessing';
import * as THREE from 'three';

import { perf, tier, isMobile, reducedMotion } from './perf';
import { SCENES, SCROLL_PAGES, CODA } from './content';
import { Starfield } from './scenes/Starfield';
import { Nebula } from './scenes/Nebula';
import { CameraRig } from './scenes/CameraRig';
import { Crystal, LetterText } from './scenes/Crystal';
import { MemoryGallery } from './scenes/MemoryGallery';
import { Planet, Stardust } from './scenes/Planet';

import { FONT } from './font';


/**
 * 空间中的一行字。不是 HTML 叠加层——它有真实的三维位置，
 * 会被透视压缩、被景深虚化、被前面的物体遮挡。
 */
function SpatialLine({ line, scrollRef }) {
  const ref = useRef();
  const opacity = useRef(0);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    const p = scrollRef.current ?? 0;

    // 每行有自己的出现区间：进入时淡入，离开时淡出
    const span = 0.075;
    const d = Math.abs(p - line.at);
    const goal = d < span ? 1 : 0;

    opacity.current += (goal - opacity.current) * (1 - Math.pow(0.02, dt));

    if (ref.current) {
      ref.current.visible = opacity.current > 0.008;
      if (ref.current.material) {
        ref.current.material.opacity = opacity.current;
      }
      // 淡入时轻微上浮，但幅度极小——大幅位移会变成"动画",而不是"呈现"
      ref.current.position.y = line.position[1] + (1 - opacity.current) * 0.12;
    }
  });

  return (
    <Text
      ref={ref}
      font={FONT}
      fontSize={line.size}
      color="#e8f3ff"
      anchorX="center"
      anchorY="middle"
      position={line.position}
      maxWidth={9}
      letterSpacing={0.08}
      material-transparent
      material-depthWrite={false}
      material-toneMapped={false}
      visible={false}
    >
      {line.text}
    </Text>
  );
}

/** 尾句：全片最后一行，单独处理，出现在最末端 */
function Coda({ scrollRef }) {
  const ref = useRef();
  const opacity = useRef(0);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    const p = scrollRef.current ?? 0;
    const goal = p > 0.965 ? 1 : 0;
    opacity.current += (goal - opacity.current) * (1 - Math.pow(0.04, dt));

    if (ref.current) {
      ref.current.visible = opacity.current > 0.008;
      if (ref.current.material) ref.current.material.opacity = opacity.current;
    }
  });

  return (
    <Text
      ref={ref}
      font={FONT}
      fontSize={0.46}
      color="#ffffff"
      anchorX="center"
      anchorY="middle"
      position={[0, 0.2, 13]}
      letterSpacing={0.16}
      material-transparent
      material-depthWrite={false}
      material-toneMapped={false}
      visible={false}
    >
      {CODA}
    </Text>
  );
}

/**
 * 光照。整个作品只有三个光源，且都有物理来源——
 * 这是"不要整个页面发光"的落实方式。
 */
function Lighting({ scrollRef, moonRef }) {
  const moon = moonRef;
  const nebulaGlow = useRef();

  useFrame(() => {
    const p = scrollRef.current ?? 0;
    // 月光角度随行程缓慢改变，让同一批物体在不同幕呈现不同的明暗结构
    if (moon.current) {
      const a = p * Math.PI * 0.85;
      moon.current.position.set(
        Math.cos(a) * 14 - 6,
        7 + Math.sin(a) * 4,
        Math.sin(a) * 10 + 6
      );
    }
    // 星云的环境辉光在中段（记忆回廊）最强，那里需要反射来体现金属质感
    if (nebulaGlow.current) {
      nebulaGlow.current.intensity = 0.5 + Math.sin(p * Math.PI) * 0.85;
    }
  });

  return (
    <>
      {/* 环境光极低：宇宙里没有"到处都有的光"，只有直射与反射 */}
      <ambientLight intensity={0.055} color="#2c5f96" />

      {/* 月光：唯一的主光源，冷白，投射清晰的明暗交界 */}
      <directionalLight
        ref={moon}
        position={[-6, 8, 7]}
        intensity={2.5}
        color="#cfe4ff"
        castShadow={perf.shadows}
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0006}
      />

      {/* 星云辉光：来自体积雾内部的区域光，为金属碎片提供反射 */}
      <pointLight
        ref={nebulaGlow}
        position={[8, -3, -14]}
        intensity={0.9}
        color="#2f7fc4"
        distance={60}
        decay={1.6}
      />
    </>
  );
}

/** 四个展厅的可见性控制：离开的场景卸掉渲染，省掉整片开销 */
function SceneGate({ scrollRef, range, children }) {
  const group = useRef();

  useFrame(() => {
    const p = scrollRef.current ?? 0;
    const visible = p >= range[0] && p <= range[1];
    if (group.current && group.current.visible !== visible) {
      group.current.visible = visible;
    }
  });

  return <group ref={group}>{children}</group>;
}

/**
 * 文字层的隔离边界。drei <Text> 依赖字体异步加载——
 * 上一版字体 404 时它挂在 Suspense 里，把整个 <World> 一起拖成黑屏。
 *
 * 这里给每一处文字单独包一层：字体万一出问题，丢的是那行字，
 * 星海、水晶、星球照常渲染。fallback 为 null 意味着"暂时不显示"，
 * 而不是"整个场景停摆"。
 */
function TextLayer({ children }) {
  return <Suspense fallback={null}>{children}</Suspense>;
}

function World({ scrollRef, pointerRef, onCrystalOpen, letterOpen }) {
  const [focusDistance, setFocusDistance] = useState(30);
  // 月光的实际位置每帧在变，星球的大气散射必须读到它，
  // 否则亮边会出现在背光侧
  const moonRef = useRef();

  return (
    <>
      <CameraRig
        scrollRef={scrollRef}
        pointerRef={pointerRef}
        onFocusChange={setFocusDistance}
      />

      <Lighting scrollRef={scrollRef} moonRef={moonRef} />

      {/* 环境贴图给 PBR 材质提供反射来源，没有它金属会是死黑的 */}
      <Environment preset="night" background={false} />

      {/* 常驻：星海与星云构成整个空间的底 */}
      <Starfield />
      <Nebula />
      <Stardust count={perf.dustCount} pointerRef={pointerRef} />

      {/* Ⅰ 蓝色宇宙 */}
      <SceneGate scrollRef={scrollRef} range={[0, 0.26]}>
        <TextLayer>
          {SCENES[0].lines.map((l, i) => (
            <SpatialLine key={i} line={l} scrollRef={scrollRef} />
          ))}
        </TextLayer>
      </SceneGate>

      {/* Ⅱ 记忆回廊 */}
      <SceneGate scrollRef={scrollRef} range={[0.2, 0.56]}>
        <MemoryGallery pointerRef={pointerRef} />
        <TextLayer>
          {SCENES[1].lines.map((l, i) => (
            <SpatialLine key={i} line={l} scrollRef={scrollRef} />
          ))}
        </TextLayer>
      </SceneGate>

      {/* Ⅲ 水晶信室 */}
      <SceneGate scrollRef={scrollRef} range={[0.5, 0.82]}>
        <Crystal onOpen={onCrystalOpen} />
        <TextLayer>
          <LetterText visible={letterOpen} />
        </TextLayer>
      </SceneGate>

      {/* Ⅳ 未来星球 */}
      <SceneGate scrollRef={scrollRef} range={[0.76, 1]}>
        <Planet lightRef={moonRef} />
        <TextLayer>
          {SCENES[3].lines.map((l, i) => (
            <SpatialLine key={i} line={l} scrollRef={scrollRef} />
          ))}
          <Coda scrollRef={scrollRef} />
        </TextLayer>
      </SceneGate>

      <Effects focusDistance={focusDistance} />
      <AdaptiveDpr pixelated={false} />
      <Preload all />
    </>
  );
}

/**
 * 后处理。Bloom 的 luminanceThreshold 定得很高（0.82）——
 * 只有真正的光源（星星核心、水晶内光、星球边缘）会溢出辉光，
 * 文字和物体表面不会。这是"不要整个页面发光"的技术落点。
 */
function Effects({ focusDistance }) {
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom
        intensity={tier === 'high' ? 0.85 : 0.62}
        luminanceThreshold={0.82}
        luminanceSmoothing={0.22}
        mipmapBlur
        levels={perf.bloomMips}
        kernelSize={KernelSize.LARGE}
      />

      {perf.enableDof ? (
        <DepthOfField
          // focusDistance 是相机 near–far 之间的归一化值，不是世界单位。
          // 之前传 focus/100 让焦平面几乎贴在相机上，整个星海落在焦外——
          // 画面被糊成一片模糊圆斑，正是要避免的廉价感。
          focusDistance={THREE.MathUtils.clamp(focusDistance / 400, 0.01, 0.99)}
          focalLength={0.06}
          // bokehScale 决定焦外光斑直径。星点本身就是小亮点，
          // 大光斑会把它们放大成泡泡；压到 1.6 只保留轻微的层次分离。
          bokehScale={1.6}
          height={480}
        />
      ) : (
        <></>
      )}

      {/* 极轻的胶片颗粒：数字画面太干净会显得廉价，这是电影感的来源之一 */}
      <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.16} />

      <Vignette eskil={false} offset={0.24} darkness={0.82} />

      {tier === 'high' ? <SMAA /> : <></>}
    </EffectComposer>
  );
}

export default function App() {
  const scrollRef = useRef(0);
  const pointerRef = useRef({ x: 0, y: 0 });
  const [entered, setEntered] = useState(false);
  const [letterOpen, setLetterOpen] = useState(false);
  const [sceneLabel, setSceneLabel] = useState(SCENES[0].label);
  const [hint, setHint] = useState('');

  // 滚动 → 归一化进度。用原生滚动而不是 Lenis：
  // 这里滚动只是取一个 0–1 的值，真正的平滑由相机的 lerp 完成，
  // 再叠一层滚动平滑会让镜头产生"追不上"的滞后感。
  useEffect(() => {
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - innerHeight;
      scrollRef.current = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 0;

      const p = scrollRef.current;
      const idx = Math.min(
        SCENES.length - 1,
        Math.round(p * (SCENES.length - 1))
      );
      setSceneLabel(SCENES[idx].label);

      // 提示语只在需要的时刻出现，出现后不再重复
      if (p > 0.54 && p < 0.78) setHint(letterOpen ? '' : '轻触水晶');
      else setHint('');
    };

    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('resize', onScroll);
    onScroll();
    return () => {
      removeEventListener('scroll', onScroll);
      removeEventListener('resize', onScroll);
    };
  }, [letterOpen]);

  useEffect(() => {
    const onMove = (e) => {
      pointerRef.current.x = (e.clientX / innerWidth) * 2 - 1;
      pointerRef.current.y = -(e.clientY / innerHeight) * 2 + 1;
    };
    const onTouch = (e) => {
      const t = e.touches[0];
      if (!t) return;
      pointerRef.current.x = (t.clientX / innerWidth) * 2 - 1;
      pointerRef.current.y = -(t.clientY / innerHeight) * 2 + 1;
    };
    addEventListener('pointermove', onMove, { passive: true });
    addEventListener('touchmove', onTouch, { passive: true });
    return () => {
      removeEventListener('pointermove', onMove);
      removeEventListener('touchmove', onTouch);
    };
  }, []);

  return (
    <>
      <div className="stage">
        <Canvas
          dpr={perf.dpr}
          gl={{
            antialias: false,
            powerPreference: 'high-performance',
            alpha: false,
            stencil: false,
            depth: true,
          }}
          camera={{
            position: SCENES[0].camera.position,
            fov: SCENES[0].camera.fov,
            near: 0.1,
            far: 400,
          }}
          onCreated={({ gl, scene }) => {
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.06;
            scene.background = new THREE.Color('#03060d');
            scene.fog = new THREE.FogExp2('#050b18', 0.0062);
          }}
        >
          <Suspense fallback={null}>
            <World
              scrollRef={scrollRef}
              pointerRef={pointerRef}
              letterOpen={letterOpen}
              onCrystalOpen={() => setLetterOpen(true)}
            />
          </Suspense>        </Canvas>
      </div>

      {/* 滚动行程。页面本身不显示任何内容——它只是镜头的轨道 */}
      <div className="track" style={{ height: `${SCROLL_PAGES * 100}svh` }} />

      {/* Invisible UI：三个极小的元素，没有按钮、没有卡片、没有边框 */}
      <div className={`hud ${entered ? 'in' : ''}`}>
        <span className="hud-scene">{sceneLabel}</span>
      </div>

      <div className={`hint ${hint ? 'in' : ''}`}>{hint}</div>

      <Overture onEnter={() => setEntered(true)} />
    </>
  );
}

/**
 * 序幕。旧版是一条 CSS 进度条 + 一个描边按钮，那是最典型的"AI 生成网页"。
 * 这里只留一行字和一次淡出——用户点任意处进入。
 */
function Overture({ onEnter }) {
  const [gone, setGone] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // 给 WebGL 与字体一点时间，避免进入瞬间还是空场景
    const t = setTimeout(() => setReady(true), 1400);
    return () => clearTimeout(t);
  }, []);

  const enter = () => {
    if (!ready || gone) return;
    setGone(true);
    onEnter();
  };

  return (
    <div
      className={`overture ${gone ? 'gone' : ''} ${ready ? 'ready' : ''}`}
      onClick={enter}
      role="button" tabIndex={ready && !gone ? 0 : -1}
      aria-hidden={gone} aria-disabled={!ready}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); enter(); }
      }}
    >
      <div className="overture-inner">
        <p className="overture-title">在蓝色星海里，认真遇见你</p>
        <p className="overture-enter">{ready ? '轻触进入' : ''}</p>
      </div>
    </div>
  );
}
