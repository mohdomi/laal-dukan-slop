import type * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import type {
  Interactable,
  InteractionContext,
  InventoryItemId,
  SoundEffectId,
  WorldEventMap,
} from '../core/types';

export interface InteractionDeps {
  getKidPosition(): THREE.Vector3;
  triggerKidAction(action: 'pickup' | 'wave' | 'eat'): void;
  setHeldItem(item: InventoryItemId | null): void;
  playSound(sound: SoundEffectId): void;
}

export interface InventoryState {
  items: Record<InventoryItemId, number>;
  held: InventoryItemId | null;
}

const EAT_TOAST_COPY: Record<InventoryItemId, string> = {
  mango: 'Sweet, juicy golden Alphonso mango!',
  bhelpuri: 'Crunch! Tangy puffed-rice bhelpuri perfection!',
  sweet: 'Melt-in-mouth cardamom mithai from Lal Dukaan!',
  apple: 'Crisp, sweet ruby Kashmiri apple!',
  banana: 'Soft, honey-sweet golden banana!',
  chai: 'Warm, ginger-cardamom masala chai — aaah!',
};

/**
 * Tracks proximity to bazaar interactables, emits contextual prompts only when changed,
 * manages the kid's pocket inventory & held item mesh, and handles E-interact / F-snack.
 */
export class InteractionSystem {
  private readonly events: EventBus<WorldEventMap>;
  private readonly deps: InteractionDeps;

  private interactables: Interactable[] = [];
  private activeInteractable: Interactable | null = null;

  private readonly items: Record<InventoryItemId, number> = {
    mango: 0,
    bhelpuri: 0,
    sweet: 0,
    apple: 0,
    banana: 0,
    chai: 0,
  };
  private held: InventoryItemId | null = null;
  private clearHeldTimer: number | null = null;

  constructor(
    events: EventBus<WorldEventMap>,
    deps: InteractionDeps,
    interactables: readonly Interactable[] = [],
  ) {
    this.events = events;
    this.deps = deps;
    this.interactables = [...interactables];
  }

  registerInteractables(list: readonly Interactable[]): void {
    this.interactables = [...list];
  }

  addInteractable(item: Interactable): void {
    this.interactables.push(item);
  }

  getActiveInteractable(): Interactable | null {
    return this.activeInteractable;
  }

  getInventoryState(): InventoryState {
    return {
      items: { ...this.items },
      held: this.held,
    };
  }

  equipItem(item: InventoryItemId | null): void {
    if (item !== null && this.items[item] <= 0) {
      return;
    }
    this.cancelClearHeldTimer();
    this.held = item;
    this.deps.setHeldItem(item);
    this.events.emit('inventory:change', this.getInventoryState());
  }

  interact(): boolean {
    const target = this.activeInteractable;
    if (!target) return false;

    const ctx: InteractionContext = {
      kidPosition: this.deps.getKidPosition().clone(),
      giveItem: (item: InventoryItemId) => {
        this.cancelClearHeldTimer();
        this.items[item] += 1;
        this.held = item;
        this.deps.setHeldItem(item);
        this.events.emit('inventory:change', this.getInventoryState());
      },
      showToast: (speaker: string, message: string) => {
        this.events.emit('toast:show', { speaker, message });
      },
      playSound: (sound: SoundEffectId) => {
        this.deps.playSound(sound);
      },
      triggerKidAction: (action: 'pickup' | 'wave' | 'eat') => {
        this.deps.triggerKidAction(action);
        this.events.emit('kid:action', { action, item: this.held });
      },
      notifyNpcReact: (npcId: string) => {
        this.events.emit('npc:react', { npcId });
      },
    };

    target.onInteract(ctx);
    return true;
  }

  useHeldItem(): boolean {
    if (!this.held || this.items[this.held] <= 0) {
      this.events.emit('toast:show', {
        speaker: 'Pocket',
        message: 'Visit the mango stall, chaat cart, or Lal Dukaan for a snack!',
      });
      return false;
    }

    const eaten = this.held;
    this.cancelClearHeldTimer();
    this.items[eaten] -= 1;

    this.deps.triggerKidAction('eat');
    this.deps.playSound('eat');
    this.events.emit('kid:action', { action: 'eat', item: eaten });
    this.events.emit('toast:show', {
      speaker: 'Yum!',
      message: EAT_TOAST_COPY[eaten],
    });

    if (this.items[eaten] <= 0) {
      // Keep the treat visible in hand briefly while taking the happy bite!
      this.held = null;
      this.events.emit('inventory:change', this.getInventoryState());
      this.clearHeldTimer = window.setTimeout(() => {
        this.clearHeldTimer = null;
        if (this.held === null) {
          this.deps.setHeldItem(null);
        }
      }, 680);
    } else {
      this.events.emit('inventory:change', this.getInventoryState());
    }
    return true;
  }

  update(): void {
    const kidPos = this.deps.getKidPosition();
    let best: Interactable | null = null;
    let bestDistSq = Infinity;

    for (const item of this.interactables) {
      const dx = kidPos.x - item.position.x;
      const dz = kidPos.z - item.position.z;
      const distSq = dx * dx + dz * dz;
      const rSq = item.radius * item.radius;
      if (distSq <= rSq && distSq < bestDistSq) {
        best = item;
        bestDistSq = distSq;
      }
    }

    if (best !== this.activeInteractable) {
      this.activeInteractable = best;
      this.events.emit('prompt:change', { interactable: best });
    }
  }

  private cancelClearHeldTimer(): void {
    if (this.clearHeldTimer !== null) {
      window.clearTimeout(this.clearHeldTimer);
      this.clearHeldTimer = null;
    }
  }

  dispose(): void {
    this.cancelClearHeldTimer();
    this.interactables = [];
    this.activeInteractable = null;
  }
}
