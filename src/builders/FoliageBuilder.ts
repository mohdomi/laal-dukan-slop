import * as THREE from 'three';
import { PALETTE } from '../config/palette';
import { WORLD_LAYOUT } from '../config/worldLayout';
import type { AnimatedEntity, SceneBuildResult, SceneModule } from '../core/types';
import { applyShadows, type PainterlyMaterials } from '../art/PainterlyMaterials';

/** Deterministic PRNG so foliage placement and painterly angles match every load. */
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

interface BananaStemSpec {
  readonly x: number;
  readonly z: number;
  readonly height: number;
  readonly baseRadius: number;
  readonly topRadius: number;
  readonly leanX: number;
  readonly leanZ: number;
  readonly dark: boolean;
  readonly seed: number;
}

interface BananaLeafSpec {
  readonly stemIndex: number;
  readonly attachFrac: number;
  /** Direction around Y (0 = +Z toward street, +PI/2 = +X right, -PI/2 = -X left). */
  readonly yaw: number;
  /** Starting pitch upward from horizontal (radians). */
  readonly pitch: number;
  /** Roll around the blade spine so broad faces catch the camera/sun. */
  readonly roll: number;
  readonly petioleLength: number;
  readonly bladeLength: number;
  readonly maxWidth: number;
  /** Total downward arch bend across the blade (radians). */
  readonly droop: number;
  /** V-fold dihedral rise/drop from midrib to outer wing edge (meters at max width). */
  readonly vFold: number;
  /** Slight organic twist across the length (radians). */
  readonly twist: number;
  readonly tone: 'lit' | 'mid' | 'dark';
  /** Segment indices (0..segments-1) where crisp rectangular wind splits open on the left wing. */
  readonly leftSplits?: readonly number[];
  /** Segment indices where crisp rectangular wind splits open on the right wing. */
  readonly rightSplits?: readonly number[];
  readonly segments?: number;
  readonly narrowShoot?: boolean;
}

interface SwayTarget {
  readonly object: THREE.Object3D;
  readonly baseRotX: number;
  readonly baseRotY: number;
  readonly baseRotZ: number;
  readonly ampX: number;
  readonly ampY: number;
  readonly ampZ: number;
  readonly speed: number;
  readonly phase: number;
}

interface RooftopPotSpec {
  readonly x: number;
  readonly z: number;
  readonly potRadius: number;
  readonly potHeight: number;
  readonly shrubHeight: number;
  readonly shrubSpread: number;
  readonly leanX: number;
  readonly leanZ: number;
  readonly darkPot: boolean;
  readonly seed: number;
}

interface FoliageMaterials {
  readonly bananaLit: THREE.MeshStandardMaterial;
  readonly bananaMid: THREE.MeshStandardMaterial;
  readonly bananaDark: THREE.MeshStandardMaterial;
  readonly bananaMidribLit: THREE.MeshStandardMaterial;
  readonly bananaMidribDark: THREE.MeshStandardMaterial;
  readonly bananaStem: THREE.MeshStandardMaterial;
  readonly bananaStemDark: THREE.MeshStandardMaterial;
  readonly palmTrunk: THREE.MeshStandardMaterial;
  readonly palmTrunkRing: THREE.MeshStandardMaterial;
  readonly palmLit: THREE.MeshStandardMaterial;
  readonly palmDark: THREE.MeshStandardMaterial;
  readonly coconut: THREE.MeshStandardMaterial;
  readonly shrubLit: THREE.MeshStandardMaterial;
  readonly shrubMid: THREE.MeshStandardMaterial;
  readonly shrubDark: THREE.MeshStandardMaterial;
  readonly branchWood: THREE.MeshStandardMaterial;
  readonly terracotta: THREE.MeshStandardMaterial;
  readonly terracottaDark: THREE.MeshStandardMaterial;
  readonly soil: THREE.MeshStandardMaterial;
}

/**
 * Builds the bazaar's hero gouache foliage:
 * - Iconic lush banana grove right of Lal Dukaan with curved V-folded, wind-split blades
 * - Tall slender palm tree perched behind the hilltop buildings against the cerulean sky
 * - Rooftop potted plants & angular leafy shrubs peeking over the red parapet
 * - Low grounded foliage banks behind the banana grove & beside the right pink building
 * - Overhanging upper-left leafy branch emerging from the terracotta building corner
 */
export class FoliageBuilder implements SceneModule {
  public readonly name = 'FoliageBuilder';
  private readonly pm: PainterlyMaterials;

  constructor(materials: PainterlyMaterials) {
    this.pm = materials;
  }

  public build(): SceneBuildResult {
    const group = new THREE.Group();
    group.name = 'foliage-root';

    const disposables: { dispose(): void }[] = [];
    const swayTargets: SwayTarget[] = [];
    const mats = this.createMaterials();

    // 1. Iconic banana grove right of the red building (WORLD_LAYOUT.bananaGrove)
    const bananaGroup = this.buildBananaGrove(mats, disposables, swayTargets);
    group.add(bananaGroup);

    // 2. Tall slender palm tree perched on the hilltop behind the buildings
    const palmGroup = this.buildPalmTree(mats, disposables, swayTargets);
    group.add(palmGroup);

    // 3. Rooftop terracotta pots & billowing angular leafy shrubs on Lal Dukaan (y = 4.65)
    const rooftopGroup = this.buildRooftopGarden(mats, disposables, swayTargets);
    group.add(rooftopGroup);

    // 4. Grounded low foliage clusters behind the banana grove & beside the right pink building
    const lowClustersGroup = this.buildGroundClusters(mats, disposables, swayTargets);
    group.add(lowClustersGroup);

    // 5. Overhanging upper-left leafy branch framing beside the terracotta building
    const leftBranchGroup = this.buildLeftOverhangingBranch(mats, disposables, swayTargets);
    group.add(leftBranchGroup);

    applyShadows(group, true, true);

    const animated: AnimatedEntity = {
      id: 'foliage-breeze',
      update: (elapsedTime: number, _deltaTime: number) => {
        for (let i = 0; i < swayTargets.length; i++) {
          const s = swayTargets[i];
          const primary = Math.sin(elapsedTime * s.speed + s.phase);
          const harmonic = Math.sin(elapsedTime * s.speed * 1.85 + s.phase * 1.67 + 1.1);
          const wave = primary * 0.78 + harmonic * 0.22;
          s.object.rotation.x = s.baseRotX + wave * s.ampX;
          s.object.rotation.y = s.baseRotY + harmonic * s.ampY;
          s.object.rotation.z = s.baseRotZ + (primary * 0.65 - harmonic * 0.35) * s.ampZ;
        }
      },
    };

    return {
      group,
      animated: [animated],
      disposables,
    };
  }

