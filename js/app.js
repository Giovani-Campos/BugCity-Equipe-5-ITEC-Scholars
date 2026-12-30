/* =========================================================
   BugCity – lógica do aplicativo
   ITEC Scholars · Desafio 3

   Os dados ficam salvos no localStorage do navegador.
   Não existe servidor (ainda!): cada aparelho vê apenas
   os próprios check-ins e os exemplos gerados.

   As regras de votação e reputação ficam em js/verificacao.js.
   As dos comunicados dos gestores, em js/comunicados.js.
   O que é simulado para a demonstração, em js/simulacao.js.
   ========================================================= */

const STORAGE_CHECKINS = 'bugcity_checkins';
const STORAGE_USUARIO = 'bugcity_usuario';
const STORAGE_CHECKINS_AUTORAIS = 'bugcity_checkins_autorais';
const STORAGE_PESSOAS = 'bugcity_pessoas';
const STORAGE_CONTA = 'bugcity_conta';
const STORAGE_LEITURAS = 'bugcity_comunicados_lidos';
const STORAGE_VISITAS = 'bugcity_visitas';
const RAIO_KM = 5;
const POSICAO_PADRAO = { lat: -15.7939, lng: -47.8828 }; // Brasília

let mapa;
let camadaMarcadores;
let marcadorUsuario;
let posicaoAtual = null;
let checkins = [];
let checkinsAutorais = [];
let usuario = null;
let fotoBase64 = null;

// XP e reputação das outras pessoas (autores e votantes), por id.
// Com servidor, isto viria dele.
let pessoas = {};
let primeiraVez = false;

// Comunicados dos gestores: este app só lê, nunca grava em Comunicados.CHAVE
let comunicados = [];
// O que cada pessoa já viu: { idUsuario: { idComunicado: 'avisado' | 'lido' } }
let leituras = {};
let relatoAberto = null; // id do relato em modalRelato

// Lista: 'perto' (até RAIO_KM), 'bairro' ou 'cidade'
let visaoLista = 'perto';
let bairroEscolhido = null; // null = o bairro onde a pessoa está
let lugares = {};           // local -> { bairro, cidade, uf } (js/lugares.js)
let descobrindoLugares = false;
let semServicoDeLugares = false; // falhou: espera a pessoa tentar de novo

// Relatos que a pessoa já respondeu (até com "Não reparei") e de onde ainda não
// saiu: o cartão só volta na próxima visita (ver Verificacao.atualizarVisitas)
let visitas = {};

// Conta de moderador de DEMONSTRAÇÃO.
// ATENÇÃO: aqui é só um botão, qualquer pessoa pode entrar. Em PRODUÇÃO
// isto precisa de login, e o SERVIDOR precisa conferir se a conta é de
// moderador antes de aceitar "marcar como resolvido". Esconder a tela no navegador não protege nada.
const CONTA_MODERADOR = { id: 8000000001, nome: 'Moderador(a) de demonstração' };
let contaModerador = false;

const STORAGE_TEMA = 'bugcity_tema';
const TEMA_PADRAO = { itec: '#FFFFFF', scholars: '#FFFFFF' };

/* ---------- Armazenamento ---------- */

function carregarDados() {
  const salvos = JSON.parse(localStorage.getItem(STORAGE_CHECKINS));
  primeiraVez = salvos === null;
  checkins = salvos || [];
  const autorais = JSON.parse(localStorage.getItem(STORAGE_CHECKINS_AUTORAIS)) || [];
  pessoas = JSON.parse(localStorage.getItem(STORAGE_PESSOAS)) || {};
  visitas = JSON.parse(localStorage.getItem(STORAGE_VISITAS)) || {};
  contaModerador = localStorage.getItem(STORAGE_CONTA) === 'moderador';
  carregarComunicados();
  carregarLugares();
  usuario = JSON.parse(localStorage.getItem(STORAGE_USUARIO)) || {
    id: 1234567890,
    nome: 'Sensor anônimo',
    pontos: 0,
    checkins: 0,
    fotos: 0,
    confirmacoes: 0,
    porCategoria: {},
    conquistas: []
  };
  migrarDados(autorais);
}

// Atualiza dados salvos por versões anteriores. Pode rodar sempre:
// o que já está no formato novo não muda.
function migrarDados(autorais) {
  usuario.id = usuario.id ?? 1234567890;
  usuario = Verificacao.prepararPessoa(usuario);

  // As pegadinhas foram removidas do app: apaga o que sobrou delas
  const limpos = Verificacao.limparPegadinhas(checkins, pessoas);
  checkins = limpos.relatos;
  pessoas = limpos.pessoas;
  Object.keys(pessoas).forEach(id => { pessoas[id] = Verificacao.prepararPessoa(pessoas[id]); });
  localStorage.removeItem('bugcity_ultima_pegadinha');

  const idsAutorais = new Set(autorais.map(c => c.id));
  checkins = checkins.map(c => {
    // Check-ins bem antigos não tinham idUsuario
    const meu = idsAutorais.has(c.id) || c.autor === usuario.nome;
    const idUsuario = c.idUsuario ?? (meu ? usuario.id : idFicticio());
    return Verificacao.migrarRelato({ ...c, idUsuario }, buscarCategoria(c.categoria).duracao, agora());
  });
  checkins.forEach(c => { if (c.idUsuario !== usuario.id) garantirPessoa(c.idUsuario, c.autor); });

  // Aponta para os MESMOS objetos de "checkins". Eram cópias depois de
  // recarregar, e por isso trocar o nome não atualizava os antigos.
  checkinsAutorais = checkins.filter(c => c.idUsuario === usuario.id);
}

function salvarDados() {
  try {
    localStorage.setItem(STORAGE_CHECKINS, JSON.stringify(checkins));
    localStorage.setItem(STORAGE_CHECKINS_AUTORAIS, JSON.stringify(checkinsAutorais));
    localStorage.setItem(STORAGE_PESSOAS, JSON.stringify(pessoas));
    localStorage.setItem(STORAGE_USUARIO, JSON.stringify(usuario));
  } catch (erro) {
    console.log('Erro ao salvar', erro);
    mostrarToast('Sem espaço para salvar neste aparelho');
  }
}

/* ---------- Utilidades ---------- */

// Relógio e posição passam pela simulação, se ela estiver carregada
const simulacao = () => (typeof Simulacao === 'undefined' ? null : Simulacao);
const agora = () => Date.now() + (simulacao()?.deslocamento() || 0);

// Evita que textos digitados pelos usuários virem HTML na página
function esc(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
}

function novoId() {
  let id = Date.now();
  while (checkins.some(c => c.id === id)) id++;
  return id;
}

const idFicticio = () => Math.floor(1000000000 + Math.random() * 7000000000);

function formatarNumero(n, casas) {
  return n.toLocaleString('pt-BR', { maximumFractionDigits: casas });
}

// Data do relato na hora local: "30/12, 13:36" (com o ano, se não for o atual).
// Só converte o formato em que o app grava; qualquer outro texto aparece como está.
function formatarData(data) {
  const d = new Date(data);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(data) || Number.isNaN(d.getTime())) return esc(data);
  const opcoes = { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' };
  if (d.getFullYear() !== new Date(agora()).getFullYear()) opcoes.year = 'numeric';
  return d.toLocaleString('pt-BR', opcoes);
}

function buscarCategoria(id) {
  return CATEGORIAS.find(c => c.id === id);
}

function buscarGrupo(id) {
  return GRUPOS.find(g => g.id === id);
}

// Ícone da categoria: círculo com a cor do grupo + emoji
function htmlIcone(cat, classe = 'icone-cat') {
  return `<span class="${classe}" style="background:${buscarGrupo(cat.grupo).cor}">${cat.emoji}</span>`;
}

function textoMedicao(c) {
  const cat = buscarCategoria(c.categoria);
  if (!cat.medicao || !c.valor) return '';
  return esc(cat.medicao.unidade ? `${c.valor} ${cat.medicao.unidade}` : c.valor);
}

