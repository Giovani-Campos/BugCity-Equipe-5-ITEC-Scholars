# BugCity Gestores: proposta

> Situação em 30/12/2026: a **etapa 1 está implementada** (demonstração, sem servidor). As etapas 2 e 3 continuam como proposta.

## Como testar a etapa 1

1. Na pasta do projeto, rode `python -m http.server 8000`.
2. Abra `http://localhost:8000` uma vez. O app do cidadão cria os relatos.
3. Abra `http://localhost:8000/gestores.html` e escolha uma pessoa.
4. Abra outra janela do **mesmo navegador** em `gestores.html` e escolha alguém de outra área, na mesma região. As duas conversam entre si.
5. Testes das regras: `node testes/gestao.test.js`.

As pessoas e o botão "🧪 Simular" são fictícios. Para testar prazos, use "avançar o relógio" no painel 🧪 do app do cidadão.

## Resumo

O app de gestores é uma **página separada** (`gestores.html`), no mesmo projeto, com três partes: **relatos**, **casos** e **conversas**.

A maior parte do trabalho é simples: ver os relatos ativos da própria área e marcar como concluído o que foi resolvido. Isso se faz direto na lista.

Quando o problema depende de várias áreas, elas abrem um **caso**. Ele junta um ou mais relatos que são o mesmo problema e tem uma área responsável, áreas de apoio, uma conversa própria e um plano. Assim, o debate sempre termina em "quem faz o quê, até quando".

Tudo é separado por **região**: um gestor só vê relatos, casos e conversas da região dele. Em cada região há um canal para **todas as áreas** e um canal **só da área**.

A primeira versão funciona sem servidor, como demonstração em um só navegador. Para gestores em aparelhos diferentes, é preciso um servidor com login. A sugestão é o Supabase.

## Objetivo

- Os gestores veem no mapa os mesmos problemas que os cidadãos relatam.
- Cada área conversa internamente e com as outras.
- O grupo decide o que resolver primeiro, e a decisão fica registrada.

O app dá errado se virar mais um grupo de mensagens em que as decisões se perdem.

## Abordagens comparadas

### Produto

| Abordagem | Ponto forte | Onde falha |
|---|---|---|
| **A. Canais por área**, como um grupo de mensagens | Fácil de entender e bom para organizar o grupo | A conversa fica longe do mapa. Quem chega depois não acha a decisão |
| **B. Conversa em cada relato** | O debate fica junto do problema | Um alagamento gera 3 relatos e 3 conversas. Se o relato é excluído, a conversa some |
| **C. Quadro de prioridades**, sem conversa | Mostra o que está parado e com quem | Mostra a decisão, mas não o motivo. O debate vai para outro app |
| **D. Casos + quadro + canais** (escolhida) | Junta relatos, debate e decisão, e sobrevive ao sumiço do relato | É a mais trabalhosa, por isso a primeira versão é enxuta |

### Parte técnica

| Opção | A favor | Contra |
|---|---|---|
| Área dentro do app do cidadão | Reaproveita tudo | O app foi feito para celular (480 px) e o quadro pede tela larga. O cidadão baixaria o código dos gestores |
| **Página separada, mesmo projeto** (escolhida) | Tela larga, reaproveita `dados.js` e `verificacao.js`, e depois o acesso pode ser fechado | Duas abas gravam nos mesmos dados (veja "Cuidados") |
| Só `localStorage` | Não precisa de conta nem de internet para os dados | **Não envia mensagens entre aparelhos.** Serve só para demonstração |
| Firebase | Login e tempo real prontos | As regras de votação precisam rodar no servidor, e a tabela de preços lista Cloud Functions só no plano pago por uso |
| **Supabase** (escolhido para a etapa 2) | Banco, login, tempo real e funções no servidor fazem parte de todo projeto | O projeto gratuito pausa após uma semana sem uso. É preciso reativá-lo antes de uma apresentação |

