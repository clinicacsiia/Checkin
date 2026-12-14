/*
 * FLUXOGRAMA: entrada (chamadas de js/checkin.js) -> validação (CPF + nascimento; tipo e tamanho do arquivo) -> lógica (dados FICTÍCIOS, em memória, sem rede)
 *   -> saída (as mesmas respostas que js/integracao-real.js vai devolver).
 * Versão 1.1 — 14/12/2026 / Mudança: campos que o Klingo não tem (guardados no programa), "não tenho" e documentos por marcação.
 *   (1.0 — 03/12/2026: primeira versão, protótipo visual.)
 *
 * É o ÚNICO ponto a trocar pela integração real. A tela não conhece regra de negócio: só chama estas funções.
 * Contrato (a integração real precisa devolver exatamente estes formatos):
 *
 *   identificar({cpf: '11 dígitos', nascimento: 'AAAA-MM-DD'})
 *     -> {ok: true, sessao: 'texto opaco'}
 *     -> {ok: false, motivo: 'nao_encontrado' | 'divergente' | 'pre_cadastro' | 'bloqueado' | 'erro'}
 *        (o motivo 'divergente' NÃO é mostrado como tal ao paciente: a tela diz o mesmo que 'nao_encontrado', para não revelar quem tem cadastro)
 *
 *   marcacoesDeHoje(sessao) -> [{id, hora: 'HH:MM', procedimento, tipo: 'exame' | 'consulta', unidade, profissional, status: 'agendado' | 'checkin' | 'atendido'}]
 *
 *   lerCadastro(sessao) -> {pessoais: {nome, cpf, nascimento, sexo, mae, rg,  nome_social, orgao_rg, cartao_sus},
 *                           contato: {celular, telefone, email,  redes_sociais},
 *                           endereco: {cep, tipo_logradouro, endereco, numero, complemento, bairro, cidade, uf},
 *                           convenio: {operadora, plano, matricula, validade},
 *                           nao_tem: ['pessoais.rg', ...]}
 *     (datas em AAAA-MM-DD; telefones, CPF, CEP e Cartão SUS só com dígitos)
 *     Os campos da 2ª linha de cada grupo NÃO existem no Klingo: vêm do banco do programa (ficha do paciente, se ele já preencheu antes).
 *     'nao_tem' = campos que o paciente marcou "não tenho" (só os nomes, sem valor), também vindos do programa.
 *
 *   documentosExigidos(sessao, [id da marcação, ...])
 *     -> [{chave: 'pedido:900001', tipo, rotulo, ajuda, marcacao: id | null, para: 'texto da marcação' | '', situacao: 'falta' | 'ja_tem'}]
 *        'ja_tem' = o Klingo já tem (ex.: autorização do convênio em GET /autorizacoes, pedido validado na reserva): a tela só informa.
 *        'falta'  = a tela pede o arquivo ao paciente. A regra de quais documentos cada marcação pede mora AQUI (REGRAS_DOCUMENTO), não na tela.
 *
 *   enviarDocumento(sessao, chave, arquivo: File) -> {ok: true} | {ok: false, motivo: 'tipo' | 'tamanho' | 'erro'}
 *     O arquivo (JPG, PNG, WebP ou PDF, até 5 MB) fica no banco do programa, nunca no Klingo.
 *
 *   confirmar(sessao, {alteracoes: {'contato.celular': 'novo valor', ...},            // só campos que existem no Klingo
 *                      programa: {'pessoais.cartao_sus': '123...', ...},             // só campos que NÃO existem no Klingo (alterados)
 *                      nao_tem: ['pessoais.rg', ...],                                // lista completa atual de "não tenho"
 *                      marcacoes: [id, ...], documentos_recepcao: [chave, ...]})     // documentos que o paciente vai levar à recepção
 *     -> {ok: true, gravados: ['contato.celular', ...], pendentes: ['pessoais.mae', ...], salvos: ['pessoais.cartao_sus', ...],
 *         checkin: [{id, ok: true|false}]}
 *        gravados = o Klingo devolveu o valor novo na leitura de volta; pendentes = o Klingo não gravou (o valor fica guardado no
 *        programa e vai para a recepção); salvos = guardados no banco do programa.
 */