// Distância entre dois pontos (fórmula de Haversine), em km
function distanciaKm(a, b) {
  const R = 6371;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLng = (b.lng - a.lng) * Math.PI / 180;
  const x = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function posicaoUsada() {
  return posicaoAtual || POSICAO_PADRAO;
}

// Mensagens em fila: uma não apaga a outra
const filaToast = [];
let toastNaTela = false;

function mostrarToast(texto) {
  filaToast.push(texto);
  if (!toastNaTela) proximoToast();
}

function proximoToast() {
  const toast = document.getElementById('toast');
  const texto = filaToast.shift();
  toastNaTela = texto !== undefined;
  if (!toastNaTela) return;
  toast.textContent = texto;
  toast.classList.add('visivel');
  setTimeout(() => {
    toast.classList.remove('visivel');
    setTimeout(proximoToast, 300);
  }, filaToast.length ? 1500 : 2500); // com fila, passa mais rápido
}

function corPorValor(v) {
  if (v >= 70) return '#2E7D32';
  if (v >= 40) return '#F9A825';
  return '#C62828';
}

/* ---------- Geolocalização ---------- */

function obterPosicao() {
  return new Promise(resolve => {
    if (!navigator.geolocation) {
      resolve(null);
      return;
    }
    // O "timeout" abaixo só conta depois da permissão. Este limite evita
    // ficar esperando para sempre se a pessoa ignorar a pergunta.
    setTimeout(() => resolve(null), 12000);
    navigator.geolocation.getCurrentPosition(
      pos => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      erro => {
        console.warn('Sem GPS, usando posição padrão', erro);
        resolve(null);
      },
      // Aceita uma leitura de até 15 s atrás, para não esperar à toa
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
    );
  });
}

function definirPosicao(p) {
  const antes = situacaoParaVotar();
  posicaoAtual = p;
  if (Object.keys(visitas).length) {
    salvarVisitas(Verificacao.atualizarVisitas(visitas, checkins, p, agora()));
  }
  atualizarMarcadorUsuario();
  renderCartaoVoto();
  // Só quando muda: redesenhar a cada leitura do GPS atrapalharia quem lê
  if (situacaoParaVotar() !== antes) {
    atualizarPopupAberto();
    renderRelatoAberto();
  }
}

const dentroDoRaio = c => Boolean(posicaoAtual) &&
  Verificacao.distanciaM(posicaoAtual, c) <= Verificacao.REGRAS.raioVotoM;

// Resumo do que muda os botões de voto: ter GPS e quais relatos estão perto
const situacaoParaVotar = () =>
  [Boolean(posicaoAtual), ...checkins.filter(dentroDoRaio).map(c => c.id)].join();

function salvarVisitas(novas) {
  visitas = novas;
  try {
    localStorage.setItem(STORAGE_VISITAS, JSON.stringify(visitas));
  } catch (erro) {
    console.log('Erro ao salvar', erro);
  }
}

const iniciarVisita = idRelato => salvarVisitas({ ...visitas, [idRelato]: agora() });

// Posição de AGORA (null = sem GPS). Usada ao votar e ao relatar.
async function lerPosicao() {
  const p = simulacao()?.posicao() || await obterPosicao();
  if (p) definirPosicao(p);
  return p;
}

// Acompanha a pessoa andando, para o cartão de voto aparecer
function acompanharPosicao() {
  if (!navigator.geolocation) return;
  navigator.geolocation.watchPosition(
    pos => {
      if (simulacao()?.posicao()) return;
      definirPosicao({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    },
    () => {},
    { enableHighAccuracy: true }
  );
}

/* ---------- Pessoas e reputação ---------- */

function garantirPessoa(id, nome, reputacao) {
  if (!pessoas[id]) pessoas[id] = Verificacao.prepararPessoa({ id, nome, reputacao });
  return pessoas[id];
}

function pessoaPorId(id) {
  return id === usuario.id ? usuario : pessoas[id];
}

function htmlAutor(c) {
  const autor = pessoaPorId(c.idUsuario);
  const reputacao = autor ? autor.reputacao : 1;
  return `${esc(c.autor)} <span class="reputacao" title="Reputação do autor">⭐ ${formatarNumero(reputacao, 2)}</span>`;
}

/* ---------- Verificação ---------- */

// "Confirmado" é o relato ativo que passa por votação. Medições também
// são ativas, mas ninguém as confirma: ficam sem selo.
function htmlSelo(c) {
  const textos = {
    em_avaliacao: 'em avaliação',
    ativo: c.duracao ? 'confirmado' : '',
    resolvido: 'resolvido',
    falso: 'falso',
    expirado: 'expirado'
  };
  return textos[c.status] ? `<span class="selo selo-${c.status}">${textos[c.status]}</span>` : '';
}

// Cor da caixa nas listas, combinando com o selo (medição fica branca)
const classeSituacao = c => (htmlSelo(c) ? `situacao-${c.status}` : '');

function removerRelato(id) {
  checkins = checkins.filter(c => c.id !== id);
  checkinsAutorais = checkinsAutorais.filter(c => c.id !== id);
}

// Aplica o que js/verificacao.js decidiu: XP, reputação e o relato
function aplicarResultado(c, resultado) {
  avisar(c, resultado);

  resultado.efeitos.forEach(efeito => {
    const pessoa = pessoaPorId(efeito.idPessoa);
    if (pessoa) Object.assign(pessoa, Verificacao.aplicarEfeito(pessoa, efeito));
  });

  // Object.assign mantém a referência usada por checkinsAutorais
  if (resultado.relato) Object.assign(c, resultado.relato);
  else removerRelato(c.id);
}

// Mensagens para o usuário
function avisar(c, { efeitos, evento }) {
  const nome = buscarCategoria(c.categoria).nome;
  const meuEfeito = efeitos.find(e => e.idPessoa === usuario.id);
  const xp = meuEfeito ? Verificacao.xpDoEfeito(usuario, meuEfeito) : 0;
  const ganho = `+${formatarNumero(xp, 1)} XP`;

  if (c.idUsuario === usuario.id) {
    const textos = {
      ativado: `Seu relato foi confirmado! ${ganho}`,
      falso: 'Seu relato foi considerado falso e sairá do mapa em breve',
      sem_decisao: 'Seu relato saiu do mapa: faltaram votos',
      resolvido: 'Seu relato foi resolvido!',
      resolvido_moderador: 'Seu relato foi resolvido!',
      expirado: 'Seu relato expirou'
    };
    if (textos[evento]) mostrarToast(`${nome}: ${textos[evento]}`);
    return;
  }
  if (!meuEfeito) return;
  if (meuEfeito.acertou === null) mostrarToast(`Obrigado por reconfirmar! ${ganho}`);
  else if (meuEfeito.acertou) mostrarToast(`${nome}: você acertou! ${ganho}`);
  else mostrarToast(`${nome}: seu voto estava errado. Sua reputação caiu.`);
}

// Não existe relógio rodando sem servidor: isto roda ao abrir o app, ao
// voltar para ele e a cada minuto. Devolve true se algo mudou.
function verificarPrazos() {
  let mudou = false;
  [...checkins].forEach(c => {
    let resultado = Verificacao.processarTempo(c, agora());
    while (resultado.evento) {
      mudou = true;
      aplicarResultado(c, resultado);
      if (!resultado.relato) break;
      resultado = Verificacao.processarTempo(c, agora());
    }
  });
  return mudou;
}

// Salva e redesenha tudo
function atualizarTela() {
  verificarConquistas();
  salvarDados();
  redesenhar();
}

// Outra aba gravou (por exemplo, um gestor resolveu um relato): recarrega
// em vez de salvar por cima com a lista antiga que está na memória.
let recarga = null;

function aoGravarEmOutraAba(evento) {
  if ([Comunicados.CHAVE, STORAGE_LEITURAS].includes(evento.key)) {
    aoMudarComunicados();
    return;
  }
  const chaves = [STORAGE_CHECKINS, STORAGE_USUARIO, STORAGE_PESSOAS];
  if (!chaves.includes(evento.key)) return;
  clearTimeout(recarga); // as chaves chegam uma a uma: espera a última
  recarga = setTimeout(() => {
    const abertos = new Set(checkinsAutorais.filter(Verificacao.estaAberto).map(c => c.id));
    carregarDados();
    redesenhar();
    // Só um gestor, na outra aba, resolve relatos sem passar por avisar()
    checkinsAutorais
      .filter(c => abertos.has(c.id) && c.status === 'resolvido')
      .forEach(c => avisar(c, { efeitos: [], evento: 'resolvido_moderador' }));
  }, 100);
}

function redesenhar() {
  renderLista();
  renderMapa();
  renderModeracao();
  renderCartaoVoto();
  renderRelatoAberto();
  renderAvisoComunicado();
  atualizarIndice();
  atualizarPerfil();
}

/* ---------- Comunicados dos gestores ---------- */

// Só para mostrar: a Coordenação não está em AREAS porque não cuida de
// nenhuma categoria (ver COORDENACAO em js/gestao.js)
const AREAS_SEM_CATEGORIA = [{ id: 'coordenacao', nome: 'Coordenação', emoji: '🧭', cor: '#5E35B1' }];

function buscarArea(id) {
  return [...AREAS, ...AREAS_SEM_CATEGORIA].find(a => a.id === id)
    || { nome: 'Gestão pública', emoji: '🏛️', cor: '#455A64' };
}

function carregarComunicados() {
  comunicados = Comunicados.ler(localStorage.getItem(Comunicados.CHAVE));
  try {
    leituras = JSON.parse(localStorage.getItem(STORAGE_LEITURAS)) || {};
  } catch {
    leituras = {};
  }
}

const estadoDaLeitura = comunicado => leituras[usuario.id]?.[comunicado.id];

function marcarLeitura(lista, estado) {
  if (!lista.length) return;
  const minhas = { ...leituras[usuario.id] };
  lista.forEach(c => { minhas[c.id] = estado; });
  leituras = { ...leituras, [usuario.id]: minhas };
  try {
    localStorage.setItem(STORAGE_LEITURAS, JSON.stringify(leituras));
  } catch (erro) {
    console.log('Erro ao salvar', erro);
  }
}

// [{ comunicado, relato }] dos relatos que a pessoa fez ou votou
function comunicadosNaoLidos() {
  if (contaModerador) return [];
  return Comunicados.paraPessoa(comunicados, checkins, usuario.id)
    .filter(x => estadoDaLeitura(x.comunicado) !== 'lido');
}

function marcarComoLidos(idRelato) {
  marcarLeitura(comunicadosNaoLidos()
    .filter(x => x.relato.id === idRelato)
    .map(x => x.comunicado), 'lido');
  renderAvisoComunicado();
}

function htmlComunicado(c, novo) {
  const area = buscarArea(c.area);
  return `
    <div class="comunicado" style="border-color:${area.cor}">
      <div class="comunicado-topo">
        <b>📢 ${area.nome}</b> · ${Comunicados.haQuantoTempo(c.em, agora())}
        ${novo ? '<span class="selo selo-novo">novo</span>' : ''}
      </div>
      <div class="comunicado-texto">${esc(c.texto)}</div>
    </div>`;
}

// O mais novo à vista e o resto recolhido (aberto se ainda há o que ler)
function htmlComunicados(relato) {
  const lista = Comunicados.doRelato(comunicados, relato.id);
  if (!lista.length) return '';
  const novos = new Set(comunicadosNaoLidos().map(x => x.comunicado.id));
  const [ultimo, ...antigos] = lista.map(c => htmlComunicado(c, novos.has(c.id)));
  if (!antigos.length) return ultimo;
  const aberto = lista.slice(1).some(c => novos.has(c.id));
  return `${ultimo}
    <details class="comunicados-antigos" ${aberto ? 'open' : ''}>
      <summary>${antigos.length === 1 ? '1 comunicado anterior' : `${antigos.length} comunicados anteriores`}</summary>
      <div>${antigos.join('')}</div>
    </details>`;
}

const textoDoVinculo = relato => (relato.idUsuario === usuario.id ? 'seu relato' : 'um relato em que você votou');

// Barra que fica à vista, em qualquer tela, até a pessoa abrir o relato
function renderAvisoComunicado() {
  const barra = document.getElementById('avisoComunicado');
  const naoLidos = comunicadosNaoLidos();
  const mudou = barra.hidden !== !naoLidos.length;
  barra.hidden = !naoLidos.length;

  if (naoLidos.length) {
    const { comunicado, relato } = naoLidos[0];
    barra.dataset.id = relato.id;
    barra.innerHTML = `
      <span class="aviso-emoji">📢</span>
      <span class="aviso-texto">
        <b>${naoLidos.length === 1 ? 'Comunicado novo' : `${naoLidos.length} comunicados novos`} · ${buscarArea(comunicado.area).nome}</b>
        <small>Sobre ${textoDoVinculo(relato)}: ${buscarCategoria(relato.categoria).nome}</small>
      </span>
      <span class="aviso-ver">Ver</span>`;
  }
  // A barra muda a altura do mapa
  if (mudou && document.getElementById('tela-mapa').classList.contains('ativa')) mapa.invalidateSize();
}

// Mensagem rápida, uma vez por comunicado. Com o app em segundo plano,
// espera a pessoa voltar para ele.
function avisarComunicados() {
  if (document.hidden) return;
  const novos = comunicadosNaoLidos().filter(x => !estadoDaLeitura(x.comunicado));
  if (!novos.length) return;
  const { comunicado, relato } = novos[0];
  mostrarToast(novos.length === 1
    ? `📢 ${buscarArea(comunicado.area).nome} enviou um comunicado sobre ${textoDoVinculo(relato)}`
    : `📢 ${novos.length} comunicados novos sobre relatos que você acompanha`);
  marcarLeitura(novos.map(x => x.comunicado), 'avisado');
}

// Chegou, foi apagado ou foi lido em outra aba. Não redesenha o mapa,
// para não fechar o popup que a pessoa está lendo.
function aoMudarComunicados() {
  carregarComunicados();
  renderLista();
  renderModeracao();
  atualizarPopupAberto();
  renderRelatoAberto();
  renderAvisoComunicado();
  avisarComunicados();
  if (relatoAberto !== null && !document.hidden) marcarComoLidos(relatoAberto); // já está vendo
}

function abrirRelato(id) {
  relatoAberto = id;
  renderRelatoAberto();
  document.getElementById('modalRelato').classList.add('aberto');
  marcarComoLidos(id);
  renderLista();
}

function fecharRelato() {
  relatoAberto = null;
  document.getElementById('modalRelato').classList.remove('aberto');
}

function renderRelatoAberto() {
  if (relatoAberto === null) return;
  const c = checkins.find(item => item.id === relatoAberto);
  if (c) document.getElementById('relatoAberto').innerHTML = htmlItemGrupo(c);
  else fecharRelato();
}

/* ---------- Voto: cartão e popup ---------- */

const jaVotou = c => c.votos.some(v => v.idPessoa === usuario.id);

function textoPergunta(c, opcoes) {
  if (!opcoes.includes('vi')) return 'Se ele não está mais aí, avise!';
  return jaVotou(c) ? 'Ele ainda está aí?' : 'Ele está aí?';
}

function htmlBotoesVoto(c, opcoes) {
  const botao = (tipo, texto) => `<button type="button" data-voto="${tipo}" data-id="${c.id}">${texto}</button>`;
  return `
    <div class="voto-botoes">
      ${opcoes.includes('vi') ? botao('vi', '👀 Vi aqui') : ''}
      ${botao('nao', '🚫 Não está aqui')}
      ${visitas[c.id] ? '' : botao('nao_reparei', 'Não reparei')}
    </div>`;
}

// Voto dentro do popup do mapa. Aqui a pessoa abriu o relato porque quis,
// então ela pode votar mesmo que o cartão já tenha sido respondido.
function htmlVotoNoPopup(c) {
  if (contaModerador || !c.duracao || !Verificacao.estaAberto(c) || c.idUsuario === usuario.id) return '';
  const opcoes = Verificacao.opcoesDeVoto(c, usuario.id);
  const aviso = texto => `<div class="voto-popup"><small>${texto}</small></div>`;
  if (!opcoes.length) return aviso(MOTIVOS_RECUSA.ja_votou);
  if (!posicaoAtual) return aviso(MOTIVOS_RECUSA.sem_gps);
  if (!dentroDoRaio(c)) return aviso(MOTIVOS_RECUSA.longe);
  return `
    <div class="voto-popup">
      <small class="voto-pergunta">${textoPergunta(c, opcoes)}</small>
      ${htmlBotoesVoto(c, opcoes)}
    </div>`;
}

// Aparece sozinho no mapa quando há um relato votável a até 50 m.
// Não mostra placar nem reputação. Depois da resposta, só volta quando a
// pessoa sair do local e passar de novo.
function renderCartaoVoto() {
  const cartao = document.getElementById('cartaoVoto');
  const c = !contaModerador && checkins
    .filter(item => dentroDoRaio(item) && !visitas[item.id] && Verificacao.opcoesDeVoto(item, usuario.id).length)
    .map(item => ({ item, d: Verificacao.distanciaM(posicaoAtual, item) }))
    .sort((a, b) => a.d - b.d)
    .map(x => x.item)[0];

  // Com o popup deste relato aberto, os botões já estão nele
  cartao.hidden = !c || Boolean(relatosNoPopup?.includes(c.id));
  if (cartao.hidden) return;

  const cat = buscarCategoria(c.categoria);
  const opcoes = Verificacao.opcoesDeVoto(c, usuario.id);
  const situacao = jaVotou(c) ? 'Você está passando de novo por este relato.' : 'Você está perto deste relato.';
  cartao.innerHTML = `
    <div class="cartao-voto-topo">
      ${htmlIcone(cat)}
      <div>
        <small class="voto-pergunta">${situacao} ${textoPergunta(c, opcoes)}</small>
        <b>${cat.nome}</b>
        <p>${esc(c.descricao)}</p>
      </div>
      ${c.foto ? `<img src="${c.foto}" alt="Foto do relato">` : ''}
    </div>
    ${htmlBotoesVoto(c, opcoes)}`;
}

const MOTIVOS_RECUSA = {
  sem_gps: 'Ative o GPS para votar',
  longe: 'Chegue a até 50 m do relato para votar',
  ja_votou: 'Você já votou neste relato',
  autor: 'Você não vota no próprio relato',
  encerrado: 'Este relato já foi encerrado'
};

let votando = false;

async function votarNoRelato(id, tipo) {
  if (votando) return;
  if (tipo === 'nao_reparei') {
    iniciarVisita(id);
    renderCartaoVoto();
    atualizarPopupAberto();
    renderRelatoAberto();
    return;
  }

  votando = true;
  document.querySelectorAll('[data-voto]').forEach(b => { b.disabled = true; });
  document.querySelectorAll('.voto-pergunta').forEach(p => { p.textContent = 'Conferindo sua posição no GPS...'; });
  const posicao = await lerPosicao(); // GPS de agora, não o de quando o app abriu
  votando = false;

  verificarPrazos();
  const c = checkins.find(item => item.id === id);
  if (!c) {
    mostrarToast(MOTIVOS_RECUSA.encerrado);
  } else {
    const resultado = Verificacao.votar(c, {
      idPessoa: usuario.id,
      reputacao: usuario.reputacao,
      tipo,
      distancia: posicao ? Verificacao.distanciaM(posicao, c) : null
    }, agora());
    if (resultado.evento) {
      mostrarToast('Voto registrado. Obrigado!');
      iniciarVisita(c.id);
      aplicarResultado(c, resultado);
    } else {
      mostrarToast(MOTIVOS_RECUSA[resultado.motivo]);
    }
  }
  atualizarTela();
}

/* ---------- Moderação ---------- */

function renderModeracao() {
  document.body.classList.toggle('modo-moderador', contaModerador);
  document.getElementById('btnModeracao').hidden = !contaModerador;
  document.getElementById('btnNovo').hidden = contaModerador;
  document.getElementById('contaAtual').textContent = contaModerador ? CONTA_MODERADOR.nome : 'Cidadão';
  document.getElementById('btnTrocarConta').textContent = contaModerador
    ? 'Voltar para cidadão' : 'Entrar como moderador';

  const lista = document.getElementById('listaModeracao');
  if (!contaModerador) {
    lista.innerHTML = '';
    return;
  }
  const relatos = checkins
    .filter(Verificacao.podeResolver)
    .sort((a, b) => b.gravidade - a.gravidade);

  lista.innerHTML = relatos.map(c => {
    const cat = buscarCategoria(c.categoria);
    return `
      <li class="item ${classeSituacao(c)}">
        ${htmlIcone(cat, 'icone-cat item-icone')}
        <div class="item-texto">
          <div class="item-titulo">${cat.nome} ${htmlSelo(c)}</div>
          <p>${esc(c.descricao)}</p>
          ${htmlComunicados(c)}
          <small>${formatarData(c.data)} · ${htmlAutor(c)}</small>
          ${c.foto ? `<img src="${c.foto}" class="item-foto">` : ''}
          <br>
          <button class="btn-resolver" data-id="${c.id}">✅ Marcar como resolvido</button>
        </div>
      </li>`;
  }).join('') || '<li class="vazio">Nenhum relato ativo.</li>';
}

function resolverRelato(id) {
  const c = checkins.find(item => item.id === id);
  if (!contaModerador || !c) return;
  verificarPrazos();
  const resultado = Verificacao.resolverPorModerador(c, agora());
  if (resultado.evento) {
    aplicarResultado(c, resultado);
    mostrarToast('Relato marcado como resolvido');
  }
  atualizarTela();
}

function trocarConta() {
  contaModerador = !contaModerador;
  localStorage.setItem(STORAGE_CONTA, contaModerador ? 'moderador' : 'cidadao');
  atualizarTela();
  trocarTela(contaModerador ? 'tela-moderacao' : 'tela-perfil');
}

/* ---------- Mapa ---------- */

function iniciarMapa(centro) {
  mapa = L.map('mapa', { zoomControl: false }).setView([centro.lat, centro.lng], 15);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap'
  }).addTo(mapa);
  camadaMarcadores = L.layerGroup().addTo(mapa);
  mapa.on('zoomend', renderMapa); // a distância na tela mudou: reagrupa
}

function criarIcone(categoria, selo = '') {
  return L.divIcon({
    className: 'marcador',
    html: htmlIcone(categoria) + selo,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -16]
  });
}


