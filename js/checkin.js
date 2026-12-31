/*
 * FLUXOGRAMA: entrada (toques e digitação do paciente) -> validação (formato: CPF, datas, celular, CEP, e-mail)
 *   -> lógica (etapas: início (CPF + nascimento) > marcações > contato > conferir > corrigir > fotos > confirmar > pronto; só a TELA, sem regra de negócio.
 *      Quem não é encontrado vai sozinho para a ficha: início > novo > fotos > confirmar > pronto. Com a fila desligada não há o passo do contato)
 *   -> saída (chamadas a window.CSI_CHECKIN_INTEGRACAO; contrato em js/integracao-real.js)
 * Versão 7.4 — 31/12/2026 / Mudança: quem está esperando lê que estamos acompanhando, vamos chamar o mais rápido possível e é para ficar atento.
 * Versão 7.3 — 31/12/2026 / Mudança: confirmação do cadastro novo curta, com "Ver todos os dados".
 * Versão 7.2 — 31/12/2026 / Mudança: "Não sei meu CEP" procura pelo nome da rua (o bairro ajuda a filtrar).
 * Versão 7.1 — 31/12/2026 / Mudança: cadastro de primeira vez em 4 passos curtos; endereço pelo CEP; CPF e nascimento não se repetem; o resumo mostra "Feminino" no lugar de "F".
 * Versão 7.0 — 31/12/2026 / Mudança: a tela da senha não mostra mais a posição na fila (quem espera sem ter feito check-in não entra na conta).
 * Versão 6.9 — 31/12/2026 / Mudança: confirmação curta (marcações, o que mudou e os arquivos anexados); saíram os quadros de contato e fila.
 * Versão 6.8 — 31/12/2026 / Mudança: o pedido médico aceita PDF (enviado sem alteração, para a assinatura digital continuar válida).
 * Versão 6.7 — 31/12/2026 / Mudança: ciência obrigatória no pedido médico (original, assinatura digital válida, análise da recepção).
 * Versão 6.6 — 31/12/2026 / Mudança: fotos uma de cada vez; quem é particular no cadastro não vê o passo da carteirinha.
 * Versão 6.5 — 31/12/2026 / Mudança: no resumo, o celular no lugar de onde mora.
 * Versão 6.4 — 31/12/2026 / Mudança: o e-mail aparece no resumo dos dados.
 * Versão 6.3 — 31/12/2026 / Mudança: "Seus dados" mostra só um resumo; se faltar algo, só os campos vazios. A lista completa fica atrás de "Ver ou corrigir meus dados".
 * Versão 6.2 — 31/12/2026 / Mudança: e-mail conferido com mais rigor (formato e erros de digitação comuns, como gmail.con).
 * Versão 6.1 — 31/12/2026 / Mudança: contato mais simples: o celular é o WhatsApp (só marca se for outro número ou se não usa) e o telefone fixo fica atrás de um link.
 * Versão 6.0 — 31/12/2026 / Mudança: a primeira tela pede só CPF e nascimento e o sistema escolhe o caminho sozinho (paciente, ficha já enviada ou primeira vez). Saíram as portas e o "vim sem marcação".
 * Versão 5.0 — 28/12/2026 / Mudança: "não sou paciente" pede CPF + nascimento antes; quem já é paciente vai para o fluxo de paciente; quem já enviou só manda foto nova ou corrige celular e e-mail.
 * Versão 4.5 — 28/12/2026 / Mudança: leitura de foto mais tolerante; o erro diz formato e tamanho.
 * Versão 4.4 — 28/12/2026 / Mudança: fotos com dois botões, câmera e galeria (no Android a câmera não aparecia).
 * Versão 4.3 — 28/12/2026 / Mudança: e-mail obrigatório também para quem veio sem marcação.
 * Versão 4.2 — 28/12/2026 / Mudança: "não sou paciente" completa os campos vazios com o que o Klingo já tem (CPF + nascimento conferidos, com o celular preenchido).
 * Versão 4.1 — 28/12/2026 / Mudança: foto do documento principal (RG ou CNH), obrigatória no passo das fotos.
 * Versão 4.0 — 28/12/2026 / Mudança: "Não sou paciente" e foto do pedido médico e da carteirinha (só com a chave de ficha ligada no servidor).
 * Versão 3.0 — 21/12/2026 / Mudança: duas portas e duas filas, passo de contato com WhatsApp e senha na tela final (tudo só com a chave de fila ligada no servidor).
 * Versão 2.0 — 04/12/2026 / Mudança: etapa "Quem vai ser atendido?" (responsável + filhos), mensagens conforme o que está ligado no servidor e tela final sem "pronto" falso.
 * Versão 1.0 — 03/12/2026 / Mudança: primeira versão (protótipo visual).
 *
 * Nada é guardado no aparelho (nem localStorage): ao recarregar, começa do zero. O cadastro fica só na memória desta página.
 */
