import * as THREE from 'three';
import { PALETTE } from '../config/palette';

/** Deterministic PRNG so painted brushstrokes are identical every load. */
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

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Paint angular gouache brush dabs onto a canvas for that crisp hand-painted texture. */
function paintGouacheDabs(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  colors: readonly string[],
  count: number,
  seed: number,
  minSize: number,
  maxSize: number,
  alpha: number,
  horizontalBias = 1.6,
): void {
  const rand = mulberry32(seed);
  ctx.save();
  ctx.globalAlpha = alpha;
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
    const dw = minSize + rand() * (maxSize - minSize);
    const dh = dw / (horizontalBias + rand() * 1.4);
    const x = rand() * w - dw * 0.25;
    const y = rand() * h - dh * 0.25;
    const skew = (rand() - 0.5) * 0.14;
    ctx.save();
    ctx.translate(x + dw * 0.5, y + dh * 0.5);
    ctx.transform(1, skew * 0.3, skew, 1, 0, 0);
    ctx.fillRect(-dw * 0.5, -dh * 0.5, dw, dh);
    ctx.restore();
  }
  ctx.restore();
}

export class ProceduralTextures {
  private readonly cache = new Map<string, THREE.Texture>();

  private getOrCreate(key: string, factory: () => THREE.Texture): THREE.Texture {
    let tex = this.cache.get(key);
    if (!tex) {
      tex = factory();
      this.cache.set(key, tex);
    }
    return tex;
  }

  /** Crisp 3-stop toon/gouache step ramp for optional MeshToonMaterial surfaces. */
  getToonGradient(): THREE.DataTexture {
    return this.getOrCreate('toon-grad', () => {
      const data = new Uint8Array([
        62, 62, 62, 255,
        152, 152, 152, 255,
        248, 248, 248, 255,
      ]);
      const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
      tex.minFilter = THREE.NearestFilter;
      tex.magFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      return tex;
    }) as THREE.DataTexture;
  }

