/* =========================================================
   BugCity – bairro e cidade dos relatos

   O relato só guarda latitude e longitude. O nome do bairro e da
   cidade vem do OpenStreetMap (Nominatim), o mesmo serviço do mapa.
   Cada local é perguntado UMA vez e a resposta fica guardada no
   aparelho, separada dos relatos.

   ATENÇÃO: o serviço gratuito aceita no máximo 1 pergunta por segundo.
   Em PRODUÇÃO, o servidor deve perguntar quando o relato é criado e
   guardar bairro e cidade junto com ele.
   ========================================================= */

const Lugares = (() => {
  const CHAVE = 'bugcity_lugares';
  const INTERVALO_MS = 1100; // entre uma pergunta e outra
  const SERVICO = 'https://nominatim.openstreetmap.org/reverse';

  // Relatos: 4 casas (cerca de 10 m). Posição da pessoa: 3 casas (cerca
  // de 100 m), para não perguntar a cada passo nem enviar o ponto exato.
  const chaveRelato = p => `${Number(p.lat).toFixed(4)},${Number(p.lng).toFixed(4)}`;
  const chavePessoa = p => `${Number(p.lat).toFixed(3)},${Number(p.lng).toFixed(3)}`;

  function endereco(chave) {
    const [lat, lng] = chave.split(',');
    return `${SERVICO}?format=jsonv2&zoom=16&addressdetails=1&accept-language=pt-BR&lat=${lat}&lon=${lng}`;
  }

  // Resposta do serviço -> { bairro, cidade, uf }. Campo que o mapa não
  // conhece fica vazio.
  function lerResposta(resposta) {
    const a = resposta?.address || {};
    return {
      bairro: a.suburb || a.neighbourhood || a.quarter || '',
      cidade: a.city || a.town || a.municipality || a.village || '',
      uf: String(a['ISO3166-2-lvl4'] || '').replace(/^BR-/, '')
    };
  }

  // "São Geraldo" e "sao geraldo" são iguais na busca
  const normalizar = texto => String(texto || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

  const idCidade = l => (l?.cidade ? `${normalizar(l.cidade)}|${l.uf}` : null);
  const idBairro = l => (l?.bairro ? `${normalizar(l.bairro)}|${idCidade(l) || ''}` : null);

  // Bairros dos relatos, na ordem em que aparecem, com o total de cada um.
  // Os de "sempre" entram primeiro, mesmo sem nenhum relato.
  function bairros(lugaresDosRelatos, sempre = []) {
    const achados = new Map();
    const incluir = (lugar, soma) => {
      const id = idBairro(lugar);
      if (!id) return;
      if (!achados.has(id)) achados.set(id, { id, ...lugar, total: 0 });
      achados.get(id).total += soma;
    };
    sempre.forEach(l => incluir(l, 0));
    lugaresDosRelatos.forEach(l => incluir(l, 1));
    return [...achados.values()];
  }

  // Quem começa com o texto digitado vem antes de quem só o contém
  function buscar(lista, texto) {
    const t = normalizar(texto);
    if (!t) return lista;
    const comeca = b => normalizar(b.bairro).startsWith(t);
    return lista
      .filter(b => normalizar(b.bairro).includes(t))
      .sort((a, b) => comeca(b) - comeca(a));
  }

  return {
    CHAVE, INTERVALO_MS, chaveRelato, chavePessoa, endereco, lerResposta,
    normalizar, idCidade, idBairro, bairros, buscar
  };
})();

// No navegador "module" não existe; no node, exporta para os testes
if (typeof module !== 'undefined') {
  module.exports = Lugares;
}
