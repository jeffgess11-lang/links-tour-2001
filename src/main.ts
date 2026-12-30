import './ui/golfUI.css';
import './ui/hubUI.css';
import './ui/swipeSwing.css';
import { GolfEngine } from './game/engine';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui') as HTMLElement;

const engine = new GolfEngine(canvas, uiRoot);

// Expose for clean debugging/hot-reload inspection if needed
(window as unknown as { __golfEngine?: GolfEngine }).__golfEngine = engine;
