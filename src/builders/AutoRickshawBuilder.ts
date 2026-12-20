import * as THREE from 'three';
import { applyShadows, PainterlyMaterials } from '../art/PainterlyMaterials';
import { PALETTE } from '../config/palette';
import { STATIC_COLLIDERS, WORLD_LAYOUT } from '../config/worldLayout';
import { batchStaticGroup } from '../core/MeshBatcher';
import type { AnimatedEntity, SceneBuildResult, SceneModule } from '../core/types';

export type AutoControlMode = 'ai' | 'passenger' | 'hijacked' | 'parked';

export interface AutoDriveInput {
  /** -1 (reverse / brake) to +1 (forward) */
  throttle: number;
  /** +1 (steer left / +rotY) to -1 (steer right / -rotY) */
  steer: number;
  /** Hold Shift for turbo speed boost + extra exhaust puffs */
  turbo: boolean;
}

export interface NearestAutoInfo {
  id: string;
  mode: AutoControlMode;
  hasDriver: boolean;
  distance: number;
  x: number;
  z: number;
}

export interface ActiveAutoState {
  id: string;
  mode: 'passenger' | 'hijacked';
  x: number;
  y: number;
  z: number;
  rotY: number;
  speed: number;
}

export interface AutoRickshawCallbacks {
  onHorn?: () => void;
  onHijack?: () => void;
  onCollision?: () => void;
}

interface LaneConfig {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly cornerRadius: number;
}

interface LoopSample {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  curvature: number;
}

type LoopSegment =
  | {
      readonly kind: 'line';
      readonly startS: number;
      readonly length: number;
      readonly x0: number;
      readonly z0: number;
      readonly x1: number;
      readonly z1: number;
      readonly dirX: number;
      readonly dirZ: number;
    }
  | {
      readonly kind: 'arc';
      readonly startS: number;
      readonly length: number;
      readonly cx: number;
      readonly cz: number;
      readonly radius: number;
      readonly startAngle: number;
      readonly endAngle: number;
    };

/**
 * Exact arc-length parameterized rounded-rectangle perimeter loop.
 * Base winding is clockwise viewed from +Y:
 * front (-X) -> left (-Z) -> back (+X) -> right (+Z).
 */
class RoundedRectLoop {
  public readonly totalLength: number;
  private readonly segments: readonly LoopSegment[];

  constructor(cfg: LaneConfig) {
    const r = Math.min(cfg.cornerRadius, (cfg.maxX - cfg.minX) * 0.45, (cfg.maxZ - cfg.minZ) * 0.45);
    const straightX = cfg.maxX - cfg.minX - 2 * r;
    const straightZ = cfg.maxZ - cfg.minZ - 2 * r;
    const arcLen = Math.PI * 0.5 * r;

    const segs: LoopSegment[] = [];
    let s = 0;

    // 1. Front straight (z = maxZ), heading -X
    segs.push({
      kind: 'line',
      startS: s,
      length: straightX,
      x0: cfg.maxX - r,
      z0: cfg.maxZ,
      x1: cfg.minX + r,
      z1: cfg.maxZ,
      dirX: -1,
      dirZ: 0,
    });
    s += straightX;

    // 2. Front-left corner arc
    segs.push({
      kind: 'arc',
      startS: s,
      length: arcLen,
      cx: cfg.minX + r,
      cz: cfg.maxZ - r,
      radius: r,
      startAngle: Math.PI * 0.5,
      endAngle: Math.PI,
    });
    s += arcLen;

    // 3. Left straight (x = minX), heading -Z
    segs.push({
      kind: 'line',
      startS: s,
      length: straightZ,
      x0: cfg.minX,
      z0: cfg.maxZ - r,
      x1: cfg.minX,
      z1: cfg.minZ + r,
      dirX: 0,
      dirZ: -1,
    });
    s += straightZ;

    // 4. Back-left corner arc
    segs.push({
      kind: 'arc',
      startS: s,
      length: arcLen,
      cx: cfg.minX + r,
      cz: cfg.minZ + r,
      radius: r,
      startAngle: Math.PI,
      endAngle: Math.PI * 1.5,
    });
    s += arcLen;

    // 5. Back straight (z = minZ), heading +X
    segs.push({
      kind: 'line',
      startS: s,
      length: straightX,
      x0: cfg.minX + r,
      z0: cfg.minZ,
      x1: cfg.maxX - r,
      z1: cfg.minZ,
      dirX: 1,
      dirZ: 0,
    });
    s += straightX;

    // 6. Back-right corner arc
    segs.push({
      kind: 'arc',
      startS: s,
      length: arcLen,
      cx: cfg.maxX - r,
      cz: cfg.minZ + r,
      radius: r,
      startAngle: Math.PI * 1.5,
      endAngle: Math.PI * 2,
    });
    s += arcLen;

    // 7. Right straight (x = maxX), heading +Z
    segs.push({
      kind: 'line',
      startS: s,
      length: straightZ,
      x0: cfg.maxX,
      z0: cfg.minZ + r,
      x1: cfg.maxX,
      z1: cfg.maxZ - r,
      dirX: 0,
      dirZ: 1,
    });
    s += straightZ;

    // 8. Front-right corner arc
    segs.push({
      kind: 'arc',
      startS: s,
      length: arcLen,
      cx: cfg.maxX - r,
      cz: cfg.maxZ - r,
      radius: r,
      startAngle: 0,
      endAngle: Math.PI * 0.5,
    });
    s += arcLen;

    this.segments = segs;
    this.totalLength = s;
  }

  public sample(distance: number, travelDirection: 1 | -1, out: LoopSample): void {
    const L = this.totalLength;
    const wrapped = ((distance % L) + L) % L;

    let seg = this.segments[this.segments.length - 1];
    for (let i = 0; i < this.segments.length; i++) {
      const candidate = this.segments[i];
      if (wrapped < candidate.startS + candidate.length) {
        seg = candidate;
        break;
      }
    }

    const localS = wrapped - seg.startS;
    const t = seg.length > 0 ? localS / seg.length : 0;

    if (seg.kind === 'line') {
      out.x = seg.x0 + (seg.x1 - seg.x0) * t;
      out.z = seg.z0 + (seg.z1 - seg.z0) * t;
      out.dirX = seg.dirX * travelDirection;
      out.dirZ = seg.dirZ * travelDirection;
      out.curvature = 0;
    } else {
      const angle = seg.startAngle + (seg.endAngle - seg.startAngle) * t;
      out.x = seg.cx + seg.radius * Math.cos(angle);
      out.z = seg.cz + seg.radius * Math.sin(angle);
      out.dirX = -Math.sin(angle) * travelDirection;
      out.dirZ = Math.cos(angle) * travelDirection;
      out.curvature = (-1 / seg.radius) * travelDirection;
    }
  }

  /** Analytical closest-point arc-length lookup so starting coordinates match world layout exactly. */
  public findDistanceForPoint(px: number, pz: number): number {
    let bestDistSq = Infinity;
    let bestS = 0;

    for (const seg of this.segments) {
      if (seg.kind === 'line') {
        const vx = seg.x1 - seg.x0;
        const vz = seg.z1 - seg.z0;
        const lenSq = vx * vx + vz * vz;
        const t = lenSq > 0 ? THREE.MathUtils.clamp(((px - seg.x0) * vx + (pz - seg.z0) * vz) / lenSq, 0, 1) : 0;
        const cx = seg.x0 + vx * t;
        const cz = seg.z0 + vz * t;
        const dSq = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestS = seg.startS + seg.length * t;
        }
      } else {
        let ang = Math.atan2(pz - seg.cz, px - seg.cx);
        while (ang < seg.startAngle - 1e-6) ang += Math.PI * 2;
        while (ang > seg.endAngle + Math.PI) ang -= Math.PI * 2;
        const clamped = THREE.MathUtils.clamp(ang, seg.startAngle, seg.endAngle);
        const cx = seg.cx + seg.radius * Math.cos(clamped);
        const cz = seg.cz + seg.radius * Math.sin(clamped);
        const dSq = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          const t = (clamped - seg.startAngle) / (seg.endAngle - seg.startAngle);
          bestS = seg.startS + seg.length * t;
        }
      }
    }

    return bestS;
  }
}

interface ExhaustPuff {
  readonly sprite: THREE.Sprite;
  readonly material: THREE.SpriteMaterial;
  age: number;
  maxAge: number;
  active: boolean;
  vx: number;
  vy: number;
  vz: number;
  baseOpacity: number;
  baseScale: number;
  scaleGrow: number;
}

interface HornWave {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  active: boolean;
}

interface AutoConfig {
  readonly id: string;
  readonly lane: LaneConfig;
  readonly direction: 1 | -1;
  readonly startX: number;
  readonly startZ: number;
  readonly cruiseSpeed: number;
  readonly shirtColor: string;
  readonly shirtShadow: string;
  readonly skinColor: string;
  readonly phase: number;
}

interface EjectedDriver {
  readonly root: THREE.Group;
  readonly tumbleGroup: THREE.Group;
  readonly leftArmPivot: THREE.Group;
  readonly rightArmPivot: THREE.Group;
  readonly leftLegPivot: THREE.Group;
  readonly rightLegPivot: THREE.Group;
  readonly headGroup: THREE.Group;
  readonly dustPuffs: ExhaustPuff[];
  dustCursor: number;
  state: 'hidden' | 'flight' | 'react' | 'idle';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spinX: number;
  spinZ: number;
  flightTime: number;
  reactTimer: number;
  idlePhase: number;
}

interface AutoInstance {
  readonly id: string;
  readonly root: THREE.Group;
  readonly bodyGroup: THREE.Group;
  readonly frontForkPivot: THREE.Group;
  readonly frontWheel: THREE.Group;
  readonly rearLeftWheel: THREE.Group;
  readonly rearRightWheel: THREE.Group;
  readonly driverGroup: THREE.Group;
  readonly driverHead: THREE.Group;
  readonly kidDriverGroup: THREE.Group;
  readonly kidDriverHead: THREE.Group;
  readonly kidPassengerGroup: THREE.Group;
  readonly kidPassengerHead: THREE.Group;
  readonly ejectedDriver: EjectedDriver;
  readonly wiperPivot: THREE.Group;
  readonly tailpipeLocal: THREE.Vector3;
  readonly hornOriginLocal: THREE.Vector3;
  readonly brakeLightMat: THREE.MeshStandardMaterial;
  readonly headLensMat: THREE.MeshStandardMaterial;
  readonly loop: RoundedRectLoop;
  readonly direction: 1 | -1;
  readonly cruiseSpeed: number;
  readonly phase: number;
  readonly puffs: ExhaustPuff[];
  readonly hornWaves: HornWave[];
  mode: AutoControlMode;
  hasDriver: boolean;
  distance: number;
  posX: number;
  posZ: number;
  heading: number;
  forwardX: number;
  forwardZ: number;
  currentSpeed: number;
  wheelSpin: number;
  currentSteer: number;
  rollZ: number;
  isBraking: boolean;
  isTurbo: boolean;
  blocked: boolean;
  hornCooldown: number;
  hornBounceTimer: number;
  puffTimer: number;
  puffCursor: number;
  sample: LoopSample;
}

interface SharedAutoAssets {
  // Geometries
  readonly tireGeo: THREE.BufferGeometry;
  readonly rimGeo: THREE.BufferGeometry;
  readonly rimInnerGeo: THREE.BufferGeometry;
  readonly hubcapGeo: THREE.BufferGeometry;
  readonly lugGeo: THREE.BufferGeometry;
  readonly frontMudguardGeo: THREE.BufferGeometry;
  readonly forkLegGeo: THREE.BufferGeometry;
  readonly floorMainGeo: THREE.BufferGeometry;
  readonly floorNoseGeo: THREE.BufferGeometry;
  readonly sideRailGeo: THREE.BufferGeometry;
  readonly frontBumperGeo: THREE.BufferGeometry;
  readonly rearBumperGeo: THREE.BufferGeometry;
  readonly mudflapGeo: THREE.BufferGeometry;
  readonly frontApronGeo: THREE.BufferGeometry;
  readonly frontHoodGeo: THREE.BufferGeometry;
  readonly frontCrestGeo: THREE.BufferGeometry;
  readonly kneeGuardGeo: THREE.BufferGeometry;
  readonly windshieldFrameGeo: THREE.BufferGeometry;
  readonly windshieldGlassGeo: THREE.BufferGeometry;
  readonly wiperArmGeo: THREE.BufferGeometry;
  readonly mirrorStalkGeo: THREE.BufferGeometry;
  readonly mirrorHeadGeo: THREE.BufferGeometry;
  readonly mirrorGlassGeo: THREE.BufferGeometry;
  readonly sidePanelGeo: THREE.BufferGeometry;
  readonly sideSkirtFrontGeo: THREE.BufferGeometry;
  readonly rearFenderGeo: THREE.BufferGeometry;
  readonly engineBayGeo: THREE.BufferGeometry;
  readonly engineDeckGeo: THREE.BufferGeometry;
  readonly louverGeo: THREE.BufferGeometry;
  readonly tailpipeGeo: THREE.BufferGeometry;
  readonly trimBandSideGeo: THREE.BufferGeometry;
  readonly trimBandRearGeo: THREE.BufferGeometry;
  readonly rearUpperApronGeo: THREE.BufferGeometry;
  readonly canopyShellGeo: THREE.BufferGeometry;
  readonly canopyBackGeo: THREE.BufferGeometry;
  readonly canopyBackWindowGeo: THREE.BufferGeometry;
  readonly canopyRibGeo: THREE.BufferGeometry;
  readonly canopyEaveTrimGeo: THREE.BufferGeometry;
  readonly bowFrontGeo: THREE.BufferGeometry;
  readonly bowMidGeo: THREE.BufferGeometry;
  readonly bowRearGeo: THREE.BufferGeometry;
  readonly rearStanchionGeo: THREE.BufferGeometry;
  readonly headlampBezelGeo: THREE.BufferGeometry;
  readonly headlampHoodGeo: THREE.BufferGeometry;
  readonly headlampLensGeo: THREE.BufferGeometry;
  readonly indicatorGeo: THREE.BufferGeometry;
  readonly plateGeo: THREE.BufferGeometry;
  readonly tailLightGeo: THREE.BufferGeometry;
  readonly steeringColGeo: THREE.BufferGeometry;
  readonly handlebarGeo: THREE.BufferGeometry;
  readonly gripGeo: THREE.BufferGeometry;
  readonly meterBoxGeo: THREE.BufferGeometry;
  readonly driverPedestalGeo: THREE.BufferGeometry;
  readonly driverSeatGeo: THREE.BufferGeometry;
  readonly driverBackrestGeo: THREE.BufferGeometry;
  readonly partitionRailGeo: THREE.BufferGeometry;
  readonly rearBenchGeo: THREE.BufferGeometry;
  readonly rearBackrestGeo: THREE.BufferGeometry;
  readonly torsoGeo: THREE.BufferGeometry;
  readonly hipGeo: THREE.BufferGeometry;
  readonly thighGeo: THREE.BufferGeometry;
  readonly shinGeo: THREE.BufferGeometry;
  readonly sandalGeo: THREE.BufferGeometry;
  readonly armGeo: THREE.BufferGeometry;
  readonly handGeo: THREE.BufferGeometry;
  readonly neckGeo: THREE.BufferGeometry;
  readonly headGeo: THREE.BufferGeometry;
  readonly hairGeo: THREE.BufferGeometry;
  readonly mustacheGeo: THREE.BufferGeometry;
  readonly eyeGeo: THREE.BufferGeometry;
  readonly hornRingGeo: THREE.BufferGeometry;
  readonly kidTorsoGeo: THREE.BufferGeometry;
  readonly kidTrimGeo: THREE.BufferGeometry;
  readonly kidHipGeo: THREE.BufferGeometry;
  readonly kidThighGeo: THREE.BufferGeometry;
  readonly kidShinGeo: THREE.BufferGeometry;
  readonly kidShoeGeo: THREE.BufferGeometry;
  readonly kidSoleGeo: THREE.BufferGeometry;
  readonly kidArmGeo: THREE.BufferGeometry;
  readonly kidHandGeo: THREE.BufferGeometry;
  readonly kidHeadGeo: THREE.BufferGeometry;
  readonly kidHairGeo: THREE.BufferGeometry;
  readonly kidSatchelGeo: THREE.BufferGeometry;

