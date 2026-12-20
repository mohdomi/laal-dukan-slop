import './styles.css';
import { WorldApp } from './core/WorldApp';

const canvas = document.getElementById('world-canvas') as HTMLCanvasElement | null;
const hudRoot = document.getElementById('hud-root') as HTMLElement | null;

if (!canvas || !hudRoot) {
  throw new Error('Required root elements (#world-canvas, #hud-root) not found.');
}

const app = new WorldApp(canvas, hudRoot);

if (import.meta.hot) {
  import.meta.hot.dispose(() => app.dispose());
}
