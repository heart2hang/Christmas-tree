import { useState, useMemo, useRef, useEffect, Suspense, useCallback } from 'react';
import { Canvas, useFrame, useThree, extend } from '@react-three/fiber';
import {
  OrbitControls,
  Environment,
  PerspectiveCamera,
  shaderMaterial,
  Float,
  Stars,
  Sparkles
} from '@react-three/drei';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import { MathUtils } from 'three';
import * as random from 'maath/random';
import { GestureRecognizer, FilesetResolver, DrawingUtils } from "@mediapipe/tasks-vision";

// --- 视觉配置（梦幻粉色光芒粒子体系） ---
const CONFIG = {
  colors: {
    bg: '#07010B',
    foliageDeep: '#D81B60',
    foliageMid: '#FF5CA8',
    foliageLight: '#FFB3D9',
    foliageTip: '#FFF0F7',
    pinkOrbs: ['#FF2E93', '#FF69B4', '#FF99CC', '#FFD1E8', '#F472B6', '#F9A8D4', '#FFFFFF'],
    lights: ['#FF1E8E', '#FF69B4', '#FFB6D9', '#FFE4F2', '#F0ABFC'],
    ribbon: '#FFD6EC',
    starCore: '#FFF5FA',
    starGlow: '#FF4DA6',
    warmPinkLight: '#FF77B7',
    softLilacLight: '#F0ABFC',
    warpPalette: ['#FFFFFF', '#FFE4F2', '#FF85C1', '#FF3D9A', '#E879F9', '#C4B5FD']
  },
  counts: {
    foliage: 18000,         // 粉色发光树身粒子
    particleOrnaments: 2600,// 替代照片的星光粒子光团
    ribbon: 1800,           // 环绕树身的粉色星尘光带
    lights: 420,            // 闪烁粉色星灯
    warpStreaks: 2200,      // 穿越星河高速星轨
    warpNebula: 1100        // 穿越星河粉色星云尘埃
  },
  tree: { height: 22, radius: 9.2 },
  warpDuration: 3.6
};

// --- Shader Material 1: Foliage (梦幻粉色渐变发光树叶粒子) ---
const FoliageMaterial = shaderMaterial(
  { uTime: 0, uProgress: 0 },
  `uniform float uTime;
  uniform float uProgress;
  attribute vec3 aTargetPos;
  attribute vec3 aColor;
  attribute float aRandom;
  varying vec3 vColor;
  varying float vMix;
  varying float vSparkle;

  float cubicInOut(float t) {
    return t < 0.5 ? 4.0 * t * t * t : 0.5 * pow(2.0 * t - 2.0, 3.0) + 1.0;
  }

  void main() {
    vColor = aColor;
    vec3 noise = vec3(
      sin(uTime * 1.4 + position.x * 0.4 + aRandom * 6.28),
      cos(uTime * 1.1 + position.y * 0.4 + aRandom * 6.28),
      sin(uTime * 1.4 + position.z * 0.4 + aRandom * 6.28)
    ) * 0.16;

    float t = cubicInOut(uProgress);
    vec3 finalPos = mix(position, aTargetPos + noise, t);
    vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);

    float twinkle = 0.72 + 0.48 * sin(uTime * (2.2 + aRandom * 3.5) + aRandom * 31.4);
    vSparkle = twinkle;
    gl_PointSize = clamp((58.0 * (0.75 + aRandom * 0.95) * (0.85 + 0.25 * twinkle)) / max(-mvPosition.z, 1.0), 1.5, 22.0);
    gl_Position = projectionMatrix * mvPosition;
    vMix = t;
  }`,
  `varying vec3 vColor;
  varying float vMix;
  varying float vSparkle;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float r = length(uv);
    if (r > 0.5) discard;

    // 柔和发光光晕 + 明亮星核
    float core = exp(-r * r * 26.0);
    float halo = pow(max(0.0, 1.0 - r * 2.0), 2.2);
    float alpha = (core * 0.95 + halo * 0.55) * (0.55 + 0.45 * vMix);

    vec3 glowColor = mix(vColor * 0.75, vColor * 1.45, vMix) * vSparkle;
    glowColor += vec3(1.0, 0.88, 0.96) * core * 0.85;

    gl_FragColor = vec4(glowColor, alpha);
  }`
);