  private createMaterials(): FoliageMaterials {
    const tex = this.pm.textures;
    const bananaTex = tex.getBananaLeaf();
    const plasterBump = tex.getPlasterBump();

    return {
      // Multiply tints stay bright for lit leaves because bananaTex already holds green base hues.
      bananaLit: this.pm.createGouache('foliage-banana-lit', {
        color: '#f8ffd8',
        map: bananaTex,
        shadowTint: PALETTE.bananaDark,
        shadowStrength: 0.4,
        roughness: 0.88,
        metalness: 0.01,
        flatShading: true,
        side: THREE.DoubleSide,
      }),
      bananaMid: this.pm.createGouache('foliage-banana-mid', {
        color: '#d2e69e',
        map: bananaTex,
        shadowTint: '#253812',
        shadowStrength: 0.46,
        roughness: 0.9,
        metalness: 0.01,
        flatShading: true,
        side: THREE.DoubleSide,
      }),
      bananaDark: this.pm.createGouache('foliage-banana-dark', {
        color: '#88a464',
        map: bananaTex,
        shadowTint: '#1b2b0d',
        shadowStrength: 0.52,
        roughness: 0.92,
        metalness: 0.01,
        flatShading: true,
        side: THREE.DoubleSide,
      }),
      bananaMidribLit: this.pm.createGouache('foliage-banana-midrib-lit', {
        color: '#91a54a',
        shadowTint: '#2a3b14',
        shadowStrength: 0.55,
        roughness: 0.88,
        flatShading: true,
      }),
      bananaMidribDark: this.pm.createGouache('foliage-banana-midrib-dark', {
        color: '#485b22',
        shadowTint: '#1a270c',
        shadowStrength: 0.62,
        roughness: 0.92,
        flatShading: true,
      }),
      bananaStem: this.pm.createGouache('foliage-banana-stem', {
        color: PALETTE.bananaStem,
        bumpMap: plasterBump,
        bumpScale: 0.018,
        shadowTint: '#242e0f',
        shadowStrength: 0.6,
        roughness: 0.95,
        flatShading: true,
      }),
      bananaStemDark: this.pm.createGouache('foliage-banana-stem-dark', {
        color: '#3b451c',
        bumpMap: plasterBump,
        bumpScale: 0.02,
        shadowTint: '#1b220b',
        shadowStrength: 0.62,
        roughness: 0.96,
        flatShading: true,
      }),
      palmTrunk: this.pm.createGouache('foliage-palm-trunk', {
        color: '#745b42',
        bumpMap: plasterBump,
        bumpScale: 0.024,
        shadowTint: '#2e272d',
        shadowStrength: 0.56,
        roughness: 0.95,
        flatShading: true,
      }),
      palmTrunkRing: this.pm.createGouache('foliage-palm-trunk-ring', {
        color: '#513e2f',
        shadowTint: '#221d23',
        shadowStrength: 0.58,
        roughness: 0.97,
        flatShading: true,
      }),
      palmLit: this.pm.createGouache('foliage-palm-lit', {
        color: PALETTE.palmLit,
        shadowTint: PALETTE.palmDark,
        shadowStrength: 0.56,
        roughness: 0.9,
        flatShading: true,
        side: THREE.DoubleSide,
      }),
      palmDark: this.pm.createGouache('foliage-palm-dark', {
        color: '#384b1d',
        shadowTint: '#19240b',
        shadowStrength: 0.62,
        roughness: 0.93,
        flatShading: true,
        side: THREE.DoubleSide,
      }),
      coconut: this.pm.createGouache('foliage-coconut', {
        color: '#5d4924',
        shadowTint: '#251e10',
        shadowStrength: 0.58,
        roughness: 0.93,
        flatShading: true,
      }),
      shrubLit: this.pm.createGouache('foliage-shrub-lit', {
        color: PALETTE.shrubLit,
        shadowTint: PALETTE.shrubDark,
        shadowStrength: 0.54,
        roughness: 0.91,
        flatShading: true,
        side: THREE.DoubleSide,
      }),
      shrubMid: this.pm.createGouache('foliage-shrub-mid', {
        color: '#506529',
        shadowTint: '#213013',
        shadowStrength: 0.58,
        roughness: 0.93,
        flatShading: true,
        side: THREE.DoubleSide,
      }),
      shrubDark: this.pm.createGouache('foliage-shrub-dark', {
        color: PALETTE.shrubDark,
        shadowTint: '#151e0b',
        shadowStrength: 0.62,
        roughness: 0.95,
        flatShading: true,
        side: THREE.DoubleSide,
      }),
      branchWood: this.pm.createGouache('foliage-branch-wood', {
        color: '#4c3423',
        shadowTint: '#221818',
        shadowStrength: 0.58,
        roughness: 0.96,
        flatShading: true,
      }),
      terracotta: this.pm.createGouache('foliage-terracotta', {
        color: '#bf6c49',
        bumpMap: plasterBump,
        bumpScale: 0.014,
        shadowTint: '#5b281c',
        shadowStrength: 0.56,
        roughness: 0.92,
        flatShading: true,
      }),
      terracottaDark: this.pm.createGouache('foliage-terracotta-dark', {
        color: '#8e4d34',
        bumpMap: plasterBump,
        bumpScale: 0.014,
        shadowTint: '#3e1b14',
        shadowStrength: 0.58,
        roughness: 0.94,
        flatShading: true,
      }),
      soil: this.pm.createGouache('foliage-soil', {
        color: '#3a291e',
        shadowTint: '#1a1311',
        shadowStrength: 0.5,
        roughness: 0.99,
        flatShading: true,
      }),
    };
  }

  /* =========================================================================
   * 1. ICONIC BANANA GROVE
   * ========================================================================= */