  // Materials
  readonly yellowMat: THREE.MeshStandardMaterial;
  readonly yellowTrimMat: THREE.MeshStandardMaterial;
  readonly greenMat: THREE.MeshStandardMaterial;
  readonly greenDarkMat: THREE.MeshStandardMaterial;
  readonly canopyMat: THREE.MeshStandardMaterial;
  readonly canopyRibMat: THREE.MeshStandardMaterial;
  readonly frameMetalMat: THREE.MeshStandardMaterial;
  readonly rubberMat: THREE.MeshStandardMaterial;
  readonly chromeMat: THREE.MeshStandardMaterial;
  readonly steelRimMat: THREE.MeshStandardMaterial;
  readonly steelDarkMat: THREE.MeshStandardMaterial;
  readonly glassMat: THREE.MeshStandardMaterial;
  readonly rearPlasticMat: THREE.MeshStandardMaterial;
  readonly indicatorMat: THREE.MeshStandardMaterial;
  readonly plateMat: THREE.MeshStandardMaterial;
  readonly seatMat: THREE.MeshStandardMaterial;
  readonly pantsMat: THREE.MeshStandardMaterial;
  readonly hairMat: THREE.MeshStandardMaterial;
  readonly sandalMat: THREE.MeshStandardMaterial;
  readonly kidShirtMat: THREE.MeshStandardMaterial;
  readonly kidShirtTrimMat: THREE.MeshStandardMaterial;
  readonly kidShortsMat: THREE.MeshStandardMaterial;
  readonly kidSatchelMat: THREE.MeshStandardMaterial;
  readonly kidSkinMat: THREE.MeshStandardMaterial;
  readonly kidSneakerMat: THREE.MeshStandardMaterial;
  readonly kidSoleMat: THREE.MeshStandardMaterial;
  readonly puffTex: THREE.Texture;
}

const WHEEL_RADIUS = 0.25;
const FRONT_AXLE_Z = 0.86;
const REAR_AXLE_Z = -0.78;
const WHEELBASE = FRONT_AXLE_Z - REAR_AXLE_Z; // 1.64m
const REAR_HALF_TRACK = 0.56;
const MAX_STEER_ANGLE = 0.52;
const HORN_COOLDOWN_SEC = 4.5;
const DETECT_DISTANCE = 3.8;
const DETECT_AUTO_DISTANCE = 4.5;
const DETECT_CONE_DOT = 0.65;
const DETECT_LATERAL_HALF = 1.35;

const CAPSULE_OFFSET = 0.58;
const CAPSULE_RADIUS = 0.66;
const AUTO_WALK_MARGIN = 0.78;
const MAX_FWD_SPEED = 8.4;
const MAX_TURBO_SPEED = 11.2;
const MAX_REV_SPEED = 3.2;
const COLLISION_COOLDOWN_SEC = 0.35;
const EXIT_OFFSET = 1.38;
const EJECT_DISTANCE = 1.9;
const EJECT_VY = 3.2;
const EJECT_GRAVITY = 12.0;
const EJECT_REACT_SEC = 6.0;
const CIRCLE_OFFSETS: readonly number[] = [-CAPSULE_OFFSET, 0, CAPSULE_OFFSET];
const END_CIRCLE_OFFSETS: readonly number[] = [-CAPSULE_OFFSET, CAPSULE_OFFSET];

