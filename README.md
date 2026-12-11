# CopaBot: site (frontend)

> **Toda Copa tem uma história. O CopaBot conhece todas.**

Site do **CopaBot**, o chatbot especialista em **Copa do Mundo de futebol**. Feito em HTML, CSS e JavaScript puros. A única biblioteca externa é o [markdown-it](https://github.com/markdown-it/markdown-it) (MIT), que formata as respostas da IA. Ela fica em `js/vendor/`, então o site não depende de CDN.

| Repositório | O que tem | Onde publica |
|---|---|---|
| copabot-backend | API em Python + Flask + Gunicorn | Render **Web Service** |
| **copabot-frontend** (este) | este site | Render **Static Site** (ou GitHub Pages) |

## O que o site faz

- Login e cadastro (só login e senha, com regras de senha forte mostradas ao vivo).
- Vários chats, com busca, renomear e excluir. O histórico fica salvo na conta, mesmo depois de fechar o site.
- Janela **Como usar** com as instruções (abre sozinha no primeiro acesso).
- Painel do administrador (`ronaldofenomeno`): usuários, configurações da IA e situação das chaves.
- Tema de futebol: gramado com linhas de campo, confetes, bola quicando, tema claro e escuro (noite de estádio).
- Sons gerados pelo navegador, sem arquivos: toque na bola, chute ao enviar, apito do árbitro na resposta e torcida ao entrar. Um botão no menu desliga os sons.
- Funciona no computador e no celular (menu lateral vira gaveta).
- **Quiz interativo**: peça "faça um quiz de 5 perguntas sobre a Copa de 2002". As perguntas aparecem com botões; no fim o site mostra o placar, o gabarito e a explicação de cada resposta. O progresso fica salvo no navegador.
- Tabelas largas ganham uma moldura com rolagem lateral, sem quebrar palavras no meio.
- Aviso fixo sob a caixa de pergunta: "O CopaBot pode cometer erros. Confira informações importantes."

## A constante `API_URL`

No começo do `js/app.js`:

```js
const API_URL = "https://copabot-api.onrender.com";
```

Troque pela URL do **seu** Web Service depois do deploy do backend. Regras:
- site publicado (Render ou GitHub Pages): usa sempre a `API_URL`;
- Live Server, `localhost` ou arquivo aberto no PC: usa a API local `http://127.0.0.1:5000`.

## Rodar no computador

1. Suba o backend (veja o README do backend): `uv run python app.py`.
2. Abra esta pasta no VS Code e clique em **Go Live** (Live Server, porta 5500).
3. Entre com `ronaldofenomeno` / `ronaldofenomeno` ou crie uma conta.

## Deploy no Render (Static Site)

Ordem: **1)** publique o backend, **2)** coloque a URL dele na `API_URL` e faça commit, **3)** publique este site.

### Opção A: Blueprint

**New > Blueprint** e escolha este repositório. O `render.yaml` cria o Static Site `copabot` com cabeçalhos de segurança:
- CSP: scripts só do próprio site e chamadas só para APIs `*.onrender.com`;
- bloqueio de iframe e `nosniff`.

### Opção B: manual

**New > Static Site** com este repositório:

| Campo | Valor |
|---|---|
| Build Command | deixe vazio (se o Render exigir, use `echo ok`) |
| Publish Directory | `.` |

### Depois do deploy

O endereço do site (aqui: `https://copabot-mzii.onrender.com`) precisa estar no `CORS_ORIGINS` do backend. Se o Render der outro nome ao site, atualize lá. Sem isso, a API recusa o site com 403.

## Publicar no GitHub Pages (opcional)

1. O repositório precisa ser **público**. Em repositório privado, o Pages exige GitHub Pro.
2. **Settings > Pages > Build and deployment**: *Deploy from a branch*, branch `main`, pasta `/ (root)`.
3. O site fica em `https://andrebbastos.github.io/copabot-frontend/`. A origem `https://andrebbastos.github.io` já está no `CORS_ORIGINS` padrão do backend.

## Segurança

- O site só tem HTML, CSS e JS. Nenhum código do backend, nenhuma chave de API.
- As respostas da IA são formatadas pelo markdown-it com HTML desativado, o que protege contra XSS.
- O quiz é montado só com `textContent` (nunca `innerHTML` com texto da IA), então perguntas e opções não viram código.
- O token de login fica no navegador e vai no cabeçalho `Authorization`. Sair apaga o token.
- A API só aceita pedidos dos endereços cadastrados no `CORS_ORIGINS` do backend.

## Arquivos

| Arquivo | Função |
|---|---|
| `index.html` | estrutura das telas, ícones e janelas |
| `css/style.css` | visual de futebol, temas claro/escuro, animações e layout para celular |
| `js/app.js` | `API_URL`, login, chats, conversa, sons, admin |
| `js/vendor/markdown-it.min.js` | biblioteca de formatação (MIT) |
| `render.yaml` | Blueprint do Static Site com cabeçalhos de segurança |
| `.nojekyll` | GitHub Pages publica os arquivos como estão |
