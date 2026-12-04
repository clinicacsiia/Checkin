# Roteiro de cenas e vídeos do Checkin

Versão 1.0 — 04/12/2026 / Mudança: primeira versão (vários vídeos imaginados a partir das perguntas do formulário). Dados sempre fictícios.

Os detalhes de máquina estão em `docs/roteiro-cenas.json` (mesmo contrato `roteiro.json` da skill de vídeo 3D, modo B: só roteiro, sem vídeo de orador).

## 1. Como o formulário vai ficar (pensado para as cenas)
Cada pergunta é uma tela com **4 faixas fixas**, na mesma ordem, em todas as etapas:

| Faixa | Conteúdo | Regra |
|---|---|---|
| 1. Cena | Ilustração leve (SVG) e, por cima, a cena 3D da etapa quando o aparelho aguenta | Decorativa: tem `aria-label`; o texto da tela já diz tudo |
| 2. Pergunta | `h1` (recebe o foco a cada etapa) + 1 frase de apoio | Letra ≥ 16 px |
| 3. Campos | Só os campos daquela pergunta | Alvos de toque ≥ 44 px |
| 4. Botões | Voltar / Continuar, fixos embaixo | Sempre alcançáveis com o polegar |

Níveis da cena, do mais leve ao mais pesado (o site escolhe sozinho):
1. **SVG animado** (hoje): ~12 KB no total, roda em qualquer celular.
2. **three.js sob demanda**: só baixa quando o aparelho é bom (WebGL ok, rede boa, sem "reduzir movimento") e só depois que a tela já está usável.
3. **Vídeo curto em loop** (MP4/WebM de 3–5 s, sem som): para aparelhos sem WebGL mas com rede.
Se nada disso carregar, a tela funciona igual, só sem a cena.

## 2. Uma microcena por pergunta (loops de 4–5 s)
| Pergunta | Cena | O que acontece |
|---|---|---|
| Faça seu check-in | Fachada estilizada | Prédio azul e branco com escudo verde; câmera dolly lenta |
| Quem está chegando? | Documento e celular | Celular gira, documento flutua, linha pontilhada liga os dois |
| Suas marcações de hoje | Calendário do dia | Dois cartões de exame entram; relógio anda; vistos verdes |
| Confira seus dados | Pilha de cartões | 4 cartões; lupa passa sobre o da frente |
| Corrigir um dado | Campo com lápis | Lápis escreve; cursor pisca; anel de foco |
| Confirme as mudanças | Antes e depois | Cartão antigo apaga, seta, cartão novo com visto |
| Chegada registrada | Selo de chegada | Selo verde pulsa, confete leve, ondas |
| Procure a recepção | Balcão | Sino e seta apontando; mostra o número da marcação |

## 3. Cinco vídeos (não um só) para divulgar e explicar
1. **Check-in em 2 minutos** (36 s): visão geral das 7 etapas.
2. **Por que pedimos CPF e nascimento** (18 s): identidade e segurança.
3. **Núcleo Pediátrico Desenvoar** (24 s): criança e pediatra (personagens originais) fazendo a chegada sem correria.
4. **Seus dados não ficam guardados no site** (16 s): privacidade (LGPD).
5. **Deu algo errado? A recepção ajuda** (14 s): o caminho quando o Klingo falha.
Formato 1080x1920 (9:16), 30 fps. Abertura-gancho de marca e encerramento com a logo oficial. Para saúde: sem promessa clínica; peças reguladas podem exigir registro profissional (CRM/RQE) no anúncio.

## 4. Regras que valem para tudo
- Nenhum dado real de paciente, nem em cena, nem em legenda, nem em arquivo de vídeo.
- Logo e mascote: só os oficiais (`img/`, `img/marca/`). Nada de redesenhar.
- Peso: orçamento total de cenas no check-in ≤ 150 KB além do three.js; three.js e cenas só carregam sob demanda.
- Acessibilidade: `prefers-reduced-motion` desliga a animação; descrição em texto sempre.
- Toda mudança de tela troca `VERSAO` em `js/checkin.js` e o `?v=` no `index.html`.

## 5. Próximos passos sugeridos
1. ~~Primeira cena 3D: "Chegada registrada"~~ **feita em 04/12/2026** (`js/cena3d.fonte.js` → `js/cena3d.js` por `tools/gerar-cena3d.sh`; three.js 0.187 embutido só com o que a cena usa, ~137 KB comprimido; carrega sob demanda; sem 3D com "reduzir movimento", economia de dados, rede 2G ou aparelho fraco; o desenho SVG fica como alternativa).
2. Renderizar o vídeo 1 com a skill de vídeo 3D, para ver o estilo de movimento antes de fazer o resto.
3. Se aprovado, as outras 7 cenas e os vídeos 2 a 5.