  /**
   * Iconic Lal Dukaan front facade texture: electric vermilion gouache plaster
   * with exposed sandstone brick patches along top-left, niche, and right edge column!
   */
  getRedShopFacade(): THREE.Texture {
    return this.getOrCreate('red-shop-facade', () => {
      const w = 1024;
      const h = 512;
      const [canvas, ctx] = makeCanvas(w, h);
      const rand = mulberry32(101);

      ctx.fillStyle = PALETTE.redSunlit;
      ctx.fillRect(0, 0, w, h);

      // Broad vertical/horizontal gouache color variation
      paintGouacheDabs(ctx, w, h, ['#f8342e', '#e32020', '#d41b1e', '#ef2d27'], 280, 102, 48, 160, 0.35, 2.2);
      paintGouacheDabs(ctx, w, h, ['#ff4938', '#bd161b'], 180, 103, 18, 65, 0.18, 1.8);

      // Helper to paint an exposed brick/plaster-chip patch matching the painting
      const drawBrickPatch = (px: number, py: number, pw: number, ph: number, cols: number, rows: number) => {
        ctx.fillStyle = '#8b4634';
        ctx.fillRect(px - 2, py - 2, pw + 4, ph + 4);
        const bw = pw / cols;
        const bh = ph / rows;
        for (let r = 0; r < rows; r++) {
          const offset = (r % 2) * (bw * 0.45);
          for (let c = -1; c <= cols; c++) {
            const bx = px + c * bw + offset;
            const by = py + r * bh;
            const clippedX = Math.max(px, bx + 1);
            const clippedRight = Math.min(px + pw, bx + bw - 1);
            if (clippedRight <= clippedX) continue;
            if (rand() < 0.14) continue;
            ctx.fillStyle = rand() > 0.35 ? PALETTE.redBrickPatch : '#c98860';
            if (rand() < 0.2) ctx.fillStyle = '#e7b387';
            ctx.fillRect(clippedX, by + 1, clippedRight - clippedX, bh - 2.5);
          }
        }
      };

      // Top-left exposed corner plaster/bricks (just like the reference image)
      drawBrickPatch(18, 22, 118, 76, 5, 4);
      // Small horizontal exposed strip left-mid parapet
      drawBrickPatch(195, 58, 74, 22, 4, 1);
      // Center-top vertical rectangular recess/patch above awning
      drawBrickPatch(488, 44, 34, 62, 2, 4);
      // Scattered upper-right small plaster chips
      drawBrickPatch(678, 30, 86, 22, 4, 1);
      drawBrickPatch(798, 22, 54, 18, 3, 1);
      // Right-column dramatic exposed stepped bricks (below awning right side!)
      drawBrickPatch(838, 175, 110, 62, 4, 3);
      drawBrickPatch(868, 236, 98, 116, 4, 6);
      drawBrickPatch(815, 354, 134, 48, 5, 2);
      drawBrickPatch(736, 398, 92, 46, 4, 2);
      drawBrickPatch(688, 442, 68, 44, 3, 2);
      // Chipped plaster rectangles flanking the doorway right side
      ctx.fillStyle = '#e4ae82';
      ctx.fillRect(722, 310, 38, 24);
      ctx.fillRect(775, 286, 26, 40);
      ctx.fillRect(664, 368, 32, 20);
      ctx.fillRect(584, 336, 24, 14);
      // Subtle weathered mortar streaks at bottom plinth edge
      paintGouacheDabs(ctx, w, 46, ['#c48862', '#a82d26', '#8d5338'], 42, 105, 14, 52, 0.35, 3.0);

      // Faded painted street posters/notices to the right of the doorway
      const drawPoster = (x: number, y: number, pw: number, ph: number, bg: string, accent: string) => {
        ctx.fillStyle = bg;
        ctx.fillRect(x, y, pw, ph);
        ctx.strokeStyle = 'rgba(40,48,54,0.45)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, pw - 2, ph - 2);
        ctx.fillStyle = accent;
        ctx.fillRect(x + 6, y + 8, pw - 12, Math.max(6, ph * 0.16));
        ctx.fillStyle = 'rgba(45,42,40,0.28)';
        for (let i = 0; i < 3; i++) {
          ctx.fillRect(x + 6, y + ph * 0.36 + i * (ph * 0.16), (pw - 14) * (0.65 + (i % 2) * 0.25), 4);
        }
      };
      drawPoster(580, 260, 58, 72, '#999792', '#646e78');
      drawPoster(588, 355, 52, 62, '#aba49a', '#556572');
      drawPoster(122, 304, 48, 56, '#7f94a0', '#485d6b');
      drawPoster(176, 330, 38, 46, '#a89f92', '#6b5f52');

      // Subtle dry-brush horizontal plaster lines on top parapet
      ctx.fillStyle = 'rgba(130,14,16,0.18)';
      ctx.fillRect(0, 128, w, 12);

      // Thin crisp dark top parapet shadow rim
      ctx.fillStyle = 'rgba(255,95,70,0.25)';
      ctx.fillRect(0, 0, w, 8);

      const tex = finalizeTexture(canvas, 1, 1, true);
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      return tex;
    });
  }

  /** Painterly red plaster for sides/back of Lal Dukaan. */
  getRedPlaster(repeatX = 2, repeatY = 1): THREE.Texture {
    return this.getOrCreate(`red-plaster-${repeatX}-${repeatY}`, () => {
      const [canvas, ctx] = makeCanvas(512, 512);
      ctx.fillStyle = PALETTE.redSunlit;
      ctx.fillRect(0, 0, 512, 512);
      paintGouacheDabs(ctx, 512, 512, ['#f4322b', '#db1f20', '#c7191c', '#e68f68'], 240, 201, 28, 110, 0.28, 1.9);
      paintGouacheDabs(ctx, 512, 512, [PALETTE.redBrickPatch, '#b67554'], 18, 202, 22, 54, 0.45, 2.1);
      return finalizeTexture(canvas, repeatX, repeatY, true);
    });
  }