// --- Shader Material 2: Glowing Particle Ornaments (替代原照片的粉色发光星光粒子团) ---
const PinkStarOrbMaterial = shaderMaterial(
  { uTime: 0, uProgress: 0 },
  `uniform float uTime;
  uniform float uProgress;
  attribute vec3 aTargetPos;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  varying vec3 vColor;
  varying float vTwinkle;
  varying float vMix;

  float cubicInOut(float t) {
    return t < 0.5 ? 4.0 * t * t * t : 0.5 * pow(2.0 * t - 2.0, 3.0) + 1.0;
  }

  void main() {
    vColor = aColor;
    float t = cubicInOut(uProgress);
    vMix = t;

    // 在树身周围缓慢旋转漂浮
    float swirl = (1.0 - t) * 1.8 + sin(uTime * 0.7 + aPhase) * 0.08;
    float c = cos(swirl);
    float s = sin(swirl);
    vec3 targetSwirled = vec3(
      aTargetPos.x * c - aTargetPos.z * s,
      aTargetPos.y + sin(uTime * 1.5 + aPhase) * 0.22,
      aTargetPos.x * s + aTargetPos.z * c
    );

    vec3 finalPos = mix(position, targetSwirled, t);
    vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);

    float twinkle = 0.65 + 0.55 * sin(uTime * 3.0 + aPhase * 5.0);
    vTwinkle = twinkle;

    gl_PointSize = clamp((aSize * (0.85 + 0.35 * twinkle)) / max(-mvPosition.z, 1.0), 2.5, 42.0);
    gl_Position = projectionMatrix * mvPosition;
  }`,
  `varying vec3 vColor;
  varying float vTwinkle;
  varying float vMix;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float r = length(uv);
    if (r > 0.5) discard;

    // 十字星芒 + 梦幻粉色散景光环
    float core = exp(-r * r * 32.0);
    float halo = pow(max(0.0, 1.0 - r * 2.0), 2.5);
    float crossX = exp(-abs(uv.y) * 28.0) * exp(-abs(uv.x) * 6.5);
    float crossY = exp(-abs(uv.x) * 28.0) * exp(-abs(uv.y) * 6.5);
    float starFlare = (crossX + crossY) * 0.65;

    float intensity = core * 1.3 + halo * 0.65 + starFlare * 0.85;
    vec3 col = vColor * (1.05 + 0.45 * vMix) * vTwinkle + vec3(1.0, 0.92, 0.98) * (core + starFlare * 0.5);
    float alpha = clamp(intensity * (0.75 + 0.25 * vTwinkle), 0.0, 1.0);

    gl_FragColor = vec4(col, alpha);
  }`
);

// --- Shader Material 3: Galaxy Nebula Dust (星河穿越粉色星云雾团) ---
const NebulaDustMaterial = shaderMaterial(
  { uTime: 0, uOpacity: 1.0 },
  `uniform float uTime;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  varying vec3 vColor;
  varying float vPulse;

  void main() {
    vColor = aColor;
    vec3 pos = position;
    pos.x += sin(uTime * 0.9 + aPhase) * 0.8;
    pos.y += cos(uTime * 0.8 + aPhase) * 0.8;
    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    vPulse = 0.7 + 0.3 * sin(uTime * 2.4 + aPhase * 3.0);
    gl_PointSize = clamp((aSize * vPulse) / max(-mvPosition.z, 1.0), 2.0, 90.0);
    gl_Position = projectionMatrix * mvPosition;
  }`,
  `uniform float uOpacity;
  varying vec3 vColor;
  varying float vPulse;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float r = length(uv);
    if (r > 0.5) discard;

    float softGlow = pow(max(0.0, 1.0 - r * 2.0), 2.6);
    float center = exp(-r * r * 18.0) * 0.65;
    float alpha = (softGlow * 0.45 + center * 0.55) * uOpacity;
    vec3 col = vColor * (1.2 + 0.3 * vPulse) + vec3(1.0, 0.88, 0.96) * center;

    gl_FragColor = vec4(col, alpha);
  }`
);

extend({ FoliageMaterial, PinkStarOrbMaterial, NebulaDustMaterial });

// --- Helper: Layered Pine Tree Shape (更立体的层叠圣诞树轮廓) ---
const getTreePosition = () => {
  const h = CONFIG.tree.height;
  const rBase = CONFIG.tree.radius;
  const normalizedY = Math.pow(Math.random(), 0.92);
  const y = normalizedY * h - h / 2;
  // 轻微层次波纹，营造松枝层叠美感
  const tierWave = 1 + 0.14 * Math.sin(normalizedY * Math.PI * 10);
  const currentRadius = rBase * (1 - normalizedY) * tierWave;
  const theta = Math.random() * Math.PI * 2;
  const radialBias = Math.pow(Math.random(), 0.55); // 外缘更饱满
  const r = radialBias * currentRadius;
  return { x: r * Math.cos(theta), y, z: r * Math.sin(theta), normalizedY, radialBias };
};

