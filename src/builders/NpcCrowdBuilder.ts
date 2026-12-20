import * as THREE from 'three';
import { PALETTE } from '../config/palette';
import { WORLD_LAYOUT } from '../config/worldLayout';
import type {
  AnimatedEntity,
  Interactable,
  SceneBuildResult,
  SceneModule,
} from '../core/types';
import { PainterlyMaterials } from '../art/PainterlyMaterials';
import { buildStylizedCharacter, type BuiltCharacter, type CharacterSpec } from './CharacterRig';

interface NpcRuntime {
  readonly rig: BuiltCharacter;
  readonly spec: CharacterSpec;
  readonly phase: number;
  readonly breathRate: number;
  readonly basePos: THREE.Vector3;
  readonly baseRotY: number;
  readonly glanceWeight: number;
  readonly canWaveOnReact: boolean;
  /** Current smoothed head glance yaw/pitch to prevent popping when target moves. */
  smoothYaw: number;
  smoothPitch: number;
}

/**
 * Builds and animates all 11 stylized gouache NPC characters matching
 * Gemini_Generated_Image_visotmvisotmviso.png at exact WORLD_LAYOUT.npcs coordinates.
 */
export class NpcCrowdBuilder implements SceneModule {
  public readonly name = 'npc-crowd';
  private readonly materials: PainterlyMaterials;
  private readonly npcs = new Map<string, NpcRuntime>();
  private readonly lookTarget = new THREE.Vector3(
    WORLD_LAYOUT.kidSpawn.x,
    0.85,
    WORLD_LAYOUT.kidSpawn.z,
  );
  private hasLookTarget = false;

  // Scratch vectors reused inside update loop to avoid GC pressure
  private readonly tmpNpcWorld = new THREE.Vector3();
  private readonly tmpToTarget = new THREE.Vector3();

  constructor(materials: PainterlyMaterials) {
    this.materials = materials;
  }

  /** Trigger a warm friendly reaction animation on a specific NPC by ID. */
  public triggerReaction(npcId: string): void {
    const entry = this.npcs.get(npcId);
    if (entry) {
      entry.rig.react(2.4);
    }
  }

  /** Update the world-space point (typically the playable kid) nearby NPCs subtly glance toward. */
  public setLookTarget(target: THREE.Vector3): void {
    this.lookTarget.copy(target);
    this.hasLookTarget = true;
  }

