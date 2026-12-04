// GlobeScene — versão de Natal do globo da home acessanet.com.br.
//
// Este arquivo é uma cópia fiel do GlobeScene publicado no site (mesmas texturas, shaders, câmera,
// arcos, pulsos, rotação, intro e parallax do mouse; mesma API pública), com dois acréscimos:
//   1. gorro de Papai Noel no polo norte (fica no eixo, a Terra gira por baixo)
//   2. Papai Noel no trenó com 5 renas (Rudolph na frente) orbitando o globo, com rastro
//      nas mesmas cores dos arcos de dados.
// Tudo o que é de Natal está entre os marcadores  ── NATAL ──  e pode ser desligado com
// { christmas: false } nas opções.
// Versão sem Natal (backup): backups/GlobeScene.js.bak-20261204
import {
  TextureLoader, Clock, WebGLRenderer, SRGBColorSpace, NoColorSpace, LinearMipmapLinearFilter,
  Scene, PerspectiveCamera, Group, Mesh, SphereGeometry, ShaderMaterial, Color, AdditiveBlending,
  BackSide, TubeGeometry, RingGeometry, MeshBasicMaterial, Vector3, DoubleSide, CubicBezierCurve3,
  // ── NATAL ──
  MeshStandardMaterial, MeshPhysicalMaterial, CylinderGeometry, TorusGeometry, ConeGeometry,
  CapsuleGeometry, BoxGeometry, ExtrudeGeometry, Shape, CatmullRomCurve3, DirectionalLight,
  HemisphereLight, Matrix4, Quaternion, Euler, BufferGeometry, BufferAttribute, LineSegments, LineBasicMaterial,
  InstancedMesh, Vector2, DataTexture, RepeatWrapping, NearestFilter, LinearFilter, RGBAFormat,
} from 'three';

const R = 1, DEG = Math.PI / 180;
const HOME = { lat: -23.32, lon: -46.73 };
const CITIES = [
  { lat: 40.71, lon: -74 }, { lat: 38.72, lon: -9.14 }, { lat: 51.5, lon: -0.12 }, { lat: 25.76, lon: -80.19 },
  { lat: -34.6, lon: -58.38 }, { lat: -33.45, lon: -70.67 }, { lat: 4.71, lon: -74.07 }, { lat: -33.92, lon: 18.42 },
  { lat: 6.52, lon: 3.38 }, { lat: 40.4, lon: -3.7 }, { lat: -3.73, lon: -38.52 }, { lat: 34.05, lon: -118.24 },
  { lat: 19.43, lon: -99.13 }, { lat: 48.85, lon: 2.35 },
];
const LINKS = [[0, 2], [3, 6], [1, 8], [11, 12], [4, 5], [13, 9], [7, 8]];
const SUN = new Vector3(-0.75, 0.32, 0.58).normalize();
const UP = new Vector3(0, 1, 0);

