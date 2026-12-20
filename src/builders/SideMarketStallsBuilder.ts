import * as THREE from 'three';
import { applyShadows, PainterlyMaterials } from '../art/PainterlyMaterials';
import { PALETTE } from '../config/palette';
import { WORLD_LAYOUT } from '../config/worldLayout';
import type {
  AnimatedEntity,
  Interactable,
  SceneBuildResult,
  SceneModule,
} from '../core/types';
import {
  buildStylizedCharacter,
  type BuiltCharacter,
  type CharacterSpec,
} from './CharacterRig';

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

interface StallNpcRuntime {
  readonly rig: BuiltCharacter;
  readonly phase: number;
  readonly breathRate: number;
  readonly basePos: THREE.Vector3;
  readonly baseRotY: number;
  readonly glanceWeight: number;
  readonly canWaveOnReact: boolean;
  smoothYaw: number;
  smoothPitch: number;
}

interface SwayingPivot {
  readonly pivot: THREE.Group;
  readonly baseRotX: number;
  readonly baseRotZ: number;
  readonly phase: number;
  readonly speed: number;
  readonly ampX: number;
  readonly ampZ: number;
}

/**
 * Builds the bustling LEFT (-X facing) and RIGHT (+X facing) side market lanes:
 * - Left Apple & Pomegranate Stall with striped vermilion/cream tarp, hanging brass scale,
 *   sage-kurta Apple Seller, Flower & Spice bench with overflowing marigolds & burlap sacks,
 *   and painted wooden facade details/signboards grounded along the left building walls.
 * - Right Mixed Fruit & Banana Stall with striped terracotta/cream tarp, 4 gently swaying
 *   hanging banana bunches, whole & sliced watermelons, papayas, oranges, guavas, cobalt-shirt
 *   vendor, seated mustard-kurta customer, and stacked wooden crates & terracotta pots.
 */
export class SideMarketStallsBuilder implements SceneModule {
  public readonly name = 'side-market-stalls';
  private readonly materials: PainterlyMaterials;
  private readonly npcs = new Map<string, StallNpcRuntime>();
  private readonly swayingPivots: SwayingPivot[] = [];
  private readonly lookTarget = new THREE.Vector3(
    WORLD_LAYOUT.kidSpawn.x,
    0.85,
    WORLD_LAYOUT.kidSpawn.z,
  );
  private hasLookTarget = false;

  // Scratch objects reused every frame to avoid GC churn
  private readonly tmpNpcWorld = new THREE.Vector3();
  private readonly tmpToTarget = new THREE.Vector3();

  constructor(materials: PainterlyMaterials) {
    this.materials = materials;
  }

  /** Trigger a warm friendly reaction wave/nod on a side-stall NPC by ID. */
  public triggerReaction(npcId: string): void {
    const entry = this.npcs.get(npcId);
    if (entry) {
      entry.rig.react(2.4);
    }
  }

  /** Update the world-space point (typically the playable kid) nearby NPCs glance toward. */
  public setLookTarget(target: THREE.Vector3): void {
    this.lookTarget.copy(target);
    this.hasLookTarget = true;
  }

  public build(): SceneBuildResult {
    const group = new THREE.Group();
    group.name = 'side-market-stalls-root';

    this.npcs.clear();
    this.swayingPivots.length = 0;

    const disposables: { dispose(): void }[] = [];
    const track = <T extends { dispose(): void }>(obj: T): T => {
      disposables.push(obj);
      return obj;
    };

    const shared = this.createSharedAssets(track);

    this.buildLeftAppleStall(group, shared, track);
    this.buildLeftFlowerSpiceBench(group, shared, track);
    this.buildLeftWallDetails(group, shared, track);

    this.buildRightMixedFruitStall(group, shared, track);
    this.buildRightCratesCluster(group, shared, track);
    this.buildRightWallDetails(group, shared, track);

    this.spawnSideStallNpcs(group, track);

    applyShadows(group, true, true);

    const interactables: Interactable[] = [
      {
        id: 'apple-stall',
        label: 'Apple Stall',
        actionVerb: 'Pick Crisp Apple',
        position: new THREE.Vector3(
          WORLD_LAYOUT.interactions.appleStall.x,
          WORLD_LAYOUT.interactions.appleStall.y,
          WORLD_LAYOUT.interactions.appleStall.z,
        ),
        radius: WORLD_LAYOUT.interactions.appleStall.radius,
        icon: 'apple',
        onInteract: (ctx) => {
          ctx.giveItem('apple');
          ctx.playSound('pickup');
          ctx.triggerKidAction('pickup');
          this.triggerReaction('apple-seller');
          ctx.notifyNpcReact('apple-seller');
          ctx.showToast('Apple Seller', 'Crisp Kashmiri apples — fresh from the hills!');
        },
      },
      {
        id: 'mixed-fruit-stall',
        label: 'Banana & Fruit Stall',
        actionVerb: 'Grab Banana Bunch',
        position: new THREE.Vector3(
          WORLD_LAYOUT.interactions.mixedFruitStall.x,
          WORLD_LAYOUT.interactions.mixedFruitStall.y,
          WORLD_LAYOUT.interactions.mixedFruitStall.z,
        ),
        radius: WORLD_LAYOUT.interactions.mixedFruitStall.radius,
        icon: 'banana',
        onInteract: (ctx) => {
          ctx.giveItem('banana');
          ctx.playSound('pickup');
          ctx.triggerKidAction('pickup');
          this.triggerReaction('mixed-fruit-vendor');
          ctx.notifyNpcReact('mixed-fruit-vendor');
          ctx.showToast('Fruit Uncle', 'Sweet yellow bananas and juicy watermelon today!');
        },
      },
    ];

    const animated: AnimatedEntity[] = [
      {
        id: 'side-market-stalls-animator',
        update: (elapsedTime: number, deltaTime: number) => {
          const dt = Math.min(deltaTime, 0.05);
          this.updateSway(elapsedTime);
          this.updateNpcs(elapsedTime, dt);
        },
      },
    ];

    return {
      group,
      animated,
      interactables,
      disposables,
    };
  }

  private createSharedAssets(track: <T extends { dispose(): void }>(obj: T) => T) {
    const unitBox = track(new THREE.BoxGeometry(1, 1, 1));

    const woodLit = this.materials.createGouache('side-stall-wood-lit', {
      map: this.materials.textures.getWood('side-stall-lit', PALETTE.stallWoodLit, PALETTE.stallWoodDark),
      roughness: 0.9,
      shadowTint: PALETTE.stallWoodDark,
      shadowStrength: 0.56,
    });
    const woodDark = this.materials.createGouache('side-stall-wood-dark', {
      color: PALETTE.stallWoodDark,
      roughness: 0.95,
      shadowTint: '#24140b',
      shadowStrength: 0.64,
    });
    const crateWood = this.materials.createGouache('side-crate-wood', {
      map: this.materials.textures.getWood('side-crate-wood', '#b67d4c', '#633c1f'),
      roughness: 0.93,
      shadowTint: '#362112',
      shadowStrength: 0.58,
    });
    const bamboo = this.materials.createGouache('side-stall-bamboo', {
      color: PALETTE.bambooPole,
      roughness: 0.88,
      shadowTint: '#2c1d12',
      shadowStrength: 0.6,
    });
    const rope = this.materials.createGouache('side-stall-rope', {
      color: PALETTE.ropeDark,
      roughness: 0.96,
      shadowTint: '#1a120d',
      shadowStrength: 0.62,
    });
    const clothTan = this.materials.createGouache('side-stall-cloth-tan', {
      color: PALETTE.creamAwningMid,
      map: this.materials.textures.getBurlap(),
      roughness: 0.96,
      side: THREE.DoubleSide,
      shadowTint: PALETTE.creamAwningShadow,
      shadowStrength: 0.58,
    });
    const burlap = this.materials.createGouache('side-stall-burlap', {
      color: PALETTE.sackLit,
      map: this.materials.textures.getBurlap(),
      roughness: 0.96,
      shadowTint: PALETTE.sackDark,
      shadowStrength: 0.58,
    });
    const brass = this.materials.createGouache('side-stall-brass', {
      color: '#cf9e42',
      roughness: 0.36,
      metalness: 0.68,
      shadowTint: '#593c14',
      shadowStrength: 0.45,
      side: THREE.DoubleSide,
    });
    const ironDark = this.materials.createGouache('side-stall-iron', {
      color: '#2c333b',
      roughness: 0.62,
      metalness: 0.45,
      shadowTint: '#121820',
      shadowStrength: 0.65,
    });
    const wicker = this.materials.createGouache('side-stall-wicker', {
      map: this.materials.textures.getWood('wicker-weave', '#b8824c', '#633d1e'),
      roughness: 0.95,
      shadowTint: '#362111',
      shadowStrength: 0.58,
      side: THREE.DoubleSide,
    });
    const terracotta = this.materials.createGouache('side-stall-terracotta', {
      color: '#b85c3d',
      roughness: 0.92,
      shadowTint: '#4f221b',
      shadowStrength: 0.58,
      side: THREE.DoubleSide,
    });
    const potCream = this.materials.createGouache('side-stall-pot-cream', {
      color: '#e5d1b2',
      roughness: 0.92,
      shadowTint: '#634f44',
      shadowStrength: 0.52,
    });
    const leafLiner = this.materials.createGouache('side-stall-leaf-liner', {
      color: PALETTE.bananaMid,
      roughness: 0.88,
      side: THREE.DoubleSide,
      shadowTint: PALETTE.bananaDark,
      shadowStrength: 0.58,
    });
    const appleRed = this.materials.createGouache('side-apple-red', {
      color: PALETTE.appleRed,
      roughness: 0.38,
      metalness: 0.04,
      flatShading: false,
      shadowTint: '#6b121c',
      shadowStrength: 0.5,
    });
    const appleGreen = this.materials.createGouache('side-apple-green', {
      color: PALETTE.appleGreen,
      roughness: 0.42,
      metalness: 0.03,
      flatShading: false,
      shadowTint: '#2b4717',
      shadowStrength: 0.5,
    });
    const pomegranate = this.materials.createGouache('side-pomegranate', {
      color: PALETTE.pomegranate,
      roughness: 0.56,
      flatShading: false,
      shadowTint: '#4a0f1c',
      shadowStrength: 0.54,
    });
    const orangeFruit = this.materials.createGouache('side-orange-fruit', {
      color: '#ee7c22',
      roughness: 0.62,
      flatShading: false,
      shadowTint: '#7a2f12',
      shadowStrength: 0.5,
    });
    const guavaGreen = this.materials.createGouache('side-guava-green', {
      color: '#82aa3c',
      roughness: 0.66,
      flatShading: false,
      shadowTint: '#2f4518',
      shadowStrength: 0.52,
    });
    const papaya = this.materials.createGouache('side-papaya', {
      color: PALETTE.papayaOrange,
      roughness: 0.58,
      flatShading: false,
      shadowTint: '#733614',
      shadowStrength: 0.5,
    });
    const bananaYellow = this.materials.createGouache('side-banana-yellow', {
      color: PALETTE.bananaFruitYellow,
      roughness: 0.64,
      flatShading: false,
      shadowTint: '#7e5514',
      shadowStrength: 0.46,
    });
    const bananaGreen = this.materials.createGouache('side-banana-green', {
      color: '#8ea836',
      roughness: 0.68,
      flatShading: false,
      shadowTint: '#324414',
      shadowStrength: 0.5,
    });
    const marigoldOrange = this.materials.createGouache('side-marigold-orange', {
      color: PALETTE.marigoldOrange,
      roughness: 0.9,
      flatShading: true,
      shadowTint: '#7d3012',
      shadowStrength: 0.5,
    });
    const marigoldGold = this.materials.createGouache('side-marigold-gold', {
      color: PALETTE.marigoldGold,
      roughness: 0.9,
      flatShading: true,
      shadowTint: '#805212',
      shadowStrength: 0.48,
    });
    const stemDark = this.materials.createGouache('side-fruit-stem', {
      color: '#3c2818',
      roughness: 0.92,
    });

    return {
      unitBox,
      woodLit,
      woodDark,
      crateWood,
      bamboo,
      rope,
      clothTan,
      burlap,
      brass,
      ironDark,
      wicker,
      terracotta,
      potCream,
      leafLiner,
      appleRed,
      appleGreen,
      pomegranate,
      orangeFruit,
      guavaGreen,
      papaya,
      bananaYellow,
      bananaGreen,
      marigoldOrange,
      marigoldGold,
      stemDark,
    };
  }

