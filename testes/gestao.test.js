/* Testes das regras do app de gestores. Rode com:
     node testes/gestao.test.js
   Só usa módulos que já vêm com o node (18 ou mais novo). */

const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../js/gestao.js');
const V = require('../js/verificacao.js');
const D = require('../js/dados.js');

const { HORA, DIA } = V;
const T0 = 1_800_000_000_000;
const HOJE = '2027-01-01';
const LOCAL = { lat: -15.7939, lng: -47.8828 };

const obras = { id: 'rui', nome: 'Rui', area: 'obras', papel: 'gestor', regiao: 'df' };
const limpeza = { id: 'bia', nome: 'Bia', area: 'limpeza', papel: 'gestor', regiao: 'df' };
const defesa = { id: 'leo', nome: 'Léo', area: 'defesa', papel: 'gestor', regiao: 'df' };
const saude = { id: 'ivo', nome: 'Ivo', area: 'saude', papel: 'gestor', regiao: 'df' };
const coord = { id: 'cris', nome: 'Cris', area: 'coordenacao', papel: 'coordenacao', regiao: 'df' };

function relato(id, categoria, extra = {}) {
  const { duracao } = D.CATEGORIAS.find(c => c.id === categoria);
  return {
    ...V.novoRelato({ id, idUsuario: 1, categoria, gravidade: 2, descricao: 'x', ...LOCAL,
      foto: 'data:foto', data: new Date(T0).toISOString() }, duracao, T0),
    status: 'ativo', ...extra
  };
}

function ok(res) {
  assert.equal(res.erro, null, res.erro);
  return res.caso;
}
const recusa = (res, trecho) => assert.match(res.erro || '(sem erro)', trecho);

const abrir = (gestor = obras, relatos = [relato(10, 'alagamento')], casos = [], id = 1) =>
  G.abrirCaso({ id, titulo: 'Rua da escola', relatos, gestor, casos, agora: T0 });

/* ---------- Áreas ---------- */

test('cada categoria de problema tem exatamente uma área; as outras, nenhuma', () => {
  D.CATEGORIAS.forEach(c => {
    const donas = D.AREAS.filter(a => a.categorias.includes(c.id)).length;
    assert.equal(donas, ['positivo', 'medicao'].includes(c.grupo) ? 0 : 1, c.id);
  });
  D.AREAS.flatMap(a => a.categorias).forEach(id => assert.ok(D.CATEGORIAS.some(c => c.id === id), id));
});

test('apoios apontam para categorias e áreas que existem, sem repetir a dona', () => {
  Object.entries(D.APOIOS).forEach(([categoria, areas]) => {
    assert.ok(G.areaDaCategoria(categoria), categoria);
    areas.forEach(a => {
      assert.ok(D.AREAS.some(x => x.id === a), a);
      assert.notEqual(a, G.areaDaCategoria(categoria));
    });
  });
});

/* ---------- Abrir caso ---------- */

test('abrir pela própria área já vale como aceite, com apoios sugeridos', () => {
  const caso = ok(abrir());
  assert.equal(caso.areaResponsavel, 'obras');
  assert.equal(caso.pedido, null);
  assert.deepEqual(caso.areasApoio, ['defesa', 'limpeza']);
  assert.equal(caso.relatos[0].copia.foto, undefined, 'a foto não é copiada');
});

test('abrir por outra área gera pedido e quem abriu entra como apoio', () => {
  const caso = ok(abrir(saude));
  assert.equal(caso.areaResponsavel, null);
  assert.equal(caso.pedido.paraArea, 'obras');
  assert.ok(caso.areasApoio.includes('saude'));
  assert.ok(!G.semResponsavel(caso));
});

test('vários relatos: responde a área do mais grave e as outras apoiam', () => {
  const caso = ok(abrir(obras, [relato(1, 'agua'), relato(2, 'trinca', { gravidade: 3 })]));
  assert.equal(caso.pedido.paraArea, 'defesa');
  assert.deepEqual([...caso.areasApoio].sort(), ['obras', 'saude']);
});

