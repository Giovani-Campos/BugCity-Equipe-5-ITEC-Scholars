/* =========================================================
   BugCity Gestores – telas
   ITEC Scholars · Desafio 3

   As regras ficam em js/gestao.js. Aqui ficam a leitura e a
   gravação dos dados e o que aparece na tela.

   SEM SERVIDOR: tudo fica no localStorage deste navegador. Duas
   janelas do mesmo navegador conversam entre si, mas aparelhos
   diferentes NÃO trocam mensagens. Isso é a etapa 2 da proposta
   (docs/app-gestores-proposta.md).
   ========================================================= */

/* ---------- SIMULAÇÃO: pessoas e respostas fictícias ----------
   Em PRODUÇÃO, isto sai: cada gestor teria uma conta com login, e o
   SERVIDOR conferiria a área e a região antes de mostrar canais
   internos e casos. Aqui, qualquer pessoa pode entrar como qualquer uma. */

// As mesmas pessoas fictícias existem em todas as regiões
const PESSOAS = [
  ['g1', 'Bia', 'limpeza'],  ['g2', 'Tom', 'limpeza'],
  ['g3', 'Ivo', 'saude'],    ['g4', 'Dora', 'saude'],
  ['g5', 'Rui', 'obras'],    ['g6', 'Lia', 'obras'],
  ['g7', 'Léo', 'defesa'],   ['g8', 'Mara', 'defesa'],
  ['g9', 'Edu', 'agua'],     ['g10', 'Sara', 'agua'],
  ['g11', 'Ana', 'ambiente'], ['g12', 'Gil', 'ambiente'],
  ['g13', 'Cris', 'coordenacao']
].map(([id, nome, area]) => ({ id, nome, area, papel: area === 'coordenacao' ? 'coordenacao' : 'gestor' }));

// id: 'mg:g5' (região e pessoa)
const criarGestor = (regiao, pessoa) => ({ ...pessoa, id: `${regiao}:${pessoa.id}`, regiao });
const pessoaDoId = id => PESSOAS.find(p => p.id === String(id).split(':')[1]);

const RESPOSTAS_CASO = [
  'Podemos mandar uma equipe amanhã cedo.',
  'Passamos por lá na semana passada e já estava assim.',
  'Conseguimos ajudar, mas só depois de sexta.',
  'Alguém tem uma foto mais recente do local?',
  'Se chover antes, a situação piora. Melhor não esperar.'
];
const RESPOSTAS_GERAL = [
  'Boa. Podemos falar disso na reunião de quinta?',
  'Nossa equipe está reduzida esta semana.',
  'Concordo em começar pelos casos com risco à vida.'
];
const RESPOSTAS_URGENCIA = {
  baixa: 'dá para entrar na rotina da equipe',
  media: 'atrapalha quem passa todo dia',
  alta: 'pode piorar rápido se ninguém agir'
};

const sortear = lista => lista[Math.floor(Math.random() * lista.length)];

// Até 2 áreas do caso respondem: aceitam ou recusam o pedido, opinam e escrevem
function simularRespostas(idCaso) {
  const caso = ler().casos.find(c => c.id === idCaso);
  const areas = [caso.pedido?.paraArea, caso.areaResponsavel, ...caso.areasApoio]
    .filter((a, i, lista) => a && a !== gestor.area && lista.indexOf(a) === i)
    .slice(0, 2);
  if (!areas.length) return mostrarToast('Não há outra área neste caso para responder');

  areas.forEach(area => {
    const pessoa = criarGestor(gestor.regiao, sortear(PESSOAS.filter(p => p.area === area)));
    agirNoCaso(idCaso, c => {
      if (c.pedido?.paraArea === area) {
        return Math.random() < 0.75
          ? Gestao.responderPedido(c, pessoa, true)
          : Gestao.responderPedido(c, pessoa, false, 'não temos equipe para isso agora');
      }
      const nivel = sortear(Object.keys(RESPOSTAS_URGENCIA));
      return Gestao.marcarUrgencia(c, pessoa, nivel, agora(), RESPOSTAS_URGENCIA[nivel]);
    }, pessoa);
    enviarMensagem(Gestao.canalDoCaso(idCaso), sortear(RESPOSTAS_CASO), { quem: pessoa, silencioso: true });
  });
}

function simularRespostaNoCanal(canal) {
  const interno = canal === Gestao.canalInterno(gestor);
  const outros = PESSOAS
    .map(p => criarGestor(gestor.regiao, p))
    .filter(g => g.id !== gestor.id && (!interno || g.area === gestor.area));
  enviarMensagem(canal, sortear(RESPOSTAS_GERAL), { quem: sortear(outros) });
}

/* ---------- Dados ---------- */

const CHAVES = {
  // Do app do cidadão (js/app.js)
  checkins: 'bugcity_checkins',
  autorais: 'bugcity_checkins_autorais',
  pessoas: 'bugcity_pessoas',
  usuario: 'bugcity_usuario',
  relogio: 'bugcity_simulacao_relogio',
  // Só deste app
  casos: 'bugcity_gestao_casos',
  mensagens: 'bugcity_gestao_mensagens',
  leituras: 'bugcity_gestao_leituras',
  // Avisos aos moradores: escritos aqui, lidos no app do cidadão
  comunicados: Comunicados.CHAVE
};
const SESSAO_GESTOR = 'bugcity_gestao_gestor'; // sessionStorage: um por janela

const lerChave = (chave, padrao) => JSON.parse(localStorage.getItem(CHAVES[chave])) ?? padrao;

// Sempre lê na hora: outra janela pode ter gravado. Relatos sem "status"
// são de antes do sistema de verificação; o app do cidadão os atualiza.
// Ele também apaga as antigas pegadinhas (relatos falsos, já removidos do
// app). Se esta página abrir antes, elas só não aparecem.
function ler() {
  return {
    checkins: lerChave('checkins', []).filter(c => c.status && !c.pegadinha),
    casos: lerChave('casos', []),
    mensagens: lerChave('mensagens', []),
    leituras: lerChave('leituras', {}),
    comunicados: Comunicados.ler(localStorage.getItem(CHAVES.comunicados))
  };
}

// Só o que é da região do gestor. Para MOSTRAR; ao gravar, use ler(),
// senão os casos das outras regiões se perdem.
function lerDaRegiao() {
  const dados = ler();
  return {
    ...dados,
    checkins: dados.checkins.filter(c => Gestao.regiaoDe(c) === gestor.regiao),
    casos: dados.casos.filter(c => Gestao.daRegiao(c, gestor))
  };
}

// Grava tudo ou nada: se faltar espaço, volta ao que estava salvo
function gravar(mudancas) {
  const anteriores = {};
  try {
    for (const [chave, valor] of Object.entries(mudancas)) {
      const novo = JSON.stringify(valor);
      const antes = localStorage.getItem(CHAVES[chave]);
      if (novo === antes) continue;
      anteriores[chave] = antes;
      localStorage.setItem(CHAVES[chave], novo);
    }
    return true;
  } catch (erro) {
    console.error('Erro ao salvar', erro);
    // Remove primeiro, para liberar espaço antes de devolver
    Object.keys(anteriores).forEach(chave => localStorage.removeItem(CHAVES[chave]));
    Object.entries(anteriores).forEach(([chave, antes]) => {
      if (antes !== null) localStorage.setItem(CHAVES[chave], antes);
    });
    mostrarToast('Sem espaço para salvar neste navegador. Nada foi alterado.');
    return false;
  }
}

// O mesmo relógio do app do cidadão, inclusive quando a simulação o adianta
const agora = () => Date.now() + (Number(localStorage.getItem(CHAVES.relogio)) || 0);

