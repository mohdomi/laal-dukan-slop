import * as THREE from 'three';
import { PALETTE } from '../config/palette';
import { WORLD_LAYOUT } from '../config/worldLayout';
import type { AnimatedEntity, SceneBuildResult, SceneModule } from '../core/types';
import type { PainterlyMaterials } from '../art/PainterlyMaterials';

/** Deterministic PRNG so curb pebbles, asphalt dabs, and dust motes stay consistent across reloads. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const P = WORLD_LAYOUT.perimeter;
const SIDEWALK_WIDTH = P.sidewalkMaxX - P.sidewalkMinX; // 31.4
const SIDEWALK_DEPTH = P.sidewalkMaxZ - P.sidewalkMinZ; // 24.75
const SIDEWALK_CENTER_X = (P.sidewalkMinX + P.sidewalkMaxX) * 0.5; // 0.9
const SIDEWALK_CENTER_Z = (P.sidewalkMinZ + P.sidewalkMaxZ) * 0.5; // -8.425

const SLAB_WIDTH = P.slabMaxX - P.slabMinX; // 46.6
const SLAB_DEPTH = P.slabMaxZ - P.slabMinZ; // 39.95
const SLAB_CENTER_X = (P.slabMinX + P.slabMaxX) * 0.5; // 0.9
const SLAB_CENTER_Z = (P.slabMinZ + P.slabMaxZ) * 0.5; // -8.425

const ROAD_TOP_Y = -0.015;
const APRON_TOP_Y = 0.04;
const PLINTH_BOTTOM_Y = -1.25;

/**
 * Piecewise V mapping so procedural street-surface texture aligns:
 * - Warm sunlit ochre pavement across the back Peeli Dukaan sidewalk, colony core & front storefront (z <= 2.35)
 * - Crisp horizontal slate shadow streaks across the mid front sidewalk (z = 2.35..3.45)
 * - Sharp shadow highlight transitioning into deep Prussian-blue edge right as it meets the road curb (z = 3.45..3.95)
 */
function streetZToV(z: number): number {
  if (z <= 0.0) {
    return 0.68 + ((0.0 - z) / (0.0 - P.sidewalkMinZ)) * 0.3;
  }
  if (z <= 2.35) {
    return 0.5 + ((2.35 - z) / 2.35) * 0.18;
  }
  if (z <= 3.45) {
    return 0.38 + ((3.45 - z) / 1.1) * 0.12;
  }
  return THREE.MathUtils.clamp(0.3 + ((P.sidewalkMaxZ - z) / (P.sidewalkMaxZ - 3.45)) * 0.08, 0.28, 0.38);
}

/**
 * Builds a single non-overlapping 8-quad rectangular ring geometry at height `y`
 * (outer box minus inner hole) with upward (+Y) normals and world-scaled planar UVs.
 */
function buildHollowRectGeometry(
  ox0: number,
  ox1: number,
  oz0: number,
  oz1: number,
  ix0: number,
  ix1: number,
  iz0: number,
  iz1: number,
  y: number,
  uvScale: number,
): THREE.BufferGeometry {
  const quads: readonly [number, number, number, number][] = [
    [ix0, ix1, iz1, oz1], // front (+Z)
    [ix0, ix1, oz0, iz0], // back (-Z)
    [ox0, ix0, iz0, iz1], // left (-X)
    [ix1, ox1, iz0, iz1], // right (+X)
    [ox0, ix0, iz1, oz1], // front-left corner
    [ix1, ox1, iz1, oz1], // front-right corner
    [ox0, ix0, oz0, iz0], // back-left corner
    [ix1, ox1, oz0, iz0], // back-right corner
  ];

  const positions = new Float32Array(quads.length * 6 * 3);
  const uvs = new Float32Array(quads.length * 6 * 2);
  let pi = 0;
  let ui = 0;

  const pushVert = (x: number, z: number): void => {
    positions[pi++] = x;
    positions[pi++] = y;
    positions[pi++] = z;
    uvs[ui++] = x * uvScale;
    uvs[ui++] = z * uvScale;
  };

  for (const [x0, x1, z0, z1] of quads) {
    // CCW when viewed from above (+Y normal)
    pushVert(x0, z0);
    pushVert(x0, z1);
    pushVert(x1, z1);
    pushVert(x0, z0);
    pushVert(x1, z1);
    pushVert(x1, z0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Appends 4 mitered trapezoidal quads forming a non-overlapping shadow gutter ring
 * between an inner and outer rectangle, with UV.x = 0 on the `darkAtInner` side.
 */
function appendMiteredGutterRing(
  posOut: number[],
  uvOut: number[],
  ix0: number,
  ix1: number,
  iz0: number,
  iz1: number,
  ox0: number,
  ox1: number,
  oz0: number,
  oz1: number,
  y: number,
  darkAtInner: boolean,
): void {
  const uInner = darkAtInner ? 0.0 : 1.0;
  const uOuter = darkAtInner ? 1.0 : 0.0;

  const pushQuad = (
    ax: number, az: number, au: number,
    bx: number, bz: number, bu: number,
    cx: number, cz: number, cu: number,
    dx: number, dz: number, du: number,
  ): void => {
    posOut.push(ax, y, az, bx, y, bz, cx, y, cz, ax, y, az, cx, y, cz, dx, y, dz);
    uvOut.push(au, 0, bu, 0, cu, 1, au, 0, cu, 1, du, 1);
  };

  // All 4 trapezoids wound CCW seen from above (+Y upward normal)
  pushQuad(ix0, iz1, uInner, ox0, oz1, uOuter, ox1, oz1, uOuter, ix1, iz1, uInner); // front (+Z)
  pushQuad(ix1, iz1, uInner, ox1, oz1, uOuter, ox1, oz0, uOuter, ix1, iz0, uInner); // right (+X)
  pushQuad(ix1, iz0, uInner, ox1, oz0, uOuter, ox0, oz0, uOuter, ix0, iz0, uInner); // back (-Z)
  pushQuad(ix0, iz0, uInner, ox0, oz0, uOuter, ox0, oz1, uOuter, ix0, iz1, uInner); // left (-X)
}

/** Paint wrapped gouache brush dabs so the tiled asphalt texture has no hard seam edges. */
function paintWrappedDabs(
  ctx: CanvasRenderingContext2D,
  size: number,
  colors: readonly string[],
  count: number,
  seed: number,
  minLen: number,
  maxLen: number,
  alpha: number,
): void {
  const rand = mulberry32(seed);
  ctx.save();
  ctx.globalAlpha = alpha;
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
    const dw = minLen + rand() * (maxLen - minLen);
    const dh = dw / (1.8 + rand() * 2.2);
    const cx = rand() * size;
    const cy = rand() * size;
    const angle = (rand() - 0.5) * 0.25;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const px = cx + ox * size;
        const py = cy + oy * size;
        if (px + dw < 0 || px - dw > size || py + dw < 0 || py - dw > size) continue;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(angle);
        ctx.fillRect(-dw * 0.5, -dh * 0.5, dw, dh);
        ctx.restore();
      }
    }
  }
  ctx.restore();
}

/**
 * Builds the expanded 360° miniature bazaar town block:
 * - Warm sunlit ochre inner sidewalk platform with raised stone curbstones
 * - Continuous 5.2m dark Prussian-blue gouache asphalt ring road with dashed markings & curb gutters
 * - Narrow raised sandstone outer border apron & multi-tier museum cutaway plinth
 * - 4 vintage cast-iron corner bazaar streetlamps with warm amber lanterns (emissive, zero PointLights)
 * - Low outer corner stone bollards & terracotta corner planters
 * - Enlarged cerulean painterly sky dome & sunlit dust motes spanning front & back shops
 */
export class GroundAndSkyBuilder implements SceneModule {
  public readonly name = 'GroundAndSky';
  private readonly materials: PainterlyMaterials;

