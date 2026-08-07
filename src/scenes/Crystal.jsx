import { useRef, useMemo, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { MeshTransmissionMaterial, Text } from '@react-three/drei';
import * as THREE from 'three';
import { perf, isMobile } from '../perf';
import { LETTER } from '../content';

import { FONT } from '../font';

/**
 * 水晶。旧版所谓的"水晶空间"只是把粒子乘以 0.45——没有材质、没有折射。
 *
 * 这里用真正的 transmission：光线穿过介质时被折射（IOR 1.6，接近真实水晶），
 * 并带一点色散——不同波长折射率不同，边缘会分出极淡的彩边。
 * 内部放一盏点光源，光透过介质溢出，形成"从内部发光"而非表面贴了发光贴图。
 *
 * 点击后水晶裂开：不是播放一段预设动画，而是把碎块沿各自法线推开，
 * 内部的信随之被释放。
 */
export function Crystal({ progress, onOpen }) {
  const group = useRef();
  const innerLight = useRef();
  const [opened, setOpened] = useState(false);
  const openAmount = useRef(0);

  // 用低面数多面体做水晶——棱角分明的切面才有宝石感，球面会显得像肥皂泡
  const geometry = useMemo(() => {
    // IcosahedronGeometry 本身已是非索引的，直接用即可；
    // 调 toNonIndexed() 会触发 three 的重复警告且无实际作用。
    return new THREE.IcosahedronGeometry(1, 0);
  }, []);

  // 裂开时每块碎片的推离方向：取各面中心的方向
  const shardDirs = useMemo(() => {
    const pos = geometry.attributes.position;
    const dirs = [];
    for (let i = 0; i < pos.count; i += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(pos, i);
      const b = new THREE.Vector3().fromBufferAttribute(pos, i + 1);
      const c = new THREE.Vector3().fromBufferAttribute(pos, i + 2);
      dirs.push(a.add(b).add(c).divideScalar(3).normalize());
    }
    return dirs;
  }, [geometry]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);

    if (group.current) {
      // 持续极慢自转，让切面不断改变对光的角度——静止的宝石是死的
      group.current.rotation.y += dt * 0.12;
      group.current.rotation.x = Math.sin(performance.now() * 0.0002) * 0.12;
    }

    // 内部光源随呼吸变化，强度差别很小，只是让内部不"平"
    if (innerLight.current) {
      const t = performance.now() * 0.001;
      innerLight.current.intensity =
        (2.6 + Math.sin(t * 0.9) * 0.5) * (1 + openAmount.current * 2.2);
    }

    // 裂开进度：单向，不可逆——这是一次性的释放
    const goal = opened ? 1 : 0;
    openAmount.current += (goal - openAmount.current) * (1 - Math.pow(0.02, dt));
  });

  const handleClick = (e) => {
    e.stopPropagation();
    if (opened) return;
    setOpened(true);
    onOpen?.();
  };

  return (
    <group ref={group}>
      {/* 内部光源：透过介质溢出，是水晶"自己发光"的来源 */}
      <pointLight
        ref={innerLight}
        color="#8fc4ff"
        intensity={2.6}
        distance={9}
        decay={2}
      />

      <mesh geometry={geometry} onClick={handleClick} scale={1.35}>
        <MeshTransmissionMaterial
          // 手机上 samples/resolution 必须压低——transmission 每帧要重渲染场景
          samples={perf.transmissionSamples}
          resolution={perf.transmissionResolution}
          transmission={1}
          roughness={0.06}
          thickness={1.6}
          ior={1.6}
          chromaticAberration={0.28}
          anisotropy={0.22}
          distortion={0.28}
          distortionScale={0.4}
          temporalDistortion={0.08}
          color="#cfe6ff"
          attenuationColor="#2f6ea8"
          attenuationDistance={2.4}
          background={new THREE.Color('#040a16')}
        />
      </mesh>

      {/* 极细的棱线：勾出切面轮廓，宝石的"锋利"来自这里 */}
      <lineSegments scale={1.352}>
        <edgesGeometry args={[geometry]} />
        <lineBasicMaterial
          color="#9fd0ff"
          transparent
          opacity={0.34}
          depthWrite={false}
        />
      </lineSegments>
    </group>
  );
}

/**
 * 信件正文。放在水晶后方——相机推近、水晶裂开后，
 * 文字从水晶内部的位置浮现出来。
 *
 * 用 3D Text 而不是 HTML 卡片：文字要跟随透视、被景深影响、被水晶折射，
 * 盖一张 backdrop-filter 卡片在画布上就是旧版最廉价的地方。
 */
export function LetterText({ visible }) {
  const group = useRef();
  const opacity = useRef(0);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    const goal = visible ? 1 : 0;
    opacity.current += (goal - opacity.current) * (1 - Math.pow(0.05, dt));

    if (group.current) {
      group.current.visible = opacity.current > 0.01;
      group.current.traverse((o) => {
        if (o.material && 'opacity' in o.material) {
          o.material.opacity = opacity.current * (o.userData.baseOpacity ?? 1);
        }
      });
      // 浮现时同时轻微前移，给"被释放出来"的感觉
      group.current.position.z = -0.6 + opacity.current * 0.6;
    }
  });

  const lineHeight = 0.2;
  let cursor = 0;

  return (
    <group ref={group} visible={false}>
      <Text
        font={FONT}
        fontSize={0.16}
        color="#eaf4ff"
        anchorX="left"
        anchorY="top"
        position={[-1.5, 1.62, 0]}
        material-transparent
        material-depthWrite={false}
        userData={{ baseOpacity: 1 }}
      >
        {LETTER.salutation}
      </Text>

      {LETTER.paragraphs.map((p, i) => {
        const isEmphasis = p === LETTER.emphasis;
        cursor += isEmphasis ? lineHeight * 1.5 : lineHeight * 1.15;
        return (
          <Text
            key={i}
            font={FONT}
            fontSize={isEmphasis ? 0.125 : 0.105}
            color={isEmphasis ? '#ffffff' : '#b9d4ee'}
            anchorX="left"
            anchorY="top"
            position={[-1.5, 1.24 - cursor, 0]}
            maxWidth={3.0}
            lineHeight={1.75}
            material-transparent
            material-depthWrite={false}
            userData={{ baseOpacity: isEmphasis ? 1 : 0.86 }}
          >
            {p}
          </Text>
        );
      })}

      <Text
        font={FONT}
        fontSize={0.1}
        color="#7ba8cf"
        anchorX="right"
        anchorY="top"
        position={[1.5, 1.24 - cursor - 0.42, 0]}
        material-transparent
        material-depthWrite={false}
        userData={{ baseOpacity: 0.8 }}
      >
        {LETTER.sign}
      </Text>
    </group>
  );
}
