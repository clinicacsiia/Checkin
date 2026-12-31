/*
 * FLUXOGRAMA: entrada (dados da ficha) -> validação (o CPF já escrito na tela tem de ser o da ficha) -> lógica (acha cada campo pelo TÍTULO e escreve)
 *   -> saída ({preenchidos, faltaram, travados} ou {outroPaciente}). NUNCA clica em Salvar.
 * Versão 1.0 — 31/12/2026 / Mudança: primeira versão.
 *
 * A função é injetada na aba do Klingo (chrome.scripting): não pode usar nada de fora dela.
 */
async function preencherKlingo(d) {
  const limpo = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[*:]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const CONTROLE = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), select, textarea';
  const visivel = (el) => el.getClientRects().length > 0;
  function campo(titulo) {
    const alvo = limpo(titulo);
    const rotulos = [...document.querySelectorAll('label, legend, small, span, div, p, th, td')].filter((el) => visivel(el) && !el.querySelector(CONTROLE) && limpo(el.textContent) === alvo);
    for (const r of rotulos) {
      if (r.control && visivel(r.control)) return r.control;
      for (let pai = r.parentElement, n = 0; pai && n < 3; pai = pai.parentElement, n++) {
        const c = [...pai.querySelectorAll(CONTROLE)].find((x) => visivel(x) && (r.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING));
        if (c) return c;
      }
    }
    return null;
  }
  const digitos = (t) => String(t || '').replace(/\D/g, '');
  const cpfTela = campo('CPF');
  if (cpfTela && digitos(cpfTela.value) && d.cpf && digitos(cpfTela.value) !== digitos(d.cpf)) return { outroPaciente: true };

  const br = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.split('-').reverse().join('/') : iso || '');
  const fone = (v) => { const n = digitos(v); return n.length === 11 ? `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}` : n.length === 10 ? `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}` : v || ''; };
  const ESTADOS = { AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo', GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais', PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima', SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins' };
  const SEXO = { F: 'Feminino', M: 'Masculino' };
  // [título na tela do Klingo, valor, outros textos aceitos numa lista]. O CEP vem primeiro porque o Klingo pode completar o endereço sozinho.
  const PLANO = [
    ['CEP', digitos(d.cep).replace(/^(\d{5})(\d{3})$/, '$1-$2')],
    ['Nome', d.nome], ['CPF', digitos(d.cpf).replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')], ['Data de Nascimento', d.nascimento],
    ['Sexo', SEXO[d.sexo] || d.sexo, [d.sexo]], ['Nome da Mãe', d.mae], ['e-mail', d.email],
    ['Telefone', fone(d.telefone)], ['Celular', fone(d.celular)],
    ['Endereço', d.endereco], ['Número', d.numero], ['Complemento', d.complemento], ['Bairro', d.bairro], ['Cidade', d.cidade], ['UF', ESTADOS[d.uf] || d.uf, [d.uf]],
    ['Número da Matrícula', d.matricula], ['Vencimento da Matrícula', d.validade],
  ];
  const res = { preenchidos: [], faltaram: [], travados: [] };
  for (const [titulo, valor, outros = []] of PLANO) {
    if (!valor) continue;
    const el = campo(titulo);
    if (!el) { res.faltaram.push(titulo); continue; }
    if (el.disabled || el.readOnly) { res.travados.push(titulo); continue; }
    let v = el.type === 'date' ? valor : br(valor);
    if (el.tagName === 'SELECT') {
      const aceitos = [valor, ...outros].map(limpo);
      const op = [...el.options].find((o) => aceitos.includes(limpo(o.text)) || aceitos.includes(limpo(o.value)));
      if (!op) { res.faltaram.push(titulo); continue; }
      v = op.value;
    }
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
    el.focus();
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, v);   // assim o Angular/React do sistema percebe a mudança
    for (const tipo of ['input', 'change']) el.dispatchEvent(new Event(tipo, { bubbles: true }));
    el.blur();
    el.style.outline = '3px solid #1f7a3d';
    res.preenchidos.push(titulo);
    if (titulo === 'CEP') await new Promise((ok) => setTimeout(ok, 1500));
  }
  return res;
}
