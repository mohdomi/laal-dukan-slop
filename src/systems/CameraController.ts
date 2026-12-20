import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { WORLD_LAYOUT } from '../config/worldLayout';
import type { EventBus } from '../core/EventBus';
import type { CameraMode, WorldEventMap } from '../core/types';

function shortestAngleDelta(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * Manages PerspectiveCamera + OrbitControls with smooth damped transitions across all presets
 * ('painting', 'explore', 'diorama', 'cart', 'back', 'chase') without fighting user drag/zoom.
 */
export class CameraController {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly events: EventBus<WorldEventMap>;

  private mode: CameraMode;
  private transitioning = false;
  private isUserDragging = false;

  private readonly goalPos = new THREE.Vector3();
  private readonly goalTarget = new THREE.Vector3();
  private goalFov = 32;

  // Adjustable follow offset relative to kid target when in 'explore' mode
  private readonly followOffset = new THREE.Vector3(0.38, 2.25, 6.2);
  // GTA-style third-person chase camera state (behind kid, looking slightly ahead & up!)
  private chaseYawOffset = 0;
  private chaseDistance = 5.05;
  private chaseHeight = 1.85;
  private smoothChaseYaw: number = WORLD_LAYOUT.kidSpawn.rotY;
  private readonly desiredTarget = new THREE.Vector3();
  private readonly desiredPos = new THREE.Vector3();
  private readonly forwardVec = new THREE.Vector3();

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    events: EventBus<WorldEventMap>,
    initialMode: CameraMode = 'painting',
  ) {
    this.camera = camera;
    this.events = events;
    this.mode = initialMode;

    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = true;
    this.controls.screenSpacePanning = false;
    this.controls.minDistance = 2.1;
    this.controls.maxDistance = 48;
    this.controls.minPolarAngle = 0.16;
    this.controls.maxPolarAngle = Math.PI * 0.485; // Prevent clipping below street plane
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.9;

    this.controls.addEventListener('start', this.handleControlStart);
    this.controls.addEventListener('end', this.handleControlEnd);

    this.setMode(initialMode, true);
  }

  private readonly handleControlStart = (): void => {
    this.isUserDragging = true;
    // Immediately yield to the player during preset transitions
    this.transitioning = false;
  };

  private readonly handleControlEnd = (): void => {
    this.isUserDragging = false;
    if (this.mode === 'explore') {
      // Preserve whatever angle & distance the player orbited to while still following the kid
      this.followOffset.copy(this.camera.position).sub(this.controls.target);
    } else if (this.mode === 'chase') {
      const offset = this.camera.position.clone().sub(this.controls.target);
      const horizDist = Math.hypot(offset.x, offset.z);
      this.chaseDistance = THREE.MathUtils.clamp(horizDist, 2.4, 9.5);
      this.chaseHeight = THREE.MathUtils.clamp(offset.y + 0.65, 1.05, 4.8);
      const camYaw = Math.atan2(-offset.x, -offset.z);
      this.chaseYawOffset = shortestAngleDelta(this.smoothChaseYaw, camYaw);
    }
  };

  getMode(): CameraMode {
    return this.mode;
  }

  setMode(mode: CameraMode, instant = false): void {
    this.mode = mode;
    const preset = WORLD_LAYOUT.cameraPresets[mode];
    this.goalPos.set(preset.position[0], preset.position[1], preset.position[2]);
    this.goalTarget.set(preset.target[0], preset.target[1], preset.target[2]);
    this.goalFov = preset.fov;

    if (mode === 'explore') {
      // Default follow offset from preset framing relative to kid spawn
      this.followOffset.set(
        preset.position[0] - WORLD_LAYOUT.kidSpawn.x,
        preset.position[1] - (WORLD_LAYOUT.kidSpawn.y + 0.95),
        preset.position[2] - WORLD_LAYOUT.kidSpawn.z,
      );
    } else if (mode === 'chase') {
      this.chaseYawOffset = 0;
      this.chaseDistance = 5.05;
      this.chaseHeight = 1.85;
    }

    if (instant) {
      this.transitioning = false;
      this.camera.position.copy(this.goalPos);
      this.controls.target.copy(this.goalTarget);
      this.camera.fov = this.goalFov;
      this.camera.updateProjectionMatrix();
      this.controls.update();
    } else {
      this.transitioning = true;
    }

    this.events.emit('camera:mode', { mode });
  }

  handleResize(width: number, height: number): void {
    this.camera.aspect = Math.max(1, width) / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  snapBehindKid(kidPos: THREE.Vector3, kidRotY: number): void {
    this.mode = 'chase';
    this.transitioning = false;
    this.chaseYawOffset = 0;
    this.smoothChaseYaw = kidRotY;
    this.forwardVec.set(Math.sin(kidRotY), 0, Math.cos(kidRotY));
    this.controls.target.set(
      kidPos.x + this.forwardVec.x * 1.45,
      kidPos.y + 1.24,
      kidPos.z + this.forwardVec.z * 1.45,
    );
    this.camera.position.set(
      kidPos.x - this.forwardVec.x * this.chaseDistance,
      kidPos.y + this.chaseHeight,
      kidPos.z - this.forwardVec.z * this.chaseDistance,
    );
    this.camera.fov = WORLD_LAYOUT.cameraPresets.chase.fov;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.events.emit('camera:mode', { mode: 'chase' });
  }

  update(dt: number, kidPos: THREE.Vector3, kidRotY = 0, kidSpeed = 0): void {
    const clampedDt = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-5.2 * clampedDt);

    if (this.mode === 'chase') {
      // Smoothly swing behind kid's heading as they roam (gentle re-center when moving)
      if (!this.isUserDragging) {
        const yawAlpha = 1 - Math.exp(-(kidSpeed > 0.3 ? 3.8 : 1.6) * clampedDt);
        const yawDiff = shortestAngleDelta(this.smoothChaseYaw, kidRotY);
        this.smoothChaseYaw += yawDiff * yawAlpha;
        if (kidSpeed > 0.45) {
          this.chaseYawOffset *= Math.exp(-2.2 * clampedDt);
        }
      }
      const totalYaw = this.smoothChaseYaw + this.chaseYawOffset;
      this.forwardVec.set(Math.sin(totalYaw), 0, Math.cos(totalYaw));

      // Look slightly ahead & upward over the kid's head for an immersive GTA-style street angle
      this.desiredTarget.set(
        kidPos.x + this.forwardVec.x * 1.45,
        kidPos.y + 1.24,
        kidPos.z + this.forwardVec.z * 1.45,
      );
      this.desiredPos.set(
        kidPos.x - this.forwardVec.x * this.chaseDistance,
        kidPos.y + this.chaseHeight,
        kidPos.z - this.forwardVec.z * this.chaseDistance,
      );

      if (this.transitioning || !this.isUserDragging) {
        const followA = 1 - Math.exp(-(this.transitioning ? 5.5 : 7.2) * clampedDt);
        this.camera.position.lerp(this.desiredPos, followA);
        this.controls.target.lerp(this.desiredTarget, followA);
        if (Math.abs(this.camera.fov - this.goalFov) > 0.05) {
          this.camera.fov += (this.goalFov - this.camera.fov) * followA;
          this.camera.updateProjectionMatrix();
        }
        if (
          this.transitioning &&
          this.camera.position.distanceToSquared(this.desiredPos) < 0.01 &&
          Math.abs(this.camera.fov - this.goalFov) < 0.1
        ) {
          this.transitioning = false;
        }
      }
    } else if (this.transitioning) {
      if (this.mode === 'explore') {
        this.desiredTarget.set(kidPos.x, kidPos.y + 0.95, kidPos.z);
        this.desiredPos.copy(this.desiredTarget).add(this.followOffset);
      } else {
        this.desiredTarget.copy(this.goalTarget);
        this.desiredPos.copy(this.goalPos);
      }

      this.camera.position.lerp(this.desiredPos, alpha);
      this.controls.target.lerp(this.desiredTarget, alpha);
      if (Math.abs(this.camera.fov - this.goalFov) > 0.05) {
        this.camera.fov += (this.goalFov - this.camera.fov) * alpha;
        this.camera.updateProjectionMatrix();
      }

      if (
        this.camera.position.distanceToSquared(this.desiredPos) < 0.0012 &&
        this.controls.target.distanceToSquared(this.desiredTarget) < 0.0012 &&
        Math.abs(this.camera.fov - this.goalFov) < 0.08
      ) {
        this.camera.position.copy(this.desiredPos);
        this.controls.target.copy(this.desiredTarget);
        this.camera.fov = this.goalFov;
        this.camera.updateProjectionMatrix();
        this.transitioning = false;
      }
    } else if (this.mode === 'explore' && !this.isUserDragging) {
      // Smoothly follow kid while respecting player's chosen orbit angle & distance
      const followAlpha = 1 - Math.exp(-5.8 * clampedDt);
      this.desiredTarget.set(kidPos.x, kidPos.y + 0.95, kidPos.z);
      this.desiredPos.copy(this.desiredTarget).add(this.followOffset);

      this.controls.target.lerp(this.desiredTarget, followAlpha);
      this.camera.position.lerp(this.desiredPos, followAlpha);
    }

    // Wide 360° perimeter target bounds so the player can freely roam & orbit every corner of the colony
    this.controls.target.x = Math.max(-21, Math.min(23, this.controls.target.x));
    this.controls.target.y = Math.max(0.25, Math.min(10.5, this.controls.target.y));
    this.controls.target.z = Math.max(-27, Math.min(12, this.controls.target.z));

    this.controls.update();

    // Hard safety floor clamp so camera never dips beneath the road surface
    const minFloorY = this.mode === 'chase' ? 0.55 : 0.42;
    if (this.camera.position.y < minFloorY) {
      this.camera.position.y = minFloorY;
    }
  }

  updateVehicleFollow(
    dt: number,
    x: number,
    y: number,
    z: number,
    rotY: number,
    vehicleMode: 'passenger' | 'hijacked',
    instant = false,
  ): void {
    const clampedDt = Math.min(dt, 0.05);
    if (!this.isUserDragging || instant) {
      const yawAlpha = instant ? 1 : 1 - Math.exp(-5.0 * clampedDt);
      const yawDiff = shortestAngleDelta(this.smoothChaseYaw, rotY);
      this.smoothChaseYaw += yawDiff * yawAlpha;
    }

    const dist = vehicleMode === 'hijacked' ? 6.25 : 5.35;
    const height = vehicleMode === 'hijacked' ? 2.55 : 2.3;
    const targetAhead = vehicleMode === 'hijacked' ? 2.2 : 1.9;
    const targetY = y + (vehicleMode === 'hijacked' ? 1.48 : 1.42);
    const targetFov = vehicleMode === 'hijacked' ? 54 : 50;

    this.forwardVec.set(Math.sin(this.smoothChaseYaw), 0, Math.cos(this.smoothChaseYaw));
    this.desiredTarget.set(
      x + this.forwardVec.x * targetAhead,
      targetY,
      z + this.forwardVec.z * targetAhead,
    );
    this.desiredPos.set(
      x - this.forwardVec.x * dist,
      Math.max(0.75, y + height),
      z - this.forwardVec.z * dist,
    );

    if (instant) {
      this.camera.position.copy(this.desiredPos);
      this.controls.target.copy(this.desiredTarget);
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
      this.controls.update();
      return;
    }

    if (!this.isUserDragging) {
      const followA = 1 - Math.exp(-6.8 * clampedDt);
      this.camera.position.lerp(this.desiredPos, followA);
      this.controls.target.lerp(this.desiredTarget, followA);
      if (Math.abs(this.camera.fov - targetFov) > 0.08) {
        this.camera.fov += (targetFov - this.camera.fov) * followA;
        this.camera.updateProjectionMatrix();
      }
    }

    this.controls.update();
    if (this.camera.position.y < 0.6) this.camera.position.y = 0.6;
  }

  dispose(): void {
    this.controls.removeEventListener('start', this.handleControlStart);
    this.controls.removeEventListener('end', this.handleControlEnd);
    this.controls.dispose();
  }
}
