/* =========================================================
   BugCity – regras dos comunicados
   ITEC Scholars · Desafio 3

   Um comunicado é um recado público de um gestor sobre um relato.
   O app dos gestores escreve; o app do cidadão só lê.

   Só REGRAS: nada aqui mexe na tela (DOM) nem no localStorage, e
   as funções não alteram o que recebem. Quem PODE escrever (área e
   região) é conferido em js/gestao.js.

   Comunicado: { id, idRelato, area, idGestor, nomeGestor, texto,
                 em, apagado }
   ========================================================= */

const Comunicados = (() => {
  const CHAVE = 'bugcity_comunicados'; // no localStorage
  const LIMITE = 280;                  // caracteres

  const MINUTO = 60 * 1000;
  const HORA = 60 * MINUTO;
  const DIA = 24 * HORA;

  const falha = erro => ({ erro });

  // Texto salvo -> lista. Ausente ou estragado vira lista vazia.
  function ler(json) {
    try {
      const lista = JSON.parse(json);
      return Array.isArray(lista)
        ? lista.filter(c => c && c.id && c.idRelato && typeof c.texto === 'string')
        : [];
    } catch {
      return [];
    }
  }

  // Do mais novo para o mais antigo. O id desempata.
  const maisNovoPrimeiro = (a, b) => b.em - a.em || b.id - a.id;

  function doRelato(lista, idRelato) {
    return lista.filter(c => c.idRelato === idRelato && !c.apagado).sort(maisNovoPrimeiro);
  }

  function criar({ lista, relato, gestor, texto, agora }) {
    const limpo = String(texto ?? '').trim();
    if (!relato) return falha('Este relato não existe mais.');
    if (!limpo) return falha('Escreva o comunicado.');
    if (limpo.length > LIMITE) return falha(`O comunicado pode ter até ${LIMITE} caracteres.`);
    const ultimo = doRelato(lista, relato.id)[0];
    if (ultimo && ultimo.texto === limpo) return falha('Este comunicado já foi enviado.');

    return {
      comunicado: {
        id: lista.reduce((id, c) => Math.max(id, c.id + 1), agora),
        idRelato: relato.id,
        area: gestor.area,
        idGestor: gestor.id,
        nomeGestor: gestor.nome,
        texto: limpo,
        // Nunca antes do último: a demonstração pode voltar o relógio
        em: Math.max(agora, ultimo ? ultimo.em : 0),
        apagado: false
      }
    };
  }

  // Só quem escreveu apaga
  function apagar(lista, id, gestor) {
    const alvo = lista.find(c => c.id === id && !c.apagado);
    if (!alvo) return falha('Este comunicado não existe mais.');
    if (alvo.idGestor !== gestor.id) return falha('Só quem escreveu pode apagar o comunicado.');
    return { lista: lista.map(c => (c === alvo ? { ...c, apagado: true, texto: '' } : c)) };
  }

  /* ---------- App do cidadão ---------- */

  // Desde quando o relato interessa à pessoa: o autor, desde sempre;
  // quem votou, desde o primeiro voto. null = não participa.
  function participaDesde(relato, idPessoa) {
    if (relato.idUsuario === idPessoa) return 0;
    const votos = (relato.votos || []).filter(v => v.idPessoa === idPessoa).map(v => v.em);
    return votos.length ? Math.min(...votos) : null;
  }

  // Comunicados de que a pessoa deve ser avisada: [{ comunicado, relato }].
  // Os de relatos que já foram apagados ficam de fora.
  function paraPessoa(lista, relatos, idPessoa) {
    return relatos.flatMap(relato => {
      const desde = participaDesde(relato, idPessoa);
      if (desde === null) return [];
      return doRelato(lista, relato.id)
        .filter(c => c.em >= desde)
        .map(comunicado => ({ comunicado, relato }));
    }).sort((a, b) => maisNovoPrimeiro(a.comunicado, b.comunicado));
  }

  function haQuantoTempo(em, agora) {
    const ms = agora - em;
    if (ms < MINUTO) return 'agora mesmo';
    if (ms < HORA) return `há ${Math.floor(ms / MINUTO)} min`;
    if (ms < DIA) return `há ${Math.floor(ms / HORA)} h`;
    const dias = Math.floor(ms / DIA);
    if (dias <= 30) return `há ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
    return `em ${new Date(em).toLocaleDateString('pt-BR')}`;
  }

  return { CHAVE, LIMITE, ler, doRelato, criar, apagar, paraPessoa, haQuantoTempo };
})();

// No navegador "module" não existe; no node, exporta para os testes
if (typeof module !== 'undefined') module.exports = Comunicados;