  /** General gouache stucco wall texture parameterized by base & dab colors. */
  getStucco(key: string, base: string, dabs: readonly string[], repeatX = 1, repeatY = 1): THREE.Texture {
    return this.getOrCreate(`stucco-${key}-${repeatX}-${repeatY}`, () => {
      const [canvas, ctx] = makeCanvas(512, 512);
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, 512, 512);
      paintGouacheDabs(ctx, 512, 512, dabs, 260, key.length * 73 + 31, 24, 120, 0.28, 1.8);
      paintGouacheDabs(ctx, 512, 512, dabs, 140, key.length * 91 + 7, 10, 38, 0.2, 2.5);
      return finalizeTexture(canvas, repeatX, repeatY, true);
    });
  }

  /** Warm ochre street surface blending cleanly into deep Prussian-blue foreground shadow. */
  getStreetSurface(): THREE.Texture {
    return this.getOrCreate('street-surface', () => {
      const w = 1024;
      const h = 1024;
      const [canvas, ctx] = makeCanvas(w, h);

      // Base warm ochre pavement
      ctx.fillStyle = PALETTE.pavementOchre;
      ctx.fillRect(0, 0, w, h);

      // Sunlit sandy dust stripes along the storefront zone
      paintGouacheDabs(ctx, w, h, ['#dfb68a', '#cfa074', '#b6855c', '#a37551'], 420, 301, 40, 180, 0.38, 3.6);

      // Subtle painted dark blue-slate foreground shadow band (representing opposite-side building shadow edge)
      const grad = ctx.createLinearGradient(0, h * 0.62, 0, h * 0.72);
      grad.addColorStop(0, 'rgba(28,43,54,0)');
      grad.addColorStop(0.35, 'rgba(28,43,54,0.88)');
      grad.addColorStop(1, 'rgba(24,38,49,0.98)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, h * 0.62, w, h * 0.38);

      // Iconic crisp horizontal slate shadow streaks across the ochre road strip
      const rand = mulberry32(309);
      ctx.fillStyle = 'rgba(34,54,70,0.32)';
      for (let i = 0; i < 10; i++) {
        const sy = h * 0.52 + rand() * h * 0.12;
        const sw = 120 + rand() * 340;
        const sx = rand() * w;
        const sh = 4 + rand() * 9;
        ctx.fillRect(sx, sy, sw, sh);
      }

      // Soft dusty light edge highlight along the shadow line
      ctx.fillStyle = 'rgba(235,196,152,0.35)';
      ctx.fillRect(0, h * 0.635, w, 6);

      // Gouache dabs over deep shadow band so it feels painted, not flat digital black
      paintGouacheDabs(ctx, w, h * 0.36, ['#223848', '#172530', '#2d4557'], 160, 305, 50, 180, 0.3, 4.0);

      const tex = finalizeTexture(canvas, 1, 1, true);
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      return tex;
    });
  }

  /** Cream/beige sagging cloth awning with vertical fabric folds and warm weathered edges. */
  getCreamAwning(): THREE.Texture {
    return this.getOrCreate('cream-awning', () => {
      const w = 512;
      const h = 256;
      const [canvas, ctx] = makeCanvas(w, h);
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, '#c79a76');
      grad.addColorStop(0.28, '#ddb490');
      grad.addColorStop(0.55, '#a87d60');
      grad.addColorStop(0.85, '#7c5c47');
      grad.addColorStop(1, '#5d4233');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Painted vertical pleat stripes
      const rand = mulberry32(401);
      for (let i = 0; i < 24; i++) {
        const x = (i / 24) * w;
        const pw = w / 24;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(248,220,186,0.2)' : 'rgba(58,36,24,0.25)';
        ctx.fillRect(x, 0, pw * (0.55 + rand() * 0.35), h);
      }

      paintGouacheDabs(ctx, w, h, ['#e4be99', '#8e664b', '#694938'], 150, 402, 16, 48, 0.22, 0.5);

      // Darker weathered bottom hem
      const hem = ctx.createLinearGradient(0, h - 38, 0, h);
      hem.addColorStop(0, 'rgba(62,40,28,0)');
      hem.addColorStop(1, 'rgba(52,32,22,0.52)');
      ctx.fillStyle = hem;
      ctx.fillRect(0, h - 38, w, 38);

      return finalizeTexture(canvas, 1, 1, true);
    });
  }

  /** Painted rough-hewn timber wood grain for the food cart, mango stall & rafters. */
  getWood(key = 'warm', base: string = PALETTE.cartWoodLit, dark: string = PALETTE.cartWoodDark): THREE.Texture {
    return this.getOrCreate(`wood-${key}`, () => {
      const [canvas, ctx] = makeCanvas(256, 256);
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, 256, 256);
      const rand = mulberry32(501 + key.length * 13);
      for (let i = 0; i < 42; i++) {
        ctx.fillStyle = i % 3 === 0 ? dark : 'rgba(255,214,170,0.16)';
        const y = rand() * 256;
        ctx.fillRect(0, y, 256, 2 + rand() * 7);
      }
      paintGouacheDabs(ctx, 256, 256, [base, dark], 90, 507, 20, 90, 0.24, 3.8);
      return finalizeTexture(canvas, 1, 1, true);
    });
  }

  /** Corrugated rusted tin roof ridges. */
  getCorrugatedRoof(): THREE.Texture {
    return this.getOrCreate('corrugated-roof', () => {
      const w = 512;
      const h = 256;
      const [canvas, ctx] = makeCanvas(w, h);
      ctx.fillStyle = PALETTE.corrugatedTop;
      ctx.fillRect(0, 0, w, h);
      const ridges = 18;
      for (let i = 0; i < ridges; i++) {
        const x = (i / ridges) * w;
        const rw = w / ridges;
        const g = ctx.createLinearGradient(x, 0, x + rw, 0);
        g.addColorStop(0, '#4d321d');
        g.addColorStop(0.35, '#a8764c');
        g.addColorStop(0.65, '#cfa074');
        g.addColorStop(1, '#3d2817');
        ctx.fillStyle = g;
        ctx.fillRect(x, 0, rw + 1, h);
      }
      paintGouacheDabs(ctx, w, h, ['#7a4c2d', '#d8b087', '#513724'], 95, 601, 12, 42, 0.18, 0.4);
      return finalizeTexture(canvas, 1, 1, true);
    });
  }

  /** Woven burlap texture for gunny sacks (bori). */
  getBurlap(): THREE.Texture {
    return this.getOrCreate('burlap', () => {
      const [canvas, ctx] = makeCanvas(256, 256);
      ctx.fillStyle = PALETTE.sackLit;
      ctx.fillRect(0, 0, 256, 256);
      for (let y = 0; y < 256; y += 8) {
        ctx.fillStyle = y % 16 === 0 ? 'rgba(92,58,34,0.2)' : 'rgba(252,216,178,0.16)';
        ctx.fillRect(0, y, 256, 3);
      }
      for (let x = 0; x < 256; x += 8) {
        ctx.fillStyle = x % 16 === 0 ? 'rgba(92,58,34,0.16)' : 'rgba(252,216,178,0.12)';
        ctx.fillRect(x, 0, 3, 256);
      }
      paintGouacheDabs(ctx, 256, 256, [PALETTE.sackDark, '#e3ac7a'], 80, 701, 18, 52, 0.22, 1.5);
      return finalizeTexture(canvas, 1, 1, true);
    });
  }

  /** Hand-painted banana leaf blade texture with crisp central midrib and side veins. */
  getBananaLeaf(): THREE.Texture {
    return this.getOrCreate('banana-leaf', () => {
      const w = 256;
      const h = 512;
      const [canvas, ctx] = makeCanvas(w, h);
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, '#364a1b');
      grad.addColorStop(0.46, '#627830');
      grad.addColorStop(0.5, '#8ca046');
      grad.addColorStop(0.54, '#6d8236');
      grad.addColorStop(1, '#2b3d16');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Diagonal vein streaks
      ctx.strokeStyle = 'rgba(30,44,14,0.38)';
      ctx.lineWidth = 2.5;
      for (let y = 16; y < h; y += 22) {
        ctx.beginPath();
        ctx.moveTo(w * 0.5, y);
        ctx.lineTo(0, y - 14);
        ctx.moveTo(w * 0.5, y);
        ctx.lineTo(w, y - 14);
        ctx.stroke();
      }
      // Midrib
      ctx.fillStyle = '#99ad4f';
      ctx.fillRect(w * 0.5 - 4, 0, 8, h);
      paintGouacheDabs(ctx, w, h, ['#7a913e', '#293b14', '#506426'], 90, 801, 18, 54, 0.22, 1.2);
      const tex = finalizeTexture(canvas, 1, 1, true);
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      return tex;
    });
  }

  /** Lavender saree weave with dark plum border. */
  getSareeFabric(): THREE.Texture {
    return this.getOrCreate('saree-fabric', () => {
      const [canvas, ctx] = makeCanvas(256, 256);
      ctx.fillStyle = PALETTE.sareeLavender;
      ctx.fillRect(0, 0, 256, 256);
      paintGouacheDabs(ctx, 256, 256, ['#ab8fac', '#7d627e', '#b89bb5'], 95, 901, 12, 38, 0.26, 1.5);
      // Dark ornamental border stripes
      ctx.fillStyle = PALETTE.sareeBorder;
      ctx.fillRect(0, 212, 256, 44);
      ctx.fillStyle = '#d9b583';
      ctx.fillRect(0, 206, 256, 5);
      for (let x = 8; x < 256; x += 24) {
        ctx.fillRect(x, 224, 10, 10);
      }
      return finalizeTexture(canvas, 1, 1, true);
    });
  }

  /** Rich gouache brush-stroke bump map to subtly roughen flat walls without noise. */
  getPlasterBump(): THREE.Texture {
    return this.getOrCreate('plaster-bump', () => {
      const [canvas, ctx] = makeCanvas(256, 256);
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, 256, 256);
      paintGouacheDabs(ctx, 256, 256, ['#a0a0a0', '#606060', '#909090', '#707070'], 220, 1101, 10, 48, 0.35, 2.0);
      return finalizeTexture(canvas, 2, 2, false);
    });
  }

  /** Soft painterly puff texture for cooking steam & ambient dust motes. */
  getSoftPuff(): THREE.Texture {
    return this.getOrCreate('soft-puff', () => {
      const [canvas, ctx] = makeCanvas(128, 128);
      const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
      grad.addColorStop(0, 'rgba(255,244,224,0.92)');
      grad.addColorStop(0.55, 'rgba(244,226,198,0.48)');
      grad.addColorStop(1, 'rgba(244,226,198,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    });
  }

  /** Marigold-yellow sister shop ("Peeli Dukaan") facade with terracotta brick patches & posters. */
  getYellowShopFacade(): THREE.Texture {
    return this.getOrCreate('yellow-shop-facade', () => {
      const w = 1024;
      const h = 512;
      const [canvas, ctx] = makeCanvas(w, h);
      const rand = mulberry32(2021);

      ctx.fillStyle = PALETTE.yellowShopSunlit;
      ctx.fillRect(0, 0, w, h);
      paintGouacheDabs(ctx, w, h, ['#f4b92e', '#de991c', '#cc8416', '#f2c44e'], 280, 2022, 48, 160, 0.34, 2.2);
      paintGouacheDabs(ctx, w, h, ['#ffd35e', '#b86f12'], 160, 2023, 18, 62, 0.18, 1.8);

      const drawBrickPatch = (px: number, py: number, pw: number, ph: number, cols: number, rows: number) => {
        ctx.fillStyle = '#8b462e';
        ctx.fillRect(px - 2, py - 2, pw + 4, ph + 4);
        const bw = pw / cols;
        const bh = ph / rows;
        for (let r = 0; r < rows; r++) {
          const offset = (r % 2) * (bw * 0.44);
          for (let c = -1; c <= cols; c++) {
            const bx = px + c * bw + offset;
            const by = py + r * bh;
            const clippedX = Math.max(px, bx + 1);
            const clippedRight = Math.min(px + pw, bx + bw - 1);
            if (clippedRight <= clippedX || rand() < 0.18) continue;
            ctx.fillStyle = rand() > 0.38 ? '#c77a54' : '#ab5b3c';
            if (rand() < 0.22) ctx.fillStyle = '#d9986d';
            ctx.fillRect(clippedX, by + 1, clippedRight - clippedX, bh - 2.5);
          }
        }
      };

      // Different patch layout from Lal Dukaan so it reads as an authentic sibling building!
      drawBrickPatch(76, 178, 108, 118, 4, 5);
      drawBrickPatch(54, 310, 128, 76, 5, 3);
      drawBrickPatch(112, 392, 86, 48, 3, 2);
      drawBrickPatch(308, 42, 72, 24, 3, 1);
      drawBrickPatch(782, 24, 148, 66, 6, 3);
      drawBrickPatch(854, 210, 92, 58, 4, 3);
      drawBrickPatch(622, 326, 68, 22, 3, 1);

      // Subtle painted poster notices flanking the doorway
      const drawPoster = (x: number, y: number, pw: number, ph: number, bg: string, accent: string) => {
        ctx.fillStyle = bg;
        ctx.fillRect(x, y, pw, ph);
        ctx.strokeStyle = 'rgba(38,44,48,0.42)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, pw - 2, ph - 2);
        ctx.fillStyle = accent;
        ctx.fillRect(x + 6, y + 8, pw - 12, Math.max(6, ph * 0.16));
      };
      drawPoster(215, 275, 54, 68, '#d9d0bd', '#2d6a7a');
      drawPoster(742, 290, 56, 70, '#c8d1d4', '#a83424');

      // Subtle horizontal cornice shadow line
      ctx.fillStyle = 'rgba(130,68,12,0.22)';
      ctx.fillRect(0, 128, w, 12);

      const tex = finalizeTexture(canvas, 1, 1, true);
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      return tex;
    });
  }

  /** Contrasting weathered teal-indigo cloth awning for Peeli Dukaan. */
  getTealAwning(): THREE.Texture {
    return this.getOrCreate('teal-awning', () => {
      const w = 512;
      const h = 256;
      const [canvas, ctx] = makeCanvas(w, h);
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, '#2a6474');
      grad.addColorStop(0.35, '#3b7d8e');
      grad.addColorStop(0.7, '#224f5e');
      grad.addColorStop(1, '#1a3d49');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      for (let i = 0; i < 20; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(195,232,238,0.16)' : 'rgba(12,32,38,0.28)';
        ctx.fillRect((i / 20) * w, 0, (w / 20) * 0.65, h);
      }
      paintGouacheDabs(ctx, w, h, ['#4c8f9f', '#1c404c', '#30697a'], 130, 2101, 16, 48, 0.2, 0.5);
      return finalizeTexture(canvas, 1, 1, true);
    });
  }

  /** Striped market canvas tarp texture for left/right fruit stalls. */
  getStripedTarp(key: string, stripeA: string, stripeB: string): THREE.Texture {
    return this.getOrCreate(`striped-tarp-${key}`, () => {
      const [canvas, ctx] = makeCanvas(256, 256);
      const stripes = 8;
      const sw = 256 / stripes;
      for (let i = 0; i < stripes; i++) {
        ctx.fillStyle = i % 2 === 0 ? stripeA : stripeB;
        ctx.fillRect(i * sw, 0, sw + 1, 256);
      }
      paintGouacheDabs(ctx, 256, 256, [stripeA, stripeB, 'rgba(30,22,18,0.18)'], 120, 2201 + key.length, 14, 42, 0.2, 0.6);
      return finalizeTexture(canvas, 1, 1, true);
    });
  }

  dispose(): void {
    for (const tex of this.cache.values()) {
      tex.dispose();
    }
    this.cache.clear();
  }
}
