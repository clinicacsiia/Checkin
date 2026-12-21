/* FLUXOGRAMA: entrada (cenário de js/cenario-clinica.fonte.js) -> validação (página abre sem erro) -> lógica (GLTFExporter em modo binário) -> saída (window.__glb = base64 do .glb)
   Versão 1.0 — 04/12/2026 / Mudança: primeira versão. Usado só por tools/exportar-glb.mjs. */
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { construirCenario } from '../js/cenario-clinica.fonte.js';
window.__exportar = async () => {
  const c = await construirCenario({ base: '' });
  const buf = await new Promise((ok, erro) => new GLTFExporter().parse(c.grupo, ok, erro, { binary: true }));
  let bin = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(bin);
};
