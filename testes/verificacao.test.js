/* Testes das regras de verificação. Rode com:
     node testes/verificacao.test.js
   Só usa módulos que já vêm com o node (18 ou mais novo). */

const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../js/verificacao.js');
const D = require('../js/dados.js');

const { HORA, DIA } = V;
const T0 = 1_800_000_000_000;
const AUTOR = 1;
const LOCAL = { lat: -15.7939, lng: -47.8828 };

const relato = (extra = {}, duracao = 'media') =>
  ({ ...V.novoRelato({ id: 10, idUsuario: AUTOR, categoria: 'lixo', ...LOCAL }, duracao, T0), ...extra });

const votar = (r, idPessoa, tipo, { reputacao = 1, distancia = 10, em = T0 } = {}) =>
  V.votar(r, { idPessoa, tipo, reputacao, distancia }, em);

// Aplica vários votos seguidos: [[pessoa, tipo], ...]
function votarTodos(r, votos, opcoes) {
  let res;
  for (const [id, tipo] of votos) {
    res = votar(r, id, tipo, opcoes);
    assert.ok(res.evento, `voto de ${id} recusado: ${res.motivo}`);
    r = res.relato;
  }
  return res;
}

const ativo = duracao => relato({ status: 'ativo' }, duracao);
const pessoa = (extra = {}) => V.prepararPessoa({ id: 2, ...extra });
const efeitoDe = (res, id) => res.efeitos.find(e => e.idPessoa === id);
const perto = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

/* ---------- Dados ---------- */

test('toda categoria votável tem duração válida e medições não têm', () => {
  D.CATEGORIAS.forEach(c => {
    if (c.medicao) assert.equal(c.duracao, undefined, c.id);
    else assert.ok(V.DURACOES[c.duracao], c.id);
  });
});

/* ---------- Notas ---------- */

test('notas usam 3 votos fictícios de cada lado e pesos por reputação', () => {
  assert.deepEqual(V.calcularNotas([]), { vi: 0.5, nao: 0.5 });
  const n = V.calcularNotas([{ tipo: 'vi', peso: 2 }, { tipo: 'nao', peso: 1 }]);
  perto(n.vi, 5 / 9);
  perto(n.nao, 4 / 9);
});

test('com reputação 1, dois votos não decidem e três decidem', () => {
  const v = n => Array.from({ length: n }, () => ({ tipo: 'vi', peso: 1 }));
  assert.equal(V.decidir(v(2)), null);
  assert.equal(V.decidir(v(3)), 'vi');
});

test('nota exatamente 0,65 já decide', () => {
  assert.equal(V.decidir([{ tipo: 'nao', peso: 10 }, { tipo: 'vi', peso: 4 }]), 'nao');
});

/* ---------- Quem pode votar ---------- */

test('recusa autor, distância acima de 50 m, sem GPS e voto repetido', () => {
  assert.equal(votar(relato(), AUTOR, 'vi').motivo, 'autor');
  assert.equal(votar(relato(), 2, 'vi', { distancia: 50.1 }).motivo, 'longe');
  assert.equal(votar(relato(), 2, 'vi', { distancia: null }).motivo, 'sem_gps');
  assert.equal(votar(relato(), 2, 'vi', { distancia: NaN }).motivo, 'longe');
  assert.equal(votar(relato(), 2, 'vi', { distancia: 50 }).evento, 'voto');
  assert.equal(votar(votar(relato(), 2, 'vi').relato, 2, 'nao').motivo, 'ja_votou');
});

test('medições e relatos encerrados não recebem votos', () => {
  assert.equal(votar(relato({}, null), 2, 'vi').motivo, 'medicao');
  assert.equal(votar(relato({ status: 'resolvido' }), 2, 'vi').motivo, 'encerrado');
});

test('"Não reparei" não conta e não gasta o voto', () => {
  const r = relato();
  const res = votar(r, 2, 'nao_reparei', { em: T0 + HORA });
  assert.equal(res.evento, null);
  assert.equal(res.relato, r);
  assert.equal(votar(res.relato, 2, 'vi').evento, 'voto');
});