// --- Component: Pink Luminous Foliage ---
const Foliage = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const materialRef = useRef<THREE.ShaderMaterial & { uTime: number; uProgress: number }>(null);

  const { positions, targetPositions, colors, randoms } = useMemo(() => {
    const count = CONFIG.counts.foliage;
    const positions = new Float32Array(count * 3);
    const targetPositions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const randoms = new Float32Array(count);

    const spherePoints = random.inSphere(new Float32Array(count * 3), { radius: 30 }) as Float32Array;
    const cDeep = new THREE.Color(CONFIG.colors.foliageDeep);
    const cMid = new THREE.Color(CONFIG.colors.foliageMid);
    const cLight = new THREE.Color(CONFIG.colors.foliageLight);
    const cTip = new THREE.Color(CONFIG.colors.foliageTip);
    const tmpColor = new THREE.Color();

    for (let i = 0; i < count; i++) {
      positions[i * 3] = spherePoints[i * 3];
      positions[i * 3 + 1] = spherePoints[i * 3 + 1];
      positions[i * 3 + 2] = spherePoints[i * 3 + 2];

      const { x, y, z, normalizedY, radialBias } = getTreePosition();
      targetPositions[i * 3] = x;
      targetPositions[i * 3 + 1] = y;
      targetPositions[i * 3 + 2] = z;

      // 从内部深玫粉 -> 中层樱花粉 -> 外缘/树梢柔白粉渐变
      const mixFactor = Math.min(1, normalizedY * 0.55 + radialBias * 0.55);
      if (mixFactor < 0.45) {
        tmpColor.copy(cDeep).lerp(cMid, mixFactor / 0.45);
      } else if (mixFactor < 0.82) {
        tmpColor.copy(cMid).lerp(cLight, (mixFactor - 0.45) / 0.37);
      } else {
        tmpColor.copy(cLight).lerp(cTip, (mixFactor - 0.82) / 0.18);
      }

      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
      randoms[i] = Math.random();
    }

    return { positions, targetPositions, colors, randoms };
  }, []);

  useFrame((rootState, delta) => {
    if (materialRef.current) {
      materialRef.current.uTime = rootState.clock.elapsedTime;
      const targetProgress = state === 'FORMED' ? 1 : 0;
      materialRef.current.uProgress = MathUtils.damp(materialRef.current.uProgress, targetProgress, 1.6, delta);
    }
  });

  return (
    <points>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-aTargetPos" args={[targetPositions, 3]} />
        <bufferAttribute attach="attributes-aColor" args={[colors, 3]} />
        <bufferAttribute attach="attributes-aRandom" args={[randoms, 1]} />
      </bufferGeometry>
      {/* @ts-expect-error custom shader material registered via extend */}
      <foliageMaterial ref={materialRef} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
};

// --- Component: Glowing Particle Ornaments (全部原照片改为梦幻粉色发光粒子光团) ---
const GlowingParticleOrnaments = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const materialRef = useRef<THREE.ShaderMaterial & { uTime: number; uProgress: number }>(null);

  const { positions, targetPositions, colors, sizes, phases } = useMemo(() => {
    const count = CONFIG.counts.particleOrnaments;
    const positions = new Float32Array(count * 3);
    const targetPositions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);

    const palette = CONFIG.colors.pinkOrbs.map((hex) => new THREE.Color(hex));
    const h = CONFIG.tree.height;
    const rBase = CONFIG.tree.radius;

    // 生成 260 个原本照片位置的发光星团中心，每个光团由多颗闪烁粒子构成
    const clusterCount = 260;
    const clusterCenters = Array.from({ length: clusterCount }, () => {
      const normalizedY = Math.random() * 0.96;
      const y = normalizedY * h - h / 2;
      const currentRadius = rBase * (1 - normalizedY) + 0.55;
      const theta = Math.random() * Math.PI * 2;
      return {
        x: currentRadius * Math.cos(theta),
        y,
        z: currentRadius * Math.sin(theta),
        color: palette[Math.floor(Math.random() * palette.length)]
      };
    });

    for (let i = 0; i < count; i++) {
      // CHAOS 状态：广阔粉色星云
      const chaosR = 14 + Math.random() * 34;
      const chaosTheta = Math.random() * Math.PI * 2;
      const chaosPhi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = chaosR * Math.sin(chaosPhi) * Math.cos(chaosTheta);
      positions[i * 3 + 1] = chaosR * Math.cos(chaosPhi) * 0.75;
      positions[i * 3 + 2] = chaosR * Math.sin(chaosPhi) * Math.sin(chaosTheta);

      const cluster = clusterCenters[i % clusterCount];
      const isCoreOrb = i < clusterCount;
      const spread = isCoreOrb ? 0.08 : 0.75;

      targetPositions[i * 3] = cluster.x + (Math.random() - 0.5) * spread;
      targetPositions[i * 3 + 1] = cluster.y + (Math.random() - 0.5) * spread;
      targetPositions[i * 3 + 2] = cluster.z + (Math.random() - 0.5) * spread;

      const chosenColor = isCoreOrb ? cluster.color : palette[Math.floor(Math.random() * palette.length)];
      colors[i * 3] = chosenColor.r;
      colors[i * 3 + 1] = chosenColor.g;
      colors[i * 3 + 2] = chosenColor.b;

      // 核心星粒大而璀璨，外围星尘细腻闪烁
      sizes[i] = isCoreOrb ? 260 + Math.random() * 180 : 75 + Math.random() * 110;
      phases[i] = Math.random() * Math.PI * 2;
    }

    return { positions, targetPositions, colors, sizes, phases };
  }, []);

  useFrame((rootState, delta) => {
    if (materialRef.current) {
      materialRef.current.uTime = rootState.clock.elapsedTime;
      const targetProgress = state === 'FORMED' ? 1 : 0;
      materialRef.current.uProgress = MathUtils.damp(materialRef.current.uProgress, targetProgress, 1.35, delta);
    }
  });

  return (
    <points>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-aTargetPos" args={[targetPositions, 3]} />
        <bufferAttribute attach="attributes-aColor" args={[colors, 3]} />
        <bufferAttribute attach="attributes-aSize" args={[sizes, 1]} />
        <bufferAttribute attach="attributes-aPhase" args={[phases, 1]} />
      </bufferGeometry>
      {/* @ts-expect-error custom shader material registered via extend */}
      <pinkStarOrbMaterial ref={materialRef} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
};

