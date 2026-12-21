/*
 * FLUXOGRAMA: entrada (um elemento da tela + o tempo) -> validação (WebGL disponível, tamanho > 0)
 *   -> lógica (setTime(t) determinístico: selo verde com visto, ondas e confete) -> saída (canvas dentro do elemento)
 * Versão 1.0 — 04/12/2026 / Mudança: primeira cena 3D (Chegada registrada). Só desenho: nenhuma regra, nenhum dado de paciente.
 *
 * FONTE. O navegador usa js/cena3d.js (gerado por tools/gerar-cena3d.sh, que embute só as partes do three.js usadas).
 * Carregada sob demanda por js/checkin.js; se falhar ou não for permitida, a ilustração SVG continua na tela.
 */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, CylinderGeometry, TorusGeometry, CapsuleGeometry, BoxGeometry, CircleGeometry,
  MeshStandardMaterial, MeshBasicMaterial, HemisphereLight, DirectionalLight, Color,
} from 'three';

const DURACAO = 7;               // segundos de animação; depois congela no último quadro (poupa bateria)
const COR = { verde: 0x1f7a3d, verdeClaro: 0x2ecc71, branco: 0xffffff, confete: [0x0088cc, 0xf5a623, 0x2ecc71, 0x1e3a5f, 0x006ba1] };
const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };   // pseudoaleatório determinístico
const sm = (a, b, t) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
const pop = (t, t0, d) => { const x = Math.min(1, Math.max(0, (t - t0) / d)); const c = 1.70158 + 1; return x <= 0 ? 0 : 1 + c * Math.pow(x - 1, 3) + (c - 1) * Math.pow(x - 1, 2); };