// Aplica uma ação de gestao.js a um caso e registra os avisos na conversa.
// Devolve o texto do erro, ou null se deu certo.
function agirNoCaso(idCaso, acao, quem = gestor) {
  atualizarSozinho();
  const { casos, mensagens } = ler();
  const caso = casos.find(c => c.id === idCaso);
  const res = acao(caso, casos);
  if (res.erro) return res.erro;
  const salvou = gravar({
    casos: casos.map(c => (c === caso ? res.caso : c)),
    mensagens: Gestao.comAvisos(mensagens, Gestao.canalDoCaso(idCaso), res.avisos, quem.id, agora())
  });
  renderTudo();
  return salvou ? null : 'Não foi possível salvar.';
}

function enviarMensagem(canal, texto, { tipo, quem = gestor, silencioso = false } = {}) {
  const { casos, mensagens } = ler();
  const res = Gestao.escrever({ canal, gestor: quem, texto, tipo, mensagens, casos, agora: agora() });
  if (res.erro) {
    if (!silencioso) mostrarToast(res.erro);
    return false;
  }
  const salvou = gravar({ mensagens: [...mensagens, res.mensagem] });
  renderTudo();
  return salvou;
}

// O que muda sem ninguém clicar: relatos que mudaram de status e pedidos
// sem resposta. Roda ao abrir, a cada minuto e quando outra aba grava.
function atualizarSozinho() {
  if (localStorage.getItem(CHAVES.checkins) === null) return;
  const { checkins, casos, mensagens } = ler();
  let msgs = mensagens;
  let mudou = false;
  const novos = casos.map(caso => {
    const a = Gestao.sincronizar(caso, checkins);
    const b = Gestao.processarPedido(a.caso, agora());
    if (!a.mudou && !b.mudou) return caso;
    mudou = true;
    msgs = Gestao.comAvisos(msgs, Gestao.canalDoCaso(caso.id), [...a.avisos, ...b.avisos], null, agora());
    return b.caso;
  });
  if (mudou) gravar({ casos: novos, mensagens: msgs });
}

// Os dados completos do app do cidadão, lidos na hora para não desfazer
// o que outra aba gravou
const lerCidadao = () => ({
  checkins: lerChave('checkins', []),
  autorais: lerChave('autorais', []),
  pessoas: lerChave('pessoas', {}),
  usuario: lerChave('usuario', null)
});

// Grava a conclusão de um caso ou relato, com o aviso opcional aos
// moradores em cada relato que virou resolvido. Devolve o erro ou null.
function salvarConclusao(res, { casos, mensagens, comunicados }, texto) {
  if (res.erro) return res.erro;
  const { caso, avisos, baixas, cidadao } = res;
  let lista = comunicados;
  if (texto?.trim()) {
    for (const id of baixas) {
      const relato = cidadao.checkins.find(c => c.id === id);
      const novo = Comunicados.criar({ lista, relato, gestor, texto, agora: agora() });
      if (novo.erro) return novo.erro;
      lista = [...lista, novo.comunicado];
    }
  }
  const salvou = gravar({
    ...cidadao,
    comunicados: lista,
    ...(caso && {
      casos: casos.map(c => (c.id === caso.id ? caso : c)),
      mensagens: Gestao.comAvisos(mensagens, Gestao.canalDoCaso(caso.id), avisos, gestor.id, agora())
    })
  });
  if (salvou && baixas.length) mostrarToast('Concluído! Os moradores já veem como resolvido.');
  renderTudo();
  return salvou ? null : 'Não foi possível salvar.';
}

function concluirCaso(idCaso, texto) {
  atualizarSozinho();
  const dados = ler();
  const caso = dados.casos.find(c => c.id === idCaso);
  return salvarConclusao(Gestao.concluir(caso, gestor, lerCidadao(), agora()), dados, texto);
}

function concluirRelato(idRelato, texto) {
  atualizarSozinho();
  const dados = ler();
  return salvarConclusao(Gestao.concluirRelato({
    idRelato, gestor, casos: dados.casos, cidadao: lerCidadao(), agora: agora()
  }), dados, texto);
}

/* ---------- Utilidades de tela ---------- */

let gestor = null;
let telaAtual = 'relatos';
let statusRelatos = 'ativo'; // aba da tela Relatos
let verAntigos = false;      // aba Concluídos: mostrar também os antigos
let casoAberto = null;       // id do caso na tela Casos
let canalAberto = null;      // canal na tela Conversas
let soMinhaArea = false;
let maisAberto = false;      // "Mais opções" do caso
let selecionados = null;     // ids dos relatos clicados no mapa
let mapa = null;
let camada = null;
let mapaEnquadrado = false;

const el = id => document.getElementById(id);

// Todo texto digitado passa por aqui antes de virar HTML
const esc = texto => String(texto ?? '').replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);

const categoria = id => CATEGORIAS.find(c => c.id === id);
const corDoGrupo = cat => GRUPOS.find(g => g.id === cat.grupo).cor;
const htmlIcone = cat => `<span class="icone" style="background:${corDoGrupo(cat)}">${cat.emoji}</span>`;
const htmlArea = id => `${Gestao.buscarArea(id).emoji} ${esc(Gestao.nomeArea(id))}`;
const dataHora = ms => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function hoje() {
  const d = new Date(agora());
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}
const dataCurta = iso => iso.split('-').reverse().slice(0, 2).join('/');

// Medições não passam por votação, então não têm selo
function htmlStatus(relato) {
  if (!relato.duracao) return '';
  return `<span class="selo selo-${relato.status}">${Gestao.NOMES_STATUS[relato.status]}</span>`;
}

function htmlFoto(relato) {
  return String(relato?.foto || '').startsWith('data:image/') ? `<img src="${esc(relato.foto)}" alt="Foto do relato">` : '';
}

let toastTimer;
function mostrarToast(texto) {
  el('toast').textContent = texto;
  el('toast').classList.add('visivel');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el('toast').classList.remove('visivel'), 3500);
}

// Formulário numa janelinha. aoConfirmar(dados) devolve o erro ou null.
let aoConfirmarDialogo = null;
function pedir(titulo, campos, botao, aoConfirmar) {
  el('dialogoTitulo').textContent = titulo;
  el('dialogoCampos').innerHTML = campos;
  el('dialogoConfirmar').textContent = botao;
  el('dialogoErro').textContent = '';
  aoConfirmarDialogo = aoConfirmar;
  el('dialogo').showModal();
}

const campoTexto = (nome, rotulo, valor = '') =>
  `<label>${rotulo}<textarea name="${nome}" rows="2">${esc(valor)}</textarea></label>`;
const campoLista = (nome, rotulo, opcoes, valor) =>
  `<label>${rotulo}<select name="${nome}">${opcoes.map(([v, texto]) =>
    `<option value="${esc(v)}" ${v === valor ? 'selected' : ''}>${esc(texto)}</option>`).join('')}</select></label>`;
const opcoesNiveis = Object.entries(Gestao.NOMES_NIVEIS).map(([id, nome]) => [id, nome[0].toUpperCase() + nome.slice(1)]);
const opcoesAreas = ids => ids.map(id => [id, Gestao.nomeArea(id)]);

/* ---------- Relatos: a tela principal ----------
   Uma lista do que está aberto na cidade. Em cada relato, dois botões:
   concluir e avisar os moradores. */

const ABAS_RELATOS = [['ativo', 'Ativos'], ['em_avaliacao', 'Em avaliação'], ['resolvido', 'Concluídos']];

// A aba Concluídos (lista e mapa) começa só com os recentes. Os antigos
// não são apagados: um botão mostra todos.
const DIAS_CONCLUIDOS = 30;
const concluidoRecente = c => agora() - (c.encerradoEm || 0) <= DIAS_CONCLUIDOS * Verificacao.DIA;

// "Coisas boas e medições" não são problemas: só aparecem no filtro próprio
function daAreaEscolhida(relato) {
  const dona = Gestao.areaDaCategoria(relato.categoria);
  const filtro = el('filtroArea').value;
  if (filtro === 'outros') return !dona;
  return dona && (filtro === 'todas' || dona === filtro);
}

