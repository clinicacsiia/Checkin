/*
 * FLUXOGRAMA: entrada (chamadas de js/checkin.js) -> validação (CPF + nascimento) -> lógica (dados FICTÍCIOS, em memória, sem rede)
 *   -> saída (as mesmas respostas que js/integracao-real.js vai devolver).
 * Versão 2.0 — 04/12/2026 / Mudança: filhos fictícios (filhos, escolher), estado() e confirmar() com checkin_desligado; o contrato acompanha integracao-real.js.
 * Versão 1.0 — 03/12/2026 / Mudança: primeira versão (protótipo visual).
 *
 * É o ÚNICO ponto a trocar pela integração real. A tela não conhece regra de negócio: só chama estas 4 funções.
 * Contrato (a integração real precisa devolver exatamente estes formatos):
 *
 *   identificar({cpf: '11 dígitos', nascimento: 'AAAA-MM-DD'})
 *     -> {ok: true, sessao: 'texto opaco'}
 *     -> {ok: false, motivo: 'nao_encontrado' | 'divergente' | 'pre_cadastro' | 'bloqueado' | 'erro'}
 *        (o motivo 'divergente' NÃO é mostrado como tal ao paciente: a tela diz o mesmo que 'nao_encontrado', para não revelar quem tem cadastro)
 *
 *   estado() -> {modo: 'nao' | 'teste' | 'sim', grava: 'nao' | 'direto', faz_checkin: 'nao' | 'sim'}   (o que está ligado no servidor; a tela só ajusta os avisos)
 *   filhos(sessao) -> [{id, nome: 'só o primeiro nome', nascimento: 'AAAA-MM-DD'}]   (vazio = não é responsável de ninguém; a tela pula a etapa "Quem vai ser atendido?")
 *   escolher(sessao, filhoId | null) -> {ok: true} | {ok: false, motivo: 'filho_sem_cadastro' | 'expirada' | 'sessao' | 'erro'}   (null = o próprio responsável)
 *   marcacoesDeHoje(sessao) -> [{id, hora: 'HH:MM', procedimento, unidade, profissional, status: 'agendado' | 'checkin' | 'atendido'}]
 *
 *   lerCadastro(sessao) -> {pessoais: {nome, cpf, nascimento, sexo, mae, rg}, contato: {celular, telefone, email},
 *                           endereco: {cep, endereco, numero, complemento, bairro, cidade, uf}, convenio: {operadora, plano, matricula, validade}}
 *     (datas em AAAA-MM-DD; telefones, CPF e CEP só com dígitos)
 *
 *   confirmar(sessao, {alteracoes: {'contato.celular': 'novo valor', ...}, marcacoes: [id, ...], manter: true | false})   (manter = o responsável ainda vai atender outro filho)
 *     -> {ok: true, checkin_desligado: true | false, gravados: ['contato.celular', ...], pendentes: ['pessoais.mae', ...], checkin: [{id, ok: true|false}]}
 *        gravados = o Klingo devolveu o valor novo na leitura de volta; pendentes = o Klingo não gravou (vai para a recepção)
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

  // Responsável com dois filhos fictícios: f1 tem cadastro; f2 "não existe no Klingo" (testa a mensagem de criança sem cadastro).
  const filhoCad = (nome, nasc, sexo) => ({ pessoais: { nome, cpf: '', nascimento: nasc, sexo, mae: 'PACIENTE DE TESTE DA SILVA', rg: '' }, contato: { celular: '71900000000', telefone: '', email: '' },
    endereco: copia0(CADASTRO.endereco), convenio: { operadora: 'PARTICULAR', plano: '', matricula: '', validade: '' } });
  function copia0(o) { return JSON.parse(JSON.stringify(o)); }
  const PESSOAS = { eu: CADASTRO, f1: filhoCad('FILHA DE TESTE DA SILVA', '2018-03-10', 'F') };
  const FILHOS = [{ id: 'f1', nome: 'FILHA', nascimento: '2018-03-10' }, { id: 'f2', nome: 'FILHO', nascimento: '2021-07-01' }];
  let atual = 'eu';

  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const copia = (o) => JSON.parse(JSON.stringify(o));
  let sessaoAtiva = null;

  function marcacoesFicticias() {
    if (atual === 'f1') return [{ id: 900101, hora: '09:00', procedimento: 'CONSULTA PEDIÁTRICA DE TESTE', unidade: 'Unidade de Teste', profissional: 'Dra. Pediatra de Teste', status: 'agendado' }];
    return [
      { id: 900001, hora: '08:20', procedimento: 'ULTRASSONOGRAFIA DE ABDOME TOTAL', unidade: 'Unidade de Teste', profissional: 'Dra. Médica de Teste', status: 'agendado' },
      { id: 900002, hora: '08:40', procedimento: 'CONSULTA DE TESTE', unidade: 'Unidade de Teste', profissional: 'Dr. Médico de Teste', status: 'agendado' },
    ];
  }

  window.CSI_CHECKIN_INTEGRACAO = {
    modo: 'simulada',
    async estado() { return { modo: 'sim', grava: 'direto', faz_checkin: 'sim' }; },
    // Só no protótipo: com os campos vazios, a tela usa estes dados fictícios para o teste seguir sem digitar. Na integração real não existe.
    teste: TESTE,
    dica: 'Protótipo: pode tocar em Continuar sem digitar nada. Ou use CPF 529.982.247-25 e nascimento 20/05/1990 (outro CPF válido = "não encontrado").',

    async identificar({ cpf, nascimento }) {
      await esperar(600);
      if (cpf !== TESTE.cpf) return { ok: false, motivo: 'nao_encontrado' };
      if (nascimento !== TESTE.nascimento) return { ok: false, motivo: 'divergente' };
      sessaoAtiva = 'sim-' + Math.random().toString(36).slice(2); atual = 'eu';
      return { ok: true, sessao: sessaoAtiva };
    },

    async filhos(sessao) {
      await esperar(300);
      if (sessao !== sessaoAtiva) throw new Error('sessao');
      return copia(FILHOS);
    },

    async escolher(sessao, filho) {
      await esperar(500);
      if (sessao !== sessaoAtiva) return { ok: false, motivo: 'sessao' };
      if (!filho) { atual = 'eu'; return { ok: true }; }
      if (!PESSOAS[filho]) return { ok: false, motivo: 'filho_sem_cadastro' };
      atual = filho; return { ok: true };
    },

    async marcacoesDeHoje(sessao) {
      await esperar(400);
      if (sessao !== sessaoAtiva) throw new Error('sessao');
      return marcacoesFicticias();
    },

    async lerCadastro(sessao) {
      await esperar(500);
      if (sessao !== sessaoAtiva) throw new Error('sessao');
      return copia(PESSOAS[atual]);
    },

    async confirmar(sessao, { alteracoes, marcacoes }) {
      await esperar(900);
      if (sessao !== sessaoAtiva) throw new Error('sessao');
      const gravados = [], pendentes = [];
      for (const [campo, valor] of Object.entries(alteracoes || {})) {
        if (KLINGO_NAO_GRAVA.has(campo)) { pendentes.push(campo); continue; }
        const [grupo, nome] = campo.split('.');
        const C = PESSOAS[atual];
        if (C[grupo] && nome in C[grupo]) { C[grupo][nome] = valor; gravados.push(campo); }
      }
      return { ok: true, gravados, pendentes, checkin: (marcacoes || []).map((id) => ({ id, ok: true })), checkin_desligado: false };
    },
  };
})();
