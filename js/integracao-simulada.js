/*
 * FLUXOGRAMA: entrada (chamadas de js/checkin.js) -> validação (CPF + nascimento; dados mínimos da senha) -> lógica (dados FICTÍCIOS, em memória, sem rede;
 *   fila do dia com senha, preferencial à frente) -> saída (as mesmas respostas que js/integracao-real.js vai devolver).
 * Versão 1.1 — 17/12/2026 / Mudança: senha de chegada (fila) para quem tem e quem não tem agendamento; preferencial; tela da equipe de teste.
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
 *   (O tipo da senha é decidido sozinho: com marcação de hoje escolhida = "com agendamento"; sem marcação = "sem agendamento". Ninguém escolhe.)
 *
 *   marcacoesDeHoje(sessao) -> [{id, hora: 'HH:MM', procedimento, unidade, profissional, status: 'agendado' | 'checkin' | 'atendido'}]
 *
 *   lerCadastro(sessao) -> {pessoais: {nome, cpf, nascimento, sexo, mae, rg}, contato: {celular, telefone, email},
 *                           endereco: {cep, endereco, numero, complemento, bairro, cidade, uf}, convenio: {operadora, plano, matricula, validade}}
 *     (datas em AAAA-MM-DD; telefones, CPF e CEP só com dígitos)
 *
 *   confirmar(sessao, {alteracoes: {'contato.celular': 'novo valor', ...}, marcacoes: [id, ...], preferencial: true|false})
 *     -> {ok: true, gravados: ['contato.celular', ...], pendentes: ['pessoais.mae', ...], checkin: [{id, ok: true|false}], fila: <resposta de entrarNaFila>}
 *        gravados = o Klingo devolveu o valor novo na leitura de volta; pendentes = o Klingo não gravou (vai para a recepção)
 *        A senha é tirada mesmo que o check-in de uma marcação falhe (a recepção resolve com a senha na mão).
 *
 *   entrarNaFila({nome?, sexo?: 'M' | 'F', cpf?: '11 dígitos', nascimento?: 'AAAA-MM-DD', preferencial: true|false})
 *     Quem NÃO tem agendamento (ou não foi achado): pega uma senha. Precisa de nome (+ sexo) OU de CPF + nascimento.
 *     O servidor tenta achar o cadastro e guarda o resultado SÓ para a equipe: o paciente recebe a mesma resposta em qualquer caso.
 *     -> {ok: true, bilhete: 'texto opaco', senha: 'C003' | 'P004', preferencial, situacao: 'aguardando', posicao, a_frente, total, repetida: true|false}
 *     -> {ok: false, motivo: 'dados' | 'limite' | 'erro'}
 *
 *   minhaVez(bilhete) -> {situacao: 'aguardando' | 'chamado' | 'atendido' | 'cancelado', posicao, a_frente, total}
 *
 *   equipe (SÓ na simulação; na integração real a equipe usa a aba Fila do painel do webchat):
 *     listar() -> [{id, senha, preferencial, tipo: 'com' | 'sem', rotulo, cadastro, status}] na ordem em que serão chamados (chamados primeiro)
 *     chamarProximo() -> id | null ; concluir(id)
 *
 * Regra de ordem (DECISÃO DO DONO, ver docs/pendencias-do-dono.md): preferenciais antes dos comuns; dentro de cada grupo, por hora de chegada.
 */
