import type { EventBus } from '../core/EventBus';
import {
  INVENTORY_ITEMS,
  type CameraMode,
  type InventoryItemId,
  type WorldEventMap,
} from '../core/types';

export interface HudCallbacks {
  onCameraMode(mode: CameraMode): void;
  onToggleMute(): void;
  onInteract(): void;
  onRideAuto?(): void;
  onSelectItem(item: InventoryItemId): void;
  onUseHeld(): void;
}

const CAMERA_BUTTONS: readonly { mode: CameraMode; label: string; key: string }[] = [
  { mode: 'painting', label: 'Painting', key: '1' },
  { mode: 'explore', label: 'Follow', key: '2' },
  { mode: 'diorama', label: 'Diorama', key: '3' },
  { mode: 'cart', label: 'Cart', key: '4' },
  { mode: 'back', label: 'Yellow Shop', key: '5' },
  { mode: 'chase', label: 'Behind', key: '6' },
];

const ITEM_ORDER: readonly InventoryItemId[] = ['mango', 'bhelpuri', 'sweet', 'apple', 'banana', 'chai'];

/** Crisp inline SVG poster-art icons (avoids broken emoji fonts on headless Linux). */
function itemSvgMarkup(id: InventoryItemId): string {
  switch (id) {
    case 'mango':
      return `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M15.8 4.8c2.6 1.2 4.3 4.1 3.7 7.6-.6 3.9-3.9 7.8-8.2 8.2-3.4.3-5.9-1.7-5.6-4.7.3-3.1 2.9-4.7 4.7-7.1 1.4-1.9 2.7-5.2 5.4-4z" fill="#f2b830" stroke="#211512" stroke-width="1.6"/>
        <path d="M10.8 18.6c2.8-.2 5.4-2.8 6.1-5.8.2-1.1.2-2.2 0-3" fill="none" stroke="#de8a22" stroke-width="2" stroke-linecap="round"/>
        <path d="M14.4 5.2c1.1-1.9 3.6-2.5 5.4-1.6-.6 2.1-2.5 3.1-4.8 2.4z" fill="#788f2e" stroke="#211512" stroke-width="1.3"/>
      </svg>`;
    case 'bhelpuri':
      return `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6.2 10.6c0-2.6 2.6-4.6 5.8-4.6s5.8 2 5.8 4.6z" fill="#efe1cf" stroke="#211512" stroke-width="1.5"/>
        <circle cx="9.6" cy="8.2" r="1.3" fill="#55732a"/>
        <circle cx="14.2" cy="8.5" r="1.2" fill="#8a3a58"/>
        <path d="M8.8 10h6.4M10.6 7.1h2.8" stroke="#e0ad26" stroke-width="1.7" stroke-linecap="round"/>
        <polygon points="5.8,10.6 18.2,10.6 12,21.5" fill="#f0e2cd" stroke="#211512" stroke-width="1.6" stroke-linejoin="round"/>
        <line x1="9.2" y1="14.2" x2="14.8" y2="14.2" stroke="#8f623d" stroke-width="1.2"/>
      </svg>`;
    case 'sweet':
      return `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="4" y="7.5" width="16" height="12" rx="1.2" fill="#ee2725" stroke="#211512" stroke-width="1.6"/>
        <rect x="10.4" y="7.5" width="3.2" height="12" fill="#f2b830"/>
        <rect x="4" y="11.9" width="16" height="3.2" fill="#f2b830"/>
        <path d="M12 7.5c-1.5-2.6-4.4-2.8-5.1-1 .8 1.5 3.1 1.6 5.1 1zm0 0c1.5-2.6 4.4-2.8 5.1-1-.8 1.5-3.1 1.6-5.1 1z" fill="#f3d488" stroke="#211512" stroke-width="1.3"/>
      </svg>`;
    case 'apple':
      return `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 7.5c2.2-1.8 6.8-.8 6.8 4.4 0 4.8-3 8.2-6.8 7.5-3.8.7-6.8-2.7-6.8-7.5 0-5.2 4.6-6.2 6.8-4.4z" fill="#d9282c" stroke="#211512" stroke-width="1.6"/>
        <path d="M12 7.4V4.2" stroke="#4b2d1c" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M12.4 5.4c1.6-1.7 3.6-1.7 4.7-.5-1.2 1.4-3.1 1.6-4.7.5z" fill="#75a638" stroke="#211512" stroke-width="1.2"/>
      </svg>`;
    case 'banana':
      return `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6.5 6.8c-.8 5.8 3.2 12 11.4 11.4-2.5 2.4-8.8 2.6-12.1-1.9-2.2-3-2-7.1-.6-9.5z" fill="#f2cb2e" stroke="#211512" stroke-width="1.5" stroke-linejoin="round"/>
        <path d="M9.6 5.4c-.6 5 2.6 10.2 9.4 10.2-1.8 1.6-6.4 1.6-9.2-1.6-1.8-2.1-1.7-5.6-.2-8.6z" fill="#ffd94e" stroke="#211512" stroke-width="1.3" stroke-linejoin="round"/>
      </svg>`;
    case 'chai':
      return `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6.4 9.5h11.2l-1.9 10.5H8.3z" fill="#b66942" stroke="#211512" stroke-width="1.6" stroke-linejoin="round"/>
        <ellipse cx="12" cy="9.5" rx="5.6" ry="2.1" fill="#d6a473" stroke="#211512" stroke-width="1.4"/>
        <path d="M9.6 5.8c0-1.4 1.1-1.5 1.1-2.8M13.8 5.8c0-1.4 1.1-1.5 1.1-2.8" fill="none" stroke="#fce8cb" stroke-width="1.5" stroke-linecap="round"/>
      </svg>`;
  }
}

