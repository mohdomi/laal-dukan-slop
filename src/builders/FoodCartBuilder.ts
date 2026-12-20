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

interface SteamPuff {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  phase: number;
  speed: number;
  driftX: number;
  driftZ: number;
  baseScale: number;
}

export class FoodCartBuilder implements SceneModule {
  public readonly name = 'food-cart';
  private readonly materials: PainterlyMaterials;

  constructor(materials: PainterlyMaterials) {
    this.materials = materials;
  }

  public build(): SceneBuildResult {
    const cfg = WORLD_LAYOUT.foodCart;
    const root = new THREE.Group();
    root.name = 'food-cart-root';
    root.position.set(cfg.centerX, 0, cfg.centerZ);

    const disposables: { dispose(): void }[] = [];
    const track = <T extends { dispose(): void }>(obj: T): T => {
      disposables.push(obj);
      return obj;
    };

    const woodMap = this.materials.textures.getWood('cart-warm', PALETTE.cartWoodLit, PALETTE.cartWoodDark);
    const woodMat = this.materials.createGouache('cart-wood-lit', {
      map: woodMap,
      roughness: 0.88,
      shadowTint: PALETTE.cartWoodDark,
      shadowStrength: 0.52,
    });
    const woodMidMat = this.materials.createGouache('cart-wood-mid', {
      color: PALETTE.cartWoodMid,
      map: woodMap,
      roughness: 0.9,
      shadowTint: '#2b180d',
      shadowStrength: 0.58,
    });
    const woodDarkMat = this.materials.createGouache('cart-wood-dark', {
      color: PALETTE.cartWoodDark,
      roughness: 0.92,
      shadowTint: '#1d120b',
      shadowStrength: 0.62,
    });
    const trimAccentMat = this.materials.createGouache('cart-trim-ochre', {
      color: '#c98642',
      roughness: 0.86,
      shadowTint: '#4d2b16',
      shadowStrength: 0.5,
    });
    const trimRedMat = this.materials.createGouache('cart-trim-red', {
      color: '#9e3824',
      roughness: 0.88,
      shadowTint: '#361310',
      shadowStrength: 0.55,
    });
    const tireMat = this.materials.createGouache('wheel-tire', {
      color: PALETTE.wheelTire,
      roughness: 0.92,
      metalness: 0.05,
      shadowTint: '#121922',
      shadowStrength: 0.6,
    });
    const rimMat = this.materials.createGouache('wheel-rim', {
      color: PALETTE.wheelRim,
      roughness: 0.34,
      metalness: 0.72,
      flatShading: false,
      shadowTint: PALETTE.streetMidShadow,
      shadowStrength: 0.42,
    });
    const ironMat = this.materials.createGouache('cart-iron', {
      color: '#32383f',
      roughness: 0.58,
      metalness: 0.55,
      shadowTint: '#18222d',
      shadowStrength: 0.55,
    });
    const steelMat = this.materials.createGouache('cart-steel', {
      color: PALETTE.steelBright,
      roughness: 0.24,
      metalness: 0.84,
      flatShading: false,
      shadowTint: PALETTE.steelDark,
      shadowStrength: 0.45,
    });
    const steelDarkMat = this.materials.createGouache('cart-steel-dark', {
      color: '#8f989e',
      roughness: 0.36,
      metalness: 0.75,
      flatShading: false,
      shadowTint: '#3d464f',
      shadowStrength: 0.5,
    });
    const brassMat = this.materials.createGouache('cart-brass', {
      color: '#c9a148',
      roughness: 0.3,
      metalness: 0.8,
      shadowTint: '#4f3818',
      shadowStrength: 0.42,
    });
    const murmuraMat = this.materials.createGouache('cart-murmura', {
      color: PALETTE.murmuraWhite,
      roughness: 0.96,
      flatShading: true,
      shadowTint: PALETTE.murmuraShade,
      shadowStrength: 0.52,
    });
    const paperConeMat = this.materials.createGouache('cart-paper-cone', {
      color: PALETTE.paperCone,
      roughness: 0.95,
      side: THREE.DoubleSide,
      shadowTint: '#b4977b',
      shadowStrength: 0.45,
    });
    const glassMat = this.materials.createGouache('cart-jar-glass', {
      color: '#e8f0ee',
      roughness: 0.14,
      metalness: 0.12,
      flatShading: false,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
    });
    const masalaYellowMat = this.materials.createGouache('cart-masala-yellow', {
      color: PALETTE.masalaYellow,
      roughness: 0.88,
      shadowTint: '#8a5d14',
      shadowStrength: 0.5,
    });
    const masalaRedMat = this.materials.createGouache('cart-masala-red', {
      color: PALETTE.masalaRed,
      roughness: 0.72,
      shadowTint: '#421210',
      shadowStrength: 0.58,
    });
    const chutneyGreenMat = this.materials.createGouache('cart-chutney-green', {
      color: PALETTE.chutneyGreen,
      roughness: 0.78,
      shadowTint: '#1f2e12',
      shadowStrength: 0.55,
    });
    const onionMat = this.materials.createGouache('cart-onion', {
      color: PALETTE.onionPurple,
      roughness: 0.82,
      shadowTint: '#40182b',
      shadowStrength: 0.5,
    });
    const onionLightMat = this.materials.createGouache('cart-onion-light', {
      color: '#c98ca4',
      roughness: 0.82,
      shadowTint: '#6c2e48',
      shadowStrength: 0.45,
    });
    const chaatMixMat = this.materials.createGouache('cart-chaat-mix', {
      color: '#d9a446',
      roughness: 0.9,
      flatShading: true,
      shadowTint: '#7a4d1e',
      shadowStrength: 0.5,
    });
    const clothMat = this.materials.createGouache('cart-towel', {
      color: '#d8c3a5',
      roughness: 0.96,
      side: THREE.DoubleSide,
      shadowTint: '#7a6350',
      shadowStrength: 0.52,
    });

    // ------------------------------------------------------------------
    // 1. FOUR LARGE SPOKED WHEELS (outer edge EXACTLY flush on y = 0)
    // ------------------------------------------------------------------
    const wheelR = cfg.wheelRadius; // 0.41
    const tireTubeR = 0.025;
    const tireMajorR = wheelR - tireTubeR; // 0.385 -> bottom touches y = 0.000
    const rimMajorR = 0.352;
    const rimTubeR = 0.014;
    const innerRimR = 0.336;
    const wheelCenterY = wheelR;
    const wheelX = 0.68;
    const frontWheelZ = 0.47;
    const rearWheelZ = -0.47;

    const tireGeo = track(new THREE.TorusGeometry(tireMajorR, tireTubeR, 10, 30));
    const rimGeo = track(new THREE.TorusGeometry(rimMajorR, rimTubeR, 8, 30));
    const innerRimGeo = track(new THREE.TorusGeometry(innerRimR, 0.007, 6, 30));
    const hubGeo = track(new THREE.CylinderGeometry(0.044, 0.044, 0.095, 14));
    hubGeo.rotateX(Math.PI / 2);
    const flangeGeo = track(new THREE.CylinderGeometry(0.056, 0.056, 0.012, 16));
    flangeGeo.rotateX(Math.PI / 2);
    const hubCapGeo = track(new THREE.SphereGeometry(0.032, 10, 8));
    hubCapGeo.scale(1, 1, 0.55);
    const valveGeo = track(new THREE.CylinderGeometry(0.005, 0.005, 0.026, 6));

    // Shared spoke vector computation (16 criss-crossed tangential wire spokes per wheel)
    const up = new THREE.Vector3(0, 1, 0);
    const spokeSpecs: { pos: THREE.Vector3; quat: THREE.Quaternion; len: number }[] = [];
    const spokesPerFlange = 8;
    for (let side = 0; side < 2; side++) {
      const zFlange = side === 0 ? 0.032 : -0.032;
      const flangeAngleShift = side === 0 ? 0 : Math.PI / spokesPerFlange;
      for (let i = 0; i < spokesPerFlange; i++) {
        const baseAngle = (i / spokesPerFlange) * Math.PI * 2 + flangeAngleShift;
        const twistDir = i % 2 === 0 ? 1 : -1;
        const hubAngle = baseAngle;
        const rimAngle = baseAngle + twistDir * 0.44;
        const pHub = new THREE.Vector3(Math.cos(hubAngle) * 0.046, Math.sin(hubAngle) * 0.046, zFlange);
        const pRim = new THREE.Vector3(Math.cos(rimAngle) * innerRimR, Math.sin(rimAngle) * innerRimR, 0);
        const dir = pRim.clone().sub(pHub);
        const len = dir.length();
        const pos = pHub.clone().add(pRim).multiplyScalar(0.5);
        const quat = new THREE.Quaternion().setFromUnitVectors(up, dir.normalize());
        spokeSpecs.push({ pos, quat, len });
      }
    }
    const spokeGeo = track(new THREE.CylinderGeometry(0.0054, 0.0054, spokeSpecs[0].len, 5));

    const buildSpokedWheel = (wx: number, wz: number, facingOutZ: number, name: string): THREE.Group => {
      const wg = new THREE.Group();
      wg.name = name;
      wg.position.set(wx, wheelCenterY, wz);

      const tire = new THREE.Mesh(tireGeo, tireMat);
      wg.add(tire);

      const rim = new THREE.Mesh(rimGeo, rimMat);
      wg.add(rim);

      const innerRim = new THREE.Mesh(innerRimGeo, ironMat);
      wg.add(innerRim);

      const hub = new THREE.Mesh(hubGeo, ironMat);
      wg.add(hub);

      const frontFlange = new THREE.Mesh(flangeGeo, rimMat);
      frontFlange.position.z = 0.032;
      wg.add(frontFlange);

      const rearFlange = new THREE.Mesh(flangeGeo, rimMat);
      rearFlange.position.z = -0.032;
      wg.add(rearFlange);

      const cap = new THREE.Mesh(hubCapGeo, brassMat);
      cap.position.z = facingOutZ * 0.05;
      wg.add(cap);

      const valve = new THREE.Mesh(valveGeo, brassMat);
      valve.position.set(0, innerRimR - 0.012, 0);
      wg.add(valve);

      const spokeInst = new THREE.InstancedMesh(spokeGeo, rimMat, spokeSpecs.length);
      const sDummy = new THREE.Object3D();
      for (let i = 0; i < spokeSpecs.length; i++) {
        const spec = spokeSpecs[i];
        sDummy.position.copy(spec.pos);
        sDummy.quaternion.copy(spec.quat);
        sDummy.scale.set(1, 1, 1);
        sDummy.updateMatrix();
        spokeInst.setMatrixAt(i, sDummy.matrix);
      }
      spokeInst.instanceMatrix.needsUpdate = true;
      wg.add(spokeInst);

      return wg;
    };

    const wheelsGroup = new THREE.Group();
    wheelsGroup.name = 'food-cart-wheels';
    wheelsGroup.add(buildSpokedWheel(-wheelX, frontWheelZ, 1, 'wheel-front-left'));
    wheelsGroup.add(buildSpokedWheel(wheelX, frontWheelZ, 1, 'wheel-front-right'));
    wheelsGroup.add(buildSpokedWheel(-wheelX, rearWheelZ, -1, 'wheel-rear-left'));
    wheelsGroup.add(buildSpokedWheel(wheelX, rearWheelZ, -1, 'wheel-rear-right'));

    // Iron axles running straight from rear wheel hub to front wheel hub
    const axleGeo = track(new THREE.CylinderGeometry(0.018, 0.018, frontWheelZ - rearWheelZ + 0.08, 10));
    axleGeo.rotateX(Math.PI / 2);
    for (const wx of [-wheelX, wheelX]) {
      const axle = new THREE.Mesh(axleGeo, ironMat);
      axle.position.set(wx, wheelCenterY, 0);
      wheelsGroup.add(axle);

      // Axle bracket straps rising cleanly to the cart lower frame
      for (const bz of [-0.36, 0.36]) {
        const clamp = new THREE.Mesh(track(new THREE.BoxGeometry(0.052, 0.056, 0.05)), ironMat);
        clamp.position.set(wx, wheelCenterY, bz);
        wheelsGroup.add(clamp);

        const strut = new THREE.Mesh(track(new THREE.BoxGeometry(0.036, 0.16, 0.036)), ironMat);
        strut.position.set(wx, wheelCenterY + 0.085, bz);
        wheelsGroup.add(strut);
      }

      // Curved wooden wheel-arch braces on the front & rear outer sides
      for (const wz of [frontWheelZ, rearWheelZ]) {
        const archGeo = track(new THREE.TorusGeometry(wheelR + 0.042, 0.024, 6, 16, Math.PI * 0.62));
        const arch = new THREE.Mesh(archGeo, woodDarkMat);
        arch.position.set(wx, wheelCenterY, wz);
        arch.rotation.z = Math.PI * 0.19;
        wheelsGroup.add(arch);

        // Diagonal wooden brace arms down to axle block
        const dirZ = Math.sign(wz);
        for (const sideX of [-1, 1]) {
          const brace = new THREE.Mesh(track(new THREE.BoxGeometry(0.038, 0.44, 0.032)), woodMidMat);
          brace.position.set(wx + sideX * 0.24, 0.65, dirZ * 0.405);
          brace.rotation.z = -sideX * 0.62;
          wheelsGroup.add(brace);
        }
      }
    }
    root.add(wheelsGroup);

    // ------------------------------------------------------------------
    // 2. WOODEN FRAME, APRON SKIRT, UNDERCARRIAGE SHELF & COUNTERTOP
    // ------------------------------------------------------------------
    const frameGroup = new THREE.Group();
    frameGroup.name = 'food-cart-frame';

    const bodyW = 2.04;
    const bodyD = 0.78; // fits cleanly between rear/front wheels at ±0.47
    const bodyBottomY = 0.52;
    const bodyTopY = cfg.counterY - 0.045; // 0.895
    const bodyH = bodyTopY - bodyBottomY; // 0.375

    // Undercarriage longitudinal chassis rails (y = 0.48..0.54)
    const railGeo = track(new THREE.BoxGeometry(bodyW + 0.14, 0.06, 0.065));
    for (const rz of [-bodyD * 0.5 + 0.025, bodyD * 0.5 - 0.025]) {
      const rail = new THREE.Mesh(railGeo, woodDarkMat);
      rail.position.set(0, bodyBottomY - 0.015, rz);
      frameGroup.add(rail);
    }

    // Slatted lower undercarriage shelf (y = 0.495)
    const slatCount = 5;
    const slatGeo = track(new THREE.BoxGeometry(bodyW - 0.08, 0.024, 0.115));
    for (let i = 0; i < slatCount; i++) {
      const sz = -0.28 + (i / (slatCount - 1)) * 0.56;
      const slat = new THREE.Mesh(slatGeo, woodMidMat);
      slat.position.set(0, 0.495, sz);
      frameGroup.add(slat);
    }

    // Cross-braced X struts underneath the shelf
    const crossLen = Math.hypot(bodyW - 0.3, bodyD - 0.16);
    const diagGeo = track(new THREE.BoxGeometry(crossLen, 0.026, 0.036));
    const diagAngle = Math.atan2(bodyD - 0.16, bodyW - 0.3);
    const diagA = new THREE.Mesh(diagGeo, woodDarkMat);
    diagA.position.set(0, 0.472, 0);
    diagA.rotation.y = diagAngle;
    frameGroup.add(diagA);
    const diagB = new THREE.Mesh(diagGeo, woodDarkMat);
    diagB.position.set(0, 0.472, 0);
    diagB.rotation.y = -diagAngle;
    frameGroup.add(diagB);

    // Main recessed wooden apron box
    const apronBox = new THREE.Mesh(track(new THREE.BoxGeometry(bodyW, bodyH, bodyD)), woodMat);
    apronBox.position.set(0, bodyBottomY + bodyH * 0.5, 0);
    frameGroup.add(apronBox);

    // Horizontal painted plank grooves / raised mouldings on front & back apron
    const frontStripGeo = track(new THREE.BoxGeometry(bodyW + 0.02, 0.032, 0.02));
    for (const fz of [-bodyD * 0.5 - 0.008, bodyD * 0.5 + 0.008]) {
      const botTrim = new THREE.Mesh(frontStripGeo, woodDarkMat);
      botTrim.position.set(0, bodyBottomY + 0.02, fz);
      frameGroup.add(botTrim);
      const topTrim = new THREE.Mesh(frontStripGeo, woodDarkMat);
      topTrim.position.set(0, bodyTopY - 0.022, fz);
      frameGroup.add(topTrim);
    }

    // Decorative traditional painted ochre/vermilion panel rectangles on front skirt
    const panelW = 0.52;
    for (const px of [-0.62, 0, 0.62]) {
      const outerPanel = new THREE.Mesh(
        track(new THREE.BoxGeometry(panelW, 0.22, 0.016)),
        trimRedMat,
      );
      outerPanel.position.set(px, bodyBottomY + bodyH * 0.5, bodyD * 0.5 + 0.009);
      frameGroup.add(outerPanel);

      const innerPanel = new THREE.Mesh(
        track(new THREE.BoxGeometry(panelW - 0.08, 0.14, 0.018)),
        trimAccentMat,
      );
      innerPanel.position.set(px, bodyBottomY + bodyH * 0.5, bodyD * 0.5 + 0.012);
      frameGroup.add(innerPanel);

      const diamond = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.068, 0.068, 0.02)),
        woodDarkMat,
      );
      diamond.position.set(px, bodyBottomY + bodyH * 0.5, bodyD * 0.5 + 0.014);
      diamond.rotation.z = Math.PI / 4;
      frameGroup.add(diamond);
    }

    // Sturdy corner posts
    const postGeo = track(new THREE.BoxGeometry(0.072, bodyH + 0.08, 0.072));
    for (const px of [-bodyW * 0.5 + 0.02, bodyW * 0.5 - 0.02]) {
      for (const pz of [-bodyD * 0.5 + 0.02, bodyD * 0.5 - 0.02]) {
        const post = new THREE.Mesh(postGeo, woodDarkMat);
        post.position.set(px, bodyBottomY + bodyH * 0.5 - 0.015, pz);
        frameGroup.add(post);
      }
    }

    // Overhanging wooden countertop slab (top EXACTLY at y = cfg.counterY = 0.94)
    const counterThickness = 0.045;
    const counterTopY = cfg.counterY;
    const counterGeo = track(new THREE.BoxGeometry(cfg.width, counterThickness, cfg.depth));
    const counterMesh = new THREE.Mesh(counterGeo, woodMat);
    counterMesh.position.set(0, counterTopY - counterThickness * 0.5, 0);
    frameGroup.add(counterMesh);

    // Subtle dark front/side edge banding around the countertop
    const longLipGeo = track(new THREE.BoxGeometry(cfg.width + 0.02, 0.056, 0.022));
    for (const lz of [-cfg.depth * 0.5 - 0.008, cfg.depth * 0.5 + 0.008]) {
      const lip = new THREE.Mesh(longLipGeo, woodDarkMat);
      lip.position.set(0, counterTopY - 0.022, lz);
      frameGroup.add(lip);
    }
    const shortLipGeo = track(new THREE.BoxGeometry(0.022, 0.056, cfg.depth + 0.02));
    for (const lx of [-cfg.width * 0.5 - 0.008, cfg.width * 0.5 + 0.008]) {
      const lip = new THREE.Mesh(shortLipGeo, woodDarkMat);
      lip.position.set(lx, counterTopY - 0.022, 0);
      frameGroup.add(lip);
    }

    // Side wooden push handles
    const armGeo = track(new THREE.BoxGeometry(0.24, 0.042, 0.042));
    const barGeo = track(new THREE.CylinderGeometry(0.02, 0.02, 0.68, 10));
    barGeo.rotateX(Math.PI / 2);
    for (const sx of [-1, 1]) {
      for (const sz of [-0.30, 0.30]) {
        const arm = new THREE.Mesh(armGeo, woodDarkMat);
        arm.position.set(sx * (cfg.width * 0.5 + 0.08), counterTopY - 0.09, sz);
        arm.rotation.z = sx * 0.14;
        frameGroup.add(arm);
      }
      const handleBar = new THREE.Mesh(barGeo, woodMidMat);
      handleBar.position.set(sx * (cfg.width * 0.5 + 0.18), counterTopY - 0.075, 0);
      frameGroup.add(handleBar);
    }

    // Small draped hand cloth over the left-front counter edge
    const clothGeo = track(new THREE.PlaneGeometry(0.24, 0.32, 6, 8));
    const cPos = clothGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const cx = cPos.getX(i);
      const cy = cPos.getY(i);
      const wave = Math.sin(cx * 28) * 0.012 + Math.cos(cy * 14) * 0.008;
      // Top part drapes flat backward slightly, bottom hangs down
      if (cy > 0.08) {
        const t = (cy - 0.08) / 0.08;
        cPos.setZ(i, -t * 0.12 + wave * 0.4);
        cPos.setY(i, 0.08 + t * 0.005);
      } else {
        cPos.setZ(i, wave + (0.08 - cy) * 0.04);
      }
    }
    clothGeo.computeVertexNormals();
    const cloth = new THREE.Mesh(clothGeo, clothMat);
    cloth.position.set(-0.92, counterTopY - 0.08, cfg.depth * 0.5 + 0.025);
    frameGroup.add(cloth);

    root.add(frameGroup);

    // ------------------------------------------------------------------
    // 3. COUNTERTOP FOOD & UTENSILS (every base resting flush at y = 0.94)
    // ------------------------------------------------------------------
    const topGroup = new THREE.Group();
    topGroup.name = 'food-cart-top';
    const ty = counterTopY;

    // (a) Two shiny stainless-steel canisters (dabbas) with domed lids on the left
    const addSteelDabba = (dx: number, dz: number, radius: number, height: number) => {
      const dg = new THREE.Group();
      dg.position.set(dx, ty, dz);

      const body = new THREE.Mesh(track(new THREE.CylinderGeometry(radius, radius * 0.97, height, 18)), steelMat);
      body.position.y = height * 0.5;
      dg.add(body);

      const baseRing = new THREE.Mesh(track(new THREE.TorusGeometry(radius * 0.98, 0.006, 6, 18)), steelDarkMat);
      baseRing.rotation.x = Math.PI / 2;
      baseRing.position.y = 0.006;
      dg.add(baseRing);

      const collar = new THREE.Mesh(track(new THREE.TorusGeometry(radius * 1.03, 0.009, 8, 20)), steelDarkMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.y = height - 0.014;
      dg.add(collar);

      const lidRim = new THREE.Mesh(track(new THREE.CylinderGeometry(radius * 1.04, radius * 1.04, 0.026, 18)), steelMat);
      lidRim.position.y = height + 0.008;
      dg.add(lidRim);

      const dome = new THREE.Mesh(
        track(new THREE.SphereGeometry(radius * 1.02, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.45)),
        steelMat,
      );
      dome.scale.y = 0.48;
      dome.position.y = height + 0.012;
      dg.add(dome);

      const knobStem = new THREE.Mesh(track(new THREE.CylinderGeometry(0.01, 0.012, 0.02, 8)), steelDarkMat);
      knobStem.position.y = height + 0.012 + radius * 0.44;
      dg.add(knobStem);

      const knob = new THREE.Mesh(track(new THREE.SphereGeometry(0.022, 10, 8)), brassMat);
      knob.position.y = height + 0.012 + radius * 0.44 + 0.016;
      dg.add(knob);

      topGroup.add(dg);
    };
    addSteelDabba(-0.78, -0.10, 0.112, 0.255);
    addSteelDabba(-0.52, -0.14, 0.098, 0.205);

    // (b) Small yellow chutney/mustard squeeze bottle next to canisters
    const bottle = new THREE.Group();
    bottle.position.set(-0.38, ty, 0.10);
    const bBody = new THREE.Mesh(track(new THREE.CylinderGeometry(0.036, 0.04, 0.155, 14)), masalaYellowMat);
    bBody.position.y = 0.0775;
    bottle.add(bBody);
    const bShoulder = new THREE.Mesh(track(new THREE.CylinderGeometry(0.022, 0.036, 0.028, 14)), masalaYellowMat);
    bShoulder.position.y = 0.169;
    bottle.add(bShoulder);
    const bCap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.024, 0.024, 0.022, 12)), paperConeMat);
    bCap.position.y = 0.194;
    bottle.add(bCap);
    const bNozzle = new THREE.Mesh(track(new THREE.ConeGeometry(0.01, 0.042, 10)), masalaYellowMat);
    bNozzle.position.y = 0.226;
    bottle.add(bNozzle);
    topGroup.add(bottle);

    // (c) Wide gleaming steel mixing bowl (parat) in the center with golden chaat mix
    const bowlGroup = new THREE.Group();
    bowlGroup.position.set(-0.04, ty, -0.04);

    const bowlPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.165, 0.0),
      new THREE.Vector2(0.22, 0.036),
      new THREE.Vector2(0.265, 0.105),
      new THREE.Vector2(0.292, 0.118),
      new THREE.Vector2(0.278, 0.124),
      new THREE.Vector2(0.252, 0.105),
      new THREE.Vector2(0.205, 0.04),
      new THREE.Vector2(0.155, 0.014),
      new THREE.Vector2(0.0, 0.014),
    ];
    const bowlGeo = track(new THREE.LatheGeometry(bowlPts, 24));
    bowlGroup.add(new THREE.Mesh(bowlGeo, steelMat));

    const rimRing = new THREE.Mesh(track(new THREE.TorusGeometry(0.285, 0.008, 8, 28)), steelDarkMat);
    rimRing.rotation.x = Math.PI / 2;
    rimRing.position.y = 0.12;
    bowlGroup.add(rimRing);

    // Golden-spiced chaat mound inside the bowl
    const chaatGeo = track(new THREE.SphereGeometry(0.235, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.48));
    chaatGeo.scale(1.0, 0.34, 1.0);
    const chPos = chaatGeo.attributes.position;
    const rand = mulberry32(4141);
    for (let i = 0; i < chPos.count; i++) {
      const x = chPos.getX(i);
      const y = chPos.getY(i);
      const z = chPos.getZ(i);
      const dist = Math.hypot(x, z);
      if (dist < 0.21) {
        chPos.setY(i, y + (rand() - 0.5) * 0.018);
      }
    }
    chaatGeo.computeVertexNormals();
    const chaatMesh = new THREE.Mesh(chaatGeo, chaatMixMat);
    chaatMesh.position.y = 0.056;
    bowlGroup.add(chaatMesh);

    // Diced onions & cilantro flecks scattered across the chaat mix
    const speckGeo = track(new THREE.BoxGeometry(0.022, 0.014, 0.02));
    const leafGeo = track(new THREE.BoxGeometry(0.026, 0.006, 0.014));
    for (let i = 0; i < 18; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * 0.18;
      const sy = 0.12 + (1 - r / 0.23) * 0.022;
      const speck = new THREE.Mesh(speckGeo, i % 3 === 0 ? onionLightMat : onionMat);
      speck.position.set(Math.cos(a) * r, sy, Math.sin(a) * r);
      speck.rotation.set(rand(), rand(), rand());
      bowlGroup.add(speck);
    }
    for (let i = 0; i < 16; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * 0.19;
      const sy = 0.122 + (1 - r / 0.23) * 0.02;
      const fleck = new THREE.Mesh(leafGeo, chutneyGreenMat);
      fleck.position.set(Math.cos(a) * r, sy, Math.sin(a) * r);
      fleck.rotation.set(rand() * 0.5, rand() * Math.PI, rand() * 0.5);
      bowlGroup.add(fleck);
    }

    // Resting metal serving spoon sticking diagonally out of the mixing bowl
    const spoon = new THREE.Group();
    spoon.position.set(0.14, 0.125, -0.05);
    spoon.rotation.set(-0.2, 0.2, -0.68);
    const sHandle = new THREE.Mesh(track(new THREE.BoxGeometry(0.018, 0.24, 0.008)), steelMat);
    sHandle.position.y = 0.06;
    spoon.add(sHandle);
    const sScoop = new THREE.Mesh(track(new THREE.SphereGeometry(0.036, 10, 8)), steelMat);
    sScoop.scale.set(0.85, 1.15, 0.35);
    sScoop.position.y = -0.07;
    spoon.add(sScoop);
    bowlGroup.add(spoon);

    topGroup.add(bowlGroup);

    // (d) Towering conical mound of WHITE PUFFED RICE (murmura) in a wide basin (x: +0.62)
    const murmuraGroup = new THREE.Group();
    murmuraGroup.position.set(0.62, ty, -0.08);

    const basinPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.22, 0.0),
      new THREE.Vector2(0.30, 0.04),
      new THREE.Vector2(0.335, 0.095),
      new THREE.Vector2(0.355, 0.105),
      new THREE.Vector2(0.342, 0.112),
      new THREE.Vector2(0.322, 0.092),
      new THREE.Vector2(0.21, 0.016),
      new THREE.Vector2(0.0, 0.016),
    ];
    murmuraGroup.add(new THREE.Mesh(track(new THREE.LatheGeometry(basinPts, 24)), steelDarkMat));

    const moundPts = [
      new THREE.Vector2(0.0, 0.43),
      new THREE.Vector2(0.055, 0.398),
      new THREE.Vector2(0.125, 0.315),
      new THREE.Vector2(0.21, 0.212),
      new THREE.Vector2(0.285, 0.125),
      new THREE.Vector2(0.328, 0.072),
      new THREE.Vector2(0.29, 0.025),
    ];
    const moundGeo = track(new THREE.LatheGeometry(moundPts, 16));
    const mPos = moundGeo.attributes.position;
    const mRand = mulberry32(9902);
    for (let i = 0; i < mPos.count; i++) {
      const mx = mPos.getX(i);
      const my = mPos.getY(i);
      const mz = mPos.getZ(i);
      const r = Math.hypot(mx, mz);
      if (r > 0.02 && my > 0.05 && my < 0.415) {
        const angle = Math.atan2(mz, mx);
        const ripple = 1.0 + Math.sin(angle * 5.0 + my * 18.0) * 0.055 + (mRand() - 0.5) * 0.06;
        mPos.setX(i, mx * ripple);
        mPos.setZ(i, mz * ripple);
        mPos.setY(i, my + (mRand() - 0.5) * 0.016);
      }
    }
    moundGeo.computeVertexNormals();
    murmuraGroup.add(new THREE.Mesh(moundGeo, murmuraMat));

    // Small resting scoop tucked into the right side of the murmura cone
    const scoop = new THREE.Mesh(track(new THREE.CylinderGeometry(0.024, 0.018, 0.10, 8)), steelMat);
    scoop.position.set(0.24, 0.135, 0.14);
    scoop.rotation.set(0.6, 0.4, -0.75);
    murmuraGroup.add(scoop);

    topGroup.add(murmuraGroup);

    // (e) Small pile of chopped purple onions in front of the bowl
    const onionPlateGroup = new THREE.Group();
    onionPlateGroup.position.set(-0.08, ty, 0.36);
    const saucerPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.09, 0.0),
      new THREE.Vector2(0.128, 0.024),
      new THREE.Vector2(0.118, 0.028),
      new THREE.Vector2(0.082, 0.008),
      new THREE.Vector2(0.0, 0.008),
    ];
    onionPlateGroup.add(new THREE.Mesh(track(new THREE.LatheGeometry(saucerPts, 18)), steelMat));

    const chunkGeo = track(new THREE.BoxGeometry(0.026, 0.018, 0.022));
    const oRand = mulberry32(7221);
    for (let i = 0; i < 24; i++) {
      const a = oRand() * Math.PI * 2;
      const r = Math.sqrt(oRand()) * 0.088;
      const h = 0.016 + (1 - r / 0.1) * 0.044;
      const chunk = new THREE.Mesh(chunkGeo, i % 3 === 0 ? onionLightMat : onionMat);
      chunk.position.set(Math.cos(a) * r, h, Math.sin(a) * r);
      chunk.rotation.set(oRand() * 2, oRand() * 2, oRand() * 2);
      chunk.scale.setScalar(0.75 + oRand() * 0.55);
      onionPlateGroup.add(chunk);
    }
    topGroup.add(onionPlateGroup);

    // (f) 2 iconic translucent glass masala jars on front-right edge
    const addMasalaJar = (
      jx: number,
      jz: number,
      fillMat: THREE.Material,
      lidMat: THREE.Material,
      topAccentMat?: THREE.Material,
    ) => {
      const jg = new THREE.Group();
      jg.position.set(jx, ty, jz);

      const jarR = 0.072;
      const jarH = 0.185;

      // Inner masala / chutney content
      const fill = new THREE.Mesh(
        track(new THREE.CylinderGeometry(jarR * 0.84, jarR * 0.84, jarH * 0.78, 16)),
        fillMat,
      );
      fill.position.y = jarH * 0.39 + 0.008;
      jg.add(fill);

      if (topAccentMat) {
        const layer = new THREE.Mesh(
          track(new THREE.CylinderGeometry(jarR * 0.845, jarR * 0.845, 0.036, 16)),
          topAccentMat,
        );
        layer.position.y = jarH * 0.78 - 0.01;
        jg.add(layer);
      }

      // Translucent outer glass cylinder
      const glassBody = new THREE.Mesh(
        track(new THREE.CylinderGeometry(jarR, jarR, jarH, 16)),
        glassMat,
      );
      glassBody.position.y = jarH * 0.5;
      jg.add(glassBody);

      // Glass shoulder
      const shoulder = new THREE.Mesh(
        track(new THREE.CylinderGeometry(jarR * 0.74, jarR, 0.026, 16)),
        glassMat,
      );
      shoulder.position.y = jarH + 0.013;
      jg.add(shoulder);

      // Crisp painterly white specular highlight streak on glass side
      const specStripe = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.011, jarH * 0.72, 0.004)),
        paperConeMat,
      );
      specStripe.position.set(-jarR * 0.48, jarH * 0.49, jarR * 0.88);
      specStripe.rotation.y = -0.46;
      jg.add(specStripe);

      // Solid painted screw lid
      const lid = new THREE.Mesh(
        track(new THREE.CylinderGeometry(jarR * 0.78, jarR * 0.78, 0.032, 14)),
        lidMat,
      );
      lid.position.y = jarH + 0.034;
      jg.add(lid);

      const lidCap = new THREE.Mesh(
        track(new THREE.TorusGeometry(jarR * 0.72, 0.005, 6, 16)),
        lidMat,
      );
      lidCap.rotation.x = Math.PI / 2;
      lidCap.position.y = jarH + 0.049;
      jg.add(lidCap);

      topGroup.add(jg);
    };
    addMasalaJar(0.30, 0.37, chutneyGreenMat, masalaRedMat, masalaRedMat);
    addMasalaJar(0.54, 0.37, masalaYellowMat, masalaYellowMat);

    // (g) Neat stack of folded white paper cones (thonga) near right edge
    const coneStackGroup = new THREE.Group();
    coneStackGroup.position.set(0.92, ty, 0.22);
    const coneGeo = track(new THREE.ConeGeometry(0.068, 0.21, 10, 1, true));
    for (let i = 0; i < 6; i++) {
      const cone = new THREE.Mesh(coneGeo, paperConeMat);
      cone.rotation.z = -1.22;
      cone.rotation.y = 0.22;
      cone.position.set(-0.02 + i * 0.024, 0.066 + i * 0.006, 0.02 - i * 0.016);
      coneStackGroup.add(cone);
    }
    topGroup.add(coneStackGroup);

    // Small steel katori cup holding red tamarind chutney next to the mixing bowl
    const katoriPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.042, 0),
      new THREE.Vector2(0.062, 0.048),
      new THREE.Vector2(0.056, 0.05),
      new THREE.Vector2(0.038, 0.008),
      new THREE.Vector2(0, 0.008),
    ];
    const katori = new THREE.Group();
    katori.position.set(-0.34, ty, 0.28);
    katori.add(new THREE.Mesh(track(new THREE.LatheGeometry(katoriPts, 14)), steelMat));
    const tamarindFill = new THREE.Mesh(track(new THREE.CylinderGeometry(0.054, 0.05, 0.01, 12)), masalaRedMat);
    tamarindFill.position.y = 0.038;
    katori.add(tamarindFill);
    topGroup.add(katori);

    root.add(topGroup);
    applyShadows(root, true, true);

    // ------------------------------------------------------------------
    // 4. ANIMATED PAINTERLY RISING STEAM PUFFS above the mixing bowl
    // ------------------------------------------------------------------
    const puffTex = this.materials.textures.getSoftPuff();
    const puffs: SteamPuff[] = [];
    const steamGroup = new THREE.Group();
    steamGroup.name = 'food-cart-steam';
    const steamOriginX = -0.04;
    const steamOriginY = ty + 0.14;
    const steamOriginZ = -0.04;

    for (let i = 0; i < 6; i++) {
      const mat = track(
        new THREE.SpriteMaterial({
          map: puffTex,
          color: 0xfff3dc,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      const sprite = new THREE.Sprite(mat);
      const baseScale = 0.16 + (i % 3) * 0.045;
      sprite.scale.set(baseScale, baseScale, 1);
      sprite.position.set(steamOriginX, steamOriginY, steamOriginZ);
      steamGroup.add(sprite);

      puffs.push({
        sprite,
        material: mat,
        phase: i / 6,
        speed: 0.24 + (i % 2) * 0.04,
        driftX: (i % 2 === 0 ? 1 : -1) * (0.04 + (i % 3) * 0.025),
        driftZ: ((i % 3) - 1) * 0.035,
        baseScale,
      });
    }
    root.add(steamGroup);

    const steamAnimator: AnimatedEntity = {
      id: 'food-cart-steam',
      update(elapsedTime: number, _deltaTime: number): void {
        for (const p of puffs) {
          const t = (elapsedTime * p.speed + p.phase) % 1;
          const rise = t * 0.68;
          const sway = Math.sin(elapsedTime * 1.4 + p.phase * Math.PI * 2) * 0.045 * t;
          p.sprite.position.set(
            steamOriginX + p.driftX * t + sway,
            steamOriginY + rise,
            steamOriginZ + p.driftZ * t,
          );
          const scale = p.baseScale * (0.7 + t * 1.9);
          p.sprite.scale.set(scale, scale, 1);
          const fadeIn = Math.min(1, t / 0.22);
          const fadeOut = Math.max(0, 1 - Math.max(0, (t - 0.35) / 0.65));
          p.material.opacity = fadeIn * fadeOut * 0.34;
        }
      },
    };

    const inter = WORLD_LAYOUT.interactions.foodCart;
    const interactables: Interactable[] = [
      {
        id: 'food-cart',
        label: 'Chaat Thela',
        actionVerb: 'Order Bhelpuri',
        position: new THREE.Vector3(inter.x, inter.y, inter.z),
        radius: inter.radius,
        icon: 'bhelpuri',
        onInteract(ctx) {
          ctx.giveItem('bhelpuri');
          ctx.playSound('bhelpuri');
          ctx.triggerKidAction('pickup');
          ctx.notifyNpcReact('food-vendor');
          ctx.showToast('Chaat Uncle', 'Fresh crispy bhelpuri with extra chutney, enjoy!');
        },
      },
    ];

    return {
      group: root,
      animated: [steamAnimator],
      interactables,
      disposables,
    };
  }
}
