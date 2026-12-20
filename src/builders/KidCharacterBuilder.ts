import * as THREE from 'three';
import { PALETTE } from '../config/palette';
import { PainterlyMaterials, applyShadows } from '../art/PainterlyMaterials';
import type { InventoryItemId } from '../core/types';

export type KidAction = 'idle' | 'pickup' | 'wave' | 'eat';

export interface KidRig {
  readonly root: THREE.Group;
  readonly bodyPivot: THREE.Group;
  readonly torso: THREE.Group;
  readonly head: THREE.Group;
  readonly leftArm: THREE.Group;
  readonly rightArm: THREE.Group;
  readonly leftForearm: THREE.Group;
  readonly rightForearm: THREE.Group;
  readonly leftLeg: THREE.Group;
  readonly rightLeg: THREE.Group;
  readonly satchel: THREE.Group;
  readonly rightHandAnchor: THREE.Group;
  readonly heldItems: Readonly<Record<InventoryItemId, THREE.Group>>;
  setHeldItem(item: InventoryItemId | null): void;
  updateAnimation(
    elapsed: number,
    dt: number,
    speed: number,
    action: KidAction,
    actionProgress: number,
  ): void;
  dispose(): void;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Crafts the stylized ~1.12m playable Indian kid hero in crisp angular gouache planes.
 * Local origin sits at ground center between the sneakers (feet flush at y = 0), facing +Z.
 * Note: right-handed Y-up facing +Z means character LEFT = +X and RIGHT = -X.
 */
export class KidCharacterBuilder {
  private readonly materials: PainterlyMaterials;

  constructor(materials: PainterlyMaterials) {
    this.materials = materials;
  }

  build(): KidRig {
    const geometries: THREE.BufferGeometry[] = [];
    const track = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };

    // Painterly gouache materials tuned so the kid pops vividly against red walls, ochre dust & blue shadow
    const matSkin = this.materials.createGouache('kid-skin', {
      color: PALETTE.skinKid,
      shadowTint: '#592c1d',
      shadowStrength: 0.42,
      roughness: 0.88,
    });
    const matShirt = this.materials.createGouache('kid-shirt', {
      color: PALETTE.kidShirt,
      shadowTint: '#164652',
      shadowStrength: 0.48,
      roughness: 0.92,
    });
    const matTrim = this.materials.createGouache('kid-shirt-trim', {
      color: PALETTE.kidShirtTrim,
      shadowTint: '#8c612e',
      shadowStrength: 0.36,
      roughness: 0.9,
    });
    const matShorts = this.materials.createGouache('kid-shorts', {
      color: PALETTE.kidShorts,
      shadowTint: '#131f30',
      shadowStrength: 0.55,
      roughness: 0.94,
    });
    const matHair = this.materials.createGouache('kid-hair', {
      color: PALETTE.hairBlack,
      shadowTint: '#111622',
      shadowStrength: 0.5,
      roughness: 0.96,
    });
    const matSatchel = this.materials.createGouache('kid-satchel', {
      color: PALETTE.kidSatchel,
      shadowTint: '#6e3718',
      shadowStrength: 0.48,
      roughness: 0.9,
    });
    const matSneaker = this.materials.createGouache('kid-sneaker', {
      color: PALETTE.kidSneaker,
      shadowTint: '#5a6370',
      shadowStrength: 0.35,
      roughness: 0.88,
    });
    const matSole = this.materials.createGouache('kid-sole', {
      color: PALETTE.kidSole,
      shadowTint: '#581214',
      shadowStrength: 0.42,
      roughness: 0.92,
    });
    const matEyeDark = this.materials.createFlat('kid-eye-dark', '#181314');
    const matEyeWhite = this.materials.createFlat('kid-eye-white', '#fff6e6');
    const matSmile = this.materials.createFlat('kid-smile', '#5e211b');
    const matCheek = this.materials.createGouache('kid-cheek', {
      color: '#c96249',
      shadowTint: '#7a2f22',
      shadowStrength: 0.25,
      roughness: 0.96,
    });
    const matStrap = this.materials.createGouache('kid-strap', {
      color: '#8f4d20',
      shadowTint: '#43210d',
      shadowStrength: 0.5,
      roughness: 0.95,
    });

    // Item materials
    const matMangoGold = this.materials.createGouache('kid-item-mango-gold', {
      color: PALETTE.mangoGold,
      shadowTint: '#8a4612',
      shadowStrength: 0.35,
      roughness: 0.72,
    });
    const matMangoGreen = this.materials.createGouache('kid-item-mango-leaf', {
      color: PALETTE.mangoGreen,
      shadowTint: '#2b3d16',
      shadowStrength: 0.4,
      roughness: 0.85,
      side: THREE.DoubleSide,
    });
    const matCone = this.materials.createGouache('kid-item-cone', {
      color: PALETTE.paperCone,
      shadowTint: '#80654c',
      shadowStrength: 0.35,
      roughness: 0.95,
      side: THREE.DoubleSide,
    });
    const matMurmura = this.materials.createGouache('kid-item-murmura', {
      color: PALETTE.murmuraWhite,
      shadowTint: '#9c7d5e',
      shadowStrength: 0.3,
      roughness: 0.94,
    });
    const matChutney = this.materials.createGouache('kid-item-chutney', {
      color: PALETTE.chutneyGreen,
      shadowTint: '#253813',
      shadowStrength: 0.35,
      roughness: 0.88,
    });
    const matSev = this.materials.createGouache('kid-item-sev', {
      color: PALETTE.masalaYellow,
      shadowTint: '#825210',
      shadowStrength: 0.3,
      roughness: 0.9,
    });
    const matOnion = this.materials.createGouache('kid-item-onion', {
      color: PALETTE.onionPurple,
      shadowTint: '#421628',
      shadowStrength: 0.35,
      roughness: 0.9,
    });
    const matSweetBox = this.materials.createGouache('kid-item-sweet-box', {
      color: PALETTE.redSunlit,
      shadowTint: '#680e14',
      shadowStrength: 0.4,
      roughness: 0.78,
    });