// --- Component: Pink Stardust Spiral Ribbon (环绕圣诞树的粉色发光星尘丝带) ---
const PinkStardustRibbon = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const materialRef = useRef<THREE.ShaderMaterial & { uTime: number; uProgress: number }>(null);
  const groupRef = useRef<THREE.Group>(null);

  const { positions, targetPositions, colors, sizes, phases } = useMemo(() => {
    const count = CONFIG.counts.ribbon;
    const positions = new Float32Array(count * 3);
    const targetPositions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);

    const h = CONFIG.tree.height;
    const rBase = CONFIG.tree.radius;
    const c1 = new THREE.Color('#FF69B4');
    const c2 = new THREE.Color('#FFF0F8');
    const tmp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const t = i / count;
      const strand = i % 2; // 双螺旋粉色光带
      const turns = 5.5;
      const angle = t * Math.PI * 2 * turns + strand * Math.PI;
      const radius = rBase * (1 - t * 0.94) + 0.85;
      const y = t * h - h / 2;

      const jitter = 0.28;
      targetPositions[i * 3] = radius * Math.cos(angle) + (Math.random() - 0.5) * jitter;
      targetPositions[i * 3 + 1] = y + (Math.random() - 0.5) * jitter;
      targetPositions[i * 3 + 2] = radius * Math.sin(angle) + (Math.random() - 0.5) * jitter;

      // CHAOS 位置
      const cr = 22 + Math.random() * 24;
      const ca = angle * 1.4;
      positions[i * 3] = cr * Math.cos(ca);
      positions[i * 3 + 1] = (Math.random() - 0.5) * 38;
      positions[i * 3 + 2] = cr * Math.sin(ca);

      tmp.copy(c1).lerp(c2, 0.35 + 0.65 * Math.sin(t * Math.PI));
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;

      sizes[i] = 90 + Math.random() * 120;
      phases[i] = t * 18.0 + Math.random() * 2.0;
    }

    return { positions, targetPositions, colors, sizes, phases };
  }, []);

  useFrame((rootState, delta) => {
    if (materialRef.current) {
      materialRef.current.uTime = rootState.clock.elapsedTime;
      const targetProgress = state === 'FORMED' ? 1 : 0;
      materialRef.current.uProgress = MathUtils.damp(materialRef.current.uProgress, targetProgress, 1.45, delta);
    }
    if (groupRef.current && state === 'FORMED') {
      groupRef.current.rotation.y += delta * 0.14;
    }
  });

  return (
    <group ref={groupRef}>
      <points>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
          <bufferAttribute attach="attributes-aTargetPos" args={[targetPositions, 3]} />
          <bufferAttribute attach="attributes-aColor" args={[colors, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[sizes, 1]} />
          <bufferAttribute attach="attributes-aPhase" args={[phases, 1]} />
        </bufferGeometry>
        {/* @ts-expect-error custom shader material registered via extend */}
        <pinkStarOrbMaterial ref={materialRef} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
    </group>
  );
};

