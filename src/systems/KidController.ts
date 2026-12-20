import * as THREE from 'three';
import { STATIC_COLLIDERS, WORLD_LAYOUT } from '../config/worldLayout';
import type { ColliderAABB } from '../core/types';
import type { PainterlyMaterials } from '../art/PainterlyMaterials';
import type { KidAction, KidRig } from '../builders/KidCharacterBuilder';

const WALK_SPEED = 2.4;
const RUN_SPEED = 4.1;
const KID_RADIUS = 0.28;
const WORLD_UP = new THREE.Vector3(0, 1, 0);

const ACTION_DURATIONS: Record<Exclude<KidAction, 'idle'>, number> = {
  pickup: 0.78,
  wave: 1.55,
  eat: 1.15,
};

interface DustPuff {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  velocity: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  active: boolean;
}

export interface KidControllerOptions {
  readonly colliders?: readonly ColliderAABB[];
  readonly onStep?: () => void;
  /** Resolve hard dynamic collisions (e.g., moving auto-rickshaws / tuk-tuks). */
  readonly resolveDynamicCollision?: (pos: THREE.Vector3, radius: number) => void;
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * Controls playable kid movement (camera-relative WASD/Arrows + Shift run + optional click-to-walk),
 * smooth circle-vs-AABB sliding collision, shop plinth step-up, action triggers, and sneaker dust puffs.
 */
export class KidController {
  private readonly rig: KidRig;
  private readonly colliders: readonly ColliderAABB[];
  private readonly onStep?: () => void;
  private readonly resolveDynamicCollision?: (pos: THREE.Vector3, radius: number) => void;
  private suspended = false;

  private readonly position = new THREE.Vector3(
    WORLD_LAYOUT.kidSpawn.x,
    WORLD_LAYOUT.kidSpawn.y,
    WORLD_LAYOUT.kidSpawn.z,
  );
  private readonly velocity = new THREE.Vector3();
  private rotationY: number = WORLD_LAYOUT.kidSpawn.rotY;
  private speed = 0;

  private action: KidAction = 'idle';
  private actionTimer = 0;
  private actionDuration = 1;

  private moveTarget: THREE.Vector3 | null = null;
  private readonly keys = new Set<string>();

  // Scratch vectors to avoid per-frame allocations
  private readonly camForward = new THREE.Vector3();
  private readonly camRight = new THREE.Vector3();
  private readonly moveDir = new THREE.Vector3();

  // Dust puff pool
  private readonly dustGroup = new THREE.Group();
  private readonly dustPool: DustPuff[] = [];
  private dustCursor = 0;
  private stepAccum = 0;

