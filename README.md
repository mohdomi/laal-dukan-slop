# Lal Dukaan — Golden Bazaar (3D)

An interactive painterly 3D Indian rural bazaar built with **Three.js + TypeScript + Vite**.

## Features
- **Full 360° miniature town block** wrapped in a dark Prussian-blue ring road with raised curbs, lane markings, streetlamps, bollards, and corner planters.
- **Four living facades**:
  - **Front (`Lal Dukaan`)**: Vermilion-red shop with exposed 3D brick patches, recessed kirana interior, corrugated overhang casting the iconic 38° shadow, pleated cream awning, mango stall, chaat/bhelpuri cart, banana grove, and parked cycle rickshaw.
  - **Back (`Peeli Dukaan`)**: Marigold-yellow sister shop with teal awning, rooftop pots & dish antenna, flanking buildings, steaming chai & samosa cart, and distinct NPCs.
  - **Left lane**: Striped red-and-cream Apple & Pomegranate stall + marigold flower & spice bench.
  - **Right lane**: Striped terracotta-and-cream Mixed Fruit & Banana stall with swinging banana bunches, watermelons, and papayas.
- **Interactive kid hero** with 6 collectible/edible treats (`Mango`, `Bhelpuri`, `Mithai`, `Apple`, `Banana`, `Chai`) and procedural Web Audio soundscape.
- **3 moving auto-rickshaws (tuk-tuks)** with hard capsule collisions:
  - Press **`R`** near an auto to ride as a passenger on a town tour.
  - Press **`E`** near an auto to eject the driver GTA-style and drive it yourself (`W/S` drive, `A/D` steer, `Shift` boost, `Space`/`H` horn, `E` park & exit).
- **6 camera modes**: `1` Painting · `2` Follow · `3` Diorama · `4` Cart · `5` Yellow Shop · `6` Behind (GTA-style third-person camera).

## Local Development
```bash
npm install
npm run dev
```

## Production Build & Vercel Deploy
Pure static Vite site — no backend or environment variables required.
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Framework Preset:** Vite
