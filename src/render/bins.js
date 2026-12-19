// The baked models' binary geometry (tools/build.mjs turns each model's base64 arrays into app/assets/<name>-<hash>.bin and lists
// them in assets/models.json). boot.js loads them all before the game modules run, so render/baked.js can build meshes at once.
export const BINS = new Map();   // asset path -> ArrayBuffer

export async function preloadBins() {
  const list = await fetch('assets/models.json').then(r => r.json());
  await Promise.all(list.map(u => fetch(u).then(r => { if (!r.ok) throw new Error(`model data ${u}: ${r.status}`); return r.arrayBuffer(); }).then(b => BINS.set(u, b))));
}