let totalNoMapa = 0;
const relatosNoMapa = () => checkins.filter(c => Verificacao.apareceNoMapa(c, agora()));

// Espaço que um marcador ocupa na tela, em pixels: ícone + selo embaixo.
// Dois marcadores mais juntos que isto se cobririam e viram um só.
const ESPACO_MARCADOR = { largura: 84, altura: 60 };

// project() é fixo em cada zoom: arrastar o mapa não muda os grupos
function agruparNoZoom(relatos, zoom) {
  return Verificacao.agrupar(relatos, c => {
    const p = mapa.project([c.lat, c.lng], zoom);
    return { x: p.x / ESPACO_MARCADOR.largura, y: p.y / ESPACO_MARCADOR.altura };
  }, 1);
}

const separaNoZoom = (lista, zoom) => agruparNoZoom(lista, zoom).length > 1;

let relatosNoPopup = null; // ids dos relatos do popup aberto

// Troca o conteúdo do popup aberto sem fechar nem voltar ao topo da lista
function atualizarPopupAberto() {
  camadaMarcadores.eachLayer(m => {
    if (!m.isPopupOpen()) return;
    const rolagem = rolagemDoPopup(m);
    m.getPopup().update();
    rolarPopup(m, rolagem);
  });
}

const conteudoDoPopup = marcador => marcador.getPopup().getElement()?.querySelector('.leaflet-popup-content');
const rolagemDoPopup = marcador => conteudoDoPopup(marcador)?.scrollTop || 0;