    const root = new THREE.Group();
    root.name = 'playable-kid';

    // Hip pivot sits at y = 0.44m; feet bottoms inside leftLeg/rightLeg sit at local -0.44m -> world y = 0.
    const hipY = 0.44;
    const bodyPivot = new THREE.Group();
    bodyPivot.name = 'kid-body-pivot';
    bodyPivot.position.set(0, hipY, 0);
    root.add(bodyPivot);

    // --- Pelvis / Navy Shorts ---
    const pelvisGeo = track(new THREE.BoxGeometry(0.28, 0.145, 0.19));
    const pelvis = new THREE.Mesh(pelvisGeo, matShorts);
    pelvis.position.set(0, 0.055, 0);
    bodyPivot.add(pelvis);

    const waistbandGeo = track(new THREE.BoxGeometry(0.292, 0.028, 0.2));
    const waistband = new THREE.Mesh(waistbandGeo, matStrap);
    waistband.position.set(0, 0.118, 0);
    bodyPivot.add(waistband);

    // Small buckle center front
    const buckleGeo = track(new THREE.BoxGeometry(0.044, 0.032, 0.016));
    const beltBuckle = new THREE.Mesh(buckleGeo, matTrim);
    beltBuckle.position.set(0, 0.118, 0.104);
    bodyPivot.add(beltBuckle);

    // --- Helper for legs (bottom of sneaker sole flush at y = -hipY = -0.44) ---
    const makeLeg = (name: string, xOffset: number): THREE.Group => {
      const leg = new THREE.Group();
      leg.name = name;
      leg.position.set(xOffset, 0, 0);

      // Shorts thigh leg
      const shortLegGeo = track(new THREE.CylinderGeometry(0.068, 0.072, 0.16, 7));
      const shortLeg = new THREE.Mesh(shortLegGeo, matShorts);
      shortLeg.position.set(0, -0.04, 0);
      leg.add(shortLeg);

      // Short cuff trim stitch
      const cuffGeo = track(new THREE.CylinderGeometry(0.074, 0.075, 0.016, 7));
      const cuff = new THREE.Mesh(cuffGeo, matStrap);
      cuff.position.set(0, -0.118, 0);
      leg.add(cuff);

      // Bare calf / shin
      const shinGeo = track(new THREE.CylinderGeometry(0.048, 0.04, 0.24, 7));
      const shin = new THREE.Mesh(shinGeo, matSkin);
      shin.position.set(0, -0.24, 0);
      leg.add(shin);

      // Ankle sock rim
      const sockGeo = track(new THREE.CylinderGeometry(0.047, 0.046, 0.042, 7));
      const sock = new THREE.Mesh(sockGeo, matSneaker);
      sock.position.set(0, -0.355, 0);
      leg.add(sock);

      // Sneaker vermilion sole stripe — bottom sits EXACTLY at -0.44 (world y = 0!)
      const soleGeo = track(new THREE.BoxGeometry(0.104, 0.028, 0.184));
      const sole = new THREE.Mesh(soleGeo, matSole);
      sole.position.set(0, -0.44 + 0.014, 0.032);
      leg.add(sole);

      // Sneaker canvas upper
      const shoeUpperGeo = track(new THREE.BoxGeometry(0.098, 0.056, 0.155));
      const shoeUpper = new THREE.Mesh(shoeUpperGeo, matSneaker);
      shoeUpper.position.set(0, -0.44 + 0.054, 0.022);
      leg.add(shoeUpper);

      // Sneaker sloped toe box
      const toeGeo = track(new THREE.BoxGeometry(0.092, 0.038, 0.068));
      const toe = new THREE.Mesh(toeGeo, matSneaker);
      toe.position.set(0, -0.44 + 0.044, 0.095);
      toe.rotation.x = 0.24;
      leg.add(toe);

      // Vermilion side flash stripe & heel tab
      const heelGeo = track(new THREE.BoxGeometry(0.072, 0.034, 0.016));
      const heel = new THREE.Mesh(heelGeo, matSole);
      heel.position.set(0, -0.44 + 0.06, -0.056);
      leg.add(heel);

      const stripeGeo = track(new THREE.BoxGeometry(0.104, 0.012, 0.088));
      const stripe = new THREE.Mesh(stripeGeo, matSole);
      stripe.position.set(0, -0.44 + 0.052, 0.026);
      leg.add(stripe);

      return leg;
    };

    const leftLeg = makeLeg('kid-left-leg', 0.084);
    const rightLeg = makeLeg('kid-right-leg', -0.084);
    bodyPivot.add(leftLeg, rightLeg);

    // --- Torso Group (collared teal cotton shirt) ---
    const torso = new THREE.Group();
    torso.name = 'kid-torso';
    torso.position.set(0, 0.125, 0);
    bodyPivot.add(torso);