  constructor(
    rig: KidRig,
    parent: THREE.Object3D,
    materials: PainterlyMaterials,
    options: KidControllerOptions = {},
  ) {
    this.rig = rig;
    this.colliders = options.colliders ?? STATIC_COLLIDERS;
    this.onStep = options.onStep;
    this.resolveDynamicCollision = options.resolveDynamicCollision;

    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.rotationY;
    if (this.rig.root.parent !== parent) {
      parent.add(this.rig.root);
    }

    // Build small fading painterly dust puffs pool behind sneakers
    this.dustGroup.name = 'kid-dust-puffs';
    const puffTex = materials.textures.getSoftPuff();
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.SpriteMaterial({
        map: puffTex,
        color: '#dfb68a',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.dustGroup.add(sprite);
      this.dustPool.push({
        sprite,
        material: mat,
        velocity: new THREE.Vector3(),
        age: 0,
        maxAge: 0.45,
        startScale: 0.14,
        active: false,
      });
    }
    parent.add(this.dustGroup);

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }
    this.keys.add(e.code);
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly handleBlur = (): void => {
    this.keys.clear();
  };

  getPosition(): THREE.Vector3 {
    return this.position;
  }

  getRotationY(): number {
    return this.rotationY;
  }

  getSpeed(): number {
    return this.speed;
  }

  setMoveTarget(point: THREE.Vector3 | null): void {
    if (!point) {
      this.moveTarget = null;
      return;
    }
    this.moveTarget = new THREE.Vector3(point.x, 0, point.z);
  }

  /** Hide & freeze on-foot kid while riding inside or driving an auto-rickshaw. */
  setSuspended(suspended: boolean): void {
    this.suspended = suspended;
    this.rig.root.visible = !suspended;
    if (suspended) {
      this.moveTarget = null;
      this.velocity.set(0, 0, 0);
      this.speed = 0;
    }
  }

  isSuspended(): boolean {
    return this.suspended;
  }

  teleport(x: number, z: number, rotY = this.rotationY): void {
    this.moveTarget = null;
    this.velocity.set(0, 0, 0);
    this.speed = 0;
    this.rotationY = rotY;
    const y = this.computeGroundHeight(x, z);
    this.position.set(x, y, z);
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.rotationY;
  }

  private computeGroundHeight(x: number, z: number): number {
    // Front red shop doorway & plinth
    if (z < 0.05 && z > -2.2 && x > -2.85 && x < 0.35) {
      return WORLD_LAYOUT.redShop.door.bottomY;
    }
    if ((z < 0.68 && z > -1.0 && x > -4.6 && x < 4.6) || (z < 1.08 && z > 0 && x > -3.1 && x < 0.45)) {
      return WORLD_LAYOUT.redShop.plinthHeight;
    }
    // Back yellow shop ("Peeli Dukaan") doorway & plinth
    if (z > -17.45 && z < -15.2 && x > -0.35 && x < 2.85) {
      return WORLD_LAYOUT.yellowShop.door.bottomY;
    }
    if (z > -18.25 && z < -17.2 && x > -3.2 && x < 6.0) {
      return WORLD_LAYOUT.yellowShop.plinthHeight;
    }
    return 0;
  }

  triggerAction(action: Exclude<KidAction, 'idle'>): void {
    this.action = action;
    this.actionTimer = 0;
    this.actionDuration = ACTION_DURATIONS[action];
  }

  update(elapsed: number, dt: number, camera: THREE.Camera): void {
    if (this.suspended) {
      this.updateDustPuffs(Math.min(dt, 0.05));
      return;
    }
    const clampedDt = Math.min(dt, 0.05);

    // 1. Gather camera-relative manual input
    let inForward = 0;
    let inRight = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) inForward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) inForward -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) inRight += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) inRight -= 1;
    const isRunning = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    this.moveDir.set(0, 0, 0);
    let desiredSpeed = 0;

    if (inForward !== 0 || inRight !== 0) {
      // Cancel click-to-walk on any manual movement
      this.moveTarget = null;

      camera.getWorldDirection(this.camForward);
      this.camForward.y = 0;
      if (this.camForward.lengthSq() < 1e-5) {
        this.camForward.set(0, 0, -1);
      } else {
        this.camForward.normalize();
      }
      this.camRight.crossVectors(this.camForward, WORLD_UP).normalize();

      this.moveDir.addScaledVector(this.camForward, inForward);
      this.moveDir.addScaledVector(this.camRight, inRight);
      if (this.moveDir.lengthSq() > 1e-5) {
        this.moveDir.normalize();
      }
      desiredSpeed = isRunning ? RUN_SPEED : WALK_SPEED;
    } else if (this.moveTarget) {
      const dx = this.moveTarget.x - this.position.x;
      const dz = this.moveTarget.z - this.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= 0.18) {
        this.moveTarget = null;
      } else {
        this.moveDir.set(dx / dist, 0, dz / dist);
        desiredSpeed = dist > 3.2 ? 3.55 : WALK_SPEED;
      }
    }

    // 2. Smooth velocity acceleration / deceleration
    const targetVx = this.moveDir.x * desiredSpeed;
    const targetVz = this.moveDir.z * desiredSpeed;
    const accel = desiredSpeed > 0.05 ? 14 : 16;
    const k = 1 - Math.exp(-accel * clampedDt);
    this.velocity.x += (targetVx - this.velocity.x) * k;
    this.velocity.z += (targetVz - this.velocity.z) * k;

    // 3. Apply tentative horizontal step and resolve sliding circle-vs-AABB collisions
    this.position.x += this.velocity.x * clampedDt;
    this.position.z += this.velocity.z * clampedDt;

    for (let iter = 0; iter < 2; iter++) {
      for (const box of this.colliders) {
        const closestX = Math.max(box.minX, Math.min(this.position.x, box.maxX));
        const closestZ = Math.max(box.minZ, Math.min(this.position.z, box.maxZ));
        const dx = this.position.x - closestX;
        const dz = this.position.z - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < KID_RADIUS * KID_RADIUS) {
          if (distSq > 1e-6) {
            const dist = Math.sqrt(distSq);
            const push = KID_RADIUS - dist;
            this.position.x += (dx / dist) * push;
            this.position.z += (dz / dist) * push;
          } else {
            // Inside box fallback: eject along shortest axis
            const toMinX = Math.abs(this.position.x - box.minX);
            const toMaxX = Math.abs(box.maxX - this.position.x);
            const toMinZ = Math.abs(this.position.z - box.minZ);
            const toMaxZ = Math.abs(box.maxZ - this.position.z);
            const m = Math.min(toMinX, toMaxX, toMinZ, toMaxZ);
            if (m === toMaxZ) this.position.z = box.maxZ + KID_RADIUS;
            else if (m === toMinZ) this.position.z = box.minZ - KID_RADIUS;
            else if (m === toMaxX) this.position.x = box.maxX + KID_RADIUS;
            else this.position.x = box.minX - KID_RADIUS;
          }
        }
      }
    }

    // Resolve HARD dynamic body collisions (moving tuk-tuks!) so kid never walks through them
    this.resolveDynamicCollision?.(this.position, KID_RADIUS);

    // Clamp to playable bazaar bounds
    const bounds = WORLD_LAYOUT.walkBounds;
    this.position.x = Math.max(bounds.minX, Math.min(bounds.maxX, this.position.x));
    this.position.z = Math.max(bounds.minZ, Math.min(bounds.maxZ, this.position.z));

    // Gentle step-up onto Lal Dukaan plinth, lower step landing, and inside doorway threshold
    const targetY = this.computeGroundHeight(this.position.x, this.position.z);
    this.position.y += (targetY - this.position.y) * (1 - Math.exp(-16 * clampedDt));

    // 4. Heading & speed
    this.speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.speed > 0.15) {
      const targetAngle = Math.atan2(this.velocity.x, this.velocity.z);
      const diff = shortestAngleDiff(this.rotationY, targetAngle);
      this.rotationY += diff * (1 - Math.exp(-13 * clampedDt));
    }

    // 5. Footstep audio cadence & painterly dust puffs
    if (this.speed > 0.45) {
      const stepInterval = this.speed > 3.1 ? 0.24 : 0.34;
      this.stepAccum += clampedDt;
      if (this.stepAccum >= stepInterval) {
        this.stepAccum -= stepInterval;
        this.onStep?.();
        const puffCount = this.speed > 3.1 ? 2 : 1;
        for (let i = 0; i < puffCount; i++) {
          this.spawnDustPuff(this.speed > 3.1);
        }
      }
    } else {
      this.stepAccum = 0.22;
    }

    this.updateDustPuffs(clampedDt);

    // 6. Action timer
    let actionProgress = 0;
    if (this.action !== 'idle') {
      this.actionTimer += clampedDt;
      if (this.actionTimer >= this.actionDuration) {
        this.action = 'idle';
        this.actionTimer = 0;
      } else {
        actionProgress = this.actionTimer / this.actionDuration;
      }
    }

    // 7. Apply to rig
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.rotationY;
    this.rig.updateAnimation(elapsed, clampedDt, this.speed, this.action, actionProgress);
  }

  private spawnDustPuff(running: boolean): void {
    const puff = this.dustPool[this.dustCursor];
    this.dustCursor = (this.dustCursor + 1) % this.dustPool.length;

    const backX = -Math.sin(this.rotationY);
    const backZ = -Math.cos(this.rotationY);
    const jitterX = (Math.random() - 0.5) * 0.2;
    const jitterZ = (Math.random() - 0.5) * 0.2;

    puff.active = true;
    puff.age = 0;
    puff.maxAge = running ? 0.48 : 0.38;
    puff.startScale = running ? 0.2 : 0.14;
    puff.sprite.visible = true;
    puff.sprite.position.set(
      this.position.x + backX * 0.18 + jitterX,
      this.position.y + 0.06,
      this.position.z + backZ * 0.18 + jitterZ,
    );
    puff.velocity.set(
      backX * (running ? 0.65 : 0.3) + (Math.random() - 0.5) * 0.25,
      running ? 0.52 : 0.34,
      backZ * (running ? 0.65 : 0.3) + (Math.random() - 0.5) * 0.25,
    );
    puff.material.opacity = running ? 0.5 : 0.32;
    puff.sprite.scale.setScalar(puff.startScale);
  }

  private updateDustPuffs(dt: number): void {
    for (const puff of this.dustPool) {
      if (!puff.active) continue;
      puff.age += dt;
      if (puff.age >= puff.maxAge) {
        puff.active = false;
        puff.sprite.visible = false;
        puff.material.opacity = 0;
        continue;
      }
      const t = puff.age / puff.maxAge;
      puff.sprite.position.addScaledVector(puff.velocity, dt);
      puff.velocity.multiplyScalar(1 - Math.min(1, dt * 3.5));
      const scale = puff.startScale + t * 0.26;
      puff.sprite.scale.setScalar(scale);
      puff.material.opacity = (1 - t) * (1 - t) * 0.48;
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);

    this.dustGroup.removeFromParent();
    for (const puff of this.dustPool) {
      puff.material.dispose();
    }
    this.rig.root.removeFromParent();
  }
}
