/* =========================================================
   BugCity – lógica do aplicativo
   ITEC Scholars · Desafio 3

   Os dados ficam salvos no localStorage do navegador.
   Não existe servidor (ainda!): cada aparelho vê apenas
   os próprios check-ins e os exemplos gerados.
   ========================================================= */

const STORAGE_CHECKINS = 'bugcity_checkins';
const STORAGE_USUARIO = 'bugcity_usuario';
const STORAGE_CHECKINS_AUTORAIS = 'bugcity_checkins_autorais';
const STORAGE_CHECKINS_CONFIRMADOS = 'bugcity_checkins_confirmados';
const STORAGE_CHECKINS_DESCONFIRMADOS = 'bugcity_checkins_desconfirmados';
const STORAGE_CHECKINS_GONE = 'bugcity_checkins_gone';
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

let checkinsConfirmados = [];
let checkinsDesconfirmados = [];

let checkinsGone = [];

const STORAGE_TEMA = 'bugcity_tema';
const TEMA_PADRAO = { itec: '#FFFFFF', scholars: '#FFFFFF' };

/* ---------- Armazenamento ---------- */

function carregarDados() {
  checkins = JSON.parse(localStorage.getItem(STORAGE_CHECKINS)) || [];
  checkinsAutorais = JSON.parse(localStorage.getItem(STORAGE_CHECKINS_AUTORAIS)) || [];
  checkinsConfirmados = JSON.parse(localStorage.getItem(STORAGE_CHECKINS_CONFIRMADOS)) || [];
  checkinsDesconfirmados = JSON.parse(localStorage.getItem(STORAGE_CHECKINS_DESCONFIRMADOS)) || [];
  checkinsGone = JSON.parse(localStorage.getItem(STORAGE_CHECKINS_GONE)) || [];
  usuario = JSON.parse(localStorage.getItem(STORAGE_USUARIO)) || {
    id: 1234567890,
    nome: 'Sensor anônimo',
    pontos: 0,
    checkins: 0,
    fotos: 0,
    confirmacoes: 0,
    alertaFoiEmbora: 0,
    porCategoria: {},
    conquistas: []
  };
  //console.log(checkinsAutorais);
}

function salvarDados() {
  try {
    localStorage.setItem(STORAGE_CHECKINS, JSON.stringify(checkins));
    localStorage.setItem(STORAGE_CHECKINS_AUTORAIS, JSON.stringify(checkinsAutorais));
    localStorage.setItem(STORAGE_CHECKINS_CONFIRMADOS, JSON.stringify(checkinsConfirmados));
    localStorage.setItem(STORAGE_CHECKINS_DESCONFIRMADOS, JSON.stringify(checkinsDesconfirmados));
    localStorage.setItem(STORAGE_CHECKINS_GONE, JSON.stringify(checkinsGone));
    localStorage.setItem(STORAGE_USUARIO, JSON.stringify(usuario));
  } catch (erro) {
    console.log('Erro ao salvar', erro);
  }
}

/* ---------- Utilidades ---------- */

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
  return cat.medicao.unidade ? `${c.valor} ${cat.medicao.unidade}` : c.valor;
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

function mostrarToast(texto) {
  const toast = document.getElementById('toast');
  toast.textContent = texto;
  toast.classList.add('visivel');
  setTimeout(() => toast.classList.remove('visivel'), 2500);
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
    navigator.geolocation.getCurrentPosition(
      pos => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      erro => {
        console.warn('Sem GPS, usando posição padrão', erro);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });
}

/* ---------- Mapa ---------- */

function iniciarMapa(centro) {
  mapa = L.map('mapa', { zoomControl: false }).setView([centro.lat, centro.lng], 15);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap'
  }).addTo(mapa);
  camadaMarcadores = L.layerGroup().addTo(mapa);
}

