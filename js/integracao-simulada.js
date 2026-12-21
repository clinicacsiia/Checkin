/*
 * FLUXOGRAMA: entrada (chamadas de js/checkin.js) -> validação (CPF + nascimento) -> lógica (dados FICTÍCIOS, em memória, sem rede)
 *   -> saída (as mesmas respostas que js/integracao-real.js vai devolver).
 * Versão 1.1 — 21/12/2026 / Mudança: duas filas (com marcação e sem marcação), senha, WhatsApp e painel da recepção.
 * Versão 1.0 — 03/12/2026 / Mudança: primeira versão (protótipo visual).
 *
 * É o ÚNICO ponto a trocar pela integração real. A tela não conhece regra de negócio: só chama estas funções.
 * Contrato (a integração real precisa devolver exatamente estes formatos):
 *
 *   identificar({cpf: '11 dígitos', nascimento: 'AAAA-MM-DD'})
 *     -> {ok: true, sessao: 'texto opaco'}
 *     -> {ok: false, motivo: 'nao_encontrado' | 'divergente' | 'pre_cadastro' | 'bloqueado' | 'erro'}
 *        (o motivo 'divergente' NÃO é mostrado como tal ao paciente: a tela diz o mesmo que 'nao_encontrado', para não revelar quem tem cadastro)
 *
 *   marcacoesDeHoje(sessao) -> [{id, hora: 'HH:MM', procedimento, unidade, profissional, status: 'agendado' | 'checkin' | 'atendido'}]
 *
 *   lerCadastro(sessao) -> {pessoais: {nome, cpf, nascimento, sexo, mae, rg}, contato: {celular, telefone, email},
 *                           endereco: {cep, endereco, numero, complemento, bairro, cidade, uf}, convenio: {operadora, plano, matricula, validade}}
 *     (datas em AAAA-MM-DD; telefones, CPF e CEP só com dígitos)
 *
 *   confirmar(sessao, {alteracoes: {'contato.celular': 'novo valor', ...}, marcacoes: [id, ...], whatsapp: 'só dígitos' | ''})
 *     -> {ok: true, gravados: ['contato.celular', ...], pendentes: ['pessoais.mae', ...], checkin: [{id, ok: true|false}], fila: Fila | null}
 *        gravados = o Klingo devolveu o valor novo na leitura de volta; pendentes = o Klingo não gravou (vai para a recepção)
 *        Fila = {tipo: 'com_marcacao' | 'sem_marcacao', senha: 'M-003', posicao: 3, aFrente: 2}
 *        QUEM DECIDE A FILA É A INTEGRAÇÃO: com pelo menos um check-in feito = 'com_marcacao'; identificado e sem marcação = 'sem_marcacao'.
 *        Se a pessoa já está esperando, devolve a MESMA senha (dois toques = uma entrada na fila).
 *        whatsapp = número do WhatsApp, só dígitos ('' = não usa WhatsApp). Pode ser igual ao celular. NÃO vai para o Klingo (a API não tem o campo).
 *
 *   entrarSemMarcacao({nome, nascimento: 'AAAA-MM-DD', cpf: '11 dígitos' | '', motivo, contato: {celular, telefone, email}, whatsapp})
 *     -> {ok: true, fila: Fila} | {ok: false, motivo: 'bloqueado' | 'erro'}
 *        Para quem chegou SEM marcação e não se identificou no Klingo. Nada é lido do Klingo; a recepção localiza ou cadastra a pessoa.
 *        motivo: 'exame' | 'marcar' | 'resultado' | 'outro' (lista fechada: nunca texto livre, para não guardar dado de saúde).
 *
 *   verFila() -> {com_marcacao: [Item], sem_marcacao: [Item], chamados: [Item]}      (tela da recepção)
 *        Item = {senha, nome: 'só o primeiro nome', hora: 'HH:MM' | '', procedimento: '' , motivo: '' , esperaMin, posicao}
 *        Ordem de com_marcacao: horário da marcação e, no empate, quem chegou primeiro. Ordem de sem_marcacao: ordem de chegada.
 *
 *   chamar(senha) -> {ok: true | false}      (a recepção chamou: sai da espera e vai para "chamados")
 */
