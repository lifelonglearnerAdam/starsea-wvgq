import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { perf } from '../perf';

/**
 * 体积星云。用 raymarch 穿过一团 3D noise 累积密度——
 * 这是「星际穿越」那种有纵深的云气，而不是一张贴图或一个径向渐变。
 *
 * 关键取舍：步进次数由 perf.nebulaSteps 控制（手机 10 步，桌面 26 步）。
 * 步数低会让云出现分层带状伪影，所以低步数时加抖动偏移把带状打散成噪点。
 */
export function Nebula({ scale = 90, opacity = 1 }) {
  const ref = useRef();

  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: opacity },
        uSteps: { value: perf.nebulaSteps },
        // 深海蓝 → 冷青，是星云本体；暖色只在最亮核心处出现一点
        uColorA: { value: new THREE.Color('#0b2a5e') },
        uColorB: { value: new THREE.Color('#1d6fa8') },
        uColorC: { value: new THREE.Color('#7fb2d9') },
      },
      vertexShader: /* glsl */ `
        varying vec3 vLocalPos;
        varying vec3 vCamLocal;

        void main() {
          vLocalPos = position;
          // 相机在物体局部空间的位置，raymarch 起点要从这里出发
          vCamLocal = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;

        varying vec3 vLocalPos;
        varying vec3 vCamLocal;

        uniform float uTime;
        uniform float uOpacity;
        uniform int uSteps;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        uniform vec3 uColorC;

        // --- 经典 3D simplex 噪声（Ashima / Stefan Gustavson，公开域实现） ---
        vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
        vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
        vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
        vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}

        float snoise(vec3 v){
          const vec2 C = vec2(1.0/6.0, 1.0/3.0);
          const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
          vec3 i  = floor(v + dot(v, C.yyy));
          vec3 x0 = v - i + dot(i, C.xxx);
          vec3 g = step(x0.yzx, x0.xyz);
          vec3 l = 1.0 - g;
          vec3 i1 = min(g.xyz, l.zxy);
          vec3 i2 = max(g.xyz, l.zxy);
          vec3 x1 = x0 - i1 + C.xxx;
          vec3 x2 = x0 - i2 + C.yyy;
          vec3 x3 = x0 - D.yyy;
          i = mod289(i);
          vec4 p = permute(permute(permute(
                     i.z + vec4(0.0, i1.z, i2.z, 1.0))
                   + i.y + vec4(0.0, i1.y, i2.y, 1.0))
                   + i.x + vec4(0.0, i1.x, i2.x, 1.0));
          float n_ = 0.142857142857;
          vec3 ns = n_ * D.wyz - D.xzx;
          vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
          vec4 x_ = floor(j * ns.z);
          vec4 y_ = floor(j - 7.0 * x_);
          vec4 x = x_ * ns.x + ns.yyyy;
          vec4 y = y_ * ns.x + ns.yyyy;
          vec4 h = 1.0 - abs(x) - abs(y);
          vec4 b0 = vec4(x.xy, y.xy);
          vec4 b1 = vec4(x.zw, y.zw);
          vec4 s0 = floor(b0) * 2.0 + 1.0;
          vec4 s1 = floor(b1) * 2.0 + 1.0;
          vec4 sh = -step(h, vec4(0.0));
          vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
          vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
          vec3 p0 = vec3(a0.xy, h.x);
          vec3 p1 = vec3(a0.zw, h.y);
          vec3 p2 = vec3(a1.xy, h.z);
          vec3 p3 = vec3(a1.zw, h.w);
          vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
          p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
          vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
          m = m * m;
          return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
        }

        // 分形叠加：四个倍频足以构成有细节的云，再多在移动端不划算
        float fbm(vec3 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * snoise(p);
            p *= 2.03;
            a *= 0.5;
          }
          return v;
        }

        // 每像素的伪随机，用来抖动步进起点
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }

        void main() {
          vec3 ro = vCamLocal;
          vec3 rd = normalize(vLocalPos - vCamLocal);

          float t = 0.0;
          float density = 0.0;
          float glow = 0.0;

          int steps = uSteps;
          float stepLen = 2.0 / float(steps);

          // 抖动起点：低步数下这是消除分层带状伪影的关键
          t += hash(gl_FragCoord.xy) * stepLen;

          for (int i = 0; i < 32; i++) {
            if (i >= steps) break;

            vec3 p = ro + rd * (t * 1.9);
            vec3 q = p * 0.85;
            q.y *= 1.35;                      // 纵向压扁，云气呈带状而非球状
            q += vec3(0.0, 0.0, uTime * 0.012); // 极慢漂移

            float n = fbm(q);
            // 只保留中高密度部分，低密度直接归零 —— 让云有清晰的边界与空隙
            float d = smoothstep(0.15, 0.72, n);

            // 距离中心越远越稀薄，避免云糊满整个视野
            float radial = 1.0 - smoothstep(0.2, 1.05, length(p));
            d *= radial;

            density += d * stepLen;
            // 高密度核心额外贡献辉光，模拟云内部的恒星形成区
            glow += pow(max(n, 0.0), 4.0) * stepLen * radial;

            t += stepLen;
          }

          density = clamp(density * 1.25, 0.0, 1.0);
          glow = clamp(glow * 1.6, 0.0, 1.0);

          vec3 col = mix(uColorA, uColorB, density);
          col = mix(col, uColorC, glow * 0.75);

          float alpha = density * 0.42 * uOpacity;
          if (alpha < 0.004) discard;

          gl_FragColor = vec4(col * (0.55 + glow * 0.9), alpha);
        }
      `,
    });
  }, [opacity]);

  useFrame((_, dt) => {
    material.uniforms.uTime.value += dt;
    if (ref.current) ref.current.rotation.y += dt * 0.0025;
  });

  return (
    <mesh ref={ref} material={material} scale={scale} renderOrder={-10}>
      <icosahedronGeometry args={[1, 3]} />
    </mesh>
  );
}
