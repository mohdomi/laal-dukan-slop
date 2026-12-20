import * as THREE from 'three';
import { applyShadows, PainterlyMaterials } from '../art/PainterlyMaterials';
import { PALETTE } from '../config/palette';
import { WORLD_LAYOUT } from '../config/worldLayout';
import type { AnimatedEntity, Interactable, SceneBuildResult, SceneModule } from '../core/types';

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

export class PropsAndRickshawBuilder implements SceneModule {
  public readonly name = 'props-and-rickshaw';
  private readonly materials: PainterlyMaterials;
  private bellAnimTimer = 0;

  constructor(materials: PainterlyMaterials) {
    this.materials = materials;
  }

  /** Trigger a playful handlebar wiggle + gleaming brass bell ring animation. */
  public triggerBell(): void {
    this.bellAnimTimer = 1.15;
  }

  public build(): SceneBuildResult {
    const root = new THREE.Group();
    root.name = 'props-and-rickshaw-root';

    const disposables: { dispose(): void }[] = [];
    const track = <T extends { dispose(): void }>(obj: T): T => {
      disposables.push(obj);
      return obj;
    };

    // Shared painterly materials
    const jerrycanMat = this.materials.createGouache('prop-jerrycan-blue', {
      color: PALETTE.jerrycanBlue,
      roughness: 0.46,
      metalness: 0.08,
      shadowTint: PALETTE.streetDeepShadow,
      shadowStrength: 0.56,
    });
    const capWhiteMat = this.materials.createGouache('prop-cap-white', {
      color: '#e6ded0',
      roughness: 0.58,
      shadowTint: '#6c7782',
      shadowStrength: 0.45,
    });
    const burlapMat = this.materials.createGouache('prop-burlap', {
      map: this.materials.textures.getBurlap(),
      bumpMap: this.materials.textures.getPlasterBump(),
      bumpScale: 0.015,
      roughness: 0.96,
      shadowTint: PALETTE.sackDark,
      shadowStrength: 0.58,
    });
    const burlapAltMat = this.materials.createGouache('prop-burlap-alt', {
      color: '#bf8b60',
      map: this.materials.textures.getBurlap(),
      roughness: 0.97,
      shadowTint: '#593923',
      shadowStrength: 0.62,
    });
    const ropeMat = this.materials.createGouache('prop-rope', {
      color: PALETTE.ropeDark,
      roughness: 0.95,
    });
    const woodMap = this.materials.textures.getWood('prop-wood', PALETTE.stallWoodLit, PALETTE.stallWoodDark);
    const woodMat = this.materials.createGouache('prop-wood-lit', {
      map: woodMap,
      roughness: 0.9,
      shadowTint: PALETTE.stallWoodDark,
      shadowStrength: 0.55,
    });
    const woodDarkMat = this.materials.createGouache('prop-wood-dark', {
      color: PALETTE.stallWoodDark,
      roughness: 0.94,
      shadowTint: '#24140b',
      shadowStrength: 0.6,
    });
    const blueTarpMat = this.materials.createGouache('prop-blue-tarp', {
      color: PALETTE.blueTarpDistant,
      roughness: 0.85,
      side: THREE.DoubleSide,
      shadowTint: '#1f3652',
      shadowStrength: 0.6,
    });
    const bambooMat = this.materials.createGouache('prop-bamboo', {
      color: PALETTE.bambooPole,
      roughness: 0.88,
      shadowTint: '#2f2014',
      shadowStrength: 0.58,
    });

    // Rickshaw materials
    const rickBlackMat = this.materials.createGouache('rickshaw-black', {
      color: PALETTE.rickshawBlack,
      roughness: 0.44,
      metalness: 0.36,
      shadowTint: '#11161d',
      shadowStrength: 0.58,
    });
    const rickCanopyMat = this.materials.createGouache('rickshaw-canopy', {
      color: '#25292e',
      roughness: 0.92,
      side: THREE.DoubleSide,
      shadowTint: '#11151b',
      shadowStrength: 0.6,
    });
    const rickSeatMat = this.materials.createGouache('rickshaw-seat', {
      color: PALETTE.rickshawSeat,
      roughness: 0.72,
      shadowTint: '#1c120d',
      shadowStrength: 0.56,
    });
    const rickRedMat = this.materials.createGouache('rickshaw-red-accent', {
      color: PALETTE.rickshawRedAccent,
      roughness: 0.56,
      shadowTint: '#3a0e0e',
      shadowStrength: 0.55,
    });
    const chromeMat = this.materials.createGouache('rickshaw-chrome', {
      color: PALETTE.steelBright,
      roughness: 0.22,
      metalness: 0.88,
      flatShading: false,
      shadowTint: PALETTE.steelDark,
      shadowStrength: 0.4,
    });
    const tireMat = this.materials.createGouache('rickshaw-tire', {
      color: PALETTE.wheelTire,
      roughness: 0.92,
      metalness: 0.05,
      shadowTint: '#121922',
      shadowStrength: 0.6,
    });
    const brassBellMat = this.materials.createGouache('rickshaw-brass-bell', {
      color: '#e0b84e',
      roughness: 0.2,
      metalness: 0.9,
      flatShading: false,
      shadowTint: '#6a4b14',
      shadowStrength: 0.35,
    });

    // ------------------------------------------------------------------
    // 1. ICONIC BLUE PLASTIC JERRYCAN resting on plinth (y = 0.14)
    // ------------------------------------------------------------------
    const jcPos = WORLD_LAYOUT.props.jerrycan;
    const jerrycan = new THREE.Group();
    jerrycan.name = 'blue-jerrycan';
    jerrycan.position.set(jcPos.x, jcPos.y, jcPos.z);
    jerrycan.rotation.y = 0.38;

    const jcShape = new THREE.Shape();
    const jw = 0.135;
    const jh = 0.34;
    const jr = 0.036;
    jcShape.moveTo(-jw + jr, 0);
    jcShape.lineTo(jw - jr, 0);
    jcShape.quadraticCurveTo(jw, 0, jw, jr);
    jcShape.lineTo(jw, jh - jr * 1.4);
    jcShape.quadraticCurveTo(jw, jh, jw - jr * 1.2, jh);
    jcShape.lineTo(-jw + jr * 1.2, jh);
    jcShape.quadraticCurveTo(-jw, jh, -jw, jh - jr * 1.4);
    jcShape.lineTo(-jw, jr);
    jcShape.quadraticCurveTo(-jw, 0, -jw + jr, 0);

    // Cutout carrying handle hole near top-left
    const hole = new THREE.Path();
    hole.moveTo(-0.088, 0.27);
    hole.lineTo(-0.008, 0.27);
    hole.quadraticCurveTo(0.006, 0.27, 0.006, 0.286);
    hole.lineTo(0.006, 0.304);
    hole.quadraticCurveTo(0.006, 0.316, -0.008, 0.316);
    hole.lineTo(-0.088, 0.316);
    hole.quadraticCurveTo(-0.1, 0.316, -0.1, 0.304);
    hole.lineTo(-0.1, 0.286);
    hole.quadraticCurveTo(-0.1, 0.27, -0.088, 0.27);
    jcShape.holes.push(hole);

    const jcGeo = track(
      new THREE.ExtrudeGeometry(jcShape, {
        depth: 0.175,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.014,
        bevelSegments: 2,
      }),
    );
    jcGeo.translate(0, 0.014, -0.0875); // base sits EXACTLY at y = 0.000
    jerrycan.add(new THREE.Mesh(jcGeo, jerrycanMat));

    // Molded horizontal ribs
    for (const ry of [0.095, 0.18]) {
      const rib = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.016, 0.22)), jerrycanMat);
      rib.position.y = ry;
      jerrycan.add(rib);
    }

    // Spout neck + white screw cap
    const spout = new THREE.Mesh(track(new THREE.CylinderGeometry(0.028, 0.032, 0.044, 12)), jerrycanMat);
    spout.position.set(0.072, 0.368, 0);
    spout.rotation.z = -0.22;
    jerrycan.add(spout);

    const cap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.032, 0.032, 0.026, 12)), capWhiteMat);
    cap.position.set(0.078, 0.394, 0);
    cap.rotation.z = -0.22;
    jerrycan.add(cap);

    root.add(jerrycan);

    // ------------------------------------------------------------------
    // 2. WOVEN GUNNY SACKS (BORI) around right-side seated men (y = 0)
    // ------------------------------------------------------------------
    const makeSackMesh = (
      rx: number,
      height: number,
      rz: number,
      leanX: number,
      leanZ: number,
      mat: THREE.Material,
      seed: number,
    ): THREE.Group => {
      const sg = new THREE.Group();
      const geo = track(new THREE.SphereGeometry(1, 14, 12));
      const p = geo.attributes.position;
      const rand = mulberry32(seed);
      for (let i = 0; i < p.count; i++) {
        let vx = p.getX(i);
        let vy = p.getY(i); // -1 .. +1
        let vz = p.getZ(i);
        const hNorm = (vy + 1) * 0.5; // 0 bottom .. 1 top

        // Flatten bottom cleanly so sack rests solidly on the ground
        if (hNorm < 0.16) {
          vy = -1 + (hNorm / 0.16) * 0.14;
        }
        // Heavy slumped grain belly widens near base and tapers slightly toward top tie
        const belly = 1.0 + Math.sin(hNorm * Math.PI) * 0.18 - hNorm * 0.24;
        const pinchTop = hNorm > 0.84 ? 1 - ((hNorm - 0.84) / 0.16) * 0.34 : 1.0;
        const lump = 0.94 + rand() * 0.12;
        vx = (vx * belly * pinchTop * lump + leanX * hNorm) * rx;
        vz = (vz * belly * pinchTop * lump + leanZ * hNorm) * rz;
        vy = (vy + 1) * 0.5 * height;
        p.setXYZ(i, vx, vy, vz);
      }
      // Shift min Y exactly to 0.000
      geo.computeBoundingBox();
      if (geo.boundingBox) {
        geo.translate(0, -geo.boundingBox.min.y, 0);
      }
      geo.computeVertexNormals();
      sg.add(new THREE.Mesh(geo, mat));

      // Gathered tied sack neck + rope tie ring
      const tie = new THREE.Mesh(track(new THREE.TorusGeometry(Math.min(rx, rz) * 0.36, 0.015, 6, 12)), ropeMat);
      tie.rotation.x = Math.PI / 2;
      tie.position.set(leanX * rx * 0.9, height * 0.94, leanZ * rz * 0.9);
      sg.add(tie);

      // Slight folded ear peaks at top mouth
      const earGeo = track(new THREE.ConeGeometry(Math.min(rx, rz) * 0.22, 0.11, 6));
      for (const side of [-1, 1]) {
        const ear = new THREE.Mesh(earGeo, mat);
        ear.position.set(leanX * rx * 0.9 + side * rx * 0.24, height * 0.97, leanZ * rz * 0.9);
        ear.rotation.z = -side * 0.65;
        sg.add(ear);
      }
      return sg;
    };

    const sacksGroup = new THREE.Group();
    sacksGroup.name = 'gunny-sacks';

    // Positioned cleanly behind and around seated men (avoiding NPC body overlap!)
    const sackDefs: Array<[number, number, number, number, number, number, number, number, boolean]> = [
      // [x, z, rx, height, rz, leanX, leanZ, rotY, alt]
      [3.16, 0.54, 0.29, 0.72, 0.24, 0.08, -0.06, 0.18, false],
      [3.64, 0.50, 0.31, 0.78, 0.26, -0.10, -0.08, -0.22, true],
      [4.12, 0.52, 0.28, 0.64, 0.25, 0.12, 0.05, 0.34, false],
      [4.62, 0.56, 0.30, 0.74, 0.24, -0.08, -0.05, -0.14, true],
      [4.96, 0.78, 0.24, 0.56, 0.22, -0.12, 0.08, 0.52, false],
      [3.42, 0.98, 0.26, 0.52, 0.24, 0.06, 0.10, -0.45, true],
      [4.56, 1.04, 0.25, 0.46, 0.22, -0.05, 0.08, 0.25, false],
      [3.10, 1.62, 0.24, 0.34, 0.20, 0.14, 0.08, 0.68, true],
      [4.14, 1.56, 0.25, 0.42, 0.22, -0.06, 0.04, -0.32, false],
    ];
    sackDefs.forEach(([sx, sz, rx, h, rz, lx, lz, ry, alt], i) => {
      const sack = makeSackMesh(rx, h, rz, lx, lz, alt ? burlapAltMat : burlapMat, 8100 + i * 37);
      sack.position.set(sx, 0, sz);
      sack.rotation.y = ry;
      sacksGroup.add(sack);
    });
    // One plump horizontal sack slumped diagonally across the back-left upright sacks
    const topSack = makeSackMesh(0.24, 0.54, 0.21, 0.04, 0.04, burlapMat, 9444);
    topSack.position.set(3.40, 0.72, 0.52);
    topSack.rotation.z = Math.PI * 0.46;
    topSack.rotation.y = 0.28;
    sacksGroup.add(topSack);

    root.add(sacksGroup);

    // Note: Seating props (orange-man crate, youth stool, elder concrete block) are owned by
    // CharacterRig inside NpcCrowdBuilder to avoid duplicate overlapping meshes and z-fighting.

    // ------------------------------------------------------------------
    // 4. DISTANT BLUE-TARP STALL near WORLD_LAYOUT.blueStall (5.15, -0.45)
    // ------------------------------------------------------------------
    const bsCfg = WORLD_LAYOUT.blueStall;
    const blueStall = new THREE.Group();
    blueStall.name = 'distant-blue-stall';
    blueStall.position.set(bsCfg.x, 0, bsCfg.z);
    blueStall.rotation.y = -0.2;

    const bw = 1.95;
    const bd = 0.92;
    const bCounterY = 0.84;
    const bTableTop = new THREE.Mesh(track(new THREE.BoxGeometry(bw, 0.04, bd)), woodMat);
    bTableTop.position.y = bCounterY - 0.02;
    blueStall.add(bTableTop);

    for (const lx of [-bw * 0.44, bw * 0.44]) {
      for (const lz of [-bd * 0.42, bd * 0.42]) {
        const leg = new THREE.Mesh(track(new THREE.BoxGeometry(0.068, bCounterY - 0.04, 0.068)), woodDarkMat);
        leg.position.set(lx, (bCounterY - 0.04) * 0.5, lz);
        blueStall.add(leg);
      }
    }

    // Small generic goods bundles on the distant stall table
    const goodsCrate = new THREE.Mesh(track(new THREE.BoxGeometry(0.55, 0.24, 0.42)), burlapMat);
    goodsCrate.position.set(-0.42, bCounterY + 0.12, 0);
    blueStall.add(goodsCrate);
    const goodsBox = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.20, 0.36)), woodDarkMat);
    goodsBox.position.set(0.38, bCounterY + 0.10, -0.04);
    blueStall.add(goodsBox);

    // Bamboo corner poles up to slanted cerulean-blue tarp
    const bLeftBackY = 2.66;
    const bLeftFrontY = 2.24;
    const bRightBackY = 2.54;
    const bRightFrontY = 2.12;
    const sampleBlueY = (lx: number, lz: number): number => {
      const u = (lx + 1.15) / 2.3;
      const v = (lz + 0.65) / 1.3;
      const backY = bLeftBackY + (bRightBackY - bLeftBackY) * u;
      const frontY = bLeftFrontY + (bRightFrontY - bLeftFrontY) * u;
      const base = backY + (frontY - backY) * v;
      const sag = -Math.sin(THREE.MathUtils.clamp(u, 0, 1) * Math.PI) * Math.sin(THREE.MathUtils.clamp(v, 0, 1) * Math.PI) * 0.13;
      return base + sag;
    };

    const bpGeo = (h: number) => track(new THREE.CylinderGeometry(0.026, 0.032, h, 7));
    const poleCoords: [number, number][] = [
      [-1.08, -0.58],
      [1.08, -0.58],
      [-1.08, 0.58],
      [1.08, 0.58],
    ];
    for (const [px, pz] of poleCoords) {
      const h = sampleBlueY(px, pz) + 0.04;
      const pole = new THREE.Mesh(bpGeo(h), bambooMat);
      pole.position.set(px, h * 0.5, pz);
      blueStall.add(pole);
    }

    const bTarpGeo = track(new THREE.PlaneGeometry(2.34, 1.34, 14, 8));
    bTarpGeo.rotateX(-Math.PI / 2);
    const btp = bTarpGeo.attributes.position;
    for (let i = 0; i < btp.count; i++) {
      const lx = btp.getX(i);
      const lz = btp.getZ(i);
      btp.setY(i, sampleBlueY(lx, lz));
    }
    bTarpGeo.computeVertexNormals();
    blueStall.add(new THREE.Mesh(bTarpGeo, blueTarpMat));

    root.add(blueStall);

    // ------------------------------------------------------------------
    // 5. CLASSIC INDIAN CYCLE RICKSHAW (all 3 wheels flush on y = 0!)
    // ------------------------------------------------------------------
    const rCfg = WORLD_LAYOUT.rickshaw;
    const rickshaw = new THREE.Group();
    rickshaw.name = 'cycle-rickshaw';
    rickshaw.position.set(rCfg.x, 0, rCfg.z);
    rickshaw.rotation.y = rCfg.rotationY;

    const rWheelR = 0.37; // outer tire radius -> wheel center at y = 0.37 touches y = 0 EXACTLY
    const rTireTube = 0.022;
    const rTireMajor = rWheelR - rTireTube; // 0.348
    const rRimMajor = 0.318;
    const rInnerRim = 0.304;

    const rTireGeo = track(new THREE.TorusGeometry(rTireMajor, rTireTube, 10, 28));
    const rRimGeo = track(new THREE.TorusGeometry(rRimMajor, 0.012, 8, 28));
    const rHubGeo = track(new THREE.CylinderGeometry(0.032, 0.032, 0.088, 12));
    rHubGeo.rotateX(Math.PI / 2);
    const rUp = new THREE.Vector3(0, 1, 0);

    // Precompute 16 criss-crossed tangential spokes for rickshaw wheels
    const rSpokeSpecs: { pos: THREE.Vector3; quat: THREE.Quaternion; len: number }[] = [];
    for (let side = 0; side < 2; side++) {
      const zF = side === 0 ? 0.026 : -0.026;
      const shift = side === 0 ? 0 : Math.PI / 8;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + shift;
        const twist = i % 2 === 0 ? 1 : -1;
        const pHub = new THREE.Vector3(Math.cos(a) * 0.034, Math.sin(a) * 0.034, zF);
        const pRim = new THREE.Vector3(Math.cos(a + twist * 0.42) * rInnerRim, Math.sin(a + twist * 0.42) * rInnerRim, 0);
        const dir = pRim.clone().sub(pHub);
        rSpokeSpecs.push({
          pos: pHub.clone().add(pRim).multiplyScalar(0.5),
          quat: new THREE.Quaternion().setFromUnitVectors(rUp, dir.clone().normalize()),
          len: dir.length(),
        });
      }
    }
    const rSpokeGeos = rSpokeSpecs.map((s) => track(new THREE.CylinderGeometry(0.0046, 0.0046, s.len, 5)));

    // Wheel sits in YZ plane (normal along X) because rickshaw faces +Z
    const makeRickWheel = (wx: number, wz: number, name: string): THREE.Group => {
      const wg = new THREE.Group();
      wg.name = name;
      wg.position.set(wx, rWheelR, wz);
      wg.rotation.y = Math.PI / 2;

      wg.add(new THREE.Mesh(rTireGeo, tireMat));
      wg.add(new THREE.Mesh(rRimGeo, chromeMat));
      wg.add(new THREE.Mesh(rHubGeo, chromeMat));
      for (let i = 0; i < rSpokeSpecs.length; i++) {
        const s = new THREE.Mesh(rSpokeGeos[i], chromeMat);
        s.position.copy(rSpokeSpecs[i].pos);
        s.quaternion.copy(rSpokeSpecs[i].quat);
        wg.add(s);
      }

      // Curved black steel mudguard hugging upper half of tire
      const fenderGeo = track(new THREE.TorusGeometry(rWheelR + 0.028, 0.026, 6, 18, Math.PI * 0.92));
      const fender = new THREE.Mesh(fenderGeo, rickBlackMat);
      fender.rotation.z = Math.PI * 0.04;
      fender.scale.z = 1.4;
      wg.add(fender);

      return wg;
    };

    const frontWheelZ = 0.84;
    const rearAxleZ = -0.56;
    const rearHalfTrack = 0.46;

    rickshaw.add(makeRickWheel(0, frontWheelZ, 'rickshaw-front-wheel'));
    rickshaw.add(makeRickWheel(-rearHalfTrack, rearAxleZ, 'rickshaw-rear-left-wheel'));
    rickshaw.add(makeRickWheel(rearHalfTrack, rearAxleZ, 'rickshaw-rear-right-wheel'));

    // Helper for tubular frame segment connecting 3D points
    const addTube = (parent: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, radius: number, mat: THREE.Material) => {
      const dir = b.clone().sub(a);
      const mesh = new THREE.Mesh(track(new THREE.CylinderGeometry(radius, radius, dir.length(), 8)), mat);
      mesh.position.copy(a).add(b).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(rUp, dir.normalize());
      parent.add(mesh);
    };

    // Frame nodes
    const headTop = new THREE.Vector3(0, 0.84, 0.66);
    const headBot = new THREE.Vector3(0, 0.68, 0.72);
    const bottomBracket = new THREE.Vector3(0, 0.34, 0.16);
    const seatCluster = new THREE.Vector3(0, 0.78, 0.02);
    const rearLeftHub = new THREE.Vector3(-rearHalfTrack, rWheelR, rearAxleZ);
    const rearRightHub = new THREE.Vector3(rearHalfTrack, rWheelR, rearAxleZ);
    const rearLeftMid = new THREE.Vector3(-0.34, 0.34, -0.18);
    const rearRightMid = new THREE.Vector3(0.34, 0.34, -0.18);

    // Classic curved swan-neck frame + main diamond
    addTube(rickshaw, headTop, headBot, 0.022, rickBlackMat);
    const downCurve = new THREE.CatmullRomCurve3([
      headBot,
      new THREE.Vector3(0, 0.44, 0.50),
      bottomBracket,
    ]);
    rickshaw.add(new THREE.Mesh(track(new THREE.TubeGeometry(downCurve, 12, 0.019, 8, false)), rickBlackMat));
    const topCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.78, 0.68),
      new THREE.Vector3(0, 0.56, 0.38),
      new THREE.Vector3(0, 0.54, 0.09),
    ]);
    rickshaw.add(new THREE.Mesh(track(new THREE.TubeGeometry(topCurve, 12, 0.016, 8, false)), rickBlackMat));
    addTube(rickshaw, bottomBracket, seatCluster, 0.019, rickBlackMat);

    // Rear axle + twin side stays connecting front frame to passenger carriage
    addTube(rickshaw, rearLeftHub, rearRightHub, 0.018, rickBlackMat);
    addTube(rickshaw, bottomBracket, rearLeftMid, 0.016, rickBlackMat);
    addTube(rickshaw, bottomBracket, rearRightMid, 0.016, rickBlackMat);
    addTube(rickshaw, rearLeftMid, new THREE.Vector3(-0.38, 0.37, rearAxleZ), 0.017, rickBlackMat);
    addTube(rickshaw, rearRightMid, new THREE.Vector3(0.38, 0.37, rearAxleZ), 0.017, rickBlackMat);
    addTube(rickshaw, seatCluster, new THREE.Vector3(-0.38, 0.56, -0.44), 0.014, rickBlackMat);
    addTube(rickshaw, seatCluster, new THREE.Vector3(0.38, 0.56, -0.44), 0.014, rickBlackMat);

    // Front fork blades dropping from headBot to front axle
    const frontLeftHub = new THREE.Vector3(-0.056, rWheelR, frontWheelZ);
    const frontRightHub = new THREE.Vector3(0.056, rWheelR, frontWheelZ);
    addTube(rickshaw, headBot.clone().add(new THREE.Vector3(-0.048, -0.02, 0)), frontLeftHub, 0.014, rickBlackMat);
    addTube(rickshaw, headBot.clone().add(new THREE.Vector3(0.048, -0.02, 0)), frontRightHub, 0.014, rickBlackMat);
    const forkCrown = new THREE.Mesh(track(new THREE.BoxGeometry(0.12, 0.036, 0.042)), chromeMat);
    forkCrown.position.copy(headBot);
    rickshaw.add(forkCrown);

    // Chain guard, sprocket & pedals
    const guardCurve = new THREE.Shape();
    guardCurve.absarc(0, 0, 0.095, Math.PI * 0.5, Math.PI * 1.5, false);
    guardCurve.lineTo(0.68, -0.042);
    guardCurve.absarc(0.68, 0, 0.042, Math.PI * 1.5, Math.PI * 0.5, false);
    guardCurve.lineTo(0, 0.095);
    const guardGeo = track(new THREE.ExtrudeGeometry(guardCurve, { depth: 0.026, bevelEnabled: false }));
    guardGeo.rotateY(Math.PI / 2);
    const guard = new THREE.Mesh(guardGeo, rickBlackMat);
    guard.position.set(0.055, 0.34, 0.16);
    rickshaw.add(guard);

    for (const side of [-1, 1]) {
      const armDir = side;
      addTube(
        rickshaw,
        new THREE.Vector3(side * 0.085, 0.34, 0.16),
        new THREE.Vector3(side * 0.095, 0.34 + armDir * 0.13, 0.16 + armDir * 0.08),
        0.009,
        chromeMat,
      );
      const pedal = new THREE.Mesh(track(new THREE.BoxGeometry(0.085, 0.024, 0.068)), tireMat);
      pedal.position.set(side * 0.145, 0.34 + armDir * 0.13, 0.16 + armDir * 0.08);
      rickshaw.add(pedal);
    }

    // Rider saddle on chrome seatpost
    addTube(rickshaw, seatCluster, new THREE.Vector3(0, 0.90, 0.0), 0.014, chromeMat);
    const saddleGeo = track(new THREE.SphereGeometry(0.115, 10, 8));
    saddleGeo.scale(0.85, 0.34, 1.35);
    const saddle = new THREE.Mesh(saddleGeo, rickSeatMat);
    saddle.position.set(0, 0.92, -0.01);
    rickshaw.add(saddle);

    // ------------------------------------------------------------------
    // STEERABLE HANDLEBARS + GLEAMING BRASS BELL (pivots on triggerBell!)
    // ------------------------------------------------------------------
    const steeringGroup = new THREE.Group();
    steeringGroup.name = 'rickshaw-steering';
    steeringGroup.userData.dynamic = true;
    steeringGroup.position.copy(headTop);

    addTube(steeringGroup, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.21, -0.05), 0.014, chromeMat);
    const hbarCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.26, 0.18, -0.17),
      new THREE.Vector3(-0.18, 0.22, -0.06),
      new THREE.Vector3(0, 0.22, -0.04),
      new THREE.Vector3(0.18, 0.22, -0.06),
      new THREE.Vector3(0.26, 0.18, -0.17),
    ]);
    steeringGroup.add(new THREE.Mesh(track(new THREE.TubeGeometry(hbarCurve, 18, 0.013, 7, false)), chromeMat));

    // Ribbed dark rubber hand grips
    for (const side of [-1, 1]) {
      const grip = new THREE.Mesh(track(new THREE.CylinderGeometry(0.019, 0.019, 0.11, 10)), tireMat);
      grip.position.set(side * 0.24, 0.19, -0.145);
      grip.rotation.x = Math.PI * 0.42;
      grip.rotation.z = side * 0.56;
      steeringGroup.add(grip);
    }

    // Gleaming brass bicycle bell mounted on the right handlebar!
    const bellGroup = new THREE.Group();
    bellGroup.name = 'rickshaw-brass-bell';
    bellGroup.userData.dynamic = true;
    bellGroup.position.set(0.155, 0.242, -0.058);
    const bellBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.032, 0.032, 0.014, 14)), chromeMat);
    bellGroup.add(bellBase);
    const bellDome = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.034, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52)),
      brassBellMat,
    );
    bellDome.position.y = 0.005;
    bellGroup.add(bellDome);
    const bellTopNut = new THREE.Mesh(track(new THREE.SphereGeometry(0.009, 8, 6)), chromeMat);
    bellTopNut.position.y = 0.041;
    bellGroup.add(bellTopNut);
    const striker = new THREE.Mesh(track(new THREE.BoxGeometry(0.026, 0.008, 0.01)), chromeMat);
    striker.position.set(-0.032, 0.008, 0);
    bellGroup.add(striker);
    steeringGroup.add(bellGroup);

    // Vintage round chrome headlamp tucked ahead of steering stem
    const lamp = new THREE.Mesh(track(new THREE.CylinderGeometry(0.038, 0.028, 0.068, 12)), chromeMat);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(0, 0.09, 0.065);
    steeringGroup.add(lamp);

    rickshaw.add(steeringGroup);

    // ------------------------------------------------------------------
    // PASSENGER CARRIAGE, PADDED SEAT, RED PIPING, ARMRESTS & FOLDED CANOPY
    // ------------------------------------------------------------------
    // Footboard deck + front lip apron
    const footboard = new THREE.Mesh(track(new THREE.BoxGeometry(0.84, 0.036, 0.42)), woodDarkMat);
    footboard.position.set(0, 0.34, -0.18);
    rickshaw.add(footboard);
    const frontGuardPanel = new THREE.Mesh(track(new THREE.BoxGeometry(0.84, 0.14, 0.028)), rickBlackMat);
    frontGuardPanel.position.set(0, 0.40, 0.025);
    rickshaw.add(frontGuardPanel);

    // Rear carriage box with red decorative accent panels (sits cleanly over axle at y = 0.37)
    const seatBox = new THREE.Mesh(track(new THREE.BoxGeometry(0.84, 0.21, 0.44)), rickBlackMat);
    seatBox.position.set(0, 0.485, -0.60);
    rickshaw.add(seatBox);
    const frontAccentPanel = new THREE.Mesh(track(new THREE.BoxGeometry(0.72, 0.13, 0.016)), rickRedMat);
    frontAccentPanel.position.set(0, 0.485, -0.378);
    rickshaw.add(frontAccentPanel);

    // Thick padded passenger cushion
    const cushion = new THREE.Mesh(track(new THREE.BoxGeometry(0.82, 0.095, 0.42)), rickSeatMat);
    cushion.position.set(0, 0.625, -0.58);
    rickshaw.add(cushion);

    // Red piping along front & side cushion borders
    const frontPipe = new THREE.Mesh(track(new THREE.CylinderGeometry(0.011, 0.011, 0.83, 8)), rickRedMat);
    frontPipe.rotation.z = Math.PI / 2;
    frontPipe.position.set(0, 0.668, -0.372);
    rickshaw.add(frontPipe);
    for (const sx of [-0.41, 0.41]) {
      const sidePipe = new THREE.Mesh(track(new THREE.CylinderGeometry(0.01, 0.01, 0.42, 8)), rickRedMat);
      sidePipe.rotation.x = Math.PI / 2;
      sidePipe.position.set(sx, 0.668, -0.58);
      rickshaw.add(sidePipe);
    }

    // Reclined padded backrest + red trim piping
    const backrestGroup = new THREE.Group();
    backrestGroup.position.set(0, 0.91, -0.82);
    backrestGroup.rotation.x = -0.22;
    backrestGroup.add(new THREE.Mesh(track(new THREE.BoxGeometry(0.84, 0.50, 0.09)), rickSeatMat));
    const backShell = new THREE.Mesh(track(new THREE.BoxGeometry(0.86, 0.52, 0.025)), rickBlackMat);
    backShell.position.z = -0.052;
    backrestGroup.add(backShell);
    const backTopPipe = new THREE.Mesh(track(new THREE.CylinderGeometry(0.012, 0.012, 0.85, 8)), rickRedMat);
    backTopPipe.rotation.z = Math.PI / 2;
    backTopPipe.position.set(0, 0.252, 0.036);
    backrestGroup.add(backTopPipe);
    for (const sx of [-0.42, 0.42]) {
      const sideBackPipe = new THREE.Mesh(track(new THREE.CylinderGeometry(0.011, 0.011, 0.50, 8)), rickRedMat);
      sideBackPipe.position.set(sx, 0, 0.036);
      backrestGroup.add(sideBackPipe);
    }
    rickshaw.add(backrestGroup);

    // Graceful curved tubular metal armrests
    for (const sx of [-0.435, 0.435]) {
      const armCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx, 0.85, -0.80),
        new THREE.Vector3(sx, 0.85, -0.49),
        new THREE.Vector3(sx, 0.78, -0.39),
        new THREE.Vector3(sx, 0.57, -0.39),
      ]);
      rickshaw.add(new THREE.Mesh(track(new THREE.TubeGeometry(armCurve, 14, 0.014, 7, false)), chromeMat));
    }

    // Small rear red reflectors
    for (const sx of [-0.34, 0.34]) {
      const refl = new THREE.Mesh(track(new THREE.CylinderGeometry(0.028, 0.028, 0.016, 10)), rickRedMat);
      refl.rotation.x = Math.PI / 2;
      refl.position.set(sx, 0.48, -0.83);
      rickshaw.add(refl);
    }

    // Folded black canvas accordion canopy behind the seat backrest
    const canopyGroup = new THREE.Group();
    canopyGroup.name = 'rickshaw-folded-canopy';
    const hoodPivots = [
      { y: 1.24, z: -0.96, rx: -0.45 },
      { y: 1.15, z: -1.04, rx: -0.78 },
      { y: 1.03, z: -1.10, rx: -1.12 },
    ];
    for (const hp of hoodPivots) {
      const bowCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.44, 0.84, -0.84),
        new THREE.Vector3(-0.43, hp.y, hp.z),
        new THREE.Vector3(0, hp.y + 0.07, hp.z - 0.02),
        new THREE.Vector3(0.43, hp.y, hp.z),
        new THREE.Vector3(0.44, 0.84, -0.84),
      ]);
      canopyGroup.add(new THREE.Mesh(track(new THREE.TubeGeometry(bowCurve, 18, 0.012, 6, false)), rickBlackMat));
    }

    // Gathered pleated black canvas folds draped over the folded bows
    const clothGeo = track(new THREE.CylinderGeometry(0.36, 0.38, 0.88, 18, 6, true, Math.PI * 0.12, Math.PI * 0.76));
    clothGeo.rotateZ(Math.PI / 2);
    const cp = clothGeo.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const cx = cp.getX(i);
      const cy = cp.getY(i);
      const cz = cp.getZ(i);
      const fold = Math.sin(cz * 24) * 0.022;
      cp.setY(i, cy + fold);
      cp.setX(i, cx * (1 + Math.sin(cz * 14) * 0.035));
    }
    clothGeo.computeVertexNormals();
    const foldedHood = new THREE.Mesh(clothGeo, rickCanopyMat);
    foldedHood.scale.set(1.0, 1.05, 0.65);
    foldedHood.position.set(0, 0.85, -0.97);
    foldedHood.rotation.x = -0.42;
    canopyGroup.add(foldedHood);

    rickshaw.add(canopyGroup);

    // Subtle kick stand strut under front passenger frame? Already 3 wheels firmly grounded on y=0!
    root.add(rickshaw);

    applyShadows(root, true, true);

    const bellAnimTimerRef = () => this.bellAnimTimer;
    const stepBell = (dt: number) => {
      this.bellAnimTimer = Math.max(0, this.bellAnimTimer - dt);
      const elapsed = 1.15 - this.bellAnimTimer;
      const decay = Math.exp(-elapsed * 3.6);
      steeringGroup.rotation.y = Math.sin(elapsed * 16) * 0.14 * decay;
      bellGroup.rotation.z = Math.sin(elapsed * 42) * 0.16 * decay;
      striker.rotation.z = Math.abs(Math.sin(elapsed * 34)) * 0.55 * decay;
    };

    const bellAnimator: AnimatedEntity = {
      id: 'rickshaw-bell',
      update(_elapsedTime: number, deltaTime: number): void {
        if (bellAnimTimerRef() > 0) {
          stepBell(deltaTime);
        } else {
          steeringGroup.rotation.y = 0;
          bellGroup.rotation.z = 0;
          striker.rotation.z = 0;
        }
      },
    };

    const inter = WORLD_LAYOUT.interactions.rickshaw;
    const trigger = () => this.triggerBell();
    const interactables: Interactable[] = [
      {
        id: 'rickshaw',
        label: 'Cycle Rickshaw',
        actionVerb: 'Ring Bell',
        position: new THREE.Vector3(inter.x, inter.y, inter.z),
        radius: inter.radius,
        icon: 'bell',
        onInteract(ctx) {
          trigger();
          ctx.playSound('bell');
          ctx.triggerKidAction('wave');
          ctx.showToast('Cycle Rickshaw', 'Tring-tring! Ready for a ride down the lane?');
        },
      },
    ];

    return {
      group: root,
      animated: [bellAnimator],
      interactables,
      disposables,
    };
  }
}
