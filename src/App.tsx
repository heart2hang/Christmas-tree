import { useState, useMemo, useRef, useEffect, Suspense, useCallback } from 'react';
import type { MutableRefObject } from 'react';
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
import { CrystalMusicBox } from './musicBox';
import { WishSpectacle } from './WishSpectacle';

// --- 视觉配置（梦幻粉色星河粒子体系） ---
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
    baseVortex: 3600,       // 树底星河漩涡光环粒子
    lights: 420,            // 闪烁粉色星灯
    warpStreaks: 2200,      // 穿越星河高速星轨
    warpNebula: 1100,       // 穿越星河粉色星云尘埃
    shootingStars: 6        // 夜空流星池数量
  },
  tree: { height: 22, radius: 9.2 },
  warpDuration: 3.6
};

const PRESET_WISHES = [
  '愿所有美好如期而至',
  '愿所爱之人平安喜乐',
  '愿新的一年闪闪发光',
  '愿此刻星河温柔永存'
];

// --- Shader Material 1: Foliage (支持自下而上的粉金许愿扫树光波 uWishScanY) ---
const FoliageMaterial = shaderMaterial(
  { uTime: 0, uProgress: 0, uPulse: 0, uWishScanY: -999.0 },
  `uniform float uTime;
  uniform float uProgress;
  uniform float uPulse;
  uniform float uWishScanY;
  attribute vec3 aTargetPos;
  attribute vec3 aColor;
  attribute float aRandom;
  varying vec3 vColor;
  varying float vMix;
  varying float vSparkle;
  varying float vScanGlow;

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

    // 许愿光束攀升时在树身激起的粉金能量扫光波
    float scanDist = abs(finalPos.y - uWishScanY);
    float scanWave = exp(-scanDist * scanDist * 0.16);
    vScanGlow = scanWave;
    finalPos.xz *= (1.0 + scanWave * 0.065);

    vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);

    float twinkle = 0.72 + 0.48 * sin(uTime * (2.2 + aRandom * 3.5) + aRandom * 31.4);
    vSparkle = twinkle + uPulse * 0.25 + scanWave * 1.45;
    gl_PointSize = clamp((58.0 * (0.75 + aRandom * 0.95) * (0.85 + 0.25 * vSparkle + scanWave * 0.55)) / max(-mvPosition.z, 1.0), 1.5, 28.0);
    gl_Position = projectionMatrix * mvPosition;
    vMix = t;
  }`,
  `varying vec3 vColor;
  varying float vMix;
  varying float vSparkle;
  varying float vScanGlow;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float r = length(uv);
    if (r > 0.5) discard;

    float core = exp(-r * r * 26.0);
    float halo = pow(max(0.0, 1.0 - r * 2.0), 2.2);
    float alpha = clamp((core * 0.95 + halo * 0.55) * (0.55 + 0.45 * vMix + vScanGlow * 0.4), 0.0, 1.0);

    vec3 baseCol = mix(vColor * 0.75, vColor * 1.45, vMix) * vSparkle;
    vec3 goldPink = vec3(1.0, 0.88, 0.72) * vScanGlow * 1.35;
    vec3 glowColor = baseCol + goldPink + vec3(1.0, 0.88, 0.96) * core * 0.85;

    gl_FragColor = vec4(glowColor, alpha);
  }`
);

// --- Shader Material 2: Glowing Particle Ornaments (同步响应扫树充能光波) ---
const PinkStarOrbMaterial = shaderMaterial(
  { uTime: 0, uProgress: 0, uPulse: 0, uWishScanY: -999.0 },
  `uniform float uTime;
  uniform float uProgress;
  uniform float uPulse;
  uniform float uWishScanY;
  attribute vec3 aTargetPos;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  varying vec3 vColor;
  varying float vTwinkle;
  varying float vMix;
  varying float vScanGlow;

  float cubicInOut(float t) {
    return t < 0.5 ? 4.0 * t * t * t : 0.5 * pow(2.0 * t - 2.0, 3.0) + 1.0;
  }

  void main() {
    vColor = aColor;
    float t = cubicInOut(uProgress);
    vMix = t;

    float swirl = (1.0 - t) * 1.8 + sin(uTime * 0.7 + aPhase) * 0.08;
    float c = cos(swirl);
    float s = sin(swirl);
    vec3 targetSwirled = vec3(
      aTargetPos.x * c - aTargetPos.z * s,
      aTargetPos.y + sin(uTime * 1.5 + aPhase) * 0.22,
      aTargetPos.x * s + aTargetPos.z * c
    );

    vec3 finalPos = mix(position, targetSwirled, t);
    float scanDist = abs(finalPos.y - uWishScanY);
    float scanWave = exp(-scanDist * scanDist * 0.14);
    vScanGlow = scanWave;

    vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);

    float twinkle = 0.65 + 0.55 * sin(uTime * 3.0 + aPhase * 5.0) + uPulse * 0.4 + scanWave * 1.3;
    vTwinkle = twinkle;

    gl_PointSize = clamp((aSize * (0.85 + 0.35 * twinkle)) / max(-mvPosition.z, 1.0), 2.5, 48.0);
    gl_Position = projectionMatrix * mvPosition;
  }`,
  `varying vec3 vColor;
  varying float vTwinkle;
  varying float vMix;
  varying float vScanGlow;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float r = length(uv);
    if (r > 0.5) discard;

    float core = exp(-r * r * 32.0);
    float halo = pow(max(0.0, 1.0 - r * 2.0), 2.5);
    float crossX = exp(-abs(uv.y) * 28.0) * exp(-abs(uv.x) * 6.5);
    float crossY = exp(-abs(uv.x) * 28.0) * exp(-abs(uv.y) * 6.5);
    float starFlare = (crossX + crossY) * 0.65;

    float intensity = core * 1.3 + halo * 0.65 + starFlare * 0.85;
    vec3 col = vColor * (1.05 + 0.45 * vMix) * vTwinkle
             + vec3(1.0, 0.9, 0.72) * vScanGlow * 1.15
             + vec3(1.0, 0.92, 0.98) * (core + starFlare * 0.5);
    float alpha = clamp(intensity * (0.75 + 0.25 * vTwinkle), 0.0, 1.0);

    gl_FragColor = vec4(col, alpha);
  }`
);

