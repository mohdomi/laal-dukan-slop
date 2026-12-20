import * as THREE from 'three';
import { PALETTE } from '../config/palette';
import { WORLD_LAYOUT } from '../config/worldLayout';
import type { SceneBuildResult, SceneModule } from '../core/types';
import { applyShadows, type PainterlyMaterials } from '../art/PainterlyMaterials';

/**
 * Builds the framing surrounding architecture:
 * - Left terracotta building (WORLD_LAYOUT.leftBuilding)
 * - Right pastel rose-pink buildings (R1 & taller far-right R2) with iron roof railings
 * - Rear stepped hilltop village cluster behind Lal Dukaan, leaving a sunlit courtyard terrace
 *   clear for the palm tree at (4.35, 2.25, -9.8).
 */
export class SurroundingBuildingsBuilder implements SceneModule {
  public readonly name = 'SurroundingBuildings';
  private readonly materials: PainterlyMaterials;

  constructor(materials: PainterlyMaterials) {
    this.materials = materials;
  }

  public build(): SceneBuildResult {
    const group = new THREE.Group();
    group.name = 'SurroundingBuildingsGroup';
    const disposables: { dispose(): void }[] = [];

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    disposables.push(unitBox);

    this.buildLeftTerracottaBuilding(group, unitBox, disposables);
    this.buildRightPinkBuildings(group, unitBox, disposables);
    this.buildRearVillageCluster(group, unitBox, disposables);

    applyShadows(group, true, true);
    return { group, disposables };
  }

  private addBox(
    parent: THREE.Object3D,
    unitBox: THREE.BoxGeometry,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(unitBox, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    parent.add(mesh);
    return mesh;
  }

  private addRoofRailing(
    parent: THREE.Object3D,
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    yBase: number,
    railMat: THREE.Material,
    disposables: { dispose(): void }[],
    edges: { front?: boolean; left?: boolean; back?: boolean; right?: boolean },
  ): void {
    const railH = 0.68;
    const postRadius = 0.022;
    const railRadius = 0.018;

    const addSegment = (ax: number, az: number, bx: number, bz: number) => {
      const len = Math.hypot(bx - ax, bz - az);
      const midX = (ax + bx) * 0.5;
      const midZ = (az + bz) * 0.5;
      const ang = Math.atan2(bz - az, bx - ax);

      const postCount = Math.max(2, Math.round(len / 1.15) + 1);
      const postGeo = new THREE.CylinderGeometry(postRadius, postRadius, railH, 6);
      const barGeo = new THREE.CylinderGeometry(railRadius, railRadius, len, 6);
      barGeo.rotateZ(Math.PI / 2);
      disposables.push(postGeo, barGeo);

      for (let i = 0; i < postCount; i++) {
        const t = i / (postCount - 1);
        const post = new THREE.Mesh(postGeo, railMat);
        post.position.set(THREE.MathUtils.lerp(ax, bx, t), yBase + railH * 0.5, THREE.MathUtils.lerp(az, bz, t));
        parent.add(post);
      }

      for (const ry of [yBase + railH, yBase + railH * 0.52]) {
        const bar = new THREE.Mesh(barGeo, railMat);
        bar.position.set(midX, ry, midZ);
        bar.rotation.y = -ang;
        parent.add(bar);
      }
    };

    if (edges.front) addSegment(x0, z1, x1, z1);
    if (edges.back) addSegment(x0, z0, x1, z0);
    if (edges.left) addSegment(x0, z0, x0, z1);
    if (edges.right) addSegment(x1, z0, x1, z1);
  }

  private addArchedWindow(
    parent: THREE.Object3D,
    unitBox: THREE.BoxGeometry,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    facing: '+Z' | '-X' | '-Z',
    darkMat: THREE.Material,
    frameMat: THREE.Material,
    disposables: { dispose(): void }[],
  ): void {
    const win = new THREE.Group();
    win.position.set(x, y, z);
    if (facing === '-X') win.rotation.y = -Math.PI / 2;
    else if (facing === '-Z') win.rotation.y = Math.PI;

    const archRadius = w * 0.5;
    const rectH = Math.max(0.2, h - archRadius);

    const shape = new THREE.Shape();
    shape.moveTo(-archRadius, -h * 0.5);
    shape.lineTo(archRadius, -h * 0.5);
    shape.lineTo(archRadius, -h * 0.5 + rectH);
    shape.absarc(0, -h * 0.5 + rectH, archRadius, 0, Math.PI, false);
    shape.closePath();

    const voidGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false });
    disposables.push(voidGeo);
    const voidMesh = new THREE.Mesh(voidGeo, darkMat);
    voidMesh.position.set(0, 0, -0.02);
    win.add(voidMesh);

