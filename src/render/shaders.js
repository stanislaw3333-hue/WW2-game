// PS1-style shader: vertex snapping, affine texture warp, per-vertex sun and ambient light, dithered fog. The point lights (lamps,
// bulbs, the muzzle flash: uLPos / uLCol, world/update.js) are lit per pixel, so their pools are round and smooth, not blocky.
export const VERT = `
uniform vec2 uSnap; uniform float uSnapOn;
uniform vec3 uAmbient; uniform vec3 uSunDir; uniform vec3 uSunCol;
uniform vec3 uLPos[5]; uniform vec3 uLCol[5];
uniform vec2 uFog; uniform vec3 uTint; uniform float uEmis; uniform float uAffine; uniform vec2 uUvOff;
uniform float uShadeOn; uniform vec3 uShade;   // optional vertical shade: x = darkest factor, y = height where it starts, z = height where it is fully dark
varying vec3 vUv3; varying vec3 vCol; varying float vFog; varying vec3 vWp; varying vec3 vN; varying vec3 vK;
#include <skinning_pars_vertex>
void main(){
  // skinning (three.js chunks; they do nothing unless the mesh is a SkinnedMesh, e.g. the rigged soldiers in enemies/rig.js)
  vec3 transformed = position; vec3 objectNormal = normal;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vec4 wp = modelMatrix * vec4(transformed,1.0);
  vec4 mv = viewMatrix * wp;
  vec4 p = projectionMatrix * mv;
  if(uSnapOn>0.5 && abs(p.w)>0.0001){ vec2 s = p.xy/p.w; s = floor(s*uSnap+0.5)/uSnap; p.xy = s*p.w; }
  gl_Position = p;
  vec3 n = normalize(mat3(modelMatrix)*objectNormal);
  vec3 l = uAmbient + uSunCol*max(dot(n,uSunDir),0.0);
  float sk = uShadeOn > 0.5 ? mix(1.0, uShade.x, smoothstep(uShade.y, uShade.z, position.y)) : 1.0;
  vCol = uTint*mix(l, vec3(1.0), uEmis)*sk;
  vK = uTint*(1.0-uEmis)*sk; vWp = wp.xyz; vN = n;   // the point lights' share, added per pixel
  float q = mix(1.0, p.w, uAffine);
  vUv3 = vec3((uv+uUvOff)*q, q);
  vFog = clamp((length(mv.xyz)-uFog.x)/(uFog.y-uFog.x),0.0,1.0);
}`;
export const FRAG = `
uniform sampler2D map; uniform vec3 uFogCol; uniform float uCut; uniform float uAdd;
uniform vec4 uMud; uniform vec3 uMudCol;   // mud (world/models.js, MODEL_MUD): x = density (0 = none), y / z = world heights where it is thickest / ends, w = grain size m
uniform vec3 uMudB;                        // patch size m, grime darkening, wet colour factor
uniform vec3 uLPos[5]; uniform vec3 uLCol[5];
varying vec3 vUv3; varying vec3 vCol; varying float vFog; varying vec3 vWp; varying vec3 vN; varying vec3 vK;
float hash3(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y)*p.z); }
float vnoise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float bayer(vec2 p){
  int x = int(mod(p.x,4.0)); int y = int(mod(p.y,4.0));
  const float m[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
  return m[y*4+x]/16.0;
}
void main(){
  vec2 uv = vUv3.xy/vUv3.z;
  vec4 t = texture2D(map, uv);
  if(t.a < uCut) discard;
  vec3 pl = vec3(0.0), n = normalize(vN);
  for(int i=0;i<5;i++){
    vec3 d = uLPos[i]-vWp; float dist = length(d);
    float att = max(1.0-dist/16.0,0.0); att *= att;
    float nd = max(dot(n,d/max(dist,0.001)),0.0)*0.8+0.2;
    pl += uLCol[i]*att*nd;
  }
  vec3 base = t.rgb;
  if(uMud.x > 0.0){
    vec3 q = vWp/uMudB.x;
    float blob = 0.65*vnoise(q) + 0.35*vnoise(q*2.7 + 7.1);                                    // patch shapes
    float hy = (vWp.y - uMud.y)/max(uMud.z - uMud.y, 0.01) + (vnoise(q*0.5 + 3.3) - 0.5)*0.6;   // 0 at the bottom, 1 at the band's ragged top
    float f = uMud.x*(1.0 - smoothstep(0.0, 1.0, hy));                                        // how much is covered at this height
    float edge = blob - (1.0 - f);                                                            // > 0 inside a patch
    base *= 1.0 - uMudB.y*smoothstep(-0.25, 0.05, edge)*min(f*1.5, 1.0);                      // dark grime round the patches
    float g = hash3(floor(vWp/uMud.w));                                                       // the grain
    if(g < smoothstep(-0.03, 0.2, edge)*0.92){
      float dry = clamp(hy*1.6 + 0.35 + (blob - 0.5), 0.0, 1.0);                             // wet and dark at the bottom, dried pale above
      base = uMudCol*mix(uMudB.z, 1.0, dry)*(0.82 + 0.36*hash3(floor(vWp/uMud.w) + 17.0));
    }
  }
  vec3 c = base*(vCol + vK*pl);
  c = uAdd>0.5 ? c*(1.0-vFog) : mix(c, uFogCol, vFog);
  c = clamp(c,0.0,1.0);
  c += (bayer(gl_FragCoord.xy)-0.5)/255.0;
  gl_FragColor = vec4(c, t.a);
}`;