// --- Component: Fairy Lights (粉色系闪烁星灯) ---
const FairyLights = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const count = CONFIG.counts.lights;
  const groupRef = useRef<THREE.Group>(null);
  const geometry = useMemo(() => new THREE.SphereGeometry(0.85, 8, 8), []);

  const data = useMemo(() => {
    return new Array(count).fill(0).map(() => {
      const chaosPos = new THREE.Vector3(
        (Math.random() - 0.5) * 64,
        (Math.random() - 0.5) * 64,
        (Math.random() - 0.5) * 64
      );
      const h = CONFIG.tree.height;
      const y = Math.random() * h - h / 2;
      const rBase = CONFIG.tree.radius;
      const currentRadius = rBase * (1 - (y + h / 2) / h) + 0.35;
      const theta = Math.random() * Math.PI * 2;
      const targetPos = new THREE.Vector3(currentRadius * Math.cos(theta), y, currentRadius * Math.sin(theta));
      const color = CONFIG.colors.lights[Math.floor(Math.random() * CONFIG.colors.lights.length)];
      const speed = 2.2 + Math.random() * 3.2;
      return { chaosPos, targetPos, color, speed, currentPos: chaosPos.clone(), timeOffset: Math.random() * 100 };
    });
  }, [count]);

  useFrame((stateObj, delta) => {
    if (!groupRef.current) return;
    const isFormed = state === 'FORMED';
    const time = stateObj.clock.elapsedTime;
    groupRef.current.children.forEach((child, i) => {
      const objData = data[i];
      const target = isFormed ? objData.targetPos : objData.chaosPos;
      objData.currentPos.lerp(target, delta * 2.0);
      const mesh = child as THREE.Mesh;
      mesh.position.copy(objData.currentPos);
      const intensity = (Math.sin(time * objData.speed + objData.timeOffset) + 1) / 2;
      if (mesh.material) {
        (mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = isFormed ? 2.6 + intensity * 4.2 : 0.6;
      }
    });
  });

  return (
    <group ref={groupRef}>
      {data.map((obj, i) => (
        <mesh key={i} scale={[0.14, 0.14, 0.14]} geometry={geometry}>
          <meshStandardMaterial color={obj.color} emissive={obj.color} emissiveIntensity={1} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
};

// --- Component: Top Star (璀璨粉钻光芒五角星) ---
const TopStar = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const groupRef = useRef<THREE.Group>(null);
  const haloRef = useRef<THREE.Mesh>(null);

  const starShape = useMemo(() => {
    const shape = new THREE.Shape();
    const outerRadius = 1.45;
    const innerRadius = 0.68;
    const points = 5;
    for (let i = 0; i < points * 2; i++) {
      const radius = i % 2 === 0 ? outerRadius : innerRadius;
      const angle = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
      if (i === 0) shape.moveTo(radius * Math.cos(angle), radius * Math.sin(angle));
      else shape.lineTo(radius * Math.cos(angle), radius * Math.sin(angle));
    }
    shape.closePath();
    return shape;
  }, []);

  const starGeometry = useMemo(() => {
    const geom = new THREE.ExtrudeGeometry(starShape, {
      depth: 0.36,
      bevelEnabled: true,
      bevelThickness: 0.12,
      bevelSize: 0.1,
      bevelSegments: 3
    });
    geom.center();
    return geom;
  }, [starShape]);

  const starMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: CONFIG.colors.starCore,
        emissive: CONFIG.colors.starGlow,
        emissiveIntensity: 2.6,
        roughness: 0.1,
        metalness: 0.85,
        toneMapped: false
      }),
    []
  );

  useFrame((rootState, delta) => {
    if (groupRef.current) {
      groupRef.current.rotation.y += delta * 0.65;
      const targetScale = state === 'FORMED' ? 1 : 0;
      groupRef.current.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), delta * 3);
    }
    if (haloRef.current) {
      const pulse = 1 + 0.14 * Math.sin(rootState.clock.elapsedTime * 3.0);
      haloRef.current.scale.setScalar(pulse);
    }
  });

  return (
    <group ref={groupRef} position={[0, CONFIG.tree.height / 2 + 1.85, 0]}>
      <Float speed={2.2} rotationIntensity={0.25} floatIntensity={0.25}>
        <mesh geometry={starGeometry} material={starMaterial} />
        <mesh ref={haloRef}>
          <sphereGeometry args={[2.1, 20, 20]} />
          <meshBasicMaterial
            color="#FF69B4"
            transparent
            opacity={0.18}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      </Float>
    </group>
  );
};