/**
 * Minimalist gouache poster-art HUD mounted inside #hud-root using existing classes in src/styles.css.
 */
export class HudController {
  private readonly root: HTMLElement;
  private readonly callbacks: HudCallbacks;
  private readonly unsubscribers: (() => void)[] = [];

  private readonly camBtns = new Map<CameraMode, HTMLButtonElement>();
  private readonly muteBtn: HTMLButtonElement;
  private readonly slotBtns = new Map<InventoryItemId, HTMLButtonElement>();
  private readonly countSpans = new Map<InventoryItemId, HTMLSpanElement>();
  private readonly promptEl: HTMLButtonElement;
  private readonly promptLabelEl: HTMLSpanElement;
  private readonly legendEl: HTMLDivElement;
  private readonly autoPromptWrap: HTMLDivElement;
  private readonly autoDriveBtn: HTMLButtonElement;
  private readonly autoRideBtn: HTMLButtonElement;
  private readonly toastEl: HTMLDivElement;
  private readonly toastSpeakerEl: HTMLSpanElement;
  private readonly toastMsgEl: HTMLSpanElement;
  private readonly loadingEl: HTMLDivElement;

  private toastTimer: number | null = null;
  private loadingRemoveTimer: number | null = null;
  private currentHeld: InventoryItemId | null = null;
  private currentItems: Record<InventoryItemId, number> = {
    mango: 0,
    bhelpuri: 0,
    sweet: 0,
    apple: 0,
    banana: 0,
    chai: 0,
  };