    // Subtle protruding frame sill & iron grille bars
    this.addBox(win, unitBox, 0, -h * 0.5 - 0.045, 0.08, w + 0.2, 0.09, 0.18, frameMat);
    this.addBox(win, unitBox, -w * 0.5 - 0.04, -archRadius * 0.5, 0.045, 0.08, rectH, 0.11, frameMat);
    this.addBox(win, unitBox, w * 0.5 + 0.04, -archRadius * 0.5, 0.045, 0.08, rectH, 0.11, frameMat);
    // Vertical grille bar
    this.addBox(win, unitBox, 0, -0.04, 0.06, 0.028, h * 0.88, 0.028, frameMat);

    parent.add(win);
  }

  private buildLeftTerracottaBuilding(
    group: THREE.Group,
    unitBox: THREE.BoxGeometry,
    disposables: { dispose(): void }[],
  ): void {
    const bGroup = new THREE.Group();
    bGroup.name = 'LeftTerracottaBuilding';

    const { minX, maxX, minZ, maxZ, height } = WORLD_LAYOUT.leftBuilding;
    const w = maxX - minX; // 5.6
    const d = maxZ - minZ; // 6.85
    const cx = (minX + maxX) * 0.5; // -7.4
    const cz = (minZ + maxZ) * 0.5; // -2.375

    const terraMat = this.materials.createGouache('left-terra-mat', {
      map: this.materials.textures.getStucco(
        'left-terra',
        PALETTE.leftTerracottaLit,
        ['#cf7e5f', '#b86346', '#d88c6d', '#9e533d'],
        2,
        2,
      ),
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.018,
      roughness: 0.95,
      shadowTint: PALETTE.leftTerracottaShadow,
      shadowStrength: 0.62,
    });
    const trimMat = this.materials.createGouache('left-trim-dark', {
      color: PALETTE.leftTrimDark,
      roughness: 0.92,
      shadowTint: '#1c1512',
      shadowStrength: 0.72,
    });
    const darkVoidMat = this.materials.createGouache('bldg-window-dark', {
      color: PALETTE.bgWindowDark,
      roughness: 0.94,
      shadowTint: '#0f141c',
      shadowStrength: 0.78,
    });
    const shutterBlueMat = this.materials.createGouache('left-shutter-blue', {
      color: '#345264',
      roughness: 0.86,
      shadowTint: '#172530',
      shadowStrength: 0.68,
    });
    const copingMat = this.materials.createGouache('left-coping-mat', {
      color: '#d98f6d',
      roughness: 0.95,
      shadowTint: PALETTE.leftTerracottaShadow,
      shadowStrength: 0.58,
    });

    // Main masonry body (lower height slightly so stepped parapet frames the roof)
    this.addBox(bGroup, unitBox, cx, height * 0.5, cz, w, height, d, terraMat);

    // Subtle stone base plinth along ground
    this.addBox(bGroup, unitBox, cx, 0.14, cz + 0.03, w + 0.12, 0.28, d + 0.12, trimMat);

    // Stepped parapet coping lip around top edge
    this.addBox(bGroup, unitBox, cx, height + 0.14, maxZ - 0.16, w + 0.14, 0.28, 0.36, terraMat);
    this.addBox(bGroup, unitBox, cx, height + 0.3, maxZ - 0.16, w + 0.22, 0.09, 0.44, copingMat);
    this.addBox(bGroup, unitBox, maxX - 0.16, height + 0.14, cz, 0.36, 0.28, d + 0.14, terraMat);
    this.addBox(bGroup, unitBox, maxX - 0.16, height + 0.3, cz, 0.44, 0.09, d + 0.22, copingMat);
    this.addBox(bGroup, unitBox, minX + 0.16, height + 0.14, cz, 0.36, 0.28, d + 0.14, terraMat);
    this.addBox(bGroup, unitBox, cx, height + 0.14, minZ + 0.16, w + 0.14, 0.28, 0.36, terraMat);
    // Raised corner parapet accent step
    this.addBox(bGroup, unitBox, minX + 1.0, height + 0.42, maxZ - 0.18, 2.0, 0.28, 0.34, terraMat);

    // Small overhanging weathered wooden cornice / eave casting shadow on +Z facade
    this.addBox(bGroup, unitBox, cx - 0.1, 3.16, maxZ + 0.26, w - 0.15, 0.11, 0.56, trimMat);
    for (const bx of [-9.5, -8.3, -7.1, -5.9, -4.95]) {
      this.addBox(bGroup, unitBox, bx, 3.04, maxZ + 0.16, 0.1, 0.18, 0.34, trimMat);
    }

    // Dark recessed lower doorway on front wall (+Z)
    this.addBox(bGroup, unitBox, -6.95, 1.15, maxZ + 0.01, 1.24, 2.3, 0.12, darkVoidMat);
    this.addBox(bGroup, unitBox, -6.95, 2.36, maxZ + 0.06, 1.44, 0.16, 0.22, trimMat);
    this.addBox(bGroup, unitBox, -7.61, 1.15, maxZ + 0.05, 0.12, 2.3, 0.18, trimMat);
    this.addBox(bGroup, unitBox, -6.29, 1.15, maxZ + 0.05, 0.12, 2.3, 0.18, trimMat);
    this.addBox(bGroup, unitBox, -6.95, 0.09, maxZ + 0.24, 1.46, 0.18, 0.48, copingMat);

    // Upper shuttered windows on front wall (+Z)
    for (const wx of [-8.45, -5.85]) {
      this.addBox(bGroup, unitBox, wx, 4.38, maxZ + 0.01, 0.96, 1.32, 0.12, darkVoidMat);
      this.addBox(bGroup, unitBox, wx, 3.68, maxZ + 0.08, 1.16, 0.1, 0.22, copingMat);
      this.addBox(bGroup, unitBox, wx, 5.08, maxZ + 0.07, 1.14, 0.12, 0.2, trimMat);
      // Half-open painted wooden shutters flanking window
      const leftShutter = this.addBox(bGroup, unitBox, wx - 0.62, 4.38, maxZ + 0.14, 0.36, 1.26, 0.045, shutterBlueMat);
      leftShutter.rotation.y = -0.35;
      const rightShutter = this.addBox(bGroup, unitBox, wx + 0.62, 4.38, maxZ + 0.14, 0.36, 1.26, 0.045, shutterBlueMat);
      rightShutter.rotation.y = 0.28;
    }

    // Small upper window peeking on +X face above red shop front
    this.addBox(bGroup, unitBox, maxX + 0.01, 4.3, 0.38, 0.12, 1.05, 0.68, darkVoidMat);
    this.addBox(bGroup, unitBox, maxX + 0.06, 3.74, 0.38, 0.18, 0.09, 0.84, copingMat);

    // Rear/side windows so 360° Diorama views feel finished
    this.addBox(bGroup, unitBox, -7.8, 4.2, minZ - 0.01, 0.92, 1.15, 0.12, darkVoidMat);
    this.addBox(bGroup, unitBox, minX - 0.01, 4.2, -1.8, 0.12, 1.15, 0.95, darkVoidMat);

    // Rustic vertical iron drainpipe at right-front corner
    const pipeMat = this.materials.createGouache('left-pipe-mat', {
      color: '#2d333b',
      roughness: 0.72,
      metalness: 0.28,
      shadowTint: '#141920',
      shadowStrength: 0.72,
    });
    const pipeGeo = new THREE.CylinderGeometry(0.045, 0.045, height - 0.2, 8);
    const spoutGeo = new THREE.CylinderGeometry(0.045, 0.042, 0.28, 8);
    disposables.push(pipeGeo, spoutGeo);
    const pipe = new THREE.Mesh(pipeGeo, pipeMat);
    pipe.position.set(maxX - 0.12, height * 0.5 + 0.12, maxZ + 0.06);
    const spout = new THREE.Mesh(spoutGeo, pipeMat);
    spout.position.set(maxX - 0.12, 0.22, maxZ + 0.16);
    spout.rotation.x = 0.85;
    bGroup.add(pipe, spout);

    group.add(bGroup);
  }

  private buildRightPinkBuildings(
    group: THREE.Group,
    unitBox: THREE.BoxGeometry,
    disposables: { dispose(): void }[],
  ): void {
    const rightGroup = new THREE.Group();
    rightGroup.name = 'RightPinkBuildings';

    const pinkLitMat = this.materials.createGouache('pink-r1-mat', {
      map: this.materials.textures.getStucco(
        'pink-r1',
        PALETTE.pinkRightLit,
        ['#ef968d', '#d6736b', '#f2a298', '#bc5f59'],
        2,
        2,
      ),
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.016,
      roughness: 0.94,
      shadowTint: PALETTE.pinkRightShadow,
      shadowStrength: 0.58,
    });
    const pinkMidMat = this.materials.createGouache('pink-r2-mat', {
      map: this.materials.textures.getStucco(
        'pink-r2',
        PALETTE.pinkRightMid,
        ['#e27e76', '#c6615a', '#ed9288', '#a34f4f'],
        2,
        2,
      ),
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.016,
      roughness: 0.95,
      shadowTint: PALETTE.pinkRightShadow,
      shadowStrength: 0.62,
    });
    const pinkTrimMat = this.materials.createGouache('pink-trim-mat', {
      color: '#f0b2a8',
      roughness: 0.94,
      shadowTint: PALETTE.bgShadowMauve,
      shadowStrength: 0.55,
    });
    const mauveBaseMat = this.materials.createGouache('pink-base-mauve', {
      color: PALETTE.bgShadowMauve,
      roughness: 0.96,
      shadowTint: '#36242c',
      shadowStrength: 0.65,
    });
    const darkVoidMat = this.materials.createGouache('bldg-window-dark', {
      color: PALETTE.bgWindowDark,
      roughness: 0.94,
      shadowTint: '#0f141c',
      shadowStrength: 0.78,
    });
    const railMat = this.materials.createGouache('roof-iron-rail', {
      color: '#2c323b',
      roughness: 0.65,
      metalness: 0.35,
      shadowTint: '#11161e',
      shadowStrength: 0.75,
    });

    // Building R1 (x: 6.8..12.6, z: -7.0..-0.9, y: 0..5.9)
    const r1X0 = 6.8;
    const r1X1 = 12.6;
    const r1Z0 = -7.0;
    const r1Z1 = -0.9;
    const r1H = 5.9;
    const r1W = r1X1 - r1X0;
    const r1D = r1Z1 - r1Z0;
    const r1CX = (r1X0 + r1X1) * 0.5;
    const r1CZ = (r1Z0 + r1Z1) * 0.5;

    this.addBox(rightGroup, unitBox, r1CX, r1H * 0.5, r1CZ, r1W, r1H, r1D, pinkLitMat);
    this.addBox(rightGroup, unitBox, r1CX, 0.14, r1CZ, r1W + 0.1, 0.28, r1D + 0.1, mauveBaseMat);
    this.addBox(rightGroup, unitBox, r1CX, 3.05, r1CZ, r1W + 0.12, 0.12, r1D + 0.12, pinkTrimMat);
    this.addBox(rightGroup, unitBox, r1CX, r1H + 0.06, r1CZ, r1W + 0.16, 0.12, r1D + 0.16, pinkTrimMat);
    // Low parapet lip edges
    this.addBox(rightGroup, unitBox, r1CX, r1H + 0.2, r1Z1 - 0.12, r1W, 0.18, 0.24, pinkLitMat);
    this.addBox(rightGroup, unitBox, r1X0 + 0.12, r1H + 0.2, r1CZ, 0.24, 0.18, r1D, pinkLitMat);
    // Tubular iron roof railing on R1
    this.addRoofRailing(rightGroup, r1X0 + 0.08, r1X1 - 0.08, r1Z0 + 0.08, r1Z1 - 0.08, r1H + 0.28, railMat, disposables, {
      front: true,
      left: true,
      right: true,
    });

    // R1 front face (+Z) doorway, arched window & rectangular windows
    this.addBox(rightGroup, unitBox, 8.55, 1.12, r1Z1 + 0.01, 1.18, 2.24, 0.1, darkVoidMat);
    this.addBox(rightGroup, unitBox, 8.55, 2.28, r1Z1 + 0.06, 1.38, 0.14, 0.2, pinkTrimMat);
    this.addArchedWindow(rightGroup, unitBox, 8.55, 4.35, r1Z1 + 0.01, 1.02, 1.48, '+Z', darkVoidMat, pinkTrimMat, disposables);
    this.addBox(rightGroup, unitBox, 10.95, 4.3, r1Z1 + 0.01, 0.96, 1.18, 0.1, darkVoidMat);
    this.addBox(rightGroup, unitBox, 10.95, 3.66, r1Z1 + 0.06, 1.14, 0.1, 0.18, pinkTrimMat);

    // R1 left street-facing wall (-X) windows & arched niche visible from Painting & Follow views
    this.addArchedWindow(rightGroup, unitBox, r1X0 - 0.01, 4.35, -2.55, 0.95, 1.42, '-X', darkVoidMat, pinkTrimMat, disposables);
    this.addBox(rightGroup, unitBox, r1X0 - 0.01, 4.3, -4.85, 0.1, 1.15, 0.88, darkVoidMat);
    this.addBox(rightGroup, unitBox, r1X0 - 0.06, 3.68, -4.85, 0.18, 0.1, 1.04, pinkTrimMat);

    // Building R2 taller far-right (x: 8.6..13.8, z: -9.8..-3.8, y: 0..7.3)
    const r2X0 = 8.6;
    const r2X1 = 13.8;
    const r2Z0 = -9.8;
    const r2Z1 = -3.8;
    const r2H = 7.3;
    const r2W = r2X1 - r2X0;
    const r2D = r2Z1 - r2Z0;
    const r2CX = (r2X0 + r2X1) * 0.5;
    const r2CZ = (r2Z0 + r2Z1) * 0.5;

    this.addBox(rightGroup, unitBox, r2CX, r2H * 0.5, r2CZ, r2W, r2H, r2D, pinkMidMat);
    this.addBox(rightGroup, unitBox, r2CX, 0.14, r2CZ, r2W + 0.1, 0.28, r2D + 0.1, mauveBaseMat);
    this.addBox(rightGroup, unitBox, r2CX, 3.65, r2CZ, r2W + 0.12, 0.12, r2D + 0.12, pinkTrimMat);
    this.addBox(rightGroup, unitBox, r2CX, r2H + 0.06, r2CZ, r2W + 0.16, 0.12, r2D + 0.16, pinkTrimMat);
    this.addRoofRailing(rightGroup, r2X0 + 0.08, r2X1 - 0.08, r2Z0 + 0.08, r2Z1 - 0.08, r2H + 0.12, railMat, disposables, {
      front: true,
      left: true,
      back: true,
      right: true,
    });

    // R2 rooftop stairwell bulkhead box
    this.addBox(rightGroup, unitBox, 12.15, r2H + 0.56, -7.85, 1.65, 1.12, 1.75, pinkLitMat);
    this.addBox(rightGroup, unitBox, 12.15, r2H + 1.16, -7.85, 1.82, 0.1, 1.92, pinkTrimMat);
    this.addBox(rightGroup, unitBox, 11.32, r2H + 0.42, -7.85, 0.08, 0.84, 0.62, darkVoidMat);

    // R2 visible windows positioned cleanly outside R1 overlap!
    this.addArchedWindow(rightGroup, unitBox, 9.8, 6.72, r2Z1 + 0.01, 0.86, 0.92, '+Z', darkVoidMat, pinkTrimMat, disposables);
    this.addBox(rightGroup, unitBox, r2X0 - 0.01, 5.2, -8.35, 0.1, 1.15, 0.9, darkVoidMat);
    this.addBox(rightGroup, unitBox, r2X0 - 0.06, 4.58, -8.35, 0.18, 0.09, 1.06, pinkTrimMat);
    this.addBox(rightGroup, unitBox, r2CX, 5.25, r2Z0 - 0.01, 0.95, 1.15, 0.1, darkVoidMat);
    this.addBox(rightGroup, unitBox, r2X1 + 0.01, 5.1, -6.5, 0.1, 1.2, 0.92, darkVoidMat);

    group.add(rightGroup);
  }

  private buildRearVillageCluster(
    group: THREE.Group,
    unitBox: THREE.BoxGeometry,
    disposables: { dispose(): void }[],
  ): void {
    const rearGroup = new THREE.Group();
    rearGroup.name = 'RearHilltopVillage';

    const peachMat = this.materials.createGouache('bg-peach-mat', {
      map: this.materials.textures.getStucco(
        'bg-peach',
        PALETTE.bgPeach,
        ['#e59882', '#c46f5c', '#eba690', '#ad5d4c'],
        2,
        2,
      ),
      roughness: 0.95,
      shadowTint: PALETTE.bgShadowMauve,
      shadowStrength: 0.58,
    });
    const roseMat = this.materials.createGouache('bg-rose-mat', {
      map: this.materials.textures.getStucco(
        'bg-rose',
        PALETTE.bgRose,
        ['#e89295', '#c56970', '#eea2a4', '#ac5a61'],
        2,
        2,
      ),
      roughness: 0.95,
      shadowTint: PALETTE.bgShadowMauve,
      shadowStrength: 0.6,
    });
    const bgTerraMat = this.materials.createGouache('bg-terra-mat', {
      map: this.materials.textures.getStucco(
        'bg-terra',
        PALETTE.bgTerracotta,
        ['#c9725d', '#9c4e3e', '#d9846d', '#844338'],
        2,
        2,
      ),
      roughness: 0.95,
      shadowTint: PALETTE.bgShadowMauve,
      shadowStrength: 0.62,
    });
    const terraceMat = this.materials.createGouache('rear-terrace-mat', {
      color: '#a36556',
      roughness: 0.96,
      shadowTint: PALETTE.bgShadowMauve,
      shadowStrength: 0.62,
    });
    const trimMat = this.materials.createGouache('rear-trim-mat', {
      color: '#e6b29f',
      roughness: 0.94,
      shadowTint: PALETTE.bgShadowMauve,
      shadowStrength: 0.56,
    });
    const darkVoidMat = this.materials.createGouache('bldg-window-dark', {
      color: PALETTE.bgWindowDark,
      roughness: 0.94,
      shadowTint: '#0f141c',
      shadowStrength: 0.78,
    });
    const tankMat = this.materials.createGouache('water-tank-mat', {
      color: '#2c3944',
      roughness: 0.72,
      metalness: 0.14,
      shadowTint: '#121920',
      shadowStrength: 0.72,
    });

    // Grounded terraced hilltop retaining plinth (top y = 2.25 matching WORLD_LAYOUT.palmTree.y!)
    const terraceY = 2.25;
    this.addBox(rearGroup, unitBox, -0.7, terraceY * 0.5, -9.5, 23.8, terraceY, 7.0, terraceMat);
    // Lower front retaining ledge stepping down cleanly behind shop / left-right alleyways
    this.addBox(rearGroup, unitBox, -0.7, 0.7, -5.85, 23.2, 1.4, 0.7, terraceMat);
    // Courtyard coping rim along the palm terrace edge
    this.addBox(rearGroup, unitBox, 4.5, terraceY + 0.08, -7.2, 3.8, 0.16, 0.25, trimMat);

    const addHouse = (
      x0: number,
      x1: number,
      z0: number,
      z1: number,
      yTop: number,
      mat: THREE.Material,
    ) => {
      const h = yTop - terraceY;
      const w = x1 - x0;
      const d = z1 - z0;
      const cx = (x0 + x1) * 0.5;
      const cz = (z0 + z1) * 0.5;
      this.addBox(rearGroup, unitBox, cx, terraceY + h * 0.5, cz, w, h, d, mat);
      this.addBox(rearGroup, unitBox, cx, yTop + 0.08, cz, w + 0.14, 0.16, d + 0.14, trimMat);
      // Simple stepped parapet corners
      this.addBox(rearGroup, unitBox, cx, yTop + 0.25, z1 - 0.11, w, 0.18, 0.22, mat);
      this.addBox(rearGroup, unitBox, cx, yTop + 0.25, z0 + 0.11, w, 0.18, 0.22, mat);
    };

    // 1. Far-left stepped peach house
    addHouse(-12.4, -8.2, -11.8, -6.8, 7.55, peachMat);
    this.addBox(rearGroup, unitBox, -10.3, 6.2, -6.79, 0.9, 1.15, 0.1, darkVoidMat);
    this.addBox(rearGroup, unitBox, -10.3, 6.0, -11.81, 0.9, 1.15, 0.1, darkVoidMat);
    this.addBox(rearGroup, unitBox, -12.41, 5.8, -9.2, 0.1, 1.1, 0.85, darkVoidMat);

    // 2. Center-left tower with iconic arched dark niche peeking above Lal Dukaan!
    addHouse(-6.9, -2.2, -10.8, -6.4, 7.1, peachMat);
    addHouse(-6.15, -2.85, -10.2, -6.7, 8.6, roseMat);
    this.addArchedWindow(rearGroup, unitBox, -4.5, 7.35, -6.69, 1.45, 1.72, '+Z', darkVoidMat, trimMat, disposables);
    this.addBox(rearGroup, unitBox, -5.6, 5.85, -6.39, 0.72, 0.96, 0.1, darkVoidMat);
    this.addBox(rearGroup, unitBox, -3.4, 5.85, -6.39, 0.72, 0.96, 0.1, darkVoidMat);
    this.addBox(rearGroup, unitBox, -4.5, 5.7, -10.81, 0.95, 1.15, 0.1, darkVoidMat);

    // 3. Center stepped rose house
    addHouse(-2.2, 2.75, -11.6, -7.4, 7.25, roseMat);
    this.addBox(rearGroup, unitBox, -0.85, 5.95, -7.39, 0.8, 1.05, 0.1, darkVoidMat);
    this.addBox(rearGroup, unitBox, 1.15, 5.95, -7.39, 0.8, 1.05, 0.1, darkVoidMat);
    this.addBox(rearGroup, unitBox, 0.25, 5.85, -11.61, 0.92, 1.15, 0.1, darkVoidMat);

    // 4. Right-of-center taller terracotta tower with stepped rooftop cupola/chimney
    // Positioned at x: 0.75..3.15 so the palm tree at (4.35, 2.25, -9.8) stands cleanly clear!
    addHouse(0.75, 3.15, -12.4, -8.4, 8.15, bgTerraMat);
    this.addBox(rearGroup, unitBox, 1.95, 8.48, -10.1, 1.12, 0.56, 1.12, peachMat);
    this.addBox(rearGroup, unitBox, 1.95, 8.84, -10.1, 0.74, 0.22, 0.74, trimMat);
    this.addBox(rearGroup, unitBox, 1.95, 9.02, -10.1, 0.44, 0.18, 0.44, bgTerraMat);
    this.addBox(rearGroup, unitBox, 1.95, 7.76, -8.39, 0.68, 0.56, 0.1, darkVoidMat);
    this.addBox(rearGroup, unitBox, 3.16, 6.2, -10.0, 0.1, 0.92, 0.66, darkVoidMat);

    // 5. Lower rose house behind palm tree (z: -13.0..-10.95) keeping (4.35, -9.8) open courtyard!
    addHouse(2.8, 7.6, -13.0, -10.95, 6.85, roseMat);
    this.addBox(rearGroup, unitBox, 4.9, 5.5, -10.94, 0.82, 1.05, 0.1, darkVoidMat);
    this.addBox(rearGroup, unitBox, 5.2, 5.3, -13.01, 0.86, 1.05, 0.1, darkVoidMat);

    // 6. Far-rear-right terracotta house bridging cleanly into R2
    addHouse(5.8, 9.5, -12.8, -8.6, 7.9, bgTerraMat);
    this.addBox(rearGroup, unitBox, 7.45, 6.5, -8.59, 0.78, 1.02, 0.1, darkVoidMat);
    this.addBox(rearGroup, unitBox, 7.5, 6.1, -12.81, 0.9, 1.15, 0.1, darkVoidMat);

    // Rooftop cylindrical water tank silhouette on stub legs above center rose house
    const tankBaseY = 7.25 + 0.16; // sits squarely on roof trim slab
    const legGeo = new THREE.BoxGeometry(0.1, 0.36, 0.1);
    const tankGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.82, 14);
    const tankLidGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.1, 10);
    const tankRibGeo = new THREE.TorusGeometry(0.468, 0.018, 6, 16);
    disposables.push(legGeo, tankGeo, tankLidGeo, tankRibGeo);

    const tx = -0.95;
    const tz = -9.6;
    for (const dx of [-0.26, 0.26]) {
      for (const dz of [-0.26, 0.26]) {
        const leg = new THREE.Mesh(legGeo, trimMat);
        leg.position.set(tx + dx, tankBaseY + 0.18, tz + dz);
        rearGroup.add(leg);
      }
    }
    const tank = new THREE.Mesh(tankGeo, tankMat);
    tank.position.set(tx, tankBaseY + 0.77, tz);
    const tankLid = new THREE.Mesh(tankLidGeo, tankMat);
    tankLid.position.set(tx, tankBaseY + 1.22, tz);
    rearGroup.add(tank, tankLid);
    for (const ry of [tankBaseY + 0.54, tankBaseY + 0.77, tankBaseY + 1.0]) {
      const rib = new THREE.Mesh(tankRibGeo, tankMat);
      rib.rotation.x = Math.PI / 2;
      rib.position.set(tx, ry, tz);
      rearGroup.add(rib);
    }

    // Small rear chimney / vent box on far-left peach house roof
    this.addBox(rearGroup, unitBox, -9.3, 7.98, -9.5, 0.7, 0.72, 0.7, bgTerraMat);
    this.addBox(rearGroup, unitBox, -9.3, 8.38, -9.5, 0.82, 0.1, 0.82, trimMat);

    group.add(rearGroup);
  }
}
