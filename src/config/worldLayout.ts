import type { ColliderAABB } from '../core/types';

export interface CameraPreset {
  readonly id: 'explore' | 'painting' | 'diorama' | 'cart' | 'back' | 'chase';
  readonly label: string;
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly fov: number;
}

/**
 * Single source of truth for spatial coordinates (Right-Handed Y-Up, 1 unit = 1m).
 * Ground street sits at y = 0. Red shop front facade sits at z = 0 facing +Z.
 */
export const WORLD_LAYOUT = {
  /** Sun positioned upper-right-front so the awning corner slices a ~38° diagonal shadow down-left across the red wall. */
  sunPosition: [14.5, 11.2, 7.2] as const,
  sunTarget: [0.0, 1.4, 0.2] as const,

  redShop: {
    centerX: 0,
    width: 9.2, // x: -4.6 .. +4.6
    depth: 5.4, // z: -5.4 .. 0.0
    height: 4.65,
    frontZ: 0,
    door: {
      minX: -2.85,
      maxX: 0.35,
      bottomY: 0.3,
      topY: 2.75,
      recessDepth: 3.6,
    },
    plinthHeight: 0.14,
    plinthDepth: 0.68,
    corrugated: {
      minX: -4.85,
      maxX: 4.85,
      backZ: 0.08,
      frontZ: 2.02,
      backY: 3.68,
      frontY: 3.26,
    },
    clothAwning: {
      minX: -3.35,
      maxX: 1.95,
      topY: 3.3,
      bottomY: 2.66,
      frontZ: 1.72,
      backZ: 1.38,
    },
  },

  leftBuilding: {
    minX: -10.2,
    maxX: -4.6,
    minZ: -5.8,
    maxZ: 1.05,
    height: 6.1,
  },

  mangoStall: {
    centerX: -4.25,
    centerZ: 1.92,
    width: 2.35,
    depth: 0.96,
    counterY: 0.88,
    tarpMinX: -6.35,
    tarpMaxX: -2.9,
    tarpMinZ: 1.15,
    tarpMaxZ: 2.65,
    tarpLeftY: 2.86,
    tarpRightY: 2.36,
  },

  foodCart: {
    centerX: 1.48,
    centerZ: 2.15,
    width: 2.24,
    depth: 1.02,
    counterY: 0.94,
    wheelRadius: 0.41,
  },

  rickshaw: {
    x: 6.95,
    z: 1.85,
    rotationY: -0.45,
  },

  blueStall: {
    x: 5.15,
    z: -0.45,
  },

  bananaGrove: {
    centerX: 6.1,
    centerZ: -0.95,
  },

  palmTree: {
    x: 4.35,
    y: 2.25,
    z: -9.8,
  },

  npcs: {
    fruitSeller: { x: -5.85, y: 0, z: 1.92, rotY: Math.PI / 2 },
    seatedYouthBlue: { x: -2.98, y: 0, z: 1.28, rotY: 0.72 },
    elderSteps: { x: -1.12, y: 0.14, z: 0.96, rotY: -0.25 },
    foodVendor: { x: 1.52, y: 0, z: 1.18, rotY: -0.1 },
    customerPeach: { x: 0.02, y: 0, z: 2.02, rotY: 1.32 },
    customerWoman: { x: 0.74, y: 0, z: 1.26, rotY: 0.42 },
    seatedOrangeMan: { x: 3.58, y: 0, z: 1.72, rotY: -0.05 },
    seatedHelperBeige: { x: 2.98, y: 0, z: 1.24, rotY: 0.25 },
    seatedBgOne: { x: 4.18, y: 0, z: 1.02, rotY: -0.2 },
    seatedBgTwo: { x: 4.88, y: 0, z: 1.18, rotY: -0.35 },
    standingElderRight: { x: 5.65, y: 0, z: 2.15, rotY: -1.25 },
  },

  props: {
    jerrycan: { x: -0.32, y: 0.14, z: 0.78 },
  },

  kidSpawn: {
    x: -1.78,
    y: 0,
    z: 3.35,
    rotY: 0.28,
  },

  /** Full-perimeter colony ground & square dark-blue ring road bounds. */
  perimeter: {
    /** Outer diorama museum slab */
    slabMinX: -22.4,
    slabMaxX: 24.2,
    slabMinZ: -28.4,
    slabMaxZ: 11.55,
    /** Inner warm sunlit ochre sidewalk outer curb (where dark-blue asphalt road starts) */
    sidewalkMinX: -14.8,
    sidewalkMaxX: 16.6,
    sidewalkMinZ: -20.8,
    sidewalkMaxZ: 3.95,
    /** Outer edge of the 5.2m dark Prussian-blue ring road */
    roadOuterMinX: -20.0,
    roadOuterMaxX: 21.8,
    roadOuterMinZ: -26.0,
    roadOuterMaxZ: 9.15,
    /** Inner clockwise tuk-tuk lane centerlines */
    innerLane: {
      minX: -16.25,
      maxX: 18.05,
      minZ: -22.25,
      maxZ: 5.45,
      cornerRadius: 2.2,
    },
    /** Outer counter-clockwise tuk-tuk lane centerlines */
    outerLane: {
      minX: -18.55,
      maxX: 20.35,
      minZ: -24.55,
      maxZ: 7.75,
      cornerRadius: 2.4,
    },
  },

  /** Back-side yellow replica shop ("Peeli Dukaan"), facing -Z onto the rear road. */
  yellowShop: {
    minX: -3.2,
    maxX: 6.0, // 9.2m wide
    backZ: -13.0,
    frontZ: -17.4, // 4.4m deep, facing -Z
    height: 4.65,
    door: {
      minX: -0.35,
      maxX: 2.85,
      bottomY: 0.3,
      topY: 2.75,
      recessDepth: 3.2,
    },
    plinthHeight: 0.14,
    plinthDepth: 0.68,
  },

  /** Left-side apple & pomegranate stall facing -X onto the left market lane. */
  appleStall: {
    x: -13.25,
    z: -6.8,
    facing: '-X' as const,
  },

  /** Right-side mixed fruit & banana stall facing +X onto the right market lane. */
  mixedFruitStall: {
    x: 15.05,
    z: -5.6,
    facing: '+X' as const,
  },

  walkBounds: {
    // Tightened to stop cleanly inside the outer road curb, bollards & corner planters
    minX: -19.65,
    maxX: 21.45,
    minZ: -25.65,
    maxZ: 8.8,
  },

  interactions: {
    mangoStall: { x: -4.25, y: 1.05, z: 2.82, radius: 1.65 },
    foodCart: { x: 1.48, y: 1.15, z: 3.12, radius: 1.85 },
    redShop: { x: -1.25, y: 1.1, z: 0.92, radius: 1.55 },
    elderSteps: { x: -1.12, y: 1.0, z: 1.75, radius: 1.35 },
    orangeMan: { x: 3.58, y: 1.0, z: 2.52, radius: 1.4 },
    rickshaw: { x: 6.28, y: 1.0, z: 2.48, radius: 1.65 },
    appleStall: { x: -14.25, y: 1.05, z: -6.8, radius: 1.85 },
    mixedFruitStall: { x: 16.0, y: 1.05, z: -5.6, radius: 1.85 },
    chaiCart: { x: -1.0, y: 1.1, z: -20.25, radius: 1.95 },
    yellowShop: { x: 1.25, y: 1.1, z: -18.35, radius: 1.75 },
    backElder: { x: 2.85, y: 1.0, z: -19.0, radius: 1.55 },
  },

  cameraPresets: {
    painting: {
      id: 'painting',
      label: 'Painting',
      position: [0.35, 2.75, 16.5],
      target: [0.25, 2.65, -0.5],
      fov: 35,
    },
    explore: {
      id: 'explore',
      label: 'Follow',
      position: [-1.4, 3.35, 9.4],
      target: [-0.9, 1.15, 2.4],
      fov: 42,
    },
    diorama: {
      id: 'diorama',
      label: 'Diorama',
      position: [22.0, 15.5, 24.5],
      target: [0.9, 1.6, -7.8],
      fov: 38,
    },
    cart: {
      id: 'cart',
      label: 'Cart',
      position: [2.2, 1.85, 5.45],
      target: [1.35, 1.15, 1.8],
      fov: 36,
    },
    back: {
      id: 'back',
      label: 'Yellow Shop',
      position: [1.1, 3.1, -30.5],
      target: [1.1, 2.35, -17.4],
      fov: 36,
    },
    chase: {
      id: 'chase',
      label: 'Behind',
      position: [-2.95, 2.15, -0.7],
      target: [-1.35, 1.45, 4.65],
      fov: 52,
    },
  } satisfies Record<string, CameraPreset>,
} as const;

