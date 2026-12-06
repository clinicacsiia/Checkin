---
name: site-cenas-3d
description: Transforma um site/formulário do dono em uma experiência com imagens e cenas three.js (simulação 3D leve), planejando uma cena por pergunta e vários vídeos a partir das perguntas. Use quando o dono pedir "cenas 3D", "simulação", "three.js", "vídeos das perguntas" ou "deixar o site com imagens e 3D".
---

# Site com imagens e cenas 3D (three.js)

Versão 1.0 — 04/12/2026 / Mudança: primeira versão, criada a partir do Checkin CSI.

Responda em **português do Brasil, em linguagem simples**. Entregue links diretos. Segredo nunca vai para repositório nem página publicada.

## Quando usar
O dono quer que um site (formulário, fluxo por etapas, apresentação) ganhe **imagens e cenas 3D** que ajudem a pessoa a entender e a concluir a tarefa, e/ou **vídeos** feitos a partir das mesmas perguntas.

## Princípio
**A cena ajuda a entender; ela nunca é o caminho.** O texto, os campos e os botões funcionam sem a cena. Comece leve e só suba de nível se o aparelho aguentar.

## Passo a passo
1. **Ler as regras do repositório** (`CLAUDE.md`, `docs/`): marca, cores, privacidade, "sem build", como versionar. Seguir antes de qualquer coisa. Usar só variáveis de cor do design.
2. **Mapear as perguntas**: listar cada tela/pergunta do formulário. Para cada uma, escrever em 1 linha **o que a pessoa precisa entender** e **qual cena mostra isso** (objeto, movimento, câmera, 4–5 s em loop). Gravar em `docs/roteiro-cenas.md` + `docs/roteiro-cenas.json`.
3. **Definir o layout de cada tela** em 4 faixas fixas: cena → pergunta (h1 com foco) → campos → botões. Mostrar ao dono **uma imagem de como vai ficar** (mockup) antes de aplicar no site.
4. **Escolher o nível da cena** (sempre com o anterior como alternativa):
   1. SVG animado inline (padrão, ~poucos KB);
   2. three.js carregado **sob demanda**;
   3. vídeo curto em loop sem som, só se o dono pedir.
5. **Aplicar three.js sem build**: arquivo do three dentro do repositório (`vendor/three/`, versão fixa, módulo ES) com `importmap`; nada de CDN em produção do cliente. Cena em `js/cena3d.js` (só desenho, sem regra de negócio). Descrição das cenas em dados (`docs/roteiro-cenas.json`); **nunca** deixar a IA gerar código para o navegador executar, só o JSON da cena, validado.
6. **Carregar com cuidado**: só depois de a tela estar usável; só se `WebGL` ok, sem "reduzir movimento" (`prefers-reduced-motion`), rede/aparelho razoáveis; pausar quando a aba some. Se falhar, ficar no SVG ou sem cena. Cena é determinística: `setTime(t)`, sem estado, sem `Math.random`.
7. **Vídeos (vários, não um)**: a partir das perguntas, imaginar 3–6 vídeos curtos com propósitos diferentes (visão geral, segurança, público específico, ajuda quando dá erro). Escrever no contrato `roteiro.json` (modo B, 1080x1920@30). Para renderizar o MP4, **invocar a skill `anthropic-skills:video-reels-simulacao-3d`** passando o roteiro. Saúde: sem promessa clínica, sem preço/telefone inventado.
8. **Verificar**: teste automatizado abre o site, percorre as etapas com dados fictícios e falha se houver erro no console; tirar screenshots; olhar de verdade. Conferir peso (≤ 150 KB de cenas além do three.js), legibilidade, foco e leitor de tela.
9. **Entregar**: trocar `VERSAO` e `?v=`, commit, push na branch da sessão, PR em rascunho, e **publicar uma versão para o dono testar** (artefato privado) com o link.

## Regras que não mudam
- Nenhum dado real de pessoa em cena, legenda, arquivo ou log. Repositório público: fotos só **cortadas** sem terceiros, placas ou rostos.
- Logo e mascote só os oficiais fornecidos pelo dono. Nunca inventar.
- Cores só do design do projeto. Alvos de toque ≥ 44 px, letra ≥ 16 px, foco visível, mensagens em `aria-live`.
- Todo arquivo de código novo começa com comentário de cabeçalho: fluxograma `entrada → validação → lógica → saída` e `Versão X.Y — DD/MM/AAAA / Mudança: ...`.
- Contar honestamente o que **não** foi testado (ex.: celular real, rede lenta).

## Armadilhas já vistas
- Pedir imagem à IA com frase vaga gera algo sem relação (saiu um robô tocando um corpo). Descreva cena, estilo, cores e "sem pessoas, sem texto".
- A imagem gerada pelo conector pode chegar pequena (200 px); para o site, peça o arquivo grande ao dono ou desenhe em SVG.
- Fotos reais do prédio costumam ter carros e pessoas: cortar antes de versionar.
- Cena 3D pesada em celular simples trava justamente quem mais precisa: sempre ter alternativa leve.
