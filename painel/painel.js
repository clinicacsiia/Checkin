/*
 * FLUXOGRAMA: entrada (login da equipe; toques no painel) -> validação (o BANCO confere o papel admin/atendente em cada função e foto)
 *   -> lógica (lista as fichas a cada 20 s; pegar -> completar -> salvar -> concluir e apagar as fotos) -> saída (RPC checkin_ficha_* e Storage checkin-docs).
 * Versão 1.0 — 28/12/2026 / Mudança: primeira versão.
 *
 * O login é o mesmo do painel do webchat (Supabase Auth). A sessão fica só nesta aba (sessionStorage). Todo texto entra por textContent.
 */
(function () {
  'use strict';
  const URL_SB = 'https://nrvuynjwcgwpjdptkiay.supabase.co';
  const CHAVE_PUB = 'sb_publishable_e2GK1YGEj06STa_ESCevow_nvtATB-y';   // chave PÚBLICA; sem login não lê nada
  const CAMPOS = [['nome', 'Nome'], ['cpf', 'CPF'], ['nascimento', 'Nascimento'], ['sexo', 'Sexo'], ['mae', 'Nome da mãe'], ['celular', 'Celular'], ['whatsapp', 'WhatsApp'], ['telefone', 'Outro telefone'], ['email', 'E-mail'],
    ['cep', 'CEP'], ['endereco', 'Endereço'], ['numero', 'Número'], ['complemento', 'Complemento'], ['bairro', 'Bairro'], ['cidade', 'Cidade'], ['uf', 'UF'], ['convenio', 'Convênio'], ['matricula', 'Carteirinha nº'], ['validade', 'Validade'], ['marcacoes', 'Marcações nº'], ['assunto', 'Precisa de'], ['obs', 'Anotações da recepção']];
  const ASSUNTOS = { exame: 'Exame ou consulta (sem marcação)', marcar: 'Marcar exame ou consulta', resultado: 'Buscar resultado ou laudo', outro: 'Outro assunto' };
  const app = document.getElementById('app'), sair = document.getElementById('sair'), aviso = document.getElementById('aviso');
  const E = { sessao: null, fichas: [], aberta: null, desenhada: '', fotos: new Map(), timer: null };

  function h(tag, attrs, ...filhos) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'class') el.className = v; else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const f of filhos.flat()) if (f !== null && f !== undefined && f !== false) el.append(f instanceof Node ? f : String(f));
    return el;
  }
  let relogio;
  function avisar(t) { aviso.textContent = t; aviso.hidden = false; clearTimeout(relogio); relogio = setTimeout(() => { aviso.hidden = true; }, 4000); }

  // ---------- Supabase (sem biblioteca) ----------
  function guardar(j) { E.sessao = j ? { token: j.access_token, refresh: j.refresh_token, vence: Date.now() + (j.expires_in - 60) * 1000 } : null; try { j ? sessionStorage.setItem('ck_painel', JSON.stringify(E.sessao)) : sessionStorage.removeItem('ck_painel'); } catch (e) { /* segue só em memória */ } }
  async function auth(grant, corpo) {
    const r = await fetch(`${URL_SB}/auth/v1/token?grant_type=${grant}`, { method: 'POST', headers: { apikey: CHAVE_PUB, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    if (!r.ok) throw new Error('login');
    guardar(await r.json());
  }
  async function pedir(caminho, opcoes = {}) {
    if (!E.sessao) throw new Error('login');
    if (Date.now() > E.sessao.vence) await auth('refresh_token', { refresh_token: E.sessao.refresh });
    const r = await fetch(URL_SB + caminho, { ...opcoes, headers: { apikey: CHAVE_PUB, Authorization: 'Bearer ' + E.sessao.token, 'Content-Type': 'application/json' } });
    if (r.status === 401) throw new Error('login');
    if (r.status === 403) throw new Error('papel');
    if (!r.ok) throw new Error('erro');
    return r;
  }
  const rpc = async (nome, args = {}) => (await pedir('/rest/v1/rpc/' + nome, { method: 'POST', body: JSON.stringify(args) })).json();

  function falhou(e) {
    if (e.message === 'login') return encerrar('A sessão terminou. Entre de novo.');
    if (e.message === 'papel') return encerrar('Esse usuário não é da equipe de atendimento.');
    avisar('Não deu certo. Confira a internet e tente de novo.');
  }

  // ---------- login ----------
  function encerrar(msg) {
    guardar(null); clearInterval(E.timer); E.fichas = []; E.aberta = null; E.desenhada = '';
    E.fotos.forEach((u) => URL.revokeObjectURL(u)); E.fotos.clear(); sair.hidden = true; telaLogin(msg);
  }
  function telaLogin(msg) {
    const form = h('form', { class: 'pn-login', onsubmit: async (ev) => {
      ev.preventDefault();
      try { await auth('password', { email: form.email.value.trim(), password: form.senha.value }); iniciar(); }
      catch (e) { telaLogin('E-mail ou senha não conferem.'); }
    } },
      h('h1', {}, 'Entrar'), h('label', {}, 'E-mail', h('input', { name: 'email', type: 'email', required: true, autocomplete: 'username' })),
      h('label', {}, 'Senha', h('input', { name: 'senha', type: 'password', required: true, autocomplete: 'current-password' })),
      h('button', { class: 'pn-bt', type: 'submit' }, 'Entrar'), h('p', { class: 'pn-erro', role: 'alert' }, msg || ''));
    app.replaceChildren(form);
  }

  // ---------- painel ----------
  async function iniciar() {
    sair.hidden = false;
    app.replaceChildren(h('h1', {}, 'Fichas'), h('div', { class: 'pn-grade' }, h('div', { class: 'pn-lista', id: 'lista' }), h('div', { id: 'detalhe' })));
    E.desenhada = '';
    await atualizar();
    clearInterval(E.timer); E.timer = setInterval(atualizar, 20000);
  }
  async function atualizar() {
    try { E.fichas = await rpc('checkin_ficha_listar'); desenharLista(); desenharDetalhe(); } catch (e) { falhou(e); }
  }
  const hora = (iso) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }).format(new Date(iso));
  const situacao = (f) => (f.status === 'nova' ? 'Esperando' : f.status === 'concluida' ? 'Concluída' : f.minha ? 'Com você' : `Com ${f.quem || 'outra pessoa'}`);
  function desenharLista() {
    const lista = document.getElementById('lista'); if (!lista) return;
    const abertas = E.fichas.filter((f) => f.status === 'nova').length;
    document.title = (abertas ? `(${abertas}) ` : '') + 'Painel do check-in · CSI';
    lista.replaceChildren(...(E.fichas.length ? E.fichas.map((f) => h('button', { type: 'button', class: 'pn-item' + (f.status === 'concluida' ? ' feita' : ''), 'aria-current': String(f.id === E.aberta),
      onclick: () => { E.aberta = f.id; E.desenhada = ''; desenharLista(); desenharDetalhe(); } },
    h('b', {}, (f.senha ? `Senha ${f.senha} · ` : '') + f.dados.nome),
    h('small', {}, (f.tipo === 'nao_paciente' ? 'Não é paciente' : 'Paciente') + ` · ${hora(f.criada_em)}`),
    h('small', {}, situacao(f)))) : [h('p', {}, 'Nenhuma ficha agora.')]));
  }
  async function foto(caminho) {
    if (!E.fotos.has(caminho)) E.fotos.set(caminho, URL.createObjectURL(await (await pedir('/storage/v1/object/authenticated/checkin-docs/' + caminho)).blob()));
    return E.fotos.get(caminho);
  }
  function desenharDetalhe() {
    const alvo = document.getElementById('detalhe'); if (!alvo) return;
    const f = E.fichas.find((x) => x.id === E.aberta);
    if (!f) { E.desenhada = ''; alvo.replaceChildren(); return; }
    // só redesenha se a ficha mudou de situação (senão apagaria o que a atendente está digitando)
    const marca = `${f.id} ${f.status} ${f.minha} ${f.quem}`;
    if (marca === E.desenhada) return;
    E.desenhada = marca;
    const editavel = f.status === 'em_atendimento' && f.minha;
    const valor = (k) => (k === 'assunto' ? ASSUNTOS[f.dados[k]] || f.dados[k] || '' : k === 'nascimento' && f.dados[k] ? f.dados[k].split('-').reverse().join('/') : f.dados[k] || '');
    const campos = CAMPOS.filter(([k]) => f.dados[k] || (editavel && k !== 'marcacoes' && (f.tipo === 'nao_paciente' || k === 'obs'))).map(([k, rotulo]) => {
      const inp = h('input', { id: 'p-' + k, name: k, value: valor(k), readonly: !editavel || k === 'assunto', maxlength: 120 });
      return h('div', { class: 'pn-campo' }, h('label', { for: 'p-' + k }, rotulo), inp,
        h('button', { type: 'button', class: 'pn-bt sec', 'aria-label': 'Copiar ' + rotulo, onclick: () => navigator.clipboard.writeText(inp.value).then(() => avisar(rotulo + ' copiado.'), () => avisar('Não deu para copiar.')) }, 'Copiar'));
    });
    const fotos = h('div', { class: 'pn-fotos' }, f.arquivos.map((c) => {
      const nome = c.includes('pedido') ? 'Pedido médico' : 'Carteirinha', img = h('img', { alt: nome });
      foto(c).then((u) => { img.src = u; img.addEventListener('click', () => window.open(u, '_blank')); }, () => { img.alt = nome + ' (não abriu)'; });
      return h('figure', {}, img, h('figcaption', {}, nome));
    }));
    const lerCampos = () => Object.fromEntries([...alvo.querySelectorAll('.pn-campo input:not([readonly])')].map((i) => {
      const v = i.value.trim(), m = i.name === 'nascimento' && /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
      return [i.name, m ? `${m[3]}-${m[2]}-${m[1]}` : v];
    }));
    alvo.replaceChildren(h('section', { class: 'pn-cartao' },
      h('h1', {}, f.dados.nome), h('p', {}, situacao(f) + (f.senha ? ` · Senha ${f.senha}` : '')),
      f.arquivos.length && f.status !== 'concluida' ? fotos : h('p', {}, 'Sem fotos.'),
      h('div', { class: 'pn-campos' }, campos),
      h('div', { class: 'pn-acoes' },
        f.status !== 'concluida' && !editavel ? h('button', { class: 'pn-bt', type: 'button', onclick: () => pegar(f) }, f.status === 'nova' ? 'Pegar' : 'Assumir') : null,
        editavel ? h('button', { class: 'pn-bt sec', type: 'button', onclick: () => salvar(f, lerCampos()) }, 'Salvar') : null,
        editavel ? h('button', { class: 'pn-bt', type: 'button', onclick: () => concluir(f) }, 'Concluir') : null)));
  }
  async function pegar(f) {
    const forcar = f.status === 'em_atendimento';
    if (forcar && !window.confirm(`Essa ficha está com ${f.quem || 'outra pessoa'}. Assumir mesmo assim?`)) return;
    try {
      const r = await rpc('checkin_ficha_pegar', { p_id: f.id, p_forcar: forcar });
      if (!r.ok) avisar(r.motivo === 'de_outra_pessoa' ? 'Outra pessoa pegou primeiro.' : 'Essa ficha já foi concluída.');
      await atualizar();
    } catch (e) { falhou(e); }
  }
  async function salvar(f, dados) {
    try {
      const r = await rpc('checkin_ficha_salvar', { p_id: f.id, p_dados: dados });
      if (r.ok) { Object.assign(f.dados, dados); avisar('Salvo.'); } else avisar('Essa ficha não está mais com você.');
      return r.ok;
    } catch (e) { falhou(e); return false; }
  }
  async function concluir(f) {
    if (!window.confirm('Concluir a ficha? As fotos serão apagadas. Só conclua depois de anexar ou anotar o que precisa no Klingo.')) return;
    try {
      const r = await rpc('checkin_ficha_concluir', { p_id: f.id });
      if (!r.ok) return avisar('Essa ficha não está mais com você.');
      // apaga as fotos na hora; se falhar, a limpeza automática do servidor apaga depois
      for (const c of r.arquivos || []) await pedir('/storage/v1/object/checkin-docs/' + c, { method: 'DELETE' }).catch(() => {});
      avisar('Ficha concluída.'); await atualizar();
    } catch (e) { falhou(e); }
  }

  sair.addEventListener('click', () => encerrar(''));
  try { E.sessao = JSON.parse(sessionStorage.getItem('ck_painel')); } catch (e) { E.sessao = null; }
  if (E.sessao) iniciar(); else telaLogin('');
})();
