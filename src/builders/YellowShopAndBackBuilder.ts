import * as THREE from 'three';
import { applyShadows, type PainterlyMaterials } from '../art/PainterlyMaterials';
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

/** Deterministic PRNG for bricks, shelf items, snacks, and gunny sacks. */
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

interface NpcRuntime {
  readonly rig: BuiltCharacter;
  readonly spec: CharacterSpec;
  readonly phase: number;
  readonly breathRate: number;
  readonly basePos: THREE.Vector3;
  readonly baseRotY: number;
  readonly glanceWeight: number;
  readonly canWaveOnReact: boolean;
  smoothYaw: number;
  smoothPitch: number;
}

interface SteamPuff {
  readonly sprite: THREE.Sprite;
  readonly material: THREE.SpriteMaterial;
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;
  readonly phase: number;
  readonly speed: number;
  readonly driftX: number;
  readonly driftZ: number;
  readonly baseScale: number;
}

/**
 * Create a box whose outward -Z front face maps cleanly to Peeli Dukaan's facade texture.
 * When viewed straight-on from a -Z camera looking toward +Z, left-to-right runs +X -> -X,
 * so u = 1 - (worldX - minX) / width.
 */
function createYellowFacadeSection(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  frontMat: THREE.Material,
  sideMat: THREE.Material,
  disposables: { dispose(): void }[],
): THREE.Mesh {
  const { minX, maxX, height } = WORLD_LAYOUT.yellowShop;
  const shopWidth = maxX - minX;
  const w = x1 - x0;
  const h = y1 - y0;
  const d = z1 - z0;
  const cx = (x0 + x1) * 0.5;
  const cy = (y0 + y1) * 0.5;
  const cz = (z0 + z1) * 0.5;

  const geo = new THREE.BoxGeometry(w, h, d);
  const posAttr = geo.getAttribute('position');
  const normAttr = geo.getAttribute('normal');
  const uvAttr = geo.getAttribute('uv');

  for (let i = 0; i < posAttr.count; i++) {
    if (normAttr.getZ(i) < -0.5) {
      const worldX = posAttr.getX(i) + cx;
      const worldY = posAttr.getY(i) + cy;
      const u = THREE.MathUtils.clamp(1 - (worldX - minX) / shopWidth, 0, 1);
      const v = THREE.MathUtils.clamp(worldY / height, 0, 1);
      uvAttr.setXY(i, u, v);
    }
  }
  uvAttr.needsUpdate = true;
  disposables.push(geo);

  // BoxGeometry material order: +X, -X, +Y, -Y, +Z, -Z
  const mesh = new THREE.Mesh(geo, [sideMat, sideMat, sideMat, sideMat, sideMat, frontMat]);
  mesh.position.set(cx, cy, cz);
  return mesh;
}

