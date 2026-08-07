import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { perf } from '../perf';

/**
 * 星场。旧版的问题是 gl_PointSize 让近处星点被放大成模糊圆斑，
 * 且所有星星同色同亮——那是"屏幕上的白点"，不是宇宙。
 *
 * 这里的三个修正：
 * 1. 尺寸按距离衰减但设上限，近处星星不糊；
 * 2. 每颗星有色温（蓝白→暖白），真实星场从不是单色；
 * 3. 亮度分布用幂律——极少数很亮，大多数很暗，这是星空真正的样子。
 */
export function Starfield({ radiusInner = 40, radiusOuter = 150 }) {
  const ref = useRef();

  const { geometry, material } = useMemo(() => {
    const count = perf.starCount;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);

    const color = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;

      // 球壳分布，但半径按立方根取样，避免全部堆在内壳
      const r =
        radiusInner +
        (radiusOuter - radiusInner) * Math.cbrt(Math.random());
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);

      positions[i3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i3 + 2] = r * Math.cos(phi);

      // 色温：多数偏冷蓝，少数偏暖。hue 收在 200–235 之间保持整体蓝调
      const warm = Math.pow(Math.random(), 3.2);
      const hue = THREE.MathUtils.lerp(0.6, 0.09, warm);
      const sat = THREE.MathUtils.lerp(0.55, 0.22, warm);
      const lum = 0.62 + Math.random() * 0.3;
      color.setHSL(hue, sat, lum);
      colors[i3] = color.r;
      colors[i3 + 1] = color.g;
      colors[i3 + 2] = color.b;

      // 幂律亮度：Math.pow(x, 6) 让绝大多数星星很小，少数极亮
      sizes[i] = 0.35 + Math.pow(Math.random(), 6.0) * 3.4;
      phases[i] = Math.random() * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(devicePixelRatio, 2) },
        uFade: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;

        uniform float uTime;
        uniform float uPixelRatio;

        varying vec3 vColor;
        varying float vTwinkle;

        void main() {
          vColor = aColor;

          // 闪烁幅度随星星大小递减——亮星几乎不闪，暗星闪得明显。
          // 这是大气扰动的真实表现，全体同步闪烁是最廉价的做法。
          float amp = 0.42 / (1.0 + aSize * 1.4);
          vTwinkle = 1.0 - amp + amp * sin(uTime * 1.6 + aPhase);

          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;

          // 距离衰减但夹住上限：近处星星不会被拉成大圆斑
          float atten = 260.0 / max(-mv.z, 1.0);
          gl_PointSize = min(aSize * atten * uPixelRatio, 5.2 * uPixelRatio);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vTwinkle;
        uniform float uFade;

        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          if (d > 0.5) discard;

          // 双层能量分布：紧实的核 + 宽而弱的光晕，接近真实点光源的成像
          float core = exp(-d * d * 34.0);
          float halo = exp(-d * d * 5.0) * 0.32;
          float a = (core + halo) * vTwinkle * uFade;

          gl_FragColor = vec4(vColor, a);
        }
      `,
    });

    return { geometry: geo, material: mat };
  }, [radiusInner, radiusOuter]);

  useFrame((_, dt) => {
    material.uniforms.uTime.value += dt;
    // 极慢自转：给静止画面一点"宇宙在动"的暗示，快到能察觉就俗了
    if (ref.current) ref.current.rotation.y += dt * 0.0042;
  });

  return <points ref={ref} geometry={geometry} material={material} />;
}
