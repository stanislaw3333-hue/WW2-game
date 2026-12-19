// ESLint for `npm run lint` (part of `npm test`): undefined names are errors, unused ones warnings, in the game (src/, browser),
// the browser tools (level editor, texture library), and the Node tools, tests and the exe's main process.
const list = s => Object.fromEntries(s.split(/\s+/).filter(Boolean).map(n => [n, 'readonly']));
const browser = list(`window document location navigator performance console localStorage history fetch URL URLSearchParams
  setTimeout clearTimeout setInterval clearInterval requestAnimationFrame cancelAnimationFrame queueMicrotask structuredClone
  addEventListener removeEventListener innerWidth innerHeight devicePixelRatio getComputedStyle matchMedia open alert confirm prompt
  Image Option Blob File FileReader FormData Response AbortController AbortSignal TextDecoder TextEncoder DOMParser ImageData
  createImageBitmap OffscreenCanvas ResizeObserver EventSource WebSocket KeyboardEvent MouseEvent HTMLElement atob btoa
  speechSynthesis SpeechSynthesisUtterance`);
const node = list(`process Buffer console URL URLSearchParams TextDecoder TextEncoder setTimeout clearTimeout setInterval clearInterval
  setImmediate queueMicrotask structuredClone fetch AbortController AbortSignal Response atob btoa performance`);
const commonjs = list('require module exports __dirname __filename');
const rules = { 'no-undef': 'error', 'no-unused-vars': 'warn' };
const lang = (globals, sourceType = 'module') => ({ ecmaVersion: 'latest', sourceType, globals });

export default [
  { ignores: ['node_modules/', 'app/game.js', 'app/assets/', 'archive/', 'outputs/', '.exe-build/', '.check/', 'src/pack/', 'src/models/', 'tools/editor/thumbs/'] },
  { files: ['src/**/*.js', 'tools/editor/**/*.js', 'tools/texlib/**/*.js'], languageOptions: lang(browser), rules },
  { files: ['tools/**/*.mjs', 'tests/**/*.mjs', 'eslint.config.mjs'], languageOptions: lang(node), rules },
  { files: ['tools/*.js', 'app/main.js'], languageOptions: lang({ ...node, ...commonjs }, 'commonjs'), rules },
];