function iniciarMapa() {
  if (typeof L === 'undefined') {
    el('mapa').innerHTML = '<p class="vazio">Sem internet para carregar o mapa. Use a lista.</p>';
    return;
  }
  mapa = L.map('mapa').setView([-15.7939, -47.8828], 14);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; OpenStreetMap'
  }).addTo(mapa);
  camada = L.layerGroup().addTo(mapa);
  mapa.on('zoomend', () => renderMapa(relatosNoMapa)); // a distância na tela mudou: reagrupa
}

let relatosNoMapa = [];
const TAMANHO_ICONE = 38; // px: ícones mais juntos que isto viram um só

function renderMapa(relatos) {
  if (!mapa) return;
  relatosNoMapa = relatos;
  if (!mapaEnquadrado && relatos.length) {
    mapaEnquadrado = true;
    mapa.fitBounds(relatos.map(c => [c.lat, c.lng]), { padding: [50, 50], maxZoom: 16, animate: false });
  }
  camada.clearLayers();
  const meio = (lista, eixo) => lista.reduce((soma, c) => soma + c[eixo], 0) / lista.length;
  Verificacao.agrupar(relatos, c => mapa.project([c.lat, c.lng]), TAMANHO_ICONE).forEach(lista => {
    const icone = lista.length === 1
      ? htmlIcone(categoria(lista[0].categoria))
      : `<span class="icone" style="background:#E8590C">${lista.length}</span>`;
    const escolhido = lista.some(c => selecionados?.includes(c.id));
    L.marker([meio(lista, 'lat'), meio(lista, 'lng')], {
      icon: L.divIcon({ className: 'marcador', html: `<div class="pino ${escolhido ? 'escolhido' : ''}">${icone}</div>`, iconSize: [38, 38], iconAnchor: [19, 19] }),
      title: lista.map(c => categoria(c.categoria).nome).join(', ')
    }).on('click', () => { selecionados = lista.map(c => c.id); renderTudo(); }).addTo(camada);
  });
}

function renderRelatos(dados) {
  const daArea = dados.checkins.filter(daAreaEscolhida);
  el('abasRelatos').innerHTML = ABAS_RELATOS.map(([id, nome]) => `
    <button data-acao="aba-relatos" data-status="${id}" aria-pressed="${statusRelatos === id}">
      ${nome} (${daArea.filter(c => c.status === id).length})</button>`).join('');

  const concluidos = statusRelatos === 'resolvido';
  const todos = daArea.filter(c => c.status === statusRelatos).sort(concluidos
    ? (a, b) => b.encerradoEm - a.encerradoEm
    : (a, b) => b.gravidade - a.gravidade || new Date(a.data) - new Date(b.data));
  const antigos = concluidos ? todos.filter(c => !concluidoRecente(c)).length : 0;
  const relatos = antigos && !verAntigos ? todos.filter(concluidoRecente) : todos;
  const botaoAntigos = antigos ? `<p><button data-acao="ver-antigos">${verAntigos
    ? `Mostrar só os últimos ${DIAS_CONCLUIDOS} dias` : `Ver mais antigos (${antigos})`}</button></p>` : '';
  // Os escolhidos no mapa ou num caso aparecem seja qual for o filtro
  const escolhidos = dados.checkins.filter(c => selecionados?.includes(c.id));
  renderMapa([...relatos, ...escolhidos.filter(c => !relatos.includes(c))]);

  const vazio = {
    ativo: '🎉 Nenhum relato ativo aqui.',
    em_avaliacao: 'Nenhum relato esperando a confirmação dos moradores.',
    resolvido: antigos ? `Nenhum relato concluído nos últimos ${DIAS_CONCLUIDOS} dias.` : 'Nenhum relato concluído ainda.'
  }[statusRelatos];
  el('listaRelatos').innerHTML = escolhidos.length
    ? `<button class="link" data-acao="limpar-selecao">← Voltar para a lista</button>
      ${escolhidos.map(c => htmlRelato(c, dados)).join('')}`
    : (relatos.map(c => htmlRelato(c, dados)).join('') ||
      `<div class="vazio"><p>${vazio}</p>${el('filtroArea').value === 'todas' ? ''
        : '<p><button data-acao="todas-areas">Ver todas as áreas</button></p>'}</div>`) + botaoAntigos;
}

function htmlComunicados(relato, dados) {
  const lista = Comunicados.doRelato(dados.comunicados, relato.id);
  return lista.length ? `<div class="comunicados"><b>📢 Avisos aos moradores</b>
    ${lista.map(m => `<p>${esc(m.texto)}<br><small>${esc(m.nomeGestor)}, ${esc(Gestao.nomeArea(m.area))} · ${dataHora(m.em)}</small>
      ${m.idGestor === gestor.id ? `<button class="link" data-acao="apagar-comunicado" data-id="${m.id}">apagar</button>` : ''}</p>`).join('')}
  </div>` : '';
}

function htmlRelato(c, dados) {
  const cat = categoria(c.categoria);
  const area = Gestao.areaDaCategoria(c.categoria);
  const caso = Gestao.casoDoRelato(dados.casos, c.id);
  const cuida = Gestao.cuidaDoRelato(c, gestor, dados.casos);
  const aberto = Verificacao.estaAberto(c);
  const medicao = cat.medicao && c.valor ? `<p><b>${esc(c.valor)} ${esc(cat.medicao.unidade || '')}</b></p>` : '';
  const quem = c.concluidoPor;

  const nota = c.status === 'resolvido'
    ? `Concluído em ${dataHora(c.encerradoEm)}${quem ? ` por ${esc(quem.nome)}, ${esc(Gestao.nomeArea(quem.area))}` : ' pelos moradores'}.`
    : c.status === 'em_avaliacao' ? 'Os moradores ainda estão confirmando se é verdade.'
      : area && !cuida ? `Quem conclui é ${htmlArea(area)}.` : '';
  const botoes = [
    cuida && c.status === 'ativo' && `<button class="concluir" data-acao="concluir-relato" data-id="${c.id}">✓ Marcar como concluído</button>`,
    cuida && `<button data-acao="avisar" data-id="${c.id}">📢 Avisar moradores</button>`,
    caso ? `<button data-acao="ver-caso" data-id="${caso.id}">Ver caso #${caso.id}</button>`
      : aberto && area && `<button data-acao="abrir-caso" data-id="${c.id}">Trabalhar com outras áreas</button>`
  ].filter(Boolean).join('');

  return `
    <article class="cartao ${c.duracao ? `situacao-${c.status}` : ''}" data-relato="${c.id}">
      <div class="cartao-topo">${htmlIcone(cat)} <span>${esc(cat.nome)}</span> ${htmlStatus(c)}</div>
      <p><small>${area ? `${htmlArea(area)} · ` : ''}gravidade ${['', 'baixa', 'média', 'alta'][c.gravidade] || '-'} · ${dataHora(new Date(c.data).getTime())}</small></p>
      ${medicao}
      <p>${esc(c.descricao)}</p>
      ${htmlFoto(c)}
      ${nota ? `<p class="suave">${nota}</p>` : ''}
      ${htmlComunicados(c, dados)}
      <div class="acoes">${botoes}</div>
      <p class="links"><button class="link" data-acao="ver-ponto" data-id="${c.id}">Ver no mapa</button>
        <a href="${linkComoChegar(c)}" target="_blank" rel="noopener noreferrer">Como chegar</a></p>
    </article>`;
}

const campoComunicado = (rotulo, obrigatorio) => `
  <label>${rotulo}<textarea name="comunicado" rows="3" maxlength="${Comunicados.LIMITE}" ${obrigatorio ? 'required' : ''}></textarea></label>
  <p class="suave">Todos podem ler no app do cidadão. Não escreva nomes, telefones nem endereços de moradores.</p>`;

