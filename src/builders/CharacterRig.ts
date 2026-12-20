import * as THREE from 'three';
import { PALETTE } from '../config/palette';
import { PainterlyMaterials, applyShadows } from '../art/PainterlyMaterials';
import { batchStaticGroup } from '../core/MeshBatcher';

export type CharacterPose =
  | 'standing'
  | 'seated'
  | 'vendor-stir'
  | 'customer-cup'
  | 'elder-clasped'
  | 'leaning-stall'
  | 'helper-crouch';

export type LowerGarment =
  | 'trousers'
  | 'rolled-trousers'
  | 'shorts'
  | 'dhoti'
  | 'pyjama'
  | 'saree';

export type HairStyle =
  | 'short-styled'
  | 'grey-elder'
  | 'side-bun'
  | 'blue-cap'
  | 'dark-cap';

export type HeldPropKind = 'none' | 'ladle' | 'cone' | 'cup' | 'orange-packet';

export type SeatStyle =
  | 'none'
  | 'wooden-stool'
  | 'concrete-block'
  | 'wooden-crate'
  | 'low-box';

export interface CharacterSpec {
  readonly id: string;
  readonly pose: CharacterPose;
  /** Target standing height in meters (default 1.72). */
  readonly height?: number;
  /** Horizontal shoulder/torso width multiplier (default 1.0). */
  readonly buildScale?: number;
  readonly skinColor: string;
  readonly shirtColor: string;
  readonly shirtShadowTint?: string;
  readonly shirtStyle?: 'shirt' | 'rolled-shirt' | 'kurta' | 'blouse';
  readonly lowerGarment: LowerGarment;
  readonly lowerColor: string;
  readonly lowerShadowTint?: string;
  readonly hairStyle: HairStyle;
  readonly hairColor?: string;
  readonly capColor?: string;
  readonly mustacheColor?: string;
  readonly hasBindi?: boolean;
  readonly sandalColor?: string;
  readonly sareeBlouseColor?: string;
  readonly heldProp?: HeldPropKind;
  readonly seatStyle?: SeatStyle;
  /** Seat surface Y above local ground (default 0.43). */
  readonly seatY?: number;
  /** Thigh horizontal splay angle in radians (used for seated wide stance). */
  readonly legSpread?: number;
  /** Forward torso lean in radians (overrides pose default when set). */
  readonly torsoLean?: number;
  readonly torsoYaw?: number;
  readonly silhouetteDark?: boolean;
}

export interface BuiltCharacter {
  readonly id: string;
  readonly pose: CharacterPose;
  readonly root: THREE.Group;
  readonly torso: THREE.Group;
  readonly head: THREE.Group;
  readonly leftArm: THREE.Group;
  readonly rightArm: THREE.Group;
  readonly leftForearm: THREE.Group;
  readonly rightForearm: THREE.Group;
  readonly heldProp?: THREE.Object3D;
  readonly disposables: THREE.BufferGeometry[];
  reactTimer: number;
  reactDuration: number;
  react(duration?: number): void;
  readonly basePose: {
    readonly torsoRotX: number;
    readonly torsoRotY: number;
    readonly torsoPosY: number;
    readonly headRotX: number;
    readonly headRotY: number;
    readonly leftArmRot: THREE.Euler;
    readonly rightArmRot: THREE.Euler;
    readonly leftForearmRot: THREE.Euler;
    readonly rightForearmRot: THREE.Euler;
  };
}

/** Track created geometries for clean disposal without touching shared materials. */
function makeTrack(disposables: THREE.BufferGeometry[]) {
  return <T extends THREE.BufferGeometry>(geo: T): T => {
    disposables.push(geo);
    return geo;
  };
}

/**
 * Determine a rich chromatic shadow tint shifted cool/oxblood instead of muddy grey.
 */
function inferClothShadow(hex: string, darkFallback = '#263447'): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  if (hsl.l > 0.68) return '#525c75'; // Cool slate-blue shadows on white/cream cotton
  if (hsl.h < 0.12 || hsl.h > 0.88) return '#5c1f24'; // Oxblood shadow on warm orange/peach/red
  if (hsl.h >= 0.7 && hsl.h <= 0.88) return '#321e38'; // Deep plum shadow on lavender/purple
  if (hsl.l < 0.25) return '#111a26'; // Deep Prussian navy on charcoal/dark cloth
  return darkFallback;
}

/** Build a crisp angular sandal + foot wedge resting strictly at local y = 0. */
function buildFoot(
  skinMat: THREE.Material,
  sandalMat: THREE.Material,
  track: ReturnType<typeof makeTrack>,
  scale: number,
  footYaw = 0,
): THREE.Group {
  const foot = new THREE.Group();
  foot.rotation.y = footYaw;

  const soleH = 0.022 * scale;
  const sole = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.088 * scale, soleH, 0.22 * scale)),
    sandalMat,
  );
  sole.position.set(0, soleH * 0.5, 0.052 * scale);
  foot.add(sole);

  // Heel wedge
  const heel = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.036 * scale, 0.042 * scale, 0.048 * scale, 6)),
    skinMat,
  );
  heel.scale.set(0.95, 1, 1.15);
  heel.position.set(0, soleH + 0.024 * scale, -0.005 * scale);
  foot.add(heel);

  // Angular forefoot plane tapering toward toes
  const instep = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.034 * scale, 0.046 * scale, 0.135 * scale, 5)),
    skinMat,
  );
  instep.rotation.x = Math.PI * 0.5 + 0.14;
  instep.scale.set(1.05, 1, 0.62);
  instep.position.set(0, soleH + 0.026 * scale, 0.082 * scale);
  foot.add(instep);

  // Chappal cross strap
  const strap = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.092 * scale, 0.012 * scale, 0.042 * scale)),
    sandalMat,
  );
  strap.position.set(0, soleH + 0.032 * scale, 0.092 * scale);
  foot.add(strap);

  // Ankle stub
  const ankle = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.031 * scale, 0.034 * scale, 0.055 * scale, 6)),
    skinMat,
  );
  ankle.position.set(0, soleH + 0.045 * scale, -0.002 * scale);
  foot.add(ankle);

  return foot;
}

