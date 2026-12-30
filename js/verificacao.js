/* =========================================================
   BugCity – regras de verificação e reputação
   ITEC Scholars · Desafio 3

   Só REGRAS: nada aqui mexe na tela (DOM) nem no localStorage.
   As funções não alteram o que recebem: devolvem o resultado e
   quem chamou decide como salvar. Assim o mesmo arquivo roda no
   navegador, nos testes (node) e, no futuro, num servidor.

   Votar, passar o tempo e resolver devolvem sempre:
     relato  -> o relato atualizado, ou null se deve ser EXCLUÍDO
     efeitos -> XP e reputação a aplicar em cada pessoa
     evento  -> o que aconteceu (null = nada mudou)
   ========================================================= */

const Verificacao = (() => {

  /* ---------- Constantes (mude aqui) ---------- */

  const HORA = 60 * 60 * 1000;
  const DIA = 24 * HORA;

  // janela: tempo para decidir · expira: tempo sem reconfirmação
  // resolvidoNoMapa e falsoNoMapa: tempo que cada um ainda aparece no mapa
  const DURACOES = {
    curta: { janela: 4 * HORA,  expira: 1 * DIA,  resolvidoNoMapa: 1 * DIA, falsoNoMapa: 12 * HORA },
    media: { janela: 24 * HORA, expira: 7 * DIA,  resolvidoNoMapa: 3 * DIA, falsoNoMapa: 1 * DIA },
    longa: { janela: 7 * DIA,   expira: 30 * DIA, resolvidoNoMapa: 7 * DIA, falsoNoMapa: 2 * DIA }
  };

  const REGRAS = {
    raioVotoM: 50,             // distância máxima para votar
    raioSaidaM: 100,           // mais longe que isto = saiu do local (folga para o GPS oscilar)
    novaVisita: 6 * HORA,      // sem ver a pessoa no local por este tempo = saiu
    raioDuplicadoM: 30,        // mesma categoria mais perto que isto = mesmo relato
    votosFicticios: 3,         // de cada lado
    notaCorte: 0.65,
    xpAutor: 10,
    xpVotante: 2,
    fatorAcerto: 1.05,
    fatorErro: 0.7,
    reputacaoInicial: 1,
    reputacaoMin: 0.1,
    reputacaoMax: 2
  };

  /* ---------- Contas básicas ---------- */

  const arredondar = n => Math.round(n * 100) / 100;

  function limitarReputacao(r) {
    return Math.min(REGRAS.reputacaoMax, Math.max(REGRAS.reputacaoMin, r));
  }

  // Distância entre dois pontos, em metros (Haversine)
  function distanciaM(a, b) {
    const rad = g => g * Math.PI / 180;
    const x = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(x));
  }

  function pontoAPartirDe(centro, metros, angulo) {
    const grausPorMetro = 1 / 111320;
    return {
      lat: centro.lat + metros * Math.cos(angulo) * grausPorMetro,
      lng: centro.lng + metros * Math.sin(angulo) * grausPorMetro / Math.cos(centro.lat * Math.PI / 180)
    };
  }

  function calcularNotas(votos) {
    const somar = tipo => votos.filter(v => v.tipo === tipo).reduce((s, v) => s + v.peso, 0);
    const vi = somar('vi');
    const nao = somar('nao');
    const f = REGRAS.votosFicticios;
    return {
      vi: (vi + f) / (vi + nao + 2 * f),
      nao: (nao + f) / (vi + nao + 2 * f)
    };
  }

  // Lado vencedor: 'vi', 'nao' ou null (ainda sem decisão)
  function decidir(votos) {
    const notas = calcularNotas(votos);
    const corte = REGRAS.notaCorte - 1e-9; // folga para erro de arredondamento
    if (notas.vi >= corte) return 'vi';
    if (notas.nao >= corte) return 'nao';
    return null;
  }

  /* ---------- Relatos ---------- */

  // "duracao" null = medição: fica fora da votação e não expira.
  function novoRelato(dados, duracao, agora) {
    return {
      ...dados,
      duracao: duracao || null,
      status: duracao ? 'em_avaliacao' : 'ativo',
      criadoEm: agora,
      avaliacaoDesde: agora,   // cada voto na avaliação reinicia este prazo
      confirmadoEm: agora,     // início da contagem da expiração
      encerradoEm: null,
      janela: null,            // { numero, abertaEm } quando há contestação
      totalJanelas: 0,
      votos: []
    };
  }

  // Check-ins salvos antes deste sistema viram "ativo". Os likes antigos
  // não viram votos. A expiração conta a partir da migração, senão os
  // relatos antigos sumiriam todos de uma vez.
  function migrarRelato(relato, duracao, agora) {
    if (relato.status) return { ...relato, duracao: duracao || null };
    return {
      ...novoRelato(relato, duracao, agora),
      status: 'ativo',
      criadoEm: Date.parse(relato.data) || agora
    };
  }

  const estaAberto = r => r.status === 'em_avaliacao' || r.status === 'ativo';
  const contaNoHP = r => r.status === 'ativo';

  // O resolvido fica no mapa por um tempo, conforme o tipo, e depois só
  // na lista de encerrados. Ele nunca reabre: se o problema voltar, é
  // preciso fazer um relato novo no local. O falso também não reabre: fica
  // menos tempo e depois é excluído (processarTempo). O expirado sai na hora.
  function apareceNoMapa(relato, agora) {
    if (estaAberto(relato)) return true;
    const { resolvidoNoMapa, falsoNoMapa } = DURACOES[relato.duracao] || {};
    const tempo = { resolvido: resolvidoNoMapa, falso: falsoNoMapa }[relato.status];
    return Boolean(tempo) && agora < relato.encerradoEm + tempo;
  }

  // Categoria, local e gravidade travam no primeiro voto
  const podeEditarTudo = r => estaAberto(r) && Boolean(r.duracao) && r.votos.length === 0;

  // O autor não pode apagar o relato para fugir da punição
  const podeApagar = r => !(r.status === 'em_avaliacao' && r.votos.length > 0);

  // Relato aberto da mesma categoria a menos de 30 m
  function encontrarDuplicado(relatos, { categoria, lat, lng, ignorarId = null }) {
    return relatos
      .filter(r => r.duracao && estaAberto(r))
      .filter(r => r.categoria === categoria && r.id !== ignorarId)
      .map(r => ({ r, d: distanciaM(r, { lat, lng }) }))
      .filter(x => x.d < REGRAS.raioDuplicadoM)
      .sort((a, b) => a.d - b.d)
      .map(x => x.r)[0] || null;
  }

  /* ---------- Marcadores juntos no mapa ---------- */

  // Junta os itens que ficariam um em cima do outro: une sempre os dois
  // grupos mais próximos, até os centros estarem todos a "limite" ou mais.
  // posicao(item) -> { x, y }, na mesma unidade do limite. Use uma posição
  // que não mude ao arrastar o mapa. Devolve uma lista de listas; a ordem
  // dos itens recebidos não muda quem fica com quem.
  function agrupar(itens, posicao, limite) {
    const porPosicao = (a, b) => a.x - b.x || a.y - b.y;
    const grupos = itens.map((item, i) => {
      const { x, y } = posicao(item);
      return { x, y, indices: [i] };
    }).sort(porPosicao);

    for (;;) {
      let menor = limite;
      let par = null;
      for (let i = 0; i < grupos.length; i++) {
        // Em ordem de x: longe demais na horizontal, os próximos também estão
        for (let j = i + 1; j < grupos.length && grupos[j].x - grupos[i].x < menor; j++) {
          const d = Math.hypot(grupos[j].x - grupos[i].x, grupos[j].y - grupos[i].y);
          if (d < menor) {
            menor = d;
            par = [i, j];
          }
        }
      }
      if (!par) break;

      const [a, b] = par.map(i => grupos[i]);
      const indices = [...a.indices, ...b.indices];
      const media = eixo => (a[eixo] * a.indices.length + b[eixo] * b.indices.length) / indices.length;
      grupos.splice(par[1], 1);
      grupos.splice(par[0], 1, { x: media('x'), y: media('y'), indices });
      grupos.sort(porPosicao);
    }

    return grupos
      .map(g => g.indices.sort((a, b) => a - b))
      .sort((a, b) => a[0] - b[0])
      .map(indices => indices.map(i => itens[i]));
  }

  /* ---------- Votação ---------- */

  // O que a pessoa ainda pode votar, sem olhar a distância:
  // - em avaliação: um voto por pessoa
  // - ativo com janela aberta: um voto por pessoa em cada janela
  // - ativo sem janela: "não" abre uma janela; "vi" (reconfirmar)
  //   só para quem nunca votou neste relato
  function opcoesDeVoto(relato, idPessoa) {
    if (!relato.duracao || !estaAberto(relato) || relato.idUsuario === idPessoa) return [];
    const meus = relato.votos.filter(v => v.idPessoa === idPessoa);
    if (relato.status === 'em_avaliacao') return meus.length ? [] : ['vi', 'nao'];
    if (relato.janela) {
      return meus.some(v => v.janela === relato.janela.numero) ? [] : ['vi', 'nao'];
    }
    return meus.length ? ['nao'] : ['vi', 'nao'];
  }

  // distancia: metros até o relato, ou null quando não há GPS
  function podeVotar(relato, { idPessoa, tipo, distancia }) {
    const negar = motivo => ({ ok: false, motivo });
    if (!relato.duracao) return negar('medicao');
    if (!estaAberto(relato)) return negar('encerrado');
    if (relato.idUsuario === idPessoa) return negar('autor');
    if (distancia === null || distancia === undefined) return negar('sem_gps');
    if (!(distancia <= REGRAS.raioVotoM)) return negar('longe');
    if (!opcoesDeVoto(relato, idPessoa).includes(tipo)) return negar('ja_votou');
    return { ok: true, motivo: null };
  }

  // Quem votou só vê o cartão daquele relato de novo quando sair e voltar.
  // visitas: { idRelato: última vez em que a pessoa foi vista perto dele }
  // Devolve só as visitas que continuam. O app não vê a pessoa sair quando
  // está fechado, por isso muito tempo sem vê-la também encerra a visita.
  function atualizarVisitas(visitas, relatos, posicao, agora) {
    if (!posicao) return visitas;
    const continua = ([id, vistoEm]) => {
      const relato = relatos.find(r => String(r.id) === id);
      return Boolean(relato) && estaAberto(relato) &&
        agora - vistoEm < REGRAS.novaVisita &&
        distanciaM(posicao, relato) <= REGRAS.raioSaidaM;
    };
    return Object.fromEntries(Object.entries(visitas).filter(continua).map(([id]) => [id, agora]));
  }

  // reputacao null = usar a reputação atual da pessoa (caso do autor)
  const acerto = (idPessoa, base, reputacao = null) =>
    ({ idPessoa, base, reputacao, fator: REGRAS.fatorAcerto, acertou: true });
  const erro = idPessoa =>
    ({ idPessoa, base: 0, reputacao: null, fator: REGRAS.fatorErro, acertou: false });

  // Julga os votos escolhidos; os outros ficam como estão
  function julgar(votos, escolher, ladoCerto) {
    const efeitos = [];
    const novos = votos.map(v => {
      if (!escolher(v)) return v;
      const certo = v.tipo === ladoCerto;
      efeitos.push(certo ? acerto(v.idPessoa, REGRAS.xpVotante, v.peso) : erro(v.idPessoa));
      return { ...v, julgado: certo ? 'acerto' : 'erro' };
    });
    return { votos: novos, efeitos };
  }

  // Chame processarTempo() antes, para fechar prazos vencidos.
  function votar(relato, voto, agora) {
    const recusar = motivo => ({ relato, efeitos: [], evento: null, motivo });
    if (voto.tipo === 'nao_reparei') return recusar('nao_reparei'); // não conta para nada
    const permissao = podeVotar(relato, voto);
    if (!permissao.ok) return recusar(permissao.motivo);

    const novo = {
      idPessoa: voto.idPessoa,
      tipo: voto.tipo,
      peso: voto.reputacao,
      em: agora,
      fase: 'avaliacao',
      janela: null,
      julgado: null
    };

    if (relato.status === 'em_avaliacao') return votarAvaliacao(relato, novo, agora);
    return votarAtivo(relato, novo, agora);
  }

  function votarAvaliacao(relato, novo, agora) {
    const todos = [...relato.votos, novo];
    const lado = decidir(todos);
    if (!lado) {
      // Qualquer voto estende o prazo: ajuda bairros com poucos usuários
      return { relato: { ...relato, votos: todos, avaliacaoDesde: agora }, efeitos: [], evento: 'voto' };
    }
    const { votos, efeitos } = julgar(todos, () => true, lado);
    if (lado === 'nao') {
      return {
        relato: { ...relato, votos, status: 'falso', encerradoEm: agora },
        efeitos: [erro(relato.idUsuario), ...efeitos],
        evento: 'falso'
      };
    }
    return {
      relato: { ...relato, votos, status: 'ativo', confirmadoEm: agora },
      efeitos: [acerto(relato.idUsuario, REGRAS.xpAutor), ...efeitos],
      evento: 'ativado'
    };
  }

  function votarAtivo(relato, novo, agora) {
    // Reconfirmação fora de janela: paga na hora e não mexe na reputação
    if (novo.tipo === 'vi' && !relato.janela) {
      const pago = { ...novo, fase: 'reconfirmacao', julgado: 'pago' };
      return {
        relato: { ...relato, votos: [...relato.votos, pago], confirmadoEm: agora },
        efeitos: [{ idPessoa: novo.idPessoa, base: REGRAS.xpVotante, reputacao: novo.peso, fator: 1, acertou: null }],
        evento: 'reconfirmado'
      };
    }

    // Dentro de uma janela (ou abrindo uma): o resultado só sai no fim
    const janela = relato.janela || { numero: relato.totalJanelas + 1, abertaEm: agora };
    return {
      relato: {
        ...relato,
        janela,
        totalJanelas: janela.numero,
        votos: [...relato.votos, { ...novo, fase: 'janela', janela: janela.numero }],
        confirmadoEm: novo.tipo === 'vi' ? agora : relato.confirmadoEm
      },
      efeitos: [],
      evento: relato.janela ? 'voto' : 'janela_aberta'
    };
  }

  /* ---------- Passagem do tempo ---------- */

  // Faz no máximo UMA mudança por chamada. Repita até evento ser null.
  function processarTempo(relato, agora) {
    const nada = { relato, efeitos: [], evento: null };
    const tempos = DURACOES[relato.duracao];
    if (!tempos) return nada;

    // XP e reputação já foram aplicados na decisão: aqui ele só sai
    if (relato.status === 'falso') {
      return apareceNoMapa(relato, agora) ? nada : { relato: null, efeitos: [], evento: 'falso_excluido' };
    }
    if (!estaAberto(relato)) return nada;

    if (relato.status === 'em_avaliacao') {
      return agora >= relato.avaliacaoDesde + tempos.janela
        ? { relato: null, efeitos: [], evento: 'sem_decisao' }
        : nada;
    }

    if (relato.janela) {
      const fim = relato.janela.abertaEm + tempos.janela;
      return agora >= fim ? fecharJanela(relato, fim) : nada; // aberta: não expira
    }

    const expiraEm = relato.confirmadoEm + tempos.expira;
    return agora >= expiraEm
      ? { relato: { ...relato, status: 'expirado', encerradoEm: expiraEm }, efeitos: [], evento: 'expirado' }
      : nada;
  }

  function fecharJanela(relato, fim) {
    const daJanela = v => v.janela === relato.janela.numero;
    const lado = decidir(relato.votos.filter(daJanela));
    if (!lado) return { relato: { ...relato, janela: null }, efeitos: [], evento: 'janela_empate' };

    const { votos, efeitos } = julgar(relato.votos, daJanela, lado);
    const fechado = { ...relato, janela: null, votos };
    return lado === 'nao'
      ? { relato: { ...fechado, status: 'resolvido', encerradoEm: fim }, efeitos, evento: 'resolvido' }
      : { relato: fechado, efeitos, evento: 'janela_mantido' };
  }

  // Usada pela simulação ao voltar para o relógio real
  function deslocarTempo(relato, ms) {
    const mover = t => (typeof t === 'number' ? t + ms : t);
    return {
      ...relato,
      criadoEm: mover(relato.criadoEm),
      avaliacaoDesde: mover(relato.avaliacaoDesde),
      confirmadoEm: mover(relato.confirmadoEm),
      encerradoEm: mover(relato.encerradoEm),
      janela: relato.janela && { ...relato.janela, abertaEm: mover(relato.janela.abertaEm) },
      votos: relato.votos.map(v => ({ ...v, em: mover(v.em) }))
    };
  }

  /* ---------- Moderação ---------- */

  const podeResolver = r => r.status === 'ativo' && Boolean(r.duracao);

  // Acertam os "Não está aqui" que ainda não tinham sido julgados
  // (uma vez por pessoa). Ninguém é punido.
  function resolverPorModerador(relato, agora) {
    if (!podeResolver(relato)) return { relato, efeitos: [], evento: null };
    const efeitos = [];
    const votos = relato.votos.map(v => {
      if (v.tipo !== 'nao' || v.julgado) return v;
      if (!efeitos.some(e => e.idPessoa === v.idPessoa)) {
        efeitos.push(acerto(v.idPessoa, REGRAS.xpVotante, v.peso));
      }
      return { ...v, julgado: 'acerto' };
    });
    return {
      relato: { ...relato, votos, janela: null, status: 'resolvido', encerradoEm: agora },
      efeitos,
      evento: 'resolvido_moderador'
    };
  }

  /* ---------- Pessoas: XP e reputação ---------- */

  // Completa os campos que faltam. Tira só os que existiam para as
  // pegadinhas, que foram removidas do app: o XP e a reputação ficam.
  function prepararPessoa({ ocultos, reputacaoExibida, ...pessoa }) {
    return {
      ...pessoa,
      pontos: pessoa.pontos ?? 0,
      confirmacoes: pessoa.confirmacoes ?? 0, // votos certos
      reputacao: pessoa.reputacao ?? REGRAS.reputacaoInicial
    };
  }

  // XP = base × reputação (a de antes do ×1,05)
  function xpDoEfeito(pessoa, efeito) {
    return arredondar(efeito.base * (efeito.reputacao ?? pessoa.reputacao));
  }

  function aplicarEfeito(pessoa, efeito) {
    return {
      ...pessoa,
      pontos: arredondar(pessoa.pontos + xpDoEfeito(pessoa, efeito)),
      reputacao: limitarReputacao(pessoa.reputacao * efeito.fator),
      confirmacoes: pessoa.confirmacoes + (efeito.acertou ? 1 : 0)
    };
  }

  /* ---------- Limpeza de dados antigos ---------- */

  // O app já criou relatos falsos ("pegadinhas"). Tira os que ficaram
  // salvos e os autores fictícios deles.
  function limparPegadinhas(relatos, pessoas) {
    const reais = relatos.filter(r => !r.pegadinha);
    const autoresFalsos = relatos
      .filter(r => r.pegadinha && !reais.some(real => real.idUsuario === r.idUsuario))
      .map(r => String(r.idUsuario));
    return {
      relatos: reais,
      pessoas: Object.fromEntries(Object.entries(pessoas).filter(([id]) => !autoresFalsos.includes(id)))
    };
  }

  return {
    HORA, DIA, DURACOES, REGRAS,
    limitarReputacao, distanciaM, pontoAPartirDe, calcularNotas, decidir,
    novoRelato, migrarRelato, estaAberto, contaNoHP, apareceNoMapa, podeEditarTudo, podeApagar, encontrarDuplicado, agrupar,
    opcoesDeVoto, podeVotar, votar, atualizarVisitas, processarTempo, deslocarTempo,
    podeResolver, resolverPorModerador,
    prepararPessoa, xpDoEfeito, aplicarEfeito, limparPegadinhas
  };
})();

// No navegador "module" não existe; no node, exporta para os testes
if (typeof module !== 'undefined') module.exports = Verificacao;
