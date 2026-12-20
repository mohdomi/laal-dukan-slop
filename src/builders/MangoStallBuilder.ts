import * as THREE from 'three';
import { applyShadows, PainterlyMaterials } from '../art/PainterlyMaterials';
import { PALETTE } from '../config/palette';
import { WORLD_LAYOUT } from '../config/worldLayout';
import type { Interactable, SceneBuildResult, SceneModule } from '../core/types';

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

export class MangoStallBuilder implements SceneModule {
  public readonly name = 'mango-stall';
  private readonly materials: PainterlyMaterials;

  constructor(materials: PainterlyMaterials) {
    this.materials = materials;
  }

  public build(): SceneBuildResult {
    const cfg = WORLD_LAYOUT.mangoStall;
    const root = new THREE.Group();
    root.name = 'mango-stall-root';

    const disposables: { dispose(): void }[] = [];
    const track = <T extends { dispose(): void }>(obj: T): T => {
      disposables.push(obj);
      return obj;
    };

    const woodMap = this.materials.textures.getWood('stall-wood', PALETTE.stallWoodLit, PALETTE.stallWoodDark);
    const woodMat = this.materials.createGouache('stall-wood-lit', {
      map: woodMap,
      roughness: 0.9,
      shadowTint: PALETTE.stallWoodDark,
      shadowStrength: 0.54,
    });
    const woodDarkMat = this.materials.createGouache('stall-wood-dark', {
      color: PALETTE.stallWoodDark,
      roughness: 0.94,
      shadowTint: '#24140b',
      shadowStrength: 0.62,
    });
    const bambooMat = this.materials.createGouache('stall-bamboo', {
      color: PALETTE.bambooPole,
      roughness: 0.88,
      shadowTint: '#2f2014',
      shadowStrength: 0.58,
    });
    const tarpMat = this.materials.createGouache('mango-tarp-red', {
      color: PALETTE.mangoTarpRed,
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.012,
      roughness: 0.86,
      side: THREE.DoubleSide,
      shadowTint: PALETTE.mangoTarpShadow,
      shadowStrength: 0.62,
    });
    const clothTanMat = this.materials.createGouache('stall-cloth-tan', {
      color: PALETTE.creamAwningMid,
      roughness: 0.96,
      side: THREE.DoubleSide,
      shadowTint: PALETTE.creamAwningShadow,
      shadowStrength: 0.55,
    });
    const hangingClothMat = this.materials.createGouache('stall-hanging-cloth', {
      color: PALETTE.hangingCloth,
      map: this.materials.textures.getBurlap(),
      roughness: 0.97,
      side: THREE.DoubleSide,
      shadowTint: '#362d28',
      shadowStrength: 0.58,
    });
    const bucketMat = this.materials.createGouache('stall-bucket-blue', {
      color: PALETTE.bucketBlue,
      roughness: 0.52,
      metalness: 0.08,
      side: THREE.DoubleSide,
      shadowTint: PALETTE.streetMidShadow,
      shadowStrength: 0.56,
    });
    const ropeMat = this.materials.createGouache('stall-rope', {
      color: PALETTE.ropeDark,
      roughness: 0.95,
      shadowTint: '#1b130d',
      shadowStrength: 0.6,
    });
    const wireMat = this.materials.createGouache('stall-wire', {
      color: '#4c5258',
      roughness: 0.45,
      metalness: 0.65,
    });
    const mangoGoldMat = this.materials.createGouache('mango-gold', {
      color: PALETTE.mangoGold,
      roughness: 0.62,
      flatShading: false,
      shadowTint: '#9c4e18',
      shadowStrength: 0.48,
    });
    const mangoAmberMat = this.materials.createGouache('mango-amber', {
      color: PALETTE.mangoAmber,
      roughness: 0.64,
      flatShading: false,
      shadowTint: '#7a3114',
      shadowStrength: 0.5,
    });
    const mangoBlushMat = this.materials.createGouache('mango-blush', {
      color: '#e66c2c',
      roughness: 0.64,
      flatShading: false,
      shadowTint: '#6e1e15',
      shadowStrength: 0.52,
    });
    const mangoGreenMat = this.materials.createGouache('mango-green', {
      color: PALETTE.mangoGreen,
      roughness: 0.72,
      flatShading: false,
      shadowTint: '#2b3a16',
      shadowStrength: 0.52,
    });
    const stemMat = this.materials.createGouache('mango-stem', {
      color: '#3c2a18',
      roughness: 0.9,
    });
    const leafLinerMat = this.materials.createGouache('mango-leaf-liner', {
      color: PALETTE.bananaMid,
      roughness: 0.88,
      side: THREE.DoubleSide,
      shadowTint: PALETTE.bananaDark,
      shadowStrength: 0.55,
    });

    // ------------------------------------------------------------------
    // 1. SLATTED WOODEN STALL TABLE (all legs flush on y = 0)
    // ------------------------------------------------------------------
    const tableGroup = new THREE.Group();
    tableGroup.name = 'mango-stall-table';
    const cx = cfg.centerX;
    const cz = cfg.centerZ;
    const w = cfg.width;
    const d = cfg.depth;
    const topY = cfg.counterY; // 0.88

    const legH = topY - 0.032; // 0.848
    const legGeo = track(new THREE.BoxGeometry(0.082, legH, 0.082));
    const legPositions: [number, number][] = [
      [cx - w * 0.5 + 0.075, cz - d * 0.5 + 0.075],
      [cx + w * 0.5 - 0.075, cz - d * 0.5 + 0.075],
      [cx - w * 0.5 + 0.075, cz + d * 0.5 - 0.075],
      [cx + w * 0.5 - 0.075, cz + d * 0.5 - 0.075],
      [cx, cz - d * 0.5 + 0.075],
      [cx, cz + d * 0.5 - 0.075],
    ];
    for (const [lx, lz] of legPositions) {
      const leg = new THREE.Mesh(legGeo, woodDarkMat);
      leg.position.set(lx, legH * 0.5, lz);
      tableGroup.add(leg);
    }

    // Horizontal apron rails below tabletop
    const longApronGeo = track(new THREE.BoxGeometry(w - 0.08, 0.135, 0.036));
    for (const az of [cz - d * 0.5 + 0.075, cz + d * 0.5 - 0.075]) {
      const rail = new THREE.Mesh(longApronGeo, woodMat);
      rail.position.set(cx, legH - 0.08, az);
      tableGroup.add(rail);
    }
    const shortApronGeo = track(new THREE.BoxGeometry(0.036, 0.135, d - 0.12));
    for (const ax of [cx - w * 0.5 + 0.075, cx + w * 0.5 - 0.075]) {
      const rail = new THREE.Mesh(shortApronGeo, woodMat);
      rail.position.set(ax, legH - 0.08, cz);
      tableGroup.add(rail);
    }

    // Side & front lower stretcher rails
    const shortStretchGeo = track(new THREE.BoxGeometry(0.044, 0.048, d - 0.14));
    for (const ax of [cx - w * 0.5 + 0.075, cx, cx + w * 0.5 - 0.075]) {
      const st = new THREE.Mesh(shortStretchGeo, woodDarkMat);
      st.position.set(ax, 0.25, cz);
      tableGroup.add(st);
    }

    // Slatted lower shelf at top y = 0.28 spanning right 65% (leaving left open for the blue bucket on ground!)
    const shelfW = w * 0.63;
    const shelfCenterX = cx + w * 0.5 - shelfW * 0.5 - 0.075;
    const shelfSlatGeo = track(new THREE.BoxGeometry(shelfW, 0.026, 0.115));
    for (let i = 0; i < 6; i++) {
      const sz = cz - d * 0.5 + 0.125 + (i / 5) * (d - 0.25);
      const slat = new THREE.Mesh(shelfSlatGeo, i % 2 === 0 ? woodMat : woodDarkMat);
      slat.position.set(shelfCenterX, 0.267, sz); // top = 0.280
      tableGroup.add(slat);
    }

    // Cross braces between rear and mid legs for handmade carpenter feel
    const braceGeo = track(new THREE.BoxGeometry(0.036, 0.62, 0.036));
    for (const side of [-1, 1]) {
      const bx = cx + side * (w * 0.5 - 0.075);
      const brace = new THREE.Mesh(braceGeo, woodDarkMat);
      brace.position.set(bx, 0.52, cz);
      brace.rotation.x = 0.85;
      tableGroup.add(brace);
    }

    // Slatted wooden countertop planks (top EXACTLY at y = 0.88)
    const plankCount = 6;
    const plankD = (d - 0.05) / plankCount;
    const plankGeo = track(new THREE.BoxGeometry(w, 0.032, plankD - 0.012));
    for (let i = 0; i < plankCount; i++) {
      const pz = cz - d * 0.5 + 0.025 + plankD * (i + 0.5);
      const plank = new THREE.Mesh(plankGeo, i % 2 === 0 ? woodMat : woodDarkMat);
      plank.position.set(cx, topY - 0.016, pz);
      tableGroup.add(plank);
    }

    // Dusty tan draped cloth running over the front edge of the stall table
    const drapeGeo = track(new THREE.PlaneGeometry(1.52, 0.44, 18, 10));
    const dp = drapeGeo.attributes.position;
    for (let i = 0; i < dp.count; i++) {
      const px = dp.getX(i);
      const py = dp.getY(i);
      const wave = Math.sin(px * 9.5) * 0.018 + Math.cos(px * 21) * 0.006;
      if (py > 0.12) {
        // Top portion lies flat over the front countertop planks
        const t = (py - 0.12) / 0.1;
        dp.setY(i, 0.122 + t * 0.004);
        dp.setZ(i, -t * 0.16 + wave * 0.25);
      } else {
        const drop = 0.12 - py;
        dp.setZ(i, wave + drop * 0.03);
        dp.setY(i, py + Math.sin(px * 7.2) * 0.018 * (drop / 0.34));
      }
    }
    drapeGeo.computeVertexNormals();
    const drape = new THREE.Mesh(drapeGeo, clothTanMat);
    drape.position.set(cx + 0.08, topY - 0.118, cz + d * 0.5 + 0.016);
    tableGroup.add(drape);

    // Small slatted wooden crate tucked on the lower shelf (base at y = 0.28)
    const crate = new THREE.Group();
    crate.position.set(cx + 0.62, 0.28, cz + 0.02);
    crate.rotation.y = 0.12;
    const crateW = 0.50;
    const crateD = 0.40;
    const crateH = 0.27;
    const crateBase = new THREE.Mesh(track(new THREE.BoxGeometry(crateW, 0.022, crateD)), woodDarkMat);
    crateBase.position.y = 0.011;
    crate.add(crateBase);
    for (const sx of [-crateW * 0.5 + 0.018, crateW * 0.5 - 0.018]) {
      for (const sz of [-crateD * 0.5 + 0.018, crateD * 0.5 - 0.018]) {
        const post = new THREE.Mesh(track(new THREE.BoxGeometry(0.032, crateH, 0.032)), woodDarkMat);
        post.position.set(sx, crateH * 0.5, sz);
        crate.add(post);
      }
    }
    for (const ry of [0.075, 0.16, 0.24]) {
      for (const sz of [-crateD * 0.5 + 0.01, crateD * 0.5 - 0.01]) {
        const s = new THREE.Mesh(track(new THREE.BoxGeometry(crateW, 0.056, 0.016)), woodMat);
        s.position.set(0, ry, sz);
        crate.add(s);
      }
      for (const sx of [-crateW * 0.5 + 0.01, crateW * 0.5 - 0.01]) {
        const s = new THREE.Mesh(track(new THREE.BoxGeometry(0.016, 0.056, crateD)), woodMat);
        s.position.set(sx, ry, 0);
        crate.add(s);
      }
    }
    tableGroup.add(crate);

    // Muted blue plastic tub/bucket sitting cleanly on y = 0 under the left end of the stall!
    const bucket = new THREE.Group();
    bucket.position.set(cx - 0.78, 0, cz + 0.18);
    const bPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.155, 0.0),
      new THREE.Vector2(0.205, 0.31),
      new THREE.Vector2(0.218, 0.32),
      new THREE.Vector2(0.218, 0.335),
      new THREE.Vector2(0.194, 0.335),
      new THREE.Vector2(0.145, 0.018),
      new THREE.Vector2(0.0, 0.018),
    ];
    bucket.add(new THREE.Mesh(track(new THREE.LatheGeometry(bPts, 18)), bucketMat));
    const bRim = new THREE.Mesh(track(new THREE.TorusGeometry(0.206, 0.012, 6, 20)), bucketMat);
    bRim.rotation.x = Math.PI / 2;
    bRim.position.y = 0.33;
    bucket.add(bRim);
    const handleArch = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.208, 0.006, 5, 16, Math.PI)),
      wireMat,
    );
    handleArch.position.y = 0.31;
    handleArch.rotation.x = 1.15;
    bucket.add(handleArch);
    tableGroup.add(bucket);

    root.add(tableGroup);

    // ------------------------------------------------------------------
    // 2. DISPLAY TRAY + GENEROUS STACKED PYRAMID OF PLUMP MANGOES
    // ------------------------------------------------------------------
    const mangoGroup = new THREE.Group();
    mangoGroup.name = 'mango-display';

    const trayW = 1.92;
    const trayD = 0.78;
    const trayFloorH = 0.022;
    const trayCenterX = cx + 0.06;
    const trayCenterZ = cz;
    const trayFloorTopY = topY + trayFloorH; // 0.902

    const trayFloor = new THREE.Mesh(track(new THREE.BoxGeometry(trayW, trayFloorH, trayD)), woodDarkMat);
    trayFloor.position.set(trayCenterX, topY + trayFloorH * 0.5, trayCenterZ);
    mangoGroup.add(trayFloor);

    const railH = 0.072;
    for (const sz of [trayCenterZ - trayD * 0.5 + 0.018, trayCenterZ + trayD * 0.5 - 0.018]) {
      const r = new THREE.Mesh(track(new THREE.BoxGeometry(trayW, railH, 0.028)), woodMat);
      r.position.set(trayCenterX, topY + railH * 0.5, sz);
      mangoGroup.add(r);
    }
    for (const sx of [trayCenterX - trayW * 0.5 + 0.018, trayCenterX + trayW * 0.5 - 0.018]) {
      const r = new THREE.Mesh(track(new THREE.BoxGeometry(0.028, railH, trayD)), woodMat);
      r.position.set(sx, topY + railH * 0.5, trayCenterZ);
      mangoGroup.add(r);
    }

    // Subtle green banana-leaf lining peeking along tray edges beneath mangoes
    const linerGeo = track(new THREE.BoxGeometry(trayW - 0.08, 0.008, trayD - 0.08));
    const liner = new THREE.Mesh(linerGeo, leafLinerMat);
    liner.position.set(trayCenterX, trayFloorTopY + 0.004, trayCenterZ);
    mangoGroup.add(liner);

    // Sculpted plump Alphonso mango shape (slightly kidney/ovoid tapered curve)
    const mangoGeo = track(new THREE.SphereGeometry(0.072, 12, 10));
    mangoGeo.scale(1.22, 0.88, 0.92);
    const mp = mangoGeo.attributes.position;
    for (let i = 0; i < mp.count; i++) {
      const mx = mp.getX(i);
      const my = mp.getY(i);
      const mz = mp.getZ(i);
      const tipBend = mx > 0 ? Math.pow(mx / 0.09, 2) * 0.018 : 0;
      const taper = mx > 0 ? 1 - (mx / 0.14) * 0.28 : 1.0;
      mp.setY(i, my * taper - tipBend);
      mp.setZ(i, mz * taper);
    }
    mangoGeo.computeVertexNormals();

    const mangoStemGeo = track(new THREE.CylinderGeometry(0.004, 0.006, 0.018, 5));
    const mangoMats = [mangoGoldMat, mangoGoldMat, mangoAmberMat, mangoAmberMat, mangoBlushMat, mangoGreenMat];
    const mRand = mulberry32(2026);

    const addMango = (x: number, y: number, z: number, scale: number, withStem: boolean) => {
      const mat = mangoMats[Math.floor(mRand() * mangoMats.length)];
      const m = new THREE.Mesh(mangoGeo, mat);
      m.position.set(x, y, z);
      m.scale.setScalar(scale);
      m.rotation.set(
        (mRand() - 0.5) * 0.55,
        mRand() * Math.PI * 2,
        (mRand() - 0.5) * 0.55,
      );
      mangoGroup.add(m);
      if (withStem && mRand() > 0.35) {
        const stem = new THREE.Mesh(mangoStemGeo, stemMat);
        stem.position.set(-0.076, 0.018, 0);
        stem.rotation.z = 0.9;
        m.add(stem);
      }
    };

    // 4-tier sculpted mango pyramid nested solidly inside the display tray
    const layerDefs = [
      { cols: 11, rows: 5, spanX: 1.66, spanZ: 0.56, y: trayFloorTopY + 0.064, sMin: 0.94, sMax: 1.08, stem: false },
      { cols: 9, rows: 4, spanX: 1.38, spanZ: 0.42, y: trayFloorTopY + 0.146, sMin: 0.92, sMax: 1.08, stem: false },
      { cols: 7, rows: 3, spanX: 1.06, spanZ: 0.28, y: trayFloorTopY + 0.228, sMin: 0.90, sMax: 1.06, stem: true },
      { cols: 5, rows: 2, spanX: 0.72, spanZ: 0.14, y: trayFloorTopY + 0.304, sMin: 0.92, sMax: 1.08, stem: true },
    ];
    for (const layer of layerDefs) {
      for (let r = 0; r < layer.rows; r++) {
        for (let c = 0; c < layer.cols; c++) {
          const tx = layer.cols > 1 ? c / (layer.cols - 1) - 0.5 : 0;
          const tz = layer.rows > 1 ? r / (layer.rows - 1) - 0.5 : 0;
          const jx = (mRand() - 0.5) * 0.032;
          const jz = (mRand() - 0.5) * 0.03;
          const s = layer.sMin + mRand() * (layer.sMax - layer.sMin);
          addMango(
            trayCenterX + tx * layer.spanX + jx,
            layer.y + (mRand() - 0.5) * 0.012,
            trayCenterZ + tz * layer.spanZ + jz,
            s,
            layer.stem,
          );
        }
      }
    }
    // Crown ridge mangoes along the very top
    for (const rx of [-0.24, -0.07, 0.11, 0.28]) {
      addMango(trayCenterX + rx, trayFloorTopY + 0.368, trayCenterZ + (mRand() - 0.5) * 0.04, 1.04, true);
    }

    // Extra handful of spare mangoes peeking inside the wooden crate below!
    for (let i = 0; i < 6; i++) {
      addMango(
        cx + 0.48 + (i % 3) * 0.14,
        0.48 + (i >= 3 ? 0.06 : 0),
        cz - 0.06 + Math.floor(i / 3) * 0.12,
        0.92,
        false,
      );
    }

    root.add(mangoGroup);

    // ------------------------------------------------------------------
    // 3. BRIGHT VERMILION-RED SAGGING TARP, BAMBOO POLES & HANGING CLOTHS
    // ------------------------------------------------------------------
    const canopyGroup = new THREE.Group();
    canopyGroup.name = 'mango-stall-canopy';

    const tMinX = cfg.tarpMinX; // -6.35
    const tMaxX = cfg.tarpMaxX; // -2.90
    const tMinZ = cfg.tarpMinZ; // 1.15
    const tMaxZ = cfg.tarpMaxZ; // 2.65
    const tW = tMaxX - tMinX; // 3.45
    const tD = tMaxZ - tMinZ; // 1.50
    const tLeftY = cfg.tarpLeftY; // 2.86
    const tRightY = cfg.tarpRightY; // 2.36

    const sampleTarpHeight = (wx: number, wz: number): number => {
      const u = THREE.MathUtils.clamp((wx - tMinX) / tW, 0, 1);
      const v = THREE.MathUtils.clamp((wz - tMinZ) / tD, 0, 1);
      const baseSlopeY = tLeftY + (tRightY - tLeftY) * u;
      // Gentle rain runoff tilt from back (+0.07) to front (-0.05)
      const zTilt = (0.5 - v) * 0.12;
      // Catenary fabric sag dipping softly in middle of span
      const sagX = Math.sin(u * Math.PI);
      const sagZ = Math.sin(v * Math.PI);
      const sag = -(sagX * sagZ * 0.16 + sagZ * 0.045 + sagX * 0.035);
      // Soft diagonal fabric ripples
      const ripple = Math.sin(u * 14 + v * 5) * 0.018 * sagX;
      return baseSlopeY + zTilt + sag + ripple;
    };

    const tarpGeo = track(new THREE.PlaneGeometry(tW, tD, 22, 12));
    tarpGeo.rotateX(-Math.PI / 2);
    const tp = tarpGeo.attributes.position;
    for (let i = 0; i < tp.count; i++) {
      const wx = tp.getX(i) + (tMinX + tMaxX) * 0.5;
      const wz = tp.getZ(i) + (tMinZ + tMaxZ) * 0.5;
      tp.setX(i, wx);
      tp.setZ(i, wz);
      tp.setY(i, sampleTarpHeight(wx, wz));
    }
    tarpGeo.computeVertexNormals();
    const tarpMesh = new THREE.Mesh(tarpGeo, tarpMat);
    canopyGroup.add(tarpMesh);

    // Subtle hanging red tarp side valance flap along the front edge
    const flapGeo = track(new THREE.PlaneGeometry(tW, 0.16, 22, 2));
    const fp = flapGeo.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      const lx = fp.getX(i);
      const ly = fp.getY(i); // -0.08..+0.08
      const wx = lx + (tMinX + tMaxX) * 0.5;
      const edgeY = sampleTarpHeight(wx, tMaxZ);
      const drop = 0.08 - ly;
      fp.setX(i, wx);
      fp.setY(i, edgeY - drop + Math.sin(wx * 5.2) * 0.016 * (drop / 0.16));
      fp.setZ(i, tMaxZ + Math.sin(wx * 8.4) * 0.015 * (drop / 0.16));
    }
    flapGeo.computeVertexNormals();
    canopyGroup.add(new THREE.Mesh(flapGeo, tarpMat));

    // Helper for crooked organic bamboo pole with node rings from y = 0 to (tx, ty, tz)
    const addBambooPole = (bx: number, bz: number, tx: number, ty: number, tz: number, rBottom = 0.036, rTop = 0.028) => {
      const start = new THREE.Vector3(bx, 0, bz);
      const end = new THREE.Vector3(tx, ty, tz);
      const dir = end.clone().sub(start);
      const len = dir.length();
      const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(rTop, rBottom, len, 8)), bambooMat);
      pole.position.copy(start).add(end).multiplyScalar(0.5);
      pole.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      canopyGroup.add(pole);

      // Bamboo joint rings
      const nodeCount = Math.floor(len / 0.42);
      const nodeGeo = track(new THREE.TorusGeometry(rBottom * 0.96, 0.007, 5, 10));
      for (let i = 1; i < nodeCount; i++) {
        const f = i / nodeCount;
        const p = start.clone().lerp(end, f);
        const node = new THREE.Mesh(nodeGeo, woodDarkMat);
        node.position.copy(p);
        node.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize());
        canopyGroup.add(node);
      }
    };

    const addCrossbar = (a: THREE.Vector3, b: THREE.Vector3, radius = 0.026) => {
      const dir = b.clone().sub(a);
      const bar = new THREE.Mesh(track(new THREE.CylinderGeometry(radius, radius, dir.length(), 7)), bambooMat);
      bar.position.copy(a).add(b).multiplyScalar(0.5);
      bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      canopyGroup.add(bar);
    };

    // 4 bamboo corner poles carefully placed clear of the fruit seller (-5.85, 1.92)
    // and clear of the seated youth in blue shorts (-2.98, 1.28)!
    const flTop = new THREE.Vector3(-6.26, sampleTarpHeight(-6.26, 2.56) - 0.02, 2.56);
    const blTop = new THREE.Vector3(-6.26, sampleTarpHeight(-6.26, 1.22) - 0.02, 1.22);
    const frTop = new THREE.Vector3(-2.98, sampleTarpHeight(-2.98, 2.56) - 0.02, 2.56);
    // Back-right pole shifted left of seated youth (-2.98, 1.28) to (-3.42, 1.22)
    const brTop = new THREE.Vector3(-3.42, sampleTarpHeight(-3.42, 1.22) - 0.02, 1.22);

    addBambooPole(-6.29, 2.60, flTop.x, flTop.y + 0.09, flTop.z);
    addBambooPole(-6.22, 1.20, blTop.x, blTop.y + 0.08, blTop.z);
    addBambooPole(-2.96, 2.58, frTop.x, frTop.y + 0.08, frTop.z);
    addBambooPole(-3.45, 1.18, brTop.x, brTop.y + 0.07, brTop.z);

    // Timber crossbars & side rafters under the tarp
    addCrossbar(flTop, frTop, 0.025);
    addCrossbar(blTop, brTop, 0.025);
    addCrossbar(blTop, flTop, 0.026);
    addCrossbar(brTop, frTop, 0.024);
    // Extra angled left crossbar holding hanging gunny cloths behind the fruit seller
    const clothRailA = new THREE.Vector3(-6.26, 1.98, 1.22);
    const clothRailB = new THREE.Vector3(-6.28, 1.92, 2.48);
    addCrossbar(clothRailA, clothRailB, 0.022);

    // Corner rope ties anchoring tarp grommets cleanly to poles & red shop wall
    const addRope = (a: THREE.Vector3, b: THREE.Vector3) => {
      const curve = new THREE.CatmullRomCurve3([
        a,
        a.clone().lerp(b, 0.5).add(new THREE.Vector3(0, -0.05, 0)),
        b,
      ]);
      const tube = new THREE.Mesh(track(new THREE.TubeGeometry(curve, 10, 0.009, 5, false)), ropeMat);
      canopyGroup.add(tube);
    };

    addRope(new THREE.Vector3(tMaxX, sampleTarpHeight(tMaxX, tMinZ), tMinZ), new THREE.Vector3(-2.75, 2.66, 0.04));
    addRope(new THREE.Vector3(tMaxX, sampleTarpHeight(tMaxX, tMaxZ), tMaxZ), frTop);
    addRope(new THREE.Vector3(tMinX, sampleTarpHeight(tMinX, tMaxZ), tMaxZ), flTop);
    addRope(new THREE.Vector3(tMinX, sampleTarpHeight(tMinX, tMinZ), tMinZ), blTop);

    // Muted grey-brown hanging gunny cloths/aprons draped along the left post behind the seller
    const buildHangingCloth = (width: number, height: number, zCenter: number, yTop: number, seed: number) => {
      const g = track(new THREE.PlaneGeometry(width, height, 10, 12));
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const px = p.getX(i);
        const py = p.getY(i);
        const drop = height * 0.5 - py;
        const pleat = Math.sin(px * 16 + seed) * 0.028 * (0.4 + drop / height);
        const sway = Math.sin(drop * 4.5 + seed) * 0.018;
        p.setZ(i, pleat + sway);
        p.setY(i, py + Math.cos(px * 12 + seed) * 0.012 * (drop / height));
      }
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, hangingClothMat);
      mesh.position.set(-6.24, yTop - height * 0.5, zCenter);
      mesh.rotation.y = Math.PI * 0.5;
      canopyGroup.add(mesh);
    };
    buildHangingCloth(0.56, 0.92, 1.56, 1.98, 0.4);
    buildHangingCloth(0.42, 0.72, 2.12, 1.94, 2.1);

    root.add(canopyGroup);
    applyShadows(root, true, true);

    const inter = WORLD_LAYOUT.interactions.mangoStall;
    const interactables: Interactable[] = [
      {
        id: 'mango-stall',
        label: 'Mango Stall',
        actionVerb: 'Pick Ripe Mango',
        position: new THREE.Vector3(inter.x, inter.y, inter.z),
        radius: inter.radius,
        icon: 'mango',
        onInteract(ctx) {
          ctx.giveItem('mango');
          ctx.playSound('pickup');
          ctx.triggerKidAction('pickup');
          ctx.notifyNpcReact('fruit-seller');
          ctx.showToast('Fruit Seller', 'Fresh juicy mangoes straight from the orchard!');
        },
      },
    ];

    return {
      group: root,
      interactables,
      disposables,
    };
  }
}
