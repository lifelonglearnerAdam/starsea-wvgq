import { useRef, useMemo, useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { SCENES } from '../content';
import { reducedMotion } from '../perf';

const V = new THREE.Vector3();
const TARGET = new THREE.Vector3();

/**
 * 电影镜头系统。旧版每幕做一次 gsap.to，结果是"切换时动、平时死"。
 * 电影摄影机永远在缓慢移动，所以这里叠三层运动：
 *
 *  1. 轨道层：滚动进度沿 CatmullRom 曲线在四个机位之间连续推进；
 *  2. 呼吸层：一条低频 Lissajous 曲线，让镜头即使静止也有手持般的浮动；
 *  3. 视差层：鼠标只influence朝向，幅度压在 1.5° 内——超过就变成廉价的"跟鼠标转"。
 *
 * 三层相加后统一 lerp 到当前值，避免任何一层单独产生突变。
 */
export function CameraRig({ scrollRef, pointerRef, onFocusChange }) {
  const { camera } = useThree();

  const posCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3(
        SCENES.map((s) => new THREE.Vector3(...s.camera.position)),
        false,
        'catmullrom',
        0.4
      ),
    []
  );

  const targetCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3(
        SCENES.map((s) => new THREE.Vector3(...s.camera.target)),
        false,
        'catmullrom',
        0.4
      ),
    []
  );

  const current = useRef({
    pos: new THREE.Vector3(...SCENES[0].camera.position),
    target: new THREE.Vector3(...SCENES[0].camera.target),
    fov: SCENES[0].camera.fov,
    focus: SCENES[0].camera.focus,
  });

  const time = useRef(0);

  // 只读探针，供端到端验证读取真实相机位置。
  // R3F v9 不再把 store 挂在 canvas 元素上，外部无从取得相机状态；
  // 与其让验证脚本去猜内部结构，不如显式暴露一个不可写的取值函数。
  useEffect(() => {
    window.__cameraProbe = () => camera.position.toArray();
    return () => {
      delete window.__cameraProbe;
    };
  }, [camera]);

  useFrame((_, rawDt) => {
    // 夹住 dt：标签页切回时 dt 可能是好几秒，会把镜头瞬间抛到终点
    const dt = Math.min(rawDt, 1 / 30);
    time.current += dt;

    const p = THREE.MathUtils.clamp(scrollRef.current ?? 0, 0, 1);

    // --- 轨道层 ---
    posCurve.getPoint(p, V);
    targetCurve.getPoint(p, TARGET);

    // --- 呼吸层：两个不同周期的正弦，避免看出规律 ---
    if (!reducedMotion) {
      const t = time.current;
      V.x += Math.sin(t * 0.17) * 0.34 + Math.sin(t * 0.061) * 0.2;
      V.y += Math.cos(t * 0.13) * 0.26 + Math.sin(t * 0.047) * 0.16;
      V.z += Math.sin(t * 0.09) * 0.22;
    }

    // --- 视差层：只偏移注视点，不动机位。幅度刻意很小 ---
    const ptr = pointerRef.current ?? { x: 0, y: 0 };
    TARGET.x += ptr.x * 0.42;
    TARGET.y += -ptr.y * 0.3;

    // fov / focus 按滚动在相邻场景间线性插值
    const seg = p * (SCENES.length - 1);
    const i0 = Math.floor(seg);
    const i1 = Math.min(i0 + 1, SCENES.length - 1);
    const f = seg - i0;
    const fov = THREE.MathUtils.lerp(
      SCENES[i0].camera.fov,
      SCENES[i1].camera.fov,
      f
    );
    const focus = THREE.MathUtils.lerp(
      SCENES[i0].camera.focus,
      SCENES[i1].camera.focus,
      f
    );

    // 统一平滑。0.055 是刻意的慢——快了就失去 dolly 的重量感
    const k = 1 - Math.pow(0.001, dt);
    const ease = k * 0.9;

    current.current.pos.lerp(V, ease);
    current.current.target.lerp(TARGET, ease);
    current.current.fov = THREE.MathUtils.lerp(current.current.fov, fov, ease);
    current.current.focus = THREE.MathUtils.lerp(
      current.current.focus,
      focus,
      ease
    );

    camera.position.copy(current.current.pos);
    camera.lookAt(current.current.target);

    if (Math.abs(camera.fov - current.current.fov) > 0.01) {
      camera.fov = current.current.fov;
      camera.updateProjectionMatrix();
    }

    onFocusChange?.(current.current.focus);
  });

  return null;
}