  private buildBananaGrove(
    mats: FoliageMaterials,
    disposables: { dispose(): void }[],
    swayTargets: SwayTarget[],
  ): THREE.Group {
    const grove = new THREE.Group();
    grove.name = 'banana-grove';

    // Anchor coordinates stay relative to WORLD_LAYOUT.bananaGrove (6.1, 0, -0.95)
    // while keeping every stem solidly at y = 0 and behind the blue stall / rickshaw.
    const gx = WORLD_LAYOUT.bananaGrove.centerX;
    const gz = WORLD_LAYOUT.bananaGrove.centerZ;
    grove.position.set(gx, 0, gz);

    // Local stem positions converted into world space (6.1, 0, -0.95):
    // Stem 0: (6.36, -0.98) hero tall right-center
    // Stem 1: (5.84, -1.16) mid-left behind blue tarp & red corner
    // Stem 2: (6.98, -1.28) tall rear-right filling toward pink building
    // Stem 3: (6.58, -0.58) shorter front sucker shoot
    const stems: readonly BananaStemSpec[] = [
      { x: 0.26, z: -0.03, height: 3.34, baseRadius: 0.22, topRadius: 0.13, leanX: 0.08, leanZ: 0.04, dark: false, seed: 11 },
      { x: -0.26, z: -0.21, height: 2.86, baseRadius: 0.19, topRadius: 0.11, leanX: -0.1, leanZ: 0.03, dark: true, seed: 23 },
      { x: 0.88, z: -0.33, height: 3.08, baseRadius: 0.2, topRadius: 0.12, leanX: 0.12, leanZ: -0.03, dark: false, seed: 37 },
      { x: 0.48, z: 0.37, height: 1.88, baseRadius: 0.15, topRadius: 0.09, leanX: 0.06, leanZ: 0.08, dark: true, seed: 53 },
    ];

    const stemAnchors: { posAt: (frac: number) => THREE.Vector3 }[] = [];
    for (let i = 0; i < stems.length; i++) {
      const s = stems[i];
      const { meshGroup, posAt } = this.createPseudostem(s, mats, disposables);
      grove.add(meshGroup);
      stemAnchors.push({ posAt });
    }

    // 22 bold, graphic, angular banana leaves matching the painting's dramatic slashes
    // rising cleanly up to y ~ 5.9, staying within x: 4.68..8.42, z: -2.20..0.75.
    const leaves: readonly BananaLeafSpec[] = [
      // --- Stem 0: Hero tall center-right ---
      // Iconic tall right-angled sunlit leaf with crisp wind splits against the sky & pink wall!
      {
        stemIndex: 0, attachFrac: 0.96,
        yaw: 0.62, pitch: 1.22, roll: -0.58,
        petioleLength: 0.42, bladeLength: 2.48, maxWidth: 0.94,
        droop: 0.26, vFold: 0.13, twist: 0.08,
        tone: 'lit', leftSplits: [2, 5, 7], rightSplits: [4], segments: 10,
      },
      // Towering upright-left sunlit blade framing the sky pocket beside the red shop
      {
        stemIndex: 0, attachFrac: 0.92,
        yaw: -0.58, pitch: 1.18, roll: 0.56,
        petioleLength: 0.44, bladeLength: 2.32, maxWidth: 0.88,
        droop: 0.32, vFold: 0.12, twist: -0.07,
        tone: 'lit', leftSplits: [3, 6], rightSplits: [5], segments: 10,
      },
      // Narrow young upright unfurling center leaf
      {
        stemIndex: 0, attachFrac: 0.99,
        yaw: 0.1, pitch: 1.34, roll: -0.22,
        petioleLength: 0.3, bladeLength: 1.72, maxWidth: 0.44,
        droop: 0.18, vFold: 0.14, twist: 0.05,
        tone: 'lit', narrowShoot: true, segments: 8,
      },
      // Wide sweeping front-right mid leaf
      {
        stemIndex: 0, attachFrac: 0.78,
        yaw: 1.08, pitch: 0.84, roll: -0.45,
        petioleLength: 0.4, bladeLength: 1.76, maxWidth: 0.78,
        droop: 0.56, vFold: 0.11, twist: 0.1,
        tone: 'mid', rightSplits: [3, 6], segments: 9,
      },
      // Bold front-left dark-mid overlapping leaf creating crisp painted foreground contrast
      {
        stemIndex: 0, attachFrac: 0.74,
        yaw: -0.94, pitch: 0.72, roll: 0.44,
        petioleLength: 0.38, bladeLength: 1.48, maxWidth: 0.72,
        droop: 0.58, vFold: 0.1, twist: -0.06,
        tone: 'dark', leftSplits: [4], segments: 8,
      },
      // Broad rear depth canopy blade
      {
        stemIndex: 0, attachFrac: 0.86,
        yaw: 2.66, pitch: 1.04, roll: 0.25,
        petioleLength: 0.36, bladeLength: 1.48, maxWidth: 0.78,
        droop: 0.52, vFold: 0.11, twist: 0.04,
        tone: 'dark', leftSplits: [4, 7], segments: 9,
      },

      // --- Stem 1: Left-side behind red roof edge & blue tarp ---
      // Iconic bold leaf thrusting upward-left just right of the corrugated roof corner!
      {
        stemIndex: 1, attachFrac: 0.97,
        yaw: -0.58, pitch: 1.24, roll: 0.68,
        petioleLength: 0.3, bladeLength: 2.28, maxWidth: 0.82,
        droop: 0.22, vFold: 0.12, twist: -0.06,
        tone: 'lit', leftSplits: [3, 7], rightSplits: [5], segments: 10,
      },
      // Mid-upper fanning olive blade bridging toward Stem 0
      {
        stemIndex: 1, attachFrac: 0.88,
        yaw: -0.18, pitch: 0.96, roll: 0.28,
        petioleLength: 0.36, bladeLength: 1.72, maxWidth: 0.76,
        droop: 0.48, vFold: 0.1, twist: 0.06,
        tone: 'mid', rightSplits: [4], segments: 9,
      },
      // Lower-left rich pine shadow leaf framing behind the blue tarp
      {
        stemIndex: 1, attachFrac: 0.68,
        yaw: -0.78, pitch: 0.66, roll: 0.38,
        petioleLength: 0.26, bladeLength: 1.06, maxWidth: 0.64,
        droop: 0.48, vFold: 0.09, twist: -0.05,
        tone: 'dark', segments: 8,
      },
      // Broad deep-pine leaf crossing right behind Stem 0 to build layered depth
      {
        stemIndex: 1, attachFrac: 0.78,
        yaw: 1.02, pitch: 0.84, roll: -0.32,
        petioleLength: 0.4, bladeLength: 1.82, maxWidth: 0.84,
        droop: 0.52, vFold: 0.11, twist: 0.04,
        tone: 'dark', leftSplits: [5], segments: 9,
      },
      // Rear-left canopy leaf for diorama view
      {
        stemIndex: 1, attachFrac: 0.9,
        yaw: -2.28, pitch: 1.08, roll: -0.28,
        petioleLength: 0.32, bladeLength: 1.32, maxWidth: 0.7,
        droop: 0.48, vFold: 0.1, twist: 0.06,
        tone: 'mid', rightSplits: [3, 6], segments: 8,
      },
      // Steep narrow upright shoot behind the left blade
      {
        stemIndex: 1, attachFrac: 0.95,
        yaw: -0.32, pitch: 1.3, roll: 0.36,
        petioleLength: 0.26, bladeLength: 1.48, maxWidth: 0.42,
        droop: 0.18, vFold: 0.12, twist: -0.04,
        tone: 'lit', narrowShoot: true, segments: 8,
      },

      // --- Stem 2: Rear-right tall fullness ---
      // Sweeping right-top wind-slashed blade against the pink building!
      {
        stemIndex: 2, attachFrac: 0.96,
        yaw: 1.12, pitch: 1.14, roll: -0.62,
        petioleLength: 0.34, bladeLength: 1.94, maxWidth: 0.84,
        droop: 0.34, vFold: 0.12, twist: 0.09,
        tone: 'lit', leftSplits: [2, 5, 8], rightSplits: [4], segments: 10,
      },
      // Bold wide horizontal-right fan blade
      {
        stemIndex: 2, attachFrac: 0.8,
        yaw: 1.36, pitch: 0.64, roll: -0.44,
        petioleLength: 0.3, bladeLength: 1.1, maxWidth: 0.74,
        droop: 0.56, vFold: 0.11, twist: 0.05,
        tone: 'mid', leftSplits: [3, 6], segments: 9,
      },
      // Deep shadow broad crossing blade toward center
      {
        stemIndex: 2, attachFrac: 0.76,
        yaw: -1.14, pitch: 0.88, roll: 0.3,
        petioleLength: 0.42, bladeLength: 1.82, maxWidth: 0.84,
        droop: 0.54, vFold: 0.12, twist: -0.08,
        tone: 'dark', rightSplits: [4], segments: 9,
      },
      // Rear-right sky-side leaf
      {
        stemIndex: 2, attachFrac: 0.9,
        yaw: 2.26, pitch: 1.08, roll: 0.25,
        petioleLength: 0.3, bladeLength: 1.24, maxWidth: 0.68,
        droop: 0.48, vFold: 0.1, twist: 0.04,
        tone: 'dark', leftSplits: [4], segments: 8,
      },
      // Rear-center tall backlit leaf
      {
        stemIndex: 2, attachFrac: 0.94,
        yaw: -2.72, pitch: 1.22, roll: -0.22,
        petioleLength: 0.32, bladeLength: 1.48, maxWidth: 0.74,
        droop: 0.42, vFold: 0.11, twist: -0.05,
        tone: 'mid', rightSplits: [3, 6], segments: 9,
      },
      // Lower-right drooping dark blade framing the pink building wall
      {
        stemIndex: 2, attachFrac: 0.62,
        yaw: 1.4, pitch: 0.52, roll: -0.35,
        petioleLength: 0.26, bladeLength: 1.06, maxWidth: 0.64,
        droop: 0.62, vFold: 0.1, twist: 0.08,
        tone: 'dark', rightSplits: [5], segments: 8,
      },

      // --- Stem 3: Front lower sucker shoot ---
      // Vibrant sunlit lower-left diagonal slash above the blue tarp / seated men
      {
        stemIndex: 3, attachFrac: 0.94,
        yaw: -0.86, pitch: 0.9, roll: 0.44,
        petioleLength: 0.3, bladeLength: 1.38, maxWidth: 0.64,
        droop: 0.44, vFold: 0.1, twist: -0.06,
        tone: 'lit', leftSplits: [4], segments: 8,
      },
      // Broad lower-right sunlit arching blade peeking above the rickshaw
      {
        stemIndex: 3, attachFrac: 0.88,
        yaw: 0.96, pitch: 0.8, roll: -0.44,
        petioleLength: 0.3, bladeLength: 1.48, maxWidth: 0.66,
        droop: 0.52, vFold: 0.1, twist: 0.07,
        tone: 'mid', rightSplits: [3, 6], segments: 8,
      },
      // Steep crisp central young leaf in front of Stem 0
      {
        stemIndex: 3, attachFrac: 0.98,
        yaw: 0.08, pitch: 1.2, roll: -0.18,
        petioleLength: 0.26, bladeLength: 1.44, maxWidth: 0.48,
        droop: 0.22, vFold: 0.12, twist: 0.04,
        tone: 'lit', narrowShoot: true, segments: 8,
      },
      // Interior dark heart filler leaf
      {
        stemIndex: 3, attachFrac: 0.74,
        yaw: 2.95, pitch: 0.78, roll: 0.12,
        petioleLength: 0.26, bladeLength: 1.26, maxWidth: 0.68,
        droop: 0.54, vFold: 0.09, twist: 0,
        tone: 'dark', segments: 7,
      },
    ];

    const rand = mulberry32(404);
    for (let i = 0; i < leaves.length; i++) {
      const spec = leaves[i];
      const anchor = stemAnchors[spec.stemIndex].posAt(spec.attachFrac);
      const pivot = new THREE.Group();
      pivot.name = `banana-leaf-${i}`;
      pivot.position.copy(anchor);
      pivot.rotation.order = 'YXZ';
      pivot.rotation.y = spec.yaw;
      pivot.rotation.x = -spec.pitch; // Local +Z blade pitches upward with negative X rotation
      pivot.rotation.z = spec.roll;

      const bladeGroup = this.createBananaLeaf(spec, mats, disposables);
      pivot.add(bladeGroup);
      grove.add(pivot);

      swayTargets.push({
        object: pivot,
        baseRotX: pivot.rotation.x,
        baseRotY: pivot.rotation.y,
        baseRotZ: pivot.rotation.z,
        ampX: 0.02 + rand() * 0.022,
        ampY: 0.008 + rand() * 0.012,
        ampZ: 0.014 + rand() * 0.018,
        speed: 0.52 + rand() * 0.34,
        phase: rand() * Math.PI * 2 + spec.stemIndex * 0.9,
      });
    }

    return grove;
  }

