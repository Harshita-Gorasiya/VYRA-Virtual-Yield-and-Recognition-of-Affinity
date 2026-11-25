/* PINNACLE home hero: a rotatable glass molecular sphere refracting the headline.
   Layout and refraction pipeline adapted from frontend/pdb.html; the geodesic bead-and-rod
   structure follows frontend/glass_molecular_sphere.html, rebuilt as real 3D glass.
   Purely decorative. Exposes window.PGlassHero = { mount(sectionEl, opts), unmount() } and fires
   "pglasshero:ready" once loaded, because this ES module can finish loading after the first route. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const DEFAULT_HEADLINE = ['Predict', 'Binding', 'Affinity'];
const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let gl = null;          // lazily created renderer + scenes, reused across mounts
let host = null;        // currently mounted <section>
let raf = 0, ro = null, headline = DEFAULT_HEADLINE;
let W = 1, H = 1, DPR = 1;

/* ---------------------------------------------------------------- shaders */
const glassVertex = /* glsl */`
  varying vec3 vNormal;
  varying vec3 vEye;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vec4 mvPos = viewMatrix * worldPos;
    gl_Position = projectionMatrix * mvPos;
    vNormal = normalize(normalMatrix * normal);
    vEye = normalize(mvPos.xyz);
  }
`;
const glassFragment = /* glsl */`
  uniform sampler2D uTexture;
  uniform vec2 uResolution;
  uniform float uIorR, uIorY, uIorG, uIorC, uIorB, uIorP;
  uniform float uRefractPower, uChromatic, uSaturation, uShininess, uDiffuseness, uFresnelPower, uBackside;
  uniform vec3 uLight;
  uniform vec3 uTint;
  varying vec3 vNormal;
  varying vec3 vEye;
  #define LOOP 16
  vec3 sat(vec3 rgb, float adj) { const vec3 W = vec3(0.2125, 0.7154, 0.0721); return mix(vec3(dot(rgb, W)), rgb, adj); }
  float specular(vec3 light, float shininess, float diffuseness, vec3 n, vec3 eye) {
    vec3 l = normalize(-light); vec3 h = normalize(eye + l);
    return pow(max(dot(n, h), 0.0), shininess) + max(0.0, dot(n, l)) * diffuseness;
  }
  float fresnel(vec3 eye, vec3 n, float power) { return pow(1.0 + dot(eye, n), power); }
  vec3 tex(vec2 uv) { return texture2D(uTexture, uv).rgb; }
  void main() {
    vec2 uv = gl_FragCoord.xy / uResolution;
    vec3 n = normalize(vNormal);
    if (uBackside > 0.5) n = -n;   // three.js flips winding for BackSide
    vec3 eye = normalize(vEye);
    vec3 color = vec3(0.0);
    for (int i = 0; i < LOOP; i++) {
      float slide = float(i) / float(LOOP) * 0.045;
      vec3 rR = refract(eye, n, 1.0 / uIorR), rY = refract(eye, n, 1.0 / uIorY), rG = refract(eye, n, 1.0 / uIorG);
      vec3 rC = refract(eye, n, 1.0 / uIorC), rB = refract(eye, n, 1.0 / uIorB), rP = refract(eye, n, 1.0 / uIorP);
      float r = tex(uv + rR.xy * (uRefractPower + slide) * uChromatic).x * 0.5;
      vec3 ty = tex(uv + rY.xy * (uRefractPower + slide) * uChromatic);
      float y = (ty.x * 2.0 + ty.y * 2.0 - ty.z) / 6.0;
      float g = tex(uv + rG.xy * (uRefractPower + slide * 2.0) * uChromatic).y * 0.5;
      vec3 tc = tex(uv + rC.xy * (uRefractPower + slide * 2.5) * uChromatic);
      float c = (tc.y * 2.0 + tc.z * 2.0 - tc.x) / 6.0;
      float b = tex(uv + rB.xy * (uRefractPower + slide * 3.0) * uChromatic).z * 0.5;
      vec3 tp = tex(uv + rP.xy * (uRefractPower + slide) * uChromatic);
      float p = (tp.z * 2.0 + tp.x * 2.0 - tp.y) / 6.0;
      color += vec3(r + (2.0 * p + 2.0 * y - c) / 3.0, g + (2.0 * y + 2.0 * c - p) / 3.0, b + (2.0 * c + 2.0 * p - y) / 3.0);
    }
    color /= float(LOOP);
    color = sat(color, uSaturation);
    color *= uTint;                                   // subtle blue/cyan glass body
    float back = uBackside > 0.5 ? 1.0 : 0.0;
    // fake studio environment: soft sky gradient + a bright softbox strip, seen in the reflection
    vec3 rd = reflect(eye, n);
    vec3 env = mix(vec3(0.02, 0.05, 0.08), vec3(0.55, 0.82, 1.0), smoothstep(-0.2, 0.9, rd.y)) * 0.22;
    env += vec3(1.0) * smoothstep(0.86, 0.97, rd.y) * smoothstep(0.7, 0.2, abs(rd.x)) * 0.9;
    float f = fresnel(eye, n, uFresnelPower);
    color += env * mix(0.35, 1.0, f) * (1.0 - back * 0.7);
    float spec = specular(uLight, uShininess, uDiffuseness, n, -eye);
    spec += specular(vec3(1.0, 1.0, -1.0), uShininess * 0.6, uDiffuseness * 0.5, n, -eye) * 0.6;
    color += spec * (back > 0.5 ? 0.35 : 1.0);
    color = mix(color, vec3(0.78, 0.95, 1.0), f * (back > 0.5 ? 0.25 : 0.55));   // cyan rim light
    color += vec3(0.004, 0.006, 0.009);
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;
const glassUniforms = () => ({
  uTexture: { value: null }, uResolution: { value: new THREE.Vector2() },
  uIorR: { value: 1.15 }, uIorY: { value: 1.16 }, uIorG: { value: 1.18 }, uIorC: { value: 1.22 }, uIorB: { value: 1.22 }, uIorP: { value: 1.22 },
  uRefractPower: { value: 0.3 }, uChromatic: { value: 0.5 }, uSaturation: { value: 1.08 }, uShininess: { value: 90.0 },
  uDiffuseness: { value: 0.02 }, uFresnelPower: { value: 5.0 }, uBackside: { value: 0 }, uLight: { value: new THREE.Vector3(-1, 1, 1) },
  uTint: { value: new THREE.Vector3(0.86, 0.96, 1.04) },
});

/* ---------------------------------------------------------------- one-time setup */
function create() {
  const canvas = document.createElement('canvas');
  canvas.className = 'gh-scene';
  canvas.setAttribute('aria-label', 'Rotating glass molecular sphere. Drag to rotate.');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setClearColor(0x000000, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, 10);

  // headline drawn into a 2D canvas, shown on a fullscreen quad
  const textCanvas = document.createElement('canvas');
  const tctx = textCanvas.getContext('2d');
  const textTexture = new THREE.CanvasTexture(textCanvas);
  textTexture.colorSpace = THREE.SRGBColorSpace;
  textTexture.minFilter = THREE.LinearFilter;
  textTexture.generateMipmaps = false;
  const bgScene = new THREE.Scene();
  const bgQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { uTex: { value: textTexture } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D uTex; varying vec2 vUv; void main(){ gl_FragColor = texture2D(uTex, vUv);\n#include <colorspace_fragment>\n}',
    depthTest: false, depthWrite: false,
  }));
  bgQuad.frustumCulled = false;
  bgScene.add(bgQuad);

  const frontMat = new THREE.ShaderMaterial({ vertexShader: glassVertex, fragmentShader: glassFragment, uniforms: glassUniforms(), side: THREE.FrontSide });
  const backMat = new THREE.ShaderMaterial({ vertexShader: glassVertex, fragmentShader: glassFragment, uniforms: glassUniforms(), side: THREE.BackSide });
  backMat.uniforms.uBackside.value = 1;
  backMat.uniforms.uRefractPower.value = 0.22;
  const rtBack = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const rtFront = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  backMat.uniforms.uTexture.value = rtBack.texture;
  frontMat.uniforms.uTexture.value = rtFront.texture;

  const scene = new THREE.Scene();
  const pivot = new THREE.Group(), spinner = new THREE.Group();
  pivot.add(spinner); scene.add(pivot);
  spinner.quaternion.setFromEuler(new THREE.Euler(-0.42, 0.62, 0.18));

  gl = { canvas, renderer, camera, textCanvas, tctx, textTexture, bgScene, frontMat, backMat, rtBack, rtFront, scene, pivot, spinner,
         mol: null, vel: { x: 0, y: 0 }, dragging: false, last: { x: 0, y: 0, t: 0 }, idle: 0, spinTarget: null, clock: new THREE.Clock() };

  useGeometry(buildMolecularSphere());
  bindPointer();
  if (document.fonts) {
    const redraw = () => { if (host) drawHeadline(); };
    document.fonts.load('800 100px Poppins').then(redraw).catch(() => {});
    document.fonts.ready.then(redraw);
    document.fonts.addEventListener('loadingdone', redraw);
  }
}

function useGeometry(geometry) {
  geometry.computeBoundingBox();
  const size = new THREE.Vector3(), center = new THREE.Vector3();
  geometry.boundingBox.getSize(size); geometry.boundingBox.getCenter(center);
  geometry.translate(-center.x, -center.y, -center.z);
  const s = 1 / Math.max(size.x, size.y, size.z);
  geometry.scale(s, s, s);
  gl.mol = new THREE.Mesh(geometry, gl.frontMat);
  gl.spinner.add(gl.mol);
  if (host) host.querySelector('.gh-loader')?.classList.add('done');
}
/* Geodesic "molecule": an icosahedron subdivided once (42 atoms, 120 bonds), as in
   glass_molecular_sphere.html. Each atom is a glass bead, each bond a fine glass rod. */
function buildMolecularSphere() {
  const t = (1 + Math.sqrt(5)) / 2;
  const verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
    .map((v) => new THREE.Vector3(...v).normalize());
  const faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const mids = new Map();
  const mid = (a, b) => {
    const key = Math.min(a, b) + ':' + Math.max(a, b);
    if (!mids.has(key)) mids.set(key, verts.push(verts[a].clone().add(verts[b]).normalize()) - 1);
    return mids.get(key);
  };
  const edges = new Set();
  const addEdge = (a, b) => edges.add(Math.min(a, b) + ':' + Math.max(a, b));
  for (const [a, b, c] of faces) {
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    for (const [x, y, z] of [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]) { addEdge(x, y); addEdge(y, z); addEdge(z, x); }
  }

  const parts = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const bigBead = new THREE.SphereGeometry(0.105, 32, 20), bead = new THREE.SphereGeometry(0.085, 32, 20);
  verts.forEach((v, i) => parts.push((i % 7 === 0 ? bigBead : bead).clone().translate(v.x, v.y, v.z)));
  for (const key of edges) {
    const [a, b] = key.split(':').map(Number);
    const A = verts[a], B = verts[b], dir = B.clone().sub(A), len = dir.length();
    const rod = new THREE.CylinderGeometry(0.016, 0.016, len, 12, 1, true);
    q.setFromUnitVectors(up, dir.normalize());
    rod.applyMatrix4(m.compose(A.clone().add(B).multiplyScalar(0.5), q, one));
    parts.push(rod);
  }
  return mergeGeometries(parts, false);
}

/* ---------------------------------------------------------------- layout */
function isMobile() { return W < 768 || W / H < 1; }

function drawHeadline() {
  const { textCanvas, tctx, textTexture } = gl;
  textCanvas.width = Math.round(W * DPR);
  textCanvas.height = Math.round(H * DPR);
  tctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  tctx.fillStyle = '#000';
  tctx.fillRect(0, 0, W, H);
  const mobile = isMobile();
  let fs = Math.min(H * 0.21, W * (mobile ? 0.21 : 0.118));
  const FONT = (size) => `800 ${size}px Poppins, "Arial Black", Arial, sans-serif`;
  tctx.font = FONT(fs);
  const widest = Math.max(...headline.map((t) => tctx.measureText(t).width));
  const maxW = W * (mobile ? 0.9 : 0.5);
  if (widest > maxW) { fs *= maxW / widest; tctx.font = FONT(fs); }
  const gap = fs * 1.07, cap = fs * 0.7;
  const cx = W * (mobile ? 0.5 : 0.505), cy = H * (mobile ? 0.45 : 0.468);
  tctx.fillStyle = '#e9e9e9';
  tctx.textAlign = 'center';
  tctx.textBaseline = 'alphabetic';
  const mid = (headline.length - 1) / 2;
  headline.forEach((line, i) => tctx.fillText(line, cx, cy + cap / 2 + (i - mid) * gap));
  textTexture.needsUpdate = true;
}

function layout() {
  if (!host) return;
  W = Math.max(1, host.clientWidth);
  H = Math.max(1, host.clientHeight);
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  const { renderer, camera, rtBack, rtFront, frontMat, backMat, pivot } = gl;
  renderer.setPixelRatio(DPR);
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
  const bw = Math.round(W * DPR), bh = Math.round(H * DPR);
  rtBack.setSize(bw, bh); rtFront.setSize(bw, bh);
  frontMat.uniforms.uResolution.value.set(bw, bh);
  backMat.uniforms.uResolution.value.set(bw, bh);
  drawHeadline();
  const visH = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
  const visW = visH * camera.aspect;
  const mobile = isMobile();
  const sx = mobile ? 0.5 : 0.517, sy = mobile ? 0.45 : 0.488;
  pivot.position.set((sx - 0.5) * visW, (0.5 - sy) * visH, 0);
  const px = Math.min(H * 0.6, W * (mobile ? 0.62 : 0.36)); // on-screen diameter in px
  pivot.scale.setScalar((px / H) * visH);
}

/* ---------------------------------------------------------------- interaction */
const axisX = new THREE.Vector3(1, 0, 0), axisY = new THREE.Vector3(0, 1, 0), qTmp = new THREE.Quaternion();
function applyRotation(dx, dy) {
  qTmp.setFromAxisAngle(axisY, dx); gl.spinner.quaternion.premultiply(qTmp);
  qTmp.setFromAxisAngle(axisX, dy); gl.spinner.quaternion.premultiply(qTmp);
}
function bindPointer() {
  const c = gl.canvas;
  c.addEventListener('pointerdown', (e) => {
    gl.dragging = true; gl.spinTarget = null; c.classList.add('dragging');
    c.setPointerCapture(e.pointerId);
    gl.last = { x: e.clientX, y: e.clientY, t: performance.now() };
    gl.vel.x = gl.vel.y = 0;
  });
  c.addEventListener('pointermove', (e) => {
    if (!gl.dragging) return;
    const now = performance.now();
    const dx = (e.clientX - gl.last.x) * 0.008, dy = (e.clientY - gl.last.y) * 0.008;
    applyRotation(dx, dy);
    const dt = Math.max(now - gl.last.t, 1) / 16.67;
    gl.vel.x = dx / dt; gl.vel.y = dy / dt;
    gl.last = { x: e.clientX, y: e.clientY, t: now };
  });
  const end = () => { if (!gl.dragging) return; gl.dragging = false; gl.idle = 0; c.classList.remove('dragging'); };
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);
}
function spin(dir) { gl.spinTarget = { remaining: Math.PI / 2 * dir }; gl.vel.x = gl.vel.y = 0; }

/* ---------------------------------------------------------------- render loop */
function tick() {
  raf = 0;
  if (!host) return;
  const dt = Math.min(gl.clock.getDelta(), 0.05), f = dt * 60;
  if (!gl.dragging) {
    if (gl.spinTarget) {
      const step = gl.spinTarget.remaining * Math.min(1, 0.09 * f);
      applyRotation(step, 0);
      gl.spinTarget.remaining -= step;
      if (Math.abs(gl.spinTarget.remaining) < 0.0005) gl.spinTarget = null;
    } else {
      applyRotation(gl.vel.x * f, gl.vel.y * f);
      const damp = Math.pow(0.94, f);
      gl.vel.x *= damp; gl.vel.y *= damp;
      if (!reduced) {
        gl.idle += dt;
        const blend = Math.min(1, Math.max(0, gl.idle - 0.6));
        applyRotation(0.0035 * f * blend, 0.0012 * f * blend);
      }
    }
  }
  const { renderer, bgScene, camera, scene, mol, rtBack, rtFront, frontMat, backMat } = gl;
  renderer.setRenderTarget(rtBack);
  renderer.render(bgScene, camera);
  if (mol) {
    renderer.setRenderTarget(rtFront);
    renderer.render(bgScene, camera);
    mol.material = backMat;
    renderer.autoClear = false; renderer.render(scene, camera); renderer.autoClear = true;
  }
  renderer.setRenderTarget(null);
  renderer.render(bgScene, camera);
  if (mol) {
    mol.material = frontMat;
    renderer.autoClear = false; renderer.clearDepth(); renderer.render(scene, camera); renderer.autoClear = true;
  }
  if (!document.hidden) raf = requestAnimationFrame(tick);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && host && !raf) { gl.clock.getDelta(); raf = requestAnimationFrame(tick); } });

/* ---------------------------------------------------------------- public API */
function mount(section, opts) {
  if (!section || section === host) return;
  unmount();
  try { if (!gl) create(); } catch (e) { console.warn('WebGL unavailable; showing the static hero.', e); return; }
  host = section;
  headline = (opts && opts.headline) || DEFAULT_HEADLINE;
  section.prepend(gl.canvas);
  section.classList.add('gl-ready');
  if (gl.mol) section.querySelector('.gh-loader')?.classList.add('done');
  section.querySelector('#gh-prev')?.addEventListener('click', () => spin(-1));
  section.querySelector('#gh-next')?.addEventListener('click', () => spin(1));
  ro = new ResizeObserver(layout);
  ro.observe(section);
  layout();
  gl.clock.getDelta();
  raf = requestAnimationFrame(tick);
}
function unmount() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  if (ro) ro.disconnect();
  ro = null;
  if (gl && gl.canvas.parentNode) gl.canvas.parentNode.removeChild(gl.canvas);
  host = null;
}

window.PGlassHero = { mount, unmount };
window.dispatchEvent(new Event('pglasshero:ready'));
