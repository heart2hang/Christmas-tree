import { useMemo, useRef, useEffect } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame, extend } from '@react-three/fiber';
import { shaderMaterial } from '@react-three/drei';
import * as THREE from 'three';
import { MathUtils } from 'three';

// --- Custom Shader 1: Crystalline Starburst & Helix Sparkles ---
const WishSpectacleParticleMaterial = shaderMaterial(
  { uOpacity: 1.0 },
  `attribute vec3 aColor;
  attribute float aSize;
  varying vec3 vColor;

  void main() {
    vColor = aColor;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize / max(-mvPosition.z, 1.0), 2.0, 56.0);
    gl_Position = projectionMatrix * mvPosition;
  }`,
  `uniform float uOpacity;
  varying vec3 vColor;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float r = length(uv);
    if (r > 0.5) discard;

    float core = exp(-r * r * 30.0);
    float edge = max(0.0, 1.0 - r * 2.0);
    float halo = edge * edge;
    float crossX = exp(-abs(uv.y) * 28.0) * exp(-abs(uv.x) * 5.2);
    float crossY = exp(-abs(uv.x) * 28.0) * exp(-abs(uv.y) * 5.2);
    float flare = (crossX + crossY) * 0.78;

    float intensity = core * 1.55 + halo * 0.65 + flare;
    vec3 col = vColor * 1.4 + vec3(1.0, 0.96, 0.99) * (core + flare * 0.45);
    gl_FragColor = vec4(col, clamp(intensity * uOpacity, 0.0, 1.0));
  }`
);

// --- Custom Shader 2: Cosmic Pink-Violet Aurora Curtain ---
const AuroraCurtainMaterial = shaderMaterial(
  { uTime: 0, uIntensity: 0.16 },
  `varying vec2 vUv;
  uniform float uTime;

  void main() {
    vUv = uv;
    vec3 pos = position;
    // 柔美飘动的极光幕布波浪
    float wave1 = sin(uv.x * 8.0 + uTime * 0.7) * 3.2;
    float wave2 = cos(uv.x * 14.0 - uTime * 0.45) * 1.5;
    pos.z += wave1 + wave2;
    pos.y += sin(uv.x * 6.0 + uTime * 0.5) * 1.2;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }`,
  `varying vec2 vUv;
  uniform float uTime;
  uniform float uIntensity;

  void main() {
    // 纵向柔和极光柱纹理
    float rays = 0.55 + 0.45 * sin(vUv.x * 26.0 + uTime * 1.1 + sin(vUv.x * 9.0 - uTime * 0.6) * 2.0);
    float shimmer = 0.65 + 0.35 * sin(vUv.x * 48.0 - uTime * 2.2);
    float vFadeTop = max(0.0, 1.0 - vUv.y);
    float verticalFade = smoothstep(0.0, 0.28, vUv.y) * vFadeTop * sqrt(vFadeTop + 0.0001);
    float edgeFade = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);

    vec3 cBottom = vec3(1.0, 0.32, 0.68);   // 璀璨樱桃粉
    vec3 cMid    = vec3(0.96, 0.58, 0.95);  // 梦幻粉紫
    vec3 cTop    = vec3(0.68, 0.52, 1.0);   // 星河淡紫

    vec3 col = mix(cBottom, cMid, smoothstep(0.0, 0.5, vUv.y));
    col = mix(col, cTop, smoothstep(0.45, 1.0, vUv.y));
    col += vec3(1.0, 0.88, 0.96) * rays * shimmer * 0.35;

    float alpha = verticalFade * edgeFade * rays * shimmer * uIntensity * 0.62;
    gl_FragColor = vec4(col * (1.2 + uIntensity * 0.8), alpha);
  }`
);

extend({ WishSpectacleParticleMaterial, AuroraCurtainMaterial });

