/* =========================================================
   BugCity Gestores – regras dos casos e das conversas
   ITEC Scholars · Desafio 3

   Só REGRAS: nada aqui mexe na tela (DOM) nem no localStorage.
   O mesmo arquivo roda no navegador, nos testes (node) e, no
   futuro, num servidor.

   As ações sobre um caso devolvem sempre:
     erro   -> texto para mostrar ao gestor, ou null se deu certo
     caso   -> o caso atualizado (o original não é alterado)
     avisos -> textos que o sistema escreve na conversa do caso

   ATENÇÃO: as permissões daqui rodam no navegador e servem só para a
   demonstração. Em PRODUÇÃO, o SERVIDOR precisa conferir login, área e
   papel em cada ação.
   ========================================================= */

const Gestao = (() => {

  // No navegador, dados.js e verificacao.js já foram carregados
  const noNode = typeof module !== 'undefined';
  const V = noNode ? require('./verificacao.js') : Verificacao;
  const dados = noNode ? require('./dados.js') : { CATEGORIAS, AREAS, APOIOS, REGIOES };

  /* ---------- Constantes (mude aqui) ---------- */

  const REGRAS = {
    raioSugestaoM: 200,                  // caso aberto perto: sugerir juntar
    prazoAceite: 24 * V.HORA,            // sem resposta, vira impasse
    prazoAceiteRisco: 4 * V.HORA         // idem, com risco à vida
  };

  const COORDENACAO = { id: 'coordenacao', nome: 'Coordenação', emoji: '🧭', cor: '#5E35B1' };

  const SITUACOES = [
    { id: 'debater',   nome: 'A debater' },
    { id: 'combinado', nome: 'Combinado' },
    { id: 'execucao',  nome: 'Em execução' },
    { id: 'concluido', nome: 'Concluído' }
  ];

  const NIVEIS = { baixa: 1, media: 2, alta: 3 };
  const NOMES_NIVEIS = { baixa: 'baixa', media: 'média', alta: 'alta' };

  const NOMES_STATUS = {
    em_avaliacao: 'em avaliação', ativo: 'confirmado', resolvido: 'resolvido',
    falso: 'falso', expirado: 'expirado', excluido: 'saiu do app'
  };

  /* ---------- Consultas ---------- */

  const falha = erro => ({ erro });
  const sucesso = (caso, ...avisos) => ({ erro: null, caso, avisos });

  const buscarArea = id => (id === COORDENACAO.id ? COORDENACAO : dados.AREAS.find(a => a.id === id));
  const nomeArea = id => buscarArea(id)?.nome || 'Sem área';
  const buscarCategoria = id => dados.CATEGORIAS.find(c => c.id === id);
  const areaDaCategoria = idCategoria =>
    dados.AREAS.find(a => a.categorias.includes(idCategoria))?.id || null;

  // Região com o centro mais próximo do ponto
  function regiaoDe(ponto) {
    return dados.REGIOES
      .map(r => ({ id: r.id, d: V.distanciaM(r, ponto) }))
      .reduce((a, b) => (b.d < a.d ? b : a)).id;
  }
  const nomeRegiao = id => dados.REGIOES.find(r => r.id === id)?.nome || '';
  const daRegiao = (caso, g) => caso.regiao === g.regiao;

  const ehCoordenacao = g => g.papel === 'coordenacao';
  const estaAberto = caso => caso.situacao !== 'concluido';
  const responde = (caso, g) => daRegiao(caso, g) &&
    (ehCoordenacao(g) || (caso.areaResponsavel !== null && caso.areaResponsavel === g.area));
  const envolvida = (caso, area) =>
    caso.areaResponsavel === area || caso.areasApoio.includes(area) || caso.pedido?.paraArea === area;
  const participa = (caso, g) => daRegiao(caso, g) && (ehCoordenacao(g) || envolvida(caso, g.area));
  const semResponsavel = caso => estaAberto(caso) && !caso.areaResponsavel && !caso.pedido;

  const casoDoRelato = (casos, idRelato) =>
    casos.find(c => estaAberto(c) && c.relatos.some(r => r.idRelato === idRelato)) || null;

  // Quem pode concluir o relato e falar dele com os moradores: a área
  // daquele tipo de problema, a responsável pelo caso ou a Coordenação
  function cuidaDoRelato(relato, g, casos) {
    const area = areaDaCategoria(relato.categoria);
    if (!area || regiaoDe(relato) !== g.regiao) return false;
    return ehCoordenacao(g) || area === g.area ||
      casoDoRelato(casos, relato.id)?.areaResponsavel === g.area;
  }

  // Por que este relato não pode entrar num caso (null = pode)
  function impedimento(relato, casos) {
    if (!areaDaCategoria(relato.categoria)) return 'Medições e coisas boas não abrem caso.';
    if (!V.estaAberto(relato)) return 'Este relato já foi encerrado.';
    const caso = casoDoRelato(casos, relato.id);
    return caso ? `Este relato já está no caso #${caso.id}.` : null;
  }

  // Caso aberto mais próximo, a menos de 200 m
  function sugerirCaso(relato, casos) {
    return casos
      .filter(estaAberto)
      .map(caso => ({ caso, d: Math.min(...caso.relatos.map(r => V.distanciaM(r.copia, relato))) }))
      .filter(x => x.d < REGRAS.raioSugestaoM)
      .sort((a, b) => a.d - b.d)[0]?.caso || null;
  }

  function sugerirPrioridade(caso) {
    return caso.urgencias
      .map(u => u.nivel)
      .sort((a, b) => NIVEIS[b] - NIVEIS[a])[0] || null;
  }

  // Risco à vida primeiro, depois prioridade, depois os mais antigos
  function ordenar(casos) {
    return [...casos].sort((a, b) =>
      (b.riscoVida - a.riscoVida) ||
      ((NIVEIS[b.prioridade] || 0) - (NIVEIS[a.prioridade] || 0)) ||
      (a.criadoEm - b.criadoEm));
  }

  const atrasado = (caso, hoje) => estaAberto(caso) && Boolean(caso.proximoPasso) && caso.proximoPasso.ate < hoje;

  // O próximo passo deste gestor no caso: a tela mostra um botão principal
  // por vez. "pendente" = entra na lista "Para você agora".
  // Devolve { acao, botao, texto, pendente }, ou null se não depende dele.
  function tarefa(caso, g, hoje) {
    const t = (acao, botao, texto, pendente = true) => ({ acao, botao, texto, pendente });
    if (!daRegiao(caso, g)) return null;
    if (!estaAberto(caso)) {
      return caso.sugerirReabrir && responde(caso, g)
        ? t('reabrir', 'Reabrir caso', 'Um relato foi confirmado depois da conclusão.') : null;
    }
    if (caso.pedido?.paraArea === g.area) return t('aceitar', 'Aceitar', 'Sua área assume este caso?');
    if (semResponsavel(caso)) {
      if (ehCoordenacao(g)) return t('passar', 'Definir responsável', 'Nenhuma área assumiu. Escolha quem vai cuidar.');
      return envolvida(caso, g.area)
        ? t('oferecer', 'Assumir pela minha área', 'Nenhuma área assumiu este caso.') : null;
    }
    const atraso = atrasado(caso, hoje);
    if (caso.areaResponsavel !== g.area) {
      return atraso && caso.proximoPasso.area === g.area
        ? t(null, null, 'O prazo do passo da sua área venceu.') : null;
    }
    if (caso.situacao === 'debater') return t('plano', 'Combinar o plano', 'Falta combinar o que fazer, quem faz e até quando.');
    if (caso.situacao === 'combinado') {
      return t('iniciar', 'Começar execução', atraso ? 'O prazo venceu e o trabalho não começou.' : 'Plano combinado.', atraso);
    }
    return t('concluir', 'Concluir caso', atraso ? 'O prazo venceu. Já foi resolvido?' : 'Em execução.', atraso);
  }

  // O que falta para sair de "A debater"
  function pendencias(caso) {
    return [
      !caso.areaResponsavel && 'uma área responsável que aceitou',
      !caso.prioridade && 'a prioridade',
      !caso.proximoPasso && 'o próximo passo'
    ].filter(Boolean);
  }

  /* ---------- Abrir e montar o caso ---------- */

  // A foto fica de fora: o localStorage já é apertado
  const copiar = ({ categoria, descricao, gravidade, lat, lng, data }) =>
    ({ categoria, descricao, gravidade, lat, lng, data });

  const vincular = relato => ({ idRelato: relato.id, ultimoStatus: relato.status, copia: copiar(relato) });

  const unicas = (areas, exceto) => [...new Set(areas)].filter(a => a && !exceto.includes(a));

  // Área dona da categoria + apoios sugeridos para ela
  const areasDoRelato = r => [areaDaCategoria(r.categoria), ...(dados.APOIOS[r.categoria] || [])];

  function abrirCaso({ id, titulo, relatos, gestor, casos, agora }) {
    if (!relatos.length) return falha('Escolha pelo menos um relato.');
    if (relatos.some(r => regiaoDe(r) !== gestor.regiao)) return falha(OUTRA_REGIAO);
    for (const relato of relatos) {
      const motivo = impedimento(relato, casos);
      if (motivo) return falha(motivo);
    }
    if (!titulo.trim()) return falha('Dê um título ao caso.');

    const maisGrave = relatos.reduce((a, b) => (b.gravidade > a.gravidade ? b : a));
    const area = areaDaCategoria(maisGrave.categoria);
    const aceita = gestor.area === area; // quem abre pela própria área já aceitou
    const caso = {
      id,
      regiao: gestor.regiao,
      titulo: titulo.trim(),
      situacao: 'debater',
      areaResponsavel: aceita ? area : null,
      pedido: aceita ? null : { paraArea: area, idGestor: gestor.id, em: agora },
      // Quem abriu entra como apoio, para poder conversar
      areasApoio: unicas(
        [...relatos.flatMap(areasDoRelato), gestor.area], [area, COORDENACAO.id]),
      relatos: relatos.map(vincular),
      riscoVida: false,
      prioridade: null,
      urgencias: [],
      proximoPasso: null,
      sugerirReabrir: false,
      criadoEm: agora,
      encerradoEm: null
    };
    return sucesso(caso, aceita
      ? `${gestor.nome} abriu o caso. ${nomeArea(area)} é a responsável.`
      : `${gestor.nome} abriu o caso e pediu que ${nomeArea(area)} seja a responsável.`);
  }

  // Confere região, caso aberto e permissão antes de cada ação
  function verificar(caso, gestor, permitido, erro) {
    if (!daRegiao(caso, gestor)) return OUTRA_REGIAO;
    if (!estaAberto(caso)) return 'Este caso está concluído. Reabra para mudar.';
    return permitido ? null : erro;
  }

  const OUTRA_REGIAO = 'Isto é de outra região.';
  const SO_RESPONSAVEL = 'Só a área responsável ou a Coordenação pode fazer isso.';
  const SO_ENVOLVIDAS = 'Só as áreas envolvidas podem fazer isso. Participe do caso primeiro.';

  function juntarRelato(caso, gestor, relato, casos) {
    const erro = verificar(caso, gestor, true) ||
      (regiaoDe(relato) !== caso.regiao ? OUTRA_REGIAO : impedimento(relato, casos));
    if (erro) return falha(erro);
    const novas = unicas(areasDoRelato(relato), [caso.areaResponsavel, caso.pedido?.paraArea, ...caso.areasApoio]);
    return sucesso(
      { ...caso, relatos: [...caso.relatos, vincular(relato)], areasApoio: [...caso.areasApoio, ...novas] },
      `${gestor.nome} juntou o relato "${buscarCategoria(relato.categoria).nome}".` +
        (novas.length ? ` Entram como apoio: ${novas.map(nomeArea).join(', ')}.` : ''));
  }

  function tirarRelato(caso, gestor, idRelato) {
    const erro = verificar(caso, gestor, responde(caso, gestor), SO_RESPONSAVEL);
    if (erro) return falha(erro);
    const alvo = caso.relatos.find(r => r.idRelato === idRelato);
    if (!alvo) return falha('Este relato não está no caso.');
    if (caso.relatos.length === 1) return falha('O caso precisa ter pelo menos um relato.');
    return sucesso(
      { ...caso, relatos: caso.relatos.filter(r => r !== alvo) },
      `${gestor.nome} tirou o relato "${buscarCategoria(alvo.copia.categoria).nome}" do caso.`);
  }

  /* ---------- Responsável: pedido, aceite e impasse ---------- */

  // Troca a responsável; a anterior continua no caso como apoio
  function assumir(caso, area) {
    return {
      ...caso,
      areaResponsavel: area,
      pedido: null,
      areasApoio: unicas([...caso.areasApoio, caso.areaResponsavel], [area])
    };
  }

  // Sem responsável, o que estava combinado volta para o debate
  function impasse(caso) {
    return {
      ...caso,
      areaResponsavel: null,
      pedido: null,
      areasApoio: unicas([...caso.areasApoio, caso.areaResponsavel], []),
      situacao: 'debater'
    };
  }

  function pedirResponsavel(caso, gestor, paraArea, agora) {
    const erro = verificar(caso, gestor, responde(caso, gestor), SO_RESPONSAVEL);
    if (erro) return falha(erro);
    if (!buscarArea(paraArea) || paraArea === COORDENACAO.id) return falha('Escolha uma área.');
    if (paraArea === caso.areaResponsavel) return falha('Esta área já é a responsável.');
    if (ehCoordenacao(gestor)) {
      // A escolha da Coordenação vale na hora e não pode ser recusada
      return sucesso(assumir(caso, paraArea),
        `${gestor.nome} (Coordenação) definiu ${nomeArea(paraArea)} como responsável.`);
    }
    if (caso.pedido) return falha(`${nomeArea(caso.pedido.paraArea)} ainda não respondeu ao pedido atual.`);
    return sucesso({ ...caso, pedido: { paraArea, idGestor: gestor.id, em: agora } },
      `${gestor.nome} pediu que ${nomeArea(paraArea)} assuma o caso.`);
  }

  function responderPedido(caso, gestor, aceita, motivo = '') {
    const erro = verificar(caso, gestor, caso.pedido?.paraArea === gestor.area, 'Não há pedido para a sua área.');
    if (erro) return falha(erro);
    if (aceita) {
      return sucesso(assumir(caso, gestor.area), `${gestor.nome} aceitou: ${nomeArea(gestor.area)} é a responsável.`);
    }
    if (!motivo.trim()) return falha('Explique por que sua área não pode assumir.');
    return sucesso(impasse(caso),
      `${gestor.nome} recusou por ${nomeArea(gestor.area)}: "${motivo.trim()}". O caso está sem responsável.`);
  }

  // Num impasse, qualquer área pode se oferecer
  function oferecer(caso, gestor) {
    const erro = verificar(caso, gestor, semResponsavel(caso), 'Este caso já tem responsável ou pedido em aberto.');
    if (erro) return falha(erro);
    if (ehCoordenacao(gestor)) return falha('A Coordenação escolhe uma área, mas não executa.');
    return sucesso(assumir(caso, gestor.area), `${gestor.nome} assumiu o caso por ${nomeArea(gestor.area)}.`);
  }

  /* ---------- Áreas de apoio ---------- */

  function chamarArea(caso, gestor, area) {
    const erro = verificar(caso, gestor, area === gestor.area || participa(caso, gestor), SO_ENVOLVIDAS);
    if (erro) return falha(erro);
    if (!buscarArea(area) || area === COORDENACAO.id) return falha('Escolha uma área.');
    if (caso.areaResponsavel === area || caso.areasApoio.includes(area)) return falha('Esta área já está no caso.');
    return sucesso({ ...caso, areasApoio: [...caso.areasApoio, area] }, area === gestor.area
      ? `${gestor.nome} entrou no caso por ${nomeArea(area)}.`
      : `${gestor.nome} chamou ${nomeArea(area)} para apoiar.`);
  }

  function tirarApoio(caso, gestor, area) {
    const erro = verificar(caso, gestor, area === gestor.area || responde(caso, gestor), SO_RESPONSAVEL);
    if (erro) return falha(erro);
    if (!caso.areasApoio.includes(area)) return falha('Esta área não está como apoio.');
    if (caso.proximoPasso?.area === area) return falha('Esta área tem o próximo passo. Mude o passo antes.');
    return sucesso(
      {
        ...caso,
        areasApoio: caso.areasApoio.filter(a => a !== area),
        urgencias: caso.urgencias.filter(u => u.area !== area)
      },
      `${nomeArea(area)} saiu do apoio.`);
  }

  /* ---------- Prioridade e execução ---------- */

  function marcarUrgencia(caso, gestor, nivel, agora, motivo = '') {
    const erro = verificar(caso, gestor, !ehCoordenacao(gestor) && envolvida(caso, gestor.area), SO_ENVOLVIDAS);
    if (erro) return falha(erro);
    if (!NIVEIS[nivel]) return falha('Escolha a urgência.');
    const urgencia = { area: gestor.area, nivel, motivo: motivo.trim(), idGestor: gestor.id, em: agora };
    return sucesso(
      { ...caso, urgencias: [...caso.urgencias.filter(u => u.area !== gestor.area), urgencia] },
      `${nomeArea(gestor.area)} marcou urgência ${NOMES_NIVEIS[nivel]}${urgencia.motivo ? `: ${urgencia.motivo}` : '.'}`);
  }

  function marcarRisco(caso, gestor, risco, motivo = '') {
    const erro = risco
      ? verificar(caso, gestor, participa(caso, gestor), SO_ENVOLVIDAS)
      : verificar(caso, gestor, responde(caso, gestor), SO_RESPONSAVEL);
    if (erro) return falha(erro);
    if (caso.riscoVida === risco) return falha(risco ? 'O risco à vida já está marcado.' : 'O caso não tem essa marca.');
    if (!risco && !motivo.trim()) return falha('Explique por que não há mais risco à vida.');
    return sucesso({ ...caso, riscoVida: risco }, risco
      ? `🔴 ${gestor.nome} (${nomeArea(gestor.area)}) marcou RISCO À VIDA.`
      : `${gestor.nome} retirou a marca de risco à vida: ${motivo.trim()}`);
  }

  function definirPrioridade(caso, gestor, nivel) {
    const erro = verificar(caso, gestor, responde(caso, gestor), SO_RESPONSAVEL);
    if (erro) return falha(erro);
    if (!NIVEIS[nivel]) return falha('Escolha a prioridade.');
    const sugerida = sugerirPrioridade(caso);
    // Pode ser menor que a opinião das áreas, mas isso fica registrado
    const abaixo = sugerida && NIVEIS[nivel] < NIVEIS[sugerida];
    return sucesso({ ...caso, prioridade: nivel },
      `${gestor.nome} definiu prioridade ${NOMES_NIVEIS[nivel]}${abaixo ? ` (as áreas sugeriam ${NOMES_NIVEIS[sugerida]})` : ''}.`);
  }

  // 'AAAA-MM-DD' que existe no calendário
  function dataValida(texto) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(texto || '')) return false;
    const d = new Date(`${texto}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(texto);
  }

  // ate e hoje: 'AAAA-MM-DD'
  function definirProximoPasso(caso, gestor, { texto, area, ate }, hoje) {
    const erro = verificar(caso, gestor, responde(caso, gestor), SO_RESPONSAVEL);
    if (erro) return falha(erro);
    if (!texto.trim()) return falha('Escreva o que será feito.');
    if (caso.areaResponsavel !== area && !caso.areasApoio.includes(area)) return falha('Escolha uma área que está no caso.');
    if (!dataValida(ate)) return falha('Escolha a data limite.');
    if (ate < hoje) return falha('A data limite já passou. Escolha hoje ou depois.');
    const [ano, mes, dia] = ate.split('-');
    return sucesso({ ...caso, proximoPasso: { texto: texto.trim(), area, ate } },
      `Próximo passo: ${nomeArea(area)}, até ${dia}/${mes}/${ano}: ${texto.trim()}`);
  }

  // Prioridade e próximo passo de uma vez. Sai de "A debater" sozinho.
  function combinarPlano(caso, gestor, { prioridade, texto, area, ate }, hoje) {
    const passo = definirProximoPasso(caso, gestor, { texto, area, ate }, hoje);
    if (passo.erro) return passo;
    const final = prioridade === caso.prioridade
      ? sucesso(passo.caso) : definirPrioridade(passo.caso, gestor, prioridade);
    if (final.erro) return final;
    const pronto = final.caso.situacao === 'debater' && !pendencias(final.caso).length;
    return sucesso(pronto ? { ...final.caso, situacao: 'combinado' } : final.caso, ...final.avisos, ...passo.avisos);
  }

  function mover(caso, gestor, situacao) {
    const erro = verificar(caso, gestor, responde(caso, gestor), SO_RESPONSAVEL);
    if (erro) return falha(erro);
    if (!['debater', 'combinado', 'execucao'].includes(situacao)) return falha('Situação inválida.');
    if (situacao === caso.situacao) return falha('O caso já está nesta coluna.');
    const falta = situacao === 'debater' ? [] : pendencias(caso);
    if (falta.length) return falha(`Falta definir: ${falta.join(', ')}.`);
    return sucesso({ ...caso, situacao },
      `${gestor.nome} moveu o caso para "${SITUACOES.find(s => s.id === situacao).nome}".`);
  }

  function reabrir(caso, gestor, casos) {
    if (estaAberto(caso)) return falha('O caso já está aberto.');
    if (!responde(caso, gestor)) return falha(SO_RESPONSAVEL);
    const emOutro = caso.relatos.map(r => casoDoRelato(casos, r.idRelato)).find(Boolean);
    if (emOutro) return falha(`Um relato deste caso já está no caso #${emOutro.id}.`);
    return sucesso({ ...caso, situacao: 'debater', encerradoEm: null, sugerirReabrir: false },
      `${gestor.nome} reabriu o caso.`);
  }

  /* ---------- Conclusão: dá baixa nos relatos do app do cidadão ----------
     cidadao: { checkins, autorais, pessoas, usuario }, como estão salvos.
     As conclusões devolvem "cidadao" atualizado, para salvar tudo junto,
     e "baixas": os ids dos relatos que viraram resolvidos.
     Relatos em avaliação não mudam: seguem na votação normal. */

  function darBaixa(ids, gestor, cidadao, agora) {
    let { checkins, usuario } = cidadao;
    const pessoas = { ...cidadao.pessoas };
    const baixas = [];

    const aplicar = (id, resultado) => {
      resultado.efeitos.forEach(e => {
        if (usuario && e.idPessoa === usuario.id) usuario = V.aplicarEfeito(usuario, e);
        else if (pessoas[e.idPessoa]) pessoas[e.idPessoa] = V.aplicarEfeito(pessoas[e.idPessoa], e);
      });
      checkins = resultado.relato
        ? checkins.map(c => (c.id === id ? resultado.relato : c))
        : checkins.filter(c => c.id !== id);
    };

    ids.forEach(id => {
      let relato = checkins.find(c => c.id === id);
      // Fecha prazos vencidos antes de dar a baixa
      while (relato) {
        const passo = V.processarTempo(relato, agora);
        if (!passo.evento) break;
        aplicar(id, passo);
        relato = passo.relato;
      }
      if (!relato) return;
      const baixa = V.resolverPorModerador(relato, agora);
      if (!baixa.evento) return;
      const concluidoPor = { nome: gestor.nome, area: gestor.area };
      aplicar(id, { ...baixa, relato: { ...baixa.relato, concluidoPor } });
      baixas.push(id);
    });

    const autorais = cidadao.autorais.map(a => checkins.find(c => c.id === a.id)).filter(Boolean);
    return { cidadao: { checkins, autorais, pessoas, usuario }, baixas };
  }

  const encerrar = (caso, agora) =>
    ({ ...caso, situacao: 'concluido', pedido: null, encerradoEm: agora, sugerirReabrir: false });

  function concluir(caso, gestor, cidadao, agora) {
    const erro = verificar(caso, gestor, responde(caso, gestor), SO_RESPONSAVEL);
    if (erro) return falha(erro);
    if (!caso.areaResponsavel) return falha('Defina uma área responsável antes de concluir.');

    const { cidadao: atualizado, baixas } = darBaixa(caso.relatos.map(r => r.idRelato), gestor, cidadao, agora);
    const { caso: emDia } = sincronizar(caso, atualizado.checkins);
    const naVotacao = emDia.relatos.filter(r => r.ultimoStatus === 'em_avaliacao').length;
    return {
      ...sucesso(encerrar(emDia, agora),
        `${gestor.nome} concluiu o caso. Relatos marcados como resolvidos: ${baixas.length}.` +
          (naVotacao ? ` Ainda em avaliação pelos moradores: ${naVotacao}.` : '')),
      cidadao: atualizado,
      baixas
    };
  }

  // Conclui um relato só. Se ele está num caso, o caso é avisado; se era
  // o último em aberto, o caso termina junto ("caso" vem null se não há).
  function concluirRelato({ idRelato, gestor, casos, cidadao, agora }) {
    const relato = cidadao.checkins.find(c => c.id === idRelato);
    if (!relato) return falha('Este relato saiu do app.');
    if (!cuidaDoRelato(relato, gestor, casos)) return falha('Só a área que cuida deste relato ou a Coordenação pode concluir.');
    if (relato.status === 'em_avaliacao') return falha('Os moradores ainda não confirmaram este relato.');
    const { cidadao: atualizado, baixas } = darBaixa([idRelato], gestor, cidadao, agora);
    if (!baixas.length) return falha('Este relato já foi encerrado.');

    const antes = casoDoRelato(casos, idRelato);
    if (!antes) return { ...sucesso(null), cidadao: atualizado, baixas };
    const { caso } = sincronizar(antes, atualizado.checkins);
    const acabou = !caso.relatos.some(r => ['ativo', 'em_avaliacao'].includes(r.ultimoStatus));
    return {
      ...sucesso(acabou ? encerrar(caso, agora) : caso,
        `${gestor.nome} concluiu o relato "${buscarCategoria(relato.categoria).nome}".` +
          (acabou ? ' Era o último em aberto: caso concluído.' : '')),
      cidadao: atualizado,
      baixas
    };
  }

  /* ---------- O que muda sozinho ---------- */

  const TEXTOS_STATUS = {
    ativo: 'foi confirmado pelos moradores.',
    resolvido: 'foi resolvido: moradores ou moderação indicam que acabou. Confirmem e concluam.',
    expirado: 'expirou: ninguém reconfirmou. Isso não quer dizer que foi resolvido.',
    falso: 'foi considerado falso pelos moradores. Reavaliem.',
    excluido: 'saiu do app (sem votos suficientes ou apagado). Reavaliem.'
  };

  // Compara o caso com os relatos atuais. Os avisos têm "chave" para não
  // se repetirem quando duas abas percebem a mudança ao mesmo tempo.
  function sincronizar(caso, checkins) {
    const avisos = [];
    let sugerirReabrir = caso.sugerirReabrir;
    const relatos = caso.relatos.map(r => {
      const atual = checkins.find(c => c.id === r.idRelato);
      // Os falsos somem do app depois de um tempo: aqui continuam como falsos
      const status = atual ? atual.status : r.ultimoStatus === 'falso' ? 'falso' : 'excluido';
      if (status !== r.ultimoStatus) {
        const voltou = !estaAberto(caso) && status === 'ativo';
        if (voltou) sugerirReabrir = true;
        if (estaAberto(caso) || voltou) {
          avisos.push({
            chave: `relato:${r.idRelato}:${status}`,
            texto: `O relato "${buscarCategoria(r.copia.categoria).nome}" ${TEXTOS_STATUS[status] || `agora está ${status}.`}` +
              (voltou ? ' Considerem reabrir o caso.' : '')
          });
        }
      }
      return { ...r, ultimoStatus: status, copia: atual ? copiar(atual) : r.copia };
    });
    const novo = { ...caso, relatos, sugerirReabrir };
    return { caso: novo, avisos, mudou: JSON.stringify(novo) !== JSON.stringify(caso) };
  }

  // Pedido sem resposta no prazo vira impasse
  function processarPedido(caso, agora) {
    const nada = { caso, avisos: [], mudou: false };
    if (!estaAberto(caso) || !caso.pedido) return nada;
    if (caso.pedido.em > agora) {
      // O relógio da simulação voltou: recomeça a contar de agora
      return { caso: { ...caso, pedido: { ...caso.pedido, em: agora } }, avisos: [], mudou: true };
    }
    const prazo = caso.riscoVida ? REGRAS.prazoAceiteRisco : REGRAS.prazoAceite;
    if (agora - caso.pedido.em < prazo) return nada;
    return {
      caso: impasse(caso),
      avisos: [{
        chave: `pedido:${caso.pedido.em}`,
        texto: `${nomeArea(caso.pedido.paraArea)} não respondeu no prazo. O caso está sem responsável.`
      }],
      mudou: true
    };
  }

  /* ---------- Conversas ----------
     Tudo é por REGIÃO: não existe canal nacional.
     Canais: 'geral:<região>', 'area:<área>:<região>' e 'caso:<número>' */

  const canalDoCaso = id => `caso:${id}`;
  const canalGeral = g => `geral:${g.regiao}`;
  const canalInterno = g => (ehCoordenacao(g) ? null : `area:${g.area}:${g.regiao}`);

  function podeLer(canal, gestor, casos) {
    if (!canal.startsWith('caso:')) return [canalGeral(gestor), canalInterno(gestor)].includes(canal);
    const caso = casos.find(c => canalDoCaso(c.id) === canal);
    return Boolean(caso) && daRegiao(caso, gestor);
  }

  function podeEscrever(canal, gestor, casos) {
    if (!podeLer(canal, gestor, casos)) return false;
    const caso = casos.find(c => canalDoCaso(c.id) === canal);
    return !caso || participa(caso, gestor);
  }

  const proximoId = lista => lista.reduce((maior, x) => Math.max(maior, x.id), 0) + 1;

  // tipo: 'mensagem' ou 'decisao'. Devolve { erro } ou { erro: null, mensagem }
  function escrever({ canal, gestor, texto, tipo = 'mensagem', mensagens, casos, agora }) {
    if (!texto.trim()) return falha('Escreva uma mensagem.');
    if (!podeEscrever(canal, gestor, casos)) {
      return falha('Participe do caso para escrever na conversa.');
    }
    if (tipo === 'decisao') {
      const caso = canal.startsWith('caso:') && casos.find(c => c.id === Number(canal.slice(5)));
      if (!caso) return falha('Decisões são registradas dentro de um caso.');
      const erro = verificar(caso, gestor, responde(caso, gestor), SO_RESPONSAVEL);
      if (erro) return falha(erro);
    }
    return {
      erro: null,
      mensagem: {
        id: proximoId(mensagens), canal, idGestor: gestor.id, tipo,
        texto: texto.trim(), em: agora, apagada: false
      }
    };
  }

  // Acrescenta avisos do sistema (textos ou { chave, texto })
  function comAvisos(mensagens, canal, avisos, idGestor, agora) {
    return avisos.reduce((lista, aviso) => {
      const { chave = null, texto } = typeof aviso === 'string' ? { texto: aviso } : aviso;
      if (chave && lista.some(m => m.canal === canal && m.chave === chave)) return lista;
      return [...lista, {
        id: proximoId(lista), canal, idGestor, tipo: 'sistema', texto, chave,
        em: agora, apagada: false
      }];
    }, mensagens);
  }

  // A mensagem some, mas fica a marca de que existiu
  function apagarMensagem(mensagens, id, gestor) {
    return mensagens.map(m =>
      (m.id === id && m.idGestor === gestor.id && m.tipo !== 'sistema'
        ? { ...m, texto: '', apagada: true }
        : m));
  }

  function ultimaDecisao(mensagens, idCaso) {
    return mensagens.filter(m =>
      m.canal === canalDoCaso(idCaso) && m.tipo === 'decisao' && !m.apagada).at(-1) || null;
  }

  // leituras: { 'idGestor|canal': id da última mensagem lida }
  const chaveLeitura = (gestor, canal) => `${gestor.id}|${canal}`;

  function naoLidas(mensagens, leituras, gestor, canal) {
    const lidoAte = leituras[chaveLeitura(gestor, canal)] || 0;
    return mensagens.filter(m => m.canal === canal && m.id > lidoAte && m.idGestor !== gestor.id).length;
  }

  // Dados salvos antes das regiões: tudo era um grupo só. Casos vão para
  // a região dos relatos; os canais, para "regiaoPadrao".
  function migrarRegioes({ casos, mensagens, leituras }, regiaoPadrao) {
    const novos = casos.map(c => (c.regiao ? c : { ...c, regiao: regiaoDe(c.relatos[0].copia) }));
    const canalNovo = canal => (/^(geral|area:[^:]+)$/.test(canal) ? `${canal}:${regiaoPadrao}` : canal);
    const idNovo = (id, canal) => {
      if (!id || id.includes(':')) return id;
      const caso = novos.find(c => canalDoCaso(c.id) === canal);
      return `${caso ? caso.regiao : regiaoPadrao}:${id}`;
    };
    return {
      casos: novos,
      mensagens: mensagens.map(({ citaCaso, ...m }) => ({
        ...m,
        canal: canalNovo(m.canal),
        idGestor: idNovo(m.idGestor, m.canal),
        texto: citaCaso ? `${m.texto} (#${citaCaso})` : m.texto
      })),
      leituras: Object.fromEntries(Object.entries(leituras).map(([chave, lido]) => {
        const [id, canal] = chave.split('|');
        return [`${idNovo(id, canal)}|${canalNovo(canal)}`, lido];
      }))
    };
  }

  return {
    REGRAS, COORDENACAO, SITUACOES, NIVEIS, NOMES_NIVEIS, NOMES_STATUS,
    buscarArea, nomeArea, areaDaCategoria, ehCoordenacao, estaAberto, responde, envolvida, participa,
    semResponsavel, casoDoRelato, cuidaDoRelato, impedimento, sugerirCaso, sugerirPrioridade, ordenar, pendencias,
    atrasado, tarefa,
    abrirCaso, juntarRelato, tirarRelato,
    pedirResponsavel, responderPedido, oferecer, chamarArea, tirarApoio,
    marcarUrgencia, marcarRisco, definirPrioridade, definirProximoPasso, combinarPlano, mover,
    concluir, concluirRelato, reabrir,
    sincronizar, processarPedido,
    regiaoDe, nomeRegiao, daRegiao, migrarRegioes,
    canalDoCaso, canalGeral, canalInterno, podeLer, podeEscrever, proximoId, escrever, comAvisos, apagarMensagem,
    ultimaDecisao, chaveLeitura, naoLidas
  };
})();

// No navegador "module" não existe; no node, exporta para os testes
if (typeof module !== 'undefined') module.exports = Gestao;