  private createPseudostem(
    spec: BananaStemSpec,
    mats: FoliageMaterials,
    disposables: { dispose(): void }[],
  ): { meshGroup: THREE.Group; posAt: (frac: number) => THREE.Vector3 } {
    const group = new THREE.Group();
    const rand = mulberry32(spec.seed);
    const segCount = 5;
    const radialSegs = 6;

    const posAt = (frac: number): THREE.Vector3 => {
      const ease = frac * frac * 0.35 + frac * 0.65;
      return new THREE.Vector3(
        spec.x + spec.leanX * ease,
        frac * spec.height,
        spec.z + spec.leanZ * ease,
      );
    };

    // Slightly flared root collar sunk 0.04m into ground for rock-solid contact
    const baseCollarGeo = new THREE.CylinderGeometry(
      spec.baseRadius * 0.96,
      spec.baseRadius * 1.24,
      0.24,
      radialSegs,
      1,
      true,
    );
    disposables.push(baseCollarGeo);
    const baseCollar = new THREE.Mesh(baseCollarGeo, mats.bananaStemDark);
    baseCollar.position.set(spec.x, 0.08, spec.z);
    group.add(baseCollar);

    for (let i = 0; i < segCount; i++) {
      const t0 = i / segCount;
      const t1 = (i + 1) / segCount;
      const p0 = posAt(t0);
      const p1 = posAt(t1);
      const dir = new THREE.Vector3().subVectors(p1, p0);
      const segLen = dir.length() * 1.1; // Overlap slightly for authentic layered leaf-sheath rings
      const r0 = THREE.MathUtils.lerp(spec.baseRadius, spec.topRadius, t0) * (1.06 + (i % 2) * 0.04);
      const r1 = THREE.MathUtils.lerp(spec.baseRadius, spec.topRadius, t1);

      const geo = new THREE.CylinderGeometry(r1, r0, segLen, radialSegs, 1, i < segCount - 1);
      disposables.push(geo);
      const mat = (i % 2 === 0) !== spec.dark ? mats.bananaStem : mats.bananaStemDark;
      const mesh = new THREE.Mesh(geo, mat);
      const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
      mesh.position.copy(mid);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      mesh.rotateY(rand() * 0.45);
      group.add(mesh);
    }

    return { meshGroup: group, posAt };
  }

  private createBananaLeaf(
    spec: BananaLeafSpec,
    mats: FoliageMaterials,
    disposables: { dispose(): void }[],
  ): THREE.Group {
    const group = new THREE.Group();
    const segs = spec.segments ?? 9;
    const leftSplitSet = new Set(spec.leftSplits ?? []);
    const rightSplitSet = new Set(spec.rightSplits ?? []);

    const leafMat =
      spec.tone === 'lit'
        ? mats.bananaLit
        : spec.tone === 'mid'
          ? mats.bananaMid
          : mats.bananaDark;
    const midribMat = spec.tone === 'dark' ? mats.bananaMidribDark : mats.bananaMidribLit;

    // Helper: spine curve along local +Z, drooping gently down toward -Y
    const sampleSpine = (t: number, outPos: THREE.Vector3, outTan: THREE.Vector3) => {
      const steps = 16;
      const dt = t / steps;
      outPos.set(0, 0, spec.petioleLength);
      let angle = 0;
      for (let k = 0; k < steps; k++) {
        const u = (k + 0.5) / steps * t;
        angle = spec.droop * Math.pow(u, 1.35);
        outPos.z += Math.cos(angle) * spec.bladeLength * dt;
        outPos.y -= Math.sin(angle) * spec.bladeLength * dt;
      }
      outTan.set(0, -Math.sin(angle), Math.cos(angle)).normalize();
    };

    // Blade width profile: bold chunky Musa strap with blunt squared tip
    const widthAt = (t: number): number => {
      if (spec.narrowShoot) {
        return spec.maxWidth * Math.sin(Math.pow(t, 0.72) * Math.PI) * 0.85 + 0.03;
      }
      if (t < 0.14) {
        return spec.maxWidth * THREE.MathUtils.lerp(0.22, 0.88, t / 0.14);
      }
      if (t < 0.84) {
        const mid = (t - 0.14) / 0.7;
        return spec.maxWidth * (0.88 + 0.12 * Math.sin(mid * Math.PI));
      }
      // Blunt slightly angled banana tip
      const tip = (t - 0.84) / 0.16;
      return spec.maxWidth * THREE.MathUtils.lerp(0.88, 0.44, tip * tip);
    };

    // Curved petiole stalk from (0,0,0) to start of blade
    const petioleGeo = new THREE.CylinderGeometry(0.026, 0.044, spec.petioleLength + 0.08, 5);
    disposables.push(petioleGeo);
    const petiole = new THREE.Mesh(petioleGeo, midribMat);
    petiole.rotation.x = Math.PI / 2;
    petiole.position.z = spec.petioleLength * 0.5;
    group.add(petiole);

    // Build custom segmented V-folded blade BufferGeometry with crisp rectangular wind splits!
    const positions: number[] = [];
    const uvs: number[] = [];

    const spinePos0 = new THREE.Vector3();
    const spineTan0 = new THREE.Vector3();
    const spinePos1 = new THREE.Vector3();
    const spineTan1 = new THREE.Vector3();
    const up0 = new THREE.Vector3();
    const side0 = new THREE.Vector3();
    const up1 = new THREE.Vector3();
    const side1 = new THREE.Vector3();
    const worldUp = new THREE.Vector3(0, 1, 0);

    const pushTri = (
      a: THREE.Vector3, ua: number, va: number,
      b: THREE.Vector3, ub: number, vb: number,
      c: THREE.Vector3, uc: number, vc: number,
    ) => {
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      uvs.push(ua, va, ub, vb, uc, vc);
    };

    const makeWingPoint = (
      origin: THREE.Vector3,
      side: THREE.Vector3,
      up: THREE.Vector3,
      xDist: number,
      yOffset: number,
    ): THREE.Vector3 => {
      return origin.clone().addScaledVector(side, xDist).addScaledVector(up, yOffset);
    };

    // Also store points along the spine for a crisp raised 3D midrib prism
    const ribPts: THREE.Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      const sp = new THREE.Vector3();
      const st = new THREE.Vector3();
      sampleSpine(i / segs, sp, st);
      ribPts.push(sp);
    }

    for (let i = 0; i < segs; i++) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const hasLeftSplit = leftSplitSet.has(i);
      const hasRightSplit = rightSplitSet.has(i);

      sampleSpine(t0, spinePos0, spineTan0);
      sampleSpine(t1, spinePos1, spineTan1);

      const twist0 = spec.twist * (t0 - 0.5);
      const twist1 = spec.twist * (t1 - 0.5);

      side0.set(1, 0, 0).applyAxisAngle(spineTan0, twist0);
      up0.crossVectors(spineTan0, side0).normalize();
      if (up0.dot(worldUp) < 0) up0.negate();

      side1.set(1, 0, 0).applyAxisAngle(spineTan1, twist1);
      up1.crossVectors(spineTan1, side1).normalize();
      if (up1.dot(worldUp) < 0) up1.negate();