Os limites dos planos mudam. Confira as páginas oficiais antes de criar a conta: [preços do Supabase](https://supabase.com/pricing.md), [pausa do Supabase](https://supabase.com/docs/guides/platform/free-project-pausing) e [preços do Firebase](https://firebase.google.com/pricing?hl=pt-br).

## Como a ideia evoluiu

| Rodada | Crítica | O que mudou |
|---|---|---|
| **1** | Canais perdem a decisão, e o quadro sozinho perde o motivo | Juntei a conversa em cada relato (B) com o quadro (C) |
| **2** | Alagamento, bueiro entupido e boca de lobo quebrada na mesma esquina viravam três debates. Um relato excluído levava a conversa junto | Nasceu o **caso**, que reúne relatos e guarda uma cópia do essencial de cada um |
| **3** | Duas áreas diziam "é da outra" e o caso ficava parado. Quem entrava depois precisava ler tudo | A troca de responsável passou a exigir **aceite**. Entraram a lista **Sem responsável**, o desempate pela Coordenação e o **resumo fixo** no topo |
| **4** | Assuntos sem relato, como escala ou reunião, não tinham lugar | Entraram o canal geral e os canais internos. A decisão continua valendo só dentro do caso |
| **5** | Repassei todos os cenários e nada mudou no desenho | Fiz a primeira versão |
| **6** | No uso, a primeira versão ficou confusa: 16 botões num caso, e era preciso abrir um caso para dar baixa num relato | A lista de relatos virou a tela inicial, com conclusão direta. O caso virou opcional e mostra um botão principal por vez |
| **7** | Um canal nacional misturaria cidades | Tudo passou a ser separado por **região** |

### Os cenários no desenho final

- **Alagamento com várias áreas:** um caso com três relatos. Obras e Drenagem responde, e Defesa Civil e Limpeza apoiam na mesma conversa.
- **"Isso é da outra área":** a responsável atual continua até a outra aceitar. Se houver recusa, o caso vai para "Sem responsável" e a Coordenação decide.
- **Gestor que chega no meio:** o topo do caso mostra responsável, prioridade, última decisão e próximo passo.
- **Relato que expira ou some:** o caso continua, com um aviso. O grupo decide se encerra ou mantém.

## Áreas

São 6 áreas para as 30 categorias de problema. A área é escolhida pela **categoria**, e não pelo grupo de `dados.js`, porque um mesmo grupo mistura responsáveis. Em "Lixo e saneamento", por exemplo, há lixo, dengue e esgoto.

| Área | Categorias pelas quais responde |
|---|---|
| 🧹 **Limpeza Urbana** | lixo em bueiro, lixo/entulho, lote vago |
| 🩺 **Saúde** | água parada, pragas, pessoa ou animal exposto ao calor |
| 🚧 **Obras e Drenagem** | alagamento, córrego assoreado, cratera, boca de lobo, ponto de ônibus sem cobertura, sala sem ventilação |
| ⛑️ **Defesa Civil** | trinca, encosta, água minando, árvore ou poste com risco, fio ou poste caído, destelhamento |
| 🚰 **Água e Energia** | esgoto, falta d'água, vazamento, falta de energia |
| 🌳 **Meio Ambiente** | rua sem árvores, nascente secando, mato seco, queimada, queima de lixo, poeira, corte ilegal, praça abandonada |

**Apoio sugerido ao abrir o caso** (dá para tirar ou acrescentar áreas):

| Categoria | Áreas de apoio |
|---|---|
| Alagamento | Defesa Civil, Limpeza Urbana |
| Lixo em bueiro | Obras e Drenagem |
| Córrego assoreado | Limpeza Urbana |
| Cratera | Defesa Civil |
| Esgoto, lote vago, falta d'água | Saúde |
| Queimada | Defesa Civil, Saúde |
| Queima de lixo | Limpeza Urbana |
| Mato seco | Defesa Civil |
| Fio ou poste caído | Água e Energia |
| Árvore ou poste com risco | Meio Ambiente |

"Coisas boas" e medições não abrem caso. Elas aparecem no mapa como informação: o nível da água, por exemplo, ajuda no debate de um alagamento.

**Papéis:** *gestor* participa e decide pela própria área. *Coordenação* também resolve impasses entre áreas.

## Telas

### 1. Relatos (tela inicial)

```
┌────────────────────────────────────────────────────────────┐
│ BugCity   [Relatos 3]  Casos 1  Conversas    Rui·Obras·BH  │
├────────────────────────────────┬───────────────────────────┤
│ [Ativos 3] [Em avaliação 1]    │                           │
│ [Concluídos 8]  [Minha área ▾] │                           │
│ ┌────────────────────────────┐ │          mapa             │
│ │ 🌊 Ponto de alagamento      │ │           🌊              │
│ │ "Carros ilhados..."        │ │                 🕳️        │
│ │ [✓ Marcar como concluído]  │ │                           │
│ │ [📢 Avisar moradores]       │ │                           │
│ │ [Trabalhar com outras áreas]│ │                           │
│ └────────────────────────────┘ │                           │
└────────────────────────────────┴───────────────────────────┘
```

- **Marcar como concluído** só aparece em relatos confirmados, para a área que cuida deles, para a responsável pelo caso ou para a Coordenação. Aceita uma mensagem opcional aos moradores.
- **Avisar moradores** publica um comunicado no relato, que todos podem ler no app do cidadão.
- **Trabalhar com outras áreas** abre um caso ou junta o relato a um que já existe. O app sugere os casos a menos de 200 m.

### 2. Casos

No topo, **"Para você agora"** mostra os casos que esperam uma ação daquele gestor e o motivo: aceitar, combinar o plano, prazo vencido. Abaixo fica o quadro, com A debater, Combinado, Em execução e Concluído. Em cada coluna, os casos com risco à vida vêm primeiro.

### 3. Um caso

```
┌ #12 Alagamento na rua da escola ─┬─ Conversa do caso ───────┐
│ A debater ▸ Combinado ▸ ...      │ 🧹 Bia: equipe amanhã     │
│ Falta combinar o que fazer.      │ ⛑️ Léo: há idosos na rua  │
│ [Combinar o plano]               │ ✅ DECISÃO (🚧 Rui): ...  │
│ Quão urgente é? [baixa] [média]  │                          │
│ [alta] [🔴 risco à vida]          │                          │
│ Relatos, com foto e "Como chegar"│ [mensagem...]            │
│ ▸ Mais opções                    │ [Enviar] [Registrar decisão]│
└──────────────────────────────────┴──────────────────────────┘
```

Só o próximo passo aparece como botão principal. As ações raras, como trocar a responsável ou voltar para o debate, ficam em "Mais opções".

### 4. Conversas

Um canal com todas as áreas da região, um só da área e os casos em que ela participa. Escrever `#12` numa mensagem cria um atalho para o caso 12.

## Como a conversa funciona

- **Região:** nenhuma conversa é nacional. Cada canal pertence a uma região.
- **Todas as áreas:** todos os gestores da região leem e escrevem.
- **Só da área:** só a própria área, naquela região, lê e escreve.
- **Caso:** todos os gestores da região podem ler. Escrevem a área responsável, as de apoio e a Coordenação. Quem quiser participar entra como apoio.
- **Chamar outra área** a inclui como apoio e gera um aviso para ela.
- **Decisão** é uma mensagem especial, que vai para o topo do caso. Uma decisão nova substitui a anterior no topo, mas as duas ficam no histórico.
- **O sistema também escreve** no caso: mudança de responsável, prioridade ou relato.
- Mensagens não são editadas. Uma mensagem apagada deixa a marca "mensagem apagada".

## Como a prioridade é decidida

1. **Abrir:** qualquer gestor abre o caso. O app sugere a responsável pela categoria mais grave e ela recebe o pedido de aceite.
2. **Opinar:** cada área envolvida marca a urgência (baixa, média ou alta) com um toque.
3. **Risco à vida:** qualquer área envolvida pode marcar. O caso vai para o topo na hora, sem esperar debate. Só a responsável ou a Coordenação retira a marca, com um motivo.
4. **Definir:** a responsável escolhe a prioridade. O app sugere a maior urgência marcada. Se a escolha for menor que a sugerida, isso fica registrado na conversa.
5. **Combinar:** para sair de "A debater", o caso precisa de responsável que aceitou, prioridade e próximo passo com área e data. Tudo isso é preenchido num só formulário.
6. **Executar e concluir:** a responsável move o caso e o encerra.

**Impasse:** um caso vai para "Sem responsável" se a área recusar, ou se não responder em 24 h (4 h quando há risco à vida). A Coordenação então escolhe a responsável, e essa escolha não pode ser recusada.

## Encaixe com o sistema de verificação

| O que acontece com o relato | O que acontece no caso |
|---|---|
| **Em avaliação** | Pode ter caso, com o selo "em avaliação". Um risco grave não precisa esperar os votos |
| **Considerado falso** | O caso continua. Aviso: "foi considerado falso pelos moradores, reavaliem" |
| **Vira ativo** | O sistema avisa na conversa. Se o caso já estiver concluído, o app sugere reabrir |
| **Excluído** (sem votos suficientes ou apagado pelo autor) | O caso continua com a cópia. Aviso: "o relato saiu do app, reavaliem" |
| **Expirado** | Mesmo aviso. Expirar quer dizer que ninguém reconfirmou, e não que foi resolvido |
| **Resolvido pela comunidade** | Aviso: "moradores indicam que acabou". A área confirma e conclui |

- **Concluir** um relato ou um caso chama `resolverPorModerador()` para cada relato **ativo**. Quem votou "Não está aqui" e ainda não tinha sido julgado acerta, como já está previsto. A função não aceita relatos em avaliação, que seguem na votação normal.
- **Casos não mexem na votação.** Abrir ou debater um caso não muda prazo, status, reputação nem HP do bairro.
- **O cidadão não vê casos nem conversas.** Isso influenciaria os votos.
- **Área do moderador:** continua no app do cidadão como demonstração. Por enquanto, os dois lugares podem dar baixa num relato. A sugestão é deixar isso só nesta página depois.

## Dados

```js
gestor   = { id, nome, area, papel, regiao }    // id: 'mg:g5'; papel: 'gestor' | 'coordenacao'

caso     = { id, regiao, titulo, situacao,              // 'debater' | 'combinado' | 'execucao' | 'concluido'
             areaResponsavel,                   // null = sem responsável
             pedido: { paraArea, porGestor, em } /* ou null: aguardando aceite */,
             areasApoio: [],
             relatos: [{ idRelato, ultimoStatus,
                         copia: { categoria, descricao, gravidade, lat, lng, data } }],
             riscoVida, prioridade,
             urgencias: [{ area, nivel, motivo, idGestor, em }],
             proximoPasso: { texto, area, ate },
             criadoEm, encerradoEm }

mensagem = { id, canal,                         // 'geral:mg' | 'area:obras:mg' | 'caso:12'
             idGestor, tipo,                    // 'mensagem' | 'decisao' | 'sistema'
             texto, em, apagada }

leitura  = { idGestor, canal, lidoAte }         // para contar não lidas
```

A cópia do relato não inclui a foto, porque o `localStorage` guarda cerca de 5 MB e já é apertado. Se o relato sair do app, a foto se perde. Isso se resolve com servidor.

**Arquivos da etapa 1:** `gestores.html`, `css/gestores.css`, `js/gestao.js` (regras puras, no estilo de `verificacao.js`), `js/gestores.js` (telas) e `testes/gestao.test.js`. As áreas e os apoios entram em `js/dados.js`.

## Sem servidor e com servidor

| | Demonstração (sem servidor) | De verdade (com servidor) |
|---|---|---|
| **Entrar** | Escolher um gestor fictício numa lista | Login com conta criada pela Coordenação |
| **Mensagens** | Só entre abas do mesmo navegador | Entre quaisquer aparelhos, na hora |
| **Outros gestores** | Botão "simular respostas" | Pessoas reais |
| **Canal interno** | Só escondido na tela | Bloqueado pelo servidor |
| **Motivo da saída de um relato** | Aviso genérico | O servidor registra se foi falso, sem votos ou apagado |

**Para a apresentação:** duas janelas do mesmo navegador, cada uma com um gestor diferente, conversam de verdade usando o evento `storage`. O gestor escolhido fica no `sessionStorage`, separado em cada janela.

### Cuidados

- **Duas abas gravando nos mesmos relatos.** O app do cidadão guarda a lista na memória e a salva inteira. Se ele estiver aberto quando um gestor resolver um relato, poderia desfazer essa mudança. Por isso, o `app.js` recarrega os dados quando outra aba grava (evento `storage`).
- **Aplicar XP e reputação.** As duas páginas usam as mesmas funções de `js/verificacao.js`. Ao concluir um caso, `gestores.html` relê os dados salvos antes de gravar.
- **Dados pessoais.** Com usuários reais, fotos, localização e conversas entram na LGPD. Será preciso definir quem acessa e por quanto tempo os dados ficam guardados.

## Etapas

**1. Versão mínima, sem servidor (feita)**
- Lista de relatos com filtro por área, conclusão direta e avisos aos moradores
- Separação por região
- Abrir caso, juntar relatos e concluir
- Quadro com as quatro colunas e "Para você agora"
- Conversa do caso com decisões e resumo no topo
- Um canal com todas as áreas e um por área, em cada região
- Urgência, risco à vida, aceite e recusa
- Gestores fictícios e "simular respostas"
- Testes das regras com `node`

**2. Servidor**
- Supabase com login, papéis e mensagens em tempo real
- Votação e reputação julgadas no servidor
- O app do cidadão passa a usar os mesmos dados. Sem isso, os gestores não veem relatos de outros aparelhos

**3. Depois do uso real**
- Avisos no celular
- Selo "em atendimento" para o cidadão, só em relatos ativos
- Fotos na conversa e foto do serviço pronto
- Relatório por área: tempo até aceitar e até concluir

## Fora da proposta

Mensagens privadas entre duas pessoas, chamadas de voz ou vídeo, orçamento, controle de equipes e veículos, e integração com sistemas da prefeitura. Também não há prioridade calculada por fórmula: o app sugere, mas quem decide são as pessoas.

## Decisões em aberto

A etapa 1 segue as sugestões abaixo, mas elas ainda dependem da confirmação da equipe.

1. **O servidor entra agora ou depois?** Sugestão: depois. Fazer a etapa 1 para a apresentação e partir para o servidor quando o desenho for aprovado.
2. **Quem desempata entre áreas?** Sugestão: um papel de Coordenação. A alternativa é votação entre áreas, mais lenta e sujeita a empate.
3. **O cidadão vê que um relato está "em atendimento"?** Sugestão: sim, na etapa 3 e só em relatos ativos, sem mostrar a conversa.

As regiões são as 27 capitais, e cada relato vai para a mais próxima. Em produção, o certo é usar os limites dos municípios (IBGE).

As 6 áreas também são uma sugestão. Se a cidade de vocês se organiza de outro jeito, basta mudar a tabela.