function criarIcone(categoria) {
  return L.divIcon({
    className: 'marcador',
    html: htmlIcone(categoria),
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -16]
  });
}


function renderMapa() {
  camadaMarcadores.clearLayers();

  // ETAPA 1: agrupar check-ins pela coordenada
  const grupos = {};
  // Aumentei a área de margem de erro das coordenadas, melhorando a UI
  const precisao = 4; // casas decimais para agrupar (0.0001° ≈ 11 m)
  checkins.forEach(c => {
    const chave = `${c.lat.toFixed(precisao)},${c.lng.toFixed(precisao)}`;
    if (!grupos[chave]) {      // ainda não existe → undefined → !undefined é true
      grupos[chave] = [];
    }
    grupos[chave].push(c);
  });

  // ETAPA 2: um marcador por grupo
  Object.values(grupos).forEach(lista => {
    const primeiro = lista[0];

    if (lista.length === 1) {
      // Caso normal: mesmo comportamento de antes
      const cat = buscarCategoria(primeiro.categoria);
      L.marker([primeiro.lat, primeiro.lng], { icon: criarIcone(cat) })
        .bindPopup(htmlPopup(primeiro))
        .addTo(camadaMarcadores);

    } else {
  // Caso grupo: ícone com número + popup com todos (ordem invertida)
      L.marker([primeiro.lat, primeiro.lng], { icon: criarIconeGrupo(lista.length) })
        .bindPopup(`<div class="lista-grupo">${lista.slice().reverse().map(c => htmlItemGrupo(c)).join('<hr>')}</div>`, { maxHeight: 250 })
        .addTo(camadaMarcadores);
    }
  });
}

// Monta o texto do popup de UM check-in
// (é o mesmo conteúdo que antes ficava dentro do bindPopup)
function htmlPopup(c) {
  const cat = buscarCategoria(c.categoria);
  const foto = c.foto ? `<img src="${c.foto}" class="popup-foto"><br>` : '';
  const medicao = textoMedicao(c) ? `<b>📏 ${textoMedicao(c)}</b><br>` : '';

  return `
    <strong>${cat.nome}</strong><br>
    ${medicao}
    ${c.descricao}<br>
    ${foto}
    <small>por ${c.autor} · ${c.confirmacoes} confirmações</small>
  `;
  // <small>por ${c.autor} · ${c.alertaFoiEmbora} confirmações</small>
}

// Um item da lista do grupo: ícone da categoria + conteúdo do popup
function htmlItemGrupo(c) {
  const cat = buscarCategoria(c.categoria);
  return `
    <div class="item-grupo">
      ${htmlIcone(cat)}
      <div class="item-grupo-texto">${htmlPopup(c)}</div>
    </div>
  `;
}