test('votar não altera o relato recebido', () => {
  const r = relato();
  const copia = structuredClone(r);
  votar(r, 2, 'vi');
  assert.deepEqual(r, copia);
});

/* ---------- Voltar ao local ---------- */

const visitar = (visitas, metros, em = T0, relatos = [ativo()]) =>
  V.atualizarVisitas(visitas, relatos, metros === null ? null : V.pontoAPartirDe(LOCAL, metros, 1), em);

test('visita: continua enquanto a pessoa não se afasta, mesmo com o GPS oscilando', () => {
  assert.deepEqual(visitar({ 10: T0 }, 0, T0 + HORA), { 10: T0 + HORA });
  assert.deepEqual(visitar({ 10: T0 }, 60, T0 + HORA), { 10: T0 + HORA }, 'fora do raio de voto, mas ainda perto');
});

test('visita: termina quando a pessoa se afasta', () => {
  assert.deepEqual(visitar({ 10: T0 }, 101), {});
});

test('visita: muito tempo sem ver a pessoa no local também termina (app fechado)', () => {
  assert.deepEqual(visitar({ 10: T0 }, 0, T0 + 6 * HORA - 1), { 10: T0 + 6 * HORA - 1 });
  assert.deepEqual(visitar({ 10: T0 }, 0, T0 + 6 * HORA), {});
});

test('visita: sem GPS nada muda', () => {
  assert.deepEqual(visitar({ 10: T0 }, null, T0 + DIA), { 10: T0 });
});

test('visita: relato encerrado ou apagado sai da lista', () => {
  assert.deepEqual(visitar({ 10: T0 }, 0, T0, [relato({ status: 'resolvido' })]), {});
  assert.deepEqual(visitar({ 10: T0 }, 0, T0, []), {});
});

/* ---------- Relato em avaliação ---------- */

test('relato novo entra em avaliação; medição entra ativa', () => {
  assert.equal(relato().status, 'em_avaliacao');
  assert.equal(relato({}, null).status, 'ativo');
});

test('maioria "Vi aqui" ativa: autor +10, votantes +2, sem pagar antes', () => {
  assert.deepEqual(votarTodos(relato(), [[2, 'vi'], [3, 'vi']]).efeitos, []);
  const res = votarTodos(relato(), [[2, 'vi'], [3, 'vi'], [4, 'vi']]);
  assert.equal(res.evento, 'ativado');
  assert.equal(res.relato.status, 'ativo');
  assert.equal(efeitoDe(res, AUTOR).base, 10);
  assert.equal(efeitoDe(res, 2).base, 2);
  assert.equal(res.efeitos.length, 4);
});

test('maioria "Não está aqui" marca como falso e pune o autor e quem errou', () => {
  const res = votarTodos(relato(),
    [[2, 'vi'], [3, 'nao'], [4, 'nao'], [5, 'nao'], [6, 'nao'], [7, 'nao']]);
  assert.equal(res.evento, 'falso');
  assert.equal(res.relato.status, 'falso');
  assert.equal(res.relato.encerradoEm, T0);
  assert.equal(res.relato.votos.length, 6);
  assert.equal(res.efeitos.length, 7);
  assert.equal(efeitoDe(res, AUTOR).acertou, false);
  assert.equal(efeitoDe(res, 2).acertou, false);
  assert.equal(efeitoDe(res, 3).acertou, true);
});

test('falso fica no mapa menos tempo que o resolvido e depois é excluído, sem efeitos de novo', () => {
  for (const [duracao, { falsoNoMapa, resolvidoNoMapa }] of Object.entries(V.DURACOES)) {
    assert.ok(falsoNoMapa < resolvidoNoMapa, duracao);
    const r = votarTodos(relato({}, duracao), [[2, 'nao'], [3, 'nao'], [4, 'nao']]).relato;
    assert.equal(V.apareceNoMapa(r, T0 + falsoNoMapa - 1), true, duracao);
    assert.equal(V.processarTempo(r, T0 + falsoNoMapa - 1).evento, null, duracao);
    assert.equal(V.apareceNoMapa(r, T0 + falsoNoMapa), false, duracao);
    assert.deepEqual(V.processarTempo(r, T0 + falsoNoMapa),
      { relato: null, efeitos: [], evento: 'falso_excluido' }, duracao);
  }
});