// --- Shader Material 3: Galaxy Nebula Dust ---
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

// --- Shader Material 4: Galaxy Base Vortex ---
const GalaxyVortexMaterial = shaderMaterial(
  { uTime: 0, uProgress: 0, uPulse: 0, uWishWave: -10.0 },
  `uniform float uTime;
  uniform float uProgress;
  uniform float uPulse;
  uniform float uWishWave;
  attribute vec3 aColor;
  attribute float aRadius;
  attribute float aAngle;
  attribute float aSize;
  attribute float aRandom;
  varying vec3 vColor;
  varying float vBoost;

  void main() {
    vColor = aColor;
    float angularSpeed = 0.14 + 0.36 / (1.0 + aRadius * 0.25);
    float angle = aAngle + uTime * angularSpeed;
    float spread = mix(1.55, 1.0, uProgress);
    float r = aRadius * spread;

    float ambientWave = 0.5 + 0.5 * sin(r * 0.7 - uTime * 2.4);
    float wishWaveDist = abs(r - uWishWave);
    float wishRipple = exp(-wishWaveDist * wishWaveDist * 0.22);

    float yOffset = sin(angle * 3.0 + uTime * 0.9) * 0.28 * (r / 18.0)
                  + wishRipple * 1.65
                  + ambientWave * 0.18 * (0.4 + uPulse);

    vec3 pos = vec3(cos(angle) * r, yOffset + (aRandom - 0.5) * 0.45, sin(angle) * r);
    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);

    vBoost = 0.75 + 0.35 * ambientWave + uPulse * 0.45 + wishRipple * 2.1;
    gl_PointSize = clamp((aSize * (0.85 + 0.35 * vBoost)) / max(-mvPosition.z, 1.0), 1.8, 34.0);
    gl_Position = projectionMatrix * mvPosition;
  }`,
  `varying vec3 vColor;
  varying float vBoost;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float r = length(uv);
    if (r > 0.5) discard;

    float core = exp(-r * r * 24.0);
    float halo = pow(max(0.0, 1.0 - r * 2.0), 2.3);
    float alpha = clamp((core * 0.9 + halo * 0.55) * 0.85, 0.0, 1.0);
    vec3 col = vColor * vBoost + vec3(1.0, 0.9, 0.97) * core * 0.7;

    gl_FragColor = vec4(col, alpha);
  }`
);

extend({
  FoliageMaterial,
  PinkStarOrbMaterial,
  NebulaDustMaterial,
  GalaxyVortexMaterial
});

// --- Helper: Layered Pine Tree Shape ---
const getTreePosition = () => {
  const h = CONFIG.tree.height;
  const rBase = CONFIG.tree.radius;
  const normalizedY = Math.pow(Math.random(), 0.92);
  const y = normalizedY * h - h / 2;
  const tierWave = 1 + 0.14 * Math.sin(normalizedY * Math.PI * 10);
  const currentRadius = rBase * (1 - normalizedY) * tierWave;
  const theta = Math.random() * Math.PI * 2;
  const radialBias = Math.pow(Math.random(), 0.55);
  const r = radialBias * currentRadius;
  return { x: r * Math.cos(theta), y, z: r * Math.sin(theta), normalizedY, radialBias };
};

