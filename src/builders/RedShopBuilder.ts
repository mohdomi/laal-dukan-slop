import * as THREE from 'three';
import { PALETTE } from '../config/palette';
import { WORLD_LAYOUT } from '../config/worldLayout';
import type { Interactable, SceneBuildResult, SceneModule } from '../core/types';
import { applyShadows, type PainterlyMaterials } from '../art/PainterlyMaterials';

/** Deterministic PRNG for brick chips, shelf jars, and snack sachets. */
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

/**
 * Helper to create a box whose +Z front face is UV-mapped to exact world facade coordinates
 * relative to Lal Dukaan's front wall (x: -4.6..+4.6, y: 0..4.65) so painted brick patches match.
 */
function createFacadeSection(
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

  const shopHalfW = WORLD_LAYOUT.redShop.width * 0.5; // 4.6
  const shopH = WORLD_LAYOUT.redShop.height; // 4.65

  for (let i = 0; i < posAttr.count; i++) {
    if (normAttr.getZ(i) > 0.5) {
      const worldX = posAttr.getX(i) + cx;
      const worldY = posAttr.getY(i) + cy;
      const u = THREE.MathUtils.clamp((worldX + shopHalfW) / WORLD_LAYOUT.redShop.width, 0, 1);
      const v = THREE.MathUtils.clamp(worldY / shopH, 0, 1);
      uvAttr.setXY(i, u, v);
    }
  }
  uvAttr.needsUpdate = true;
  disposables.push(geo);

  // BoxGeometry material order: +X, -X, +Y, -Y, +Z, -Z
  const mesh = new THREE.Mesh(geo, [sideMat, sideMat, sideMat, sideMat, frontMat, sideMat]);
  mesh.position.set(cx, cy, cz);
  return mesh;
}

/**
 * Builds the iconic centerpiece vermilion-red shop ("Lal Dukaan"):
 * recessed doorway with real interior shelves/counter/hanging sachets/warm bulb,
 * 3D sandstone brick chips, plinth steps, steel lintel & half-raised roll-up shutter,
 * sinusoidal corrugated overhang casting the iconic 38° shadow, pleated cream cloth awning,
 * and rooftop satellite dish.
 */
export class RedShopBuilder implements SceneModule {
  public readonly name = 'RedShop';
  private readonly materials: PainterlyMaterials;

  constructor(materials: PainterlyMaterials) {
    this.materials = materials;
  }

  public build(): SceneBuildResult {
    const group = new THREE.Group();
    group.name = 'RedShopGroup';
    const disposables: { dispose(): void }[] = [];

    this.buildMainShellAndFacade(group, disposables);
    this.buildProtrudingBricks(group, disposables);
    this.buildPlinthAndSteps(group, disposables);
    this.buildDoorFrameAndShutter(group, disposables);
    this.buildShopInterior(group, disposables);
    this.buildCorrugatedOverhang(group, disposables);
    this.buildClothAwning(group, disposables);
    this.buildRoofAndSatelliteDish(group, disposables);

    const redShopInt = WORLD_LAYOUT.interactions.redShop;
    const interactables: Interactable[] = [
      {
        id: 'red-shop',
        label: 'Lal Dukaan',
        actionVerb: 'Buy Mithai Packet',
        position: new THREE.Vector3(redShopInt.x, redShopInt.y, redShopInt.z),
        radius: redShopInt.radius,
        icon: 'sweet',
        onInteract(ctx) {
          ctx.giveItem('sweet');
          ctx.playSound('sweet');
          ctx.triggerKidAction('pickup');
          ctx.showToast('Shopkeeper', 'Fresh cardamom mithai packet for you, beta!');
        },
      },
    ];

    return { group, interactables, disposables };
  }