const FRASES_PRONTAS = ['Recebemos o relato e vamos avaliar o local.', 'Uma equipe está a caminho.', 'O serviço já começou.', 'Evite passar por este local.'];

function dialogoAvisar(idRelato) {
  const relato = lerDaRegiao().checkins.find(c => c.id === idRelato);
  if (!relato) return renderTudo();
  pedir('Avisar moradores', `
    <p>Sobre: <b>${esc(categoria(relato.categoria).nome)}</b></p>
    <div class="acoes">${FRASES_PRONTAS.map(f => `<button type="button" data-frase>${f}</button>`).join('')}</div>
    ${campoComunicado('Mensagem', true)}`,
  'Enviar aviso', f => {
    const { checkins, casos, comunicados } = ler();
    const atual = checkins.find(c => c.id === idRelato);
    if (!atual) return 'Este relato saiu do app.';
    if (!Gestao.cuidaDoRelato(atual, gestor, casos)) return 'Só a área que cuida deste relato ou a Coordenação pode avisar.';
    const res = Comunicados.criar({ lista: comunicados, relato: atual, gestor, texto: f.get('comunicado'), agora: agora() });
    if (res.erro) return res.erro;
    if (!gravar({ comunicados: [...comunicados, res.comunicado] })) return 'Não foi possível salvar.';
    mostrarToast('Aviso enviado aos moradores.');
    renderTudo();
    return null;
  });
}

function dialogoConcluirRelato(idRelato) {
  const relato = lerDaRegiao().checkins.find(c => c.id === idRelato);
  if (!relato) return renderTudo();
  pedir('Marcar como concluído?', `
    <p><b>${esc(categoria(relato.categoria).nome)}</b>: ${esc(relato.descricao)}</p>
    <p>Os moradores verão o relato como resolvido. Não dá para desfazer.</p>
    ${campoComunicado('Mensagem aos moradores (opcional)')}`,
  '✓ Concluir', f => concluirRelato(idRelato, f.get('comunicado')));
}

