/*
 * FLUXOGRAMA: entrada (CPF + nascimento do funcionário; toques no painel) -> validação (a Edge Function confere no relatório #15662 do Klingo e a sessão em cada ação)
 *   -> lógica (lista as fichas a cada 20 s; pegar -> completar -> salvar -> concluir) -> saída (Edge Function checkin-painel).
 * Versão 1.3 — 31/12/2026 / Mudança: botão para baixar a extensão que preenche o Klingo (só depois de entrar).
 * Versão 1.2 — 31/12/2026 / Mudança: data e hora na ficha, fotos maiores com botão Baixar e Copiar fica verde depois de usado.
 * Versão 1.0 — 28/12/2026 / Mudança: primeira versão.
 *
 * O navegador nunca vê o relatório. A sessão (8 h) fica só nesta aba (sessionStorage). Todo texto entra por textContent.
 */
(function () {
  'use strict';
  const FN = 'https://nrvuynjwcgwpjdptkiay.supabase.co/functions/v1/checkin-painel';
  const CHAVE_PUB = 'sb_publishable_e2GK1YGEj06STa_ESCevow_nvtATB-y';   // chave PÚBLICA; sem sessão não lê nada
  const CAMPOS = [['nome', 'Nome'], ['cpf', 'CPF'], ['nascimento', 'Nascimento'], ['sexo', 'Sexo'], ['mae', 'Nome da mãe'], ['celular', 'Celular'], ['whatsapp', 'WhatsApp'], ['telefone', 'Outro telefone'], ['email', 'E-mail'],
    ['cep', 'CEP'], ['endereco', 'Endereço'], ['numero', 'Número'], ['complemento', 'Complemento'], ['bairro', 'Bairro'], ['cidade', 'Cidade'], ['uf', 'UF'], ['convenio', 'Convênio'], ['matricula', 'Carteirinha nº'], ['validade', 'Validade'], ['marcacoes', 'Marcações nº'], ['assunto', 'Precisa de'], ['obs', 'Anotações da recepção']];
  const ASSUNTOS = { exame: 'Exame ou consulta (sem marcação)', marcar: 'Marcar exame ou consulta', resultado: 'Buscar resultado ou laudo', outro: 'Outro assunto' };
  const app = document.getElementById('app'), sair = document.getElementById('sair'), aviso = document.getElementById('aviso');
  const E = { token: null, fichas: [], aberta: null, desenhada: '', fotos: new Map(), copiados: new Set(), timer: null };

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

  // ---------- servidor ----------
  function guardar(t) { E.token = t; try { t ? sessionStorage.setItem('ck_painel', t) : sessionStorage.removeItem('ck_painel'); } catch (e) { /* segue só em memória */ } }
  async function chamar(acao, corpo = {}) {
    const r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CHAVE_PUB, Authorization: 'Bearer ' + CHAVE_PUB }, body: JSON.stringify({ acao, token: E.token || undefined, ...corpo }) });
    const j = await r.json();
    if (j.motivo === 'sessao') throw new Error('sessao');
    return j;
  }
  function falhou(e) {
    if (e.message === 'sessao') return encerrar('A sessão terminou. Entre de novo.');
    avisar('Não deu certo. Confira a internet e tente de novo.');
  }

  // ---------- login ----------
  function encerrar(msg) {
    guardar(null); clearInterval(E.timer); E.fichas = []; E.aberta = null; E.desenhada = '';
    E.fotos.clear(); E.copiados.clear(); sair.hidden = true; telaLogin(msg);
  }
  const mascara = (inp, f) => inp.addEventListener('input', () => { inp.value = f(inp.value.replace(/\D/g, '')); });
  function telaLogin(msg) {
    const cpf = h('input', { name: 'cpf', required: true, inputmode: 'numeric', autocomplete: 'off', placeholder: '000.000.000-00' });
    const nasc = h('input', { name: 'nasc', required: true, inputmode: 'numeric', autocomplete: 'off', placeholder: 'DD/MM/AAAA' });
    mascara(cpf, (d) => d.slice(0, 11).replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2'));
    mascara(nasc, (d) => d.slice(0, 8).replace(/(\d{2})(\d)/, '$1/$2').replace(/(\d{2})\/(\d{2})(\d)/, '$1/$2/$3'));
    const botao = h('button', { class: 'pn-bt', type: 'submit' }, 'Entrar'), erro = h('p', { class: 'pn-erro', role: 'alert' }, msg || '');
    const form = h('form', { class: 'pn-login', novalidate: true, onsubmit: async (ev) => {
      ev.preventDefault();
      const d = cpf.value.replace(/\D/g, ''), m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(nasc.value);
      if (d.length !== 11 || !m) { erro.textContent = 'Digite o CPF completo e a data assim: 20/05/1990.'; return; }
      botao.disabled = true; erro.textContent = 'Conferindo…';
      try {
        const r = await chamar('entrar', { cpf: d, nascimento: `${m[3]}-${m[2]}-${m[1]}` });
        if (r.ok) { guardar(r.token); return iniciar(); }
        erro.textContent = { negado: 'Acesso não aprovado. O CPF e a data de nascimento precisam ser iguais aos do seu usuário no Klingo, com o módulo Recepção.', bloqueado: 'Muitas tentativas. Espere 15 minutos.', colunas: 'O relatório de funcionários está sem a coluna de CPF, nascimento ou módulos.' }[r.motivo] || 'Não conseguimos conferir agora. Tente de novo.';
      } catch (e) { erro.textContent = 'Não conseguimos conferir agora. Tente de novo.'; }
      botao.disabled = false;
    } }, h('h1', {}, 'Entrar'), h('label', {}, 'Seu CPF', cpf), h('label', {}, 'Sua data de nascimento', nasc), botao, erro);
    app.replaceChildren(form);
  }

  // ---------- painel ----------
  async function iniciar() {
    sair.hidden = false;
    app.replaceChildren(h('div', { class: 'pn-cabeca' }, h('h1', {}, 'Fichas'), h('a', { class: 'pn-bt sec', href: 'extensao-csi.zip', download: 'extensao-csi.zip' }, '⬇ Baixar extensão do Klingo')),
      h('details', { class: 'pn-ajuda' }, h('summary', {}, 'Como instalar a extensão'), h('ol', {}, ['Descompacte o arquivo numa pasta que não vá ser apagada.', 'No Chrome, abra chrome://extensions', 'Ligue o "Modo do desenvolvedor".', 'Clique em "Carregar sem compactação" e escolha a pasta.'].map((t) => h('li', {}, t)))), h('div', { class: 'pn-grade' }, h('div', { class: 'pn-lista', id: 'lista' }), h('div', { id: 'detalhe' })));
    E.desenhada = '';
    await atualizar();
    clearInterval(E.timer); E.timer = setInterval(atualizar, 20000);
  }
  async function atualizar() {
    try { const r = await chamar('listar'); if (!r.ok) throw new Error('erro'); E.fichas = r.fichas; desenharLista(); desenharDetalhe(); } catch (e) { falhou(e); }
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
  async function foto(id, arquivo) {   // link temporário (5 min); guardado só nesta tela
    const c = E.fotos.get(arquivo);
    if (c && c.vence > Date.now()) return c.url;
    const r = await chamar('foto', { id, arquivo }); if (!r.ok) throw new Error('foto');
    E.fotos.set(arquivo, { url: r.url, vence: Date.now() + 240000 });
    return r.url;
  }
  // Baixa o arquivo com um link novo a cada toque (o link do servidor vale 5 min). O nome do arquivo não leva dado do paciente.
  async function baixar(f, arquivo, botao) {
    botao.disabled = true;
    try {
      const blob = await (await fetch(await foto(f.id, arquivo))).blob();
      const url = URL.createObjectURL(blob), nome = (f.senha ? `senha${f.senha}-` : '') + arquivo.split('/').pop();
      const a = h('a', { href: url, download: nome }); document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) { avisar('Não deu para baixar.'); }
    botao.disabled = false;
  }
  function botaoCopiar(f, k, rotulo, inp) {
    const chave = `${f.id}:${k}`;
    const bt = h('button', { type: 'button', onclick: () => navigator.clipboard.writeText(inp.value).then(() => { E.copiados.add(chave); pintar(); avisar(rotulo + ' copiado.'); }, () => avisar('Não deu para copiar.')) });
    function pintar() {
      const sim = E.copiados.has(chave);
      bt.className = 'pn-bt ' + (sim ? 'copiado' : 'sec'); bt.textContent = sim ? '✓ Copiado' : 'Copiar';
      bt.setAttribute('aria-label', (sim ? 'Copiado: ' : 'Copiar ') + rotulo);
    }
    inp.addEventListener('input', () => { E.copiados.delete(chave); pintar(); });   // mudou o texto: precisa copiar de novo
    pintar();
    return bt;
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
      return h('div', { class: 'pn-campo' }, h('label', { for: 'p-' + k }, rotulo), inp, botaoCopiar(f, k, rotulo, inp));
    });
    const fotos = h('div', { class: 'pn-fotos' }, f.arquivos.map((c) => {
      const nome = c.includes('/documento') ? 'Documento principal' : c.includes('/pedido') ? 'Pedido médico' : 'Carteirinha';
      const bt = h('button', { type: 'button', class: 'pn-bt', 'aria-label': 'Baixar ' + nome, onclick: () => baixar(f, c, bt) }, '⬇ Baixar');
      if (c.endsWith('.pdf')) {   // PDF assinado: a recepção abre o original e confere a assinatura
        const a = h('a', { class: 'pn-bt sec', target: '_blank', rel: 'noopener noreferrer' }, 'Abrir PDF');
        foto(f.id, c).then((u) => { a.href = u; }, () => { a.textContent = 'PDF não abriu'; });
        return h('figure', {}, h('figcaption', {}, nome + ' (PDF)'), a, bt);
      }
      const img = h('img', { alt: nome });
      foto(f.id, c).then((u) => { img.src = u; img.addEventListener('click', () => window.open(u, '_blank', 'noopener,noreferrer')); }, () => { img.alt = nome + ' (não abriu)'; });
      return h('figure', {}, h('figcaption', {}, nome), img, bt);
    }));
    const lerCampos = () => Object.fromEntries([...alvo.querySelectorAll('.pn-campo input:not([readonly])')].map((i) => {
      const v = i.value.trim(), m = i.name === 'nascimento' && /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
      return [i.name, m ? `${m[3]}-${m[2]}-${m[1]}` : v];
    }));
    alvo.replaceChildren(h('section', { class: 'pn-cartao' },
      h('h1', {}, f.dados.nome), h('p', {}, situacao(f) + (f.senha ? ` · Senha ${f.senha}` : '')),
      h('p', { class: 'pn-quando' }, `Enviada em ${hora(f.criada_em)}`),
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
      const r = await chamar('pegar', { id: f.id, forcar });
      if (!r.ok) avisar(r.motivo === 'de_outra_pessoa' ? 'Outra pessoa pegou primeiro.' : 'Essa ficha já foi concluída.');
      await atualizar();
    } catch (e) { falhou(e); }
  }
  async function salvar(f, dados) {
    try {
      const r = await chamar('salvar', { id: f.id, dados });
      if (r.ok) { Object.assign(f.dados, dados); avisar('Salvo.'); } else avisar('Essa ficha não está mais com você.');
      return r.ok;
    } catch (e) { falhou(e); return false; }
  }
  async function concluir(f) {
    if (!window.confirm('Concluir a ficha? As fotos e os PDFs serão apagados. Só conclua depois de anexar ou anotar o que precisa no Klingo.')) return;
    try {
      const r = await chamar('concluir', { id: f.id });
      if (!r.ok) return avisar('Essa ficha não está mais com você.');
      avisar('Ficha concluída.'); await atualizar();
    } catch (e) { falhou(e); }
  }

  sair.addEventListener('click', () => { chamar('sair').catch(() => {}); encerrar(''); });
  try { E.token = sessionStorage.getItem('ck_painel'); } catch (e) { E.token = null; }
  if (E.token) iniciar(); else telaLogin('');
})();