/** Static collision AABBs keeping the central colony core solid while leaving the full perimeter road & sidewalks open. */
export const STATIC_COLLIDERS: readonly ColliderAABB[] = [
  // Front-left terracotta building
  { minX: -10.35, maxX: -4.6, minZ: -6.0, maxZ: 1.1, label: 'left-building' },
  // Red shop left of doorway
  { minX: -4.65, maxX: -2.85, minZ: -5.4, maxZ: 0.25, label: 'red-shop-left' },
  // Red shop right of doorway
  { minX: 0.35, maxX: 4.65, minZ: -5.4, maxZ: 0.25, label: 'red-shop-right' },
  // Red shop back interior counter barrier
  { minX: -2.9, maxX: 0.4, minZ: -5.4, maxZ: -1.45, label: 'red-shop-interior' },
  // Banana grove & right pink buildings R1/R2 core (stops right at x = 13.85 so right sidewalk x = 13.85..16.6 is open!)
  { minX: 4.5, maxX: 13.9, minZ: -13.0, maxZ: 0.45, label: 'banana-and-right-buildings' },
  // Central colony interior core (keeps intermediate gaps between houses closed as requested!)
  { minX: -12.45, maxX: 13.85, minZ: -13.15, maxZ: -5.2, label: 'colony-core-block' },
  // Back-left coral/sage godown flanking Peeli Dukaan (facing -Z)
  { minX: -12.45, maxX: -3.2, minZ: -16.95, maxZ: -13.0, label: 'back-left-godown' },
  // Back-right cream-rose flank next to Peeli Dukaan
  { minX: 6.0, maxX: 13.85, minZ: -16.95, maxZ: -13.0, label: 'back-right-flank' },
  // Yellow Shop ("Peeli Dukaan") left & right of doorway (facing -Z at z = -17.4)
  { minX: -3.25, maxX: -0.35, minZ: -17.55, maxZ: -13.0, label: 'yellow-shop-right' },
  { minX: 2.85, maxX: 6.05, minZ: -17.55, maxZ: -13.0, label: 'yellow-shop-left' },
  // Yellow Shop recessed interior counter
  { minX: -0.45, maxX: 2.95, minZ: -15.8, maxZ: -13.0, label: 'yellow-shop-interior' },
  // Mango stall counter (front-left)
  { minX: -5.52, maxX: -2.98, minZ: 1.38, maxZ: 2.46, label: 'mango-stall' },
  // Fruit seller
  { minX: -6.22, maxX: -5.52, minZ: 1.58, maxZ: 2.28, label: 'fruit-seller' },
  // Seated youth blue shorts
  { minX: -3.28, maxX: -2.62, minZ: 0.92, maxZ: 1.58, label: 'seated-youth' },
  // Elder on steps & jerrycan
  { minX: -1.5, maxX: -0.05, minZ: 0.48, maxZ: 1.24, label: 'elder-steps' },
  // Chaat food cart + vendor + immediate customers
  { minX: 0.32, maxX: 2.66, minZ: 1.58, maxZ: 2.72, label: 'food-cart' },
  { minX: 1.12, maxX: 1.9, minZ: 0.85, maxZ: 1.58, label: 'food-vendor' },
  { minX: -0.32, maxX: 0.35, minZ: 1.66, maxZ: 2.38, label: 'customer-peach' },
  { minX: 0.42, maxX: 1.05, minZ: 0.92, maxZ: 1.6, label: 'customer-woman' },
  // Seated orange-shirt man & sacks
  { minX: 2.68, maxX: 5.15, minZ: 0.52, maxZ: 2.02, label: 'sacks-and-seated-men' },
  // Tall standing elder right
  { minX: 5.3, maxX: 6.0, minZ: 1.8, maxZ: 2.5, label: 'elder-right' },
  // Cycle rickshaw
  { minX: 6.38, maxX: 7.75, minZ: 1.1, maxZ: 2.65, label: 'rickshaw' },
  // Left-side Apple & Pomegranate Stall + vendor
  { minX: -13.9, maxX: -12.45, minZ: -8.35, maxZ: -5.25, label: 'apple-stall' },
  // Left-side Flower & Spice bench
  { minX: -13.55, maxX: -12.45, minZ: -13.6, maxZ: -10.8, label: 'flower-bench' },
  // Right-side Mixed Fruit & Banana Stall + vendor & customer
  { minX: 13.9, maxX: 15.65, minZ: -7.25, maxZ: -3.95, label: 'mixed-fruit-stall' },
  // Right-side stacked crates & side vendor stool
  { minX: 13.9, maxX: 15.05, minZ: -11.4, maxZ: -8.6, label: 'right-side-crates' },
  // Back-side Chai & Samosa Cart + vendor + customers
  { minX: -2.25, maxX: 0.25, minZ: -19.85, maxZ: -18.55, label: 'chai-cart' },
  // Back-side Elder & sacks
  { minX: 2.3, maxX: 3.45, minZ: -18.6, maxZ: -17.55, label: 'back-elder' },
  { minX: 3.8, maxX: 5.45, minZ: -18.65, maxZ: -17.55, label: 'back-sacks' },
  // 4 hard solid vintage streetlamp pedestals at the sidewalk corners
  { minX: -14.48, maxX: -13.92, minZ: 3.07, maxZ: 3.63, label: 'lamp-front-left' },
  { minX: 15.72, maxX: 16.28, minZ: 3.07, maxZ: 3.63, label: 'lamp-front-right' },
  { minX: -14.48, maxX: -13.92, minZ: -20.48, maxZ: -19.92, label: 'lamp-back-left' },
  { minX: 15.72, maxX: 16.28, minZ: -20.48, maxZ: -19.92, label: 'lamp-back-right' },
];