/** Build an angular stylized head with sculpted nose ridge, jaw plane, brows, hair & options. */
function buildHead(
  spec: CharacterSpec,
  skinMat: THREE.Material,
  materials: PainterlyMaterials,
  track: ReturnType<typeof makeTrack>,
  scale: number,
): THREE.Group {
  const head = new THREE.Group();
  const isElder = spec.hairStyle === 'grey-elder' || spec.hairStyle === 'blue-cap';
  const hairHex = spec.hairColor ?? (spec.hairStyle === 'grey-elder' ? PALETTE.hairGrey : PALETTE.hairBlack);
  const hairMat = materials.createGouache(`char-hair-${hairHex}`, {
    color: hairHex,
    shadowTint: spec.hairStyle === 'grey-elder' ? '#494e5c' : '#10131d',
    shadowStrength: 0.6,
    roughness: 0.94,
    flatShading: true,
  });
  const featureMat = materials.createGouache('char-brow-ink', {
    color: '#1b1514',
    shadowTint: '#0d0b0d',
    shadowStrength: 0.4,
    roughness: 0.98,
    flatShading: true,
  });

  // Neck base with subtle natural forward pitch
  const neck = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.044 * scale, 0.05 * scale, 0.09 * scale, 6)),
    skinMat,
  );
  neck.position.set(0, 0.035 * scale, 0.008 * scale);
  neck.rotation.x = 0.08;
  head.add(neck);

  // Cranium (chiseled 7-sided prism, slightly narrow like gouache portraits)
  const cranium = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.088 * scale, 0.082 * scale, 0.145 * scale, 7)),
    skinMat,
  );
  cranium.scale.set(0.88, 1, 1.04);
  cranium.position.set(0, 0.165 * scale, 0.012 * scale);
  head.add(cranium);

  // Tapered angular jaw & chin plane
  const jaw = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.078 * scale, 0.046 * scale, 0.082 * scale, 6)),
    skinMat,
  );
  jaw.scale.set(0.84, 1, 1.02);
  jaw.position.set(0, 0.092 * scale, 0.022 * scale);
  head.add(jaw);

  // Crisp brow/forehead cap ridge
  const crown = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.068 * scale, 0.088 * scale, 0.048 * scale, 7)),
    skinMat,
  );
  crown.scale.set(0.88, 1, 1.03);
  crown.position.set(0, 0.245 * scale, 0.008 * scale);
  head.add(crown);

  // Sculpted angular nose ridge (strong silhouette read in profile!)
  const nose = new THREE.Mesh(
    track(new THREE.ConeGeometry(0.022 * scale, 0.062 * scale, 4)),
    skinMat,
  );
  nose.scale.set(0.75, 1, 1.15);
  nose.rotation.set(Math.PI * 0.5 + 0.18, Math.PI * 0.25, 0);
  nose.position.set(0, 0.155 * scale, 0.102 * scale);
  head.add(nose);

  // Angular ear planes
  const earGeo = track(new THREE.BoxGeometry(0.02 * scale, 0.052 * scale, 0.032 * scale));
  const leftEar = new THREE.Mesh(earGeo, skinMat);
  leftEar.position.set(0.074 * scale, 0.158 * scale, 0.002 * scale);
  leftEar.rotation.z = -0.14;
  head.add(leftEar);

  const rightEar = new THREE.Mesh(earGeo, skinMat);
  rightEar.position.set(-0.074 * scale, 0.158 * scale, 0.002 * scale);
  rightEar.rotation.z = 0.14;
  head.add(rightEar);

  // Expressive flat brow strokes & almond eye planes (graphic-novel simplicity)
  const browGeo = track(new THREE.BoxGeometry(0.032 * scale, 0.009 * scale, 0.012 * scale));
  const eyeGeo = track(new THREE.BoxGeometry(0.022 * scale, 0.011 * scale, 0.01 * scale));

  for (const side of [-1, 1]) {
    const brow = new THREE.Mesh(browGeo, spec.hairStyle === 'grey-elder' ? hairMat : featureMat);
    brow.position.set(side * 0.028 * scale, 0.184 * scale, 0.089 * scale);
    brow.rotation.z = side * (isElder ? -0.12 : -0.06);
    brow.rotation.y = side * -0.24;
    head.add(brow);

    const eye = new THREE.Mesh(eyeGeo, featureMat);
    eye.position.set(side * 0.028 * scale, 0.168 * scale, 0.087 * scale);
    eye.rotation.y = side * -0.24;
    head.add(eye);
  }

  // Subtle mouth line
  const mouth = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.034 * scale, 0.007 * scale, 0.01 * scale)),
    materials.createGouache('char-mouth-tint', {
      color: '#4a251d',
      roughness: 0.96,
      flatShading: true,
    }),
  );
  mouth.position.set(0, 0.105 * scale, 0.083 * scale);
  head.add(mouth);

  // Optional crisp angular mustache
  if (spec.mustacheColor) {
    const stacheMat = materials.createGouache(`char-stache-${spec.mustacheColor}`, {
      color: spec.mustacheColor,
      shadowTint: '#171316',
      shadowStrength: 0.45,
      roughness: 0.95,
      flatShading: true,
    });
    const stacheBase = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.064 * scale, 0.018 * scale, 0.024 * scale)),
      stacheMat,
    );
    stacheBase.position.set(0, 0.122 * scale, 0.088 * scale);
    head.add(stacheBase);
    for (const side of [-1, 1]) {
      const tip = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.024 * scale, 0.015 * scale, 0.018 * scale)),
        stacheMat,
      );
      tip.position.set(side * 0.034 * scale, 0.114 * scale, 0.078 * scale);
      tip.rotation.z = side * -0.35;
      tip.rotation.y = side * -0.35;
      head.add(tip);
    }
  }

  // Optional bindi for saree woman
  if (spec.hasBindi) {
    const bindi = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.01 * scale, 0.01 * scale, 0.008 * scale)),
      materials.createGouache('char-bindi-red', {
        color: '#8e1b22',
        roughness: 0.9,
        flatShading: true,
      }),
    );
    bindi.position.set(0, 0.194 * scale, 0.092 * scale);
    head.add(bindi);
  }

  // Hair / Headwear sculpt
  if (spec.hairStyle === 'short-styled' || spec.hairStyle === 'grey-elder') {
    const hairTop = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.078 * scale, 0.095 * scale, 0.062 * scale, 7)),
      hairMat,
    );
    hairTop.scale.set(0.92, 1, 1.12);
    hairTop.position.set(0, 0.252 * scale, 0.004 * scale);
    hairTop.rotation.x = -0.14;
    head.add(hairTop);

    // Swept front hair tuft
    const tuft = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.115 * scale, 0.036 * scale, 0.068 * scale)),
      hairMat,
    );
    tuft.position.set(0, 0.246 * scale, 0.062 * scale);
    tuft.rotation.x = -0.22;
    tuft.rotation.z = spec.hairStyle === 'short-styled' ? -0.08 : 0;
    head.add(tuft);

    // Back hair mass
    const backHair = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.086 * scale, 0.076 * scale, 0.135 * scale, 6)),
      hairMat,
    );
    backHair.scale.set(0.9, 1, 0.85);
    backHair.position.set(0, 0.18 * scale, -0.032 * scale);
    head.add(backHair);

    // Sideburns
    const sbGeo = track(new THREE.BoxGeometry(0.02 * scale, 0.055 * scale, 0.038 * scale));
    for (const side of [-1, 1]) {
      const sb = new THREE.Mesh(sbGeo, hairMat);
      sb.position.set(side * 0.071 * scale, 0.186 * scale, 0.018 * scale);
      head.add(sb);
    }
  } else if (spec.hairStyle === 'side-bun') {
    const cap = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.082 * scale, 0.095 * scale, 0.075 * scale, 7)),
      hairMat,
    );
    cap.scale.set(0.92, 1, 1.08);
    cap.position.set(0, 0.246 * scale, -0.002 * scale);
    head.add(cap);

    const sideSweepL = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.065 * scale, 0.05 * scale, 0.09 * scale)),
      hairMat,
    );
    sideSweepL.position.set(0.048 * scale, 0.222 * scale, 0.036 * scale);
    sideSweepL.rotation.z = -0.35;
    head.add(sideSweepL);

    const sideSweepR = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.065 * scale, 0.05 * scale, 0.09 * scale)),
      hairMat,
    );
    sideSweepR.position.set(-0.048 * scale, 0.222 * scale, 0.036 * scale);
    sideSweepR.rotation.z = 0.35;
    head.add(sideSweepR);

    const backHair = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.088 * scale, 0.08 * scale, 0.145 * scale, 6)),
      hairMat,
    );
    backHair.scale.set(0.92, 1, 0.86);
    backHair.position.set(0, 0.175 * scale, -0.034 * scale);
    head.add(backHair);

    // Classic low angular chignon bun
    const bun = new THREE.Mesh(
      track(new THREE.DodecahedronGeometry(0.054 * scale, 0)),
      hairMat,
    );
    bun.scale.set(1.05, 0.92, 0.95);
    bun.position.set(0.014 * scale, 0.155 * scale, -0.105 * scale);
    head.add(bun);
  } else {
    // 'blue-cap' or 'dark-cap' fitted Indian skullcap/topi
    const capHex = spec.capColor ?? (spec.hairStyle === 'blue-cap' ? PALETTE.elderCapBlue : '#2e3844');
    const capMat = materials.createGouache(`char-cap-${capHex}`, {
      color: capHex,
      shadowTint: inferClothShadow(capHex, '#1c2b3d'),
      shadowStrength: 0.62,
      roughness: 0.93,
      flatShading: true,
    });
    const capBody = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.072 * scale, 0.096 * scale, 0.075 * scale, 8)),
      capMat,
    );
    capBody.scale.set(0.92, 1, 1.08);
    capBody.position.set(0, 0.246 * scale, 0.006 * scale);
    capBody.rotation.x = -0.08;
    head.add(capBody);

    const capRim = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.097 * scale, 0.097 * scale, 0.02 * scale, 8)),
      capMat,
    );
    capRim.scale.set(0.92, 1, 1.09);
    capRim.position.set(0, 0.214 * scale, 0.01 * scale);
    capRim.rotation.x = -0.08;
    head.add(capRim);

    // Subtle grey/dark hair tufts peeking beneath cap sides
    const tuftMat = materials.createGouache(`char-cap-tuft-${spec.hairStyle}`, {
      color: spec.hairStyle === 'blue-cap' ? PALETTE.hairGrey : PALETTE.hairBlack,
      shadowTint: '#2b303a',
      shadowStrength: 0.5,
      roughness: 0.94,
      flatShading: true,
    });
    const backTuft = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.084 * scale, 0.072 * scale, 0.095 * scale, 6)),
      tuftMat,
    );
    backTuft.scale.set(0.88, 1, 0.8);
    backTuft.position.set(0, 0.165 * scale, -0.036 * scale);
    head.add(backTuft);
  }

  return head;
}