  private buildMainShellAndFacade(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const { width, depth, height, frontZ, door } = WORLD_LAYOUT.redShop;
    const halfW = width * 0.5; // 4.6
    const wallThick = 0.28;

    const facadeFrontMat = this.materials.createGouache('red-shop-facade-mat', {
      map: this.materials.textures.getRedShopFacade(),
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.018,
      roughness: 0.94,
      shadowTint: PALETTE.redShadow,
      shadowStrength: 0.62,
      flatShading: false,
    });

    const redPlasterMat = this.materials.createGouache('red-shop-plaster-mat', {
      map: this.materials.textures.getRedPlaster(1, 1),
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.016,
      roughness: 0.95,
      shadowTint: PALETTE.redShadow,
      shadowStrength: 0.62,
    });

    const darkRearWindowMat = this.materials.createGouache('red-shop-rear-win', {
      color: PALETTE.bgWindowDark,
      roughness: 0.92,
      shadowTint: '#0e1319',
      shadowStrength: 0.7,
    });

    const copingMat = this.materials.createGouache('red-shop-coping', {
      color: '#d89b72',
      roughness: 0.95,
      shadowTint: '#6c281e',
      shadowStrength: 0.55,
    });

    const wallGroup = new THREE.Group();
    wallGroup.name = 'RedShopMasonry';

    // Front wall around the real recessed doorway hole
    const leftPier = createFacadeSection(
      -halfW, door.minX, 0, height, frontZ - wallThick, frontZ, facadeFrontMat, redPlasterMat, disposables,
    );
    const rightPier = createFacadeSection(
      door.maxX, halfW, 0, height, frontZ - wallThick, frontZ, facadeFrontMat, redPlasterMat, disposables,
    );
    const headerWall = createFacadeSection(
      door.minX, door.maxX, door.topY, height, frontZ - wallThick, frontZ, facadeFrontMat, redPlasterMat, disposables,
    );
    const thresholdWall = createFacadeSection(
      door.minX, door.maxX, 0, door.bottomY, frontZ - wallThick, frontZ, facadeFrontMat, redPlasterMat, disposables,
    );
    wallGroup.add(leftPier, rightPier, headerWall, thresholdWall);

    // Side & rear masonry shell enclosing interior cleanly (z: -5.4..-0.28)
    const sideDepth = depth - wallThick;
    const sideGeo = new THREE.BoxGeometry(wallThick, height, sideDepth);
    disposables.push(sideGeo);

    const leftWall = new THREE.Mesh(sideGeo, redPlasterMat);
    leftWall.position.set(-halfW + wallThick * 0.5, height * 0.5, -wallThick - sideDepth * 0.5);
    const rightWall = new THREE.Mesh(sideGeo, redPlasterMat);
    rightWall.position.set(halfW - wallThick * 0.5, height * 0.5, -wallThick - sideDepth * 0.5);

    const rearGeo = new THREE.BoxGeometry(width - wallThick * 2, height, wallThick);
    disposables.push(rearGeo);
    const rearWall = new THREE.Mesh(rearGeo, redPlasterMat);
    rearWall.position.set(0, height * 0.5, -depth + wallThick * 0.5);

    // Recessed roof slab inside parapet rim
    const roofSlabGeo = new THREE.BoxGeometry(width - wallThick * 1.6, 0.24, depth - wallThick * 1.6);
    disposables.push(roofSlabGeo);
    const roofSlabMat = this.materials.createGouache('red-shop-roof-deck', {
      color: '#a36e52',
      roughness: 0.96,
      shadowTint: '#593326',
      shadowStrength: 0.6,
    });
    const roofSlab = new THREE.Mesh(roofSlabGeo, roofSlabMat);
    roofSlab.position.set(0, height - 0.34, -depth * 0.5);

    wallGroup.add(leftWall, rightWall, rearWall, roofSlab);

    // Stepped stone coping rim along top of all 4 parapet walls
    const copingFrontBackGeo = new THREE.BoxGeometry(width + 0.14, 0.13, wallThick + 0.14);
    const copingSideGeo = new THREE.BoxGeometry(wallThick + 0.14, 0.13, depth + 0.14);
    disposables.push(copingFrontBackGeo, copingSideGeo);

    const copingFront = new THREE.Mesh(copingFrontBackGeo, copingMat);
    copingFront.position.set(0, height + 0.065, -wallThick * 0.5);
    const copingBack = new THREE.Mesh(copingFrontBackGeo, copingMat);
    copingBack.position.set(0, height + 0.065, -depth + wallThick * 0.5);
    const copingLeft = new THREE.Mesh(copingSideGeo, copingMat);
    copingLeft.position.set(-halfW + wallThick * 0.5, height + 0.065, -depth * 0.5);
    const copingRight = new THREE.Mesh(copingSideGeo, copingMat);
    copingRight.position.set(halfW - wallThick * 0.5, height + 0.065, -depth * 0.5);
    wallGroup.add(copingFront, copingBack, copingLeft, copingRight);

    // Side & rear architectural details for finished 360° Diorama views (kept clear of +Z facade bricks)
    const sideBandGeo = new THREE.BoxGeometry(0.08, 0.1, sideDepth + 0.1);
    const rearBandGeo = new THREE.BoxGeometry(width + 0.12, 0.1, 0.08);
    disposables.push(sideBandGeo, rearBandGeo);
    const leftBand = new THREE.Mesh(sideBandGeo, redPlasterMat);
    leftBand.position.set(-halfW - 0.02, height - 0.42, -wallThick - sideDepth * 0.5);
    const rightBand = new THREE.Mesh(sideBandGeo, redPlasterMat);
    rightBand.position.set(halfW + 0.02, height - 0.42, -wallThick - sideDepth * 0.5);
    const rearBand = new THREE.Mesh(rearBandGeo, redPlasterMat);
    rearBand.position.set(0, height - 0.42, -depth - 0.02);
    wallGroup.add(leftBand, rightBand, rearBand);

    // Small rear shuttered ventilation window & sill ledge
    const rearWinGeo = new THREE.BoxGeometry(0.95, 0.65, 0.12);
    const rearSillGeo = new THREE.BoxGeometry(1.12, 0.08, 0.22);
    disposables.push(rearWinGeo, rearSillGeo);
    const rearWin = new THREE.Mesh(rearWinGeo, darkRearWindowMat);
    rearWin.position.set(-1.35, 3.05, -depth - 0.01);
    const rearSill = new THREE.Mesh(rearSillGeo, copingMat);
    rearSill.position.set(-1.35, 2.68, -depth - 0.06);
    wallGroup.add(rearWin, rearSill);

    // Rainwater downspout pipe tucked on far right-rear corner
    const pipeMat = this.materials.createGouache('iron-pipe-mat', {
      color: '#323840',
      roughness: 0.72,
      metalness: 0.25,
      shadowTint: '#171c24',
      shadowStrength: 0.65,
    });
    const pipeGeo = new THREE.CylinderGeometry(0.045, 0.045, height - 0.2, 8);
    const pipeClampGeo = new THREE.TorusGeometry(0.056, 0.014, 6, 8);
    disposables.push(pipeGeo, pipeClampGeo);
    const pipe = new THREE.Mesh(pipeGeo, pipeMat);
    pipe.position.set(halfW + 0.05, height * 0.5 + 0.08, -depth + 0.38);
    wallGroup.add(pipe);
    for (const cy of [1.1, 2.6, 4.0]) {
      const clamp = new THREE.Mesh(pipeClampGeo, pipeMat);
      clamp.rotation.x = Math.PI / 2;
      clamp.position.set(halfW + 0.05, cy, -depth + 0.38);
      wallGroup.add(clamp);
    }

    // Small rear wooden crate resting near the back corner for diorama richness
    const crateGeo = new THREE.BoxGeometry(0.68, 0.52, 0.56);
    disposables.push(crateGeo);
    const crateMat = this.materials.createGouache('rear-crate-mat', {
      map: this.materials.textures.getWood('shop-crate', PALETTE.stallWoodLit, PALETTE.stallWoodDark),
      roughness: 0.92,
      shadowTint: PALETTE.cartWoodDark,
      shadowStrength: 0.6,
    });
    const crate = new THREE.Mesh(crateGeo, crateMat);
    crate.position.set(3.25, 0.26, -depth - 0.36);
    crate.rotation.y = 0.14;
    wallGroup.add(crate);

    applyShadows(wallGroup, true, true);
    group.add(wallGroup);
  }

