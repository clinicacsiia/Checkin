/*
 * FLUXOGRAMA: entrada (chamadas de js/checkin.js) -> validação (CPF + nascimento) -> lógica (dados FICTÍCIOS, em memória, sem rede)
 *   -> saída (as mesmas respostas que js/integracao-real.js vai devolver).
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
 *   marcacoesDeHoje(sessao) -> [{id, hora: 'HH:MM', procedimento, unidade, profissional, status: 'agendado' | 'checkin' | 'atendido'}]
 *
 *   lerCadastro(sessao) -> {pessoais: {nome, cpf, nascimento, sexo, mae, rg}, contato: {celular, telefone, email},
 *                           endereco: {cep, endereco, numero, complemento, bairro, cidade, uf}, convenio: {operadora, plano, matricula, validade}}
 *     (datas em AAAA-MM-DD; telefones, CPF e CEP só com dígitos)
 *
 *   confirmar(sessao, {alteracoes: {'contato.celular': 'novo valor', ...}, marcacoes: [id, ...]})
 *     -> {ok: true, gravados: ['contato.celular', ...], pendentes: ['pessoais.mae', ...], checkin: [{id, ok: true|false}]}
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

  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const copia = (o) => JSON.parse(JSON.stringify(o));
  let sessaoAtiva = null;

  function marcacoesFicticias() {
    return [
      { id: 900001, hora: '08:20', procedimento: 'ULTRASSONOGRAFIA DE ABDOME TOTAL', unidade: 'Unidade de Teste', profissional: 'Dra. Médica de Teste', status: 'agendado' },
      { id: 900002, hora: '08:40', procedimento: 'CONSULTA DE TESTE', unidade: 'Unidade de Teste', profissional: 'Dr. Médico de Teste', status: 'agendado' },
    ];
  }

  window.CSI_CHECKIN_INTEGRACAO = {
    modo: 'simulada',
    // Só no protótipo: com os campos vazios, a tela usa estes dados fictícios para o teste seguir sem digitar. Na integração real não existe.
    teste: TESTE,
    dica: 'Protótipo: pode tocar em Continuar sem digitar nada. Ou use CPF 529.982.247-25 e nascimento 20/05/1990 (outro CPF válido = "não encontrado").',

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
      return { ok: true, gravados, pendentes, checkin: (marcacoes || []).map((id) => ({ id, ok: true })) };
    },
  };
})();