  constructor(materials: PainterlyMaterials) {
    this.materials = materials;
  }

  public build(): SceneBuildResult {
    const group = new THREE.Group();
    group.name = 'GroundAndSkyGroup';
    const disposables: { dispose(): void }[] = [];
    const animated: AnimatedEntity[] = [];

    this.buildSidewalkSurface(group, disposables);
    this.buildRingRoad(group, disposables);
    this.buildCurbstones(group, disposables);
    this.buildOuterApronAndPlinth(group, disposables);
    this.buildSidewalkDetails(group, disposables);
    this.buildCornerStreetlamps(group, disposables);
    this.buildOuterBollardsAndPlanters(group, disposables);
    this.buildSkyDome(group, disposables);
    animated.push(this.buildDustMotes(group, disposables));

    return { group, animated, disposables };
  }

  private buildSidewalkSurface(group: THREE.Group, disposables: { dispose(): void }[]): void {
    // Slightly inset (0.01m) so outer edge sits cleanly inside the raised stone curb border with zero z-fighting
    const inset = 0.01;
    const width = SIDEWALK_WIDTH - inset * 2;
    const depth = SIDEWALK_DEPTH - inset * 2;

    const groundGeo = new THREE.PlaneGeometry(width, depth, 24, 72);
    groundGeo.rotateX(-Math.PI / 2);

    const posAttr = groundGeo.getAttribute('position');
    const uvAttr = groundGeo.getAttribute('uv');
    for (let i = 0; i < posAttr.count; i++) {
      const worldX = posAttr.getX(i) + SIDEWALK_CENTER_X;
      const worldZ = posAttr.getZ(i) + SIDEWALK_CENTER_Z;
      const u = THREE.MathUtils.clamp((worldX - P.sidewalkMinX) / SIDEWALK_WIDTH, 0, 1);
      const v = THREE.MathUtils.clamp(streetZToV(worldZ), 0, 1);
      uvAttr.setXY(i, u, v);
    }
    uvAttr.needsUpdate = true;
    disposables.push(groundGeo);

    const streetMat = this.materials.createGouache('street-surface-mat', {
      map: this.materials.textures.getStreetSurface(),
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.008,
      roughness: 0.96,
      metalness: 0.0,
      shadowTint: PALETTE.streetDeepShadow,
      shadowStrength: 0.48,
      flatShading: false,
    });

    const groundMesh = new THREE.Mesh(groundGeo, streetMat);
    groundMesh.name = 'DioramaSidewalkTop';
    groundMesh.position.set(SIDEWALK_CENTER_X, 0.0, SIDEWALK_CENTER_Z);
    groundMesh.receiveShadow = true;
    groundMesh.castShadow = false;
    group.add(groundMesh);
  }

  private createAsphaltTexture(disposables: { dispose(): void }[]): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');

    ctx.fillStyle = PALETTE.roadAsphalt;
    ctx.fillRect(0, 0, size, size);