  public build(): SceneBuildResult {
    const group = new THREE.Group();
    group.name = 'npc-crowd';
    const disposables: { dispose(): void }[] = [];
    this.npcs.clear();

    const p = WORLD_LAYOUT.npcs;

    const definitions: readonly {
      readonly spec: CharacterSpec;
      readonly pos: { readonly x: number; readonly y: number; readonly z: number; readonly rotY: number };
      readonly phase: number;
      readonly breathRate: number;
      readonly glanceWeight: number;
      readonly canWaveOnReact: boolean;
    }[] = [
      // 1. Fruit seller (standing left profile behind mango stall, hands leaning on counter edge)
      {
        spec: {
          id: 'fruit-seller',
          pose: 'leaning-stall',
          height: 1.72,
          buildScale: 0.96,
          skinColor: PALETTE.skinDark,
          shirtColor: PALETTE.shirtWhite,
          shirtStyle: 'shirt',
          lowerGarment: 'trousers',
          lowerColor: PALETTE.pantsCharcoal,
          hairStyle: 'short-styled',
          hairColor: PALETTE.hairBlack,
          torsoLean: 0.1,
        },
        pos: p.fruitSeller,
        phase: 0.4,
        breathRate: 1.55,
        glanceWeight: 0.65,
        canWaveOnReact: true,
      },

      // 2. Seated youth (wooden stool left-center, cobalt blue shorts, orange packet)
      {
        spec: {
          id: 'seated-youth',
          pose: 'seated',
          height: 1.66,
          buildScale: 0.92,
          skinColor: PALETTE.skinDark,
          shirtColor: PALETTE.shirtWhite,
          shirtStyle: 'rolled-shirt',
          lowerGarment: 'shorts',
          lowerColor: PALETTE.shortsCobalt,
          hairStyle: 'short-styled',
          hairColor: PALETTE.hairBlack,
          heldProp: 'orange-packet',
          seatStyle: 'wooden-stool',
          seatY: 0.43,
          legSpread: 0.14,
          torsoLean: 0.22,
        },
        pos: p.seatedYouthBlue,
        phase: 1.2,
        breathRate: 1.7,
        glanceWeight: 0.55,
        canWaveOnReact: false,
      },

      // 3. Shop elder on plinth concrete block (cream kurta + dhoti, blue-grey cap, grey mustache, clasped hands)
      {
        spec: {
          id: 'elder-steps',
          pose: 'elder-clasped',
          height: 1.7,
          buildScale: 1.0,
          skinColor: PALETTE.skinWarm,
          shirtColor: PALETTE.elderKurtaLit,
          shirtStyle: 'kurta',
          lowerGarment: 'dhoti',
          lowerColor: PALETTE.shirtCream,
          hairStyle: 'blue-cap',
          capColor: PALETTE.elderCapBlue,
          mustacheColor: PALETTE.hairGrey,
          seatStyle: 'concrete-block',
          seatY: 0.42,
          legSpread: 0.12,
          torsoLean: 0.05,
        },
        pos: p.elderSteps,
        phase: 2.1,
        breathRate: 1.25,
        glanceWeight: 0.8,
        canWaveOnReact: true,
      },

      // 4. Chaat food vendor (standing behind food cart, cream rolled shirt, strong mustache, stirring steel ladle)
      {
        spec: {
          id: 'food-vendor',
          pose: 'vendor-stir',
          height: 1.74,
          buildScale: 1.04,
          skinColor: PALETTE.skinWarm,
          shirtColor: PALETTE.shirtCream,
          shirtStyle: 'rolled-shirt',
          lowerGarment: 'trousers',
          lowerColor: PALETTE.slatePants,
          hairStyle: 'short-styled',
          hairColor: PALETTE.hairBlack,
          mustacheColor: PALETTE.hairBlack,
          heldProp: 'ladle',
          torsoLean: 0.11,
        },
        pos: p.foodVendor,
        phase: 0.0,
        breathRate: 1.8,
        glanceWeight: 0.72,
        canWaveOnReact: false,
      },

      // 5. Customer left of food cart (peach shirt, slate pants, profile facing cart holding bhelpuri cone)
      {
        spec: {
          id: 'customer-peach',
          pose: 'customer-cup',
          height: 1.71,
          buildScale: 0.96,
          skinColor: PALETTE.skinWarm,
          shirtColor: PALETTE.peachShirt,
          shirtShadowTint: '#632826',
          shirtStyle: 'rolled-shirt',
          lowerGarment: 'trousers',
          lowerColor: PALETTE.slatePants,
          hairStyle: 'short-styled',
          hairColor: PALETTE.hairBlack,
          heldProp: 'cone',
          torsoLean: 0.05,
        },
        pos: p.customerPeach,
        phase: 2.8,
        breathRate: 1.6,
        glanceWeight: 0.5,
        canWaveOnReact: false,
      },

      // 6. Customer woman behind-left of cart (lavender saree with plum border, purple blouse, hair bun, white paper cup)
      {
        spec: {
          id: 'customer-woman',
          pose: 'customer-cup',
          height: 1.64,
          buildScale: 0.9,
          skinColor: PALETTE.skinWarm,
          shirtColor: PALETTE.sareeLavender,
          sareeBlouseColor: PALETTE.sareeBorder,
          shirtStyle: 'blouse',
          lowerGarment: 'saree',
          lowerColor: PALETTE.sareeLavender,
          hairStyle: 'side-bun',
          hairColor: PALETTE.hairBlack,
          hasBindi: true,
          heldProp: 'cup',
          torsoLean: 0.04,
        },
        pos: p.customerWoman,
        phase: 3.6,
        breathRate: 1.65,
        glanceWeight: 0.65,
        canWaveOnReact: false,
      },

      // 7. Seated orange-shirt man on crate right of cart (rolled dark trousers, mustache, forearms on knees)
      {
        spec: {
          id: 'seated-orange-man',
          pose: 'seated',
          height: 1.73,
          buildScale: 1.05,
          skinColor: PALETTE.skinWarm,
          shirtColor: PALETTE.orangeShirt,
          shirtShadowTint: '#632024',
          shirtStyle: 'rolled-shirt',
          lowerGarment: 'rolled-trousers',
          lowerColor: PALETTE.slatePants,
          hairStyle: 'short-styled',
          hairColor: PALETTE.hairBlack,
          mustacheColor: PALETTE.hairBlack,
          seatStyle: 'wooden-crate',
          seatY: 0.42,
          legSpread: 0.26,
          torsoLean: 0.14,
        },
        pos: p.seatedOrangeMan,
        phase: 1.75,
        breathRate: 1.5,
        glanceWeight: 0.85,
        canWaveOnReact: true,
      },

      // 8. Seated helper crouching near gunny sacks (beige kurta, dark trousers)
      {
        spec: {
          id: 'seated-helper',
          pose: 'helper-crouch',
          height: 1.68,
          buildScale: 0.95,
          skinColor: PALETTE.skinDark,
          shirtColor: PALETTE.helperBeige,
          shirtShadowTint: '#4d3326',
          shirtStyle: 'kurta',
          lowerGarment: 'trousers',
          lowerColor: PALETTE.pantsCharcoal,
          hairStyle: 'short-styled',
          hairColor: PALETTE.hairBlack,
          seatStyle: 'low-box',
          seatY: 0.29,
          legSpread: 0.22,
          torsoLean: 0.34,
        },
        pos: p.seatedHelperBeige,
        phase: 4.1,
        breathRate: 1.45,
        glanceWeight: 0.35,
        canWaveOnReact: false,
      },

      // 9. Atmospheric background seated man #1 (silhouetted dark shirt in front of banana grove)
      {
        spec: {
          id: 'seated-bg-one',
          pose: 'seated',
          height: 1.69,
          buildScale: 0.98,
          skinColor: PALETTE.skinDark,
          shirtColor: '#2a333e',
          shirtStyle: 'shirt',
          lowerGarment: 'trousers',
          lowerColor: '#1b222c',
          hairStyle: 'short-styled',
          hairColor: PALETTE.hairBlack,
          seatStyle: 'low-box',
          seatY: 0.4,
          legSpread: 0.14,
          torsoLean: 0.1,
          silhouetteDark: true,
        },
        pos: p.seatedBgOne,
        phase: 5.0,
        breathRate: 1.38,
        glanceWeight: 0.25,
        canWaveOnReact: false,
      },

      // 10. Atmospheric background seated man #2 (dusty blue shirt beside burlap sacks & banana leaves)
      {
        spec: {
          id: 'seated-bg-two',
          pose: 'seated',
          height: 1.68,
          buildScale: 0.96,
          skinColor: PALETTE.skinDark,
          shirtColor: PALETTE.helperBlue,
          shirtShadowTint: '#1f3045',
          shirtStyle: 'rolled-shirt',
          lowerGarment: 'trousers',
          lowerColor: PALETTE.pantsCharcoal,
          hairStyle: 'short-styled',
          hairColor: PALETTE.hairBlack,
          seatStyle: 'low-box',
          seatY: 0.4,
          legSpread: 0.16,
          torsoLean: 0.08,
        },
        pos: p.seatedBgTwo,
        phase: 0.85,
        breathRate: 1.42,
        glanceWeight: 0.3,
        canWaveOnReact: false,
      },

      // 11. Tall slender standing elder on far right (cream long kurta + loose pyjama, grey hair, leather chappals)
      {
        spec: {
          id: 'standing-elder-right',
          pose: 'standing',
          height: 1.77,
          buildScale: 0.9,
          skinColor: PALETTE.skinWarm,
          shirtColor: PALETTE.elderKurtaLit,
          shirtShadowTint: '#595f75',
          shirtStyle: 'kurta',
          lowerGarment: 'pyjama',
          lowerColor: PALETTE.shirtCream,
          lowerShadowTint: '#595f75',
          hairStyle: 'grey-elder',
          hairColor: PALETTE.hairGrey,
          sandalColor: '#3a2216',
          torsoLean: 0.06,
        },
        pos: p.standingElderRight,
        phase: 2.45,
        breathRate: 1.2,
        glanceWeight: 0.6,
        canWaveOnReact: true,
      },
    ];

    for (const def of definitions) {
      const rig = buildStylizedCharacter(def.spec, this.materials);
      rig.root.position.set(def.pos.x, def.pos.y, def.pos.z);
      rig.root.rotation.y = def.pos.rotY;
      group.add(rig.root);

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

    const elderInteract = WORLD_LAYOUT.interactions.elderSteps;
    const orangeInteract = WORLD_LAYOUT.interactions.orangeMan;

    const interactables: Interactable[] = [
      {
        id: 'elder-steps',
        label: 'Shop Elder',
        actionVerb: 'Say Namaste',
        position: new THREE.Vector3(elderInteract.x, elderInteract.y, elderInteract.z),
        radius: elderInteract.radius,
        icon: '🙏',
        onInteract: (ctx) => {
          ctx.playSound('namaste');
          ctx.triggerKidAction('wave');
          ctx.notifyNpcReact('elder-steps');
          ctx.showToast('Dada ji', 'Namaste beta! Grab a ripe mango before they sell out.');
        },
      },
      {
        id: 'orange-man',
        label: 'Friendly Uncle',
        actionVerb: 'Say Hello',
        position: new THREE.Vector3(orangeInteract.x, orangeInteract.y, orangeInteract.z),
        radius: orangeInteract.radius,
        icon: '👋',
        onInteract: (ctx) => {
          ctx.playSound('namaste');
          ctx.triggerKidAction('wave');
          ctx.notifyNpcReact('seated-orange-man');
          ctx.showToast('Ramesh Uncle', 'Evening breeze feels nice today! Best bhelpuri in town.');
        },
      },
    ];

    const animated: AnimatedEntity[] = [
      {
        id: 'npc-crowd-animator',
        update: (elapsedTime: number, deltaTime: number) => {
          const dt = Math.min(deltaTime, 0.05);
          this.updateCrowd(elapsedTime, dt);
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

  private updateCrowd(elapsed: number, dt: number): void {
    const smoothFactor = 1 - Math.exp(-dt * 4.5);

    for (const entry of this.npcs.values()) {
      const { rig, phase, breathRate, baseRotY } = entry;
      const { basePose } = rig;

      // Advance reaction countdown
      let reactEnv = 0;
      if (rig.reactTimer > 0) {
        rig.reactTimer = Math.max(0, rig.reactTimer - dt);
        const progress = 1 - rig.reactTimer / rig.reactDuration;
        // Smooth bell curve envelope peaking warmly around 0.25..0.55 then settling
        reactEnv = Math.sin(Math.min(1, progress) * Math.PI);
      }

      // Subtle breathing motion on torso
      const breath = Math.sin(elapsed * breathRate + phase);
      rig.torso.position.y = basePose.torsoPosY + breath * 0.008;
      rig.torso.rotation.x = basePose.torsoRotX + breath * 0.015;
      rig.torso.rotation.y = basePose.torsoRotY + Math.sin(elapsed * 0.55 + phase) * 0.02;

      // Compute gentle head glance toward the kid when nearby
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
          // Wrap shortest angle into [-PI, PI]
          relYaw = Math.atan2(Math.sin(relYaw), Math.cos(relYaw));
          // Only glance naturally forward within comfortable neck arc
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

      // Warm friendly nod layered on top during reaction
      if (reactEnv > 0.001) {
        const nodWave = Math.sin(elapsed * 7.5 + phase) * 0.11 * reactEnv;
        desiredPitch += nodWave;
      }

      entry.smoothYaw = THREE.MathUtils.lerp(entry.smoothYaw, desiredYaw, smoothFactor);
      entry.smoothPitch = THREE.MathUtils.lerp(entry.smoothPitch, desiredPitch, smoothFactor);
      rig.head.rotation.y = basePose.headRotY + entry.smoothYaw;
      rig.head.rotation.x = basePose.headRotX + entry.smoothPitch;

      // Pose-specific secondary animation
      if (rig.pose === 'vendor-stir') {
        // Continuous circular stirring orbit inside chaat mixing bowl (faster when reacting!)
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
        // Subtle gentle cup/cone idle sway (tiny lift on reaction)
        const sway = Math.sin(elapsed * 1.35 + phase) * 0.028;
        rig.rightArm.rotation.set(
          basePose.rightArmRot.x + sway - reactEnv * 0.12,
          basePose.rightArmRot.y,
          basePose.rightArmRot.z,
        );
        rig.rightForearm.rotation.set(
          basePose.rightForearmRot.x - sway * 0.8 - reactEnv * 0.08,
          basePose.rightForearmRot.y,
          basePose.rightForearmRot.z,
        );
      } else if (entry.canWaveOnReact && reactEnv > 0.001) {
        // Friendly warm wave/namaste raise for elder-steps, orange-man, fruit-seller, standing-elder-right
        if (entry.spec.id === 'elder-steps') {
          // Gentle namaste lift with both clasped hands raised politely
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
          // Friendly right-hand wave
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
        // Subtle settled idle breathing on resting arms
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
