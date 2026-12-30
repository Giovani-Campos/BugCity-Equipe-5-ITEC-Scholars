/* =========================================================
   BugCity – SIMULAÇÃO (só para demonstração)
   ITEC Scholars · Desafio 3

   NADA AQUI É REAL. Sem servidor, um aparelho não enxerga os
   votos dos outros; este arquivo inventa pessoas, posição e
   passagem do tempo para dar para mostrar o sistema funcionando.

   Em PRODUÇÃO, apague este arquivo, a linha dele no index.html,
   o botão 🧪 e o modal "modalSimulacao": o app funciona sem eles.
   As regras de verdade ficam em js/verificacao.js.
   ========================================================= */

const Simulacao = (() => {
  const STORAGE_RELOGIO = 'bugcity_simulacao_relogio';

  // Moradores fictícios que "passam" pelo relato e votam
  const PASSANTES = [
    ['Paula', 1], ['Renato', 1.1], ['Iara', 0.9], ['Otávio', 1.2],
    ['Lívia', 1], ['Caio', 0.8], ['Tereza', 1.3], ['Davi', 1],
    ['Nina', 1.1], ['Hugo', 0.9], ['Aline', 1], ['Samuel', 1.2]
  ].map(([nome, reputacao], i) => ({ id: 9000000001 + i, nome, reputacao }));

  let adiantado = Number(localStorage.getItem(STORAGE_RELOGIO)) || 0;
  let posicaoFalsa = null;

  const el = id => document.getElementById(id);

  // Usadas pelo app.js no lugar do relógio e do GPS
  const deslocamento = () => adiantado;
  const posicao = () => posicaoFalsa;

  function relatosVotaveis() {
    return checkins.filter(c => c.duracao && Verificacao.estaAberto(c));
  }

  function relatoEscolhido() {
    return checkins.find(c => c.id === Number(el('simRelato').value));
  }

  function atualizarPainel() {
    const anterior = el('simRelato').value;
    const aqui = posicaoUsada();
    el('simRelato').innerHTML = relatosVotaveis()
      .map(c => ({ c, d: distanciaKm(aqui, c) }))
      .sort((a, b) => a.d - b.d)
      .map(({ c, d }) => `<option value="${c.id}">${esc(buscarCategoria(c.categoria).nome)} · ${esc(c.autor)} · ${d.toFixed(2)} km</option>`)
      .join('');
    if (relatosVotaveis().some(c => c.id === Number(anterior))) {
      el('simRelato').value = anterior;
    }
    el('simSituacao').textContent = [
      `Relógio: ${new Date(agora()).toLocaleString('pt-BR')}${adiantado ? ' (adiantado)' : ''}`,
      posicaoFalsa ? 'Posição: simulada' : 'Posição: GPS do aparelho'
    ].join(' · ');
  }

  // Até 3 pessoas que ainda podem votar passam pelo relato.
  // chanceVi: probabilidade de cada uma votar "Vi aqui"
  function passar(chanceVi) {
    const relato = relatoEscolhido();
    if (!relato) return mostrarToast('Escolha um relato aberto');
    verificarPrazos();

    let votos = 0;
    for (const passante of PASSANTES) {
      if (votos === 3) break;
      const atual = checkins.find(c => c.id === relato.id);
      if (!atual) break;
      const pessoa = garantirPessoa(passante.id, passante.nome, passante.reputacao);
      const tipo = Math.random() < chanceVi ? 'vi' : 'nao';
      const resultado = Verificacao.votar(atual,
        { idPessoa: pessoa.id, reputacao: pessoa.reputacao, tipo, distancia: 0 }, agora());
      if (!resultado.evento) continue; // já votou
      aplicarResultado(atual, resultado);
      votos++;
      if (['ativado', 'falso'].includes(resultado.evento)) break; // decidiu
    }
    mostrarToast(votos ? `${votos} pessoa(s) simulada(s) votaram` : 'Ninguém mais pode votar neste relato agora');
    atualizarTela();
    atualizarPainel();
  }

  function avancar(horas) {
    adiantado += horas * Verificacao.HORA;
    localStorage.setItem(STORAGE_RELOGIO, adiantado);
    verificarPrazos();
    atualizarTela();
    atualizarPainel();
  }

  // Volta ao relógio real sem mudar há quanto tempo cada coisa aconteceu
  function zerarRelogio() {
    checkins.forEach(c => Object.assign(c, Verificacao.deslocarTempo(c, -adiantado)));
    adiantado = 0;
    localStorage.removeItem(STORAGE_RELOGIO);
    atualizarTela();
    atualizarPainel();
  }

  function irAte() {
    const relato = relatoEscolhido();
    if (!relato) return;
    posicaoFalsa = { lat: relato.lat, lng: relato.lng };
    definirPosicao(posicaoFalsa);
    mapa.setView([relato.lat, relato.lng], 18);
    fechar();
    trocarTela('tela-mapa');
  }

  async function voltarAoGps() {
    posicaoFalsa = null;
    salvarVisitas({}); // saiu do lugar simulado, mesmo que o aparelho não tenha GPS
    definirPosicao(await obterPosicao());
    const p = posicaoUsada();
    mapa.setView([p.lat, p.lng], 15);
    atualizarPainel();
  }

  // Relato REAL (para o app), feito por um vizinho fictício a uns 60 m
  function relatoDeVizinho() {
    const modelos = EXEMPLOS.filter(e => buscarCategoria(e.categoria).duracao);
    const { categoria, gravidade, descricao, autor } = modelos[Math.floor(Math.random() * modelos.length)];
    const ponto = Verificacao.pontoAPartirDe(posicaoUsada(), 60, Math.random() * 2 * Math.PI);
    if (Verificacao.encontrarDuplicado(checkins, { categoria, ...ponto })) {
      return mostrarToast('Já existe um relato igual por perto. Tente de novo.');
    }
    const idAutor = idFicticio();
    garantirPessoa(idAutor, autor);
    const novo = Verificacao.novoRelato({
      id: novoId(), idUsuario: idAutor, categoria, gravidade, descricao, autor,
      valor: null, foto: null, ...ponto, data: new Date(agora()).toISOString()
    }, buscarCategoria(categoria).duracao, agora());
    checkins.push(novo);
    atualizarTela();
    atualizarPainel();
    el('simRelato').value = novo.id;
    mostrarToast('Um vizinho simulado fez um relato');
  }

  function abrir() {
    atualizarPainel();
    el('modalSimulacao').classList.add('aberto');
  }

  function fechar() {
    el('modalSimulacao').classList.remove('aberto');
  }

  function iniciar() {
    el('btnSimulacao').addEventListener('click', abrir);
    el('btnFecharSimulacao').addEventListener('click', fechar);
    el('simPassar').addEventListener('click', () => passar(0.85));
    el('simTodosVeem').addEventListener('click', () => passar(1));
    el('simNinguemVe').addEventListener('click', () => passar(0));
    document.querySelectorAll('[data-avancar]').forEach(b =>
      b.addEventListener('click', () => avancar(Number(b.dataset.avancar))));
    el('simZerarRelogio').addEventListener('click', zerarRelogio);
    el('simIrAte').addEventListener('click', irAte);
    el('simGpsReal').addEventListener('click', voltarAoGps);
    el('simVizinho').addEventListener('click', relatoDeVizinho);
  }

  return { deslocamento, posicao, iniciar };
})();
