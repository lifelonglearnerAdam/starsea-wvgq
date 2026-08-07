import { useRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

/**
 * 未来星球。两层结构：
 *
 *  1. 星球本体 — PBR，带程序化生成的表面起伏，被单一"月光"方向光照亮，
 *     明暗交界线（terminator）清晰，这是天体照片的关键特征；
 *  2. 大气层 — 一个略大的球，用菲涅尔项让边缘发光、正面透明。
 *     这就是《阿凡达》《星际穿越》里星球边缘那圈弧光的成因，
 *     远比给球加一圈 bloom 真实。
 */
export function Planet({ radius = 3.4, lightRef }) {
  const planet = useRef();
  const atmosphere = useRef();

  const surfaceMaterial = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#12355c',
      roughness: 0.92,
      metalness: 0.0,
      // 自发光必须极低。天体的暗面应该是真的暗——
      // 一旦自发光把背光面填亮，明暗交界线就消失，星球会变成一张均匀的圆贴图。
      emissive: '#040d1a',
      emissiveIntensity: 0.12,
    });

    // 注入程序化表面细节。用 onBeforeCompile 而不是贴图——
    // 零外部资源，且能拿到真正的三维噪声（贴图在极点会撕裂）。
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      mat.userData.shader = shader;

      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
         varying vec3 vObjPos;`
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vObjPos = position;`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
         varying vec3 vObjPos;

         float hash(vec3 p){
           p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
           p *= 17.0;
           return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
         }

         float vnoise(vec3 x){
           vec3 i = floor(x);
           vec3 f = fract(x);
           f = f * f * (3.0 - 2.0 * f);
           return mix(mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
                          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
                          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
         }

         float fbm3(vec3 p){
           float v = 0.0, a = 0.5;
           for(int i = 0; i < 5; i++){ v += a * vnoise(p); p *= 2.07; a *= 0.5; }
           return v;
         }`
      );

      // 在 diffuse 阶段混入地貌：低频大陆 + 高频细节
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         {
           vec3 sp = normalize(vObjPos) * 2.6;
           float continents = fbm3(sp);
           float detail = fbm3(sp * 5.4) * 0.35;
           float h = continents + detail;

           vec3 deepOcean = vec3(0.031, 0.086, 0.169);
           vec3 shelf     = vec3(0.075, 0.204, 0.325);
           vec3 land      = vec3(0.157, 0.318, 0.404);

           vec3 surf = mix(deepOcean, shelf, smoothstep(0.42, 0.62, h));
           surf = mix(surf, land, smoothstep(0.63, 0.78, h));

           // 极地：接近两极的地方提高反照率
           float polar = smoothstep(0.74, 0.97, abs(normalize(vObjPos).y));
           surf = mix(surf, vec3(0.62, 0.72, 0.82), polar * 0.5);

           // 反照率保持在低位。之前乘 3.1 把表面推到接近全白，
           // 光照的明暗差被冲掉，星球看起来像一张均匀的贴图。
           // 天体的立体感来自明暗交界线，而不是表面本身有多亮。
           diffuseColor.rgb *= surf * 1.15;
         }`
      );
    };

    return mat;
  }, []);

  const atmosphereMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        side: THREE.BackSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uColor: { value: new THREE.Color('#5aa9ff') },
          uIntensity: { value: 1.0 },
          // 月光方向。大气只在受光侧发亮——背光侧的大气是暗的，
          // 一圈均匀亮边是发光描边，不是大气。
          uLightDir: { value: new THREE.Vector3(-6, 8, 7).normalize() },
        },
        vertexShader: /* glsl */ `
        varying vec3 vNormalW;
        varying vec3 vViewDir;
        void main(){
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vViewDir = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
        fragmentShader: /* glsl */ `
        varying vec3 vNormalW;
        varying vec3 vViewDir;
        uniform vec3 uColor;
        uniform float uIntensity;
        uniform vec3 uLightDir;

        void main(){
          vec3 N = normalize(vNormalW);
          // 菲涅尔：视线与法线夹角越大越亮 —— 边缘一圈弧光的来源。
          // 指数拉高到 6.5，弧光才够薄；低指数会糊成一整圈粗描边。
          float f = 1.0 - abs(dot(N, normalize(vViewDir)));
          float rim = pow(f, 6.5);

          // 受光侧才有大气散射。half-lambert 让明暗过渡柔和，
          // 而不是硬边——真实大气在晨昏线附近是渐变的。
          float lambert = dot(N, normalize(uLightDir)) * 0.5 + 0.5;
          float lit = smoothstep(0.18, 0.92, lambert);

          float a = rim * lit * uIntensity * 0.9;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
      }),
    []
  );

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    // 自转必须慢到"看得出在转，但看不见它转" —— 天体的尺度感来自这里
    if (planet.current) planet.current.rotation.y += dt * 0.026;

    const shader = surfaceMaterial.userData.shader;
    if (shader) shader.uniforms.uTime.value += dt;

    // 大气的受光方向必须跟随真实月光。写死一个方向会导致
    // 光源移动后，亮边出现在暗面——立刻穿帮。
    const moon = lightRef?.current;
    if (moon) {
      atmosphereMaterial.uniforms.uLightDir.value
        .copy(moon.position)
        .normalize();
    }
  });

  return (
    <group>
      <mesh ref={planet} material={surfaceMaterial} castShadow receiveShadow>
        <sphereGeometry args={[radius, 96, 96]} />
      </mesh>

      {/* 大气壳只比本体大 2.2%：薄才像大气，厚了就是一圈发光描边 */}
      <mesh ref={atmosphere} material={atmosphereMaterial} scale={1.022}>
        <sphereGeometry args={[radius, 64, 64]} />
      </mesh>
    </group>
  );
}

