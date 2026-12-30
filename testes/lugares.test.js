/* Testes das regras de bairro e cidade. Rode com:
     node testes/lugares.test.js
   Só usa módulos que já vêm com o node (18 ou mais novo). */

const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/lugares.js');

const lugar = (bairro, cidade = 'Belo Horizonte', uf = 'MG') => ({ bairro, cidade, uf });

test('a resposta do serviço vira bairro, cidade e estado', () => {
  assert.deepEqual(L.lerResposta({ address: {
    neighbourhood: 'Regional Eldorado', suburb: 'Morada Nova', city: 'Contagem', 'ISO3166-2-lvl4': 'BR-MG'
  } }), lugar('Morada Nova', 'Contagem'));
});

test('sem "suburb" ou "city", usa os outros nomes do mapa', () => {
  assert.deepEqual(L.lerResposta({ address: { neighbourhood: 'Setor Bancário Sul', city: 'Brasília', 'ISO3166-2-lvl4': 'BR-DF' } }),
    lugar('Setor Bancário Sul', 'Brasília', 'DF'));
  assert.equal(L.lerResposta({ address: { municipality: 'Rio de Janeiro' } }).cidade, 'Rio de Janeiro');
  assert.equal(L.lerResposta({ address: { town: 'Tiradentes' } }).cidade, 'Tiradentes');
});

test('local desconhecido fica vazio, sem erro', () => {
  assert.deepEqual(L.lerResposta({ error: 'Unable to geocode' }), lugar('', '', ''));
  assert.deepEqual(L.lerResposta(null), lugar('', '', ''));
  assert.equal(L.idBairro(lugar('')), null);
  assert.equal(L.idCidade(undefined), null);
});

test('a posição da pessoa é enviada com menos precisão que a do relato', () => {
  const p = { lat: -19.912345, lng: -43.956789 };
  assert.equal(L.chaveRelato(p), '-19.9123,-43.9568');
  assert.equal(L.chavePessoa(p), '-19.912,-43.957');
  assert.match(L.endereco(L.chavePessoa(p)), /lat=-19\.912&lon=-43\.957$/);
});

test('bairros iguais em cidades diferentes não se misturam', () => {
  const lista = L.bairros([lugar('Centro'), lugar('Centro', 'Contagem'), lugar('Centro')]);
  assert.deepEqual(lista.map(b => [b.cidade, b.total]), [['Belo Horizonte', 2], ['Contagem', 1]]);
});

test('o mesmo bairro com ou sem acento é um só', () => {
  assert.equal(L.idBairro(lugar('São Geraldo')), L.idBairro(lugar('sao geraldo')));
});

test('o bairro da pessoa aparece primeiro, mesmo sem relatos', () => {
  const lista = L.bairros([lugar('Lourdes'), undefined, lugar('')], [lugar('Savassi'), lugar('Savassi'), undefined]);
  assert.deepEqual(lista.map(b => [b.bairro, b.total]), [['Savassi', 0], ['Lourdes', 1]]);
});

test('a busca ignora acento e maiúscula e põe na frente quem começa com o texto', () => {
  const lista = L.bairros([lugar('Alto São João'), lugar('São Geraldo'), lugar('Lourdes')]);
  assert.deepEqual(L.buscar(lista, ' SAO ').map(b => b.bairro), ['São Geraldo', 'Alto São João']);
  assert.equal(L.buscar(lista, '').length, 3);
  assert.equal(L.buscar(lista, 'xyz').length, 0);
});