  /**
   * Builds a slatted wooden fruit table aligned along Z (facing +/-X) with legs solidly at y = 0,
   * lower shelf, apron rails, and draped tan cloth hanging off the front edge.
   */
  private buildSlattedTable(
    parent: THREE.Group,
    cx: number,
    cz: number,
    depthX: number,
    lengthZ: number,
    counterY: number,
    facingSign: -1 | 1,
    shared: ReturnType<SideMarketStallsBuilder['createSharedAssets']>,
    track: <T extends { dispose(): void }>(obj: T) => T,
    clothSeed: number,
  ): void {
    const legH = counterY - 0.032;
    const legGeo = track(new THREE.BoxGeometry(0.078, legH, 0.078));
    const hx = depthX * 0.5 - 0.07;
    const hz = lengthZ * 0.5 - 0.075;

    for (const sx of [-hx, hx]) {
      for (const sz of [-hz, 0, hz]) {
        const leg = new THREE.Mesh(legGeo, shared.woodDark);
        leg.position.set(cx + sx, legH * 0.5, cz + sz);
        parent.add(leg);
      }
    }

    // Apron rails
    const longApronGeo = track(new THREE.BoxGeometry(0.034, 0.13, lengthZ - 0.08));
    for (const sx of [-hx, hx]) {
      const rail = new THREE.Mesh(longApronGeo, shared.woodLit);
      rail.position.set(cx + sx, legH - 0.075, cz);
      parent.add(rail);
    }
    const shortApronGeo = track(new THREE.BoxGeometry(depthX - 0.12, 0.13, 0.034));
    for (const sz of [-hz, hz]) {
      const rail = new THREE.Mesh(shortApronGeo, shared.woodLit);
      rail.position.set(cx, legH - 0.075, cz + sz);
      parent.add(rail);
    }

    // Lower storage shelf
    const shelfY = 0.24;
    const shelfGeo = track(new THREE.BoxGeometry(depthX - 0.16, 0.028, lengthZ - 0.16));
    const shelf = new THREE.Mesh(shelfGeo, shared.woodDark);
    shelf.position.set(cx, shelfY, cz);
    parent.add(shelf);

    // Lower side braces
    const braceGeo = track(new THREE.BoxGeometry(depthX - 0.14, 0.044, 0.04));
    for (const sz of [-hz, hz]) {
      const brace = new THREE.Mesh(braceGeo, shared.woodDark);
      brace.position.set(cx, shelfY - 0.02, cz + sz);
      parent.add(brace);
    }

    // Slatted tabletop boards running along Z
    const slatCount = 6;
    const gap = 0.012;
    const slatW = (depthX - gap * (slatCount - 1)) / slatCount;
    const slatGeo = track(new THREE.BoxGeometry(slatW, 0.032, lengthZ));
    for (let i = 0; i < slatCount; i++) {
      const sx = -depthX * 0.5 + slatW * 0.5 + i * (slatW + gap);
      const slat = new THREE.Mesh(slatGeo, i % 2 === 0 ? shared.woodLit : shared.crateWood);
      slat.position.set(cx + sx, counterY - 0.016, cz);
      parent.add(slat);
    }

    // Thin raised wooden lip retaining fruits on the front & sides
    const frontLipGeo = track(new THREE.BoxGeometry(0.028, 0.068, lengthZ + 0.02));
    const frontLip = new THREE.Mesh(frontLipGeo, shared.woodLit);
    frontLip.position.set(cx + facingSign * (depthX * 0.5 - 0.014), counterY + 0.034, cz);
    parent.add(frontLip);

    const endLipGeo = track(new THREE.BoxGeometry(depthX + 0.02, 0.068, 0.028));
    for (const sz of [-lengthZ * 0.5 + 0.014, lengthZ * 0.5 - 0.014]) {
      const lip = new THREE.Mesh(endLipGeo, shared.woodLit);
      lip.position.set(cx, counterY + 0.034, cz + sz);
      parent.add(lip);
    }

    // Draped tan woven cloth cascading off front edge
    const clothW = lengthZ * 0.84;
    const clothH = 0.32;
    const clothGeo = track(new THREE.PlaneGeometry(clothW, clothH, 14, 5));
    const pos = clothGeo.attributes.position as THREE.BufferAttribute;
    const rand = mulberry32(clothSeed);
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i); // along Z
      const v = pos.getY(i); // +clothH/2 top -> -clothH/2 bottom
      const drop = (clothH * 0.5 - v) / clothH;
      const pleat = Math.sin(u * 8.5 + clothSeed) * 0.016 * drop;
      const ragged = (rand() - 0.5) * 0.012 * drop;
      pos.setZ(i, pleat + 0.022 * drop);
      pos.setY(i, v - Math.sin(u * 4.2 + 0.7) * 0.018 * drop + ragged);
    }
    clothGeo.computeVertexNormals();
    const cloth = new THREE.Mesh(clothGeo, shared.clothTan);
    cloth.position.set(
      cx + facingSign * (depthX * 0.5 + 0.018),
      counterY - clothH * 0.5 + 0.02,
      cz,
    );
    cloth.rotation.y = facingSign > 0 ? Math.PI / 2 : -Math.PI / 2;
    parent.add(cloth);
  }

  /** Build crooked dark bamboo pole running from y = 0 up to top point using TubeGeometry. */
  private addCrookedBambooPole(
    parent: THREE.Group,
    bx: number,
    bz: number,
    tx: number,
    ty: number,
    tz: number,
    radius: number,
    seed: number,
    mat: THREE.Material,
    track: <T extends { dispose(): void }>(obj: T) => T,
  ): void {
    const rand = mulberry32(seed);
    const midX = THREE.MathUtils.lerp(bx, tx, 0.5) + (rand() - 0.5) * 0.06;
    const midZ = THREE.MathUtils.lerp(bz, tz, 0.5) + (rand() - 0.5) * 0.06;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(bx, 0, bz),
      new THREE.Vector3(midX, ty * 0.5, midZ),
      new THREE.Vector3(tx, ty, tz),
    ]);
    const geo = track(new THREE.TubeGeometry(curve, 8, radius, 6, false));
    const pole = new THREE.Mesh(geo, mat);
    parent.add(pole);

    // Subtle bamboo node collar rings
    const nodeGeo = track(new THREE.CylinderGeometry(radius * 1.24, radius * 1.24, 0.022, 6));
    for (const frac of [0.28, 0.58, 0.84]) {
      const pt = curve.getPoint(frac);
      const ring = new THREE.Mesh(nodeGeo, mat);
      ring.position.copy(pt);
      parent.add(ring);
    }
  }

  /**
   * Builds a sagging striped canvas tarp awning sloping outward toward +/-X with stripes
   * running cleanly down the slope (u along Z, v along outward X!).
   */
  private addSaggingStripedTarp(
    parent: THREE.Group,
    zMin: number,
    zMax: number,
    xBack: number,
    xFront: number,
    yBack: number,
    yFront: number,
    facingSign: -1 | 1,
    tarpMat: THREE.Material,
    ropeMat: THREE.Material,
    track: <T extends { dispose(): void }>(obj: T) => T,
  ): void {
    const segZ = 18;
    const segX = 12;
    const geo = track(new THREE.BufferGeometry());
    const verts: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let ix = 0; ix <= segX; ix++) {
      const vx = ix / segX; // 0 = back (near wall), 1 = front (roadside)
      for (let iz = 0; iz <= segZ; iz++) {
        const uz = iz / segZ; // 0 = zMin, 1 = zMax
        const x = THREE.MathUtils.lerp(xBack, xFront, vx);
        const z = THREE.MathUtils.lerp(zMin, zMax, uz);
        const baseLineY = THREE.MathUtils.lerp(yBack, yFront, vx);
        // Classic bazaar canvas sag cleanly clearing bamboo rafters underneath
        const sagZ = Math.sin(uz * Math.PI) * (0.042 + vx * 0.028);
        const sagX = Math.sin(vx * Math.PI) * 0.024;
        const ripple = Math.sin(uz * Math.PI * 5 + vx * 1.4) * 0.008 * vx;
        const y = baseLineY + 0.022 - sagZ - sagX + ripple;

        verts.push(x, y, z);
        uvs.push(uz, vx);
      }
    }

    const row = segZ + 1;
    for (let ix = 0; ix < segX; ix++) {
      for (let iz = 0; iz < segZ; iz++) {
        const a = ix * row + iz;
        const b = a + 1;
        const c = (ix + 1) * row + iz;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    parent.add(new THREE.Mesh(geo, tarpMat));

    // Hanging scalloped valance lip along front outer edge
    const flapH = 0.16;
    const flapGeo = track(new THREE.BufferGeometry());
    const fVerts: number[] = [];
    const fUvs: number[] = [];
    const fIdx: number[] = [];
    for (let iz = 0; iz <= segZ; iz++) {
      const uz = iz / segZ;
      const z = THREE.MathUtils.lerp(zMin, zMax, uz);
      const sagZ = Math.sin(uz * Math.PI) * 0.07;
      const topY = yFront + 0.022 - sagZ + Math.sin(uz * Math.PI * 5 + 1.4) * 0.008;
      const wave = Math.abs(Math.sin(uz * Math.PI * 6)) * 0.032;
      fVerts.push(xFront, topY, z);
      fUvs.push(uz, 0.92);
      fVerts.push(xFront + facingSign * 0.025, topY - flapH - wave, z);
      fUvs.push(uz, 1.0);
    }
    for (let iz = 0; iz < segZ; iz++) {
      const a = iz * 2;
      fIdx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
    flapGeo.setAttribute('position', new THREE.Float32BufferAttribute(fVerts, 3));
    flapGeo.setAttribute('uv', new THREE.Float32BufferAttribute(fUvs, 2));
    flapGeo.setIndex(fIdx);
    flapGeo.computeVertexNormals();
    parent.add(new THREE.Mesh(flapGeo, tarpMat));

    // Thin dark rope ties along front corners
    const tieGeo = track(new THREE.TorusGeometry(0.044, 0.01, 5, 8));
    for (const tz of [zMin + 0.16, zMax - 0.16]) {
      const tie = new THREE.Mesh(tieGeo, ropeMat);
      tie.position.set(xFront - facingSign * 0.18, yFront + 0.01, tz);
      tie.rotation.y = Math.PI / 2;
      parent.add(tie);
    }
  }

  /** Build a charming hanging brass balance weighing scale (`taraju`) pivoting at hook position. */
  private addBrassBalanceScale(
    parent: THREE.Group,
    x: number,
    yHook: number,
    z: number,
    facingSign: -1 | 1,
    shared: ReturnType<SideMarketStallsBuilder['createSharedAssets']>,
    track: <T extends { dispose(): void }>(obj: T) => T,
    phase: number,
  ): void {
    const pivot = new THREE.Group();
    pivot.userData.dynamic = true;
    pivot.position.set(x, yHook, z);
    pivot.rotation.y = facingSign > 0 ? Math.PI / 2 : -Math.PI / 2;
    parent.add(pivot);

    // Top suspension cord
    const cordH = 0.28;
    const cord = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.004, 0.004, cordH, 5)),
      shared.rope,
    );
    cord.position.set(0, -cordH * 0.5, 0);
    pivot.add(cord);

    // Curved brass balance beam
    const beamY = -cordH;
    const beamW = 0.34;
    const beam = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.007, 0.007, beamW, 6)),
      shared.brass,
    );
    beam.rotation.z = Math.PI / 2;
    beam.position.set(0, beamY, 0);
    pivot.add(beam);

    // Center pointer fin
    const fin = new THREE.Mesh(
      track(new THREE.ConeGeometry(0.014, 0.068, 4)),
      shared.brass,
    );
    fin.position.set(0, beamY + 0.036, 0);
    pivot.add(fin);

    // Left & right shallow weighing pans suspended by 3 thin cords
    const panDrop = 0.25;
    const panGeo = track(new THREE.CylinderGeometry(0.088, 0.068, 0.022, 10, 1, false));
    const strGeo = track(new THREE.CylinderGeometry(0.0025, 0.0025, panDrop, 4));
    for (const side of [-1, 1] as const) {
      const px = side * (beamW * 0.5);
      const panY = beamY - panDrop;
      const pan = new THREE.Mesh(panGeo, shared.brass);
      pan.position.set(px, panY, 0);
      pivot.add(pan);

      for (let k = 0; k < 3; k++) {
        const ang = (k / 3) * Math.PI * 2 + 0.4;
        const rimX = px + Math.cos(ang) * 0.072;
        const rimZ = Math.sin(ang) * 0.072;
        const str = new THREE.Mesh(strGeo, shared.rope);
        str.position.set((px + rimX) * 0.5, beamY - panDrop * 0.5, rimZ * 0.5);
        str.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, -1, 0),
          new THREE.Vector3(rimX - px, -panDrop, rimZ).normalize(),
        );
        pivot.add(str);
      }
    }

    this.swayingPivots.push({
      pivot,
      baseRotX: 0,
      baseRotZ: 0.04,
      phase,
      speed: 1.55,
      ampX: 0.04,
      ampZ: 0.07,
    });
  }

  /** Build a rustic open slatted wooden crate grounded at local y = 0. */
  private addWoodenCrate(
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rotY: number,
    shared: ReturnType<SideMarketStallsBuilder['createSharedAssets']>,
    track: <T extends { dispose(): void }>(obj: T) => T,
  ): THREE.Group {
    const crate = new THREE.Group();
    crate.position.set(x, y, z);
    crate.rotation.y = rotY;

    // Bottom board
    const bottom = new THREE.Mesh(track(new THREE.BoxGeometry(w - 0.02, 0.024, d - 0.02)), shared.woodDark);
    bottom.position.set(0, 0.012, 0);
    crate.add(bottom);

    // 4 corner posts
    const postGeo = track(new THREE.BoxGeometry(0.03, h, 0.03));
    for (const sx of [-w * 0.5 + 0.02, w * 0.5 - 0.02]) {
      for (const sz of [-d * 0.5 + 0.02, d * 0.5 - 0.02]) {
        const post = new THREE.Mesh(postGeo, shared.woodDark);
        post.position.set(sx, h * 0.5, sz);
        crate.add(post);
      }
    }

    // Horizontal side slats
    const slats = 3;
    const slatH = (h - 0.06) / slats;
    const slatXGeo = track(new THREE.BoxGeometry(w, slatH * 0.72, 0.018));
    const slatZGeo = track(new THREE.BoxGeometry(0.018, slatH * 0.72, d));
    for (let i = 0; i < slats; i++) {
      const sy = 0.045 + i * slatH + slatH * 0.36;
      const mat = i === slats - 1 ? shared.crateWood : shared.woodLit;
      for (const sz of [-d * 0.5 + 0.009, d * 0.5 - 0.009]) {
        const s = new THREE.Mesh(slatXGeo, mat);
        s.position.set(0, sy, sz);
        crate.add(s);
      }
      for (const sx of [-w * 0.5 + 0.009, w * 0.5 - 0.009]) {
        const s = new THREE.Mesh(slatZGeo, mat);
        s.position.set(sx, sy, 0);
        crate.add(s);
      }
    }

    parent.add(crate);
    return crate;
  }

  /** Build a bulbous terracotta pot / matka resting solidly at local y = 0. */
  private addTerracottaPot(
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    scale: number,
    shared: ReturnType<SideMarketStallsBuilder['createSharedAssets']>,
    track: <T extends { dispose(): void }>(obj: T) => T,
    withCreamBand = true,
  ): void {
    const pts = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(0.11 * scale, 0.0),
      new THREE.Vector2(0.19 * scale, 0.14 * scale),
      new THREE.Vector2(0.18 * scale, 0.28 * scale),
      new THREE.Vector2(0.1 * scale, 0.36 * scale),
      new THREE.Vector2(0.125 * scale, 0.42 * scale),
      new THREE.Vector2(0.105 * scale, 0.42 * scale),
      new THREE.Vector2(0.086 * scale, 0.35 * scale),
    ];
    const geo = track(new THREE.LatheGeometry(pts, 10));
    const pot = new THREE.Mesh(geo, shared.terracotta);
    pot.position.set(x, y, z);
    parent.add(pot);

    if (withCreamBand) {
      const bandGeo = track(
        new THREE.CylinderGeometry(0.189 * scale, 0.194 * scale, 0.042 * scale, 10, 1, true),
      );
      const band = new THREE.Mesh(bandGeo, shared.potCream);
      band.position.set(x, y + 0.22 * scale, z);
      parent.add(band);
    }
  }

  /** Build a wide shallow wicker basket resting solidly at local y = 0. */
  private addWickerBasket(
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    rTop: number,
    rBot: number,
    height: number,
    shared: ReturnType<SideMarketStallsBuilder['createSharedAssets']>,
    track: <T extends { dispose(): void }>(obj: T) => T,
  ): void {
    const bodyGeo = track(new THREE.CylinderGeometry(rTop, rBot, height, 11, 1, false));
    const body = new THREE.Mesh(bodyGeo, shared.wicker);
    body.position.set(x, y + height * 0.5, z);
    parent.add(body);

    const rimGeo = track(new THREE.TorusGeometry(rTop, 0.022, 6, 12));
    const rim = new THREE.Mesh(rimGeo, shared.woodDark);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(x, y + height, z);
    parent.add(rim);
  }

  /** Build a plump burlap spice/grain sack (`bori`) resting at local y = 0. */
  private addBurlapSack(
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    rotY: number,
    spiceColor: string,
    shared: ReturnType<SideMarketStallsBuilder['createSharedAssets']>,
    track: <T extends { dispose(): void }>(obj: T) => T,
  ): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rotY;

    // Rounded angular sack body
    const pts = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(0.24, 0.0),
      new THREE.Vector2(0.28, 0.16),
      new THREE.Vector2(0.26, 0.42),
      new THREE.Vector2(0.2, 0.56),
      new THREE.Vector2(0.22, 0.62),
      new THREE.Vector2(0.18, 0.61),
      new THREE.Vector2(0.15, 0.52),
    ];
    const sackGeo = track(new THREE.LatheGeometry(pts, 9));
    const sack = new THREE.Mesh(sackGeo, shared.burlap);
    sack.scale.set(sx, sy, sz);
    g.add(sack);

    // Rolled open collar peeking colorful spice mound inside
    const spiceMat = this.materials.createGouache(`side-spice-${spiceColor}`, {
      color: spiceColor,
      roughness: 0.94,
      shadowTint: '#592818',
      shadowStrength: 0.5,
    });
    const moundGeo = track(new THREE.DodecahedronGeometry(0.175, 1));
    const mound = new THREE.Mesh(moundGeo, spiceMat);
    mound.scale.set(sx * 0.96, sy * 0.42, sz * 0.96);
    mound.position.set(0, 0.56 * sy, 0);
    g.add(mound);

    parent.add(g);
  }

  /**
   * Populate lush fruit pyramid mounds inside an InstancedMesh so draw calls stay tiny!
   */
  private createFruitMoundInstanced(
    parent: THREE.Group,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    cx: number,
    baseY: number,
    cz: number,
    spanX: number,
    spanZ: number,
    fruitRadius: number,
    layers: number,
    seed: number,
    scaleY = 0.95,
    stemInstancesOut?: THREE.Matrix4[],
  ): void {
    const rand = mulberry32(seed);
    const matrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    for (let l = 0; l < layers; l++) {
      const shrink = l * fruitRadius * 0.85;
      const lx = Math.max(0.06, spanX - shrink * 2);
      const lz = Math.max(0.06, spanZ - shrink * 2);
      const stepX = fruitRadius * 1.72;
      const stepZ = fruitRadius * 1.72;
      const countX = Math.max(1, Math.round(lx / stepX) + 1);
      const countZ = Math.max(1, Math.round(lz / stepZ) + 1);

      for (let ix = 0; ix < countX; ix++) {
        for (let iz = 0; iz < countZ; iz++) {
          const tx = countX === 1 ? 0 : ix / (countX - 1) - 0.5;
          const tz = countZ === 1 ? 0 : iz / (countZ - 1) - 0.5;
          const jitterX = (rand() - 0.5) * fruitRadius * 0.34;
          const jitterZ = (rand() - 0.5) * fruitRadius * 0.34;
          const fx = cx + tx * lx + jitterX;
          const fz = cz + tz * lz + jitterZ;
          const fy = baseY + fruitRadius * scaleY + l * fruitRadius * 1.38 + (rand() - 0.5) * 0.012;
          const s = 0.88 + rand() * 0.24;

          dummy.position.set(fx, fy, fz);
          dummy.rotation.set(
            (rand() - 0.5) * 0.9,
            rand() * Math.PI * 2,
            (rand() - 0.5) * 0.9,
          );
          dummy.scale.set(s, s * scaleY, s);
          dummy.updateMatrix();
          matrices.push(dummy.matrix.clone());

          if (stemInstancesOut && l >= layers - 2) {
            dummy.position.set(fx, fy + fruitRadius * scaleY * s * 0.92, fz);
            dummy.rotation.set((rand() - 0.5) * 0.4, rand() * Math.PI * 2, (rand() - 0.5) * 0.4);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            stemInstancesOut.push(dummy.matrix.clone());
          }
        }
      }
    }

    const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
    for (let i = 0; i < matrices.length; i++) {
      inst.setMatrixAt(i, matrices[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    parent.add(inst);
  }

  /**
   * Generates a crisp painted striped watermelon CanvasTexture for the right fruit stall.
   */
  private createWatermelonTexture(track: <T extends { dispose(): void }>(obj: T) => T): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = PALETTE.watermelonGreen;
      ctx.fillRect(0, 0, 256, 128);
      const stripes = 9;
      const rand = mulberry32(411);
      for (let i = 0; i < stripes; i++) {
        const sx = (i / stripes) * 256;
        ctx.fillStyle = '#183f20';
        ctx.beginPath();
        for (let y = 0; y <= 128; y += 16) {
          const jag = (rand() - 0.5) * 6;
          if (y === 0) ctx.moveTo(sx + jag, y);
          else ctx.lineTo(sx + jag, y);
        }
        for (let y = 128; y >= 0; y -= 16) {
          const jag = (rand() - 0.5) * 6;
          ctx.lineTo(sx + 10 + jag, y);
        }
        ctx.closePath();
        ctx.fill();
      }
      // Subtle sunlit highlight band
      ctx.fillStyle = 'rgba(130, 185, 92, 0.22)';
      ctx.fillRect(0, 26, 256, 22);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  }

  /** Build a hand-painted gouache market signboard CanvasTexture. */
  private createSignboardTexture(
    bgHex: string,
    borderHex: string,
    title: string,
    subtitle: string,
    accentHex: string,
    motif: 'apple' | 'banana',
    track: <T extends { dispose(): void }>(obj: T) => T,
  ): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 192;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, 512, 192);
      ctx.strokeStyle = borderHex;
      ctx.lineWidth = 10;
      ctx.strokeRect(10, 10, 492, 172);
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 3;
      ctx.strokeRect(22, 22, 468, 148);

      // Painted motif icon on the left side
      if (motif === 'apple') {
        ctx.fillStyle = PALETTE.appleRed;
        ctx.beginPath();
        ctx.arc(82, 104, 34, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f28b79';
        ctx.beginPath();
        ctx.arc(71, 91, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = PALETTE.appleGreen;
        ctx.beginPath();
        ctx.ellipse(96, 62, 14, 7, -0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#4d2b18';
        ctx.fillRect(79, 58, 6, 16);
      } else {
        ctx.strokeStyle = PALETTE.bananaFruitYellow;
        ctx.lineWidth = 14;
        ctx.lineCap = 'round';
        for (let k = -1; k <= 1; k++) {
          ctx.beginPath();
          ctx.arc(92 + k * 14, 96, 28, 0.35, 2.35);
          ctx.stroke();
        }
        ctx.fillStyle = '#4d2b18';
        ctx.fillRect(72, 62, 22, 9);
      }

      ctx.fillStyle = '#fff5e1';
      ctx.textAlign = 'left';
      ctx.font = 'bold 42px Georgia, serif';
      ctx.fillText(title, 138, 92);
      ctx.fillStyle = accentHex;
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText(subtitle, 140, 134);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return track(tex);
  }

  /** Build a lush crimson cut watermelon wedge with green rind & painted seeds. */
  private addWatermelonWedge(
    parent: THREE.Group,
    x: number,
    y: number,
    z: number,
    rotX: number,
    rotY: number,
    rotZ: number,
    scale: number,
    redMat: THREE.Material,
    rindMat: THREE.Material,
    whiteMat: THREE.Material,
    seedMat: THREE.Material,
    track: <T extends { dispose(): void }>(obj: T) => T,
  ): void {
    const wedge = new THREE.Group();
    wedge.position.set(x, y, z);
    wedge.rotation.set(rotX, rotY, rotZ);
    wedge.scale.setScalar(scale);

    // Outer green semicircular rind arc
    const outerShape = new THREE.Shape();
    outerShape.absarc(0, 0, 0.16, Math.PI, Math.PI * 2, false);
    outerShape.absarc(0, 0, 0.138, Math.PI * 2, Math.PI, true);
    const rindGeo = track(new THREE.ExtrudeGeometry(outerShape, { depth: 0.055, bevelEnabled: false }));
    rindGeo.translate(0, 0, -0.0275);
    wedge.add(new THREE.Mesh(rindGeo, rindMat));

    // Thin cream pith ring
    const pithShape = new THREE.Shape();
    pithShape.absarc(0, 0, 0.14, Math.PI, Math.PI * 2, false);
    pithShape.absarc(0, 0, 0.124, Math.PI * 2, Math.PI, true);
    const pithGeo = track(new THREE.ExtrudeGeometry(pithShape, { depth: 0.053, bevelEnabled: false }));
    pithGeo.translate(0, 0, -0.0265);
    wedge.add(new THREE.Mesh(pithGeo, whiteMat));

    // Juicy crimson flesh core
    const fleshShape = new THREE.Shape();
    fleshShape.absarc(0, 0, 0.126, Math.PI, Math.PI * 2, false);
    fleshShape.closePath();
    const fleshGeo = track(new THREE.ExtrudeGeometry(fleshShape, { depth: 0.05, bevelEnabled: false }));
    fleshGeo.translate(0, 0, -0.025);
    wedge.add(new THREE.Mesh(fleshGeo, redMat));

    // Tiny graphic dark seeds on both faces
    const seedGeo = track(new THREE.BoxGeometry(0.012, 0.018, 0.056));
    const seedCoords: readonly [number, number][] = [
      [-0.06, -0.04],
      [-0.02, -0.07],
      [0.03, -0.065],
      [0.068, -0.035],
      [0.0, -0.032],
    ];
    for (const [sx, sy] of seedCoords) {
      const s = new THREE.Mesh(seedGeo, seedMat);
      s.position.set(sx, sy, 0);
      wedge.add(s);
    }

    parent.add(wedge);
  }

  // ------------------------------------------------------------------
  // 1. LEFT SIDE — APPLE & POMEGRANATE STALL (-X facing)
  // ------------------------------------------------------------------
  private buildLeftAppleStall(
    root: THREE.Group,
    shared: ReturnType<SideMarketStallsBuilder['createSharedAssets']>,
    track: <T extends { dispose(): void }>(obj: T) => T,
  ): void {
    const stallGroup = new THREE.Group();
    stallGroup.name = 'left-apple-stall';

    // Centered snugly inside apple-stall collider (x: -13.9..-12.45, z: -8.35..-5.25)
    // leaving z = -7.95 cleanly clear for the standing Apple Seller!
    const cx = -13.28;
    const cz = -6.48;
    const depthX = 0.94; // x: -13.75 .. -12.81
    const lengthZ = 2.08; // z: -7.52 .. -5.44
    const counterY = 0.88;

    this.buildSlattedTable(stallGroup, cx, cz, depthX, lengthZ, counterY, -1, shared, track, 311);

    // Lower shelf crates & woven basket
    this.addWoodenCrate(stallGroup, cx, 0.255, cz + 0.56, 0.64, 0.34, 0.66, 0.06, shared, track);
    this.addWickerBasket(stallGroup, cx - 0.04, 0.255, cz - 0.14, 0.25, 0.19, 0.28, shared, track);
    this.addWoodenCrate(stallGroup, cx + 0.02, 0.255, cz - 0.72, 0.58, 0.32, 0.44, -0.05, shared, track);

    // Extra spare apples peeking inside lower shelf basket
    const appleGeo = track(new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.001, -0.048),
        new THREE.Vector2(0.032, -0.046),
        new THREE.Vector2(0.052, -0.015),
        new THREE.Vector2(0.055, 0.022),
        new THREE.Vector2(0.036, 0.052),
        new THREE.Vector2(0.01, 0.042),
        new THREE.Vector2(0.001, 0.034),
      ],
      9,
    ));
    const pomGeo = track(new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.001, -0.052),
        new THREE.Vector2(0.04, -0.044),
        new THREE.Vector2(0.062, -0.004),
        new THREE.Vector2(0.058, 0.034),
        new THREE.Vector2(0.022, 0.055),
        new THREE.Vector2(0.028, 0.072),
        new THREE.Vector2(0.014, 0.068),
        new THREE.Vector2(0.001, 0.056),
      ],
      9,
    ));
    const stemGeo = track(new THREE.CylinderGeometry(0.004, 0.005, 0.03, 5));

    // Banana-leaf tray liners across tabletop
    const trayZOffsets: readonly [number, number][] = [
      [cz + 0.62, 0.66],
      [cz - 0.04, 0.58],
      [cz - 0.68, 0.6],
    ];
    for (const [tz, tLen] of trayZOffsets) {
      const liner = new THREE.Mesh(
        track(new THREE.BoxGeometry(depthX - 0.14, 0.012, tLen)),
        shared.leafLiner,
      );
      liner.position.set(cx, counterY + 0.008, tz);
      stallGroup.add(liner);

      // Slanted wooden divider battens between fruit sections
      const div = new THREE.Mesh(
        track(new THREE.BoxGeometry(depthX - 0.08, 0.055, 0.022)),
        shared.woodDark,
      );
      div.position.set(cx, counterY + 0.03, tz + tLen * 0.5);
      stallGroup.add(div);
    }

    const stemMatrices: THREE.Matrix4[] = [];
    // Lush mound 1: Ruby-red Kashmiri apples (closest to front camera edge +Z)
    this.createFruitMoundInstanced(
      stallGroup,
      appleGeo,
      shared.appleRed,
      cx - 0.02,
      counterY + 0.014,
      cz + 0.62,
      0.66,
      0.54,
      0.052,
      4,
      701,
      0.95,
      stemMatrices,
    );
    // Lush mound 2: Tart crisp green apples (center)
    this.createFruitMoundInstanced(
      stallGroup,
      appleGeo,
      shared.appleGreen,
      cx - 0.01,
      counterY + 0.014,
      cz - 0.04,
      0.64,
      0.46,
      0.051,
      3,
      702,
      0.94,
      stemMatrices,
    );
    // Lush mound 3: Deep crimson pomegranates (-Z side near Apple Seller)
    this.createFruitMoundInstanced(
      stallGroup,
      pomGeo,
      shared.pomegranate,
      cx,
      counterY + 0.014,
      cz - 0.68,
      0.62,
      0.48,
      0.058,
      3,
      703,
      0.98,
    );
    // Bonus apples overflowing lower shelf wicker basket
    this.createFruitMoundInstanced(
      stallGroup,
      appleGeo,
      shared.appleRed,
      cx - 0.04,
      0.49,
      cz - 0.14,
      0.28,
      0.28,
      0.05,
      2,
      704,
      0.95,
      stemMatrices,
    );

    if (stemMatrices.length > 0) {
      const stemInst = new THREE.InstancedMesh(stemGeo, shared.stemDark, stemMatrices.length);
      for (let i = 0; i < stemMatrices.length; i++) {
        stemInst.setMatrixAt(i, stemMatrices[i]);
      }
      stemInst.instanceMatrix.needsUpdate = true;
      stemInst.computeBoundingSphere();
      stallGroup.add(stemInst);
    }

    // Crooked bamboo canopy poles firmly grounded at y = 0 inside apple-stall collider
    const poleBackX = -12.78;
    const poleFrontX = -13.78;
    const poleZ0 = -8.18;
    const poleZ1 = -5.36;
    const yBack = 2.94;
    const yFront = 2.38;

    this.addCrookedBambooPole(stallGroup, poleBackX, poleZ0, poleBackX - 0.04, yBack, poleZ0 - 0.02, 0.044, 11, shared.bamboo, track);
    this.addCrookedBambooPole(stallGroup, poleBackX, poleZ1, poleBackX - 0.02, yBack, poleZ1 + 0.03, 0.044, 12, shared.bamboo, track);
    this.addCrookedBambooPole(stallGroup, poleFrontX, poleZ0, poleFrontX - 0.05, yFront, poleZ0 - 0.03, 0.04, 13, shared.bamboo, track);
    this.addCrookedBambooPole(stallGroup, poleFrontX, poleZ1, poleFrontX - 0.04, yFront, poleZ1 + 0.02, 0.04, 14, shared.bamboo, track);

    // Crossbars supporting tarp
    const beamLen = poleZ1 - poleZ0 + 0.34;
    const barZGeo = track(new THREE.CylinderGeometry(0.03, 0.034, beamLen, 6));
    barZGeo.rotateX(Math.PI / 2);
    const backBar = new THREE.Mesh(barZGeo, shared.bamboo);
    backBar.position.set(poleBackX - 0.02, yBack - 0.05, (poleZ0 + poleZ1) * 0.5);
    const frontBar = new THREE.Mesh(barZGeo, shared.bamboo);
    frontBar.position.set(poleFrontX - 0.04, yFront - 0.05, (poleZ0 + poleZ1) * 0.5);
    stallGroup.add(backBar, frontBar);

    const rafterLen = Math.hypot(poleBackX - poleFrontX, yBack - yFront) + 0.45;
    const rafterSlope = Math.atan2(yBack - yFront, poleBackX - poleFrontX);
    const rafterGeo = track(new THREE.CylinderGeometry(0.026, 0.028, rafterLen, 6));
    rafterGeo.rotateZ(-(Math.PI / 2 - rafterSlope));
    for (const rz of [poleZ0, poleZ1]) {
      const rafter = new THREE.Mesh(rafterGeo, shared.bamboo);
      rafter.position.set((poleBackX + poleFrontX) * 0.5, (yBack + yFront) * 0.5 - 0.03, rz);
      stallGroup.add(rafter);
    }

    // Sagging vermilion-and-cream striped tarp sloping outward toward -X
    const appleTarpMat = this.materials.createGouache('apple-striped-tarp', {
      map: this.materials.textures.getStripedTarp('apple', '#e42c2a', '#f2dec0'),
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.01,
      roughness: 0.88,
      side: THREE.DoubleSide,
      shadowTint: '#7a191b',
      shadowStrength: 0.56,
    });
    this.addSaggingStripedTarp(
      stallGroup,
      -8.32,
      -5.22,
      -12.58,
      -14.32,
      2.98,
      2.28,
      -1,
      appleTarpMat,
      shared.rope,
      track,
    );

    // Small hanging brass balance weighing scale under the front-left awning pole
    this.addBrassBalanceScale(stallGroup, poleFrontX - 0.05, yFront - 0.06, -5.54, -1, shared, track, 0.4);

    root.add(stallGroup);
  }

  // ------------------------------------------------------------------
  // 2. LEFT SIDE — FLOWER & SPICE BENCH (marigolds, burlap sacks, pots)
  // ------------------------------------------------------------------
  private buildLeftFlowerSpiceBench(
    root: THREE.Group,
    shared: ReturnType<SideMarketStallsBuilder['createSharedAssets']>,
    track: <T extends { dispose(): void }>(obj: T) => T,
  ): void {
    const benchGroup = new THREE.Group();
    benchGroup.name = 'left-flower-spice-bench';

    // Inside flower-bench collider (x: -13.55..-12.45, z: -13.6..-10.8), clearing terrace x = -12.6
    const cx = -13.06;
    const cz = -12.2;
    const benchW = 0.72; // x: -13.42..-12.7
    const benchL = 2.48; // z: -13.44..-10.96
    const seatY = 0.56;

    // Rustic thick wooden top planks
    const plankGeo = track(new THREE.BoxGeometry(0.22, 0.055, benchL));
    for (let i = 0; i < 3; i++) {
      const px = cx - 0.24 + i * 0.24;
      const plank = new THREE.Mesh(plankGeo, i === 1 ? shared.crateWood : shared.woodLit);
      plank.position.set(px, seatY - 0.0275, cz);
      benchGroup.add(plank);
    }

    // Solid grounded bench legs & crossbars
    const legGeo = track(new THREE.BoxGeometry(0.08, seatY - 0.055, 0.08));
    for (const sz of [-benchL * 0.42, 0, benchL * 0.42]) {
      for (const sx of [-benchW * 0.36, benchW * 0.36]) {
        const leg = new THREE.Mesh(legGeo, shared.woodDark);
        leg.position.set(cx + sx, (seatY - 0.055) * 0.5, cz + sz);
        benchGroup.add(leg);
      }
      const cross = new THREE.Mesh(
        track(new THREE.BoxGeometry(benchW * 0.82, 0.045, 0.045)),
        shared.woodDark,
      );
      cross.position.set(cx, 0.18, cz + sz);
      benchGroup.add(cross);
    }

    // 3 wicker baskets overflowing with marigold garlands (`genda phool`)
    const basketConfigs: readonly [number, number, number][] = [
      [cz + 0.76, 0.28, 0.22],
      [cz + 0.02, 0.31, 0.25],
      [cz - 0.72, 0.27, 0.21],
    ];
    for (const [bz, rTop, h] of basketConfigs) {
      this.addWickerBasket(benchGroup, cx - 0.02, seatY, bz, rTop, rTop * 0.76, h, shared, track);
    }

    const marigoldGeo = track(new THREE.DodecahedronGeometry(0.044, 0));
    const orangeMatrices: THREE.Matrix4[] = [];
    const goldMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    const rand = mulberry32(905);

    // Pack overflowing marigold puffs inside baskets
    for (const [bz, rTop, h] of basketConfigs) {
      for (let i = 0; i < 42; i++) {
        const ang = rand() * Math.PI * 2;
        const rad = Math.sqrt(rand()) * (rTop * 0.92);
        const mx = cx - 0.02 + Math.cos(ang) * rad;
        const mz = bz + Math.sin(ang) * rad;
        const moundH = (1 - rad / rTop) * 0.13;
        const my = seatY + h + moundH - 0.01 + (rand() - 0.5) * 0.025;
        const s = 0.8 + rand() * 0.42;
        dummy.position.set(mx, my, mz);
        dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
        dummy.scale.set(s, s * 0.9, s);
        dummy.updateMatrix();
        if (i % 2 === 0) orangeMatrices.push(dummy.matrix.clone());
        else goldMatrices.push(dummy.matrix.clone());
      }
    }

    // Draped looping marigold garlands hanging off front -X edge of bench!
    for (let g = 0; g < 2; g++) {
      const zStart = g === 0 ? cz + 0.92 : cz + 0.08;
      const zEnd = g === 0 ? cz + 0.08 : cz - 0.86;
      const steps = 18;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const gz = THREE.MathUtils.lerp(zStart, zEnd, t);
        const gy = seatY + 0.04 - Math.sin(t * Math.PI) * 0.24;
        const gx = cx - benchW * 0.5 - 0.035 - Math.sin(t * Math.PI) * 0.035;
        dummy.position.set(gx, gy, gz);
        dummy.rotation.set(t * 2, s * 0.7, 0.3);
        dummy.scale.setScalar(0.95);
        dummy.updateMatrix();
        if ((s + g) % 2 === 0) orangeMatrices.push(dummy.matrix.clone());
        else goldMatrices.push(dummy.matrix.clone());
      }
    }

    const orangeInst = new THREE.InstancedMesh(marigoldGeo, shared.marigoldOrange, orangeMatrices.length);
    for (let i = 0; i < orangeMatrices.length; i++) orangeInst.setMatrixAt(i, orangeMatrices[i]);
    orangeInst.instanceMatrix.needsUpdate = true;
    orangeInst.computeBoundingSphere();

    const goldInst = new THREE.InstancedMesh(marigoldGeo, shared.marigoldGold, goldMatrices.length);
    for (let i = 0; i < goldMatrices.length; i++) goldInst.setMatrixAt(i, goldMatrices[i]);
    goldInst.instanceMatrix.needsUpdate = true;
    goldInst.computeBoundingSphere();
    benchGroup.add(orangeInst, goldInst);

    // 2 plump burlap spice sacks grounded right at bench ends/underneath (strictly inside collider)
    this.addBurlapSack(benchGroup, -13.02, 0, -13.12, 0.85, 0.72, 0.82, 0.4, '#e0a224', shared, track);
    this.addBurlapSack(benchGroup, -13.14, 0, -11.34, 0.82, 0.68, 0.78, -0.5, '#b63428', shared, track);

    // 2 terracotta pots grounded along bench side/foot
    this.addTerracottaPot(benchGroup, -12.92, 0, -11.88, 0.86, shared, track, true);
    this.addTerracottaPot(benchGroup, -13.12, 0, -12.66, 0.74, shared, track, false);

    root.add(benchGroup);
  }

  // ------------------------------------------------------------------
  // 3. LEFT BUILDING FLANK FACADE DETAILS (x = -12.42 / -10.22)
  // ------------------------------------------------------------------
  private buildLeftWallDetails(
    root: THREE.Group,
    shared: ReturnType<SideMarketStallsBuilder['createSharedAssets']>,
    track: <T extends { dispose(): void }>(obj: T) => T,
  ): void {
    const detailGroup = new THREE.Group();
    detailGroup.name = 'left-wall-market-details';

    // Painted wooden side door facade mounted cleanly along -X terracotta building wall (x = -10.22)
    const doorTealMat = this.materials.createGouache('left-side-door-teal', {
      color: PALETTE.doorFrameTeal,
      roughness: 0.88,
      shadowTint: '#0e1d26',
      shadowStrength: 0.68,
    });
    const doorWoodMat = this.materials.createGouache('left-side-door-wood', {
      color: '#6e4328',
      roughness: 0.92,
      shadowTint: '#2b1910',
      shadowStrength: 0.64,
    });

    const doorX = -10.22;
    const doorZ = -2.45;
    // Frame surround
    const frameTop = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.14, 1.34)), doorTealMat);
    frameTop.position.set(doorX - 0.04, 2.26, doorZ);
    const frameL = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 2.24, 0.12)), doorTealMat);
    frameL.position.set(doorX - 0.04, 1.12, doorZ - 0.61);
    const frameR = frameL.clone();
    frameR.position.set(doorX - 0.04, 1.12, doorZ + 0.61);
    // Double paneled timber doors
    const panel = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 2.18, 1.1)), doorWoodMat);
    panel.position.set(doorX - 0.02, 1.09, doorZ);
    const seam = new THREE.Mesh(track(new THREE.BoxGeometry(0.075, 2.14, 0.03)), shared.ironDark);
    seam.position.set(doorX - 0.03, 1.09, doorZ);
    // Low stone threshold step
    const step = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.14, 1.4)), shared.potCream);
    step.position.set(doorX - 0.14, 0.07, doorZ);
    // Tiny angled wooden rain hood
    const hood = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.07, 1.56)), shared.woodDark);
    hood.position.set(doorX - 0.2, 2.52, doorZ);
    hood.rotation.z = 0.28;
    detailGroup.add(frameTop, frameL, frameR, panel, seam, step, hood);

    // Hand-painted Kashmiri Apple signboard mounted cleanly on the -X peach house wall (x = -12.42)
    const appleSignTex = this.createSignboardTexture(
      '#1c3e52',
      '#d99e74',
      'TAZA SEB',
      'KASHMIRI APPLES & ANAR',
      '#f2b830',
      'apple',
      track,
    );
    const appleSignMat = this.materials.createGouache('apple-signboard-mat', {
      map: appleSignTex,
      roughness: 0.85,
      shadowTint: '#112230',
      shadowStrength: 0.48,
    });
    const signBack = new THREE.Mesh(track(new THREE.BoxGeometry(0.07, 0.78, 2.08)), shared.woodDark);
    signBack.position.set(-12.43, 3.68, -9.2);
    const signFace = new THREE.Mesh(track(new THREE.PlaneGeometry(2.0, 0.7)), appleSignMat);
    signFace.position.set(-12.47, 3.68, -9.2);
    signFace.rotation.y = -Math.PI / 2;
    detailGroup.add(signBack, signFace);

    // Grounded timber dado trim bar along terrace plinth below the signboard so wall feels grounded
    const wainscot = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.12, 2.2)), shared.woodDark);
    wainscot.position.set(-12.63, 2.22, -9.2);
    detailGroup.add(wainscot);

    root.add(detailGroup);
  }

  // ------------------------------------------------------------------
  // 4. RIGHT SIDE — MIXED FRUIT & BANANA STALL (+X facing)
  // ------------------------------------------------------------------
  private buildRightMixedFruitStall(
    root: THREE.Group,
    shared: ReturnType<SideMarketStallsBuilder['createSharedAssets']>,
    track: <T extends { dispose(): void }>(obj: T) => T,
  ): void {
    const stallGroup = new THREE.Group();
    stallGroup.name = 'right-mixed-fruit-stall';

    // Centered cleanly inside mixed-fruit-stall collider (x: 13.9..15.65, z: -7.25..-3.95)
    // leaving z = -4.25 clear for the seated mustard-kurta customer!
    const cx = 15.08;
    const cz = -5.85;
    const depthX = 0.94; // x: 14.61 .. 15.55
    const lengthZ = 2.28; // z: -6.99 .. -4.71
    const counterY = 0.88;

    this.buildSlattedTable(stallGroup, cx, cz, depthX, lengthZ, counterY, 1, shared, track, 523);

    // Lower shelf crates
    this.addWoodenCrate(stallGroup, cx, 0.255, cz - 0.68, 0.62, 0.34, 0.62, -0.05, shared, track);
    this.addWoodenCrate(stallGroup, cx + 0.02, 0.255, cz + 0.04, 0.58, 0.32, 0.58, 0.04, shared, track);
    this.addWickerBasket(stallGroup, cx, 0.255, cz + 0.72, 0.25, 0.19, 0.26, shared, track);

    // Wooden tabletop tray sections lined with banana leaves
    const sections: readonly [number, number][] = [
      [cz - 0.72, 0.74],
      [cz + 0.02, 0.64],
      [cz + 0.72, 0.68],
    ];
    for (const [tz, tLen] of sections) {
      const liner = new THREE.Mesh(
        track(new THREE.BoxGeometry(depthX - 0.14, 0.012, tLen)),
        shared.leafLiner,
      );
      liner.position.set(cx, counterY + 0.008, tz);
      stallGroup.add(liner);

      const div = new THREE.Mesh(
        track(new THREE.BoxGeometry(depthX - 0.08, 0.055, 0.022)),
        shared.woodDark,
      );
      div.position.set(cx, counterY + 0.03, tz + tLen * 0.5);
      stallGroup.add(div);
    }

    // ---- Section A (-Z end): Whole striped watermelons & crimson cut wedges ----
    const wmTex = this.createWatermelonTexture(track);
    const wmMat = this.materials.createGouache('side-watermelon-rind', {
      map: wmTex,
      roughness: 0.52,
      flatShading: false,
      shadowTint: '#11291a',
      shadowStrength: 0.52,
    });
    const wmRedMat = this.materials.createGouache('side-watermelon-red', {
      color: PALETTE.watermelonRed,
      roughness: 0.45,
      shadowTint: '#7a1920',
      shadowStrength: 0.44,
    });
    const wmWhiteMat = this.materials.createGouache('side-watermelon-pith', {
      color: '#ebe6d2',
      roughness: 0.88,
    });
    const wmSeedMat = this.materials.createGouache('side-watermelon-seed', {
      color: '#1b1a1b',
      roughness: 0.7,
    });

    const melonGeo = track(new THREE.SphereGeometry(0.145, 11, 8));
    const melonSpecs: readonly [number, number, number, number, number][] = [
      [cx - 0.14, counterY + 0.135, cz - 0.88, 1.18, 0.92],
      [cx + 0.15, counterY + 0.13, cz - 0.8, 1.08, 0.9],
      [cx - 0.12, counterY + 0.135, cz - 0.54, 1.12, 0.94],
      [cx + 0.02, counterY + 0.34, cz - 0.72, 1.05, 0.88],
    ];
    for (const [mx, my, mz, sx, sy] of melonSpecs) {
      const m = new THREE.Mesh(melonGeo, wmMat);
      m.position.set(mx, my, mz);
      m.scale.set(sx, sy, 1.0);
      m.rotation.set(0.18, mx * 3.1, 0.22);
      stallGroup.add(m);
    }

    // 3 juicy red triangular/semicircular cut watermelon wedges propped facing +X road!
    this.addWatermelonWedge(stallGroup, cx + 0.24, counterY + 0.172, cz - 0.52, -0.18, 1.38, -0.1, 0.95, wmRedMat, wmMat, wmWhiteMat, wmSeedMat, track);
    this.addWatermelonWedge(stallGroup, cx + 0.22, counterY + 0.165, cz - 0.95, 0.12, 1.65, 0.08, 0.9, wmRedMat, wmMat, wmWhiteMat, wmSeedMat, track);
    this.addWatermelonWedge(stallGroup, cx + 0.16, counterY + 0.092, cz - 0.64, -1.25, 1.48, 0.0, 0.88, wmRedMat, wmMat, wmWhiteMat, wmSeedMat, track);

    // ---- Section B (center): Golden-orange papayas & lush green guavas ----
    const papayaGeo = track(new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.001, -0.12),
        new THREE.Vector2(0.048, -0.095),
        new THREE.Vector2(0.078, -0.02),
        new THREE.Vector2(0.068, 0.055),
        new THREE.Vector2(0.036, 0.11),
        new THREE.Vector2(0.001, 0.125),
      ],
      9,
    ));
    const papayaPlacements: readonly [number, number, number, number, number][] = [
      [cx - 0.14, counterY + 0.085, cz - 0.16, 1.42, 0.35],
      [cx + 0.06, counterY + 0.085, cz - 0.18, 1.52, -0.45],
      [cx - 0.04, counterY + 0.185, cz - 0.14, 1.48, 0.95],
      [cx + 0.22, counterY + 0.085, cz - 0.1, 1.46, 0.15],
    ];
    for (const [px, py, pz, rx, ry] of papayaPlacements) {
      const p = new THREE.Mesh(papayaGeo, shared.papaya);
      p.position.set(px, py, pz);
      p.rotation.set(rx, ry, 0.2);
      stallGroup.add(p);
    }

    const guavaGeo = track(new THREE.DodecahedronGeometry(0.05, 1));
    this.createFruitMoundInstanced(
      stallGroup,
      guavaGeo,
      shared.guavaGreen,
      cx + 0.02,
      counterY + 0.015,
      cz + 0.16,
      0.6,
      0.34,
      0.048,
      3,
      802,
      0.92,
    );

    // ---- Section C (+Z end): Bright mound of oranges ----
    const orangeGeo = track(new THREE.IcosahedronGeometry(0.054, 1));
    this.createFruitMoundInstanced(
      stallGroup,
      orangeGeo,
      shared.orangeFruit,
      cx,
      counterY + 0.015,
      cz + 0.72,
      0.64,
      0.56,
      0.052,
      4,
      803,
      0.96,
    );

    // Crooked dark bamboo poles solidly grounded at y = 0 inside mixed-fruit-stall collider
    const poleBackX = 14.58;
    const poleFrontX = 15.56;
    const poleZ0 = -7.12;
    const poleZ1 = -4.64;
    const yBack = 2.94;
    const yFront = 2.38;

    this.addCrookedBambooPole(stallGroup, poleBackX, poleZ0, poleBackX + 0.03, yBack, poleZ0 - 0.02, 0.044, 21, shared.bamboo, track);
    this.addCrookedBambooPole(stallGroup, poleBackX, poleZ1, poleBackX + 0.02, yBack, poleZ1 + 0.02, 0.044, 22, shared.bamboo, track);
    this.addCrookedBambooPole(stallGroup, poleFrontX, poleZ0, poleFrontX + 0.04, yFront, poleZ0 - 0.03, 0.04, 23, shared.bamboo, track);
    this.addCrookedBambooPole(stallGroup, poleFrontX, poleZ1, poleFrontX + 0.03, yFront, poleZ1 + 0.02, 0.04, 24, shared.bamboo, track);

    // Horizontal bamboo crossbars
    const beamLen = poleZ1 - poleZ0 + 0.36;
    const barZGeo = track(new THREE.CylinderGeometry(0.03, 0.034, beamLen, 6));
    barZGeo.rotateX(Math.PI / 2);
    const backBar = new THREE.Mesh(barZGeo, shared.bamboo);
    backBar.position.set(poleBackX + 0.02, yBack - 0.05, (poleZ0 + poleZ1) * 0.5);
    const frontBar = new THREE.Mesh(barZGeo, shared.bamboo);
    frontBar.position.set(poleFrontX + 0.04, yFront - 0.08, (poleZ0 + poleZ1) * 0.5);
    stallGroup.add(backBar, frontBar);

    const rafterLen = Math.hypot(poleFrontX - poleBackX, yBack - yFront) + 0.45;
    const rafterSlope = Math.atan2(yBack - yFront, poleFrontX - poleBackX);
    const rafterGeo = track(new THREE.CylinderGeometry(0.026, 0.028, rafterLen, 6));
    rafterGeo.rotateZ(Math.PI / 2 - rafterSlope);
    for (const rz of [poleZ0, poleZ1]) {
      const rafter = new THREE.Mesh(rafterGeo, shared.bamboo);
      rafter.position.set((poleBackX + poleFrontX) * 0.5, (yBack + yFront) * 0.5 - 0.03, rz);
      stallGroup.add(rafter);
    }

    // Terracotta-orange & cream striped canvas tarp sloping outward toward +X
    const mixedTarpMat = this.materials.createGouache('mixed-striped-tarp', {
      map: this.materials.textures.getStripedTarp('mixed', '#de6a32', '#f0dfc2'),
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.01,
      roughness: 0.88,
      side: THREE.DoubleSide,
      shadowTint: '#7a3519',
      shadowStrength: 0.56,
    });
    this.addSaggingStripedTarp(
      stallGroup,
      -7.28,
      -4.38,
      14.08,
      16.16,
      2.98,
      2.28,
      1,
      mixedTarpMat,
      shared.rope,
      track,
    );

    // 4 lush curved hanging yellow & green banana bunches (`kela`) gently swinging from front crossbar!
    const bananaGeo = this.createBananaFingerGeometry(track);
    const bunchPositions: readonly [number, boolean][] = [
      [-6.8, false], // bright yellow
      [-6.26, true], // ripening green-yellow
      [-5.66, false], // bright yellow
      [-5.12, true], // green-yellow
    ];
    bunchPositions.forEach(([bz, isGreen], idx) => {
      this.addHangingBananaBunch(
        stallGroup,
        poleFrontX + 0.05,
        yFront - 0.09,
        bz,
        bananaGeo,
        isGreen ? shared.bananaGreen : shared.bananaYellow,
        shared,
        track,
        idx * 1.15,
      );
    });

    // Hanging brass balance weighing scale under front-right awning pole
    this.addBrassBalanceScale(stallGroup, poleFrontX + 0.05, yFront - 0.09, -4.74, 1, shared, track, 2.2);

    root.add(stallGroup);
  }

  /** Sculpt a curved angular banana finger using TubeGeometry tapered at stem & tip. */
  private createBananaFingerGeometry(
    track: <T extends { dispose(): void }>(obj: T) => T,
  ): THREE.BufferGeometry {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.055, -0.085, 0),
      new THREE.Vector3(0.025, -0.185, 0),
    );
    const geo = new THREE.TubeGeometry(curve, 6, 0.022, 5, false);
    // Taper ends cleanly into iconic banana silhouette
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const t = THREE.MathUtils.clamp(-v.y / 0.185, 0, 1);
      const c = curve.getPoint(t);
      const taper = t < 0.14 ? 0.52 + (t / 0.14) * 0.48 : t > 0.84 ? 1 - ((t - 0.84) / 0.16) * 0.65 : 1.0;
      v.x = c.x + (v.x - c.x) * taper;
      v.z = c.z + (v.z - c.z) * taper;
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    return track(geo);
  }

  /** Build one hanging curved banana bunch (`kela`) using a single InstancedMesh for tiny draw-call cost! */
  private addHangingBananaBunch(
    parent: THREE.Group,
    x: number,
    yAttach: number,
    z: number,
    fingerGeo: THREE.BufferGeometry,
    bananaMat: THREE.Material,
    shared: ReturnType<SideMarketStallsBuilder['createSharedAssets']>,
    track: <T extends { dispose(): void }>(obj: T) => T,
    phase: number,
  ): void {
    const pivot = new THREE.Group();
    pivot.userData.dynamic = true;
    pivot.position.set(x, yAttach, z);
    parent.add(pivot);

    // Rope tie + central stalk
    const cord = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 5)),
      shared.rope,
    );
    cord.position.set(0, -0.07, 0);
    pivot.add(cord);

    const stalk = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.022, 0.014, 0.42, 6)),
      shared.stemDark,
    );
    stalk.position.set(0, -0.34, 0);
    pivot.add(stalk);

    // Maroon-brown banana blossom bud at base
    const bud = new THREE.Mesh(
      track(new THREE.ConeGeometry(0.036, 0.11, 6)),
      this.materials.createGouache('banana-bud-maroon', {
        color: '#6b222a',
        roughness: 0.88,
        shadowTint: '#2b0d14',
        shadowStrength: 0.6,
      }),
    );
    bud.rotation.x = Math.PI;
    bud.position.set(0, -0.6, 0);
    pivot.add(bud);

    // 2 concentric hands of 7 curved fingers = 14 fingers in ONE InstancedMesh!
    const dummy = new THREE.Object3D();
    const hands: readonly [number, number, number][] = [
      [-0.17, 7, 0.028],
      [-0.32, 7, 0.024],
    ];
    const total = 14;
    const inst = new THREE.InstancedMesh(fingerGeo, bananaMat, total);
    let idx = 0;
    for (const [hy, count, rad] of hands) {
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + (hy < -0.25 ? 0.4 : 0);
        dummy.position.set(Math.cos(ang) * rad, hy, Math.sin(ang) * rad);
        dummy.rotation.set(0.08, -ang, 0.25);
        const s = 0.92 + (i % 3) * 0.08;
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        inst.setMatrixAt(idx++, dummy.matrix);
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    pivot.add(inst);

    this.swayingPivots.push({
      pivot,
      baseRotX: 0,
      baseRotZ: 0,
      phase,
      speed: 1.32,
      ampX: 0.055,
      ampZ: 0.045,
    });
  }

  // ------------------------------------------------------------------
  // 5. RIGHT SIDE — STACKED WOODEN CRATES & TERRACOTTA POTS
  // ------------------------------------------------------------------
  private buildRightCratesCluster(
    root: THREE.Group,
    shared: ReturnType<SideMarketStallsBuilder['createSharedAssets']>,
    track: <T extends { dispose(): void }>(obj: T) => T,
  ): void {
    const cluster = new THREE.Group();
    cluster.name = 'right-side-crates-cluster';

    // Strictly inside right-side-crates collider (x: 13.9..15.05, z: -11.4..-8.6)
    this.addWoodenCrate(cluster, 14.34, 0, -9.28, 0.72, 0.44, 0.76, 0.08, shared, track);
    this.addWoodenCrate(cluster, 14.32, 0.44, -9.32, 0.62, 0.36, 0.64, -0.14, shared, track);
    this.addWoodenCrate(cluster, 14.38, 0, -10.18, 0.76, 0.46, 0.72, -0.04, shared, track);
    // Low stacked small crate atop rear crate
    this.addWoodenCrate(cluster, 14.34, 0.46, -10.14, 0.56, 0.3, 0.54, 0.16, shared, track);

    // Extra oranges & apples resting inside top crates
    const fruitGeo = track(new THREE.IcosahedronGeometry(0.05, 1));
    this.createFruitMoundInstanced(cluster, fruitGeo, shared.orangeFruit, 14.32, 0.7, -9.32, 0.42, 0.42, 0.05, 2, 851);
    this.createFruitMoundInstanced(cluster, fruitGeo, shared.appleRed, 14.34, 0.67, -10.14, 0.36, 0.36, 0.048, 2, 852);

    // Draped gunny cloth resting on front crate rim
    const cloth = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.32, 0.24, 0.03)),
      shared.clothTan,
    );
    cloth.position.set(14.66, 0.38, -9.05);
    cloth.rotation.set(0.08, -0.35, 0.16);
    cluster.add(cloth);

    // 2 bulbous terracotta pots + 1 plump spice sack flanking at z = -10.95..-11.2
    this.addTerracottaPot(cluster, 14.28, 0, -10.92, 0.96, shared, track, true);
    this.addTerracottaPot(cluster, 14.74, 0, -10.76, 0.74, shared, track, false);
    this.addBurlapSack(cluster, 14.7, 0, -9.75, 0.78, 0.68, 0.76, 0.28, '#e39a2b', shared, track);

    root.add(cluster);
  }

  // ------------------------------------------------------------------
  // 6. RIGHT BUILDING FLANK SIGNBOARD (x = 13.82 on Building R2)
  // ------------------------------------------------------------------
  private buildRightWallDetails(
    root: THREE.Group,
    shared: ReturnType<SideMarketStallsBuilder['createSharedAssets']>,
    track: <T extends { dispose(): void }>(obj: T) => T,
  ): void {
    const group = new THREE.Group();
    group.name = 'right-wall-market-details';

    const fruitSignTex = this.createSignboardTexture(
      '#2d4a3a',
      '#e9ab25',
      'FRESH FRUITS',
      'KELA • TARBOOJ • PAPITA',
      '#f2cb2e',
      'banana',
      track,
    );
    const signMat = this.materials.createGouache('mixed-signboard-mat', {
      map: fruitSignTex,
      roughness: 0.85,
      shadowTint: '#14261c',
      shadowStrength: 0.48,
    });

    const signBack = new THREE.Mesh(track(new THREE.BoxGeometry(0.07, 0.78, 2.24)), shared.woodDark);
    signBack.position.set(13.84, 3.68, -6.1);
    const signFace = new THREE.Mesh(track(new THREE.PlaneGeometry(2.16, 0.7)), signMat);
    signFace.position.set(13.88, 3.68, -6.1);
    signFace.rotation.y = Math.PI / 2;
    group.add(signBack, signFace);

    root.add(group);
  }

  // ------------------------------------------------------------------
  // 7. SIDE-STALL NPCS (reusing buildStylizedCharacter cleanly!)
  // ------------------------------------------------------------------
  private spawnSideStallNpcs(
    root: THREE.Group,
    track: <T extends { dispose(): void }>(obj: T) => T,
  ): void {
    const npcGroup = new THREE.Group();
    npcGroup.name = 'side-market-npcs';

    const definitions: readonly {
      readonly spec: CharacterSpec;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly rotY: number;
      readonly phase: number;
      readonly breathRate: number;
      readonly glanceWeight: number;
      readonly canWaveOnReact: boolean;
    }[] = [
      // 1. Left Apple Seller (sage-green kurta & dark charcoal trousers, flanking stall at -Z)
      {
        spec: {
          id: 'apple-seller',
          pose: 'standing',
          height: 1.72,
          buildScale: 0.98,
          skinColor: PALETTE.skinWarm,
          shirtColor: PALETTE.sageKurta,
          shirtShadowTint: '#25382a',
          shirtStyle: 'kurta',
          lowerGarment: 'trousers',
          lowerColor: PALETTE.pantsCharcoal,
          hairStyle: 'short-styled',
          hairColor: PALETTE.hairBlack,
          mustacheColor: PALETTE.hairBlack,
          torsoLean: 0.05,
        },
        x: -12.82,
        y: 0,
        z: -7.95,
        rotY: -Math.PI / 2 + 0.32,
        phase: 0.8,
        breathRate: 1.5,
        glanceWeight: 0.78,
        canWaveOnReact: true,
      },

      // 2. Right Mixed Fruit Vendor (cobalt-blue shirt & cream dhoti behind stall)
      {
        spec: {
          id: 'mixed-fruit-vendor',
          pose: 'leaning-stall',
          height: 1.73,
          buildScale: 1.02,
          skinColor: PALETTE.skinDark,
          shirtColor: PALETTE.cobaltShirt,
          shirtShadowTint: '#172c47',
          shirtStyle: 'rolled-shirt',
          lowerGarment: 'dhoti',
          lowerColor: PALETTE.shirtCream,
          hairStyle: 'short-styled',
          hairColor: PALETTE.hairBlack,
          mustacheColor: PALETTE.hairBlack,
          torsoLean: 0.1,
        },
        x: 14.3,
        y: 0,
        z: -5.6,
        rotY: Math.PI / 2,
        phase: 2.1,
        breathRate: 1.65,
        glanceWeight: 0.8,
        canWaveOnReact: true,
      },

      // 3. Seated Customer on wooden stool next to mixed fruit stall (warm mustard kurta)
      {
        spec: {
          id: 'right-stall-customer',
          pose: 'seated',
          height: 1.69,
          buildScale: 0.96,
          skinColor: PALETTE.skinLight,
          shirtColor: '#d99a26',
          shirtShadowTint: '#633c12',
          shirtStyle: 'kurta',
          lowerGarment: 'trousers',
          lowerColor: PALETTE.slatePants,
          hairStyle: 'dark-cap',
          capColor: '#364452',
          seatStyle: 'wooden-stool',
          seatY: 0.43,
          legSpread: 0.16,
          torsoLean: 0.08,
        },
        x: 14.45,
        y: 0,
        z: -4.25,
        rotY: Math.PI / 2 - 0.35,
        phase: 3.4,
        breathRate: 1.4,
        glanceWeight: 0.65,
        canWaveOnReact: true,
      },
    ];

    for (const def of definitions) {
      const rig = buildStylizedCharacter(def.spec, this.materials);
      rig.root.userData.dynamic = true;
      rig.root.position.set(def.x, def.y, def.z);
      rig.root.rotation.y = def.rotY;
      npcGroup.add(rig.root);

      for (const geo of rig.disposables) {
        track(geo);
      }

      this.npcs.set(def.spec.id, {
        rig,
        phase: def.phase,
        breathRate: def.breathRate,
        basePos: new THREE.Vector3(def.x, def.y, def.z),
        baseRotY: def.rotY,
        glanceWeight: def.glanceWeight,
        canWaveOnReact: def.canWaveOnReact,
        smoothYaw: 0,
        smoothPitch: 0,
      });
    }

    root.add(npcGroup);
  }

  private updateSway(elapsed: number): void {
    for (const s of this.swayingPivots) {
      s.pivot.rotation.x = s.baseRotX + Math.sin(elapsed * s.speed + s.phase) * s.ampX;
      s.pivot.rotation.z = s.baseRotZ + Math.cos(elapsed * (s.speed * 0.85) + s.phase * 1.3) * s.ampZ;
    }
  }

  private updateNpcs(elapsed: number, dt: number): void {
    const smoothFactor = 1 - Math.exp(-dt * 4.5);

    for (const entry of this.npcs.values()) {
      const { rig, phase, breathRate, baseRotY } = entry;
      const { basePose } = rig;

      let reactEnv = 0;
      if (rig.reactTimer > 0) {
        rig.reactTimer = Math.max(0, rig.reactTimer - dt);
        const progress = 1 - rig.reactTimer / rig.reactDuration;
        reactEnv = Math.sin(Math.min(1, progress) * Math.PI);
      }

      const breath = Math.sin(elapsed * breathRate + phase);
      rig.torso.position.y = basePose.torsoPosY + breath * 0.008;
      rig.torso.rotation.x = basePose.torsoRotX + breath * 0.014;
      rig.torso.rotation.y = basePose.torsoRotY + Math.sin(elapsed * 0.55 + phase) * 0.02;

      let desiredYaw = Math.sin(elapsed * 0.44 + phase * 1.5) * 0.06;
      let desiredPitch = Math.sin(elapsed * 0.62 + phase) * 0.02;

      if (this.hasLookTarget) {
        this.tmpNpcWorld.copy(entry.basePos);
        this.tmpToTarget.subVectors(this.lookTarget, this.tmpNpcWorld);
        const dist = this.tmpToTarget.length();
        const maxRange = reactEnv > 0.01 ? 8.0 : 4.8;
        if (dist > 0.35 && dist < maxRange) {
          const proximity = THREE.MathUtils.clamp(1 - (dist - 1.2) / (maxRange - 1.2), 0, 1);
          const worldAngle = Math.atan2(this.tmpToTarget.x, this.tmpToTarget.z);
          let relYaw = worldAngle - baseRotY;
          relYaw = Math.atan2(Math.sin(relYaw), Math.cos(relYaw));
          if (Math.abs(relYaw) < 1.5) {
            const clampedYaw = THREE.MathUtils.clamp(relYaw, -0.44, 0.44);
            const lookStrength = Math.max(proximity * entry.glanceWeight, reactEnv * 0.92);
            desiredYaw = THREE.MathUtils.lerp(desiredYaw, clampedYaw, lookStrength);
            const dy = this.lookTarget.y - (entry.basePos.y + 1.38);
            const rawPitch = -Math.atan2(dy, Math.max(0.8, dist)) * 0.45;
            desiredPitch = THREE.MathUtils.lerp(
              desiredPitch,
              THREE.MathUtils.clamp(rawPitch, -0.14, 0.16),
              lookStrength * 0.7,
            );
          }
        }
      }

      if (reactEnv > 0.001) {
        desiredPitch += Math.sin(elapsed * 7.5 + phase) * 0.11 * reactEnv;
      }

      entry.smoothYaw = THREE.MathUtils.lerp(entry.smoothYaw, desiredYaw, smoothFactor);
      entry.smoothPitch = THREE.MathUtils.lerp(entry.smoothPitch, desiredPitch, smoothFactor);
      rig.head.rotation.y = basePose.headRotY + entry.smoothYaw;
      rig.head.rotation.x = basePose.headRotX + entry.smoothPitch;

      if (entry.canWaveOnReact && reactEnv > 0.001) {
        const wave = Math.sin(elapsed * 9.0 + phase) * 0.18 * reactEnv;
        rig.rightArm.rotation.set(
          basePose.rightArmRot.x - reactEnv * 0.92,
          basePose.rightArmRot.y + reactEnv * 0.18,
          basePose.rightArmRot.z - reactEnv * 0.28 + wave * 0.5,
        );
        rig.rightForearm.rotation.set(
          basePose.rightForearmRot.x - reactEnv * 0.46,
          basePose.rightForearmRot.y,
          basePose.rightForearmRot.z + wave,
        );
      } else {
        const idle = breath * 0.014;
        rig.leftArm.rotation.set(
          basePose.leftArmRot.x + idle,
          basePose.leftArmRot.y,
          basePose.leftArmRot.z,
        );
        rig.rightArm.rotation.set(
          basePose.rightArmRot.x - idle * 0.8,
          basePose.rightArmRot.y,
          basePose.rightArmRot.z,
        );
        rig.leftForearm.rotation.copy(basePose.leftForearmRot);
        rig.rightForearm.rotation.copy(basePose.rightForearmRot);
      }
    }
  }
}