test('falso está encerrado: sem votos, sem HP, sem moderação e não impede um relato novo', () => {
  const r = votarTodos(relato(), [[2, 'nao'], [3, 'nao'], [4, 'nao']]).relato;
  assert.equal(votar(r, 5, 'vi').motivo, 'encerrado');
  assert.deepEqual(V.opcoesDeVoto(r, 5), []);
  assert.equal(V.estaAberto(r), false);
  assert.equal(V.contaNoHP(r), false);
  assert.equal(V.podeEditarTudo(r), false);
  assert.equal(V.resolverPorModerador(r, T0).evento, null);
  assert.equal(V.encontrarDuplicado([r], { categoria: 'lixo', ...LOCAL }), null);
  assert.deepEqual(V.migrarRelato(r, 'media', T0 + HORA), r, 'recarregar não muda nada');
  assert.equal(V.deslocarTempo(r, -HORA).encerradoEm, T0 - HORA);
});

test('janela sem decisão exclui sem ganhos nem perdas', () => {
  for (const [duracao, { janela }] of Object.entries(V.DURACOES)) {
    const r = relato({}, duracao);
    assert.equal(V.processarTempo(r, T0 + janela - 1).evento, null);
    assert.deepEqual(V.processarTempo(r, T0 + janela), { relato: null, efeitos: [], evento: 'sem_decisao' });
  }
});

test('qualquer voto reinicia o prazo da avaliação', () => {
  for (const tipo of ['vi', 'nao']) {
    const r = votar(relato({}, 'curta'), 2, tipo, { em: T0 + 3 * HORA }).relato;
    assert.equal(V.processarTempo(r, T0 + 5 * HORA).evento, null);
    assert.equal(V.processarTempo(r, T0 + 7 * HORA).evento, 'sem_decisao');
  }
});

/* ---------- Reputação e XP ---------- */

test('acerto: XP usa a reputação antes do ×1,05', () => {
  const p = V.aplicarEfeito(pessoa({ reputacao: 1.5 }), { base: 2, reputacao: null, fator: 1.05, acertou: true });
  assert.equal(p.pontos, 3);
  perto(p.reputacao, 1.575);
  assert.equal(p.confirmacoes, 1);
});

test('erro: sem XP e reputação ×0,7', () => {
  const p = V.aplicarEfeito(pessoa(), { base: 0, reputacao: null, fator: 0.7, acertou: false });
  assert.equal(p.pontos, 0);
  perto(p.reputacao, 0.7);
});

test('reputação fica entre 0,1 e 2', () => {
  assert.equal(V.limitarReputacao(5), 2);
  assert.equal(V.limitarReputacao(0.01), 0.1);
});

/* ---------- Relato ativo ---------- */

test('reconfirmar paga 2 × reputação uma vez e adia a expiração', () => {
  const res = votar(ativo(), 2, 'vi', { reputacao: 1.5, em: T0 + 6 * DIA });
  const p = V.aplicarEfeito(pessoa({ reputacao: 1.5 }), res.efeitos[0]);
  assert.equal(p.pontos, 3);
  assert.equal(p.reputacao, 1.5);
  assert.equal(V.processarTempo(res.relato, T0 + 8 * DIA).evento, null);
  assert.equal(V.processarTempo(res.relato, T0 + 13 * DIA).evento, 'expirado');
  assert.equal(votar(res.relato, 2, 'vi').motivo, 'ja_votou');
});

