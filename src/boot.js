// Bundle entry: loads the baked models' binary geometry (render/bins.js), then starts the game (game.js builds the level as it loads).
import { preloadBins } from './render/bins.js';

preloadBins().catch(e => console.error('could not load the model data:', e)).then(() => import('./game.js'));
