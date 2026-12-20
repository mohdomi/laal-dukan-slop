import * as THREE from 'three';
import { PALETTE } from '../config/palette';
import { STATIC_COLLIDERS, WORLD_LAYOUT } from '../config/worldLayout';
import { PainterlyMaterials } from '../art/PainterlyMaterials';
import { GroundAndSkyBuilder } from '../builders/GroundAndSkyBuilder';
import { RedShopBuilder } from '../builders/RedShopBuilder';
import { SurroundingBuildingsBuilder } from '../builders/SurroundingBuildingsBuilder';
import { FoodCartBuilder } from '../builders/FoodCartBuilder';
import { MangoStallBuilder } from '../builders/MangoStallBuilder';
import { PropsAndRickshawBuilder } from '../builders/PropsAndRickshawBuilder';
import { FoliageBuilder } from '../builders/FoliageBuilder';
import { NpcCrowdBuilder } from '../builders/NpcCrowdBuilder';
import { YellowShopAndBackBuilder } from '../builders/YellowShopAndBackBuilder';
import { SideMarketStallsBuilder } from '../builders/SideMarketStallsBuilder';
import { AutoRickshawBuilder } from '../builders/AutoRickshawBuilder';
import { KidCharacterBuilder } from '../builders/KidCharacterBuilder';
import { KidController } from '../systems/KidController';
import { CameraController } from '../systems/CameraController';
import { InteractionSystem } from '../systems/InteractionSystem';
import { AudioSystem } from '../systems/AudioSystem';
import { HudController } from '../ui/HudController';
import { EventBus } from './EventBus';
import { batchStaticGroup } from './MeshBatcher';
import type {
  AnimatedEntity,
  CameraMode,
  ColliderAABB,
  Interactable,
  InventoryItemId,
  SceneBuildResult,
  WorldEventMap,
} from './types';
import type { ActiveAutoState, NearestAutoInfo } from '../builders/AutoRickshawBuilder';

interface WorldDebugHandle {
  setCameraMode(mode: CameraMode, instant?: boolean): void;
  setCamera(pos: [number, number, number], target: [number, number, number], fov?: number): void;
  teleportKid(x: number, z: number, rotY?: number): void;
  triggerInteract(): boolean;
  triggerSnack(): boolean;
  hijackNearestAuto(): boolean;
  rideNearestAuto(): boolean;
  exitAuto(): boolean;
  setDriveInput(throttle: number, steer: number, turbo?: boolean): void;
  getActiveAutoState(): ActiveAutoState | null;
  getNearestAuto(maxDist?: number): NearestAutoInfo | null;
  checkLampCollision(x: number, z: number): [number, number];
  getState(): {
    mode: CameraMode;
    kidPos: [number, number, number];
    inventory: Record<InventoryItemId, number>;
    held: InventoryItemId | null;
    activePrompt: string | null;
    drawCalls: number;
    triangles: number;
    autoMode: 'none' | 'passenger' | 'hijacked';
  };
}

declare global {
  interface Window {
    __RURAL_WORLD__?: WorldDebugHandle;
  }
}

/**
 * Top-level orchestrator wiring rendering, lighting, modular scene builders,
 * playable kid, camera presets, interactions, audio, and painterly HUD.
 */
export class WorldApp {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly events = new EventBus<WorldEventMap>();
  private readonly materials = new PainterlyMaterials();
  private readonly audio: AudioSystem;
  private readonly cameraController: CameraController;
  private readonly kidController: KidController;
  private readonly interactions: InteractionSystem;
  private readonly hud: HudController;
  private readonly npcCrowd: NpcCrowdBuilder;
  private readonly yellowShop: YellowShopAndBackBuilder;
  private readonly sideMarket: SideMarketStallsBuilder;
  private readonly autoRickshaws: AutoRickshawBuilder;
  private readonly propsBuilder: PropsAndRickshawBuilder;

  private readonly animated: AnimatedEntity[] = [];
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly pointerNdc = new THREE.Vector2();
  private readonly hitPoint = new THREE.Vector3();