test('quem votou na avaliação não reconfirma, mas pode avisar que sumiu', () => {
  const r = votarTodos(relato(), [[2, 'vi'], [3, 'vi'], [4, 'vi']]).relato;
  assert.deepEqual(V.opcoesDeVoto(r, 2), ['nao']);
  assert.equal(votar(r, 2, 'nao').evento, 'janela_aberta');
});

test('primeiro "Não está aqui" abre a janela sem efeitos', () => {
  const res = votar(ativo(), 2, 'nao');
  assert.equal(res.evento, 'janela_aberta');
  assert.deepEqual(res.efeitos, []);
  assert.equal(res.relato.status, 'ativo');
  assert.deepEqual(votar(res.relato, 3, 'vi').efeitos, [], '"vi" na janela só paga no fim');
});

test('janela com maioria "não" resolve e o autor não perde nada', () => {
  const r = votarTodos(ativo(), [[2, 'nao'], [3, 'nao'], [4, 'nao'], [5, 'vi'], [6, 'nao'], [7, 'nao']]).relato;
  assert.equal(V.processarTempo(r, T0 + DIA - 1).evento, null);
  const res = V.processarTempo(r, T0 + DIA);
  assert.equal(res.relato.status, 'resolvido');
  assert.equal(efeitoDe(res, AUTOR), undefined);
  assert.equal(efeitoDe(res, 2).acertou, true);
  assert.equal(efeitoDe(res, 5).acertou, false);
});

test('janela com maioria "vi" mantém ativo e pune o "não"', () => {
  const r = votarTodos(ativo(), [[2, 'nao'], [3, 'vi'], [4, 'vi'], [5, 'vi'], [6, 'vi'], [7, 'vi']]).relato;
  const res = V.processarTempo(r, T0 + DIA);
  assert.equal(res.evento, 'janela_mantido');
  assert.equal(res.relato.status, 'ativo');
  assert.equal(efeitoDe(res, 2).acertou, false);
  assert.equal(efeitoDe(res, 3).acertou, true);
});

test('janela empatada não muda nada e um novo "não" abre outra', () => {
  const r = votar(ativo(), 2, 'nao').relato;
  const res = V.processarTempo(r, T0 + DIA);
  assert.equal(res.evento, 'janela_empate');
  assert.deepEqual(res.efeitos, []);
  const outra = votar(res.relato, 2, 'nao', { em: T0 + DIA });
  assert.equal(outra.evento, 'janela_aberta');
  assert.equal(outra.relato.janela.numero, 2);
});

test('só contam os votos dentro da janela', () => {
  // Três "vi" antigos não salvam o relato na janela nova
  const antes = votarTodos(ativo(), [[2, 'vi'], [3, 'vi'], [4, 'vi']]).relato;
  const r = votarTodos(antes, [[5, 'nao'], [6, 'nao'], [7, 'nao']]).relato;
  const res = V.processarTempo(r, T0 + DIA);
  assert.equal(res.evento, 'resolvido');
  assert.equal(efeitoDe(res, 2), undefined);
});

test('não expira com janela aberta; expira depois que ela fecha', () => {
  const r = votar(ativo('curta'), 2, 'nao', { em: T0 + 23 * HORA }).relato;
  assert.equal(V.processarTempo(r, T0 + 25 * HORA).evento, null);
  const fechado = V.processarTempo(r, T0 + 27 * HORA);
  assert.equal(fechado.evento, 'janela_empate');
  assert.equal(V.processarTempo(fechado.relato, T0 + 27 * HORA).evento, 'expirado');
});

/* ---------- Moderação ---------- */

test('moderador resolve: "não" pendente acerta uma vez, ninguém é punido', () => {
  let r = votar(ativo(), 2, 'nao').relato;
  r = V.processarTempo(r, T0 + DIA).relato;                      // empate
  r = votar(r, 2, 'nao', { em: T0 + DIA }).relato;               // mesma pessoa, nova janela
  r = votar(r, 3, 'vi', { em: T0 + DIA }).relato;
  const res = V.resolverPorModerador(r, T0 + DIA);
  assert.equal(res.relato.status, 'resolvido');
  assert.equal(res.efeitos.length, 1);
  assert.equal(res.efeitos[0].idPessoa, 2);
  assert.equal(res.efeitos[0].acertou, true);
});