  private buildProtrudingBricks(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const brickGroup = new THREE.Group();
    brickGroup.name = 'ExposedBricks3D';

    const rand = mulberry32(1301);
    const brickGeo = new THREE.BoxGeometry(1, 1, 1);
    disposables.push(brickGeo);

    const brickMat = this.materials.createGouache('exposed-brick-mat', {
      color: '#ffffff',
      roughness: 0.95,
      shadowTint: PALETTE.redBrickMortar,
      shadowStrength: 0.6,
    });

    interface BrickSpec {
      x: number;
      y: number;
      w: number;
      h: number;
      d: number;
    }

    const specs: BrickSpec[] = [];
    const shopHalfW = WORLD_LAYOUT.redShop.width * 0.5;
    const shopH = WORLD_LAYOUT.redShop.height;

    const addPatch = (px: number, py: number, pw: number, ph: number, cols: number, rows: number) => {
      // Convert procedural facade canvas coords (1024x512) directly into world X, Y
      const wx0 = (px / 1024) * WORLD_LAYOUT.redShop.width - shopHalfW;
      const wx1 = ((px + pw) / 1024) * WORLD_LAYOUT.redShop.width - shopHalfW;
      const wyTop = (1 - py / 512) * shopH;
      const wyBot = (1 - (py + ph) / 512) * shopH;
      const bw = (wx1 - wx0) / cols;
      const bh = (wyTop - wyBot) / rows;
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (bw * 0.42);
        for (let c = -1; c <= cols; c++) {
          const bx0 = Math.max(wx0, wx0 + c * bw + offset + 0.01);
          const bx1 = Math.min(wx1, wx0 + (c + 1) * bw + offset - 0.01);
          if (bx1 - bx0 < 0.04) continue;
          if (rand() < 0.34) continue;
          specs.push({
            x: (bx0 + bx1) * 0.5,
            y: wyBot + (r + 0.5) * bh,
            w: bx1 - bx0,
            h: bh * 0.72,
            d: 0.012 + rand() * 0.014,
          });
        }
      }
    };

    // Match the iconic exposed sandstone patches in ProceduralTextures.getRedShopFacade()
    addPatch(18, 22, 118, 76, 5, 4);     // Top-left corner
    addPatch(195, 58, 74, 22, 4, 1);     // Upper-left parapet strip
    addPatch(488, 44, 34, 62, 2, 4);     // Center-top niche
    addPatch(838, 175, 110, 62, 4, 3);   // Right-edge stepped column upper
    addPatch(868, 236, 98, 116, 4, 6);   // Right-edge stepped column mid
    addPatch(815, 354, 134, 48, 5, 2);   // Right-edge stepped column lower
    addPatch(736, 398, 92, 46, 4, 2);    // Stepped down-left brick cluster
    addPatch(688, 442, 68, 44, 3, 2);    // Lowest brick chip patch near plinth