// Cria o ícone redondo com a quantidade de check-ins do grupo
// (mesma estrutura da criarIcone, trocando a classe e o html)
function criarIconeGrupo(quantidade) {
  return L.divIcon({
    className: 'marcador-grupo',
    html: `<div class="grupo">${quantidade}</div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -16]
  });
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

function renderLista() {
  const lista = document.getElementById('listaCheckins');
  const filtro = document.getElementById('filtroCategoria').value;
  const aqui = posicaoUsada();

  const proximos = [...checkins].reverse()
    .map(c => ({ ...c, distancia: distanciaKm(aqui, c) }))
    .filter(c => c.distancia <= RAIO_KM)
    .filter(c => filtro === 'todas' || c.categoria === filtro)
    .sort((a, b) => a.distancia - b.distancia);

  if (proximos.length === 0) {
    lista.innerHTML = '<li class="vazio">Nenhum problema encontrado por aqui.</li>';
    return;
  }

  const coresGravidade = { 1: '#F9A825', 2: '#EF6C00', 3: '#C62828' };

  lista.innerHTML = proximos.map(c => {
    const cat = buscarCategoria(c.categoria);
    return `
      <li class="item ${c.alertaFoiEmbora >= 2 ? 'item-alerta' : ''}">
        ${htmlIcone(cat, 'icone-cat item-icone')}
        <div class="item-texto">
          <div class="item-titulo">
            <span class="ponto-gravidade" style="background:${coresGravidade[c.gravidade]}"></span>
            ${cat.nome}
          </div>
          ${textoMedicao(c) ? `<p class="item-medicao">📏 ${textoMedicao(c)}</p>` : ''}
          <p>${c.descricao}</p>
          <small>${c.distancia.toFixed(2)} km · ${c.data} · ${c.autor}</small>
          ${c.foto ? `<img src="${c.foto}" class="item-foto">` : ''}
        </div>
        <button 
    class="btn-confirmar" 
    data-id="${c.id}"
    style="background-color: ${
        checkinsConfirmados.includes(c.id) && 
        !checkinsDesconfirmados.includes(c.id)
            ? '#a3d9a5'
            : '#eaf4ea'
    }"
>
    👍 ${c.confirmacoes}
</button>
        <button class="btn-alertaFoiEmbora" data-id="${c.id}"
        style="background-color: ${
        checkinsGone.includes(c.id)
            ? '#ff464681'
            : '#f5eded'
    }">❌ ${c.alertaFoiEmbora}</button>
        
         ${c.idUsuario === usuario.id ? `
        <div class="acoes-checkin ${c.alertaFoiEmbora >= 2 ? 'acoes-com-aviso' : ''}">
            <button class="btn-opcoes" data-id="${c.id}">⋯</button>
            <div class="menu-opcoes">
                <button class="btn-editar" data-id="${c.id}">✏️</button>
                <button class="btn-apagar" data-id="${c.id}">🗑️</button>
            </div>
        </div>
    ` : ''}

        ${c.alertaFoiEmbora >= 2 ? `<p class="aviso-alerta">⚠️ Muitos usuários indicaram que este alerta não existe mais.</p>` : ''}
      </li>`;
  }).join('');
  //console.log('checkindConfirmados = ' + checkinsConfirmados)
  //console.log('checkindDesconfirmados = ' + checkinsDesconfirmados)
}

function confirmarCheckin(id, desconfirmar = false, xp = true) {
  const c = checkins.find(item => item.id === id);
  if (!c) return;
  if (desconfirmar) {
    c.confirmacoes--;
    usuario.confirmacoes--;
    // Descontar xp se cancelar o like?
    //usuario.pontos -= 2;
  } else {
    c.confirmacoes++;
    usuario.confirmacoes++;

    checkinsDesconfirmados = checkinsDesconfirmados.filter(item => item !== id);

    if (xp === true) {
      usuario.pontos += 2;
      mostrarToast('Bug confirmado! +2 XP');
    }

    // Remove o ❌
    if (checkinsGone.includes(id)) {
      checkinsGone = checkinsGone.filter(item => item !== id);
      c.alertaFoiEmbora--;
    }
  }
  verificarConquistas();
  salvarDados();
  renderLista();
  renderMapa();
  atualizarPerfil();
}

function checkinIsGone(id, isGone = true){
  const c = checkins.find(item => item.id === id);
  if (!c) return;
  if (isGone) {
    c.alertaFoiEmbora++;
    usuario.alertaFoiEmbora++;
    mostrarToast('Bug foi embora!');

    // Remove a confirmação
    if (checkinsConfirmados.includes(id) && !checkinsDesconfirmados.includes(id)) {
      c.confirmacoes--;
      checkinsDesconfirmados.push(id)
    }

  } else {
    c.alertaFoiEmbora--;
    usuario.alertaFoiEmbora--;
    mostrarToast('Bug pode estar lá!');
  }
  verificarConquistas();
  salvarDados();
  renderLista();
  renderMapa();
  atualizarPerfil();
}

function editarCheckin(id) {
  const c = checkins.find(item => item.id === id);
  if (!c) return;
  abrirModalEdicao(c);
}

function apagarCheckin(id){
  const c = checkins.find(item => item.id === id);
  if (!c) return;
  checkins = checkins.filter(item =>( item.id !== id));
  mostrarToast("Check-in apagado!")
  verificarConquistas();
  salvarDados();
  renderLista();
  renderMapa();
  atualizarPerfil();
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

  checkins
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
  const idx = nivelAtual(usuario.pontos);
  const atual = NIVEIS[idx];
  const proximo = NIVEIS[idx + 1];

  // If verifica se existe um próximo nível, caso não exista, mostra a mensagem de nível máximo e barra cheia.
  if (proximo === undefined) {
    document.getElementById('proximoNivel').textContent = 'Você atingiu o nível máximo!';
    document.getElementById('barraNivel').style.width = '100%';
  } else {
    const pct = (usuario.pontos - atual.min) / (proximo.min - atual.min) * 100;
    document.getElementById('barraNivel').style.width = pct + '%';
    document.getElementById('proximoNivel').textContent =
      `Faltam ${proximo.min - usuario.pontos} XP para ${proximo.nome}`;
  }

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
};;

    reader.readAsDataURL(arquivo);
});

  document.getElementById('pontosTopo').textContent = usuario.pontos + ' XP';
  document.getElementById('pontosPerfil').textContent = usuario.pontos + ' XP';
  document.getElementById('nivelUsuario').textContent = atual.nome;
  document.getElementById('nomeUsuario').value = usuario.nome;

  document.getElementById('statCheckins').textContent = usuario.checkins;
  document.getElementById('statFotos').textContent = usuario.fotos;
  document.getElementById('statConfirmacoes').textContent = usuario.confirmacoes;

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

  const categoria = CATEGORIAS.find(c => c.id === checkin.categoria);

  campoCategoria.add(
    new Option(
      `${categoria.emoji} ${categoria.nome}`,
      checkin.categoria
    )
  );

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
  const btnRemoverFoto = document.getElementById('btnRemoverFotoEdicao');

  campoFoto.value = '';

  if (checkin.foto) {
    previewFoto.src = checkin.foto.startsWith('data:')
      ? checkin.foto
      : `data:image/jpeg;base64,${checkin.foto}`;

    previewFoto.hidden = false;
    btnRemoverFoto.hidden = false;

  } else {
    previewFoto.removeAttribute('src');
    previewFoto.hidden = true;
    btnRemoverFoto.hidden = true;
  }

  // 6. Abre o modal
  document.getElementById('modalEditarCheckin').style.display = 'flex';
}

document.getElementById('formEditarCheckin').addEventListener('submit', async function(e) {
  e.preventDefault();

  if (!checkinEmEdicao) return;

  // 1. Atualiza gravidade
  const gravidade = document.querySelector(
    'input[name="gravidadeEdicao"]:checked'
  ).value;

  // 2. Atualiza descrição
  const descricao = document.getElementById('campoDescricaoEdicao').value.trim();

  // 3. Atualiza medição
  const campoValor = document.getElementById('campoValorEdicao');

  const valor = campoValor ? campoValor.value : null;

  // 4. Atualiza foto, caso uma nova tenha sido selecionada
  const campoFoto = document.getElementById('campoFotoEdicao');
  const arquivoFoto = campoFoto.files[0];

  let foto = checkinEmEdicao.foto || null;

  if (arquivoFoto) {
    foto = await comprimirImagem(arquivoFoto);
  } else if (document.getElementById('previewFotoEdicao').hidden) {
    foto = null;
  }


  // 5. Atualiza o objeto original
  // Atualiza o objeto original
  Object.assign(checkinEmEdicao, {
    gravidade: Number(gravidade),
    descricao: descricao,
    valor: valor,
    foto: foto
  });

  // Atualiza os arrays, caso sejam cópias independentes
  function atualizarArray(array) {
    const index = array.findIndex(c => c.id === checkinEmEdicao.id);

    if (index !== -1) {
      array[index] = checkinEmEdicao;
    }
  }

  atualizarArray(checkins);
  atualizarArray(checkinsAutorais);

  console.log('Checkins:', checkins.length);
  console.log('Checkins autorais:', checkinsAutorais.length);

  console.log(
    'Tamanho checkins:',
    (JSON.stringify(checkins).length / 1024).toFixed(2),
    'KB'
  );

  console.log(
    'Tamanho autorais:',
    (JSON.stringify(checkinsAutorais).length / 1024).toFixed(2),
    'KB'
  );

  // Salva
  salvarDados();

  // 6. Atualiza a interface
  renderLista(); // Substitua pelo nome da sua função de renderização

  // 7. Fecha o modal
  document.getElementById('modalEditarCheckin').style.display = 'none';

  checkinEmEdicao = null;

  mostrarToast("Check-in editado!")
  //salvarDados();
  renderMapa();
});

document.getElementById('btnRemoverFotoEdicao').addEventListener('click', () => {
  const preview = document.getElementById('previewFotoEdicao');
  const campoFoto = document.getElementById('campoFotoEdicao');
  const btnRemover = document.getElementById('btnRemoverFotoEdicao');

  preview.removeAttribute('src');
  preview.hidden = true;

  campoFoto.value = '';

  btnRemover.hidden = true;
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

  const p = posicaoUsada();

  // Comprime a foto, caso tenha sido selecionada
  const arquivoFoto = document.getElementById('campoFoto').files[0];

  let foto = null;

  if (arquivoFoto) {
    foto = await comprimirImagem(arquivoFoto);
  }

  const novo = {
    id: Date.now(),
    idUsuario: usuario.id,
    categoria,
    gravidade,
    descricao,
    valor,
    foto,
    lat: p.lat,
    lng: p.lng,
    data: new Date().toISOString(),
    autor: usuario.nome,
    confirmacoes: 0,
    alertaFoiEmbora: 0
  };

  checkins.push(novo);

  if (novo.idUsuario === 1234567890) {
    checkinsAutorais.push(novo);
  }

  // Pontuação
  let ganhos = 2;

  if (foto) {
    ganhos += 5;
    usuario.fotos++;
  }

  usuario.pontos += ganhos;
  usuario.checkins++;

  usuario.porCategoria[categoria] =
    (usuario.porCategoria[categoria] || 0) + 1;

  verificarConquistas();
  salvarDados();

  // Limpa o formulário
  document.getElementById('formCheckin').reset();
  document.getElementById('previewFoto').hidden = true;

  atualizarCampoMedicao();

  fecharModal();
  renderMapa();
  renderLista();
  atualizarPerfil();

  mostrarToast(`Check-in enviado! +${ganhos} XP`);
}

/* ---------- Editar Checkins ---------- */



/* ---------- Exemplos iniciais ---------- */

function gerarExemplos(centro) {
  checkins = EXEMPLOS.map((e, i) => ({
    id: Date.now() + i,
    idUsuario: Math.floor(1000000000 + Math.random() * 9000000000),
    categoria: e.categoria,
    gravidade: e.gravidade,
    descricao: e.descricao,
    valor: e.valor || null,
    foto: null,
    lat: centro.lat + e.dLat,
    lng: centro.lng + e.dLng,
    data: new Date(Date.now() - (i + 1) * 3600000).toISOString(),
    autor: e.autor,
    confirmacoes: Math.floor(Math.random() * 6),
    alertaFoiEmbora: Math.floor(Math.random() * 2)
  }));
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
}

function registrarEventos() {
  document.querySelectorAll('.nav-btn[data-tela]').forEach(btn => {
    btn.addEventListener('click', () => trocarTela(btn.dataset.tela));
  });

  document.getElementById('btnNovo').addEventListener('click', abrirModal);
  document.getElementById('btnFecharModal').addEventListener('click', fecharModal);
  document.getElementById('formCheckin').addEventListener('submit', enviarCheckin);
  document.getElementById('campoFoto').addEventListener('change', lerFoto);

  document.getElementById('campoFotoEdicao').addEventListener('change', function() {
    const arquivo = this.files[0];

    const preview = document.getElementById('previewFotoEdicao');
    const btnRemover = document.getElementById('btnRemoverFotoEdicao');

    if (!arquivo) return;

    const leitor = new FileReader();

    leitor.onload = function(e) {
      preview.src = e.target.result;
      preview.hidden = false;
      btnRemover.hidden = false;
    };

    leitor.readAsDataURL(arquivo);
  });

  document.getElementById('btnFecharModalEdicao').addEventListener('click', () => {
  document.getElementById('modalEditarCheckin').style.display = 'none';
});

  document.getElementById('filtroCategoria').addEventListener('change', renderLista);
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
    const botaoConfirmar = e.target.closest('.btn-confirmar');
    const botaoAlertaFoiEmbora = e.target.closest('.btn-alertaFoiEmbora');
    const botaoOpcoes = e.target.closest('.btn-opcoes');
    const botaoEditar = e.target.closest('.btn-editar');
    const botaoApagar = e.target.closest('.btn-apagar');


    if (botaoConfirmar) {
      //console.log(checkinsConfirmados, Number(botaoConfirmar.dataset.id));
      if (checkinsConfirmados.includes(Number(botaoConfirmar.dataset.id))) {
        if (!checkinsDesconfirmados.includes(Number(botaoConfirmar.dataset.id))) {
          // Usuário removendo a confirmação
          // Fazer diminuir o contador de confirmações do check-in
          mostrarToast('Confirmação removida!');
          checkinsDesconfirmados.push(Number(botaoConfirmar.dataset.id));
          confirmarCheckin(Number(botaoConfirmar.dataset.id), true, false);
          
        } else {
          // Usuário confirmando de novo
          mostrarToast('Bug confirmado!');
          confirmarCheckin(Number(botaoConfirmar.dataset.id), false, false);
          checkinsDesconfirmados = checkinsDesconfirmados.filter(item => item !== Number(botaoConfirmar.dataset.id));
        }
      } else {
        // Usuário confirmando pela primeira vez
        checkinsConfirmados.push(Number(botaoConfirmar.dataset.id));
        confirmarCheckin(Number(botaoConfirmar.dataset.id), false, true);
      }
    }
    
    if (botaoAlertaFoiEmbora) {
      if (checkinsGone.includes(Number(botaoAlertaFoiEmbora.dataset.id))) {
        checkinsGone = checkinsGone.filter(item => item !== Number(botaoAlertaFoiEmbora.dataset.id));
        checkinIsGone(Number(botaoAlertaFoiEmbora.dataset.id), false);
      } else {
        checkinsGone.push(Number(botaoAlertaFoiEmbora.dataset.id));
        checkinIsGone(Number(botaoAlertaFoiEmbora.dataset.id), true);
      }
    }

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
    salvarDados();
    //console.log("Mudou o nome para: " + usuario.nome);
    for (const checkin of checkinsAutorais) {
      //console.log(checkin.autor);
      checkin.autor = usuario.nome;
    }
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

  posicaoAtual = await obterPosicao();
  const centro = posicaoUsada();
  mapa.setView([centro.lat, centro.lng], 15);
  atualizarMarcadorUsuario();

  if (checkins.length === 0) {
    gerarExemplos(centro);
  }

  renderMapa();
  renderLista();
  atualizarIndice();
  atualizarPerfil();

  if (usuario.foto) {
    document.getElementById('fotoPerfil').src = usuario.foto;
  }
}

document.addEventListener('DOMContentLoaded', iniciar);