/**
 * 星尘。受"引力"影响的细小颗粒——鼠标位置产生一个吸引子，
 * 颗粒被拖向它再缓慢回位。这是你要的"用户行为影响世界"，
 * 而不是旧版那种粒子被硬推开的排斥力。
 */
export function Stardust({ count, pointerRef }) {
  const ref = useRef();

  const { geometry, material, base } = useMemo(() => {
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    const basePositions = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const r = 4 + Math.random() * 22;
      const theta = Math.random() * Math.PI * 2;
      const y = (Math.random() - 0.5) * 16;

      positions[i3] = basePositions[i3] = Math.cos(theta) * r;
      positions[i3 + 1] = basePositions[i3 + 1] = y;
      positions[i3 + 2] = basePositions[i3 + 2] = Math.sin(theta) * r;
      seeds[i] = Math.random();
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(devicePixelRatio, 2) },
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vAlpha;
        void main(){
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float tw = 0.55 + 0.45 * sin(uTime * 0.9 + aSeed * 43.0);
          vAlpha = tw * 0.5;
          gl_PointSize = min((0.9 + aSeed * 1.5) * (150.0 / max(-mv.z, 1.0)) * uPixelRatio, 3.4 * uPixelRatio);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main(){
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          if (d > 0.5) discard;
          float a = exp(-d * d * 16.0) * vAlpha;
          gl_FragColor = vec4(vec3(0.66, 0.82, 1.0), a);
        }
      `,
    });

    return { geometry: geo, material: mat, base: basePositions };
  }, [count]);

  const attractor = useRef(new THREE.Vector3());

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    material.uniforms.uTime.value += dt;

    const ptr = pointerRef.current;
    if (!ptr) return;

    // 把指针投到相机前方一段距离，作为世界空间的引力中心
    attractor.current
      .set(ptr.x, ptr.y, 0.5)
      .unproject(state.camera)
      .sub(state.camera.position)
      .normalize()
      .multiplyScalar(14)
      .add(state.camera.position);

    const pos = geometry.attributes.position.array;
    const a = attractor.current;

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const dx = a.x - pos[i3];
      const dy = a.y - pos[i3 + 1];
      const dz = a.z - pos[i3 + 2];
      const d2 = dx * dx + dy * dy + dz * dz;

      // 平方反比引力，但设下限避免距离趋零时力爆炸
      if (d2 < 90) {
        const inv = 1 / Math.max(d2, 2.2);
        const g = inv * 6.5 * dt;
        pos[i3] += dx * g;
        pos[i3 + 1] += dy * g;
        pos[i3 + 2] += dz * g;
      }

      // 回位力：始终缓慢拉回原位，否则颗粒会被永久吸走
      pos[i3] += (base[i3] - pos[i3]) * 0.42 * dt;
      pos[i3 + 1] += (base[i3 + 1] - pos[i3 + 1]) * 0.42 * dt;
      pos[i3 + 2] += (base[i3 + 2] - pos[i3 + 2]) * 0.42 * dt;
    }

    geometry.attributes.position.needsUpdate = true;
  });

  return <points ref={ref} geometry={geometry} material={material} />;
}