  constructor(root: HTMLElement, events: EventBus<WorldEventMap>, callbacks: HudCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.root.innerHTML = '';

    // 1. Top-left poster title badge
    const title = document.createElement('div');
    title.className = 'hud-title';
    title.innerHTML = `
      <div class="hud-title-swatch"></div>
      <div>
        <h1>Lal Dukaan</h1>
        <span>Golden Bazaar</span>
      </div>
    `;
    this.root.appendChild(title);

    // 2. Top-right camera preset & sound toolbar
    const toolbar = document.createElement('div');
    toolbar.className = 'hud-toolbar';
    for (const entry of CAMERA_BUTTONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hud-btn';
      btn.textContent = `${entry.label} (${entry.key})`;
      btn.setAttribute('aria-label', `${entry.label} camera view`);
      btn.addEventListener('click', () => this.callbacks.onCameraMode(entry.mode));
      toolbar.appendChild(btn);
      this.camBtns.set(entry.mode, btn);
    }

    this.muteBtn = document.createElement('button');
    this.muteBtn.type = 'button';
    this.muteBtn.className = 'hud-btn';
    this.muteBtn.textContent = 'Sound On (M)';
    this.muteBtn.setAttribute('aria-label', 'Toggle sound');
    this.muteBtn.addEventListener('click', () => this.callbacks.onToggleMute());
    toolbar.appendChild(this.muteBtn);
    this.root.appendChild(toolbar);

    // 3. Bottom-left inventory pocket slots with crisp inline SVG icons
    const inventory = document.createElement('div');
    inventory.className = 'hud-inventory';
    for (const id of ITEM_ORDER) {
      const meta = INVENTORY_ITEMS[id];
      const slot = document.createElement('button');
      slot.type = 'button';
      slot.className = 'inv-slot';
      slot.title = `Click to hold ${meta.label}; click again to snack!`;
      slot.innerHTML = `${itemSvgMarkup(id)}<span>${meta.label}</span>`;

      const countSpan = document.createElement('span');
      countSpan.className = 'inv-count';
      countSpan.textContent = '0';
      slot.appendChild(countSpan);

      slot.addEventListener('click', () => {
        if (this.currentItems[id] <= 0) {
          this.showToast('Pocket', `Visit the bazaar to pick up ${meta.label.toLowerCase()}!`);
          return;
        }
        if (this.currentHeld === id) {
          this.callbacks.onUseHeld();
        } else {
          this.callbacks.onSelectItem(id);
        }
      });

      inventory.appendChild(slot);
      this.slotBtns.set(id, slot);
      this.countSpans.set(id, countSpan);
    }
    this.root.appendChild(inventory);

    // 4. Bottom-right compact controls legend
    const legend = document.createElement('div');
    legend.className = 'hud-controls';
    legend.innerHTML = `
      <span><span class="keycap">WASD</span>Walk</span>
      <span><span class="keycap">Shift</span>Run</span>
      <span><span class="keycap">E</span>Interact</span>
      <span><span class="keycap">F</span>Snack</span>
      <span><span class="keycap">1–6</span>Views</span>
    `;
    this.legendEl = legend;
    this.root.appendChild(legend);

    // 5b. Dedicated tuk-tuk hijack & passenger ride dual prompt
    this.autoPromptWrap = document.createElement('div');
    this.autoPromptWrap.className = 'hud-auto-prompts';
    this.autoDriveBtn = document.createElement('button');
    this.autoDriveBtn.type = 'button';
    this.autoDriveBtn.className = 'hud-prompt hud-prompt-inline';
    this.autoDriveBtn.innerHTML = '<span class="hud-prompt-key">E</span><span>Drive Auto</span>';
    this.autoDriveBtn.addEventListener('click', () => this.callbacks.onInteract());
    this.autoRideBtn = document.createElement('button');
    this.autoRideBtn.type = 'button';
    this.autoRideBtn.className = 'hud-prompt hud-prompt-inline';
    this.autoRideBtn.innerHTML = '<span class="hud-prompt-key" style="background:#1e663a;">R</span><span>Ride Passenger</span>';
    this.autoRideBtn.addEventListener('click', () => this.callbacks.onRideAuto?.());
    this.autoPromptWrap.append(this.autoDriveBtn, this.autoRideBtn);
    this.root.appendChild(this.autoPromptWrap);

    // 5. Contextual clickable world prompt
    this.promptEl = document.createElement('button');
    this.promptEl.type = 'button';
    this.promptEl.className = 'hud-prompt';
    const keyBadge = document.createElement('span');
    keyBadge.className = 'hud-prompt-key';
    keyBadge.textContent = 'E';
    this.promptLabelEl = document.createElement('span');
    this.promptEl.append(keyBadge, this.promptLabelEl);
    this.promptEl.addEventListener('click', () => this.callbacks.onInteract());
    this.root.appendChild(this.promptEl);

    // 6. Painterly dialogue / feedback toast
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'hud-toast';
    this.toastEl.setAttribute('role', 'status');
    this.toastEl.setAttribute('aria-live', 'polite');
    this.toastSpeakerEl = document.createElement('span');
    this.toastSpeakerEl.className = 'hud-toast-speaker';
    this.toastMsgEl = document.createElement('span');
    this.toastEl.append(this.toastSpeakerEl, this.toastMsgEl);
    this.root.appendChild(this.toastEl);

    // 7. Loading overlay (faded out by hideLoading() once first frame renders)
    this.loadingEl = document.createElement('div');
    this.loadingEl.className = 'hud-loading';
    this.loadingEl.innerHTML = `
      <div style="font-size:18px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;">Lal Dukaan</div>
      <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;opacity:0.85;">Painting the morning bazaar...</div>
      <div class="hud-loading-bar"><div class="hud-loading-fill"></div></div>
    `;
    this.root.appendChild(this.loadingEl);

    // Default active camera button highlight
    this.setActiveCamera('painting');

    // Subscribe to decoupled EventBus updates
    this.unsubscribers.push(
      events.on('camera:mode', ({ mode }) => this.setActiveCamera(mode)),
      events.on('audio:mute', ({ muted }) => this.setMutedUI(muted)),
      events.on('inventory:change', ({ items, held }) => this.updateInventory(items, held)),
      events.on('prompt:change', ({ interactable }) => {
        if (interactable) {
          this.promptLabelEl.textContent = `${interactable.actionVerb} · ${interactable.label}`;
          this.promptEl.classList.add('visible');
        } else {
          this.promptEl.classList.remove('visible');
        }
      }),
      events.on('toast:show', ({ speaker, message }) => this.showToast(speaker, message)),
    );
  }