(function () {
  'use strict';
  const VERSAO = '20261231o';
  const API = window.CSI_CHECKIN_INTEGRACAO;

  // ---------- utilidades ----------
  function h(tag, attrs, ...filhos) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const f of filhos.flat()) if (f !== null && f !== undefined && f !== false) el.append(f instanceof Node ? f : String(f));
    return el;
  }
  const dig = (v) => String(v || '').replace(/\D/g, '');
  const ehCpf = (v) => {
    const d = dig(v);
    if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
    const dv = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
    return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
  };
  // "DD/MM/AAAA" -> "AAAA-MM-DD" (ou '' se a data não existe)
  const dataIso = (v) => {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(v || '').trim());
    if (!m) return '';
    const iso = `${m[3]}-${m[2]}-${m[1]}`;
    const d = new Date(iso + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : '';
  };
  const dataBr = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.split('-').reverse().join('/') : '');
  const MASCARA = {
    cpf: (d) => d.slice(0, 11).replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2'),
    data: (d) => d.slice(0, 8).replace(/(\d{2})(\d)/, '$1/$2').replace(/(\d{2})\/(\d{2})(\d)/, '$1/$2/$3'),
    fone: (d) => { d = d.slice(0, 11); if (d.length <= 2) return d; if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`; const meio = d.length === 11 ? 7 : 6; return `(${d.slice(0, 2)}) ${d.slice(2, meio)}-${d.slice(meio)}`; },
    cep: (d) => d.slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2'),
  };
  const mostrar = { cpf: (v) => MASCARA.cpf(dig(v)), fone: (v) => MASCARA.fone(dig(v)), cep: (v) => MASCARA.cep(dig(v)), data: dataBr, sexo: (v) => ({ M: 'Masculino', F: 'Feminino' }[v] || '') };
  const hojeIso = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

  // ---------- campos do cadastro (espelha docs/campos-cadastro.md) ----------
  // tipo: texto | cpf | data | fone | cep | email | sexo | uf ; so_leitura: o paciente vê, mas não altera (identidade ou recepção)
  const GRUPOS = [
    { id: 'pessoais', ic: '👤', titulo: 'Dados pessoais', campos: [
      { id: 'nome', rotulo: 'Nome', tipo: 'texto', so_leitura: 'Para mudar o nome, fale com a recepção.', largo: true },
      { id: 'cpf', rotulo: 'CPF', tipo: 'cpf', so_leitura: 'Usado para confirmar quem é você.' },
      { id: 'nascimento', rotulo: 'Data de nascimento', tipo: 'data', so_leitura: 'Usada para confirmar quem é você.' },
      { id: 'sexo', rotulo: 'Sexo', tipo: 'sexo' },
      { id: 'nome_social', rotulo: 'Nome social (se tiver)', tipo: 'texto', largo: true, max: 60 },
      { id: 'rg', rotulo: 'RG', tipo: 'texto', max: 20 },
      { id: 'mae', rotulo: 'Nome da mãe', tipo: 'texto', largo: true, max: 120 },
    ] },
    { id: 'contato', ic: '📱', titulo: 'Contato', campos: [
      { id: 'celular', rotulo: 'Celular', tipo: 'fone', obrigatorio: true },
      { id: 'telefone', rotulo: 'Telefone fixo', tipo: 'fone' },
      { id: 'email', rotulo: 'E-mail', tipo: 'email', largo: true, obrigatorio: true },
    ] },
    { id: 'endereco', ic: '🏠', titulo: 'Endereço', campos: [
      { id: 'cep', rotulo: 'CEP', tipo: 'cep' },
      { id: 'uf', rotulo: 'UF', tipo: 'uf' },
      { id: 'endereco', rotulo: 'Endereço (rua, avenida…)', tipo: 'texto', largo: true, max: 120 },
      { id: 'numero', rotulo: 'Número', tipo: 'texto', max: 10 },
      { id: 'complemento', rotulo: 'Complemento', tipo: 'texto', max: 60 },
      { id: 'bairro', rotulo: 'Bairro', tipo: 'texto', max: 60 },
      { id: 'cidade', rotulo: 'Cidade', tipo: 'texto', max: 60 },
    ] },
    { id: 'convenio', ic: '💳', titulo: 'Convênio', campos: [
      { id: 'operadora', rotulo: 'Operadora', tipo: 'texto', so_leitura: 'Para trocar de convênio, fale com a recepção.' },
      { id: 'plano', rotulo: 'Plano', tipo: 'texto', so_leitura: 'Para trocar de plano, fale com a recepção.' },
      { id: 'matricula', rotulo: 'Número da matrícula (carteirinha)', tipo: 'texto', max: 30, largo: true },
      { id: 'validade', rotulo: 'Validade da carteirinha', tipo: 'data' },
    ] },
  ];
  // Regra da clínica: só dá para continuar com tudo preenchido, menos Telefone fixo (e Convênio, que particular não tem).
  for (const G of GRUPOS) if (G.id !== 'convenio') for (const C of G.campos) if (C.id !== 'telefone' && C.id !== 'nome_social') C.obrigatorio = true;
  const campoDe = (chave) => { const [g, c] = chave.split('.'); const G = GRUPOS.find((x) => x.id === g); return { G, C: G && G.campos.find((x) => x.id === c) }; };
  const exibir = (C, v) => (v ? (mostrar[C.tipo] ? mostrar[C.tipo](v) : v) : '');

  // ---------- estado ----------
  const E = { etapa: 'inicio', tipo: null, contato: null, sessao: null, filhos: [], opcoes: { modo: 'nao', grava: 'nao', faz_checkin: 'nao', fila: 'nao', ficha: 'nao' }, fotos: { documento: [], pedido: [], carteirinha: [] }, semPedido: false, particular: false, marcacoes: [], escolhidas: new Set(), original: null, atual: null, grupo: null, resultado: null, aceite: false, ocupado: false, erro: '' };
  const raiz = document.getElementById('app');
  let estadoServidor = null;

  // Fila ligada no servidor = passo do contato e senha no fim. tipo 'novo' = não achado no Klingo (ficha para a recepção).
  // A decisão é TOMADA ao sair da tela inicial e não muda no meio do fluxo (a resposta do servidor pode chegar depois do primeiro toque).
  const filaOn = () => (E.etapa === 'inicio' ? E.opcoes.fila === 'sim' : E.usaFila === true);
  // Ficha ligada = cadastro de primeira vez e o passo das fotos (também decidido ao sair da tela inicial).
  const fichaOn = () => (E.etapa === 'inicio' ? E.opcoes.ficha === 'sim' : E.usaFicha === true);
  // Fotos: o pedido médico, para quem é novo, só quando o assunto é exame/consulta ou marcação.
  const pedePedido = () => E.tipo !== 'novo' || ['exame', 'marcar'].includes(E.novo?.assunto);
  const pedeFotos = () => fichaOn();
  const temFotos = () => pedeFotos() && (E.fotos.documento.length > 0 || pedePedido() && !E.semPedido && E.fotos.pedido.length > 0 || !semCarteirinha() && E.fotos.carteirinha.length > 0);
  const semCarteirinha = () => (E.tipo === 'novo' ? E.novo?.usaConvenio === 'particular' : E.particular);
  const etapas = () => {
    if (E.etapa === 'jaEnviada') return ['antes', 'jaEnviada'];
    const base = E.tipo === 'novo' ? ['antes', 'novo', 'confirmar', 'pronto'] : !filaOn() ? ['identificacao', 'marcacoes', 'conferir', 'confirmar', 'pronto']
      : ['identificacao', 'marcacoes', 'contato', 'conferir', 'confirmar', 'pronto'];
    if (pedeFotos()) base.splice(base.indexOf('confirmar'), 0, 'fotos');
    return base;
  };
  const antesDeConfirmar = () => (pedeFotos() ? 'fotos' : E.tipo === 'novo' ? 'novo' : 'conferir');
  const seguirParaConfirmar = () => { E.fotoPasso = 0; ir(pedeFotos() ? 'fotos' : 'confirmar'); };
  const NOMES = { antes: 'Identificação', jaEnviada: 'Já recebemos', novo: 'Seu cadastro', fotos: 'Fotos', identificacao: 'Identificação', quem: 'Quem vai ser atendido', marcacoes: 'Marcações de hoje', contato: 'Contato', conferir: 'Seus dados', corrigir: 'Seus dados', confirmar: 'Confirmar', pronto: 'Pronto' };
  const ASSUNTOS = [['exame', 'Fazer um exame ou consulta (sem marcação)'], ['marcar', 'Marcar um exame ou consulta'], ['resultado', 'Buscar resultado ou laudo'], ['outro', 'Outro assunto']];
  const NOME_FILA = { com_marcacao: 'Fila de quem tem marcação', sem_marcacao: 'Fila de quem não tem marcação' };
  const valorForm = (id, padrao) => (E.form && id in E.form ? E.form[id] : padrao);

  function ir(etapa) { if (E.etapa === 'inicio' && etapa !== 'inicio') { E.usaFila = E.opcoes.fila === 'sim'; E.usaFicha = E.opcoes.ficha === 'sim'; } E.etapa = etapa; E.erro = ''; desenhar(); }

  // Campos obrigatórios ainda vazios: [{G, C}]
  function faltando() {
    const f = [];
    for (const G of GRUPOS) for (const C of G.campos) if (C.obrigatorio && !String(E.atual[G.id][C.id] || '').trim()) f.push({ G, C });
    return f;
  }

  function alteracoes() {
    const a = {};
    if (!E.original) return a;   // porta "vim sem marcação": não há cadastro lido do Klingo
    for (const G of GRUPOS) for (const C of G.campos) {
      if (C.so_leitura) continue;
      const antes = E.original[G.id][C.id] || '', depois = E.atual[G.id][C.id] || '';
      if (antes !== depois) a[`${G.id}.${C.id}`] = depois;
    }
    return a;
  }

  // ---------- desenho ----------
  function progresso() {
    const ETAPAS = etapas();
    const etapa = E.etapa === 'corrigir' ? 'conferir' : E.etapa === 'quem' ? 'identificacao' : E.etapa;
    const i = ETAPAS.indexOf(etapa);
    if (i < 0) return null;
    const pct = Math.round(((i + 1) / ETAPAS.length) * 100);
    return h('div', { class: 'ck-prog' },
      h('div', { class: 'txt' }, h('span', {}, NOMES[E.etapa]), h('span', {}, `Passo ${i + 1} de ${ETAPAS.length}`)),
      h('div', { class: 'barra', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct, 'aria-label': 'Progresso do check-in' }, h('i', { style: `width:${pct}%` })));
  }

  // Ilustração da etapa (decorativa: o texto da tela já diz tudo). Vem de js/ilustracoes.js; se faltar, a tela segue sem ela.
  function cena(nome, alt) {
    const svg = (window.CSI_CENAS || {})[nome];
    if (!svg) return null;
    const el = h('div', { class: 'ck-cena' + (nome === 'pronto' ? ' verde' : ''), role: 'img', 'aria-label': alt });
    el.innerHTML = svg;
    return el;
  }

  function rodape(...bts) { return h('div', { class: 'ck-rodape' }, h('div', { class: 'lin' }, ...bts)); }
  const erroEl = () => h('p', { class: 'ck-erro', role: 'alert' }, E.erro || '');

  // ---------- cena 3D opcional (js/cena3d.js, carregada sob demanda) ----------
  // Só quando o aparelho e a rede aguentam e a pessoa não pediu menos movimento. Se algo falhar, fica a ilustração leve.
  function podeCena3d() {
    try {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
      const c = navigator.connection || {};
      if (c.saveData || /(^|-)2g$/.test(c.effectiveType || '')) return false;
      if (navigator.deviceMemory && navigator.deviceMemory < 2) return false;
      const cv = document.createElement('canvas');
      return !!(cv.getContext('webgl2') || cv.getContext('webgl'));
    } catch (e) { return false; }
  }
  async function montarCena3d() {
    const alvo = raiz.querySelector('.ck-cena.verde');
    if (!alvo || !podeCena3d()) return;
    const etapa = E.etapa;
    try {
      const mod = await import('./cena3d.js?v=' + VERSAO);
      if (E.etapa !== etapa || !alvo.isConnected) return;
      E.fim3d = mod.iniciar(alvo);
    } catch (e) { /* segue com a ilustração leve */ }
  }

  function desenhar() {
    if (E.fim3d) { E.fim3d(); E.fim3d = null; }
    const corpo = h('main', { class: 'ck-corpo', id: 'corpo' });
    const telas = { inicio: telaInicio, quem: telaQuem, marcacoes: telaMarcacoes, contato: telaContato, jaEnviada: telaJaEnviada, novo: telaNovo, fotos: telaFotos, conferir: telaConferir, corrigir: telaCorrigir,
      confirmar: E.tipo === 'novo' ? telaConfirmarNovo : telaConfirmar, pronto: E.tipo === 'novo' ? telaProntoNovo : telaPronto };
    const { conteudo, botoes } = telas[E.etapa]();
    corpo.append(...conteudo.filter(Boolean));
    raiz.replaceChildren(...[progresso(), corpo, botoes].filter(Boolean));
    const t = corpo.querySelector('h1');
    if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); }
    window.scrollTo(0, 0);
    if (E.etapa === 'pronto') montarCena3d();
  }

  // Uma porta só: CPF + nascimento. Quem decide o caminho é o sistema, não o paciente.
  function telaInicio() {
    const form = h('form', { class: 'ck-form', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); identificar(form); } },
      campoTexto({ id: 'cpf', rotulo: 'CPF do paciente', inputmode: 'numeric', placeholder: '000.000.000-00', mascara: 'cpf', valor: E.cpfDigitado || '' }),
      campoTexto({ id: 'nasc', rotulo: 'Data de nascimento', inputmode: 'numeric', placeholder: 'DD/MM/AAAA', mascara: 'data', valor: E.nascDigitado || '' }),
      h('button', { type: 'submit', class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true' }, 'Continuar'),   // Enter/"ir" do teclado envia
      erroEl());
    return {
      conteudo: [h('div', { class: 'ck-hero' },
        h('img', { src: 'img/logo-csi.svg', alt: 'CSI - Clínica de Saúde e Imagem', width: 180, height: 60 }),
        h('h1', {}, 'Faça seu check-in'),
        h('p', { class: 'sub' }, 'Digite o CPF e a data de nascimento de quem vai ser atendido.')),
        form,
        h('p', { class: 'ck-info' }, 'Paciente sem CPF? Fale com a recepção.'),
        h('div', { class: 'ck-hero' }, h('div', { class: 'ck-marca' }, h('img', { src: 'img/marca/logo-desenvoar.jpg', alt: 'Desenvoar - Núcleo Pediátrico', width: 640, height: 433 }),
          h('p', {}, 'Pediatria: atendimento do ', h('b', {}, 'Núcleo Pediátrico Desenvoar'), ', dentro da CSI.'))),
        h('p', { class: 'ck-info' }, 'Seus dados são usados só para o seu atendimento na CSI e não ficam guardados neste aparelho.')],
      botoes: rodape(h('button', { class: 'ck-bt', type: 'button', disabled: E.ocupado, onclick: () => identificar(form) }, E.ocupado ? 'Conferindo…' : 'Continuar')),
    };
  }

  function campoTexto(o) {
    const id = 'f-' + o.id;
    const inp = h('input', { id, name: o.id, type: o.type || 'text', inputmode: o.inputmode, autocomplete: o.autocomplete || 'off', placeholder: o.placeholder, value: o.valor || '', maxlength: o.max, readonly: o.readonly, 'aria-describedby': o.ajuda ? id + '-a' : null, 'aria-invalid': o.erro ? 'true' : null });
    if (o.mascara) inp.addEventListener('input', () => { inp.value = MASCARA[o.mascara](dig(inp.value)); });
    if (o.aoMudar) inp.addEventListener('input', () => o.aoMudar(inp.value));
    // ao digitar de novo, some o aviso de erro daquele campo
    inp.addEventListener('input', () => { const c = inp.closest('.ck-campo'); if (c && c.hasAttribute('data-erro')) { c.removeAttribute('data-erro'); inp.removeAttribute('aria-invalid'); c.querySelector('.msg')?.remove(); } });
    return h('div', { class: 'ck-campo' + (o.largo ? ' largo' : ''), id: 'c-' + o.id, hidden: o.oculto, 'data-erro': o.erro ? '' : null },
      h('label', { for: id }, o.rotulo), inp,
      o.ajuda ? h('small', { id: id + '-a' }, o.ajuda) : null,
      o.erro ? h('span', { class: 'msg' }, o.erro) : null);
  }

  // Campo de escolha (lista fechada) para as telas novas.
  function campoSelect(o) {
    const id = 'f-' + o.id;
    const sel = h('select', { id, name: o.id, 'aria-invalid': o.erro ? 'true' : null },
      [['', 'Escolha'], ...o.opcoes].map(([v, t]) => h('option', { value: v, selected: v === (o.valor || '') }, t)));
    sel.addEventListener('change', () => { const c = sel.closest('.ck-campo'); if (c && c.hasAttribute('data-erro')) { c.removeAttribute('data-erro'); sel.removeAttribute('aria-invalid'); c.querySelector('.msg')?.remove(); } if (o.aoMudar) o.aoMudar(sel.value); });
    return h('div', { class: 'ck-campo' + (o.largo ? ' largo' : ''), id: 'c-' + o.id, 'data-erro': o.erro ? '' : null },
      h('label', { for: id }, o.rotulo), sel, o.erro ? h('span', { class: 'msg' }, o.erro) : null);
  }

  async function identificar(form) {
    if (E.ocupado) return;
    E.cpfDigitado = form.cpf.value; E.nascDigitado = form.nasc.value;
    const cpf = dig(form.cpf.value), nasc = dataIso(form.nasc.value);
    if (!ehCpf(cpf)) { E.erro = 'Confira o CPF: algum número está errado.'; return desenhar(); }
    if (!nasc) { E.erro = 'Digite a data de nascimento assim: 20/05/1990.'; return desenhar(); }
    E.ocupado = true; E.erro = ''; desenhar();
    try {
      await estadoServidor;   // o caminho depende do que está ligado no servidor
      const r = await API.identificar({ cpf, nascimento: nasc });
      if (!r.ok) {
        // Não achou no Klingo: segue sozinho para a ficha (ou para "já recebemos").
        if ((r.motivo === 'nao_encontrado' || r.motivo === 'divergente') && E.opcoes.ficha === 'sim') return await seguirNovo(cpf, nasc);
        E.ocupado = false;
        // 'divergente' e 'nao_encontrado' recebem a MESMA mensagem: não revelar quem tem cadastro.
        E.erro = { bloqueado: 'Muitas tentativas. Procure a recepção.', desligado: 'O check-in pelo celular ainda não está disponível. Procure a recepção.', pre_cadastro: 'Seu cadastro ainda está incompleto no sistema. Procure a recepção.', erro: 'O sistema da clínica não respondeu. Tente de novo ou procure a recepção.' }[r.motivo]
          || 'Não encontramos esse CPF com essa data de nascimento. Confira os dados ou procure a recepção.';
        return desenhar();
      }
      E.sessao = r.sessao; E.tipo = null;
      E.filhos = API.filhos ? await API.filhos(E.sessao).catch(() => []) : [];
      if (E.filhos.length) { E.ocupado = false; return ir('quem'); }   // responsável com filhos: pergunta quem vai ser atendido
      await carregar();
    } catch (e) {
      E.ocupado = false; E.erro = 'O sistema da clínica não respondeu. Tente de novo ou procure a recepção.'; desenhar();
    }
  }

  // Lê marcações e cadastro de QUEM está em atendimento (o próprio ou o filho escolhido) e segue para as marcações.
  async function carregar() {
    const [marc, cad] = await Promise.all([API.marcacoesDeHoje(E.sessao), API.lerCadastro(E.sessao)]);
    E.marcacoes = marc.filter((m) => m.status === 'agendado');
    E.escolhidas = new Set(E.marcacoes.map((m) => m.id));
    E.original = cad; E.atual = JSON.parse(JSON.stringify(cad)); E.aceite = false; E.verTudo = false; E.form = null; E.errosForm = null;
    E.fotos = { documento: [], pedido: [], carteirinha: [] }; E.semPedido = false; E.particularCadastro = /particular/i.test(cad.convenio?.operadora || ''); E.particular = E.particularCadastro; E.fotosEnviadas = false; E.fotosFalharam = false; E.cientePedido = false;   // fotos são de UMA pessoa
    E.ocupado = false;
    ir('marcacoes');
  }

  function telaQuem() {
    const opcao = (ic, titulo, sub, id) => h('button', { class: 'ck-op', type: 'button', disabled: E.ocupado, onclick: () => escolherPaciente(id) },
      h('span', { class: 'ic', 'aria-hidden': 'true' }, ic), h('span', { class: 'tx' }, h('b', {}, titulo), h('small', {}, sub)));
    const nome = (n) => (n ? n.charAt(0) + n.slice(1).toLowerCase() : '');
    return {
      conteudo: [h('h1', {}, 'Quem vai ser atendido?'), h('p', { class: 'sub' }, 'Escolha o paciente. Dá para fazer o check-in de um de cada vez.'),
        h('div', { class: 'ck-lista', role: 'group', 'aria-label': 'Pacientes' },
          opcao('🙋', 'Eu mesmo(a)', 'O meu próprio atendimento', null),
          E.filhos.map((f) => opcao('🧒', nome(f.nome), f.nascimento ? 'Nascido(a) em ' + dataBr(f.nascimento) : 'Filho(a)', f.id))),
        erroEl()],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: recomecar }, 'Não sou eu')),
    };
  }

  async function escolherPaciente(id) {
    if (E.ocupado) return;
    E.ocupado = true; E.erro = ''; desenhar();
    try {
      const r = await API.escolher(E.sessao, id);
      if (!r.ok) {
        E.ocupado = false;
        E.erro = { filho_sem_cadastro: 'Não encontramos o cadastro dessa criança no sistema. Procure a recepção.', expirada: 'Passou muito tempo e a sessão terminou. Comece de novo.', sessao: 'A sessão terminou. Comece de novo.' }[r.motivo]
          || 'Não conseguimos abrir esse cadastro. Tente de novo ou procure a recepção.';
        return desenhar();
      }
      await carregar();
    } catch (e) {
      E.ocupado = false; E.erro = 'O sistema da clínica não respondeu. Tente de novo ou procure a recepção.'; desenhar();
    }
  }

  function telaMarcacoes() {
    const lista = E.marcacoes.length
      ? h('div', { class: 'ck-lista', role: 'group', 'aria-label': 'Marcações de hoje' }, E.marcacoes.map((m) => h('button', {
        class: 'ck-op', type: 'button', role: 'checkbox', 'aria-checked': String(E.escolhidas.has(m.id)),
        onclick: () => { E.escolhidas.has(m.id) ? E.escolhidas.delete(m.id) : E.escolhidas.add(m.id); desenhar(); },
      }, h('span', { class: 'ic', 'aria-hidden': 'true' }, '🩺'), h('span', { class: 'tx' }, h('b', {}, `${m.hora} · ${m.procedimento}`), h('small', {}, `${m.profissional} · ${m.unidade}`), h('small', {}, 'Marcação nº ', h('span', { class: 'ck-num' }, String(m.id)))))))
      : h('p', { class: 'ck-aviso' }, filaOn() ? 'Não achamos marcação para hoje. Você pode conferir seus dados e entrar na fila de quem não tem marcação; a recepção vai ajudar.' : 'Não achamos marcação para hoje. Você pode conferir seus dados mesmo assim; depois, procure a recepção.');
    return {
      conteudo: [cena('marcacoes', 'Desenho de um calendário com dois itens marcados'), h('h1', {}, `Olá, ${primeiroNome()}!`), E.marcacoes.length ? h('p', { class: 'sub' }, 'Estas são as suas marcações de hoje. Toque para tirar alguma do check-in.') : null, lista],
      botoes: rodape(E.filhos.length ? h('button', { class: 'ck-bt sec', type: 'button', onclick: () => ir('quem') }, 'Trocar paciente') : h('button', { class: 'ck-bt sec', type: 'button', onclick: recomecar }, 'Não sou eu'), h('button', { class: 'ck-bt', type: 'button', onclick: () => { if (filaOn()) iniciarContato(); ir(filaOn() ? 'contato' : 'conferir'); } }, 'Continuar')),
    };
  }
  const primeiroNome = () => { const n = (E.original?.pessoais?.nome || '').split(' ')[0] || ''; return n.charAt(0) + n.slice(1).toLowerCase(); };

  function tabelaGrupo(G, comAntes) {
    return h('table', { class: 'ck-dados' }, h('tbody', {}, G.campos.map((C) => {
      const v = E.atual[G.id][C.id] || '', antes = E.original[G.id][C.id] || '', mudou = !C.so_leitura && v !== antes;
      const falta = C.obrigatorio && !v;
      return h('tr', { class: mudou ? 'mudou' : falta ? 'falta' : null },
        h('td', {}, C.rotulo),
        h('td', {}, comAntes && mudou ? h('span', { class: 'ck-antes' }, exibir(C, antes) || '(vazio)') : null,
          v ? h('b', {}, exibir(C, v)) : h('span', { class: 'vazio' }, falta ? 'falta preencher' : 'não informado'),
          C.id === 'validade' && v && v < hojeIso() ? h('span', { class: 'ck-badge vencida' }, 'vencida') : null));
    })));
  }

  // O paciente não precisa ler o cadastro inteiro: completo = resumo; faltando = só o que falta; a lista toda é opcional.
  function telaConferir() {
    if (!E.verTudo) {
      const f = faltando();
      if (!f.length) return telaResumo();
      if (!f.some(({ C }) => C.so_leitura)) return telaFaltando(f);   // campo travado vazio: a lista completa explica e manda à recepção
    }
    return telaDadosCompletos();
  }
  const linkVerTudo = () => h('button', { class: 'ck-link', type: 'button', onclick: () => { E.verTudo = true; E.form = null; E.errosForm = null; ir('conferir'); } }, 'Ver ou corrigir meus dados');
  const voltarContato = () => (filaOn() ? h('button', { class: 'ck-bt sec', type: 'button', onclick: () => { E.form = null; E.errosForm = null; ir('contato'); } }, 'Voltar') : null);

  function telaResumo() {
    const n = Object.keys(alteracoes()).length, { pessoais: p, contato: ct, convenio: cv } = E.atual;
    const lin = (rot, ...v) => h('tr', {}, h('td', {}, rot), h('td', {}, ...v));
    return {
      conteudo: [cena('conferir', 'Desenho de uma pilha de cartões de cadastro com um visto'), h('h1', {}, 'Está tudo certo?'),
        h('section', { class: 'ck-card' }, h('table', { class: 'ck-dados' }, h('tbody', {},
          lin('Nome', h('b', {}, p.nome)),
          lin('Nascimento', h('b', {}, dataBr(p.nascimento))),
          lin('Celular', h('b', {}, mostrar.fone(ct.celular))),
          lin('E-mail', h('b', {}, ct.email)),
          lin('Convênio', cv.operadora ? h('b', {}, cv.operadora) : h('span', { class: 'vazio' }, 'não informado'),
            cv.validade && cv.validade < hojeIso() ? h('span', { class: 'ck-badge vencida' }, 'carteirinha vencida') : null)))),
        linkVerTudo(),
        n ? h('p', { class: 'ck-info' }, `${n} ${n === 1 ? 'alteração' : 'alterações'} para enviar.`) : null],
      botoes: rodape(voltarContato(), h('button', { class: 'ck-bt', type: 'button', onclick: () => seguirParaConfirmar() }, 'Está tudo certo')),
    };
  }

  function telaFaltando(f) {
    // a lista de campos fica fixa enquanto a pessoa preenche (um redesenho por erro não pode sumir com o que já foi digitado)
    const erros = E.errosForm || {};
    const form = h('form', { class: 'ck-form', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); salvarFaltando(f, form); } },
      h('div', { class: 'ck-grade' }, f.map(({ G, C }) => campoCadastro(G, C, erros))));
    return {
      conteudo: [h('h1', {}, 'Complete seu cadastro'), h('p', { class: 'sub' }, f.length === 1 ? 'Só falta uma informação.' : `Só faltam ${f.length} informações.`), form, linkVerTudo()],
      botoes: rodape(voltarContato(), h('button', { class: 'ck-bt', type: 'button', onclick: () => salvarFaltando(f, form) }, 'Continuar')),
    };
  }

  function salvarFaltando(f, form) {
    const lido = {}, erros = {};
    for (const { C } of f) {
      lido[C.id] = String(form.elements[C.id].value || '').trim();
      const e = validar(C, lido[C.id]);
      if (e) erros[C.id] = e;
    }
    if (Object.keys(erros).length) { E.form = lido; E.errosForm = erros; desenhar(); const p = raiz.querySelector('[aria-invalid="true"]'); if (p) p.focus(); return; }
    for (const { G, C } of f) E.atual[G.id][C.id] = valorLimpo(C, lido[C.id]);
    E.form = null; E.errosForm = null; seguirParaConfirmar();
  }

  function telaDadosCompletos() {
    const n = Object.keys(alteracoes()).length;
    const f = faltando(), nomes = f.map(({ C }) => C.rotulo).join(', ');
    const soRecepcao = f.some(({ C }) => C.so_leitura);
    return {
      conteudo: [cena('conferir', 'Desenho de uma pilha de cartões de cadastro com um visto'), h('h1', {}, 'Confira seus dados'),
        h('p', { class: 'sub' }, 'É assim que seu cadastro está na clínica. Se algo estiver errado ou faltando, toque em Corrigir.'),
        ...GRUPOS.filter((G) => !(filaOn() && G.id === 'contato')).map((G) => h('section', { class: 'ck-card', 'aria-labelledby': 'g-' + G.id },
          h('div', { class: 'ck-card-topo' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, G.ic), h('h2', { id: 'g-' + G.id }, G.titulo),
            h('button', { class: 'ck-link', type: 'button', 'aria-label': 'Corrigir ' + G.titulo, onclick: () => { E.grupo = G.id; ir('corrigir'); } }, 'Corrigir')),
          tabelaGrupo(G, true))),
        f.length ? h('p', { class: 'ck-aviso', role: 'alert' }, `Para continuar, falta preencher: ${nomes}. Toque em Corrigir no quadro correspondente.` + (soRecepcao ? ' O que você não puder alterar aqui, peça na recepção.' : '')) : null,
        n ? h('p', { class: 'ck-info' }, `${n} ${n === 1 ? 'alteração' : 'alterações'} para enviar.`) : null],
      botoes: rodape(filaOn() ? h('button', { class: 'ck-bt sec', type: 'button', onclick: () => ir('contato') }, 'Voltar') : null,
        h('button', { class: 'ck-bt', type: 'button', disabled: f.length > 0, onclick: () => { if (!faltando().length) seguirParaConfirmar(); } }, n ? 'Revisar e confirmar' : 'Está tudo certo')),
    };
  }

  // ---------- contato: celular, WhatsApp, telefone e e-mail ----------
  function iniciarContato() {
    if (E.contato) return;
    const c = (E.atual && E.atual.contato) || {};
    E.contato = { celular: c.celular || '', telefone: c.telefone || '', email: c.email || '', zap: 'sim', outroZap: '' };
  }
  // Número do WhatsApp que vai ao servidor ('' = não usa WhatsApp).
  const whatsappFinal = () => (E.contato.zap === 'sim' ? E.contato.celular : E.contato.zap === 'outro' ? E.contato.outroZap : '');
  const contatoParaApi = () => (filaOn() && E.contato ? { celular: E.contato.celular, telefone: E.contato.telefone, email: E.contato.email, whatsapp: whatsappFinal() } : undefined);

  // O normal é o celular ser o WhatsApp: a pessoa só marca quando não for.
  function marcasZap(zap) {
    const marca = (valor, texto) => h('label', { class: 'ck-chk' }, h('input', { type: 'checkbox', id: 'f-zap-' + valor, name: 'zap-' + valor, checked: zap === valor,
      onchange: (ev) => {
        if (ev.target.checked) { const par = raiz.querySelector('#f-zap-' + (valor === 'outro' ? 'nao' : 'outro')); if (par) par.checked = false; }
        const o = raiz.querySelector('#c-outroZap'); if (o) o.hidden = !raiz.querySelector('#f-zap-outro').checked;
      } }), h('span', {}, texto));
    return h('div', { class: 'ck-marcas' }, marca('outro', 'Meu WhatsApp é outro número'), marca('nao', 'Não uso WhatsApp'));
  }
  const zapMarcado = (form) => (form.elements['zap-outro'].checked ? 'outro' : form.elements['zap-nao'].checked ? 'nao' : 'sim');
  // Telefone fixo quase ninguém usa: só aparece se já houver um ou se a pessoa pedir.
  function outroTelefone(valor, erro) {
    const campo = campoTexto({ id: 'telefone', rotulo: 'Outro telefone', largo: true, oculto: !valor && !erro, inputmode: 'tel', mascara: 'fone', valor, erro });
    const link = valor || erro ? null : h('button', { class: 'ck-link', type: 'button', onclick: (ev) => { campo.hidden = false; ev.target.hidden = true; campo.querySelector('input').focus(); } }, 'Adicionar outro telefone');
    return [campo, link];
  }

  function telaContato() {
    iniciarContato();
    const c = E.contato, er = E.errosForm || {};
    const zap = valorForm('zap', c.zap);
    const [campoFixo, addFixo] = outroTelefone(valorForm('telefone', mostrar.fone(c.telefone)), er.telefone);
    const form = h('form', { class: 'ck-form', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); salvarContato(form); } },
      h('div', { class: 'ck-grade' },
        campoTexto({ id: 'celular', rotulo: 'Celular (WhatsApp)', largo: true, inputmode: 'tel', mascara: 'fone', autocomplete: 'tel', placeholder: '(71) 99999-9999', valor: valorForm('celular', mostrar.fone(c.celular)), erro: er.celular }),
        marcasZap(zap),
        campoTexto({ id: 'outroZap', rotulo: 'Número do WhatsApp', largo: true, oculto: zap !== 'outro', inputmode: 'tel', mascara: 'fone', placeholder: '(71) 99999-9999', valor: valorForm('outroZap', mostrar.fone(c.outroZap)), erro: er.outroZap }),
        campoTexto({ id: 'email', rotulo: 'E-mail', largo: true, type: 'email', inputmode: 'email', autocomplete: 'email', placeholder: 'nome@exemplo.com', valor: valorForm('email', c.email), erro: er.email }),
        campoFixo, addFixo));
    return {
      conteudo: [h('h1', {}, 'Como podemos falar com você?'),
        h('p', { class: 'sub' }, 'Usamos só para avisar sobre o seu atendimento, resultados e remarcações.'), form],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: () => { E.form = null; E.errosForm = null; ir('marcacoes'); } }, 'Voltar'),
        h('button', { class: 'ck-bt', type: 'button', onclick: () => salvarContato(form) }, 'Continuar')),
    };
  }

  function salvarContato(form) {
    const v = (id) => String(form.elements[id]?.value || '').trim();
    const lido = { celular: v('celular'), zap: zapMarcado(form), outroZap: v('outroZap'), telefone: v('telefone'), email: v('email') };
    const erros = {};
    const cel = { id: 'celular', tipo: 'fone', obrigatorio: true };
    const e1 = validar(cel, lido.celular); if (e1) erros.celular = e1;
    if (lido.zap === 'outro') { const e = validar(cel, lido.outroZap); if (e) erros.outroZap = e; }
    const e3 = validar({ id: 'telefone', tipo: 'fone' }, lido.telefone); if (e3) erros.telefone = e3;
    const e4 = validar({ id: 'email', tipo: 'email', obrigatorio: true }, lido.email); if (e4) erros.email = e4;
    if (Object.keys(erros).length) { E.form = lido; E.errosForm = erros; desenhar(); const p = raiz.querySelector('[aria-invalid="true"]'); if (p) p.focus(); return; }
    E.contato = { celular: dig(lido.celular), telefone: dig(lido.telefone), email: lido.email.toLowerCase(), zap: lido.zap, outroZap: lido.zap === 'outro' ? dig(lido.outroZap) : '' };
    if (E.atual) Object.assign(E.atual.contato, { celular: E.contato.celular, telefone: E.contato.telefone, email: E.contato.email });   // vira correção do cadastro no Klingo (se mudou)
    E.form = null; E.errosForm = null;
    ir('conferir');
  }

  // ---------- primeira vez: não achado no Klingo com esse CPF + nascimento ----------
  // Quem já enviou a ficha não preenche de novo (e não vê o que enviou: esses dois dados são fáceis de descobrir).
  async function seguirNovo(cpf, nasc) {
    const r = await API.acharFicha({ cpf, nascimento: nasc });
    E.ocupado = false; E.tipo = 'novo'; E.aceite = false; E.form = null; E.errosForm = null; E.sessao = null; E.filhos = [];
    E.fotos = { documento: [], pedido: [], carteirinha: [] }; E.semPedido = false; E.particular = false; E.particularCadastro = false; E.cientePedido = false; E.verTudoNovo = false;
    E.novoPasso = 0; E.cepPostos = {};
    if (r.achou) { E.ja = { cpf, nascimento: nasc, senha: r.senha, celular: '', email: '', enviado: false }; return ir('jaEnviada'); }
    E.novo = { ...(E.novo?.cpf === cpf ? E.novo : {}), cpf, nascimento: nasc };
    ir('novo');
  }
  function telaJaEnviada() {
    const j = E.ja;
    const celular = campoTexto({ id: 'celular', rotulo: 'Celular novo (só se mudou)', largo: true, mascara: 'fone', inputmode: 'tel', valor: j.celular, erro: (E.errosForm || {}).celular });
    celular.addEventListener('input', (ev) => { j.celular = ev.target.value; });
    const email = campoTexto({ id: 'email', rotulo: 'E-mail novo (só se mudou ou estava errado)', largo: true, type: 'email', inputmode: 'email', valor: j.email, erro: (E.errosForm || {}).email });
    email.addEventListener('input', (ev) => { j.email = ev.target.value; });
    return {
      conteudo: [h('h1', {}, 'Já recebemos seus dados'), h('p', { class: 'sub' }, j.senha ? 'Não precisa preencher de novo. ' + avisoEspera('nome ou à sua senha') : 'Não precisa preencher de novo. Diga na recepção que você chegou.'),
        j.senha ? h('p', { class: 'ck-aviso' }, `Sua senha de hoje é ${j.senha}.`) : null,
        j.enviado ? h('p', { class: 'ck-aviso', role: 'status' }, 'Atualização enviada.') : null,
        h('p', { class: 'ck-info' }, 'Se faltou alguma foto, ou o celular ou o e-mail está errado, envie abaixo.'),
        h('form', { class: 'ck-form', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); atualizarFicha(); } }, celular, email),
        blocoFotos('documento'), blocoFotos('pedido'), E.fotos.pedido.length ? cienciaPedido() : null, blocoFotos('carteirinha'), erroEl()],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: recomecar }, 'Concluir'), h('button', { class: 'ck-bt', type: 'button', disabled: E.ocupado, onclick: atualizarFicha }, E.ocupado ? 'Enviando…' : 'Enviar atualização')),
    };
  }
  async function atualizarFicha() {
    if (E.ocupado) return;
    const j = E.ja, cel = dig(j.celular), mail = j.email.trim().toLowerCase(), temFoto = Object.values(E.fotos).some((l) => l.length);
    E.errosForm = null; E.erro = ''; j.enviado = false;
    if (cel && (cel.length !== 11 || cel[2] !== '9')) { E.errosForm = { celular: 'Celular com DDD: (71) 99999-9999.' }; return desenhar(); }
    if (mail && validar({ id: 'email', tipo: 'email' }, mail)) { E.errosForm = { email: 'Confira o e-mail.' }; return desenhar(); }
    if (E.fotos.pedido.length && !E.cientePedido) { E.erro = 'Marque que está ciente das regras do pedido médico.'; return desenhar(); }
    if (!cel && !mail && !temFoto) { E.erro = 'Anexe uma foto ou digite o celular ou e-mail novo.'; return desenhar(); }
    E.ocupado = true; desenhar();
    const fotos = Object.fromEntries(Object.entries(E.fotos).map(([k, l]) => [k, l.map((u) => u.split(',')[1])]));
    const r = await API.completarFicha({ cpf: j.cpf, nascimento: j.nascimento, celular: cel, email: mail, fotos });
    E.ocupado = false;
    if (r.ok) { j.enviado = true; j.celular = ''; j.email = ''; E.fotos = { documento: [], pedido: [], carteirinha: [] }; }
    else E.erro = r.motivo === 'bloqueado' ? 'Muitos envios. Procure a recepção.' : 'Não conseguimos enviar. Tente de novo ou procure a recepção.';
    desenhar();
  }
  const CAMPOS_NOVO = [
    { id: 'nome', passo: 0, rotulo: 'Nome completo', largo: true, max: 120, autocomplete: 'name', obrigatorio: true },
    { id: 'cpf', rotulo: 'CPF', tipo: 'cpf' },                          // vêm da primeira tela: só aparecem no resumo
    { id: 'nascimento', rotulo: 'Data de nascimento', tipo: 'data' },
    { id: 'sexo', passo: 0, rotulo: 'Sexo', opcoes: [['F', 'Feminino'], ['M', 'Masculino']], largo: true, obrigatorio: true },
    { id: 'mae', passo: 0, rotulo: 'Nome da mãe', largo: true, max: 120 },
    { id: 'celular', passo: 1, rotulo: 'Celular', tipo: 'fone', obrigatorio: true },
    { id: 'outroZap', passo: 1, rotulo: 'WhatsApp', tipo: 'fone' },
    { id: 'email', passo: 1, rotulo: 'E-mail', tipo: 'email', obrigatorio: true },
    { id: 'telefone', passo: 1, rotulo: 'Outro telefone', tipo: 'fone' },
    { id: 'cep', passo: 2, rotulo: 'CEP', tipo: 'cep', autocomplete: 'postal-code', largo: true, obrigatorio: true },
    { id: 'numero', passo: 2, rotulo: 'Número', max: 10, obrigatorio: true },
    { id: 'complemento', passo: 2, rotulo: 'Complemento (se tiver)', max: 60 },
    { id: 'endereco', passo: 2, rotulo: 'Endereço (rua, avenida…)', largo: true, max: 120, obrigatorio: true, doCep: true },
    { id: 'bairro', passo: 2, rotulo: 'Bairro', max: 60, obrigatorio: true, doCep: true },
    { id: 'cidade', passo: 2, rotulo: 'Cidade', max: 60, obrigatorio: true, doCep: true },
    { id: 'uf', passo: 2, rotulo: 'UF', opcoes: UFS.map((u) => [u, u]), obrigatorio: true, doCep: true },
    { id: 'assunto', passo: 3, rotulo: 'O que você precisa?', opcoes: ASSUNTOS, largo: true, obrigatorio: true },
    { id: 'usaConvenio', passo: 3, rotulo: 'Vai usar convênio?', opcoes: [['sim', 'Sim, tenho convênio'], ['particular', 'Não, é particular']], largo: true, obrigatorio: true },
    { id: 'convenio', passo: 3, rotulo: 'Nome do convênio', largo: true, max: 60, soConvenio: true, obrigatorio: true },
    { id: 'matricula', passo: 3, rotulo: 'Número da carteirinha', max: 30, soConvenio: true },
    { id: 'validade', passo: 3, rotulo: 'Validade da carteirinha', tipo: 'data', soConvenio: true },
  ];
  const PASSOS_NOVO = ['Quem é você?', 'Como falamos com você?', 'Onde você mora?', 'Convênio e motivo'];
  const limpoNovo = (C, v) => (['cpf', 'fone', 'cep'].includes(C.tipo) ? dig(v) : C.tipo === 'data' ? dataIso(v) : C.tipo === 'email' ? v.toLowerCase() : C.opcoes ? v : v.toUpperCase());

  function telaNovo() {
    const er = E.errosForm || {}, d = E.novo || {}, passo = E.novoPasso || 0;
    const bruto = (C) => valorForm(C.id, C.tipo === 'data' ? dataBr(d[C.id]) : mostrar[C.tipo] ? mostrar[C.tipo](d[C.id] || '') : C.id === 'convenio' && d.usaConvenio === 'particular' ? '' : d[C.id] || '');
    const usa = valorForm('usaConvenio', d.usaConvenio || ''), zap = valorForm('zap', d.zap || 'sim');
    const campo = (C) => {
      const el = C.opcoes
        ? campoSelect({ id: C.id, rotulo: C.rotulo, largo: C.largo, opcoes: C.opcoes, valor: bruto(C), erro: er[C.id],
          aoMudar: C.id === 'usaConvenio' ? (v) => CAMPOS_NOVO.filter((x) => x.soConvenio).forEach((x) => { raiz.querySelector('#c-' + x.id).hidden = v !== 'sim'; }) : null })
        : campoTexto({ id: C.id, rotulo: C.rotulo, largo: C.largo, max: C.max, autocomplete: C.autocomplete, valor: bruto(C), erro: er[C.id], type: C.tipo === 'email' ? 'email' : 'text',
          mascara: ['data', 'fone', 'cep'].includes(C.tipo) ? C.tipo : null, inputmode: { data: 'numeric', cep: 'numeric', fone: 'tel', email: 'email' }[C.tipo] });
      if (C.soConvenio) el.hidden = usa !== 'sim';
      return el;
    };
    const porId = (id) => campo(CAMPOS_NOVO.find((C) => C.id === id));
    let campos;
    if (passo === 1) {
      const [fixo, add] = outroTelefone(valorForm('telefone', mostrar.fone(d.telefone || '')), er.telefone);
      campos = [campoTexto({ id: 'celular', rotulo: 'Celular (WhatsApp)', largo: true, inputmode: 'tel', mascara: 'fone', autocomplete: 'tel', placeholder: '(71) 99999-9999', valor: valorForm('celular', mostrar.fone(d.celular || '')), erro: er.celular }),
        marcasZap(zap),
        campoTexto({ id: 'outroZap', rotulo: 'Número do WhatsApp', largo: true, oculto: zap !== 'outro', inputmode: 'tel', mascara: 'fone', valor: valorForm('outroZap', mostrar.fone(d.outroZap || '')), erro: er.outroZap }),
        porId('email'), fixo, add];
    } else {
      campos = CAMPOS_NOVO.filter((C) => C.passo === passo).map(campo);
      if (passo === 2) campos.splice(1, 0, ...acharCep());   // logo abaixo do CEP
    }
    const form = h('form', { class: 'ck-form', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); salvarNovo(form); } }, h('div', { class: 'ck-grade' }, campos));
    if (passo === 2) ligarCep(form, er);
    return {
      conteudo: [h('h1', {}, PASSOS_NOVO[passo]), h('p', { class: 'sub' }, `${passo + 1} de ${PASSOS_NOVO.length}. ` + (passo ? '' : 'É sua primeira vez aqui: a recepção usa estes dados para fazer o seu cadastro.')),
        passo ? null : h('p', { class: 'ck-info' }, `Já veio aqui antes? Toque em Voltar e confira o CPF e a data (${dataBr(d.nascimento)}).`),
        form],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: () => voltarNovo(form) }, 'Voltar'), h('button', { class: 'ck-bt', type: 'button', onclick: () => salvarNovo(form) }, 'Continuar')),
    };
  }

  // Rua, bairro, cidade e UF só aparecem depois do CEP, já preenchidos (ou vazios, se o CEP não for achado). O que a pessoa digitou não é trocado.
  function ligarCep(form, er) {
    const doCep = CAMPOS_NOVO.filter((C) => C.doCep);
    const mostrarResto = (sim) => doCep.forEach((C) => { form.querySelector('#c-' + C.id).hidden = !sim; });
    mostrarResto(doCep.some((C) => form.elements[C.id].value || er[C.id]));
    let pedido = '';
    form.elements.cep.addEventListener('input', async () => {
      const cep = dig(form.elements.cep.value);
      if (cep.length !== 8 || cep === pedido) return;
      pedido = cep;
      const r = API.buscarCep ? await API.buscarCep(cep) : null;
      if (!form.isConnected || dig(form.elements.cep.value) !== cep) return;
      for (const C of doCep) {
        const el = form.elements[C.id];
        if (el.value && el.value !== E.cepPostos[C.id]) continue;
        el.value = E.cepPostos[C.id] = String((r && r[C.id]) || '').toUpperCase();
      }
      mostrarResto(true);
    });
  }

  // Não sabe o CEP: procura pelo nome da rua (o ViaCEP não busca só por bairro; o bairro serve para filtrar) e a pessoa escolhe na lista.
  const semAcento = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  function acharCep() {
    const d = E.novo || {};
    const rua = campoTexto({ id: 'buscaRua', rotulo: 'Nome da rua ou avenida', largo: true, max: 80 });
    const bairro = campoTexto({ id: 'buscaBairro', rotulo: 'Bairro (ajuda a achar)', largo: true, max: 60 });
    const cidade = campoTexto({ id: 'buscaCidade', rotulo: 'Cidade', max: 60, valor: d.cidade || 'SALVADOR' });
    const uf = campoSelect({ id: 'buscaUf', rotulo: 'UF', opcoes: UFS.map((u) => [u, u]), valor: d.uf || 'BA' });
    const aviso = h('p', { class: 'ck-info', role: 'status' }), lista = h('div', { class: 'ck-lista' });
    const bt = h('button', { class: 'ck-bt sec', type: 'button', onclick: () => procurar() }, 'Procurar');
    const painel = h('div', { class: 'ck-busca-cep', hidden: true }, h('div', { class: 'ck-grade' }, rua, bairro, cidade, uf), bt, aviso, lista);
    painel.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.tagName === 'INPUT') { ev.preventDefault(); procurar(); } });
    const abrir = h('button', { class: 'ck-link', type: 'button', 'aria-expanded': 'false', onclick: () => { painel.hidden = !painel.hidden; abrir.setAttribute('aria-expanded', String(!painel.hidden)); if (!painel.hidden) rua.querySelector('input').focus(); } }, 'Não sei meu CEP');
    const valor = (el) => el.querySelector('input, select').value.trim();
    function escolher(r) {
      const form = painel.closest('form');
      form.elements.cep.value = mostrar.cep(r.cep);
      form.querySelector('#c-cep .msg')?.remove(); form.querySelector('#c-cep').removeAttribute('data-erro'); form.elements.cep.removeAttribute('aria-invalid');
      for (const C of CAMPOS_NOVO.filter((x) => x.doCep)) { form.elements[C.id].value = E.cepPostos[C.id] = String(r[C.id] || '').toUpperCase(); form.querySelector('#c-' + C.id).hidden = false; }
      painel.hidden = true; abrir.setAttribute('aria-expanded', 'false');
      form.elements.numero.focus();
    }
    async function procurar() {
      const q = { rua: valor(rua), cidade: valor(cidade), uf: valor(uf) };
      lista.replaceChildren();
      if (q.rua.length < 3 || q.cidade.length < 3 || !q.uf) { aviso.textContent = 'Digite a rua (3 letras ou mais), a cidade e a UF.'; return; }
      aviso.textContent = 'Procurando…'; bt.disabled = true;
      const achados = API.procurarCep ? await API.procurarCep(q) : null;
      bt.disabled = false;
      if (!painel.isConnected) return;
      const b = semAcento(valor(bairro)), doBairro = b ? (achados || []).filter((r) => semAcento(r.bairro).includes(b)) : [];
      const opcoes = (doBairro.length ? doBairro : achados || []).slice(0, 10);
      aviso.textContent = !achados ? 'A busca não respondeu. Tente de novo ou pergunte o CEP na recepção.'
        : !opcoes.length ? 'Não achamos essa rua. Confira o nome ou pergunte o CEP na recepção.'
        : b && !doBairro.length ? 'Não achamos nesse bairro. Veja se é um destes:' : 'Toque no seu endereço:';
      lista.replaceChildren(...opcoes.map((r) => h('button', { class: 'ck-op', type: 'button', onclick: () => escolher(r) },
        h('span', { class: 'tx' }, h('b', {}, r.endereco), h('small', {}, [r.bairro, r.complemento, 'CEP ' + mostrar.cep(r.cep)].filter(Boolean).join(' · '))))));
    }
    return [abrir, painel];
  }

  // Lê o passo da tela (sem validar).
  function lerPasso(form) {
    const lido = {};
    for (const C of CAMPOS_NOVO) if (C.passo === (E.novoPasso || 0) && form.elements[C.id]) lido[C.id] = String(form.elements[C.id].value || '').trim();
    if (form.elements['zap-outro']) lido.zap = zapMarcado(form);
    return lido;
  }
  function guardar(lido) {
    for (const C of CAMPOS_NOVO) if (C.id in lido) E.novo[C.id] = limpoNovo(C, lido[C.id]);
    if (lido.zap) E.novo.zap = lido.zap;
  }
  function voltarNovo(form) {
    guardar(lerPasso(form));
    E.form = null; E.errosForm = null;
    if (!E.novoPasso) return ir('inicio');
    E.novoPasso -= 1; ir('novo');
  }
  function salvarNovo(form) {
    const lido = lerPasso(form), erros = {};
    for (const C of CAMPOS_NOVO) {
      if (!(C.id in lido) || (C.soConvenio && lido.usaConvenio !== 'sim') || (C.id === 'outroZap' && lido.zap !== 'outro')) continue;
      const v = lido[C.id];
      const e = !v ? (C.obrigatorio || C.id === 'outroZap' ? (C.opcoes ? 'Escolha uma opção.' : 'Campo obrigatório.') : '')
        : C.id === 'nome' ? (v.split(/\s+/).filter((x) => x.length > 1).length < 2 ? 'Digite nome e sobrenome.' : '')
        : validar({ id: C.id === 'outroZap' ? 'celular' : C.id, tipo: C.tipo }, v);
      if (e) erros[C.id] = e;
    }
    if (Object.keys(erros).length) { E.form = lido; E.errosForm = erros; desenhar(); const p = raiz.querySelector('[aria-invalid="true"]'); if (p) p.focus(); return; }
    guardar(lido);
    E.form = null; E.errosForm = null;
    if ((E.novoPasso || 0) < PASSOS_NOVO.length - 1) { E.novoPasso = (E.novoPasso || 0) + 1; return ir('novo'); }
    const d = E.novo;
    if (d.usaConvenio !== 'sim') Object.assign(d, { convenio: 'PARTICULAR', matricula: '', validade: '' });
    if (d.zap !== 'outro') d.outroZap = '';
    d.whatsapp = d.zap === 'sim' ? d.celular : d.outroZap;
    seguirParaConfirmar();
  }
  const RESUMO_NOVO = ['nome', 'nascimento', 'celular', 'email', 'assunto', 'convenio'];
  function telaConfirmarNovo() {
    const d = E.novo;
    const lin = (C) => { const v = d[C.id]; if (!v || C.id === 'usaConvenio' || (!E.verTudoNovo && !RESUMO_NOVO.includes(C.id))) return null;
      const texto = C.opcoes ? (C.opcoes.find((o) => o[0] === v) || [v, v])[1] : mostrar[C.tipo] ? mostrar[C.tipo](v) : v;
      return h('tr', {}, h('td', {}, C.rotulo), h('td', {}, h('b', {}, texto))); };
    const aceite = h('label', { class: 'ck-chk' }, h('input', { type: 'checkbox', checked: E.aceite, onchange: (ev) => { E.aceite = ev.target.checked; desenhar(); } }),
      h('span', {}, 'Confirmo que os dados estão corretos e autorizo a CSI a usá-los, com as fotos, para o meu cadastro e atendimento.'));
    return {
      conteudo: [h('h1', {}, 'Confirmar'), h('p', { class: 'sub' }, 'Confira o resumo antes de enviar.'),
        cartao('🙋', 'Seus dados', h('table', { class: 'ck-dados' }, h('tbody', {}, CAMPOS_NOVO.map(lin)))),
        h('button', { class: 'ck-link', type: 'button', 'aria-expanded': String(!!E.verTudoNovo), onclick: () => { E.verTudoNovo = !E.verTudoNovo; desenhar(); } }, E.verTudoNovo ? 'Ver menos' : 'Ver todos os dados'),
        linhaAnexos(), aceite, erroEl()],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: () => ir(antesDeConfirmar()) }, 'Voltar'),
        h('button', { class: 'ck-bt verde', type: 'button', disabled: !E.aceite || E.ocupado, onclick: confirmar }, E.ocupado ? 'Enviando…' : 'Enviar para a recepção')),
    };
  }

  // ---------- fotos do pedido médico e da carteirinha (reduzidas no aparelho antes de enviar; ficam só na memória) ----------
  const FOTOS = { documento: { titulo: 'Documento principal (RG ou CNH)', ic: '🪪', max: 2, ajuda: 'Do paciente. Frente e verso.' }, pedido: { titulo: 'Pedido médico', ic: '📄', max: 3 }, carteirinha: { titulo: 'Carteirinha do convênio', ic: '💳', max: 2, ajuda: 'Frente e, se tiver dados, o verso.' } };
  const fotosParaApi = () => ({ documento: E.fotos.documento.map((u) => u.split(',')[1]), pedido: E.semPedido || !pedePedido() ? [] : E.fotos.pedido.map((u) => u.split(',')[1]), carteirinha: semCarteirinha() ? [] : E.fotos.carteirinha.map((u) => u.split(',')[1]) });
  // Abre a imagem por dois caminhos: <img> e, se falhar, createImageBitmap já reduzindo (fotos enormes estouram a memória do celular).
  async function abrirImagem(blob) {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      await new Promise((ok, falha) => { img.onload = ok; img.onerror = falha; img.src = url; });
      return { fonte: img, larg: img.naturalWidth, alt: img.naturalHeight };
    } catch (e) {
      const b = await createImageBitmap(blob, { resizeWidth: 1600, resizeQuality: 'medium' });
      return { fonte: b, larg: b.width, alt: b.height };
    } finally { URL.revokeObjectURL(url); }
  }
  async function prepararFoto(arquivo) {
    // copia o arquivo para a memória antes: foto que está na nuvem ou em outro app pode deixar de ser lida no meio
    const { fonte, larg, alt } = await abrirImagem(new Blob([await arquivo.arrayBuffer()], { type: arquivo.type }));
    let lado = 1600, saida = '';
    do {
      const f = Math.min(1, lado / Math.max(larg, alt)), cv = h('canvas', {});
      cv.width = Math.max(1, Math.round(larg * f)); cv.height = Math.max(1, Math.round(alt * f));
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(fonte, 0, 0, cv.width, cv.height);
      saida = cv.toDataURL('image/jpeg', 0.75); lado = Math.round(lado * 0.75);
    } while (saida.length > 1600000 && lado > 500);
    if (!saida.startsWith('data:image/jpeg')) throw new Error('conversão');
    return saida;
  }
  // PDF vai byte a byte: qualquer conversão estragaria a assinatura digital. Mesmo teto de tamanho do servidor e do bucket.
  const MAX_PDF = 1500000;
  const ehPdf = (a) => a.type === 'application/pdf' || /\.pdf$/i.test(a.name);
  async function prepararPdf(arquivo) {
    const bytes = new Uint8Array(await arquivo.arrayBuffer());
    if (bytes.length > MAX_PDF || String.fromCharCode(...bytes.slice(0, 4)) !== '%PDF') throw new Error('pdf');
    let bin = '';
    for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return 'data:application/pdf;base64,' + btoa(bin);
  }
  // Mensagem com formato e tamanho (sem o nome do arquivo), para um print já dizer o que falhou.
  function erroFoto(a) {
    const formato = (a.type.split('/')[1] || (a.name.split('.').pop() || '?')).toLowerCase().slice(0, 10), tamanho = (a.size / 1048576).toFixed(1).replace('.', ',') + ' MB';
    if (ehPdf(a)) return a.size > MAX_PDF ? `Este PDF é grande demais (${tamanho}; o máximo é 1,4 MB). Entregue na recepção.` : 'Não conseguimos abrir esse PDF. Entregue na recepção.';
    const dica = /hei[cf]/.test(formato) ? 'Este aparelho não abre foto HEIC. Use "Tirar foto" ou mande um print da foto.' : 'Tente "Tirar foto" ou mande um print da foto.';
    return `Não conseguimos abrir essa imagem (${formato}, ${tamanho}). ${dica}`;
  }
  function blocoFotos(tipo) {
    const F = FOTOS[tipo], lista = E.fotos[tipo];
    const receber = async (ev) => {
      E.erro = '';
      for (const a of [...ev.target.files].slice(0, F.max - lista.length)) {
        try { lista.push(await (tipo === 'pedido' && ehPdf(a) ? prepararPdf(a) : prepararFoto(a))); } catch (e) { E.erro = erroFoto(a); }
      }
      ev.target.value = '';   // permite escolher o mesmo arquivo de novo
      desenhar();
    };
    // Dois caminhos separados: no Android o seletor comum abre só a galeria; `capture` abre a câmera direto.
    const entrada = (id, mais, rotulo, aceita = 'image/*') => [h('input', { type: 'file', accept: aceita, id, class: 'sr-only', onchange: receber, ...mais }), h('label', { class: 'ck-anexar', for: id }, rotulo)];
    return cartao(F.ic, F.titulo, F.ajuda ? h('p', { class: 'ck-info' }, F.ajuda) : null,
      lista.length ? h('div', { class: 'ck-fotos' }, lista.map((u, i) => h('figure', {}, u.startsWith('data:application/pdf') ? h('div', { class: 'ck-pdf', role: 'img', 'aria-label': `${F.titulo}, PDF ${i + 1}` }, 'PDF') : h('img', { src: u, alt: `${F.titulo}, foto ${i + 1}` }),
        h('button', { class: 'ck-link', type: 'button', 'aria-label': `Tirar ${F.titulo}, foto ${i + 1}`, onclick: () => { lista.splice(i, 1); desenhar(); } }, 'Tirar')))) : null,
      lista.length < F.max ? h('div', { class: 'ck-anexos' }, entrada('f-cam-' + tipo, { capture: 'environment' }, lista.length ? '📷 Tirar outra foto' : '📷 Tirar foto'), entrada('f-foto-' + tipo, { multiple: true }, tipo === 'pedido' ? '📎 Escolher foto ou PDF' : '🖼️ Escolher da galeria', tipo === 'pedido' ? 'image/*,application/pdf' : 'image/*')) : null);
  }
  // Regra da clínica para o pedido médico: a pessoa marca que leu antes de seguir.
  const cienciaPedido = () => cartao('⚠️', 'Atenção ao pedido médico',
    h('ul', { class: 'ck-regras' },
      h('li', {}, 'Entregue o pedido original na recepção.'),
      h('li', {}, 'Se o pedido for digital, ele precisa ter assinatura digital válida.'),
      h('li', {}, 'Documentos digitais estão sujeitos à análise da recepção.')),
    h('label', { class: 'ck-chk' }, h('input', { type: 'checkbox', id: 'f-cientePedido', checked: E.cientePedido, onchange: (ev) => { E.cientePedido = ev.target.checked; E.erro = ''; desenhar(); } }), h('span', {}, 'Li e estou ciente')));

  // Um documento por vez: a pessoa vê uma tarefa só em cada passo.
  function telaFotos() {
    const marcar = (chave, texto) => h('label', { class: 'ck-chk' }, h('input', { type: 'checkbox', id: 'f-' + chave, checked: E[chave], onchange: (ev) => { E[chave] = ev.target.checked; desenhar(); } }), h('span', {}, texto));
    const temCarteirinha = E.tipo === 'novo' ? !semCarteirinha() : !E.particularCadastro;
    const passos = ['documento', pedePedido() ? 'pedido' : null, temCarteirinha ? 'carteirinha' : null].filter(Boolean);
    const i = Math.min(E.fotoPasso || 0, passos.length - 1), tipo = passos[i];
    const titulo = { documento: 'Foto do seu documento', pedido: 'Foto do pedido médico', carteirinha: 'Foto da carteirinha' }[tipo];
    const dispensado = (tipo === 'pedido' && E.semPedido) || (tipo === 'carteirinha' && semCarteirinha());
    const ir2 = (n) => { E.fotoPasso = n; E.erro = ''; desenhar(); };
    const anterior = E.tipo === 'novo' ? 'novo' : 'conferir';
    return {
      conteudo: [h('h1', {}, titulo), h('p', { class: 'sub' }, (passos.length > 1 ? `${i + 1} de ${passos.length}. ` : '') + 'Fotografe o papel inteiro, com boa luz.'),
        dispensado ? null : blocoFotos(tipo),
        tipo === 'pedido' && !E.semPedido ? cienciaPedido() : null,
        tipo === 'pedido' ? marcar('semPedido', 'Não tenho pedido médico') : null,
        tipo === 'carteirinha' && E.tipo !== 'novo' ? marcar('particular', 'É particular (sem carteirinha)') : null,
        erroEl()],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: () => (i ? ir2(i - 1) : ir(anterior)) }, 'Voltar'),
        h('button', { class: 'ck-bt', type: 'button', disabled: !(dispensado || (E.fotos[tipo].length && (tipo !== 'pedido' || E.cientePedido))), onclick: () => { if (i < passos.length - 1) return ir2(i + 1); E.aceite = false; ir('confirmar'); } }, 'Continuar')),
    };
  }
  // Uma linha dizendo o que vai anexado.
  function linhaAnexos() {
    const a = temFotos() ? [E.fotos.documento.length ? 'documento' : null, pedePedido() && !E.semPedido && E.fotos.pedido.length ? 'pedido médico' : null, !semCarteirinha() && E.fotos.carteirinha.length ? 'carteirinha' : null].filter(Boolean) : [];
    return a.length ? h('p', { class: 'ck-info' }, '📎 Vai junto: ' + a.join(', ') + '.') : null;
  }

  // Só formato e erros de digitação conhecidos: se a caixa existe, só mandando uma mensagem para saber.
  const DOMINIO_ERRADO = { 'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gmal.com': 'gmail.com', 'gmaill.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.com.br': 'gmail.com', 'hotmai.com': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'hotmial.com': 'hotmail.com', 'outlok.com': 'outlook.com', 'yaho.com': 'yahoo.com' };
  function erroEmail(v) {
    const m = /^([a-z0-9_%+-]+(?:\.[a-z0-9_%+-]+)*)@((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,})$/i.exec(v);
    if (!m) return 'Confira o e-mail. Exemplo: nome@gmail.com';
    const dom = m[2].toLowerCase(), certo = DOMINIO_ERRADO[dom] || (/\.(con|cmo|ocm)(\.br)?$/.test(dom) ? dom.replace(/\.(con|cmo|ocm)(?=(\.br)?$)/, '.com') : '');
    return certo ? `Você quis dizer ${m[1].toLowerCase()}@${certo}?` : '';
  }

  function validar(C, v) {
    if (C.so_leitura) return '';
    if (!v) return C.obrigatorio ? 'Campo obrigatório.' : '';
    if (C.tipo === 'fone') { const d = dig(v); return (C.id === 'celular' ? d.length === 11 && d[2] === '9' : d.length === 10 || d.length === 11) ? '' : (C.id === 'celular' ? 'Celular com DDD: (71) 99999-9999.' : 'Telefone com DDD.'); }
    if (C.tipo === 'cep') return dig(v).length === 8 ? '' : 'O CEP tem 8 números.';
    if (C.tipo === 'email') return erroEmail(v);
    if (C.tipo === 'data') return dataIso(v) ? '' : 'Data assim: 31/12/2027.';
    return '';
  }

  function campoCadastro(G, C, erros) {
    const v = E.atual[G.id][C.id] || '';
    if (C.tipo === 'sexo' || C.tipo === 'uf') {
      return campoSelect({ id: C.id, rotulo: C.rotulo, largo: C.largo, erro: erros[C.id], valor: valorForm(C.id, v),
        opcoes: C.tipo === 'sexo' ? [['F', 'Feminino'], ['M', 'Masculino']] : UFS.map((u) => [u, u]) });
    }
    const tipoInput = { cpf: ['numeric', 'cpf'], data: ['numeric', 'data'], fone: ['tel', 'fone'], cep: ['numeric', 'cep'], email: ['email', null] }[C.tipo] || [null, null];
    return campoTexto({ id: C.id, rotulo: C.rotulo, largo: C.largo, max: C.max, readonly: !!C.so_leitura, ajuda: C.so_leitura || null,
      inputmode: tipoInput[0], mascara: C.so_leitura ? null : tipoInput[1], type: C.tipo === 'email' ? 'email' : 'text',
      autocomplete: { celular: 'tel', email: 'email', cep: 'postal-code', endereco: 'address-line1', cidade: 'address-level2' }[C.id],
      valor: valorForm(C.id, exibir(C, v)), erro: erros[C.id] });
  }
  const valorLimpo = (C, v) => (['cpf', 'fone', 'cep'].includes(C.tipo) ? dig(v) : C.tipo === 'data' ? dataIso(v) : C.tipo === 'email' ? v.toLowerCase() : C.tipo === 'texto' ? v.toUpperCase() : v);

  function telaCorrigir() {
    const G = GRUPOS.find((x) => x.id === E.grupo);
    const erros = E.errosForm || {};
    const campos = G.campos.map((C) => campoCadastro(G, C, erros));
    const form = h('form', { class: 'ck-form', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); salvarGrupo(G, form); } }, h('div', { class: 'ck-grade' }, campos));
    return {
      conteudo: [cena('corrigir', 'Desenho de um campo de texto sendo editado com um lápis'), h('h1', {}, G.titulo), h('p', { class: 'sub' }, 'Corrija o que estiver errado. A mudança só vai para o sistema da clínica quando você confirmar no fim.'), form],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: () => { E.form = null; E.errosForm = null; ir('conferir'); } }, 'Cancelar'),
        h('button', { class: 'ck-bt', type: 'button', onclick: () => salvarGrupo(G, form) }, 'Salvar')),
    };
  }

  function salvarGrupo(G, form) {
    const lido = {}, erros = {};
    for (const C of G.campos) {
      if (C.so_leitura) continue;
      const bruto = String(form.elements[C.id].value || '').trim();
      lido[C.id] = bruto;
      const e = validar(C, bruto);
      if (e) erros[C.id] = e;
    }
    if (Object.keys(erros).length) { E.form = lido; E.errosForm = erros; desenhar(); const p = raiz.querySelector('[aria-invalid="true"]'); if (p) p.focus(); return; }
    for (const C of G.campos) {
      if (C.so_leitura) continue;
      E.atual[G.id][C.id] = valorLimpo(C, lido[C.id]);
    }
    E.form = null; E.errosForm = null; ir('conferir');
  }

  const cartao = (ic, titulo, ...filhos) => h('section', { class: 'ck-card' }, h('div', { class: 'ck-card-topo' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, ic), h('h2', {}, titulo)), ...filhos);
  // Só o que ainda não foi visto ou que a pessoa precisa conferir: marcações, o que mudou e o que vai anexado.
  function telaConfirmar() {
    if (faltando().length) { E.etapa = 'conferir'; return telaConferir(); }
    const a = alteracoes(), chaves = Object.keys(a);
    const resumo = chaves.length
      ? cartao('✏️', 'O que vai mudar no seu cadastro',
        h('table', { class: 'ck-dados' }, h('tbody', {}, chaves.map((k) => { const { G, C } = campoDe(k); const antes = E.original[G.id][C.id];
          return h('tr', {}, h('td', {}, C.rotulo), h('td', {}, h('span', { class: 'ck-antes' }, exibir(C, antes) || '(vazio)'), a[k] ? h('b', {}, exibir(C, a[k])) : h('span', { class: 'vazio' }, '(apagar)'))); }))),
        E.opcoes.grava !== 'direto' ? h('p', { class: 'ck-aviso' }, 'Suas correções não vão direto para o sistema: a recepção confere e atualiza com você.') : null)
      : null;
    const escolhidas = E.marcacoes.filter((m) => E.escolhidas.has(m.id));
    const marc = cartao('🩺', 'Check-in',
      escolhidas.length ? escolhidas.map((m) => h('p', { class: 'ck-info' }, h('b', {}, m.hora), ` · ${m.procedimento}`))
        : h('p', { class: 'ck-info' }, filaOn() ? 'Sem marcação hoje: você entra na fila de quem não tem marcação.' : 'Nenhuma marcação escolhida.'),
      escolhidas.length && E.opcoes.faz_checkin !== 'sim' ? h('p', { class: 'ck-aviso' }, 'A recepção registra a sua chegada: depois de confirmar, avise que você chegou.') : null);
    const aceite = h('label', { class: 'ck-chk' }, h('input', { type: 'checkbox', checked: E.aceite, onchange: (ev) => { E.aceite = ev.target.checked; desenhar(); } }),
      h('span', {}, 'Confirmo que sou o paciente (ou o responsável por ele) e que os dados estão corretos.'));
    return {
      conteudo: [h('h1', {}, 'Confirmar'), marc, resumo, linhaAnexos(), aceite, erroEl()],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: () => ir(antesDeConfirmar()) }, 'Voltar'),
        h('button', { class: 'ck-bt verde', type: 'button', disabled: !E.aceite || E.ocupado, onclick: confirmar }, E.ocupado ? 'Enviando…' : 'Confirmar check-in')),
    };
  }

  async function confirmar() {
    if (E.ocupado || !E.aceite) return;
    E.ocupado = true; desenhar();
    try {
      if (E.tipo === 'novo') {
        const { usaConvenio, ...dados } = E.novo;
        const r = await API.enviarFicha({ dados, fotos: fotosParaApi() });
        if (!r.ok) {
          E.ocupado = false;
          E.erro = { desligado: 'O envio pelo celular ainda não está disponível. Procure a recepção.', bloqueado: 'Muitos envios agora. Procure a recepção.', formato: 'Confira os dados. Se continuar, procure a recepção.' }[r.motivo] || 'Não conseguimos enviar. Tente de novo ou procure a recepção.';
          return desenhar();
        }
        E.resultado = { gravados: [], pendentes: [], checkin: [], fila: r.fila };
      } else {
        // As fotos vão ANTES do confirmar (a sessão ainda está aberta). Falha nas fotos não trava o check-in: a tela avisa para mostrar na recepção.
        const fotosFalharam = temFotos() && !E.fotosEnviadas && !(await API.enviarDocumentos(E.sessao, { marcacoes: [...E.escolhidas], contato: contatoParaApi(), fotos: fotosParaApi() })).ok;
        E.fotosFalharam = fotosFalharam; E.fotosEnviadas = temFotos() && !fotosFalharam;   // tentar de novo não duplica a ficha
        E.resultado = await API.confirmar(E.sessao, { alteracoes: alteracoes(), marcacoes: [...E.escolhidas], manter: E.filhos.length > 0, contato: contatoParaApi() });
      }
      E.ocupado = false; ir('pronto');
    } catch (e) {
      E.ocupado = false; E.erro = 'Não conseguimos enviar. Tente de novo ou procure a recepção.'; desenhar();
    }
  }

  // A senha é a mesma do "Minha vez": um número por dia. O que muda é a FILA em que ela está.
  const avisoEspera = (chamadoPor) => `Estamos acompanhando e vamos chamar você o mais rápido possível. Fique atento ao seu ${chamadoPor}.`;
  function cartaoSenha(f) {
    return h('section', { class: 'ck-senha', 'aria-label': 'Sua senha' },
      h('div', { class: 'rot' }, 'Sua senha'), h('div', { class: 'num' }, String(f.senha)),
      h('div', { class: 'fila' }, NOME_FILA[f.tipo]));
  }

  function telaProntoNovo() {
    const f = E.resultado && E.resultado.fila;
    return {
      conteudo: [cena('pronto', 'Desenho de um selo verde de confirmação com confete'),
        h('div', { class: 'ck-status ' + (f ? 'ok' : 'pre'), role: 'status' },
          f && window.CSI_CENAS ? null : h('div', { class: 'grande', 'aria-hidden': 'true' }, f ? '✅' : '⚠️'),
          h('h1', {}, f ? 'Você está na fila' : 'Dados enviados'),
          h('p', {}, f ? avisoEspera('nome ou à sua senha') : 'A recepção já recebeu seus dados. Diga na recepção que você chegou.')),
        f ? cartaoSenha(f) : null],
      botoes: rodape(h('button', { class: 'ck-bt', type: 'button', onclick: recomecar }, 'Concluir')),
    };
  }

  function telaPronto() {
    const r = E.resultado || { gravados: [], pendentes: [], checkin: [] };
    const okCheckin = r.checkin.filter((c) => c.ok).map((c) => c.id);
    const falhou = r.checkin.filter((c) => !c.ok).map((c) => c.id);
    // "Pronto" só quando a chegada foi REGISTRADA e nada ficou para a recepção.
    const f = filaOn() ? r.fila || null : null, semFila = filaOn() && !f;   // com a fila ligada, "pronto" também exige ter entrado na fila
    const tudoOk = okCheckin.length > 0 && !r.pendentes.length && !falhou.length && !semFila;
    const nomeCampo = (k) => campoDe(k).C?.rotulo || k;
    const titulo = okCheckin.length ? 'Chegada registrada' : f ? 'Você está na fila' : r.gravados.length ? 'Dados atualizados' : 'Dados conferidos';
    const msg = tudoOk ? avisoEspera(f ? 'nome ou à sua senha' : 'nome')
      : okCheckin.length ? 'Quase tudo certo. Passe na recepção para terminar.'
      : f ? 'A recepção termina o registro da sua chegada. Aguarde ser chamado.'
      : 'Falta um passo: procure a recepção e diga que você chegou.';
    return {
      conteudo: [
        tudoOk ? cena('pronto', 'Desenho de um selo verde de confirmação com confete') : null,
        h('div', { class: 'ck-status ' + (tudoOk ? 'ok' : 'pre'), role: 'status' },
          tudoOk && window.CSI_CENAS ? null : h('div', { class: 'grande', 'aria-hidden': 'true' }, tudoOk ? '✅' : '⚠️'),
          h('h1', {}, titulo),
          h('p', {}, msg)),
        f ? cartaoSenha(f) : null,
        okCheckin.length ? h('section', { class: 'ck-card' }, h('div', { class: 'ck-card-topo' }, h('h2', {}, 'Suas marcações')),
          ...E.marcacoes.filter((m) => okCheckin.includes(m.id)).map((m) => h('p', { class: 'ck-info' }, h('span', { class: 'ck-num' }, String(m.id)), ` · ${m.hora} · ${m.procedimento} `, h('span', { class: 'ck-badge ok' }, 'chegada registrada')))) : null,
        r.gravados.length ? h('p', { class: 'ck-info' }, '✓ Atualizado no cadastro: ' + r.gravados.map(nomeCampo).join(', ') + '.') : null,
        r.pendentes.length ? h('p', { class: 'ck-aviso' }, 'A recepção vai conferir com você: ' + r.pendentes.map(nomeCampo).join(', ') + '.') : null,
        E.fotosFalharam ? h('p', { class: 'ck-aviso' }, 'Não conseguimos enviar as fotos. Mostre o pedido médico e a carteirinha na recepção.') : null,
        semFila ? h('p', { class: 'ck-aviso' }, 'Não conseguimos colocar você na fila. Diga na recepção que você chegou.') : null,
        falhou.length ? h('p', { class: 'ck-aviso' }, (r.checkin_desligado ? 'Diga na recepção o número da marcação: ' : 'Não conseguimos registrar a chegada. Diga na recepção o número da marcação: ') + falhou.join(', ') + '.') : null],
      botoes: rodape(
        E.filhos.length ? h('button', { class: 'ck-bt sec', type: 'button', onclick: () => ir('quem') }, 'Atender outro filho') : null,
        h('button', { class: 'ck-bt', type: 'button', onclick: recomecar }, 'Concluir')),
    };
  }

  function recomecar() {
    Object.assign(E, { etapa: 'inicio', usaFila: false, tipo: null, contato: null, sessao: null, filhos: [], marcacoes: [], escolhidas: new Set(), original: null, atual: null, grupo: null, resultado: null, aceite: false, ocupado: false, erro: '', cpfDigitado: '', nascDigitado: '', form: null, errosForm: null, novo: null, fotos: { documento: [], pedido: [], carteirinha: [] }, semPedido: false, particular: false, particularCadastro: false, fotoPasso: 0, cientePedido: false, fotosFalharam: false, fotosEnviadas: false, usaFicha: false, novoPasso: 0, cepPostos: {}, verTudoNovo: false, ja: null, verTudo: false });
    desenhar();
  }

  if (!API) { raiz.textContent = 'Integração não carregada.'; return; }
  document.documentElement.dataset.versao = VERSAO;
  // A tela inicial não depende da resposta, então não redesenha (não apaga o que a pessoa está digitando).
  estadoServidor = API.estado ? API.estado().then((o) => { E.opcoes = Object.assign(E.opcoes, o || {}); }).catch(() => {}) : null;
  desenhar();
})();
