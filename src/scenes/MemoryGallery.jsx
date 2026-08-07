import { useRef, useMemo, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { MEMORIES } from '../content';
import { perf } from '../perf';

import { FONT } from '../font';

/**
 * 记忆回廊。悬浮的金属碎片，每片承载一件真实发生的小事。
 *
 * 这里用 PBR（metalness/roughness）而不是发光材质——
 * 碎片本身不发光，只反射月光与星云。有反射才有质感，
 * 自发光的板子看起来永远像贴纸。
 *
 * 文字默认不显示：靠近才浮现。一次铺开七段文字就变回网页了。
 */
function Shard({ index, total, memory, pointerRef }) {
  const mesh = useRef();
  const textGroup = useRef();
  const [near, setNear] = useState(false);
  const reveal = useRef(0);

  // 沿一条舒展的螺旋排布，不是环形阵列——环形太规整，像 UI 控件
  const { position, rotation, scale } = useMemo(() => {
    const t = index / Math.max(total - 1, 1);
    const angle = t * Math.PI * 1.55 - Math.PI * 0.5;
    const radius = 3.1 + Math.sin(t * Math.PI) * 1.5;

    return {
      position: [
        Math.cos(angle) * radius,
        (t - 0.5) * 3.6 + Math.sin(index * 2.7) * 0.35,
        Math.sin(angle) * radius * 0.62 - 1.2,
      ],
      rotation: [
        Math.sin(index * 1.3) * 0.3,
        -angle + Math.PI * 0.5,
        Math.cos(index * 0.9) * 0.16,
      ],
      scale: 0.82 + Math.sin(index * 1.7) * 0.16,
    };
  }, [index, total]);

  const drift = useMemo(
    () => ({
      speed: 0.16 + (index % 4) * 0.045,
      phase: index * 1.9,
      amp: 0.1 + (index % 3) * 0.035,
    }),
    [index]
  );

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    const t = state.clock.elapsedTime;

    if (mesh.current) {
      // 缓慢起伏 + 自转：碎片是悬浮在无重力空间里的，不该完全静止
      mesh.current.position.y =
        position[1] + Math.sin(t * drift.speed + drift.phase) * drift.amp;
      mesh.current.rotation.z =
        rotation[2] + Math.sin(t * drift.speed * 0.7 + drift.phase) * 0.09;

      // 判定"靠近"：把碎片投影到屏幕，与指针比距离。
      // 用屏幕空间而非世界空间，因为用户的感知就是屏幕上的远近。
      const ptr = pointerRef.current;
      if (ptr) {
        const sp = mesh.current.position.clone().project(state.camera);
        const d = Math.hypot(sp.x - ptr.x, sp.y - ptr.y);
        const isNear = d < 0.28 && sp.z < 1;
        if (isNear !== near) setNear(isNear);
      }
    }

    const goal = near ? 1 : 0;
    reveal.current += (goal - reveal.current) * (1 - Math.pow(0.008, dt));

    if (textGroup.current) {
      textGroup.current.visible = reveal.current > 0.01;
      textGroup.current.traverse((o) => {
        if (o.material && 'opacity' in o.material) {
          o.material.opacity = reveal.current * (o.userData.baseOpacity ?? 1);
        }
      });
    }

    // 靠近时碎片微微转向观者并变亮，是"回应"而不是"弹窗"
    if (mesh.current) {
      const targetScale = scale * (1 + reveal.current * 0.09);
      mesh.current.scale.setScalar(
        THREE.MathUtils.lerp(mesh.current.scale.x, targetScale, 0.1)
      );
      if (mesh.current.material) {
        mesh.current.material.emissiveIntensity = reveal.current * 0.55;
      }
    }
  });

  return (
    <group>
      <mesh ref={mesh} position={position} rotation={rotation} scale={scale}>
        {/* 薄板而非立方体：厚度接近 0 才像"碎片"，立方体像积木 */}
        <boxGeometry args={[1.42, 0.92, 0.026]} />
        <meshStandardMaterial
          // 碎片本体必须是暗的。之前用 #20364f 这种亮蓝，
          // 结果是七块发光的蓝色板子——正是要避免的 PPT 卡片感。
          // 金属的质感来自它反射了什么，而不是它自己是什么颜色。
          color="#080d14"
          metalness={1.0}
          roughness={0.28}
          emissive="#3d7ab8"
          emissiveIntensity={0}
          envMapIntensity={2.6}
        />
      </mesh>

      <group
        ref={textGroup}
        position={[position[0], position[1], position[2] + 0.1]}
        rotation={rotation}
        visible={false}
      >
        <Text
          font={FONT}
          fontSize={0.128}
          color="#f0f7ff"
          anchorX="center"
          anchorY="middle"
          position={[0, 0.1, 0]}
          maxWidth={1.25}
          material-transparent
          material-depthWrite={false}
          userData={{ baseOpacity: 1 }}
        >
          {memory.text}
        </Text>
        <Text
          font={FONT}
          fontSize={0.077}
          color="#89b4da"
          anchorX="center"
          anchorY="middle"
          position={[0, -0.11, 0]}
          maxWidth={1.25}
          material-transparent
          material-depthWrite={false}
          userData={{ baseOpacity: 0.85 }}
        >
          {memory.detail}
        </Text>
      </group>
    </group>
  );
}

export function MemoryGallery({ pointerRef }) {
  const items = MEMORIES.slice(0, perf.shardCount);
  return (
    <group>
      {items.map((m, i) => (
        <Shard
          key={i}
          index={i}
          total={items.length}
          memory={m}
          pointerRef={pointerRef}
        />
      ))}
    </group>
  );
}
