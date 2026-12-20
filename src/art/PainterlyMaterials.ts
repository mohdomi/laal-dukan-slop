import * as THREE from 'three';
import { ProceduralTextures } from './ProceduralTextures';

export interface GouacheOptions {
  color?: string | number;
  map?: THREE.Texture;
  bumpMap?: THREE.Texture;
  bumpScale?: number;
  /** Chromatic shadow tint shifted cool/oxblood instead of muddy grey! */
  shadowTint?: string | number;
  /** Strength of shadow tint injection (0..1). */
  shadowStrength?: number;
  roughness?: number;
  metalness?: number;
  flatShading?: boolean;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
  emissive?: string | number;
  emissiveIntensity?: number;
  alphaTest?: number;
}

/**
 * Factory for matte, angular, chromatically hue-shifted gouache materials.
 * Uses MeshStandardMaterial so native Three.js shadow maps, fog, and tone-mapping work flawlessly.
 */
export class PainterlyMaterials {
  public readonly textures: ProceduralTextures;
  private readonly cache = new Map<string, THREE.Material>();

  constructor(textures = new ProceduralTextures()) {
    this.textures = textures;
  }

  /** Creates a painterly gouache material with rich non-grey shadows and matte brush feel. */
  createGouache(key: string, opts: GouacheOptions): THREE.MeshStandardMaterial {
    const existing = this.cache.get(key);
    if (existing instanceof THREE.MeshStandardMaterial) return existing;

    const mat = new THREE.MeshStandardMaterial({
      color: opts.color ?? '#ffffff',
      map: opts.map ?? null,
      bumpMap: opts.bumpMap ?? null,
      bumpScale: opts.bumpScale ?? 0.015,
      roughness: opts.roughness ?? 0.94,
      metalness: opts.metalness ?? 0.02,
      flatShading: opts.flatShading ?? true,
      side: opts.side ?? THREE.FrontSide,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? 0,
      alphaTest: opts.alphaTest ?? 0,
    });

    // Inject subtle chromatic shadow shift for warm-lit vs rich cool/crimson shadows
    if (opts.shadowTint !== undefined && (opts.shadowStrength ?? 0.55) > 0) {
      const tintColor = new THREE.Color(opts.shadowTint);
      const strength = opts.shadowStrength ?? 0.55;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uShadowTint = { value: tintColor };
        shader.uniforms.uShadowStrength = { value: strength };
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform vec3 uShadowTint;
            uniform float uShadowStrength;`,
          )
          .replace(
            '#include <tonemapping_fragment>',
            `float lumGouache = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
            float shdMask = 1.0 - smoothstep(0.025, 0.22, lumGouache);
            // Rich chromatic gouache shadow shift in linear space (oxblood, slate-blue, deep pine)
            vec3 tintedShd = gl_FragColor.rgb * 0.45 + uShadowTint * 0.55;
            gl_FragColor.rgb = mix(gl_FragColor.rgb, tintedShd, shdMask * uShadowStrength);
            #include <tonemapping_fragment>`,
          );
      };
      mat.customProgramCacheKey = () => `gouache-${tintColor.getHexString()}-${strength.toFixed(2)}`;
    }

    this.cache.set(key, mat);
    return mat;
  }

  /** Creates a flat unlit graphic color material for silhouettes, deep interior recesses, and sky cards. */
  createFlat(key: string, color: string | number, side: THREE.Side = THREE.FrontSide): THREE.MeshBasicMaterial {
    const existing = this.cache.get(key);
    if (existing instanceof THREE.MeshBasicMaterial) return existing;
    const mat = new THREE.MeshBasicMaterial({ color, side });
    this.cache.set(key, mat);
    return mat;
  }

  dispose(): void {
    for (const mat of this.cache.values()) {
      mat.dispose();
    }
    this.cache.clear();
    this.textures.dispose();
  }
}

/** Enable shadow casting & receiving consistently across meshes inside a group. */
export function applyShadows(object: THREE.Object3D, cast = true, receive = true): void {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
