# Checkin CSI

Check-in do paciente na chegada: identificação por CPF + nascimento, marcações de hoje, conferência e correção do cadastro, gravação no Klingo e registro da chegada.

**Estado (14/12/2026): protótipo visual com dados fictícios, sem rede.** Nada aqui fala com o Klingo nem com o banco. O paciente precisa preencher **todo** o cadastro (ou marcar "não tenho"), inclusive o que o Klingo não tem, e enviar os documentos que a marcação pede; o programa guardará isso (rascunho do banco em `supabase/`, ainda não aplicado).

| Para | Leia |
|---|---|
| Regras de trabalho (pessoas e Claude) | `CLAUDE.md` |
| Fases, fluxo e arquitetura | `docs/PLANO.md` |
| Cada campo da tela do Klingo e de onde vem | `docs/campos-cadastro.md` |
| O que depende do dono | `docs/pendencias-do-dono.md` |

## Abrir o protótipo
Abra `index.html` no navegador (ou o endereço do GitHub Pages, depois de ligado). Teste com CPF **529.982.247-25** e nascimento **20/05/1990**; qualquer outro CPF válido mostra "não encontrado". O cadastro de teste vem com 9 campos vazios: a tela só avança quando todos estão preenchidos ou marcados "não tenho". Na confirmação, o "Nome da mãe" simula um campo que o Klingo não grava (vai para a recepção). Depois dos dados aparece a etapa de documentos (envie qualquer foto ou PDF pequeno).

## Arquivos
- `index.html`, `manifest.webmanifest`, ícones e `img/` (logos da CSI, iguais aos do webchat)
- `css/csi.css` (tokens do design system CSI) e `css/checkin.css` (etapas, nos moldes da pré-marcação)
- `js/checkin.js` (só a tela), `js/integracao-simulada.js` (dados fictícios; contrato da integração real no cabeçalho), `js/integracao-real.js` (chama a função do Supabase) e `js/config.js` (escolhe `simulada` ou `real`; hoje `simulada`)
- `supabase/` (rascunho SQL da ficha, pendências e documentos; **não aplicado**)
- `testes/` (Playwright: `npm install && npm test`)