/** Build an articulated upper arm + rolled cuff + elbow forearm + sculpted hand wedge. */
function buildArm(
  side: 1 | -1, // +1 = left (+X), -1 = right (-X)
  sleeveMat: THREE.Material,
  skinMat: THREE.Material,
  track: ReturnType<typeof makeTrack>,
  scale: number,
  buildScale: number,
  rolledSleeve: boolean,
  shortSleeve: boolean,
): { arm: THREE.Group; forearm: THREE.Group; handAnchor: THREE.Group } {
  const arm = new THREE.Group();
  arm.rotation.order = 'YXZ';

  // Softly tucked angular shoulder cap
  const cap = new THREE.Mesh(
    track(new THREE.DodecahedronGeometry(0.052 * scale * buildScale, 0)),
    sleeveMat,
  );
  cap.scale.set(0.88, 0.78, 0.95);
  cap.position.set(side * -0.008 * scale, -0.018 * scale, 0);
  arm.add(cap);

  const upperLen = 0.285 * scale;
  if (shortSleeve) {
    // Blouse or short sleeve stops mid-upper-arm
    const sleeve = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.054 * scale * buildScale, 0.049 * scale * buildScale, 0.145 * scale, 6)),
      sleeveMat,
    );
    sleeve.position.set(0, -0.075 * scale, 0);
    arm.add(sleeve);

    const bareUpper = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.044 * scale * buildScale, 0.038 * scale * buildScale, upperLen - 0.125 * scale, 6)),
      skinMat,
    );
    bareUpper.position.set(0, -0.21 * scale, 0);
    arm.add(bareUpper);
  } else {
    const sleeve = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.056 * scale * buildScale, 0.046 * scale * buildScale, rolledSleeve ? upperLen * 0.88 : upperLen, 6)),
      sleeveMat,
    );
    sleeve.position.set(0, -(rolledSleeve ? upperLen * 0.44 : upperLen * 0.5), 0);
    arm.add(sleeve);

    if (rolledSleeve) {
      const cuff = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.052 * scale * buildScale, 0.052 * scale * buildScale, 0.038 * scale, 6)),
        sleeveMat,
      );
      cuff.position.set(0, -upperLen * 0.84, 0);
      arm.add(cuff);
    }
  }

  // Elbow pivot group
  const forearm = new THREE.Group();
  forearm.rotation.order = 'YXZ';
  forearm.position.set(0, -upperLen, 0);
  arm.add(forearm);

  const foreLen = 0.265 * scale;
  const foreIsBare = rolledSleeve || shortSleeve;
  const foreMesh = new THREE.Mesh(
    track(
      new THREE.CylinderGeometry(
        (foreIsBare ? 0.038 : 0.045) * scale * buildScale,
        (foreIsBare ? 0.031 : 0.038) * scale * buildScale,
        foreLen,
        6,
      ),
    ),
    foreIsBare ? skinMat : sleeveMat,
  );
  foreMesh.position.set(0, -foreLen * 0.5, 0);
  forearm.add(foreMesh);

  // Subtle elbow cap so bent elbows stay crisp and solid
  const elbowCap = new THREE.Mesh(
    track(new THREE.DodecahedronGeometry(0.038 * scale * buildScale, 0)),
    foreIsBare ? skinMat : sleeveMat,
  );
  forearm.add(elbowCap);

  // Wrist sleeve cuff for full-sleeve kurta/shirt
  if (!foreIsBare) {
    const wristCuff = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.039 * scale * buildScale, 0.037 * scale * buildScale, 0.028 * scale, 6)),
      sleeveMat,
    );
    wristCuff.position.set(0, -foreLen + 0.015 * scale, 0);
    forearm.add(wristCuff);
  }

  // Sculpted angular flat-sided hand wedge
  const handAnchor = new THREE.Group();
  handAnchor.position.set(0, -foreLen, 0);
  forearm.add(handAnchor);

  const palm = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.042 * scale, 0.088 * scale, 0.068 * scale)),
    skinMat,
  );
  palm.position.set(0, -0.042 * scale, 0.008 * scale);
  handAnchor.add(palm);

  const thumb = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.022 * scale, 0.042 * scale, 0.024 * scale)),
    skinMat,
  );
  thumb.position.set(side * -0.014 * scale, -0.032 * scale, 0.044 * scale);
  thumb.rotation.x = -0.35;
  handAnchor.add(thumb);

  return { arm, forearm, handAnchor };
}

