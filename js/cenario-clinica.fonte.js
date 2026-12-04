/*
 * FLUXOGRAMA: entrada (elemento da tela + opções + imagens opcionais) -> validação (WebGL, tamanho, imagem legível)
 *   -> lógica (monta o prédio, a rua e o céu; cada "espaço" aceita uma imagem: placa, vidro, totem) -> saída (canvas animado ou cena para exportar em .glb)
 * Versão 1.0 — 04/12/2026 / Mudança: primeira versão do cenário 3D da CSI (fachada estilizada, sem dado de paciente).
 *
 * FONTE. O navegador usa js/cenario-clinica.js (gerado por tools/gerar-cenario.sh). Cenário reutilizável em qualquer site:
 *   const c = await criarCenario(elemento, { base: '', imagens: { totem: 'minha.png' } });
 *   c.colocarImagem('placa' | 'vidro' | 'totem', urlOuArquivo);   // troca a imagem de um espaço
 *   c.dispose();
 * Logo: só os arquivos oficiais em img/ (logo-csi.svg e logo-csi-branco.svg), lidos a partir de `base`.
 */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, BoxGeometry, PlaneGeometry, CircleGeometry, IcosahedronGeometry, ConeGeometry, CylinderGeometry,
  MeshStandardMaterial, MeshBasicMaterial, HemisphereLight, DirectionalLight, CanvasTexture, SRGBColorSpace, RepeatWrapping, Fog, PCFSoftShadowMap, DoubleSide,
} from 'three';

const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const tex = (c, rep) => { const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; if (rep) { t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(rep[0], rep[1]); } return t; };
const carregarImg = (src) => new Promise((ok, erro) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => erro(new Error('imagem não carregou')); i.src = src; });

// ---------- texturas desenhadas por código ----------
function pintaCeu() { const c = cv(8, 512), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, '#2f7fcf'); g.addColorStop(0.7, '#a9cdee'); g.addColorStop(1, '#e8f1f8'); x.fillStyle = g; x.fillRect(0, 0, 8, 512); return c; }
function pintaVidro() {
  const c = cv(1024, 320), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 320);
  g.addColorStop(0, '#4f86c6'); g.addColorStop(1, '#bcd8f0'); x.fillStyle = g; x.fillRect(0, 0, 1024, 320);
  for (let i = 0; i < 12; i++) { x.fillStyle = `rgba(255,255,255,${0.35 + rnd(i) * 0.3})`; x.beginPath(); x.ellipse(rnd(i + 9) * 1024, 40 + rnd(i + 3) * 150, 60 + rnd(i + 4) * 90, 14 + rnd(i + 6) * 20, 0, 0, 7); x.fill(); }
  for (let i = 0; i < 26; i++) { x.fillStyle = ['#3f7a3a', '#2f6330', '#4d8a45'][i % 3]; x.beginPath(); x.arc(rnd(i + 30) * 1024, 300 + rnd(i + 31) * 24, 34 + rnd(i + 32) * 34, 0, 7); x.fill(); }
  return c;
}
function pintaGrade() { const c = cv(1024, 320), x = c.getContext('2d'); x.strokeStyle = '#1b2a40'; x.lineWidth = 5; for (let i = 0; i <= 13; i++) { x.beginPath(); x.moveTo(i * 1024 / 13, 0); x.lineTo(i * 1024 / 13, 320); x.stroke(); } for (let j = 0; j <= 4; j++) { x.beginPath(); x.moveTo(0, j * 80); x.lineTo(1024, j * 80); x.stroke(); } return c; }
function pintaCalcada() { const c = cv(512, 512), x = c.getContext('2d'); x.fillStyle = '#9d978b'; x.fillRect(0, 0, 512, 512); for (let r = 0; r < 16; r++) for (let k = 0; k < 8; k++) { const o = (r % 2) * 32; x.fillStyle = `hsl(40 ${8 + rnd(r * 9 + k) * 8}% ${62 + rnd(r * 7 + k + 50) * 12}%)`; x.fillRect(k * 64 + o + 2, r * 32 + 2, 60, 28); } return c; }
function pintaPlaca(logo) { const c = cv(256, 768), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 768); g.addColorStop(0, '#1d57c4'); g.addColorStop(1, '#123a8c'); x.fillStyle = g; x.fillRect(0, 0, 256, 768); x.fillStyle = 'rgba(255,255,255,.18)'; x.fillRect(20, 250, 216, 3); if (logo) x.drawImage(logo, 28, 60, 200, 84); return c; }
function pintaTotem(logo) { const c = cv(256, 512), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 512); x.fillStyle = '#006ba1'; x.fillRect(0, 440, 256, 72); x.fillStyle = '#fff'; x.font = '700 30px Inter, system-ui, sans-serif'; x.textAlign = 'center'; x.fillText('Check-in', 128, 487); if (logo) x.drawImage(logo, 28, 70, 200, 84); return c; }
function pintaVenezianas() { const c = cv(128, 220), x = c.getContext('2d'); x.fillStyle = '#4a5260'; x.fillRect(0, 0, 128, 220); for (let i = 0; i < 18; i++) { x.fillStyle = i % 2 ? '#2b313b' : '#6b7483'; x.fillRect(6, 8 + i * 11.5, 116, 7); } return c; }