// Uma janela só: começar um caso ou entrar num que já existe
function dialogoAbrirCaso(idRelato) {
  const { checkins, casos } = lerDaRegiao();
  const relato = checkins.find(c => c.id === idRelato);
  if (!relato) return renderTudo();
  const abertos = casos.filter(Gestao.estaAberto);
  const perto = Gestao.sugerirCaso(relato, casos);
  const vizinhos = checkins.filter(c => c.id !== idRelato && !Gestao.impedimento(c, casos) &&
    Verificacao.distanciaM(c, relato) < Gestao.REGRAS.raioSugestaoM);

  pedir('Trabalhar com outras áreas', `
    <p>Um caso reúne as áreas para combinar o que fazer.</p>
    ${abertos.length ? campoLista('caso', 'Caso', [['', 'Novo caso'], ...abertos.map(c =>
      [c.id, `#${c.id} ${c.titulo}${c === perto ? ' (perto daqui)' : ''}`])], perto?.id) : ''}
    <div id="novoCaso" ${perto ? 'hidden' : ''}>
      <label>Título<input name="titulo" maxlength="80" value="${esc(categoria(relato.categoria).nome)}"></label>
      ${vizinhos.length ? `<p class="rotulo">Relatos a menos de 200 m: são o mesmo problema?</p>
        ${vizinhos.map(c => `<label class="opcao"><input type="checkbox" name="vizinhos" value="${c.id}">
          ${esc(categoria(c.categoria).nome)}: ${esc(c.descricao)}</label>`).join('')}` : ''}
    </div>`,
  'Continuar', form => {
    const atual = ler();
    const idExistente = Number(form.get('caso'));
    if (idExistente) {
      const novo = atual.checkins.find(c => c.id === idRelato);
      if (!novo) return 'Este relato saiu do app.';
      const erro = agirNoCaso(idExistente, (c, todos) => Gestao.juntarRelato(c, gestor, novo, todos));
      if (!erro) verCaso(idExistente);
      return erro;
    }
    const ids = [idRelato, ...form.getAll('vizinhos').map(Number)];
    const id = Gestao.proximoId(atual.casos);
    const res = Gestao.abrirCaso({
      id, titulo: form.get('titulo'), relatos: atual.checkins.filter(c => ids.includes(c.id)),
      gestor, casos: atual.casos, agora: agora()
    });
    if (res.erro) return res.erro;
    const salvou = gravar({
      casos: [...atual.casos, res.caso],
      mensagens: Gestao.comAvisos(atual.mensagens, Gestao.canalDoCaso(id), res.avisos, gestor.id, agora())
    });
    if (!salvou) return 'Não foi possível salvar.';
    verCaso(id);
    return null;
  });
}

/* ---------- Quadro de casos ---------- */

function htmlCartaoCaso(caso, dados, aviso = '') {
  const passo = caso.proximoPasso;
  const novas = Gestao.naoLidas(dados.mensagens, dados.leituras, gestor, Gestao.canalDoCaso(caso.id));
  const aberto = Gestao.estaAberto(caso);
  const atrasado = Gestao.atrasado(caso, hoje());
  return `
    <button class="cartao-caso ${caso.riscoVida && aberto ? 'risco' : ''}" data-acao="ver-caso" data-id="${caso.id}">
      <small>#${caso.id}${caso.prioridade ? ` · prioridade ${Gestao.NOMES_NIVEIS[caso.prioridade]}` : ''}</small>
      ${novas ? `<span class="contador" title="Mensagens novas">${novas}</span>` : ''}
      <b>${esc(caso.titulo)}</b>
      ${caso.riscoVida && aberto ? '<span class="selo selo-risco">risco à vida</span>' : ''}
      ${aviso ? `<div class="aviso-tarefa">${esc(aviso)}</div>` : `
        <div>${caso.areaResponsavel ? htmlArea(caso.areaResponsavel)
          : caso.pedido ? `Aguardando ${htmlArea(caso.pedido.paraArea)}` : '⚠️ Sem responsável'}</div>
        ${passo && aberto ? `<small class="${atrasado ? 'atrasado' : ''}">até ${dataCurta(passo.ate)}${atrasado ? ' (atrasado)' : ''}</small>` : ''}`}
    </button>`;
}

// Casos que esperam uma ação deste gestor
const pendentes = casos => Gestao.ordenar(casos)
  .map(caso => ({ caso, tarefa: Gestao.tarefa(caso, gestor, hoje()) }))
  .filter(x => x.tarefa?.pendente);

const CONCLUIDOS_VISIVEIS = 5;

function renderQuadro(dados) {
  const visiveis = Gestao.ordenar(dados.casos)
    .filter(c => !soMinhaArea || Gestao.envolvida(c, gestor.area));
  const minhas = pendentes(dados.casos);
  const cartoes = lista => lista.map(c => htmlCartaoCaso(c, dados)).join('');

  const coluna = s => {
    let lista = visiveis.filter(c => c.situacao === s.id);
    let antigos = '';
    if (s.id === 'concluido') {
      lista = lista.sort((a, b) => b.encerradoEm - a.encerradoEm);
      const resto = lista.slice(CONCLUIDOS_VISIVEIS);
      if (resto.length) antigos = `<details><summary>Mais ${resto.length}</summary>${cartoes(resto)}</details>`;
    }
    return `<div class="coluna ${lista.length ? '' : 'vazia'}" data-coluna="${s.id}">
      <h2>${s.nome} (${lista.length})</h2>
      ${cartoes(antigos ? lista.slice(0, CONCLUIDOS_VISIVEIS) : lista)}${antigos}</div>`;
  };

  el('quadro').innerHTML = !dados.casos.length
    ? `<div class="vazio"><p>Nenhum caso na sua região ainda. Um caso junta os relatos de um problema para as áreas decidirem o que fazer.</p>
        <p><button class="principal" data-acao="ir-relatos">Escolher um relato</button></p></div>`
    : `
    <div class="para-voce">
      <h2>Para você agora${minhas.length ? ` (${minhas.length})` : ''}</h2>
      ${minhas.length
        ? `<div class="fileira">${minhas.map(x => htmlCartaoCaso(x.caso, dados, x.tarefa.texto)).join('')}</div>`
        : '<p class="suave">Tudo em dia. Nenhum caso espera por você.</p>'}
    </div>
    <div class="quadro-topo">
      <h2>Todos os casos</h2>
      ${Gestao.ehCoordenacao(gestor) ? '' : `<label><input type="checkbox" id="soMinhaArea" ${soMinhaArea ? 'checked' : ''}> Só da minha área</label>`}
    </div>
    <div class="colunas">${Gestao.SITUACOES.map(coluna).join('')}</div>`;
}

/* ---------- Um caso ---------- */

const htmlBotao = (acao, texto, extra = '') => `<button data-acao="${acao}" ${extra}>${texto}</button>`;

// Um botão principal por vez: o próximo passo deste gestor, ou o que o
// caso está esperando dos outros
function htmlAgora(caso) {
  const tarefa = Gestao.tarefa(caso, gestor, hoje());
  const aberto = Gestao.estaAberto(caso);
  const participa = Gestao.participa(caso, gestor);
  const cuida = caso.areaResponsavel && htmlArea(caso.areaResponsavel);

  const texto = tarefa ? esc(tarefa.texto)
    : !aberto ? `Concluído em ${dataHora(caso.encerradoEm)}.`
      : cuida ? `${cuida} cuida deste caso. Use a conversa para combinar.`
        : caso.pedido ? `Esperando ${htmlArea(caso.pedido.paraArea)} aceitar.`
          : 'Nenhuma área assumiu ainda.';
  const botoes = [
    tarefa?.acao && htmlBotao(tarefa.acao, tarefa.botao, 'class="principal"'),
    tarefa?.acao === 'aceitar' && htmlBotao('recusar', 'Recusar'),
    ['iniciar', 'concluir'].includes(tarefa?.acao) && htmlBotao('plano', 'Mudar o plano'),
    aberto && !participa && htmlBotao('entrar', 'Participar deste caso', 'class="principal"')
  ].filter(Boolean).join('');
  return `<div class="cartao agora ${tarefa?.pendente ? 'alerta' : ''}"><b>${texto}</b>
    ${botoes ? `<div class="acoes">${botoes}</div>` : ''}</div>`;
}

function htmlOpinioes(caso) {
  const opina = Gestao.estaAberto(caso) && Gestao.participa(caso, gestor) && !Gestao.ehCoordenacao(gestor);
  const minha = caso.urgencias.find(u => u.area === gestor.area);
  const areas = [caso.areaResponsavel, caso.pedido?.paraArea, ...caso.areasApoio]
    .filter((a, i, lista) => a && lista.indexOf(a) === i);
  return `<div class="cartao"><h3>Quão urgente é?</h3>
    ${opina ? `<div class="acoes opinar">
      ${Object.entries(Gestao.NOMES_NIVEIS).map(([id, nome]) =>
        htmlBotao('urgencia', nome, `data-nivel="${id}" aria-pressed="${minha?.nivel === id}"`)).join('')}
      ${caso.riscoVida ? '' : htmlBotao('risco', '🔴 risco à vida', 'class="perigo"')}
    </div>` : ''}
    ${areas.map(area => {
      const u = caso.urgencias.find(x => x.area === area);
      return `<div class="linha"><span>${Gestao.buscarArea(area).emoji}</span><span>${esc(Gestao.nomeArea(area))}</span>
        ${u ? `<b>${Gestao.NOMES_NIVEIS[u.nivel]}</b>` : '<small class="suave">sem opinião</small>'}</div>`;
    }).join('')}
  </div>`;
}

// Só abre o Google Maps quando a pessoa toca
const linkComoChegar = ({ lat, lng }) =>
  `https://www.google.com/maps/dir/?api=1&amp;destination=${Number(lat)},${Number(lng)}`;

// Concluir e avisar também funcionam de dentro do caso
function htmlAcoesDoRelato(idRelato, dados) {
  const c = dados.checkins.find(x => x.id === idRelato);
  if (!c || !Gestao.cuidaDoRelato(c, gestor, dados.casos)) return '';
  return `${htmlComunicados(c, dados)}<div class="acoes">
    ${c.status === 'ativo' && dados.casos.find(x => x.id === casoAberto).relatos.length > 1
      ? `<button data-acao="concluir-relato" data-id="${c.id}">✓ Concluir só este</button>` : ''}
    <button data-acao="avisar" data-id="${c.id}">📢 Avisar moradores</button></div>`;
}

function htmlRelatosDoCaso(caso, dados) {
  return `<div class="cartao"><h3>Relatos (${caso.relatos.length})</h3>
    ${caso.relatos.map(r => `<div class="relato">
      <p>${categoria(r.copia.categoria).emoji} <b>${esc(categoria(r.copia.categoria).nome)}</b>
        <span class="selo selo-${r.ultimoStatus}">${Gestao.NOMES_STATUS[r.ultimoStatus]}</span></p>
      <p>${esc(r.copia.descricao)}</p>
      ${htmlFoto(dados.checkins.find(c => c.id === r.idRelato))}
      ${htmlAcoesDoRelato(r.idRelato, dados)}
      <a href="${linkComoChegar(r.copia)}" target="_blank" rel="noopener noreferrer">Como chegar</a>
    </div>`).join('')}
    <div class="acoes">${htmlBotao('ver-no-mapa', 'Ver no mapa')}</div>
  </div>`;
}

// O que se usa de vez em quando fica recolhido
function htmlMaisOpcoes(caso) {
  const responde = Gestao.responde(caso, gestor);
  const coord = Gestao.ehCoordenacao(gestor);
  if (!Gestao.participa(caso, gestor)) return '';
  if (!Gestao.estaAberto(caso)) {
    return responde && !caso.sugerirReabrir ? `<div class="acoes">${htmlBotao('reabrir', 'Reabrir caso')}</div>` : '';
  }
  const tarefa = Gestao.tarefa(caso, gestor, hoje())?.acao;
  const passarOutra = responde && !Gestao.semResponsavel(caso) && (coord || !caso.pedido);
  const botoes = [
    foraDoCaso(caso).length && htmlBotao('chamar', 'Chamar outra área'),
    passarOutra && htmlBotao('passar', coord ? 'Trocar responsável' : 'Passar para outra área'),
    coord && caso.areaResponsavel && htmlBotao('plano', 'Definir o plano'),
    responde && caso.areaResponsavel && tarefa !== 'concluir' && htmlBotao('concluir', 'Concluir agora'),
    responde && caso.situacao !== 'debater' && htmlBotao('debater', 'Voltar para o debate'),
    responde && caso.riscoVida && htmlBotao('sem-risco', 'Retirar risco à vida'),
    ...caso.areasApoio
      .filter(a => responde || a === gestor.area)
      .map(a => htmlBotao('tirar-apoio', a === gestor.area ? 'Sair do caso' : `Tirar ${esc(Gestao.nomeArea(a))}`, `data-area="${a}"`)),
    ...(responde && caso.relatos.length > 1 ? caso.relatos : [])
      .map(r => htmlBotao('tirar-relato', `Tirar relato: ${esc(categoria(r.copia.categoria).nome)}`, `data-relato="${r.idRelato}"`))
  ].filter(Boolean);
  return botoes.length ? `<details class="cartao" id="maisOpcoes" ${maisAberto ? 'open' : ''}>
    <summary>Mais opções</summary><div class="acoes">${botoes.join('')}</div></details>` : '';
}

const foraDoCaso = caso => AREAS.map(a => a.id)
  .filter(a => a !== caso.areaResponsavel && a !== caso.pedido?.paraArea && !caso.areasApoio.includes(a));

function renderCaso(caso, dados) {
  const decisao = Gestao.ultimaDecisao(dados.mensagens, caso.id);
  const passo = caso.proximoPasso;
  const etapa = Gestao.SITUACOES.findIndex(s => s.id === caso.situacao);

  el('casoInfo').innerHTML = `
    <button class="link" data-acao="voltar-quadro">← Todos os casos</button>
    <h2>#${caso.id} ${esc(caso.titulo)}</h2>
    ${caso.riscoVida ? '<span class="selo selo-risco">RISCO À VIDA</span>' : ''}
    <ol class="etapas">${Gestao.SITUACOES.map((s, i) =>
      `<li class="${i <= etapa ? 'feita' : ''}" ${i === etapa ? 'aria-current="step"' : ''}>${s.nome}</li>`).join('')}</ol>
    ${htmlAgora(caso)}
    <a class="link so-celular" href="#conversaCaso">💬 Ir para a conversa</a>
    ${passo || decisao || caso.prioridade ? `<div class="cartao resumo"><h3>Plano</h3><dl>
      <dt>Responsável</dt><dd>${caso.areaResponsavel ? htmlArea(caso.areaResponsavel) : 'ninguém ainda'}</dd>
      ${caso.prioridade ? `<dt>Prioridade</dt><dd>${Gestao.NOMES_NIVEIS[caso.prioridade]}</dd>` : ''}
      ${passo ? `<dt>O que será feito</dt><dd>${esc(passo.texto)}<br>
        <small>${htmlArea(passo.area)}, <span class="${Gestao.atrasado(caso, hoje()) ? 'atrasado' : ''}">até ${dataCurta(passo.ate)}</span></small></dd>` : ''}
      ${decisao ? `<dt>Última decisão</dt><dd id="ultimaDecisao">${esc(decisao.texto)}</dd>` : ''}
    </dl></div>` : ''}
    ${htmlOpinioes(caso)}
    ${htmlRelatosDoCaso(caso, dados)}
    ${htmlMaisOpcoes(caso)}`;
}

function dialogoPlano(id, _, caso) {
  const opinioes = caso.urgencias
    .map(u => `${Gestao.nomeArea(u.area)}: ${Gestao.NOMES_NIVEIS[u.nivel]}`).join(' · ');
  const passo = caso.proximoPasso;
  return pedir('Combinar o plano',
    campoTexto('texto', 'O que será feito?', passo?.texto) +
      campoLista('area', 'Quem faz?', opcoesAreas([caso.areaResponsavel, ...caso.areasApoio].filter(Boolean)), passo?.area) +
      `<label>Até quando?<input type="date" name="ate" min="${hoje()}" value="${esc(passo?.ate || '')}"></label>` +
      campoLista('prioridade', 'Prioridade', opcoesNiveis, caso.prioridade || Gestao.sugerirPrioridade(caso) || 'media') +
      (opinioes ? `<p class="suave">Opinião das áreas: ${esc(opinioes)}</p>` : ''),
    'Salvar plano', f => agirNoCaso(id, c => Gestao.combinarPlano(c, gestor, Object.fromEntries(f), hoje())));
}

// Ações do painel do caso. Cada uma devolve o erro (texto) ou nada.
const ACOES_CASO = {
  aceitar: id => agirNoCaso(id, c => Gestao.responderPedido(c, gestor, true)),
  recusar: id => pedir('Recusar o caso', campoTexto('motivo', 'Por que sua área não pode assumir?'), 'Recusar',
    f => agirNoCaso(id, c => Gestao.responderPedido(c, gestor, false, f.get('motivo')))),
  oferecer: id => agirNoCaso(id, c => Gestao.oferecer(c, gestor)),
  passar: (id, _, caso) => pedir(Gestao.ehCoordenacao(gestor) ? 'Quem vai cuidar deste caso?' : 'Passar para outra área',
    campoLista('area', 'Área', opcoesAreas(AREAS.map(a => a.id).filter(a => a !== caso.areaResponsavel))) +
      (Gestao.ehCoordenacao(gestor) ? '<p>A escolha da Coordenação vale na hora.</p>' : '<p>Sua área continua responsável até a outra aceitar.</p>'),
    'Confirmar', f => agirNoCaso(id, c => Gestao.pedirResponsavel(c, gestor, f.get('area'), agora()))),
  plano: dialogoPlano,
  iniciar: id => agirNoCaso(id, c => Gestao.mover(c, gestor, 'execucao')),
  debater: id => agirNoCaso(id, c => Gestao.mover(c, gestor, 'debater')),
  reabrir: id => agirNoCaso(id, (c, todos) => Gestao.reabrir(c, gestor, todos)),
  concluir: (id, _, caso) => {
    const ativos = caso.relatos.filter(r => r.ultimoStatus === 'ativo').length;
    const votando = caso.relatos.some(r => r.ultimoStatus === 'em_avaliacao');
    pedir('Concluir caso', `<p>${ativos === 0 ? 'Nenhum relato confirmado será alterado'
      : ativos === 1 ? '1 relato confirmado será marcado como resolvido' : `${ativos} relatos confirmados serão marcados como resolvidos`} no app do cidadão.${votando ? ' Os que estão em avaliação seguem na votação dos moradores.' : ''} Não dá para desfazer.</p>${ativos ? campoComunicado('Mensagem aos moradores (opcional)') : ''}`,
      '✓ Concluir', f => concluirCaso(id, f.get('comunicado')));
  },
  urgencia: (id, botao) => agirNoCaso(id, c => Gestao.marcarUrgencia(c, gestor, botao.dataset.nivel, agora())),
  risco: id => agirNoCaso(id, c => Gestao.marcarRisco(c, gestor, true)),
  'sem-risco': id => pedir('Retirar risco à vida', campoTexto('motivo', 'O que mudou?'), 'Retirar',
    f => agirNoCaso(id, c => Gestao.marcarRisco(c, gestor, false, f.get('motivo')))),
  entrar: id => agirNoCaso(id, c => Gestao.chamarArea(c, gestor, gestor.area)),
  chamar: (id, _, caso) => pedir('Chamar outra área', campoLista('area', 'Área', opcoesAreas(foraDoCaso(caso))),
    'Chamar', f => agirNoCaso(id, c => Gestao.chamarArea(c, gestor, f.get('area')))),
  'tirar-apoio': (id, botao) => agirNoCaso(id, c => Gestao.tirarApoio(c, gestor, botao.dataset.area)),
  'tirar-relato': (id, botao) => agirNoCaso(id, c => Gestao.tirarRelato(c, gestor, Number(botao.dataset.relato))),
  'ver-no-mapa': (id, _, caso) => {
    selecionados = caso.relatos.map(r => r.idRelato);
    trocarTela('relatos');
    const { lat, lng } = caso.relatos[0].copia;
    mapa?.setView([lat, lng], 17);
  }
};

/* ---------- Conversas ---------- */

// O campo de texto só é recriado ao trocar de canal, de pessoa ou de
// permissão: assim ninguém perde o que está digitando.
function renderConversa(caixa, canal, titulo, dados) {
  const pode = Gestao.podeEscrever(canal, gestor, dados.casos);
  const caso = canal.startsWith('caso:') && dados.casos.find(c => c.id === Number(canal.slice(5)));
  const decide = Boolean(caso) && Gestao.estaAberto(caso) && Gestao.responde(caso, gestor);
  const estado = [canal, gestor.id, pode, decide].join('|');

  if (caixa.dataset.estado !== estado) {
    caixa.dataset.estado = estado;
    caixa.dataset.canal = canal;
    caixa.innerHTML = `
      <div class="conversa-topo"></div>
      <div class="mensagens" tabindex="0" aria-label="Mensagens"></div>
      ${pode ? `<form class="compor">
        <textarea name="texto" rows="2" aria-label="Mensagem" placeholder="Escreva aqui. Use #3 para citar o caso 3."></textarea>
        <div class="acoes">
          <button type="submit" class="principal">Enviar</button>
          ${decide ? '<button type="submit" name="tipo" value="decisao" title="Fica em destaque no plano do caso">Registrar decisão</button>' : ''}
          <button type="button" class="simular" data-acao="simular" title="Só para demonstração">🧪 Simular</button>
        </div>
      </form>` : '<p class="compor suave">Para escrever, toque em "Participar deste caso".</p>'}`;
  }

  caixa.querySelector('.conversa-topo').textContent = titulo;

  const lista = caixa.querySelector('.mensagens');
  const html = dados.mensagens.filter(m => m.canal === canal).map(m => htmlMensagem(m, dados.casos)).join('') ||
    '<p class="vazio">Nenhuma mensagem ainda.</p>';
  if (lista.dataset.html !== html) {
    const noFim = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 60;
    lista.innerHTML = html;
    lista.dataset.html = html;
    if (noFim) lista.scrollTop = lista.scrollHeight;
  }
}

// "#3" vira um atalho para o caso 3, se ele for da região
function htmlTexto(texto, casos) {
  return texto.split(/(#\d+)/).map(parte => {
    const caso = /^#\d+$/.test(parte) && casos.find(c => c.id === Number(parte.slice(1)));
    return caso
      ? `<button class="link" data-acao="ver-caso" data-id="${caso.id}" title="${esc(caso.titulo)}">${parte}</button>`
      : esc(parte);
  }).join('');
}

function htmlMensagem(m, casos) {
  if (m.tipo === 'sistema') {
    return `<div class="mensagem sistema">${dataHora(m.em)} · ${esc(m.texto)}</div>`;
  }
  const autor = pessoaDoId(m.idGestor);
  const area = Gestao.buscarArea(autor?.area) || Gestao.COORDENACAO;
  return `
    <div class="mensagem ${m.tipo === 'decisao' && !m.apagada ? 'decisao' : ''}" style="--cor:${area.cor}">
      <div class="cabeca">${area.emoji} <b>${esc(autor?.nome || 'Gestor')}</b> · ${esc(area.nome)} · ${dataHora(m.em)}
        ${m.idGestor === gestor.id && !m.apagada ? `<button class="link" data-acao="apagar-mensagem" data-id="${m.id}">apagar</button>` : ''}</div>
      ${m.apagada ? '<p class="suave">mensagem apagada</p>'
        : `<p>${m.tipo === 'decisao' ? '<b>✅ DECISÃO: </b>' : ''}${htmlTexto(m.texto, casos)}</p>`}
    </div>`;
}

const meusCasos = casos => Gestao.ordenar(casos.filter(c => Gestao.estaAberto(c) && Gestao.participa(c, gestor)));

const tituloCanal = canal => (canal === Gestao.canalGeral(gestor)
  ? `Todas as áreas da região de ${Gestao.nomeRegiao(gestor.regiao)}`
  : `Só ${Gestao.nomeArea(gestor.area)}, região de ${Gestao.nomeRegiao(gestor.regiao)}`);

function renderCanais(dados) {
  const item = (canal, nome, atributos) => {
    const novas = Gestao.naoLidas(dados.mensagens, dados.leituras, gestor, canal);
    return `<button ${atributos} class="${canal === canalAberto ? 'ativo' : ''}">
      <span>${esc(nome)}</span>${novas ? `<span class="contador">${novas}</span>` : ''}</button>`;
  };
  const canal = (id, nome) => item(id, nome, `data-acao="canal" data-canal="${id}"`);
  const interno = Gestao.canalInterno(gestor);
  const casos = meusCasos(dados.casos);
  el('canais').innerHTML = `
    <h2>Região de ${esc(Gestao.nomeRegiao(gestor.regiao))}</h2>
    ${canal(Gestao.canalGeral(gestor), 'Todas as áreas')}
    ${interno ? canal(interno, `Só ${Gestao.nomeArea(gestor.area)}`) : ''}
    ${casos.length ? `<h2>Conversas dos casos</h2>${casos.map(c =>
      item(Gestao.canalDoCaso(c.id), `#${c.id} ${c.titulo}`, `data-acao="ver-caso" data-id="${c.id}"`)).join('')}` : ''}`;
}

/* ---------- Navegação e renderização ---------- */

function canalNaTela() {
  if (telaAtual === 'conversas') return canalAberto;
  if (telaAtual === 'casos' && casoAberto) return Gestao.canalDoCaso(casoAberto);
  return null;
}

// Marca como lido o canal que está na tela
function marcarLido(dados) {
  const canal = canalNaTela();
  if (!canal || document.hidden) return;
  const ultima = dados.mensagens.filter(m => m.canal === canal).at(-1);
  const chave = Gestao.chaveLeitura(gestor, canal);
  if (!ultima || dados.leituras[chave] >= ultima.id) return;
  dados.leituras[chave] = ultima.id;
  gravar({ leituras: dados.leituras });
}

const htmlPessoa = () =>
  `${Gestao.buscarArea(gestor.area).emoji} ${esc(gestor.nome)}<span class="so-largo"> · ${esc(Gestao.nomeArea(gestor.area))}</span>`;

function renderTudo() {
  if (!gestor) return;
  const dados = lerDaRegiao();

  if (casoAberto && !dados.casos.some(c => c.id === casoAberto)) casoAberto = null;
  marcarLido(dados);

  el('avisoSemDados').hidden = ler().checkins.length > 0;
  el('btnTrocarGestor').innerHTML =
    `${htmlPessoa()}<small> · ${esc(Gestao.nomeRegiao(gestor.regiao))}</small>`;

  const canais = [Gestao.canalGeral(gestor), Gestao.canalInterno(gestor),
    ...meusCasos(dados.casos).map(c => Gestao.canalDoCaso(c.id))].filter(Boolean);
  const novas = canais.reduce((s, canal) => s + Gestao.naoLidas(dados.mensagens, dados.leituras, gestor, canal), 0);
  contador('contadorRelatos', dados.checkins.filter(c =>
    c.status === 'ativo' && Gestao.areaDaCategoria(c.categoria) === gestor.area).length);
  contador('contadorCasos', pendentes(dados.casos).length);
  contador('contadorConversas', novas);

  if (telaAtual === 'relatos') renderRelatos(dados);
  if (telaAtual === 'casos') {
    const caso = dados.casos.find(c => c.id === casoAberto);
    el('quadro').hidden = Boolean(caso);
    el('caso').hidden = !caso;
    if (caso) {
      renderCaso(caso, dados);
      renderConversa(el('conversaCaso'), Gestao.canalDoCaso(caso.id), 'Conversa do caso', dados);
    } else {
      renderQuadro(dados);
    }
  }
  if (telaAtual === 'conversas') {
    renderCanais(dados);
    renderConversa(el('conversaCanal'), canalAberto, tituloCanal(canalAberto), dados);
  }
}

function contador(id, n) {
  el(id).textContent = n;
  el(id).hidden = n === 0;
}

function trocarTela(tela) {
  telaAtual = tela;
  document.querySelectorAll('.tela').forEach(t => t.classList.toggle('ativa', t.id === `tela-${tela}`));
  document.querySelectorAll('.abas button').forEach(b => b.classList.toggle('ativa', b.dataset.tela === tela));
  if (tela === 'relatos') mapa?.invalidateSize();
  renderTudo();
}

function verCaso(id) {
  if (id !== casoAberto) maisAberto = false;
  casoAberto = id;
  trocarTela('casos');
}

function atualizar() {
  atualizarSozinho();
  renderTudo();
}

/* ---------- Entrada (demonstração) ---------- */

// Sugere a região com mais relatos salvos neste navegador
function regiaoComMaisRelatos({ casos, checkins }) {
  const total = {};
  [...checkins, ...casos.flatMap(c => c.relatos.map(r => r.copia))].forEach(ponto => {
    const id = Gestao.regiaoDe(ponto);
    total[id] = (total[id] || 0) + 1;
  });
  return Object.keys(total).sort((a, b) => total[b] - total[a])[0] || 'df';
}

function escolherGestor() {
  el('escolhaRegiao').value = gestor?.regiao || regiaoComMaisRelatos(ler());
  el('listaGestores').innerHTML = [...AREAS, Gestao.COORDENACAO].map(area => `
    <div class="grupo-gestores"><span>${area.emoji} ${esc(area.nome)}</span>
      ${PESSOAS.filter(p => p.area === area.id).map(p => `<button data-gestor="${p.id}">${esc(p.nome)}</button>`).join('')}
    </div>`).join('');
  el('entrada').showModal();
}

// id: 'mg:g5'
function entrar(id) {
  const [regiao] = String(id).split(':');
  const pessoa = pessoaDoId(id);
  if (!pessoa || !Gestao.nomeRegiao(regiao)) return escolherGestor();
  gestor = criarGestor(regiao, pessoa);
  sessionStorage.setItem(SESSAO_GESTOR, id);
  soMinhaArea = false;
  selecionados = null;
  mapaEnquadrado = false;
  statusRelatos = 'ativo';
  verAntigos = false;
  // Começa pelo que é da área do gestor
  const outras = AREAS.filter(a => a.id !== gestor.area);
  el('filtroArea').innerHTML = [
    ...(Gestao.ehCoordenacao(gestor) ? [] : [[gestor.area, 'Minha área']]), ['todas', 'Todas as áreas'],
    ...outras.map(a => [a.id, a.nome]), ['outros', 'Coisas boas e medições']
  ].map(([id, nome]) => `<option value="${id}">${esc(nome)}</option>`).join('');
  canalAberto = Gestao.canalGeral(gestor);
  if (el('entrada').open) el('entrada').close();
  atualizar();
}

/* ---------- Eventos ---------- */

const ACOES = {
  'limpar-selecao': () => { selecionados = null; renderTudo(); },
  'abrir-caso': botao => dialogoAbrirCaso(Number(botao.dataset.id)),
  'concluir-relato': botao => dialogoConcluirRelato(Number(botao.dataset.id)),
  avisar: botao => dialogoAvisar(Number(botao.dataset.id)),
  'apagar-comunicado': botao => {
    const res = Comunicados.apagar(ler().comunicados, Number(botao.dataset.id), gestor);
    if (res.erro) return mostrarToast(res.erro);
    gravar({ comunicados: res.lista });
    renderTudo();
  },
  'aba-relatos': botao => { statusRelatos = botao.dataset.status; selecionados = null; verAntigos = false; renderTudo(); },
  'ver-antigos': () => { verAntigos = !verAntigos; renderTudo(); },
  'todas-areas': () => { el('filtroArea').value = 'todas'; renderTudo(); },
  'ver-ponto': botao => {
    const relato = ler().checkins.find(c => c.id === Number(botao.dataset.id));
    if (!relato || !mapa) return;
    mapa.setView([relato.lat, relato.lng], 17);
    el('mapa').scrollIntoView({ block: 'nearest' });
  },
  'ir-relatos': () => trocarTela('relatos'),
  'ver-caso': botao => verCaso(Number(botao.dataset.id)),
  'voltar-quadro': () => { casoAberto = null; renderTudo(); },
  canal: botao => { canalAberto = botao.dataset.canal; renderTudo(); },
  'apagar-mensagem': botao => {
    gravar({ mensagens: Gestao.apagarMensagem(ler().mensagens, Number(botao.dataset.id), gestor) });
    renderTudo();
  },
  simular: botao => {
    const { canal } = botao.closest('.conversa').dataset;
    if (canal.startsWith('caso:')) simularRespostas(Number(canal.slice(5)));
    else simularRespostaNoCanal(canal);
  }
};

function registrarEventos() {
  document.querySelectorAll('.abas button').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.tela === 'casos') casoAberto = null;
    trocarTela(b.dataset.tela);
  }));

  document.querySelector('main').addEventListener('click', e => {
    const botao = e.target.closest('[data-acao]');
    if (!botao) return;
    const { acao } = botao.dataset;
    if (ACOES[acao]) return ACOES[acao](botao);
    const caso = lerDaRegiao().casos.find(c => c.id === casoAberto);
    const erro = caso && ACOES_CASO[acao]?.(caso.id, botao, caso);
    if (erro) mostrarToast(erro);
  });

  document.querySelector('main').addEventListener('change', e => {
    if (e.target.id === 'soMinhaArea') soMinhaArea = e.target.checked;
    else if (e.target.id === 'filtroArea') selecionados = null;
    else return;
    renderTudo();
  });

  document.querySelector('main').addEventListener('submit', e => {
    if (!e.target.matches('.compor')) return;
    e.preventDefault();
    const form = e.target;
    const enviou = enviarMensagem(form.closest('.conversa').dataset.canal, form.elements.texto.value, {
      tipo: e.submitter?.value || 'mensagem'
    });
    if (enviou) form.reset();
  });

  // No computador, Enter envia e Shift+Enter pula linha
  document.querySelector('main').addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || !e.target.matches('.compor textarea')) return;
    if (!matchMedia('(pointer: fine)').matches) return;
    e.preventDefault();
    e.target.form.requestSubmit();
  });

  // "toggle" não sobe na página, por isso a captura
  document.querySelector('main').addEventListener('toggle', e => {
    if (e.target.id === 'maisOpcoes') maisAberto = e.target.open;
  }, true);

  el('formDialogo').addEventListener('submit', e => {
    e.preventDefault();
    const erro = aoConfirmarDialogo(new FormData(e.target));
    if (erro) el('dialogoErro').textContent = erro;
    else el('dialogo').close();
  });
  el('dialogoCampos').addEventListener('click', e => {
    if (e.target.matches('[data-frase]')) el('formDialogo').elements.comunicado.value = e.target.textContent;
  });
  el('dialogoCampos').addEventListener('change', e => {
    if (e.target.name === 'caso' && el('novoCaso')) el('novoCaso').hidden = e.target.value !== '';
  });
  el('dialogoCancelar').addEventListener('click', () => el('dialogo').close());

  el('btnTrocarGestor').addEventListener('click', escolherGestor);
  el('listaGestores').addEventListener('click', e => {
    const botao = e.target.closest('[data-gestor]');
    if (botao) entrar(`${el('escolhaRegiao').value}:${botao.dataset.gestor}`);
  });
  // Sem gestor escolhido não há o que mostrar: Esc não fecha
  el('entrada').addEventListener('cancel', e => { if (!gestor) e.preventDefault(); });
  el('entrada').addEventListener('close', () => { if (!gestor) escolherGestor(); });

  // Outra janela gravou. Uma ação grava várias chaves, uma por vez: espera
  // todas chegarem, para não misturar relatos novos com casos antigos.
  let espera;
  window.addEventListener('storage', () => {
    clearTimeout(espera);
    espera = setTimeout(atualizar, 250);
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) atualizar(); });
  setInterval(atualizar, 60000);
}

// Dados salvos antes das regiões. Rodar de novo não muda nada.
function migrar() {
  const antes = ler();
  const { casos, mensagens, leituras } = Gestao.migrarRegioes(antes, regiaoComMaisRelatos(antes));
  if (casos.length || mensagens.length) gravar({ casos, mensagens, leituras });
}

function iniciar() {
  migrar();
  el('escolhaRegiao').innerHTML = [...REGIOES].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    .map(r => `<option value="${r.id}">${esc(r.nome)}</option>`).join('');
  registrarEventos();
  iniciarMapa();
  entrar(sessionStorage.getItem(SESSAO_GESTOR));
}

document.addEventListener('DOMContentLoaded', iniciar);