/** Build authentic low seat prop strictly grounded at local y = 0 up to seatY. */
function buildSeatProp(
  style: SeatStyle,
  seatY: number,
  materials: PainterlyMaterials,
  track: ReturnType<typeof makeTrack>,
  scale: number,
): THREE.Group | null {
  if (style === 'none') return null;
  const seat = new THREE.Group();

  if (style === 'wooden-stool') {
    const woodMat = materials.createGouache('npc-stool-wood', {
      color: '#8f6241',
      map: materials.textures.getWood('npc-stool', '#996b47', '#4b2d1b'),
      shadowTint: '#2b1b14',
      shadowStrength: 0.62,
      roughness: 0.94,
      flatShading: true,
    });
    const darkLegMat = materials.createGouache('npc-stool-leg', {
      color: '#5f3b24',
      shadowTint: '#231510',
      shadowStrength: 0.65,
      roughness: 0.95,
      flatShading: true,
    });
    const topThick = 0.04 * scale;
    const top = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.36 * scale, topThick, 0.34 * scale)),
      woodMat,
    );
    top.position.set(0, seatY - topThick * 0.5, 0.03 * scale);
    seat.add(top);

    // 4 slightly splayed angular legs grounded strictly at y = 0
    const legH = seatY - topThick;
    const legGeo = track(new THREE.BoxGeometry(0.036 * scale, legH, 0.036 * scale));
    const offsets: readonly [number, number][] = [
      [-0.135, -0.105],
      [0.135, -0.105],
      [-0.135, 0.145],
      [0.135, 0.145],
    ];
    for (const [ox, oz] of offsets) {
      const leg = new THREE.Mesh(legGeo, darkLegMat);
      leg.position.set(ox * scale, legH * 0.5, oz * scale);
      leg.rotation.z = ox < 0 ? 0.06 : -0.06;
      seat.add(leg);
    }

    // Horizontal cross stretchers
    const railX = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.28 * scale, 0.026 * scale, 0.024 * scale)),
      darkLegMat,
    );
    railX.position.set(0, legH * 0.38, 0.14 * scale);
    seat.add(railX);
    const railBack = railX.clone();
    railBack.position.set(0, legH * 0.38, -0.1 * scale);
    seat.add(railBack);

    // Low rustic side/back rail echoing the wooden chair silhouette in the painting
    const backPostL = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.03 * scale, 0.28 * scale, 0.03 * scale)),
      woodMat,
    );
    backPostL.position.set(-0.14 * scale, seatY + 0.14 * scale, -0.135 * scale);
    seat.add(backPostL);
    const backPostR = backPostL.clone();
    backPostR.position.set(0.14 * scale, seatY + 0.14 * scale, -0.135 * scale);
    seat.add(backPostR);
    const backSlats = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.31 * scale, 0.055 * scale, 0.026 * scale)),
      woodMat,
    );
    backSlats.position.set(0, seatY + 0.22 * scale, -0.135 * scale);
    seat.add(backSlats);
  } else if (style === 'concrete-block') {
    const stoneMat = materials.createGouache('npc-concrete-block', {
      color: '#8f7d6e',
      map: materials.textures.getStucco('npc-block', '#8c7765', ['#a48f7b', '#6d5c4e', '#59585c']),
      shadowTint: '#2b3648',
      shadowStrength: 0.62,
      roughness: 0.96,
      flatShading: true,
    });
    const block = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.42 * scale, seatY, 0.4 * scale)),
      stoneMat,
    );
    block.position.set(0, seatY * 0.5, 0.02 * scale);
    seat.add(block);
    // Subtle chamfer lip cap
    const cap = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.44 * scale, 0.035 * scale, 0.42 * scale)),
      stoneMat,
    );
    cap.position.set(0, seatY - 0.0175 * scale, 0.02 * scale);
    seat.add(cap);
  } else if (style === 'wooden-crate') {
    const crateMat = materials.createGouache('npc-wooden-crate', {
      color: '#8b6342',
      map: materials.textures.getWood('npc-crate', '#8c6443', '#4d311d'),
      shadowTint: '#2a1d17',
      shadowStrength: 0.62,
      roughness: 0.95,
      flatShading: true,
    });
    const slatDark = materials.createGouache('npc-crate-dark', {
      color: '#533722',
      shadowTint: '#211612',
      shadowStrength: 0.65,
      roughness: 0.96,
      flatShading: true,
    });
    const core = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.4 * scale, seatY - 0.01, 0.36 * scale)),
      slatDark,
    );
    core.position.set(0, (seatY - 0.01) * 0.5, 0.02 * scale);
    seat.add(core);
    // Horizontal crate planks for crisp painterly edge planes
    for (let i = 0; i < 3; i++) {
      const py = 0.07 * scale + i * ((seatY - 0.12 * scale) / 2);
      const plank = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.43 * scale, 0.09 * scale, 0.39 * scale)),
        crateMat,
      );
      plank.position.set(0, py, 0.02 * scale);
      seat.add(plank);
    }
  } else if (style === 'low-box') {
    const boxMat = materials.createGouache('npc-low-box', {
      color: '#7f5e42',
      map: materials.textures.getBurlap(),
      shadowTint: '#2b201c',
      shadowStrength: 0.65,
      roughness: 0.96,
      flatShading: true,
    });
    const box = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.19 * scale, 0.22 * scale, seatY, 7)),
      boxMat,
    );
    box.scale.set(1.06, 1, 0.95);
    box.position.set(0, seatY * 0.5, -0.02 * scale);
    seat.add(box);
  }

  return seat;
}

