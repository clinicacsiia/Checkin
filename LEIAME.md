# Checkin CSI

Check-in do paciente na chegada: identificação por CPF + nascimento, marcações de hoje, conferência e correção do cadastro, gravação no Klingo e registro da chegada.

**Estado (06/12/2026):** a tela abre a integração **real** por padrão (Edge Function `checkin-klingo` v2, banco das partes 1 e 2 aplicado). Quem liga ou desliga é o servidor (chaves `checkin_*`; hoje **ligado para todos**, gravação direta e check-in pela API). Com `?modo=simulado` abre o protótipo com dados fictícios e sem rede. Detalhes e pontos de atenção em `supabase/LEIAME.md`.

| Para | Leia |
|---|---|
| Regras de trabalho (pessoas e Claude) | `CLAUDE.md` |
| Fases, fluxo e arquitetura | `docs/PLANO.md` |
| Cada campo da tela do Klingo e de onde vem | `docs/campos-cadastro.md` |
| O que depende do dono | `docs/pendencias-do-dono.md` |
| As duas filas (com e sem marcação) | `docs/PLANO.md` §2.1 e `supabase/LEIAME.md` |

## Abrir
Abra a página publicada (https://clinicacsiia.github.io/Checkin/). Só produção: não há modo de teste na tela.

## Arquivos
- `index.html`, `manifest.webmanifest`, ícones e `img/` (logos da CSI, iguais aos do webchat)
- `css/csi.css` (tokens do design system CSI) e `css/checkin.css` (etapas, nos moldes da pré-marcação)
- `js/checkin.js` (só a tela) e `js/integracao-real.js` (chama a Edge Function `checkin-klingo`)
- `testes/` (Playwright: `npm install && npm test`)