// Helper: Build a sacred hexagram (six-pointed star) line geometry in XZ plane
function createHexagramGeometry(radius: number): THREE.BufferGeometry {
  const pts: number[] = [];
  for (let tri = 0; tri < 2; tri++) {
    const offset = tri * (Math.PI / 3);
    for (let i = 0; i < 3; i++) {
      const a1 = offset + (i * Math.PI * 2) / 3;
      const a2 = offset + (((i + 1) % 3) * Math.PI * 2) / 3;
      pts.push(Math.cos(a1) * radius, 0, Math.sin(a1) * radius);
      pts.push(Math.cos(a2) * radius, 0, Math.sin(a2) * radius);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return geom;
}

// Helper: Build a 12-spoke celestial compass ring in XZ plane
function createRuneRingGeometry(innerR: number, outerR: number, spokes = 12): THREE.BufferGeometry {
  const pts: number[] = [];
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    pts.push(Math.cos(a) * innerR, 0, Math.sin(a) * innerR);
    pts.push(Math.cos(a) * outerR, 0, Math.sin(a) * outerR);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return geom;
}

interface WishStageState {
  phase: 'charging' | 'ascending' | 'bursting';
  age: number;
  startAngle: number;
}

interface OrbitStarDef {
  radius: number;
  yCenter: number;
  yAmp: number;
  speed: number;
  phase: number;
  tilt: number;
  color: string;
}

export interface WishSpectacleProps {
  treeHeight: number;
  isMobile: boolean;
  wishTrigger: number;
  wishCount: number;
  wishScanYRef: MutableRefObject<number>;
  bloomBoostRef: MutableRefObject<number>;
  onChargeStart: () => void;
  onAscentStart: () => void;
  onWishSummit: () => void;
}

export function WishSpectacle({
  treeHeight,
  isMobile,
  wishTrigger,
  wishCount,
  wishScanYRef,
  bloomBoostRef,
  onChargeStart,
  onAscentStart,
  onWishSummit
}: WishSpectacleProps) {
  const starTopY = treeHeight / 2 + 1.85;
  const baseY = -treeHeight / 2 - 0.85;

  const chargeDuration = 0.68;
  const ascentDuration = 1.25;
  const burstDuration = 3.4;

  const stageRef = useRef<WishStageState | null>(null);
  const auroraIntensityRef = useRef(0.16);

  // Refs: Stage 1 (Magic Sigil + Converging Particles + Core Orb)
  const sigilGroupRef = useRef<THREE.Group>(null);
  const sigilInnerRef = useRef<THREE.LineSegments>(null);
  const sigilOuterRef = useRef<THREE.LineSegments>(null);
  const chargeCoreRef = useRef<THREE.Mesh>(null);
  const chargePointsRef = useRef<THREE.Points>(null);
  const chargeMatRef = useRef<THREE.ShaderMaterial & { uOpacity: number }>(null);

  // Refs: Stage 2 (Twin Helix Comets + Ethereal Light Pillar + Trail Particles)
  const cometARef = useRef<THREE.Mesh>(null);
  const cometBRef = useRef<THREE.Mesh>(null);
  const pillarRef = useRef<THREE.Mesh>(null);
  const trailPointsRef = useRef<THREE.Points>(null);
  const trailMatRef = useRef<THREE.ShaderMaterial & { uOpacity: number }>(null);

  // Refs: Stage 3 (Cross-Flares + 3 Tilted Shock Rings + 650 Supernova Particles + Aurora)
  const flareGroupRef = useRef<THREE.Group>(null);
  const ring1Ref = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);
  const ring3Ref = useRef<THREE.Mesh>(null);
  const burstPointsRef = useRef<THREE.Points>(null);
  const burstMatRef = useRef<THREE.ShaderMaterial & { uOpacity: number }>(null);
  const auroraMatRef = useRef<THREE.ShaderMaterial & { uTime: number; uIntensity: number }>(null);

  // Refs: Stage 4 (Persistent Orbiting Wish Stars)
  const orbitGroupRef = useRef<THREE.Group>(null);

  // --- Geometries for Sacred Starlight Sigil ---
  const hexOuterGeo = useMemo(() => createHexagramGeometry(8.8), []);
  const hexInnerGeo = useMemo(() => createHexagramGeometry(5.6), []);
  const runeSpokesGeo = useMemo(() => createRuneRingGeometry(8.8, 10.6, 16), []);

  // --- Stage 1 Converging Charge Particles (200) ---
  const chargeCount = 200;
  const chargeBuf = useMemo(() => {
    const positions = new Float32Array(chargeCount * 3);
    const colors = new Float32Array(chargeCount * 3);
    const sizes = new Float32Array(chargeCount);
    const initRadii = new Float32Array(chargeCount);
    const initAngles = new Float32Array(chargeCount);
    const palette = ['#FFF5FA', '#FFD6EC', '#FF69B4', '#FFE299', '#F0ABFC'].map((h) => new THREE.Color(h));

    for (let i = 0; i < chargeCount; i++) {
      initRadii[i] = 4.0 + Math.random() * 14.0;
      initAngles[i] = Math.random() * Math.PI * 2;
      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
      sizes[i] = 110 + Math.random() * 160;
    }
    return { positions, colors, sizes, initRadii, initAngles };
  }, []);

  // --- Stage 2 Twin-Helix Trail Particles (200 = 100 per helix) ---
  const trailPerHelix = 100;
  const trailCount = trailPerHelix * 2;
  const trailBuf = useMemo(() => {
    const positions = new Float32Array(trailCount * 3);
    const colors = new Float32Array(trailCount * 3);
    const sizes = new Float32Array(trailCount);
    const cHeadA = new THREE.Color('#FFF6FA');
    const cTailA = new THREE.Color('#FF2E93');
    const cHeadB = new THREE.Color('#FFF8DF'); // 香槟粉金双螺旋
    const cTailB = new THREE.Color('#F0ABFC');
    const tmp = new THREE.Color();

    for (let h = 0; h < 2; h++) {
      for (let i = 0; i < trailPerHelix; i++) {
        const idx = h * trailPerHelix + i;
        const f = i / trailPerHelix;
        if (h === 0) tmp.copy(cHeadA).lerp(cTailA, f);
        else tmp.copy(cHeadB).lerp(cTailB, f);
        colors[idx * 3] = tmp.r;
        colors[idx * 3 + 1] = tmp.g;
        colors[idx * 3 + 2] = tmp.b;
        sizes[idx] = (1 - f) * 320 + 55;
      }
    }
    return { positions, colors, sizes };
  }, [trailCount]);

  // --- Stage 3 Multi-Layer Supernova & Willow Cascade Particles ---
  const burstCount = isMobile ? 320 : 650;
  const burstBuf = useMemo(() => {
    const positions = new Float32Array(burstCount * 3);
    const velocities = new Float32Array(burstCount * 3);
    const drags = new Float32Array(burstCount);
    const gravities = new Float32Array(burstCount);
    const colors = new Float32Array(burstCount * 3);
    const sizes = new Float32Array(burstCount);
    const palette = ['#FFFFFF', '#FFE8F5', '#FF85C1', '#FF2E93', '#FFD89B', '#E879F9'].map((h) => new THREE.Color(h));

    const l1 = Math.floor(burstCount * 0.58);
    const l2 = Math.floor(burstCount * 0.82);
    for (let i = 0; i < burstCount; i++) {
      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
      sizes[i] = i < l1 ? 120 + Math.random() * 230 : i < l2 ? 200 + Math.random() * 220 : 150 + Math.random() * 190;
    }
    return { positions, velocities, drags, gravities, colors, sizes };
  }, [burstCount]);

  // --- Stage 4 Persistent Orbiting Guardian Wish Stars (up to 16) ---
  const orbitingStars = useMemo<OrbitStarDef[]>(() => {
    const maxStars = Math.min(16, wishCount);
    const palette = ['#FFE6F3', '#FF85C1', '#FFD89B', '#F0ABFC', '#FFB6DC'];
    return Array.from({ length: maxStars }, (_, i) => ({
      radius: 7.5 + (i % 5) * 2.1 + Math.sin(i * 1.7) * 1.1,
      yCenter: -4.5 + ((i * 3.7) % 14.5),
      yAmp: 1.0 + (i % 3) * 0.65,
      speed: 0.35 + (i % 4) * 0.11,
      phase: (i / Math.max(1, maxStars)) * Math.PI * 2,
      tilt: ((i % 3) - 1) * 0.25,
      color: palette[i % palette.length]
    }));
  }, [wishCount]);

  // Trigger a new 4-stage wish spectacle
  useEffect(() => {
    if (wishTrigger === 0) return;

    stageRef.current = {
      phase: 'charging',
      age: 0,
      startAngle: Math.random() * Math.PI * 2
    };
    onChargeStart();

    // Prepare multi-layer supernova velocities
    const l1 = Math.floor(burstCount * 0.58);
    const l2 = Math.floor(burstCount * 0.82);
    const ringCount = Math.max(1, burstCount - l2);
    for (let i = 0; i < burstCount; i++) {
      burstBuf.positions[i * 3] = 0;
      burstBuf.positions[i * 3 + 1] = starTopY;
      burstBuf.positions[i * 3 + 2] = 0;

      if (i < l1) {
        // Layer 1: Chrysanthemum spherical willow cascade
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const speed = 7.0 + Math.random() * 18.5;
        burstBuf.velocities[i * 3] = speed * Math.sin(phi) * Math.cos(theta);
        burstBuf.velocities[i * 3 + 1] = speed * Math.cos(phi) * 0.9 + 3.0;
        burstBuf.velocities[i * 3 + 2] = speed * Math.sin(phi) * Math.sin(theta);
        burstBuf.drags[i] = 0.964;
        burstBuf.gravities[i] = 3.2;
      } else if (i < l2) {
        // Layer 2: Floating golden-pink slow-motion stardust bokeh
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const speed = 3.2 + Math.random() * 8.5;
        burstBuf.velocities[i * 3] = speed * Math.sin(phi) * Math.cos(theta);
        burstBuf.velocities[i * 3 + 1] = speed * Math.cos(phi) * 0.7 + 1.5;
        burstBuf.velocities[i * 3 + 2] = speed * Math.sin(phi) * Math.sin(theta);
        burstBuf.drags[i] = 0.976;
        burstBuf.gravities[i] = 1.1;
      } else {
        // Layer 3: Equatorial Saturn crown explosion ring
        const theta = ((i - l2) / ringCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.15;
        const speed = 13.5 + Math.random() * 9.5;
        burstBuf.velocities[i * 3] = Math.cos(theta) * speed;
        burstBuf.velocities[i * 3 + 1] = (Math.random() - 0.5) * 2.6;
        burstBuf.velocities[i * 3 + 2] = Math.sin(theta) * speed;
        burstBuf.drags[i] = 0.955;
        burstBuf.gravities[i] = 1.6;
      }
    }
  }, [wishTrigger, burstCount, burstBuf, starTopY, onChargeStart]);

  useFrame((rootState, delta) => {
    const dt = Math.min(delta, 0.05);
    const tNow = rootState.clock.elapsedTime;

    // Smoothly decay dynamic Bloom boost & Aurora intensity
    bloomBoostRef.current = Math.max(0, bloomBoostRef.current - dt * 1.15);
    auroraIntensityRef.current = MathUtils.damp(auroraIntensityRef.current, 0.16, 0.95, dt);

    if (auroraMatRef.current) {
      auroraMatRef.current.uTime = tNow;
      auroraMatRef.current.uIntensity = auroraIntensityRef.current;
    }

    // Animate Stage 4 persistent orbiting Wish Stars
    if (orbitGroupRef.current) {
      orbitGroupRef.current.children.forEach((child, idx) => {
        const def = orbitingStars[idx];
        if (!def) return;
        const a = def.phase + tNow * def.speed;
        const x = Math.cos(a) * def.radius;
        const z = Math.sin(a) * def.radius;
        const y = def.yCenter + Math.sin(a * 2 + def.phase) * def.yAmp + x * def.tilt * 0.15;
        child.position.set(x, y, z);
        const twinkle = 0.85 + 0.3 * Math.sin(tNow * 4.2 + def.phase * 3);
        child.scale.setScalar(twinkle);
      });
    }

    const st = stageRef.current;
    if (!st) {
      wishScanYRef.current = -999;
      if (sigilGroupRef.current) sigilGroupRef.current.visible = false;
      if (chargeCoreRef.current) chargeCoreRef.current.visible = false;
      if (chargePointsRef.current) chargePointsRef.current.visible = false;
      if (cometARef.current) cometARef.current.visible = false;
      if (cometBRef.current) cometBRef.current.visible = false;
      if (pillarRef.current) pillarRef.current.visible = false;
      if (trailPointsRef.current) trailPointsRef.current.visible = false;
      if (flareGroupRef.current) flareGroupRef.current.visible = false;
      if (ring1Ref.current) ring1Ref.current.visible = false;
      if (ring2Ref.current) ring2Ref.current.visible = false;
      if (ring3Ref.current) ring3Ref.current.visible = false;
      if (burstPointsRef.current) burstPointsRef.current.visible = false;
      return;
    }

    st.age += dt;

    // =========================================================================
    // STAGE 1: 星河聚能魔法阵 (0 -> 0.68s)
    // =========================================================================
    if (st.phase === 'charging') {
      const p = Math.min(1, st.age / chargeDuration);
      const easeOut = 1 - Math.pow(1 - p, 2.5);
      wishScanYRef.current = baseY;

      if (sigilGroupRef.current) {
        sigilGroupRef.current.visible = true;
        sigilGroupRef.current.scale.setScalar(0.35 + easeOut * 0.72);
      }
      if (sigilOuterRef.current) sigilOuterRef.current.rotation.y += dt * (1.2 + p * 3.8);
      if (sigilInnerRef.current) sigilInnerRef.current.rotation.y -= dt * (1.8 + p * 4.8);

      if (chargeCoreRef.current) {
        chargeCoreRef.current.visible = true;
        chargeCoreRef.current.position.set(0, baseY + 0.6 + p * 0.8, 0);
        chargeCoreRef.current.scale.setScalar(0.25 + p * 1.15);
      }

      if (chargePointsRef.current && chargeMatRef.current) {
        chargePointsRef.current.visible = true;
        chargeMatRef.current.uOpacity = Math.sin(p * Math.PI * 0.85 + 0.15);
        const posAttr = chargePointsRef.current.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < chargeCount; i++) {
          const r = chargeBuf.initRadii[i] * Math.pow(1 - p, 1.35);
          const angle = chargeBuf.initAngles[i] + p * 5.2;
          const y = baseY + 0.4 + p * 1.2 + Math.sin(angle * 2) * 0.35 * (1 - p);
          posAttr.setXYZ(i, Math.cos(angle) * r, y, Math.sin(angle) * r);
        }
        posAttr.needsUpdate = true;
      }

      // Hide later stages
      if (cometARef.current) cometARef.current.visible = false;
      if (cometBRef.current) cometBRef.current.visible = false;
      if (pillarRef.current) pillarRef.current.visible = false;
      if (trailPointsRef.current) trailPointsRef.current.visible = false;
      if (flareGroupRef.current) flareGroupRef.current.visible = false;
      if (ring1Ref.current) ring1Ref.current.visible = false;
      if (ring2Ref.current) ring2Ref.current.visible = false;
      if (ring3Ref.current) ring3Ref.current.visible = false;
      if (burstPointsRef.current) burstPointsRef.current.visible = false;

      if (p >= 1) {
        st.phase = 'ascending';
        st.age = 0;
        onAscentStart();
      }
      return;
    }

    // =========================================================================
    // STAGE 2: 双螺旋凤凰星光柱冲天 + 扫树充能光波 (0 -> 1.25s)
    // =========================================================================
    if (st.phase === 'ascending') {
      const p = Math.min(1, st.age / ascentDuration);
      const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2.2) / 2;

      // 魔法阵优雅旋转淡出收缩
      if (sigilGroupRef.current) {
        sigilGroupRef.current.visible = p < 0.65;
        const sf = Math.max(0, 1 - p / 0.65);
        sigilGroupRef.current.scale.setScalar(1.07 * (0.7 + sf * 0.3));
      }
      if (sigilOuterRef.current) sigilOuterRef.current.rotation.y += dt * 4.2;
      if (sigilInnerRef.current) sigilInnerRef.current.rotation.y -= dt * 5.5;
      if (chargeCoreRef.current) chargeCoreRef.current.visible = false;
      if (chargePointsRef.current) chargePointsRef.current.visible = false;

      // 双螺旋坐标函数（两条相差 180° 的螺旋流紧贴树体锥形爬升）
      const helixPos = (t: number, strandOffset: number) => {
        const y = MathUtils.lerp(baseY + 0.8, starTopY, t);
        const coneR = MathUtils.lerp(8.6, 0.3, t) * (0.85 + 0.15 * Math.sin(t * Math.PI));
        const angle = st.startAngle + strandOffset + t * Math.PI * 5.8;
        return [Math.cos(angle) * coneR, y, Math.sin(angle) * coneR] as const;
      };

      const [ax, ay, az] = helixPos(ease, 0);
      const [bx, by, bz] = helixPos(ease, Math.PI);
      wishScanYRef.current = ay; // 驱动树身 18,000 粒子自下而上爆发粉金扫光波！

      if (cometARef.current) {
        cometARef.current.visible = true;
        cometARef.current.position.set(ax, ay, az);
        cometARef.current.scale.setScalar(0.75 + Math.sin(p * Math.PI) * 0.55);
      }
      if (cometBRef.current) {
        cometBRef.current.visible = true;
        cometBRef.current.position.set(bx, by, bz);
        cometBRef.current.scale.setScalar(0.75 + Math.sin(p * Math.PI) * 0.55);
      }

      // 冲天半透明粉色极光光柱
      if (pillarRef.current) {
        pillarRef.current.visible = true;
        const pillarH = Math.max(0.5, ay - baseY);
        pillarRef.current.position.set(0, baseY + pillarH / 2, 0);
        pillarRef.current.scale.set(0.65 + Math.sin(p * Math.PI) * 0.85, pillarH, 0.65 + Math.sin(p * Math.PI) * 0.85);
        (pillarRef.current.material as THREE.MeshBasicMaterial).opacity = Math.sin(p * Math.PI) * 0.24;
      }

      // 双螺旋璀璨尾迹粒子
      if (trailPointsRef.current && trailMatRef.current) {
        trailPointsRef.current.visible = true;
        trailMatRef.current.uOpacity = 1.0;
        const posAttr = trailPointsRef.current.geometry.attributes.position as THREE.BufferAttribute;
        for (let h = 0; h < 2; h++) {
          const offset = h * Math.PI;
          for (let i = 0; i < trailPerHelix; i++) {
            const idx = h * trailPerHelix + i;
            const lag = Math.max(0, ease - (i / trailPerHelix) * 0.28);
            const [tx, ty, tz] = helixPos(lag, offset);
            const jitter = (i / trailPerHelix) * 0.36;
            posAttr.setXYZ(
              idx,
              tx + (Math.random() - 0.5) * jitter,
              ty + (Math.random() - 0.5) * jitter,
              tz + (Math.random() - 0.5) * jitter
            );
          }
        }
        posAttr.needsUpdate = true;
      }

      if (p >= 1) {
        st.phase = 'bursting';
        st.age = 0;
        wishScanYRef.current = -999;
        bloomBoostRef.current = 1.0;
        auroraIntensityRef.current = 1.05;
        onWishSummit();
      }
      return;
    }

    // =========================================================================
    // STAGE 3: 穹顶超新星盛放（十字圣光 + 三重倾角星环 + 650 颗垂柳星尘烟花 + 极光幕）
    // =========================================================================
    const bp = Math.min(1, st.age / burstDuration);
    wishScanYRef.current = -999;

    if (sigilGroupRef.current) sigilGroupRef.current.visible = false;
    if (cometARef.current) cometARef.current.visible = false;
    if (cometBRef.current) cometBRef.current.visible = false;

    // 冲天光柱短暂闪耀后消散
    if (pillarRef.current) {
      const pFade = Math.max(0, 1 - bp * 4.0);
      pillarRef.current.visible = pFade > 0.01;
      const fullH = starTopY - baseY;
      pillarRef.current.position.set(0, baseY + fullH / 2, 0);
      pillarRef.current.scale.set(1.6 * pFade, fullH, 1.6 * pFade);
      (pillarRef.current.material as THREE.MeshBasicMaterial).opacity = pFade * 0.32;
    }

    if (trailPointsRef.current && trailMatRef.current) {
      trailMatRef.current.uOpacity = Math.max(0, 1 - bp * 5.0);
      trailPointsRef.current.visible = trailMatRef.current.uOpacity > 0.01;
    }

    // 十字璀璨圣光爆闪
    if (flareGroupRef.current) {
      const flareT = Math.min(1, bp / 0.42);
      flareGroupRef.current.visible = flareT < 1;
      const flareScale = 0.5 + Math.sin(flareT * Math.PI) * 1.45;
      flareGroupRef.current.scale.setScalar(flareScale);
      flareGroupRef.current.rotation.z += dt * 0.75;
      const flareOpacity = Math.pow(1 - flareT, 1.4) * 0.92;
      flareGroupRef.current.children.forEach((mesh) => {
        ((mesh as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = flareOpacity;
      });
    }

    // 三道倾角星环冲击波接力扩散
    const updateRing = (ref: React.RefObject<THREE.Mesh | null>, delay: number, maxScale: number, duration: number) => {
      if (!ref.current) return;
      const localT = (bp - delay) / duration;
      if (localT <= 0 || localT >= 1) {
        ref.current.visible = false;
        return;
      }
      ref.current.visible = true;
      const easeR = 1 - Math.pow(1 - localT, 3);
      ref.current.scale.setScalar(0.7 + easeR * maxScale);
      (ref.current.material as THREE.MeshBasicMaterial).opacity = Math.pow(1 - localT, 1.35) * 0.9;
    };
    updateRing(ring1Ref, 0.0, 16.5, 0.58);
    updateRing(ring2Ref, 0.05, 13.5, 0.62);
    updateRing(ring3Ref, 0.1, 11.5, 0.66);

    // 650 颗垂柳星尘烟花慢动作绽放飘落
    if (burstPointsRef.current && burstMatRef.current) {
      burstPointsRef.current.visible = true;
      const posAttr = burstPointsRef.current.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < burstCount; i++) {
        const drag = burstBuf.drags[i];
        const grav = burstBuf.gravities[i];
        burstBuf.velocities[i * 3] *= drag;
        burstBuf.velocities[i * 3 + 1] = burstBuf.velocities[i * 3 + 1] * drag - dt * grav;
        burstBuf.velocities[i * 3 + 2] *= drag;

        burstBuf.positions[i * 3] += burstBuf.velocities[i * 3] * dt;
        burstBuf.positions[i * 3 + 1] += burstBuf.velocities[i * 3 + 1] * dt;
        burstBuf.positions[i * 3 + 2] += burstBuf.velocities[i * 3 + 2] * dt;

        posAttr.setXYZ(i, burstBuf.positions[i * 3], burstBuf.positions[i * 3 + 1], burstBuf.positions[i * 3 + 2]);
      }
      posAttr.needsUpdate = true;
      burstMatRef.current.uOpacity = Math.pow(1 - bp, 1.35);
    }

    if (bp >= 1) {
      stageRef.current = null;
    }
  });

  return (
    <group>
      {/* 背景穹顶粉紫星河极光幕（许愿触顶时璀璨燃亮） */}
      <mesh position={[0, 14, -46]} rotation={[0.08, 0, 0]} frustumCulled={false}>
        <planeGeometry args={[128, 36, 48, 8]} />
        {/* @ts-expect-error custom shader material registered via extend */}
        <auroraCurtainMaterial
          ref={auroraMatRef}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* 阶段 1：树底双层星芒魔法光阵 */}
      <group ref={sigilGroupRef} position={[0, baseY + 0.15, 0]} visible={false}>
        <lineSegments ref={sigilOuterRef} geometry={hexOuterGeo}>
          <lineBasicMaterial color="#FF85C1" transparent opacity={0.92} blending={THREE.AdditiveBlending} />
        </lineSegments>
        <lineSegments ref={sigilInnerRef} geometry={hexInnerGeo}>
          <lineBasicMaterial color="#FFE299" transparent opacity={0.92} blending={THREE.AdditiveBlending} />
        </lineSegments>
        <lineSegments geometry={runeSpokesGeo}>
          <lineBasicMaterial color="#F0ABFC" transparent opacity={0.68} blending={THREE.AdditiveBlending} />
        </lineSegments>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[8.8, 0.065, 8, 96]} />
          <meshBasicMaterial color="#FFB6DC" transparent opacity={0.85} blending={THREE.AdditiveBlending} toneMapped={false} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[5.6, 0.05, 8, 72]} />
          <meshBasicMaterial color="#FFE299" transparent opacity={0.8} blending={THREE.AdditiveBlending} toneMapped={false} />
        </mesh>
      </group>

      {/* 阶段 1：聚能星核 & 汇聚星尘 */}
      <mesh ref={chargeCoreRef} visible={false}>
        <sphereGeometry args={[0.9, 20, 20]} />
        <meshBasicMaterial color="#FFF6FA" transparent opacity={0.95} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      <points ref={chargePointsRef} visible={false} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[chargeBuf.positions, 3]} />
          <bufferAttribute attach="attributes-aColor" args={[chargeBuf.colors, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[chargeBuf.sizes, 1]} />
        </bufferGeometry>
        {/* @ts-expect-error custom shader material registered via extend */}
        <wishSpectacleParticleMaterial ref={chargeMatRef} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>

      {/* 阶段 2：双螺旋星光彗星 + 冲天极光柱 + 双螺旋尾迹 */}
      <mesh ref={cometARef} visible={false}>
        <sphereGeometry args={[0.58, 16, 16]} />
        <meshBasicMaterial color="#FFF5FA" transparent opacity={0.98} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      <mesh ref={cometBRef} visible={false}>
        <sphereGeometry args={[0.58, 16, 16]} />
        <meshBasicMaterial color="#FFF4CC" transparent opacity={0.98} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      <mesh ref={pillarRef} visible={false}>
        <cylinderGeometry args={[1.1, 2.2, 1, 24, 1, true]} />
        <meshBasicMaterial
          color="#FF69B4"
          transparent
          opacity={0}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <points ref={trailPointsRef} visible={false} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[trailBuf.positions, 3]} />
          <bufferAttribute attach="attributes-aColor" args={[trailBuf.colors, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[trailBuf.sizes, 1]} />
        </bufferGeometry>
        {/* @ts-expect-error custom shader material registered via extend */}
        <wishSpectacleParticleMaterial ref={trailMatRef} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>

      {/* 阶段 3：十字星芒圣光爆闪 */}
      <group ref={flareGroupRef} position={[0, starTopY, 0]} visible={false}>
        <mesh>
          <planeGeometry args={[28, 0.55]} />
          <meshBasicMaterial color="#FFF5FA" transparent opacity={0} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <planeGeometry args={[28, 0.55]} />
          <meshBasicMaterial color="#FFB6DC" transparent opacity={0} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh rotation={[0, 0, Math.PI / 4]}>
          <planeGeometry args={[18, 0.35]} />
          <meshBasicMaterial color="#FFE299" transparent opacity={0} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh rotation={[0, 0, -Math.PI / 4]}>
          <planeGeometry args={[18, 0.35]} />
          <meshBasicMaterial color="#F0ABFC" transparent opacity={0} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>

      {/* 阶段 3：三重倾角扩散星环冲击波 */}
      <mesh ref={ring1Ref} position={[0, starTopY, 0]} rotation={[Math.PI / 2, 0, 0]} visible={false}>
        <torusGeometry args={[1, 0.055, 10, 72]} />
        <meshBasicMaterial color="#FFF0F7" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh ref={ring2Ref} position={[0, starTopY, 0]} rotation={[Math.PI / 2 + 0.55, 0.32, 0]} visible={false}>
        <torusGeometry args={[1, 0.045, 10, 72]} />
        <meshBasicMaterial color="#FF69B4" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh ref={ring3Ref} position={[0, starTopY, 0]} rotation={[Math.PI / 2 - 0.55, -0.32, 0]} visible={false}>
        <torusGeometry args={[1, 0.04, 10, 72]} />
        <meshBasicMaterial color="#FFE299" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </mesh>

      {/* 阶段 3：650 颗超新星垂柳星尘烟花 */}
      <points ref={burstPointsRef} visible={false} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[burstBuf.positions, 3]} />
          <bufferAttribute attach="attributes-aColor" args={[burstBuf.colors, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[burstBuf.sizes, 1]} />
        </bufferGeometry>
        {/* @ts-expect-error custom shader material registered via extend */}
        <wishSpectacleParticleMaterial ref={burstMatRef} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>

      {/* 阶段 4：永久环绕圣诞树的守护许愿星 */}
      <group ref={orbitGroupRef}>
        {orbitingStars.map((s, idx) => (
          <group key={idx}>
            <mesh>
              <octahedronGeometry args={[0.32, 0]} />
              <meshBasicMaterial color="#FFFFFF" toneMapped={false} />
            </mesh>
            <mesh>
              <sphereGeometry args={[0.78, 12, 12]} />
              <meshBasicMaterial
                color={s.color}
                transparent
                opacity={0.38}
                blending={THREE.AdditiveBlending}
                depthWrite={false}
                toneMapped={false}
              />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}