// --- Component: Galaxy Warp Entrance (穿越星河穿梭动画：高速星轨 + 粉色银河星云 + 镜头跃迁) ---
const GalaxyWarpEntrance = ({
  warpKey,
  onArrive,
  onComplete
}: {
  warpKey: number;
  onArrive: () => void;
  onComplete: () => void;
}) => {
  const { camera } = useThree();
  const streakMeshRef = useRef<THREE.InstancedMesh>(null);
  const nebulaMatRef = useRef<THREE.ShaderMaterial & { uTime: number; uOpacity: number }>(null);
  const progressRef = useRef(0);
  const arrivedRef = useRef(false);
  const completedRef = useRef(false);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  // 重置入场穿梭动画（支持点击按钮重播）
  useEffect(() => {
    progressRef.current = 0;
    arrivedRef.current = false;
    completedRef.current = false;
    camera.position.set(0, 15, 245);
    camera.lookAt(0, 2, 0);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = 78;
      camera.updateProjectionMatrix();
    }
  }, [warpKey, camera]);

  // 高速星轨粒子数据（围绕穿梭路径呈银河隧道与星河光带分布）
  const streakData = useMemo(() => {
    const count = CONFIG.counts.warpStreaks;
    const palette = CONFIG.colors.warpPalette.map((hex) => new THREE.Color(hex));
    return Array.from({ length: count }, (_, i) => {
      const inMilkyBand = i % 3 !== 0; // 2/3 集中在斜向银河带，更有穿越星河纵深感
      const angle = inMilkyBand
        ? (Math.random() > 0.5 ? 0.45 : Math.PI + 0.45) + (Math.random() - 0.5) * 1.15
        : Math.random() * Math.PI * 2;
      const radius = 9 + Math.pow(Math.random(), 0.7) * 58;
      const x = radius * Math.cos(angle);
      const y = radius * Math.sin(angle) * 0.78 + 4;
      const z = -70 + Math.random() * 340;
      const speed = 95 + Math.random() * 140;
      const thickness = 0.055 + Math.random() * 0.095;
      const baseLength = 0.8 + Math.random() * 1.8;
      const color = palette[Math.floor(Math.random() * palette.length)];
      return { x, y, z, speed, thickness, baseLength, color };
    });
  }, []);

  // 初始化星轨颜色
  useEffect(() => {
    if (!streakMeshRef.current) return;
    streakData.forEach((s, i) => {
      streakMeshRef.current!.setColorAt(i, s.color);
    });
    if (streakMeshRef.current.instanceColor) {
      streakMeshRef.current.instanceColor.needsUpdate = true;
    }
  }, [streakData]);

  // 银河粉色星云雾团数据
  const nebulaAttrs = useMemo(() => {
    const count = CONFIG.counts.warpNebula;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const palette = ['#FF4DA6', '#FF85C1', '#F0ABFC', '#C084FC', '#FFD1E8'].map((h) => new THREE.Color(h));

    for (let i = 0; i < count; i++) {
      const side = Math.random() > 0.5 ? 0.45 : Math.PI + 0.45;
      const angle = side + (Math.random() - 0.5) * 1.5;
      const radius = 14 + Math.random() * 44;
      positions[i * 3] = radius * Math.cos(angle);
      positions[i * 3 + 1] = radius * Math.sin(angle) * 0.7 + 4;
      positions[i * 3 + 2] = -30 + Math.random() * 285;

      const c = palette[Math.floor(Math.random() * palette.length)];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
      sizes[i] = 360 + Math.random() * 520;
      phases[i] = Math.random() * Math.PI * 2;
    }
    return { positions, colors, sizes, phases };
  }, []);

  useFrame((rootState, delta) => {
    const clampedDelta = Math.min(delta, 0.05);
    if (progressRef.current < 1) {
      progressRef.current = Math.min(1, progressRef.current + clampedDelta / CONFIG.warpDuration);
    }
    const p = progressRef.current;

    // 1. 电影级跃迁镜头：高速穿越星河后柔和减速定格在圣诞树正前方
    if (p < 1 || !completedRef.current) {
      const easeOut = 1 - Math.pow(1 - p, 3.2);
      const camZ = MathUtils.lerp(245, 60, easeOut);
      const camY = MathUtils.lerp(15, 8, easeOut) + Math.sin(p * Math.PI) * 2.2;
      const camX = Math.sin(p * Math.PI * 1.2) * (1 - p) * 6.5;

      camera.position.set(camX, camY, camZ);
      camera.lookAt(0, 2, 0);
      // 穿越星河时的轻微航行倾角
      camera.rotation.z += Math.sin(p * Math.PI) * 0.16;

      if (camera instanceof THREE.PerspectiveCamera) {
        // FOV 从 78° 超广角光速拉伸平滑收缩至 45°
        const targetFov = MathUtils.lerp(78, 45, easeOut);
        if (Math.abs(camera.fov - targetFov) > 0.01) {
          camera.fov = targetFov;
          camera.updateProjectionMatrix();
        }
      }

      if (p >= 0.56 && !arrivedRef.current) {
        arrivedRef.current = true;
        onArrive();
      }
      if (p >= 1 && !completedRef.current) {
        completedRef.current = true;
        onComplete();
      }
    }

    // 2. 更新星河光流拖尾：根据当前跃迁速度拉长星轨并在到达时优雅淡出
    const warpIntensity = Math.pow(Math.max(0, 1 - p), 1.45);
    const fadeOut = p < 0.72 ? 1 : Math.max(0, 1 - (p - 0.72) / 0.28);

    if (streakMeshRef.current) {
      const mat = streakMeshRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = fadeOut * 0.92;
      streakMeshRef.current.visible = fadeOut > 0.01;

      if (streakMeshRef.current.visible) {
        const stretch = 1.0 + warpIntensity * 14.5;
        const speedMul = 0.25 + warpIntensity * 1.35;

        for (let i = 0; i < streakData.length; i++) {
          const s = streakData[i];
          s.z += s.speed * speedMul * clampedDelta;
          if (s.z > 270) s.z -= 340;

          dummy.position.set(s.x, s.y, s.z);
          dummy.scale.set(s.thickness, s.thickness, s.baseLength * stretch);
          dummy.updateMatrix();
          streakMeshRef.current.setMatrixAt(i, dummy.matrix);
        }
        streakMeshRef.current.instanceMatrix.needsUpdate = true;
      }
    }

    // 3. 更新星云尘埃透明度（保留微弱粉色星河余晖）
    if (nebulaMatRef.current) {
      nebulaMatRef.current.uTime = rootState.clock.elapsedTime;
      nebulaMatRef.current.uOpacity = MathUtils.lerp(0.18, 1.0, fadeOut);
    }
  });

  return (
    <group>
      {/* 穿越星河高速星轨 */}
      <instancedMesh ref={streakMeshRef} args={[undefined, undefined, CONFIG.counts.warpStreaks]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial
          color="#FFFFFF"
          transparent
          opacity={0.92}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </instancedMesh>

      {/* 粉色银河星云光雾 */}
      <points frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[nebulaAttrs.positions, 3]} />
          <bufferAttribute attach="attributes-aColor" args={[nebulaAttrs.colors, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[nebulaAttrs.sizes, 1]} />
          <bufferAttribute attach="attributes-aPhase" args={[nebulaAttrs.phases, 1]} />
        </bufferGeometry>
        {/* @ts-expect-error custom shader material registered via extend */}
        <nebulaDustMaterial ref={nebulaMatRef} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
    </group>
  );
};