    const inst = new THREE.InstancedMesh(brickGeo, brickMat, specs.length);
    inst.castShadow = true;
    inst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    const palette = [PALETTE.redBrickPatch, '#c98860', '#e3ad80', PALETTE.redBrickDark];

    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      dummy.position.set(s.x, s.y, s.d * 0.5 - 0.002);
      dummy.rotation.set(0, 0, (rand() - 0.5) * 0.025);
      dummy.scale.set(s.w, s.h, s.d);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);

      col.set(palette[Math.floor(rand() * palette.length)]);
      inst.setColorAt(i, col);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    brickGroup.add(inst);

    group.add(brickGroup);
  }

  private buildPlinthAndSteps(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const plinthGroup = new THREE.Group();
    plinthGroup.name = 'RedShopPlinthAndSteps';

    const { width, plinthHeight, plinthDepth, door } = WORLD_LAYOUT.redShop;

    const plinthMat = this.materials.createGouache('shop-plinth-mat', {
      color: '#a9856a',
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.015,
      roughness: 0.96,
      shadowTint: PALETTE.stepEdgeBlue,
      shadowStrength: 0.58,
    });
    const blueEdgeMat = this.materials.createGouache('step-edge-blue', {
      color: PALETTE.stepEdgeBlue,
      roughness: 0.94,
      shadowTint: PALETTE.streetDeepShadow,
      shadowStrength: 0.65,
    });
    const redLipMat = this.materials.createGouache('step-edge-red', {
      color: PALETTE.stepRedLip,
      roughness: 0.92,
      shadowTint: PALETTE.redShadow,
      shadowStrength: 0.6,
    });

    // Main concrete plinth curb running full shop width
    const curbGeo = new THREE.BoxGeometry(width + 0.04, plinthHeight, plinthDepth);
    disposables.push(curbGeo);
    const curb = new THREE.Mesh(curbGeo, plinthMat);
    curb.position.set(0, plinthHeight * 0.5, plinthDepth * 0.5);
    plinthGroup.add(curb);

    // Subtle worn cool blue-slate front riser trim along curb
    const trimGeo = new THREE.BoxGeometry(width + 0.06, 0.045, 0.032);
    disposables.push(trimGeo);
    const curbTrim = new THREE.Mesh(trimGeo, blueEdgeMat);
    curbTrim.position.set(0, 0.045, plinthDepth + 0.008);
    plinthGroup.add(curbTrim);

    // Step 1 landing pad right beneath doorway & elder/jerrycan (y: 0..0.14, z: 0.68..1.08)
    const doorW = door.maxX - door.minX;
    const doorCX = (door.minX + door.maxX) * 0.5;
    const step1Geo = new THREE.BoxGeometry(doorW + 0.36, plinthHeight, 0.42);
    const step1RiserGeo = new THREE.BoxGeometry(doorW + 0.38, plinthHeight * 0.58, 0.035);
    disposables.push(step1Geo, step1RiserGeo);

    const step1 = new THREE.Mesh(step1Geo, plinthMat);
    step1.position.set(doorCX, plinthHeight * 0.5, plinthDepth + 0.2);
    const step1Riser = new THREE.Mesh(step1RiserGeo, blueEdgeMat);
    step1Riser.position.set(doorCX, plinthHeight * 0.3, plinthDepth + 0.415);
    plinthGroup.add(step1, step1Riser);

    // Step 2 stone threshold rising from y=0.14 up to doorway floor y=0.30
    const step2H = door.bottomY - plinthHeight; // 0.16
    const step2Geo = new THREE.BoxGeometry(doorW + 0.18, step2H, 0.4);
    const step2RedLipGeo = new THREE.BoxGeometry(doorW + 0.2, 0.038, 0.055);
    const step2BlueTrimGeo = new THREE.BoxGeometry(doorW + 0.2, 0.055, 0.032);
    disposables.push(step2Geo, step2RedLipGeo, step2BlueTrimGeo);

    const step2 = new THREE.Mesh(step2Geo, plinthMat);
    step2.position.set(doorCX, plinthHeight + step2H * 0.5, 0.18);
    const step2RedLip = new THREE.Mesh(step2RedLipGeo, redLipMat);
    step2RedLip.position.set(doorCX, door.bottomY - 0.015, 0.375);
    const step2BlueTrim = new THREE.Mesh(step2BlueTrimGeo, blueEdgeMat);
    step2BlueTrim.position.set(doorCX, plinthHeight + 0.04, 0.382);
    plinthGroup.add(step2, step2RedLip, step2BlueTrim);

    applyShadows(plinthGroup, true, true);
    group.add(plinthGroup);
  }

  private buildDoorFrameAndShutter(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const frameGroup = new THREE.Group();
    frameGroup.name = 'DoorFrameAndShutter';

    const { door } = WORLD_LAYOUT.redShop;
    const doorW = door.maxX - door.minX;
    const doorH = door.topY - door.bottomY;
    const doorCX = (door.minX + door.maxX) * 0.5;

    const lintelMat = this.materials.createGouache('door-lintel-blue', {
      color: PALETTE.doorLintelBlue,
      roughness: 0.78,
      metalness: 0.14,
      shadowTint: PALETTE.shopInteriorDeep,
      shadowStrength: 0.65,
    });
    const tealFrameMat = this.materials.createGouache('door-frame-teal', {
      color: PALETTE.doorFrameTeal,
      roughness: 0.72,
      metalness: 0.2,
      shadowTint: PALETTE.shopInteriorDeep,
      shadowStrength: 0.7,
    });
    const shutterMat = this.materials.createGouache('door-shutter-mat', {
      color: '#254a5e',
      roughness: 0.65,
      metalness: 0.28,
      shadowTint: PALETTE.shopInteriorDeep,
      shadowStrength: 0.72,
    });

    // Steel lintel header beam above the doorway
    const lintelGeo = new THREE.BoxGeometry(doorW + 0.36, 0.19, 0.34);
    disposables.push(lintelGeo);
    const lintel = new THREE.Mesh(lintelGeo, lintelMat);
    lintel.position.set(doorCX, door.topY + 0.095, -0.09);
    frameGroup.add(lintel);

    // Side shutter channel jambs
    const jambGeo = new THREE.BoxGeometry(0.11, doorH, 0.25);
    disposables.push(jambGeo);
    const leftJamb = new THREE.Mesh(jambGeo, tealFrameMat);
    leftJamb.position.set(door.minX + 0.055, door.bottomY + doorH * 0.5, -0.065);
    const rightJamb = new THREE.Mesh(jambGeo, tealFrameMat);
    rightJamb.position.set(door.maxX - 0.055, door.bottomY + doorH * 0.5, -0.065);
    frameGroup.add(leftJamb, rightJamb);

    // Half-raised corrugated roll-up shutter peeking at the top of the doorway
    const shutterW = doorW - 0.22;
    const slatCount = 8;
    const shutterTop = door.topY - 0.01;
    const shutterBottom = door.topY - 0.53;
    const slatH = (shutterTop - shutterBottom) / slatCount;

    const slatGeo = new THREE.BoxGeometry(shutterW, slatH * 0.88, 0.045);
    disposables.push(slatGeo);
    for (let i = 0; i < slatCount; i++) {
      const slat = new THREE.Mesh(slatGeo, i % 2 === 0 ? shutterMat : tealFrameMat);
      const zWobble = i % 2 === 0 ? -0.11 : -0.132;
      slat.position.set(doorCX, shutterTop - (i + 0.5) * slatH, zWobble);
      frameGroup.add(slat);
    }

    // Bottom shutter pull bar & two lock handles
    const barGeo = new THREE.BoxGeometry(shutterW + 0.02, 0.055, 0.065);
    const handleGeo = new THREE.BoxGeometry(0.14, 0.045, 0.04);
    disposables.push(barGeo, handleGeo);
    const pullBar = new THREE.Mesh(barGeo, lintelMat);
    pullBar.position.set(doorCX, shutterBottom - 0.01, -0.105);
    frameGroup.add(pullBar);
    for (const hx of [doorCX - 0.9, doorCX + 0.9]) {
      const handle = new THREE.Mesh(handleGeo, tealFrameMat);
      handle.position.set(hx, shutterBottom - 0.025, -0.062);
      frameGroup.add(handle);
    }

    // Cylindrical rolled shutter drum tucked just inside the lintel
    const drumGeo = new THREE.CylinderGeometry(0.15, 0.15, shutterW, 12);
    drumGeo.rotateZ(Math.PI / 2);
    disposables.push(drumGeo);
    const drum = new THREE.Mesh(drumGeo, tealFrameMat);
    drum.position.set(doorCX, door.topY + 0.02, -0.34);
    frameGroup.add(drum);

    applyShadows(frameGroup, true, true);
    group.add(frameGroup);
  }

  private buildShopInterior(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const interior = new THREE.Group();
    interior.name = 'ShopInterior';

    const { door } = WORLD_LAYOUT.redShop;
    const minX = -3.45;
    const maxX = 0.95;
    const innerW = maxX - minX; // 4.4
    const innerCX = (minX + maxX) * 0.5; // -1.25
    const backZ = -door.recessDepth; // -3.6
    const frontInnerZ = -0.27;
    const innerD = frontInnerZ - backZ; // 3.33
    const innerCZ = (backZ + frontInnerZ) * 0.5;
    const floorY = door.bottomY; // 0.30
    const ceilY = 3.25;
    const innerH = ceilY - floorY;

    const deepWallMat = this.materials.createGouache('shop-interior-deep', {
      color: PALETTE.shopInteriorDeep,
      roughness: 0.98,
      shadowTint: '#040b0e',
      shadowStrength: 0.8,
      side: THREE.DoubleSide,
    });
    const midWallMat = this.materials.createGouache('shop-interior-mid', {
      color: PALETTE.shopInteriorMid,
      roughness: 0.96,
      shadowTint: PALETTE.shopInteriorDeep,
      shadowStrength: 0.75,
    });
    const shelfWoodMat = this.materials.createGouache('shop-shelf-wood', {
      color: PALETTE.shopShelfWood,
      roughness: 0.92,
      shadowTint: PALETTE.shopInteriorDeep,
      shadowStrength: 0.75,
    });
    const counterTopMat = this.materials.createGouache('shop-counter-top', {
      color: '#5a3b24',
      roughness: 0.85,
      shadowTint: '#192228',
      shadowStrength: 0.65,
    });

    // Enclosure planes (strictly inside outer red masonry walls)
    const backPlaneGeo = new THREE.PlaneGeometry(innerW, innerH);
    const sidePlaneGeo = new THREE.PlaneGeometry(innerD, innerH);
    const floorCeilGeo = new THREE.PlaneGeometry(innerW, innerD);
    disposables.push(backPlaneGeo, sidePlaneGeo, floorCeilGeo);

    const backWall = new THREE.Mesh(backPlaneGeo, deepWallMat);
    backWall.position.set(innerCX, floorY + innerH * 0.5, backZ);

    const leftInner = new THREE.Mesh(sidePlaneGeo, midWallMat);
    leftInner.rotation.y = Math.PI / 2;
    leftInner.position.set(minX, floorY + innerH * 0.5, innerCZ);

    const rightInner = new THREE.Mesh(sidePlaneGeo, midWallMat);
    rightInner.rotation.y = -Math.PI / 2;
    rightInner.position.set(maxX, floorY + innerH * 0.5, innerCZ);

    const floorMesh = new THREE.Mesh(floorCeilGeo, midWallMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(innerCX, floorY, innerCZ);
    floorMesh.receiveShadow = true;

    const ceilMesh = new THREE.Mesh(floorCeilGeo, deepWallMat);
    ceilMesh.rotation.x = Math.PI / 2;
    ceilMesh.position.set(innerCX, ceilY, innerCZ);

    interior.add(backWall, leftInner, rightInner, floorMesh, ceilMesh);

    // Dark wooden shop counter at z = -1.65 (matching red-shop-interior collider)
    const counterGeo = new THREE.BoxGeometry(3.02, 0.86, 0.56);
    const counterTopGeo = new THREE.BoxGeometry(3.08, 0.05, 0.62);
    disposables.push(counterGeo, counterTopGeo);
    const counter = new THREE.Mesh(counterGeo, shelfWoodMat);
    counter.position.set(-1.25, floorY + 0.43, -1.65);
    const counterTop = new THREE.Mesh(counterTopGeo, counterTopMat);
    counterTop.position.set(-1.25, floorY + 0.885, -1.65);
    interior.add(counter, counterTop);

    // Small glass mithai tray + tin canisters on top of the counter
    const displayBoxGeo = new THREE.BoxGeometry(0.68, 0.24, 0.36);
    const glassMat = this.materials.createGouache('mithai-case-glass', {
      color: '#a8c2cc',
      roughness: 0.22,
      metalness: 0.1,
      transparent: true,
      opacity: 0.45,
      shadowTint: PALETTE.shopInteriorMid,
      shadowStrength: 0.4,
    });
    const sweetsMat = this.materials.createGouache('mithai-inside', {
      color: '#e6a84a',
      roughness: 0.78,
      shadowTint: '#8a4c26',
      shadowStrength: 0.4,
    });
    const mithaiBaseGeo = new THREE.BoxGeometry(0.6, 0.09, 0.28);
    disposables.push(displayBoxGeo, mithaiBaseGeo);
    const mithaiTray = new THREE.Mesh(mithaiBaseGeo, sweetsMat);
    mithaiTray.position.set(-1.72, floorY + 0.96, -1.62);
    const mithaiCase = new THREE.Mesh(displayBoxGeo, glassMat);
    mithaiCase.position.set(-1.72, floorY + 1.03, -1.62);
    interior.add(mithaiTray, mithaiCase);

    // Wooden shelves on back wall & both interior side walls
    const backShelfGeo = new THREE.BoxGeometry(innerW - 0.18, 0.06, 0.38);
    const sideShelfGeo = new THREE.BoxGeometry(0.36, 0.06, 2.2);
    disposables.push(backShelfGeo, sideShelfGeo);

    const shelfHeights = [0.92, 1.48, 2.02, 2.54];
    for (const sy of shelfHeights) {
      const bShelf = new THREE.Mesh(backShelfGeo, shelfWoodMat);
      bShelf.position.set(innerCX, sy, backZ + 0.22);
      interior.add(bShelf);

      if (sy <= 2.15) {
        const lShelf = new THREE.Mesh(sideShelfGeo, shelfWoodMat);
        lShelf.position.set(minX + 0.2, sy, -2.0);
        const rShelf = new THREE.Mesh(sideShelfGeo, shelfWoodMat);
        rShelf.position.set(maxX - 0.2, sy, -2.0);
        interior.add(lShelf, rShelf);
      }
    }

    // Colorful grocery boxes, oil tins & glass jars instanced cleanly onto the shelves
    const rand = mulberry32(2042);
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const jarGeo = new THREE.CylinderGeometry(0.075, 0.078, 0.22, 8);
    disposables.push(boxGeo, jarGeo);

    const itemMat = this.materials.createGouache('shop-goods-mat', {
      color: '#ffffff',
      roughness: 0.78,
      shadowTint: PALETTE.shopInteriorDeep,
      shadowStrength: 0.55,
    });
    const jarMat = this.materials.createGouache('shop-jar-mat', {
      color: '#ffffff',
      roughness: 0.38,
      metalness: 0.08,
      shadowTint: PALETTE.shopInteriorDeep,
      shadowStrength: 0.45,
    });

    const boxMatrices: THREE.Matrix4[] = [];
    const boxColors: string[] = [];
    const jarMatrices: THREE.Matrix4[] = [];
    const jarColors: string[] = [];
    const goodsPalette = ['#7d4232', '#946d34', '#2c4f59', '#7d5b3e', '#948066', '#4a5d34', '#693c42'];
    const jarPalette = ['#8f6938', '#75382e', '#9e8954', '#3b572e', '#754d38'];
    const dummy = new THREE.Object3D();

    // Populate back shelves
    for (const sy of shelfHeights) {
      let cx = minX + 0.35;
      while (cx < maxX - 0.35) {
        if (rand() < 0.32) {
          const hScale = 0.8 + rand() * 0.45;
          dummy.position.set(cx, sy + 0.03 + 0.11 * hScale, backZ + 0.24 + (rand() - 0.5) * 0.06);
          dummy.rotation.set(0, rand() * Math.PI, 0);
          dummy.scale.set(1, hScale, 1);
          dummy.updateMatrix();
          jarMatrices.push(dummy.matrix.clone());
          jarColors.push(jarPalette[Math.floor(rand() * jarPalette.length)]);
          cx += 0.22 + rand() * 0.08;
        } else {
          const bw = 0.18 + rand() * 0.22;
          const bh = 0.2 + rand() * 0.22;
          const bd = 0.16 + rand() * 0.1;
          dummy.position.set(cx + bw * 0.5, sy + 0.03 + bh * 0.5, backZ + 0.22 + (rand() - 0.5) * 0.05);
          dummy.rotation.set(0, (rand() - 0.5) * 0.18, 0);
          dummy.scale.set(bw, bh, bd);
          dummy.updateMatrix();
          boxMatrices.push(dummy.matrix.clone());
          boxColors.push(goodsPalette[Math.floor(rand() * goodsPalette.length)]);
          cx += bw + 0.05 + rand() * 0.09;
        }
      }
    }

    // Populate side shelves visible inside doorway framing
    for (const sideX of [minX + 0.22, maxX - 0.22]) {
      for (const sy of [0.92, 1.48, 2.02]) {
        for (let cz = -2.8; cz <= -1.0; cz += 0.36) {
          const bw = 0.18;
          const bh = 0.2 + rand() * 0.18;
          const bd = 0.18 + rand() * 0.12;
          dummy.position.set(sideX, sy + 0.03 + bh * 0.5, cz + (rand() - 0.5) * 0.06);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(bw, bh, bd);
          dummy.updateMatrix();
          boxMatrices.push(dummy.matrix.clone());
          boxColors.push(goodsPalette[Math.floor(rand() * goodsPalette.length)]);
        }
      }
    }

    const col = new THREE.Color();
    const boxInst = new THREE.InstancedMesh(boxGeo, itemMat, boxMatrices.length);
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

    // Countertop tin & jars (use dedicated tinted materials so they aren't white instanced base color)
    const topJarHexes = ['#d99848', '#b8402e', '#527e3a'];
    for (let i = 0; i < topJarHexes.length; i++) {
      const topJarMat = this.materials.createGouache(`shop-top-jar-${i}`, {
        color: topJarHexes[i],
        roughness: 0.38,
        metalness: 0.08,
        shadowTint: PALETTE.shopInteriorDeep,
        shadowStrength: 0.45,
      });
      const topJar = new THREE.Mesh(jarGeo, topJarMat);
      topJar.position.set(-0.62 + i * 0.24, floorY + 1.02, -1.58);
      topJar.scale.set(0.9, 0.95 + (i % 2) * 0.2, 0.9);
      interior.add(topJar);
    }

    // Hanging muted kirana snack sachets ("ladi") flanking just inside the doorway
    const sachetColors = ['#9c7b32', '#8e3d30', '#2b5f68', '#915435', '#7d4455'];
    const sachetGeo = new THREE.BoxGeometry(0.14, 0.17, 0.032);
    const stringGeo = new THREE.CylinderGeometry(0.006, 0.006, 1.0, 5);
    disposables.push(sachetGeo, stringGeo);

    const sachetMats = sachetColors.map((hex, idx) =>
      this.materials.createGouache(`sachet-mat-${idx}`, {
        color: hex,
        roughness: 0.65,
        shadowTint: PALETTE.shopInteriorDeep,
        shadowStrength: 0.52,
      }),
    );
    const stringMat = this.materials.createFlat('sachet-string', '#241b16');

    const ladiPositions: readonly [number, number, number][] = [
      [-2.58, -0.34, 0],
      [-2.38, -0.4, 2],
      [0.06, -0.34, 1],
      [0.2, -0.42, 4],
    ];
    for (const [lx, lz, colorStart] of ladiPositions) {
      const cord = new THREE.Mesh(stringGeo, stringMat);
      cord.position.set(lx, 1.78, lz);
      interior.add(cord);
      for (let s = 0; s < 5; s++) {
        const packet = new THREE.Mesh(sachetGeo, sachetMats[(colorStart + s) % sachetMats.length]);
        packet.position.set(lx, 2.16 - s * 0.2, lz);
        packet.rotation.y = (s % 2 === 0 ? 1 : -1) * 0.16;
        interior.add(packet);
      }
    }

    // Warm hanging incandescent bulb with subtle cozy PointLight inside dark doorway
    const bulbCordGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.88, 6);
    const bulbShadeGeo = new THREE.ConeGeometry(0.15, 0.09, 10, 1, true);
    const bulbGeo = new THREE.SphereGeometry(0.055, 10, 8);
    disposables.push(bulbCordGeo, bulbShadeGeo, bulbGeo);

    const shadeMat = this.materials.createGouache('lamp-shade-mat', {
      color: '#22333b',
      roughness: 0.62,
      metalness: 0.3,
      side: THREE.DoubleSide,
      shadowTint: '#091014',
      shadowStrength: 0.7,
    });
    const bulbMat = this.materials.createFlat('shop-bulb-emissive', PALETTE.shopBulbGlow);

    const bulbX = -1.25;
    const bulbZ = -1.22;
    const bulbCord = new THREE.Mesh(bulbCordGeo, stringMat);
    bulbCord.position.set(bulbX, ceilY - 0.44, bulbZ);
    const bulbShade = new THREE.Mesh(bulbShadeGeo, shadeMat);
    bulbShade.position.set(bulbX, ceilY - 0.85, bulbZ);
    const bulbSphere = new THREE.Mesh(bulbGeo, bulbMat);
    bulbSphere.position.set(bulbX, ceilY - 0.91, bulbZ);
    interior.add(bulbCord, bulbShade, bulbSphere);

    const bulbLight = new THREE.PointLight(PALETTE.shopBulbGlow, 1.55, 5.2, 2.0);
    bulbLight.position.set(bulbX, ceilY - 0.98, bulbZ);
    bulbLight.castShadow = false;
    interior.add(bulbLight);

    group.add(interior);
  }

  private buildCorrugatedOverhang(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const overhangGroup = new THREE.Group();
    overhangGroup.name = 'CorrugatedOverhang';

    const { minX, maxX, backZ, frontZ, backY, frontY } = WORLD_LAYOUT.redShop.corrugated;
    const width = maxX - minX; // 9.7
    const dz = frontZ - backZ; // 1.94
    const dy = backY - frontY; // 0.42
    const slopeLen = Math.hypot(dz, dy); // 1.985
    const pitchAngle = Math.atan2(dy, dz); // +0.213 rad slopes +Z downward

    const waves = 27;
    const samples = waves * 6;
    const amp = 0.044;
    const thickness = 0.032;

    const shape = new THREE.Shape();
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const x = minX + t * width;
      const y = -Math.cos(t * waves * Math.PI * 2) * amp + thickness * 0.5;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    for (let i = samples; i >= 0; i--) {
      const t = i / samples;
      const x = minX + t * width;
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

    // Align procedural rusted tin ridges cleanly with the 27 extruded sinusoidal waves (18 * 1.5)
    const posAttr = roofGeo.getAttribute('position');
    const uvAttr = roofGeo.getAttribute('uv');
    for (let i = 0; i < posAttr.count; i++) {
      const lx = posAttr.getX(i);
      const lz = posAttr.getZ(i);
      const u = ((lx - minX) / width) * 1.5;
      const v = lz / slopeLen;
      uvAttr.setXY(i, u, v);
    }
    uvAttr.needsUpdate = true;
    roofGeo.computeVertexNormals();
    disposables.push(roofGeo);

    const roofMat = this.materials.createGouache('corrugated-roof-mat', {
      map: this.materials.textures.getCorrugatedRoof(),
      roughness: 0.84,
      metalness: 0.16,
      shadowTint: PALETTE.corrugatedUnder,
      shadowStrength: 0.65,
      flatShading: false,
    });

    const roofMesh = new THREE.Mesh(roofGeo, roofMat);
    roofMesh.position.set(0, backY, backZ);
    roofMesh.rotation.x = pitchAngle;
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;
    overhangGroup.add(roofMesh);

    // Weathered dark wooden rafters & purlins underneath the corrugated tin
    const rafterMat = this.materials.createGouache('rafter-wood-mat', {
      map: this.materials.textures.getWood('rafter', PALETTE.rafterWood, '#2b1b0f'),
      roughness: 0.94,
      shadowTint: PALETTE.corrugatedUnder,
      shadowStrength: 0.72,
    });

    const rafterGeo = new THREE.BoxGeometry(0.11, 0.13, slopeLen - 0.12);
    const purlinGeo = new THREE.BoxGeometry(width - 0.3, 0.08, 0.09);
    const braceGeo = new THREE.BoxGeometry(0.08, 0.09, 0.65);
    disposables.push(rafterGeo, purlinGeo, braceGeo);

    const rafterGroup = new THREE.Group();
    rafterGroup.position.set(0, backY - 0.095, backZ);
    rafterGroup.rotation.x = pitchAngle;

    const rafterXs = [-4.35, -2.9, -1.45, 0.0, 1.45, 2.9, 4.35];
    for (const rx of rafterXs) {
      const rafter = new THREE.Mesh(rafterGeo, rafterMat);
      rafter.position.set(rx, 0, (slopeLen - 0.12) * 0.5);
      rafterGroup.add(rafter);
    }

    for (const pz of [0.55, slopeLen - 0.25]) {
      const purlin = new THREE.Mesh(purlinGeo, rafterMat);
      purlin.position.set(0, -0.08, pz);
      rafterGroup.add(purlin);
    }
    overhangGroup.add(rafterGroup);

    // Angled knee braces tying outer rafters into the vermilion wall
    for (const rx of [-4.35, -1.45, 1.45, 4.35]) {
      const brace = new THREE.Mesh(braceGeo, rafterMat);
      brace.position.set(rx, backY - 0.38, 0.24);
      brace.rotation.x = -0.68;
      overhangGroup.add(brace);
    }

    applyShadows(overhangGroup, true, true);
    group.add(overhangGroup);
  }

  private buildClothAwning(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const awningGroup = new THREE.Group();
    awningGroup.name = 'CreamClothAwning';

    const { minX, maxX, topY, bottomY, frontZ, backZ } = WORLD_LAYOUT.redShop.clothAwning;
    const width = maxX - minX; // 5.3
    const centerX = (minX + maxX) * 0.5; // -0.7

    const segX = 48;
    const segY = 12;
    const geo = new THREE.PlaneGeometry(width, 1, segX, segY);
    const posAttr = geo.getAttribute('position');
    const uvAttr = geo.getAttribute('uv');

    for (let i = 0; i < posAttr.count; i++) {
      const u = uvAttr.getX(i); // 0 left .. 1 right
      const v = uvAttr.getY(i); // 1 top .. 0 bottom
      const drop = 1 - v; // 0 top .. 1 bottom

      const x = minX + u * width;
      // 7 soft vertical fabric pleats intensifying toward the hanging bottom hem
      const pleat = Math.sin(u * 7 * Math.PI * 2);
      const catenarySag = Math.sin(u * Math.PI) * 0.068 * drop;
      const bellyCurve = Math.sin(drop * Math.PI) * 0.075;

      const y = THREE.MathUtils.lerp(topY, bottomY, drop) - catenarySag + pleat * 0.022 * drop;
      const z = THREE.MathUtils.lerp(backZ, frontZ, Math.pow(drop, 0.85)) + bellyCurve + pleat * 0.055 * (0.25 + 0.75 * drop);

      posAttr.setXYZ(i, x - centerX, y, z);
    }
    posAttr.needsUpdate = true;
    geo.computeVertexNormals();
    disposables.push(geo);

    const awningMat = this.materials.createGouache('cream-awning-mat', {
      map: this.materials.textures.getCreamAwning(),
      roughness: 0.96,
      metalness: 0.0,
      shadowTint: PALETTE.creamAwningShadow,
      shadowStrength: 0.62,
      side: THREE.DoubleSide,
      flatShading: false,
    });

    const cloth = new THREE.Mesh(geo, awningMat);
    cloth.position.set(centerX, 0, 0);
    cloth.castShadow = true;
    cloth.receiveShadow = true;
    awningGroup.add(cloth);

    // Thin dark corner support ropes tying the awning hem to the overhang edge
    const ropeMat = this.materials.createGouache('awning-rope-mat', {
      color: PALETTE.ropeDark,
      roughness: 0.95,
      shadowTint: '#1b1410',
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

    // Left & right corner tie ropes up to the front overhang edge
    addRope(new THREE.Vector3(minX + 0.04, bottomY + 0.02, frontZ), new THREE.Vector3(minX - 0.12, 3.24, 1.98));
    addRope(new THREE.Vector3(maxX - 0.04, bottomY + 0.02, frontZ), new THREE.Vector3(maxX + 0.12, 3.24, 1.98));
    // Subtle angled anchor cords back toward shop wall hooks
    addRope(new THREE.Vector3(minX + 0.04, bottomY + 0.02, frontZ), new THREE.Vector3(minX - 0.25, 2.55, 0.02));
    addRope(new THREE.Vector3(maxX - 0.04, bottomY + 0.02, frontZ), new THREE.Vector3(maxX + 0.25, 2.55, 0.02));

    group.add(awningGroup);
  }

  private buildRoofAndSatelliteDish(group: THREE.Group, disposables: { dispose(): void }[]): void {
    const dishGroup = new THREE.Group();
    dishGroup.name = 'RooftopSatelliteDish';

    const poleX = 3.95;
    const poleZ = -0.65;
    const poleMat = this.materials.createGouache('dish-pole-mat', {
      color: '#4e3929',
      roughness: 0.9,
      shadowTint: '#1f1712',
      shadowStrength: 0.7,
    });
    const dishMat = this.materials.createGouache('dish-metal-mat', {
      color: '#d8d3cb',
      roughness: 0.68,
      metalness: 0.2,
      shadowTint: '#596b7c',
      shadowStrength: 0.52,
      side: THREE.DoubleSide,
    });
    const mountMat = this.materials.createGouache('dish-mount-mat', {
      color: '#343b42',
      roughness: 0.7,
      metalness: 0.35,
      shadowTint: '#151b22',
      shadowStrength: 0.65,
    });

    // Wooden pole grounded firmly onto the roof slab at y = 4.43 rising to y = 5.65
    const poleH = 1.25;
    const poleGeo = new THREE.CylinderGeometry(0.036, 0.044, poleH, 8);
    const baseGeo = new THREE.BoxGeometry(0.24, 0.09, 0.24);
    disposables.push(poleGeo, baseGeo);

    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(poleX, 4.43 + poleH * 0.5, poleZ);
    const basePlate = new THREE.Mesh(baseGeo, mountMat);
    basePlate.position.set(poleX, 4.46, poleZ);
    dishGroup.add(pole, basePlate);

    // Parabolic dish via LatheGeometry aimed up-left-front
    const profile: THREE.Vector2[] = [];
    for (let i = 0; i <= 10; i++) {
      const r = (i / 10) * 0.44;
      const y = r * r * 0.68;
      profile.push(new THREE.Vector2(Math.max(0.005, r), y));
    }
    const dishGeo = new THREE.LatheGeometry(profile, 18);
    const armGeo = new THREE.CylinderGeometry(0.011, 0.013, 0.44, 6);
    const lnbGeo = new THREE.BoxGeometry(0.055, 0.055, 0.08);
    disposables.push(dishGeo, armGeo, lnbGeo);

    const head = new THREE.Group();
    head.position.set(poleX, 5.42, poleZ + 0.04);
    head.rotation.set(0.88, -0.58, 0.1);

    const dish = new THREE.Mesh(dishGeo, dishMat);
    const arm = new THREE.Mesh(armGeo, mountMat);
    arm.position.set(0, 0.21, 0.13);
    arm.rotation.x = -0.35;
    const lnb = new THREE.Mesh(lnbGeo, mountMat);
    lnb.position.set(0, 0.41, 0.05);

    head.add(dish, arm, lnb);
    dishGroup.add(head);

    applyShadows(dishGroup, true, true);
    group.add(dishGroup);
  }
}