    // Slightly flared angular shirt body
    const shirtGeo = track(new THREE.CylinderGeometry(0.158, 0.145, 0.34, 6));
    shirtGeo.scale(1.06, 1, 0.72);
    const shirt = new THREE.Mesh(shirtGeo, matShirt);
    shirt.position.set(0, 0.165, 0);
    shirt.rotation.y = Math.PI / 6;
    torso.add(shirt);

    // Warm golden shirt bottom trim band
    const hemGeo = track(new THREE.CylinderGeometry(0.149, 0.152, 0.028, 6));
    hemGeo.scale(1.07, 1, 0.74);
    const hem = new THREE.Mesh(hemGeo, matTrim);
    hem.position.set(0, 0.016, 0);
    hem.rotation.y = Math.PI / 6;
    torso.add(hem);

    // Center button placket + 3 tiny golden buttons
    const placketGeo = track(new THREE.BoxGeometry(0.036, 0.24, 0.016));
    const placket = new THREE.Mesh(placketGeo, matTrim);
    placket.position.set(0, 0.19, 0.114);
    torso.add(placket);

    const btnGeo = track(new THREE.BoxGeometry(0.014, 0.014, 0.012));
    for (let i = 0; i < 3; i++) {
      const btn = new THREE.Mesh(btnGeo, matShorts);
      btn.position.set(0, 0.245 - i * 0.068, 0.122);
      torso.add(btn);
    }

    // Chest patch pocket on left side (+X)
    const pocketGeo = track(new THREE.BoxGeometry(0.068, 0.072, 0.014));
    const pocket = new THREE.Mesh(pocketGeo, matShirt);
    pocket.position.set(0.088, 0.22, 0.104);
    torso.add(pocket);
    const pocketTrimGeo = track(new THREE.BoxGeometry(0.07, 0.014, 0.016));
    const pocketTrim = new THREE.Mesh(pocketTrimGeo, matTrim);
    pocketTrim.position.set(0.088, 0.254, 0.106);
    torso.add(pocketTrim);

    // Crisp V-neck skin notch & open camp collar flaps
    const vNeckGeo = track(new THREE.ConeGeometry(0.048, 0.072, 4));
    const vNeck = new THREE.Mesh(vNeckGeo, matSkin);
    vNeck.position.set(0, 0.312, 0.095);
    vNeck.rotation.x = Math.PI;
    vNeck.rotation.y = Math.PI / 4;
    torso.add(vNeck);

    const collarFlapGeo = track(new THREE.BoxGeometry(0.095, 0.036, 0.045));
    const collarL = new THREE.Mesh(collarFlapGeo, matTrim);
    collarL.position.set(0.062, 0.335, 0.074);
    collarL.rotation.set(0.45, -0.35, -0.34);
    const collarR = new THREE.Mesh(collarFlapGeo, matTrim);
    collarR.position.set(-0.062, 0.335, 0.074);
    collarR.rotation.set(0.45, 0.35, 0.34);
    const collarBackGeo = track(new THREE.CylinderGeometry(0.096, 0.104, 0.038, 7, 1, false, Math.PI * 0.6, Math.PI * 0.8));
    const collarBack = new THREE.Mesh(collarBackGeo, matTrim);
    collarBack.position.set(0, 0.336, -0.01);
    torso.add(collarL, collarR, collarBack);

    // --- Ochre Crossbody Sling Strap & Hip Satchel ---
    // Strap goes from RIGHT shoulder (-X) across chest/back to LEFT hip (+X) so right hand stays clear!
    const strapFrontGeo = track(new THREE.BoxGeometry(0.038, 0.39, 0.018));
    const strapFront = new THREE.Mesh(strapFrontGeo, matStrap);
    strapFront.position.set(0.01, 0.165, 0.118);
    strapFront.rotation.z = 0.68;
    torso.add(strapFront);

    const strapBack = new THREE.Mesh(strapFrontGeo, matStrap);
    strapBack.position.set(0.01, 0.165, -0.118);
    strapBack.rotation.z = 0.68;
    torso.add(strapBack);

    const strapTopGeo = track(new THREE.BoxGeometry(0.042, 0.022, 0.25));
    const strapTop = new THREE.Mesh(strapTopGeo, matStrap);
    strapTop.position.set(-0.118, 0.338, 0);
    strapTop.rotation.z = 0.18;
    torso.add(strapTop);

    const satchel = new THREE.Group();
    satchel.name = 'kid-satchel';
    satchel.position.set(0.185, 0.03, -0.015);
    bodyPivot.add(satchel);

    const bagBodyGeo = track(new THREE.BoxGeometry(0.088, 0.16, 0.175));
    const bagBody = new THREE.Mesh(bagBodyGeo, matSatchel);
    bagBody.position.set(0.018, -0.075, 0);
    bagBody.rotation.z = 0.14;
    satchel.add(bagBody);

    const bagFlapGeo = track(new THREE.BoxGeometry(0.098, 0.092, 0.184));
    const bagFlap = new THREE.Mesh(bagFlapGeo, matSatchel);
    bagFlap.position.set(0.026, -0.04, 0);
    bagFlap.rotation.z = 0.12;
    satchel.add(bagFlap);

    const bagClaspGeo = track(new THREE.BoxGeometry(0.016, 0.032, 0.036));
    const bagClasp = new THREE.Mesh(bagClaspGeo, matTrim);
    bagClasp.position.set(0.074, -0.082, 0);
    bagClasp.rotation.z = 0.12;
    satchel.add(bagClasp);