// --- Main Scene Experience ---
const Experience = ({
  sceneState,
  rotationSpeed,
  isWarping,
  warpKey,
  onWarpArrive,
  onWarpComplete
}: {
  sceneState: 'CHAOS' | 'FORMED';
  rotationSpeed: number;
  isWarping: boolean;
  warpKey: number;
  onWarpArrive: () => void;
  onWarpComplete: () => void;
}) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const controlsRef = useRef<any>(null);

  useFrame(() => {
    if (!isWarping && controlsRef.current) {
      if (rotationSpeed !== 0) {
        controlsRef.current.setAzimuthalAngle(controlsRef.current.getAzimuthalAngle() + rotationSpeed);
      }
      controlsRef.current.update();
    }
  });

  return (
    <>
      <PerspectiveCamera makeDefault position={[0, 15, 245]} fov={78} near={0.5} far={600} />
      <OrbitControls
        ref={controlsRef}
        enabled={!isWarping}
        target={[0, 2, 0]}
        enablePan={false}
        enableZoom={true}
        minDistance={28}
        maxDistance={125}
        autoRotate={!isWarping && rotationSpeed === 0 && sceneState === 'FORMED'}
        autoRotateSpeed={0.38}
        maxPolarAngle={Math.PI / 1.7}
      />

      <color attach="background" args={[CONFIG.colors.bg]} />
      <Stars radius={140} depth={70} count={6000} factor={4.5} saturation={0.35} fade speed={1.2} />
      <Environment preset="night" background={false} />

      {/* 粉色系梦幻环境光与点光源 */}
      <ambientLight intensity={0.45} color="#3B0A2A" />
      <pointLight position={[28, 28, 28]} intensity={110} color={CONFIG.colors.warmPinkLight} />
      <pointLight position={[-28, 12, -28]} intensity={65} color={CONFIG.colors.softLilacLight} />
      <pointLight position={[0, -18, 16]} intensity={40} color="#FFE4F2" />

      {/* 入场穿越星河穿梭动画 */}
      <GalaxyWarpEntrance warpKey={warpKey} onArrive={onWarpArrive} onComplete={onWarpComplete} />

      {/* 粉色发光粒子圣诞树主体 */}
      <group position={[0, 2, 0]}>
        <Foliage state={sceneState} />
        <Suspense fallback={null}>
          <GlowingParticleOrnaments state={sceneState} />
          <PinkStardustRibbon state={sceneState} />
          <FairyLights state={sceneState} />
          <TopStar state={sceneState} />
        </Suspense>
        <Sparkles count={750} scale={54} size={9} speed={0.45} opacity={0.55} color="#FFB6D9" />
      </group>

      <EffectComposer>
        <Bloom luminanceThreshold={0.35} luminanceSmoothing={0.2} intensity={1.65} radius={0.68} mipmapBlur />
        <Vignette eskil={false} offset={0.14} darkness={0.95} />
      </EffectComposer>
    </>
  );
};

// --- Gesture Controller ---
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const GestureController = ({ onGesture, onMove, onStatus, debugMode }: any) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let gestureRecognizer: GestureRecognizer;
    let requestRef: number;

    const setup = async () => {
      onStatus("DOWNLOADING AI...");
      try {
        const vision = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm"
        );
        gestureRecognizer = await GestureRecognizer.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath:
              "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
            delegate: "GPU"
          },
          runningMode: "VIDEO",
          numHands: 1
        });
        onStatus("REQUESTING CAMERA...");
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ video: true });
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play();
            onStatus("AI READY: SHOW HAND");
            predictWebcam();
          }
        } else {
          onStatus("ERROR: CAMERA PERMISSION DENIED");
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'MODEL FAILED';
        onStatus(`ERROR: ${message}`);
      }
    };

    const predictWebcam = () => {
      if (gestureRecognizer && videoRef.current && canvasRef.current) {
        if (videoRef.current.videoWidth > 0) {
          const results = gestureRecognizer.recognizeForVideo(videoRef.current, Date.now());
          const ctx = canvasRef.current.getContext("2d");
          if (ctx && debugMode) {
            ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
            canvasRef.current.width = videoRef.current.videoWidth;
            canvasRef.current.height = videoRef.current.videoHeight;
            if (results.landmarks) {
              for (const landmarks of results.landmarks) {
                const drawingUtils = new DrawingUtils(ctx);
                drawingUtils.drawConnectors(landmarks, GestureRecognizer.HAND_CONNECTIONS, {
                  color: "#FF69B4",
                  lineWidth: 2
                });
                drawingUtils.drawLandmarks(landmarks, { color: "#FFE4F2", lineWidth: 1 });
              }
            }
          } else if (ctx && !debugMode) {
            ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
          }

          if (results.gestures.length > 0) {
            const name = results.gestures[0][0].categoryName;
            const score = results.gestures[0][0].score;
            if (score > 0.4) {
              if (name === "Open_Palm") onGesture("CHAOS");
              if (name === "Closed_Fist") onGesture("FORMED");
              if (debugMode) onStatus(`DETECTED: ${name}`);
            }
            if (results.landmarks.length > 0) {
              const speed = (0.5 - results.landmarks[0][0].x) * 0.15;
              onMove(Math.abs(speed) > 0.01 ? speed : 0);
            }
          } else {
            onMove(0);
            if (debugMode) onStatus("AI READY: NO HAND");
          }
        }
        requestRef = requestAnimationFrame(predictWebcam);
      }
    };

    setup();
    return () => cancelAnimationFrame(requestRef);
  }, [onGesture, onMove, onStatus, debugMode]);

  return (
    <>
      <video
        ref={videoRef}
        style={{
          opacity: debugMode ? 0.6 : 0,
          position: 'fixed',
          top: 0,
          right: 0,
          width: debugMode ? '320px' : '1px',
          zIndex: debugMode ? 100 : -1,
          pointerEvents: 'none',
          transform: 'scaleX(-1)'
        }}
        playsInline
        muted
        autoPlay
      />
      <canvas
        ref={canvasRef}
        style={{
          position: 'fixed',
          top: 0,
          right: 0,
          width: debugMode ? '320px' : '1px',
          height: debugMode ? 'auto' : '1px',
          zIndex: debugMode ? 101 : -1,
          pointerEvents: 'none',
          transform: 'scaleX(-1)'
        }}
      />
    </>
  );
};