function rolarPopup(marcador, rolagem) {
  const conteudo = conteudoDoPopup(marcador);
  if (conteudo) conteudo.scrollTop = rolagem;
}

function renderMapa() {
  const lendo = relatosNoPopup; // o popup fecha junto com os marcadores
  let rolagem = 0;
  camadaMarcadores.eachLayer(m => { if (m.isPopupOpen()) rolagem = rolagemDoPopup(m); });
  camadaMarcadores.clearLayers();

  const visiveis = relatosNoMapa();
  totalNoMapa = visiveis.length;
  const lidos = lendo ? visiveis.filter(c => lendo.includes(c.id)) : [];

  agruparNoZoom(visiveis, mapa.getZoom()).forEach(lista => {
    // Reabre o popup, a não ser que os relatos dele tenham se separado
    const reabrir = lidos.length > 0 && lidos.every(c => lista.includes(c));
    criarMarcador(lista, reabrir ? lidos : null, rolagem);
  });
}

// Um marcador por grupo. "lidos": relatos do popup que estava aberto nele
function criarMarcador(lista, lidos, rolagem) {
  const meio = eixo => lista.reduce((soma, c) => soma + c[eixo], 0) / lista.length;
  const icone = lista.length === 1
    ? criarIcone(buscarCategoria(lista[0].categoria), htmlSelo(lista[0]))
    : criarIconeGrupo(lista.length, seloDoGrupo(lista));
  const maximo = mapa.getMaxZoom();
  const separavel = mapa.getZoom() < maximo && separaNoZoom(lista, maximo);

  // Quem lia um só relato continua nele, mesmo que tenha entrado num grupo
  let mostrados = lidos && (separavel || lidos.length === 1) ? lidos : lista;

  const marcador = L.marker([meio('lat'), meio('lng')], opcoesMarcador(lista, icone))
    // Função: o Leaflet monta o texto na hora de abrir
    .bindPopup(() => (mostrados.length === 1 ? htmlPopup(mostrados[0]) : htmlGrupo(mostrados)),
      lista.length > 1 ? { maxHeight: 250 } : {})
    .on('popupopen', () => {
      relatosNoPopup = mostrados.map(c => c.id);
      if (mostrados.length === 1) marcarComoLidos(mostrados[0].id);
      renderCartaoVoto();
    })
    .on('popupclose', () => {
      relatosNoPopup = null;
      mostrados = lista;
      renderCartaoVoto();
    })
    .addTo(camadaMarcadores);

  // Dá para separar chegando mais perto? O toque aproxima, sem popup
  if (separavel) marcador.off('click keypress').on('click keypress', () => aproximar(lista));

  if (lidos) {
    const { options } = marcador.getPopup();
    options.autoPan = false; // reabrir não pode mover o mapa
    marcador.openPopup();
    rolarPopup(marcador, rolagem);
    options.autoPan = true;
  }
}

// Mostra o grupo inteiro na tela, já separado em mais de um marcador
function aproximar(lista) {
  const area = L.latLngBounds(lista.map(c => [c.lat, c.lng]));
  let zoom = Math.max(mapa.getZoom() + 1, mapa.getBoundsZoom(area, false, L.point(60, 60)));
  while (zoom < mapa.getMaxZoom() && !separaNoZoom(lista, zoom)) zoom++;
  mapa.setView(area.getCenter(), Math.min(zoom, mapa.getMaxZoom()));
}

// Popup do grupo: todos os relatos, do mais novo para o mais antigo
function htmlGrupo(lista) {
  return `<div class="lista-grupo">${lista.slice().reverse().map(htmlItemGrupo).join('')}</div>`;
}

// Monta o texto do popup de UM check-in
// (é o mesmo conteúdo que antes ficava dentro do bindPopup)
function htmlPopup(c) {
  const cat = buscarCategoria(c.categoria);
  const foto = c.foto ? `<img src="${c.foto}" class="popup-foto"><br>` : '';
  const medicao = textoMedicao(c) ? `<b>📏 ${textoMedicao(c)}</b><br>` : '';

  return `
    <strong>${cat.nome}</strong> ${htmlSelo(c)}<br>
    ${medicao}
    ${esc(c.descricao)}<br>
    ${foto}
    <small>por ${htmlAutor(c)}</small>
    ${htmlComunicados(c)}
    ${c.status === 'resolvido' && !contaModerador ? '<p class="popup-dica">Voltou? Vá até o local e faça um novo relato no ＋.</p>' : ''}
    ${c.status === 'falso' ? '<p class="popup-dica popup-falso">Os moradores indicaram que este relato não é verdadeiro. Some do mapa em breve.</p>' : ''}
    ${htmlVotoNoPopup(c)}
  `;
}

// Um item da lista do grupo: ícone da categoria + conteúdo do popup
function htmlItemGrupo(c) {
  const cat = buscarCategoria(c.categoria);
  return `
    <div class="item-grupo ${classeSituacao(c)}">
      ${htmlIcone(cat)}
      <div class="item-grupo-texto">${htmlPopup(c)}</div>
    </div>
  `;
}