    // Rich gouache slate-blue asphalt brush dabs wrapped cleanly across tile borders
    paintWrappedDabs(ctx, size, [PALETTE.roadAsphaltLight, '#182834', '#223646', '#16242f'], 320, 7101, 28, 96, 0.42);
    paintWrappedDabs(ctx, size, ['#2c4456', '#334857', '#1a2b38'], 240, 7102, 12, 42, 0.25);
    // Faint warm-ochre dust & subtle gravel flecks matching the dusty Indian town road
    paintWrappedDabs(ctx, size, ['#5b524d', '#494749', '#6e5e50'], 95, 7103, 5, 18, 0.14);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    disposables.push(tex);
    return tex;
  }

  private createGutterShadowTexture(disposables: { dispose(): void }[]): THREE.CanvasTexture {
    const w = 128;
    const h = 16;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');

    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0.0, 'rgba(9, 17, 24, 0.62)');
    grad.addColorStop(0.28, 'rgba(13, 24, 33, 0.34)');
    grad.addColorStop(0.68, 'rgba(18, 30, 39, 0.1)');
    grad.addColorStop(1.0, 'rgba(18, 30, 39, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    disposables.push(tex);
    return tex;
  }

  private createRoadDashTexture(disposables: { dispose(): void }[]): THREE.CanvasTexture {
    const w = 128;
    const h = 32;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');

    ctx.fillStyle = '#ede3cf';
    ctx.fillRect(0, 0, w, h);
    // Subtle weathered chalk brush scrapes along the dash
    const rand = mulberry32(7209);
    for (let i = 0; i < 38; i++) {
      ctx.fillStyle = rand() > 0.45 ? 'rgba(30, 48, 62, 0.22)' : 'rgba(255, 245, 224, 0.18)';
      ctx.fillRect(rand() * w, rand() * h, 8 + rand() * 24, 2 + rand() * 6);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    disposables.push(tex);
    return tex;
  }

  private buildRingRoad(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const roadGroup = new THREE.Group();
    roadGroup.name = 'TownRingRoadGroup';

    // 1. Continuous 5.2m wide dark Prussian-blue asphalt square ring (single 8-quad mesh, zero corner overlap)
    const roadGeo = buildHollowRectGeometry(
      P.roadOuterMinX,
      P.roadOuterMaxX,
      P.roadOuterMinZ,
      P.roadOuterMaxZ,
      P.sidewalkMinX,
      P.sidewalkMaxX,
      P.sidewalkMinZ,
      P.sidewalkMaxZ,
      ROAD_TOP_Y,
      1 / 5.2,
    );
    disposables.push(roadGeo);

    const asphaltTex = this.createAsphaltTexture(disposables);
    const roadMat = this.materials.createGouache('town-road-asphalt', {
      map: asphaltTex,
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.011,
      roughness: 0.94,
      metalness: 0.02,
      shadowTint: '#0f1b24',
      shadowStrength: 0.56,
      flatShading: false,
    });

    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.name = 'RingRoadAsphalt';
    roadMesh.receiveShadow = true;
    roadMesh.castShadow = false;
    roadGroup.add(roadMesh);

    // 2. Soft dark curb gutter shadow strips framing inner sidewalk & outer apron edges (single draw call)
    const gutterPos: number[] = [];
    const gutterUv: number[] = [];
    const innerGutterW = 0.62;
    const outerGutterW = 0.44;

    appendMiteredGutterRing(
      gutterPos,
      gutterUv,
      P.sidewalkMinX,
      P.sidewalkMaxX,
      P.sidewalkMinZ,
      P.sidewalkMaxZ,
      P.sidewalkMinX - innerGutterW,
      P.sidewalkMaxX + innerGutterW,
      P.sidewalkMinZ - innerGutterW,
      P.sidewalkMaxZ + innerGutterW,
      ROAD_TOP_Y + 0.004,
      true,
    );
    appendMiteredGutterRing(
      gutterPos,
      gutterUv,
      P.roadOuterMinX + outerGutterW,
      P.roadOuterMaxX - outerGutterW,
      P.roadOuterMinZ + outerGutterW,
      P.roadOuterMaxZ - outerGutterW,
      P.roadOuterMinX,
      P.roadOuterMaxX,
      P.roadOuterMinZ,
      P.roadOuterMaxZ,
      ROAD_TOP_Y + 0.004,
      false,
    );

    const gutterGeo = new THREE.BufferGeometry();
    gutterGeo.setAttribute('position', new THREE.Float32BufferAttribute(gutterPos, 3));
    gutterGeo.setAttribute('uv', new THREE.Float32BufferAttribute(gutterUv, 2));
    gutterGeo.computeVertexNormals();
    disposables.push(gutterGeo);

    const gutterTex = this.createGutterShadowTexture(disposables);
    const gutterMat = new THREE.MeshBasicMaterial({
      map: gutterTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    disposables.push(gutterMat);

    const gutterMesh = new THREE.Mesh(gutterGeo, gutterMat);
    gutterMesh.name = 'RoadCurbGutters';
    roadGroup.add(gutterMesh);

    // 3. Worn chalky dashed center lane markings around all 4 straight segments + curved corners (1 InstancedMesh)
    const dashTex = this.createRoadDashTexture(disposables);
    const dashMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: dashTex,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    disposables.push(dashMat);

    interface DashSpec {
      x: number;
      z: number;
      rotY: number;
      length: number;
    }
    const dashes: DashSpec[] = [];

    const roadHalfW = 2.6;
    const centerMinX = P.sidewalkMinX - roadHalfW; // -17.4
    const centerMaxX = P.sidewalkMaxX + roadHalfW; // 19.2
    const centerMinZ = P.sidewalkMinZ - roadHalfW; // -23.4
    const centerMaxZ = P.sidewalkMaxZ + roadHalfW; // 6.55
    const cornerR = roadHalfW;

    const addStraightDashes = (
      start: number,
      end: number,
      fixed: number,
      alongX: boolean,
    ): void => {
      const span = end - start;
      const targetPitch = 3.05;
      const count = Math.max(2, Math.round(span / targetPitch));
      const step = span / count;
      for (let i = 0; i < count; i++) {
        const pos = start + (i + 0.5) * step;
        if (alongX) {
          dashes.push({ x: pos, z: fixed, rotY: 0, length: 1.42 });
        } else {
          dashes.push({ x: fixed, z: pos, rotY: Math.PI * 0.5, length: 1.42 });
        }
      }
    };

    // Straight segments leave space for corner bend arcs
    addStraightDashes(centerMinX + cornerR, centerMaxX - cornerR, centerMaxZ, true); // Front
    addStraightDashes(centerMinX + cornerR, centerMaxX - cornerR, centerMinZ, true); // Back
    addStraightDashes(centerMinZ + cornerR, centerMaxZ - cornerR, centerMinX, false); // Left
    addStraightDashes(centerMinZ + cornerR, centerMaxZ - cornerR, centerMaxX, false); // Right

    // 3 short guiding dashes curving smoothly around each of the 4 rounded corners
    const corners: readonly [number, number, number, number][] = [
      [P.sidewalkMinX, P.sidewalkMaxZ, Math.PI * 0.5, Math.PI], // front-left
      [P.sidewalkMaxX, P.sidewalkMaxZ, 0, Math.PI * 0.5], // front-right
      [P.sidewalkMaxX, P.sidewalkMinZ, -Math.PI * 0.5, 0], // back-right
      [P.sidewalkMinX, P.sidewalkMinZ, Math.PI, Math.PI * 1.5], // back-left
    ];
    for (const [cx, cz, a0, a1] of corners) {
      const steps = 3;
      for (let i = 0; i < steps; i++) {
        const theta = a0 + ((i + 0.5) / steps) * (a1 - a0);
        const dx = cx + Math.cos(theta) * cornerR;
        const dz = cz + Math.sin(theta) * cornerR;
        // Tangent vector to (cos(theta), sin(theta)) is (-sin(theta), cos(theta))
        const tx = -Math.sin(theta);
        const tz = Math.cos(theta);
        dashes.push({ x: dx, z: dz, rotY: Math.atan2(-tz, tx), length: 0.78 });
      }
    }

    const dashGeo = new THREE.PlaneGeometry(1, 0.14);
    dashGeo.rotateX(-Math.PI / 2);
    disposables.push(dashGeo);

    const dashMesh = new THREE.InstancedMesh(dashGeo, dashMat, dashes.length);
    dashMesh.name = 'RoadCenterDashes';
    dashMesh.receiveShadow = true;
    dashMesh.castShadow = false;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const rand = mulberry32(7301);
    const dashPalette = [PALETTE.roadDash, '#b9a687', '#d0bfa1', '#a9977a'];

    for (let i = 0; i < dashes.length; i++) {
      const d = dashes[i];
      dummy.position.set(d.x, ROAD_TOP_Y + 0.006, d.z);
      dummy.rotation.set(0, d.rotY, 0);
      dummy.scale.set(d.length, 1, 1);
      dummy.updateMatrix();
      dashMesh.setMatrixAt(i, dummy.matrix);
      color.set(dashPalette[Math.floor(rand() * dashPalette.length)]);
      dashMesh.setColorAt(i, color);
    }
    dashMesh.instanceMatrix.needsUpdate = true;
    if (dashMesh.instanceColor) dashMesh.instanceColor.needsUpdate = true;
    roadGroup.add(dashMesh);

    group.add(roadGroup);
  }

  private buildCurbstones(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const curbGroup = new THREE.Group();
    curbGroup.name = 'PerimeterCurbstones';

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    disposables.push(unitBox);

    const backingMat = this.materials.createGouache('curb-backing-mat', {
      color: '#695244',
      roughness: 0.96,
      shadowTint: PALETTE.streetDeepShadow,
      shadowStrength: 0.65,
    });

    const blockMat = this.materials.createGouache('curb-block-mat', {
      color: '#ffffff',
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.012,
      roughness: 0.93,
      shadowTint: PALETTE.streetMidShadow,
      shadowStrength: 0.56,
    });

    interface BlockSpec {
      x: number;
      y: number;
      z: number;
      sx: number;
      sy: number;
      sz: number;
    }
    const blocks: BlockSpec[] = [];
    const backingSpecs: BlockSpec[] = [];

    const pushPerimeterCurb = (
      x0: number,
      x1: number,
      z0: number,
      z1: number,
      width: number,
      yBot: number,
      yTop: number,
      growOutward: boolean,
    ): void => {
      const h = yTop - yBot;
      const yc = (yTop + yBot) * 0.5;
      const sign = growOutward ? 1 : -1;

      const fx0 = growOutward ? x0 - width : x0;
      const fx1 = growOutward ? x1 + width : x1;
      const fz0 = growOutward ? z0 - width : z0;
      const fz1 = growOutward ? z1 + width : z1;

      // Non-overlapping continuous mortar backing strips recessed slightly below cap blocks
      const backH = h - 0.008;
      const backY = yBot + backH * 0.5;
      const midX = (x0 + x1) * 0.5;
      const midZ = (z0 + z1) * 0.5;
      const fullW = fx1 - fx0;
      const innerSpanZ = fz1 - fz0 - width * 2;

      backingSpecs.push(
        { x: midX, y: backY, z: z1 + sign * width * 0.5, sx: fullW, sy: backH, sz: width }, // front
        { x: midX, y: backY, z: z0 - sign * width * 0.5, sx: fullW, sy: backH, sz: width }, // back
        { x: x0 - sign * width * 0.5, y: backY, z: midZ, sx: width, sy: backH, sz: innerSpanZ }, // left
        { x: x1 + sign * width * 0.5, y: backY, z: midZ, sx: width, sy: backH, sz: innerSpanZ }, // right
      );

      // Segmented stone cap blocks with crisp tiny 0.03m mortar joints
      const capW = width + 0.02;
      const gap = 0.035;
      const placeSpan = (
        start: number,
        end: number,
        fixed: number,
        alongX: boolean,
      ): void => {
        const span = end - start;
        const count = Math.max(4, Math.round(span / 0.92));
        const pitch = span / count;
        const len = pitch - gap;
        for (let i = 0; i < count; i++) {
          const c = start + (i + 0.5) * pitch;
          if (alongX) {
            blocks.push({ x: c, y: yc, z: fixed, sx: len, sy: h, sz: capW });
          } else {
            blocks.push({ x: fixed, y: yc, z: c, sx: capW, sy: h, sz: len });
          }
        }
      };

      const ix0 = growOutward ? x0 : x0 + width;
      const ix1 = growOutward ? x1 : x1 - width;
      const iz0 = growOutward ? z0 : z0 + width;
      const iz1 = growOutward ? z1 : z1 - width;

      // Corner cap blocks (4 solid corners)
      const cxOff = sign * width * 0.5;
      const czOff = sign * width * 0.5;
      blocks.push(
        { x: x0 - cxOff, y: yc, z: z1 + czOff, sx: capW, sy: h, sz: capW },
        { x: x1 + cxOff, y: yc, z: z1 + czOff, sx: capW, sy: h, sz: capW },
        { x: x0 - cxOff, y: yc, z: z0 - czOff, sx: capW, sy: h, sz: capW },
        { x: x1 + cxOff, y: yc, z: z0 - czOff, sx: capW, sy: h, sz: capW },
      );

      placeSpan(ix0 + 0.02, ix1 - 0.02, z1 + czOff, true); // front
      placeSpan(ix0 + 0.02, ix1 - 0.02, z0 - czOff, true); // back
      placeSpan(iz0 + 0.02, iz1 - 0.02, x0 - cxOff, false); // left
      placeSpan(iz0 + 0.02, iz1 - 0.02, x1 + cxOff, false); // right
    };

    // Inner sidewalk curbstone: height 0.06, top y = 0.03, bottom y = -0.03 (grows inward from sidewalk edge)
    pushPerimeterCurb(
      P.sidewalkMinX,
      P.sidewalkMaxX,
      P.sidewalkMinZ,
      P.sidewalkMaxZ,
      0.2,
      -0.03,
      0.03,
      false,
    );

    // Outer road edge curbstone: top y = 0.056 framing outer apron edge (grows outward into apron)
    pushPerimeterCurb(
      P.roadOuterMinX,
      P.roadOuterMaxX,
      P.roadOuterMinZ,
      P.roadOuterMaxZ,
      0.22,
      -0.03,
      0.056,
      true,
    );

    const backingInst = new THREE.InstancedMesh(unitBox, backingMat, backingSpecs.length);
    backingInst.name = 'CurbBackingStrips';
    backingInst.receiveShadow = true;
    backingInst.castShadow = false;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < backingSpecs.length; i++) {
      const b = backingSpecs[i];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      backingInst.setMatrixAt(i, dummy.matrix);
    }
    backingInst.instanceMatrix.needsUpdate = true;
    curbGroup.add(backingInst);

    const blockInst = new THREE.InstancedMesh(unitBox, blockMat, blocks.length);
    blockInst.name = 'SegmentedCurbStones';
    blockInst.receiveShadow = true;
    blockInst.castShadow = true;

    const rand = mulberry32(5512);
    const color = new THREE.Color();
    const stonePalette = [PALETTE.curbStone, '#9d795c', '#7c5d48', '#ab8668', '#866b58'];
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      blockInst.setMatrixAt(i, dummy.matrix);

      color.set(stonePalette[Math.floor(rand() * stonePalette.length)]);
      blockInst.setColorAt(i, color);
    }
    blockInst.instanceMatrix.needsUpdate = true;
    if (blockInst.instanceColor) blockInst.instanceColor.needsUpdate = true;
    curbGroup.add(blockInst);

    group.add(curbGroup);
  }

  private buildOuterApronAndPlinth(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const plinthGroup = new THREE.Group();
    plinthGroup.name = 'DioramaOuterApronAndPlinth';

    // Outer narrow sandstone/ochre border apron top at y = 0.04 (tucked cleanly under the outer curbstone)
    const apronMat = this.materials.createGouache('outer-apron-mat', {
      color: '#8f725c',
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.014,
      roughness: 0.96,
      shadowTint: PALETTE.streetDeepShadow,
      shadowStrength: 0.54,
      flatShading: false,
    });

    const apronGeo = buildHollowRectGeometry(
      P.slabMinX,
      P.slabMaxX,
      P.slabMinZ,
      P.slabMaxZ,
      P.roadOuterMinX - 0.2,
      P.roadOuterMaxX + 0.2,
      P.roadOuterMinZ - 0.2,
      P.roadOuterMaxZ + 0.2,
      APRON_TOP_Y,
      1 / 6.0,
    );
    disposables.push(apronGeo);

    const apronMesh = new THREE.Mesh(apronGeo, apronMat);
    apronMesh.name = 'OuterBorderApron';
    apronMesh.receiveShadow = true;
    apronMesh.castShadow = false;
    plinthGroup.add(apronMesh);

    const stoneRimMat = this.materials.createGouache('plinth-stone-rim', {
      color: '#4f4640',
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.015,
      roughness: 0.94,
      shadowTint: '#1c242c',
      shadowStrength: 0.6,
    });
    const stratumMat = this.materials.createGouache('plinth-stratum-band', {
      color: '#623f30',
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.018,
      roughness: 0.96,
      shadowTint: '#1d1f26',
      shadowStrength: 0.65,
    });
    const earthCoreMat = this.materials.createGouache('plinth-earth-core', {
      color: '#2e2521',
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.02,
      roughness: 0.97,
      shadowTint: '#141b22',
      shadowStrength: 0.72,
    });
    const basaltFootMat = this.materials.createGouache('plinth-basalt-foot', {
      color: '#1b1d22',
      roughness: 0.92,
      shadowTint: '#10161e',
      shadowStrength: 0.75,
    });

    // Outward-wound tapered frustum skirt tier between yTop and yBot
    const addTaperedTier = (
      name: string,
      topW: number,
      topD: number,
      botW: number,
      botD: number,
      yTop: number,
      yBot: number,
      mat: THREE.Material,
      includeBottomCap: boolean,
    ): void => {
      const htx = topW * 0.5;
      const htz = topD * 0.5;
      const hbx = botW * 0.5;
      const hbz = botD * 0.5;

      const verts: number[] = [
        // +Z front face (outward normal +Z)
        -htx, yTop, htz, -hbx, yBot, hbz, hbx, yBot, hbz,
        -htx, yTop, htz, hbx, yBot, hbz, htx, yTop, htz,
        // +X right face (outward normal +X)
        htx, yTop, htz, hbx, yBot, hbz, hbx, yBot, -hbz,
        htx, yTop, htz, hbx, yBot, -hbz, htx, yTop, -htz,
        // -Z back face (outward normal -Z)
        htx, yTop, -htz, hbx, yBot, -hbz, -hbx, yBot, -hbz,
        htx, yTop, -htz, -hbx, yBot, -hbz, -htx, yTop, -htz,
        // -X left face (outward normal -X)
        -htx, yTop, -htz, -hbx, yBot, -hbz, -hbx, yBot, hbz,
        -htx, yTop, -htz, -hbx, yBot, hbz, -htx, yTop, htz,
      ];

      if (includeBottomCap) {
        // -Y bottom cap (outward normal -Y)
        verts.push(
          -hbx, yBot, hbz, -hbx, yBot, -hbz, hbx, yBot, -hbz,
          -hbx, yBot, hbz, hbx, yBot, -hbz, hbx, yBot, hbz,
        );
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geo.computeVertexNormals();
      disposables.push(geo);

      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = name;
      mesh.position.set(SLAB_CENTER_X, 0, SLAB_CENTER_Z);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      plinthGroup.add(mesh);
    };

    // Tier 1: beveled stone rim flush with outer apron top (y = 0.04 down to -0.18)
    addTaperedTier(
      'PlinthStoneBevel',
      SLAB_WIDTH,
      SLAB_DEPTH,
      SLAB_WIDTH + 0.34,
      SLAB_DEPTH + 0.34,
      APRON_TOP_Y,
      -0.18,
      stoneRimMat,
      false,
    );

    // Crisp dark thin reveal molding ring between stone rim and terracotta stratum
    const trimGeo = new THREE.BoxGeometry(SLAB_WIDTH + 0.42, 0.045, SLAB_DEPTH + 0.42);
    disposables.push(trimGeo);
    const trimMesh = new THREE.Mesh(trimGeo, basaltFootMat);
    trimMesh.position.set(SLAB_CENTER_X, -0.18, SLAB_CENTER_Z);
    trimMesh.receiveShadow = true;
    plinthGroup.add(trimMesh);

    // Tier 2: terracotta earthen cutaway stratum (-0.18 down to -0.46)
    addTaperedTier(
      'PlinthEarthStratum',
      SLAB_WIDTH + 0.34,
      SLAB_DEPTH + 0.34,
      SLAB_WIDTH + 0.46,
      SLAB_DEPTH + 0.46,
      -0.18,
      -0.46,
      stratumMat,
      false,
    );

    // Tier 3: deep earth/stone cutaway core (-0.46 down to -1.02)
    addTaperedTier(
      'PlinthEarthCore',
      SLAB_WIDTH + 0.46,
      SLAB_DEPTH + 0.46,
      SLAB_WIDTH + 0.64,
      SLAB_DEPTH + 0.64,
      -0.46,
      -1.02,
      earthCoreMat,
      false,
    );

    // Stepped basalt ledge molding cap between earth core and foot
    const ledgeGeo = new THREE.BoxGeometry(SLAB_WIDTH + 0.84, 0.045, SLAB_DEPTH + 0.84);
    disposables.push(ledgeGeo);
    const ledgeMesh = new THREE.Mesh(ledgeGeo, basaltFootMat);
    ledgeMesh.position.set(SLAB_CENTER_X, -1.02, SLAB_CENTER_Z);
    ledgeMesh.receiveShadow = true;
    plinthGroup.add(ledgeMesh);

    // Tier 4: museum-style dark basalt stepped foot molding (-1.02 down to -1.25) with closed bottom cap
    addTaperedTier(
      'PlinthBasaltFoot',
      SLAB_WIDTH + 0.8,
      SLAB_DEPTH + 0.8,
      SLAB_WIDTH + 0.96,
      SLAB_DEPTH + 0.96,
      -1.02,
      PLINTH_BOTTOM_Y,
      basaltFootMat,
      true,
    );

    group.add(plinthGroup);
  }

  private buildSidewalkDetails(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const detailGroup = new THREE.Group();
    detailGroup.name = 'SidewalkDetails';

    const slabMat = this.materials.createGouache('sidewalk-slab-mat', {
      color: '#bf956e',
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.012,
      roughness: 0.96,
      shadowTint: PALETTE.pavementShadowStripe,
      shadowStrength: 0.55,
    });

    const coolSlabMat = this.materials.createGouache('sidewalk-slab-cool', {
      color: '#a98569',
      roughness: 0.95,
      shadowTint: PALETTE.streetMidShadow,
      shadowStrength: 0.58,
    });

    const curbStoneMat = this.materials.createGouache('curb-stone-mat', {
      color: '#ffffff',
      roughness: 0.95,
      shadowTint: PALETTE.streetDeepShadow,
      shadowStrength: 0.62,
    });

    const slabSpecs: readonly [number, number, number, number, number, boolean][] = [
      // Front Lal Dukaan storefront slabs (faithful to original Painting View!)
      [-4.1, 0.86, 1.35, 0.02, 0.44, false],
      [-2.8, 1.12, 1.15, 0.018, 0.38, true],
      [-1.55, 1.24, 1.08, 0.018, 0.36, false],
      [0.32, 0.88, 0.92, 0.022, 0.42, true],
      [1.36, 0.84, 1.12, 0.02, 0.4, false],
      [2.52, 0.86, 1.05, 0.02, 0.38, false],
      [3.68, 0.84, 1.18, 0.02, 0.42, true],
      [4.95, 0.92, 1.25, 0.018, 0.46, false],
      [-6.1, 1.34, 1.3, 0.022, 0.48, true],
      [-7.45, 1.28, 1.25, 0.022, 0.44, false],
      [6.1, 1.18, 1.1, 0.018, 0.42, true],
      // Back Peeli Dukaan storefront slabs
      [-1.8, -18.2, 1.22, 0.02, 0.44, true],
      [0.45, -18.35, 1.18, 0.018, 0.42, false],
      [2.45, -18.22, 1.28, 0.02, 0.44, true],
      [4.6, -18.35, 1.15, 0.018, 0.42, false],
      // Left & right side market lane slabs
      [-13.85, -4.5, 0.46, 0.018, 1.24, false],
      [-13.9, -9.6, 0.44, 0.018, 1.18, true],
      [15.45, -3.4, 0.44, 0.018, 1.22, true],
      [15.5, -8.2, 0.46, 0.018, 1.28, false],
    ];

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    disposables.push(unitBox);

    for (let i = 0; i < slabSpecs.length; i++) {
      const [x, z, w, h, d, cool] = slabSpecs[i];
      const m = new THREE.Mesh(unitBox, cool ? coolSlabMat : slabMat);
      m.position.set(x, h * 0.5, z);
      m.scale.set(w, h, d);
      m.rotation.y = (i % 3 - 1) * 0.025;
      m.receiveShadow = true;
      m.castShadow = false;
      detailGroup.add(m);
    }

    // Scattered painted curb pebbles along storefront & rear/side edges (1 InstancedMesh)
    const rand = mulberry32(4207);
    const pebbleGeo = new THREE.DodecahedronGeometry(1, 0);
    disposables.push(pebbleGeo);

    const pebbleCount = 52;
    const pebbleMesh = new THREE.InstancedMesh(pebbleGeo, curbStoneMat, pebbleCount);
    pebbleMesh.name = 'CurbPebbles';
    pebbleMesh.receiveShadow = true;
    pebbleMesh.castShadow = true;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const stonePalette = ['#8c6950', '#9f7c60', '#70584b', '#ad8a6d'];

    for (let i = 0; i < pebbleCount; i++) {
      let px = 0;
      let pz = 0;
      if (i < 16) {
        px = -9.2 + rand() * 14.8;
        pz = 0.72 + rand() * 0.48;
      } else if (i < 34) {
        px = -6.8 + rand() * 13.6;
        pz = 1.2 + rand() * 1.55;
      } else if (i < 44) {
        // Back Peeli Dukaan sunlit dust pebbles
        px = -6.5 + rand() * 14.0;
        pz = -20.2 + rand() * 2.1;
      } else {
        // Left & right side market edges
        const onRight = i % 2 === 0;
        px = onRight ? 14.3 + rand() * 1.8 : -14.3 + rand() * 1.8;
        pz = -16.0 + rand() * 16.0;
      }
      const sx = 0.045 + rand() * 0.075;
      const sy = 0.022 + rand() * 0.035;
      const sz = 0.04 + rand() * 0.068;
      dummy.position.set(px, sy * 0.42, pz);
      dummy.rotation.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.4);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      pebbleMesh.setMatrixAt(i, dummy.matrix);

      color.set(stonePalette[Math.floor(rand() * stonePalette.length)]);
      pebbleMesh.setColorAt(i, color);
    }
    pebbleMesh.instanceMatrix.needsUpdate = true;
    if (pebbleMesh.instanceColor) pebbleMesh.instanceColor.needsUpdate = true;
    detailGroup.add(pebbleMesh);

    // Faint sunlit dust strips across storefront & rear Peeli Dukaan walkway
    const dustMat = new THREE.MeshBasicMaterial({
      color: PALETTE.pavementLight,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    });
    disposables.push(dustMat);

    const dustStripGeo = new THREE.PlaneGeometry(1, 1);
    dustStripGeo.rotateX(-Math.PI / 2);
    disposables.push(dustStripGeo);

    const dustSpecs: readonly [number, number, number, number][] = [
      [-1.5, 1.58, 7.6, 0.38],
      [2.2, 2.52, 6.2, 0.26],
      [-5.1, 2.42, 4.4, 0.3],
      [0.6, 1.04, 5.4, 0.24],
      [4.2, 2.18, 3.8, 0.22],
      [-0.2, 2.86, 8.8, 0.16],
      [1.2, -19.2, 9.2, 0.34],
      [-2.4, -18.5, 5.6, 0.28],
    ];
    for (const [x, z, w, d] of dustSpecs) {
      const strip = new THREE.Mesh(dustStripGeo, dustMat);
      strip.position.set(x, 0.004, z);
      strip.scale.set(w, 1, d);
      detailGroup.add(strip);
    }

    group.add(detailGroup);
  }

  private buildCornerStreetlamps(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const lampsGroup = new THREE.Group();
    lampsGroup.name = 'CornerStreetlamps';

    // Exact 4 outer sidewalk corners facing diagonally outward over the road bends
    const placements: readonly { x: number; z: number; rotY: number }[] = [
      { x: -14.2, z: 3.35, rotY: -Math.PI * 0.75 }, // front-left
      { x: 16.0, z: 3.35, rotY: -Math.PI * 0.25 }, // front-right
      { x: -14.2, z: -20.2, rotY: Math.PI * 0.75 }, // back-left
      { x: 16.0, z: -20.2, rotY: Math.PI * 0.25 }, // back-right
    ];
    const count = placements.length;

    const ironMat = this.materials.createGouache('lamp-iron-mat', {
      color: PALETTE.lampIron,
      roughness: 0.6,
      metalness: 0.42,
      shadowTint: '#111820',
      shadowStrength: 0.62,
    });

    const lanternGlassMat = new THREE.MeshStandardMaterial({
      color: PALETTE.lampGlow,
      emissive: '#ffcf6e',
      emissiveIntensity: 1.35,
      roughness: 0.28,
      metalness: 0.0,
      transparent: true,
      opacity: 0.92,
    });
    disposables.push(lanternGlassMat);

    const bulbCoreMat = new THREE.MeshBasicMaterial({ color: '#fff3cc' });
    disposables.push(bulbCoreMat);

    const makeLampPart = (
      name: string,
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      lx: number,
      ly: number,
      lz: number,
      rx = 0,
      castShadow = true,
    ): void => {
      disposables.push(geo);
      const inst = new THREE.InstancedMesh(geo, mat, count);
      inst.name = name;
      inst.castShadow = castShadow;
      inst.receiveShadow = castShadow;

      const parentDummy = new THREE.Object3D();
      const localMat = new THREE.Matrix4().compose(
        new THREE.Vector3(lx, ly, lz),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)),
        new THREE.Vector3(1, 1, 1),
      );
      const finalMat = new THREE.Matrix4();

      for (let i = 0; i < count; i++) {
        const p = placements[i];
        parentDummy.position.set(p.x, 0, p.z);
        parentDummy.rotation.set(0, p.rotY, 0);
        parentDummy.scale.set(1, 1, 1);
        parentDummy.updateMatrix();
        finalMat.multiplyMatrices(parentDummy.matrix, localMat);
        inst.setMatrixAt(i, finalMat);
      }
      inst.instanceMatrix.needsUpdate = true;
      lampsGroup.add(inst);
    };

    // Cast-iron plinth base, fluted lower pedestal, collar rings, tapered shaft & top finial
    makeLampPart('LampPlinth', new THREE.CylinderGeometry(0.145, 0.2, 0.18, 8), ironMat, 0, 0.09, 0);
    makeLampPart('LampPedestal', new THREE.CylinderGeometry(0.092, 0.128, 0.58, 8), ironMat, 0, 0.47, 0);
    makeLampPart('LampLowerCollar', new THREE.CylinderGeometry(0.115, 0.115, 0.06, 10), ironMat, 0, 0.77, 0);
    makeLampPart('LampMidRing', new THREE.TorusGeometry(0.068, 0.017, 6, 12), ironMat, 0, 2.58, 0, Math.PI * 0.5);
    makeLampPart('LampShaft', new THREE.CylinderGeometry(0.04, 0.07, 2.86, 8), ironMat, 0, 2.2, 0);
    makeLampPart('LampFinial', new THREE.ConeGeometry(0.056, 0.22, 8), ironMat, 0, 3.74, 0);

    // Graceful curved gooseneck arm & diagonal scroll brace
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 3.46, 0),
      new THREE.Vector3(0.16, 3.92, 0),
      new THREE.Vector3(0.45, 4.08, 0),
      new THREE.Vector3(0.65, 3.95, 0),
      new THREE.Vector3(0.66, 3.72, 0),
    ]);
    makeLampPart('LampArm', new THREE.TubeGeometry(armCurve, 14, 0.028, 6, false), ironMat, 0, 0, 0);

    const braceCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.03, 3.12, 0),
      new THREE.Vector3(0.22, 3.38, 0),
      new THREE.Vector3(0.38, 3.95, 0),
    ]);
    makeLampPart('LampBrace', new THREE.TubeGeometry(braceCurve, 10, 0.018, 5, false), ironMat, 0, 0, 0);

    // Hanging hexagonal lantern cap, brim, bottom drop cup, glowing amber glass & filament core
    const lx = 0.66;
    makeLampPart('LanternCap', new THREE.ConeGeometry(0.195, 0.16, 6), ironMat, lx, 3.65, 0);
    makeLampPart('LanternRim', new THREE.CylinderGeometry(0.175, 0.155, 0.034, 6), ironMat, lx, 3.555, 0);
    makeLampPart('LanternBasePan', new THREE.ConeGeometry(0.105, 0.095, 6), ironMat, lx, 3.225, 0, Math.PI);
    makeLampPart('LanternGlass', new THREE.CylinderGeometry(0.132, 0.092, 0.27, 6), lanternGlassMat, lx, 3.405, 0, 0, false);
    makeLampPart('LanternBulb', new THREE.SphereGeometry(0.052, 8, 6), bulbCoreMat, lx, 3.435, 0, 0, false);

    // 6 thin cast-iron cage struts per hexagonal lantern (single InstancedMesh of 24 bars)
    const strutGeo = new THREE.CylinderGeometry(0.0085, 0.007, 0.285, 4);
    disposables.push(strutGeo);
    const struts = new THREE.InstancedMesh(strutGeo, ironMat, count * 6);
    struts.name = 'LanternCageStruts';
    struts.castShadow = false;
    struts.receiveShadow = false;

    const parentDummy = new THREE.Object3D();
    const strutLocal = new THREE.Object3D();
    const strutMat = new THREE.Matrix4();
    let si = 0;
    for (const p of placements) {
      parentDummy.position.set(p.x, 0, p.z);
      parentDummy.rotation.set(0, p.rotY, 0);
      parentDummy.scale.set(1, 1, 1);
      parentDummy.updateMatrix();
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2;
        const r = 0.118;
        // Match Three.js CylinderGeometry(6) vertex angles: (sin(a), cos(a))
        const vx = Math.sin(ang);
        const vz = Math.cos(ang);
        strutLocal.position.set(lx + vx * r, 3.41, vz * r);
        strutLocal.rotation.set(vz * 0.145, 0, -vx * 0.145);
        strutLocal.scale.set(1, 1, 1);
        strutLocal.updateMatrix();
        strutMat.multiplyMatrices(parentDummy.matrix, strutLocal.matrix);
        struts.setMatrixAt(si++, strutMat);
      }
    }
    struts.instanceMatrix.needsUpdate = true;
    lampsGroup.add(struts);

    // Subtle soft warm halo puff around each hanging lantern (1 Points draw call, no PointLights!)
    const haloPos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const p = placements[i];
      haloPos[i * 3] = p.x + Math.cos(-p.rotY) * lx;
      haloPos[i * 3 + 1] = 3.42;
      haloPos[i * 3 + 2] = p.z + Math.sin(-p.rotY) * lx;
    }
    const haloGeo = new THREE.BufferGeometry();
    haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPos, 3));
    disposables.push(haloGeo);

    const haloMat = new THREE.PointsMaterial({
      color: PALETTE.lampGlow,
      map: this.materials.textures.getSoftPuff(),
      size: 1.45,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    disposables.push(haloMat);

    const halos = new THREE.Points(haloGeo, haloMat);
    halos.name = 'LanternWarmHalos';
    lampsGroup.add(halos);

    group.add(lampsGroup);
  }

  private buildOuterBollardsAndPlanters(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const outerProps = new THREE.Group();
    outerProps.name = 'OuterCornerProps';

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    // --- 1. Low octagonal stone curb bollards positioned strictly outside walkBounds ---
    const bollardPts: [number, number][] = [];
    const bOffset = 0.85; // 0.85m outside roadOuter -> cleanly past walkBounds on all 4 sides
    const bxMin = P.roadOuterMinX - bOffset; // -20.85
    const bxMax = P.roadOuterMaxX + bOffset; // 22.65
    const bzMin = P.roadOuterMinZ - bOffset; // -26.85
    const bzMax = P.roadOuterMaxZ + bOffset; // 10.0

    // Pairs framing each outer road bend (keeps straight front/back camera sightlines uncluttered)
    for (const d of [2.1, 4.4, 7.0]) {
      // Front & Back edges near left & right corners
      bollardPts.push([bxMin + d, bzMax], [bxMax - d, bzMax]);
      bollardPts.push([bxMin + d, bzMin], [bxMax - d, bzMin]);
      // Left & Right edges near front & back corners
      bollardPts.push([bxMin, bzMax - d], [bxMin, bzMin + d]);
      bollardPts.push([bxMax, bzMax - d], [bxMax, bzMin + d]);
    }
    // Mid-side flank bollards on long left/right edges
    bollardPts.push([bxMin, -12.2], [bxMin, -4.6], [bxMax, -12.2], [bxMax, -4.6]);

    const bollardShaftGeo = new THREE.CylinderGeometry(0.095, 0.12, 0.44, 8);
    const bollardBandGeo = new THREE.CylinderGeometry(0.104, 0.107, 0.085, 8);
    const bollardCapGeo = new THREE.SphereGeometry(0.096, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55);
    disposables.push(bollardShaftGeo, bollardBandGeo, bollardCapGeo);

    const bollardMat = this.materials.createGouache('bollard-stone-mat', {
      color: '#d2b494',
      roughness: 0.94,
      shadowTint: PALETTE.streetDeepShadow,
      shadowStrength: 0.58,
    });
    const bollardBandMat = this.materials.createGouache('bollard-band-mat', {
      color: '#ffffff',
      roughness: 0.9,
      shadowTint: '#1f2832',
      shadowStrength: 0.5,
    });

    const shaftInst = new THREE.InstancedMesh(bollardShaftGeo, bollardMat, bollardPts.length);
    const bandInst = new THREE.InstancedMesh(bollardBandGeo, bollardBandMat, bollardPts.length);
    const capInst = new THREE.InstancedMesh(bollardCapGeo, bollardMat, bollardPts.length);
    shaftInst.name = 'CornerBollardShafts';
    bandInst.name = 'CornerBollardBands';
    capInst.name = 'CornerBollardCaps';
    shaftInst.castShadow = true;
    shaftInst.receiveShadow = true;
    bandInst.castShadow = false;
    bandInst.receiveShadow = true;
    capInst.castShadow = true;
    capInst.receiveShadow = true;

    const bandPalette = [PALETTE.roadDash, PALETTE.yellowShopSunlit, PALETTE.redBrickPatch];
    for (let i = 0; i < bollardPts.length; i++) {
      const [x, z] = bollardPts[i];
      dummy.position.set(x, APRON_TOP_Y + 0.22, z);
      dummy.rotation.set(0, (i % 4) * 0.2, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      shaftInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, APRON_TOP_Y + 0.34, z);
      dummy.updateMatrix();
      bandInst.setMatrixAt(i, dummy.matrix);
      color.set(bandPalette[i % bandPalette.length]);
      bandInst.setColorAt(i, color);

      dummy.position.set(x, APRON_TOP_Y + 0.43, z);
      dummy.scale.set(1, 0.72, 1);
      dummy.updateMatrix();
      capInst.setMatrixAt(i, dummy.matrix);
    }
    shaftInst.instanceMatrix.needsUpdate = true;
    bandInst.instanceMatrix.needsUpdate = true;
    if (bandInst.instanceColor) bandInst.instanceColor.needsUpdate = true;
    capInst.instanceMatrix.needsUpdate = true;
    outerProps.add(shaftInst, bandInst, capInst);

    // --- 2. Outer terracotta corner planters with lush low shrubs & marigold pops ---
    const planterSpecs: readonly [number, number, number][] = [
      // 4 hero corners (centered on the outer border apron)
      [P.slabMinX + 1.15, P.slabMaxZ - 1.15, 1.0],
      [P.slabMaxX - 1.15, P.slabMaxZ - 1.15, 1.0],
      [P.slabMinX + 1.15, P.slabMinZ + 1.15, 1.0],
      [P.slabMaxX - 1.15, P.slabMinZ + 1.15, 1.0],
      // 4 subtle smaller planters flanking mid side edges
      [P.slabMinX + 1.15, -8.4, 0.78],
      [P.slabMaxX - 1.15, -8.4, 0.78],
      [-5.6, P.slabMinZ + 1.1, 0.72],
      [7.4, P.slabMinZ + 1.1, 0.72],
    ];

    const potGeo = new THREE.CylinderGeometry(0.46, 0.33, 0.48, 8);
    const rimGeo = new THREE.CylinderGeometry(0.51, 0.48, 0.09, 8);
    const soilGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.04, 8);
    const leafPuffGeo = new THREE.DodecahedronGeometry(0.32, 0);
    const flowerGeo = new THREE.DodecahedronGeometry(0.068, 0);
    disposables.push(potGeo, rimGeo, soilGeo, leafPuffGeo, flowerGeo);

    const terracottaMat = this.materials.createGouache('planter-terracotta', {
      color: '#b85b3d',
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.015,
      roughness: 0.92,
      shadowTint: '#4f2018',
      shadowStrength: 0.58,
    });
    const soilMat = this.materials.createGouache('planter-soil', {
      color: '#342419',
      roughness: 0.98,
      shadowTint: '#16110e',
      shadowStrength: 0.6,
    });
    const foliageMat = this.materials.createGouache('planter-foliage', {
      color: '#ffffff',
      roughness: 0.93,
      shadowTint: PALETTE.shrubDark,
      shadowStrength: 0.62,
    });
    const marigoldMat = this.materials.createGouache('planter-marigold', {
      color: '#ffffff',
      roughness: 0.88,
      shadowTint: '#8a3912',
      shadowStrength: 0.45,
    });

    const pCount = planterSpecs.length;
    const potInst = new THREE.InstancedMesh(potGeo, terracottaMat, pCount);
    const rimInst = new THREE.InstancedMesh(rimGeo, terracottaMat, pCount);
    const soilInst = new THREE.InstancedMesh(soilGeo, soilMat, pCount);
    const puffInst = new THREE.InstancedMesh(leafPuffGeo, foliageMat, pCount * 3);
    const flowerInst = new THREE.InstancedMesh(flowerGeo, marigoldMat, pCount * 5);

    potInst.name = 'OuterPlanterPots';
    rimInst.name = 'OuterPlanterRims';
    soilInst.name = 'OuterPlanterSoil';
    puffInst.name = 'OuterPlanterShrubs';
    flowerInst.name = 'OuterPlanterMarigolds';

    for (const m of [potInst, rimInst, puffInst]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    soilInst.receiveShadow = true;
    soilInst.castShadow = false;
    flowerInst.receiveShadow = true;
    flowerInst.castShadow = false;

    const rand = mulberry32(8842);
    const leafColors = [PALETTE.shrubLit, PALETTE.bananaMid, PALETTE.palmLit, PALETTE.bananaLit];
    const marigoldColors = [PALETTE.marigoldOrange, PALETTE.marigoldGold];

    let puffIdx = 0;
    let flwIdx = 0;
    for (let i = 0; i < pCount; i++) {
      const [px, pz, sc] = planterSpecs[i];
      dummy.position.set(px, APRON_TOP_Y + 0.24 * sc, pz);
      dummy.rotation.set(0, rand() * Math.PI, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      potInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(px, APRON_TOP_Y + 0.49 * sc, pz);
      dummy.updateMatrix();
      rimInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(px, APRON_TOP_Y + 0.47 * sc, pz);
      dummy.updateMatrix();
      soilInst.setMatrixAt(i, dummy.matrix);

      // 3 asymmetric stylized low-poly shrub puffs per planter
      const puffOffsets: readonly [number, number, number, number][] = [
        [0, 0.72, 0, 1.05],
        [-0.2, 0.61, 0.14, 0.78],
        [0.21, 0.63, -0.15, 0.75],
      ];
      for (let k = 0; k < puffOffsets.length; k++) {
        const [ox, oy, oz, ps] = puffOffsets[k];
        dummy.position.set(px + ox * sc, APRON_TOP_Y + oy * sc, pz + oz * sc);
        dummy.rotation.set(rand() * 0.8, rand() * Math.PI * 2, rand() * 0.8);
        dummy.scale.set(ps * sc, ps * sc * 0.86, ps * sc);
        dummy.updateMatrix();
        puffInst.setMatrixAt(puffIdx, dummy.matrix);
        color.set(leafColors[(i + k) % leafColors.length]);
        puffInst.setColorAt(puffIdx, color);
        puffIdx++;
      }

      // 5 cheerful marigold blossom pops nestled on top of the greenery
      for (let f = 0; f < 5; f++) {
        const ang = (f / 5) * Math.PI * 2 + rand() * 0.5;
        const rad = (0.14 + rand() * 0.18) * sc;
        dummy.position.set(
          px + Math.cos(ang) * rad,
          APRON_TOP_Y + (0.76 + rand() * 0.16) * sc,
          pz + Math.sin(ang) * rad,
        );
        dummy.rotation.set(rand(), rand(), rand());
        const fs = (0.8 + rand() * 0.35) * sc;
        dummy.scale.set(fs, fs, fs);
        dummy.updateMatrix();
        flowerInst.setMatrixAt(flwIdx, dummy.matrix);
        color.set(marigoldColors[f % marigoldColors.length]);
        flowerInst.setColorAt(flwIdx, color);
        flwIdx++;
      }
    }

    for (const inst of [potInst, rimInst, soilInst, puffInst, flowerInst]) {
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    }
    outerProps.add(potInst, rimInst, soilInst, puffInst, flowerInst);

    group.add(outerProps);
  }

  private buildSkyDome(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const sunDir = new THREE.Vector3(
      WORLD_LAYOUT.sunPosition[0],
      WORLD_LAYOUT.sunPosition[1],
      WORLD_LAYOUT.sunPosition[2],
    ).normalize();

    const skyGeo = new THREE.SphereGeometry(95, 36, 24);
    disposables.push(skyGeo);

    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(PALETTE.skyTop) },
        uMidColor: { value: new THREE.Color(PALETTE.skyMid) },
        uHorizonColor: { value: new THREE.Color(PALETTE.skyHorizon) },
        uGroundColor: { value: new THREE.Color('#233544') },
        uSunGlowColor: { value: new THREE.Color(PALETTE.sunGlow) },
        uSunDir: { value: sunDir },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTopColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uGroundColor;
        uniform vec3 uSunGlowColor;
        uniform vec3 uSunDir;
        varying vec3 vWorldDir;

        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = dir.y;

          vec3 col;
          if (h >= 0.0) {
            float midMix = smoothstep(0.0, 0.28, h);
            float topMix = smoothstep(0.24, 0.88, h);
            col = mix(uHorizonColor, uMidColor, midMix);
            col = mix(col, uTopColor, topMix);
          } else {
            float belowMix = smoothstep(0.0, -0.35, h);
            col = mix(uHorizonColor * 0.72, uGroundColor, belowMix);
          }

          // Subtle soft warm afternoon sun halo aligned with key sun direction
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float broadGlow = pow(sunDot, 5.0) * 0.16 * smoothstep(-0.08, 0.12, h);
          float coreGlow = pow(sunDot, 42.0) * 0.24 * smoothstep(-0.05, 0.1, h);
          col = mix(col, uSunGlowColor, clamp(broadGlow + coreGlow, 0.0, 0.42));

          // Tiny subtle dither eliminates 8-bit sky banding
          float dither = (hash12(gl_FragCoord.xy) - 0.5) * (2.0 / 255.0);
          col = clamp(col + dither, 0.0, 1.0);

          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    disposables.push(skyMat);

    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    skyMesh.name = 'PainterlySkyDome';
    group.add(skyMesh);
  }

  private buildDustMotes(group: THREE.Group, disposables: { dispose(): void }[]): AnimatedEntity {
    const count = 72;
    const rand = mulberry32(9917);

    const positions = new Float32Array(count * 3);
    const basePositions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      let x = 0;
      let y = 0;
      let z = 0;
      if (i < 28) {
        // Warm sunlit zone under/in front of Lal Dukaan awning & doorway light edge
        x = -3.6 + rand() * 5.8;
        y = 0.75 + rand() * 2.55;
        z = 0.45 + rand() * 2.1;
      } else if (i < 44) {
        // Around the front chaat/bhelpuri food cart sunlit area
        x = 0.2 + rand() * 3.1;
        y = 0.85 + rand() * 2.1;
        z = 1.2 + rand() * 2.2;
      } else {
        // Back Peeli Dukaan facade & chai cart area
        x = -3.0 + rand() * 8.2;
        y = 0.8 + rand() * 2.35;
        z = -20.5 + rand() * 3.1;
      }
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      basePositions[i * 3] = x;
      basePositions[i * 3 + 1] = y;
      basePositions[i * 3 + 2] = z;
      phases[i] = rand() * Math.PI * 2;
      speeds[i] = 0.35 + rand() * 0.55;
    }

    const dustGeo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    dustGeo.setAttribute('position', posAttr);
    disposables.push(dustGeo);

    const dustMat = new THREE.PointsMaterial({
      color: '#ffd799',
      map: this.materials.textures.getSoftPuff(),
      size: 0.11,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    disposables.push(dustMat);

    const points = new THREE.Points(dustGeo, dustMat);
    points.name = 'SunlitDustMotes';
    group.add(points);

    return {
      id: 'sunlit-dust-motes',
      update(elapsedTime: number, _deltaTime: number): void {
        const arr = posAttr.array as Float32Array;
        for (let i = 0; i < count; i++) {
          const ph = phases[i];
          const sp = speeds[i];
          const bx = basePositions[i * 3];
          const by = basePositions[i * 3 + 1];
          const bz = basePositions[i * 3 + 2];

          const driftY = ((elapsedTime * sp * 0.14 + ph) % 1.1) - 0.55;
          arr[i * 3] = bx + Math.sin(elapsedTime * sp * 0.65 + ph) * 0.18;
          arr[i * 3 + 1] = by + driftY * 0.48 + Math.cos(elapsedTime * sp * 0.4 + ph) * 0.08;
          arr[i * 3 + 2] = bz + Math.cos(elapsedTime * sp * 0.55 + ph * 1.3) * 0.14;
        }
        posAttr.needsUpdate = true;
        dustMat.opacity = 0.2 + Math.sin(elapsedTime * 0.9) * 0.05;
      },
    };
  }
}