export function iniciar(alvo) {
  const W = alvo.clientWidth, H = Math.round(W / 2);
  if (W < 50) return () => {};
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;opacity:0;transition:opacity .25s ease';
  let renderer;
  try { renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' }); } catch (e) { return () => {}; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(W, H, false);

  const cena = new Scene();
  const camera = new PerspectiveCamera(35, W / H, 0.1, 50);
  camera.position.set(0, 0.1, 9.5);
  cena.add(new HemisphereLight(0xffffff, 0x9fd4f0, 1.3));
  const sol = new DirectionalLight(0xffffff, 2.2); sol.position.set(3, 5, 6); cena.add(sol);

  const geos = [], mats = [];
  const G = (g) => { geos.push(g); return g; };
  const M = (m) => { mats.push(m); return m; };

  // selo
  const selo = new Group(); cena.add(selo);
  const disco = new Mesh(G(new CylinderGeometry(1.6, 1.6, 0.5, 48)), M(new MeshStandardMaterial({ color: COR.verde, roughness: 0.4, metalness: 0.1 })));
  disco.rotation.x = Math.PI / 2; selo.add(disco);
  const aro = new Mesh(G(new TorusGeometry(1.6, 0.11, 16, 64)), M(new MeshStandardMaterial({ color: COR.verdeClaro, roughness: 0.35 })));
  aro.position.z = 0.25; selo.add(aro);
  const branco = M(new MeshStandardMaterial({ color: COR.branco, roughness: 0.35 }));
  const tracos = [];
  const traco = (x1, y1, x2, y2) => {
    const L = Math.hypot(x2 - x1, y2 - y1), g = new Group();
    g.position.set(x1, y1, 0.33); g.rotation.z = Math.atan2(y2 - y1, x2 - x1) - Math.PI / 2;
    const m = new Mesh(G(new CapsuleGeometry(0.17, L, 6, 12)), branco); m.position.y = L / 2; g.add(m); selo.add(g); tracos.push(g);
  };
  traco(-0.85, 0.0, -0.3, -0.55);
  traco(-0.3, -0.55, 0.9, 0.62);

  // ondas
  const ondas = [0, 1, 2].map((i) => {
    const m = new Mesh(G(new TorusGeometry(1.75, 0.035, 8, 80)), M(new MeshBasicMaterial({ color: COR.verdeClaro, transparent: true, opacity: 0, depthWrite: false })));
    m.position.z = -0.1; cena.add(m); return m;
  });

  // confete (deterministico)
  const cf = [];
  const caixa = G(new BoxGeometry(0.2, 0.12, 0.02));
  for (let i = 0; i < 36; i++) {
    const cor = COR.confete[Math.floor(rnd(i + 5) * COR.confete.length)];
    const m = new Mesh(caixa, M(new MeshBasicMaterial({ color: new Color(cor) })));
    const ang = rnd(i) * Math.PI * 2, vel = 2.4 + rnd(i + 40) * 2.6;
    cf.push({ m, vx: Math.cos(ang) * vel * 1.5, vy: Math.sin(ang) * vel * 0.9 + 1.2, vr: (rnd(i + 80) - 0.5) * 12, t0: 0.55 + rnd(i + 120) * 0.25 });
    m.visible = false; cena.add(m);
  }

  // sombra no chão
  const sombra = new Mesh(G(new CircleGeometry(1, 40)), M(new MeshBasicMaterial({ color: 0x1e3a5f, transparent: true, opacity: 0.12, depthWrite: false })));
  sombra.position.set(0, -2.15, -0.5); sombra.scale.set(1.9, 0.22, 1); cena.add(sombra);

  function setTime(t) {
    const p = pop(t, 0, 0.65);
    selo.scale.setScalar(Math.max(0.0001, p));
    const bob = sm(1, 1.6, t);
    selo.position.y = Math.sin(t * 2.2) * 0.07 * bob;
    selo.rotation.y = Math.sin(t * 1.3) * 0.22 * bob + (1 - sm(0, 0.65, t)) * -1.2;
    tracos[0].scale.y = Math.max(0.0001, sm(0.5, 0.78, t));
    tracos[1].scale.y = Math.max(0.0001, sm(0.78, 1.15, t));
    sombra.scale.x = 1.9 * (0.7 + 0.3 * Math.max(0, p));
    ondas.forEach((o, i) => {
      const ciclo = 1.8, ti = t - 0.7 - i * 0.3, k = ti > 0 && ti < ciclo * 3 ? (ti % ciclo) / ciclo : -1;
      o.visible = k >= 0; if (k >= 0) { const e = 1 + k * 1.5; o.scale.set(e, e, 1); o.material.opacity = 0.5 * (1 - k); }
    });
    cf.forEach((c) => {
      const s = t - c.t0; c.m.visible = s > 0 && s < 4.2; if (!c.m.visible) return;
      c.m.position.set(c.vx * s, c.vy * s - 4.2 * s * s * 0.5 + 0.3, 0.4);
      c.m.rotation.set(s * c.vr, s * c.vr * 0.7, s * c.vr * 0.4);
      c.m.scale.setScalar(Math.max(0.0001, 1 - sm(3.2, 4.2, s)));
    });
    renderer.render(cena, camera);
  }

  let raf = 0, inicio = performance.now(), vivo = true, pausadoEm = 0;
  function quadro(agora) {
    if (!vivo) return;
    const t = (agora - inicio) / 1000;
    setTime(Math.min(t, DURACAO));
    raf = t < DURACAO ? requestAnimationFrame(quadro) : 0;
  }
  function tocar() { cancelAnimationFrame(raf); inicio = performance.now(); raf = requestAnimationFrame(quadro); }
  function visibilidade() {
    if (document.hidden) { pausadoEm = performance.now(); cancelAnimationFrame(raf); raf = 0; }
    else if (pausadoEm && vivo) { inicio += performance.now() - pausadoEm; pausadoEm = 0; if (!raf) raf = requestAnimationFrame(quadro); }
  }
  document.addEventListener('visibilitychange', visibilidade);

  const ro = new ResizeObserver(() => { const w = alvo.clientWidth; if (w > 50) { renderer.setSize(w, Math.round(w / 2), false); camera.aspect = 2; camera.updateProjectionMatrix(); if (!raf) setTime(DURACAO); } });
  ro.observe(alvo);
  const aoPerder = (ev) => { ev.preventDefault(); sair(); };
  canvas.addEventListener('webglcontextlost', aoPerder);
  const aoToque = () => { if (!document.hidden) tocar(); };
  canvas.addEventListener('click', aoToque);

  function sair() {
    if (!vivo) return;
    vivo = false; cancelAnimationFrame(raf); ro.disconnect();
    document.removeEventListener('visibilitychange', visibilidade);
    geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose());
    renderer.dispose(); renderer.forceContextLoss(); canvas.remove();
    alvo.classList.remove('com3d');
  }

  alvo.style.position = 'relative';
  alvo.append(canvas);
  setTime(0.0001);
  canvas.style.opacity = '1';
  alvo.classList.add('com3d');   // o CSS esconde o desenho SVG por baixo
  raf = requestAnimationFrame((a) => { inicio = a; quadro(a); });
  return sair;
}