  private rafId = 0;
  private disposed = false;
  private debugCameraLocked = false;
  private elapsed = 0;
  private lastTimestamp = 0;
  private pointerDownPos: { x: number; y: number } | null = null;
  private readonly cleanups: Array<() => void> = [];
  private readonly heldKeys = new Set<string>();
  private lastAutoPromptKey = '';
  private lastVehicleHudMode: 'none' | 'passenger' | 'hijacked' = 'none';
  private debugDriveOverride: { throttle: number; steer: number; turbo: boolean } | null = null;
  private readonly collidersRef: readonly ColliderAABB[];

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement) {
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.16;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PALETTE.skyMid);
    this.scene.fog = new THREE.FogExp2(PALETTE.fogColor, 0.0065);

    const preset = WORLD_LAYOUT.cameraPresets.painting;
    this.camera = new THREE.PerspectiveCamera(
      preset.fov,
      window.innerWidth / Math.max(window.innerHeight, 1),
      0.15,
      140,
    );

    this.setupLighting();

    // Build all modular scene layers cleanly + batch static meshes to slash draw calls ~85%
    const interactables: Interactable[] = [];
    const colliders: ColliderAABB[] = [...STATIC_COLLIDERS];
    this.collidersRef = colliders;

    const collectModule = (result: SceneBuildResult, batchLabel?: string) => {
      if (batchLabel) {
        const batched = batchStaticGroup(result.group, batchLabel);
        this.disposables.push(...batched.disposables);
      }
      this.scene.add(result.group);
      if (result.animated) this.animated.push(...result.animated);
      if (result.interactables) interactables.push(...result.interactables);
      if (result.colliders) colliders.push(...result.colliders);
      if (result.disposables) this.disposables.push(...result.disposables);
    };

    collectModule(new GroundAndSkyBuilder(this.materials).build());
    collectModule(new RedShopBuilder(this.materials).build(), 'RedShop');
    collectModule(new SurroundingBuildingsBuilder(this.materials).build(), 'SurroundingBuildings');
    collectModule(new FoodCartBuilder(this.materials).build(), 'FoodCart');
    collectModule(new MangoStallBuilder(this.materials).build(), 'MangoStall');

    this.propsBuilder = new PropsAndRickshawBuilder(this.materials);
    collectModule(this.propsBuilder.build(), 'PropsAndRickshaw');

    collectModule(new FoliageBuilder(this.materials).build());

    this.npcCrowd = new NpcCrowdBuilder(this.materials);
    collectModule(this.npcCrowd.build());

    this.yellowShop = new YellowShopAndBackBuilder(this.materials);
    collectModule(this.yellowShop.build(), 'YellowShopAndBack');

    this.sideMarket = new SideMarketStallsBuilder(this.materials);
    collectModule(this.sideMarket.build(), 'SideMarketStalls');

    this.audio = new AudioSystem(this.events);

    this.autoRickshaws = new AutoRickshawBuilder(this.materials, {
      onHorn: () => this.audio.play('horn'),
      onHijack: () => this.audio.play('hijack'),
      onCollision: () => this.audio.play('thud'),
    });
    collectModule(this.autoRickshaws.build());

    // Build playable kid hero
    const kidRig = new KidCharacterBuilder(this.materials).build();
    this.disposables.push(kidRig);

    this.kidController = new KidController(kidRig, this.scene, this.materials, {
      colliders,
      onStep: () => this.audio.play('step'),
      resolveDynamicCollision: (pos, radius) => {
        this.autoRickshaws.resolveActorCollision(pos, radius);
      },
    });

    this.interactions = new InteractionSystem(
      this.events,
      {
        getKidPosition: () => this.kidController.getPosition(),
        triggerKidAction: (action) => this.kidController.triggerAction(action),
        setHeldItem: (item) => kidRig.setHeldItem(item),
        playSound: (sound) => {
          if (sound === 'bell') {
            this.propsBuilder.triggerBell();
          }
          this.audio.play(sound);
        },
      },
      interactables,
    );

    this.cleanups.push(
      this.events.on('npc:react', ({ npcId }) => {
        this.npcCrowd.triggerReaction(npcId);
        this.yellowShop.triggerReaction(npcId);
        this.sideMarket.triggerReaction(npcId);
      }),
    );

    this.cameraController = new CameraController(this.camera, canvas, this.events, 'painting');

    this.hud = new HudController(hudRoot, this.events, {
      onCameraMode: (mode) => this.cameraController.setMode(mode),
      onToggleMute: () => {
        this.audio.unlock();
        this.audio.toggleMute();
      },
      onInteract: () => {
        this.audio.unlock();
        this.handlePrimaryInteract();
      },
      onRideAuto: () => {
        this.audio.unlock();
        this.handleRideAuto();
      },
      onSelectItem: (item) => {
        this.audio.unlock();
        const inv = this.interactions.getInventoryState();
        if (inv.held === item) {
          this.interactions.useHeldItem();
        } else {
          this.interactions.equipItem(item);
        }
      },
      onUseHeld: () => {
        this.audio.unlock();
        this.interactions.useHeldItem();
      },
    });

    this.bindEvents();
    this.exposeDebugHandle();

    // Render initial frame synchronously before fading out loading overlay
    const startPos = this.kidController.getPosition();
    this.npcCrowd.setLookTarget(startPos);
    this.yellowShop.setLookTarget(startPos);
    this.sideMarket.setLookTarget(startPos);
    this.autoRickshaws.setKidPosition(startPos);
    this.renderer.render(this.scene, this.camera);
    requestAnimationFrame(() => this.hud.hideLoading());

    this.lastTimestamp = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private setupLighting(): void {
    // Primary late-afternoon golden sun from upper-right-front casts the exact ~38° diagonal shadow across Lal Dukaan!
    // Target centered on the expanded colony block while keeping the SAME sun offset vector.
    const sun = new THREE.DirectionalLight('#fff2d6', 3.15);
    const centerShiftX = 0.8;
    const centerShiftZ = -8.5;
    sun.position.set(
      WORLD_LAYOUT.sunPosition[0] + centerShiftX,
      WORLD_LAYOUT.sunPosition[1],
      WORLD_LAYOUT.sunPosition[2] + centerShiftZ,
    );
    sun.target.position.set(
      WORLD_LAYOUT.sunTarget[0] + centerShiftX,
      WORLD_LAYOUT.sunTarget[1],
      WORLD_LAYOUT.sunTarget[2] + centerShiftZ,
    );
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 2.0;
    sun.shadow.camera.far = 78.0;
    sun.shadow.camera.left = -26.0;
    sun.shadow.camera.right = 26.0;
    sun.shadow.camera.top = 24.0;
    sun.shadow.camera.bottom = -24.0;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.032;
    sun.shadow.radius = 1.2;
    this.scene.add(sun);
    this.scene.add(sun.target);

    // Chromatic sky-to-terracotta bounce so shadowed planes stay luminous & warm/cool tinted
    const hemi = new THREE.HemisphereLight('#7eaee8', '#b57554', 1.32);
    this.scene.add(hemi);

    // Subtle cool sky fill from opposite left angle (no shadow) to preserve graphic plane readability
    const coolFill = new THREE.DirectionalLight('#7ea8de', 0.62);
    coolFill.position.set(-10.5, 5.5, 8.0);
    this.scene.add(coolFill);

    // Warm golden ambient bounce on the rear Peeli Dukaan & side fruit lanes (no shadow so front 38° shadow stays crisp!)
    const rearBounce = new THREE.DirectionalLight('#ffd7a6', 0.92);
    rearBounce.position.set(-14.0, 6.5, -26.0);
    this.scene.add(rearBounce);
  }

  private bindEvents(): void {
    const onResize = () => {
      const w = window.innerWidth;
      const h = Math.max(window.innerHeight, 1);
      this.renderer.setSize(w, h, false);
      this.cameraController.handleResize(w, h);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      this.audio.unlock();
      this.heldKeys.add(e.code);
      if (e.repeat) return;
      const code = e.code;
      const inVehicle = this.autoRickshaws.getActiveAutoState() !== null;

      if (code === 'Digit1' && !inVehicle) {
        this.cameraController.setMode('painting');
      } else if (code === 'Digit2' && !inVehicle) {
        this.cameraController.setMode('explore');
      } else if (code === 'Digit3' && !inVehicle) {
        this.cameraController.setMode('diorama');
      } else if (code === 'Digit4' && !inVehicle) {
        this.cameraController.setMode('cart');
      } else if (code === 'Digit5' && !inVehicle) {
        this.cameraController.setMode('back');
      } else if (code === 'Digit6' && !inVehicle) {
        this.cameraController.setMode('chase');
      } else if (code === 'KeyE') {
        if (this.handlePrimaryInteract()) {
          e.preventDefault();
        }
      } else if (code === 'KeyR') {
        if (this.handleRideAuto()) {
          e.preventDefault();
        }
      } else if (code === 'Space' || code === 'KeyH') {
        if (inVehicle) {
          this.autoRickshaws.triggerHorn();
          e.preventDefault();
        } else if (code === 'Space' && this.handlePrimaryInteract()) {
          e.preventDefault();
        }
      } else if (code === 'KeyF' && !inVehicle) {
        this.interactions.useHeldItem();
      } else if (code === 'KeyM') {
        this.audio.toggleMute();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      this.heldKeys.delete(e.code);
    };

    const onBlur = () => {
      this.heldKeys.clear();
    };

    const onPointerDown = (e: PointerEvent) => {
      this.audio.unlock();
      if (e.button === 0) {
        this.pointerDownPos = { x: e.clientX, y: e.clientY };
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0 || !this.pointerDownPos) return;
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      this.pointerDownPos = null;
      // Ignore camera orbit drags or driving clicks; treat crisp taps/clicks as walk-to-ground
      if (dx * dx + dy * dy > 36 || this.autoRickshaws.getActiveAutoState()) return;

      const rect = this.canvas.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      if (this.raycaster.ray.intersectPlane(this.groundPlane, this.hitPoint)) {
        const b = WORLD_LAYOUT.walkBounds;
        if (
          this.hitPoint.x >= b.minX &&
          this.hitPoint.x <= b.maxX &&
          this.hitPoint.z >= b.minZ &&
          this.hitPoint.z <= b.maxZ
        ) {
          this.kidController.setMoveTarget(this.hitPoint);
        }
      }
    };

    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    this.canvas.addEventListener('pointerdown', onPointerDown);
    this.canvas.addEventListener('pointerup', onPointerUp);

    this.cleanups.push(() => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      this.canvas.removeEventListener('pointerdown', onPointerDown);
      this.canvas.removeEventListener('pointerup', onPointerUp);
    });
  }

  private handlePrimaryInteract(): boolean {
    const active = this.autoRickshaws.getActiveAutoState();
    if (active) {
      return this.exitActiveAuto();
    }
    const nearAuto = this.autoRickshaws.getNearestAuto(this.kidController.getPosition(), 3.85);
    if (nearAuto) {
      return this.hijackAuto(nearAuto.id, nearAuto.hasDriver);
    }
    return this.interactions.interact();
  }

  private handleRideAuto(): boolean {
    const active = this.autoRickshaws.getActiveAutoState();
    if (active) {
      return this.exitActiveAuto();
    }
    const nearAuto = this.autoRickshaws.getNearestAuto(this.kidController.getPosition(), 3.85);
    if (!nearAuto || !nearAuto.hasDriver) return false;
    if (this.autoRickshaws.enterAsPassenger(nearAuto.id)) {
      this.kidController.setSuspended(true);
      this.debugCameraLocked = false;
      this.events.emit('toast:show', {
        speaker: 'Auto Driver',
        message: 'Hop in beta! Enjoy the tour around Lal Dukaan colony.',
      });
      const st = this.autoRickshaws.getActiveAutoState();
      if (st) {
        this.cameraController.updateVehicleFollow(0.016, st.x, st.y, st.z, st.rotY, 'passenger', true);
      }
      return true;
    }
    return false;
  }

  private hijackAuto(autoId: string, hadDriver: boolean): boolean {
    if (this.autoRickshaws.hijackAndDrive(autoId)) {
      this.kidController.setSuspended(true);
      this.debugCameraLocked = false;
      this.events.emit('toast:show', {
        speaker: hadDriver ? 'Angry Auto Driver' : 'Auto Rickshaw',
        message: hadDriver
          ? 'Arrey!! Mera auto! Hey, watch the paint!'
          : 'Back in the driver seat — press W/S to drive & Space to honk!',
      });
      const st = this.autoRickshaws.getActiveAutoState();
      if (st) {
        this.cameraController.updateVehicleFollow(0.016, st.x, st.y, st.z, st.rotY, 'hijacked', true);
      }
      return true;
    }
    return false;
  }

  private exitActiveAuto(): boolean {
    const exited = this.autoRickshaws.exitActiveAuto();
    if (!exited) return false;
    this.debugDriveOverride = null;
    this.kidController.setSuspended(false);
    this.kidController.teleport(exited.x, exited.z, exited.rotY);
    this.autoRickshaws.resolveActorCollision(this.kidController.getPosition(), 0.28);
    this.cameraController.snapBehindKid(
      this.kidController.getPosition(),
      this.kidController.getRotationY(),
    );
    this.events.emit('toast:show', {
      speaker: 'Parked',
      message: 'Hopped out safely! Press E near an auto anytime to drive again.',
    });
    return true;
  }

  private exposeDebugHandle(): void {
    window.__RURAL_WORLD__ = {
      setCameraMode: (mode, instant = true) => {
        this.debugCameraLocked = false;
        if (mode === 'chase' && instant) {
          this.cameraController.snapBehindKid(
            this.kidController.getPosition(),
            this.kidController.getRotationY(),
          );
        } else {
          this.cameraController.setMode(mode, instant);
        }
      },
      setCamera: (pos, target, fov) => {
        this.debugCameraLocked = true;
        this.camera.position.set(pos[0], pos[1], pos[2]);
        if (fov !== undefined) {
          this.camera.fov = fov;
          this.camera.updateProjectionMatrix();
        }
        this.camera.lookAt(target[0], target[1], target[2]);
        this.renderer.render(this.scene, this.camera);
      },
      teleportKid: (x, z, rotY = 0) => {
        const pos = this.kidController.getPosition();
        pos.set(x, 0, z);
        this.kidController.teleport(x, z, rotY);
      },
      triggerInteract: () => this.handlePrimaryInteract(),
      triggerSnack: () => this.interactions.useHeldItem(),
      hijackNearestAuto: () => {
        const near = this.autoRickshaws.getNearestAuto(this.kidController.getPosition(), 4.5);
        return near ? this.hijackAuto(near.id, near.hasDriver) : false;
      },
      rideNearestAuto: () => this.handleRideAuto(),
      exitAuto: () => this.exitActiveAuto(),
      setDriveInput: (throttle, steer, turbo = false) => {
        this.debugDriveOverride = { throttle, steer, turbo };
      },
      getActiveAutoState: () => this.autoRickshaws.getActiveAutoState(),
      getNearestAuto: (maxDist = 5.0) => this.autoRickshaws.getNearestAuto(this.kidController.getPosition(), maxDist),
      checkLampCollision: (x, z) => {
        const p = new THREE.Vector3(x, 0, z);
        const r = 0.28;
        for (const box of this.collidersRef) {
          const cx = Math.max(box.minX, Math.min(p.x, box.maxX));
          const cz = Math.max(box.minZ, Math.min(p.z, box.maxZ));
          const dx = p.x - cx;
          const dz = p.z - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 < r * r) {
            if (d2 > 1e-6) {
              const d = Math.sqrt(d2);
              p.x += (dx / d) * (r - d);
              p.z += (dz / d) * (r - d);
            } else {
              p.x = box.minX - r;
            }
          }
        }
        return [Number(p.x.toFixed(2)), Number(p.z.toFixed(2))];
      },
      getState: () => {
        const p = this.kidController.getPosition();
        const inv = this.interactions.getInventoryState();
        const active = this.interactions.getActiveInteractable();
        const autoSt = this.autoRickshaws.getActiveAutoState();
        return {
          mode: this.cameraController.getMode(),
          kidPos: [Number(p.x.toFixed(2)), Number(p.y.toFixed(2)), Number(p.z.toFixed(2))],
          inventory: { ...inv.items },
          held: inv.held,
          activePrompt: active ? `${active.label}: ${active.actionVerb}` : null,
          drawCalls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
          autoMode: autoSt ? autoSt.mode : 'none',
        };
      },
    };
  }

  private readonly loop = (timestamp: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.elapsed += dt;

    const preAutoState = this.autoRickshaws.getActiveAutoState();
    if (preAutoState?.mode === 'hijacked') {
      if (this.debugDriveOverride) {
        this.autoRickshaws.setDriveInput(this.debugDriveOverride);
      } else {
        let throttle = 0;
        let steer = 0;
        if (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')) throttle += 1;
        if (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')) throttle -= 1;
        // +1 steer = left (+rotY / CCW from +Y), -1 steer = right (-rotY)
        if (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')) steer += 1;
        if (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')) steer -= 1;
        const turbo = this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight');
        this.autoRickshaws.setDriveInput({ throttle, steer, turbo });
      }
    }

    this.kidController.update(this.elapsed, dt, this.camera);
    const kidPos = this.kidController.getPosition();
    this.npcCrowd.setLookTarget(kidPos);
    this.yellowShop.setLookTarget(kidPos);
    this.sideMarket.setLookTarget(kidPos);
    this.autoRickshaws.setKidPosition(kidPos);

    for (const entity of this.animated) {
      entity.update(this.elapsed, dt);
    }

    const activeAuto = this.autoRickshaws.getActiveAutoState();
    if (activeAuto) {
      // Keep kid position synced with auto for nearby NPC glances & camera
      kidPos.set(activeAuto.x, activeAuto.y, activeAuto.z);
      if (this.lastAutoPromptKey !== 'hidden') {
        this.lastAutoPromptKey = 'hidden';
        this.hud.setAutoPrompt(false, false);
      }
      if (this.lastVehicleHudMode !== activeAuto.mode) {
        this.lastVehicleHudMode = activeAuto.mode;
        this.hud.setVehicleHudMode(activeAuto.mode);
      }
      if (!this.debugCameraLocked) {
        this.cameraController.updateVehicleFollow(
          dt,
          activeAuto.x,
          activeAuto.y,
          activeAuto.z,
          activeAuto.rotY,
          activeAuto.mode,
        );
      }
    } else {
      // Ensure moving tuk-tuks physically push the on-foot kid outside their solid capsule!
      this.autoRickshaws.resolveActorCollision(kidPos, 0.28);
      if (this.lastVehicleHudMode !== 'none') {
        this.lastVehicleHudMode = 'none';
        this.hud.setVehicleHudMode('none');
      }
      const nearAuto = this.autoRickshaws.getNearestAuto(kidPos, 3.85);
      if (nearAuto) {
        const key = `${nearAuto.id}|${nearAuto.hasDriver ? 1 : 0}`;
        if (this.lastAutoPromptKey !== key) {
          this.lastAutoPromptKey = key;
          this.hud.setAutoPrompt(
            true,
            nearAuto.hasDriver,
            nearAuto.hasDriver ? 'Hijack & Drive Auto' : 'Drive Parked Auto',
          );
        }
      } else {
        if (this.lastAutoPromptKey !== 'none') {
          this.lastAutoPromptKey = 'none';
          this.hud.setAutoPrompt(false, false);
        }
        this.interactions.update();
      }
      if (!this.debugCameraLocked) {
        this.cameraController.update(
          dt,
          kidPos,
          this.kidController.getRotationY(),
          this.kidController.getSpeed(),
        );
      }
    }
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.length = 0;

    this.hud.dispose();
    this.audio.dispose();
    this.interactions.dispose();
    this.cameraController.dispose();
    this.kidController.dispose();

    for (const item of this.disposables) {
      item.dispose();
    }
    this.disposables.length = 0;
    this.materials.dispose();
    this.events.clear();
    this.renderer.dispose();
    delete window.__RURAL_WORLD__;
  }
}
