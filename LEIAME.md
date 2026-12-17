# Checkin CSI

Check-in do paciente na chegada (o sistema descobre sozinho se há agendamento hoje): identificação por CPF + nascimento, marcações de hoje, conferência e correção do cadastro, gravação no Klingo, registro da chegada e **senha** para a equipe chamar na ordem (preferencial à frente).

**Estado (17/12/2026): protótipo visual com dados fictícios, sem rede.** Nada aqui fala com o Klingo nem com o banco.

| Para | Leia |
|---|---|
| Regras de trabalho (pessoas e Claude) | `CLAUDE.md` |
| Fases, fluxo e arquitetura | `docs/PLANO.md` |
| Cada campo da tela do Klingo e de onde vem | `docs/campos-cadastro.md` |
| O que depende do dono | `docs/pendencias-do-dono.md` |

## Abrir o protótipo
Abra `index.html` no navegador (ou o endereço do GitHub Pages, depois de ligado). Teste com CPF **529.982.247-25** e nascimento **20/05/1990** (tem 2 marcações hoje) ou CPF **123.456.789-09** e nascimento **10/10/1985** (cadastro sem marcação: a senha sai como "sem agendamento"). Qualquer outro CPF válido mostra "não encontrado" e oferece **Pegar senha mesmo assim**. Na confirmação, o "Nome da mãe" simula um campo que o Klingo não grava (vai para a recepção). "Não tenho CPF" pede sexo e nome. A "Tela da equipe (só no teste)" mostra a ordem de chamada.

## Arquivos
- `index.html`, `manifest.webmanifest`, ícones e `img/` (logos da CSI, iguais aos do webchat)
- `css/csi.css` (tokens do design system CSI) e `css/checkin.css` (etapas, nos moldes da pré-marcação)
- `js/checkin.js` (só a tela) e `js/integracao-simulada.js` (dados fictícios; contrato da integração real no cabeçalho)
- `testes/` (Playwright: `npm install && npm test`)
