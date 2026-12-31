/*
 * FLUXOGRAMA: entrada (CPF + nascimento do funcionário; toque numa ficha) -> validação (a Edge Function confere o acesso em cada ação)
 *   -> lógica (lista as fichas abertas; injeta preencherKlingo na aba aberta) -> saída (campos preenchidos na tela do Klingo; a pessoa confere e salva).
 * Versão 1.0 — 31/12/2026 / Mudança: primeira versão.
 *
 * Nenhum dado de ficha é guardado. A sessão fica na memória do navegador (storage.session) e some ao fechar o Chrome. Todo texto entra por textContent.
 */
(function () {
  'use strict';
  const FN = 'https://nrvuynjwcgwpjdptkiay.supabase.co/functions/v1/checkin-painel';
  const CHAVE_PUB = 'sb_publishable_e2GK1YGEj06STa_ESCevow_nvtATB-y';   // chave PÚBLICA; sem sessão não lê nada
  const app = document.getElementById('app'), sair = document.getElementById('sair'), aviso = document.getElementById('aviso');
  let token = null;
  const h = (tag, attrs, ...filhos) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) { if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v); }
    el.append(...filhos.filter(Boolean));
    return el;
  };
  const dizer = (t) => { aviso.textContent = t; };
  async function chamar(acao, corpo = {}) {
    const r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CHAVE_PUB, Authorization: 'Bearer ' + CHAVE_PUB }, body: JSON.stringify({ acao, token: token || undefined, ...corpo }) });
    return await r.json();
  }
  async function guardar(t) { token = t; t ? await chrome.storage.session.set({ t }) : await chrome.storage.session.remove('t'); }

  function telaLogin() {
    sair.hidden = true;
    const mascara = (inp, f) => inp.addEventListener('input', () => { inp.value = f(inp.value.replace(/\D/g, '')); });
    const cpf = h('input', { name: 'cpf', inputmode: 'numeric', autocomplete: 'off', placeholder: '000.000.000-00' });
    const nasc = h('input', { name: 'nasc', inputmode: 'numeric', autocomplete: 'off', placeholder: 'DD/MM/AAAA' });
    mascara(cpf, (d) => d.slice(0, 11).replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2'));
    mascara(nasc, (d) => d.slice(0, 8).replace(/(\d{2})(\d)/, '$1/$2').replace(/(\d{2})\/(\d{2})(\d)/, '$1/$2/$3'));
    app.replaceChildren(h('form', { onsubmit: async (ev) => {
      ev.preventDefault();
      const d = cpf.value.replace(/\D/g, ''), m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(nasc.value);
      if (d.length !== 11 || !m) return dizer('Digite o CPF completo e a data assim: 20/05/1990.');
      dizer('Conferindo…');
      try {
        const r = await chamar('entrar', { cpf: d, nascimento: `${m[3]}-${m[2]}-${m[1]}` });
        if (r.ok) { await guardar(r.token); return listar(); }
        dizer({ negado: 'Acesso não aprovado. Use o mesmo CPF e nascimento do seu usuário no Klingo, com o módulo Recepção.', bloqueado: 'Muitas tentativas. Espere 15 minutos.' }[r.motivo] || 'Não conseguimos conferir agora. Tente de novo.');
      } catch (e) { dizer('Não conseguimos conferir agora. Tente de novo.'); }
    } }, h('label', {}, 'Seu CPF', cpf), h('label', {}, 'Sua data de nascimento', nasc), h('button', { type: 'submit' }, 'Entrar')));
  }

  const hora = (iso) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }).format(new Date(iso));
  async function listar() {
    sair.hidden = false; dizer('Buscando fichas…');
    let r;
    try { r = await chamar('listar'); } catch (e) { return dizer('Sem resposta. Confira a internet e abra de novo.'); }
    if (r.motivo === 'sessao') { await guardar(null); telaLogin(); return dizer('A sessão terminou. Entre de novo.'); }
    if (!r.ok) return dizer('Não conseguimos buscar as fichas.');
    const abertas = r.fichas.filter((f) => f.status !== 'concluida');
    dizer(abertas.length ? 'Abra o cadastro no Klingo, deixe os campos liberados para editar e toque na ficha.' : 'Nenhuma ficha agora.');
    app.replaceChildren(...abertas.map((f) => h('button', { type: 'button', class: 'ficha', onclick: (ev) => preencher(f, ev.currentTarget) },
      (f.senha ? `Senha ${f.senha} · ` : '') + f.dados.nome, h('small', {}, `Enviada em ${hora(f.criada_em)}`))),
    h('button', { type: 'button', class: 'sec', onclick: listar }, 'Atualizar lista'));
  }

  async function preencher(f, botao) {
    botao.disabled = true; dizer('Preenchendo…');
    try {
      const [aba] = await chrome.tabs.query({ active: true, currentWindow: true });
      const quadros = await chrome.scripting.executeScript({ target: { tabId: aba.id, allFrames: true }, func: preencherKlingo, args: [f.dados] });
      const res = quadros.map((q) => q.result).filter(Boolean);
      if (res.some((x) => x.outroPaciente)) return dizer('PAREI: o CPF aberto no Klingo é de outra pessoa. Abra o cadastro certo.');
      const melhor = res.sort((a, b) => (b.preenchidos.length + b.travados.length) - (a.preenchidos.length + a.travados.length))[0];
      if (!melhor || (!melhor.preenchidos.length && !melhor.travados.length)) return dizer('Não achei os campos. Abra a tela de cadastro do Klingo e tente de novo.');
      if (!melhor.preenchidos.length) return dizer('Os campos estão travados. Libere a edição no Klingo e toque de novo.');
      botao.classList.add('feito');
      const fora = [...melhor.faltaram, ...melhor.travados, f.dados.convenio && 'Operadora / Plano'].filter(Boolean);
      dizer(`✓ ${melhor.preenchidos.length} campos preenchidos. Confira e salve no Klingo.` + (fora.length ? `\nPreencha na mão: ${fora.join(', ')}.` : ''));
    } catch (e) { dizer('O Chrome não deixou preencher esta aba. Abra a tela do Klingo e tente de novo.'); }
    finally { botao.disabled = false; }
  }

  sair.addEventListener('click', async () => { chamar('sair').catch(() => {}); await guardar(null); dizer(''); telaLogin(); });
  chrome.storage.session.get('t').then((s) => { token = s.t || null; token ? listar() : telaLogin(); });
})();