/** Build held prop attached neatly into a hand anchor. */
function buildHeldProp(
  kind: HeldPropKind,
  materials: PainterlyMaterials,
  track: ReturnType<typeof makeTrack>,
  scale: number,
): THREE.Group | undefined {
  if (kind === 'none') return undefined;
  const prop = new THREE.Group();

  if (kind === 'ladle') {
    const steelMat = materials.createGouache('npc-steel-ladle', {
      color: PALETTE.steelBright,
      shadowTint: '#2d3b4a',
      shadowStrength: 0.45,
      roughness: 0.28,
      metalness: 0.72,
      flatShading: true,
    });
    const handleMat = materials.createGouache('npc-ladle-grip', {
      color: '#4f5862',
      shadowTint: '#1f2833',
      shadowStrength: 0.5,
      roughness: 0.45,
      metalness: 0.55,
      flatShading: true,
    });
    // Long shaft extending forward & gently down into center chaat mixing bowl
    const shaftLen = 0.45 * scale;
    const shaft = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.008 * scale, 0.01 * scale, shaftLen, 6)),
      steelMat,
    );
    shaft.rotation.x = Math.PI * 0.5 + 0.14;
    shaft.position.set(0, -0.025 * scale, shaftLen * 0.46);
    prop.add(shaft);

    const grip = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.012 * scale, 0.011 * scale, 0.095 * scale, 6)),
      handleMat,
    );
    grip.rotation.x = Math.PI * 0.5 + 0.14;
    grip.position.set(0, 0.01 * scale, -0.01 * scale);
    prop.add(grip);

    // Cupped steel scoop hovering cleanly inside the mixing bowl (y ~ 1.03-1.08 world)
    const scoop = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.048 * scale, 0.03 * scale, 0.026 * scale, 7)),
      steelMat,
    );
    scoop.position.set(0, -0.068 * scale, shaftLen * 0.9);
    scoop.rotation.x = 0.12;
    prop.add(scoop);

    // Tiny golden murmura/masala dab in scoop
    const masala = new THREE.Mesh(
      track(new THREE.DodecahedronGeometry(0.024 * scale, 0)),
      materials.createGouache('npc-ladle-chaat', {
        color: PALETTE.masalaYellow,
        shadowTint: '#614114',
        shadowStrength: 0.45,
        roughness: 0.9,
        flatShading: true,
      }),
    );
    masala.scale.set(1.2, 0.65, 1.1);
    masala.position.set(0, -0.052 * scale, shaftLen * 0.9);
    prop.add(masala);
  } else if (kind === 'cone') {
    const paperMat = materials.createGouache('npc-paper-cone', {
      color: PALETTE.paperCone,
      shadowTint: '#596378',
      shadowStrength: 0.55,
      roughness: 0.92,
      flatShading: true,
    });
    const cone = new THREE.Mesh(
      track(new THREE.ConeGeometry(0.052 * scale, 0.145 * scale, 7)),
      paperMat,
    );
    cone.rotation.x = Math.PI + 0.25;
    cone.position.set(0, 0.015 * scale, 0.035 * scale);
    prop.add(cone);

    // Bhelpuri mound peeking above cone rim
    const rice = new THREE.Mesh(
      track(new THREE.DodecahedronGeometry(0.042 * scale, 0)),
      materials.createGouache('npc-cone-murmura', {
        color: PALETTE.murmuraWhite,
        shadowTint: '#6a5b4a',
        shadowStrength: 0.45,
        roughness: 0.94,
        flatShading: true,
      }),
    );
    rice.scale.set(1.1, 0.72, 1.05);
    rice.position.set(0, 0.088 * scale, 0.052 * scale);
    prop.add(rice);

    const sev = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.038 * scale, 0.018 * scale, 0.034 * scale)),
      materials.createGouache('npc-cone-sev', {
        color: PALETTE.masalaYellow,
        shadowTint: '#5a3d10',
        shadowStrength: 0.4,
        roughness: 0.92,
        flatShading: true,
      }),
    );
    sev.position.set(0.008 * scale, 0.105 * scale, 0.052 * scale);
    prop.add(sev);
  } else if (kind === 'cup') {
    const paperMat = materials.createGouache('npc-paper-cup', {
      color: '#f2e6d5',
      shadowTint: '#5b657a',
      shadowStrength: 0.55,
      roughness: 0.9,
      flatShading: true,
    });
    const cup = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.042 * scale, 0.03 * scale, 0.085 * scale, 7)),
      paperMat,
    );
    cup.position.set(0, 0.008 * scale, 0.032 * scale);
    prop.add(cup);

    const rim = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.046 * scale, 0.046 * scale, 0.01 * scale, 7)),
      paperMat,
    );
    rim.position.set(0, 0.05 * scale, 0.032 * scale);
    prop.add(rim);
  } else if (kind === 'orange-packet') {
    const packetMat = materials.createGouache('npc-orange-packet', {
      color: '#e56f32',
      shadowTint: '#5e2317',
      shadowStrength: 0.52,
      roughness: 0.88,
      flatShading: true,
    });
    const packet = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.115 * scale, 0.028 * scale, 0.145 * scale)),
      packetMat,
    );
    packet.rotation.set(0.45, 0.18, 0.08);
    packet.position.set(0.04 * scale, -0.025 * scale, 0.058 * scale);
    prop.add(packet);

    const label = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.072 * scale, 0.03 * scale, 0.05 * scale)),
      materials.createGouache('npc-orange-packet-label', {
        color: '#f5d29c',
        roughness: 0.9,
        flatShading: true,
      }),
    );
    label.rotation.set(0.45, 0.18, 0.08);
    label.position.set(0.04 * scale, -0.023 * scale, 0.06 * scale);
    prop.add(label);
  }

  return prop;
}

/**
 * Reusable angular gouache stylized character builder matching the crisp
 * graphic-novel silhouettes of Gemini_Generated_Image_visotmvisotmviso.png.
 *
 * Grounding guarantee: every standing and seated character's sandal soles
 * rest strictly at local y = 0.000.
 */