// Cria o ícone redondo com a quantidade de check-ins do grupo
// (mesma estrutura da criarIcone, trocando a classe e o html)
function criarIconeGrupo(quantidade, selo = '') {
  return L.divIcon({
    className: 'marcador-grupo',
    html: `<div class="grupo">${quantidade}</div>${selo}`,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -16]
  });
}


// No grupo, o selo só aparece se for o mesmo para todos. O popup mostra
// o de cada um.
function seloDoGrupo(lista) {
  const selos = new Set(lista.map(htmlSelo));
  return selos.size === 1 ? htmlSelo(lista[0]) : '';
}

// Resolvidos e falsos ficam discretos e atrás dos problemas abertos
function opcoesMarcador(lista, icone) {
  const encerrado = !lista.some(Verificacao.estaAberto);
  if (encerrado) icone.options.className += ' marcador-encerrado';
  return { icon: icone, zIndexOffset: encerrado ? -1000 : 0 };
}

function atualizarMarcadorUsuario() {
  const p = posicaoUsada();
  if (marcadorUsuario) {
    marcadorUsuario.setLatLng([p.lat, p.lng]);
  } else {
    marcadorUsuario = L.circleMarker([p.lat, p.lng], {
      radius: 9, color: '#fff', weight: 3, fillColor: '#1F7FCC', fillOpacity: 1
    }).addTo(mapa).bindPopup('Você está aqui');
  }
}

/* ---------- Lista ---------- */

function preencherSelects() {
  const filtro = document.getElementById('filtroCategoria');
  const campo = document.getElementById('campoCategoria');
  GRUPOS.forEach(grupo => {
    const opcoes = CATEGORIAS
      .filter(cat => cat.grupo === grupo.id)
      .map(cat => `<option value="${cat.id}">${cat.emoji} ${cat.nome}</option>`)
      .join('');
    const html = `<optgroup label="${grupo.nome}">${opcoes}</optgroup>`;
    filtro.insertAdjacentHTML('beforeend', html);
    campo.insertAdjacentHTML('beforeend', html);
  });
}

// Mostra o campo extra quando a categoria é uma medição
function atualizarCampoMedicao() {
  const cat = buscarCategoria(document.getElementById('campoCategoria').value);
  const area = document.getElementById('areaMedicao');
  if (!cat.medicao) {
    area.innerHTML = '';
    return;
  }
  if (cat.medicao.tipo === 'numero') {
    area.innerHTML = `
      <label>${cat.medicao.rotulo}</label>
      <input type="number" id="campoValor" placeholder="Ex.: 34">`;
  } else {
    area.innerHTML = `
      <label>${cat.medicao.rotulo}</label>
      <select id="campoValor">
        ${cat.medicao.opcoes.map(o => `<option>${o}</option>`).join('')}
      </select>`;
  }
}


function atualizarCampoMedicaoEdicao() {
  const cat = buscarCategoria(
    document.getElementById('campoCategoriaEdicao').value
  );

  const area = document.getElementById('areaMedicaoEdicao');

  area.innerHTML = '';

  if (!cat || !cat.medicao) {
    return;
  }

  const label = document.createElement('label');
  label.textContent = cat.medicao.rotulo;

  area.appendChild(label);

  if (cat.medicao.tipo === 'numero') {
    const input = document.createElement('input');

    input.type = 'number';
    input.id = 'campoValorEdicao';
    input.placeholder = 'Ex.: 34';

    area.appendChild(input);

  } else {
    const select = document.createElement('select');

    select.id = 'campoValorEdicao';

    cat.medicao.opcoes.forEach(opcao => {
      select.add(new Option(opcao, opcao));
    });

    area.appendChild(select);
  }
}

/* ---------- Bairro e cidade dos relatos ---------- */

const lugarDoRelato = c => lugares[Lugares.chaveRelato(c)];
const lugarDaPessoa = () => lugares[Lugares.chavePessoa(posicaoUsada())];
const listaNaTela = () => document.getElementById('tela-lista').classList.contains('ativa');

function carregarLugares() {
  try {
    lugares = { ...JSON.parse(localStorage.getItem(Lugares.CHAVE)), ...lugares };
  } catch { /* guardado com defeito: pergunta de novo */ }
}

// Próximo local ainda sem nome: primeiro o da pessoa, depois os relatos
// mais perto dela
function proximoSemLugar() {
  const aqui = posicaoUsada();
  return [
    Lugares.chavePessoa(aqui),
    ...[...checkins].sort((a, b) => distanciaKm(aqui, a) - distanciaKm(aqui, b)).map(Lugares.chaveRelato)
  ].find(chave => !lugares[chave]);
}

// Pergunta um local por vez, e só enquanto a Lista está aberta
async function descobrirLugares() {
  if (descobrindoLugares || semServicoDeLugares || !proximoSemLugar()) return;
  descobrindoLugares = true;
  let chave;
  while (listaNaTela() && (chave = proximoSemLugar())) {
    try {
      const resposta = await fetch(Lugares.endereco(chave), { signal: AbortSignal.timeout(10000) });
      if (!resposta.ok) throw new Error(`Resposta ${resposta.status}`);
      const lugar = Lugares.lerResposta(await resposta.json());
      carregarLugares(); // outra janela pode ter descoberto mais algum
      lugares[chave] = lugar;
    } catch (erro) {
      console.log('Não descobri o bairro', erro);
      semServicoDeLugares = true;
      break;
    }
    try {
      localStorage.setItem(Lugares.CHAVE, JSON.stringify(lugares));
    } catch { /* sem espaço: vale só até fechar o app */ }
    if (visaoLista !== 'perto') renderLista();
    await new Promise(pronto => setTimeout(pronto, Lugares.INTERVALO_MS));
  }
  descobrindoLugares = false;
  if (visaoLista !== 'perto') renderLista();
}

function tentarLugaresDeNovo() {
  semServicoDeLugares = false;
  renderLista();
}

// Botões dos bairros: o da pessoa e os que têm relatos. Tocar não muda a ordem.
function renderBairros(relatos, escolhido) {
  const [aqui, id] = [lugarDaPessoa(), Lugares.idBairro(escolhido)];
  const todos = Lugares.bairros(relatos.map(lugarDoRelato), [aqui]);
  if (id && !todos.some(b => b.id === id)) todos.push({ ...escolhido, id, total: 0 }); // sem relatos neste filtro
  const texto = document.getElementById('campoBairro').value;
  const achados = Lugares.buscar(todos, texto);
  const mostrados = achados.filter((b, i) => i < 8 || b.id === id); // o escolhido sempre aparece
  document.getElementById('opcoesBairro').innerHTML = mostrados.map(b => {
    const outraCidade = Lugares.idCidade(b) !== Lugares.idCidade(aqui) && b.cidade;
    return `<button type="button" data-bairro="${esc(b.id)}" aria-pressed="${b.id === id}">${
      esc(b.bairro)}${outraCidade ? `, ${esc(b.cidade)}` : ''} (${b.total})</button>`;
  }).join('') + (achados.length > mostrados.length ? `<p>e mais ${achados.length - mostrados.length}. Digite o nome para achar.</p>` : '')
    + (texto.trim() && !achados.length ? '<p>Nenhum relato em um bairro com esse nome.</p>' : '');
}

function escolherBairro(id) {
  const lugar = [lugarDaPessoa(), ...checkins.map(lugarDoRelato)].find(l => l && Lugares.idBairro(l) === id);
  if (!lugar) return;
  bairroEscolhido = lugar;
  document.getElementById('campoBairro').value = '';
  renderLista();
}

function trocarVisao(visao) {
  visaoLista = visao;
  semServicoDeLugares = false;
  renderLista();
}

// Texto acima da lista: o que está aparecendo e o que ainda falta
function htmlInfoLista(lugar, total) {
  if (visaoLista === 'perto') {
    return `Mostrando problemas em até ${RAIO_KM} km de você. Para votar, chegue perto e use o mapa.`;
  }
  const partes = [];
  const nome = lugar && [visaoLista === 'bairro' && lugar.bairro, lugar.cidade].filter(Boolean).join(', ');
  if (nome) partes.push(`<b>${esc(nome)}</b>: ${total} ${total === 1 ? 'relato' : 'relatos'}.`);
  if (!posicaoAtual) partes.push(`Sem a sua localização, o app usa o centro de Brasília.`);

  const faltam = checkins.filter(c => !lugarDoRelato(c)).length;
  if (semServicoDeLugares) {
    partes.push('Não consegui descobrir todos os bairros. <button type="button" id="btnTentarLugares">Tentar de novo</button>');
  } else if (faltam || !lugarDaPessoa()) {
    partes.push(`Descobrindo os bairros${faltam ? ` (${faltam === 1 ? 'falta 1 relato' : `faltam ${faltam} relatos`})` : ''}...`);
  }
  partes.push('Nomes: © OpenStreetMap');
  return partes.join(' ');
}

let ultimaLista = null; // só redesenha se mudou, para não fechar o menu ⋯