test('moderador só resolve relatos ativos que não são medições', () => {
  assert.equal(V.resolverPorModerador(relato(), T0).evento, null);
  assert.equal(V.resolverPorModerador(relato({}, null), T0).evento, null);
});

/* ---------- Duplicados, edição, HP e migração ---------- */

test('duplicado: mesma categoria a menos de 30 m, só relatos reais abertos', () => {
  const a = m => ({ categoria: 'lixo', ...V.pontoAPartirDe(LOCAL, m, 1) });
  assert.equal(V.encontrarDuplicado([relato()], a(29)).id, 10);
  assert.equal(V.encontrarDuplicado([relato()], a(31)), null);
  assert.equal(V.encontrarDuplicado([relato()], { ...a(5), categoria: 'agua' }), null);
  assert.equal(V.encontrarDuplicado([relato({ status: 'resolvido' })], a(5)), null);
  assert.equal(V.encontrarDuplicado([relato({}, null)], a(5)), null);
});

test('primeiro voto trava categoria/local e, na avaliação, a exclusão', () => {
  const r = relato();
  assert.ok(V.podeEditarTudo(r) && V.podeApagar(r));
  const votado = votar(r, 2, 'vi').relato;
  assert.ok(!V.podeEditarTudo(votado) && !V.podeApagar(votado));
  assert.ok(V.podeApagar({ ...votado, status: 'ativo' }));
});

test('HP conta só relatos ativos', () => {
  assert.equal(V.contaNoHP(ativo()), true);
  ['em_avaliacao', 'resolvido', 'expirado'].forEach(status =>
    assert.equal(V.contaNoHP(relato({ status })), false));
});

test('no mapa: abertos sempre, expirado nunca, resolvido por um tempo conforme o tipo', () => {
  ['em_avaliacao', 'ativo'].forEach(status =>
    assert.equal(V.apareceNoMapa(relato({ status }), T0 + 365 * DIA), true, status));
  assert.equal(V.apareceNoMapa(relato({ status: 'expirado', encerradoEm: T0 }), T0), false);
  for (const [duracao, { resolvidoNoMapa }] of Object.entries(V.DURACOES)) {
    const r = relato({ status: 'resolvido', encerradoEm: T0 }, duracao);
    assert.equal(V.apareceNoMapa(r, T0 + resolvidoNoMapa - 1), true, duracao);
    assert.equal(V.apareceNoMapa(r, T0 + resolvidoNoMapa), false, duracao);
  }
});

test('resolvido não reabre: não aceita votos e um relato novo no local é criado', () => {
  const r = relato({ status: 'resolvido', encerradoEm: T0 });
  assert.equal(votar(r, 2, 'vi').motivo, 'encerrado');
  assert.equal(V.encontrarDuplicado([r], { categoria: 'lixo', ...LOCAL }), null);
});

test('migração: vira ativo, mantém foto e dados, não cria votos nem expira na hora', () => {
  const antigo = { id: 5, idUsuario: 1, categoria: 'lixo', foto: 'data:x', descricao: 'oi',
    data: new Date(T0 - 90 * DIA).toISOString(), confirmacoes: 4, alertaFoiEmbora: 3 };
  const novo = V.migrarRelato(antigo, 'media', T0);
  assert.equal(novo.status, 'ativo');
  assert.equal(novo.foto, 'data:x');
  assert.equal(novo.descricao, 'oi');
  assert.deepEqual(novo.votos, []);
  assert.equal(V.processarTempo(novo, T0 + 1).evento, null);
  assert.deepEqual(V.migrarRelato(novo, 'media', T0 + DIA), novo, 'migrar de novo não muda nada');
});

test('migração do usuário mantém o XP e começa com reputação 1', () => {
  const u = V.prepararPessoa({ id: 1, pontos: 320, confirmacoes: 7, foto: 'x' });
  assert.equal(u.pontos, 320);
  assert.equal(u.foto, 'x');
  assert.equal(u.reputacao, 1);
});