export async function construirCenario(opcoes = {}) {
  const base = opcoes.base || '';
  const [logoAz, logoBr] = await Promise.all([carregarImg(base + 'img/logo-csi.svg').catch(() => null), carregarImg(base + 'img/logo-csi-branco.svg').catch(() => null)]);
  const grupo = new Group(); grupo.name = 'clinica-csi';
  const M = (cor, o = {}) => new MeshStandardMaterial({ color: cor, roughness: 0.85, metalness: 0, ...o });
  const caixa = (nome, w, h, d, x, y, z, mat) => { const m = new Mesh(new BoxGeometry(w, h, d), mat); m.name = nome; m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; grupo.add(m); return m; };
  const creme = M(0xe9e1d2), cinza = M(0x77808f, { roughness: 0.95 });
  const lados = [cinza, creme, creme, creme, creme, creme];          // direita cinza, resto creme

  // corpo do prédio
  caixa('andar-superior', 12, 3.8, 8, 0, 5.1, -4, lados);
  caixa('terreo-esquerda', 9.2, 3.2, 9.1, -1.4, 1.6, -3.45, lados);
  caixa('terreo-direita', 2.8, 3.2, 6.2, 4.6, 1.6, -4.9, lados);
  caixa('marquise', 2.8, 0.3, 2.9, 4.6, 3.05, -0.35, creme);
  caixa('piso-entrada', 2.8, 0.1, 2.9, 4.6, 0.06, -0.35, M(0xc9c2b6));

  // vidro (imagem trocável) + grade
  const vidroMat = new MeshBasicMaterial({ map: tex(pintaVidro()) });
  const vidro = new Mesh(new PlaneGeometry(9.8, 3.0), vidroMat); vidro.name = 'vidro'; vidro.position.set(0.7, 5.15, 0.03); grupo.add(vidro);
  const grade = new Mesh(new PlaneGeometry(9.8, 3.0), new MeshBasicMaterial({ map: tex(pintaGrade()), transparent: true })); grade.name = 'grade'; grade.position.set(0.7, 5.15, 0.05); grupo.add(grade);
  if (logoAz) { const lc = cv(512, 214), lx = lc.getContext('2d'); lx.drawImage(logoAz, 0, 0, 512, 214); const l = new Mesh(new PlaneGeometry(2.9, 1.21), new MeshBasicMaterial({ map: tex(lc), transparent: true })); l.name = 'logo-vidro'; l.position.set(0.9, 5.4, 0.07); grupo.add(l); }

  // jardineira com folhagem
  caixa('jardineira', 9.4, 0.5, 1.0, -1.1, 3.45, 0.55, M(0x8c867a));
  const verdeA = M(0x3f7d36, { roughness: 0.9 }), verdeB = M(0x57a043, { roughness: 0.9 });
  for (let i = 0; i < 90; i++) { const s = new Mesh(new IcosahedronGeometry(0.28 + rnd(i) * 0.22, 0), i % 3 ? verdeA : verdeB); s.position.set(-5.6 + rnd(i + 200) * 9.0, 3.85 + rnd(i + 300) * 0.35, 0.3 + rnd(i + 400) * 0.6); s.castShadow = true; grupo.add(s); }

  // placa lateral (imagem trocável) e pilar
  caixa('pilar-placa', 0.5, 4.6, 0.5, -5.1, 4.9, 0.1, cinza);
  const placaMat = new MeshStandardMaterial({ map: tex(pintaPlaca(logoBr)), roughness: 0.5 });
  const placa = new Mesh(new BoxGeometry(1.5, 4.5, 0.28), [M(0x123a8c), M(0x123a8c), M(0x123a8c), M(0x123a8c), placaMat, M(0x123a8c)]);
  placa.name = 'placa'; placa.position.set(-5.35, 4.9, 0.55); placa.castShadow = true; grupo.add(placa);

  // porta, janela veneziana e respiro
  const porta = new Mesh(new PlaneGeometry(1.15, 2.4), M(0x27508f, { roughness: 0.25, metalness: 0.3 })); porta.name = 'porta'; porta.position.set(4.2, 1.25, -1.78); grupo.add(porta);
  caixa('batente', 1.35, 2.55, 0.06, 4.2, 1.28, -1.8, M(0x2c3340));
  const ven = new Mesh(new PlaneGeometry(0.9, 1.55), new MeshBasicMaterial({ map: tex(pintaVenezianas()) })); ven.name = 'janela'; ven.rotation.y = Math.PI / 2; ven.position.set(6.02, 4.6, -1.8); grupo.add(ven);
  const resp = new Mesh(new CircleGeometry(0.3, 24), new MeshBasicMaterial({ color: 0x232830 })); resp.rotation.y = Math.PI / 2; resp.position.set(6.02, 3.7, -3.2); grupo.add(resp);
  for (const dx of [3.9, 5.1]) { const l = new Mesh(new CircleGeometry(0.1, 16), new MeshBasicMaterial({ color: 0xfff3c4 })); l.rotation.x = Math.PI / 2; l.position.set(dx, 2.88, -0.9); grupo.add(l); }

  // calçada, rua e faixa
  const calcada = new Mesh(new BoxGeometry(34, 0.16, 3.6), new MeshStandardMaterial({ map: tex(pintaCalcada(), [10, 1.2]), roughness: 0.95 })); calcada.name = 'calcada'; calcada.position.set(0, 0.08, 2.9); calcada.receiveShadow = true; grupo.add(calcada);
  const rua = new Mesh(new PlaneGeometry(120, 50), M(0x3b4048, { roughness: 1 })); rua.name = 'rua'; rua.rotation.x = -Math.PI / 2; rua.position.set(0, 0, 25); rua.receiveShadow = true; grupo.add(rua);
  caixa('meio-fio', 34, 0.2, 0.25, 0, 0.1, 4.8, M(0xb7b2a8));
  for (let i = -8; i <= 8; i++) caixa('faixa-' + i, 1.6, 0.02, 0.18, i * 3.6, 0.01, 11, M(0xe9e4d2));

  // totem (imagem trocável)
  const totemMat = new MeshStandardMaterial({ map: tex(pintaTotem(logoAz)), roughness: 0.6 });
  const totem = new Mesh(new BoxGeometry(1.0, 2.0, 0.1), [M(0xdfe3e8), M(0xdfe3e8), M(0xdfe3e8), M(0xdfe3e8), totemMat, M(0xdfe3e8)]); totem.name = 'totem'; totem.position.set(1.9, 1.16, 3.4); totem.castShadow = true; grupo.add(totem);

  // vizinhança e árvores (cenário)
  [[-18, 9, 9, -9, 0xd9cdb8], [18, 7, 8, -7, 0xbfc7d1], [-32, 12, 9, -12, 0xcfd5de]].forEach(([x, h, w, z, cor], i) => caixa('vizinho-' + i, w, h, 8, x, h / 2, z, M(cor)));
  const tronco = M(0x6b4a2f), folha = M(0x3c7a3a);
  for (let i = 0; i < 9; i++) { const x = -26 + i * 6.4 + rnd(i) * 2, z = -13 - rnd(i + 5) * 4; const t = new Group(); t.name = 'arvore-' + i; const tr = new Mesh(new CylinderGeometry(0.22, 0.3, 2, 8), tronco); tr.position.y = 1; const co = new Mesh(new ConeGeometry(1.5 + rnd(i + 2) * 0.6, 4.6, 10), folha); co.position.y = 4.2; t.add(tr, co); t.position.set(x, 0, z); grupo.add(t); }

  // fundos de cada espaço de imagem (para colocarImagem)
  const slots = { placa: { mat: placaMat, w: 256, h: 768 }, vidro: { mat: vidroMat, w: 1024, h: 320 }, totem: { mat: totemMat, w: 256, h: 512 } };
  async function colocarImagem(nome, fonte) {
    const s = slots[nome]; if (!s) throw new Error('espaço desconhecido: ' + nome);
    let url = fonte, desfaz = null;
    if (typeof Blob !== 'undefined' && fonte instanceof Blob) { url = URL.createObjectURL(fonte); desfaz = () => URL.revokeObjectURL(url); }
    try {
      const img = await carregarImg(url), c = cv(s.w, s.h), x = c.getContext('2d');
      const k = Math.max(s.w / img.width, s.h / img.height), dw = img.width * k, dh = img.height * k;   // preenche o espaço sem esticar (corta o excesso)
      x.drawImage(img, (s.w - dw) / 2, (s.h - dh) / 2, dw, dh);
      if (s.mat.map) s.mat.map.dispose();
      s.mat.map = tex(c); s.mat.needsUpdate = true;
    } finally { if (desfaz) desfaz(); }
  }
  for (const [nome, fonte] of Object.entries(opcoes.imagens || {})) await colocarImagem(nome, fonte).catch(() => {});

  function dispose() { grupo.traverse((o) => { if (o.geometry) o.geometry.dispose(); const ms = [].concat(o.material || []); ms.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); }); }); }
  return { grupo, colocarImagem, disposeCena: dispose, slots: Object.keys(slots) };
}