    // --- Arms & Forearms ---
    const makeArm = (
      side: 'left' | 'right',
      xOffset: number,
    ): { arm: THREE.Group; forearm: THREE.Group; handAnchor: THREE.Group } => {
      const arm = new THREE.Group();
      arm.name = `kid-${side}-arm`;
      arm.position.set(xOffset, 0.285, 0);

      // Shoulder rounded sleeve cap
      const sleeveGeo = track(new THREE.CylinderGeometry(0.056, 0.06, 0.115, 7));
      const sleeve = new THREE.Mesh(sleeveGeo, matShirt);
      sleeve.position.set(0, -0.03, 0);
      arm.add(sleeve);

      // Golden sleeve cuff trim
      const cuffGeo = track(new THREE.CylinderGeometry(0.061, 0.062, 0.018, 7));
      const cuff = new THREE.Mesh(cuffGeo, matTrim);
      cuff.position.set(0, -0.086, 0);
      arm.add(cuff);

      // Upper bare arm
      const upperGeo = track(new THREE.CylinderGeometry(0.04, 0.036, 0.095, 7));
      const upper = new THREE.Mesh(upperGeo, matSkin);
      upper.position.set(0, -0.115, 0);
      arm.add(upper);

      // Elbow pivot
      const forearm = new THREE.Group();
      forearm.name = `kid-${side}-forearm`;
      forearm.position.set(0, -0.155, 0);
      arm.add(forearm);

      const lowerGeo = track(new THREE.CylinderGeometry(0.036, 0.03, 0.14, 7));
      const lower = new THREE.Mesh(lowerGeo, matSkin);
      lower.position.set(0, -0.068, 0);
      forearm.add(lower);

      // Cute stylized hand wedge + thumb
      const handGeo = track(new THREE.BoxGeometry(0.052, 0.062, 0.046));
      const hand = new THREE.Mesh(handGeo, matSkin);
      hand.position.set(0, -0.155, 0.008);
      forearm.add(hand);

      const thumbGeo = track(new THREE.BoxGeometry(0.022, 0.034, 0.022));
      const thumb = new THREE.Mesh(thumbGeo, matSkin);
      const sign = side === 'left' ? -1 : 1;
      thumb.position.set(sign * 0.026, -0.145, 0.022);
      thumb.rotation.z = sign * -0.45;
      forearm.add(thumb);

      const handAnchor = new THREE.Group();
      handAnchor.name = `kid-${side}-hand-anchor`;
      handAnchor.position.set(0, -0.165, 0.042);
      forearm.add(handAnchor);

      return { arm, forearm, handAnchor };
    };

    const leftArmParts = makeArm('left', 0.188);
    const rightArmParts = makeArm('right', -0.188);
    torso.add(leftArmParts.arm, rightArmParts.arm);

    // --- Head & Expressive Painted Face ---
    const head = new THREE.Group();
    head.name = 'kid-head';
    head.position.set(0, 0.365, 0);
    torso.add(head);

    const neckGeo = track(new THREE.CylinderGeometry(0.048, 0.054, 0.075, 7));
    const neck = new THREE.Mesh(neckGeo, matSkin);
    neck.position.set(0, 0.005, 0);
    head.add(neck);

    // Stylized sculpted faceted head (crisp low-poly gouache planes)
    const craniumGeo = track(new THREE.IcosahedronGeometry(0.148, 1));
    craniumGeo.scale(0.95, 1.02, 0.92);
    const cranium = new THREE.Mesh(craniumGeo, matSkin);
    cranium.position.set(0, 0.145, 0.006);
    head.add(cranium);

    // Ears
    const earGeo = track(new THREE.BoxGeometry(0.028, 0.058, 0.036));
    const earL = new THREE.Mesh(earGeo, matSkin);
    earL.position.set(0.138, 0.136, -0.006);
    earL.rotation.z = -0.15;
    const earR = new THREE.Mesh(earGeo, matSkin);
    earR.position.set(-0.138, 0.136, -0.006);
    earR.rotation.z = 0.15;
    head.add(earL, earR);

    // Cute nose ridge
    const noseGeo = track(new THREE.ConeGeometry(0.02, 0.042, 4));
    const nose = new THREE.Mesh(noseGeo, matSkin);
    nose.position.set(0, 0.125, 0.145);
    nose.rotation.x = 1.25;
    nose.rotation.y = Math.PI / 4;
    head.add(nose);

    // Rosy warm gouache cheeks
    const cheekGeo = track(new THREE.BoxGeometry(0.036, 0.02, 0.01));
    const cheekL = new THREE.Mesh(cheekGeo, matCheek);
    cheekL.position.set(0.072, 0.114, 0.125);
    cheekL.rotation.y = 0.42;
    const cheekR = new THREE.Mesh(cheekGeo, matCheek);
    cheekR.position.set(-0.072, 0.114, 0.125);
    cheekR.rotation.y = -0.42;
    head.add(cheekL, cheekR);

    // Expressive dark eyes + tiny cream catchlight glints
    const eyeGeo = track(new THREE.BoxGeometry(0.026, 0.034, 0.014));
    const glintGeo = track(new THREE.BoxGeometry(0.01, 0.01, 0.016));
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, matEyeDark);
      eye.position.set(s * 0.052, 0.156, 0.128);
      eye.rotation.y = s * 0.22;
      head.add(eye);