test('limpeza: saem as pegadinhas antigas e os autores delas, o resto fica', () => {
  const real = relato({ id: 1, idUsuario: 5, foto: 'data:x' });
  const falsa = relato({ id: 2, idUsuario: 6, pegadinha: true });
  const pessoas = { 5: { id: 5 }, 6: { id: 6 }, 7: { id: 7 } };
  const res = V.limparPegadinhas([real, falsa], pessoas);
  assert.deepEqual(res.relatos, [real]);
  assert.deepEqual(Object.keys(res.pessoas), ['5', '7']);
  // Se o id também for de um relato real, a pessoa fica
  assert.ok(V.limparPegadinhas([real, { ...falsa, idUsuario: 5 }], pessoas).pessoas[5]);
});

test('limpeza: campos ocultos saem, XP e reputação já aplicados ficam', () => {
  const u = V.prepararPessoa({ id: 1, pontos: 12, confirmacoes: 1, reputacao: 0.7, reputacaoExibida: 1,
    ocultos: [{ idRelato: 2, xp: 2, fator: 1.05, acertou: true }], foto: 'x' });
  assert.deepEqual(u, { id: 1, pontos: 12, confirmacoes: 1, reputacao: 0.7, foto: 'x' });
});

/* ---------- Marcadores juntos no mapa ---------- */

const ponto = (id, x, y = 0) => ({ id, x, y });
const ids = grupos => grupos.map(g => g.map(p => p.id));
const agrupar = (pontos, limite = 10, mover = 0) =>
  V.agrupar(pontos, p => ({ x: p.x + mover, y: p.y + mover }), limite);

test('agrupar: junta quem está perto, mesmo dos dois lados de uma divisa, e separa quem está longe', () => {
  assert.deepEqual(agrupar([]), []);
  assert.deepEqual(ids(agrupar([ponto(1, 9.99), ponto(2, 10.01), ponto(3, 50)])), [[1, 2], [3]]);
  assert.deepEqual(ids(agrupar([ponto(1, 0), ponto(2, 10)])), [[1], [2]], 'no limite exato não se cobrem');
  assert.deepEqual(ids(agrupar([ponto(1, 5, 5), ponto(2, 5, 5), ponto(3, 5, 5)])), [[1, 2, 3]]);
});

test('agrupar: uma fila de pontos não vira um grupo só e os centros nunca se cobrem', () => {
  const fila = Array.from({ length: 30 }, (_, i) => ponto(i, i * 6, (i * 7) % 11));
  const grupos = agrupar(fila);
  assert.ok(grupos.length > 5, `${grupos.length} grupos`);
  assert.deepEqual(ids(grupos).flat().sort((a, b) => a - b), fila.map(p => p.id));
  const centros = grupos.map(g => ({
    x: g.reduce((s, p) => s + p.x, 0) / g.length,
    y: g.reduce((s, p) => s + p.y, 0) / g.length
  }));
  centros.forEach((a, i) => centros.slice(i + 1).forEach(b =>
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 10 - 1e-9)));
});

test('agrupar: o resultado não depende da ordem dos itens nem altera a lista', () => {
  // Números fixos, com vários empates de distância
  const pontos = Array.from({ length: 60 }, (_, i) => ponto(i, (i * 37) % 101, (i * 53) % 89));
  const quem = grupos => ids(grupos).map(g => g.sort((a, b) => a - b).join()).sort();
  const esperado = quem(agrupar(pontos));
  const embaralhar = passo => pontos.map((_, i) => pontos[(i * passo) % 60]);
  [7, 11, 13, 59].forEach(passo => assert.deepEqual(quem(agrupar(embaralhar(passo))), esperado, `passo ${passo}`));
  assert.deepEqual(quem(agrupar(pontos, 10, 4096)), esperado, 'mover todos junto não muda');
  assert.equal(pontos[1].id, 1);
});