function renderLista() {
  const lista = document.getElementById('listaCheckins');
  const filtro = document.getElementById('filtroCategoria').value;
  const encerrados = document.getElementById('filtroStatus').value === 'encerrados';
  const aqui = posicaoUsada();
  if (listaNaTela()) descobrirLugares();

  const filtrados = [...checkins].reverse()
    .map(c => ({ ...c, distancia: distanciaKm(aqui, c) }))
    .filter(c => Verificacao.estaAberto(c) !== encerrados)
    .filter(c => filtro === 'todas' || c.categoria === filtro)
    .sort((a, b) => a.distancia - b.distancia);

  const lugar = (visaoLista === 'bairro' && bairroEscolhido) || lugarDaPessoa();
  const id = visaoLista === 'bairro' ? Lugares.idBairro : Lugares.idCidade;
  const visiveis = filtrados.filter(c => (visaoLista === 'perto'
    ? c.distancia <= RAIO_KM
    : id(lugar) && id(lugarDoRelato(c)) === id(lugar)));

  document.querySelectorAll('#visoesLista button').forEach(b =>
    b.setAttribute('aria-pressed', b.dataset.visao === visaoLista));
  document.getElementById('buscaBairro').hidden = visaoLista !== 'bairro';
  if (visaoLista === 'bairro') renderBairros(filtrados, lugar);
  document.getElementById('infoLista').innerHTML = htmlInfoLista(lugar, visiveis.length);

  const html = visiveis.map(htmlItemLista).join('') || `<li class="vazio">${
    visaoLista === 'perto' ? 'Nenhum problema encontrado por aqui.'
      : id(lugar) ? `Nenhum relato ${visaoLista === 'bairro' ? 'neste bairro' : 'nesta cidade'} com esses filtros.`
      : !lugar && !semServicoDeLugares ? 'Descobrindo onde você está...'
      : visaoLista === 'bairro' ? 'Não sei o seu bairro. Escolha um na busca acima.'
      : 'Não consegui descobrir a sua cidade.'
  }</li>`;
  if (html !== ultimaLista) lista.innerHTML = html;
  ultimaLista = html;
}

function htmlItemLista(c) {
  const coresGravidade = { 1: '#F9A825', 2: '#EF6C00', 3: '#C62828' };
  const cat = buscarCategoria(c.categoria);
  const bairro = lugarDoRelato(c)?.bairro;
  return `
      <li class="item ${classeSituacao(c)}">
        ${htmlIcone(cat, 'icone-cat item-icone')}
        <div class="item-texto">
          <div class="item-titulo">
            <span class="ponto-gravidade" style="background:${coresGravidade[c.gravidade]}"></span>
            ${cat.nome} ${htmlSelo(c)}
          </div>
          ${textoMedicao(c) ? `<p class="item-medicao">📏 ${textoMedicao(c)}</p>` : ''}
          <p>${esc(c.descricao)}</p>
          ${htmlComunicados(c)}
          <small>${bairro ? `${esc(bairro)} · ` : ''}${c.distancia.toFixed(2)} km · ${formatarData(c.data)} · ${htmlAutor(c)}</small>
          ${c.foto ? `<img src="${c.foto}" class="item-foto">` : ''}
        </div>
         ${c.idUsuario === usuario.id && !contaModerador ? `
        <div class="acoes-checkin">
            <button class="btn-opcoes" data-id="${c.id}">⋯</button>
            <div class="menu-opcoes">
                <button class="btn-editar" data-id="${c.id}">✏️</button>
                <button class="btn-apagar" data-id="${c.id}">🗑️</button>
            </div>
        </div>
    ` : ''}

      </li>`;
}

function editarCheckin(id) {
  const c = checkins.find(item => item.id === id);
  if (!c) return;
  abrirModalEdicao(c);
}

function apagarCheckin(id){
  const c = checkins.find(item => item.id === id);
  if (!c) return;
  if (!Verificacao.podeApagar(c)) {
    mostrarToast('Este relato já tem votos. Espere a avaliação terminar.');
    return;
  }
  removerRelato(id);
  mostrarToast("Check-in apagado!")
  atualizarTela();
}

/* ---------- Índice "SimCity" do bairro ---------- */

// Cria as mini-barras do painel a partir da lista INDICADORES
function montarIndicadores() {
  document.getElementById('indicadores').innerHTML = INDICADORES.map(ind => `
    <div class="indicador">
      <span>${ind.emoji} ${ind.nome}</span>
      <div class="mini-barra"><div id="ind-${ind.id}"></div></div>
    </div>`).join('');
}

function atualizarIndice() {
  const aqui = posicaoUsada();
  const soma = {};
  INDICADORES.forEach(ind => { soma[ind.id] = 0; });

  // Em avaliação, resolvidos e expirados não contam
  checkins
    .filter(Verificacao.contaNoHP)
    .filter(c => distanciaKm(aqui, c) <= RAIO_KM)
    .forEach(c => {
      const imp = buscarCategoria(c.categoria).impacto;
      Object.keys(soma).forEach(k => { soma[k] += (imp[k] || 0) * c.gravidade; });
    });

  const valores = {};
  Object.keys(soma).forEach(k => { valores[k] = Math.min(100, Math.max(0, 100 - soma[k])); });
  const geral = Math.round(
    Object.values(valores).reduce((a, b) => a + b, 0) / INDICADORES.length
  );

  document.getElementById('indiceGeral').textContent = geral + '%';
  const barra = document.getElementById('barraGeral');
  barra.style.width = geral + '%';
  barra.style.background = corPorValor(geral);

  Object.keys(valores).forEach(k => {
    const el = document.getElementById('ind-' + k);
    el.style.width = valores[k] + '%';
    el.style.background = corPorValor(valores[k]);
  });

  // Notícia sobre o pior indicador
  const pior = Object.keys(valores).sort((a, b) => valores[a] - valores[b])[0];
  document.getElementById('noticia').textContent =
    valores[pior] < 70 ? NOTICIAS[pior] : NOTICIAS.ok;
}

/* ---------- Perfil e gamificação ---------- */

function nivelAtual(pontos) {
  let idx = 0;
  NIVEIS.forEach((n, i) => { if (pontos >= n.min) idx = i; });
  return idx;
}

function atualizarPerfil() {
  const { pontos, confirmacoes, reputacao } = usuario;
  const idx = nivelAtual(pontos);
  const atual = NIVEIS[idx];
  const proximo = NIVEIS[idx + 1];

  // If verifica se existe um próximo nível, caso não exista, mostra a mensagem de nível máximo e barra cheia.
  if (proximo === undefined) {
    document.getElementById('proximoNivel').textContent = 'Você atingiu o nível máximo!';
    document.getElementById('barraNivel').style.width = '100%';
  } else {
    const pct = (pontos - atual.min) / (proximo.min - atual.min) * 100;
    document.getElementById('barraNivel').style.width = pct + '%';
    document.getElementById('proximoNivel').textContent =
      `Faltam ${Math.ceil(proximo.min - pontos)} XP para ${proximo.nome}`;
  }

  document.getElementById('pontosTopo').textContent = Math.floor(pontos) + ' XP';
  document.getElementById('pontosPerfil').textContent = Math.floor(pontos) + ' XP';
  document.getElementById('nivelUsuario').textContent = atual.nome;
  document.getElementById('nomeUsuario').value = usuario.nome;

  document.getElementById('statCheckins').textContent = usuario.checkins;
  document.getElementById('statFotos').textContent = usuario.fotos;
  document.getElementById('statConfirmacoes').textContent = confirmacoes;
  document.getElementById('statReputacao').textContent = formatarNumero(reputacao, 2);

  document.getElementById('listaConquistas').innerHTML = CONQUISTAS.map(c => {
    const ganhou = usuario.conquistas.includes(c.id);
    return `
      <div class="conquista ${ganhou ? 'ganha' : ''}">
        <span class="emoji">${c.emoji}</span>
        <b>${c.nome}</b>
        <small>${c.descricao}</small>
      </div>`;
  }).join('');
}

function verificarConquistas() {
  CONQUISTAS.forEach(c => {
    if (!usuario.conquistas.includes(c.id) && c.teste(usuario)) {
      usuario.conquistas.push(c.id);
      setTimeout(() => mostrarToast(`🏆 Achievement unlocked: ${c.nome}!`), 2600);
    }
  });
}

/* ---------- Novo check-in ---------- */

function abrirModal() {
  document.getElementById('modalCheckin').classList.add('aberto');
  document.getElementById('localInfo').textContent = posicaoAtual
    ? `Usando sua localização atual (${posicaoAtual.lat.toFixed(4)}, ${posicaoAtual.lng.toFixed(4)})`
    : 'Usando sua localização atual';
}

let checkinEmEdicao = null;