(function () {
  'use strict';

  // Pessoa fictícia. Qualquer semelhança com pessoa real é coincidência.
  const TESTE = { cpf: '52998224725', nascimento: '1990-05-20' };
  const CADASTRO = {
    pessoais: { nome: 'PACIENTE DE TESTE DA SILVA', cpf: TESTE.cpf, nascimento: TESTE.nascimento, sexo: 'F', mae: '', rg: '' },
    contato: { celular: '71900000000', telefone: '', email: 'paciente.teste@exemplo.com' },
    endereco: { cep: '40000000', endereco: 'Rua de Teste', numero: '', complemento: '', bairro: 'Centro', cidade: 'Salvador', uf: 'BA' },
    convenio: { operadora: 'OPERADORA DE TESTE', plano: 'PLANO BRONZE', matricula: '0000000000', validade: '2026-01-31' },
  };
  // Simula o caso documentado no webchat: a API aceita o nome da mãe, mas o Klingo não grava (vira pendência para a recepção).
  const KLINGO_NAO_GRAVA = new Set(['pessoais.mae']);

  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const copia = (o) => JSON.parse(JSON.stringify(o));
  let sessaoAtiva = null;

  // Marcações de hoje (em memória: depois do check-in passam a 'checkin', como no Klingo).
  const MARCACOES = [
    { id: 900001, hora: '08:20', procedimento: 'ULTRASSONOGRAFIA DE ABDOME TOTAL', unidade: 'Unidade de Teste', profissional: 'Dra. Médica de Teste', status: 'agendado' },
    { id: 900002, hora: '08:40', procedimento: 'CONSULTA DE TESTE', unidade: 'Unidade de Teste', profissional: 'Dr. Médico de Teste', status: 'agendado' },
  ];

  // Fila em memória. 'chave' identifica a pessoa para não entrar duas vezes; nunca sai desta função.
  const minutosAtras = (m) => Date.now() - m * 60000;
  const FILA = [
    { senha: 'M-001', tipo: 'com_marcacao', nome: 'FULANO DE TESTE', chave: 'seed1', hora: '08:00', procedimento: 'RESSONÂNCIA DE TESTE', motivo: '', chegou: minutosAtras(25), situacao: 'aguardando' },
    { senha: 'M-002', tipo: 'com_marcacao', nome: 'CICLANA DE TESTE', chave: 'seed2', hora: '08:10', procedimento: 'CONSULTA DE TESTE', motivo: '', chegou: minutosAtras(12), situacao: 'aguardando' },
    { senha: 'S-001', tipo: 'sem_marcacao', nome: 'BELTRANO DE TESTE', chave: 'seed3', hora: '', procedimento: '', motivo: 'resultado', chegou: minutosAtras(18), situacao: 'aguardando' },
  ];
  const contador = { M: 2, S: 1 };
  const PREFIXO = { com_marcacao: 'M', sem_marcacao: 'S' };

  const espera = (tipo) => FILA.filter((f) => f.tipo === tipo && f.situacao === 'aguardando').sort((a, b) =>
    tipo === 'com_marcacao' ? ((a.hora || '99:99').localeCompare(b.hora || '99:99') || a.chegou - b.chegou) : a.chegou - b.chegou);
  const descreve = (f) => {
    const i = espera(f.tipo).indexOf(f);
    return { tipo: f.tipo, senha: f.senha, posicao: i + 1, aFrente: i };
  };
  // Entra na fila (ou devolve a senha que a pessoa já tem: dois toques = uma entrada).
  function entrar(tipo, dados) {
    const ja = FILA.find((f) => f.chave === dados.chave && f.situacao === 'aguardando');
    if (ja) return descreve(ja);
    const letra = PREFIXO[tipo];
    contador[letra] += 1;
    const f = { senha: `${letra}-${String(contador[letra]).padStart(3, '0')}`, tipo, hora: '', procedimento: '', motivo: '', chegou: Date.now(), situacao: 'aguardando', ...dados };
    FILA.push(f);
    return descreve(f);
  }
  const item = (f) => ({ senha: f.senha, nome: (f.nome.split(' ')[0] || '').slice(0, 1) + f.nome.split(' ')[0].slice(1).toLowerCase(), hora: f.hora, procedimento: f.procedimento, motivo: f.motivo,
    esperaMin: Math.max(0, Math.floor((Date.now() - f.chegou) / 60000)), posicao: f.situacao === 'aguardando' ? espera(f.tipo).indexOf(f) + 1 : 0 });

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
      return copia(MARCACOES);
    },

    async lerCadastro(sessao) {
      await esperar(500);
      if (sessao !== sessaoAtiva) throw new Error('sessao');
      return copia(CADASTRO);
    },

    async confirmar(sessao, { alteracoes, marcacoes }) {
      await esperar(900);
      if (sessao !== sessaoAtiva) throw new Error('sessao');
      const gravados = [], pendentes = [];
      for (const [campo, valor] of Object.entries(alteracoes || {})) {
        if (KLINGO_NAO_GRAVA.has(campo)) { pendentes.push(campo); continue; }
        const [grupo, nome] = campo.split('.');
        if (CADASTRO[grupo] && nome in CADASTRO[grupo]) { CADASTRO[grupo][nome] = valor; gravados.push(campo); }
      }
      // Check-in só das marcações de hoje que ainda estão 'agendado'.
      const checkin = (marcacoes || []).map((id) => {
        const m = MARCACOES.find((x) => x.id === id);
        if (!m || m.status === 'atendido') return { id, ok: false };
        m.status = 'checkin';
        return { id, ok: true };
      });
      const feitos = checkin.filter((c) => c.ok).map((c) => MARCACOES.find((m) => m.id === c.id));
      const nome = CADASTRO.pessoais.nome, chave = 'cpf:' + CADASTRO.pessoais.cpf;
      let fila = null;
      if (feitos.length) {
        const horas = feitos.map((m) => m.hora).sort();
        fila = entrar('com_marcacao', { nome, chave, hora: horas[0], procedimento: feitos[0].procedimento + (feitos.length > 1 ? ` (+${feitos.length - 1})` : '') });
      } else if (!(marcacoes || []).length) {
        // Identificado, mas sem marcação para hoje (ou todas já com check-in): fila de quem não tem marcação, sem duplicar.
        const jaNaFila = FILA.find((f) => f.chave === chave && f.situacao === 'aguardando');
        fila = jaNaFila ? descreve(jaNaFila) : entrar('sem_marcacao', { nome, chave, motivo: 'outro' });
      }
      return { ok: true, gravados, pendentes, checkin, fila };
    },

    async entrarSemMarcacao({ nome, nascimento, cpf, motivo }) {
      await esperar(700);
      if (!nome || !nascimento) return { ok: false, motivo: 'erro' };
      const chave = cpf ? 'cpf:' + cpf : `nome:${nome}|${nascimento}`;
      return { ok: true, fila: entrar('sem_marcacao', { nome: nome.toUpperCase(), chave, motivo: motivo || 'outro' }) };
    },

    async verFila() {
      await esperar(150);
      return {
        com_marcacao: espera('com_marcacao').map(item),
        sem_marcacao: espera('sem_marcacao').map(item),
        chamados: FILA.filter((f) => f.situacao === 'chamado').sort((a, b) => b.chamadoEm - a.chamadoEm).slice(0, 5).map(item),
      };
    },

    async chamar(senha) {
      await esperar(150);
      const f = FILA.find((x) => x.senha === senha && x.situacao === 'aguardando');
      if (!f) return { ok: false };
      f.situacao = 'chamado'; f.chamadoEm = Date.now();
      return { ok: true };
    },
  };
})();
