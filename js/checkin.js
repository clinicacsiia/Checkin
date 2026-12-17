/*
 * FLUXOGRAMA: entrada (toques e digitação do paciente) -> validação (formato: CPF, datas, celular, CEP, e-mail)
 *   -> lógica (COM agendamento: início > identificação > marcações > conferir > corrigir > confirmar > pronto;
 *      SEM agendamento (ou cadastro não achado): início > senha > pronto; só a TELA, sem regra de negócio)
 *   -> saída (chamadas a window.CSI_CHECKIN_INTEGRACAO; ver o contrato em js/integracao-simulada.js)
 * Versão 1.1 — 17/12/2026 / Mudança: "Tenho agendamento" e "Não tenho agendamento", senha de chegada, preferencial,
 *   "Pegar senha mesmo assim" quando o cadastro não é achado (sem pedir o nome de novo), tela da equipe de teste.
 * Versão 1.0 — 03/12/2026 / Mudança: primeira versão (protótipo visual).
 *
 * Nada é guardado no aparelho (nem localStorage): ao recarregar, começa do zero. O cadastro fica só na memória desta página.
 */
(function () {
  'use strict';
  const VERSAO = '20261217a';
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
      { id: 'rg', rotulo: 'RG', tipo: 'texto', max: 20 },
      { id: 'mae', rotulo: 'Nome da mãe', tipo: 'texto', largo: true, max: 120 },
    ] },
    { id: 'contato', ic: '📱', titulo: 'Contato', campos: [
      { id: 'celular', rotulo: 'Celular', tipo: 'fone', obrigatorio: true },
      { id: 'telefone', rotulo: 'Telefone fixo', tipo: 'fone' },
      { id: 'email', rotulo: 'E-mail', tipo: 'email', largo: true },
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
  const campoDe = (chave) => { const [g, c] = chave.split('.'); const G = GRUPOS.find((x) => x.id === g); return { G, C: G && G.campos.find((x) => x.id === c) }; };
  const exibir = (C, v) => (v ? (mostrar[C.tipo] ? mostrar[C.tipo](v) : v) : '');

  // ---------- estado ----------
  // modo: 'com' (tem agendamento) | 'sem' (não tem, ou o cadastro não foi achado). pref: pediu atendimento preferencial.
  const E = { etapa: 'inicio', modo: 'com', sessao: null, marcacoes: [], escolhidas: new Set(), original: null, atual: null, grupo: null, resultado: null, aceite: false, ocupado: false, erro: '',
    pref: false, naoAchou: false, fila: null, vez: null, sem: null, errosSem: null, timer: null };
  const raiz = document.getElementById('app');

  const ETAPAS = { com: ['identificacao', 'marcacoes', 'conferir', 'confirmar', 'pronto'], sem: ['sem', 'pronto'] };
  const NOMES = { identificacao: 'Identificação', sem: 'Sua senha', marcacoes: 'Marcações de hoje', conferir: 'Seus dados', corrigir: 'Seus dados', confirmar: 'Confirmar', pronto: 'Pronto' };

  function ir(etapa) { pararAtualizacao(); E.etapa = etapa; E.erro = ''; desenhar(); }

  function alteracoes() {
    const a = {};
    for (const G of GRUPOS) for (const C of G.campos) {
      if (C.so_leitura) continue;
      const antes = E.original[G.id][C.id] || '', depois = E.atual[G.id][C.id] || '';
      if (antes !== depois) a[`${G.id}.${C.id}`] = depois;
    }
    return a;
  }

  // ---------- desenho ----------
  function progresso() {
    const etapa = E.etapa === 'corrigir' ? 'conferir' : E.etapa;
    const etapas = ETAPAS[E.modo];
    const i = etapas.indexOf(etapa);
    if (i < 0) return null;
    const pct = Math.round(((i + 1) / etapas.length) * 100);
    return h('div', { class: 'ck-prog' },
      h('div', { class: 'txt' }, h('span', {}, NOMES[E.etapa]), h('span', {}, `Passo ${i + 1} de ${etapas.length}`)),
      h('div', { class: 'barra', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct, 'aria-label': 'Progresso do check-in' }, h('i', { style: `width:${pct}%` })));
  }

  function rodape(...bts) { return h('div', { class: 'ck-rodape' }, h('div', { class: 'lin' }, ...bts)); }
  const erroEl = () => h('p', { class: 'ck-erro', role: 'alert' }, E.erro || '');

  function desenhar() {
    const corpo = h('main', { class: 'ck-corpo', id: 'corpo' });
    const telas = { inicio: telaInicio, identificacao: telaIdentificacao, sem: telaSem, marcacoes: telaMarcacoes, conferir: telaConferir, corrigir: telaCorrigir, confirmar: telaConfirmar, pronto: telaPronto, equipe: telaEquipe };
    const { conteudo, botoes } = telas[E.etapa]();
    corpo.append(...conteudo.filter(Boolean));
    raiz.replaceChildren(...[progresso(), corpo, botoes].filter(Boolean));
    const t = corpo.querySelector('h1');
    if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); }
    window.scrollTo(0, 0);
  }

  function telaInicio() {
    return {
      conteudo: [h('div', { class: 'ck-hero' },
        h('img', { src: 'img/logo-csi.svg', alt: 'CSI - Clínica de Saúde e Imagem', width: 180, height: 60 }),
        h('h1', {}, 'Faça seu check-in'),
        h('p', { class: 'sub' }, 'Avise que você chegou e pegue sua senha. Você será chamado na ordem de chegada.'),
        h('div', { class: 'ck-lista ck-escolha' },
          h('button', { class: 'ck-op', type: 'button', onclick: () => irModo('com') },
            h('span', { class: 'ic', 'aria-hidden': 'true' }, '📅'), h('span', { class: 'tx' }, h('b', {}, 'Tenho agendamento'), h('small', {}, 'Confira seus dados e avise que chegou'))),
          h('button', { class: 'ck-op', type: 'button', onclick: () => irModo('sem') },
            h('span', { class: 'ic', 'aria-hidden': 'true' }, '🎫'), h('span', { class: 'tx' }, h('b', {}, 'Não tenho agendamento'), h('small', {}, 'Pegue uma senha e aguarde ser chamado')))),
        h('p', { class: 'ck-info' }, 'Seus dados são usados só para o seu atendimento na CSI e não ficam guardados neste aparelho.'),
        API.equipe ? h('button', { class: 'ck-link', type: 'button', onclick: () => ir('equipe') }, 'Tela da equipe (só no teste)') : null)],
      botoes: null,
    };
  }

  // Vai para a primeira tela do modo escolhido. CPF e nascimento já digitados passam de um modo para o outro (ninguém digita duas vezes).
  function irModo(modo) { guardarDigitado(); E.modo = modo; ir(modo === 'com' ? 'identificacao' : 'sem'); }

  // Ao trocar de modo, o que já foi digitado (CPF e nascimento) vai junto.
  function guardarDigitado() {
    const cpf = document.getElementById('f-cpf'), nasc = document.getElementById('f-nasc');
    if (!cpf || !nasc) return;
    if (E.etapa === 'identificacao') { E.cpfDigitado = cpf.value; E.nascDigitado = nasc.value; E.sem = { nome: '', sexo: '', ...(E.sem || {}), cpf: cpf.value, nasc: nasc.value }; }
    else if (E.etapa === 'sem') { E.cpfDigitado = cpf.value; E.nascDigitado = nasc.value; }
  }

  // Igual às abas "Check-In COM Agendamento / SEM Agendamento" do Klingo.
  function seletorModo() {
    const bt = (modo, texto) => h('button', { class: 'ck-modo-bt', type: 'button', 'aria-pressed': String(E.modo === modo), onclick: () => { if (E.modo !== modo) irModo(modo); } }, texto);
    return h('div', { class: 'ck-modo', role: 'group', 'aria-label': 'Tipo de check-in' }, bt('com', 'Tenho agendamento'), bt('sem', 'Não tenho agendamento'));
  }

  const caixaPref = () => h('label', { class: 'ck-chk ck-pref' },
    h('input', { type: 'checkbox', name: 'preferencial', checked: E.pref, onchange: (ev) => { E.pref = ev.target.checked; } }),
    h('span', {}, h('b', {}, 'Atendimento preferencial'), h('small', {}, 'Idosos (60 anos ou mais), gestantes, lactantes, pessoas com deficiência ou mobilidade reduzida e quem está com criança de colo.')));

  function campoTexto(o) {
    const id = 'f-' + o.id;
    const inp = h('input', { id, name: o.id, type: o.type || 'text', inputmode: o.inputmode, autocomplete: o.autocomplete || 'off', placeholder: o.placeholder, value: o.valor || '', maxlength: o.max, readonly: o.readonly, 'aria-describedby': o.ajuda ? id + '-a' : null, 'aria-invalid': o.erro ? 'true' : null });
    if (o.mascara) inp.addEventListener('input', () => { inp.value = MASCARA[o.mascara](dig(inp.value)); });
    if (o.aoMudar) inp.addEventListener('input', () => o.aoMudar(inp.value));
    // ao digitar de novo, some o aviso de erro daquele campo
    inp.addEventListener('input', () => { const c = inp.closest('.ck-campo'); if (c && c.hasAttribute('data-erro')) { c.removeAttribute('data-erro'); inp.removeAttribute('aria-invalid'); c.querySelector('.msg')?.remove(); } });
    return h('div', { class: 'ck-campo' + (o.largo ? ' largo' : ''), 'data-erro': o.erro ? '' : null },
      h('label', { for: id }, o.rotulo), inp,
      o.ajuda ? h('small', { id: id + '-a' }, o.ajuda) : null,
      o.erro ? h('span', { class: 'msg' }, o.erro) : null);
  }

  function telaIdentificacao() {
    const form = h('form', { class: 'ck-form', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); identificar(form); } },
      campoTexto({ id: 'cpf', rotulo: 'CPF do paciente', inputmode: 'numeric', placeholder: '000.000.000-00', mascara: 'cpf', valor: E.cpfDigitado || '' }),
      campoTexto({ id: 'nasc', rotulo: 'Data de nascimento', inputmode: 'numeric', placeholder: 'DD/MM/AAAA', mascara: 'data', valor: E.nascDigitado || '' }),
      erroEl());
    return {
      conteudo: [seletorModo(), h('h1', {}, 'Quem está chegando?'),
        h('p', { class: 'sub' }, 'Digite o CPF e a data de nascimento de quem vai ser atendido.'),
        API.modo === 'simulada' ? h('p', { class: 'ck-aviso' }, API.dica) : null,
        form,
        // Cadastro não achado: a pessoa não precisa digitar nada de novo. A recepção confere pelo CPF e nascimento já informados.
        E.naoAchou ? h('section', { class: 'ck-card ck-semcadastro', 'aria-labelledby': 'sc-t' },
          h('div', { class: 'ck-card-topo' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, '🎫'), h('h2', { id: 'sc-t' }, 'Não achou seu cadastro?')),
          h('p', { class: 'ck-info' }, 'Você pode pegar uma senha mesmo assim. A recepção confere seus dados com o CPF e a data de nascimento que você digitou.'),
          caixaPref(),
          h('button', { class: 'ck-bt', type: 'button', disabled: E.ocupado, onclick: () => pegarSenhaSemCadastro(form) }, 'Pegar senha mesmo assim')) : null],
      botoes: rodape(
        h('button', { class: 'ck-bt sec', type: 'button', onclick: () => ir('inicio') }, 'Voltar'),
        h('button', { class: 'ck-bt', type: 'button', disabled: E.ocupado, onclick: () => identificar(form) }, E.ocupado ? 'Conferindo…' : 'Continuar')),
    };
  }

  // Lê e confere (só o formato) o CPF e o nascimento do formulário. Devolve null e mostra o erro se algo estiver errado.
  function lerIdentificacao(form) {
    E.cpfDigitado = form.cpf.value; E.nascDigitado = form.nasc.value;
    const cpf = dig(form.cpf.value), nasc = dataIso(form.nasc.value);
    if (!ehCpf(cpf)) { E.erro = 'Confira o CPF: algum número está errado.'; desenhar(); return null; }
    if (!nasc || nasc > hojeIso()) { E.erro = 'Digite a data de nascimento assim: 20/05/1990.'; desenhar(); return null; }
    return { cpf, nasc };
  }

  async function pegarSenhaSemCadastro(form) {
    if (E.ocupado) return;
    const id = lerIdentificacao(form);
    if (id) await entrarNaFila({ cpf: id.cpf, nascimento: id.nasc });
  }

  async function identificar(form) {
    if (E.ocupado) return;
    const id = lerIdentificacao(form);
    if (!id) return;
    const { cpf, nasc } = id;
    E.ocupado = true; E.erro = ''; desenhar();
    try {
      const r = await API.identificar({ cpf, nascimento: nasc });
      if (!r.ok) {
        E.ocupado = false; E.naoAchou = true;
        // 'divergente' e 'nao_encontrado' recebem a MESMA mensagem: não revelar quem tem cadastro.
        E.erro = { bloqueado: 'Muitas tentativas. Procure a recepção.', pre_cadastro: 'Seu cadastro ainda está incompleto no sistema. Procure a recepção.', erro: 'O sistema da clínica não respondeu. Tente de novo ou procure a recepção.' }[r.motivo]
          || 'Não encontramos esse CPF com essa data de nascimento. Confira os dados ou procure a recepção.';
        return desenhar();
      }
      E.sessao = r.sessao;
      const [marc, cad] = await Promise.all([API.marcacoesDeHoje(E.sessao), API.lerCadastro(E.sessao)]);
      E.marcacoes = marc.filter((m) => m.status === 'agendado');
      E.escolhidas = new Set(E.marcacoes.map((m) => m.id));
      E.original = cad; E.atual = JSON.parse(JSON.stringify(cad));
      E.ocupado = false; E.naoAchou = false;
      ir('marcacoes');
    } catch (e) {
      E.ocupado = false; E.naoAchou = true; E.erro = 'O sistema da clínica não respondeu. Tente de novo ou procure a recepção.'; desenhar();
    }
  }

  // ---------- senha (fila de chegada) ----------
  // Quem não tem agendamento, ou não foi achado, pega a senha. O servidor tenta achar o cadastro e avisa só a EQUIPE; o paciente vê o mesmo em qualquer caso.
  async function entrarNaFila(dados) {
    E.ocupado = true; E.erro = ''; desenhar();
    try {
      const r = await API.entrarNaFila({ ...dados, preferencial: E.pref });
      E.ocupado = false;
      if (!r.ok) {
        E.erro = { limite: 'Muitas senhas hoje. Procure a recepção.', dados: 'Confira os dados e tente de novo.' }[r.motivo] || 'Não conseguimos gerar a senha. Procure a recepção.';
        return desenhar();
      }
      E.modo = 'sem'; E.resultado = null; E.fila = r; E.vez = null;
      ir('pronto');
    } catch (e) {
      E.ocupado = false; E.erro = 'Não conseguimos gerar a senha. Procure a recepção.'; desenhar();
    }
  }

  function telaSem() {
    const v = E.sem || { nome: '', sexo: '', cpf: E.cpfDigitado || '', nasc: E.nascDigitado || '' }, er = E.errosSem || {};
    const radio = (valor, texto) => h('label', { class: 'ck-radio' }, h('input', { type: 'radio', name: 'sexo', value: valor, checked: v.sexo === valor }), h('span', {}, texto));
    const form = h('form', { class: 'ck-form', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); pegarSenhaSem(form); } },
      h('fieldset', { class: 'ck-sexo', 'data-erro': er.sexo ? '' : null }, h('legend', {}, 'Sexo'), h('div', { class: 'par' }, radio('M', 'Masculino'), radio('F', 'Feminino')),
        er.sexo ? h('span', { class: 'msg' }, er.sexo) : null),
      campoTexto({ id: 'nome', rotulo: 'Nome completo', autocomplete: 'name', max: 120, valor: v.nome, erro: er.nome }),
      campoTexto({ id: 'cpf', rotulo: 'CPF (se tiver)', inputmode: 'numeric', placeholder: '000.000.000-00', mascara: 'cpf', valor: v.cpf, erro: er.cpf }),
      campoTexto({ id: 'nasc', rotulo: 'Data de nascimento (se quiser)', inputmode: 'numeric', placeholder: 'DD/MM/AAAA', mascara: 'data', valor: v.nasc, erro: er.nasc, ajuda: 'Ajuda a recepção a achar seu cadastro.' }),
      caixaPref(), erroEl());
    return {
      conteudo: [seletorModo(), h('h1', {}, 'Pegue sua senha'),
        h('p', { class: 'sub' }, 'Informe seus dados. Você será chamado pela senha, na ordem de chegada.'), form,
        h('p', { class: 'ck-info' }, 'Nome, CPF e nascimento servem só para a recepção localizar seu cadastro.')],
      botoes: rodape(
        h('button', { class: 'ck-bt sec', type: 'button', onclick: () => { E.modo = 'com'; ir('inicio'); } }, 'Voltar'),
        h('button', { class: 'ck-bt', type: 'button', disabled: E.ocupado, onclick: () => pegarSenhaSem(form) }, E.ocupado ? 'Gerando…' : 'Pegar senha')),
    };
  }

  async function pegarSenhaSem(form) {
    if (E.ocupado) return;
    const sexoEl = form.querySelector('input[name="sexo"]:checked');
    const v = { nome: form.nome.value.trim(), sexo: sexoEl ? sexoEl.value : '', cpf: form.cpf.value, nasc: form.nasc.value };
    const er = {};
    if (!v.sexo) er.sexo = 'Escolha uma opção.';
    if (v.nome.split(/\s+/).filter(Boolean).length < 2) er.nome = 'Digite nome e sobrenome.';
    if (dig(v.cpf) && !ehCpf(v.cpf)) er.cpf = 'Confira o CPF: algum número está errado.';
    if (v.nasc && (!dataIso(v.nasc) || dataIso(v.nasc) > hojeIso())) er.nasc = 'Data assim: 20/05/1990.';
    E.sem = v; E.errosSem = er;
    if (Object.keys(er).length) { desenhar(); const p = raiz.querySelector('[aria-invalid="true"], .ck-sexo[data-erro] input'); if (p) p.focus(); return; }
    E.errosSem = null;
    await entrarNaFila({ nome: v.nome, sexo: v.sexo, cpf: dig(v.cpf), nascimento: dataIso(v.nasc) });
  }

  function telaMarcacoes() {
    const lista = E.marcacoes.length
      ? h('div', { class: 'ck-lista', role: 'group', 'aria-label': 'Marcações de hoje' }, E.marcacoes.map((m) => h('button', {
        class: 'ck-op', type: 'button', role: 'checkbox', 'aria-checked': String(E.escolhidas.has(m.id)),
        onclick: () => { E.escolhidas.has(m.id) ? E.escolhidas.delete(m.id) : E.escolhidas.add(m.id); desenhar(); },
      }, h('span', { class: 'ic', 'aria-hidden': 'true' }, '🩺'), h('span', { class: 'tx' }, h('b', {}, `${m.hora} · ${m.procedimento}`), h('small', {}, `${m.profissional} · ${m.unidade}`), h('small', {}, 'Marcação nº ', h('span', { class: 'ck-num' }, String(m.id)))))))
      : h('p', { class: 'ck-aviso' }, 'Não achamos marcação para hoje. Você pode conferir seus dados mesmo assim; depois, procure a recepção.');
    return {
      conteudo: [h('h1', {}, `Olá, ${primeiroNome()}!`), h('p', { class: 'sub' }, 'Estas são as suas marcações de hoje. Toque para tirar alguma do check-in.'), lista],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: recomecar }, 'Não sou eu'), h('button', { class: 'ck-bt', type: 'button', onclick: () => ir('conferir') }, 'Continuar')),
    };
  }
  const primeiroNome = () => { const n = (E.original?.pessoais?.nome || '').split(' ')[0] || ''; return n.charAt(0) + n.slice(1).toLowerCase(); };

  function tabelaGrupo(G, comAntes) {
    return h('table', { class: 'ck-dados' }, h('tbody', {}, G.campos.map((C) => {
      const v = E.atual[G.id][C.id] || '', antes = E.original[G.id][C.id] || '', mudou = !C.so_leitura && v !== antes;
      return h('tr', { class: mudou ? 'mudou' : null },
        h('td', {}, C.rotulo),
        h('td', {}, comAntes && mudou ? h('span', { class: 'ck-antes' }, exibir(C, antes) || '(vazio)') : null,
          v ? h('b', {}, exibir(C, v)) : h('span', { class: 'vazio' }, 'não informado'),
          C.id === 'validade' && v && v < hojeIso() ? h('span', { class: 'ck-badge vencida' }, 'vencida') : null));
    })));
  }

  function telaConferir() {
    const n = Object.keys(alteracoes()).length;
    return {
      conteudo: [h('h1', {}, 'Confira seus dados'),
        h('p', { class: 'sub' }, 'É assim que seu cadastro está na clínica. Se algo estiver errado ou faltando, toque em Corrigir.'),
        ...GRUPOS.map((G) => h('section', { class: 'ck-card', 'aria-labelledby': 'g-' + G.id },
          h('div', { class: 'ck-card-topo' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, G.ic), h('h2', { id: 'g-' + G.id }, G.titulo),
            h('button', { class: 'ck-link', type: 'button', 'aria-label': 'Corrigir ' + G.titulo, onclick: () => { E.grupo = G.id; ir('corrigir'); } }, 'Corrigir')),
          tabelaGrupo(G, true))),
        n ? h('p', { class: 'ck-info' }, `${n} ${n === 1 ? 'alteração' : 'alterações'} para enviar.`) : null],
      botoes: rodape(h('button', { class: 'ck-bt', type: 'button', onclick: () => ir('confirmar') }, n ? 'Revisar e confirmar' : 'Está tudo certo')),
    };
  }

  function validar(C, v) {
    if (C.so_leitura) return '';
    if (!v) return C.obrigatorio ? 'Campo obrigatório.' : '';
    if (C.tipo === 'fone') { const d = dig(v); return (C.id === 'celular' ? d.length === 11 && d[2] === '9' : d.length === 10 || d.length === 11) ? '' : (C.id === 'celular' ? 'Celular com DDD: (71) 99999-9999.' : 'Telefone com DDD.'); }
    if (C.tipo === 'cep') return dig(v).length === 8 ? '' : 'O CEP tem 8 números.';
    if (C.tipo === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? '' : 'Confira o e-mail.';
    if (C.tipo === 'data') return dataIso(v) ? '' : 'Data assim: 31/12/2027.';
    return '';
  }

  function telaCorrigir() {
    const G = GRUPOS.find((x) => x.id === E.grupo);
    const erros = E.errosForm || {};
    const campos = G.campos.map((C) => {
      const v = E.atual[G.id][C.id] || '';
      if (C.tipo === 'sexo' || C.tipo === 'uf') {
        const opcoes = C.tipo === 'sexo' ? [['', 'Escolha'], ['F', 'Feminino'], ['M', 'Masculino']] : [['', 'Escolha'], ...UFS.map((u) => [u, u])];
        return h('div', { class: 'ck-campo' + (C.largo ? ' largo' : '') }, h('label', { for: 'f-' + C.id }, C.rotulo),
          h('select', { id: 'f-' + C.id, name: C.id }, opcoes.map(([val, txt]) => h('option', { value: val, selected: val === (E.form && C.id in E.form ? E.form[C.id] : v) }, txt))));
      }
      const tipoInput = { cpf: ['numeric', 'cpf'], data: ['numeric', 'data'], fone: ['tel', 'fone'], cep: ['numeric', 'cep'], email: ['email', null] }[C.tipo] || [null, null];
      return campoTexto({ id: C.id, rotulo: C.rotulo, largo: C.largo, max: C.max, readonly: !!C.so_leitura, ajuda: C.so_leitura || null,
        inputmode: tipoInput[0], mascara: C.so_leitura ? null : tipoInput[1], type: C.tipo === 'email' ? 'email' : 'text',
        autocomplete: { celular: 'tel', email: 'email', cep: 'postal-code', endereco: 'address-line1', cidade: 'address-level2' }[C.id],
        valor: E.form && C.id in E.form ? E.form[C.id] : exibir(C, v), erro: erros[C.id] });
    });
    const form = h('form', { class: 'ck-form', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); salvarGrupo(G, form); } }, h('div', { class: 'ck-grade' }, campos));
    return {
      conteudo: [h('h1', {}, G.titulo), h('p', { class: 'sub' }, 'Corrija o que estiver errado. A mudança só vai para o sistema da clínica quando você confirmar no fim.'), form],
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
      const v = lido[C.id];
      E.atual[G.id][C.id] = ['cpf', 'fone', 'cep'].includes(C.tipo) ? dig(v) : C.tipo === 'data' ? dataIso(v) : C.tipo === 'email' ? v.toLowerCase() : C.tipo === 'texto' ? v.toUpperCase() : v;
    }
    E.form = null; E.errosForm = null; ir('conferir');
  }

  function telaConfirmar() {
    const a = alteracoes(), chaves = Object.keys(a);
    const resumo = chaves.length
      ? h('section', { class: 'ck-card' }, h('div', { class: 'ck-card-topo' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, '✏️'), h('h2', {}, 'O que vai mudar no seu cadastro')),
        h('table', { class: 'ck-dados' }, h('tbody', {}, chaves.map((k) => { const { G, C } = campoDe(k); const antes = E.original[G.id][C.id];
          return h('tr', {}, h('td', {}, C.rotulo), h('td', {}, h('span', { class: 'ck-antes' }, exibir(C, antes) || '(vazio)'), a[k] ? h('b', {}, exibir(C, a[k])) : h('span', { class: 'vazio' }, '(apagar)'))); }))))
      : h('p', { class: 'ck-info' }, 'Nenhuma mudança no cadastro.');
    const marc = h('section', { class: 'ck-card' }, h('div', { class: 'ck-card-topo' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, '🩺'), h('h2', {}, 'Check-in')),
      E.escolhidas.size ? h('p', { class: 'ck-info' }, `${E.escolhidas.size} ${E.escolhidas.size === 1 ? 'marcação' : 'marcações'} de hoje.`) : h('p', { class: 'ck-info' }, 'Nenhuma marcação escolhida.'));
    const aceite = h('label', { class: 'ck-chk' }, h('input', { type: 'checkbox', checked: E.aceite, onchange: (ev) => { E.aceite = ev.target.checked; desenhar(); } }),
      h('span', {}, 'Confirmo que sou o paciente (ou o responsável por ele) e que os dados estão corretos.'));
    return {
      conteudo: [h('h1', {}, 'Confirmar'), h('p', { class: 'sub' }, 'Confira o resumo antes de enviar.'), resumo, marc, caixaPref(), aceite, erroEl()],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: () => ir('conferir') }, 'Voltar'),
        h('button', { class: 'ck-bt verde', type: 'button', disabled: !E.aceite || E.ocupado, onclick: confirmar }, E.ocupado ? 'Enviando…' : 'Confirmar check-in')),
    };
  }

  async function confirmar() {
    if (E.ocupado || !E.aceite) return;
    E.ocupado = true; desenhar();
    try {
      E.resultado = await API.confirmar(E.sessao, { alteracoes: alteracoes(), marcacoes: [...E.escolhidas], preferencial: E.pref });
      E.ocupado = false; E.fila = E.resultado.fila; E.vez = null; ir('pronto');
    } catch (e) {
      E.ocupado = false; E.erro = 'Não conseguimos enviar. Tente de novo ou procure a recepção.'; desenhar();
    }
  }

  // Bloco da senha. É refeito sozinho (sem mexer no resto da tela) a cada atualização da posição.
  function blocoVez() {
    const f = E.fila || {}, v = E.vez || f;
    const chamado = v.situacao === 'chamado', fim = v.situacao === 'atendido' || v.situacao === 'cancelado';
    const msg = chamado ? 'É a sua vez! Dirija-se à recepção.' : fim ? 'Atendimento encerrado.' : v.a_frente === 0 ? 'Você é o próximo.' : `Pessoas na sua frente: ${v.a_frente}`;
    return h('div', { id: 'vez', class: 'ck-senha' + (chamado ? ' chamado' : ''), role: 'status' },
      h('div', { class: 'rot' }, 'Sua senha'), h('div', { class: 'num', 'aria-label': 'Senha ' + (f.senha || '').split('').join(' ') }, f.senha),
      f.preferencial ? h('span', { class: 'ck-badge' }, 'Preferencial') : null,
      h('p', { class: 'pos' }, msg));
  }

  async function atualizarVez() {
    if (!E.fila || E.etapa !== 'pronto') return;
    try { E.vez = await API.minhaVez(E.fila.bilhete); const el = document.getElementById('vez'); if (el) el.replaceWith(blocoVez()); } catch (e) { /* tenta de novo no próximo ciclo */ }
  }
  function iniciarAtualizacao() { pararAtualizacao(); E.timer = setInterval(atualizarVez, 15000); }
  function pararAtualizacao() { if (E.timer) { clearInterval(E.timer); E.timer = null; } }

  function telaPronto() {
    const f = E.fila || {};
    const r = E.resultado || { gravados: [], pendentes: [], checkin: [] }; // só no modo "com"
    const okCheckin = r.checkin.filter((c) => c.ok).map((c) => c.id);
    const falhou = r.checkin.filter((c) => !c.ok).map((c) => c.id);
    const tudoOk = !r.pendentes.length && !falhou.length;
    const nomeCampo = (k) => campoDe(k).C?.rotulo || k;
    iniciarAtualizacao();
    return {
      conteudo: [
        h('div', { class: 'ck-status ' + (tudoOk ? 'ok' : 'pre'), role: 'status' },
          h('div', { class: 'grande', 'aria-hidden': 'true' }, tudoOk ? '✅' : '⚠️'),
          h('h1', {}, okCheckin.length ? 'Chegada registrada' : 'Senha retirada'),
          h('p', {}, tudoOk ? 'Aguarde: você será chamado pela senha, na ordem de chegada.' : 'Quase tudo certo. Passe na recepção para terminar.')),
        blocoVez(),
        h('button', { class: 'ck-bt sec ck-atualiza', type: 'button', onclick: atualizarVez }, 'Atualizar minha posição'),
        E.modo === 'sem' ? h('p', { class: 'ck-aviso' }, 'A recepção vai conferir seu cadastro quando chamar você. Tenha um documento com foto à mão.') : null,
        f.repetida ? h('p', { class: 'ck-info' }, 'Você já tinha uma senha hoje. Esta é a mesma.') : null,
        okCheckin.length ? h('section', { class: 'ck-card' }, h('div', { class: 'ck-card-topo' }, h('h2', {}, 'Suas marcações')),
          ...E.marcacoes.filter((m) => okCheckin.includes(m.id)).map((m) => h('p', { class: 'ck-info' }, h('span', { class: 'ck-num' }, String(m.id)), ` · ${m.hora} · ${m.procedimento} `, h('span', { class: 'ck-badge ok' }, 'chegada registrada')))) : null,
        r.gravados.length ? h('p', { class: 'ck-info' }, '✓ Atualizado no cadastro: ' + r.gravados.map(nomeCampo).join(', ') + '.') : null,
        r.pendentes.length ? h('p', { class: 'ck-aviso' }, 'A recepção vai conferir com você: ' + r.pendentes.map(nomeCampo).join(', ') + '.') : null,
        falhou.length ? h('p', { class: 'ck-aviso' }, 'Não conseguimos registrar a chegada da marcação ' + falhou.join(', ') + '. Mostre este número na recepção.') : null],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: recomecar }, 'Concluir')),
    };
  }

  // ---------- tela da equipe (SÓ no teste: a de verdade é a aba Fila do painel do webchat) ----------
  const CADASTRO_TXT = {
    conferido: 'Identidade conferida (CPF + nascimento)',
    cpf_e_nascimento: 'CPF e nascimento conferem com um cadastro',
    cpf_nascimento_diferente: 'CPF existe, mas o nascimento não confere: peça um documento',
    nome_e_nascimento: 'Possível cadastro (nome + nascimento): confirme com documento',
    so_nome: 'Nome parecido com um cadastro: confirme com documento',
    nenhum: 'Cadastro não localizado: cadastrar',
  };

  function telaEquipe() {
    const fila = API.equipe.listar();
    const linha = (x) => h('li', { class: 'ck-linha' + (x.status === 'chamado' ? ' chamado' : '') },
      h('span', { class: 'ck-num' }, x.senha),
      h('span', { class: 'tx' },
        h('b', {}, x.rotulo), h('small', {}, (x.tipo === 'com' ? 'Com agendamento' : 'Sem agendamento') + (x.preferencial ? ' · Preferencial' : '') + (x.status === 'chamado' ? ' · CHAMADO' : '')),
        h('small', {}, CADASTRO_TXT[x.cadastro] || '')),
      x.status === 'chamado' ? h('button', { class: 'ck-link', type: 'button', 'aria-label': 'Atendido ' + x.senha, onclick: () => { API.equipe.concluir(x.id); desenhar(); } }, 'Atendido') : null);
    return {
      conteudo: [h('h1', {}, 'Fila de chegada (teste)'),
        h('p', { class: 'sub' }, 'Ordem de chamada: preferenciais primeiro; dentro de cada grupo, quem chegou antes. O paciente nunca vê estas informações de cadastro.'),
        fila.length ? h('ol', { class: 'ck-fila', 'aria-label': 'Fila na ordem de chamada' }, fila.map(linha)) : h('p', { class: 'ck-aviso' }, 'Ninguém na fila.')],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: recomecar }, 'Voltar'),
        h('button', { class: 'ck-bt', type: 'button', disabled: !fila.some((x) => x.status === 'aguardando'), onclick: () => { API.equipe.chamarProximo(); desenhar(); } }, 'Chamar o próximo')),
    };
  }

  function recomecar() {
    pararAtualizacao();
    Object.assign(E, { etapa: 'inicio', modo: 'com', pref: false, naoAchou: false, fila: null, vez: null, sem: null, errosSem: null, sessao: null, marcacoes: [], escolhidas: new Set(), original: null, atual: null, grupo: null, resultado: null, aceite: false, ocupado: false, erro: '', cpfDigitado: '', nascDigitado: '', form: null, errosForm: null });
    desenhar();
  }

  if (!API) { raiz.textContent = 'Integração não carregada.'; return; }
  document.documentElement.dataset.versao = VERSAO;
  const faixa = document.getElementById('faixaTeste');
  if (faixa) { faixa.hidden = API.modo !== 'simulada'; faixa.textContent = `AMBIENTE DE TESTE · dados fictícios · v${VERSAO}`; }
  desenhar();
})();