// --- App Entry ---
export default function GrandTreeApp() {
  const [sceneState, setSceneState] = useState<'CHAOS' | 'FORMED'>('CHAOS');
  const [rotationSpeed, setRotationSpeed] = useState(0);
  const [, setAiStatus] = useState("INITIALIZING...");
  const [debugMode] = useState(false);
  const [isWarping, setIsWarping] = useState(true);
  const [warpKey, setWarpKey] = useState(0);

  const handleWarpArrive = useCallback(() => {
    setSceneState('FORMED');
  }, []);

  const handleWarpComplete = useCallback(() => {
    setIsWarping(false);
  }, []);

  const handleReplayWarp = useCallback(() => {
    setSceneState('CHAOS');
    setIsWarping(true);
    setWarpKey((k) => k + 1);
  }, []);

  const buttonStyle: React.CSSProperties = {
    padding: '12px 24px',
    backgroundColor: 'rgba(35, 6, 26, 0.55)',
    border: '1px solid rgba(255, 133, 193, 0.6)',
    color: '#FFD6EC',
    fontFamily: 'serif',
    fontSize: '13px',
    fontWeight: 'bold',
    letterSpacing: '2.5px',
    textTransform: 'uppercase',
    cursor: 'pointer',
    backdropFilter: 'blur(6px)',
    boxShadow: '0 0 18px rgba(255, 92, 168, 0.25)',
    transition: 'opacity 0.4s ease, box-shadow 0.3s ease'
  };

  return (
    <div style={{ width: '100vw', height: '100vh', backgroundColor: CONFIG.colors.bg, position: 'relative', overflow: 'hidden' }}>
      <div style={{ width: '100%', height: '100%', position: 'absolute', top: 0, left: 0, zIndex: 1 }}>
        <Canvas dpr={[1, 2]} gl={{ toneMapping: THREE.ReinhardToneMapping }} shadows>
          <Experience
            sceneState={sceneState}
            rotationSpeed={rotationSpeed}
            isWarping={isWarping}
            warpKey={warpKey}
            onWarpArrive={handleWarpArrive}
            onWarpComplete={handleWarpComplete}
          />
        </Canvas>
      </div>
      <GestureController onGesture={setSceneState} onMove={setRotationSpeed} onStatus={setAiStatus} debugMode={debugMode} />

      {/* UI - Controls */}
      <div
        style={{
          position: 'absolute',
          bottom: '30px',
          right: '36px',
          zIndex: 10,
          display: 'flex',
          gap: '12px',
          opacity: isWarping ? 0.35 : 1,
          transition: 'opacity 0.6s ease'
        }}
      >
        <button onClick={handleReplayWarp} style={buttonStyle}>
          Replay Galaxy
        </button>
        <button
          onClick={() => setSceneState((s) => (s === 'CHAOS' ? 'FORMED' : 'CHAOS'))}
          style={buttonStyle}
        >
          {sceneState === 'CHAOS' ? 'Assemble Tree' : 'Disperse'}
        </button>
      </div>

      {/* Greeting (入场穿越星河后渐显，柔和粉色光芒) */}
      <div
        style={{
          position: 'absolute',
          left: '50%',
          bottom: '18%',
          transform: 'translateX(-50%)',
          zIndex: 11,
          pointerEvents: 'none',
          fontFamily: `'Great Vibes', cursive, serif`,
          fontSize: '64px',
          color: 'rgba(255, 224, 242, 0.96)',
          textAlign: 'center',
          textShadow: '0 0 18px rgba(255, 92, 168, 0.85), 0 0 38px rgba(255, 46, 147, 0.55)',
          opacity: isWarping ? 0 : 1,
          transition: 'opacity 1.2s ease'
        }}
      >
        Merry Christmas to ZhouZhouXiaoMing!
      </div>
    </div>
  );
}
