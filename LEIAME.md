# Checkin CSI

Check-in do paciente na chegada: quem tem marcação se identifica por CPF + nascimento, confere o cadastro e entra na fila; quem veio sem marcação entra na outra fila. Nos dois casos deixa celular, WhatsApp, telefone e e-mail.

**Estado (21/12/2026): protótipo visual com dados fictícios, sem rede.** Duas portas: *tenho marcação* (senha `M-`) e *vim sem marcação* (senha `S-`), com contato (celular, WhatsApp, telefone, e-mail) e uma tela da recepção com as duas filas. Nada aqui fala com o Klingo nem com o banco.

| Para | Leia |
|---|---|
| Regras de trabalho (pessoas e Claude) | `CLAUDE.md` |
| Fases, fluxo e arquitetura | `docs/PLANO.md` |
| Cada campo da tela do Klingo e de onde vem | `docs/campos-cadastro.md` |
| O que depende do dono | `docs/pendencias-do-dono.md` |

## Abrir o protótipo
Abra `index.html` no navegador (ou o endereço do GitHub Pages, depois de ligado). Teste *com marcação* com CPF **529.982.247-25** e nascimento **20/05/1990**; qualquer outro CPF válido mostra "não encontrado". *Sem marcação* aceita qualquer nome fictício. A fila da recepção abre pelo link no fim da tela inicial (ou `index.html#/recepcao`). Na confirmação, o "Nome da mãe" simula um campo que o Klingo não grava (vai para a recepção).

## Arquivos
- `index.html`, `manifest.webmanifest`, ícones e `img/` (logos da CSI, iguais aos do webchat)
- `css/csi.css` (tokens do design system CSI) e `css/checkin.css` (etapas, nos moldes da pré-marcação)
- `js/checkin.js` (só a tela) e `js/integracao-simulada.js` (dados fictícios; contrato da integração real no cabeçalho)
- `testes/` (Playwright: `npm install && npm test`)