(function () {
  'use strict';

  // Pessoa fictícia. Qualquer semelhança com pessoa real é coincidência.
  const TESTE = { cpf: '52998224725', nascimento: '1990-05-20' };
  const CADASTRO = {
    pessoais: { nome: 'PACIENTE DE TESTE DA SILVA', cpf: TESTE.cpf, nascimento: TESTE.nascimento, sexo: 'F', mae: '', rg: '', nome_social: '', orgao_rg: '', cartao_sus: '' },
    contato: { celular: '71900000000', telefone: '', email: 'paciente.teste@exemplo.com', redes_sociais: '' },
    endereco: { cep: '40000000', tipo_logradouro: '', endereco: 'Rua de Teste', numero: '', complemento: '', bairro: 'Centro', cidade: 'Salvador', uf: 'BA' },
    convenio: { operadora: 'OPERADORA DE TESTE', plano: 'PLANO BRONZE', matricula: '0000000000', validade: '2026-01-31' },
  };
  // Simula o caso documentado no webchat: a API aceita o nome da mãe, mas o Klingo não grava (vira pendência para a recepção).
  const KLINGO_NAO_GRAVA = new Set(['pessoais.mae']);
  // Campos que o Klingo NÃO tem: sempre vão para o banco do programa (ficha do paciente).
  const SO_PROGRAMA = new Set(['pessoais.nome_social', 'pessoais.orgao_rg', 'pessoais.cartao_sus', 'contato.redes_sociais', 'endereco.tipo_logradouro']);
  let naoTem = new Set();            // "não tenho" marcados (ficha do programa)
  const DOCS = {};                   // documentos recebidos nesta sessão: {chave: {nome, tamanho}} (o arquivo em si não é guardado aqui)
  const TIPOS_ARQUIVO = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  const MAX_ARQUIVO = 5 * 1024 * 1024;

  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const copia = (o) => JSON.parse(JSON.stringify(o));
  let sessaoAtiva = null;

  // O que o Klingo já tem de cada marcação (na real: GET /autorizacoes e validacao[] do pedido). Interno: a tela não vê.
  const KLINGO_TEM = { 900001: { pedido: false, autorizacao: true }, 900002: { pedido: false, autorizacao: false } };
  function marcacoesFicticias() {
    return [
      { id: 900001, hora: '08:20', procedimento: 'ULTRASSONOGRAFIA DE ABDOME TOTAL', tipo: 'exame', unidade: 'Unidade de Teste', profissional: 'Dra. Médica de Teste', status: 'agendado' },
      { id: 900002, hora: '08:40', procedimento: 'CONSULTA DE TESTE', tipo: 'consulta', unidade: 'Unidade de Teste', profissional: 'Dr. Médico de Teste', status: 'agendado' },
    ];
  }

  // Regras de exemplo (o dono/recepção confirma a lista real: docs/pendencias-do-dono.md). Na real viram a tabela checkin_regra_documento.
  //   por_marcacao: um documento para cada marcação; senão, um só para a visita.
  //   quando(ctx, m): ctx = {convenio: bool, idade}; m = a marcação (só nas regras por_marcacao).
  //   ja_tem(m): o Klingo já tem este documento para a marcação?
  const REGRAS_DOCUMENTO = [
    { tipo: 'identidade', rotulo: 'Documento oficial com foto', ajuda: 'RG ou CNH, frente e verso. Foto reta, sem reflexo e sem cortar as bordas.', quando: () => true },
    { tipo: 'responsavel', rotulo: 'Documento do responsável', ajuda: 'Paciente menor de 18 anos: documento com foto de quem acompanha.', quando: (ctx) => ctx.idade < 18 },
    { tipo: 'carteirinha', rotulo: 'Carteirinha do convênio', ajuda: 'Frente e verso, bem legível.', quando: (ctx) => ctx.convenio },
    { tipo: 'pedido', rotulo: 'Pedido médico', ajuda: 'Foto ou PDF do pedido do exame, com a assinatura do médico.', por_marcacao: true, quando: (ctx, m) => m.tipo === 'exame', ja_tem: (m) => !!(KLINGO_TEM[m.id] || {}).pedido },
    { tipo: 'autorizacao', rotulo: 'Autorização (guia) do convênio', ajuda: 'A guia ou o código de autorização que o convênio mandou.', por_marcacao: true, quando: (ctx, m) => ctx.convenio && m.tipo === 'exame', ja_tem: (m) => !!(KLINGO_TEM[m.id] || {}).autorizacao },
  ];
  const idadeEm = (nasc) => { const [a, m, d] = nasc.split('-').map(Number); const h = new Date(); let i = h.getFullYear() - a; if (h.getMonth() + 1 < m || (h.getMonth() + 1 === m && h.getDate() < d)) i--; return i; };

  window.CSI_CHECKIN_INTEGRACAO = {
    modo: 'simulada',
    dica: 'Teste: CPF 529.982.247-25 e nascimento 20/05/1990. Outro CPF válido = "não encontrado".',

    async identificar({ cpf, nascimento }) {
      await esperar(600);
      if (cpf !== TESTE.cpf) return { ok: false, motivo: 'nao_encontrado' };
      if (nascimento !== TESTE.nascimento) return { ok: false, motivo: 'divergente' };
      sessaoAtiva = 'sim-' + Math.random().toString(36).slice(2);
      return { ok: true, sessao: sessaoAtiva };
    },

    async marcacoesDeHoje(sessao) {
      await esperar(400);
      if (sessao !== sessaoAtiva) throw new Error('sessao');
      return marcacoesFicticias();
    },

    async lerCadastro(sessao) {
      await esperar(500);
      if (sessao !== sessaoAtiva) throw new Error('sessao');
      return { ...copia(CADASTRO), nao_tem: [...naoTem] };
    },

    async documentosExigidos(sessao, ids) {
      await esperar(400);
      if (sessao !== sessaoAtiva) throw new Error('sessao');
      const ctx = { convenio: !!CADASTRO.convenio.operadora && !/PARTICULAR/i.test(CADASTRO.convenio.operadora), idade: idadeEm(CADASTRO.pessoais.nascimento) };
      const marcs = marcacoesFicticias().filter((m) => (ids || []).includes(m.id));
      const itens = [];
      for (const r of REGRAS_DOCUMENTO) {
        if (!r.por_marcacao) { if (r.quando(ctx)) itens.push({ chave: r.tipo, tipo: r.tipo, rotulo: r.rotulo, ajuda: r.ajuda, marcacao: null, para: '', situacao: 'falta' }); continue; }
        for (const m of marcs) if (r.quando(ctx, m)) itens.push({ chave: `${r.tipo}:${m.id}`, tipo: r.tipo, rotulo: r.rotulo, ajuda: r.ajuda, marcacao: m.id, para: `${m.hora} · ${m.procedimento}`, situacao: r.ja_tem(m) ? 'ja_tem' : 'falta' });
      }
      return itens;
    },

    async enviarDocumento(sessao, chave, arquivo) {
      await esperar(700);
      if (sessao !== sessaoAtiva) throw new Error('sessao');
      if (!arquivo || !TIPOS_ARQUIVO.includes(arquivo.type)) return { ok: false, motivo: 'tipo' };
      if (arquivo.size > MAX_ARQUIVO) return { ok: false, motivo: 'tamanho' };
      DOCS[chave] = { nome: arquivo.name, tamanho: arquivo.size };
      return { ok: true };
    },

    async confirmar(sessao, { alteracoes, programa, nao_tem, marcacoes }) {
      await esperar(900);
      if (sessao !== sessaoAtiva) throw new Error('sessao');
      const gravados = [], pendentes = [], salvos = [];
      for (const [campo, valor] of Object.entries(alteracoes || {})) {
        if (SO_PROGRAMA.has(campo)) continue;                       // campo do programa não vai para o Klingo
        const [grupo, nome] = campo.split('.');
        if (!(CADASTRO[grupo] && nome in CADASTRO[grupo])) continue;
        // Mesmo quando o Klingo não grava, o valor fica guardado no programa para a recepção (na real: checkin_pendencia).
        if (KLINGO_NAO_GRAVA.has(campo)) { pendentes.push(campo); CADASTRO[grupo][nome] = valor; continue; }
        CADASTRO[grupo][nome] = valor; gravados.push(campo);
      }
      for (const [campo, valor] of Object.entries(programa || {})) {
        if (!SO_PROGRAMA.has(campo)) continue;
        const [grupo, nome] = campo.split('.');
        CADASTRO[grupo][nome] = valor; salvos.push(campo);
      }
      naoTem = new Set(nao_tem || []);
      return { ok: true, gravados, pendentes, salvos, checkin: (marcacoes || []).map((id) => ({ id, ok: true })) };
    },
  };
})();
