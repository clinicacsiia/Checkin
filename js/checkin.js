/*
 * FLUXOGRAMA: entrada (toques e digitação do paciente) -> validação (formato: CPF, datas, celular, CEP, e-mail)
 *   -> lógica (etapas: início > identificação > marcações > conferir > corrigir > confirmar > pronto; só a TELA, sem regra de negócio)
 *   -> saída (chamadas a window.CSI_CHECKIN_INTEGRACAO; ver o contrato em js/integracao-simulada.js)
 * Versão 1.2 — 14/12/2026 / Mudança: funciona com a integração real (motivo 'desligado', chegada que a recepção registra, encerrar a sessão, faixa de teste).
 *   (1.1 — 14/12/2026: tudo precisa ser preenchido (ou marcado "não tenho"), campos que o Klingo não tem, etapa de documentos.)
 *   (1.0 — 03/12/2026: primeira versão, protótipo visual.)
 *
 * Nada é guardado no aparelho (nem localStorage): ao recarregar, começa do zero. O cadastro e as fotos ficam só na memória desta página
 * até o paciente confirmar; quem guarda é a integração (banco do programa; o Klingo só recebe os campos que ele tem).
 */
(function () {
  'use strict';
  const VERSAO = '20261214b';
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
    sus: (d) => d.slice(0, 15).replace(/^(\d{3})(\d)/, '$1 $2').replace(/^(\d{3}) (\d{4})(\d)/, '$1 $2 $3').replace(/^(\d{3}) (\d{4}) (\d{4})(\d)/, '$1 $2 $3 $4'),
  };
  const mostrar = { cpf: (v) => MASCARA.cpf(dig(v)), fone: (v) => MASCARA.fone(dig(v)), cep: (v) => MASCARA.cep(dig(v)), sus: (v) => MASCARA.sus(dig(v)), data: dataBr, sexo: (v) => ({ M: 'Masculino', F: 'Feminino' }[v] || '') };
  const hojeIso = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

  // ---------- campos do cadastro (espelha docs/campos-cadastro.md) ----------
  // tipo: texto | cpf | data | fone | cep | email | sexo | uf | sus | logradouro
  // so_leitura: o paciente vê, mas não altera (identidade ou recepção)
  // destino 'programa': o Klingo NÃO tem este campo; fica guardado só no banco do programa (a tela avisa)
  // pode_vazio: texto da caixa "não tenho"; sem ele o campo é obrigatório. Todo campo precisa estar preenchido OU marcado "não tenho".
  // aplica(cad): campo que só faz sentido em certos casos (ex.: órgão do RG só se há RG; matrícula só se há convênio)
  const comConvenio = (c) => !!c.convenio.operadora && !/PARTICULAR/i.test(c.convenio.operadora);
  const GRUPOS = [
    { id: 'pessoais', ic: '👤', titulo: 'Dados pessoais', campos: [
      { id: 'nome', rotulo: 'Nome', tipo: 'texto', so_leitura: 'Para mudar o nome, fale com a recepção.', largo: true },
      { id: 'nome_social', rotulo: 'Nome social', tipo: 'texto', destino: 'programa', largo: true, max: 80, pode_vazio: 'Não uso nome social', ajuda: 'Como você prefere ser chamado(a), se for diferente do nome acima.' },
      { id: 'cpf', rotulo: 'CPF', tipo: 'cpf', so_leitura: 'Usado para confirmar quem é você.' },
      { id: 'nascimento', rotulo: 'Data de nascimento', tipo: 'data', so_leitura: 'Usada para confirmar quem é você.' },
      { id: 'sexo', rotulo: 'Sexo', tipo: 'sexo' },
      { id: 'rg', rotulo: 'RG', tipo: 'texto', max: 20, pode_vazio: 'Não tenho RG' },
      { id: 'orgao_rg', rotulo: 'Órgão que emitiu o RG', tipo: 'texto', destino: 'programa', max: 20, placeholder: 'Ex.: SSP/BA', aplica: (c) => !!c.pessoais.rg },
      { id: 'cartao_sus', rotulo: 'Cartão SUS', tipo: 'sus', destino: 'programa', pode_vazio: 'Não tenho Cartão SUS', ajuda: '15 números, no cartão do SUS.' },
      { id: 'mae', rotulo: 'Nome da mãe', tipo: 'texto', largo: true, max: 120, pode_vazio: 'Não sei / não consta' },
    ] },
    { id: 'contato', ic: '📱', titulo: 'Contato', campos: [
      { id: 'celular', rotulo: 'Celular', tipo: 'fone' },
      { id: 'telefone', rotulo: 'Telefone fixo', tipo: 'fone', pode_vazio: 'Não tenho telefone fixo' },
      { id: 'email', rotulo: 'E-mail', tipo: 'email', largo: true, pode_vazio: 'Não tenho e-mail' },
      { id: 'redes_sociais', rotulo: 'Redes sociais', tipo: 'texto', destino: 'programa', manter_caixa: true, largo: true, max: 80, pode_vazio: 'Não uso redes sociais', ajuda: 'Ex.: @seunome no Instagram.' },
    ] },
    { id: 'endereco', ic: '🏠', titulo: 'Endereço', campos: [
      { id: 'cep', rotulo: 'CEP', tipo: 'cep' },
      { id: 'uf', rotulo: 'UF', tipo: 'uf' },
      { id: 'tipo_logradouro', rotulo: 'Tipo de logradouro', tipo: 'logradouro', destino: 'programa' },
      { id: 'endereco', rotulo: 'Endereço (nome da rua, avenida…)', tipo: 'texto', largo: true, max: 120 },
      { id: 'numero', rotulo: 'Número', tipo: 'texto', max: 10, pode_vazio: 'Sem número' },
      { id: 'complemento', rotulo: 'Complemento', tipo: 'texto', max: 60, pode_vazio: 'Sem complemento' },
      { id: 'bairro', rotulo: 'Bairro', tipo: 'texto', max: 60 },
      { id: 'cidade', rotulo: 'Cidade', tipo: 'texto', max: 60 },
    ] },
    { id: 'convenio', ic: '💳', titulo: 'Convênio', campos: [
      { id: 'operadora', rotulo: 'Operadora', tipo: 'texto', so_leitura: 'Para trocar de convênio, fale com a recepção.' },
      { id: 'plano', rotulo: 'Plano', tipo: 'texto', so_leitura: 'Para trocar de plano, fale com a recepção.' },
      { id: 'matricula', rotulo: 'Número da matrícula (carteirinha)', tipo: 'texto', max: 30, largo: true, aplica: comConvenio },
      { id: 'validade', rotulo: 'Validade da carteirinha', tipo: 'data', pode_vazio: 'Carteirinha sem validade', aplica: comConvenio },
    ] },
  ];
  const OPCOES = {
    sexo: [['', 'Escolha'], ['F', 'Feminino'], ['M', 'Masculino']],
    uf: [['', 'Escolha'], ...UFS.map((u) => [u, u])],
    logradouro: [['', 'Escolha'], ...['Rua', 'Avenida', 'Travessa', 'Alameda', 'Praça', 'Largo', 'Ladeira', 'Beco', 'Estrada', 'Rodovia', 'Loteamento', 'Condomínio', 'Outro'].map((t) => [t.toUpperCase(), t])],
  };
  const campoDe = (chave) => { const [g, c] = chave.split('.'); const G = GRUPOS.find((x) => x.id === g); return { G, C: G && G.campos.find((x) => x.id === c) }; };
  const exibir = (C, v) => (v ? (mostrar[C.tipo] ? mostrar[C.tipo](v) : v) : '');
  const chaveDe = (G, C) => `${G.id}.${C.id}`;
  const aplica = (C) => !C.aplica || C.aplica(E.atual);

  // ---------- estado ----------
  const E = { etapa: 'inicio', sessao: null, marcacoes: [], escolhidas: new Set(), original: null, atual: null, naoTem: new Set(), naoTemOrig: new Set(), docs: [], docEstado: {}, grupo: null, resultado: null, aceite: false, ocupado: false, erro: '' };
  const raiz = document.getElementById('app');

  const ETAPAS = ['identificacao', 'marcacoes', 'conferir', 'documentos', 'confirmar', 'pronto'];
  const NOMES = { identificacao: 'Identificação', marcacoes: 'Marcações de hoje', conferir: 'Seus dados', corrigir: 'Seus dados', documentos: 'Documentos', confirmar: 'Confirmar', pronto: 'Pronto' };

  function ir(etapa) { E.etapa = etapa; E.erro = ''; desenhar(); }

  // Só campos que existem no Klingo e mudaram (vão para PUT /paciente).
  function alteracoes() {
    const a = {};
    for (const G of GRUPOS) for (const C of G.campos) {
      if (C.so_leitura || C.destino === 'programa') continue;
      const antes = E.original[G.id][C.id] || '', depois = E.atual[G.id][C.id] || '';
      if (antes !== depois) a[chaveDe(G, C)] = depois;
    }
    return a;
  }
  // Campos que o Klingo NÃO tem e mudaram (valor ou "não tenho"): ficam só no banco do programa.
  function mudancasPrograma() {
    const a = {};
    for (const G of GRUPOS) for (const C of G.campos) {
      if (C.destino !== 'programa') continue;
      const k = chaveDe(G, C);
      if ((E.original[G.id][C.id] || '') !== (E.atual[G.id][C.id] || '') || E.naoTem.has(k) !== E.naoTemOrig.has(k)) a[k] = E.atual[G.id][C.id] || '';
    }
    return a;
  }
  // Campos que se aplicam, não são só de leitura e estão vazios sem "não tenho".
  function faltando() {
    const f = [];
    for (const G of GRUPOS) for (const C of G.campos) {
      if (C.so_leitura || !aplica(C)) continue;
      if (!E.atual[G.id][C.id] && !E.naoTem.has(chaveDe(G, C))) f.push(chaveDe(G, C));
    }
    return f;
  }
  const faltandoDoGrupo = (G) => faltando().filter((k) => k.startsWith(G.id + '.'));

  // ---------- desenho ----------
  function progresso() {
    const etapa = E.etapa === 'corrigir' ? 'conferir' : E.etapa;
    const i = ETAPAS.indexOf(etapa);
    if (i < 0) return null;
    const pct = Math.round(((i + 1) / ETAPAS.length) * 100);
    return h('div', { class: 'ck-prog' },
      h('div', { class: 'txt' }, h('span', {}, NOMES[E.etapa]), h('span', {}, `Passo ${i + 1} de ${ETAPAS.length}`)),
      h('div', { class: 'barra', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct, 'aria-label': 'Progresso do check-in' }, h('i', { style: `width:${pct}%` })));
  }

  function rodape(...bts) { return h('div', { class: 'ck-rodape' }, h('div', { class: 'lin' }, ...bts)); }
  const erroEl = () => h('p', { class: 'ck-erro', role: 'alert' }, E.erro || '');

  // manter = true: redesenha sem voltar ao topo nem tirar o foco de onde o paciente está (ex.: enviar foto de um documento).
  function desenhar(manter) {
    const corpo = h('main', { class: 'ck-corpo', id: 'corpo' });
    const telas = { inicio: telaInicio, identificacao: telaIdentificacao, marcacoes: telaMarcacoes, conferir: telaConferir, corrigir: telaCorrigir, documentos: telaDocumentos, confirmar: telaConfirmar, pronto: telaPronto };
    const { conteudo, botoes } = telas[E.etapa]();
    corpo.append(...conteudo.filter(Boolean));
    const y = window.scrollY;
    raiz.replaceChildren(...[progresso(), corpo, botoes].filter(Boolean));
    if (manter) { window.scrollTo(0, y); return; }
    const t = corpo.querySelector('h1');
    if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); }
    window.scrollTo(0, 0);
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
      h('label', { for: id }, o.rotulo), inp, o.extra || null,
      o.ajuda ? h('small', { id: id + '-a' }, o.ajuda) : null,
      o.erro ? h('span', { class: 'msg' }, o.erro) : null);
  }

  function telaIdentificacao() {
    const form = h('form', { class: 'ck-form', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); identificar(form); } },
      campoTexto({ id: 'cpf', rotulo: 'CPF do paciente', inputmode: 'numeric', placeholder: '000.000.000-00', mascara: 'cpf', valor: E.cpfDigitado || '' }),
      campoTexto({ id: 'nasc', rotulo: 'Data de nascimento', inputmode: 'numeric', placeholder: 'DD/MM/AAAA', mascara: 'data', valor: E.nascDigitado || '' }),
      erroEl());
    return {
      conteudo: [h('h1', {}, 'Quem está chegando?'),
        h('p', { class: 'sub' }, 'Digite o CPF e a data de nascimento de quem vai ser atendido.'),
        API.modo === 'simulada' ? h('p', { class: 'ck-aviso' }, API.dica) : null,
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
        E.erro = { desligado: 'O check-in pelo celular ainda não está liberado. Procure a recepção.', bloqueado: 'Muitas tentativas. Procure a recepção.', pre_cadastro: 'Seu cadastro ainda está incompleto no sistema. Procure a recepção.', erro: 'O sistema da clínica não respondeu. Tente de novo ou procure a recepção.' }[r.motivo]
          || 'Não encontramos esse CPF com essa data de nascimento. Confira os dados ou procure a recepção.';
        return desenhar();
      }
      E.sessao = r.sessao;
      const [marc, cad] = await Promise.all([API.marcacoesDeHoje(E.sessao), API.lerCadastro(E.sessao)]);
      E.marcacoes = marc.filter((m) => m.status === 'agendado');
      E.escolhidas = new Set(E.marcacoes.map((m) => m.id));
      const { nao_tem, ...grupos } = cad;
      E.original = grupos; E.atual = JSON.parse(JSON.stringify(grupos));
      E.naoTem = new Set(nao_tem || []); E.naoTemOrig = new Set(nao_tem || []);
      E.ocupado = false;
      ir('marcacoes');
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
      conteudo: [h('h1', {}, `Olá, ${primeiroNome()}!`), h('p', { class: 'sub' }, 'Estas são as suas marcações de hoje. Toque para tirar alguma do check-in.'), lista],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: recomecar }, 'Não sou eu'), h('button', { class: 'ck-bt', type: 'button', onclick: () => ir('conferir') }, 'Continuar')),
    };
  }
  const primeiroNome = () => { const n = (E.original?.pessoais?.nome || '').split(' ')[0] || ''; return n.charAt(0) + n.slice(1).toLowerCase(); };

  function tabelaGrupo(G, comAntes) {
    return h('table', { class: 'ck-dados' }, h('tbody', {}, G.campos.filter(aplica).map((C) => {
      const k = chaveDe(G, C), v = E.atual[G.id][C.id] || '', antes = E.original[G.id][C.id] || '', mudou = !C.so_leitura && v !== antes;
      const falta = !C.so_leitura && !v && !E.naoTem.has(k);
      return h('tr', { class: falta ? 'falta' : mudou ? 'mudou' : null },
        h('td', {}, C.rotulo, C.destino === 'programa' ? h('small', { class: 'ck-nota' }, 'guardado só na CSI') : null),
        h('td', {}, comAntes && mudou ? h('span', { class: 'ck-antes' }, exibir(C, antes) || '(vazio)') : null,
          v ? h('b', {}, exibir(C, v)) : E.naoTem.has(k) ? h('span', { class: 'vazio' }, C.pode_vazio) : falta ? h('b', { class: 'ck-falta' }, 'Falta preencher') : h('span', { class: 'vazio' }, 'não informado'),
          C.id === 'validade' && v && v < hojeIso() ? h('span', { class: 'ck-badge vencida' }, 'vencida') : null));
    })));
  }

  function telaConferir() {
    const n = Object.keys(alteracoes()).length + Object.keys(mudancasPrograma()).length;
    const f = faltando();
    return {
      conteudo: [h('h1', {}, 'Confira seus dados'),
        h('p', { class: 'sub' }, 'É assim que seu cadastro está na clínica. Precisamos de todos os campos preenchidos. Se algo estiver errado ou faltando, toque em Corrigir ou Preencher.'),
        f.length ? h('p', { class: 'ck-aviso', role: 'status' }, `Faltam ${f.length} ${f.length === 1 ? 'campo' : 'campos'}. Se não se aplica a você, marque "não tenho" no próprio campo.`) : null,
        ...GRUPOS.map((G) => { const fg = faltandoDoGrupo(G).length;
          return h('section', { class: 'ck-card', 'aria-labelledby': 'g-' + G.id },
            h('div', { class: 'ck-card-topo' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, G.ic), h('h2', { id: 'g-' + G.id }, G.titulo),
              fg ? h('span', { class: 'ck-badge falta' }, `falta ${fg}`) : null,
              h('button', { class: 'ck-link', type: 'button', 'aria-label': (fg ? 'Preencher ' : 'Corrigir ') + G.titulo, onclick: () => { E.grupo = G.id; ir('corrigir'); } }, fg ? 'Preencher' : 'Corrigir')),
            tabelaGrupo(G, true)); }),
        n ? h('p', { class: 'ck-info' }, `${n} ${n === 1 ? 'alteração' : 'alterações'} para enviar.`) : null,
        erroEl()],
      botoes: rodape(h('button', { class: 'ck-bt', type: 'button', disabled: E.ocupado, onclick: f.length ? () => { E.grupo = f[0].split('.')[0]; ir('corrigir'); } : irDocumentos },
        E.ocupado ? 'Carregando…' : f.length ? `Preencher o que falta (${f.length})` : n ? 'Continuar' : 'Está tudo certo')),
    };
  }

  // Depois de conferir: pergunta à integração quais documentos as marcações escolhidas pedem.
  async function irDocumentos() {
    if (E.ocupado) return;
    E.ocupado = true; E.erro = ''; desenhar(true);
    try {
      E.docs = await API.documentosExigidos(E.sessao, [...E.escolhidas]);
      E.ocupado = false;
      ir(E.docs.some((d) => d.situacao === 'falta') ? 'documentos' : 'confirmar');
    } catch (e) {
      E.ocupado = false; E.erro = 'Não conseguimos ver quais documentos precisam. Tente de novo ou procure a recepção.'; desenhar(true);
    }
  }
  const docsPendentes = () => E.docs.filter((d) => d.situacao === 'falta');

  // Todo campo precisa de valor ou de "não tenho" (só nos campos que têm essa opção).
  function validar(C, v, naoTem, podeNT) {
    if (C.so_leitura) return '';
    if (!v) return naoTem ? '' : podeNT ? `Preencha ou marque "${C.pode_vazio}".` : 'Campo obrigatório.';
    if (C.tipo === 'fone') { const d = dig(v); return (C.id === 'celular' ? d.length === 11 && d[2] === '9' : d.length === 10 || d.length === 11) ? '' : (C.id === 'celular' ? 'Celular com DDD: (71) 99999-9999.' : 'Telefone com DDD.'); }
    if (C.tipo === 'cep') return dig(v).length === 8 ? '' : 'O CEP tem 8 números.';
    if (C.tipo === 'sus') return dig(v).length === 15 ? '' : 'O Cartão SUS tem 15 números.';
    if (C.tipo === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? '' : 'Confira o e-mail.';
    if (C.tipo === 'data') return dataIso(v) ? '' : 'Data assim: 31/12/2027.';
    return '';
  }

  // "Não tenho" só é oferecido onde o Klingo não vai perder um valor: campo do programa, ou campo vazio no Klingo.
  const podeNaoTem = (G, C) => !!C.pode_vazio && (C.destino === 'programa' || !E.original[G.id][C.id]);

  // Copia do cadastro com o que está digitado no formulário (para decidir quais campos se aplicam, ex.: órgão do RG só se há RG).
  function rascunho(G, form) {
    const d = JSON.parse(JSON.stringify(E.atual));
    for (const C of G.campos) {
      if (C.so_leitura) continue;
      const nt = form.elements['nt-' + C.id];
      d[G.id][C.id] = nt && nt.checked ? '' : String(form.elements[C.id].value || '').trim();
    }
    return d;
  }
  function atualizarAplica(G, form) {
    const d = rascunho(G, form);
    for (const C of G.campos) if (C.aplica) { const el = form.elements[C.id]?.closest('.ck-campo'); if (el) el.hidden = !C.aplica(d); }
  }

  function telaCorrigir() {
    const G = GRUPOS.find((x) => x.id === E.grupo);
    const erros = E.errosForm || {};
    const campos = G.campos.map((C) => {
      const k = chaveDe(G, C), v = E.atual[G.id][C.id] || '';
      const nt = E.formNt && C.id in E.formNt ? E.formNt[C.id] : E.naoTem.has(k);
      const valor = E.form && C.id in E.form ? E.form[C.id] : v;
      const ajuda = C.so_leitura || (C.destino === 'programa' ? [C.ajuda, 'Fica guardado só no cadastro da CSI.'].filter(Boolean).join(' ') : C.ajuda) || null;
      let campo;
      const extra = podeNaoTem(G, C) ? h('label', { class: 'ck-chk ck-nt' },
        h('input', { type: 'checkbox', id: 'nt-' + C.id, name: 'nt-' + C.id, checked: nt, onchange: (ev) => {
          const el = ev.target.form.elements[C.id]; el.disabled = ev.target.checked;
          if (ev.target.checked) { el.value = ''; el.closest('.ck-campo')?.removeAttribute('data-erro'); el.closest('.ck-campo')?.querySelector('.msg')?.remove(); el.removeAttribute('aria-invalid'); }
          atualizarAplica(G, ev.target.form);
        } }), h('span', {}, C.pode_vazio)) : null;
      if (OPCOES[C.tipo]) {
        const sel = h('select', { id: 'f-' + C.id, name: C.id, 'aria-invalid': erros[C.id] ? 'true' : null, 'aria-describedby': ajuda ? 'f-' + C.id + '-a' : null }, OPCOES[C.tipo].map(([val, txt]) => h('option', { value: val, selected: val === valor }, txt)));
        sel.addEventListener('change', () => { const c = sel.closest('.ck-campo'); c.removeAttribute('data-erro'); sel.removeAttribute('aria-invalid'); c.querySelector('.msg')?.remove(); });
        campo = h('div', { class: 'ck-campo' + (C.largo ? ' largo' : ''), 'data-erro': erros[C.id] ? '' : null }, h('label', { for: 'f-' + C.id }, C.rotulo), sel,
          ajuda ? h('small', { id: 'f-' + C.id + '-a' }, ajuda) : null, erros[C.id] ? h('span', { class: 'msg' }, erros[C.id]) : null);
      } else {
        const tipoInput = { cpf: ['numeric', 'cpf'], data: ['numeric', 'data'], fone: ['tel', 'fone'], cep: ['numeric', 'cep'], sus: ['numeric', 'sus'], email: ['email', null] }[C.tipo] || [null, null];
        campo = campoTexto({ id: C.id, rotulo: C.rotulo, largo: C.largo, max: C.max, readonly: !!C.so_leitura, ajuda, extra, placeholder: C.placeholder,
          inputmode: tipoInput[0], mascara: C.so_leitura ? null : tipoInput[1], type: C.tipo === 'email' ? 'email' : 'text',
          autocomplete: { celular: 'tel', email: 'email', cep: 'postal-code', endereco: 'address-line1', cidade: 'address-level2' }[C.id],
          valor: nt ? '' : (E.form && C.id in E.form ? E.form[C.id] : exibir(C, v)), erro: erros[C.id] });
        const inp = campo.querySelector('input');
        if (nt) inp.disabled = true;
        // digitar de novo tira o "não tenho"; mudar o RG mostra ou esconde o órgão
        inp.addEventListener('input', () => { const c = form.elements['nt-' + C.id]; if (c && inp.value) c.checked = false; atualizarAplica(G, form); });
      }
      if (C.aplica && !C.aplica(E.atual)) campo.hidden = true;
      return campo;
    });
    const form = h('form', { class: 'ck-form', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); salvarGrupo(G, form); } }, h('div', { class: 'ck-grade' }, campos));
    return {
      conteudo: [h('h1', {}, G.titulo), h('p', { class: 'sub' }, 'Preencha tudo. O que não se aplica a você, marque como "não tenho". A mudança só vai para o sistema da clínica quando você confirmar no fim.'), form],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: () => { E.form = null; E.formNt = null; E.errosForm = null; ir('conferir'); } }, 'Cancelar'),
        h('button', { class: 'ck-bt', type: 'button', onclick: () => salvarGrupo(G, form) }, 'Salvar')),
    };
  }

  function salvarGrupo(G, form) {
    const lido = {}, nts = {}, erros = {};
    const d = rascunho(G, form);
    for (const C of G.campos) {
      if (C.so_leitura) continue;
      const ntEl = form.elements['nt-' + C.id];
      lido[C.id] = String(form.elements[C.id].value || '').trim();
      nts[C.id] = !!(ntEl && ntEl.checked);
      if (C.aplica && !C.aplica(d)) continue;                       // campo que não se aplica (ex.: órgão do RG sem RG)
      const e = validar(C, lido[C.id], nts[C.id], podeNaoTem(G, C));
      if (e) erros[C.id] = e;
    }
    if (Object.keys(erros).length) { E.form = lido; E.formNt = nts; E.errosForm = erros; desenhar(); const p = raiz.querySelector('[aria-invalid="true"]'); if (p) p.focus(); return; }
    for (const C of G.campos) {
      if (C.so_leitura) continue;
      const k = chaveDe(G, C), v = lido[C.id];
      if (C.aplica && !C.aplica(d)) { E.atual[G.id][C.id] = ''; E.naoTem.delete(k); continue; }
      if (nts[C.id]) { E.atual[G.id][C.id] = ''; E.naoTem.add(k); continue; }
      E.naoTem.delete(k);
      if (v === exibir(C, E.atual[G.id][C.id] || '')) continue;      // não mexeu: não vira "alteração" (nem troca maiúsculas por minúsculas)
      E.atual[G.id][C.id] = ['cpf', 'fone', 'cep', 'sus'].includes(C.tipo) ? dig(v) : C.tipo === 'data' ? dataIso(v) : C.tipo === 'email' ? v.toLowerCase() : C.tipo === 'texto' && !C.manter_caixa ? v.toUpperCase() : v;
    }
    E.form = null; E.formNt = null; E.errosForm = null; ir('conferir');
  }

  // ---------- documentos pedidos pelas marcações ----------
  const TIPOS_ARQUIVO = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  const MAX_ARQUIVO = 5 * 1024 * 1024;
  const tamanhoTxt = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
  function soltarPrevia(chave) { const e = E.docEstado[chave]; if (e && e.previa) URL.revokeObjectURL(e.previa); }
  async function enviarArquivo(d, arquivo) {
    soltarPrevia(d.chave);
    if (!arquivo) return;
    if (!TIPOS_ARQUIVO.includes(arquivo.type)) { E.docEstado[d.chave] = { estado: 'erro', msg: 'Envie uma foto (JPG, PNG) ou um PDF.' }; return desenhar(true); }
    if (arquivo.size > MAX_ARQUIVO) { E.docEstado[d.chave] = { estado: 'erro', msg: 'O arquivo é grande demais (máximo 5 MB).' }; return desenhar(true); }
    E.docEstado[d.chave] = { estado: 'enviando', nome: arquivo.name }; desenhar(true);
    let r;
    try { r = await API.enviarDocumento(E.sessao, d.chave, arquivo); } catch (e) { r = { ok: false, motivo: 'erro' }; }
    E.docEstado[d.chave] = r.ok
      ? { estado: 'enviado', nome: arquivo.name, tamanho: arquivo.size, previa: arquivo.type.startsWith('image/') ? URL.createObjectURL(arquivo) : null }
      : { estado: 'erro', msg: { tipo: 'Envie uma foto (JPG, PNG) ou um PDF.', tamanho: 'O arquivo é grande demais (máximo 5 MB).' }[r.motivo] || 'Não conseguimos enviar. Tente de novo ou escolha "Levo na recepção".' };
    desenhar(true);
    document.getElementById('bt-' + d.chave.replace(':', '-'))?.focus();
  }

  function cartaoDocumento(d) {
    const e = E.docEstado[d.chave] || {};
    const idBt = 'bt-' + d.chave.replace(':', '-');
    const entrada = h('input', { type: 'file', accept: 'image/*,application/pdf', hidden: true, 'aria-label': d.rotulo, onchange: (ev) => enviarArquivo(d, ev.target.files[0]) });
    const escolher = (txt, cls) => h('button', { class: 'ck-bt ' + (cls || ''), type: 'button', id: idBt, disabled: e.estado === 'enviando', onclick: () => { entrada.value = ''; entrada.click(); } }, txt);
    let situacao;
    if (e.estado === 'enviando') situacao = h('p', { class: 'ck-info', role: 'status' }, `Enviando ${e.nome}…`);
    else if (e.estado === 'enviado') situacao = h('div', { class: 'ck-doc-ok' },
      e.previa ? h('img', { src: e.previa, alt: '', width: 56, height: 56 }) : h('span', { class: 'ic', 'aria-hidden': 'true' }, '📄'),
      h('span', { class: 'tx' }, h('b', {}, 'Recebido'), h('small', {}, `${e.nome} · ${tamanhoTxt(e.tamanho)}`)),
      escolher('Trocar', 'sec peq'));
    else if (e.estado === 'recepcao') situacao = h('div', { class: 'ck-doc-ok' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, '🧾'), h('span', { class: 'tx' }, h('b', {}, 'Vou levar na recepção'), h('small', {}, 'A recepção vai pedir este documento.')),
      escolher('Enviar agora', 'sec peq'));
    else situacao = h('div', { class: 'ck-doc-acoes' }, escolher('📷 Tirar foto ou escolher arquivo'),
      h('button', { class: 'ck-link', type: 'button', onclick: () => { E.docEstado[d.chave] = { estado: 'recepcao' }; desenhar(true); document.getElementById(idBt)?.focus(); } }, 'Levo na recepção'));
    return h('section', { class: 'ck-card ck-doc', 'data-chave': d.chave, 'aria-label': d.rotulo },
      h('div', { class: 'ck-card-topo' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, '📎'), h('h2', {}, d.rotulo)),
      d.para ? h('p', { class: 'ck-info' }, 'Para: ', h('b', {}, d.para)) : null,
      h('p', { class: 'ck-info' }, d.ajuda),
      situacao, entrada,
      e.estado === 'erro' ? h('p', { class: 'ck-erro', role: 'alert' }, e.msg) : null);
  }

  function telaDocumentos() {
    const pend = docsPendentes(), temos = E.docs.filter((d) => d.situacao === 'ja_tem');
    const resolvidos = pend.filter((d) => ['enviado', 'recepcao'].includes((E.docEstado[d.chave] || {}).estado)).length;
    const falta = pend.length - resolvidos;
    return {
      conteudo: [h('h1', {}, 'Seus documentos'),
        h('p', { class: 'sub' }, 'Pelas suas marcações de hoje, precisamos destes documentos. Envie uma foto ou PDF de cada um. Se não estiver com você, escolha "Levo na recepção".'),
        ...pend.map(cartaoDocumento),
        temos.length ? h('section', { class: 'ck-card' }, h('div', { class: 'ck-card-topo' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, '✅'), h('h2', {}, 'Já temos no sistema')),
          ...temos.map((d) => h('p', { class: 'ck-info' }, h('b', {}, d.rotulo), d.para ? ` · ${d.para}` : '', ' ', h('span', { class: 'ck-badge ok' }, 'não precisa enviar')))) : null,
        h('p', { class: 'ck-info' }, 'Os documentos ficam guardados com segurança no sistema da CSI, só para o seu atendimento.'),
        falta ? h('p', { class: 'ck-info', role: 'status' }, `Falta responder ${falta} ${falta === 1 ? 'documento' : 'documentos'}.`) : null],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: () => ir('conferir') }, 'Voltar'),
        h('button', { class: 'ck-bt', type: 'button', disabled: falta > 0 || Object.values(E.docEstado).some((x) => x.estado === 'enviando'), onclick: () => ir('confirmar') }, 'Continuar')),
    };
  }

  const linhaMudanca = (k, depois, vazio) => { const { G, C } = campoDe(k); const antes = E.original[G.id][C.id];
    return h('tr', {}, h('td', {}, C.rotulo), h('td', {}, antes ? h('span', { class: 'ck-antes' }, exibir(C, antes)) : null, depois ? h('b', {}, exibir(C, depois)) : h('span', { class: 'vazio' }, vazio))); };

  function telaConfirmar() {
    const a = alteracoes(), chaves = Object.keys(a), p = mudancasPrograma(), pk = Object.keys(p);
    const resumo = chaves.length
      ? h('section', { class: 'ck-card' }, h('div', { class: 'ck-card-topo' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, '✏️'), h('h2', {}, 'O que vai mudar no seu cadastro')),
        h('table', { class: 'ck-dados' }, h('tbody', {}, chaves.map((k) => linhaMudanca(k, a[k], '(apagar)')))))
      : h('p', { class: 'ck-info' }, 'Nenhuma mudança no cadastro.');
    const programa = pk.length
      ? h('section', { class: 'ck-card' }, h('div', { class: 'ck-card-topo' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, '🗂️'), h('h2', {}, 'Guardado só na CSI')),
        h('p', { class: 'ck-info' }, 'Estas informações não existem no cadastro principal. Ficam guardadas no sistema da CSI para o seu atendimento.'),
        h('table', { class: 'ck-dados' }, h('tbody', {}, pk.map((k) => linhaMudanca(k, p[k], campoDe(k).C.pode_vazio || '(vazio)')))))
      : null;
    const pend = docsPendentes();
    const docs = pend.length
      ? h('section', { class: 'ck-card' }, h('div', { class: 'ck-card-topo' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, '📎'), h('h2', {}, 'Documentos')),
        ...pend.map((d) => { const e = E.docEstado[d.chave] || {}; return h('p', { class: 'ck-info' }, h('b', {}, d.rotulo), d.para ? ` (${d.para})` : '', ' ',
          e.estado === 'enviado' ? h('span', { class: 'ck-badge ok' }, 'enviado') : h('span', { class: 'ck-badge' }, 'levo na recepção')); }))
      : null;
    const marc = h('section', { class: 'ck-card' }, h('div', { class: 'ck-card-topo' }, h('span', { class: 'ic', 'aria-hidden': 'true' }, '🩺'), h('h2', {}, 'Check-in')),
      E.escolhidas.size ? h('p', { class: 'ck-info' }, `${E.escolhidas.size} ${E.escolhidas.size === 1 ? 'marcação' : 'marcações'} de hoje.`) : h('p', { class: 'ck-info' }, 'Nenhuma marcação escolhida.'));
    const aceite = h('label', { class: 'ck-chk' }, h('input', { type: 'checkbox', checked: E.aceite, onchange: (ev) => { E.aceite = ev.target.checked; desenhar(true); } }),
      h('span', {}, 'Confirmo que sou o paciente (ou o responsável por ele) e que os dados estão corretos.'));
    return {
      conteudo: [h('h1', {}, 'Confirmar'), h('p', { class: 'sub' }, 'Confira o resumo antes de enviar.'), resumo, programa, docs, marc, aceite, erroEl()],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: () => ir(pend.length ? 'documentos' : 'conferir') }, 'Voltar'),
        h('button', { class: 'ck-bt verde', type: 'button', disabled: !E.aceite || E.ocupado, onclick: confirmar }, E.ocupado ? 'Enviando…' : 'Confirmar check-in')),
    };
  }

  async function confirmar() {
    if (E.ocupado || !E.aceite) return;
    if (faltando().length) { E.erro = 'Ainda faltam campos do cadastro.'; return ir('conferir'); }   // trava de segurança: nada vai incompleto
    E.ocupado = true; desenhar(true);
    try {
      E.resultado = await API.confirmar(E.sessao, {
        alteracoes: alteracoes(), programa: mudancasPrograma(), nao_tem: [...E.naoTem], marcacoes: [...E.escolhidas],
        documentos_recepcao: docsPendentes().filter((d) => (E.docEstado[d.chave] || {}).estado !== 'enviado').map((d) => d.chave),
      });
      E.ocupado = false; ir('pronto');
    } catch (e) {
      E.ocupado = false; E.erro = 'Não conseguimos enviar. Tente de novo ou procure a recepção.'; desenhar(true);
    }
  }

  function telaPronto() {
    const r = E.resultado || { gravados: [], pendentes: [], salvos: [], checkin: [] };
    const okCheckin = r.checkin.filter((c) => c.ok).map((c) => c.id);
    const falhou = r.checkin.filter((c) => !c.ok && c.motivo !== 'desligado').map((c) => c.id);
    const recepcaoRegistra = r.checkin.some((c) => !c.ok && c.motivo === 'desligado');   // a chegada ainda é registrada pela recepção
    const levar = docsPendentes().filter((d) => (E.docEstado[d.chave] || {}).estado !== 'enviado');
    const tudoOk = !r.pendentes.length && !falhou.length && !levar.length && !recepcaoRegistra;
    const nomeCampo = (k) => campoDe(k).C?.rotulo || k;
    return {
      conteudo: [
        h('div', { class: 'ck-status ' + (tudoOk ? 'ok' : 'pre'), role: 'status' },
          h('div', { class: 'grande', 'aria-hidden': 'true' }, tudoOk ? '✅' : '⚠️'),
          h('h1', {}, okCheckin.length ? 'Chegada registrada' : 'Dados enviados'),
          h('p', {}, tudoOk ? 'Aguarde: você será chamado pelo nome.' : 'Quase tudo certo. Passe na recepção para terminar.')),
        okCheckin.length ? h('section', { class: 'ck-card' }, h('div', { class: 'ck-card-topo' }, h('h2', {}, 'Suas marcações')),
          ...E.marcacoes.filter((m) => okCheckin.includes(m.id)).map((m) => h('p', { class: 'ck-info' }, h('span', { class: 'ck-num' }, String(m.id)), ` · ${m.hora} · ${m.procedimento} `, h('span', { class: 'ck-badge ok' }, 'chegada registrada')))) : null,
        recepcaoRegistra ? h('section', { class: 'ck-card' }, h('div', { class: 'ck-card-topo' }, h('h2', {}, 'Suas marcações')),
          h('p', { class: 'ck-info' }, 'Diga seu nome na recepção: ela registra a sua chegada. Se pedirem, o número da marcação é:'),
          ...E.marcacoes.filter((m) => r.checkin.some((c) => c.id === m.id)).map((m) => h('p', { class: 'ck-info' }, h('span', { class: 'ck-num' }, String(m.id)), ` · ${m.hora} · ${m.procedimento}`))) : null,
        r.gravados.length ? h('p', { class: 'ck-info' }, '✓ Atualizado no cadastro: ' + r.gravados.map(nomeCampo).join(', ') + '.') : null,
        (r.salvos || []).length ? h('p', { class: 'ck-info' }, '✓ Guardado no sistema da CSI: ' + r.salvos.map(nomeCampo).join(', ') + '.') : null,
        r.pendentes.length ? h('p', { class: 'ck-aviso' }, 'A recepção vai conferir com você: ' + r.pendentes.map(nomeCampo).join(', ') + '.') : null,
        levar.length ? h('p', { class: 'ck-aviso' }, 'Leve à recepção: ' + levar.map((d) => d.rotulo + (d.para ? ` (${d.para})` : '')).join('; ') + '.') : null,
        falhou.length ? h('p', { class: 'ck-aviso' }, 'Não conseguimos registrar a chegada da marcação ' + falhou.join(', ') + '. Mostre este número na recepção.') : null],
      botoes: rodape(h('button', { class: 'ck-bt sec', type: 'button', onclick: recomecar }, 'Concluir')),
    };
  }

  function recomecar() {
    if (E.sessao && API.encerrar) API.encerrar(E.sessao);   // fecha a sessão no servidor (importante em tablet compartilhado)
    for (const k of Object.keys(E.docEstado)) soltarPrevia(k);
    Object.assign(E, { etapa: 'inicio', sessao: null, marcacoes: [], escolhidas: new Set(), original: null, atual: null, naoTem: new Set(), naoTemOrig: new Set(), docs: [], docEstado: {}, grupo: null, resultado: null, aceite: false, ocupado: false, erro: '', cpfDigitado: '', nascDigitado: '', form: null, formNt: null, errosForm: null });
    desenhar();
  }

  if (!API) { raiz.textContent = 'Integração não carregada.'; return; }
  document.documentElement.dataset.versao = VERSAO;
  const faixa = document.getElementById('faixaTeste');
  if (faixa) { faixa.hidden = !(API.modo === 'simulada' || API.ambiente === 'teste'); faixa.textContent = API.modo === 'simulada' ? `AMBIENTE DE TESTE · dados fictícios · v${VERSAO}` : `AMBIENTE DE TESTE · só pacientes autorizados · v${VERSAO}`; }
  desenhar();
})();