/** Create a crisp classic yellow-black Indian auto-rickshaw commercial license plate texture. */
function createPlateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = PALETTE.autoYellow;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle weathered gouache warmth
    ctx.fillStyle = 'rgba(255, 224, 130, 0.28)';
    ctx.fillRect(10, 8, canvas.width - 20, 32);

    ctx.strokeStyle = '#1d1e20';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);

    ctx.fillStyle = '#18191b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 54px sans-serif';
    ctx.fillText('MH-12', canvas.width * 0.5, 44);
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText('AR · 4208', canvas.width * 0.5, 84);

    // Corner rivet dots
    ctx.fillStyle = '#5d5f61';
    for (const rx of [22, canvas.width - 22]) {
      for (const ry of [22, canvas.height - 22]) {
        ctx.beginPath();
        ctx.arc(rx, ry, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Center an ExtrudeGeometry along its extrusion Z axis without shifting its X/Y arch origin. */
function centerExtrudeDepth(geo: THREE.ExtrudeGeometry, depth: number): THREE.ExtrudeGeometry {
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

/** Builds a rounded-corner rectangle Shape centered at (0, 0). */
function roundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const cr = Math.min(r, hw * 0.45, hh * 0.45);
  const s = new THREE.Shape();
  s.moveTo(-hw + cr, -hh);
  s.lineTo(hw - cr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  s.lineTo(hw, hh - cr);
  s.quadraticCurveTo(hw, hh, hw - cr, hh);
  s.lineTo(-hw + cr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  s.lineTo(-hw, -hh + cr);
  s.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  return s;
}

export class AutoRickshawBuilder implements SceneModule {
  public readonly name = 'auto-rickshaws';

  private readonly materials: PainterlyMaterials;
  private readonly callbacks: AutoRickshawCallbacks;
  private readonly autos: AutoInstance[] = [];
  private readonly kidPosition = new THREE.Vector3();
  private hasKidPosition = false;
  private activeAutoId: string | null = null;
  private driveInput: AutoDriveInput = { throttle: 0, steer: 0, turbo: false };
  private collisionCooldown = 0;
  private readonly tempVec = new THREE.Vector3();
  private readonly tempDir = new THREE.Vector3();
  private readonly tempQuat = new THREE.Quaternion();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);

  constructor(
    materials: PainterlyMaterials,
    callbacks?: (() => void) | AutoRickshawCallbacks,
  ) {
    this.materials = materials;
    if (typeof callbacks === 'function') {
      this.callbacks = { onHorn: callbacks };
    } else {
      this.callbacks = callbacks ?? {};
    }
  }

  public setKidPosition(pos: THREE.Vector3): void {
    this.kidPosition.copy(pos);
    this.hasKidPosition = true;
  }

  public setDriveInput(input: AutoDriveInput): void {
    this.driveInput.throttle = THREE.MathUtils.clamp(input.throttle, -1, 1);
    this.driveInput.steer = THREE.MathUtils.clamp(input.steer, -1, 1);
    this.driveInput.turbo = Boolean(input.turbo);
  }

  public getNearestAuto(pos: THREE.Vector3, maxDist = 3.2): NearestAutoInfo | null {
    let best: AutoInstance | null = null;
    let bestDistSq = maxDist * maxDist;

    for (const auto of this.autos) {
      const dx = pos.x - auto.posX;
      const dz = pos.z - auto.posZ;
      const dSq = dx * dx + dz * dz;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = auto;
      }
    }

    if (!best) return null;
    return {
      id: best.id,
      mode: best.mode,
      hasDriver: best.hasDriver,
      distance: Math.sqrt(bestDistSq),
      x: best.posX,
      z: best.posZ,
    };
  }

  public getActiveAutoState(): ActiveAutoState | null {
    if (!this.activeAutoId) return null;
    const auto = this.autos.find((a) => a.id === this.activeAutoId);
    if (!auto || (auto.mode !== 'passenger' && auto.mode !== 'hijacked')) return null;
    return {
      id: auto.id,
      mode: auto.mode,
      x: auto.posX,
      y: auto.root.position.y,
      z: auto.posZ,
      rotY: auto.heading,
      speed: auto.currentSpeed,
    };
  }

  public enterAsPassenger(autoId: string): boolean {
    const auto = this.autos.find((a) => a.id === autoId);
    if (!auto || auto.mode !== 'ai' || !auto.hasDriver) return false;

    this.releaseActiveAuto();
    auto.mode = 'passenger';
    auto.kidPassengerGroup.visible = true;
    auto.kidDriverGroup.visible = false;
    auto.isTurbo = false;
    auto.isBraking = false;
    this.activeAutoId = auto.id;
    this.driveInput.throttle = 0;
    this.driveInput.steer = 0;
    this.driveInput.turbo = false;
    return true;
  }

  public hijackAndDrive(autoId: string): boolean {
    const auto = this.autos.find((a) => a.id === autoId);
    if (!auto) return false;
    if (auto.mode === 'hijacked' && this.activeAutoId === auto.id) return false;

    if (this.activeAutoId && this.activeAutoId !== auto.id) {
      this.releaseActiveAuto();
    }

    const hadDriver = auto.hasDriver;
    if (hadDriver) {
      this.ejectDriverFromAuto(auto);
    }

    auto.mode = 'hijacked';
    auto.blocked = false;
    auto.isBraking = false;
    auto.isTurbo = false;
    auto.kidPassengerGroup.visible = false;
    auto.kidDriverGroup.visible = true;
    this.activeAutoId = auto.id;
    this.driveInput.throttle = 0;
    this.driveInput.steer = 0;
    this.driveInput.turbo = false;

    if (hadDriver) {
      this.callbacks.onHijack?.();
    }
    return true;
  }

  public exitActiveAuto(): { x: number; z: number; rotY: number } | null {
    if (!this.activeAutoId) return null;
    const auto = this.autos.find((a) => a.id === this.activeAutoId);
    if (!auto) {
      this.activeAutoId = null;
      return null;
    }

    const leftX = Math.cos(auto.heading);
    const leftZ = -Math.sin(auto.heading);
    const candidates: ReadonlyArray<readonly [number, number]> = [
      [auto.posX + leftX * EXIT_OFFSET, auto.posZ + leftZ * EXIT_OFFSET],
      [auto.posX - leftX * EXIT_OFFSET, auto.posZ - leftZ * EXIT_OFFSET],
      [auto.posX - auto.forwardX * 1.88, auto.posZ - auto.forwardZ * 1.88],
      [auto.posX + auto.forwardX * 1.88, auto.posZ + auto.forwardZ * 1.88],
      [auto.posX + leftX * 1.68, auto.posZ + leftZ * 1.68],
      [auto.posX - leftX * 1.68, auto.posZ - leftZ * 1.68],
    ];

    let exitX = THREE.MathUtils.clamp(
      auto.posX + leftX * EXIT_OFFSET,
      WORLD_LAYOUT.walkBounds.minX + 0.42,
      WORLD_LAYOUT.walkBounds.maxX - 0.42,
    );
    let exitZ = THREE.MathUtils.clamp(
      auto.posZ + leftZ * EXIT_OFFSET,
      WORLD_LAYOUT.walkBounds.minZ + 0.42,
      WORLD_LAYOUT.walkBounds.maxZ - 0.42,
    );

    for (const [cx, cz] of candidates) {
      if (this.isSpotClear(cx, cz, 0.38, auto.id, true)) {
        exitX = cx;
        exitZ = cz;
        break;
      }
    }

    const rotY = auto.heading;
    this.releaseActiveAuto();
    return { x: exitX, z: exitZ, rotY };
  }

  /**
   * Pushes an actor circle on the XZ plane cleanly outside every auto's 2-circle capsule
   * (rear -0.58m, front +0.58m, radius 0.66m), ignoring whichever auto the player is riding/driving.
   */
  public resolveActorCollision(pos: THREE.Vector3, radius: number): boolean {
    const minDist = CAPSULE_RADIUS + radius;
    const minDistSq = minDist * minDist;
    let pushed = false;

    for (let iter = 0; iter < 2; iter++) {
      for (const auto of this.autos) {
        if (auto.id === this.activeAutoId) continue;

        const proj = THREE.MathUtils.clamp(
          (pos.x - auto.posX) * auto.forwardX + (pos.z - auto.posZ) * auto.forwardZ,
          -CAPSULE_OFFSET,
          CAPSULE_OFFSET,
        );
        const cx = auto.posX + auto.forwardX * proj;
        const cz = auto.posZ + auto.forwardZ * proj;
        const dx = pos.x - cx;
        const dz = pos.z - cz;
        const distSq = dx * dx + dz * dz;

        if (distSq < minDistSq) {
          let nx = 0;
          let nz = 0;
          let pen = 0;
          if (distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            nx = dx / dist;
            nz = dz / dist;
            pen = minDist - dist;
          } else {
            nx = Math.cos(auto.heading);
            nz = -Math.sin(auto.heading);
            pen = minDist;
          }
          pos.x += nx * pen;
          pos.z += nz * pen;
          pushed = true;
        }
      }
    }

    return pushed;
  }

  /** Trigger a cheeky horn bounce + headlamp blink + golden wave ripple on the active or nearest tuk-tuk. */
  public triggerHorn(): void {
    if (this.autos.length === 0) return;

    let target: AutoInstance | undefined;
    if (this.activeAutoId) {
      target = this.autos.find((a) => a.id === this.activeAutoId);
    }

    if (!target) {
      target = this.autos[0];
      if (this.hasKidPosition) {
        let bestDistSq = Infinity;
        for (const auto of this.autos) {
          const dx = this.kidPosition.x - auto.posX;
          const dz = this.kidPosition.z - auto.posZ;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            target = auto;
          }
        }
      }
    }

    target.hornBounceTimer = 0.5;
    target.hornCooldown = Math.max(target.hornCooldown, HORN_COOLDOWN_SEC * 0.45);
    this.spawnHornWaves(target);
    this.callbacks.onHorn?.();
  }

  private releaseActiveAuto(): void {
    if (!this.activeAutoId) return;
    const prev = this.autos.find((a) => a.id === this.activeAutoId);
    if (prev) {
      prev.kidPassengerGroup.visible = false;
      prev.kidDriverGroup.visible = false;
      prev.isTurbo = false;
      prev.isBraking = false;
      if (prev.mode === 'passenger') {
        prev.mode = 'ai';
      } else if (prev.mode === 'hijacked') {
        prev.mode = 'parked';
        prev.currentSpeed = 0;
        prev.blocked = false;
      }
    }
    this.activeAutoId = null;
    this.driveInput.throttle = 0;
    this.driveInput.steer = 0;
    this.driveInput.turbo = false;
  }

  public build(): SceneBuildResult {
    const group = new THREE.Group();
    group.name = 'auto-rickshaws-group';

    const disposables: { dispose(): void }[] = [];
    const track = <T extends { dispose(): void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    const assets = this.createSharedAssets(track);

    // Three classic tuk-tuks keeping the initial Painting View (x: -7..8, z: 0..6) cleanly uncluttered!
    const configs: readonly AutoConfig[] = [
      {
        id: 'tuk-tuk-1',
        lane: WORLD_LAYOUT.perimeter.innerLane,
        direction: 1,
        startX: -16.25,
        startZ: -3.0,
        cruiseSpeed: 3.2,
        shirtColor: '#b99c68', // classic khaki auto driver uniform
        shirtShadow: '#6e5733',
        skinColor: PALETTE.skinWarm,
        phase: 0.0,
      },
      {
        id: 'tuk-tuk-2',
        lane: WORLD_LAYOUT.perimeter.innerLane,
        direction: 1,
        startX: 4.5,
        startZ: -22.25,
        cruiseSpeed: 3.5,
        shirtColor: '#4c7ea8', // crisp cobalt/sky blue shirt
        shirtShadow: '#25445e',
        skinColor: PALETTE.skinLight,
        phase: 2.1,
      },
      {
        id: 'tuk-tuk-3',
        lane: WORLD_LAYOUT.perimeter.outerLane,
        direction: -1,
        startX: 20.35,
        startZ: -8.5,
        cruiseSpeed: 3.35,
        shirtColor: '#db9330', // warm ochre-saffron shirt
        shirtShadow: '#875214',
        skinColor: PALETTE.skinDark,
        phase: 4.3,
      },
    ];

    this.autos.length = 0;
    this.activeAutoId = null;
    this.collisionCooldown = 0;
    this.driveInput.throttle = 0;
    this.driveInput.steer = 0;
    this.driveInput.turbo = false;

    for (let i = 0; i < configs.length; i++) {
      const cfg = configs[i];
      const auto = this.createAutoInstance(cfg, i, assets, group, track);
      this.autos.push(auto);
      this.applyAutoTransform(auto, 0);
    }

    const animated: AnimatedEntity[] = [
      {
        id: 'auto-rickshaws-loop',
        update: (elapsedTime: number, deltaTime: number) => {
          this.updateAll(elapsedTime, Math.min(deltaTime, 0.05));
        },
      },
    ];

    return { group, animated, disposables };
  }

  private createSharedAssets(track: <T extends { dispose(): void }>(item: T) => T): SharedAutoAssets {
    const bumpMap = this.materials.textures.getPlasterBump();
    const plateTex = track(createPlateTexture());

    // Shared painterly gouache materials
    const yellowMat = this.materials.createGouache('auto-yellow-body', {
      color: PALETTE.autoYellow,
      bumpMap,
      bumpScale: 0.008,
      roughness: 0.62,
      metalness: 0.08,
      shadowTint: PALETTE.autoYellowDark,
      shadowStrength: 0.56,
    });
    const yellowTrimMat = this.materials.createGouache('auto-yellow-trim', {
      color: '#f5be35',
      roughness: 0.58,
      metalness: 0.08,
      shadowTint: PALETTE.autoYellowDark,
      shadowStrength: 0.52,
    });
    const greenMat = this.materials.createGouache('auto-green-body', {
      color: PALETTE.autoGreen,
      bumpMap,
      bumpScale: 0.009,
      roughness: 0.64,
      metalness: 0.08,
      shadowTint: PALETTE.autoGreenDark,
      shadowStrength: 0.6,
    });
    const greenDarkMat = this.materials.createGouache('auto-green-dark', {
      color: PALETTE.autoGreenDark,
      roughness: 0.78,
      shadowTint: '#0b2114',
      shadowStrength: 0.68,
    });
    const canopyMat = this.materials.createGouache('auto-canopy-canvas', {
      color: PALETTE.autoCanopy,
      bumpMap,
      bumpScale: 0.016,
      roughness: 0.94,
      side: THREE.DoubleSide,
      shadowTint: '#11161d',
      shadowStrength: 0.7,
    });
    const canopyRibMat = this.materials.createGouache('auto-canopy-rib', {
      color: '#343a42',
      roughness: 0.88,
      shadowTint: '#12161b',
      shadowStrength: 0.65,
    });
    const frameMetalMat = this.materials.createGouache('auto-frame-metal', {
      color: '#1b2026',
      roughness: 0.56,
      metalness: 0.42,
      shadowTint: '#0d1116',
      shadowStrength: 0.62,
    });
    const rubberMat = this.materials.createGouache('auto-tire-rubber', {
      color: PALETTE.wheelTire,
      roughness: 0.92,
      shadowTint: '#12161b',
      shadowStrength: 0.68,
    });
    const chromeMat = this.materials.createGouache('auto-chrome', {
      color: PALETTE.steelBright,
      roughness: 0.28,
      metalness: 0.76,
      shadowTint: '#556474',
      shadowStrength: 0.45,
    });
    const steelRimMat = this.materials.createGouache('auto-wheel-rim', {
      color: PALETTE.wheelRim,
      roughness: 0.4,
      metalness: 0.58,
      shadowTint: '#4d5864',
      shadowStrength: 0.48,
    });
    const steelDarkMat = this.materials.createGouache('auto-steel-dark', {
      color: PALETTE.steelDark,
      roughness: 0.66,
      metalness: 0.42,
      shadowTint: '#232a32',
      shadowStrength: 0.6,
    });
    const glassMat = this.materials.createGouache('auto-windshield-glass', {
      color: '#c9e5f3',
      roughness: 0.14,
      metalness: 0.24,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      flatShading: false,
    });
    glassMat.depthWrite = false;
    const rearPlasticMat = this.materials.createGouache('auto-rear-window', {
      color: '#9db4c4',
      roughness: 0.25,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      flatShading: false,
    });
    const indicatorMat = this.materials.createGouache('auto-indicator-amber', {
      color: '#f2951d',
      emissive: '#f2951d',
      emissiveIntensity: 0.35,
      roughness: 0.36,
    });
    const plateMat = this.materials.createGouache('auto-plate-mh12', {
      map: plateTex,
      roughness: 0.72,
      metalness: 0.06,
      shadowTint: '#7a5912',
      shadowStrength: 0.32,
      flatShading: false,
    });
    const seatMat = this.materials.createGouache('auto-seat-vinyl', {
      color: PALETTE.rickshawSeat,
      bumpMap,
      bumpScale: 0.012,
      roughness: 0.88,
      shadowTint: '#1a1514',
      shadowStrength: 0.66,
    });
    const pantsMat = this.materials.createGouache('auto-driver-pants', {
      color: PALETTE.pantsCharcoal,
      roughness: 0.9,
      shadowTint: '#151c24',
      shadowStrength: 0.64,
    });
    const hairMat = this.materials.createGouache('auto-driver-hair', {
      color: PALETTE.hairBlack,
      roughness: 0.92,
      shadowTint: '#0e0c0d',
      shadowStrength: 0.7,
    });
    const sandalMat = this.materials.createGouache('auto-driver-sandal', {
      color: PALETTE.sandalBrown,
      roughness: 0.9,
    });
    const kidShirtMat = this.materials.createGouache('auto-kid-shirt', {
      color: PALETTE.kidShirt,
      roughness: 0.86,
      shadowTint: '#165a61',
      shadowStrength: 0.56,
    });
    const kidShirtTrimMat = this.materials.createGouache('auto-kid-trim', {
      color: PALETTE.kidShirtTrim,
      roughness: 0.82,
      shadowTint: '#9c7d36',
      shadowStrength: 0.45,
    });
    const kidShortsMat = this.materials.createGouache('auto-kid-shorts', {
      color: PALETTE.kidShorts,
      roughness: 0.9,
      shadowTint: '#152233',
      shadowStrength: 0.62,
    });
    const kidSatchelMat = this.materials.createGouache('auto-kid-satchel', {
      color: PALETTE.kidSatchel,
      roughness: 0.86,
      shadowTint: '#7a451a',
      shadowStrength: 0.56,
    });
    const kidSkinMat = this.materials.createGouache('auto-kid-skin', {
      color: PALETTE.skinKid,
      roughness: 0.86,
      shadowTint: '#5e321e',
      shadowStrength: 0.54,
    });
    const kidSneakerMat = this.materials.createGouache('auto-kid-sneaker', {
      color: PALETTE.kidSneaker,
      roughness: 0.84,
      shadowTint: '#8d7f6c',
      shadowStrength: 0.45,
    });
    const kidSoleMat = this.materials.createGouache('auto-kid-sole', {
      color: PALETTE.kidSole,
      roughness: 0.88,
    });

    // Wheel geometries (tire outer radius = 0.185 + 0.065 = 0.250m exact!)
    const tireGeo = track(new THREE.TorusGeometry(0.185, 0.065, 8, 16));
    tireGeo.rotateY(Math.PI * 0.5);
    const rimGeo = track(new THREE.CylinderGeometry(0.142, 0.142, 0.088, 12));
    rimGeo.rotateZ(Math.PI * 0.5);
    const rimInnerGeo = track(new THREE.CylinderGeometry(0.118, 0.118, 0.095, 10));
    rimInnerGeo.rotateZ(Math.PI * 0.5);
    const hubcapGeo = track(new THREE.CylinderGeometry(0.048, 0.058, 0.122, 8));
    hubcapGeo.rotateZ(Math.PI * 0.5);
    const lugGeo = track(new THREE.CylinderGeometry(0.012, 0.012, 0.106, 6));
    lugGeo.rotateZ(Math.PI * 0.5);

    // Front mudguard curved skirt centered directly on wheel axle (clean clearance over r=0.25 tire)
    const mudguardShape = new THREE.Shape();
    mudguardShape.absarc(0, 0, 0.33, Math.PI * 0.08, Math.PI * 0.92, false);
    mudguardShape.absarc(0, 0, 0.285, Math.PI * 0.92, Math.PI * 0.08, true);
    mudguardShape.closePath();
    const frontMudguardGeo = track(
      centerExtrudeDepth(
        new THREE.ExtrudeGeometry(mudguardShape, {
          depth: 0.24,
          bevelEnabled: true,
          bevelThickness: 0.012,
          bevelSize: 0.01,
          bevelSegments: 1,
          curveSegments: 12,
        }),
        0.24,
      ),
    );
    frontMudguardGeo.rotateY(Math.PI * 0.5);

    const forkLegGeo = track(new THREE.CylinderGeometry(0.018, 0.016, 0.38, 7));

    // Floorboard & bumpers
    const floorMainGeo = track(new THREE.BoxGeometry(1.16, 0.075, 1.54));
    const floorNoseGeo = track(new THREE.BoxGeometry(0.58, 0.075, 0.32));
    const sideRailGeo = track(new THREE.BoxGeometry(0.036, 0.048, 1.48));
    const frontBumperCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.50, 0, -0.10),
      new THREE.Vector3(-0.36, 0, 0.07),
      new THREE.Vector3(0, 0, 0.12),
      new THREE.Vector3(0.36, 0, 0.07),
      new THREE.Vector3(0.50, 0, -0.10),
    ]);
    const frontBumperGeo = track(new THREE.TubeGeometry(frontBumperCurve, 12, 0.026, 7, false));
    const rearBumperGeo = track(new THREE.CylinderGeometry(0.024, 0.024, 1.24, 7));
    rearBumperGeo.rotateZ(Math.PI * 0.5);
    const mudflapGeo = track(new THREE.BoxGeometry(0.22, 0.16, 0.018));

    // Sculpted yellow front apron & hood arched cleanly OVER the front wheel/mudguard (y > 0.61!)
    const apronShape = new THREE.Shape();
    apronShape.moveTo(0.46, 0.64);
    apronShape.lineTo(0.86, 0.65);
    apronShape.lineTo(1.18, 0.63);
    apronShape.lineTo(1.22, 0.78);
    apronShape.lineTo(1.06, 0.91);
    apronShape.lineTo(0.66, 0.97);
    apronShape.lineTo(0.46, 0.94);
    apronShape.closePath();
    const frontApronGeo = track(
      new THREE.ExtrudeGeometry(apronShape, {
        depth: 0.90,
        bevelEnabled: true,
        bevelThickness: 0.06,
        bevelSize: 0.03,
        bevelSegments: 2,
      }),
    );
    frontApronGeo.translate(0, 0, -0.45);
    // Rotate so shape X maps to local +Z forward and depth extrudes symmetrically along X
    frontApronGeo.rotateY(-Math.PI * 0.5);

    const frontHoodGeo = track(new THREE.BoxGeometry(1.16, 0.12, 0.44));
    const frontCrestGeo = track(new THREE.BoxGeometry(0.08, 0.24, 0.04));
    const kneeGuardGeo = track(new THREE.BoxGeometry(0.11, 0.62, 0.28));

    // Hollow see-through windshield surround frame (yellow)
    const outerFrame = roundedRectShape(1.18, 0.64, 0.16);
    const innerHole = roundedRectShape(1.0, 0.47, 0.1);
    outerFrame.holes.push(innerHole);
    const windshieldFrameGeo = track(
      new THREE.ExtrudeGeometry(outerFrame, {
        depth: 0.062,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.012,
        bevelSegments: 1,
        curveSegments: 10,
      }),
    );
    windshieldFrameGeo.center();

    const glassShape = roundedRectShape(1.02, 0.49, 0.1);
    const windshieldGlassGeo = track(new THREE.ShapeGeometry(glassShape, 10));
    const wiperArmGeo = track(new THREE.BoxGeometry(0.018, 0.34, 0.018));
    wiperArmGeo.translate(0, 0.15, 0);

    const mirrorStalkGeo = track(new THREE.CylinderGeometry(0.01, 0.01, 0.18, 6));
    mirrorStalkGeo.rotateZ(Math.PI * 0.38);
    const mirrorHeadGeo = track(new THREE.CylinderGeometry(0.055, 0.055, 0.022, 10));
    mirrorHeadGeo.rotateX(Math.PI * 0.5);
    const mirrorGlassGeo = track(new THREE.CylinderGeometry(0.044, 0.044, 0.008, 10));
    mirrorGlassGeo.rotateX(Math.PI * 0.5);

    // Forest-green lower rear passenger cabin (sits above wheel arch), forward skirt & rear wheel fenders
    const sidePanelGeo = track(new THREE.BoxGeometry(0.11, 0.34, 1.18));
    const sideSkirtFrontGeo = track(new THREE.BoxGeometry(0.11, 0.28, 0.44));
    const rearFenderShape = new THREE.Shape();
    rearFenderShape.absarc(0, 0, 0.345, 0, Math.PI, false);
    rearFenderShape.absarc(0, 0, 0.285, Math.PI, 0, true);
    rearFenderShape.closePath();
    const rearFenderGeo = track(
      centerExtrudeDepth(
        new THREE.ExtrudeGeometry(rearFenderShape, {
          depth: 0.2,
          bevelEnabled: true,
          bevelThickness: 0.015,
          bevelSize: 0.01,
          bevelSegments: 1,
          curveSegments: 10,
        }),
        0.2,
      ),
    );
    rearFenderGeo.rotateY(Math.PI * 0.5);

    const engineBayGeo = track(new THREE.BoxGeometry(1.18, 0.56, 0.58));
    const engineDeckGeo = track(new THREE.BoxGeometry(1.12, 0.1, 0.52));
    const louverGeo = track(new THREE.BoxGeometry(0.68, 0.028, 0.025));
    const tailpipeGeo = track(new THREE.CylinderGeometry(0.024, 0.028, 0.24, 7));
    tailpipeGeo.rotateX(Math.PI * 0.5);

    // Crisp classic yellow beltline trim band wrapping rear sides + back
    const trimBandSideGeo = track(new THREE.BoxGeometry(0.115, 0.09, 1.18));
    const trimBandRearGeo = track(new THREE.BoxGeometry(1.22, 0.09, 0.06));
    const rearUpperApronGeo = track(new THREE.BoxGeometry(1.16, 0.18, 0.08));

    // Ribbed black canvas soft-top roof (curved side cross-section extruded across width)
    const canopyShape = new THREE.Shape();
    canopyShape.moveTo(0.60, 1.54);
    canopyShape.quadraticCurveTo(0.38, 1.70, 0.05, 1.72);
    canopyShape.lineTo(-0.78, 1.70);
    canopyShape.quadraticCurveTo(-1.04, 1.66, -1.09, 1.44);
    canopyShape.lineTo(-1.02, 1.42);
    canopyShape.quadraticCurveTo(-0.98, 1.60, -0.76, 1.63);
    canopyShape.lineTo(0.05, 1.65);
    canopyShape.quadraticCurveTo(0.36, 1.63, 0.54, 1.50);
    canopyShape.closePath();
    const canopyShellGeo = track(
      new THREE.ExtrudeGeometry(canopyShape, {
        depth: 1.18,
        bevelEnabled: true,
        bevelThickness: 0.035,
        bevelSize: 0.015,
        bevelSegments: 2,
        curveSegments: 10,
      }),
    );
    canopyShellGeo.translate(0, 0, -0.59);
    canopyShellGeo.rotateY(-Math.PI * 0.5);

    const canopyBackGeo = track(new THREE.BoxGeometry(1.18, 0.54, 0.05));
    const canopyBackWindowGeo = track(new THREE.BoxGeometry(0.68, 0.24, 0.062));
    const canopyRibGeo = track(new THREE.BoxGeometry(1.25, 0.034, 0.048));
    const canopyEaveTrimGeo = track(new THREE.BoxGeometry(0.05, 0.065, 1.56));

    // Curved steel tubular roof bows leaving wide open side cutouts
    const makeBow = (zTop: number, yTop: number, zBase: number, yBase: number, halfW: number) =>
      track(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([
            new THREE.Vector3(-halfW, yBase, zBase),
            new THREE.Vector3(-halfW, yTop - 0.16, zTop),
            new THREE.Vector3(-halfW * 0.65, yTop, zTop),
            new THREE.Vector3(halfW * 0.65, yTop, zTop),
            new THREE.Vector3(halfW, yTop - 0.16, zTop),
            new THREE.Vector3(halfW, yBase, zBase),
          ]),
          14,
          0.016,
          6,
          false,
        ),
      );

    const bowFrontGeo = makeBow(0.56, 1.56, 0.58, 1.48, 0.56);
    const bowMidGeo = makeBow(0.08, 1.66, 0.08, 1.58, 0.58);
    const bowRearGeo = makeBow(-0.56, 1.65, -0.56, 1.56, 0.58);
    const rearStanchionGeo = track(new THREE.CylinderGeometry(0.016, 0.018, 0.66, 6));

    // Headlamp, blinkers, number plates & tail lights
    const headlampBezelGeo = track(new THREE.CylinderGeometry(0.115, 0.125, 0.09, 12));
    headlampBezelGeo.rotateX(Math.PI * 0.5);
    const headlampHoodGeo = track(new THREE.TorusGeometry(0.115, 0.016, 6, 10, Math.PI));
    const headlampLensGeo = track(new THREE.SphereGeometry(0.096, 10, 8));
    headlampLensGeo.scale(1, 1, 0.42);
    const indicatorGeo = track(new THREE.BoxGeometry(0.12, 0.068, 0.045));
    const plateGeo = track(new THREE.BoxGeometry(0.32, 0.14, 0.022));
    const tailLightGeo = track(new THREE.BoxGeometry(0.15, 0.075, 0.04));

    // Interior: handlebars, fare meter, driver stool, partition rail & rear bench
    const steeringColGeo = track(new THREE.CylinderGeometry(0.026, 0.032, 0.62, 7));
    const handlebarGeo = track(new THREE.CylinderGeometry(0.014, 0.014, 0.54, 6));
    handlebarGeo.rotateZ(Math.PI * 0.5);
    const gripGeo = track(new THREE.CylinderGeometry(0.02, 0.02, 0.11, 6));
    gripGeo.rotateZ(Math.PI * 0.5);
    const meterBoxGeo = track(new THREE.BoxGeometry(0.11, 0.1, 0.09));
    const driverPedestalGeo = track(new THREE.BoxGeometry(0.14, 0.24, 0.14));
    const driverSeatGeo = track(new THREE.BoxGeometry(0.36, 0.08, 0.32));
    const driverBackrestGeo = track(new THREE.BoxGeometry(0.34, 0.22, 0.065));
    const partitionRailGeo = track(new THREE.CylinderGeometry(0.014, 0.014, 1.06, 6));
    partitionRailGeo.rotateZ(Math.PI * 0.5);
    const rearBenchGeo = track(new THREE.BoxGeometry(1.04, 0.13, 0.46));
    const rearBackrestGeo = track(new THREE.BoxGeometry(1.04, 0.42, 0.11));

    // Stylized angular driver geometries
    const torsoGeo = track(new THREE.BoxGeometry(0.32, 0.39, 0.2));
    const hipGeo = track(new THREE.BoxGeometry(0.3, 0.13, 0.24));
    const thighGeo = track(new THREE.BoxGeometry(0.11, 0.11, 0.3));
    const shinGeo = track(new THREE.BoxGeometry(0.095, 0.28, 0.095));
    const sandalGeo = track(new THREE.BoxGeometry(0.1, 0.045, 0.16));
    const armGeo = track(new THREE.CylinderGeometry(0.042, 0.036, 0.36, 6));
    const handGeo = track(new THREE.BoxGeometry(0.065, 0.06, 0.065));
    const neckGeo = track(new THREE.CylinderGeometry(0.045, 0.052, 0.08, 6));
    const headGeo = track(new THREE.BoxGeometry(0.21, 0.23, 0.21));
    const hairGeo = track(new THREE.BoxGeometry(0.23, 0.095, 0.23));
    const mustacheGeo = track(new THREE.BoxGeometry(0.095, 0.022, 0.02));
    const eyeGeo = track(new THREE.BoxGeometry(0.024, 0.024, 0.018));

    // Cheeky horn wave ripple ring
    const hornRingGeo = track(new THREE.RingGeometry(0.14, 0.21, 16));

    // Stylized kid rider silhouette geometries (turquoise shirt, dark hair cap, shorts, sneakers, satchel)
    const kidTorsoGeo = track(new THREE.BoxGeometry(0.25, 0.29, 0.16));
    const kidTrimGeo = track(new THREE.BoxGeometry(0.262, 0.04, 0.172));
    const kidHipGeo = track(new THREE.BoxGeometry(0.23, 0.1, 0.19));
    const kidThighGeo = track(new THREE.BoxGeometry(0.088, 0.088, 0.22));
    const kidShinGeo = track(new THREE.BoxGeometry(0.078, 0.21, 0.078));
    const kidShoeGeo = track(new THREE.BoxGeometry(0.09, 0.055, 0.145));
    const kidSoleGeo = track(new THREE.BoxGeometry(0.096, 0.02, 0.154));
    const kidArmGeo = track(new THREE.CylinderGeometry(0.033, 0.029, 0.27, 6));
    const kidHandGeo = track(new THREE.BoxGeometry(0.052, 0.05, 0.052));
    const kidHeadGeo = track(new THREE.BoxGeometry(0.205, 0.215, 0.205));
    const kidHairGeo = track(new THREE.BoxGeometry(0.222, 0.095, 0.222));
    const kidSatchelGeo = track(new THREE.BoxGeometry(0.06, 0.14, 0.13));

    return {
      tireGeo,
      rimGeo,
      rimInnerGeo,
      hubcapGeo,
      lugGeo,
      frontMudguardGeo,
      forkLegGeo,
      floorMainGeo,
      floorNoseGeo,
      sideRailGeo,
      frontBumperGeo,
      rearBumperGeo,
      mudflapGeo,
      frontApronGeo,
      frontHoodGeo,
      frontCrestGeo,
      kneeGuardGeo,
      windshieldFrameGeo,
      windshieldGlassGeo,
      wiperArmGeo,
      mirrorStalkGeo,
      mirrorHeadGeo,
      mirrorGlassGeo,
      sidePanelGeo,
      sideSkirtFrontGeo,
      rearFenderGeo,
      engineBayGeo,
      engineDeckGeo,
      louverGeo,
      tailpipeGeo,
      trimBandSideGeo,
      trimBandRearGeo,
      rearUpperApronGeo,
      canopyShellGeo,
      canopyBackGeo,
      canopyBackWindowGeo,
      canopyRibGeo,
      canopyEaveTrimGeo,
      bowFrontGeo,
      bowMidGeo,
      bowRearGeo,
      rearStanchionGeo,
      headlampBezelGeo,
      headlampHoodGeo,
      headlampLensGeo,
      indicatorGeo,
      plateGeo,
      tailLightGeo,
      steeringColGeo,
      handlebarGeo,
      gripGeo,
      meterBoxGeo,
      driverPedestalGeo,
      driverSeatGeo,
      driverBackrestGeo,
      partitionRailGeo,
      rearBenchGeo,
      rearBackrestGeo,
      torsoGeo,
      hipGeo,
      thighGeo,
      shinGeo,
      sandalGeo,
      armGeo,
      handGeo,
      neckGeo,
      headGeo,
      hairGeo,
      mustacheGeo,
      eyeGeo,
      hornRingGeo,
      kidTorsoGeo,
      kidTrimGeo,
      kidHipGeo,
      kidThighGeo,
      kidShinGeo,
      kidShoeGeo,
      kidSoleGeo,
      kidArmGeo,
      kidHandGeo,
      kidHeadGeo,
      kidHairGeo,
      kidSatchelGeo,
      yellowMat,
      yellowTrimMat,
      greenMat,
      greenDarkMat,
      canopyMat,
      canopyRibMat,
      frameMetalMat,
      rubberMat,
      chromeMat,
      steelRimMat,
      steelDarkMat,
      glassMat,
      rearPlasticMat,
      indicatorMat,
      plateMat,
      seatMat,
      pantsMat,
      hairMat,
      sandalMat,
      kidShirtMat,
      kidShirtTrimMat,
      kidShortsMat,
      kidSatchelMat,
      kidSkinMat,
      kidSneakerMat,
      kidSoleMat,
      puffTex: this.materials.textures.getSoftPuff(),
    };
  }

  private buildWheel(name: string, a: SharedAutoAssets): THREE.Group {
    const wheel = new THREE.Group();
    wheel.name = name;

    const tire = new THREE.Mesh(a.tireGeo, a.rubberMat);
    wheel.add(tire);

    const rim = new THREE.Mesh(a.rimGeo, a.steelRimMat);
    wheel.add(rim);

    const rimInner = new THREE.Mesh(a.rimInnerGeo, a.steelDarkMat);
    wheel.add(rimInner);

    const hub = new THREE.Mesh(a.hubcapGeo, a.chromeMat);
    wheel.add(hub);

    // 5 radial lug dots clearly conveying rotation while cruising
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const lug = new THREE.Mesh(a.lugGeo, a.frameMetalMat);
      lug.position.set(0, Math.sin(ang) * 0.092, Math.cos(ang) * 0.092);
      wheel.add(lug);
    }

    return wheel;
  }

  private createAutoInstance(
    cfg: AutoConfig,
    index: number,
    a: SharedAutoAssets,
    parentGroup: THREE.Group,
    track: <T extends { dispose(): void }>(item: T) => T,
  ): AutoInstance {
    const root = new THREE.Group();
    root.name = cfg.id;

    // Individual brake/headlamp glow materials so each tuk-tuk reacts independently when braking/honking
    const brakeLightMat = this.materials.createGouache(`auto-brake-light-${index}`, {
      color: '#dc2420',
      emissive: '#e62822',
      emissiveIntensity: 0.42,
      roughness: 0.36,
    });
    const headLensMat = this.materials.createGouache(`auto-headlamp-lens-${index}`, {
      color: PALETTE.lampGlow,
      emissive: PALETTE.lampGlow,
      emissiveIntensity: 0.72,
      roughness: 0.25,
    });

    // Unique shirt & skin per driver across the 3 tuk-tuks
    const shirtMat = this.materials.createGouache(`auto-driver-shirt-${index}`, {
      color: cfg.shirtColor,
      roughness: 0.88,
      shadowTint: cfg.shirtShadow,
      shadowStrength: 0.56,
    });
    const skinMat = this.materials.createGouache(`auto-driver-skin-${index}`, {
      color: cfg.skinColor,
      roughness: 0.86,
      shadowTint: '#592e1b',
      shadowStrength: 0.55,
    });

    // --- Wheels (bottom flush at y = 0.00!) ---
    const frontForkPivot = new THREE.Group();
    frontForkPivot.name = `${cfg.id}-front-fork`;
    frontForkPivot.userData.dynamic = true;
    frontForkPivot.position.set(0, WHEEL_RADIUS, FRONT_AXLE_Z);
    root.add(frontForkPivot);

    const frontWheel = this.buildWheel(`${cfg.id}-wheel-front`, a);
    frontWheel.userData.dynamic = true;
    frontForkPivot.add(frontWheel);

    // Front yellow mudguard & fork legs steer together with front wheel
    const mudguard = new THREE.Mesh(a.frontMudguardGeo, a.yellowMat);
    frontForkPivot.add(mudguard);
    for (const side of [-1, 1]) {
      const fork = new THREE.Mesh(a.forkLegGeo, a.steelDarkMat);
      fork.position.set(side * 0.105, 0.17, 0);
      frontForkPivot.add(fork);
    }

    const rearLeftWheel = this.buildWheel(`${cfg.id}-wheel-rl`, a);
    rearLeftWheel.userData.dynamic = true;
    rearLeftWheel.position.set(REAR_HALF_TRACK, WHEEL_RADIUS, REAR_AXLE_Z);
    root.add(rearLeftWheel);

    const rearRightWheel = this.buildWheel(`${cfg.id}-wheel-rr`, a);
    rearRightWheel.userData.dynamic = true;
    rearRightWheel.position.set(-REAR_HALF_TRACK, WHEEL_RADIUS, REAR_AXLE_Z);
    root.add(rearRightWheel);

    // --- Spring-mounted body group (gentle engine micro-bob) ---
    const bodyGroup = new THREE.Group();
    bodyGroup.name = `${cfg.id}-body`;
    root.add(bodyGroup);

    // Floorpan & bumpers
    const floorMain = new THREE.Mesh(a.floorMainGeo, a.frameMetalMat);
    floorMain.position.set(0, 0.305, -0.22);
    bodyGroup.add(floorMain);

    const floorNose = new THREE.Mesh(a.floorNoseGeo, a.frameMetalMat);
    floorNose.position.set(0, 0.305, 0.44);
    bodyGroup.add(floorNose);

    const frontBumper = new THREE.Mesh(a.frontBumperGeo, a.frameMetalMat);
    frontBumper.position.set(0, 0.35, 1.15);
    bodyGroup.add(frontBumper);

    const rearBumper = new THREE.Mesh(a.rearBumperGeo, a.frameMetalMat);
    rearBumper.position.set(0, 0.35, -1.24);
    bodyGroup.add(rearBumper);

    for (const side of [-1, 1]) {
      const sideRail = new THREE.Mesh(a.sideRailGeo, a.frameMetalMat);
      sideRail.position.set(side * 0.625, 0.34, -0.45);
      bodyGroup.add(sideRail);

      const flap = new THREE.Mesh(a.mudflapGeo, a.rubberMat);
      flap.position.set(side * REAR_HALF_TRACK, 0.21, -1.03);
      bodyGroup.add(flap);
    }

    // Marigold-yellow front nose cowl, hood & knee guards
    const apron = new THREE.Mesh(a.frontApronGeo, a.yellowMat);
    apron.position.set(0, 0, 0);
    bodyGroup.add(apron);

    const hood = new THREE.Mesh(a.frontHoodGeo, a.yellowTrimMat);
    hood.position.set(0, 0.92, 0.80);
    hood.rotation.x = 0.22;
    bodyGroup.add(hood);

    const crest = new THREE.Mesh(a.frontCrestGeo, a.yellowTrimMat);
    crest.position.set(0, 0.85, 1.16);
    crest.rotation.x = -0.78;
    bodyGroup.add(crest);

    for (const side of [-1, 1]) {
      const guard = new THREE.Mesh(a.kneeGuardGeo, a.yellowMat);
      guard.position.set(side * 0.545, 0.63, 0.48);
      bodyGroup.add(guard);
    }

    // Angled hollow windshield frame + glass + wiper + mirrors
    const windshieldGroup = new THREE.Group();
    windshieldGroup.position.set(0, 1.24, 0.61);
    windshieldGroup.rotation.x = -0.18;
    bodyGroup.add(windshieldGroup);

    const frame = new THREE.Mesh(a.windshieldFrameGeo, a.yellowMat);
    windshieldGroup.add(frame);

    const glass = new THREE.Mesh(a.windshieldGlassGeo, a.glassMat);
    glass.castShadow = false;
    glass.receiveShadow = false;
    windshieldGroup.add(glass);

    const wiperPivot = new THREE.Group();
    wiperPivot.userData.dynamic = true;
    wiperPivot.position.set(0, -0.23, 0.042);
    wiperPivot.rotation.z = -0.45;
    const wiper = new THREE.Mesh(a.wiperArmGeo, a.frameMetalMat);
    wiperPivot.add(wiper);
    windshieldGroup.add(wiperPivot);

    for (const side of [-1, 1]) {
      const stalk = new THREE.Mesh(a.mirrorStalkGeo, a.frameMetalMat);
      stalk.position.set(side * 0.63, -0.06, 0.0);
      stalk.rotation.y = side === 1 ? Math.PI : 0;
      windshieldGroup.add(stalk);

      const mHead = new THREE.Mesh(a.mirrorHeadGeo, a.frameMetalMat);
      mHead.position.set(side * 0.70, -0.02, -0.01);
      windshieldGroup.add(mHead);

      const mGlass = new THREE.Mesh(a.mirrorGlassGeo, a.chromeMat);
      mGlass.position.set(side * 0.70, -0.02, -0.022);
      windshieldGroup.add(mGlass);
    }

    // Forest-green lower rear passenger cabin, rear fenders & engine bay
    for (const side of [-1, 1]) {
      const sidePanel = new THREE.Mesh(a.sidePanelGeo, a.greenMat);
      sidePanel.position.set(side * 0.56, 0.74, -0.60);
      bodyGroup.add(sidePanel);

      const sideSkirtFront = new THREE.Mesh(a.sideSkirtFrontGeo, a.greenMat);
      sideSkirtFront.position.set(side * 0.56, 0.46, -0.24);
      bodyGroup.add(sideSkirtFront);

      const fender = new THREE.Mesh(a.rearFenderGeo, a.greenMat);
      fender.position.set(side * 0.545, WHEEL_RADIUS, REAR_AXLE_Z);
      bodyGroup.add(fender);

      const trimSide = new THREE.Mesh(a.trimBandSideGeo, a.yellowTrimMat);
      trimSide.position.set(side * 0.565, 0.93, -0.60);
      bodyGroup.add(trimSide);
    }

    const engineBay = new THREE.Mesh(a.engineBayGeo, a.greenMat);
    engineBay.position.set(0, 0.60, -0.92);
    bodyGroup.add(engineBay);

    const engineDeck = new THREE.Mesh(a.engineDeckGeo, a.greenDarkMat);
    engineDeck.position.set(0, 0.92, -0.92);
    bodyGroup.add(engineDeck);

    const trimRear = new THREE.Mesh(a.trimBandRearGeo, a.yellowTrimMat);
    trimRear.position.set(0, 0.93, -1.21);
    bodyGroup.add(trimRear);

    const rearApron = new THREE.Mesh(a.rearUpperApronGeo, a.greenMat);
    rearApron.position.set(0, 1.05, -1.16);
    bodyGroup.add(rearApron);

    for (let v = 0; v < 4; v++) {
      const louver = new THREE.Mesh(a.louverGeo, a.frameMetalMat);
      louver.position.set(0, 0.42 + v * 0.055, -1.215);
      bodyGroup.add(louver);
    }

    const tailpipe = new THREE.Mesh(a.tailpipeGeo, a.steelDarkMat);
    tailpipe.position.set(0.35, 0.23, -1.19);
    bodyGroup.add(tailpipe);

    // Ribbed black canvas soft-top roof + steel roof bows (wide open side cutouts!)
    const canopy = new THREE.Mesh(a.canopyShellGeo, a.canopyMat);
    bodyGroup.add(canopy);

    const canopyBack = new THREE.Mesh(a.canopyBackGeo, a.canopyMat);
    canopyBack.position.set(0, 1.29, -1.12);
    canopyBack.rotation.x = 0.14;
    bodyGroup.add(canopyBack);

    const backWin = new THREE.Mesh(a.canopyBackWindowGeo, a.rearPlasticMat);
    backWin.position.set(0, 1.32, -1.125);
    backWin.rotation.x = 0.14;
    backWin.castShadow = false;
    bodyGroup.add(backWin);

    const ribZs = [0.46, 0.16, -0.18, -0.52, -0.84];
    for (const rz of ribZs) {
      const rib = new THREE.Mesh(a.canopyRibGeo, a.canopyRibMat);
      rib.position.set(0, 1.71, rz);
      bodyGroup.add(rib);
    }

    for (const side of [-1, 1]) {
      const eave = new THREE.Mesh(a.canopyEaveTrimGeo, a.canopyRibMat);
      eave.position.set(side * 0.60, 1.56, -0.22);
      bodyGroup.add(eave);

      const stanchion = new THREE.Mesh(a.rearStanchionGeo, a.frameMetalMat);
      stanchion.position.set(side * 0.56, 1.27, -1.04);
      stanchion.rotation.x = 0.16;
      bodyGroup.add(stanchion);
    }

    bodyGroup.add(new THREE.Mesh(a.bowFrontGeo, a.steelDarkMat));
    bodyGroup.add(new THREE.Mesh(a.bowMidGeo, a.steelDarkMat));
    bodyGroup.add(new THREE.Mesh(a.bowRearGeo, a.steelDarkMat));

    // Gleaming chrome headlamp, amber indicators, MH-12 number plates & red tail lights
    const bezel = new THREE.Mesh(a.headlampBezelGeo, a.chromeMat);
    bezel.position.set(0, 0.74, 1.24);
    bodyGroup.add(bezel);

    const lampHood = new THREE.Mesh(a.headlampHoodGeo, a.chromeMat);
    lampHood.position.set(0, 0.74, 1.28);
    bodyGroup.add(lampHood);

    const lens = new THREE.Mesh(a.headlampLensGeo, headLensMat);
    lens.userData.dynamic = true;
    lens.position.set(0, 0.74, 1.265);
    lens.castShadow = false;
    bodyGroup.add(lens);

    for (const side of [-1, 1]) {
      const blinker = new THREE.Mesh(a.indicatorGeo, a.indicatorMat);
      blinker.position.set(side * 0.43, 0.75, 1.225);
      blinker.rotation.y = side * 0.22;
      bodyGroup.add(blinker);

      const tail = new THREE.Mesh(a.tailLightGeo, brakeLightMat);
      tail.userData.dynamic = true;
      tail.position.set(side * 0.43, 0.68, -1.215);
      bodyGroup.add(tail);
    }

    const frontPlate = new THREE.Mesh(a.plateGeo, a.plateMat);
    frontPlate.position.set(0, 0.455, 1.275);
    bodyGroup.add(frontPlate);

    const rearPlate = new THREE.Mesh(a.plateGeo, a.plateMat);
    rearPlate.position.set(0, 0.66, -1.22);
    bodyGroup.add(rearPlate);

    // Steering column, handlebars, fare meter, driver stool & rear padded bench seat
    const col = new THREE.Mesh(a.steeringColGeo, a.frameMetalMat);
    col.position.set(0, 0.64, 0.66);
    col.rotation.x = -0.18;
    bodyGroup.add(col);

    const bar = new THREE.Mesh(a.handlebarGeo, a.chromeMat);
    bar.position.set(0, 0.93, 0.60);
    bodyGroup.add(bar);

    for (const side of [-1, 1]) {
      const grip = new THREE.Mesh(a.gripGeo, a.rubberMat);
      grip.position.set(side * 0.24, 0.93, 0.58);
      grip.rotation.y = side * 0.22;
      bodyGroup.add(grip);
    }

    const meter = new THREE.Mesh(a.meterBoxGeo, a.frameMetalMat);
    meter.position.set(-0.26, 0.96, 0.69);
    bodyGroup.add(meter);

    const pedestal = new THREE.Mesh(a.driverPedestalGeo, a.frameMetalMat);
    pedestal.position.set(0, 0.44, 0.14);
    bodyGroup.add(pedestal);

    const dSeat = new THREE.Mesh(a.driverSeatGeo, a.seatMat);
    dSeat.position.set(0, 0.56, 0.14);
    bodyGroup.add(dSeat);

    const dBack = new THREE.Mesh(a.driverBackrestGeo, a.seatMat);
    dBack.position.set(0, 0.72, -0.02);
    bodyGroup.add(dBack);

    const partRail = new THREE.Mesh(a.partitionRailGeo, a.frameMetalMat);
    partRail.position.set(0, 0.89, -0.08);
    bodyGroup.add(partRail);

    const bench = new THREE.Mesh(a.rearBenchGeo, a.seatMat);
    bench.position.set(0, 0.54, -0.58);
    bodyGroup.add(bench);

    const backrest = new THREE.Mesh(a.rearBackrestGeo, a.seatMat);
    backrest.position.set(0, 0.80, -0.84);
    backrest.rotation.x = -0.16;
    bodyGroup.add(backrest);

    // Cute stylized angular Auto Driver leaning forward gripping the handlebars!
    const driverGroup = new THREE.Group();
    driverGroup.name = `${cfg.id}-driver`;
    driverGroup.userData.dynamic = true;
    driverGroup.position.set(0, 0.61, 0.16);
    bodyGroup.add(driverGroup);

    const hips = new THREE.Mesh(a.hipGeo, a.pantsMat);
    hips.position.set(0, 0.04, -0.01);
    driverGroup.add(hips);

    for (const side of [-1, 1]) {
      const thigh = new THREE.Mesh(a.thighGeo, a.pantsMat);
      thigh.position.set(side * 0.11, 0.04, 0.15);
      thigh.rotation.y = side * 0.14;
      driverGroup.add(thigh);

      const shin = new THREE.Mesh(a.shinGeo, a.pantsMat);
      shin.position.set(side * 0.14, -0.11, 0.27);
      shin.rotation.x = -0.22;
      driverGroup.add(shin);

      const sandal = new THREE.Mesh(a.sandalGeo, a.sandalMat);
      sandal.position.set(side * 0.14, -0.25, 0.34);
      driverGroup.add(sandal);
    }

    const torso = new THREE.Mesh(a.torsoGeo, shirtMat);
    torso.position.set(0, 0.25, 0.04);
    torso.rotation.x = 0.22;
    driverGroup.add(torso);

    // Arms reaching forward onto the handlebar rubber grips
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(a.armGeo, shirtMat);
      arm.position.set(side * 0.20, 0.36, 0.25);
      arm.rotation.x = 1.8;
      arm.rotation.z = side * 0.14;
      driverGroup.add(arm);

      const hand = new THREE.Mesh(a.handGeo, skinMat);
      hand.position.set(side * 0.23, 0.32, 0.42);
      driverGroup.add(hand);
    }

    const driverHead = new THREE.Group();
    driverHead.position.set(0, 0.47, 0.09);
    driverGroup.add(driverHead);

    const neck = new THREE.Mesh(a.neckGeo, skinMat);
    neck.position.set(0, -0.02, 0);
    driverHead.add(neck);

    const head = new THREE.Mesh(a.headGeo, skinMat);
    head.position.set(0, 0.11, 0);
    driverHead.add(head);

    const hair = new THREE.Mesh(a.hairGeo, a.hairMat);
    hair.position.set(0, 0.21, -0.01);
    driverHead.add(hair);

    const mustache = new THREE.Mesh(a.mustacheGeo, a.hairMat);
    mustache.position.set(0, 0.065, 0.108);
    driverHead.add(mustache);

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(a.eyeGeo, a.hairMat);
      eye.position.set(side * 0.052, 0.125, 0.108);
      driverHead.add(eye);
    }

    // Stylized playable kid silhouettes (hidden by default; shown when riding or hijacked-driving!)
    const kidDriver = this.buildKidRider('driver', a);
    kidDriver.group.name = `${cfg.id}-kid-driver`;
    kidDriver.group.userData.dynamic = true;
    kidDriver.group.position.set(0, 0.59, 0.19);
    kidDriver.group.visible = false;
    bodyGroup.add(kidDriver.group);

    const kidPassenger = this.buildKidRider('passenger', a);
    kidPassenger.group.name = `${cfg.id}-kid-passenger`;
    kidPassenger.group.userData.dynamic = true;
    kidPassenger.group.position.set(0, 0.60, -0.58);
    kidPassenger.group.visible = false;
    bodyGroup.add(kidPassenger.group);

    applyShadows(root, true, true);
    // Keep see-through windshield glass & glowing headlamp lens shadow-free
    glass.castShadow = false;
    glass.receiveShadow = false;
    lens.castShadow = false;
    backWin.castShadow = false;

    // Batch static body shell meshes (skipping dynamic subtrees & transparent glass)
    const batchResult = batchStaticGroup(bodyGroup, cfg.id);
    for (const geo of batchResult.disposables) {
      track(geo);
    }

    parentGroup.add(root);

    // Exhaust puff pool kept directly inside parentGroup so smoke trails behind in world space!
    const puffs: ExhaustPuff[] = [];
    for (let p = 0; p < 8; p++) {
      const material = track(
        new THREE.SpriteMaterial({
          map: a.puffTex,
          color: '#dfd8cb',
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      const sprite = new THREE.Sprite(material);
      sprite.userData.dynamic = true;
      sprite.visible = false;
      sprite.castShadow = false;
      sprite.receiveShadow = false;
      parentGroup.add(sprite);
      puffs.push({
        sprite,
        material,
        age: 0,
        maxAge: 0.95,
        active: false,
        vx: 0,
        vy: 0,
        vz: 0,
        baseOpacity: 0.34,
        baseScale: 0.14,
        scaleGrow: 0.36,
      });
    }

    // Two subtle golden painterly horn ripple rings popping from the nose when honking!
    const hornWaves: HornWave[] = [];
    for (let w = 0; w < 2; w++) {
      const material = track(
        new THREE.MeshBasicMaterial({
          color: '#ffd978',
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const mesh = new THREE.Mesh(a.hornRingGeo, material);
      mesh.userData.dynamic = true;
      mesh.visible = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      parentGroup.add(mesh);
      hornWaves.push({ mesh, material, age: 0, maxAge: 0.55, active: false });
    }

    const ejectedDriver = this.createEjectedDriver(
      `${cfg.id}-ejected-driver`,
      a,
      shirtMat,
      skinMat,
      parentGroup,
      track,
    );

    const loop = new RoundedRectLoop(cfg.lane);
    const startDistance = loop.findDistanceForPoint(cfg.startX, cfg.startZ);
    const sample: LoopSample = { x: cfg.startX, z: cfg.startZ, dirX: 0, dirZ: 1, curvature: 0 };
    loop.sample(startDistance, cfg.direction, sample);
    const startHeading = Math.atan2(sample.dirX, sample.dirZ);

    return {
      id: cfg.id,
      root,
      bodyGroup,
      frontForkPivot,
      frontWheel,
      rearLeftWheel,
      rearRightWheel,
      driverGroup,
      driverHead,
      kidDriverGroup: kidDriver.group,
      kidDriverHead: kidDriver.head,
      kidPassengerGroup: kidPassenger.group,
      kidPassengerHead: kidPassenger.head,
      ejectedDriver,
      wiperPivot,
      tailpipeLocal: new THREE.Vector3(0.35, 0.22, -1.32),
      hornOriginLocal: new THREE.Vector3(0, 0.78, 1.38),
      brakeLightMat,
      headLensMat,
      loop,
      direction: cfg.direction,
      cruiseSpeed: cfg.cruiseSpeed,
      phase: cfg.phase,
      puffs,
      hornWaves,
      mode: 'ai',
      hasDriver: true,
      distance: startDistance,
      posX: sample.x,
      posZ: sample.z,
      heading: startHeading,
      forwardX: sample.dirX,
      forwardZ: sample.dirZ,
      currentSpeed: cfg.cruiseSpeed,
      wheelSpin: 0,
      currentSteer: 0,
      rollZ: 0,
      isBraking: false,
      isTurbo: false,
      blocked: false,
      hornCooldown: 0,
      hornBounceTimer: 0,
      puffTimer: 0.25 + index * 0.2,
      puffCursor: 0,
      sample,
    };
  }

  private buildKidRider(
    variant: 'driver' | 'passenger',
    a: SharedAutoAssets,
  ): { group: THREE.Group; head: THREE.Group } {
    const group = new THREE.Group();
    const isDriver = variant === 'driver';

    const hips = new THREE.Mesh(a.kidHipGeo, a.kidShortsMat);
    hips.position.set(0, 0.04, -0.01);
    group.add(hips);

    for (const side of [-1, 1]) {
      const thigh = new THREE.Mesh(a.kidThighGeo, a.kidShortsMat);
      thigh.position.set(side * 0.082, 0.04, isDriver ? 0.12 : 0.13);
      thigh.rotation.y = side * (isDriver ? 0.12 : 0.06);
      group.add(thigh);

      const shin = new THREE.Mesh(a.kidShinGeo, a.kidSkinMat);
      shin.position.set(side * 0.095, -0.08, isDriver ? 0.22 : 0.23);
      shin.rotation.x = isDriver ? -0.26 : -0.04;
      group.add(shin);

      const shoe = new THREE.Mesh(a.kidShoeGeo, a.kidSneakerMat);
      shoe.position.set(side * 0.095, -0.185, isDriver ? 0.27 : 0.26);
      group.add(shoe);

      const sole = new THREE.Mesh(a.kidSoleGeo, a.kidSoleMat);
      sole.position.set(side * 0.095, -0.215, isDriver ? 0.27 : 0.26);
      group.add(sole);
    }

    const torso = new THREE.Mesh(a.kidTorsoGeo, a.kidShirtMat);
    torso.position.set(0, 0.21, isDriver ? 0.04 : -0.02);
    torso.rotation.x = isDriver ? 0.24 : -0.08;
    group.add(torso);

    const trim = new THREE.Mesh(a.kidTrimGeo, a.kidShirtTrimMat);
    trim.position.set(0, 0.12, isDriver ? 0.02 : -0.03);
    trim.rotation.x = isDriver ? 0.24 : -0.08;
    group.add(trim);

    const satchel = new THREE.Mesh(a.kidSatchelGeo, a.kidSatchelMat);
    satchel.position.set(-0.145, 0.15, isDriver ? 0.0 : -0.04);
    satchel.rotation.z = -0.12;
    group.add(satchel);

    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(a.kidArmGeo, a.kidShirtMat);
      const hand = new THREE.Mesh(a.kidHandGeo, a.kidSkinMat);
      if (isDriver) {
        arm.position.set(side * 0.175, 0.30, 0.22);
        arm.rotation.x = 1.72;
        arm.rotation.z = side * 0.16;
        hand.position.set(side * 0.21, 0.32, 0.37);
      } else {
        arm.position.set(side * 0.155, 0.22, 0.06);
        arm.rotation.x = 0.78;
        arm.rotation.z = side * 0.12;
        hand.position.set(side * 0.12, 0.11, 0.17);
      }
      group.add(arm);
      group.add(hand);
    }

    const head = new THREE.Group();
    head.position.set(0, 0.39, isDriver ? 0.09 : -0.03);
    group.add(head);

    const neck = new THREE.Mesh(a.neckGeo, a.kidSkinMat);
    neck.scale.setScalar(0.82);
    neck.position.set(0, -0.02, 0);
    head.add(neck);

    const skull = new THREE.Mesh(a.kidHeadGeo, a.kidSkinMat);
    skull.position.set(0, 0.1, 0);
    head.add(skull);

    const hairCap = new THREE.Mesh(a.kidHairGeo, a.hairMat);
    hairCap.position.set(0, 0.195, -0.01);
    head.add(hairCap);

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(a.eyeGeo, a.hairMat);
      eye.position.set(side * 0.05, 0.112, 0.105);
      head.add(eye);
    }

    return { group, head };
  }

  private createEjectedDriver(
    name: string,
    a: SharedAutoAssets,
    shirtMat: THREE.MeshStandardMaterial,
    skinMat: THREE.MeshStandardMaterial,
    parentGroup: THREE.Group,
    track: <T extends { dispose(): void }>(item: T) => T,
  ): EjectedDriver {
    const root = new THREE.Group();
    root.name = name;
    root.userData.dynamic = true;
    root.visible = false;

    const tumbleGroup = new THREE.Group();
    tumbleGroup.position.set(0, 0.61, 0);
    root.add(tumbleGroup);

    const hips = new THREE.Mesh(a.hipGeo, a.pantsMat);
    hips.position.set(0, 0.04, 0);
    tumbleGroup.add(hips);

    const torso = new THREE.Mesh(a.torsoGeo, shirtMat);
    torso.position.set(0, 0.28, 0);
    tumbleGroup.add(torso);

    const makeLeg = (side: -1 | 1): THREE.Group => {
      const legPivot = new THREE.Group();
      legPivot.position.set(side * 0.092, 0, 0);
      const upper = new THREE.Mesh(a.shinGeo, a.pantsMat);
      upper.scale.set(1.12, 1.05, 1.12);
      upper.position.set(0, -0.145, 0);
      legPivot.add(upper);

      const lower = new THREE.Mesh(a.shinGeo, a.pantsMat);
      lower.position.set(0, -0.425, 0);
      legPivot.add(lower);

      const sandal = new THREE.Mesh(a.sandalGeo, a.sandalMat);
      sandal.position.set(0, -0.585, 0.03);
      legPivot.add(sandal);
      return legPivot;
    };

    const leftLegPivot = makeLeg(1);
    const rightLegPivot = makeLeg(-1);
    tumbleGroup.add(leftLegPivot);
    tumbleGroup.add(rightLegPivot);

    const makeArm = (side: -1 | 1): THREE.Group => {
      const armPivot = new THREE.Group();
      armPivot.position.set(side * 0.205, 0.42, 0);
      const arm = new THREE.Mesh(a.armGeo, shirtMat);
      arm.position.set(0, -0.16, 0);
      armPivot.add(arm);

      const hand = new THREE.Mesh(a.handGeo, skinMat);
      hand.position.set(0, -0.35, 0);
      armPivot.add(hand);
      return armPivot;
    };

    const leftArmPivot = makeArm(1);
    const rightArmPivot = makeArm(-1);
    tumbleGroup.add(leftArmPivot);
    tumbleGroup.add(rightArmPivot);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.5, 0);
    tumbleGroup.add(headGroup);

    const neck = new THREE.Mesh(a.neckGeo, skinMat);
    neck.position.set(0, -0.02, 0);
    headGroup.add(neck);

    const head = new THREE.Mesh(a.headGeo, skinMat);
    head.position.set(0, 0.11, 0);
    headGroup.add(head);

    const hair = new THREE.Mesh(a.hairGeo, a.hairMat);
    hair.position.set(0, 0.21, -0.01);
    headGroup.add(hair);

    const mustache = new THREE.Mesh(a.mustacheGeo, a.hairMat);
    mustache.position.set(0, 0.065, 0.108);
    headGroup.add(mustache);

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(a.eyeGeo, a.hairMat);
      eye.position.set(side * 0.052, 0.125, 0.108);
      headGroup.add(eye);
    }

    applyShadows(root, true, true);
    parentGroup.add(root);

    const dustPuffs: ExhaustPuff[] = [];
    for (let i = 0; i < 6; i++) {
      const material = track(
        new THREE.SpriteMaterial({
          map: a.puffTex,
          color: '#e0ccb0',
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      const sprite = new THREE.Sprite(material);
      sprite.userData.dynamic = true;
      sprite.visible = false;
      sprite.castShadow = false;
      sprite.receiveShadow = false;
      parentGroup.add(sprite);
      dustPuffs.push({
        sprite,
        material,
        age: 0,
        maxAge: 0.65,
        active: false,
        vx: 0,
        vy: 0,
        vz: 0,
        baseOpacity: 0.52,
        baseScale: 0.18,
        scaleGrow: 0.44,
      });
    }

    return {
      root,
      tumbleGroup,
      leftArmPivot,
      rightArmPivot,
      leftLegPivot,
      rightLegPivot,
      headGroup,
      dustPuffs,
      dustCursor: 0,
      state: 'hidden',
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spinX: 0,
      spinZ: 0,
      flightTime: 0,
      reactTimer: 0,
      idlePhase: Math.random() * Math.PI * 2,
    };
  }

  private isSpotClear(
    x: number,
    z: number,
    radius: number,
    ignoreAutoId?: string,
    checkAutos = false,
  ): boolean {
    if (
      x < WORLD_LAYOUT.walkBounds.minX + radius ||
      x > WORLD_LAYOUT.walkBounds.maxX - radius ||
      z < WORLD_LAYOUT.walkBounds.minZ + radius ||
      z > WORLD_LAYOUT.walkBounds.maxZ - radius
    ) {
      return false;
    }

    const rSq = radius * radius;
    for (let i = 0; i < STATIC_COLLIDERS.length; i++) {
      const col = STATIC_COLLIDERS[i];
      const cx = THREE.MathUtils.clamp(x, col.minX, col.maxX);
      const cz = THREE.MathUtils.clamp(z, col.minZ, col.maxZ);
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz < rSq) return false;
    }

    if (checkAutos) {
      const minDist = CAPSULE_RADIUS + radius;
      const minDistSq = minDist * minDist;
      for (const other of this.autos) {
        if (other.id === ignoreAutoId) continue;
        const proj = THREE.MathUtils.clamp(
          (x - other.posX) * other.forwardX + (z - other.posZ) * other.forwardZ,
          -CAPSULE_OFFSET,
          CAPSULE_OFFSET,
        );
        const cx = other.posX + other.forwardX * proj;
        const cz = other.posZ + other.forwardZ * proj;
        const dx = x - cx;
        const dz = z - cz;
        if (dx * dx + dz * dz < minDistSq) return false;
      }
    }

    return true;
  }

  private ejectDriverFromAuto(auto: AutoInstance): void {
    auto.hasDriver = false;
    auto.driverGroup.visible = false;

    const leftX = Math.cos(auto.heading);
    const leftZ = -Math.sin(auto.heading);

    // Prefer whichever ±1.9m roadside target is clear of buildings/bollards
    const leftTargetX = auto.posX + leftX * EJECT_DISTANCE;
    const leftTargetZ = auto.posZ + leftZ * EJECT_DISTANCE;
    const rightTargetX = auto.posX - leftX * EJECT_DISTANCE;
    const rightTargetZ = auto.posZ - leftZ * EJECT_DISTANCE;

    let sideSign = 1;
    let targetX = leftTargetX;
    let targetZ = leftTargetZ;

    if (this.isSpotClear(leftTargetX, leftTargetZ, 0.42, auto.id, false)) {
      sideSign = 1;
      targetX = leftTargetX;
      targetZ = leftTargetZ;
    } else if (this.isSpotClear(rightTargetX, rightTargetZ, 0.42, auto.id, false)) {
      sideSign = -1;
      targetX = rightTargetX;
      targetZ = rightTargetZ;
    } else {
      // Pick whichever clamped side stays farther from auto center
      const lcx = THREE.MathUtils.clamp(
        leftTargetX,
        WORLD_LAYOUT.walkBounds.minX + 0.5,
        WORLD_LAYOUT.walkBounds.maxX - 0.5,
      );
      const lcz = THREE.MathUtils.clamp(
        leftTargetZ,
        WORLD_LAYOUT.walkBounds.minZ + 0.5,
        WORLD_LAYOUT.walkBounds.maxZ - 0.5,
      );
      const rcx = THREE.MathUtils.clamp(
        rightTargetX,
        WORLD_LAYOUT.walkBounds.minX + 0.5,
        WORLD_LAYOUT.walkBounds.maxX - 0.5,
      );
      const rcz = THREE.MathUtils.clamp(
        rightTargetZ,
        WORLD_LAYOUT.walkBounds.minZ + 0.5,
        WORLD_LAYOUT.walkBounds.maxZ - 0.5,
      );
      const lDistSq = (lcx - auto.posX) ** 2 + (lcz - auto.posZ) ** 2;
      const rDistSq = (rcx - auto.posX) ** 2 + (rcz - auto.posZ) ** 2;
      if (rDistSq > lDistSq) {
        sideSign = -1;
        targetX = rcx;
        targetZ = rcz;
      } else {
        sideSign = 1;
        targetX = lcx;
        targetZ = lcz;
      }
    }

    const ejected = auto.ejectedDriver;
    const startX = auto.posX + leftX * sideSign * 0.48;
    const startY = 0.72;
    const startZ = auto.posZ + leftZ * sideSign * 0.48;

    // Solve ballistic flight time for y(t) = startY + EJECT_VY * t - 0.5 * EJECT_GRAVITY * t^2 = 0
    const disc = EJECT_VY * EJECT_VY + 2 * EJECT_GRAVITY * startY;
    const flightDuration = (EJECT_VY + Math.sqrt(disc)) / EJECT_GRAVITY;

    ejected.state = 'flight';
    ejected.x = startX;
    ejected.y = startY;
    ejected.z = startZ;
    ejected.vx = (targetX - startX) / flightDuration;
    ejected.vy = EJECT_VY;
    ejected.vz = (targetZ - startZ) / flightDuration;
    ejected.spinX = sideSign * 9.5;
    ejected.spinZ = -sideSign * 11.5;
    ejected.flightTime = 0;
    ejected.reactTimer = 0;
    ejected.root.visible = true;
    ejected.root.position.set(startX, startY, startZ);
    ejected.root.rotation.set(0, auto.heading, 0);
    ejected.tumbleGroup.rotation.set(0, 0, 0);

    ejected.dustCursor = this.spawnDustPuffs(
      ejected.dustPuffs,
      ejected.dustCursor,
      startX,
      0.55,
      startZ,
      2,
      1.1,
    );
  }

  private spawnDustPuffs(
    pool: ExhaustPuff[],
    cursorStart: number,
    x: number,
    y: number,
    z: number,
    count: number,
    spread: number,
  ): number {
    let cursor = cursorStart;
    for (let i = 0; i < count; i++) {
      const puff = pool[cursor];
      cursor = (cursor + 1) % pool.length;
      const ang = (i / Math.max(count, 1)) * Math.PI * 2 + Math.random() * 0.5;
      puff.sprite.position.set(x + Math.cos(ang) * 0.14, y, z + Math.sin(ang) * 0.14);
      puff.sprite.scale.setScalar(0.18);
      puff.sprite.visible = true;
      puff.age = 0;
      puff.maxAge = 0.55 + Math.random() * 0.2;
      puff.active = true;
      puff.vx = Math.cos(ang) * spread;
      puff.vy = 0.48 + Math.random() * 0.35;
      puff.vz = Math.sin(ang) * spread;
      puff.baseOpacity = 0.52;
      puff.baseScale = 0.18;
      puff.scaleGrow = 0.44;
      puff.material.opacity = puff.baseOpacity;
    }
    return cursor;
  }

  private spawnHornWaves(auto: AutoInstance): void {
    this.tempVec.copy(auto.hornOriginLocal).applyMatrix4(auto.root.matrixWorld);
    this.tempDir.set(auto.forwardX, 0, auto.forwardZ).normalize();
    this.tempQuat.setFromUnitVectors(this.zAxis, this.tempDir);

    for (let i = 0; i < auto.hornWaves.length; i++) {
      const wave = auto.hornWaves[i];
      wave.active = true;
      wave.age = -i * 0.14;
      wave.maxAge = 0.52;
      wave.mesh.position.copy(this.tempVec);
      wave.mesh.quaternion.copy(this.tempQuat);
      wave.mesh.scale.setScalar(0.5);
      wave.material.opacity = 0;
      wave.mesh.visible = false;
    }
  }

  private resolveHijackedCollisions(auto: AutoInstance, prevSpeed: number): void {
    let hitStatic = false;
    let hitStaticNx = 0;
    let hitStaticNz = 0;
    let hitBounds = false;
    let hitBoundNx = 0;
    let hitBoundNz = 0;
    const hitAutos: AutoInstance[] = [];

    const boundMinX = WORLD_LAYOUT.walkBounds.minX + AUTO_WALK_MARGIN;
    const boundMaxX = WORLD_LAYOUT.walkBounds.maxX - AUTO_WALK_MARGIN;
    const boundMinZ = WORLD_LAYOUT.walkBounds.minZ + AUTO_WALK_MARGIN;
    const boundMaxZ = WORLD_LAYOUT.walkBounds.maxZ - AUTO_WALK_MARGIN;
    const rSq = CAPSULE_RADIUS * CAPSULE_RADIUS;
    const autoMinDist = CAPSULE_RADIUS * 2;
    const autoMinDistSq = autoMinDist * autoMinDist;

    for (let iter = 0; iter < 2; iter++) {
      // 1. Static AABB colliders (buildings, shops, stalls, carts, lamps, crates, NPCs)
      for (let oi = 0; oi < CIRCLE_OFFSETS.length; oi++) {
        const offset = CIRCLE_OFFSETS[oi];
        for (let ci = 0; ci < STATIC_COLLIDERS.length; ci++) {
          const cx = auto.posX + auto.forwardX * offset;
          const cz = auto.posZ + auto.forwardZ * offset;
          const col = STATIC_COLLIDERS[ci];
          const closestX = THREE.MathUtils.clamp(cx, col.minX, col.maxX);
          const closestZ = THREE.MathUtils.clamp(cz, col.minZ, col.maxZ);
          const dx = cx - closestX;
          const dz = cz - closestZ;
          const distSq = dx * dx + dz * dz;
          if (distSq < rSq) {
            let nx = 0;
            let nz = 0;
            let pen = 0;
            if (distSq > 1e-8) {
              const dist = Math.sqrt(distSq);
              nx = dx / dist;
              nz = dz / dist;
              pen = CAPSULE_RADIUS - dist;
            } else {
              const penLeft = cx - col.minX;
              const penRight = col.maxX - cx;
              const penBack = cz - col.minZ;
              const penFront = col.maxZ - cz;
              const minPen = Math.min(penLeft, penRight, penBack, penFront);
              if (minPen === penLeft) {
                nx = -1;
                pen = penLeft + CAPSULE_RADIUS;
              } else if (minPen === penRight) {
                nx = 1;
                pen = penRight + CAPSULE_RADIUS;
              } else if (minPen === penBack) {
                nz = -1;
                pen = penBack + CAPSULE_RADIUS;
              } else {
                nz = 1;
                pen = penFront + CAPSULE_RADIUS;
              }
            }
            auto.posX += nx * pen;
            auto.posZ += nz * pen;
            hitStatic = true;
            hitStaticNx += nx;
            hitStaticNz += nz;
          }
        }
      }

      // 2. Outer walkBounds with 0.78m margin (both front & rear capsule circles)
      for (let oi = 0; oi < END_CIRCLE_OFFSETS.length; oi++) {
        const offset = END_CIRCLE_OFFSETS[oi];
        const cx = auto.posX + auto.forwardX * offset;
        if (cx < boundMinX) {
          auto.posX += boundMinX - cx;
          hitBounds = true;
          hitBoundNx += 1;
        } else if (cx > boundMaxX) {
          auto.posX += boundMaxX - cx;
          hitBounds = true;
          hitBoundNx -= 1;
        }
        const cz = auto.posZ + auto.forwardZ * offset;
        if (cz < boundMinZ) {
          auto.posZ += boundMinZ - cz;
          hitBounds = true;
          hitBoundNz += 1;
        } else if (cz > boundMaxZ) {
          auto.posZ += boundMaxZ - cz;
          hitBounds = true;
          hitBoundNz -= 1;
        }
      }

      // 3. Hard bumper collisions against the other tuk-tuks
      for (const other of this.autos) {
        if (other.id === auto.id) continue;
        for (let oi = 0; oi < CIRCLE_OFFSETS.length; oi++) {
          const offset = CIRCLE_OFFSETS[oi];
          const cx = auto.posX + auto.forwardX * offset;
          const cz = auto.posZ + auto.forwardZ * offset;
          const proj = THREE.MathUtils.clamp(
            (cx - other.posX) * other.forwardX + (cz - other.posZ) * other.forwardZ,
            -CAPSULE_OFFSET,
            CAPSULE_OFFSET,
          );
          const ox = other.posX + other.forwardX * proj;
          const oz = other.posZ + other.forwardZ * proj;
          const dx = cx - ox;
          const dz = cz - oz;
          const distSq = dx * dx + dz * dz;
          if (distSq < autoMinDistSq) {
            let nx = 0;
            let nz = 0;
            let pen = 0;
            if (distSq > 1e-8) {
              const dist = Math.sqrt(distSq);
              nx = dx / dist;
              nz = dz / dist;
              pen = autoMinDist - dist;
            } else {
              nx = Math.cos(other.heading);
              nz = -Math.sin(other.heading);
              pen = autoMinDist;
            }
            auto.posX += nx * pen;
            auto.posZ += nz * pen;
            if (!hitAutos.includes(other)) {
              hitAutos.push(other);
            }
          }
        }
      }
    }

    if (hitAutos.length > 0) {
      if (Math.abs(auto.currentSpeed) > 0.45) {
        auto.currentSpeed = THREE.MathUtils.clamp(-auto.currentSpeed * 0.34, -2.4, 2.4);
      } else {
        auto.currentSpeed *= 0.25;
      }

      if (this.collisionCooldown <= 0) {
        this.collisionCooldown = COLLISION_COOLDOWN_SEC;
        this.callbacks.onCollision?.();
      }

      for (const other of hitAutos) {
        if (other.hornCooldown <= 0 && other.hornBounceTimer <= 0.05) {
          other.hornCooldown = 1.6;
          other.hornBounceTimer = 0.5;
          this.spawnHornWaves(other);
          this.callbacks.onHorn?.();
        }
      }
      return;
    }

    if (hitStatic || hitBounds) {
      const combNx = hitStaticNx + hitBoundNx;
      const combNz = hitStaticNz + hitBoundNz;
      const len = Math.hypot(combNx, combNz);
      let impactDot = 0;
      if (len > 1e-5) {
        const velSign = auto.currentSpeed >= 0 ? 1 : -1;
        impactDot = -(auto.forwardX * velSign * (combNx / len) + auto.forwardZ * velSign * (combNz / len));
      }

      if (impactDot > 0.2) {
        auto.currentSpeed *= 0.35;
        if (Math.abs(prevSpeed) > 1.0 && this.collisionCooldown <= 0) {
          this.collisionCooldown = COLLISION_COOLDOWN_SEC;
          this.callbacks.onCollision?.();
        }
      } else {
        // Gentle scrape damping while sliding cleanly along walls
        auto.currentSpeed *= 0.94;
      }
    }
  }

  private updateAll(elapsedTime: number, dt: number): void {
    if (this.collisionCooldown > 0) {
      this.collisionCooldown = Math.max(0, this.collisionCooldown - dt);
    }

    for (const auto of this.autos) {
      if (auto.hornCooldown > 0) auto.hornCooldown = Math.max(0, auto.hornCooldown - dt);
      if (auto.hornBounceTimer > 0) auto.hornBounceTimer = Math.max(0, auto.hornBounceTimer - dt);

      if (auto.mode === 'ai' || auto.mode === 'passenger') {
        auto.isTurbo = false;
        auto.isBraking = false;

        // Obstacle avoidance check: narrow forward cone for kid (when on foot) and other autos
        let nowBlocked = false;
        if (this.hasKidPosition && this.activeAutoId === null) {
          const dx = this.kidPosition.x - auto.posX;
          const dz = this.kidPosition.z - auto.posZ;
          const dist = Math.hypot(dx, dz);
          const forwardDist = dx * auto.forwardX + dz * auto.forwardZ;
          const lateral = Math.abs(dx * -auto.forwardZ + dz * auto.forwardX);
          const dot = dist > 0.001 ? forwardDist / dist : 0;
          if (
            forwardDist > 0.0 &&
            dist < DETECT_DISTANCE &&
            dot > DETECT_CONE_DOT &&
            lateral < DETECT_LATERAL_HALF
          ) {
            nowBlocked = true;
          }
        }

        if (!nowBlocked) {
          for (const other of this.autos) {
            if (other.id === auto.id) continue;
            const dx = other.posX - auto.posX;
            const dz = other.posZ - auto.posZ;
            const dist = Math.hypot(dx, dz);
            const forwardDist = dx * auto.forwardX + dz * auto.forwardZ;
            const lateral = Math.abs(dx * -auto.forwardZ + dz * auto.forwardX);
            const dot = dist > 0.001 ? forwardDist / dist : 0;
            if (
              forwardDist > 0.0 &&
              dist < DETECT_AUTO_DISTANCE &&
              dot > DETECT_CONE_DOT &&
              lateral < DETECT_LATERAL_HALF
            ) {
              nowBlocked = true;
              break;
            }
          }
        }

        // Trigger polite cheeky horn once upon spotting an obstacle (with 4.5s cooldown)
        if (nowBlocked && !auto.blocked && auto.hornCooldown <= 0) {
          auto.hornCooldown = HORN_COOLDOWN_SEC;
          auto.hornBounceTimer = 0.5;
          this.spawnHornWaves(auto);
          this.callbacks.onHorn?.();
        }
        auto.blocked = nowBlocked;

        // Smooth braking & acceleration
        const targetSpeed = nowBlocked ? 0 : auto.cruiseSpeed;
        const accel = targetSpeed < auto.currentSpeed ? 5.2 : 2.3;
        if (auto.currentSpeed < targetSpeed) {
          auto.currentSpeed = Math.min(targetSpeed, auto.currentSpeed + accel * dt);
        } else if (auto.currentSpeed > targetSpeed) {
          auto.currentSpeed = Math.max(targetSpeed, auto.currentSpeed - accel * dt);
        }
        auto.isBraking = nowBlocked || auto.currentSpeed < auto.cruiseSpeed * 0.65;

        // Advance along rounded-rectangle loop at exact arc length speed
        const travel = auto.currentSpeed * dt;
        auto.distance =
          ((auto.distance + auto.direction * travel) % auto.loop.totalLength + auto.loop.totalLength) %
          auto.loop.totalLength;
        auto.wheelSpin += travel / WHEEL_RADIUS;
      } else if (auto.mode === 'hijacked') {
        const throttle = this.driveInput.throttle;
        const steer = this.driveInput.steer;
        const turbo = this.driveInput.turbo && throttle > 0.05;
        auto.isTurbo = turbo;
        auto.blocked = false;

        const maxFwd = turbo ? MAX_TURBO_SPEED : MAX_FWD_SPEED;
        const prevSpeed = auto.currentSpeed;
        const opposing =
          (throttle > 0.05 && auto.currentSpeed < -0.15) ||
          (throttle < -0.05 && auto.currentSpeed > 0.15);
        auto.isBraking = opposing || (throttle < -0.1 && Math.abs(auto.currentSpeed) > 0.1);

        if (Math.abs(throttle) > 0.02) {
          if (opposing) {
            const brakeDecel = 15.0 * dt;
            if (auto.currentSpeed > 0) {
              auto.currentSpeed = Math.max(0, auto.currentSpeed - brakeDecel);
            } else {
              auto.currentSpeed = Math.min(0, auto.currentSpeed + brakeDecel);
            }
          } else if (throttle > 0) {
            const target = throttle * maxFwd;
            const rate = turbo ? 13.5 : 9.5;
            if (auto.currentSpeed < target) {
              auto.currentSpeed = Math.min(target, auto.currentSpeed + rate * dt);
            } else {
              auto.currentSpeed = Math.max(target, auto.currentSpeed - 6.5 * dt);
            }
          } else {
            const target = throttle * MAX_REV_SPEED;
            auto.currentSpeed = Math.max(target, auto.currentSpeed - 6.5 * dt);
          }
        } else {
          // Natural coasting drag
          const drag = 5.8 * dt;
          if (Math.abs(auto.currentSpeed) <= drag) {
            auto.currentSpeed = 0;
          } else {
            auto.currentSpeed -= Math.sign(auto.currentSpeed) * drag;
          }
        }

        // Crisp bicycle-model front wheel steering
        const targetSteer = THREE.MathUtils.clamp(steer * MAX_STEER_ANGLE, -MAX_STEER_ANGLE, MAX_STEER_ANGLE);
        auto.currentSteer = THREE.MathUtils.lerp(auto.currentSteer, targetSteer, Math.min(1, dt * 11));
        const angularVel = (auto.currentSpeed / WHEELBASE) * Math.tan(auto.currentSteer);
        auto.heading += angularVel * dt;
        auto.forwardX = Math.sin(auto.heading);
        auto.forwardZ = Math.cos(auto.heading);

        const travel = auto.currentSpeed * dt;
        auto.posX += auto.forwardX * travel;
        auto.posZ += auto.forwardZ * travel;

        this.resolveHijackedCollisions(auto, prevSpeed);

        auto.wheelSpin += (auto.currentSpeed * dt) / WHEEL_RADIUS;
        const targetRoll = THREE.MathUtils.clamp(-angularVel * Math.abs(auto.currentSpeed) * 0.014, -0.065, 0.065);
        auto.rollZ = THREE.MathUtils.lerp(auto.rollZ, targetRoll, Math.min(1, dt * 9));
      } else {
        // Parked auto stays solid and motionless until hijacked/driven again
        auto.isTurbo = false;
        auto.isBraking = false;
        auto.currentSpeed = 0;
        auto.rollZ = THREE.MathUtils.lerp(auto.rollZ, 0, Math.min(1, dt * 8));
      }

      this.applyAutoTransform(auto, elapsedTime, dt);
      this.updatePuffs(auto, dt);
      this.updateHornWaves(auto, dt);
      this.updateEjectedDriver(auto.ejectedDriver, auto, dt);
    }
  }

  private updateEjectedDriver(ejected: EjectedDriver, auto: AutoInstance, dt: number): void {
    if (ejected.state === 'hidden') {
      // Keep any lingering dust puffs fading cleanly
      this.stepPuffPool(ejected.dustPuffs, dt);
      return;
    }

    if (ejected.state === 'flight') {
      ejected.flightTime += dt;
      ejected.x += ejected.vx * dt;
      ejected.vy -= EJECT_GRAVITY * dt;
      ejected.y += ejected.vy * dt;
      ejected.z += ejected.vz * dt;

      ejected.tumbleGroup.rotation.x += ejected.spinX * dt;
      ejected.tumbleGroup.rotation.z += ejected.spinZ * dt;

      // Wild cartoon flailing arms & legs mid-air
      ejected.leftArmPivot.rotation.x = -2.4 + Math.sin(ejected.flightTime * 24) * 0.9;
      ejected.rightArmPivot.rotation.x = -2.4 - Math.sin(ejected.flightTime * 24) * 0.9;
      ejected.leftLegPivot.rotation.x = Math.sin(ejected.flightTime * 22) * 0.7;
      ejected.rightLegPivot.rotation.x = -Math.sin(ejected.flightTime * 22) * 0.7;

      if (ejected.y <= 0) {
        ejected.y = 0;
        ejected.vy = 0;
        ejected.state = 'react';
        ejected.reactTimer = EJECT_REACT_SEC;
        ejected.tumbleGroup.rotation.set(0, 0, 0);
        ejected.leftLegPivot.rotation.set(0, 0, 0);
        ejected.rightLegPivot.rotation.set(0, 0, 0);
        ejected.dustCursor = this.spawnDustPuffs(
          ejected.dustPuffs,
          ejected.dustCursor,
          ejected.x,
          0.16,
          ejected.z,
          4,
          1.45,
        );
      }

      ejected.root.position.set(ejected.x, ejected.y, ejected.z);
    } else if (ejected.state === 'react') {
      ejected.reactTimer -= dt;
      const t = EJECT_REACT_SEC - ejected.reactTimer;

      // Turn indignantly toward the hijacked auto
      const toAutoYaw = Math.atan2(auto.posX - ejected.x, auto.posZ - ejected.z);
      ejected.root.rotation.y = toAutoYaw;

      const hop = Math.abs(Math.sin(t * 11.0)) * 0.085;
      ejected.root.position.set(ejected.x, hop, ejected.z);

      // Furious double-hand wave & head shake
      ejected.leftArmPivot.rotation.x = -2.55 + Math.sin(t * 18.0) * 0.42;
      ejected.leftArmPivot.rotation.z = 0.28 + Math.sin(t * 14.0) * 0.28;
      ejected.rightArmPivot.rotation.x = -2.55 - Math.sin(t * 18.0) * 0.42;
      ejected.rightArmPivot.rotation.z = -0.28 - Math.sin(t * 14.0) * 0.28;
      ejected.headGroup.rotation.y = Math.sin(t * 16.0) * 0.28;
      ejected.leftLegPivot.rotation.x = Math.sin(t * 11.0) * 0.14;
      ejected.rightLegPivot.rotation.x = -Math.sin(t * 11.0) * 0.14;

      if (ejected.reactTimer <= 0) {
        ejected.state = 'idle';
        ejected.root.position.set(ejected.x, 0, ejected.z);
        ejected.leftLegPivot.rotation.set(0, 0, 0);
        ejected.rightLegPivot.rotation.set(0, 0, 0);
        ejected.headGroup.rotation.set(0, 0, 0);
      }
    } else {
      // Calm harmless idle standing pose nearby on the street
      ejected.idlePhase += dt;
      ejected.root.position.set(ejected.x, 0, ejected.z);
      ejected.leftArmPivot.rotation.x = THREE.MathUtils.lerp(ejected.leftArmPivot.rotation.x, 0, Math.min(1, dt * 6));
      ejected.rightArmPivot.rotation.x = THREE.MathUtils.lerp(ejected.rightArmPivot.rotation.x, 0, Math.min(1, dt * 6));
      ejected.leftArmPivot.rotation.z = THREE.MathUtils.lerp(ejected.leftArmPivot.rotation.z, 0.12, Math.min(1, dt * 6));
      ejected.rightArmPivot.rotation.z = THREE.MathUtils.lerp(ejected.rightArmPivot.rotation.z, -0.12, Math.min(1, dt * 6));
      ejected.headGroup.rotation.x = Math.sin(ejected.idlePhase * 1.4) * 0.03;
    }

    this.stepPuffPool(ejected.dustPuffs, dt);
  }

  private applyAutoTransform(auto: AutoInstance, elapsedTime: number, dt = 0): void {
    if (auto.mode === 'ai' || auto.mode === 'passenger') {
      auto.loop.sample(auto.distance, auto.direction, auto.sample);
      const s = auto.sample;
      auto.posX = s.x;
      auto.posZ = s.z;
      auto.forwardX = s.dirX;
      auto.forwardZ = s.dirZ;
      auto.heading = Math.atan2(s.dirX, s.dirZ);

      const targetSteer = THREE.MathUtils.clamp(
        Math.atan(WHEELBASE * s.curvature),
        -MAX_STEER_ANGLE,
        MAX_STEER_ANGLE,
      );
      const steerBlend = dt > 0 ? Math.min(1, dt * 8) : 1;
      auto.currentSteer = THREE.MathUtils.lerp(auto.currentSteer, targetSteer, steerBlend);
      const targetRoll = THREE.MathUtils.clamp(-s.curvature * auto.currentSpeed * 0.035, -0.045, 0.045);
      auto.rollZ = dt > 0 ? THREE.MathUtils.lerp(auto.rollZ, targetRoll, Math.min(1, dt * 8)) : targetRoll;
    } else {
      auto.forwardX = Math.sin(auto.heading);
      auto.forwardZ = Math.cos(auto.heading);
    }

    auto.root.position.set(auto.posX, 0, auto.posZ);
    auto.root.rotation.set(0, auto.heading, 0);

    // Subtle chassis engine micro-bob + playful horn hop!
    const engineAmp = auto.mode === 'parked' ? 0 : auto.isTurbo ? 0.011 : 0.006;
    const engineBob = Math.sin(elapsedTime * (auto.isTurbo ? 38 : 26) + auto.phase) * engineAmp;
    const hornHop =
      auto.hornBounceTimer > 0
        ? Math.sin((auto.hornBounceTimer / 0.5) * Math.PI * 2) * 0.032 * (auto.hornBounceTimer / 0.5)
        : 0;
    auto.bodyGroup.position.y = engineBob + Math.max(0, hornHop);
    auto.bodyGroup.rotation.z = auto.rollZ;

    // Spin all 3 wheels smoothly forward matching real travel distance
    auto.frontWheel.rotation.x = auto.wheelSpin;
    auto.rearLeftWheel.rotation.x = auto.wheelSpin;
    auto.rearRightWheel.rotation.x = auto.wheelSpin;

    // Steer front wheel & mudguard + active rider head look
    auto.frontForkPivot.rotation.y = auto.currentSteer;
    auto.driverHead.rotation.y = auto.currentSteer * 0.48;
    auto.kidDriverHead.rotation.y = auto.currentSteer * 0.46;
    if (auto.mode === 'passenger') {
      auto.kidPassengerHead.rotation.y =
        auto.currentSteer * 0.32 + Math.sin(elapsedTime * 1.6 + auto.phase) * 0.14;
      auto.kidPassengerHead.rotation.x = Math.sin(elapsedTime * 5.2 + auto.phase) * 0.04;
    }

    // Subtle windshield wiper idle twitch
    auto.wiperPivot.rotation.z =
      auto.mode === 'parked' ? -0.45 : -0.45 + Math.sin(elapsedTime * 0.8 + auto.phase) * 0.04;

    // Dynamic brake light glow when slowing/braking/reversing & headlamp flash on horn or turbo!
    const targetBrakeGlow =
      auto.mode === 'parked' ? 0.24 : auto.isBraking ? 1.65 : 0.42;
    auto.brakeLightMat.emissiveIntensity = THREE.MathUtils.lerp(
      auto.brakeLightMat.emissiveIntensity,
      targetBrakeGlow,
      dt > 0 ? Math.min(1, dt * 10) : 1,
    );
    const baseHeadGlow = auto.mode === 'parked' ? 0.32 : auto.isTurbo ? 1.15 : 0.72;
    const headFlash =
      auto.hornBounceTimer > 0 && Math.sin(auto.hornBounceTimer * 32) > 0 ? 1.85 : baseHeadGlow;
    auto.headLensMat.emissiveIntensity = headFlash;

    auto.root.updateMatrixWorld(false);
  }

  private updatePuffs(auto: AutoInstance, dt: number): void {
    if (auto.mode !== 'parked') {
      auto.puffTimer -= dt;
      if (auto.puffTimer <= 0) {
        auto.puffTimer = auto.isTurbo ? 0.08 : Math.abs(auto.currentSpeed) > 0.3 ? 0.26 : 0.52;
        const puff = auto.puffs[auto.puffCursor];
        auto.puffCursor = (auto.puffCursor + 1) % auto.puffs.length;

        this.tempVec.copy(auto.tailpipeLocal).applyMatrix4(auto.root.matrixWorld);
        puff.sprite.position.copy(this.tempVec);
        puff.baseScale = auto.isTurbo ? 0.2 : 0.14;
        puff.scaleGrow = auto.isTurbo ? 0.48 : 0.36;
        puff.baseOpacity = auto.isTurbo ? 0.52 : 0.34;
        puff.sprite.scale.setScalar(puff.baseScale);
        puff.sprite.visible = true;
        puff.age = 0;
        puff.maxAge = auto.isTurbo ? 0.65 : 0.9;
        puff.active = true;
        const kick = auto.isTurbo ? 1.6 : 0.55;
        puff.vx = -auto.forwardX * kick;
        puff.vy = auto.isTurbo ? 0.46 : 0.32;
        puff.vz = -auto.forwardZ * kick;
        puff.material.opacity = puff.baseOpacity;
      }
    }

    this.stepPuffPool(auto.puffs, dt);
  }

  private stepPuffPool(pool: ExhaustPuff[], dt: number): void {
    for (const puff of pool) {
      if (!puff.active) continue;
      puff.age += dt;
      if (puff.age >= puff.maxAge) {
        puff.active = false;
        puff.sprite.visible = false;
        puff.material.opacity = 0;
        continue;
      }
      const p = puff.age / puff.maxAge;
      puff.sprite.position.x += puff.vx * dt;
      puff.sprite.position.y += puff.vy * dt;
      puff.sprite.position.z += puff.vz * dt;
      puff.vy += 0.14 * dt;
      puff.sprite.scale.setScalar(puff.baseScale + p * puff.scaleGrow);
      puff.material.opacity = (1 - p) * (1 - p) * puff.baseOpacity;
    }
  }

  private updateHornWaves(auto: AutoInstance, dt: number): void {
    for (const wave of auto.hornWaves) {
      if (!wave.active) continue;
      wave.age += dt;
      if (wave.age < 0) continue;
      if (wave.age >= wave.maxAge) {
        wave.active = false;
        wave.mesh.visible = false;
        wave.material.opacity = 0;
        continue;
      }
      const p = wave.age / wave.maxAge;
      wave.mesh.visible = true;
      // Gently drift outward along forward vector at trigger time
      this.tempDir.set(0, 0, 1).applyQuaternion(wave.mesh.quaternion);
      wave.mesh.position.addScaledVector(this.tempDir, dt * 1.15);
      wave.mesh.scale.setScalar(0.55 + p * 2.1);
      wave.material.opacity = (1 - p) * 0.72;
    }
  }
}