export function buildStylizedCharacter(
  spec: CharacterSpec,
  materials: PainterlyMaterials,
): BuiltCharacter {
  const disposables: THREE.BufferGeometry[] = [];
  const track = makeTrack(disposables);

  const scale = (spec.height ?? 1.72) / 1.72;
  const buildScale = spec.buildScale ?? 1.0;
  const isSeated = spec.pose === 'seated' || spec.pose === 'elder-clasped';
  const isCrouch = spec.pose === 'helper-crouch';
  const seatY = (spec.seatY ?? (isCrouch ? 0.3 : 0.43)) * scale;

  const skinMat = materials.createGouache(`char-skin-${spec.skinColor}-${spec.silhouetteDark ? 'dk' : 'lt'}`, {
    color: spec.silhouetteDark ? '#4a3128' : spec.skinColor,
    shadowTint: '#361a14',
    shadowStrength: spec.silhouetteDark ? 0.72 : 0.56,
    roughness: 0.9,
    flatShading: true,
  });

  const shirtHex = spec.silhouetteDark ? '#2a333e' : spec.shirtColor;
  const shirtMat = materials.createGouache(
    `char-shirt-${spec.id}-${shirtHex}`,
    {
      color: shirtHex,
      shadowTint: spec.shirtShadowTint ?? inferClothShadow(shirtHex),
      shadowStrength: 0.62,
      roughness: 0.92,
      flatShading: true,
    },
  );

  const lowerIsSaree = spec.lowerGarment === 'saree';
  const lowerHex = spec.silhouetteDark ? '#1a2029' : spec.lowerColor;
  const lowerMat = lowerIsSaree
    ? materials.createGouache(`char-saree-fabric-${spec.id}`, {
        color: '#f2e8f5',
        map: materials.textures.getSareeFabric(),
        shadowTint: '#362139',
        shadowStrength: 0.64,
        roughness: 0.93,
        flatShading: true,
        side: THREE.DoubleSide,
      })
    : materials.createGouache(`char-lower-${spec.id}-${lowerHex}`, {
        color: lowerHex,
        shadowTint: spec.lowerShadowTint ?? inferClothShadow(lowerHex, '#182434'),
        shadowStrength: 0.64,
        roughness: 0.94,
        flatShading: true,
      });

  const blouseHex = spec.sareeBlouseColor ?? PALETTE.sareeBorder;
  const blouseMat = lowerIsSaree
    ? materials.createGouache(`char-blouse-${blouseHex}`, {
        color: blouseHex,
        shadowTint: '#251428',
        shadowStrength: 0.66,
        roughness: 0.92,
        flatShading: true,
      })
    : shirtMat;

  const sandalMat = materials.createGouache(`char-sandal-${spec.sandalColor ?? PALETTE.sandalBrown}`, {
    color: spec.sandalColor ?? PALETTE.sandalBrown,
    shadowTint: '#1f120f',
    shadowStrength: 0.6,
    roughness: 0.92,
    flatShading: true,
  });

  const root = new THREE.Group();
  root.name = `npc-${spec.id}`;

  // Seat prop (wooden stool / concrete block / wooden crate / low sack box) grounded at y = 0
  let seatProp: THREE.Group | null = null;
  if ((isSeated || isCrouch) && spec.seatStyle && spec.seatStyle !== 'none') {
    seatProp = buildSeatProp(spec.seatStyle, seatY, materials, track, scale);
    if (seatProp) root.add(seatProp);
  }

  // ---- Lower Body & Feet (strictly grounded at local y = 0) ----
  const legSpread = spec.legSpread ?? (isSeated ? 0.14 : isCrouch ? 0.24 : 0.04);
  const footSpacing = (isSeated ? 0.105 : isCrouch ? 0.125 : 0.088) * scale * buildScale;
  const hipBaseY = isSeated ? seatY + 0.055 * scale : isCrouch ? seatY + 0.065 * scale : 0.9 * scale;

  const pelvis = new THREE.Group();
  pelvis.position.set(0, hipBaseY, 0);
  root.add(pelvis);

  // Sculpted pelvis/hip block
  if (spec.lowerGarment === 'dhoti') {
    const dhotiWaist = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.148 * scale * buildScale, 0.175 * scale * buildScale, 0.18 * scale, 7)),
      lowerMat,
    );
    dhotiWaist.scale.set(1.06, 1, 0.8);
    dhotiWaist.position.set(0, isSeated ? 0.04 * scale : -0.02 * scale, isSeated ? 0.02 * scale : 0);
    pelvis.add(dhotiWaist);
  } else if (!lowerIsSaree) {
    const hips = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.144 * scale * buildScale, 0.136 * scale * buildScale, 0.14 * scale, 7)),
      lowerMat,
    );
    hips.scale.set(1.06, 1, 0.78);
    hips.position.set(0, 0.03 * scale, 0);
    pelvis.add(hips);
  }

  if (lowerIsSaree) {
    // Draped floor-skimming saree skirt (v=0 bottom puts plum+gold border cleanly at hem!)
    const skirtH = 0.94 * scale;
    const skirt = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.132 * scale * buildScale, 0.215 * scale * buildScale, skirtH, 9, 1)),
      lowerMat,
    );
    skirt.scale.set(1.05, 1, 0.82);
    skirt.position.set(0, 0.03 * scale + skirtH * 0.5, 0);
    root.add(skirt);

    // Subtle front pleated drape fold accent
    const pleats = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.065 * scale * buildScale, 0.11 * scale * buildScale, skirtH - 0.04 * scale, 5)),
      lowerMat,
    );
    pleats.scale.set(0.95, 1, 0.42);
    pleats.position.set(0, 0.04 * scale + (skirtH - 0.04 * scale) * 0.5, 0.095 * scale);
    root.add(pleats);

    // Bare feet peeking beneath saree hem strictly at y = 0
    for (const side of [-1, 1] as const) {
      const f = buildFoot(skinMat, sandalMat, track, scale, side * 0.08);
      f.position.set(side * 0.075 * scale, 0, 0.02 * scale);
      root.add(f);
    }
  } else if (isSeated || isCrouch) {
    const thighLen = (isCrouch ? 0.34 : 0.38) * scale;
    const kneeY = isCrouch ? seatY + 0.17 * scale : seatY + 0.04 * scale;
    const ankleY = 0.055 * scale;
    const calfLen = kneeY - ankleY;

    for (const side of [-1, 1] as const) {
      const hipX = side * footSpacing;
      const kneeX = hipX + side * Math.sin(legSpread) * thighLen;
      const kneeZ = Math.cos(legSpread) * thighLen;

      // Thigh vector from hip to knee
      const hipVec = new THREE.Vector3(hipX, hipBaseY, 0);
      const kneeVec = new THREE.Vector3(kneeX, kneeY, kneeZ);
      const thighDir = new THREE.Vector3().subVectors(kneeVec, hipVec);
      const thighMat = lowerMat;
      const thighRTop = (spec.lowerGarment === 'dhoti' ? 0.095 : 0.08) * scale * buildScale;
      const thighRBot = (spec.lowerGarment === 'dhoti' ? 0.085 : 0.068) * scale * buildScale;

      const thighMesh = new THREE.Mesh(
        track(new THREE.CylinderGeometry(thighRTop, thighRBot, thighDir.length() * 1.06, 6)),
        thighMat,
      );
      thighMesh.position.copy(hipVec).lerp(kneeVec, 0.5);
      thighMesh.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, -1, 0),
        thighDir.clone().normalize(),
      );
      root.add(thighMesh);

      // Rounded-angular knee joint cap
      const kneeCap = new THREE.Mesh(
        track(new THREE.DodecahedronGeometry(thighRBot * 0.96, 0)),
        spec.lowerGarment === 'shorts' ? skinMat : lowerMat,
      );
      kneeCap.position.copy(kneeVec);
      root.add(kneeCap);

      // Calf strictly dropping from knee toward foot grounded at y = 0
      const footX = isCrouch ? kneeX * 0.96 : kneeX;
      const footZ = isCrouch ? kneeZ - 0.06 * scale : kneeZ + 0.02 * scale;
      const ankleVec = new THREE.Vector3(footX, ankleY, footZ);
      const calfDir = new THREE.Vector3().subVectors(ankleVec, kneeVec);
      const calfBare = spec.lowerGarment === 'shorts' || spec.lowerGarment === 'rolled-trousers';

      if (spec.lowerGarment === 'rolled-trousers') {
        // Rolled trouser upper shin + bare lower calf
        const upperCalfH = calfDir.length() * 0.42;
        const upperCalf = new THREE.Mesh(
          track(new THREE.CylinderGeometry(0.066 * scale * buildScale, 0.056 * scale * buildScale, upperCalfH, 6)),
          lowerMat,
        );
        upperCalf.position.copy(kneeVec).lerp(ankleVec, 0.21);
        upperCalf.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), calfDir.clone().normalize());
        root.add(upperCalf);

        const rollCuff = new THREE.Mesh(
          track(new THREE.CylinderGeometry(0.06 * scale * buildScale, 0.06 * scale * buildScale, 0.036 * scale, 6)),
          lowerMat,
        );
        rollCuff.position.copy(kneeVec).lerp(ankleVec, 0.42);
        rollCuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), calfDir.clone().normalize());
        root.add(rollCuff);

        const bareShin = new THREE.Mesh(
          track(new THREE.CylinderGeometry(0.044 * scale * buildScale, 0.034 * scale * buildScale, calfDir.length() * 0.62, 6)),
          skinMat,
        );
        bareShin.position.copy(kneeVec).lerp(ankleVec, 0.72);
        bareShin.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), calfDir.clone().normalize());
        root.add(bareShin);
      } else {
        const calfMesh = new THREE.Mesh(
          track(
            new THREE.CylinderGeometry(
              (spec.lowerGarment === 'dhoti' ? 0.088 : calfBare ? 0.048 : 0.064) * scale * buildScale,
              (spec.lowerGarment === 'dhoti' ? 0.072 : calfBare ? 0.034 : 0.048) * scale * buildScale,
              calfLen * 1.04,
              6,
            ),
          ),
          calfBare ? skinMat : lowerMat,
        );
        calfMesh.position.copy(kneeVec).lerp(ankleVec, 0.5);
        calfMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), calfDir.clone().normalize());
        root.add(calfMesh);
      }

      // Grounded foot strictly at local y = 0
      const foot = buildFoot(skinMat, sandalMat, track, scale, side * legSpread * 0.6);
      foot.position.set(footX, 0, footZ);
      root.add(foot);
    }

    // Draped dhoti lap bridge between knees for classic seated elder silhouette
    if (spec.lowerGarment === 'dhoti') {
      const bridge = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.26 * scale * buildScale, 0.28 * scale, 0.36 * scale)),
        lowerMat,
      );
      bridge.position.set(0, seatY - 0.02 * scale, thighLen * 0.58);
      bridge.rotation.x = 0.25;
      root.add(bridge);

      const frontFall = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.145 * scale * buildScale, 0.165 * scale * buildScale, seatY - 0.08 * scale, 6)),
        lowerMat,
      );
      frontFall.scale.set(1.1, 1, 0.68);
      frontFall.position.set(0, (seatY - 0.08 * scale) * 0.5 + 0.08 * scale, thighLen * 0.85);
      root.add(frontFall);
    }
  } else {
    // Standing legs grounded strictly at local y = 0
    const ankleY = 0.06 * scale;
    const kneeY = 0.48 * scale;
    const thighLen = hipBaseY - kneeY;
    const calfLen = kneeY - ankleY;

    for (const side of [-1, 1] as const) {
      const legX = side * footSpacing;
      const legZ = side === -1 ? 0.02 * scale : -0.02 * scale; // subtle contrapposto stride

      const rTop = (spec.lowerGarment === 'pyjama' ? 0.082 : 0.072) * scale * buildScale;
      const rMid = (spec.lowerGarment === 'pyjama' ? 0.074 : 0.06) * scale * buildScale;
      const rBot = (spec.lowerGarment === 'pyjama' ? 0.068 : 0.048) * scale * buildScale;

      const thigh = new THREE.Mesh(
        track(new THREE.CylinderGeometry(rTop, rMid, thighLen * 1.05, 6)),
        lowerMat,
      );
      thigh.scale.set(0.95, 1, 1.08);
      thigh.position.set(legX, kneeY + thighLen * 0.5, legZ * 0.5);
      root.add(thigh);

      const calf = new THREE.Mesh(
        track(new THREE.CylinderGeometry(rMid, rBot, calfLen * 1.04, 6)),
        spec.lowerGarment === 'shorts' ? skinMat : lowerMat,
      );
      calf.scale.set(0.94, 1, 1.05);
      calf.position.set(legX, ankleY + calfLen * 0.5, legZ * 0.8);
      root.add(calf);

      const foot = buildFoot(skinMat, sandalMat, track, scale, side * 0.08);
      foot.position.set(legX, 0, legZ);
      root.add(foot);
    }
  }

  // ---- Torso, Collar, Kurta Skirt / Saree Pallu ----
  const torso = new THREE.Group();
  torso.position.set(0, hipBaseY + 0.05 * scale, 0);
  root.add(torso);

  const torsoH = (lowerIsSaree ? 0.44 : 0.47) * scale;
  const shoulderHalf = (lowerIsSaree ? 0.172 : 0.198) * scale * buildScale;

  // Lower abdomen / chest sculpted as crisp tapered 7-sided prism
  const chestMat = lowerIsSaree ? blouseMat : shirtMat;
  const waistMesh = new THREE.Mesh(
    track(
      new THREE.CylinderGeometry(
        0.168 * scale * buildScale,
        0.145 * scale * buildScale,
        torsoH * 0.58,
        7,
      ),
    ),
    chestMat,
  );
  waistMesh.scale.set(1.06, 1, 0.72);
  waistMesh.position.set(0, torsoH * 0.28, 0);
  torso.add(waistMesh);

  const upperChest = new THREE.Mesh(
    track(
      new THREE.CylinderGeometry(
        shoulderHalf * 0.96,
        0.168 * scale * buildScale,
        torsoH * 0.52,
        7,
      ),
    ),
    chestMat,
  );
  upperChest.scale.set(1.04, 1, 0.74);
  upperChest.position.set(0, torsoH * 0.74, 0);
  torso.add(upperChest);

  // Subtle folded shirt collar or kurta band collar
  const collarMat = materials.createGouache(`char-collar-${spec.id}-${shirtHex}`, {
    color: shirtHex,
    shadowTint: inferClothShadow(shirtHex),
    shadowStrength: 0.72,
    roughness: 0.94,
    flatShading: true,
  });
  if (!lowerIsSaree) {
    const collar = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.068 * scale, 0.082 * scale, 0.04 * scale, 7)),
      collarMat,
    );
    collar.scale.set(1.02, 1, 0.92);
    collar.position.set(0, torsoH + 0.012 * scale, 0.004 * scale);
    torso.add(collar);

    // Subtle vertical button placket strip for crisp painted shirt read
    const placket = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.026 * scale, torsoH * 0.85, 0.014 * scale)),
      collarMat,
    );
    placket.position.set(0, torsoH * 0.52, 0.128 * scale * buildScale);
    torso.add(placket);
  }

  // Long kurta skirt flaps (elder-steps, seated-helper, standing-elder-right)
  if (spec.shirtStyle === 'kurta') {
    const kurtaDrop = isSeated ? 0.18 * scale : isCrouch ? 0.18 * scale : 0.44 * scale;
    const kurtaSkirt = new THREE.Mesh(
      track(
        new THREE.CylinderGeometry(
          0.146 * scale * buildScale,
          0.192 * scale * buildScale,
          kurtaDrop,
          7,
        ),
      ),
      shirtMat,
    );
    kurtaSkirt.scale.set(1.05, 1, 0.78);
    kurtaSkirt.position.set(0, -kurtaDrop * 0.46, isSeated ? 0.025 * scale : 0);
    torso.add(kurtaSkirt);
  }

  // Saree diagonal draped pallu across chest & over left shoulder (+X)
  if (lowerIsSaree) {
    // Front diagonal pallu sash from right hip (-X, low) to left shoulder (+X, high)
    const palluFront = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.155 * scale * buildScale, 0.49 * scale, 0.052 * scale)),
      lowerMat,
    );
    palluFront.position.set(0.032 * scale, torsoH * 0.52, 0.105 * scale * buildScale);
    palluFront.rotation.z = -0.52;
    palluFront.rotation.x = -0.06;
    torso.add(palluFront);

    // Shoulder drape wrap cap
    const shoulderDrape = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.13 * scale * buildScale, 0.055 * scale, 0.22 * scale * buildScale)),
      lowerMat,
    );
    shoulderDrape.position.set(0.125 * scale * buildScale, torsoH - 0.005 * scale, 0);
    shoulderDrape.rotation.z = -0.18;
    torso.add(shoulderDrape);

    // Hanging rear pallu panel cascading down back
    const palluBack = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.16 * scale * buildScale, 0.56 * scale, 0.038 * scale)),
      lowerMat,
    );
    palluBack.position.set(0.08 * scale * buildScale, torsoH * 0.42, -0.125 * scale * buildScale);
    palluBack.rotation.z = -0.16;
    palluBack.rotation.x = 0.08;
    torso.add(palluBack);
  }

  // ---- Head ----
  const head = buildHead(spec, skinMat, materials, track, scale);
  head.position.set(0, torsoH + 0.005 * scale, 0.005 * scale);
  torso.add(head);

  // ---- Arms & Forearms ----
  const isRolled = spec.shirtStyle === 'rolled-shirt';
  const isShortSleeve = lowerIsSaree;
  const left = buildArm(1, chestMat, skinMat, track, scale, buildScale, isRolled, isShortSleeve);
  left.arm.position.set(shoulderHalf, torsoH - 0.055 * scale, 0);
  torso.add(left.arm);

  const right = buildArm(-1, chestMat, skinMat, track, scale, buildScale, isRolled, isShortSleeve);
  right.arm.position.set(-shoulderHalf, torsoH - 0.055 * scale, 0);
  torso.add(right.arm);

  // ---- Pose Defaults (right-hand rule YXZ: arm -rotX moves forward +Z, left ry<0 inward, right ry>0 inward) ----
  let torsoRotX = spec.torsoLean ?? 0;
  const torsoRotY = spec.torsoYaw ?? 0;
  let headRotX = 0;
  let headRotY = 0;

  let lArm: [number, number, number] = [-0.08, 0, 0.1];
  let rArm: [number, number, number] = [-0.08, 0, -0.1];
  let lFore: [number, number, number] = [-0.22, 0, 0];
  let rFore: [number, number, number] = [-0.22, 0, 0];

  if (spec.pose === 'standing') {
    torsoRotX = spec.torsoLean ?? 0.04;
    lArm = [-0.05, 0, 0.11];
    rArm = [-0.14, 0.05, -0.1];
    lFore = [-0.22, 0, 0];
    rFore = [-0.32, 0, 0];
  } else if (spec.pose === 'leaning-stall') {
    // Fruit seller leaning lightly onto left edge of mango stall counter (y = 0.88)
    torsoRotX = spec.torsoLean ?? 0.1;
    headRotX = -0.06;
    lArm = [-0.46, -0.08, 0.08];
    rArm = [-0.5, 0.08, -0.08];
    lFore = [-0.56, 0, 0];
    rFore = [-0.52, 0, 0];
  } else if (spec.pose === 'vendor-stir') {
    // Food vendor behind chaat cart stirring center mixing bowl with long steel ladle!
    torsoRotX = spec.torsoLean ?? 0.11;
    headRotX = 0.14;
    rArm = [-0.72, 0.42, -0.1];
    rFore = [-0.66, 0.22, 0];
    lArm = [-0.46, -0.22, 0.12];
    lFore = [-0.68, -0.18, 0];
  } else if (spec.pose === 'customer-cup') {
    if (spec.heldProp === 'cone') {
      // Customer in peach shirt holding bhelpuri cone upright at chest level facing cart
      torsoRotX = spec.torsoLean ?? 0.05;
      headRotX = 0.05;
      rArm = [-0.34, 0.24, -0.1];
      rFore = [-1.18, 0.16, 0];
      lArm = [-0.18, -0.12, 0.09];
      lFore = [-0.42, 0, 0];
    } else {
      // Woman in lavender saree holding white paper cup near chest with both hands gracefully
      torsoRotX = spec.torsoLean ?? 0.04;
      headRotX = 0.08;
      rArm = [-0.36, 0.36, -0.12];
      rFore = [-1.24, 0.24, 0];
      lArm = [-0.34, -0.36, 0.12];
      lFore = [-1.2, -0.22, 0];
    }
  } else if (spec.pose === 'elder-clasped') {
    // Shop elder seated calmly on concrete block, clasped hands resting on dhoti lap
    torsoRotX = spec.torsoLean ?? 0.06;
    headRotX = 0.02;
    lArm = [-0.42, -0.44, 0.15];
    lFore = [-0.88, -0.34, 0];
    rArm = [-0.42, 0.44, -0.15];
    rFore = [-0.88, 0.34, 0];
  } else if (spec.pose === 'helper-crouch') {
    torsoRotX = spec.torsoLean ?? 0.36;
    headRotX = -0.18;
    lArm = [-0.65, -0.22, 0.16];
    lFore = [-0.55, -0.1, 0];
    rArm = [-0.65, 0.22, -0.16];
    rFore = [-0.55, 0.1, 0];
  } else if (spec.pose === 'seated') {
    if (spec.heldProp === 'orange-packet') {
      // Seated youth in blue shorts leaning forward holding orange packet/booklet
      torsoRotX = spec.torsoLean ?? 0.22;
      headRotX = 0.18;
      rArm = [-0.64, 0.26, -0.1];
      rFore = [-0.62, 0.16, 0];
      lArm = [-0.58, -0.26, 0.1];
      lFore = [-0.62, -0.18, 0];
    } else if (legSpread > 0.2) {
      // Seated orange-shirt man: wide stance, forearms resting firmly on knees!
      torsoRotX = spec.torsoLean ?? 0.15;
      headRotX = -0.05;
      lArm = [-0.46, -0.12, 0.18];
      lFore = [-0.72, -0.1, 0];
      rArm = [-0.46, 0.12, -0.18];
      rFore = [-0.72, 0.1, 0];
    } else {
      torsoRotX = spec.torsoLean ?? 0.08;
      lArm = [-0.34, -0.2, 0.12];
      lFore = [-0.66, -0.12, 0];
      rArm = [-0.34, 0.2, -0.12];
      rFore = [-0.66, 0.12, 0];
    }
  }

  torso.rotation.set(torsoRotX, torsoRotY, 0);
  head.rotation.set(headRotX, headRotY, 0);
  left.arm.rotation.set(lArm[0], lArm[1], lArm[2]);
  right.arm.rotation.set(rArm[0], rArm[1], rArm[2]);
  left.forearm.rotation.set(lFore[0], lFore[1], lFore[2]);
  right.forearm.rotation.set(rFore[0], rFore[1], rFore[2]);

  // Attach optional held prop right into right hand anchor
  const propKind = spec.heldProp ?? 'none';
  const heldProp = buildHeldProp(propKind, materials, track, scale);
  if (heldProp) {
    if (propKind === 'ladle') {
      // Orient ladle neatly forward & slightly down relative to vendor right hand
      heldProp.rotation.set(1.27, -0.58, 0.08);
      right.handAnchor.add(heldProp);
    } else if (propKind === 'cone') {
      heldProp.rotation.set(1.47, -0.24, 0.08);
      right.handAnchor.add(heldProp);
    } else if (propKind === 'cup') {
      heldProp.rotation.set(1.56, -0.28, 0.06);
      right.handAnchor.add(heldProp);
    } else if (propKind === 'orange-packet') {
      heldProp.rotation.set(1.0, -0.16, 0);
      right.handAnchor.add(heldProp);
    }
  }

  applyShadows(root, true, true);

  if (seatProp) {
    seatProp.userData.dynamic = false;
    const seatBatch = batchStaticGroup(seatProp, 'npc-seat');
    disposables.push(...seatBatch.disposables);
    seatProp.userData.dynamic = true;
  }

  // Batch each articulated limb & head independently so every joint keeps full animation freedom
  // while cutting per-character draw calls by ~75%!
  const headBatch = batchStaticGroup(head, 'npc-head');
  disposables.push(...headBatch.disposables);

  if (heldProp) heldProp.userData.dynamic = true;
  const lfBatch = batchStaticGroup(left.forearm, 'npc-lfore');
  const rfBatch = batchStaticGroup(right.forearm, 'npc-rfore');
  disposables.push(...lfBatch.disposables, ...rfBatch.disposables);

  left.forearm.userData.dynamic = true;
  right.forearm.userData.dynamic = true;
  const laBatch = batchStaticGroup(left.arm, 'npc-larm');
  const raBatch = batchStaticGroup(right.arm, 'npc-rarm');
  disposables.push(...laBatch.disposables, ...raBatch.disposables);

  head.userData.dynamic = true;
  left.arm.userData.dynamic = true;
  right.arm.userData.dynamic = true;
  const torsoBatch = batchStaticGroup(torso, 'npc-torso');
  disposables.push(...torsoBatch.disposables);

  // Batch remaining static leg/sandal/dhoti meshes attached directly to root
  torso.userData.dynamic = true;
  const legsBatch = batchStaticGroup(root, 'npc-legs');
  disposables.push(...legsBatch.disposables);

  const built: BuiltCharacter = {
    id: spec.id,
    pose: spec.pose,
    root,
    torso,
    head,
    leftArm: left.arm,
    rightArm: right.arm,
    leftForearm: left.forearm,
    rightForearm: right.forearm,
    ...(heldProp ? { heldProp } : {}),
    disposables,
    reactTimer: 0,
    reactDuration: 2.2,
    react(duration = 2.2) {
      built.reactDuration = Math.max(0.5, duration);
      built.reactTimer = built.reactDuration;
    },
    basePose: {
      torsoRotX,
      torsoRotY,
      torsoPosY: torso.position.y,
      headRotX,
      headRotY,
      leftArmRot: left.arm.rotation.clone(),
      rightArmRot: right.arm.rotation.clone(),
      leftForearmRot: left.forearm.rotation.clone(),
      rightForearmRot: right.forearm.rotation.clone(),
    },
  };

  return built;
}