function abrirModalEdicao(checkin) {
  checkinEmEdicao = checkin;

  const campoCategoria = document.getElementById('campoCategoriaEdicao');

  campoCategoria.innerHTML = '';

  // Categoria e local travam no primeiro voto. Medições não trocam de tipo.
  const editarTudo = Verificacao.podeEditarTudo(checkin);

  CATEGORIAS
    .filter(c => c.id === checkin.categoria || (editarTudo && c.duracao))
    .forEach(c => campoCategoria.add(new Option(`${c.emoji} ${c.nome}`, c.id)));

  campoCategoria.disabled = !editarTudo;
  document.getElementById('campoLocalEdicao').checked = false;
  document.getElementById('areaLocalEdicao').hidden = !editarTudo;
  document.getElementById('avisoTravado').hidden = editarTudo || !checkin.duracao;
  // A gravidade altera o HP do bairro, então trava junto
  document.querySelectorAll('input[name="gravidadeEdicao"]').forEach(r => {
    r.disabled = Boolean(checkin.duracao) && !editarTudo;
  });

  campoCategoria.value = checkin.categoria;

  atualizarCampoMedicaoEdicao();

  const campoValor = document.getElementById('campoValorEdicao');

  if (campoValor) {
    campoValor.value = checkin.valor ?? '';
  }

  const gravidade = checkin.gravidade ?? 2;

  const radioGravidade = document.querySelector(
    `#modalEditarCheckin input[name="gravidadeEdicao"][value="${gravidade}"]`
  );

  if (radioGravidade) {
    radioGravidade.checked = true;
  } else {
    document.querySelector(
      '#modalEditarCheckin input[name="gravidadeEdicao"][value="2"]'
    ).checked = true;
  }

  document.getElementById('campoDescricaoEdicao').value =
    checkin.descricao ?? '';

  const campoFoto = document.getElementById('campoFotoEdicao');
  const previewFoto = document.getElementById('previewFotoEdicao');

  campoFoto.value = '';

  if (checkin.foto) {
    previewFoto.src = checkin.foto.startsWith('data:')
      ? checkin.foto
      : `data:image/jpeg;base64,${checkin.foto}`;

    previewFoto.hidden = false;
  } else {
    previewFoto.removeAttribute('src');
    previewFoto.hidden = true;
  }

  // 6. Abre o modal
  document.getElementById('modalEditarCheckin').style.display = 'flex';
}

document.getElementById('formEditarCheckin').addEventListener('submit', async function(e) {
  e.preventDefault();

  if (!checkinEmEdicao) return;

  const idAlvo = checkinEmEdicao.id;
  const botao = this.querySelector('button[type="submit"]');

  const gravidade = Number(document.querySelector(
    'input[name="gravidadeEdicao"]:checked'
  ).value);
  const categoria = document.getElementById('campoCategoriaEdicao').value;
  const mudarLocal = document.getElementById('campoLocalEdicao').checked;
  const descricao = document.getElementById('campoDescricaoEdicao').value.trim();

  const campoValor = document.getElementById('campoValorEdicao');
  const valor = campoValor ? campoValor.value : null;

  // Atualiza a foto, caso uma nova tenha sido selecionada
  const arquivoFoto = document.getElementById('campoFotoEdicao').files[0];

  let foto = checkinEmEdicao.foto || null;
  let posicao = null;

  botao.disabled = true;
  try {
    if (arquivoFoto) foto = await comprimirImagem(arquivoFoto);
    if (mudarLocal) posicao = await lerPosicao();
  } catch (erro) {
    mostrarToast('Não consegui ler essa foto');
    return;
  } finally {
    botao.disabled = false;
  }

  if (mudarLocal && !posicao) {
    mostrarToast('Ative o GPS para mudar o local');
    return;
  }

  // Enquanto a pessoa editava, o relato pode ter saído, recebido votos
  // ou sido recarregado por outra aba: busca de novo pelo id
  const alvo = checkins.find(c => c.id === idAlvo);
  if (!alvo) {
    mostrarToast(MOTIVOS_RECUSA.encerrado);
  } else {
    const mudancas = { descricao, valor, foto };

    if (!alvo.duracao) {
      mudancas.gravidade = gravidade;
    } else if (Verificacao.podeEditarTudo(alvo)) {
      const local = posicao || { lat: alvo.lat, lng: alvo.lng };
      if (Verificacao.encontrarDuplicado(checkins, { categoria, ...local, ignorarId: alvo.id })) {
        mostrarToast('Já existe um relato igual nesse local');
        return;
      }
      if (categoria !== alvo.categoria) {
        usuario.porCategoria[alvo.categoria] = Math.max(0, (usuario.porCategoria[alvo.categoria] || 0) - 1);
        usuario.porCategoria[categoria] = (usuario.porCategoria[categoria] || 0) + 1;
      }
      Object.assign(mudancas, {
        gravidade, categoria, lat: local.lat, lng: local.lng,
        duracao: buscarCategoria(categoria).duracao
      });
    }

    // Object.assign altera o objeto original e preserva sua referência
    Object.assign(alvo, mudancas);
    mostrarToast("Check-in editado!")
  }

  document.getElementById('modalEditarCheckin').style.display = 'none';
  checkinEmEdicao = null;
  atualizarTela();
});

function fecharModal() {
  document.getElementById('modalCheckin').classList.remove('aberto');
}

function lerFoto(evento) {
  const arquivo = evento.target.files[0];
  if (!arquivo) return;
  const leitor = new FileReader();
  leitor.onload = () => {
    fotoBase64 = leitor.result;
    const preview = document.getElementById('previewFoto');
    preview.src = fotoBase64;
    preview.hidden = false;
  };
  leitor.readAsDataURL(arquivo);
}

async function enviarCheckin(evento) {
  evento.preventDefault();

  const categoria = document.getElementById('campoCategoria').value;
  const gravidade = Number(
    document.querySelector('input[name="gravidade"]:checked').value
  );
  const descricao = document.getElementById('campoDescricao').value;

  const campoValor = document.getElementById('campoValor');
  const valor = campoValor ? campoValor.value : null;

  const cat = buscarCategoria(categoria);

  // Comprime a foto, caso tenha sido selecionada
  const arquivoFoto = document.getElementById('campoFoto').files[0];

  let foto = null;
  let gps = null;

  const botao = document.querySelector('#formCheckin button[type="submit"]');
  const textoBotao = botao.textContent;
  botao.disabled = true; // evita enviar duas vezes enquanto lê o GPS
  botao.textContent = 'Lendo o GPS...';
  try {
    if (arquivoFoto) {
      foto = await comprimirImagem(arquivoFoto);
    }
    gps = await lerPosicao();
  } catch (erro) {
    mostrarToast('Não consegui ler essa foto');
    return;
  } finally {
    botao.disabled = false;
    botao.textContent = textoBotao;
  }
  const p = gps || posicaoUsada();

  verificarPrazos();

  // O mesmo problema já está no mapa? Então vira um voto "Vi aqui"
  const existente = cat.duracao && Verificacao.encontrarDuplicado(checkins, { categoria, ...p });
  if (existente) {
    votarNoExistente(existente, gps);
    limparFormulario();
    atualizarTela();
    return;
  }

  const novo = Verificacao.novoRelato({
    id: novoId(),
    idUsuario: usuario.id,
    categoria,
    gravidade,
    descricao,
    valor,
    foto,
    lat: p.lat,
    lng: p.lng,
    data: new Date(agora()).toISOString(),
    autor: usuario.nome
  }, cat.duracao, agora());

  checkins.push(novo);

  if (novo.idUsuario === 1234567890) {
    checkinsAutorais.push(novo);
  }

  if (foto) usuario.fotos++;

  // Medições não passam por votação e pagam na hora, como antes.
  // Os outros relatos só pagam quando a vizinhança confirmar.
  const ganhos = cat.duracao ? 0 : 2 + (foto ? 5 : 0);
  usuario.pontos += ganhos;
  usuario.checkins++;

  usuario.porCategoria[categoria] =
    (usuario.porCategoria[categoria] || 0) + 1;

  limparFormulario();
  atualizarTela();

  mostrarToast(ganhos
    ? `Check-in enviado! +${ganhos} XP`
    : 'Relato enviado! O XP sai quando a vizinhança confirmar.');
}

function limparFormulario() {
  document.getElementById('formCheckin').reset();
  document.getElementById('previewFoto').hidden = true;
  atualizarCampoMedicao();
  fecharModal();
}

function votarNoExistente(c, gps) {
  const resultado = Verificacao.votar(c, {
    idPessoa: usuario.id,
    reputacao: usuario.reputacao,
    tipo: 'vi',
    distancia: gps ? Verificacao.distanciaM(gps, c) : null
  }, agora());

  if (resultado.evento) {
    mostrarToast('Este problema já estava no mapa. Contamos como "Vi aqui".');
    iniciarVisita(c.id);
    aplicarResultado(c, resultado);
  } else if (resultado.motivo === 'autor') {
    mostrarToast('Você já relatou este problema aqui');
  } else if (resultado.motivo === 'ja_votou') {
    mostrarToast('Este problema já está no mapa e você já votou nele');
  } else {
    mostrarToast('Este problema já está no mapa');
  }
}

/* ---------- Exemplos iniciais ---------- */

function gerarExemplos(centro) {
  checkins = EXEMPLOS.map((e, i) => {
    const idUsuario = idFicticio();
    garantirPessoa(idUsuario, e.autor, 0.8 + Math.round(Math.random() * 50) / 100);
    const relato = Verificacao.novoRelato({
      id: Date.now() + i,
      idUsuario,
      categoria: e.categoria,
      gravidade: e.gravidade,
      descricao: e.descricao,
      valor: e.valor || null,
      foto: null,
      lat: centro.lat + e.dLat,
      lng: centro.lng + e.dLng,
      data: new Date(agora() - (i + 1) * 3600000).toISOString(),
      autor: e.autor
    }, buscarCategoria(e.categoria).duracao, agora());
    return e.emAvaliacao ? relato : { ...relato, status: 'ativo' };
  });
  salvarDados();
}