      const glint = new THREE.Mesh(glintGeo, matEyeWhite);
      glint.position.set(s * 0.052 + 0.005, 0.165, 0.13);
      glint.rotation.y = s * 0.22;
      head.add(glint);
    }

    // Playful dark eyebrows
    const browGeo = track(new THREE.BoxGeometry(0.044, 0.014, 0.014));
    const browL = new THREE.Mesh(browGeo, matHair);
    browL.position.set(0.054, 0.194, 0.122);
    browL.rotation.set(0, 0.24, -0.14);
    const browR = new THREE.Mesh(browGeo, matHair);
    browR.position.set(-0.054, 0.194, 0.122);
    browR.rotation.set(0, -0.24, 0.14);
    head.add(browL, browR);

    // Friendly warm smile (curved segmented arc in angular poster style)
    const smileMidGeo = track(new THREE.BoxGeometry(0.048, 0.014, 0.014));
    const smileMid = new THREE.Mesh(smileMidGeo, matSmile);
    smileMid.position.set(0, 0.088, 0.132);
    head.add(smileMid);

    const smileCornerGeo = track(new THREE.BoxGeometry(0.024, 0.012, 0.014));
    const smileL = new THREE.Mesh(smileCornerGeo, matSmile);
    smileL.position.set(0.032, 0.095, 0.126);
    smileL.rotation.set(0, 0.28, 0.42);
    const smileR = new THREE.Mesh(smileCornerGeo, matSmile);
    smileR.position.set(-0.032, 0.095, 0.126);
    smileR.rotation.set(0, -0.28, -0.42);
    head.add(smileL, smileR);

    // --- Messy Swept Angular Gouache Hair Planes ---
    const hairCapGeo = track(new THREE.IcosahedronGeometry(0.156, 1));
    hairCapGeo.scale(1.0, 0.72, 1.0);
    const hairCap = new THREE.Mesh(hairCapGeo, matHair);
    hairCap.position.set(0, 0.205, -0.012);
    head.add(hairCap);

    // Back nape hair block
    const hairBackGeo = track(new THREE.BoxGeometry(0.245, 0.145, 0.11));
    const hairBack = new THREE.Mesh(hairBackGeo, matHair);
    hairBack.position.set(0, 0.135, -0.095);
    hairBack.rotation.x = 0.18;
    head.add(hairBack);

    // Side temple tufts
    const sideTuftGeo = track(new THREE.BoxGeometry(0.042, 0.1, 0.1));
    const sideTuftL = new THREE.Mesh(sideTuftGeo, matHair);
    sideTuftL.position.set(0.134, 0.182, -0.004);
    sideTuftL.rotation.z = -0.2;
    const sideTuftR = new THREE.Mesh(sideTuftGeo, matHair);
    sideTuftR.position.set(-0.134, 0.182, -0.004);
    sideTuftR.rotation.z = 0.2;
    head.add(sideTuftL, sideTuftR);

    // Swept angular bangs & cheerful cowlick tufts
    const bangSpecs: readonly {
      pos: [number, number, number];
      rot: [number, number, number];
      size: [number, number, number];
    }[] = [
      { pos: [-0.045, 0.252, 0.112], rot: [-0.36, -0.22, -0.45], size: [0.135, 0.058, 0.052] },
      { pos: [0.068, 0.246, 0.104], rot: [-0.3, 0.28, 0.24], size: [0.11, 0.05, 0.048] },
      { pos: [-0.095, 0.228, 0.082], rot: [-0.24, -0.45, -0.52], size: [0.068, 0.065, 0.042] },
      { pos: [0.02, 0.305, 0.02], rot: [-0.15, 0.25, 0.55], size: [0.11, 0.062, 0.065] },
      { pos: [-0.06, 0.295, -0.03], rot: [0.22, -0.35, -0.4], size: [0.095, 0.058, 0.065] },
    ];
    for (const b of bangSpecs) {
      const g = track(new THREE.BoxGeometry(b.size[0], b.size[1], b.size[2]));
      const m = new THREE.Mesh(g, matHair);
      m.position.set(b.pos[0], b.pos[1], b.pos[2]);
      m.rotation.set(b.rot[0], b.rot[1], b.rot[2]);
      head.add(m);
    }

    // --- Three Visible Mini Held Items inside rightHandAnchor ---
    // 1. Mango (golden Alphonso + leaf + tiny stem)
    const mangoGroup = new THREE.Group();
    mangoGroup.name = 'held-mango';
    const mangoPts = [
      new THREE.Vector2(0.0, -0.072),
      new THREE.Vector2(0.042, -0.052),
      new THREE.Vector2(0.062, -0.008),
      new THREE.Vector2(0.055, 0.042),
      new THREE.Vector2(0.028, 0.072),
      new THREE.Vector2(0.0, 0.08),
    ];
    const mangoGeo = track(new THREE.LatheGeometry(mangoPts, 8));
    mangoGeo.scale(1.0, 1.0, 0.84);
    const mangoMesh = new THREE.Mesh(mangoGeo, matMangoGold);
    mangoMesh.rotation.z = -0.35;
    mangoGroup.add(mangoMesh);

    const stemGeo = track(new THREE.CylinderGeometry(0.007, 0.009, 0.038, 5));
    const stemMesh = new THREE.Mesh(stemGeo, matStrap);
    stemMesh.position.set(0.026, 0.084, 0);
    stemMesh.rotation.z = -0.2;
    mangoGroup.add(stemMesh);

    const leafGeo = track(new THREE.BoxGeometry(0.056, 0.008, 0.028));
    const leafMesh = new THREE.Mesh(leafGeo, matMangoGreen);
    leafMesh.position.set(0.052, 0.08, 0.01);
    leafMesh.rotation.set(0.25, 0.3, -0.32);
    mangoGroup.add(leafMesh);
    mangoGroup.position.set(0, 0.01, 0.02);
    mangoGroup.visible = false;

    // 2. Bhelpuri rolled paper cone filled with white murmura, sev, chutney & onion
    const bhelGroup = new THREE.Group();
    bhelGroup.name = 'held-bhelpuri';
    const coneGeo = track(new THREE.ConeGeometry(0.078, 0.21, 9, 1, true));
    const coneMesh = new THREE.Mesh(coneGeo, matCone);
    coneMesh.rotation.x = Math.PI;
    coneMesh.position.set(0, 0.02, 0.015);
    bhelGroup.add(coneMesh);

    const puffGeo = track(new THREE.DodecahedronGeometry(0.068, 0));
    puffGeo.scale(1.0, 0.72, 1.0);
    const puffMesh = new THREE.Mesh(puffGeo, matMurmura);
    puffMesh.position.set(0, 0.125, 0.015);
    bhelGroup.add(puffMesh);

    const sevGeo = track(new THREE.BoxGeometry(0.075, 0.018, 0.018));
    for (let i = 0; i < 4; i++) {
      const sev = new THREE.Mesh(sevGeo, matSev);
      sev.position.set(Math.cos(i * 1.6) * 0.022, 0.155, 0.015 + Math.sin(i * 1.6) * 0.02);
      sev.rotation.set(0.2, i * 0.85, 0.15);
      bhelGroup.add(sev);
    }

    const chutneyGeo = track(new THREE.DodecahedronGeometry(0.022, 0));
    const chutney = new THREE.Mesh(chutneyGeo, matChutney);
    chutney.position.set(-0.024, 0.158, 0.032);
    bhelGroup.add(chutney);

    const onionGeo = track(new THREE.BoxGeometry(0.022, 0.016, 0.018));
    const onion1 = new THREE.Mesh(onionGeo, matOnion);
    onion1.position.set(0.028, 0.156, 0.004);
    const onion2 = new THREE.Mesh(onionGeo, matOnion);
    onion2.position.set(-0.006, 0.165, -0.014);
    bhelGroup.add(onion1, onion2);

    bhelGroup.scale.setScalar(0.72);
    bhelGroup.rotation.x = 0.08;
    bhelGroup.position.set(0, 0.02, 0.025);
    bhelGroup.visible = false;

    // 3. Mithai Sweet Packet (vermilion box with crisp gold ribbon & bow)
    const sweetGroup = new THREE.Group();
    sweetGroup.name = 'held-sweet';
    const boxGeo = track(new THREE.BoxGeometry(0.145, 0.072, 0.125));
    const sweetBox = new THREE.Mesh(boxGeo, matSweetBox);
    sweetGroup.add(sweetBox);

    const ribAGeo = track(new THREE.BoxGeometry(0.152, 0.078, 0.024));
    const ribBGeo = track(new THREE.BoxGeometry(0.024, 0.078, 0.132));
    sweetGroup.add(new THREE.Mesh(ribAGeo, matMangoGold));
    sweetGroup.add(new THREE.Mesh(ribBGeo, matMangoGold));

    const bowGeo = track(new THREE.BoxGeometry(0.044, 0.022, 0.022));
    const bowL = new THREE.Mesh(bowGeo, matTrim);
    bowL.position.set(0.022, 0.048, 0);
    bowL.rotation.z = 0.35;
    const bowR = new THREE.Mesh(bowGeo, matTrim);
    bowR.position.set(-0.022, 0.048, 0);
    bowR.rotation.z = -0.35;
    sweetGroup.add(bowL, bowR);

    sweetGroup.position.set(0, 0.01, 0.055);
    sweetGroup.rotation.x = 0.18;
    sweetGroup.visible = false;

    // 4. Crisp ruby apple with tiny stem & leaf
    const appleGroup = new THREE.Group();
    appleGroup.name = 'held-apple';
    const appleMat = this.materials.createGouache('kid-held-apple', {
      color: PALETTE.appleRed,
      shadowTint: PALETTE.redShadow,
      shadowStrength: 0.48,
      roughness: 0.65,
      flatShading: true,
    });
    const appleBody = new THREE.Mesh(track(new THREE.IcosahedronGeometry(0.056, 1)), appleMat);
    appleBody.scale.set(1.04, 0.92, 1.04);
    appleGroup.add(appleBody);
    const appleStem = new THREE.Mesh(stemGeo, matStrap);
    appleStem.position.set(0, 0.058, 0);
    appleGroup.add(appleStem);
    const appleLeaf = new THREE.Mesh(leafGeo, matMangoGreen);
    appleLeaf.position.set(0.028, 0.06, 0.006);
    appleLeaf.rotation.set(0.25, 0.3, -0.35);
    appleGroup.add(appleLeaf);
    appleGroup.position.set(0, 0.012, 0.028);
    appleGroup.visible = false;

    // 5. Golden banana pair
    const bananaGroup = new THREE.Group();
    bananaGroup.name = 'held-banana';
    const bananaMat = this.materials.createGouache('kid-held-banana', {
      color: PALETTE.bananaFruitYellow,
      shadowTint: PALETTE.yellowShopShadow,
      shadowStrength: 0.45,
      roughness: 0.8,
      flatShading: true,
    });
    const banGeo = track(new THREE.TorusGeometry(0.065, 0.018, 6, 10, Math.PI * 0.72));
    for (let i = 0; i < 2; i++) {
      const b = new THREE.Mesh(banGeo, bananaMat);
      b.position.set((i - 0.5) * 0.028, 0.032, 0.025 + i * 0.01);
      b.rotation.set(0.2, i * 0.25, Math.PI * 0.68);
      bananaGroup.add(b);
    }
    bananaGroup.visible = false;

    // 6. Terracotta clay kulhad cup of spiced masala chai
    const chaiGroup = new THREE.Group();
    chaiGroup.name = 'held-chai';
    const kulhadMat = this.materials.createGouache('kid-held-kulhad', {
      color: PALETTE.kulhadClay,
      shadowTint: '#592e1a',
      shadowStrength: 0.52,
      roughness: 0.92,
      flatShading: true,
    });
    const chaiLiquidMat = this.materials.createGouache('kid-held-chai-liquid', {
      color: PALETTE.chaiMilk,
      shadowTint: '#8a5832',
      shadowStrength: 0.35,
      roughness: 0.42,
      flatShading: true,
    });
    const cupMesh = new THREE.Mesh(track(new THREE.CylinderGeometry(0.048, 0.034, 0.095, 10)), kulhadMat);
    cupMesh.position.y = 0.04;
    chaiGroup.add(cupMesh);
    const teaTop = new THREE.Mesh(track(new THREE.CylinderGeometry(0.042, 0.042, 0.008, 10)), chaiLiquidMat);
    teaTop.position.y = 0.084;
    chaiGroup.add(teaTop);
    chaiGroup.position.set(0, -0.01, 0.04);
    chaiGroup.visible = false;

    const heldItems: Record<InventoryItemId, THREE.Group> = {
      mango: mangoGroup,
      bhelpuri: bhelGroup,
      sweet: sweetGroup,
      apple: appleGroup,
      banana: bananaGroup,
      chai: chaiGroup,
    };
    rightArmParts.handAnchor.add(mangoGroup, bhelGroup, sweetGroup, appleGroup, bananaGroup, chaiGroup);

    applyShadows(root, true, true);
    // Exact ~1.12m stylized kid height (head/hair peak ~1.127m, soles remain flush at y = 0)
    root.scale.setScalar(0.89);

    // Smooth animation state
    let gaitPhase = 0;
    let smoothSpeed = 0;
    let currentHeld: InventoryItemId | null = null;

    const setHeldItem = (item: InventoryItemId | null): void => {
      currentHeld = item;
      heldItems.mango.visible = item === 'mango';
      heldItems.bhelpuri.visible = item === 'bhelpuri';
      heldItems.sweet.visible = item === 'sweet';
      heldItems.apple.visible = item === 'apple';
      heldItems.banana.visible = item === 'banana';
      heldItems.chai.visible = item === 'chai';
    };

    const updateAnimation = (
      elapsed: number,
      dt: number,
      speed: number,
      action: KidAction,
      actionProgress: number,
    ): void => {
      const clampedDt = Math.min(dt, 0.05);
      smoothSpeed = damp(smoothSpeed, speed, 10, clampedDt);

      const moveFactor = Math.min(smoothSpeed / 2.4, 1.0);
      const runFactor = Math.max(0, Math.min((smoothSpeed - 2.3) / 1.8, 1.0));
      const freq = 6.2 + moveFactor * 3.8 + runFactor * 4.4;
      if (moveFactor > 0.04) {
        gaitPhase += clampedDt * freq;
      }

      const sinG = Math.sin(gaitPhase);
      const cosG = Math.cos(gaitPhase);
      const breath = Math.sin(elapsed * 2.4);

      // Base idle / walk / run pose targets
      let bodyY = hipY + breath * 0.006 * (1 - moveFactor) + Math.abs(sinG) * (0.022 * moveFactor + 0.028 * runFactor);
      let torsoLeanX = 0.03 * moveFactor + 0.14 * runFactor;
      let torsoTwistY = -sinG * (0.11 * moveFactor + 0.08 * runFactor);
      let torsoRollZ = cosG * 0.035 * moveFactor;

      const legAmp = 0.58 * moveFactor + 0.34 * runFactor;
      let legLX = sinG * legAmp;
      let legRX = -sinG * legAmp;

      const armAmp = 0.52 * moveFactor + 0.32 * runFactor;
      let armLX = -sinG * armAmp;
      let armLZ = 0.1 + 0.04 * breath * (1 - moveFactor) + 0.08 * moveFactor;
      let forearmLX = -0.18 - Math.max(0, -sinG) * (0.35 * moveFactor + 0.48 * runFactor) - 0.16 * runFactor;

      let armRX = sinG * armAmp;
      let armRZ = -0.1 - 0.04 * breath * (1 - moveFactor) - 0.08 * moveFactor;
      let forearmRX = -0.18 - Math.max(0, sinG) * (0.35 * moveFactor + 0.48 * runFactor) - 0.16 * runFactor;

      // Keep held item gently presented when carrying something!
      if (currentHeld && action === 'idle') {
        armRX = lerp(armRX, -0.44, 0.78);
        forearmRX = lerp(forearmRX, -0.72 + Math.abs(sinG) * 0.12 * moveFactor, 0.85);
        armRZ = -0.14;
      }

      // Lively curious head bob/tilt
      let headX = -0.02 * moveFactor + Math.sin(elapsed * 1.4) * 0.025 * (1 - moveFactor);
      let headY = Math.sin(elapsed * 0.85) * 0.09 * (1 - moveFactor) + sinG * 0.05 * moveFactor;
      let headZ = Math.sin(elapsed * 1.15) * 0.035 * (1 - moveFactor) - cosG * 0.025 * moveFactor;

      // Satchel bounce lagging slightly behind stride
      let satchelZ = -0.06 - Math.abs(Math.sin(gaitPhase - 0.6)) * (0.14 * moveFactor + 0.1 * runFactor);
      let satchelX = Math.sin(gaitPhase - 0.7) * 0.18 * moveFactor;

      // --- Action overlays ---
      const p = Math.max(0, Math.min(1, actionProgress));
      const envelope = Math.sin(p * Math.PI); // Smooth 0 -> 1 -> 0

      if (action === 'wave') {
        // Enthusiastic friendly right-hand wave!
        const w = Math.sin(p * Math.PI * 6);
        const env = Math.min(1, Math.min(p / 0.16, (1 - p) / 0.2));
        armRX = lerp(armRX, -0.52, env);
        armRZ = lerp(armRZ, -2.28 + w * 0.16, env);
        forearmRX = lerp(forearmRX, -0.18, env);
        headZ += 0.14 * env;
        headY += 0.09 * env;
        torsoRollZ -= 0.06 * env;
        bodyY += Math.abs(w) * 0.016 * env;
      } else if (action === 'pickup') {
        // Quick joyful crouch, reach out, then lift up toward chest
        const reach = p < 0.55 ? Math.sin((p / 0.55) * Math.PI * 0.5) : Math.cos(((p - 0.55) / 0.45) * Math.PI * 0.5);
        bodyY -= 0.1 * reach;
        torsoLeanX += 0.48 * reach;
        legLX -= 0.36 * reach;
        legRX -= 0.36 * reach;
        armRX = lerp(armRX, -1.25, reach);
        forearmRX = lerp(forearmRX, -0.35, reach);
        armLX = lerp(armLX, 0.25, reach);
        headX += 0.2 * reach;
        satchelX += 0.22 * reach;
      } else if (action === 'eat') {
        // Bring right hand (treat!) up to mouth for happy bite bobs!
        const env = Math.min(1, Math.min(p / 0.2, (1 - p) / 0.22));
        const chew = Math.sin(p * Math.PI * 8);
        armRX = lerp(armRX, -1.18 + chew * 0.08, env);
        armRZ = lerp(armRZ, 0.28, env);
        forearmRX = lerp(forearmRX, -1.25 + chew * 0.12, env);
        headX += (-0.12 + chew * 0.09) * env;
        bodyY += Math.abs(chew) * 0.018 * env;
        armLX = lerp(armLX, -0.2, env);
        forearmLX = lerp(forearmLX, -0.38, env);
        torsoRollZ += 0.04 * envelope;
      }

      // Apply smoothly damped transforms
      const blend = 14;
      bodyPivot.position.y = damp(bodyPivot.position.y, bodyY, blend, clampedDt);
      torso.rotation.x = damp(torso.rotation.x, torsoLeanX, blend, clampedDt);
      torso.rotation.y = damp(torso.rotation.y, torsoTwistY, blend, clampedDt);
      torso.rotation.z = damp(torso.rotation.z, torsoRollZ, blend, clampedDt);

      leftLeg.rotation.x = damp(leftLeg.rotation.x, legLX, blend, clampedDt);
      rightLeg.rotation.x = damp(rightLeg.rotation.x, legRX, blend, clampedDt);

      leftArmParts.arm.rotation.x = damp(leftArmParts.arm.rotation.x, armLX, blend, clampedDt);
      leftArmParts.arm.rotation.z = damp(leftArmParts.arm.rotation.z, armLZ, blend, clampedDt);
      leftArmParts.forearm.rotation.x = damp(leftArmParts.forearm.rotation.x, forearmLX, blend, clampedDt);

      rightArmParts.arm.rotation.x = damp(rightArmParts.arm.rotation.x, armRX, blend, clampedDt);
      rightArmParts.arm.rotation.z = damp(rightArmParts.arm.rotation.z, armRZ, blend, clampedDt);
      rightArmParts.forearm.rotation.x = damp(rightArmParts.forearm.rotation.x, forearmRX, blend, clampedDt);

      // Gentle forearm side sway during wave
      if (action === 'wave') {
        const w = Math.sin(p * Math.PI * 6);
        const env = Math.min(1, Math.min(p / 0.16, (1 - p) / 0.2));
        rightArmParts.forearm.rotation.z = damp(rightArmParts.forearm.rotation.z, w * 0.42 * env, 18, clampedDt);
      } else {
        rightArmParts.forearm.rotation.z = damp(rightArmParts.forearm.rotation.z, 0, 14, clampedDt);
      }

      head.rotation.x = damp(head.rotation.x, headX, 12, clampedDt);
      head.rotation.y = damp(head.rotation.y, headY, 12, clampedDt);
      head.rotation.z = damp(head.rotation.z, headZ, 12, clampedDt);

      satchel.rotation.z = damp(satchel.rotation.z, satchelZ, 10, clampedDt);
      satchel.rotation.x = damp(satchel.rotation.x, satchelX, 10, clampedDt);
    };

    const dispose = (): void => {
      for (const geo of geometries) {
        geo.dispose();
      }
    };

    return {
      root,
      bodyPivot,
      torso,
      head,
      leftArm: leftArmParts.arm,
      rightArm: rightArmParts.arm,
      leftForearm: leftArmParts.forearm,
      rightForearm: rightArmParts.forearm,
      leftLeg,
      rightLeg,
      satchel,
      rightHandAnchor: rightArmParts.handAnchor,
      heldItems,
      setHeldItem,
      updateAnimation,
      dispose,
    };
  }
}