(function () {
  'use strict';

  // Pessoa fictícia. Qualquer semelhança com pessoa real é coincidência.
  // 1) tem 2 marcações hoje (segue "com agendamento"); 2) cadastro existe mas SEM marcação hoje (a senha sai como "sem agendamento", automaticamente).
  const TESTE = { cpf: '52998224725', nascimento: '1990-05-20', nome: 'PACIENTE DE TESTE DA SILVA' };
  const PESSOAS = {
    [TESTE.cpf]: { marcacoes: true, cadastro: {
      pessoais: { nome: TESTE.nome, cpf: TESTE.cpf, nascimento: TESTE.nascimento, sexo: 'F', mae: '', rg: '' },
      contato: { celular: '71900000000', telefone: '', email: 'paciente.teste@exemplo.com' },
      endereco: { cep: '40000000', endereco: 'Rua de Teste', numero: '', complemento: '', bairro: 'Centro', cidade: 'Salvador', uf: 'BA' },
      convenio: { operadora: 'OPERADORA DE TESTE', plano: 'PLANO BRONZE', matricula: '0000000000', validade: '2026-01-31' } } },
    '12345678909': { marcacoes: false, cadastro: {
      pessoais: { nome: 'PACIENTE SEM MARCACAO DE TESTE', cpf: '12345678909', nascimento: '1985-10-10', sexo: 'M', mae: '', rg: '' },
      contato: { celular: '71911111111', telefone: '', email: '' },
      endereco: { cep: '40000000', endereco: 'Rua de Teste', numero: '', complemento: '', bairro: 'Centro', cidade: 'Salvador', uf: 'BA' },
      convenio: { operadora: '', plano: 'PARTICULAR', matricula: '', validade: '' } } },
  };
  const sessoes = new Map(); // sessão -> CPF
  const pessoa = (sessao) => { const cpf = sessoes.get(sessao); if (!cpf) throw new Error('sessao'); return { cpf, ...PESSOAS[cpf] }; };
  // Simula o caso documentado no webchat: a API aceita o nome da mãe, mas o Klingo não grava (vira pendência para a recepção).
  const KLINGO_NAO_GRAVA = new Set(['pessoais.mae']);
  const LIMITE_DIA = 300; // espelha config.checkin_sem_login_max_dia do webchat

  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const copia = (o) => JSON.parse(JSON.stringify(o));
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

  function marcacoesFicticias(tem) {
    if (!tem) return [];
    return [
      { id: 900001, hora: '08:20', procedimento: 'ULTRASSONOGRAFIA DE ABDOME TOTAL', unidade: 'Unidade de Teste', profissional: 'Dra. Médica de Teste', status: 'agendado' },
      { id: 900002, hora: '08:40', procedimento: 'CONSULTA DE TESTE', unidade: 'Unidade de Teste', profissional: 'Dr. Médico de Teste', status: 'agendado' },
    ];
  }

  // ---------- fila do dia ----------
  const FILA = [];
  let contador = 0;
  const ativo = (x) => x.status === 'aguardando' || x.status === 'chamado';
  // Preferenciais antes dos comuns; dentro de cada grupo, quem chegou primeiro (n crescente).
  const aguardando = () => FILA.filter((x) => x.status === 'aguardando').sort((a, b) => (b.preferencial - a.preferencial) || (a.n - b.n));

  // O que a equipe vê sobre o cadastro. O paciente NUNCA recebe isto.
  function procurarCadastro({ nome, cpf, nascimento }) {
    if (cpf) {
      const p = PESSOAS[cpf];
      if (!p) return 'nenhum';
      return nascimento === p.cadastro.pessoais.nascimento ? 'cpf_e_nascimento' : 'cpf_nascimento_diferente';
    }
    if (norm(nome) === norm(TESTE.nome)) return nascimento === TESTE.nascimento ? 'nome_e_nascimento' : 'so_nome';
    return 'nenhum';
  }

  function resposta(x, repetida) {
    const ag = aguardando(), i = ag.indexOf(x);
    return { ok: true, bilhete: x.bilhete, senha: x.senha, preferencial: x.preferencial, situacao: x.status, posicao: i < 0 ? 0 : i + 1, a_frente: i < 0 ? 0 : i, total: ag.length, repetida: !!repetida };
  }

  function entrar({ tipo, nome, sexo, cpf, nascimento, preferencial, jaConferido }) {
    // CPF sozinho não basta como chave: quem digitar o CPF de outra pessoa não pode receber a senha dela.
    const chave = (cpf ? 'c' + cpf : 'n' + norm(nome)) + '|' + (nascimento || '');
    const igual = FILA.find((x) => ativo(x) && x.chave === chave);
    if (igual) return resposta(igual, true);
    if (FILA.length >= LIMITE_DIA) return { ok: false, motivo: 'limite' };
    const n = ++contador, pref = !!preferencial;
    const x = {
      n, chave, tipo, preferencial: pref, status: 'aguardando', chegou_em: new Date(),
      senha: (pref ? 'P' : 'C') + String(n).padStart(3, '0'),
      bilhete: 'sim-' + Math.random().toString(36).slice(2),
      rotulo: nome ? String(nome) : cpf ? 'CPF final ' + cpf.slice(-4) : 'Sem identificação',
      cadastro: jaConferido ? 'conferido' : procurarCadastro({ nome, cpf, nascimento }),
    };
    FILA.push(x);
    return resposta(x, false);
  }

  window.CSI_CHECKIN_INTEGRACAO = {
    modo: 'simulada',
    dica: 'Teste: CPF 529.982.247-25 e nascimento 20/05/1990 (tem 2 marcações hoje); CPF 123.456.789-09 e nascimento 10/10/1985 (cadastro sem marcação hoje). Outro CPF válido = "não encontrado".',

    async identificar({ cpf, nascimento }) {
      await esperar(600);
      const p = PESSOAS[cpf];
      if (!p) return { ok: false, motivo: 'nao_encontrado' };
      if (nascimento !== p.cadastro.pessoais.nascimento) return { ok: false, motivo: 'divergente' };
      const sessao = 'sim-' + Math.random().toString(36).slice(2);
      sessoes.set(sessao, cpf);
      return { ok: true, sessao };
    },

    async marcacoesDeHoje(sessao) {
      await esperar(400);
      return marcacoesFicticias(pessoa(sessao).marcacoes);
    },

    async lerCadastro(sessao) {
      await esperar(500);
      return copia(pessoa(sessao).cadastro);
    },

    async confirmar(sessao, { alteracoes, marcacoes, preferencial }) {
      await esperar(900);
      const { cpf, cadastro: CADASTRO } = pessoa(sessao);
      const gravados = [], pendentes = [];
      for (const [campo, valor] of Object.entries(alteracoes || {})) {
        if (KLINGO_NAO_GRAVA.has(campo)) { pendentes.push(campo); continue; }
        const [grupo, nome] = campo.split('.');
        if (CADASTRO[grupo] && nome in CADASTRO[grupo]) { CADASTRO[grupo][nome] = valor; gravados.push(campo); }
      }
      const fila = entrar({ tipo: (marcacoes || []).length ? 'com' : 'sem', nome: CADASTRO.pessoais.nome, cpf, nascimento: CADASTRO.pessoais.nascimento, preferencial, jaConferido: true });
      return { ok: true, gravados, pendentes, checkin: (marcacoes || []).map((id) => ({ id, ok: true })), fila };
    },

    async entrarNaFila({ nome, sexo, cpf, nascimento, preferencial }) {
      await esperar(600);
      const temNome = norm(nome).split(' ').filter(Boolean).length >= 2;
      if (!(temNome && (sexo === 'M' || sexo === 'F')) && !(cpf && nascimento)) return { ok: false, motivo: 'dados' };
      return entrar({ tipo: 'sem', nome, sexo, cpf: cpf || '', nascimento: nascimento || '', preferencial });
    },

    async minhaVez(bilhete) {
      await esperar(200);
      const x = FILA.find((f) => f.bilhete === bilhete);
      if (!x) throw new Error('bilhete');
      const r = resposta(x, false);
      return { situacao: x.status, posicao: r.posicao, a_frente: r.a_frente, total: r.total };
    },

    // Só na simulação. Na integração real, a equipe usa a aba Fila do painel do webchat.
    equipe: {
      listar() {
        const lin = (x) => ({ id: x.n, senha: x.senha, preferencial: x.preferencial, tipo: x.tipo, rotulo: x.rotulo, cadastro: x.cadastro, status: x.status, chegou_em: x.chegou_em });
        return [...FILA.filter((x) => x.status === 'chamado'), ...aguardando()].map(lin);
      },
      chamarProximo() {
        const x = aguardando()[0];
        if (!x) return null;
        x.status = 'chamado';
        return x.n;
      },
      concluir(id) {
        const x = FILA.find((f) => f.n === id);
        if (x) x.status = 'atendido';
      },
    },
  };
})();