      // Add crisp split cutout gap by shortening segment t-span on the torn wing
      const gapT0 = t0;
      const gapT1 = t1;
      const w0 = widthAt(t0) * 0.5;
      const w1 = widthAt(t1) * 0.5;

      // V-fold wing drop (gentle angular crease at 55% width + outer droop)
      const leftDrop = hasLeftSplit ? -0.055 : 0;
      const rightDrop = hasRightSplit ? -0.055 : 0;
      const midribHalf = 0.018 * (1 - t0 * 0.55);

      // Left wing (skipped along the gap slot if marked split, leaving a razor-sharp rectangular cutout!)
      if (!hasLeftSplit) {
        const drop0 = -spec.vFold * (w0 / (spec.maxWidth * 0.5)) + leftDrop;
        const drop1 = -spec.vFold * (w1 / (spec.maxWidth * 0.5)) + leftDrop;
        // Slight crisp twist variation per panel adjacent to splits so separated blades catch varied sunlight
        const panelShift = leftSplitSet.has(i - 1) ? -0.032 : leftSplitSet.has(i + 1) ? 0.024 : 0;

        const c0 = makeWingPoint(spinePos0, side0, up0, -midribHalf, 0);
        const c1 = makeWingPoint(spinePos1, side1, up1, -midribHalf, 0);
        const m0 = makeWingPoint(spinePos0, side0, up0, -w0 * 0.52, drop0 * 0.35 + panelShift * 0.5);
        const m1 = makeWingPoint(spinePos1, side1, up1, -w1 * 0.52, drop1 * 0.35 + panelShift * 0.5);
        const e0 = makeWingPoint(spinePos0, side0, up0, -w0, drop0 + panelShift);
        const e1 = makeWingPoint(spinePos1, side1, up1, -w1, drop1 + panelShift);

        // Winding faces +Y upward
        pushTri(e0, 0, gapT0, e1, 0, gapT1, m1, 0.25, gapT1);
        pushTri(e0, 0, gapT0, m1, 0.25, gapT1, m0, 0.25, gapT0);
        pushTri(m0, 0.25, gapT0, m1, 0.25, gapT1, c1, 0.48, gapT1);
        pushTri(m0, 0.25, gapT0, c1, 0.48, gapT1, c0, 0.48, gapT0);
      } else {
        // Keep a thin jagged inner torn tab next to the midrib so the split slices deep, not floating!
        const c0 = makeWingPoint(spinePos0, side0, up0, -midribHalf, 0);
        const c1 = makeWingPoint(spinePos1, side1, up1, -midribHalf, 0);
        const stub0 = makeWingPoint(spinePos0, side0, up0, -w0 * 0.14, -0.012);
        const stub1 = makeWingPoint(spinePos1, side1, up1, -w1 * 0.14, -0.012);
        pushTri(stub0, 0.41, gapT0, stub1, 0.41, gapT1, c1, 0.48, gapT1);
        pushTri(stub0, 0.41, gapT0, c1, 0.48, gapT1, c0, 0.48, gapT0);
      }

