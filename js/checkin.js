/*
 * FLUXOGRAMA: entrada (toques e digitação do paciente) -> validação (formato: CPF, datas, celular, CEP, e-mail)
 *   -> lógica (etapas: início > identificação > marcações > conferir > corrigir > confirmar > pronto; só a TELA, sem regra de negócio)
 *   -> saída (chamadas a window.CSI_CHECKIN_INTEGRACAO; contrato em js/integracao-real.js)
 * Versão 2.0 — 04/12/2026 / Mudança: etapa "Quem vai ser atendido?" (responsável + filhos), mensagens conforme o que está ligado no servidor e tela final sem "pronto" falso.
 * Versão 1.0 — 03/12/2026 / Mudança: primeira versão (protótipo visual).
 *
 * Nada é guardado no aparelho (nem localStorage): ao recarregar, começa do zero. O cadastro fica só na memória desta página.
 */
(function () {
  'use strict';
  const VERSAO = '20261215a';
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
  // Regra da clínica: só dá para continuar com tudo preenchido, menos Telefone fixo (e Convênio, que particular não tem).
  for (const G of GRUPOS) if (G.id !== 'convenio') for (const C of G.campos) if (C.id !== 'telefone' && C.id !== 'nome_social') C.obrigatorio = true;
  const campoDe = (chave) => { const [g, c] = chave.split('.'); const G = GRUPOS.find((x) => x.id === g); return { G, C: G && G.campos.find((x) => x.id === c) }; };
  // Só se cobra e só se deixa corrigir o que o Klingo aceita gravar. Com a gravação direta ligada, o servidor diz quais campos são (estado().campos);
  // o resto fica só para a recepção: aparece na tela, mas não bloqueia nem pede correção. Sem a lista (servidor antigo ou gravação desligada), vale a regra de antes.
  const AVISO_RECEPCAO = 'Este dado só a recepção altera. Se estiver errado, avise na recepção.';
  function trava(G, C) {
    if (C.so_leitura) return C.so_leitura;
    const lista = E.opcoes.campos;
    return E.opcoes.grava === 'direto' && Array.isArray(lista) && !lista.includes(`${G.id}_${C.id}`) ? AVISO_RECEPCAO : '';
  }
  const exibir = (C, v) => (v ? (mostrar[C.tipo] ? mostrar[C.tipo](v) : v) : '');

  // ---------- estado ----------
  const E = { etapa: 'inicio', sessao: null, filhos: [], opcoes: { modo: 'nao', grava: 'nao', faz_checkin: 'nao' }, marcacoes: [], escolhidas: new Set(), original: null, atual: null, grupo: null, resultado: null, aceite: false, ocupado: false, erro: '' };
  const raiz = document.getElementById('app');

  const ETAPAS = ['identificacao', 'marcacoes', 'conferir', 'confirmar', 'pronto'];
  const NOMES = { identificacao: 'Identificação', quem: 'Quem vai ser atendido', marcacoes: 'Marcações de hoje', conferir: 'Seus dados', corrigir: 'Seus dados', confirmar: 'Confirmar', pronto: 'Pronto' };

  function ir(etapa) { E.etapa = etapa; E.erro = ''; desenhar(); }

  // Campos obrigatórios ainda vazios: [{G, C}]
  function faltando() {
    const f = [];
    for (const G of GRUPOS) for (const C of G.campos) if (C.obrigatorio && !trava(G, C) && !String(E.atual[G.id][C.id] || '').trim()) f.push({ G, C });
    return f;
  }

  function alteracoes() {
    const a = {};
    for (const G of GRUPOS) for (const C of G.campos) {
      if (trava(G, C)) continue;
      const antes = E.original[G.id][C.id] || '', depois = E.atual[G.id][C.id] || '';
      if (antes !== depois) a[`${G.id}.${C.id}`] = depois;
    }
    return a;
  }

  // ---------- desenho ----------
  function progresso() {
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
    const telas = { inicio: telaInicio, identificacao: telaIdentificacao, quem: telaQuem, marcacoes: telaMarcacoes, conferir: telaConferir, corrigir: telaCorrigir, confirmar: telaConfirmar, pronto: telaPronto };
    const { conteudo, botoes } = telas[E.etapa]();
    corpo.append(...conteudo.filter(Boolean));
    raiz.replaceChildren(...[progresso(), corpo, botoes].filter(Boolean));
    const t = corpo.querySelector('h1');
    if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); }
    window.scrollTo(0, 0);
    if (E.etapa === 'pronto') montarCena3d();
  }

  function telaInicio() {
    return {
      conteudo: [h('div', { class: 'ck-hero' },
        h('img', { src: 'img/logo-csi.svg', alt: 'CSI - Clínica de Saúde e Imagem', width: 180, height: 60 }),
        h('h1', {}, 'Faça seu check-in'),
        h('p', { class: 'sub' }, 'Avise que você chegou e confira seus dados. Leva menos de 2 minutos.'),
        h('ol', { class: 'ck-passos' },
          h('li', {}, h('span', { class: 'n' }, '1'), 'Informe seu CPF e sua data de nascimento'),
          h('li', {}, h('span', { class: 'n' }, '2'), 'Veja suas marcações de hoje'),
          h('li', {}, h('span', { class: 'n' }, '3'), 'Confira e, se precisar, corrija seu cadastro'),
          h('li', {}, h('span', { class: 'n' }, '4'), 'Pronto: aguarde ser chamado')),
        h('div', { class: 'ck-marca' }, h('img', { src: 'img/marca/logo-desenvoar.jpg', alt: 'Desenvoar - Núcleo Pediátrico', width: 640, height: 433 }),
          h('p', {}, 'Pediatria: atendimento do ', h('b', {}, 'Núcleo Pediátrico Desenvoar'), ', dentro da CSI.')),
        h('p', { class: 'ck-info' }, 'Seus dados são usados só para o seu atendimento na CSI e não ficam guardados neste aparelho.'))],
      botoes: rodape(h('button', { class: 'ck-bt', type: 'button', onclick: () => ir('identificacao') }, 'Começar')),
    };
  }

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
      conteudo: [cena('identificacao', 'Desenho de um documento e de um celular'), h('h1', {}, 'Quem está chegando?'),
        h('p', { class: 'sub' }, 'Digite o CPF e a data de nascimento de quem vai ser atendido.'),
        form],
      botoes: rodape(
        h('button', { class: 'ck-bt sec', type: 'button', onclick: () => ir('inicio') }, 'Voltar'),
        h('button', { class: 'ck-bt', type: 'button', disabled: E.ocupado, onclick: () => identificar(form) }, E.ocupado ? 'Conferindo…' : 'Continuar')),
    };
  }

  async function identificar(form) {
    if (E.ocupado) return;
    E.cpfDigitado = form.cpf.value; E.nascDigitado = form.nasc.value;
    const cpf = dig(form.cpf.value), nasc = dataIso(form.nasc.value);
    if (!ehCpf(cpf)) { E.erro = 'Confira o CPF: algum número está errado.'; return desenhar(); }
    if (!nasc) { E.erro = 'Digite a data de nascimento assim: 20/05/1990.'; return desenhar(); }
    E.ocupado = true; E.erro = ''; desenhar();
    try {
      const r = await API.identificar({ cpf, nascimento: nasc });
      if (!r.ok) {
        E.ocupado = false;
        // 'divergente' e 'nao_encontrado' recebem a MESMA mensagem: não revelar quem tem cadastro.
        E.erro = { bloqueado: 'Muitas tentativas. Procure a recepção.', desligado: 'O check-in pelo celular ainda não está disponível. Procure a recepção.', pre_cadastro: 'Seu cadastro ainda está incompleto no sistema. Procure a recepção.', erro: 'O sistema da clínica não respondeu. Tente de novo ou procure a recepção.' }[r.motivo]
          || 'Não encontramos esse CPF com essa data de nascimento. Confira os dados ou procure a recepção.';
        return desenhar();
      }
      E.sessao = r.sessao;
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
    E.original = cad; E.atual = JSON.parse(JSON.stringify(cad)); E.aceite = false;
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
      : h('p', { class: 'ck-aviso' }, 'Não achamos marcação para hoje. Você pode conferir seus dados mesmo assim; depois, procure a recepção.');
    return {
      conteudo: [cena('marcacoes', 'Desenho de um calendário com dois itens marcados'), h('h1', {}, `Olá, ${primeiroNome()}!`), h('p', { class: 'sub' }, 'Estas são as suas marcações de hoje. Toque para tirar alguma do check-in.'), lista],
      botoes: rodape(E.filhos.length ? h('button', { class: 'ck-bt sec', type: 'button', onclick: () => ir('quem') }, 'Trocar paciente') : h('button', { class: 'ck-bt sec', type: 'button', onclick: recomecar }, 'Não sou eu'), h('button', { class: 'ck-bt', type: 'button', onclick: () => ir('conferir') }, 'Continuar')),
    };
  }
  const primeiroNome = () => { const n = (E.original?.pessoais?.nome || '').split(' ')[0] || ''; return n.charAt(0) + n.slice(1).toLowerCase(); };

  function tabelaGrupo(G, comAntes) {
    return h('table', { class: 'ck-dados' }, h('tbody', {}, G.campos.map((C) => {
      const v = E.atual[G.id][C.id] || '', antes = E.original[G.id][C.id] || '', mudou = !trava(G, C) && v !== antes;
      const falta = C.obrigatorio && !trava(G, C) && !v;
      return h('tr', { class: mudou ? 'mudou' : falta ? 'falta' : null },
        h('td', {}, C.rotulo),
        h('td', {}, comAntes && mudou ? h('span', { class: 'ck-antes' }, exibir(C, antes) || '(vazio)') : null,
          v ? h('b', {}, exibir(C, v)) : h('span', { class: 'vazio' }, falta ? 'falta preencher' : 'não informado'),
          C.id === 'validade' && v && v < hojeIso() ? h('span', { class: 'ck-badge vencida' }, 'vencida') : null));
    })));
  }

  function telaConferir() {
    const n = Object.keys(alteracoes()).length;
    const f = faltando(), nomes = f.map(({ C }) => C.rotulo).join(', ');
    return {
      conteudo: [cena('conferir', 'Desenho de uma pilha de cartões de cadastro com um visto'), h('h1', {}, 'Confira seus dados'),
        h('p', { class: 'sub' }, 'É assim que seu cadastro está na clínica. Se algo estiver errado ou faltando, toque em Corrigir.'),
        ...GRUPOS.map((G) => h('section', { class: 'ck-card', 'aria-labelledby': 'g-' + G.id },
          h('div', { class: 'ck-card-topo' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, G.ic), h('h2', { id: 'g-' + G.id }, G.titulo),
            h('button', { class: 'ck-link', type: 'button', 'aria-label': 'Corrigir ' + G.titulo, onclick: () => { E.grupo = G.id; ir('corrigir'); } }, 'Corrigir')),
          tabelaGrupo(G, true))),
        f.length ? h('p', { class: 'ck-aviso', role: 'alert' }, `Para continuar, falta preencher: ${nomes}. Toque em Corrigir no quadro correspondente.`) : null,
        n ? h('p', { class: 'ck-info' }, `${n} ${n === 1 ? 'alteração' : 'alterações'} para enviar.`) : null],
      botoes: rodape(h('button', { class: 'ck-bt', type: 'button', disabled: f.length > 0, onclick: () => { if (!faltando().length) ir('confirmar'); } }, n ? 'Revisar e confirmar' : 'Está tudo certo')),
    };
  }

  function validar(G, C, v) {
    if (trava(G, C)) return '';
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
          h('select', { id: 'f-' + C.id, name: C.id, disabled: trava(G, C) ? true : null, 'aria-describedby': trava(G, C) ? 'f-' + C.id + '-a' : null }, opcoes.map(([val, txt]) => h('option', { value: val, selected: val === (E.form && C.id in E.form ? E.form[C.id] : v) }, txt))),
          trava(G, C) ? h('small', { id: 'f-' + C.id + '-a', }, trava(G, C)) : null);
      }
      const tipoInput = { cpf: ['numeric', 'cpf'], data: ['numeric', 'data'], fone: ['tel', 'fone'], cep: ['numeric', 'cep'], email: ['email', null] }[C.tipo] || [null, null];
      return campoTexto({ id: C.id, rotulo: C.rotulo, largo: C.largo, max: C.max, readonly: !!trava(G, C), ajuda: trava(G, C) || null,
        inputmode: tipoInput[0], mascara: trava(G, C) ? null : tipoInput[1], type: C.tipo === 'email' ? 'email' : 'text',
        autocomplete: { celular: 'tel', email: 'email', cep: 'postal-code', endereco: 'address-line1', cidade: 'address-level2' }[C.id],
        valor: E.form && C.id in E.form ? E.form[C.id] : exibir(C, v), erro: erros[C.id] });
    });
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
      if (trava(G, C)) continue;
      const bruto = String(form.elements[C.id].value || '').trim();
      lido[C.id] = bruto;
      const e = validar(G, C, bruto);
      if (e) erros[C.id] = e;
    }
    if (Object.keys(erros).length) { E.form = lido; E.errosForm = erros; desenhar(); const p = raiz.querySelector('[aria-invalid="true"]'); if (p) p.focus(); return; }
    for (const C of G.campos) {
      if (trava(G, C)) continue;
      const v = lido[C.id];
      E.atual[G.id][C.id] = ['cpf', 'fone', 'cep'].includes(C.tipo) ? dig(v) : C.tipo === 'data' ? dataIso(v) : C.tipo === 'email' ? v.toLowerCase() : C.tipo === 'texto' ? v.toUpperCase() : v;
    }
    E.form = null; E.errosForm = null; ir('conferir');
  }

  function telaConfirmar() {
    if (faltando().length) { E.etapa = 'conferir'; return telaConferir(); }
    const a = alteracoes(), chaves = Object.keys(a);
    const resumo = chaves.length
      ? h('section', { class: 'ck-card' }, h('div', { class: 'ck-card-topo' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, '✏️'), h('h2', {}, 'O que vai mudar no seu cadastro')),
        h('table', { class: 'ck-dados' }, h('tbody', {}, chaves.map((k) => { const { G, C } = campoDe(k); const antes = E.original[G.id][C.id];
          return h('tr', {}, h('td', {}, C.rotulo), h('td', {}, h('span', { class: 'ck-antes' }, exibir(C, antes) || '(vazio)'), a[k] ? h('b', {}, exibir(C, a[k])) : h('span', { class: 'vazio' }, '(apagar)'))); }))))
      : h('p', { class: 'ck-info' }, 'Nenhuma mudança no cadastro.');
    const marc = h('section', { class: 'ck-card' }, h('div', { class: 'ck-card-topo' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, '🩺'), h('h2', {}, 'Check-in')),
      Object.keys(a).length && E.opcoes.grava !== 'direto' ? h('p', { class: 'ck-aviso' }, 'Suas correções não vão direto para o sistema: a recepção confere e atualiza com você.') : null,
      E.escolhidas.size && E.opcoes.faz_checkin !== 'sim' ? h('p', { class: 'ck-aviso' }, 'A recepção registra a sua chegada: depois de confirmar, avise que você chegou.') : null,
      E.escolhidas.size ? h('p', { class: 'ck-info' }, `${E.escolhidas.size} ${E.escolhidas.size === 1 ? 'marcação' : 'marcações'} de hoje.`) : h('p', { class: 'ck-info' }, 'Nenhuma marcação escolhida.'));
    const aceite = h('label', { class: 'ck-chk' }, h('input', { type: 'checkbox', checked: E.aceite, onchange: (ev) => { E.aceite = ev.target.checked; desenhar(); } }),
      h('span', {}, 'Confirmo que sou o paciente (ou o responsável por ele) e que os dados estão corretos.'));
    return {
      conteudo: [cena('confirmar', 'Desenho de um cartão antigo e um cartão novo, com uma seta entre eles'), h('h1', {}, 'Confirmar'), h('p', { class: 'sub' }, 'Confira o resumo antes de enviar.'), resumo, marc, aceite, erroEl()],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: () => ir('conferir') }, 'Voltar'),
        h('button', { class: 'ck-bt verde', type: 'button', disabled: !E.aceite || E.ocupado, onclick: confirmar }, E.ocupado ? 'Enviando…' : 'Confirmar check-in')),
    };
  }

  async function confirmar() {
    if (E.ocupado || !E.aceite) return;
    E.ocupado = true; desenhar();
    try {
      E.resultado = await API.confirmar(E.sessao, { alteracoes: alteracoes(), marcacoes: [...E.escolhidas], manter: E.filhos.length > 0 });
      E.ocupado = false; ir('pronto');
    } catch (e) {
      E.ocupado = false; E.erro = 'Não conseguimos enviar. Tente de novo ou procure a recepção.'; desenhar();
    }
  }

  function telaPronto() {
    const r = E.resultado || { gravados: [], pendentes: [], checkin: [] };
    const okCheckin = r.checkin.filter((c) => c.ok).map((c) => c.id);
    const falhou = r.checkin.filter((c) => !c.ok).map((c) => c.id);
    // "Pronto" só quando a chegada foi REGISTRADA e nada ficou para a recepção.
    const tudoOk = okCheckin.length > 0 && !r.pendentes.length && !falhou.length;
    const nomeCampo = (k) => campoDe(k).C?.rotulo || k;
    const titulo = okCheckin.length ? 'Chegada registrada' : r.gravados.length ? 'Dados atualizados' : 'Dados conferidos';
    const msg = tudoOk ? 'Aguarde: você será chamado pelo nome.'
      : okCheckin.length ? 'Quase tudo certo. Passe na recepção para terminar.'
      : 'Falta um passo: procure a recepção e diga que você chegou.';
    return {
      conteudo: [
        tudoOk ? cena('pronto', 'Desenho de um selo verde de confirmação com confete') : null,
        h('div', { class: 'ck-status ' + (tudoOk ? 'ok' : 'pre'), role: 'status' },
          tudoOk && window.CSI_CENAS ? null : h('div', { class: 'grande', 'aria-hidden': 'true' }, tudoOk ? '✅' : '⚠️'),
          h('h1', {}, titulo),
          h('p', {}, msg)),
        okCheckin.length ? h('section', { class: 'ck-card' }, h('div', { class: 'ck-card-topo' }, h('h2', {}, 'Suas marcações')),
          ...E.marcacoes.filter((m) => okCheckin.includes(m.id)).map((m) => h('p', { class: 'ck-info' }, h('span', { class: 'ck-num' }, String(m.id)), ` · ${m.hora} · ${m.procedimento} `, h('span', { class: 'ck-badge ok' }, 'chegada registrada')))) : null,
        r.gravados.length ? h('p', { class: 'ck-info' }, '✓ Atualizado no cadastro: ' + r.gravados.map(nomeCampo).join(', ') + '.') : null,
        r.pendentes.length ? h('p', { class: 'ck-aviso' }, 'A recepção vai conferir com você: ' + r.pendentes.map(nomeCampo).join(', ') + '.') : null,
        falhou.length ? h('p', { class: 'ck-aviso' }, (r.checkin_desligado ? 'Diga na recepção o número da marcação: ' : 'Não conseguimos registrar a chegada. Diga na recepção o número da marcação: ') + falhou.join(', ') + '.') : null],
      botoes: rodape(
        E.filhos.length ? h('button', { class: 'ck-bt sec', type: 'button', onclick: () => ir('quem') }, 'Atender outro filho') : null,
        h('button', { class: 'ck-bt', type: 'button', onclick: recomecar }, 'Concluir')),
    };
  }

  function recomecar() {
    Object.assign(E, { etapa: 'inicio', sessao: null, filhos: [], marcacoes: [], escolhidas: new Set(), original: null, atual: null, grupo: null, resultado: null, aceite: false, ocupado: false, erro: '', cpfDigitado: '', nascDigitado: '', form: null, errosForm: null });
    desenhar();
  }

  if (!API) { raiz.textContent = 'Integração não carregada.'; return; }
  document.documentElement.dataset.versao = VERSAO;
  if (API.estado) API.estado().then((o) => { E.opcoes = Object.assign(E.opcoes, o || {}); }).catch(() => {});
  desenhar();
})();