export async function criarCenario(alvo, opcoes = {}) {
  const W = alvo.clientWidth || 640, H = alvo.clientHeight || Math.round(W * 0.62);
  const canvas = document.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true'); canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y';
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: !!opcoes.transparente, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFSoftShadowMap;
  const cena = new Scene(); if (!opcoes.transparente) { cena.background = tex(pintaCeu()); cena.fog = new Fog(0xdbe8f4, 40, 95); }
  const camera = new PerspectiveCamera(34, W / H, 0.1, 200);
  cena.add(new HemisphereLight(0xffffff, 0x9aa7b5, 1.25));
  const sol = new DirectionalLight(0xfff1d8, 2.4); sol.position.set(-12, 18, 14); sol.castShadow = true; sol.shadow.mapSize.set(1024, 1024);
  Object.assign(sol.shadow.camera, { left: -22, right: 22, top: 20, bottom: -10, near: 1, far: 60 }); cena.add(sol);
  const c = await construirCenario(opcoes); cena.add(c.grupo);
  alvo.append(canvas);

  let az = 0, arrasto = null, vivo = true, raf = 0; const alvoOlhar = [-0.3, 3.4, 0];
  const pos = (t) => { const a = (opcoes.orbita === false ? 0 : Math.sin(t * 0.25) * 0.18) + az; camera.position.set(Math.sin(a + 0.5) * 21, 4.8, Math.cos(a + 0.5) * 21); camera.lookAt(...alvoOlhar); };
  function quadro(ms) { if (!vivo) return; pos(ms / 1000); renderer.render(cena, camera); raf = requestAnimationFrame(quadro); }
  const dn = (e) => { arrasto = e.clientX; }; const mv = (e) => { if (arrasto !== null) { az = Math.max(-0.9, Math.min(0.9, az + (e.clientX - arrasto) * 0.006)); arrasto = e.clientX; } }; const up = () => { arrasto = null; };
  canvas.addEventListener('pointerdown', dn); window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  const ro = new ResizeObserver(() => { const w = alvo.clientWidth, h = alvo.clientHeight || Math.round(w * 0.62); if (w > 50) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); } }); ro.observe(alvo);
  const vis = () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (vivo && !raf) raf = requestAnimationFrame(quadro); }; document.addEventListener('visibilitychange', vis);
  raf = requestAnimationFrame(quadro);

  return {
    cena, camera, renderer, grupo: c.grupo, slots: c.slots, colocarImagem: c.colocarImagem,
    dispose() { vivo = false; cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('visibilitychange', vis); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); c.disposeCena(); renderer.dispose(); renderer.forceContextLoss(); canvas.remove(); },
  };
}