/* ---------- Cores da logo ---------- */

function carregarTema() {
  return JSON.parse(localStorage.getItem(STORAGE_TEMA)) || { ...TEMA_PADRAO };
}

function aplicarTema(tema) {
  const raiz = document.documentElement.style;
  raiz.setProperty('--cor-logo-itec', tema.itec);
  raiz.setProperty('--cor-logo-scholars', tema.scholars);
  document.getElementById('corItec').value = tema.itec;
  document.getElementById('corScholars').value = tema.scholars;
}

function salvarTema() {
  const tema = {
    itec: document.getElementById('corItec').value,
    scholars: document.getElementById('corScholars').value
  };
  localStorage.setItem(STORAGE_TEMA, JSON.stringify(tema));
  aplicarTema(tema);
}

/* ---------- Navegação ---------- */

function trocarTela(idTela) {
  document.querySelectorAll('.tela').forEach(t => t.classList.remove('ativa'));
  document.querySelectorAll('.nav-btn[data-tela]').forEach(b => b.classList.remove('ativo'));
  document.getElementById(idTela).classList.add('ativa');
  document.querySelector(`.nav-btn[data-tela="${idTela}"]`).classList.add('ativo');
  if (idTela === 'tela-mapa') {
    setTimeout(() => mapa.invalidateSize(), 50);
  }
  if (idTela === 'tela-lista') renderLista(); // distâncias de agora
}

function registrarEventos() {
  document.querySelectorAll('.nav-btn[data-tela]').forEach(btn => {
    btn.addEventListener('click', () => trocarTela(btn.dataset.tela));
  });

  document.getElementById('btnNovo').addEventListener('click', abrirModal);
  document.getElementById('btnFecharModal').addEventListener('click', fecharModal);
  document.getElementById('formCheckin').addEventListener('submit', enviarCheckin);
  document.getElementById('campoFoto').addEventListener('change', lerFoto);

  document.getElementById('campoFotoEdicao').addEventListener('change', function () {
    const arquivo = this.files[0];
    const preview = document.getElementById('previewFotoEdicao');

    if (!arquivo) return;

    const leitor = new FileReader();

    leitor.onload = function (e) {
      preview.src = e.target.result;
      preview.hidden = false;
    };

    leitor.readAsDataURL(arquivo);
  });

  document.getElementById('btnFecharModalEdicao').addEventListener('click', () => {
  document.getElementById('modalEditarCheckin').style.display = 'none';
});

  document.getElementById('visoesLista').addEventListener('click', e => {
    const botao = e.target.closest('[data-visao]');
    if (botao) trocarVisao(botao.dataset.visao);
  });
  document.getElementById('campoBairro').addEventListener('input', renderLista);
  document.getElementById('campoBairro').addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.value.trim()) return;
    const primeiro = document.querySelector('#opcoesBairro [data-bairro]');
    if (primeiro) escolherBairro(primeiro.dataset.bairro);
  });
  document.getElementById('opcoesBairro').addEventListener('click', e => {
    const botao = e.target.closest('[data-bairro]');
    if (botao) escolherBairro(botao.dataset.bairro);
  });
  document.getElementById('infoLista').addEventListener('click', e => {
    if (e.target.id === 'btnTentarLugares') tentarLugaresDeNovo();
  });
  document.getElementById('filtroCategoria').addEventListener('change', renderLista);
  document.getElementById('filtroStatus').addEventListener('change', renderLista);

  // No documento: os botões aparecem no cartão, no popup do mapa e no relato aberto
  document.addEventListener('click', e => {
    const botao = e.target.closest('[data-voto]');
    if (botao) votarNoRelato(Number(botao.dataset.id), botao.dataset.voto);
  });

  document.getElementById('avisoComunicado').addEventListener('click', e =>
    abrirRelato(Number(e.currentTarget.dataset.id)));
  document.getElementById('btnFecharRelato').addEventListener('click', fecharRelato);
  // O popup cresce para cima ao mostrar os comunicados anteriores: move o
  // mapa para o topo não ficar cortado ("toggle" só chega aqui na captura)
  document.getElementById('mapa').addEventListener('toggle', e => {
    const popup = e.target.closest('.leaflet-popup');
    if (!popup) return;
    const folga = popup.getBoundingClientRect().top - e.currentTarget.getBoundingClientRect().top - 5;
    if (folga < 0) mapa.panBy([0, folga]);
  }, true);

  document.getElementById('listaModeracao').addEventListener('click', e => {
    const botao = e.target.closest('.btn-resolver');
    if (botao) resolverRelato(Number(botao.dataset.id));
  });
  document.getElementById('btnTrocarConta').addEventListener('click', trocarConta);

  // Foto personalizada
  document.getElementById('inputFotoPerfil').addEventListener('change', function(e) {
    const arquivo = e.target.files[0];

    if (!arquivo) return;

    if (!arquivo.type.startsWith('image/')) {
        alert('Selecione uma imagem válida.');
        return;
    }

    const reader = new FileReader();

   reader.onload = function(event) {
    const foto = event.target.result;

    usuario.foto = foto;
    salvarDados();

    document.getElementById('fotoPerfil').src = foto;
};

    reader.readAsDataURL(arquivo);
});
  document.getElementById('campoCategoria').addEventListener('change', atualizarCampoMedicao);

  document.getElementById('corItec').addEventListener('input', salvarTema);
  document.getElementById('corScholars').addEventListener('input', salvarTema);
  document.getElementById('btnRestaurarCores').addEventListener('click', () => {
    localStorage.removeItem(STORAGE_TEMA);
    aplicarTema({ ...TEMA_PADRAO });
  });

  document.getElementById('btnCentralizar').addEventListener('click', () => {
    const p = posicaoUsada();
    mapa.setView([p.lat, p.lng], 16);
  });

  document.getElementById('listaCheckins').addEventListener('click', e => {
    const botaoOpcoes = e.target.closest('.btn-opcoes');
    const botaoEditar = e.target.closest('.btn-editar');
    const botaoApagar = e.target.closest('.btn-apagar');

    if (botaoOpcoes) {
      const id = botaoOpcoes.dataset.id;
      const menu = botaoOpcoes.parentElement.querySelector('.menu-opcoes');

      menu.classList.toggle('menu-aberto');
  }

  if (botaoEditar) {
    editarCheckin(Number(botaoEditar.dataset.id))
  }

   if (botaoApagar) {
    apagarCheckin(Number(botaoApagar.dataset.id))
   }
    
  });

  document.getElementById('nomeUsuario').addEventListener('change', e => {
    usuario.nome = e.target.value;
    //console.log("Mudou o nome para: " + usuario.nome);
    for (const checkin of checkinsAutorais) {
      //console.log(checkin.autor);
      checkin.autor = usuario.nome;
    }
    salvarDados(); // depois do laço, para salvar os nomes novos
    renderMapa();
    renderLista();
  });
}


/* ---------- Necessária para salvar os dados das imagens ao atualizar a página ---------- */
function comprimirImagem(arquivo, qualidade = 0.7) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();

    leitor.onload = e => {
      const imagem = new Image();

      imagem.onload = () => {
        const canvas = document.createElement('canvas');

        const maxDimensao = 1000;

        const proporcao = Math.min(
          maxDimensao / imagem.width,
          maxDimensao / imagem.height,
          1
        );

        canvas.width = Math.round(imagem.width * proporcao);
        canvas.height = Math.round(imagem.height * proporcao);

        const contexto = canvas.getContext('2d');

        contexto.drawImage(
          imagem,
          0,
          0,
          canvas.width,
          canvas.height
        );

        const imagemComprimida = canvas.toDataURL(
          'image/jpeg',
          qualidade
        );

        resolve(imagemComprimida);
      };

      imagem.onerror = reject;
      imagem.src = e.target.result;
    };

    leitor.onerror = reject;
    leitor.readAsDataURL(arquivo);
  });
}

async function iniciar() {
  carregarDados();
  aplicarTema(carregarTema());
  preencherSelects();
  montarIndicadores();
  registrarEventos();
  iniciarMapa(POSICAO_PADRAO);
  setTimeout(() => document.getElementById('abertura').classList.add('sumir'), 1400);

  simulacao()?.iniciar();
  atualizarPerfil();
  renderModeracao();

  definirPosicao(await obterPosicao());
  const centro = posicaoUsada();
  mapa.setView([centro.lat, centro.lng], 15);

  // Só na primeira vez: a lista pode ficar vazia porque relatos saem do mapa
  if (primeiraVez && checkins.length === 0) {
    gerarExemplos(centro);
  }

  carregarComunicados(); // pode ter chegado um enquanto o GPS respondia
  verificarPrazos();
  atualizarTela();
  acompanharPosicao();
  window.addEventListener('storage', aoGravarEmOutraAba);

  const atualizar = () => {
    // Um resolvido pode ter completado o tempo dele no mapa
    if (verificarPrazos() || relatosNoMapa().length !== totalNoMapa) atualizarTela();
  };
  setInterval(atualizar, 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    atualizar();
    avisarComunicados();
  });
  setTimeout(avisarComunicados, 2000); // depois da tela de abertura

  if (usuario.foto) {
    document.getElementById('fotoPerfil').src = usuario.foto;
}
}

document.addEventListener('DOMContentLoaded', iniciar);