      // Right wing
      if (!hasRightSplit) {
        const drop0 = -spec.vFold * (w0 / (spec.maxWidth * 0.5)) + rightDrop;
        const drop1 = -spec.vFold * (w1 / (spec.maxWidth * 0.5)) + rightDrop;
        const panelShift = rightSplitSet.has(i - 1) ? -0.03 : rightSplitSet.has(i + 1) ? 0.022 : 0;

        const c0 = makeWingPoint(spinePos0, side0, up0, midribHalf, 0);
        const c1 = makeWingPoint(spinePos1, side1, up1, midribHalf, 0);
        const m0 = makeWingPoint(spinePos0, side0, up0, w0 * 0.52, drop0 * 0.35 + panelShift * 0.5);
        const m1 = makeWingPoint(spinePos1, side1, up1, w1 * 0.52, drop1 * 0.35 + panelShift * 0.5);
        const e0 = makeWingPoint(spinePos0, side0, up0, w0, drop0 + panelShift);
        const e1 = makeWingPoint(spinePos1, side1, up1, w1, drop1 + panelShift);

        pushTri(c0, 0.52, gapT0, c1, 0.52, gapT1, m1, 0.75, gapT1);
        pushTri(c0, 0.52, gapT0, m1, 0.75, gapT1, m0, 0.75, gapT0);
        pushTri(m0, 0.75, gapT0, m1, 0.75, gapT1, e1, 1, gapT1);
        pushTri(m0, 0.75, gapT0, e1, 1, gapT1, e0, 1, gapT0);
      } else {
        const c0 = makeWingPoint(spinePos0, side0, up0, midribHalf, 0);
        const c1 = makeWingPoint(spinePos1, side1, up1, midribHalf, 0);
        const stub0 = makeWingPoint(spinePos0, side0, up0, w0 * 0.14, -0.012);
        const stub1 = makeWingPoint(spinePos1, side1, up1, w1 * 0.14, -0.012);
        pushTri(c0, 0.52, gapT0, c1, 0.52, gapT1, stub1, 0.59, gapT1);
        pushTri(c0, 0.52, gapT0, stub1, 0.59, gapT1, stub0, 0.59, gapT0);
      }
    }

    const bladeGeo = new THREE.BufferGeometry();
    bladeGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    bladeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    bladeGeo.computeVertexNormals();
    disposables.push(bladeGeo);

    const bladeMesh = new THREE.Mesh(bladeGeo, leafMat);
    group.add(bladeMesh);

    // Raised 3D tapered midrib spine running uninterrupted past all wind splits
    const ribGeo = this.createTaperedTubeGeometry(ribPts, 0.026, 0.007, 3);
    disposables.push(ribGeo);
    const ribMesh = new THREE.Mesh(ribGeo, midribMat);
    group.add(ribMesh);

    return group;
  }

  /** Builds a crisp low-poly tapered prism tube along a polyline of points. */
  private createTaperedTubeGeometry(
    points: readonly THREE.Vector3[],
    startRadius: number,
    endRadius: number,
    sides: number,
  ): THREE.BufferGeometry {
    const positions: number[] = [];
    const tangent = new THREE.Vector3();
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const worldUp = new THREE.Vector3(0, 1, 0);
    const fallbackUp = new THREE.Vector3(1, 0, 0);

    const rings: THREE.Vector3[][] = [];
    for (let i = 0; i < points.length; i++) {
      const t = i / Math.max(1, points.length - 1);
      const r = THREE.MathUtils.lerp(startRadius, endRadius, t);
      if (i === 0) tangent.subVectors(points[1], points[0]).normalize();
      else if (i === points.length - 1) tangent.subVectors(points[i], points[i - 1]).normalize();
      else tangent.subVectors(points[i + 1], points[i - 1]).normalize();

      const ref = Math.abs(tangent.dot(worldUp)) > 0.92 ? fallbackUp : worldUp;
      right.crossVectors(tangent, ref).normalize();
      up.crossVectors(right, tangent).normalize();

      const ring: THREE.Vector3[] = [];
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2;
        ring.push(
          points[i]
            .clone()
            .addScaledVector(right, Math.cos(a) * r)
            .addScaledVector(up, Math.sin(a) * r),
        );
      }
      rings.push(ring);
    }

    for (let i = 0; i < rings.length - 1; i++) {
      const r0 = rings[i];
      const r1 = rings[i + 1];
      for (let s = 0; s < sides; s++) {
        const sn = (s + 1) % sides;
        const a = r0[s];
        const b = r0[sn];
        const c = r1[sn];
        const d = r1[s];
        // Right-hand outward winding: (right x up) = -tangent, so (a, c, b) & (a, d, c) face outward.
        positions.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
        positions.push(a.x, a.y, a.z, d.x, d.y, d.z, c.x, c.y, c.z);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    return geo;
  }

  /* =========================================================================
   * 2. TALL SLENDER PALM TREE (Hilltop backdrop against cerulean sky)
   * ========================================================================= */

  private buildPalmTree(
    mats: FoliageMaterials,
    disposables: { dispose(): void }[],
    swayTargets: SwayTarget[],
  ): THREE.Group {
    const palm = new THREE.Group();
    palm.name = 'hilltop-palm-tree';
    palm.position.set(WORLD_LAYOUT.palmTree.x, WORLD_LAYOUT.palmTree.y, WORLD_LAYOUT.palmTree.z);

    // Trunk rises ~8.5m above y = 2.25 -> crown ~10.75, top arching fronds ~11.45
    const trunkHeight = 8.45;
    const segments = 16;
    const radialSegs = 7;

    const spineAt = (t: number): THREE.Vector3 => {
      const bendX = Math.sin(t * Math.PI * 0.85) * 0.38 + t * 0.14;
      const bendZ = Math.sin(t * Math.PI * 0.7) * 0.2;
      return new THREE.Vector3(bendX, t * trunkHeight - 0.15 * (1 - t), bendZ);
    };

    for (let i = 0; i < segments; i++) {
      const t0 = i / segments;
      const t1 = (i + 1) / segments;
      const p0 = spineAt(t0);
      const p1 = spineAt(t1);
      const dir = new THREE.Vector3().subVectors(p1, p0);
      const r0 = THREE.MathUtils.lerp(0.22, 0.1, t0) * 1.07;
      const r1 = THREE.MathUtils.lerp(0.22, 0.1, t1) * 0.96;

      const segGeo = new THREE.CylinderGeometry(r1, r0, dir.length() * 1.05, radialSegs, 1, i < segments - 1);
      disposables.push(segGeo);
      const mat = i % 2 === 0 ? mats.palmTrunk : mats.palmTrunkRing;
      const segMesh = new THREE.Mesh(segGeo, mat);
      segMesh.position.addVectors(p0, p1).multiplyScalar(0.5);
      segMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      palm.add(segMesh);
    }

    const crownPos = spineAt(1);
    const crownGroup = new THREE.Group();
    crownGroup.name = 'palm-crown';
    crownGroup.position.copy(crownPos);
    palm.add(crownGroup);

    // Subtle slow sway for the entire palm crown
    swayTargets.push({
      object: crownGroup,
      baseRotX: 0,
      baseRotY: 0,
      baseRotZ: 0,
      ampX: 0.015,
      ampY: 0.006,
      ampZ: 0.02,
      speed: 0.44,
      phase: 1.3,
    });

    // Small cluster of 4 angular coconuts tucked beneath the frond hub
    const nutGeo = new THREE.IcosahedronGeometry(0.115, 0);
    disposables.push(nutGeo);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const nut = new THREE.Mesh(nutGeo, mats.coconut);
      nut.position.set(Math.cos(a) * 0.13, -0.14 - (i % 2) * 0.06, Math.sin(a) * 0.13);
      crownGroup.add(nut);
    }

    // 10 drooping angular spiky palm fronds in two layered whorls (matching the crisp starburst silhouette)
    const rand = mulberry32(909);
    const frondCount = 10;
    for (let i = 0; i < frondCount; i++) {
      const upper = i < 4;
      const yaw = upper
        ? (i / 4) * Math.PI * 2 + 0.32
        : ((i - 4) / 6) * Math.PI * 2 + 0.12;
      const length = upper ? 1.72 + rand() * 0.25 : 2.18 + rand() * 0.32;
      const pitch = upper ? 0.56 + rand() * 0.16 : 0.16 + rand() * 0.18;
      const droop = upper ? 0.92 + rand() * 0.16 : 1.35 + rand() * 0.2;
      const lit = upper || i % 2 === 0;

      const frondPivot = new THREE.Group();
      frondPivot.rotation.order = 'YXZ';
      frondPivot.rotation.y = yaw;
      frondPivot.rotation.x = -pitch;

      const frondMesh = this.createPalmFrond(
        length,
        droop,
        lit ? mats.palmLit : mats.palmDark,
        mats.palmTrunkRing,
        disposables,
      );
      frondPivot.add(frondMesh);
      crownGroup.add(frondPivot);

      swayTargets.push({
        object: frondPivot,
        baseRotX: frondPivot.rotation.x,
        baseRotY: frondPivot.rotation.y,
        baseRotZ: frondPivot.rotation.z,
        ampX: 0.026 + rand() * 0.014,
        ampY: 0.008,
        ampZ: 0.014 + rand() * 0.01,
        speed: 0.62 + rand() * 0.24,
        phase: i * 0.72 + 0.4,
      });
    }

    return palm;
  }

  private createPalmFrond(
    length: number,
    droop: number,
    leafMat: THREE.MeshStandardMaterial,
    stemMat: THREE.MeshStandardMaterial,
    disposables: { dispose(): void }[],
  ): THREE.Group {
    const group = new THREE.Group();
    const segs = 7;
    const rachisPts: THREE.Vector3[] = [];
    const cur = new THREE.Vector3(0, 0, 0);
    rachisPts.push(cur.clone());
    const segLen = length / segs;
    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      const angle = droop * Math.pow(t, 1.35);
      cur.z += Math.cos(angle) * segLen;
      cur.y -= Math.sin(angle) * segLen;
      rachisPts.push(cur.clone());
    }

    const rachisGeo = this.createTaperedTubeGeometry(rachisPts, 0.032, 0.009, 3);
    disposables.push(rachisGeo);
    group.add(new THREE.Mesh(rachisGeo, stemMat));

    // Crisp angular diamond/spike leaflets along both sides of the rachis
    const positions: number[] = [];
    const tangent = new THREE.Vector3();
    const side = new THREE.Vector3();
    const down = new THREE.Vector3(0, -1, 0);
    const up = new THREE.Vector3();

    for (let i = 1; i < rachisPts.length; i++) {
      const t = i / segs;
      const origin = rachisPts[i];
      const prev = rachisPts[i - 1];
      tangent.subVectors(origin, prev).normalize();
      side.crossVectors(new THREE.Vector3(0, 1, 0), tangent).normalize();
      up.crossVectors(side, tangent).normalize();

      const leafletLen = (0.48 + Math.sin(t * Math.PI) * 0.42) * (1.05 - t * 0.28);
      const leafletHalfW = 0.068 * (1 - t * 0.28);

      for (const sgn of [-1, 1]) {
        const b1 = prev.clone().lerp(origin, 0.65).addScaledVector(tangent, -leafletHalfW);
        const b2 = prev.clone().lerp(origin, 0.65).addScaledVector(tangent, leafletHalfW);
        const mid = b1
          .clone()
          .add(b2)
          .multiplyScalar(0.5)
          .addScaledVector(side, sgn * leafletLen * 0.56)
          .addScaledVector(tangent, leafletLen * 0.14)
          .addScaledVector(down, leafletLen * 0.12)
          .addScaledVector(up, 0.03);
        const tip = b1
          .clone()
          .add(b2)
          .multiplyScalar(0.5)
          .addScaledVector(side, sgn * leafletLen * 0.92)
          .addScaledVector(tangent, leafletLen * 0.22)
          .addScaledVector(down, leafletLen * 0.58);

        const ml = mid.clone().addScaledVector(tangent, -leafletHalfW * 0.72);
        const mr = mid.clone().addScaledVector(tangent, leafletHalfW * 0.72);

        if (sgn > 0) {
          positions.push(b1.x, b1.y, b1.z, ml.x, ml.y, ml.z, mr.x, mr.y, mr.z);
          positions.push(b1.x, b1.y, b1.z, mr.x, mr.y, mr.z, b2.x, b2.y, b2.z);
          positions.push(ml.x, ml.y, ml.z, tip.x, tip.y, tip.z, mr.x, mr.y, mr.z);
        } else {
          positions.push(b2.x, b2.y, b2.z, mr.x, mr.y, mr.z, ml.x, ml.y, ml.z);
          positions.push(b2.x, b2.y, b2.z, ml.x, ml.y, ml.z, b1.x, b1.y, b1.z);
          positions.push(mr.x, mr.y, mr.z, tip.x, tip.y, tip.z, ml.x, ml.y, ml.z);
        }
      }
    }

    const leafletGeo = new THREE.BufferGeometry();
    leafletGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    leafletGeo.computeVertexNormals();
    disposables.push(leafletGeo);
    group.add(new THREE.Mesh(leafletGeo, leafMat));

    return group;
  }

  /* =========================================================================
   * 3. ROOFTOP POTTED PLANTS & SHRUBS (y = 4.65 on Lal Dukaan parapet)
   * ========================================================================= */

  private buildRooftopGarden(
    mats: FoliageMaterials,
    disposables: { dispose(): void }[],
    swayTargets: SwayTarget[],
  ): THREE.Group {
    const garden = new THREE.Group();
    garden.name = 'rooftop-garden';
    const roofY = WORLD_LAYOUT.redShop.height; // 4.65
    garden.position.set(0, roofY, 0);

    // Every pot rests solidly at local y = 0 (world y = 4.65), tucked just behind the parapet front (z < 0)
    // so the terracotta lips and billowing leafy shrubs peek right over the red roofline as in the painting!
    const pots: readonly RooftopPotSpec[] = [
      // Left compact pot near x = -2.88
      { x: -2.88, z: -0.34, potRadius: 0.24, potHeight: 0.36, shrubHeight: 0.72, shrubSpread: 0.42, leanX: -0.06, leanZ: 0.08, darkPot: true, seed: 101 },
      // Hero lush cascading rooftop shrub mass (matches prominent green mass left-of-center!)
      { x: -1.82, z: -0.32, potRadius: 0.32, potHeight: 0.46, shrubHeight: 1.48, shrubSpread: 0.86, leanX: 0.14, leanZ: 0.12, darkPot: false, seed: 202 },
      // Companion mid-height angled plant just right of hero shrub
      { x: -1.06, z: -0.44, potRadius: 0.26, potHeight: 0.38, shrubHeight: 1.12, shrubSpread: 0.62, leanX: 0.2, leanZ: 0.06, darkPot: true, seed: 303 },
      // Small weathered pot peeking near x = -0.48
      { x: -0.48, z: -0.3, potRadius: 0.19, potHeight: 0.28, shrubHeight: 0.56, shrubSpread: 0.34, leanX: 0.05, leanZ: 0.05, darkPot: false, seed: 404 },
      // Two deeper rooftop pots for Diorama 360-degree storytelling
      { x: -2.42, z: -1.08, potRadius: 0.27, potHeight: 0.4, shrubHeight: 1.04, shrubSpread: 0.58, leanX: -0.08, leanZ: -0.05, darkPot: false, seed: 505 },
      { x: -1.42, z: -1.24, potRadius: 0.23, potHeight: 0.34, shrubHeight: 0.78, shrubSpread: 0.48, leanX: 0.08, leanZ: 0.03, darkPot: true, seed: 606 },
    ];

    for (let i = 0; i < pots.length; i++) {
      const spec = pots[i];
      const potGroup = new THREE.Group();
      potGroup.name = `rooftop-pot-${i}`;
      potGroup.position.set(spec.x, 0, spec.z);

      const profile = [
        new THREE.Vector2(spec.potRadius * 0.64, 0),
        new THREE.Vector2(spec.potRadius * 0.94, spec.potHeight * 0.76),
        new THREE.Vector2(spec.potRadius * 1.08, spec.potHeight * 0.84),
        new THREE.Vector2(spec.potRadius * 1.08, spec.potHeight),
        new THREE.Vector2(spec.potRadius * 0.84, spec.potHeight),
        new THREE.Vector2(spec.potRadius * 0.84, spec.potHeight * 0.86),
      ];
      const potGeo = new THREE.LatheGeometry(profile, 8);
      disposables.push(potGeo);
      const potMesh = new THREE.Mesh(potGeo, spec.darkPot ? mats.terracottaDark : mats.terracotta);
      potGroup.add(potMesh);

      const soilGeo = new THREE.CylinderGeometry(spec.potRadius * 0.84, spec.potRadius * 0.84, 0.04, 8);
      disposables.push(soilGeo);
      const soil = new THREE.Mesh(soilGeo, mats.soil);
      soil.position.y = spec.potHeight * 0.88;
      potGroup.add(soil);

      // Pivoted foliage rooted directly inside the pot soil
      const shrubPivot = new THREE.Group();
      shrubPivot.position.set(0, spec.potHeight * 0.86, 0);
      const shrub = this.createAngularShrubCluster(
        spec.shrubHeight,
        spec.shrubSpread,
        spec.leanX,
        spec.leanZ,
        spec.seed,
        mats,
        disposables,
        true,
      );
      shrubPivot.add(shrub);
      potGroup.add(shrubPivot);

      swayTargets.push({
        object: shrubPivot,
        baseRotX: 0,
        baseRotY: 0,
        baseRotZ: 0,
        ampX: 0.02 + (i % 3) * 0.006,
        ampY: 0.008,
        ampZ: 0.024 + (i % 2) * 0.008,
        speed: 0.68 + (i % 4) * 0.11,
        phase: i * 1.17 + 0.3,
      });

      garden.add(potGroup);
    }

    return garden;
  }

  /* =========================================================================
   * 4. GROUNDED LOW FOLIAGE CLUSTERS (behind banana grove & near pink building)
   * ========================================================================= */

  private buildGroundClusters(
    mats: FoliageMaterials,
    disposables: { dispose(): void }[],
    swayTargets: SwayTarget[],
  ): THREE.Group {
    const group = new THREE.Group();
    group.name = 'ground-foliage-clusters';

    // All clusters sit solidly at y = -0.02 (sunk into ground so zero floating on any angle).
    // Positioned safely inside the right-side foliage/building collider region.
    const clusters = [
      { x: 5.05, z: -1.92, h: 1.95, spread: 0.96, leanX: -0.1, leanZ: 0.06, seed: 711 },
      { x: 6.45, z: -2.18, h: 2.35, spread: 1.15, leanX: 0.06, leanZ: 0.04, seed: 733 },
      { x: 8.08, z: -1.42, h: 1.72, spread: 0.88, leanX: 0.14, leanZ: 0.08, seed: 751 },
      { x: 8.42, z: -0.62, h: 1.08, spread: 0.68, leanX: 0.08, leanZ: 0.06, seed: 769 },
      { x: 7.72, z: -0.32, h: 0.78, spread: 0.56, leanX: 0.12, leanZ: 0.08, seed: 787 },
    ] as const;

    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[i];
      const pivot = new THREE.Group();
      pivot.name = `ground-shrub-${i}`;
      pivot.position.set(c.x, -0.02, c.z);

      const shrub = this.createAngularShrubCluster(
        c.h,
        c.spread,
        c.leanX,
        c.leanZ,
        c.seed,
        mats,
        disposables,
        false,
      );
      pivot.add(shrub);
      group.add(pivot);

      swayTargets.push({
        object: pivot,
        baseRotX: 0,
        baseRotY: 0,
        baseRotZ: 0,
        ampX: 0.014,
        ampY: 0.005,
        ampZ: 0.018,
        speed: 0.5 + (i % 3) * 0.12,
        phase: i * 1.45 + 2.1,
      });
    }

    return group;
  }

  /** Creates a painterly angular shrub cluster using faceted foliage blocks, twigs & leaf cards. */
  private createAngularShrubCluster(
    height: number,
    spread: number,
    leanX: number,
    leanZ: number,
    seed: number,
    mats: FoliageMaterials,
    disposables: { dispose(): void }[],
    withStems: boolean,
  ): THREE.Group {
    const group = new THREE.Group();
    const rand = mulberry32(seed);

    if (withStems) {
      const stemCount = 3;
      for (let i = 0; i < stemCount; i++) {
        const sx = (rand() - 0.5) * spread * 0.28;
        const sz = (rand() - 0.5) * spread * 0.28;
        const sh = height * (0.48 + rand() * 0.28);
        const pts = [
          new THREE.Vector3(sx, 0, sz),
          new THREE.Vector3(sx + leanX * 0.4 + (rand() - 0.5) * 0.16, sh * 0.55, sz + leanZ * 0.4),
          new THREE.Vector3(sx + leanX + (rand() - 0.5) * 0.28, sh, sz + leanZ + (rand() - 0.5) * 0.2),
        ];
        const stemGeo = this.createTaperedTubeGeometry(pts, 0.028, 0.011, 4);
        disposables.push(stemGeo);
        group.add(new THREE.Mesh(stemGeo, mats.branchWood));
      }
    }

    // Faceted low-poly angular leaf masses (never smooth plastic spheres!)
    const massCount = 5 + Math.floor(rand() * 2);
    const leafGeo = new THREE.IcosahedronGeometry(1, 0);
    disposables.push(leafGeo);

    for (let i = 0; i < massCount; i++) {
      const frac = i / Math.max(1, massCount - 1);
      const angle = rand() * Math.PI * 2;
      const rad = (0.14 + rand() * 0.42) * spread * (1.0 - frac * 0.28);
      const py = height * (0.18 + frac * 0.72);
      const px = Math.cos(angle) * rad + leanX * frac;
      const pz = Math.sin(angle) * rad + leanZ * frac;
      const sx = spread * (0.28 + rand() * 0.22);
      const sy = height * (0.2 + rand() * 0.16);
      const sz = spread * (0.24 + rand() * 0.2);

      // Shade bias: lower-back deep pine, mid olive, top-right sunlit warm olive!
      const toneScore = frac * 0.72 + (px / Math.max(0.2, spread)) * 0.24 + (rand() - 0.5) * 0.28;
      const mat =
        toneScore > 0.58 ? mats.shrubLit : toneScore > 0.28 ? mats.shrubMid : mats.shrubDark;

      const mesh = new THREE.Mesh(leafGeo, mat);
      mesh.position.set(px, py, pz);
      mesh.scale.set(sx, sy, sz);
      mesh.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      group.add(mesh);
    }

    // Accent spiky angled gouache leaf cards breaking the silhouette cleanly
    const cardGeo = this.createFacetedLeafCardGeometry(0.18 + spread * 0.18, 0.34 + height * 0.16);
    disposables.push(cardGeo);
    const cardCount = 6;
    for (let i = 0; i < cardCount; i++) {
      const frac = 0.42 + rand() * 0.58;
      const angle = (i / cardCount) * Math.PI * 2 + rand() * 0.4;
      const card = new THREE.Mesh(
        cardGeo,
        frac > 0.7 ? mats.shrubLit : i % 2 === 0 ? mats.shrubMid : mats.shrubDark,
      );
      card.position.set(
        Math.cos(angle) * spread * 0.42 + leanX * frac,
        height * frac * 0.92,
        Math.sin(angle) * spread * 0.38 + leanZ * frac,
      );
      card.rotation.set(-0.45 - rand() * 0.65, angle, (rand() - 0.5) * 0.5);
      group.add(card);
    }

    return group;
  }

  /** Builds a crisp angular V-folded kite/lanceolate leaf blade card for shrub edges & left branch. */
  private createFacetedLeafCardGeometry(width: number, length: number): THREE.BufferGeometry {
    const hw = width * 0.5;
    const positions = [
      // Left facet
      0, 0, 0,
      -hw, -0.025 * width, length * 0.42,
      0, 0.022 * width, length,
      // Right facet
      0, 0, 0,
      0, 0.022 * width, length,
      hw, -0.025 * width, length * 0.42,
    ];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    return geo;
  }

  /* =========================================================================
   * 5. OVERHANGING UPPER-LEFT LEAFY BRANCH (x: -5.4..-4.1, y: 4.9..6.2, z: 0.4..1.2)
   * ========================================================================= */

  private buildLeftOverhangingBranch(
    mats: FoliageMaterials,
    disposables: { dispose(): void }[],
    swayTargets: SwayTarget[],
  ): THREE.Group {
    const root = new THREE.Group();
    root.name = 'left-overhanging-branch';

    // Anchor firmly inside WORLD_LAYOUT.leftBuilding front-east corner masonry (maxX: -4.6, maxZ: 1.05)
    // so there is zero floating while all leaf sprays project cleanly outside the building box!
    const anchorX = -4.68;
    const anchorY = 5.04;
    const anchorZ = 1.02;
    root.position.set(anchorX, anchorY, anchorZ);

    // Subtle breeze pivot rooted directly at the wall masonry junction
    const branchPivot = new THREE.Group();
    root.add(branchPivot);

    // Main curved woody limb emerging out-and-right into the bright corner gap above Lal Dukaan's parapet
    const limbMainPts = [
      new THREE.Vector3(-0.04, 0, -0.04),
      new THREE.Vector3(0.16, 0.16, -0.08),
      new THREE.Vector3(0.32, 0.5, -0.18),
      new THREE.Vector3(0.38, 0.86, -0.32),
    ];
    // Lower-right drooping sub-branch beside the brick-patched left corner of Lal Dukaan
    const limbLowPts = [
      new THREE.Vector3(0.16, 0.16, -0.08),
      new THREE.Vector3(0.3, 0.12, -0.26),
      new THREE.Vector3(0.4, -0.02, -0.44),
    ];
    // Forward-left sub-branch framing right across the terracotta building's upper front face
    const limbLeftPts = [
      new THREE.Vector3(0.06, 0.08, 0.06),
      new THREE.Vector3(-0.24, 0.34, 0.12),
      new THREE.Vector3(-0.56, 0.56, 0.14),
    ];

    for (const [pts, rStart, rEnd] of [
      [limbMainPts, 0.055, 0.018],
      [limbLowPts, 0.036, 0.014],
      [limbLeftPts, 0.038, 0.015],
    ] as const) {
      const geo = this.createTaperedTubeGeometry(pts, rStart, rEnd, 5);
      disposables.push(geo);
      branchPivot.add(new THREE.Mesh(geo, mats.branchWood));
    }

    // Painterly sprays of crisp V-folded angular leaves around each twig tip
    const leafGeo = this.createFacetedLeafCardGeometry(0.24, 0.44);
    disposables.push(leafGeo);
    const rand = mulberry32(1212);

    const sprayCenters = [
      { pos: new THREE.Vector3(0.36, 0.84, -0.3), count: 9, radius: 0.24, litBias: 0.65 },
      { pos: new THREE.Vector3(0.3, 0.5, -0.18), count: 7, radius: 0.22, litBias: 0.45 },
      { pos: new THREE.Vector3(0.38, -0.01, -0.42), count: 7, radius: 0.24, litBias: 0.2 },
      { pos: new THREE.Vector3(-0.22, 0.38, 0.13), count: 7, radius: 0.2, litBias: 0.55 },
      { pos: new THREE.Vector3(-0.54, 0.56, 0.14), count: 8, radius: 0.22, litBias: 0.6 },
    ];

    for (let s = 0; s < sprayCenters.length; s++) {
      const sp = sprayCenters[s];
      for (let i = 0; i < sp.count; i++) {
        const theta = (i / sp.count) * Math.PI * 2 + rand() * 0.4;
        const elev = (rand() - 0.38) * 1.1;
        const toneRoll = rand() * 0.6 + sp.litBias;
        const mat =
          toneRoll > 0.72 ? mats.shrubLit : toneRoll > 0.42 ? mats.shrubMid : mats.shrubDark;

        const leaf = new THREE.Mesh(leafGeo, mat);
        leaf.position.set(
          sp.pos.x + Math.cos(theta) * sp.radius * (0.25 + rand() * 0.55),
          sp.pos.y + Math.sin(elev) * sp.radius * 0.55,
          sp.pos.z + Math.sin(theta) * sp.radius * (0.22 + rand() * 0.45),
        );
        leaf.rotation.order = 'YXZ';
        leaf.rotation.y = theta + (rand() - 0.5) * 0.5;
        leaf.rotation.x = -0.18 - elev * 0.7 + (rand() - 0.5) * 0.4;
        leaf.rotation.z = (rand() - 0.5) * 0.5;
        const sc = 0.76 + rand() * 0.54;
        leaf.scale.set(sc, sc, sc * (0.85 + rand() * 0.35));
        branchPivot.add(leaf);
      }
    }

    swayTargets.push({
      object: branchPivot,
      baseRotX: 0,
      baseRotY: 0,
      baseRotZ: 0,
      ampX: 0.016,
      ampY: 0.006,
      ampZ: 0.022,
      speed: 0.58,
      phase: 2.75,
    });

    return root;
  }
}