  private setActiveCamera(activeMode: CameraMode): void {
    for (const [mode, btn] of this.camBtns) {
      btn.classList.toggle('active', mode === activeMode);
    }
  }

  private setMutedUI(muted: boolean): void {
    this.muteBtn.textContent = muted ? 'Sound Off (M)' : 'Sound On (M)';
    this.muteBtn.classList.toggle('active', muted);
  }

  private updateInventory(items: Record<InventoryItemId, number>, held: InventoryItemId | null): void {
    this.currentItems = { ...items };
    this.currentHeld = held;
    for (const id of ITEM_ORDER) {
      const countEl = this.countSpans.get(id);
      const slotEl = this.slotBtns.get(id);
      if (countEl) countEl.textContent = String(items[id]);
      if (slotEl) slotEl.classList.toggle('held', held === id);
    }
  }

  private showToast(speaker: string, message: string): void {
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastSpeakerEl.textContent = speaker;
    this.toastMsgEl.textContent = message;
    this.toastEl.classList.add('visible');
    this.toastTimer = window.setTimeout(() => {
      this.toastTimer = null;
      this.toastEl.classList.remove('visible');
    }, 3400);
  }

  setAutoPrompt(visible: boolean, canRide: boolean, labelText = 'Hijack & Drive Auto'): void {
    this.autoPromptWrap.classList.toggle('visible', visible);
    const span = this.autoDriveBtn.querySelector('span:last-child');
    if (span) span.textContent = labelText;
    this.autoRideBtn.style.display = canRide ? 'flex' : 'none';
    if (visible) {
      this.promptEl.classList.remove('visible');
    }
  }

  setVehicleHudMode(mode: 'none' | 'passenger' | 'hijacked'): void {
    if (mode === 'hijacked') {
      this.legendEl.innerHTML = `
        <span><span class="keycap">W/S</span>Drive</span>
        <span><span class="keycap">A/D</span>Steer</span>
        <span><span class="keycap">Shift</span>Boost</span>
        <span><span class="keycap">Space</span>Horn</span>
        <span><span class="keycap">E</span>Exit</span>
      `;
    } else if (mode === 'passenger') {
      this.legendEl.innerHTML = `
        <span>Riding Auto Tour</span>
        <span><span class="keycap">Space</span>Horn</span>
        <span><span class="keycap">E/R</span>Hop Off</span>
      `;
    } else {
      this.legendEl.innerHTML = `
        <span><span class="keycap">WASD</span>Walk</span>
        <span><span class="keycap">Shift</span>Run</span>
        <span><span class="keycap">E</span>Interact</span>
        <span><span class="keycap">F</span>Snack</span>
        <span><span class="keycap">1–6</span>Views</span>
      `;
    }
  }

  hideLoading(): void {
    this.loadingEl.classList.add('hidden');
    if (this.loadingRemoveTimer === null) {
      this.loadingRemoveTimer = window.setTimeout(() => {
        this.loadingRemoveTimer = null;
        this.loadingEl.remove();
      }, 520);
    }
  }

  dispose(): void {
    for (const unsub of this.unsubscribers) unsub();
    this.unsubscribers.length = 0;

    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.loadingRemoveTimer !== null) {
      window.clearTimeout(this.loadingRemoveTimer);
      this.loadingRemoveTimer = null;
    }
    this.root.innerHTML = '';
  }
}