function latLonToVec3(lat, lon, r = R) {
  const phi = (90 - lat) * DEG, theta = (lon + 180) * DEG;
  return new Vector3(-r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
}

function arcCurve(a, b) {
  const lift = 0.1 + 0.38 * (a.angleTo(b) / Math.PI);
  const p1 = a.clone().lerp(b, 0.25).normalize().multiplyScalar(R * (1 + lift));
  const p2 = a.clone().lerp(b, 0.75).normalize().multiplyScalar(R * (1 + lift));
  return new CubicBezierCurve3(a, p1, p2, b);
}

const VERT = `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vUv = uv;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vec4 w = modelMatrix * vec4(position, 1.0);
    vPosW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
const EARTH_FRAG = `
  uniform sampler2D uDay;
  uniform sampler2D uNight;
  uniform sampler2D uWater;
  uniform vec3 uSun;
  uniform vec3 uAtmo;
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vPosW);
    float sunDot = dot(N, uSun);
    float dayMix = smoothstep(-0.18, 0.22, sunDot);

    vec3 day = texture2D(uDay, vUv).rgb;
    vec3 night = texture2D(uNight, vUv).rgb;
    float water = texture2D(uWater, vUv).r;

    // Dia: difuso com piso (nunca fica chapado preto)
    vec3 dayCol = day * (0.16 + 1.08 * max(sunDot, 0.0));
    // Noite: luzes das cidades em tom âmbar
    vec3 nightCol = night * vec3(1.0, 0.82, 0.55) * 1.8 + vec3(0.004, 0.008, 0.02);
    vec3 col = mix(nightCol, dayCol, dayMix);

    // Reflexo do sol só nos oceanos
    vec3 H = normalize(uSun + V);
    float spec = pow(max(dot(N, H), 0.0), 900.0) * water * dayMix;
    col += vec3(0.8, 0.9, 1.0) * spec * 0.35;

    // Brilho atmosférico na borda (fresnel), mais forte no lado iluminado
    float fres = pow(1.0 - max(dot(N, V), 0.0), 2.6);
    col = mix(col, uAtmo, fres * (0.2 + 0.6 * dayMix));

    // Terminador levemente alaranjado (pôr do sol)
    float dusk = smoothstep(-0.05, 0.12, sunDot) * (1.0 - smoothstep(0.12, 0.35, sunDot));
    col += vec3(0.35, 0.14, 0.04) * dusk * 0.07;

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;
const HALO_FRAG = `
  uniform vec3 uColor;
  uniform vec3 uSun;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vPosW);
    // c = 0 na borda externa do halo, ~0.47 rente ao limbo da Terra
    float c = clamp(-dot(N, V), 0.0, 1.0);
    float rim = pow(smoothstep(0.0, 0.47, c), 1.6);
    float lit = 0.25 + 0.75 * smoothstep(-0.35, 0.6, dot(N, uSun));
    float a = rim * lit;
    gl_FragColor = vec4(uColor * a * 1.4, a);
    #include <colorspace_fragment>
  }
`;
const ARC_VERT = `
  varying float vProg;
  void main() {
    vProg = uv.x;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const ARC_FRAG = `
  uniform float uHead;
  uniform float uTrail;
  uniform vec3 uColor;
  uniform vec3 uHot;
  uniform float uBase;
  varying float vProg;
  void main() {
    float behind = uHead - vProg;
    float trail = behind >= 0.0 ? 1.0 - behind / uTrail : 0.0;
    trail = pow(clamp(trail, 0.0, 1.0), 2.2);
    float head = 1.0 - smoothstep(0.0, 0.02, abs(behind));
    vec3 col = mix(uColor, uHot, trail * trail + head);
    float a = max(uBase, trail * 0.95 + head);
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }
`;

function load(loader, url) { return new Promise((res, rej) => loader.load(url, res, undefined, rej)); }

// ───────────────────────────── NATAL ─────────────────────────────
// Rastro do trenó: mesmo desenho dos arcos (uColor → uHot), mas num tubo fechado em volta do globo.
const SLEIGH_TRAIL_FRAG = `
  uniform float uHead;
  uniform float uTrail;
  uniform vec3 uColor;
  uniform vec3 uHot;
  varying float vProg;
  void main() {
    float behind = fract(uHead - vProg);
    float trail = pow(clamp(1.0 - behind / uTrail, 0.0, 1.0), 2.2);
    float head = 1.0 - smoothstep(0.0, 0.006, behind);
    vec3 col = mix(uColor, uHot, trail * trail + head);
    float a = trail * 0.95 + head;
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }
`;
const V3 = (x, y, z) => new Vector3(x, y, z);
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function furry(geo, amt, seed) {
  const p = geo.attributes.position, n = geo.attributes.normal, r = mulberry32(seed);
  const O = Array.from({ length: 10 }, () => [r() * 6.28, r() * 6.28, r() * 6.28, 8 + r() * 30]);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let d = 0; for (const [a, b, c, f] of O) d += Math.sin(x * f + a) * Math.sin(y * f + b) * Math.sin(z * f + c) * 8 / f;
    p.setXYZ(i, x + n.getX(i) * d * amt, y + n.getY(i) * d * amt, z + n.getZ(i) * d * amt);
  }
  geo.computeVertexNormals(); return geo;
}

// Mapa de normais de tecido (feltro): milhares de fibras curtas em direções aleatórias.
function fabricNormalMap() {
  const S = 512, h = new Float32Array(S * S), r = mulberry32(21);
  for (let f = 0; f < 14000; f++) {
    let x = r() * S, y = r() * S; const a = r() * Math.PI * 2, len = 5 + r() * 14, dx = Math.cos(a), dy = Math.sin(a), amp = 0.4 + r() * 0.6;
    for (let k = 0; k < len; k++) { const i = ((Math.floor(y) % S + S) % S) * S + ((Math.floor(x) % S + S) % S); h[i] += amp * Math.sin(Math.PI * k / len); x += dx; y += dy; }
  }
  const d = new Uint8Array(S * S * 4), at = (x, y) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * 0.9, ny = (at(x, y - 1) - at(x, y + 1)) * 0.9, l = Math.hypot(nx, ny, 1), i = (y * S + x) * 4;
    d[i] = (nx / l * 0.5 + 0.5) * 255; d[i + 1] = (ny / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  const t = new DataTexture(d, S, S, RGBAFormat); t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter; t.needsUpdate = true; return t;
}
// Textura de fios: cada texel é um fio, com comprimento aleatório (0 = sem fio).
let STRANDS = null;
function strandTexture() {
  if (STRANDS) return STRANDS;
  const S = 256, d = new Uint8Array(S * S * 4), r = mulberry32(33);
  for (let i = 0; i < S * S; i++) { const v = r() < 0.82 ? (0.35 + 0.65 * r()) : 0; d[i * 4] = v * 255; d[i * 4 + 1] = r() * 255; d[i * 4 + 3] = 255; }
  STRANDS = new DataTexture(d, S, S, RGBAFormat); STRANDS.wrapS = STRANDS.wrapT = RepeatWrapping;
  STRANDS.magFilter = STRANDS.minFilter = NearestFilter; STRANDS.needsUpdate = true; return STRANDS;
}
const FUR_VERT = `
  uniform float uLayers, uLen, uGrav;
  varying vec2 vUv; varying float vH; varying vec3 vN, vW;
  void main() {
    float h = (float(gl_InstanceID) + 1.0) / uLayers;
    vec4 w = modelMatrix * vec4(position + normal * uLen * h, 1.0);
    vec3 nW = normalize(mat3(modelMatrix) * normal);
    w.xyz += vec3(0.0, -1.0, 0.0) * uGrav * uLen * h * h * length(modelMatrix[0].xyz);
    vUv = uv; vH = h; vN = nW; vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
const FUR_FRAG = `
  uniform sampler2D uStrands; uniform vec2 uScale; uniform vec3 uBase, uTip, uSun; uniform float uSparse;
  varying vec2 vUv; varying float vH; varying vec3 vN, vW;
  void main() {
    vec2 st = vUv * uScale;
    vec4 s = texture2D(uStrands, st);
    float len = s.r * (1.0 - uSparse * step(0.5, s.g));
    vec2 f = fract(st * 256.0) - 0.5;
    float thick = 1.0 - vH / max(len, 0.001);
    vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
    if (len < vH || length(f) > 0.5 * thick + 0.08) discard;
    // tecido: fiapos só aparecem no contorno, a face mostra a trama lisa do feltro
    if (uSparse > 0.5 && abs(dot(N, V)) > 0.3) discard;
    float diff = 0.42 + 0.58 * max(dot(N, uSun), 0.0);
    float ao = mix(0.45, 1.0, vH);
    float rim = pow(1.0 - abs(dot(N, V)), 2.5);
    vec3 col = mix(uBase, uTip, vH) * diff * ao + uTip * rim * 0.3 * vH;
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;
function furShells(geo, { layers, len, base, tip, scale, grav = 0.5, sparse = false }) {
  const mat = new ShaderMaterial({
    vertexShader: FUR_VERT, fragmentShader: FUR_FRAG,
    uniforms: { uStrands: { value: strandTexture() }, uLayers: { value: layers }, uLen: { value: len }, uGrav: { value: grav },
      uScale: { value: new Vector2(...scale) }, uBase: { value: new Color(base) }, uTip: { value: new Color(tip) }, uSun: { value: SUN }, uSparse: { value: sparse ? 1 : 0 } },
  });
  const m = new InstancedMesh(geo, mat, layers); m.frustumCulled = false; return m;
}

function buildChristmas(lite) {
  const M = {
    velvet: new MeshPhysicalMaterial({ color: 0xb30f1b, roughness: 0.9, sheen: 1, sheenColor: new Color(0xff6a6a), sheenRoughness: 0.35 }),
    fur: new MeshPhysicalMaterial({ color: 0xffffff, roughness: 1, sheen: 1, sheenColor: new Color(0xdde9ff), emissive: 0x2a3d63, emissiveIntensity: 0.6 }),
    deer: new MeshStandardMaterial({ color: 0x8a5634, roughness: 0.8 }),
    deerL: new MeshStandardMaterial({ color: 0xd9b48a, roughness: 0.85 }),
    antler: new MeshStandardMaterial({ color: 0xe8d6b5, roughness: 0.6 }),
    dark: new MeshStandardMaterial({ color: 0x1b1210, roughness: 0.5 }),
    sleigh: new MeshPhysicalMaterial({ color: 0xc0121e, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 }),
    runner: new MeshStandardMaterial({ color: 0xcfe2ff, metalness: 0.9, roughness: 0.25 }),
    red: new MeshPhysicalMaterial({ color: 0xc8141f, roughness: 0.6, sheen: 1, sheenColor: new Color(0xff8080) }),
    white: new MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, emissive: 0x1a2a48, emissiveIntensity: 0.3 }),
    skin: new MeshStandardMaterial({ color: 0xf0c3a0, roughness: 0.7 }),
    sack: new MeshPhysicalMaterial({ color: 0x0b5bd6, roughness: 0.7, sheen: 1, sheenColor: new Color(0x6fc8ff) }),
    harness: new MeshStandardMaterial({ color: 0x7a0f17, roughness: 0.5 }),
    gold: new MeshStandardMaterial({ color: 0xffd27a, metalness: 0.9, roughness: 0.25 }),
    nose: new MeshBasicMaterial({ color: 0xff2a1a }),
  };
  const mesh = (geo, mat, x = 0, y = 0, z = 0, parent) => { const m = new Mesh(geo, mat); m.position.set(x, y, z); parent && parent.add(m); return m; };
  const tube = (pts, r, mat, parent) => mesh(new TubeGeometry(new CatmullRomCurve3(pts.map(p => V3(...p))), 12, r, 6), mat, 0, 0, 0, parent);
  const group = new Group();

  // luz só para os objetos de Natal (os shaders do globo ignoram luzes)
  group.add(new HemisphereLight(0xaecdff, 0x0b1630, 0.9));
  const key = new DirectionalLight(0xfff0de, 2.6); key.position.copy(SUN).multiplyScalar(6); group.add(key);
  const rim = new DirectionalLight(0x5aa8ff, 1.6); rim.position.set(4, 1.5, -4); group.add(rim);

  // ── gorro no polo norte: vai no grupo do globo, então gira junto com a Terra ──
  const hat = new Group(); hat.position.set(0, 0.915, 0); hat.scale.setScalar(0.8);
  const hatTilt = new Group(); hatTilt.rotation.set(0.08, 0, -0.10); hat.add(hatTilt);
  const trimGeo = furry(new TorusGeometry(0.50, 0.075, 24, 120), 0.01, 5);
  const trim = mesh(trimGeo, M.fur, 0, 0.02, 0, hatTilt); trim.rotation.x = Math.PI / 2;
  const HAT_H = 0.54, HAT_R = 0.47;
  const coneGeo = new CylinderGeometry(0.015, HAT_R, HAT_H, 72, 48, true); coneGeo.translate(0, HAT_H / 2, 0);
  const rest = coneGeo.attributes.position.array.slice();
  M.velvet.normalMap = fabricNormalMap(); M.velvet.normalMap.repeat.set(5, 1); M.velvet.normalScale.set(1.1, 1.1);
  mesh(coneGeo, M.velvet, 0, 0, 0, hatTilt);
  const pomGeo = furry(new SphereGeometry(0.062, 40, 28), 0.012, 9);
  const pom = mesh(pomGeo, M.fur, 0, 0, 0, hatTilt);
  const e = new Euler(), rad = V3(0, 0, 0), dir = V3(0, 0, 0), nrm = V3(0, 0, 0);
  // dobra o cone ao longo de uma linha central curva: a ponta tomba para o lado
  const bendHat = (az, ax) => {
    const NS = 48, cs = [], qs = [];
    const c = V3(0, 0.04, 0);
    for (let k = 0; k <= NS; k++) {
      const w = k / NS; e.set(ax * w * w, 0, az * w * w); const q = new Quaternion().setFromEuler(e);
      cs.push(c.clone()); qs.push(q); c.add(V3(0, HAT_H / NS, 0).applyQuaternion(q));
    }
    const P = coneGeo.attributes.position, N = coneGeo.attributes.normal;
    for (let i = 0; i < P.count; i++) {
      const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2];
      const w = Math.min(1, Math.max(0, y / HAT_H)), k = Math.round(w * NS), rl = Math.hypot(x, z) || 1;
      const r = HAT_R * Math.pow(1 - w, 0.92) + 0.015 * w;
      rad.set(x / rl, 0, z / rl).applyQuaternion(qs[k]); dir.set(0, 1, 0).applyQuaternion(qs[k]);
      const p = cs[k].clone().addScaledVector(rad, r); P.setXYZ(i, p.x, p.y, p.z);
      nrm.copy(rad).addScaledVector(dir, HAT_R * 0.92 / HAT_H).normalize(); N.setXYZ(i, nrm.x, nrm.y, nrm.z);
    }
    P.needsUpdate = true; N.needsUpdate = true; coneGeo.computeBoundingSphere();
    dir.set(0, 1, 0).applyQuaternion(qs[NS]); pom.position.copy(cs[NS]).addScaledVector(dir, 0.045);
  };
  bendHat(1.3, 0.3);
  // pelo: camadas de fios por cima da faixa, do pompom e (fiapos curtos) do tecido vermelho
  const L = lite ? 0.5 : 1;
  trim.add(furShells(trimGeo, { layers: Math.round(24 * L), len: 0.045, base: 0xd7deea, tip: 0xffffff, scale: [2.0, 0.36], grav: 0.55 }));
  pom.add(furShells(pomGeo, { layers: Math.round(22 * L), len: 0.04, base: 0xd7deea, tip: 0xffffff, scale: [0.34, 0.17], grav: 0.4 }));

  // ── renas ──
  // ── renas realistas ──
  // Modelo em escala "real" (≈1,9 de focinho a cauda, cascos em y=0) e depois reduzido.
  // Corpo, pescoço e cabeça são uma peça só, gerada por seções elípticas ao longo do eixo z.
  const lin2 = c => Math.pow(c, 2.2);
  const mixc = (a, b, k) => a.map((v, i) => v + (b[i] - v) * Math.min(1, Math.max(0, k)));
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // [z, topo, base, meia-largura]
  const BODY = [
    [-0.86, 0.99, 0.95, 0.02], [-0.82, 1.03, 0.86, 0.10], [-0.74, 1.07, 0.70, 0.17], [-0.58, 1.11, 0.62, 0.22],
    [-0.34, 1.09, 0.60, 0.245], [-0.08, 1.09, 0.58, 0.26], [0.16, 1.13, 0.57, 0.245], [0.32, 1.19, 0.62, 0.215],
    [0.44, 1.27, 0.72, 0.185], [0.54, 1.39, 0.86, 0.16], [0.62, 1.52, 1.04, 0.14], [0.69, 1.62, 1.24, 0.125],
    [0.77, 1.68, 1.38, 0.115], [0.86, 1.67, 1.40, 0.10], [0.95, 1.63, 1.41, 0.088], [1.02, 1.585, 1.42, 0.075],
    [1.065, 1.55, 1.43, 0.055], [1.09, 1.52, 1.45, 0.02],
  ];
  const cat = (p0, p1, p2, p3, t) => 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  const bodyGeo = (() => {
    const RS = lite ? 20 : 32, NS = lite ? 60 : 110, n = BODY.length, pos = [], col = [], idx = [];
    const st = k => BODY[Math.min(n - 1, Math.max(0, k))];
    for (let i = 0; i <= NS; i++) {
      const f = i / NS * (n - 1), k = Math.min(n - 2, Math.floor(f)), t = f - k;
      const v = [0, 1, 2, 3].map(c => cat(st(k - 1)[c], st(k)[c], st(k + 1)[c], st(k + 2)[c], t));
      const [z, top, bot, w] = v, cy = (top + bot) / 2, h = (top - bot) / 2;
      for (let j = 0; j < RS; j++) {
        const a = j / RS * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const x = w * Math.sign(ca) * Math.pow(Math.abs(ca), 0.85), y = cy + h * Math.sign(sa) * Math.pow(Math.abs(sa), 0.85);
        pos.push(x, y, z);
        const vv = (y - bot) / Math.max(1e-3, top - bot);
        let c = [0.42, 0.29, 0.19];
        c = mixc(c, [0.30, 0.20, 0.13], sm(0.5, 1.0, vv));                                   // dorso escuro
        c = mixc(c, [0.80, 0.73, 0.62], (1 - sm(0.05, 0.4, vv)) * (1 - sm(0.3, 0.45, z)));      // barriga clara
        c = mixc(c, [0.86, 0.83, 0.76], sm(0.36, 0.5, z) * (1 - sm(0.72, 0.8, z)) * (0.55 + 0.45 * (1 - vv)));  // pescoço/"capa" clara
        c = mixc(c, [0.90, 0.88, 0.83], sm(-0.62, -0.78, z) * (1 - 0.6 * vv));                // mancha branca da anca
        c = mixc(c, [0.38, 0.30, 0.23], sm(0.76, 0.82, z));                                   // rosto
        c = mixc(c, [0.16, 0.12, 0.09], sm(0.98, 1.06, z));                                   // focinho
        col.push(...c.map(lin2));
      }
    }
    for (let i = 0; i < NS; i++) for (let j = 0; j < RS; j++) {
      const a = i * RS + j, b = i * RS + (j + 1) % RS, c = (i + 1) * RS + j, d = (i + 1) * RS + (j + 1) % RS;
      idx.push(a, b, c, b, d, c);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
    g.setIndex(idx); g.computeVertexNormals(); return g;
  })();
  M.coat = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.92, sheen: 0.35, sheenColor: new Color(0xb08a66), sheenRoughness: 0.8 });
  M.legUp = new MeshPhysicalMaterial({ color: 0x6b4a31, roughness: 0.92, sheen: 0.35, sheenColor: new Color(0xb08a66), sheenRoughness: 0.8 });
  M.legLow = new MeshStandardMaterial({ color: 0x2c1f16, roughness: 0.8 });
  M.sock = new MeshStandardMaterial({ color: 0xd9d1c2, roughness: 0.9 });
  M.hoof = new MeshStandardMaterial({ color: 0x141010, roughness: 0.45 });
  M.velvetAntler = new MeshStandardMaterial({ color: 0x6b5643, roughness: 0.75 });
  M.eye = new MeshPhysicalMaterial({ color: 0x050403, roughness: 0.15, clearcoat: 1 });
  // tubo afinando de r0 a r1 (galhada)
  const taper = (pts, r0, r1, parent, seg = 14) => {
    const curve = new CatmullRomCurve3(pts.map(q => V3(...q)));
    const geo = new TubeGeometry(curve, seg, 1, lite ? 5 : 7, false), P = geo.attributes.position, RD = (lite ? 5 : 7) + 1;
    for (let i = 0; i <= seg; i++) {
      const c = curve.getPointAt(i / seg), r = r0 + (r1 - r0) * Math.pow(i / seg, 0.8);
      for (let j = 0; j < RD; j++) { const k = i * RD + j; P.setXYZ(k, c.x + (P.getX(k) - c.x) * r, c.y + (P.getY(k) - c.y) * r, c.z + (P.getZ(k) - c.z) * r); }
    }
    P.needsUpdate = true; const m = new Mesh(geo, M.velvetAntler); parent.add(m);
    const tip = new Mesh(new SphereGeometry(r1, 6, 4), M.velvetAntler); tip.position.copy(curve.getPointAt(1)); parent.add(tip);
    return m;
  };
  const DEER_S = 0.105;
  function reindeer(rudolph) {
    const g = new Group(), body = new Group(); g.add(body);
    const model = new Group(); model.scale.setScalar(DEER_S); model.position.set(0, -0.86 * DEER_S, -0.1 * DEER_S); body.add(model);
    mesh(bodyGeo, M.coat, 0, 0, 0, model);
    const head = new Group(); model.add(head);
    // olhos, orelhas, nariz
    for (const s of [-1, 1]) {
      mesh(new SphereGeometry(0.017, 12, 8), M.eye, s * 0.083, 1.59, 0.85, head);
      const ear = mesh(new SphereGeometry(0.06, 12, 8), M.legUp, s * 0.12, 1.64, 0.75, head);
      ear.scale.set(0.3, 0.55, 1.15); ear.rotation.set(-0.3, s * 1.2, s * 0.35);
    }
    const nose = mesh(new SphereGeometry(rudolph ? 0.05 : 0.04, 14, 10), rudolph ? M.nose : M.hoof, 0, 1.49, 1.085, head);
    // galhada: galho principal em C, "pá" sobre o focinho, pontas no alto
    for (const s of [-1, 1]) {
      taper([[s * 0.05, 1.64, 0.73], [s * 0.12, 1.82, 0.64], [s * 0.20, 2.02, 0.56], [s * 0.24, 2.18, 0.60], [s * 0.21, 2.30, 0.71]], 0.0406, 0.0126, head, 18);
      taper([[s * 0.07, 1.70, 0.70], [s * 0.06, 1.73, 0.82], [s * 0.035, 1.68, 0.93]], 0.0232, 0.0084, head);          // pá (brow tine)
      const pala = mesh(new SphereGeometry(0.05, 10, 6), M.velvetAntler, s * 0.04, 1.69, 0.92, head); pala.scale.set(0.25, 0.9, 0.7);
      taper([[s * 0.14, 1.88, 0.62], [s * 0.17, 1.94, 0.74], [s * 0.16, 1.97, 0.80]], 0.0188, 0.0070, head);           // bez
      taper([[s * 0.20, 2.02, 0.56], [s * 0.27, 2.08, 0.47], [s * 0.30, 2.12, 0.42]], 0.0174, 0.0070, head);           // ponta para trás
      taper([[s * 0.235, 2.16, 0.60], [s * 0.30, 2.26, 0.58], [s * 0.33, 2.32, 0.56]], 0.0159, 0.0056, head);
      taper([[s * 0.225, 2.24, 0.66], [s * 0.26, 2.36, 0.68]], 0.0130, 0.0056, head);
      taper([[s * 0.21, 2.30, 0.71], [s * 0.20, 2.36, 0.80]], 0.0116, 0.0042, head);
    }
    // cauda
    mesh(new SphereGeometry(0.06, 10, 8), M.sock, 0, 1.0, -0.87, model).scale.set(0.8, 1.1, 0.6);
    // arreio: cinta no peito, coleira com guizo
    const girth = mesh(new TorusGeometry(1, 0.06, 8, 40), M.harness, 0, 0.845, 0.12, model); girth.scale.set(0.252, 0.284, 0.5);
    const collar = mesh(new TorusGeometry(1, 0.08, 8, 32), M.harness, 0, 1.1, 0.50, model); collar.scale.set(0.165, 0.235, 0.5); collar.rotation.x = -0.6;
    mesh(new SphereGeometry(0.04, 12, 10), M.gold, 0, 0.88, 0.585, model);
    // pernas articuladas
    const legs = [];
    const leg = (x, y, z, front, ph) => {
      const hip = new Group(); hip.position.set(x, y, z); model.add(hip);
      const L1 = front ? 0.36 : 0.40, L2 = front ? 0.30 : 0.34;
      if (front) { const sh = mesh(new SphereGeometry(0.1, 14, 10), M.legUp, 0, 0.02, 0.0, hip); sh.scale.set(0.6, 1.4, 0.95); }
      else { const th = mesh(new SphereGeometry(0.13, 16, 12), M.legUp, 0, 0.0, -0.02, hip); th.scale.set(0.6, 1.4, 1.1); }
      mesh(new CylinderGeometry(front ? 0.07 : 0.075, 0.042, L1, 12), M.legUp, 0, -L1 / 2, 0, hip);
      const knee = new Group(); knee.position.y = -L1; hip.add(knee);
      mesh(new SphereGeometry(0.043, 10, 8), M.legLow, 0, 0, 0, knee);
      mesh(new CylinderGeometry(0.034, 0.028, L2, 10), M.legLow, 0, -L2 / 2, 0, knee);
      mesh(new CylinderGeometry(0.034, 0.036, 0.07, 10), M.sock, 0, -L2 - 0.02, 0, knee);
      const hoof = mesh(new CylinderGeometry(0.036, 0.046, 0.05, 12), M.hoof, 0, -L2 - 0.075, 0.01, knee); hoof.scale.set(1.1, 1, 1.25);
      legs.push({ hip, knee, ph, front });
    };
    leg(-0.13, 0.80, 0.28, true, 0); leg(0.13, 0.80, 0.28, true, 0.35);
    leg(-0.15, 0.84, -0.52, false, 0.15); leg(0.15, 0.84, -0.52, false, 0.5);
    return { g, body, head, legs, nose };
  }

  // ── trenó com Papai Noel ──
  function sleigh() {
    const g = new Group();
    const sh = new Shape();
    sh.moveTo(-0.115, 0.018); sh.lineTo(0.07, 0.018); sh.quadraticCurveTo(0.135, 0.02, 0.125, 0.085); sh.lineTo(0.098, 0.085);
    sh.quadraticCurveTo(0.098, 0.052, 0.055, 0.05); sh.lineTo(-0.045, 0.05); sh.lineTo(-0.07, 0.115); sh.quadraticCurveTo(-0.125, 0.125, -0.115, 0.018);
    const geo = new ExtrudeGeometry(sh, { depth: 0.095, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 3, curveSegments: 16 });
    geo.rotateY(-Math.PI / 2); geo.translate(0.0475, 0, 0);
    mesh(geo, M.sleigh, 0, 0, 0, g);
    mesh(new BoxGeometry(0.108, 0.006, 0.17), M.gold, 0, 0.044, -0.022, g);
    for (const s of [-1, 1]) {
      tube([[s * 0.04, -0.012, -0.13], [s * 0.04, -0.016, 0.0], [s * 0.04, -0.012, 0.11], [s * 0.04, 0.012, 0.155], [s * 0.04, 0.04, 0.15]], 0.0055, M.runner, g);
      for (const z of [-0.07, 0.05]) mesh(new CylinderGeometry(0.004, 0.004, 0.035, 6), M.runner, s * 0.04, 0.002, z, g);
    }
    const santa = new Group(); santa.position.set(0, 0.05, -0.035); g.add(santa);
    mesh(new SphereGeometry(0.045, 20, 16), M.red, 0, 0.03, 0, santa).scale.set(1, 1.08, 0.92);
    mesh(new TorusGeometry(0.043, 0.006, 8, 28), M.dark, 0, 0.022, 0, santa).rotation.x = Math.PI / 2;
    mesh(new BoxGeometry(0.014, 0.012, 0.004), M.gold, 0, 0.022, 0.045, santa);
    mesh(new SphereGeometry(0.024, 18, 14), M.skin, 0, 0.088, 0.004, santa);
    mesh(new SphereGeometry(0.024, 18, 14), M.white, 0, 0.074, 0.014, santa).scale.set(1.05, 1.15, 0.75);
    mesh(new SphereGeometry(0.006, 10, 8), M.skin, 0, 0.088, 0.027, santa);
    for (const s of [-1, 1]) mesh(new SphereGeometry(0.0032, 8, 6), M.dark, s * 0.009, 0.096, 0.022, santa);
    const shat = new Group(); shat.position.set(0, 0.104, 0); shat.rotation.set(-0.5, 0, 0.25); santa.add(shat);
    mesh(new ConeGeometry(0.022, 0.05, 16), M.red, 0, 0.022, 0, shat);
    mesh(new TorusGeometry(0.021, 0.006, 8, 20), M.white, 0, 0, 0, shat).rotation.x = Math.PI / 2;
    mesh(new SphereGeometry(0.008, 10, 8), M.white, 0, 0.05, 0, shat);
    const armL = new Group(); armL.position.set(-0.04, 0.055, 0); santa.add(armL);
    mesh(new CylinderGeometry(0.009, 0.008, 0.05, 8), M.red, 0, -0.02, 0.012, armL).rotation.x = 1.0;
    const armR = new Group(); armR.position.set(0.04, 0.06, 0); santa.add(armR);
    mesh(new CylinderGeometry(0.009, 0.008, 0.05, 8), M.red, 0, 0.025, 0, armR);
    mesh(new SphereGeometry(0.009, 10, 8), M.dark, 0, 0.052, 0, armR);
    mesh(new SphereGeometry(0.048, 18, 14), M.sack, 0, 0.1, -0.08, g).scale.set(1, 1.1, 0.9);
    mesh(new BoxGeometry(0.03, 0.03, 0.03), M.sleigh, 0.02, 0.15, -0.075, g).rotation.set(0.3, 0.5, 0.1);
    mesh(new BoxGeometry(0.026, 0.026, 0.026), M.white, -0.022, 0.148, -0.09, g).rotation.set(-0.2, 0.3, 0.2);
    return { g, armR };
  }

  // órbita (no referencial inclinado do globo, não gira com a Terra)
  const ORB_R = 1.13, TILT_X = 0.30, TILT_Z = -0.12;
  const orbPts = [];
  for (let k = 0; k < 256; k++) {
    const a = k / 256 * Math.PI * 2;
    const p = V3(ORB_R * Math.cos(a), 0.14 * Math.sin(a + 0.8) + 0.04 * Math.sin(2 * a), ORB_R * Math.sin(a));
    orbPts.push(p.applyEuler(new Euler(TILT_X, 0, TILT_Z)));
  }
  const orbit = new CatmullRomCurve3(orbPts, true);
  const trailMat = new ShaderMaterial({
    vertexShader: ARC_VERT, fragmentShader: SLEIGH_TRAIL_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uHead: { value: 0 }, uTrail: { value: 0.22 }, uColor: { value: new Color('#4f9bff') }, uHot: { value: new Color('#d8f6ff') } },
  });
  group.add(new Mesh(new TubeGeometry(orbit, lite ? 256 : 512, 0.0042, lite ? 3 : 5, true), trailMat));

  const SCALE = 1.05, DEER_SCALE = 1.25;
  const sl = sleigh(); sl.g.scale.setScalar(SCALE); group.add(sl.g);
  const LOOP = orbit.getLength();
  const deer = [[0.17, -1], [0.17, 1], [0.33, -1], [0.33, 1], [0.49, 0]].map(([d, side], i) => {
    const r = reindeer(i === 4); r.g.scale.setScalar(DEER_SCALE); r.off = d / LOOP; r.side = side; group.add(r.g); return r;
  });
  const reinGeo = new BufferGeometry(); reinGeo.setAttribute('position', new BufferAttribute(new Float32Array(5 * 6), 3));
  const reins = new LineSegments(reinGeo, new LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.7 }));
  reins.frustumCulled = false; group.add(reins);

  const m4 = new Matrix4(), p = V3(0, 0, 0), tg = V3(0, 0, 0), side = V3(0, 0, 0), zero = V3(0, 0, 0), front = V3(0, 0, 0), chest = V3(0, 0, 0);
  const place = (obj, u, lateral, bob) => {
    u = ((u % 1) + 1) % 1;
    orbit.getPointAt(u, p); orbit.getTangentAt(u, tg);
    side.crossVectors(tg, UP).normalize();
    obj.position.copy(p).addScaledVector(side, lateral); obj.position.y += bob;
    m4.lookAt(tg, zero, UP); obj.quaternion.setFromRotationMatrix(m4); obj.rotateZ(-0.32);
  };

  const PERIOD = 14;         // segundos por volta
  const update = (t) => {
    // gorro: tomba para o lado e balança de leve
    hatTilt.rotation.z = -0.10 + 0.025 * Math.sin(t * 0.7);
    hatTilt.rotation.x = 0.08 + 0.02 * Math.sin(t * 0.55);

    const u = t / PERIOD + 0.62;
    place(sl.g, u, 0, 0.005 * Math.sin(t * 7));
    sl.armR.rotation.set(-0.3, 0, -0.5 - 0.45 * Math.sin(t * 9));
    trailMat.uniforms.uHead.value = ((u - 0.004) % 1 + 1) % 1;
    sl.g.updateMatrix(); front.set(0, 0.07, 0.11).applyMatrix4(sl.g.matrix);
    const RP = reinGeo.attributes.position.array;
    deer.forEach((d, i) => {
      const gal = t * 9 + i * 0.9;    // galope de voo
      place(d.g, u + d.off, d.side * 0.06, 0.006 * Math.sin(gal * 2) + 0.004);
      d.body.rotation.x = -0.05 + 0.06 * Math.sin(gal + 0.6);
      for (const L of d.legs) {
        const ph = gal + L.ph * 2.0;
        if (L.front) { L.hip.rotation.x = -0.75 + 0.6 * Math.sin(ph); L.knee.rotation.x = 0.25 + 1.25 * (0.5 + 0.5 * Math.cos(ph)); }
        else { L.hip.rotation.x = 0.45 + 0.5 * Math.sin(ph + 2.4); L.knee.rotation.x = -(0.15 + 1.0 * (0.5 + 0.5 * Math.cos(ph + 2.4))); }
      }
      d.g.updateMatrix(); chest.set(0, 0.0, 0.04).applyMatrix4(d.g.matrix);
      RP.set([front.x, front.y, front.z, chest.x, chest.y, chest.z], i * 6);
    });
    reinGeo.attributes.position.needsUpdate = true;
    // nariz do Rudolph pulsa
    const k = 0.75 + 0.25 * Math.max(0, Math.sin(t * 3));
    M.nose.color.setRGB(1.0 * k + 0.25 * (1 - k), 0.16 * k, 0.1 * k);
  };
  update(0);
  return { group, hat, update };
}
// ─────────────────────────── fim NATAL ───────────────────────────

class GlobeScene {
  static async create(canvas, opts = {}) {
    const size = opts.tier === 'lite' ? '1k' : '2k', loader = new TextureLoader();
    const [day, night, water] = await Promise.all([
      load(loader, `/earth/day-${size}.webp`), load(loader, `/earth/night-${size}.webp`), load(loader, '/earth/water-1k.webp'),
    ]);
    return new GlobeScene(canvas, { ...opts, textures: { day, night, water } });
  }

  constructor(canvas, { tier = 'full', onReady, textures, lockDay = false, christmas = true }) {
    this.canvas = canvas;
    this.lockDay = lockDay;
    this.earthSun = SUN.clone();
    this.tier = tier;
    this.running = false;
    this.pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    this.clock = new Clock();
    const lite = tier === 'lite';
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, lite ? 1.25 : 1.75);
    this.renderer = new WebGLRenderer({ canvas, antialias: !lite, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setClearColor(0, 0);
    this.failed = false;
    this.renderer.debug.onShaderError = () => { this.failed = true; };
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    textures.day.colorSpace = SRGBColorSpace; textures.night.colorSpace = SRGBColorSpace; textures.water.colorSpace = NoColorSpace;
    for (const t of Object.values(textures)) { t.anisotropy = aniso; t.minFilter = LinearMipmapLinearFilter; }

    this.scene = new Scene();
    this.camera = new PerspectiveCamera(32, 1, 0.1, 100);
    this.camera.position.set(0, 0.2, 4.6);
    this.root = new Group();
    this.globe = new Group();
    this.root.add(this.globe);
    this.scene.add(this.root);

    const seg = lite ? 64 : 128;
    this.globe.add(new Mesh(new SphereGeometry(R, seg, seg), new ShaderMaterial({
      vertexShader: VERT, fragmentShader: EARTH_FRAG,
      uniforms: { uDay: { value: textures.day }, uNight: { value: textures.night }, uWater: { value: textures.water }, uSun: { value: this.earthSun }, uAtmo: { value: new Color('#5aa8ff') } },
    })));
    this.root.add(new Mesh(new SphereGeometry(R * 1.13, 64, 64), new ShaderMaterial({
      vertexShader: VERT, fragmentShader: HALO_FRAG, side: BackSide, transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { uColor: { value: new Color('#3b8cff') }, uSun: { value: SUN } },
    })));

    this.arcs = [];
    const home = latLonToVec3(HOME.lat, HOME.lon, R * 1.002);
    const cities = CITIES.map(c => latLonToVec3(c.lat, c.lon, R * 1.002));
    const pairs = cities.map(c => [home, c]);
    if (!lite) LINKS.forEach(([a, b]) => pairs.push([cities[a], cities[b]]));
    pairs.forEach(([a, b], i) => {
      const fromHome = i < cities.length;
      const mat = new ShaderMaterial({
        vertexShader: ARC_VERT, fragmentShader: ARC_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending,
        uniforms: { uHead: { value: 0 }, uTrail: { value: 0.4 }, uColor: { value: new Color(fromHome ? '#4f9bff' : '#2f6bff') }, uHot: { value: new Color('#d8f6ff') }, uBase: { value: fromHome ? 0.1 : 0.04 } },
      });
      const geo = new TubeGeometry(arcCurve(a, b), lite ? 48 : 96, fromHome ? 0.0042 : 0.0028, lite ? 3 : 5, false);
      this.globe.add(new Mesh(geo, mat));
      this.arcs.push({ mat, speed: 0.15 + Math.random() * 0.1, offset: Math.random() * 1.6 });
    });

    this.pulses = [];
    const ringGeo = new RingGeometry(0.6, 1, 40);
    const pulse = (pos, scale, color, delay) => {
      const mat = new MeshBasicMaterial({ color, transparent: true, side: DoubleSide, depthWrite: false, blending: AdditiveBlending });
      const m = new Mesh(ringGeo, mat);
      m.position.copy(pos.clone().multiplyScalar(1.003));
      m.lookAt(pos.clone().multiplyScalar(2));
      this.globe.add(m);
      this.pulses.push({ m, mat, scale, delay });
    };
    pulse(home, 0.055, '#8ae8ff', 0); pulse(home, 0.055, '#8ae8ff', 0.5);
    cities.forEach((c, i) => pulse(c, 0.018, '#8ae8ff', (i * 0.37) % 1));
    const dot = new Mesh(new SphereGeometry(0.011, 16, 16), new MeshBasicMaterial({ color: '#ffffff' }));
    dot.position.copy(home);
    this.globe.add(dot);

    // ── NATAL ──
    if (christmas) { this.xmas = buildChristmas(lite); this.root.add(this.xmas.group); this.globe.add(this.xmas.hat); }

    this.root.rotation.z = 23.4 * DEG * 0.6;
    this.root.rotation.x = -0.22;
    this.globe.rotation.y = -((HOME.lon + 180) * DEG) + Math.PI / 2 - 0.5;
    this.rot0 = this.globe.rotation.y;

    this.onResize = this.onResize.bind(this);
    this.tick = this.tick.bind(this);
    this.onPointer = this.onPointer.bind(this);
    this.ro = new ResizeObserver(this.onResize);
    this.ro.observe(canvas.parentElement);
    this.onResize();
    if (tier === 'full') window.addEventListener('pointermove', this.onPointer, { passive: true });
    this.intro = 0;
    this.renderer.compile(this.scene, this.camera);
    this.renderer.render(this.scene, this.camera);
    if (this.failed || this.renderer.getContext().isContextLost()) { this.dispose(); throw new Error('globe-shader'); }
    onReady?.();
  }

  onPointer(e) {
    this.pointer.tx = e.clientX / window.innerWidth * 2 - 1;
    this.pointer.ty = e.clientY / window.innerHeight * 2 - 1;
  }

  onResize() {
    const el = this.canvas.parentElement, w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.position.z = w / h < 0.9 ? 5.6 : 4.6;
    this.camera.updateProjectionMatrix();
    if (!this.running) this.renderer.render(this.scene, this.camera);
  }

  setVisible(v) { v ? this.start() : this.stop(); }
  start() { if (this.running) return; this.running = true; this.clock.getDelta(); this.raf = requestAnimationFrame(this.tick); }
  stop() { this.running = false; cancelAnimationFrame(this.raf); }

  tick() {
    if (!this.running) return;
    const dt = Math.min(this.clock.getDelta(), 0.05), t = this.clock.elapsedTime;
    this.intro = Math.min(1, this.intro + dt / 2.4);
    const k = 1 - Math.pow(1 - this.intro, 4);
    this.globe.rotation.y += dt * 0.06;
    if (this.lockDay) {
      this.earthSun.copy(SUN).applyQuaternion(this.root.quaternion.clone().invert())
        .applyAxisAngle(UP, this.globe.rotation.y - this.rot0).applyQuaternion(this.root.quaternion);
    }
    this.root.scale.setScalar(0.9 + 0.1 * k);
    const p = this.pointer;
    p.x += (p.tx - p.x) * 0.04; p.y += (p.ty - p.y) * 0.04;
    this.camera.position.x = Math.sin(t * 0.1) * 0.18 + p.x * 0.16;
    this.camera.position.y = 0.2 + Math.cos(t * 0.08) * 0.1 - p.y * 0.1 + (1 - k) * 0.5;
    this.camera.lookAt(0, 0, 0);
    for (const a of this.arcs) { const h = (t * a.speed + a.offset) % 1.8 / 1.8; a.mat.uniforms.uHead.value = h * 1.8 - 0.2; }
    for (const s of this.pulses) {
      const r = (t * 0.55 + s.delay) % 1;
      s.m.scale.setScalar(s.scale * (0.4 + r * 1.6));
      s.mat.opacity = (1 - r) * (s.scale > 0.04 ? 0.85 : 0.6);
    }
    this.xmas?.update(t);   // ── NATAL ──
    this.renderer.render(this.scene, this.camera);
    this.raf = requestAnimationFrame(this.tick);
  }

  dispose() {
    this.stop();
    this.ro?.disconnect();
    window.removeEventListener('pointermove', this.onPointer);
    this.scene?.traverse(o => {
      o.geometry?.dispose?.();
      if (o.material) { for (const u of Object.values(o.material.uniforms || {})) u.value?.dispose?.(); o.material.dispose?.(); }
    });
    this.renderer.dispose();
  }
}

export { GlobeScene, latLonToVec3 };
