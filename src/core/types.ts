import type * as THREE from 'three';

export type InventoryItemId = 'mango' | 'bhelpuri' | 'sweet' | 'apple' | 'banana' | 'chai';

export interface InventoryItemMeta {
  readonly id: InventoryItemId;
  readonly label: string;
  readonly icon: string;
  readonly flavorText: string;
}

export interface ColliderAABB {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly label: string;
}

export interface AnimatedEntity {
  readonly id: string;
  update(elapsedTime: number, deltaTime: number): void;
}

export interface Interactable {
  readonly id: string;
  readonly label: string;
  readonly actionVerb: string;
  readonly position: THREE.Vector3;
  readonly radius: number;
  readonly icon: string;
  onInteract(ctx: InteractionContext): void;
}

export interface InteractionContext {
  readonly kidPosition: THREE.Vector3;
  giveItem(item: InventoryItemId): void;
  showToast(speaker: string, message: string): void;
  playSound(sound: SoundEffectId): void;
  triggerKidAction(action: 'pickup' | 'wave' | 'eat'): void;
  notifyNpcReact(npcId: string): void;
}

export type SoundEffectId =
  | 'pickup'
  | 'bhelpuri'
  | 'namaste'
  | 'bell'
  | 'sweet'
  | 'eat'
  | 'step'
  | 'chai'
  | 'horn'
  | 'hijack'
  | 'thud';

export type CameraMode = 'explore' | 'painting' | 'diorama' | 'cart' | 'back' | 'chase';

export interface SceneBuildResult {
  readonly group: THREE.Group;
  readonly animated?: readonly AnimatedEntity[];
  readonly interactables?: readonly Interactable[];
  readonly colliders?: readonly ColliderAABB[];
  readonly disposables?: readonly { dispose(): void }[];
}

export interface SceneModule {
  readonly name: string;
  build(): SceneBuildResult;
}

export interface WorldEventMap {
  'inventory:change': { items: Record<InventoryItemId, number>; held: InventoryItemId | null };
  'prompt:change': { interactable: Interactable | null };
  'toast:show': { speaker: string; message: string };
  'camera:mode': { mode: CameraMode };
  'audio:mute': { muted: boolean };
  'npc:react': { npcId: string };
  'kid:action': { action: 'pickup' | 'wave' | 'eat'; item: InventoryItemId | null };
}

export const INVENTORY_ITEMS: Record<InventoryItemId, InventoryItemMeta> = {
  mango: {
    id: 'mango',
    label: 'Mango',
    icon: 'mango',
    flavorText: 'Sweet golden Alphonso mango!',
  },
  bhelpuri: {
    id: 'bhelpuri',
    label: 'Bhelpuri',
    icon: 'bhelpuri',
    flavorText: 'Tangy puffed-rice bhelpuri with onions & sev!',
  },
  sweet: {
    id: 'sweet',
    label: 'Mithai',
    icon: 'sweet',
    flavorText: 'Cardamom sweet packet from Lal Dukaan!',
  },
  apple: {
    id: 'apple',
    label: 'Apple',
    icon: 'apple',
    flavorText: 'Crisp ruby mountain apple!',
  },
  banana: {
    id: 'banana',
    label: 'Banana',
    icon: 'banana',
    flavorText: 'Fresh sweet golden bananas!',
  },
  chai: {
    id: 'chai',
    label: 'Chai',
    icon: 'chai',
    flavorText: 'Hot spiced masala chai in a clay kulhad!',
  },
};
