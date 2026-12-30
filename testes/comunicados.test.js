/* Testes das regras dos comunicados. Rode com:
     node testes/comunicados.test.js
   Só usa módulos que já vêm com o node (18 ou mais novo). */

const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/comunicados.js');

const T0 = 1_800_000_000_000;
const MIN = 60_000;
const EU = 1;
const RELATO = { id: 10, idUsuario: EU, votos: [] };
const GESTOR = { id: 'mg:g5', nome: 'Rosa', area: 'limpeza', regiao: 'mg' };
const COLEGA = { ...GESTOR, id: 'mg:g6', nome: 'Beto' };

const criar = (extra = {}) =>
  C.criar({ lista: [], relato: RELATO, gestor: GESTOR, texto: 'Equipe a caminho', agora: T0, ...extra });

// Envia vários comunicados: [[texto, em, relato], ...]
const enviar = envios => envios.reduce((lista, [texto, agora, relato = RELATO]) => {
  const { comunicado, erro } = criar({ lista, texto, agora, relato });
  assert.ok(comunicado, erro);
  return [...lista, comunicado];
}, []);

const textos = lista => lista.map(c => c.texto);

/* ---------- Criar ---------- */

test('cria no formato combinado e apara o texto', () => {
  assert.deepEqual(criar({ texto: '  Equipe a caminho \n' }), {
    comunicado: {
      id: T0, idRelato: 10, area: 'limpeza', idGestor: 'mg:g5', nomeGestor: 'Rosa',
      texto: 'Equipe a caminho', em: T0, apagado: false
    }
  });
});

test('recusa texto vazio, longo demais ou sem relato', () => {
  for (const texto of ['', '  \n ', null, undefined]) assert.ok(criar({ texto }).erro);
  assert.ok(criar({ texto: 'a'.repeat(C.LIMITE) }).comunicado);
  assert.ok(criar({ texto: ` ${'a'.repeat(C.LIMITE)} ` }).comunicado, 'o limite vale depois de aparar');
  assert.ok(criar({ texto: 'a'.repeat(C.LIMITE + 1) }).erro);
  assert.ok(criar({ relato: undefined }).erro);
});

test('recusa repetir o último do mesmo relato', () => {
  const lista = enviar([['Oi', T0]]);
  assert.ok(criar({ lista, texto: ' Oi ', agora: T0 + 5 }).erro);
  assert.ok(criar({ lista, texto: 'Oi', relato: { id: 11 } }).comunicado, 'outro relato pode');
  const maior = enviar([['Oi', T0], ['Tchau', T0 + 1]]);
  assert.ok(criar({ lista: maior, texto: 'Oi', agora: T0 + 2 }).comunicado, 'não é o último');
  const { lista: apagada } = C.apagar(lista, lista[0].id, GESTOR);
  assert.ok(criar({ lista: apagada, texto: 'Oi', agora: T0 + 2 }).comunicado, 'o apagado não conta');
});

test('ids são únicos no mesmo milissegundo e a lista não muda', () => {
  const lista = Object.freeze(enviar([['a', T0], ['b', T0], ['c', T0, { id: 11 }]]).map(Object.freeze));
  assert.equal(new Set(lista.map(c => c.id)).size, 3);
  const { comunicado } = criar({ lista, texto: 'd' });
  assert.ok(!lista.some(c => c.id === comunicado.id));
  assert.equal(lista.length, 3);
});

/* ---------- Ler e apagar ---------- */

test('doRelato: do mais novo para o mais antigo, mesmo empatado ou com o relógio voltando', () => {
  assert.deepEqual(textos(C.doRelato(enviar([['a', T0], ['b', T0], ['c', T0 + MIN]]), 10)), ['c', 'b', 'a']);
  assert.deepEqual(textos(C.doRelato(enviar([['a', T0], ['b', T0 - MIN]]), 10)), ['b', 'a']);
  assert.deepEqual(C.doRelato(enviar([['a', T0]]), 99), []);
});

test('só quem escreveu apaga, e o texto some', () => {
  const lista = Object.freeze(enviar([['a', T0], ['b', T0 + 1]]).map(Object.freeze));
  assert.ok(C.apagar(lista, lista[0].id, COLEGA).erro);
  assert.ok(C.apagar(lista, 999, GESTOR).erro);
  const res = C.apagar(lista, lista[0].id, GESTOR);
  assert.deepEqual(res.lista[0], { ...lista[0], apagado: true, texto: '' });
  assert.deepEqual(textos(C.doRelato(res.lista, 10)), ['b']);
  assert.ok(C.apagar(res.lista, lista[0].id, GESTOR).erro, 'não apaga duas vezes');
});

test('dado salvo ausente ou estragado vira lista vazia', () => {
  for (const json of [null, undefined, '', '{', 'null', '{}', '3']) assert.deepEqual(C.ler(json), []);
  const lista = enviar([['a', T0]]);
  assert.deepEqual(C.ler(JSON.stringify([null, 3, {}, ...lista])), lista);
});

/* ---------- Quem é avisado ---------- */

test('avisa o autor e quem votou antes do comunicado, e mais ninguém', () => {
  const lista = enviar([['antes', T0], ['depois', T0 + 2 * MIN]]);
  const relato = { ...RELATO, votos: [{ idPessoa: 2, em: T0 + MIN }, { idPessoa: 2, em: T0 + 9 * MIN }] };
  const para = id => C.paraPessoa(lista, [relato], id).map(x => x.comunicado.texto);
  assert.deepEqual(para(EU), ['depois', 'antes']);
  assert.deepEqual(para(2), ['depois']);
  assert.deepEqual(para(3), []);
});

test('ignora comunicado de relato apagado e aceita relato sem votos', () => {
  const lista = enviar([['a', T0], ['b', T0 + 1, { id: 11 }]]);
  assert.deepEqual(C.paraPessoa(lista, [], EU), []);
  const res = C.paraPessoa(lista, [{ id: 11, idUsuario: EU }], EU);
  assert.deepEqual(res.map(x => [x.comunicado.texto, x.relato.id]), [['b', 11]]);
});

test('tempo relativo', () => {
  const ha = ms => C.haQuantoTempo(T0 - ms, T0);
  assert.equal(ha(-MIN), 'agora mesmo');
  assert.equal(ha(59_999), 'agora mesmo');
  assert.equal(ha(5 * MIN), 'há 5 min');
  assert.equal(ha(2 * 60 * MIN), 'há 2 h');
  assert.equal(ha(24 * 60 * MIN), 'há 1 dia');
  assert.equal(ha(3 * 24 * 60 * MIN), 'há 3 dias');
  assert.match(ha(60 * 24 * 60 * MIN), /^em \d\d\/\d\d\/\d{4}$/);
});