/** Paint a rich emerald-green saree texture with deep forest & gold zari border. */
function createEmeraldSareeTexture(disposables: { dispose(): void }[]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');

  ctx.fillStyle = PALETTE.emeraldSaree;
  ctx.fillRect(0, 0, 256, 256);

  const rand = mulberry32(4519);
  const dabs = ['#398464', '#225942', '#44916f', '#1c4d39'];
  ctx.globalAlpha = 0.28;
  for (let i = 0; i < 110; i++) {
    ctx.fillStyle = dabs[Math.floor(rand() * dabs.length)];
    const dw = 10 + rand() * 34;
    const dh = 6 + rand() * 18;
    ctx.fillRect(rand() * 256, rand() * 256, dw, dh);
  }
  ctx.globalAlpha = 1;

  // Deep pine border & muted gold zari motifs at bottom hem (v = 0)
  ctx.fillStyle = '#153b2c';
  ctx.fillRect(0, 212, 256, 44);
  ctx.fillStyle = '#d9ae52';
  ctx.fillRect(0, 206, 256, 5);
  ctx.fillRect(0, 246, 256, 4);
  for (let x = 8; x < 256; x += 24) {
    ctx.fillRect(x, 224, 10, 10);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  disposables.push(tex);
  return tex;
}

/**
 * Builds the entire back-side (-Z facing) colony street:
 * - "Peeli Dukaan" yellow sister shop with recessed doorway, shutter, interior, chhajja, teal tirpal & rooftop props
 * - Solid flanking godown (back-left) & cream-rose masonry house flank (back-right) + gunny sacks
 * - Steaming Chai & Samosa cart (chai thela) with spoked wheels, kettle, patila, samosas, kulhads & steam puffs
 * - 5 authentic rear-side NPCs with distinct outfits and smooth look-at / reaction animations
 * - 3 rear-side interactables ('chai-cart', 'yellow-shop', 'back-elder')
 */
export class YellowShopAndBackBuilder implements SceneModule {
  public readonly name = 'yellow-shop-and-back';
  private readonly materials: PainterlyMaterials;
  private readonly npcs = new Map<string, NpcRuntime>();
  private readonly steamPuffs: SteamPuff[] = [];
  private readonly lookTarget = new THREE.Vector3(
    WORLD_LAYOUT.kidSpawn.x,
    0.85,
    WORLD_LAYOUT.kidSpawn.z,
  );
  private hasLookTarget = false;

  private readonly tmpNpcWorld = new THREE.Vector3();
  private readonly tmpToTarget = new THREE.Vector3();

  constructor(materials: PainterlyMaterials) {
    this.materials = materials;
  }

  public triggerReaction(npcId: string): void {
    const entry = this.npcs.get(npcId);
    if (entry) {
      entry.rig.react(2.4);
    }
  }

  public setLookTarget(target: THREE.Vector3): void {
    this.lookTarget.copy(target);
    this.hasLookTarget = true;
  }

  public build(): SceneBuildResult {
    const group = new THREE.Group();
    group.name = 'YellowShopAndBackGroup';
    const disposables: { dispose(): void }[] = [];
    this.npcs.clear();
    this.steamPuffs.length = 0;

    // 1. Peeli Dukaan (Yellow Sister Shop House)
    this.buildYellowShopShell(group, disposables);
    this.buildYellowExposedBricks(group, disposables);
    this.buildYellowPlinthAndSteps(group, disposables);
    this.buildYellowDoorFrameAndShutter(group, disposables);
    this.buildYellowInterior(group, disposables);
    this.buildYellowCorrugatedOverhang(group, disposables);
    this.buildTealAwning(group, disposables);
    this.buildYellowRooftop(group, disposables);

    // 2. Solid Flanking Back-Side Colony Walls & Gunny Sacks
    this.buildBackLeftGodown(group, disposables);
    this.buildBackRightFlank(group, disposables);
    this.buildBackGunnySacks(group, disposables);

    // 3. Steaming Chai & Samosa Cart
    this.buildChaiCart(group, disposables);

    // 4. Five Authentic Rear-Side NPCs
    this.buildBackNpcs(group, disposables);

    // 5. Three Rear-Side Interactables
    const chaiInt = WORLD_LAYOUT.interactions.chaiCart;
    const yellowInt = WORLD_LAYOUT.interactions.yellowShop;
    const elderInt = WORLD_LAYOUT.interactions.backElder;

    const interactables: Interactable[] = [
      {
        id: 'chai-cart',
        label: 'Chai Thela',
        actionVerb: 'Order Masala Chai',
        position: new THREE.Vector3(chaiInt.x, chaiInt.y, chaiInt.z),
        radius: chaiInt.radius,
        icon: 'chai',
        onInteract(ctx) {
          ctx.giveItem('chai');
          ctx.playSound('chai');
          ctx.triggerKidAction('pickup');
          ctx.notifyNpcReact('chai-vendor');
          ctx.showToast('Chaiwala', 'Piping hot ginger-cardamom chai in a fresh kulhad!');
        },
      },
      {
        id: 'yellow-shop',
        label: 'Peeli Dukaan',
        actionVerb: 'Buy Spiced Biscuits',
        position: new THREE.Vector3(yellowInt.x, yellowInt.y, yellowInt.z),
        radius: yellowInt.radius,
        icon: 'sweet',
        onInteract(ctx) {
          ctx.giveItem('sweet');
          ctx.playSound('sweet');
          ctx.triggerKidAction('pickup');
          ctx.showToast('Peeli Dukaan', 'Freshly baked jeera biscuits and sweet drops, beta!');
        },
      },
      {
        id: 'back-elder',
        label: 'Uncle on Steps',
        actionVerb: 'Say Namaste',
        position: new THREE.Vector3(elderInt.x, elderInt.y, elderInt.z),
        radius: elderInt.radius,
        icon: 'namaste',
        onInteract(ctx) {
          ctx.playSound('namaste');
          ctx.triggerKidAction('wave');
          ctx.notifyNpcReact('back-elder');
          ctx.showToast('Babu ji', 'Namaste child! A hot kulhad of chai pairs nicely with those samosas.');
        },
      },
    ];

    const animated: AnimatedEntity[] = [
      {
        id: 'yellow-shop-back-animator',
        update: (elapsedTime: number, deltaTime: number) => {
          const dt = Math.min(deltaTime, 0.05);
          this.updateSteam(elapsedTime);
          this.updateNpcs(elapsedTime, dt);
        },
      },
    ];

    return { group, animated, interactables, disposables };
  }

  private buildYellowShopShell(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const { minX, maxX, backZ, frontZ, height, door } = WORLD_LAYOUT.yellowShop;
    const width = maxX - minX; // 9.2
    const depth = backZ - frontZ; // 4.4
    const centerX = (minX + maxX) * 0.5; // 1.4
    const centerZ = (backZ + frontZ) * 0.5; // -15.2
    const wallThick = 0.28;

    const frontMat = this.materials.createGouache('yellow-shop-facade-mat', {
      map: this.materials.textures.getYellowShopFacade(),
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.018,
      roughness: 0.94,
      shadowTint: PALETTE.yellowShopShadow,
      shadowStrength: 0.6,
      flatShading: false,
    });

    const sideMat = this.materials.createGouache('yellow-shop-plaster-mat', {
      map: this.materials.textures.getStucco(
        'yellow-side-plaster',
        PALETTE.yellowShopMid,
        ['#eab02a', '#d18d1a', '#b57214', '#dca03e'],
        1,
        1,
      ),
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.016,
      roughness: 0.95,
      shadowTint: PALETTE.yellowShopShadow,
      shadowStrength: 0.62,
    });

    const copingMat = this.materials.createGouache('yellow-shop-coping', {
      color: '#d9a468',
      roughness: 0.95,
      shadowTint: '#6c4218',
      shadowStrength: 0.55,
    });

    const roofDeckMat = this.materials.createGouache('yellow-shop-roof-deck', {
      color: '#a67650',
      roughness: 0.96,
      shadowTint: '#54351c',
      shadowStrength: 0.62,
    });

    const wallGroup = new THREE.Group();
    wallGroup.name = 'YellowShopMasonry';

    // Front wall (-Z side, z: -17.4..-17.12) split cleanly around recessed doorway
    const rightPier = createYellowFacadeSection(
      minX, door.minX, 0, height, frontZ, frontZ + wallThick, frontMat, sideMat, disposables,
    );
    const leftPier = createYellowFacadeSection(
      door.maxX, maxX, 0, height, frontZ, frontZ + wallThick, frontMat, sideMat, disposables,
    );
    const headerWall = createYellowFacadeSection(
      door.minX, door.maxX, door.topY, height, frontZ, frontZ + wallThick, frontMat, sideMat, disposables,
    );
    const thresholdWall = createYellowFacadeSection(
      door.minX, door.maxX, 0, door.bottomY, frontZ, frontZ + wallThick, frontMat, sideMat, disposables,
    );
    wallGroup.add(rightPier, leftPier, headerWall, thresholdWall);

    // Side and back masonry walls enclosing interior
    const sideDepth = depth - wallThick;
    const sideGeo = new THREE.BoxGeometry(wallThick, height, sideDepth);
    const backGeo = new THREE.BoxGeometry(width - wallThick * 2, height, wallThick);
    disposables.push(sideGeo, backGeo);

    const westWall = new THREE.Mesh(sideGeo, sideMat);
    westWall.position.set(minX + wallThick * 0.5, height * 0.5, frontZ + wallThick + sideDepth * 0.5);
    const eastWall = new THREE.Mesh(sideGeo, sideMat);
    eastWall.position.set(maxX - wallThick * 0.5, height * 0.5, frontZ + wallThick + sideDepth * 0.5);
    const southWall = new THREE.Mesh(backGeo, sideMat);
    southWall.position.set(centerX, height * 0.5, backZ - wallThick * 0.5);
    wallGroup.add(westWall, eastWall, southWall);

    // Recessed concrete roof deck sitting top at y = 4.50
    const roofSlabGeo = new THREE.BoxGeometry(width - wallThick * 1.6, 0.24, depth - wallThick * 1.6);
    disposables.push(roofSlabGeo);
    const roofSlab = new THREE.Mesh(roofSlabGeo, roofDeckMat);
    roofSlab.position.set(centerX, height - 0.27, centerZ); // top = 4.50
    wallGroup.add(roofSlab);

    // Parapet coping rim sitting flush so its top sits strictly at y = 4.65 (for grounded rooftop pots!)
    const copingFBGeo = new THREE.BoxGeometry(width + 0.16, 0.14, wallThick + 0.16);
    const copingSideGeo = new THREE.BoxGeometry(wallThick + 0.16, 0.14, depth + 0.16);
    disposables.push(copingFBGeo, copingSideGeo);

    const copingY = height - 0.07; // top = 4.65
    const copingFront = new THREE.Mesh(copingFBGeo, copingMat);
    copingFront.position.set(centerX, copingY, frontZ + wallThick * 0.5);
    const copingBack = new THREE.Mesh(copingFBGeo, copingMat);
    copingBack.position.set(centerX, copingY, backZ - wallThick * 0.5);
    const copingWest = new THREE.Mesh(copingSideGeo, copingMat);
    copingWest.position.set(minX + wallThick * 0.5, copingY, centerZ);
    const copingEast = new THREE.Mesh(copingSideGeo, copingMat);
    copingEast.position.set(maxX - wallThick * 0.5, copingY, centerZ);
    wallGroup.add(copingFront, copingBack, copingWest, copingEast);

    // Horizontal painted cornice stringcourse along front facade & sides
    const frontBandGeo = new THREE.BoxGeometry(width + 0.12, 0.09, 0.08);
    disposables.push(frontBandGeo);
    const frontBand = new THREE.Mesh(frontBandGeo, copingMat);
    frontBand.position.set(centerX, height - 0.42, frontZ - 0.03);
    wallGroup.add(frontBand);

    // Rainwater iron downspout tucked on the far -X front-side corner
    const pipeMat = this.materials.createGouache('yellow-pipe-mat', {
      color: '#323a42',
      roughness: 0.72,
      metalness: 0.25,
      shadowTint: '#161c22',
      shadowStrength: 0.65,
    });
    const pipeGeo = new THREE.CylinderGeometry(0.044, 0.044, height - 0.22, 8);
    const clampGeo = new THREE.TorusGeometry(0.055, 0.013, 6, 8);
    disposables.push(pipeGeo, clampGeo);
    const pipe = new THREE.Mesh(pipeGeo, pipeMat);
    pipe.position.set(minX - 0.04, height * 0.5 - 0.02, frontZ + 0.42);
    wallGroup.add(pipe);
    for (const cy of [1.1, 2.5, 3.85]) {
      const clamp = new THREE.Mesh(clampGeo, pipeMat);
      clamp.rotation.x = Math.PI / 2;
      clamp.position.set(minX - 0.04, cy, frontZ + 0.42);
      wallGroup.add(clamp);
    }

    applyShadows(wallGroup, true, true);
    group.add(wallGroup);
  }

  private buildYellowExposedBricks(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const { minX, maxX, frontZ, height, door } = WORLD_LAYOUT.yellowShop;
    const width = maxX - minX;
    const rand = mulberry32(2801);

    interface BrickSpec {
      x: number;
      y: number;
      w: number;
      h: number;
      d: number;
    }
    const specs: BrickSpec[] = [];

    const addPatch = (px: number, py: number, pw: number, ph: number, cols: number, rows: number) => {
      // On the -Z facade, canvas u=0 maps to maxX and u=1 maps to minX
      const wxRight = maxX - (px / 1024) * width;
      const wxLeft = maxX - ((px + pw) / 1024) * width;
      const wyTop = (1 - py / 512) * height;
      const wyBot = (1 - (py + ph) / 512) * height;
      const bw = (wxRight - wxLeft) / cols;
      const bh = (wyTop - wyBot) / rows;
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (bw * 0.42);
        for (let c = -1; c <= cols; c++) {
          const bx0 = Math.max(wxLeft, wxLeft + c * bw + offset + 0.01);
          const bx1 = Math.min(wxRight, wxLeft + (c + 1) * bw + offset - 0.01);
          if (bx1 - bx0 < 0.04) continue;
          const by = wyBot + (r + 0.5) * bh;
          // Skip bricks overlapping the open doorway recess
          const inDoorX = bx1 > door.minX - 0.04 && bx0 < door.maxX + 0.04;
          const inDoorY = by > door.bottomY - 0.04 && by < door.topY + 0.04;
          if (inDoorX && inDoorY) continue;
          if (rand() < 0.34) continue;
          specs.push({
            x: (bx0 + bx1) * 0.5,
            y: by,
            w: bx1 - bx0,
            h: bh * 0.72,
            d: 0.012 + rand() * 0.01,
          });
        }
      }
    };

    // Match painted patches in ProceduralTextures.getYellowShopFacade()
    addPatch(76, 178, 108, 118, 4, 5);
    addPatch(54, 310, 128, 76, 5, 3);
    addPatch(112, 392, 86, 48, 3, 2);
    addPatch(308, 42, 72, 24, 3, 1);
    addPatch(782, 24, 148, 66, 6, 3);
    addPatch(854, 210, 92, 58, 4, 3);
    addPatch(622, 326, 68, 22, 3, 1);

    if (specs.length === 0) return;

    const brickGeo = new THREE.BoxGeometry(1, 1, 1);
    disposables.push(brickGeo);

    const brickMat = this.materials.createGouache('yellow-exposed-brick-mat', {
      color: '#ffffff',
      roughness: 0.95,
      shadowTint: '#6f321e',
      shadowStrength: 0.58,
    });

    const inst = new THREE.InstancedMesh(brickGeo, brickMat, specs.length);
    inst.name = 'YellowExposedBricks3D';
    inst.castShadow = true;
    inst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    const palette = ['#c77a54', '#ab5b3c', '#d9986d', '#b86a46'];
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      dummy.position.set(s.x, s.y, frontZ - s.d * 0.5 + 0.002);
      dummy.rotation.set(0, 0, (rand() - 0.5) * 0.024);
      dummy.scale.set(s.w, s.h, s.d);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      col.set(palette[Math.floor(rand() * palette.length)]);
      inst.setColorAt(i, col);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
  }

  private buildYellowPlinthAndSteps(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const { minX, maxX, frontZ, plinthHeight, door } = WORLD_LAYOUT.yellowShop;
    const width = maxX - minX;
    const centerX = (minX + maxX) * 0.5;
    const doorW = door.maxX - door.minX;
    const doorCX = (door.minX + door.maxX) * 0.5;

    const plinthGroup = new THREE.Group();
    plinthGroup.name = 'YellowShopPlinthAndSteps';

    const plinthMat = this.materials.createGouache('yellow-plinth-mat', {
      color: '#a8947d',
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.014,
      roughness: 0.96,
      shadowTint: PALETTE.stepEdgeBlue,
      shadowStrength: 0.58,
    });
    const blueEdgeMat = this.materials.createGouache('yellow-step-edge-blue', {
      color: PALETTE.stepEdgeBlue,
      roughness: 0.94,
      shadowTint: PALETTE.streetDeepShadow,
      shadowStrength: 0.65,
    });
    const ochreEdgeMat = this.materials.createGouache('yellow-step-edge-ochre', {
      color: '#d9993a',
      roughness: 0.92,
      shadowTint: PALETTE.yellowShopShadow,
      shadowStrength: 0.58,
    });

    // Main concrete plinth curb running full shop width (z: -17.4..-18.14 leaves seated friend's crate clear on y=0)
    const curbDepth = 0.74;
    const curbGeo = new THREE.BoxGeometry(width + 0.06, plinthHeight, curbDepth);
    const curbTrimGeo = new THREE.BoxGeometry(width + 0.08, 0.048, 0.032);
    disposables.push(curbGeo, curbTrimGeo);

    const curb = new THREE.Mesh(curbGeo, plinthMat);
    curb.position.set(centerX, plinthHeight * 0.5, frontZ - curbDepth * 0.5);
    const curbTrim = new THREE.Mesh(curbTrimGeo, blueEdgeMat);
    curbTrim.position.set(centerX, 0.046, frontZ - curbDepth - 0.008);
    plinthGroup.add(curb, curbTrim);

    // Step 1 landing pad spanning doorway & seated elder's block (z: -18.14..-18.58, y: 0..0.14)
    const step1W = doorW + 0.78;
    const step1Depth = 0.44;
    const step1CX = doorCX + 0.06;
    const step1Geo = new THREE.BoxGeometry(step1W, plinthHeight, step1Depth);
    const step1RiserGeo = new THREE.BoxGeometry(step1W + 0.02, plinthHeight * 0.58, 0.034);
    disposables.push(step1Geo, step1RiserGeo);

    const step1 = new THREE.Mesh(step1Geo, plinthMat);
    step1.position.set(step1CX, plinthHeight * 0.5, frontZ - curbDepth - step1Depth * 0.5);
    const step1Riser = new THREE.Mesh(step1RiserGeo, blueEdgeMat);
    step1Riser.position.set(step1CX, plinthHeight * 0.3, frontZ - curbDepth - step1Depth - 0.01);
    plinthGroup.add(step1, step1Riser);

    // Step 2 stone threshold rising from y=0.14 up to doorway floor y=0.30
    const step2H = door.bottomY - plinthHeight; // 0.16
    const step2Geo = new THREE.BoxGeometry(doorW + 0.18, step2H, 0.42);
    const step2OchreGeo = new THREE.BoxGeometry(doorW + 0.2, 0.038, 0.052);
    const step2BlueGeo = new THREE.BoxGeometry(doorW + 0.2, 0.055, 0.032);
    disposables.push(step2Geo, step2OchreGeo, step2BlueGeo);

    const step2 = new THREE.Mesh(step2Geo, plinthMat);
    step2.position.set(doorCX, plinthHeight + step2H * 0.5, frontZ - 0.2);
    const step2OchreLip = new THREE.Mesh(step2OchreGeo, ochreEdgeMat);
    step2OchreLip.position.set(doorCX, door.bottomY - 0.016, frontZ - 0.395);
    const step2BlueTrim = new THREE.Mesh(step2BlueGeo, blueEdgeMat);
    step2BlueTrim.position.set(doorCX, plinthHeight + 0.04, frontZ - 0.405);
    plinthGroup.add(step2, step2OchreLip, step2BlueTrim);

    applyShadows(plinthGroup, true, true);
    group.add(plinthGroup);
  }

  private buildYellowDoorFrameAndShutter(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const { frontZ, door } = WORLD_LAYOUT.yellowShop;
    const doorW = door.maxX - door.minX;
    const doorH = door.topY - door.bottomY;
    const doorCX = (door.minX + door.maxX) * 0.5;

    const frameGroup = new THREE.Group();
    frameGroup.name = 'YellowDoorFrameAndShutter';

    const lintelMat = this.materials.createGouache('yellow-lintel-steel', {
      color: '#203b48',
      roughness: 0.76,
      metalness: 0.2,
      shadowTint: PALETTE.shopInteriorDeep,
      shadowStrength: 0.7,
    });
    const jambMat = this.materials.createGouache('yellow-jamb-steel', {
      color: '#18303b',
      roughness: 0.72,
      metalness: 0.25,
      shadowTint: PALETTE.shopInteriorDeep,
      shadowStrength: 0.74,
    });
    const shutterMat = this.materials.createGouache('yellow-shutter-slat', {
      color: '#295163',
      roughness: 0.66,
      metalness: 0.3,
      shadowTint: PALETTE.shopInteriorDeep,
      shadowStrength: 0.72,
    });

    const lintelGeo = new THREE.BoxGeometry(doorW + 0.36, 0.19, 0.34);
    disposables.push(lintelGeo);
    const lintel = new THREE.Mesh(lintelGeo, lintelMat);
    lintel.position.set(doorCX, door.topY + 0.095, frontZ + 0.09);
    frameGroup.add(lintel);

    const jambGeo = new THREE.BoxGeometry(0.11, doorH, 0.25);
    disposables.push(jambGeo);
    const jambLeft = new THREE.Mesh(jambGeo, jambMat);
    jambLeft.position.set(door.minX + 0.055, door.bottomY + doorH * 0.5, frontZ + 0.065);
    const jambRight = new THREE.Mesh(jambGeo, jambMat);
    jambRight.position.set(door.maxX - 0.055, door.bottomY + doorH * 0.5, frontZ + 0.065);
    frameGroup.add(jambLeft, jambRight);

    // Half-raised corrugated roll-up shutter peeking downward at top of opening
    const shutterW = doorW - 0.22;
    const slatCount = 8;
    const shutterTop = door.topY - 0.01;
    const shutterBottom = door.topY - 0.54;
    const slatH = (shutterTop - shutterBottom) / slatCount;
    const slatGeo = new THREE.BoxGeometry(shutterW, slatH * 0.88, 0.045);
    disposables.push(slatGeo);

    for (let i = 0; i < slatCount; i++) {
      const slat = new THREE.Mesh(slatGeo, i % 2 === 0 ? shutterMat : jambMat);
      const zWobble = i % 2 === 0 ? frontZ + 0.11 : frontZ + 0.132;
      slat.position.set(doorCX, shutterTop - (i + 0.5) * slatH, zWobble);
      frameGroup.add(slat);
    }

    const barGeo = new THREE.BoxGeometry(shutterW + 0.02, 0.055, 0.065);
    const handleGeo = new THREE.BoxGeometry(0.14, 0.045, 0.04);
    disposables.push(barGeo, handleGeo);
    const pullBar = new THREE.Mesh(barGeo, lintelMat);
    pullBar.position.set(doorCX, shutterBottom - 0.01, frontZ + 0.105);
    frameGroup.add(pullBar);
    for (const hx of [doorCX - 0.9, doorCX + 0.9]) {
      const handle = new THREE.Mesh(handleGeo, jambMat);
      handle.position.set(hx, shutterBottom - 0.025, frontZ + 0.06);
      frameGroup.add(handle);
    }

    const drumGeo = new THREE.CylinderGeometry(0.15, 0.15, shutterW, 12);
    drumGeo.rotateZ(Math.PI / 2);
    disposables.push(drumGeo);
    const drum = new THREE.Mesh(drumGeo, jambMat);
    drum.position.set(doorCX, door.topY + 0.02, frontZ + 0.34);
    frameGroup.add(drum);

    applyShadows(frameGroup, true, true);
    group.add(frameGroup);
  }

  private buildYellowInterior(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const { frontZ, door } = WORLD_LAYOUT.yellowShop;
    const minX = -0.95;
    const maxX = 3.45;
    const innerW = maxX - minX; // 4.4
    const innerCX = (minX + maxX) * 0.5; // 1.25
    const backInnerZ = frontZ + door.recessDepth; // -14.2
    const frontInnerZ = frontZ + 0.27; // -17.13
    const innerD = backInnerZ - frontInnerZ; // 2.93
    const innerCZ = (backInnerZ + frontInnerZ) * 0.5;
    const floorY = door.bottomY; // 0.30
    const ceilY = 3.25;
    const innerH = ceilY - floorY;

    const interior = new THREE.Group();
    interior.name = 'YellowShopInterior';

    const deepWallMat = this.materials.createGouache('yshop-interior-deep', {
      color: PALETTE.shopInteriorDeep,
      roughness: 0.98,
      shadowTint: '#050c0f',
      shadowStrength: 0.8,
      side: THREE.DoubleSide,
    });
    const midWallMat = this.materials.createGouache('yshop-interior-mid', {
      color: '#112228',
      roughness: 0.96,
      shadowTint: PALETTE.shopInteriorDeep,
      shadowStrength: 0.75,
    });
    const shelfWoodMat = this.materials.createGouache('yshop-shelf-wood', {
      color: '#2e2219',
      roughness: 0.92,
      shadowTint: PALETTE.shopInteriorDeep,
      shadowStrength: 0.75,
    });
    const counterTopMat = this.materials.createGouache('yshop-counter-top', {
      color: '#5f3f26',
      roughness: 0.86,
      shadowTint: '#1b2024',
      shadowStrength: 0.65,
    });

    const backPlaneGeo = new THREE.PlaneGeometry(innerW, innerH);
    const sidePlaneGeo = new THREE.PlaneGeometry(innerD, innerH);
    const floorCeilGeo = new THREE.PlaneGeometry(innerW, innerD);
    disposables.push(backPlaneGeo, sidePlaneGeo, floorCeilGeo);

    const backInnerWall = new THREE.Mesh(backPlaneGeo, deepWallMat);
    backInnerWall.rotation.y = Math.PI;
    backInnerWall.position.set(innerCX, floorY + innerH * 0.5, backInnerZ);

    const westInner = new THREE.Mesh(sidePlaneGeo, midWallMat);
    westInner.rotation.y = Math.PI / 2;
    westInner.position.set(minX, floorY + innerH * 0.5, innerCZ);

    const eastInner = new THREE.Mesh(sidePlaneGeo, midWallMat);
    eastInner.rotation.y = -Math.PI / 2;
    eastInner.position.set(maxX, floorY + innerH * 0.5, innerCZ);

    const floorMesh = new THREE.Mesh(floorCeilGeo, midWallMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(innerCX, floorY, innerCZ);
    floorMesh.receiveShadow = true;

    const ceilMesh = new THREE.Mesh(floorCeilGeo, deepWallMat);
    ceilMesh.rotation.x = Math.PI / 2;
    ceilMesh.position.set(innerCX, ceilY, innerCZ);

    interior.add(backInnerWall, westInner, eastInner, floorMesh, ceilMesh);

    // Dark wooden shop counter matching yellow-shop-interior collider (z: -15.8..-13.0)
    const counterGeo = new THREE.BoxGeometry(3.04, 0.86, 0.54);
    const counterTopGeo = new THREE.BoxGeometry(3.1, 0.05, 0.6);
    disposables.push(counterGeo, counterTopGeo);
    const counter = new THREE.Mesh(counterGeo, shelfWoodMat);
    counter.position.set(innerCX, floorY + 0.43, frontZ + 1.72); // -15.68
    const counterTop = new THREE.Mesh(counterTopGeo, counterTopMat);
    counterTop.position.set(innerCX, floorY + 0.885, frontZ + 1.72);
    interior.add(counter, counterTop);

    // Glass biscuit display case on top of counter
    const glassMat = this.materials.createGouache('yshop-case-glass', {
      color: '#a8c2cc',
      roughness: 0.22,
      metalness: 0.1,
      transparent: true,
      opacity: 0.42,
      shadowTint: PALETTE.shopInteriorMid,
      shadowStrength: 0.4,
    });
    const biscuitsMat = this.materials.createGouache('yshop-case-biscuits', {
      color: '#d99e46',
      roughness: 0.82,
      shadowTint: '#7a491a',
      shadowStrength: 0.45,
    });
    const caseBaseGeo = new THREE.BoxGeometry(0.62, 0.09, 0.28);
    const caseGlassGeo = new THREE.BoxGeometry(0.68, 0.24, 0.36);
    disposables.push(caseBaseGeo, caseGlassGeo);
    const caseBase = new THREE.Mesh(caseBaseGeo, biscuitsMat);
    caseBase.position.set(innerCX + 0.52, floorY + 0.96, frontZ + 1.68);
    const caseGlass = new THREE.Mesh(caseGlassGeo, glassMat);
    caseGlass.position.set(innerCX + 0.52, floorY + 1.03, frontZ + 1.68);
    interior.add(caseBase, caseGlass);

    // Wooden shelves on back and side walls
    const backShelfGeo = new THREE.BoxGeometry(innerW - 0.18, 0.06, 0.36);
    const sideShelfGeo = new THREE.BoxGeometry(0.36, 0.06, 1.9);
    disposables.push(backShelfGeo, sideShelfGeo);

    const shelfHeights = [0.92, 1.48, 2.02, 2.54];
    for (const sy of shelfHeights) {
      const bShelf = new THREE.Mesh(backShelfGeo, shelfWoodMat);
      bShelf.position.set(innerCX, sy, backInnerZ - 0.22);
      interior.add(bShelf);
      if (sy <= 2.15) {
        const wShelf = new THREE.Mesh(sideShelfGeo, shelfWoodMat);
        wShelf.position.set(minX + 0.2, sy, frontZ + 1.65);
        const eShelf = new THREE.Mesh(sideShelfGeo, shelfWoodMat);
        eShelf.position.set(maxX - 0.2, sy, frontZ + 1.65);
        interior.add(wShelf, eShelf);
      }
    }

    // Muted instanced kirana boxes & glass jars
    const rand = mulberry32(3197);
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const jarGeo = new THREE.CylinderGeometry(0.072, 0.076, 0.21, 8);
    disposables.push(boxGeo, jarGeo);

    const boxMat = this.materials.createGouache('yshop-goods-mat', {
      color: '#ffffff',
      roughness: 0.78,
      shadowTint: PALETTE.shopInteriorDeep,
      shadowStrength: 0.55,
    });
    const jarMat = this.materials.createGouache('yshop-jar-mat', {
      color: '#ffffff',
      roughness: 0.4,
      metalness: 0.08,
      shadowTint: PALETTE.shopInteriorDeep,
      shadowStrength: 0.45,
    });

    const boxMatrices: THREE.Matrix4[] = [];
    const boxColors: string[] = [];
    const jarMatrices: THREE.Matrix4[] = [];
    const jarColors: string[] = [];
    const goodsPalette = ['#7d4632', '#8f7136', '#28525c', '#6e5138', '#8c785c', '#455933', '#6b3b42'];
    const jarPalette = ['#8c6536', '#723a2f', '#9c8650', '#38542e', '#754e38'];
    const dummy = new THREE.Object3D();

    for (const sy of shelfHeights) {
      let cx = minX + 0.35;
      while (cx < maxX - 0.35) {
        if (rand() < 0.34) {
          const hs = 0.8 + rand() * 0.42;
          dummy.position.set(cx, sy + 0.03 + 0.105 * hs, backInnerZ - 0.24 + (rand() - 0.5) * 0.05);
          dummy.rotation.set(0, rand() * Math.PI, 0);
          dummy.scale.set(1, hs, 1);
          dummy.updateMatrix();
          jarMatrices.push(dummy.matrix.clone());
          jarColors.push(jarPalette[Math.floor(rand() * jarPalette.length)]);
          cx += 0.22 + rand() * 0.08;
        } else {
          const bw = 0.18 + rand() * 0.22;
          const bh = 0.19 + rand() * 0.22;
          const bd = 0.16 + rand() * 0.09;
          dummy.position.set(cx + bw * 0.5, sy + 0.03 + bh * 0.5, backInnerZ - 0.22 + (rand() - 0.5) * 0.04);
          dummy.rotation.set(0, (rand() - 0.5) * 0.16, 0);
          dummy.scale.set(bw, bh, bd);
          dummy.updateMatrix();
          boxMatrices.push(dummy.matrix.clone());
          boxColors.push(goodsPalette[Math.floor(rand() * goodsPalette.length)]);
          cx += bw + 0.06 + rand() * 0.08;
        }
      }
    }

    for (const sideX of [minX + 0.22, maxX - 0.22]) {
      for (const sy of [0.92, 1.48, 2.02]) {
        for (let cz = frontZ + 0.9; cz <= frontZ + 2.35; cz += 0.36) {
          const bw = 0.18;
          const bh = 0.2 + rand() * 0.17;
          const bd = 0.18 + rand() * 0.1;
          dummy.position.set(sideX, sy + 0.03 + bh * 0.5, cz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(bw, bh, bd);
          dummy.updateMatrix();
          boxMatrices.push(dummy.matrix.clone());
          boxColors.push(goodsPalette[Math.floor(rand() * goodsPalette.length)]);
        }
      }
    }

    const col = new THREE.Color();
    const boxInst = new THREE.InstancedMesh(boxGeo, boxMat, boxMatrices.length);
    for (let i = 0; i < boxMatrices.length; i++) {
      boxInst.setMatrixAt(i, boxMatrices[i]);
      col.set(boxColors[i]);
      boxInst.setColorAt(i, col);
    }
    boxInst.instanceMatrix.needsUpdate = true;
    if (boxInst.instanceColor) boxInst.instanceColor.needsUpdate = true;
    interior.add(boxInst);

    const jarInst = new THREE.InstancedMesh(jarGeo, jarMat, jarMatrices.length);
    for (let i = 0; i < jarMatrices.length; i++) {
      jarInst.setMatrixAt(i, jarMatrices[i]);
      col.set(jarColors[i]);
      jarInst.setColorAt(i, col);
    }
    jarInst.instanceMatrix.needsUpdate = true;
    if (jarInst.instanceColor) jarInst.instanceColor.needsUpdate = true;
    interior.add(jarInst);

    // Three countertop spice/biscuit jars
    const counterJarColors = ['#c98838', '#9e3b2d', '#3e6e46'];
    for (let i = 0; i < counterJarColors.length; i++) {
      const m = this.materials.createGouache(`yshop-top-jar-${i}`, {
        color: counterJarColors[i],
        roughness: 0.4,
        metalness: 0.08,
        shadowTint: PALETTE.shopInteriorDeep,
        shadowStrength: 0.45,
      });
      const jar = new THREE.Mesh(jarGeo, m);
      jar.position.set(innerCX - 0.65 + i * 0.24, floorY + 1.015, frontZ + 1.66);
      jar.scale.set(0.9, 0.92 + (i % 2) * 0.18, 0.9);
      interior.add(jar);
    }

    // Hanging kirana snack strips ("ladi") flanking just inside the doorway
    const sachetColors = ['#8f732e', '#883a2d', '#245864', '#8e5134', '#723e4f'];
    const sachetGeo = new THREE.BoxGeometry(0.14, 0.17, 0.032);
    const stringGeo = new THREE.CylinderGeometry(0.006, 0.006, 1.0, 5);
    disposables.push(sachetGeo, stringGeo);
    const stringMat = this.materials.createFlat('yshop-sachet-string', '#241b16');
    const sachetMats = sachetColors.map((hex, i) =>
      this.materials.createGouache(`yshop-sachet-${i}`, {
        color: hex,
        roughness: 0.65,
        shadowTint: PALETTE.shopInteriorDeep,
        shadowStrength: 0.55,
      }),
    );

    const ladiPositions: readonly [number, number, number][] = [
      [door.minX + 0.24, frontZ + 0.34, 1],
      [door.minX + 0.44, frontZ + 0.4, 3],
      [door.maxX - 0.26, frontZ + 0.34, 0],
      [door.maxX - 0.44, frontZ + 0.42, 4],
    ];
    for (const [lx, lz, cStart] of ladiPositions) {
      const cord = new THREE.Mesh(stringGeo, stringMat);
      cord.position.set(lx, 1.78, lz);
      interior.add(cord);
      for (let s = 0; s < 5; s++) {
        const packet = new THREE.Mesh(sachetGeo, sachetMats[(cStart + s) % sachetMats.length]);
        packet.position.set(lx, 2.16 - s * 0.2, lz);
        packet.rotation.y = (s % 2 === 0 ? 1 : -1) * 0.16;
        interior.add(packet);
      }
    }

    // Warm hanging incandescent bulb with gentle low-intensity PointLight
    const cordGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.88, 6);
    const shadeGeo = new THREE.ConeGeometry(0.15, 0.09, 10, 1, true);
    const bulbGeo = new THREE.SphereGeometry(0.055, 10, 8);
    disposables.push(cordGeo, shadeGeo, bulbGeo);

    const shadeMat = this.materials.createGouache('yshop-lamp-shade', {
      color: '#1f323b',
      roughness: 0.62,
      metalness: 0.3,
      side: THREE.DoubleSide,
      shadowTint: '#091014',
      shadowStrength: 0.7,
    });
    const bulbMat = this.materials.createFlat('yshop-bulb-glow', PALETTE.shopBulbGlow);

    const bulbX = innerCX;
    const bulbZ = frontZ + 1.24;
    const cord = new THREE.Mesh(cordGeo, stringMat);
    cord.position.set(bulbX, ceilY - 0.44, bulbZ);
    const shade = new THREE.Mesh(shadeGeo, shadeMat);
    shade.position.set(bulbX, ceilY - 0.85, bulbZ);
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(bulbX, ceilY - 0.91, bulbZ);
    interior.add(cord, shade, bulb);

    const bulbLight = new THREE.PointLight(PALETTE.shopBulbGlow, 1.1, 4.5, 2.0);
    bulbLight.position.set(bulbX, ceilY - 0.98, bulbZ);
    bulbLight.castShadow = false;
    interior.add(bulbLight);

    group.add(interior);
  }

  private buildYellowCorrugatedOverhang(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const { minX, maxX } = WORLD_LAYOUT.yellowShop;
    const centerX = (minX + maxX) * 0.5; // 1.4
    const width = maxX - minX + 0.5; // 9.7 (overhangs 0.25m on each flank)
    const halfW = width * 0.5;

    const backZ = -17.48;
    const frontZ = -19.15;
    const dz = Math.abs(frontZ - backZ); // 1.67
    const backY = 3.68;
    const frontY = 3.28;
    const dy = backY - frontY; // 0.40
    const slopeLen = Math.hypot(dz, dy); // ~1.717
    const pitchAngle = Math.atan2(dy, dz);

    const waves = 27;
    const samples = waves * 6;
    const amp = 0.042;
    const thickness = 0.03;

    const shape = new THREE.Shape();
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const x = -halfW + t * width;
      const y = -Math.cos(t * waves * Math.PI * 2) * amp + thickness * 0.5;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    for (let i = samples; i >= 0; i--) {
      const t = i / samples;
      const x = -halfW + t * width;
      const y = -Math.cos(t * waves * Math.PI * 2) * amp - thickness * 0.5;
      shape.lineTo(x, y);
    }
    shape.closePath();

    const roofGeo = new THREE.ExtrudeGeometry(shape, {
      depth: slopeLen,
      bevelEnabled: false,
      curveSegments: 1,
      steps: 1,
    });

    const posAttr = roofGeo.getAttribute('position');
    const uvAttr = roofGeo.getAttribute('uv');
    for (let i = 0; i < posAttr.count; i++) {
      const lx = posAttr.getX(i);
      const lz = posAttr.getZ(i);
      uvAttr.setXY(i, ((lx + halfW) / width) * 1.5, lz / slopeLen);
    }
    uvAttr.needsUpdate = true;
    roofGeo.computeVertexNormals();
    disposables.push(roofGeo);

    const roofMat = this.materials.createGouache('yellow-corrugated-mat', {
      map: this.materials.textures.getCorrugatedRoof(),
      roughness: 0.84,
      metalness: 0.16,
      shadowTint: PALETTE.corrugatedUnder,
      shadowStrength: 0.65,
      flatShading: false,
    });

    const rafterMat = this.materials.createGouache('yellow-rafter-wood', {
      map: this.materials.textures.getWood('y-rafter', PALETTE.rafterWood, '#26170d'),
      roughness: 0.94,
      shadowTint: PALETTE.corrugatedUnder,
      shadowStrength: 0.72,
    });

    // Orient container with rotation.y = Math.PI so local +Z slopes outward toward world -Z
    const overhangPivot = new THREE.Group();
    overhangPivot.name = 'YellowCorrugatedOverhang';
    overhangPivot.position.set(centerX, backY, backZ);
    overhangPivot.rotation.y = Math.PI;

    const roofMesh = new THREE.Mesh(roofGeo, roofMat);
    roofMesh.rotation.x = pitchAngle;
    overhangPivot.add(roofMesh);

    const rafterGeo = new THREE.BoxGeometry(0.11, 0.13, slopeLen - 0.12);
    const purlinGeo = new THREE.BoxGeometry(width - 0.3, 0.08, 0.09);
    const braceGeo = new THREE.BoxGeometry(0.08, 0.09, 0.62);
    disposables.push(rafterGeo, purlinGeo, braceGeo);

    const rafterGroup = new THREE.Group();
    rafterGroup.position.set(0, -0.095, 0);
    rafterGroup.rotation.x = pitchAngle;
    for (const rx of [-4.35, -2.9, -1.45, 0.0, 1.45, 2.9, 4.35]) {
      const rafter = new THREE.Mesh(rafterGeo, rafterMat);
      rafter.position.set(rx, 0, (slopeLen - 0.12) * 0.5);
      rafterGroup.add(rafter);
    }
    for (const pz of [0.5, slopeLen - 0.24]) {
      const purlin = new THREE.Mesh(purlinGeo, rafterMat);
      purlin.position.set(0, -0.08, pz);
      rafterGroup.add(purlin);
    }
    overhangPivot.add(rafterGroup);

    for (const rx of [-4.35, -1.45, 1.45, 4.35]) {
      const brace = new THREE.Mesh(braceGeo, rafterMat);
      brace.position.set(rx, -0.36, 0.24);
      brace.rotation.x = -0.68;
      overhangPivot.add(brace);
    }

    applyShadows(overhangPivot, true, true);
    group.add(overhangPivot);
  }

  private buildTealAwning(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const awningGroup = new THREE.Group();
    awningGroup.name = 'TealClothAwning';

    const minX = -0.85;
    const maxX = 4.55;
    const width = maxX - minX; // 5.4
    const centerX = (minX + maxX) * 0.5; // 1.85
    const topY = 3.3;
    const bottomY = 2.66;
    const backZ = -18.72;
    const frontZ = -19.04;

    const geo = new THREE.PlaneGeometry(width, 1, 48, 12);
    const posAttr = geo.getAttribute('position');
    const uvAttr = geo.getAttribute('uv');

    for (let i = 0; i < posAttr.count; i++) {
      const u = uvAttr.getX(i);
      const v = uvAttr.getY(i);
      const drop = 1 - v;
      const x = minX + u * width;
      const pleat = Math.sin(u * 7 * Math.PI * 2);
      const catenarySag = Math.sin(u * Math.PI) * 0.068 * drop;
      const bellyCurve = Math.sin(drop * Math.PI) * 0.07;

      const y = THREE.MathUtils.lerp(topY, bottomY, drop) - catenarySag + pleat * 0.022 * drop;
      const z =
        THREE.MathUtils.lerp(backZ, frontZ, Math.pow(drop, 0.85)) -
        bellyCurve -
        pleat * 0.052 * (0.25 + 0.75 * drop);

      posAttr.setXYZ(i, x - centerX, y, z);
    }
    posAttr.needsUpdate = true;
    geo.computeVertexNormals();
    disposables.push(geo);

    const awningMat = this.materials.createGouache('teal-awning-mat', {
      map: this.materials.textures.getTealAwning(),
      roughness: 0.96,
      metalness: 0.0,
      shadowTint: PALETTE.yellowAwningShadow,
      shadowStrength: 0.65,
      side: THREE.DoubleSide,
      flatShading: false,
    });

    const cloth = new THREE.Mesh(geo, awningMat);
    cloth.position.set(centerX, 0, 0);
    cloth.castShadow = true;
    cloth.receiveShadow = true;
    awningGroup.add(cloth);

    const ropeMat = this.materials.createGouache('yellow-awning-rope', {
      color: PALETTE.ropeDark,
      roughness: 0.95,
      shadowTint: '#18120f',
      shadowStrength: 0.7,
    });

    const addRope = (a: THREE.Vector3, b: THREE.Vector3) => {
      const dist = a.distanceTo(b);
      const rGeo = new THREE.CylinderGeometry(0.011, 0.011, dist, 6);
      disposables.push(rGeo);
      const mesh = new THREE.Mesh(rGeo, ropeMat);
      mesh.position.copy(a).add(b).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      mesh.castShadow = true;
      awningGroup.add(mesh);
    };

    addRope(new THREE.Vector3(minX + 0.04, bottomY + 0.02, frontZ), new THREE.Vector3(minX - 0.14, 3.26, -19.12));
    addRope(new THREE.Vector3(maxX - 0.04, bottomY + 0.02, frontZ), new THREE.Vector3(maxX + 0.14, 3.26, -19.12));
    addRope(new THREE.Vector3(minX + 0.04, bottomY + 0.02, frontZ), new THREE.Vector3(minX - 0.24, 2.55, -17.42));
    addRope(new THREE.Vector3(maxX - 0.04, bottomY + 0.02, frontZ), new THREE.Vector3(maxX + 0.24, 2.55, -17.42));

    group.add(awningGroup);
  }

  private buildYellowRooftop(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const roofGroup = new THREE.Group();
    roofGroup.name = 'YellowShopRooftop';

    const clayMat = this.materials.createGouache('rooftop-terracotta-pot', {
      color: PALETTE.kulhadClay,
      roughness: 0.9,
      shadowTint: '#522518',
      shadowStrength: 0.58,
    });
    const soilMat = this.materials.createGouache('rooftop-pot-soil', {
      color: '#3c291e',
      roughness: 0.98,
      shadowTint: '#1a120d',
      shadowStrength: 0.7,
    });
    const leafLitMat = this.materials.createGouache('rooftop-shrub-lit', {
      color: PALETTE.shrubLit,
      roughness: 0.92,
      shadowTint: PALETTE.shrubDark,
      shadowStrength: 0.62,
      flatShading: true,
    });
    const leafDarkMat = this.materials.createGouache('rooftop-shrub-dark', {
      color: PALETTE.bananaMid,
      roughness: 0.94,
      shadowTint: PALETTE.bananaDark,
      shadowStrength: 0.68,
      flatShading: true,
    });

    // Shared pot lathe & angular foliage cluster geometry
    const potPts = [
      new THREE.Vector2(0.004, 0.0),
      new THREE.Vector2(0.11, 0.0),
      new THREE.Vector2(0.175, 0.22),
      new THREE.Vector2(0.195, 0.28),
      new THREE.Vector2(0.215, 0.305),
      new THREE.Vector2(0.212, 0.335),
      new THREE.Vector2(0.175, 0.335),
      new THREE.Vector2(0.16, 0.26),
    ];
    const potGeo = new THREE.LatheGeometry(potPts, 9);
    const soilGeo = new THREE.CylinderGeometry(0.155, 0.145, 0.04, 8);
    const sprigGeo = new THREE.DodecahedronGeometry(0.145, 0);
    disposables.push(potGeo, soilGeo, sprigGeo);

    // 5 terracotta vases/pots with angular green leafy shrubs perched strictly at y = 4.65 along front parapet
    const potPositions: readonly [number, number, number][] = [
      [-1.1, -17.26, 0.96],
      [0.45, -17.25, 1.08],
      [2.15, -17.26, 0.9],
      [3.85, -17.25, 1.12],
      [5.18, -17.26, 1.0],
    ];
    const rand = mulberry32(4903);
    for (let i = 0; i < potPositions.length; i++) {
      const [px, pz, sc] = potPositions[i];
      const pg = new THREE.Group();
      pg.position.set(px, 4.65, pz);
      pg.scale.setScalar(sc);

      pg.add(new THREE.Mesh(potGeo, clayMat));
      const soil = new THREE.Mesh(soilGeo, soilMat);
      soil.position.y = 0.29;
      pg.add(soil);

      const clusterCount = 4 + (i % 2);
      for (let j = 0; j < clusterCount; j++) {
        const ang = (j / clusterCount) * Math.PI * 2 + rand() * 0.5;
        const r = j === 0 ? 0.02 : 0.11 + rand() * 0.05;
        const sprig = new THREE.Mesh(sprigGeo, j % 2 === 0 ? leafLitMat : leafDarkMat);
        sprig.position.set(Math.cos(ang) * r, 0.44 + (j === 0 ? 0.09 : rand() * 0.08), Math.sin(ang) * r);
        sprig.scale.set(0.95 + rand() * 0.35, 0.8 + rand() * 0.4, 0.85 + rand() * 0.35);
        sprig.rotation.set(rand() * 0.6, rand() * Math.PI, rand() * 0.6);
        pg.add(sprig);
      }
      roofGroup.add(pg);
    }

    // Angled satellite dish antenna on a wooden mast (opposite diagonal corner from Lal Dukaan!)
    const poleX = -2.35;
    const poleZ = -16.6;
    const poleMat = this.materials.createGouache('yellow-dish-pole', {
      color: '#4e3929',
      roughness: 0.9,
      shadowTint: '#1f1712',
      shadowStrength: 0.7,
    });
    const dishMat = this.materials.createGouache('yellow-dish-metal', {
      color: '#dcd6cd',
      roughness: 0.68,
      metalness: 0.2,
      shadowTint: '#596b7c',
      shadowStrength: 0.52,
      side: THREE.DoubleSide,
    });
    const mountMat = this.materials.createGouache('yellow-dish-mount', {
      color: '#343b42',
      roughness: 0.7,
      metalness: 0.35,
      shadowTint: '#151b22',
      shadowStrength: 0.65,
    });

    const poleH = 1.28;
    const poleGeo = new THREE.CylinderGeometry(0.036, 0.044, poleH, 8);
    const baseGeo = new THREE.BoxGeometry(0.24, 0.09, 0.24);
    disposables.push(poleGeo, baseGeo);

    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(poleX, 4.5 + poleH * 0.5, poleZ);
    const basePlate = new THREE.Mesh(baseGeo, mountMat);
    basePlate.position.set(poleX, 4.54, poleZ);
    roofGroup.add(pole, basePlate);

    const profile: THREE.Vector2[] = [];
    for (let i = 0; i <= 10; i++) {
      const r = (i / 10) * 0.44;
      profile.push(new THREE.Vector2(Math.max(0.005, r), r * r * 0.68));
    }
    const dishGeo = new THREE.LatheGeometry(profile, 18);
    const armGeo = new THREE.CylinderGeometry(0.011, 0.013, 0.44, 6);
    const lnbGeo = new THREE.BoxGeometry(0.055, 0.055, 0.08);
    disposables.push(dishGeo, armGeo, lnbGeo);

    const dishHead = new THREE.Group();
    dishHead.position.set(poleX, 5.52, poleZ - 0.04);
    dishHead.rotation.set(-0.88, 0.58, -0.1);
    const dish = new THREE.Mesh(dishGeo, dishMat);
    const arm = new THREE.Mesh(armGeo, mountMat);
    arm.position.set(0, 0.21, -0.13);
    arm.rotation.x = 0.35;
    const lnb = new THREE.Mesh(lnbGeo, mountMat);
    lnb.position.set(0, 0.41, -0.05);
    dishHead.add(dish, arm, lnb);
    roofGroup.add(dishHead);

    // Small rooftop dark water drum resting firmly on roof deck (y = 4.50)
    const drumMat = this.materials.createGouache('rooftop-water-drum', {
      color: '#1f2b36',
      roughness: 0.72,
      metalness: 0.14,
      shadowTint: '#0e151c',
      shadowStrength: 0.72,
    });
    const tankGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.92, 12);
    const ribGeo = new THREE.TorusGeometry(0.425, 0.02, 6, 12);
    const lidGeo = new THREE.CylinderGeometry(0.24, 0.25, 0.08, 10);
    disposables.push(tankGeo, ribGeo, lidGeo);

    const tankGroup = new THREE.Group();
    tankGroup.position.set(4.55, 4.5, -14.75);
    const tankBody = new THREE.Mesh(tankGeo, drumMat);
    tankBody.position.y = 0.46;
    tankGroup.add(tankBody);
    for (const ry of [0.22, 0.46, 0.7]) {
      const rib = new THREE.Mesh(ribGeo, drumMat);
      rib.rotation.x = Math.PI / 2;
      rib.position.y = ry;
      tankGroup.add(rib);
    }
    const tankLid = new THREE.Mesh(lidGeo, mountMat);
    tankLid.position.y = 0.96;
    tankGroup.add(tankLid);
    roofGroup.add(tankGroup);

    applyShadows(roofGroup, true, true);
    group.add(roofGroup);
  }

  private buildBackLeftGodown(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const godown = new THREE.Group();
    godown.name = 'BackLeftGodown';

    // Footprint x: -12.4..-3.2, z: -16.8..-13.0, height: 5.4
    const minX = -12.4;
    const maxX = -3.2;
    const frontZ = -16.8;
    const backZ = -13.0;
    const height = 5.4;
    const width = maxX - minX; // 9.2
    const depth = backZ - frontZ; // 3.8
    const cx = (minX + maxX) * 0.5; // -7.8
    const cz = (frontZ + backZ) * 0.5; // -14.9

    const coralMat = this.materials.createGouache('godown-coral-mat', {
      map: this.materials.textures.getStucco(
        'godown-coral',
        PALETTE.bgPeach,
        ['#e0917e', '#c66f5d', '#b45e4d', '#e5a490'],
        2,
        1,
      ),
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.016,
      roughness: 0.95,
      shadowTint: PALETTE.bgShadowMauve,
      shadowStrength: 0.62,
    });
    const sageMat = this.materials.createGouache('godown-sage-trim', {
      color: '#6b8571',
      roughness: 0.93,
      shadowTint: '#2b3d32',
      shadowStrength: 0.62,
    });
    const shutterWoodMat = this.materials.createGouache('godown-shutter-wood', {
      map: this.materials.textures.getWood('godown-door', '#4f3523', '#2a1b12'),
      roughness: 0.92,
      shadowTint: '#1a120d',
      shadowStrength: 0.68,
    });
    const darkRecessMat = this.materials.createGouache('godown-recess-dark', {
      color: PALETTE.bgWindowDark,
      roughness: 0.96,
      shadowTint: '#0e1319',
      shadowStrength: 0.75,
    });
    const copingMat = this.materials.createGouache('godown-coping-mat', {
      color: '#c9a68c',
      roughness: 0.95,
      shadowTint: PALETTE.bgShadowMauve,
      shadowStrength: 0.58,
    });

    const bodyGeo = new THREE.BoxGeometry(width, height, depth);
    const copingGeo = new THREE.BoxGeometry(width + 0.18, 0.16, depth + 0.18);
    const corniceGeo = new THREE.BoxGeometry(width + 0.12, 0.18, 0.14);
    const overhangGeo = new THREE.BoxGeometry(width + 0.08, 0.12, 0.58);
    disposables.push(bodyGeo, copingGeo, corniceGeo, overhangGeo);

    const body = new THREE.Mesh(bodyGeo, coralMat);
    body.position.set(cx, height * 0.5, cz);
    const coping = new THREE.Mesh(copingGeo, copingMat);
    coping.position.set(cx, height + 0.08, cz);
    const sageBand = new THREE.Mesh(corniceGeo, sageMat);
    sageBand.position.set(cx, height - 0.56, frontZ - 0.05);
    const baseBand = new THREE.Mesh(corniceGeo, sageMat);
    baseBand.position.set(cx, 0.42, frontZ - 0.04);
    baseBand.scale.y = 4.6;
    const lip = new THREE.Mesh(overhangGeo, sageMat);
    lip.position.set(cx, 3.35, frontZ - 0.25);
    lip.rotation.x = -0.14;
    godown.add(body, coping, sageBand, baseBand, lip);

    // Dark double wooden shutter door facing -Z
    const doorX = -7.65;
    const doorW = 2.35;
    const doorH = 2.55;
    const frameGeo = new THREE.BoxGeometry(doorW + 0.24, doorH + 0.18, 0.16);
    const panelGeo = new THREE.BoxGeometry(doorW * 0.48, doorH, 0.08);
    const seamGeo = new THREE.BoxGeometry(0.06, doorH + 0.02, 0.1);
    const barGeo = new THREE.BoxGeometry(doorW * 0.85, 0.07, 0.06);
    disposables.push(frameGeo, panelGeo, seamGeo, barGeo);

    const doorFrame = new THREE.Mesh(frameGeo, darkRecessMat);
    doorFrame.position.set(doorX, doorH * 0.5 + 0.14, frontZ - 0.02);
    const leftLeaf = new THREE.Mesh(panelGeo, shutterWoodMat);
    leftLeaf.position.set(doorX - doorW * 0.25, doorH * 0.5 + 0.14, frontZ - 0.08);
    const rightLeaf = new THREE.Mesh(panelGeo, shutterWoodMat);
    rightLeaf.position.set(doorX + doorW * 0.25, doorH * 0.5 + 0.14, frontZ - 0.08);
    const seam = new THREE.Mesh(seamGeo, darkRecessMat);
    seam.position.set(doorX, doorH * 0.5 + 0.14, frontZ - 0.09);
    const lockBar = new THREE.Mesh(barGeo, sageMat);
    lockBar.position.set(doorX, 1.32, frontZ - 0.13);
    const thresholdGeo = new THREE.BoxGeometry(doorW + 0.52, 0.14, 0.52);
    disposables.push(thresholdGeo);
    const threshold = new THREE.Mesh(thresholdGeo, copingMat);
    threshold.position.set(doorX, 0.07, frontZ - 0.26);
    godown.add(doorFrame, leftLeaf, rightLeaf, seam, lockBar, threshold);

    // Small high vent windows with vertical iron bars
    const ventGeo = new THREE.BoxGeometry(1.05, 0.62, 0.12);
    const sillGeo = new THREE.BoxGeometry(1.22, 0.09, 0.22);
    const grillBarGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.58, 5);
    disposables.push(ventGeo, sillGeo, grillBarGeo);
    for (const vx of [-10.3, -5.2]) {
      const vent = new THREE.Mesh(ventGeo, darkRecessMat);
      vent.position.set(vx, 4.18, frontZ - 0.02);
      const sill = new THREE.Mesh(sillGeo, copingMat);
      sill.position.set(vx, 3.84, frontZ - 0.06);
      godown.add(vent, sill);
      for (const bx of [-0.28, 0, 0.28]) {
        const bar = new THREE.Mesh(grillBarGeo, sageMat);
        bar.position.set(vx + bx, 4.18, frontZ - 0.07);
        godown.add(bar);
      }
    }

    // Small shuttered side window on the exposed -X end wall so left lane stays lively
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.1, 0.92), darkRecessMat);
    disposables.push(sideWin.geometry);
    sideWin.position.set(minX - 0.02, 3.65, cz - 0.35);
    const sideSill = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 1.12), copingMat);
    disposables.push(sideSill.geometry);
    sideSill.position.set(minX - 0.08, 3.06, cz - 0.35);
    godown.add(sideWin, sideSill);

    // Stacked burlap gunny sacks outside the godown door
    this.addSackCluster(
      godown,
      [
        { x: -10.55, y: 0, z: -17.18, sx: 0.44, sy: 0.58, sz: 0.36, ry: 0.18 },
        { x: -10.05, y: 0, z: -17.15, sx: 0.42, sy: 0.52, sz: 0.35, ry: -0.22 },
        { x: -10.3, y: 0.44, z: -17.14, sx: 0.48, sy: 0.28, sz: 0.38, ry: 1.48 },
        { x: -5.35, y: 0, z: -17.16, sx: 0.44, sy: 0.56, sz: 0.36, ry: -0.14 },
        { x: -4.85, y: 0, z: -17.18, sx: 0.42, sy: 0.5, sz: 0.34, ry: 0.26 },
      ],
      disposables,
    );

    applyShadows(godown, true, true);
    group.add(godown);
  }

  private buildBackRightFlank(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const flank = new THREE.Group();
    flank.name = 'BackRightHouseFlank';

    // Footprint x: 6.0..13.8, z: -16.8..-13.0, height: 5.8
    const minX = 6.0;
    const maxX = 13.8;
    const frontZ = -16.8;
    const backZ = -13.0;
    const height = 5.8;
    const width = maxX - minX; // 7.8
    const depth = backZ - frontZ; // 3.8
    const cx = (minX + maxX) * 0.5; // 9.9
    const cz = (frontZ + backZ) * 0.5; // -14.9

    const creamRoseMat = this.materials.createGouache('back-right-cream-rose', {
      map: this.materials.textures.getStucco(
        'back-right-rose',
        '#e8b2a8',
        ['#f0c0b5', '#d99890', '#e3a69e', '#c9827e'],
        2,
        1,
      ),
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.016,
      roughness: 0.94,
      shadowTint: PALETTE.pinkRightShadow,
      shadowStrength: 0.58,
    });
    const trimMat = this.materials.createGouache('back-right-trim', {
      color: '#c9786e',
      roughness: 0.94,
      shadowTint: PALETTE.pinkRightShadow,
      shadowStrength: 0.62,
    });
    const shutterMat = this.materials.createGouache('back-right-shutter', {
      color: '#2e4e59',
      roughness: 0.88,
      shadowTint: '#162830',
      shadowStrength: 0.66,
    });
    const winDarkMat = this.materials.createGouache('back-right-win-dark', {
      color: PALETTE.bgWindowDark,
      roughness: 0.96,
      shadowTint: '#0e1319',
      shadowStrength: 0.75,
    });
    const copingMat = this.materials.createGouache('back-right-coping', {
      color: '#d9bca9',
      roughness: 0.95,
      shadowTint: PALETTE.bgShadowMauve,
      shadowStrength: 0.55,
    });
    const potMat = this.materials.createGouache('back-right-pot', {
      color: PALETTE.kulhadClay,
      roughness: 0.9,
      shadowTint: '#522518',
      shadowStrength: 0.58,
    });
    const shrubMat = this.materials.createGouache('back-right-shrub', {
      color: PALETTE.shrubLit,
      roughness: 0.92,
      shadowTint: PALETTE.shrubDark,
      shadowStrength: 0.62,
      flatShading: true,
    });

    const bodyGeo = new THREE.BoxGeometry(width, height, depth);
    const copingGeo = new THREE.BoxGeometry(width + 0.18, 0.16, depth + 0.18);
    const bandGeo = new THREE.BoxGeometry(width + 0.1, 0.12, 0.1);
    const plinthGeo = new THREE.BoxGeometry(width + 0.08, 0.24, 0.42);
    disposables.push(bodyGeo, copingGeo, bandGeo, plinthGeo);

    const body = new THREE.Mesh(bodyGeo, creamRoseMat);
    body.position.set(cx, height * 0.5, cz);
    const coping = new THREE.Mesh(copingGeo, copingMat);
    coping.position.set(cx, height + 0.08, cz);
    const topBand = new THREE.Mesh(bandGeo, trimMat);
    topBand.position.set(cx, height - 0.52, frontZ - 0.04);
    const midBand = new THREE.Mesh(bandGeo, trimMat);
    midBand.position.set(cx, 2.86, frontZ - 0.04);
    const plinth = new THREE.Mesh(plinthGeo, copingMat);
    plinth.position.set(cx, 0.12, frontZ - 0.2);
    flank.add(body, coping, topBand, midBand, plinth);

    // Recessed arched shuttered windows facing -Z
    const addArchedWindow = (wx: number, wy: number) => {
      const wg = new THREE.Group();
      wg.position.set(wx, wy, frontZ);

      const archGeo = new THREE.CylinderGeometry(0.54, 0.54, 0.14, 12, 1, false, 0, Math.PI);
      archGeo.rotateZ(Math.PI / 2);
      archGeo.rotateY(Math.PI / 2);
      const rectGeo = new THREE.BoxGeometry(1.08, 1.15, 0.12);
      const frameArchGeo = new THREE.TorusGeometry(0.57, 0.055, 6, 12, Math.PI);
      const shutterLeafGeo = new THREE.BoxGeometry(0.24, 1.12, 0.05);
      const sillGeo = new THREE.BoxGeometry(1.36, 0.1, 0.28);
      disposables.push(archGeo, rectGeo, frameArchGeo, shutterLeafGeo, sillGeo);

      const darkArch = new THREE.Mesh(archGeo, winDarkMat);
      darkArch.position.set(0, 0.57, -0.02);
      const darkRect = new THREE.Mesh(rectGeo, winDarkMat);
      darkRect.position.set(0, 0, -0.02);
      const frameArch = new THREE.Mesh(frameArchGeo, trimMat);
      frameArch.position.set(0, 0.57, -0.07);
      const leafL = new THREE.Mesh(shutterLeafGeo, shutterMat);
      leafL.position.set(-0.62, 0, -0.1);
      leafL.rotation.y = 0.28;
      const leafR = new THREE.Mesh(shutterLeafGeo, shutterMat);
      leafR.position.set(0.62, 0, -0.1);
      leafR.rotation.y = -0.28;
      const sill = new THREE.Mesh(sillGeo, copingMat);
      sill.position.set(0, -0.62, -0.1);

      wg.add(darkArch, darkRect, frameArch, leafL, leafR, sill);
      flank.add(wg);
    };

    addArchedWindow(8.1, 4.18);
    addArchedWindow(11.6, 4.18);
    addArchedWindow(9.85, 1.65);

    // Side window on exposed +X wall facing right sidewalk
    const sideWinGeo = new THREE.BoxGeometry(0.12, 1.25, 0.96);
    const sideSillGeo = new THREE.BoxGeometry(0.24, 0.1, 1.16);
    disposables.push(sideWinGeo, sideSillGeo);
    const sideWin = new THREE.Mesh(sideWinGeo, winDarkMat);
    sideWin.position.set(maxX + 0.02, 4.1, cz);
    const sideSill = new THREE.Mesh(sideSillGeo, copingMat);
    sideSill.position.set(maxX + 0.08, 3.43, cz);
    flank.add(sideWin, sideSill);

    // Planter ledge with angular green shrubs
    const ledgeGeo = new THREE.BoxGeometry(3.4, 0.16, 0.42);
    const bushGeo = new THREE.DodecahedronGeometry(0.22, 0);
    const potGeo = new THREE.CylinderGeometry(0.18, 0.12, 0.34, 8);
    disposables.push(ledgeGeo, bushGeo, potGeo);

    const ledge = new THREE.Mesh(ledgeGeo, copingMat);
    ledge.position.set(9.85, 2.95, frontZ - 0.21);
    flank.add(ledge);
    for (const bx of [8.65, 9.25, 9.85, 10.45, 11.05]) {
      const bush = new THREE.Mesh(bushGeo, shrubMat);
      bush.position.set(bx, 3.16, frontZ - 0.24);
      bush.scale.set(1.15, 0.8 + (Math.abs(bx - 9.85) < 0.2 ? 0.32 : 0), 0.9);
      bush.rotation.set(bx * 0.4, bx * 0.9, 0.2);
      flank.add(bush);
    }

    // Two terracotta pots grounded cleanly on the flank plinth (y = 0.24)
    for (const [px, pz, sc] of [
      [7.05, frontZ - 0.24, 1.0],
      [12.45, frontZ - 0.24, 1.12],
    ] as const) {
      const pot = new THREE.Mesh(potGeo, potMat);
      pot.position.set(px, 0.24 + 0.17 * sc, pz);
      pot.scale.setScalar(sc);
      const topBush = new THREE.Mesh(bushGeo, shrubMat);
      topBush.position.set(px, 0.24 + 0.44 * sc, pz);
      topBush.scale.set(0.95 * sc, 1.05 * sc, 0.95 * sc);
      flank.add(pot, topBush);
    }

    applyShadows(flank, true, true);
    group.add(flank);
  }

  private addSackCluster(
    parent: THREE.Group,
    sacks: readonly { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }[],
    disposables: { dispose(): void }[],
  ): void {
    const burlapMat = this.materials.createGouache('back-burlap-sack-mat', {
      map: this.materials.textures.getBurlap(),
      roughness: 0.96,
      shadowTint: '#3d281b',
      shadowStrength: 0.65,
      flatShading: true,
    });
    const tieMat = this.materials.createGouache('back-sack-tie', {
      color: '#4f3523',
      roughness: 0.95,
      shadowTint: '#241812',
      shadowStrength: 0.68,
    });

    const sackGeo = new THREE.DodecahedronGeometry(0.5, 1);
    const knotGeo = new THREE.CylinderGeometry(0.06, 0.11, 0.08, 6);
    disposables.push(sackGeo, knotGeo);

    for (const s of sacks) {
      const sg = new THREE.Group();
      sg.position.set(s.x, s.y, s.z);
      sg.rotation.y = s.ry;
      const body = new THREE.Mesh(sackGeo, burlapMat);
      body.scale.set(s.sx, s.sy, s.sz);
      body.position.y = s.sy * 0.46;
      sg.add(body);

      if (s.sy > 0.36) {
        const knot = new THREE.Mesh(knotGeo, tieMat);
        knot.position.y = s.sy * 0.93;
        sg.add(knot);
      }
      parent.add(sg);
    }
  }

  private buildBackGunnySacks(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const sackGroup = new THREE.Group();
    sackGroup.name = 'BackGunnySacks';

    // Clustered strictly around x: 4.1..5.3, z: -18.25..-17.65 (matching back-sacks collider)
    // Back row sits cleanly on Peeli Dukaan plinth (y = 0.14); outer floor sack sits on y = 0
    this.addSackCluster(
      sackGroup,
      [
        { x: 4.22, y: 0.14, z: -17.72, sx: 0.46, sy: 0.6, sz: 0.38, ry: 0.14 },
        { x: 4.72, y: 0.14, z: -17.74, sx: 0.44, sy: 0.56, sz: 0.36, ry: -0.22 },
        { x: 5.18, y: 0.14, z: -17.76, sx: 0.42, sy: 0.52, sz: 0.36, ry: 0.3 },
        { x: 4.48, y: 0.62, z: -17.72, sx: 0.5, sy: 0.3, sz: 0.38, ry: 1.52 },
        { x: 5.12, y: 0.0, z: -18.3, sx: 0.44, sy: 0.5, sz: 0.36, ry: -0.35 },
      ],
      disposables,
    );

    applyShadows(sackGroup, true, true);
    group.add(sackGroup);
  }

  private buildChaiCart(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const cart = new THREE.Group();
    cart.name = 'ChaiThela';
    // Positioned around x: -1.0, z: -19.15 facing -Z (inside chai-cart collider -2.25..0.25, -19.85..-18.55)
    cart.position.set(-1.0, 0, -19.15);
    cart.rotation.y = Math.PI;

    const track = <T extends { dispose(): void }>(obj: T): T => {
      disposables.push(obj);
      return obj;
    };

    const woodMap = this.materials.textures.getWood('chai-cart-wood', PALETTE.cartWoodMid, PALETTE.cartWoodDark);
    const woodMat = this.materials.createGouache('chai-wood-lit', {
      map: woodMap,
      roughness: 0.9,
      shadowTint: PALETTE.cartWoodDark,
      shadowStrength: 0.58,
    });
    const woodDarkMat = this.materials.createGouache('chai-wood-dark', {
      color: PALETTE.cartWoodDark,
      roughness: 0.94,
      shadowTint: '#1c110a',
      shadowStrength: 0.66,
    });
    const panelTealMat = this.materials.createGouache('chai-panel-teal', {
      color: PALETTE.yellowAwningTeal,
      roughness: 0.88,
      shadowTint: PALETTE.yellowAwningShadow,
      shadowStrength: 0.6,
    });
    const panelMarigoldMat = this.materials.createGouache('chai-panel-gold', {
      color: PALETTE.yellowShopSunlit,
      roughness: 0.86,
      shadowTint: PALETTE.yellowShopShadow,
      shadowStrength: 0.55,
    });
    const tireMat = this.materials.createGouache('chai-wheel-tire', {
      color: PALETTE.wheelTire,
      roughness: 0.92,
      metalness: 0.05,
      shadowTint: '#121821',
      shadowStrength: 0.62,
    });
    const rimMat = this.materials.createGouache('chai-wheel-rim', {
      color: PALETTE.wheelRim,
      roughness: 0.34,
      metalness: 0.72,
      flatShading: false,
      shadowTint: PALETTE.streetMidShadow,
      shadowStrength: 0.45,
    });
    const ironMat = this.materials.createGouache('chai-iron', {
      color: '#30373f',
      roughness: 0.6,
      metalness: 0.52,
      shadowTint: '#161f28',
      shadowStrength: 0.6,
    });
    const brassMat = this.materials.createGouache('chai-kettle-brass', {
      color: '#c9883b',
      roughness: 0.28,
      metalness: 0.82,
      flatShading: false,
      shadowTint: '#4f2c14',
      shadowStrength: 0.45,
    });
    const aluminumMat = this.materials.createGouache('chai-aluminum', {
      color: PALETTE.steelBright,
      roughness: 0.28,
      metalness: 0.78,
      flatShading: false,
      shadowTint: PALETTE.steelDark,
      shadowStrength: 0.45,
    });
    const chaiMilkMat = this.materials.createGouache('chai-milk-liquid', {
      color: PALETTE.chaiMilk,
      roughness: 0.25,
      metalness: 0.05,
      shadowTint: '#7a4d2c',
      shadowStrength: 0.4,
    });
    const samosaMat = this.materials.createGouache('chai-samosa-pastry', {
      color: '#cf8228',
      roughness: 0.84,
      shadowTint: '#663412',
      shadowStrength: 0.52,
      flatShading: true,
    });
    const samosaDarkMat = this.materials.createGouache('chai-samosa-crisp', {
      color: '#b8681f',
      roughness: 0.86,
      shadowTint: '#592c0e',
      shadowStrength: 0.55,
      flatShading: true,
    });
    const kulhadMat = this.materials.createGouache('chai-kulhad-clay', {
      color: PALETTE.kulhadClay,
      roughness: 0.92,
      shadowTint: '#57281a',
      shadowStrength: 0.55,
    });
    const glassMat = this.materials.createGouache('chai-biscuit-glass', {
      color: '#e8f0ee',
      roughness: 0.14,
      metalness: 0.1,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      flatShading: false,
    });
    const biscuitMat = this.materials.createGouache('chai-biscuit-fill', {
      color: '#c98e46',
      roughness: 0.88,
      shadowTint: '#693d18',
      shadowStrength: 0.5,
    });
    const redLidMat = this.materials.createGouache('chai-jar-lid', {
      color: '#a83424',
      roughness: 0.72,
      shadowTint: '#421210',
      shadowStrength: 0.58,
    });

    // 1. 4 spoked wheels flush on y = 0 with a single InstancedMesh for all 64 spokes
    const wheelR = 0.39;
    const tireTubeR = 0.024;
    const tireMajorR = wheelR - tireTubeR;
    const innerRimR = 0.316;
    const wheelCoords: readonly [number, number][] = [
      [-0.58, 0.42],
      [0.58, 0.42],
      [-0.58, -0.42],
      [0.58, -0.42],
    ];

    const tireGeo = track(new THREE.TorusGeometry(tireMajorR, tireTubeR, 10, 26));
    const rimGeo = track(new THREE.TorusGeometry(0.332, 0.013, 8, 26));
    const hubGeo = track(new THREE.CylinderGeometry(0.04, 0.04, 0.09, 12));
    hubGeo.rotateX(Math.PI / 2);

    const up = new THREE.Vector3(0, 1, 0);
    const spokePerWheel = 16;
    const spokeLen = innerRimR - 0.042;
    const spokeGeo = track(new THREE.CylinderGeometry(0.0052, 0.0052, spokeLen, 5));
    const spokeInst = new THREE.InstancedMesh(spokeGeo, rimMat, wheelCoords.length * spokePerWheel);
    const dummy = new THREE.Object3D();
    let spokeIdx = 0;

    for (const [wx, wz] of wheelCoords) {
      const wg = new THREE.Group();
      wg.position.set(wx, wheelR, wz);
      wg.add(new THREE.Mesh(tireGeo, tireMat));
      wg.add(new THREE.Mesh(rimGeo, rimMat));
      wg.add(new THREE.Mesh(hubGeo, ironMat));
      cart.add(wg);

      for (let i = 0; i < spokePerWheel; i++) {
        const ang = (i / spokePerWheel) * Math.PI * 2;
        const twist = i % 2 === 0 ? 0.22 : -0.22;
        const pHub = new THREE.Vector3(
          wx + Math.cos(ang) * 0.036,
          wheelR + Math.sin(ang) * 0.036,
          wz + (i % 2 === 0 ? 0.025 : -0.025),
        );
        const pRim = new THREE.Vector3(
          wx + Math.cos(ang + twist) * innerRimR,
          wheelR + Math.sin(ang + twist) * innerRimR,
          wz,
        );
        const dir = pRim.clone().sub(pHub);
        const len = dir.length();
        dummy.position.copy(pHub).add(pRim).multiplyScalar(0.5);
        dummy.quaternion.setFromUnitVectors(up, dir.normalize());
        dummy.scale.set(1, len / spokeLen, 1);
        dummy.updateMatrix();
        spokeInst.setMatrixAt(spokeIdx++, dummy.matrix);
      }
    }
    spokeInst.instanceMatrix.needsUpdate = true;
    cart.add(spokeInst);

    // Axles & vertical struts
    const axleGeo = track(new THREE.CylinderGeometry(0.017, 0.017, 0.9, 8));
    axleGeo.rotateX(Math.PI / 2);
    const strutGeo = track(new THREE.BoxGeometry(0.035, 0.16, 0.035));
    for (const wx of [-0.58, 0.58]) {
      const axle = new THREE.Mesh(axleGeo, ironMat);
      axle.position.set(wx, wheelR, 0);
      cart.add(axle);
      for (const bz of [-0.32, 0.32]) {
        const strut = new THREE.Mesh(strutGeo, ironMat);
        strut.position.set(wx, wheelR + 0.08, bz);
        cart.add(strut);
      }
    }

    // 2. Cart body, undercarriage shelf, painted apron panels, push handles & counter (top = 0.94)
    const counterY = 0.94;
    const counterW = 1.72;
    const counterD = 0.88;
    const bodyW = 1.56;
    const bodyD = 0.72;
    const bodyBot = 0.5;
    const bodyH = counterY - 0.044 - bodyBot;

    // Undercarriage slatted shelf
    const shelfSlatGeo = track(new THREE.BoxGeometry(bodyW - 0.06, 0.024, 0.12));
    for (let i = 0; i < 4; i++) {
      const sz = -0.24 + (i / 3) * 0.48;
      const slat = new THREE.Mesh(shelfSlatGeo, woodDarkMat);
      slat.position.set(0, 0.485, sz);
      cart.add(slat);
    }

    // Main wooden apron box
    const apron = new THREE.Mesh(track(new THREE.BoxGeometry(bodyW, bodyH, bodyD)), woodMat);
    apron.position.set(0, bodyBot + bodyH * 0.5, 0);
    cart.add(apron);

    // Decorative teal & marigold front/back panels tying cart to Peeli Dukaan
    const panelOuterGeo = track(new THREE.BoxGeometry(0.42, 0.23, 0.018));
    const panelInnerGeo = track(new THREE.BoxGeometry(0.32, 0.14, 0.02));
    for (const pz of [-bodyD * 0.5 - 0.009, bodyD * 0.5 + 0.009]) {
      for (const px of [-0.48, 0, 0.48]) {
        const outer = new THREE.Mesh(panelOuterGeo, panelTealMat);
        outer.position.set(px, bodyBot + bodyH * 0.5, pz);
        const inner = new THREE.Mesh(panelInnerGeo, panelMarigoldMat);
        inner.position.set(px, bodyBot + bodyH * 0.5, pz + Math.sign(pz) * 0.004);
        cart.add(outer, inner);
      }
    }

    // Corner posts
    const postGeo = track(new THREE.BoxGeometry(0.068, bodyH + 0.08, 0.068));
    for (const px of [-bodyW * 0.5 + 0.02, bodyW * 0.5 - 0.02]) {
      for (const pz of [-bodyD * 0.5 + 0.02, bodyD * 0.5 - 0.02]) {
        const post = new THREE.Mesh(postGeo, woodDarkMat);
        post.position.set(px, bodyBot + bodyH * 0.5 - 0.015, pz);
        cart.add(post);
      }
    }

    // Overhanging wooden counter slab (top strictly at y = 0.94)
    const counterSlab = new THREE.Mesh(track(new THREE.BoxGeometry(counterW, 0.044, counterD)), woodMat);
    counterSlab.position.set(0, counterY - 0.022, 0);
    cart.add(counterSlab);

    const longLipGeo = track(new THREE.BoxGeometry(counterW + 0.02, 0.056, 0.02));
    for (const lz of [-counterD * 0.5 - 0.008, counterD * 0.5 + 0.008]) {
      const lip = new THREE.Mesh(longLipGeo, woodDarkMat);
      lip.position.set(0, counterY - 0.024, lz);
      cart.add(lip);
    }

    // Compact wooden push handles on both ends (stays cleanly inside collider x: -2.25..0.25)
    const armGeo = track(new THREE.BoxGeometry(0.14, 0.036, 0.036));
    const barGeo = track(new THREE.CylinderGeometry(0.018, 0.018, 0.58, 8));
    barGeo.rotateX(Math.PI / 2);
    for (const sx of [-1, 1]) {
      for (const sz of [-0.25, 0.25]) {
        const arm = new THREE.Mesh(armGeo, woodDarkMat);
        arm.position.set(sx * (counterW * 0.5 + 0.05), counterY - 0.095, sz);
        cart.add(arm);
      }
      const handle = new THREE.Mesh(barGeo, woodDarkMat);
      handle.position.set(sx * (counterW * 0.5 + 0.11), counterY - 0.095, 0);
      cart.add(handle);
    }

    // Undercarriage storage pot & biscuit tin on shelf
    const shelfTin = new THREE.Mesh(track(new THREE.CylinderGeometry(0.13, 0.13, 0.28, 12)), aluminumMat);
    shelfTin.position.set(-0.34, 0.5 + 0.14, 0.02);
    const shelfPot = new THREE.Mesh(track(new THREE.DodecahedronGeometry(0.15, 0)), kulhadMat);
    shelfPot.scale.set(1, 0.85, 1);
    shelfPot.position.set(0.32, 0.5 + 0.12, -0.02);
    cart.add(shelfTin, shelfPot);

    // 3. Countertop utensils & food (every base flush at y = 0.94)
    // (a) Gleaming brass/copper chai kettle on a small stove ring (front-left visible from -Z!)
    const kettleGroup = new THREE.Group();
    kettleGroup.position.set(-0.46, counterY, 0.08);
    const burner = new THREE.Mesh(track(new THREE.CylinderGeometry(0.13, 0.145, 0.055, 10)), ironMat);
    burner.position.y = 0.0275;
    kettleGroup.add(burner);

    const kPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.115, 0.0),
      new THREE.Vector2(0.148, 0.085),
      new THREE.Vector2(0.132, 0.185),
      new THREE.Vector2(0.082, 0.235),
      new THREE.Vector2(0.092, 0.248),
      new THREE.Vector2(0.0, 0.248),
    ];
    const kettleBody = new THREE.Mesh(track(new THREE.LatheGeometry(kPts, 16)), brassMat);
    kettleBody.position.y = 0.055;
    kettleGroup.add(kettleBody);

    const spout = new THREE.Mesh(track(new THREE.CylinderGeometry(0.016, 0.028, 0.16, 8)), brassMat);
    spout.position.set(0.145, 0.19, 0);
    spout.rotation.z = -0.68;
    kettleGroup.add(spout);

    const kHandle = new THREE.Mesh(track(new THREE.TorusGeometry(0.095, 0.012, 6, 14, Math.PI)), ironMat);
    kHandle.position.set(0, 0.275, 0);
    kettleGroup.add(kHandle);

    const kKnob = new THREE.Mesh(track(new THREE.SphereGeometry(0.02, 8, 6)), woodDarkMat);
    kKnob.position.y = 0.315;
    kettleGroup.add(kKnob);
    cart.add(kettleGroup);

    // (b) Small aluminum pan / patila positioned directly under chai vendor's stirring ladle!
    const patilaGroup = new THREE.Group();
    patilaGroup.position.set(-0.05, counterY, -0.18);
    const pPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.145, 0.0),
      new THREE.Vector2(0.158, 0.125),
      new THREE.Vector2(0.178, 0.138),
      new THREE.Vector2(0.165, 0.144),
      new THREE.Vector2(0.145, 0.124),
      new THREE.Vector2(0.132, 0.012),
      new THREE.Vector2(0.0, 0.012),
    ];
    patilaGroup.add(new THREE.Mesh(track(new THREE.LatheGeometry(pPts, 18)), aluminumMat));
    const chaiFill = new THREE.Mesh(track(new THREE.CylinderGeometry(0.144, 0.136, 0.016, 16)), chaiMilkMat);
    chaiFill.position.y = 0.105;
    patilaGroup.add(chaiFill);
    cart.add(patilaGroup);

    // (c) Wide steel tray piled with golden triangular samosas
    const trayGroup = new THREE.Group();
    trayGroup.position.set(0.45, counterY, 0.12);
    const tray = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.21, 0.032, 16)), aluminumMat);
    tray.position.y = 0.016;
    trayGroup.add(tray);

    const samosaGeo = track(new THREE.ConeGeometry(0.064, 0.095, 3));
    const samosaPlacements: readonly [number, number, number, number, number][] = [
      [-0.1, 0.062, -0.06, 0.3, 0.2],
      [0.02, 0.062, -0.09, -0.25, 0.9],
      [0.11, 0.062, -0.02, 0.2, 2.0],
      [-0.08, 0.062, 0.08, 0.25, -0.7],
      [0.04, 0.062, 0.07, -0.2, 1.4],
      [-0.02, 0.062, -0.01, 0.18, 0.5],
      [-0.04, 0.118, 0.01, 0.35, 1.1],
      [0.05, 0.118, -0.01, -0.32, -0.6],
      [0.0, 0.165, 0.0, 0.25, 2.4],
    ];
    for (let i = 0; i < samosaPlacements.length; i++) {
      const [sx, sy, sz, tilt, ry] = samosaPlacements[i];
      const samosa = new THREE.Mesh(samosaGeo, i % 2 === 0 ? samosaMat : samosaDarkMat);
      samosa.position.set(sx, sy, sz);
      samosa.rotation.set(tilt, ry, tilt * 0.6);
      trayGroup.add(samosa);
    }
    cart.add(trayGroup);

    // (d) Wooden rack holding terracotta clay kulhad cups
    const rackGroup = new THREE.Group();
    rackGroup.position.set(-0.74, counterY, -0.14);
    const rackBase = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.022, 0.42)), woodDarkMat);
    rackBase.position.y = 0.011;
    const rackPostGeo = track(new THREE.BoxGeometry(0.022, 0.24, 0.022));
    const rackShelf = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.018, 0.4)), woodMat);
    rackShelf.position.y = 0.125;
    rackGroup.add(rackBase, rackShelf);
    for (const pz of [-0.185, 0.185]) {
      const post = new THREE.Mesh(rackPostGeo, woodDarkMat);
      post.position.set(0, 0.12, pz);
      rackGroup.add(post);
    }

    const kulhadGeo = track(new THREE.CylinderGeometry(0.036, 0.024, 0.072, 8));
    const kulhadRimGeo = track(new THREE.TorusGeometry(0.035, 0.004, 5, 8));
    kulhadRimGeo.rotateX(Math.PI / 2);
    for (const layerY of [0.022, 0.134]) {
      for (const kz of [-0.12, 0.0, 0.12]) {
        for (const kx of [-0.04, 0.04]) {
          const cup = new THREE.Mesh(kulhadGeo, kulhadMat);
          cup.position.set(kx, layerY + 0.036, kz);
          const rim = new THREE.Mesh(kulhadRimGeo, kulhadMat);
          rim.position.set(kx, layerY + 0.072, kz);
          rackGroup.add(cup, rim);
        }
      }
    }
    cart.add(rackGroup);

    // (e) Translucent glass jar filled with spiced biscuits
    const jarGroup = new THREE.Group();
    jarGroup.position.set(0.12, counterY, 0.24);
    const jarFill = new THREE.Mesh(track(new THREE.CylinderGeometry(0.068, 0.068, 0.16, 12)), biscuitMat);
    jarFill.position.y = 0.088;
    const jarGlass = new THREE.Mesh(track(new THREE.CylinderGeometry(0.082, 0.082, 0.21, 14)), glassMat);
    jarGlass.position.y = 0.105;
    const jarLid = new THREE.Mesh(track(new THREE.CylinderGeometry(0.072, 0.075, 0.032, 12)), redLidMat);
    jarLid.position.y = 0.224;
    jarGroup.add(jarFill, jarGlass, jarLid);
    cart.add(jarGroup);

    applyShadows(cart, true, true);

    // 4. Exactly 5 animated painterly rising steam puffs above kettle spout & simmering patila
    const steamGroup = new THREE.Group();
    steamGroup.name = 'chai-steam-puffs';
    steamGroup.userData.dynamic = true;
    cart.add(steamGroup);

    const puffTex = this.materials.textures.getSoftPuff();
    const steamSpecs: readonly { x: number; y: number; z: number; phase: number; speed: number; dx: number; dz: number; sc: number }[] = [
      { x: -0.24, y: counterY + 0.28, z: 0.08, phase: 0.0, speed: 0.3, dx: 0.06, dz: 0.02, sc: 0.15 },
      { x: -0.24, y: counterY + 0.28, z: 0.08, phase: 0.5, speed: 0.28, dx: -0.05, dz: 0.03, sc: 0.17 },
      { x: -0.05, y: counterY + 0.14, z: -0.18, phase: 0.16, speed: 0.25, dx: 0.04, dz: -0.03, sc: 0.19 },
      { x: -0.05, y: counterY + 0.14, z: -0.18, phase: 0.52, speed: 0.27, dx: -0.05, dz: 0.02, sc: 0.17 },
      { x: -0.05, y: counterY + 0.14, z: -0.18, phase: 0.84, speed: 0.24, dx: 0.03, dz: 0.04, sc: 0.2 },
    ];
    for (const s of steamSpecs) {
      const mat = track(
        new THREE.SpriteMaterial({
          map: puffTex,
          color: 0xfff5e2,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(s.x, s.y, s.z);
      sprite.scale.set(s.sc, s.sc, 1);
      steamGroup.add(sprite);
      this.steamPuffs.push({
        sprite,
        material: mat,
        originX: s.x,
        originY: s.y,
        originZ: s.z,
        phase: s.phase,
        speed: s.speed,
        driftX: s.dx,
        driftZ: s.dz,
        baseScale: s.sc,
      });
    }

    group.add(cart);
  }

  private buildBackNpcs(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const npcGroup = new THREE.Group();
    npcGroup.name = 'BackSideNpcs';

    const definitions: readonly {
      readonly spec: CharacterSpec;
      readonly pos: { readonly x: number; readonly y: number; readonly z: number; readonly rotY: number };
      readonly phase: number;
      readonly breathRate: number;
      readonly glanceWeight: number;
      readonly canWaveOnReact: boolean;
    }[] = [
      // 1. Chai Vendor behind cart
      {
        spec: {
          id: 'chai-vendor',
          pose: 'vendor-stir',
          height: 1.73,
          buildScale: 1.03,
          skinColor: PALETTE.skinWarm,
          shirtColor: PALETTE.cobaltShirt,
          shirtShadowTint: '#17314f',
          shirtStyle: 'rolled-shirt',
          lowerGarment: 'trousers',
          lowerColor: PALETTE.slatePants,
          hairStyle: 'short-styled',
          hairColor: PALETTE.hairBlack,
          mustacheColor: PALETTE.hairBlack,
          heldProp: 'ladle',
          torsoLean: 0.11,
        },
        pos: { x: -0.95, y: 0, z: -18.3, rotY: Math.PI },
        phase: 0.3,
        breathRate: 1.75,
        glanceWeight: 0.78,
        canWaveOnReact: false,
      },
      // 2. Seated Elder on Peeli Dukaan steps
      {
        spec: {
          id: 'back-elder',
          pose: 'elder-clasped',
          height: 1.7,
          buildScale: 1.0,
          skinColor: PALETTE.skinWarm,
          shirtColor: PALETTE.saffronKurta,
          shirtShadowTint: '#5c2614',
          shirtStyle: 'kurta',
          lowerGarment: 'dhoti',
          lowerColor: PALETTE.shirtCream,
          hairStyle: 'blue-cap',
          capColor: '#f2ece0',
          mustacheColor: PALETTE.hairGrey,
          seatStyle: 'concrete-block',
          seatY: 0.42,
          legSpread: 0.14,
          torsoLean: 0.05,
        },
        pos: { x: 2.85, y: 0.14, z: -18.1, rotY: Math.PI + 0.2 },
        phase: 1.8,
        breathRate: 1.25,
        glanceWeight: 0.82,
        canWaveOnReact: true,
      },
      // 3. Woman Customer near chai cart in vibrant emerald-green saree holding cup
      {
        spec: {
          id: 'back-woman-customer',
          pose: 'customer-cup',
          height: 1.64,
          buildScale: 0.9,
          skinColor: PALETTE.skinWarm,
          shirtColor: PALETTE.emeraldSaree,
          sareeBlouseColor: '#194030',
          shirtStyle: 'blouse',
          lowerGarment: 'saree',
          lowerColor: PALETTE.emeraldSaree,
          hairStyle: 'side-bun',
          hairColor: PALETTE.hairBlack,
          hasBindi: true,
          heldProp: 'cup',
          torsoLean: 0.04,
        },
        pos: { x: -2.05, y: 0, z: -19.1, rotY: Math.PI / 2 },
        phase: 2.7,
        breathRate: 1.6,
        glanceWeight: 0.62,
        canWaveOnReact: false,
      },
      // 4. Standing Customer holding chai cup
      {
        spec: {
          id: 'back-standing-customer',
          pose: 'customer-cup',
          height: 1.72,
          buildScale: 0.96,
          skinColor: PALETTE.skinDark,
          shirtColor: PALETTE.shirtCream,
          shirtStyle: 'rolled-shirt',
          lowerGarment: 'trousers',
          lowerColor: PALETTE.pantsCharcoal,
          hairStyle: 'short-styled',
          hairColor: PALETTE.hairBlack,
          heldProp: 'cup',
          torsoLean: 0.05,
        },
        pos: { x: 0.18, y: 0, z: -19.65, rotY: -Math.PI / 2 - 0.3 },
        phase: 3.4,
        breathRate: 1.55,
        glanceWeight: 0.58,
        canWaveOnReact: false,
      },
      // 5. Seated Friend near sacks on wooden crate
      {
        spec: {
          id: 'back-seated-friend',
          pose: 'seated',
          height: 1.71,
          buildScale: 1.02,
          skinColor: PALETTE.skinDark,
          shirtColor: '#c96d52',
          shirtShadowTint: '#59241b',
          shirtStyle: 'rolled-shirt',
          lowerGarment: 'trousers',
          lowerColor: PALETTE.slatePants,
          hairStyle: 'short-styled',
          hairColor: PALETTE.hairBlack,
          seatStyle: 'wooden-crate',
          seatY: 0.42,
          legSpread: 0.22,
          torsoLean: 0.12,
        },
        pos: { x: 4.55, y: 0, z: -18.35, rotY: Math.PI - 0.25 },
        phase: 4.2,
        breathRate: 1.45,
        glanceWeight: 0.72,
        canWaveOnReact: true,
      },
    ];

    // Dedicated emerald-green saree material to replace CharacterRig's default lavender saree texture
    const emeraldTex = createEmeraldSareeTexture(disposables);
    const emeraldSareeMat = this.materials.createGouache('back-emerald-saree-mat', {
      color: '#ffffff',
      map: emeraldTex,
      shadowTint: '#113024',
      shadowStrength: 0.64,
      roughness: 0.93,
      flatShading: true,
      side: THREE.DoubleSide,
    });

    for (const def of definitions) {
      const rig = buildStylizedCharacter(def.spec, this.materials);
      if (def.spec.id === 'back-woman-customer') {
        rig.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            if (obj.material.map === this.materials.textures.getSareeFabric()) {
              obj.material = emeraldSareeMat;
            }
          }
        });
      }

      rig.root.userData.dynamic = true;
      rig.root.position.set(def.pos.x, def.pos.y, def.pos.z);
      rig.root.rotation.y = def.pos.rotY;
      npcGroup.add(rig.root);

      for (const geo of rig.disposables) {
        disposables.push(geo);
      }

      this.npcs.set(def.spec.id, {
        rig,
        spec: def.spec,
        phase: def.phase,
        breathRate: def.breathRate,
        basePos: new THREE.Vector3(def.pos.x, def.pos.y, def.pos.z),
        baseRotY: def.pos.rotY,
        glanceWeight: def.glanceWeight,
        canWaveOnReact: def.canWaveOnReact,
        smoothYaw: 0,
        smoothPitch: 0,
      });
    }

    group.add(npcGroup);
  }

  private updateSteam(elapsedTime: number): void {
    for (const p of this.steamPuffs) {
      const t = (elapsedTime * p.speed + p.phase) % 1;
      const rise = t * 0.66;
      const sway = Math.sin(elapsedTime * 1.45 + p.phase * Math.PI * 2) * 0.04 * t;
      p.sprite.position.set(
        p.originX + p.driftX * t + sway,
        p.originY + rise,
        p.originZ + p.driftZ * t,
      );
      const scale = p.baseScale * (0.7 + t * 1.85);
      p.sprite.scale.set(scale, scale, 1);
      const fadeIn = Math.min(1, t / 0.22);
      const fadeOut = Math.max(0, 1 - Math.max(0, (t - 0.35) / 0.65));
      p.material.opacity = fadeIn * fadeOut * 0.36;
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
      rig.torso.rotation.x = basePose.torsoRotX + breath * 0.015;
      rig.torso.rotation.y = basePose.torsoRotY + Math.sin(elapsed * 0.55 + phase) * 0.02;

      let desiredYaw = Math.sin(elapsed * 0.42 + phase * 1.7) * 0.06;
      let desiredPitch = Math.sin(elapsed * 0.65 + phase) * 0.02;

      if (this.hasLookTarget) {
        this.tmpNpcWorld.copy(entry.basePos);
        this.tmpToTarget.subVectors(this.lookTarget, this.tmpNpcWorld);
        const dist = this.tmpToTarget.length();
        const maxRange = reactEnv > 0.01 ? 7.5 : 4.4;
        if (dist > 0.35 && dist < maxRange) {
          const proximity = THREE.MathUtils.clamp(1 - (dist - 1.2) / (maxRange - 1.2), 0, 1);
          const worldAngle = Math.atan2(this.tmpToTarget.x, this.tmpToTarget.z);
          let relYaw = worldAngle - baseRotY;
          relYaw = Math.atan2(Math.sin(relYaw), Math.cos(relYaw));
          if (Math.abs(relYaw) < 1.45) {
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

      if (rig.pose === 'vendor-stir') {
        const stirSpeed = 2.6 + reactEnv * 2.8;
        const stirAmp = 1 + reactEnv * 0.4;
        const stirPhase = elapsed * stirSpeed;
        const cx = Math.cos(stirPhase);
        const sx = Math.sin(stirPhase);
        rig.rightArm.rotation.set(
          basePose.rightArmRot.x + sx * 0.075 * stirAmp - reactEnv * 0.04,
          basePose.rightArmRot.y + cx * 0.08 * stirAmp,
          basePose.rightArmRot.z + cx * 0.03 * stirAmp,
        );
        rig.rightForearm.rotation.set(
          basePose.rightForearmRot.x - sx * 0.11 * stirAmp,
          basePose.rightForearmRot.y + cx * 0.095 * stirAmp,
          basePose.rightForearmRot.z,
        );
        rig.leftArm.rotation.set(
          basePose.leftArmRot.x + Math.sin(elapsed * 1.4) * 0.025,
          basePose.leftArmRot.y,
          basePose.leftArmRot.z,
        );
        rig.torso.rotation.x = basePose.torsoRotX + sx * 0.022 + breath * 0.012;
        rig.torso.rotation.y = basePose.torsoRotY + cx * 0.028;
      } else if (rig.pose === 'customer-cup') {
        const sway = Math.sin(elapsed * 1.35 + phase) * 0.028;
        rig.rightArm.rotation.set(
          basePose.rightArmRot.x + sway - reactEnv * 0.1,
          basePose.rightArmRot.y,
          basePose.rightArmRot.z,
        );
        rig.rightForearm.rotation.set(
          basePose.rightForearmRot.x - sway * 0.8 - reactEnv * 0.08,
          basePose.rightForearmRot.y,
          basePose.rightForearmRot.z,
        );
      } else if (entry.canWaveOnReact && reactEnv > 0.001) {
        if (entry.spec.id === 'back-elder') {
          rig.leftArm.rotation.set(
            basePose.leftArmRot.x - reactEnv * 0.42,
            basePose.leftArmRot.y - reactEnv * 0.14,
            basePose.leftArmRot.z,
          );
          rig.rightArm.rotation.set(
            basePose.rightArmRot.x - reactEnv * 0.42,
            basePose.rightArmRot.y + reactEnv * 0.14,
            basePose.rightArmRot.z,
          );
          rig.leftForearm.rotation.set(
            basePose.leftForearmRot.x - reactEnv * 0.25,
            basePose.leftForearmRot.y,
            basePose.leftForearmRot.z,
          );
          rig.rightForearm.rotation.set(
            basePose.rightForearmRot.x - reactEnv * 0.25,
            basePose.rightForearmRot.y,
            basePose.rightForearmRot.z,
          );
        } else {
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
        }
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