test('medição, coisa boa e relato encerrado não entram em casos', () => {
  const caso = ok(abrir());
  const proibidos = [
    [relato(3, 'temperatura'), /Medições/],
    [relato(4, 'plantio'), /coisas boas/],
    [relato(5, 'lixo', { status: 'resolvido' }), /encerrado/]
  ];
  proibidos.forEach(([r, motivo]) => {
    recusa(abrir(obras, [r]), motivo);
    recusa(abrir(obras, [relato(9, 'lixo'), r]), motivo);
    recusa(G.juntarRelato(caso, obras, r, [caso]), motivo);
  });
});

test('um relato fica em um só caso aberto', () => {
  const caso = ok(abrir());
  recusa(abrir(obras, [relato(10, 'alagamento')], [caso]), /caso #1/);
  assert.equal(abrir(obras, undefined, [{ ...caso, situacao: 'concluido' }]).erro, null);
});

test('sugere caso aberto a menos de 200 m', () => {
  const caso = ok(abrir());
  const a = m => ({ ...relato(20, 'bueiro'), ...V.pontoAPartirDe(LOCAL, m, 1) });
  assert.equal(G.sugerirCaso(a(190), [caso]), caso);
  assert.equal(G.sugerirCaso(a(210), [caso]), null);
  assert.equal(G.sugerirCaso(a(10), [{ ...caso, situacao: 'concluido' }]), null);
});

test('juntar relato chama a área dona dele', () => {
  const caso = ok(G.juntarRelato(ok(abrir()), obras, relato(11, 'agua'), []));
  assert.equal(caso.relatos.length, 2);
  assert.ok(caso.areasApoio.includes('saude'));
  const menos = ok(G.tirarRelato(caso, obras, 11));
  recusa(G.tirarRelato(menos, obras, 10), /pelo menos um/);
});

/* ---------- Aceite, recusa e impasse ---------- */

test('a responsável atual continua até a outra aceitar, e vira apoio', () => {
  const pedido = ok(G.pedirResponsavel(ok(abrir()), obras, 'limpeza', T0));
  assert.equal(pedido.areaResponsavel, 'obras');
  recusa(G.responderPedido(pedido, defesa, true), /Não há pedido/);
  const aceito = ok(G.responderPedido(pedido, limpeza, true));
  assert.equal(aceito.areaResponsavel, 'limpeza');
  assert.ok(aceito.areasApoio.includes('obras'));
  assert.ok(!aceito.areasApoio.includes('limpeza'));
});

test('recusa exige motivo e leva o caso para "Sem responsável"', () => {
  const pedido = ok(abrir(saude));
  recusa(G.responderPedido(pedido, obras, false, ' '), /Explique/);
  const caso = ok(G.responderPedido(pedido, obras, false, 'é da concessionária'));
  assert.ok(G.semResponsavel(caso));
});

test('caso combinado que perde a responsável volta para o debate', () => {
  const combinado = { ...ok(abrir()), situacao: 'combinado' };
  const pedido = ok(G.pedirResponsavel(combinado, obras, 'defesa', T0));
  const caso = ok(G.responderPedido(pedido, defesa, false, 'não é nossa'));
  assert.equal(caso.situacao, 'debater');
  assert.ok(caso.areasApoio.includes('obras'));
});

test('sem resposta: impasse em 24 h, ou 4 h com risco à vida', () => {
  const caso = ok(abrir(saude));
  assert.equal(G.processarPedido(caso, T0 + DIA - 1).mudou, false);
  assert.ok(G.semResponsavel(G.processarPedido(caso, T0 + DIA).caso));
  const risco = { ...caso, riscoVida: true };
  assert.equal(G.processarPedido(risco, T0 + 4 * HORA - 1).mudou, false);
  assert.ok(G.semResponsavel(G.processarPedido(risco, T0 + 4 * HORA).caso));
});

test('Coordenação desempata na hora; outra área pode se oferecer', () => {
  const caso = ok(G.responderPedido(ok(abrir(saude)), obras, false, 'não'));
  recusa(G.pedirResponsavel(caso, limpeza, 'defesa', T0), /responsável ou a Coordenação/);
  const definido = ok(G.pedirResponsavel(caso, coord, 'obras', T0));
  assert.equal(definido.areaResponsavel, 'obras');
  assert.equal(definido.pedido, null);
  assert.equal(ok(G.oferecer(caso, defesa)).areaResponsavel, 'defesa');
  recusa(G.oferecer(definido, defesa), /já tem/);
});

/* ---------- Prioridade ---------- */

test('urgência: uma por área, motivo opcional, só de quem está no caso', () => {
  let caso = ok(abrir());
  recusa(G.marcarUrgencia(caso, saude, 'alta', T0), /envolvidas/);
  caso = ok(G.marcarUrgencia(caso, defesa, 'baixa', T0));
  caso = ok(G.marcarUrgencia(caso, defesa, 'alta', T0, 'vai chover'));
  caso = ok(G.marcarUrgencia(caso, limpeza, 'media', T0));
  assert.equal(caso.urgencias.length, 2);
  assert.equal(G.sugerirPrioridade(caso), 'alta');
  const menor = G.definirPrioridade(caso, obras, 'media');
  assert.equal(ok(menor).prioridade, 'media');
  assert.match(menor.avisos[0], /sugeriam alta/, 'fica registrado que é menor');
  recusa(G.definirPrioridade(caso, limpeza, 'alta'), /responsável/);
});

test('risco à vida: qualquer envolvida marca, só a responsável retira com motivo', () => {
  const caso = ok(G.marcarRisco(ok(abrir()), defesa, true));
  recusa(G.marcarRisco(caso, defesa, false, 'ok'), /responsável/);
  recusa(G.marcarRisco(caso, obras, false), /Explique/);
  assert.equal(ok(G.marcarRisco(caso, obras, false, 'água baixou')).riscoVida, false);
});

test('ordem: risco à vida, prioridade e depois os mais antigos', () => {
  const c = (id, riscoVida, prioridade, criadoEm) => ({ id, riscoVida, prioridade, criadoEm });
  const ids = G.ordenar([c(1, false, null, 1), c(2, false, 'alta', 5), c(3, false, 'alta', 2), c(4, true, null, 9)])
    .map(x => x.id);
  assert.deepEqual(ids, [4, 3, 2, 1]);
});

test('só sai de "A debater" com responsável, prioridade e próximo passo', () => {
  let caso = ok(abrir());
  recusa(G.mover(caso, obras, 'combinado'), /prioridade.*próximo passo/);
  caso = ok(G.definirPrioridade(caso, obras, 'alta'));
  recusa(G.definirProximoPasso(caso, obras, { texto: 'x', area: 'saude', ate: '2027-01-02' }, HOJE), /está no caso/);
  for (const ate of ['', '2027-13-45', '2027-02-30', '2026-12-31']) {
    recusa(G.definirProximoPasso(caso, obras, { texto: 'x', area: 'limpeza', ate }, HOJE), /data/);
  }
  caso = ok(G.definirProximoPasso(caso, obras, { texto: 'limpar', area: 'limpeza', ate: '2027-01-02' }, HOJE));
  recusa(G.tirarApoio(caso, obras, 'limpeza'), /próximo passo/);
  assert.equal(ok(G.mover(caso, obras, 'combinado')).situacao, 'combinado');
});

/* ---------- Regiões ---------- */

test('região: a do centro mais próximo', () => {
  assert.equal(G.regiaoDe(LOCAL), 'df');
  assert.equal(G.regiaoDe({ lat: -19.9, lng: -43.9 }), 'mg');
  assert.equal(new Set(D.REGIOES.map(r => r.id)).size, D.REGIOES.length);
});

test('gestor de outra região não lê, não escreve e não age', () => {
  const mineiro = { ...obras, id: 'mg:rui', regiao: 'mg' };
  const cordMg = { ...coord, regiao: 'mg' };
  const caso = ok(abrir());
  for (const g of [mineiro, cordMg]) {
    for (const canal of ['geral:df', 'area:obras:df', 'caso:1']) {
      assert.equal(G.podeLer(canal, g, [caso]), false, canal);
      assert.ok(escrever(canal, g).erro, canal);
    }
    recusa(G.combinarPlano(caso, g, PLANO, HOJE), /outra região/);
    recusa(G.chamarArea(caso, g, 'agua'), /outra região/);
    recusa(G.marcarRisco(caso, g, true), /outra região/);
    recusa(G.concluir(caso, g, cidadao([]), T0), /outra região/);
    assert.equal(G.tarefa(caso, g, HOJE), null);
    recusa(abrir(g), /outra região/);
  }
  assert.equal(escrever('geral:mg', mineiro).erro, null);
  const pedido = ok(abrir(saude));
  recusa(G.responderPedido(pedido, mineiro, true), /outra região/);
  const longe = relato(30, 'lixo', { lat: -19.9, lng: -43.9 });
  recusa(G.juntarRelato(caso, obras, longe, []), /outra região/);
  recusa(abrir(obras, [relato(10, 'alagamento'), longe]), /outra região/);
});

test('migração: conversas e casos sem região vão para a certa, sem perder nada', () => {
  const { regiao, ...antigo } = ok(abrir());
  const velho = {
    casos: [antigo],
    mensagens: [
      { id: 1, canal: 'geral', idGestor: 'g1', texto: 'oi', citaCaso: 1 },
      { id: 2, canal: 'area:obras', idGestor: 'g5', texto: 'a', citaCaso: null },
      { id: 3, canal: 'caso:1', idGestor: null, texto: 'aviso', citaCaso: null }
    ],
    leituras: { 'g1|geral': 1, 'g5|caso:1': 3 }
  };
  const novo = G.migrarRegioes(velho, 'mg');
  assert.equal(novo.casos[0].regiao, 'df');
  assert.deepEqual(novo.mensagens.map(m => m.canal), ['geral:mg', 'area:obras:mg', 'caso:1']);
  assert.deepEqual(novo.mensagens.map(m => m.idGestor), ['mg:g1', 'mg:g5', null]);
  assert.equal(novo.mensagens[0].texto, 'oi (#1)');
  assert.deepEqual(novo.leituras, { 'mg:g1|geral:mg': 1, 'df:g5|caso:1': 3 });
  assert.deepEqual(G.migrarRegioes(novo, 'sp'), novo, 'migrar de novo não muda nada');
});

const PLANO = { prioridade: 'alta', texto: 'limpar', area: 'limpeza', ate: '2027-01-02' };

test('o plano define tudo de uma vez e tira o caso de "A debater"', () => {
  const caso = ok(abrir());
  recusa(G.combinarPlano(caso, limpeza, PLANO, HOJE), /responsável/);
  recusa(G.combinarPlano(caso, obras, { ...PLANO, texto: ' ' }, HOJE), /será feito/);
  recusa(G.combinarPlano(caso, obras, { ...PLANO, prioridade: '' }, HOJE), /prioridade/);
  const pronto = ok(G.combinarPlano(caso, obras, PLANO, HOJE));
  assert.equal(pronto.situacao, 'combinado');
  assert.equal(pronto.prioridade, 'alta');
  const emExecucao = ok(G.mover(pronto, obras, 'execucao'));
  const mudado = G.combinarPlano(emExecucao, obras, { ...PLANO, ate: '2027-01-05' }, HOJE);
  assert.equal(ok(mudado).situacao, 'execucao', 'mudar o plano não volta a etapa');
  assert.equal(mudado.avisos.length, 1, 'não repete a prioridade igual');
});

test('tarefa: cada gestor vê só o próximo passo que depende dele', () => {
  const acao = (caso, g, hoje = HOJE) => G.tarefa(caso, g, hoje)?.acao;
  const pedido = ok(abrir(saude));
  assert.equal(acao(pedido, obras), 'aceitar');
  assert.equal(acao(pedido, saude), undefined);
  const impasse = ok(G.responderPedido(pedido, obras, false, 'não'));
  assert.equal(acao(impasse, coord), 'passar');
  assert.equal(acao(impasse, defesa), 'oferecer');
  assert.equal(acao(impasse, { ...saude, area: 'agua' }), undefined);

  const meu = ok(abrir());
  assert.equal(acao(meu, obras), 'plano');
  assert.equal(acao(meu, coord), undefined, 'a Coordenação só é chamada em impasses');
  const combinado = ok(G.combinarPlano(meu, obras, PLANO, HOJE));
  assert.equal(acao(combinado, obras), 'iniciar');
  assert.equal(G.tarefa(combinado, obras, HOJE).pendente, false);
  assert.equal(G.tarefa(combinado, obras, '2027-01-03').pendente, true, 'atrasado vira pendência');
  assert.equal(G.tarefa(combinado, limpeza, '2027-01-03').pendente, true, 'e avisa quem tem o passo');
  assert.equal(acao(ok(G.mover(combinado, obras, 'execucao')), obras), 'concluir');
  const feito = { ...meu, situacao: 'concluido' };
  assert.equal(G.tarefa(feito, obras, HOJE), null);
  assert.equal(acao({ ...feito, sugerirReabrir: true }, obras), 'reabrir');
});

/* ---------- Mudanças nos relatos ---------- */

test('relato que some: o caso continua, com a cópia e um aviso só', () => {
  const caso = ok(abrir());
  const res = G.sincronizar(caso, []);
  assert.equal(res.caso.relatos[0].ultimoStatus, 'excluido');
  assert.equal(res.caso.relatos[0].copia.categoria, 'alagamento');
  assert.match(res.avisos[0].texto, /saiu do app/);
  assert.equal(G.sincronizar(res.caso, []).mudou, false);
  // Duas abas avisando a mesma coisa não duplicam a mensagem
  let msgs = G.comAvisos([], 'caso:1', res.avisos, null, T0);
  msgs = G.comAvisos(msgs, 'caso:1', res.avisos, null, T0);
  assert.equal(msgs.length, 1);
});

test('expirar e resolver geram avisos diferentes', () => {
  const texto = status => G.sincronizar(ok(abrir()), [relato(10, 'alagamento', { status })]).avisos[0].texto;
  assert.match(texto('expirado'), /não quer dizer que foi resolvido/);
  assert.match(texto('resolvido'), /indicam que acabou/);
});

test('caso concluído só avisa se um relato virar ativo, e sugere reabrir', () => {
  const caso = { ...ok(abrir(obras, [relato(10, 'alagamento', { status: 'em_avaliacao' })])), situacao: 'concluido' };
  assert.deepEqual(G.sincronizar(caso, []).avisos, []);
  const res = G.sincronizar(caso, [relato(10, 'alagamento')]);
  assert.equal(res.caso.sugerirReabrir, true);
  assert.equal(ok(G.reabrir(res.caso, obras, [])).sugerirReabrir, false);
});

/* ---------- Conclusão ---------- */

function cidadao(checkins) {
  return {
    checkins,
    autorais: checkins.filter(c => c.idUsuario === 1),
    pessoas: { 2: V.prepararPessoa({ id: 2 }), 3: V.prepararPessoa({ id: 3 }) },
    usuario: V.prepararPessoa({ id: 1, pontos: 50, foto: 'minha' })
  };
}

test('concluir resolve os ativos, paga quem avisou e deixa o resto como está', () => {
  let ativo = relato(10, 'alagamento');
  ativo = V.votar(ativo, { idPessoa: 2, tipo: 'nao', reputacao: 1, distancia: 0 }, T0).relato;
  const emAvaliacao = relato(11, 'bueiro', { status: 'em_avaliacao', idUsuario: 5 });
  const outro = relato(12, 'lixo');
  const antes = cidadao([ativo, emAvaliacao, outro]);
  const copia = structuredClone(antes);
  const res = G.concluir(ok(abrir(obras, [ativo, emAvaliacao])), obras, antes, T0 + HORA);

  assert.equal(ok(res).situacao, 'concluido');
  const { checkins, autorais, pessoas, usuario } = res.cidadao;
  assert.deepEqual(checkins.map(c => c.status), ['resolvido', 'em_avaliacao', 'ativo']);
  assert.equal(checkins[0].foto, 'data:foto', 'a foto continua no relato');
  assert.equal(autorais.find(c => c.id === 10).status, 'resolvido');
  assert.equal(pessoas[2].pontos, 2);
  assert.equal(pessoas[3].pontos, 0);
  assert.equal(usuario.pontos, 50);
  assert.equal(usuario.foto, 'minha');
  assert.deepEqual(antes, copia, 'não altera os dados recebidos');
  // Sem avisos repetidos depois de concluir
  assert.equal(G.sincronizar(res.caso, checkins).mudou, false);
});

test('concluir fecha prazos vencidos antes: relato expirado não é "resolvido"', () => {
  const r = relato(10, 'alagamento');
  const res = G.concluir(ok(abrir(obras, [r])), obras, cidadao([r]), T0 + 2 * DIA);
  assert.equal(res.cidadao.checkins[0].status, 'expirado');
});

test('concluir exclui relato em avaliação com prazo vencido, também dos autorais', () => {
  const r = relato(10, 'alagamento', { status: 'em_avaliacao' });
  const res = G.concluir(ok(abrir(obras, [r])), obras, cidadao([r]), T0 + 5 * HORA);
  assert.deepEqual(res.cidadao.checkins, []);
  assert.deepEqual(res.cidadao.autorais, []);
  assert.equal(res.caso.relatos[0].ultimoStatus, 'excluido');
});

test('concluir um relato: quem cuida dele conclui direto, sem abrir caso', () => {
  const direto = (gestor, r = relato(10, 'alagamento'), casos = []) =>
    G.concluirRelato({ idRelato: r.id, gestor, casos, cidadao: cidadao([r]), agora: T0 });
  for (const g of [obras, coord]) {
    const res = direto(g);
    assert.equal(ok(res), null);
    assert.deepEqual(res.baixas, [10]);
    const [r] = res.cidadao.checkins;
    assert.equal(r.status, 'resolvido');
    assert.equal(r.foto, 'data:foto');
    assert.deepEqual(r.concluidoPor, { nome: g.nome, area: g.area });
  }
  recusa(direto(limpeza), /Só a área/);
  recusa(direto({ ...obras, regiao: 'sp' }), /Só a área/);
  recusa(direto(obras, relato(10, 'alagamento', { status: 'em_avaliacao' })), /não confirmaram/);
  recusa(direto(obras, relato(10, 'alagamento', { status: 'resolvido', encerradoEm: T0 })), /já foi encerrado/);
  const vazio = { ...cidadao([]), checkins: [] };
  recusa(G.concluirRelato({ idRelato: 10, gestor: obras, casos: [], cidadao: vazio, agora: T0 }), /saiu do app/);
});

test('relato falso: o caso é avisado uma vez, mesmo depois que ele some do app', () => {
  const r = relato(10, 'alagamento');
  const a = G.sincronizar(ok(abrir(obras, [r])), [{ ...r, status: 'falso' }]);
  assert.match(a.avisos[0].texto, /falso/);
  const b = G.sincronizar(a.caso, []);
  assert.equal(b.mudou, false);
  assert.equal(b.caso.relatos[0].ultimoStatus, 'falso');
});

test('concluir relatos de um caso: o caso só termina com o último em aberto', () => {
  const rs = [relato(10, 'alagamento'), relato(11, 'lixo')];
  const caso = ok(abrir(obras, rs));
  const um = G.concluirRelato({ idRelato: 10, gestor: obras, casos: [caso], cidadao: cidadao(rs), agora: T0 });
  assert.equal(ok(um).situacao, 'debater');
  assert.equal(um.caso.relatos[0].ultimoStatus, 'resolvido');
  const dois = G.concluirRelato({ idRelato: 11, gestor: limpeza, casos: [um.caso], cidadao: um.cidadao, agora: T0 });
  assert.equal(ok(dois).situacao, 'concluido');
  assert.match(dois.avisos[0], /caso concluído/);
  // A responsável pelo caso cuida de todos os relatos dele
  assert.ok(G.cuidaDoRelato(rs[1], obras, [caso]));
  assert.ok(!G.cuidaDoRelato(rs[1], obras, []));
});

test('só a responsável ou a Coordenação conclui, e caso concluído não muda', () => {
  const caso = ok(abrir());
  recusa(G.concluir(caso, limpeza, cidadao([]), T0), /responsável/);
  const feito = ok(G.concluir(caso, coord, cidadao([]), T0));
  recusa(G.marcarRisco(feito, obras, true), /concluído/);
  recusa(G.juntarRelato(feito, obras, relato(12, 'lixo'), []), /concluído/);
});

/* ---------- Conversas ---------- */

const escrever = (canal, gestor, extra = {}) =>
  G.escrever({ canal, gestor, texto: 'oi', mensagens: [], casos: [ok(abrir())], agora: T0, ...extra });

test('canal interno só para a área; geral para todos', () => {
  assert.equal(escrever('geral:df', saude).erro, null);
  assert.equal(escrever('area:obras:df', obras).erro, null);
  assert.ok(escrever('area:obras:df', saude).erro);
  assert.equal(G.podeLer('area:obras:df', coord, []), false);
  assert.equal(G.podeLer('caso:1', saude, [ok(abrir())]), true);
});

test('no caso, escreve quem participa; entrar como apoio libera', () => {
  recusa(escrever('caso:1', saude), /Participe/);
  assert.equal(escrever('caso:1', coord).erro, null);
  const casos = [ok(G.chamarArea(ok(abrir()), saude, 'saude'))];
  assert.equal(escrever('caso:1', saude, { casos }).erro, null);
  recusa(G.chamarArea(ok(abrir()), saude, 'agua'), /envolvidas/);
});

test('decisão: só da responsável, a última vale e apagar volta à anterior', () => {
  recusa(escrever('caso:1', limpeza, { tipo: 'decisao' }), /responsável/);
  recusa(escrever('geral:df', obras, { tipo: 'decisao' }), /dentro de um caso/);
  let msgs = [];
  for (const texto of ['primeira', 'segunda']) {
    msgs = [...msgs, escrever('caso:1', obras, { tipo: 'decisao', texto, mensagens: msgs }).mensagem];
  }
  assert.equal(G.ultimaDecisao(msgs, 1).texto, 'segunda');
  assert.equal(G.apagarMensagem(msgs, 2, limpeza)[1].apagada, false, 'só quem escreveu apaga');
  msgs = G.apagarMensagem(msgs, 2, obras);
  assert.equal(msgs[1].texto, '');
  assert.equal(G.ultimaDecisao(msgs, 1).texto, 'primeira');
});

test('não lidas ignoram as próprias mensagens e as já lidas', () => {
  let msgs = [];
  for (const g of [obras, limpeza, limpeza]) msgs = [...msgs, escrever('geral:df', g, { mensagens: msgs }).mensagem];
  assert.equal(G.naoLidas(msgs, {}, obras, 'geral:df'), 2);
  assert.equal(G.naoLidas(msgs, { [G.chaveLeitura(obras, 'geral:df')]: 2 }, obras, 'geral:df'), 1);
});