// --- Component: Pink Luminous Foliage ---
const Foliage = ({
  state,
  musicPulseRef,
  wishScanYRef
}: {
  state: 'CHAOS' | 'FORMED';
  musicPulseRef: MutableRefObject<number>;
  wishScanYRef: MutableRefObject<number>;
}) => {
  const materialRef = useRef<
    THREE.ShaderMaterial & { uTime: number; uProgress: number; uPulse: number; uWishScanY: number }
  >(null);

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
      materialRef.current.uPulse = musicPulseRef.current;
      materialRef.current.uWishScanY = wishScanYRef.current;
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

// --- Component: Glowing Particle Ornaments ---
const GlowingParticleOrnaments = ({
  state,
  musicPulseRef,
  wishScanYRef
}: {
  state: 'CHAOS' | 'FORMED';
  musicPulseRef: MutableRefObject<number>;
  wishScanYRef: MutableRefObject<number>;
}) => {
  const materialRef = useRef<
    THREE.ShaderMaterial & { uTime: number; uProgress: number; uPulse: number; uWishScanY: number }
  >(null);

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

      sizes[i] = isCoreOrb ? 260 + Math.random() * 180 : 75 + Math.random() * 110;
      phases[i] = Math.random() * Math.PI * 2;
    }

    return { positions, targetPositions, colors, sizes, phases };
  }, []);

  useFrame((rootState, delta) => {
    if (materialRef.current) {
      materialRef.current.uTime = rootState.clock.elapsedTime;
      materialRef.current.uPulse = musicPulseRef.current;
      materialRef.current.uWishScanY = wishScanYRef.current;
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

// --- Component: Pink Stardust Spiral Ribbon ---
const PinkStardustRibbon = ({
  state,
  musicPulseRef,
  wishScanYRef
}: {
  state: 'CHAOS' | 'FORMED';
  musicPulseRef: MutableRefObject<number>;
  wishScanYRef: MutableRefObject<number>;
}) => {
  const materialRef = useRef<
    THREE.ShaderMaterial & { uTime: number; uProgress: number; uPulse: number; uWishScanY: number }
  >(null);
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
      const strand = i % 2;
      const turns = 5.5;
      const angle = t * Math.PI * 2 * turns + strand * Math.PI;
      const radius = rBase * (1 - t * 0.94) + 0.85;
      const y = t * h - h / 2;

      const jitter = 0.28;
      targetPositions[i * 3] = radius * Math.cos(angle) + (Math.random() - 0.5) * jitter;
      targetPositions[i * 3 + 1] = y + (Math.random() - 0.5) * jitter;
      targetPositions[i * 3 + 2] = radius * Math.sin(angle) + (Math.random() - 0.5) * jitter;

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
      materialRef.current.uPulse = musicPulseRef.current;
      materialRef.current.uWishScanY = wishScanYRef.current;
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

// --- Component: Galaxy Base Vortex ---
const GalaxyBaseVortex = ({
  state,
  musicPulseRef,
  wishRippleRef
}: {
  state: 'CHAOS' | 'FORMED';
  musicPulseRef: MutableRefObject<number>;
  wishRippleRef: MutableRefObject<number>;
}) => {
  const matRef = useRef<
    THREE.ShaderMaterial & { uTime: number; uProgress: number; uPulse: number; uWishWave: number }
  >(null);
  const ring1Ref = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);

  const attrs = useMemo(() => {
    const count = CONFIG.counts.baseVortex;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const radii = new Float32Array(count);
    const angles = new Float32Array(count);
    const sizes = new Float32Array(count);
    const randoms = new Float32Array(count);

    const cCore = new THREE.Color('#FFE4F2');
    const cMid = new THREE.Color('#FF4DA6');
    const cOuter = new THREE.Color('#C084FC');
    const tmp = new THREE.Color();

    const arms = 3;
    for (let i = 0; i < count; i++) {
      const armIdx = i % arms;
      const distNorm = Math.pow(Math.random(), 0.78);
      const r = 1.4 + distNorm * 17.5;
      const spiralTwist = r * 0.42;
      const scatter = (Math.random() - 0.5) * (0.55 + distNorm * 0.95);
      const angle = (armIdx / arms) * Math.PI * 2 + spiralTwist + scatter;

      radii[i] = r;
      angles[i] = angle;
      randoms[i] = Math.random();
      sizes[i] = (1 - distNorm * 0.45) * (85 + Math.random() * 115);

      if (distNorm < 0.35) {
        tmp.copy(cCore).lerp(cMid, distNorm / 0.35);
      } else {
        tmp.copy(cMid).lerp(cOuter, (distNorm - 0.35) / 0.65);
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    return { positions, colors, radii, angles, sizes, randoms };
  }, []);

  useFrame((rootState, delta) => {
    const dt = Math.min(delta, 0.05);
    if (wishRippleRef.current >= 0) {
      wishRippleRef.current += dt * 16.5;
      if (wishRippleRef.current > 24) {
        wishRippleRef.current = -10;
      }
    }

    if (matRef.current) {
      matRef.current.uTime = rootState.clock.elapsedTime;
      matRef.current.uPulse = musicPulseRef.current;
      matRef.current.uWishWave = wishRippleRef.current;
      const targetProgress = state === 'FORMED' ? 1 : 0;
      matRef.current.uProgress = MathUtils.damp(matRef.current.uProgress, targetProgress, 1.5, dt);
    }

    if (ring1Ref.current) {
      ring1Ref.current.rotation.z += dt * 0.22;
      const s1 = 1 + musicPulseRef.current * 0.04;
      ring1Ref.current.scale.set(s1, s1, 1);
    }
    if (ring2Ref.current) {
      ring2Ref.current.rotation.z -= dt * 0.14;
      const s2 = 1 + musicPulseRef.current * 0.03;
      ring2Ref.current.scale.set(s2, s2, 1);
    }
  });

  const baseY = -CONFIG.tree.height / 2 - 0.9;

  return (
    <group position={[0, baseY, 0]}>
      <points frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[attrs.positions, 3]} />
          <bufferAttribute attach="attributes-aColor" args={[attrs.colors, 3]} />
          <bufferAttribute attach="attributes-aRadius" args={[attrs.radii, 1]} />
          <bufferAttribute attach="attributes-aAngle" args={[attrs.angles, 1]} />
          <bufferAttribute attach="attributes-aSize" args={[attrs.sizes, 1]} />
          <bufferAttribute attach="attributes-aRandom" args={[attrs.randoms, 1]} />
        </bufferGeometry>
        {/* @ts-expect-error custom shader material registered via extend */}
        <galaxyVortexMaterial ref={matRef} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>

      <mesh ref={ring1Ref} rotation={[Math.PI / 2 + 0.06, 0, 0]}>
        <torusGeometry args={[10.8, 0.038, 8, 96]} />
        <meshBasicMaterial
          color="#FF85C1"
          transparent
          opacity={0.34}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh ref={ring2Ref} rotation={[Math.PI / 2 - 0.05, 0.04, 0]}>
        <torusGeometry args={[15.2, 0.028, 8, 120]} />
        <meshBasicMaterial
          color="#E879F9"
          transparent
          opacity={0.22}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
};

// --- Component: Shooting Stars ---
interface MeteorState {
  active: boolean;
  cooldown: number;
  age: number;
  duration: number;
  start: THREE.Vector3;
  vel: THREE.Vector3;
  color: THREE.Color;
}

const ShootingStars = () => {
  const groupRef = useRef<THREE.Group>(null);
  const count = CONFIG.counts.shootingStars;

  const meteors = useMemo<MeteorState[]>(() => {
    const palette = ['#FFF5FA', '#FFD1E8', '#FF85C1', '#F0ABFC'];
    return Array.from({ length: count }, (_, idx) => ({
      active: false,
      cooldown: 0.9 + idx * 1.1 + Math.random() * 1.5,
      age: 0,
      duration: 1.2,
      start: new THREE.Vector3(),
      vel: new THREE.Vector3(1, -1, 0),
      color: new THREE.Color(palette[idx % palette.length])
    }));
  }, [count]);

  const headGeo = useMemo(() => new THREE.SphereGeometry(0.28, 8, 8), []);
  const tailGeo = useMemo(() => {
    const g = new THREE.ConeGeometry(0.16, 12, 6, 1, true);
    g.translate(0, -6, 0);
    return g;
  }, []);

  const upVec = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const dirVec = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    if (!groupRef.current) return;

    meteors.forEach((m, idx) => {
      const node = groupRef.current!.children[idx] as THREE.Group | undefined;
      if (!node) return;

      if (!m.active) {
        node.visible = false;
        m.cooldown -= dt;
        if (m.cooldown <= 0) {
          m.active = true;
          m.age = 0;
          m.duration = 1.05 + Math.random() * 0.75;
          const side = Math.random() > 0.5 ? 1 : -1;
          m.start.set(side * (24 + Math.random() * 48), 24 + Math.random() * 26, -35 - Math.random() * 55);
          const speed = 55 + Math.random() * 35;
          dirVec
            .set(-side * (0.72 + Math.random() * 0.25), -(0.45 + Math.random() * 0.25), (Math.random() - 0.5) * 0.25)
            .normalize();
          m.vel.copy(dirVec).multiplyScalar(speed);
          node.quaternion.setFromUnitVectors(upVec, dirVec);
          node.visible = true;
        }
        return;
      }

      m.age += dt;
      const t = m.age / m.duration;
      if (t >= 1) {
        m.active = false;
        m.cooldown = 1.8 + Math.random() * 3.8;
        node.visible = false;
        return;
      }

      node.position.copy(m.start).addScaledVector(m.vel, m.age);
      const fade = Math.sin(t * Math.PI);
      const headMesh = node.children[0] as THREE.Mesh;
      const tailMesh = node.children[1] as THREE.Mesh;
      (headMesh.material as THREE.MeshBasicMaterial).opacity = fade;
      (tailMesh.material as THREE.MeshBasicMaterial).opacity = fade * 0.65;
      tailMesh.scale.set(1, 0.5 + fade * 0.85, 1);
    });
  });

  return (
    <group ref={groupRef}>
      {meteors.map((m, idx) => (
        <group key={idx} visible={false}>
          <mesh geometry={headGeo}>
            <meshBasicMaterial
              color="#FFFFFF"
              transparent
              opacity={0}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          <mesh geometry={tailGeo}>
            <meshBasicMaterial
              color={m.color}
              transparent
              opacity={0}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              side={THREE.DoubleSide}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
};

// --- Component: Fairy Lights ---
const FairyLights = ({
  state,
  musicPulseRef
}: {
  state: 'CHAOS' | 'FORMED';
  musicPulseRef: MutableRefObject<number>;
}) => {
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
    const pulseBoost = musicPulseRef.current * 2.2;
    groupRef.current.children.forEach((child, i) => {
      const objData = data[i];
      const target = isFormed ? objData.targetPos : objData.chaosPos;
      objData.currentPos.lerp(target, delta * 2.0);
      const mesh = child as THREE.Mesh;
      mesh.position.copy(objData.currentPos);
      const intensity = (Math.sin(time * objData.speed + objData.timeOffset) + 1) / 2;
      if (mesh.material) {
        (mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = isFormed
          ? 2.6 + intensity * 4.0 + pulseBoost
          : 0.6;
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

// --- Component: Top Star ---
const TopStar = ({
  state,
  musicPulseRef,
  starFlashRef
}: {
  state: 'CHAOS' | 'FORMED';
  musicPulseRef: MutableRefObject<number>;
  starFlashRef: MutableRefObject<number>;
}) => {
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
    const dt = Math.min(delta, 0.05);
    starFlashRef.current = Math.max(0, starFlashRef.current - dt * 0.95);
    const flash = starFlashRef.current;
    const beat = musicPulseRef.current;

    starMaterial.emissiveIntensity = 2.6 + beat * 1.6 + flash * 6.5;

    if (groupRef.current) {
      groupRef.current.rotation.y += dt * (0.65 + flash * 3.8);
      const targetScale = state === 'FORMED' ? 1 + beat * 0.08 + flash * 0.42 : 0;
      groupRef.current.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), dt * 5);
    }
    if (haloRef.current) {
      const pulse = 1 + 0.14 * Math.sin(rootState.clock.elapsedTime * 3.0) + beat * 0.25 + flash * 1.3;
      haloRef.current.scale.setScalar(pulse);
      (haloRef.current.material as THREE.MeshBasicMaterial).opacity = Math.min(0.75, 0.18 + beat * 0.12 + flash * 0.48);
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

// --- Component: Dynamic Bloom Post-Processing (许愿触顶时增强泛光震撼力) ---
const DynamicEffects = ({ bloomBoostRef }: { bloomBoostRef: MutableRefObject<number> }) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const bloomRef = useRef<any>(null);

  useFrame(() => {
    if (bloomRef.current) {
      bloomRef.current.intensity = 1.65 + bloomBoostRef.current * 0.9;
    }
  });

  return (
    <EffectComposer>
      <Bloom ref={bloomRef} luminanceThreshold={0.35} luminanceSmoothing={0.2} intensity={1.65} radius={0.68} mipmapBlur />
      <Vignette eskil={false} offset={0.14} darkness={0.95} />
    </EffectComposer>
  );
};

// --- Component: Galaxy Warp Entrance ---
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

  const streakData = useMemo(() => {
    const count = CONFIG.counts.warpStreaks;
    const palette = CONFIG.colors.warpPalette.map((hex) => new THREE.Color(hex));
    return Array.from({ length: count }, (_, i) => {
      const inMilkyBand = i % 3 !== 0;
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

  useEffect(() => {
    if (!streakMeshRef.current) return;
    streakData.forEach((s, i) => {
      streakMeshRef.current!.setColorAt(i, s.color);
    });
    if (streakMeshRef.current.instanceColor) {
      streakMeshRef.current.instanceColor.needsUpdate = true;
    }
  }, [streakData]);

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

    if (p < 1 || !completedRef.current) {
      const easeOut = 1 - Math.pow(1 - p, 3.2);
      const camZ = MathUtils.lerp(245, 62, easeOut);
      const camY = MathUtils.lerp(15, 8.5, easeOut) + Math.sin(p * Math.PI) * 2.2;
      const camX = Math.sin(p * Math.PI * 1.2) * (1 - p) * 6.5;

      camera.position.set(camX, camY, camZ);
      camera.lookAt(0, 1.5, 0);
      camera.rotation.z += Math.sin(p * Math.PI) * 0.16;

      if (camera instanceof THREE.PerspectiveCamera) {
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

    if (nebulaMatRef.current) {
      nebulaMatRef.current.uTime = rootState.clock.elapsedTime;
      nebulaMatRef.current.uOpacity = MathUtils.lerp(0.18, 1.0, fadeOut);
    }
  });

  return (
    <group>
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
  wishTrigger,
  wishCount,
  musicPulseRef,
  wishRippleRef,
  starFlashRef,
  wishScanYRef,
  bloomBoostRef,
  onWarpArrive,
  onWarpComplete,
  onWishChargeStart,
  onWishAscentStart,
  onWishSummit
}: {
  sceneState: 'CHAOS' | 'FORMED';
  rotationSpeed: number;
  isWarping: boolean;
  warpKey: number;
  wishTrigger: number;
  wishCount: number;
  musicPulseRef: MutableRefObject<number>;
  wishRippleRef: MutableRefObject<number>;
  starFlashRef: MutableRefObject<number>;
  wishScanYRef: MutableRefObject<number>;
  bloomBoostRef: MutableRefObject<number>;
  onWarpArrive: () => void;
  onWarpComplete: () => void;
  onWishChargeStart: () => void;
  onWishAscentStart: () => void;
  onWishSummit: () => void;
}) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const controlsRef = useRef<any>(null);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    musicPulseRef.current = Math.max(0, musicPulseRef.current - dt * 2.2);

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
        target={[0, 1.5, 0]}
        enablePan={false}
        enableZoom={true}
        minDistance={28}
        maxDistance={128}
        autoRotate={!isWarping && rotationSpeed === 0 && sceneState === 'FORMED'}
        autoRotateSpeed={0.38}
        maxPolarAngle={Math.PI / 1.75}
      />

      <color attach="background" args={[CONFIG.colors.bg]} />
      <Stars radius={140} depth={70} count={6000} factor={4.5} saturation={0.35} fade speed={1.2} />
      <ShootingStars />
      <Environment preset="night" background={false} />

      <ambientLight intensity={0.45} color="#3B0A2A" />
      <pointLight position={[28, 28, 28]} intensity={110} color={CONFIG.colors.warmPinkLight} />
      <pointLight position={[-28, 12, -28]} intensity={65} color={CONFIG.colors.softLilacLight} />
      <pointLight position={[0, -18, 16]} intensity={42} color="#FFE4F2" />

      <GalaxyWarpEntrance warpKey={warpKey} onArrive={onWarpArrive} onComplete={onWarpComplete} />

      <group position={[0, 2.2, 0]}>
        <Foliage state={sceneState} musicPulseRef={musicPulseRef} wishScanYRef={wishScanYRef} />
        <Suspense fallback={null}>
          <GlowingParticleOrnaments state={sceneState} musicPulseRef={musicPulseRef} wishScanYRef={wishScanYRef} />
          <PinkStardustRibbon state={sceneState} musicPulseRef={musicPulseRef} wishScanYRef={wishScanYRef} />
          <GalaxyBaseVortex state={sceneState} musicPulseRef={musicPulseRef} wishRippleRef={wishRippleRef} />
          <FairyLights state={sceneState} musicPulseRef={musicPulseRef} />
          <TopStar state={sceneState} musicPulseRef={musicPulseRef} starFlashRef={starFlashRef} />
          <WishSpectacle
            treeHeight={CONFIG.tree.height}
            wishTrigger={wishTrigger}
            wishCount={wishCount}
            wishScanYRef={wishScanYRef}
            bloomBoostRef={bloomBoostRef}
            onChargeStart={onWishChargeStart}
            onAscentStart={onWishAscentStart}
            onWishSummit={onWishSummit}
          />
        </Suspense>
        <Sparkles count={750} scale={54} size={9} speed={0.45} opacity={0.55} color="#FFB6D9" />
      </group>

      <DynamicEffects bloomBoostRef={bloomBoostRef} />
    </>
  );
};

// --- Cursor Stardust Trail Overlay ---
const CursorStardust = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', onResize);

    interface Spark {
      x: number;
      y: number;
      vx: number;
      vy: number;
      life: number;
      maxLife: number;
      size: number;
      hue: string;
    }

    const sparks: Spark[] = [];
    const colors = ['#FFF5FA', '#FFD1E8', '#FF85C1', '#F0ABFC', '#FFE299'];
    let lastSpawn = 0;

    const onMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastSpawn < 18) return;
      lastSpawn = now;
      for (let i = 0; i < 2; i++) {
        sparks.push({
          x: e.clientX + (Math.random() - 0.5) * 6,
          y: e.clientY + (Math.random() - 0.5) * 6,
          vx: (Math.random() - 0.5) * 0.8,
          vy: 0.35 + Math.random() * 0.75,
          life: 1,
          maxLife: 0.55 + Math.random() * 0.4,
          size: 1.4 + Math.random() * 2.4,
          hue: colors[Math.floor(Math.random() * colors.length)]
        });
      }
      if (sparks.length > 90) sparks.splice(0, sparks.length - 90);
    };
    window.addEventListener('pointermove', onMove, { passive: true });

    let raf = 0;
    const tick = () => {
      ctx.clearRect(0, 0, width, height);
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.x += s.vx;
        s.y += s.vy;
        s.life -= 0.025 / s.maxLife;
        if (s.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = s.life * 0.78;
        ctx.fillStyle = s.hue;
        ctx.shadowColor = '#FF5CA8';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * s.life, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onMove);
    };
  }, []);

  return <canvas ref={canvasRef} style={{ position: 'fixed', inset: 0, zIndex: 8, pointerEvents: 'none' }} />;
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

function readGreetingFromUrl(): { toName: string; customMsg: string } {
  const params = new URLSearchParams(window.location.search);
  return {
    toName: (params.get('to') || '').trim(),
    customMsg: (params.get('msg') || '').trim()
  };
}

// --- App Entry ---
export default function GrandTreeApp() {
  const [sceneState, setSceneState] = useState<'CHAOS' | 'FORMED'>('CHAOS');
  const [rotationSpeed, setRotationSpeed] = useState(0);
  const [, setAiStatus] = useState("INITIALIZING...");
  const [debugMode] = useState(false);
  const [isWarping, setIsWarping] = useState(true);
  const [warpKey, setWarpKey] = useState(0);

  // 水晶八音盒
  const musicBoxRef = useRef<CrystalMusicBox | null>(null);
  const [isMusicOn, setIsMusicOn] = useState(false);
  const musicPulseRef = useRef(0);

  // 四阶段许愿大招 + 玫瑰水晶许愿匣 + 永久守护许愿星
  const [wishTrigger, setWishTrigger] = useState(0);
  const [wishCount, setWishCount] = useState(0);
  const [showWishModal, setShowWishModal] = useState(false);
  const [wishInput, setWishInput] = useState('');
  const [activeWishText, setActiveWishText] = useState('');
  const [wishBannerVisible, setWishBannerVisible] = useState(false);
  const bannerTimerRef = useRef<number | null>(null);

  const wishRippleRef = useRef(-10);
  const starFlashRef = useRef(0);
  const wishScanYRef = useRef(-999);
  const bloomBoostRef = useRef(0);

  // 专属祝福语 & 链接定制
  const initialGreeting = useMemo(() => readGreetingFromUrl(), []);
  const [toName, setToName] = useState(initialGreeting.toName);
  const [customMsg, setCustomMsg] = useState(initialGreeting.customMsg);
  const [showCustomize, setShowCustomize] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    const box = new CrystalMusicBox();
    box.setBeatCallback((intensity) => {
      musicPulseRef.current = Math.max(musicPulseRef.current, intensity);
    });
    musicBoxRef.current = box;
    return () => {
      box.dispose();
      musicBoxRef.current = null;
      if (bannerTimerRef.current !== null) window.clearTimeout(bannerTimerRef.current);
    };
  }, []);

  const handleToggleMusic = useCallback(() => {
    if (!musicBoxRef.current) return;
    setIsMusicOn(musicBoxRef.current.toggle());
  }, []);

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

  const handleLaunchWish = useCallback(
    (overrideText?: string) => {
      const text = (overrideText ?? wishInput).trim();
      setActiveWishText(text);
      setWishInput('');
      setShowWishModal(false);
      if (sceneState === 'CHAOS') setSceneState('FORMED');
      setWishTrigger((n) => n + 1);
    },
    [wishInput, sceneState]
  );

  const handleWishChargeStart = useCallback(() => {
    musicBoxRef.current?.playWishChargeSound();
  }, []);

  const handleWishAscentStart = useCallback(() => {
    musicBoxRef.current?.playWishLaunchChime();
  }, []);

  const handleWishSummit = useCallback(() => {
    wishRippleRef.current = 0; // 星河海啸波纹
    starFlashRef.current = 1.0; // 树顶五角星超新星爆闪
    setWishCount((c) => c + 1); // 永久点亮一颗环绕守护许愿星
    musicBoxRef.current?.playWishBurstChime();

    setWishBannerVisible(true);
    if (bannerTimerRef.current !== null) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => {
      setWishBannerVisible(false);
    }, 4200);
  }, []);

  const displayGreeting = useMemo(() => {
    if (customMsg.trim()) return customMsg.trim();
    if (toName.trim()) return `Merry Christmas to ${toName.trim()}!`;
    return 'Merry Christmas!';
  }, [toName, customMsg]);

  const hasCJK = /[\u4e00-\u9fff]/.test(displayGreeting);

  const shareUrl = useMemo(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete('to');
    url.searchParams.delete('msg');
    if (customMsg.trim()) {
      url.searchParams.set('msg', customMsg.trim());
    } else if (toName.trim()) {
      url.searchParams.set('to', toName.trim());
    }
    return url.toString();
  }, [toName, customMsg]);

  const handleCopyShareLink = useCallback(async () => {
    try {
      window.history.replaceState(null, '', shareUrl);
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    }
  }, [shareUrl]);

  const buttonStyle: React.CSSProperties = {
    padding: '11px 20px',
    backgroundColor: 'rgba(35, 6, 26, 0.56)',
    border: '1px solid rgba(255, 133, 193, 0.58)',
    borderRadius: '999px',
    color: '#FFD6EC',
    fontFamily: `'Noto Serif SC', Georgia, serif`,
    fontSize: '12.5px',
    fontWeight: 600,
    letterSpacing: '1.8px',
    textTransform: 'uppercase',
    cursor: 'pointer',
    backdropFilter: 'blur(8px)',
    boxShadow: '0 0 18px rgba(255, 92, 168, 0.22)',
    transition: 'all 0.25s ease'
  };

  const pillButtonStyle: React.CSSProperties = {
    ...buttonStyle,
    padding: '9px 16px',
    fontSize: '12px',
    letterSpacing: '1.2px',
    textTransform: 'none',
    display: 'flex',
    alignItems: 'center',
    gap: '7px'
  };

  return (
    <div style={{ width: '100vw', height: '100vh', backgroundColor: CONFIG.colors.bg, position: 'relative', overflow: 'hidden' }}>
      <style>{`
        @keyframes wishBorderGlow {
          0%, 100% { box-shadow: 0 0 22px rgba(255, 92, 168, 0.48), inset 0 0 14px rgba(255, 226, 153, 0.16); }
          50% { box-shadow: 0 0 36px rgba(255, 133, 193, 0.82), inset 0 0 20px rgba(255, 226, 153, 0.28); }
        }
        @keyframes bannerFloat {
          0% { opacity: 0; transform: translate(-50%, 14px) scale(0.95); }
          100% { opacity: 1; transform: translate(-50%, 0) scale(1); }
        }
      `}</style>

      <div style={{ width: '100%', height: '100%', position: 'absolute', top: 0, left: 0, zIndex: 1 }}>
        <Canvas dpr={[1, 2]} gl={{ toneMapping: THREE.ReinhardToneMapping }} shadows>
          <Experience
            sceneState={sceneState}
            rotationSpeed={rotationSpeed}
            isWarping={isWarping}
            warpKey={warpKey}
            wishTrigger={wishTrigger}
            wishCount={wishCount}
            musicPulseRef={musicPulseRef}
            wishRippleRef={wishRippleRef}
            starFlashRef={starFlashRef}
            wishScanYRef={wishScanYRef}
            bloomBoostRef={bloomBoostRef}
            onWarpArrive={handleWarpArrive}
            onWarpComplete={handleWarpComplete}
            onWishChargeStart={handleWishChargeStart}
            onWishAscentStart={handleWishAscentStart}
            onWishSummit={handleWishSummit}
          />
        </Canvas>
      </div>

      <CursorStardust />
      <GestureController onGesture={setSceneState} onMove={setRotationSpeed} onStatus={setAiStatus} debugMode={debugMode} />

      {/* 左上角：已点亮的守护许愿星徽章 */}
      {wishCount > 0 && (
        <div
          style={{
            position: 'absolute',
            top: '24px',
            left: '28px',
            zIndex: 20,
            padding: '8px 16px',
            borderRadius: '999px',
            backgroundColor: 'rgba(42, 8, 34, 0.6)',
            border: '1px solid rgba(255, 226, 153, 0.55)',
            color: '#FFE8F5',
            fontFamily: `'Noto Serif SC', Georgia, serif`,
            fontSize: '12px',
            letterSpacing: '1.2px',
            backdropFilter: 'blur(10px)',
            boxShadow: '0 0 20px rgba(255, 133, 193, 0.3)',
            display: 'flex',
            alignItems: 'center',
            gap: '7px'
          }}
        >
          <span style={{ color: '#FFE299' }}>✦</span>
          <span>已点亮 {wishCount} 颗守护许愿星</span>
        </div>
      )}

      {/* 右上角：水晶八音盒开关 + 专属祝福定制 */}
      <div
        style={{
          position: 'absolute',
          top: '24px',
          right: '28px',
          zIndex: 20,
          display: 'flex',
          gap: '10px',
          alignItems: 'center'
        }}
      >
        <button
          onClick={handleToggleMusic}
          style={{
            ...pillButtonStyle,
            borderColor: isMusicOn ? 'rgba(255, 182, 220, 0.95)' : 'rgba(255, 133, 193, 0.5)',
            boxShadow: isMusicOn ? '0 0 22px rgba(255, 92, 168, 0.55)' : '0 0 14px rgba(255, 92, 168, 0.18)'
          }}
        >
          <span>{isMusicOn ? '🎵' : '🔇'}</span>
          <span>{isMusicOn ? '八音盒播放中' : '开启八音盒'}</span>
        </button>

        <button
          onClick={() => {
            setShowCustomize((v) => !v);
            setShowWishModal(false);
          }}
          style={pillButtonStyle}
        >
          <span>💌</span>
          <span>定制祝福</span>
        </button>
      </div>

      {/* 穹顶流光星愿仪式横幅（许愿触顶绽放时优雅浮现） */}
      {wishBannerVisible && (
        <div
          style={{
            position: 'absolute',
            top: '84px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 22,
            pointerEvents: 'none',
            maxWidth: '86vw',
            padding: '12px 28px',
            borderRadius: '999px',
            background: 'linear-gradient(135deg, rgba(62, 10, 48, 0.78), rgba(112, 18, 72, 0.68), rgba(56, 12, 62, 0.78))',
            border: '1px solid rgba(255, 220, 178, 0.78)',
            boxShadow: '0 0 34px rgba(255, 92, 168, 0.55), inset 0 0 18px rgba(255, 226, 153, 0.22)',
            color: '#FFF2FA',
            fontFamily: `'Noto Serif SC', Georgia, serif`,
            fontSize: '15px',
            letterSpacing: '2px',
            textAlign: 'center',
            textShadow: '0 0 14px rgba(255, 133, 193, 0.95)',
            backdropFilter: 'blur(12px)',
            animation: 'bannerFloat 0.65s ease forwards'
          }}
        >
          <span style={{ color: '#FFE299', marginRight: '8px' }}>✦</span>
          {activeWishText
            ? `星愿「${activeWishText}」已化作守护星辰永驻银河`
            : '你的星愿已于穹顶绽放，化作守护星辰永驻银河'}
          <span style={{ color: '#FFE299', marginLeft: '8px' }}>✦</span>
        </div>
      )}

      {/* 玫瑰水晶浮空许愿匣弹窗 */}
      {showWishModal && (
        <div
          style={{
            position: 'absolute',
            bottom: '92px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 32,
            width: 'min(420px, 90vw)',
            padding: '22px 24px',
            borderRadius: '22px',
            background: 'linear-gradient(160deg, rgba(38, 7, 34, 0.88), rgba(22, 4, 24, 0.92))',
            border: '1px solid rgba(255, 186, 224, 0.65)',
            boxShadow: '0 18px 50px rgba(0, 0, 0, 0.65), 0 0 40px rgba(255, 92, 168, 0.35)',
            backdropFilter: 'blur(16px)',
            color: '#FFEBF6',
            fontFamily: `'Noto Serif SC', Georgia, serif`
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ color: '#FFE299', fontSize: '16px' }}>✦</span>
              <span style={{ fontSize: '16px', fontWeight: 600, letterSpacing: '1.5px' }}>向粉色星河许下星愿</span>
            </div>
            <button
              onClick={() => setShowWishModal(false)}
              style={{ background: 'none', border: 'none', color: '#FFB6DC', fontSize: '20px', cursor: 'pointer', lineHeight: 1 }}
              aria-label="Close"
            >
              ×
            </button>
          </div>

          <input
            type="text"
            value={wishInput}
            onChange={(e) => setWishInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleLaunchWish();
            }}
            placeholder="写下你的圣诞愿望（可留空直接放飞星光）..."
            autoFocus
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: '11px 14px',
              marginBottom: '12px',
              borderRadius: '12px',
              border: '1px solid rgba(255, 168, 214, 0.55)',
              backgroundColor: 'rgba(10, 2, 14, 0.72)',
              color: '#FFF4FA',
              fontSize: '13.5px',
              outline: 'none',
              fontFamily: `'Noto Serif SC', Georgia, serif`
            }}
          />

          {/* 快捷浪漫预设愿望标签 */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px', marginBottom: '16px' }}>
            {PRESET_WISHES.map((preset) => (
              <button
                key={preset}
                onClick={() => setWishInput(preset)}
                style={{
                  padding: '5px 11px',
                  borderRadius: '999px',
                  border: '1px solid rgba(255, 168, 214, 0.35)',
                  backgroundColor: wishInput === preset ? 'rgba(255, 92, 168, 0.35)' : 'rgba(255, 133, 193, 0.1)',
                  color: '#FFD6EC',
                  fontSize: '11.5px',
                  cursor: 'pointer',
                  fontFamily: `'Noto Serif SC', Georgia, serif`
                }}
              >
                {preset}
              </button>
            ))}
          </div>

          <button
            onClick={() => handleLaunchWish()}
            style={{
              width: '100%',
              padding: '12px 20px',
              borderRadius: '999px',
              border: '1px solid rgba(255, 226, 153, 0.85)',
              background: 'linear-gradient(90deg, rgba(216, 27, 96, 0.85), rgba(255, 92, 168, 0.9), rgba(192, 72, 196, 0.85))',
              color: '#FFF9FC',
              fontSize: '14px',
              fontWeight: 600,
              letterSpacing: '3px',
              cursor: 'pointer',
              fontFamily: `'Noto Serif SC', Georgia, serif`,
              animation: 'wishBorderGlow 2.4s ease-in-out infinite'
            }}
          >
            ✦ 放飞星愿 · 点亮星河 ✦
          </button>
        </div>
      )}

      {/* 右下角：许愿大招入口 + 重播星河 + 聚散切换 */}
      <div
        style={{
          position: 'absolute',
          bottom: '28px',
          right: '28px',
          zIndex: 15,
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'flex-end',
          gap: '10px',
          opacity: isWarping ? 0.35 : 1,
          transition: 'opacity 0.6s ease'
        }}
      >
        <button
          onClick={() => {
            setShowWishModal((v) => !v);
            setShowCustomize(false);
          }}
          style={{
            ...buttonStyle,
            background: 'linear-gradient(135deg, rgba(145, 20, 82, 0.78), rgba(216, 48, 132, 0.72))',
            borderColor: 'rgba(255, 226, 153, 0.88)',
            color: '#FFF5FA',
            animation: 'wishBorderGlow 2.8s ease-in-out infinite'
          }}
        >
          ✦ 许个愿 Make a Wish
        </button>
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

      {/* 定制专属祝福语弹窗 */}
      {showCustomize && (
        <div
          style={{
            position: 'absolute',
            top: '76px',
            right: '28px',
            zIndex: 30,
            width: '310px',
            padding: '20px',
            borderRadius: '18px',
            backgroundColor: 'rgba(28, 6, 24, 0.84)',
            border: '1px solid rgba(255, 148, 204, 0.55)',
            boxShadow: '0 12px 40px rgba(0, 0, 0, 0.55), 0 0 28px rgba(255, 92, 168, 0.25)',
            backdropFilter: 'blur(14px)',
            color: '#FFE6F3',
            fontFamily: `'Noto Serif SC', Georgia, serif`
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <span style={{ fontSize: '15px', fontWeight: 600, letterSpacing: '1px' }}>💌 定制专属圣诞树祝福</span>
            <button
              onClick={() => setShowCustomize(false)}
              style={{ background: 'none', border: 'none', color: '#FFB6DC', fontSize: '18px', cursor: 'pointer', lineHeight: 1 }}
              aria-label="Close"
            >
              ×
            </button>
          </div>

          <label style={{ display: 'block', fontSize: '12px', color: '#FFB6DC', marginBottom: '6px' }}>
            收件人名字（将显示 Merry Christmas to 名字!）
          </label>
          <input
            type="text"
            value={toName}
            onChange={(e) => setToName(e.target.value)}
            placeholder="例如：小美 / Luna"
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: '9px 12px',
              marginBottom: '12px',
              borderRadius: '10px',
              border: '1px solid rgba(255, 148, 204, 0.45)',
              backgroundColor: 'rgba(12, 2, 14, 0.65)',
              color: '#FFF0F7',
              fontSize: '13px',
              outline: 'none'
            }}
          />

          <label style={{ display: 'block', fontSize: '12px', color: '#FFB6DC', marginBottom: '6px' }}>
            或完全自定义祝福语（优先级更高）
          </label>
          <input
            type="text"
            value={customMsg}
            onChange={(e) => setCustomMsg(e.target.value)}
            placeholder="例如：圣诞快乐，愿星河与你常伴！"
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: '9px 12px',
              marginBottom: '14px',
              borderRadius: '10px',
              border: '1px solid rgba(255, 148, 204, 0.45)',
              backgroundColor: 'rgba(12, 2, 14, 0.65)',
              color: '#FFF0F7',
              fontSize: '13px',
              outline: 'none'
            }}
          />

          <button
            onClick={handleCopyShareLink}
            style={{
              ...buttonStyle,
              width: '100%',
              padding: '10px 16px',
              textTransform: 'none',
              backgroundColor: copiedLink ? 'rgba(190, 42, 120, 0.78)' : 'rgba(118, 18, 72, 0.72)'
            }}
          >
            {copiedLink ? '✓ 已复制专属分享链接' : '🔗 复制专属分享链接'}
          </button>
          <div style={{ marginTop: '8px', fontSize: '11px', color: 'rgba(255, 204, 232, 0.68)', lineHeight: 1.45 }}>
            支持直接在网址后拼接 <code style={{ color: '#FFD6EC' }}>?to=名字</code> 或 <code style={{ color: '#FFD6EC' }}>?msg=祝福语</code> 分享给朋友。
          </div>
        </div>
      )}

      {/* 专属粉色光芒祝福语 */}
      <div
        style={{
          position: 'absolute',
          left: '50%',
          bottom: '13%',
          transform: 'translateX(-50%)',
          width: '90%',
          maxWidth: '920px',
          zIndex: 11,
          pointerEvents: 'none',
          fontFamily: hasCJK ? `'Noto Serif SC', 'Great Vibes', serif` : `'Great Vibes', cursive, serif`,
          fontSize: hasCJK ? 'clamp(28px, 4.4vw, 48px)' : 'clamp(40px, 5.5vw, 66px)',
          letterSpacing: hasCJK ? '4px' : '1px',
          color: 'rgba(255, 228, 244, 0.96)',
          textAlign: 'center',
          textShadow: '0 0 18px rgba(255, 92, 168, 0.88), 0 0 40px rgba(255, 46, 147, 0.58)',
          opacity: isWarping || showWishModal ? 0 : 1,
          transition: 'opacity 0.6s ease'
        }}
      >
        {displayGreeting}
      </div>
    </div>
  );
}
