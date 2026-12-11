/* =========================================================================
   CopaBot — frontend (HTML + CSS + JavaScript puro, sem frameworks)
   ========================================================================= */

// Link da API do backend publicada no Web Service do Render.
// Depois do deploy, troque pela URL do SEU serviço (painel do Render > copabot-api).
const API_URL = "https://copabot-api.onrender.com";

// Backend rodando no seu computador (uv run python app.py), usado só para testes locais.
const API_LOCAL = "http://127.0.0.1:5000";

// Site aberto pelo Live Server, localhost ou como arquivo no PC -> backend local; publicado -> API_URL.
const API = /^(localhost|127\.0\.0\.1|\[::1\]|)$/.test(location.hostname) ? API_LOCAL : API_URL;

(function () {
  "use strict";

  /* =======================================================================
     1. ESTADO E UTILITÁRIOS
     ======================================================================= */
  const CHAVES = { token: "copabot.token", tema: "copabot.tema", som: "copabot.som", ajudaVista: "copabot.ajuda.", quiz: "copabot.quiz." };
  const MAX_CARACTERES = 2000;
  const SUGESTOES = [
    ["Maiores campeões", "Quais seleções mais venceram a Copa do Mundo e em quais anos?"],
    ["Artilheiros", "Quem são os maiores artilheiros da história das Copas?"],
    ["Defesas menos vazadas", "Quais seleções e goleiros tiveram as defesas menos vazadas em Copas?"],
    ["Sedes e finais", "Monte uma tabela com todas as sedes, campeões e placares das finais."],
    ["Copa de 2026", "Como foi a Copa do Mundo de 2026? Quem foi o campeão e o artilheiro?"],
    ["Quiz da Copa", "Faça um quiz de 5 perguntas sobre as finais de Copa do Mundo."],
  ];

  const estado = {
    token: lerLocal(CHAVES.token, ""),
    usuario: null,
    chats: [],
    chatAtual: null,        // id do chat aberto (null = chat novo ainda não salvo)
    cache: {},              // mensagens já carregadas por chat
    enviando: false,
    visao: 0,               // muda a cada troca de chat: evita desenhar resposta no chat errado
    allowSignup: true,
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icone = (nome) => `<svg><use href="#${nome}"/></svg>`;

  function lerLocal(chave, padrao) { try { const v = localStorage.getItem(chave); return v === null ? padrao : v; } catch { return padrao; } }
  function gravarLocal(chave, valor) { try { if (valor === null) localStorage.removeItem(chave); else localStorage.setItem(chave, valor); } catch { /* navegação privada */ } }
  function lerJSON(chave) { try { return JSON.parse(lerLocal(chave, "null")); } catch { return null; } }

  let timerToast;
  function toast(texto, erro = false) {
    const t = $("toast");
    t.textContent = texto;
    t.classList.toggle("erro", erro);
    t.classList.add("mostrar");
    clearTimeout(timerToast);
    timerToast = setTimeout(() => t.classList.remove("mostrar"), 3200);
  }

  /* =======================================================================
     2. SONS (gerados pelo navegador com Web Audio, sem arquivos)
     ======================================================================= */
  const Som = {
    ctx: null,
    ligado: lerLocal(CHAVES.som, "1") === "1",
    // Tom simples (oscilador com volume que some rápido)
    tom(t, freq, dur, onda, vol, freqFinal) {
      const osc = this.ctx.createOscillator(), ganho = this.ctx.createGain();
      osc.type = onda;
      osc.frequency.setValueAtTime(freq, t);
      if (freqFinal) osc.frequency.exponentialRampToValueAtTime(freqFinal, t + dur);
      ganho.gain.setValueAtTime(0.0001, t);
      ganho.gain.exponentialRampToValueAtTime(vol, t + 0.008);
      ganho.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(ganho).connect(this.ctx.destination);
      osc.start(t); osc.stop(t + dur + 0.02);
    },
    // Apito do árbitro: tom agudo com o "trinado" da bolinha dentro do apito
    apito(t, dur) {
      const osc = this.ctx.createOscillator(), trinado = this.ctx.createOscillator(), profundidade = this.ctx.createGain(), ganho = this.ctx.createGain();
      osc.type = "sine"; osc.frequency.value = 2750;
      trinado.frequency.value = 32; profundidade.gain.value = 170;
      trinado.connect(profundidade).connect(osc.frequency);
      ganho.gain.setValueAtTime(0.0001, t);
      ganho.gain.exponentialRampToValueAtTime(0.045, t + 0.015);
      ganho.gain.setValueAtTime(0.045, t + dur - 0.03);
      ganho.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(ganho).connect(this.ctx.destination);
      osc.start(t); trinado.start(t); osc.stop(t + dur + 0.02); trinado.stop(t + dur + 0.02);
    },
    // Ruído filtrado: chute na bola (curto) ou torcida vibrando (longo, com subida)
    ruido(t, dur, freq, vol, subida) {
      const n = Math.floor(this.ctx.sampleRate * dur), buffer = this.ctx.createBuffer(1, n, this.ctx.sampleRate), dados = buffer.getChannelData(0);
      for (let i = 0; i < n; i++) dados[i] = Math.random() * 2 - 1;
      const fonte = this.ctx.createBufferSource(), filtro = this.ctx.createBiquadFilter(), ganho = this.ctx.createGain();
      fonte.buffer = buffer; filtro.type = "bandpass"; filtro.frequency.value = freq; filtro.Q.value = 0.8;
      ganho.gain.setValueAtTime(0.0001, t);
      ganho.gain.exponentialRampToValueAtTime(vol, t + (subida || 0.005));
      ganho.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      fonte.connect(filtro).connect(ganho).connect(this.ctx.destination);
      fonte.start(t);
    },
    efeitos: {
      clique(t) { this.tom(t, 190, 0.07, "sine", 0.12, 70); },                                  // toque na bola
      enviar(t) { this.tom(t, 160, 0.1, "sine", 0.2, 55); this.ruido(t, 0.08, 1400, 0.06); },  // chute
      resposta(t) { this.apito(t, 0.1); this.apito(t + 0.16, 0.18); },                         // apito duplo
      erro(t) { this.tom(t, 233, 0.16, "sawtooth", 0.045); this.tom(t + 0.14, 175, 0.26, "sawtooth", 0.045); }, // falta!
      abrir(t) { this.ruido(t, 0.9, 900, 0.07, 0.35); this.apito(t + 0.05, 0.12); },          // torcida + apito inicial
    },
    tocar(tipo) {
      if (!this.ligado || !this.efeitos[tipo]) return;
      try {
        this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)();
        this.efeitos[tipo].call(this, this.ctx.currentTime + 0.01);
      } catch { /* navegador sem áudio */ }
    },
    alternar() {
      this.ligado = !this.ligado;
      gravarLocal(CHAVES.som, this.ligado ? "1" : "0");
      atualizarBotaoSom();
      if (this.ligado) this.tocar("resposta");
    },
  };
  function atualizarBotaoSom() {
    const b = $("btn-som");
    b.innerHTML = icone(Som.ligado ? "i-som" : "i-mudo");
    b.setAttribute("aria-label", Som.ligado ? "Desligar sons" : "Ligar sons");
    b.title = Som.ligado ? "Sons ligados" : "Sons desligados";
  }

  // Clique em qualquer botão: som curto + efeito de ondulação
  document.addEventListener("pointerdown", (e) => {
    const b = e.target.closest(".btn, .icone-btn, .btn-enviar, .sugestao, .item-chat, .abas button");
    if (!b || b.disabled) return;
    if (!b.matches(".btn-enviar, .sugestao")) Som.tocar("clique");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = b.getBoundingClientRect(), tam = Math.max(r.width, r.height);
    const onda = document.createElement("span");
    onda.className = "onda";
    onda.style.cssText = `width:${tam}px;height:${tam}px;left:${e.clientX - r.left - tam / 2}px;top:${e.clientY - r.top - tam / 2}px`;
    if (getComputedStyle(b).position === "static") b.style.position = "relative";
    b.style.overflow = "hidden";
    b.appendChild(onda);
    setTimeout(() => onda.remove(), 560);
  });

  /* =======================================================================
     3. TEMA CLARO / ESCURO (começa seguindo o sistema)
     ======================================================================= */
  const midiaEscura = matchMedia("(prefers-color-scheme: dark)");
  const temaAtual = () => document.documentElement.dataset.tema || (midiaEscura.matches ? "escuro" : "claro");
  function aplicarTema(tema) {
    if (tema === "claro" || tema === "escuro") document.documentElement.dataset.tema = tema;
    else delete document.documentElement.dataset.tema;
    const escuro = temaAtual() === "escuro";
    document.querySelectorAll("[data-tema]").forEach((b) => {
      if (b === document.documentElement) return;
      b.innerHTML = icone(escuro ? "i-sol" : "i-lua");
      b.setAttribute("aria-label", escuro ? "Usar tema claro" : "Usar tema escuro");
    });
  }
  document.querySelectorAll("button[data-tema]").forEach((b) => b.addEventListener("click", () => {
    const novo = temaAtual() === "escuro" ? "claro" : "escuro";
    gravarLocal(CHAVES.tema, novo);
    aplicarTema(novo);
  }));
  midiaEscura.addEventListener("change", () => aplicarTema(lerLocal(CHAVES.tema, "sistema")));
  aplicarTema(lerLocal(CHAVES.tema, "sistema"));

  /* =======================================================================
     4. COMUNICAÇÃO COM A API
     ======================================================================= */
  class ErroApi extends Error {
    constructor(mensagem, status, dados) { super(mensagem); this.status = status; this.dados = dados || {}; }
  }

  async function api(caminho, { metodo = "GET", corpo, tempoMax = 90000 } = {}) {
    const cabecalhos = { "Content-Type": "application/json" };
    if (estado.token) cabecalhos.Authorization = "Bearer " + estado.token;
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), tempoMax);
    let resp;
    try {
      resp = await fetch(API + caminho, { method: metodo, headers: cabecalhos, body: corpo ? JSON.stringify(corpo) : undefined, signal: controle.signal });
    } catch (e) {
      console.error("[CopaBot] Falha de conexão com a API:", e);
      throw new ErroApi(e.name === "AbortError" ? "O servidor demorou demais para responder. Tente de novo." : "Não foi possível conectar ao servidor do CopaBot. Verifique sua internet.", 0);
    } finally {
      clearTimeout(timer);
    }
    let dados = null;
    try { dados = await resp.json(); } catch { /* resposta sem JSON */ }
    if (resp.status === 401 && estado.token && !caminho.startsWith("/api/auth/login")) {
      encerrarSessao(dados?.error || "Sua sessão terminou. Entre novamente.");
    }
    if (!resp.ok) throw new ErroApi(dados?.error || `Erro ${resp.status} no servidor.`, resp.status, dados);
    return dados;
  }

  /* =======================================================================
     5. FORMATAÇÃO DAS RESPOSTAS (markdown-it, sem HTML bruto = sem XSS)
     ======================================================================= */
  const md = window.markdownit ? window.markdownit({ html: false, linkify: true, breaks: true }) : null;
  if (md) {
    const abrirLink = md.renderer.rules.link_open || ((tokens, i, opcoes, env, self) => self.renderToken(tokens, i, opcoes));
    md.renderer.rules.link_open = (tokens, i, opcoes, env, self) => {
      tokens[i].attrSet("target", "_blank");
      tokens[i].attrSet("rel", "noopener noreferrer");
      return abrirLink(tokens, i, opcoes, env, self);
    };
    // Tabelas ficam numa moldura que rola para o lado no celular, em vez de espremer as colunas
    md.renderer.rules.table_open = () => '<div class="tabela-rolagem" tabindex="0" role="region" aria-label="Tabela"><table>\n';
    md.renderer.rules.table_close = () => "</table></div>\n";
    // Bloco ```quiz vira um espaço reservado; o quiz com botões é montado depois (criarQuiz)
    const blocoCodigo = md.renderer.rules.fence;
    md.renderer.rules.fence = (tokens, i, opcoes, env, self) => {
      if (tokens[i].info.trim().toLowerCase() !== "quiz") return blocoCodigo(tokens, i, opcoes, env, self);
      return vagaQuiz(env, tokens[i].content);
    };
  } else {
    console.warn("[CopaBot] markdown-it não carregou; as respostas aparecerão como texto simples.");
  }
  function vagaQuiz(env, corpo) {
    env.quizzes = env.quizzes || [];
    env.quizzes.push(corpo);
    return `<div class="quiz-vaga" data-quiz="${env.quizzes.length - 1}"></div>`;
  }
  const BLOCO_QUIZ = /```quiz[ \t]*\r?\n([\s\S]*?)```/g;
  // env recolhe os quizzes encontrados no texto (o gabarito nunca vira HTML)
  function formatar(texto, env = {}) {
    if (md) return md.render(texto || "", env);
    return (texto || "").split(/```quiz[ \t]*\r?\n([\s\S]*?)```/).map((parte, i) => {
      if (i % 2) return vagaQuiz(env, parte);
      return parte.trim() ? "<p>" + esc(parte.trim()).replace(/\n/g, "<br>") + "</p>" : "";
    }).join("");
  }

  /* =======================================================================
     5b. QUIZ INTERATIVO: botões para responder; placar e gabarito só no fim
     ======================================================================= */
  const LETRAS = "ABCDE";

  // Confere o JSON do quiz que veio da IA (o backend já validou; aqui é a segunda checagem)
  function lerQuiz(corpo) {
    try {
      const q = JSON.parse(corpo);
      const valido = q && Array.isArray(q.perguntas) && q.perguntas.length > 0 && q.perguntas.every((p) =>
        p && typeof p.pergunta === "string" && Array.isArray(p.opcoes) && p.opcoes.length >= 2 &&
        p.opcoes.length <= LETRAS.length && Number.isInteger(p.correta) && p.correta >= 0 && p.correta < p.opcoes.length);
      return valido ? q : null;
    } catch { return null; }
  }

  // Texto do botão "Copiar": perguntas e opções, sem o gabarito
  function textoParaCopiar(conteudo) {
    return (conteudo || "").replace(BLOCO_QUIZ, (_, corpo) => {
      const q = lerQuiz(corpo);
      if (!q) return "";
      return (q.titulo || "Quiz da Copa") + "\n\n" + q.perguntas.map((p, i) =>
        `${i + 1}. ${p.pergunta}\n` + p.opcoes.map((o, j) => `   ${LETRAS[j]}) ${o}`).join("\n")).join("\n\n");
    });
  }

  // Monta o quiz. "chave" identifica o quiz para guardar o progresso neste navegador.
  function criarQuiz(corpo, chave) {
    const quiz = lerQuiz(corpo);
    const caixa = document.createElement("section");
    caixa.className = "quiz";
    if (!quiz) {
      caixa.classList.add("quiz-invalido");
      caixa.textContent = "Não foi possível exibir este quiz. Peça um novo ao CopaBot.";
      return caixa;
    }
    const total = quiz.perguntas.length;
    const salvo = chave ? lerJSON(CHAVES.quiz + chave) : null;
    const respostaValida = (r, i) => (Number.isInteger(r) && r >= 0 && r < quiz.perguntas[i].opcoes.length ? r : null);
    const st = { atual: 0, respostas: Array(total).fill(null), fim: false };
    if (salvo && Array.isArray(salvo.respostas) && salvo.respostas.length === total) {
      st.respostas = salvo.respostas.map(respostaValida);
      st.fim = salvo.fim === true && st.respostas.every((r) => r !== null);
      st.atual = Math.max(0, st.respostas.indexOf(null));
    }
    const salvar = () => { if (chave) gravarLocal(CHAVES.quiz + chave, JSON.stringify({ respostas: st.respostas, fim: st.fim })); };

    caixa.innerHTML = `
      <header class="quiz-topo"><span class="quiz-icone" aria-hidden="true">${icone("i-taca")}</span>
        <h3 class="quiz-titulo"></h3><span class="quiz-passo" aria-live="polite"></span></header>
      <div class="quiz-barra" aria-hidden="true"><i></i></div>
      <div class="quiz-palco"></div>`;
    caixa.querySelector(".quiz-titulo").textContent = quiz.titulo || "Quiz da Copa";
    const palco = caixa.querySelector(".quiz-palco");
    const passo = caixa.querySelector(".quiz-passo");
    const barra = caixa.querySelector(".quiz-barra i");
    const progresso = () => { barra.style.transform = `scaleX(${st.fim ? 1 : st.respostas.filter((r) => r !== null).length / total})`; };
    const paragrafo = (classe, rotulo, texto) => {
      const p = document.createElement("p");
      p.className = classe;
      if (rotulo) { const b = document.createElement("b"); b.textContent = rotulo + " "; p.appendChild(b); }
      p.appendChild(document.createTextNode(texto));
      return p;
    };

    function desenharPergunta(focar) {
      const p = quiz.perguntas[st.atual];
      const ultima = st.atual === total - 1;
      passo.textContent = `Pergunta ${st.atual + 1} de ${total}`;
      progresso();
      palco.innerHTML = `
        <p class="quiz-pergunta"></p>
        <div class="quiz-opcoes" role="group" aria-label="Opções de resposta"></div>
        <div class="quiz-rodape">
          <button class="btn btn-sm btn-contorno" type="button" data-anterior>Anterior</button>
          <button class="btn btn-sm btn-primario" type="button" data-proxima>${ultima ? icone("i-apito") + "Ver resultado" : "Próxima"}</button>
        </div>`;
      palco.querySelector(".quiz-pergunta").textContent = p.pergunta;
      const grupo = palco.querySelector(".quiz-opcoes");
      const anterior = palco.querySelector("[data-anterior]");
      const proxima = palco.querySelector("[data-proxima]");
      const atualizarBotoes = () => { anterior.disabled = st.atual === 0; proxima.disabled = st.respostas[st.atual] === null; };
      p.opcoes.forEach((texto, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "quiz-opcao";
        b.setAttribute("aria-pressed", String(st.respostas[st.atual] === i));
        b.innerHTML = `<span class="quiz-letra" aria-hidden="true">${LETRAS[i]}</span><span class="quiz-opcao-texto"></span>`;
        b.querySelector(".quiz-opcao-texto").textContent = texto;
        b.addEventListener("click", () => {
          st.respostas[st.atual] = i;
          salvar();
          Som.tocar("clique");
          grupo.querySelectorAll(".quiz-opcao").forEach((o, j) => o.setAttribute("aria-pressed", String(j === i)));
          atualizarBotoes();
          progresso();
        });
        grupo.appendChild(b);
      });
      anterior.addEventListener("click", () => { st.atual -= 1; desenharPergunta(true); });
      proxima.addEventListener("click", () => {
        if (!ultima) { st.atual += 1; desenharPergunta(true); return; }
        const pendente = st.respostas.indexOf(null);
        if (pendente >= 0) { st.atual = pendente; desenharPergunta(true); return; }
        st.fim = true;
        salvar();
        desenharResultado(true);
      });
      atualizarBotoes();
      if (focar) (grupo.querySelector('[aria-pressed="true"]') || grupo.firstElementChild).focus({ preventScroll: true });
    }

    function desenharResultado(comemorar) {
      const acertos = st.respostas.filter((r, i) => r === quiz.perguntas[i].correta).length;
      const nota = acertos / total;
      passo.textContent = "Resultado";
      progresso();
      palco.innerHTML = `
        <div class="quiz-placar"><strong>${acertos}<small>/${total}</small></strong><p></p></div>
        <ol class="quiz-revisao"></ol>
        <div class="quiz-rodape">
          <button class="btn btn-sm btn-contorno" type="button" data-refazer>${icone("i-recarregar")}Refazer quiz</button>
          <button class="btn btn-sm btn-primario" type="button" data-novo>${icone("i-apito")}Novo quiz</button>
        </div>`;
      palco.querySelector(".quiz-placar p").textContent =
        nota === 1 ? "Gabaritou! Nível craque de Copa do Mundo." :
        nota >= 0.7 ? "Golaço! Você manja muito de Copa." :
        nota >= 0.4 ? "Bom jogo! Dá para buscar a virada no próximo." :
        "Hora de rever os melhores momentos das Copas.";
      const lista = palco.querySelector(".quiz-revisao");
      quiz.perguntas.forEach((p, i) => {
        const certo = st.respostas[i] === p.correta;
        const li = document.createElement("li");
        li.className = certo ? "certo" : "errado";
        li.innerHTML = `<span class="quiz-marca">${icone(certo ? "i-check" : "i-x")}<span class="vh">${certo ? "Acertou" : "Errou"}</span></span><div class="quiz-rev"></div>`;
        const rev = li.querySelector(".quiz-rev");
        rev.appendChild(paragrafo("quiz-rev-pergunta", "", `${i + 1}. ${p.pergunta}`));
        rev.appendChild(paragrafo("quiz-rev-resposta", "Sua resposta:", p.opcoes[st.respostas[i]] ?? "sem resposta"));
        if (!certo) rev.appendChild(paragrafo("quiz-rev-certa", "Resposta certa:", p.opcoes[p.correta]));
        if (p.explicacao) rev.appendChild(paragrafo("quiz-rev-explica", "", p.explicacao));
        lista.appendChild(li);
      });
      palco.querySelector("[data-refazer]").addEventListener("click", () => {
        Object.assign(st, { atual: 0, respostas: Array(total).fill(null), fim: false });
        salvar();
        desenharPergunta(true);
      });
      palco.querySelector("[data-novo]").addEventListener("click", () => {
        if (estado.enviando) { toast("Espere a resposta atual terminar."); return; }
        enviar(`Faça outro quiz de ${total} perguntas sobre Copas do Mundo, diferente do "${quiz.titulo || "Quiz da Copa"}".`);
      });
      if (comemorar) {
        Som.tocar("resposta");
        if (nota >= 0.7) soltarConfetes(caixa);
        palco.querySelector("[data-refazer]").focus({ preventScroll: true });
        caixa.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    }

    (st.fim ? desenharResultado : desenharPergunta)(false);
    return caixa;
  }

  // Comemoração rápida dentro do quiz (some sozinha; desligada com "reduzir movimento")
  function soltarConfetes(caixa) {
    const area = document.createElement("div");
    area.className = "confetes quiz-confetes";
    area.setAttribute("aria-hidden", "true");
    const cores = ["var(--confete-1)", "var(--brand)", "var(--confete-3)"];
    for (let i = 0; i < 24; i++) {
      const c = document.createElement("span");
      c.className = "confete";
      c.style.setProperty("--x", Math.random() * 100 + "%");
      c.style.setProperty("--cor", cores[i % cores.length]);
      c.style.setProperty("--d", 1.6 + Math.random() * 1.2 + "s");
      c.style.setProperty("--atraso", Math.random() * 0.4 + "s");
      c.style.setProperty("--deriva", (Math.random() * 80 - 40) + "px");
      c.style.setProperty("--giro", (Math.random() > 0.5 ? 1 : -1) * (360 + Math.random() * 360) + "deg");
      area.appendChild(c);
    }
    caixa.appendChild(area);
    setTimeout(() => area.remove(), 3200);
  }

  /* =======================================================================
     6. INICIALIZAÇÃO: acorda o servidor e restaura a sessão
     ======================================================================= */
  async function iniciar() {
    $("boot").hidden = false;
    $("boot-tentar").hidden = true;
    $("boot-dica").hidden = true;
    $("boot-texto").textContent = "Entrando em campo...";
    // No plano gratuito do Render o servidor "dorme": o primeiro acesso pode levar até 1 minuto
    const avisoLento = setTimeout(() => {
      $("boot-dica").hidden = false;
      $("boot-dica").textContent = "Aquecendo o time: no primeiro acesso o servidor pode levar até 1 minuto para acordar.";
    }, 3500);
    try {
      await api("/api/health", { tempoMax: 75000 });
      const cfg = await api("/api/auth/config").catch(() => ({ allow_signup: true }));
      estado.allowSignup = cfg.allow_signup;
      $("aba-cadastrar").hidden = !estado.allowSignup;
      if (estado.token) {
        try {
          const { usuario } = await api("/api/auth/me");
          await abrirApp(usuario);
          return;
        } catch { /* token vencido: vai para o login */ }
      }
      mostrarLogin();
    } catch (e) {
      $("boot-texto").textContent = "Não foi possível conectar ao CopaBot";
      $("boot-dica").hidden = false;
      $("boot-dica").textContent = `Verifique sua internet. Se você é o desenvolvedor, confira se o backend está rodando em ${API}.`;
      $("boot-tentar").hidden = false;
      Som.tocar("erro");
    } finally {
      clearTimeout(avisoLento);
    }
  }
  $("boot-tentar").addEventListener("click", iniciar);

  /* =======================================================================
     7. LOGIN E CADASTRO
     ======================================================================= */
  const REGRAS_SENHA = [
    { texto: "Mínimo de 8 caracteres", teste: (s) => s.length >= 8 },
    { texto: "Uma letra maiúscula", teste: (s) => /\p{Lu}/u.test(s) },
    { texto: "Um número", teste: (s) => /\p{Nd}/u.test(s) },
    { texto: "Um caractere especial", teste: (s) => /[^\p{L}\p{N}\s]/u.test(s) },
  ];
  const senhaValida = (s) => REGRAS_SENHA.every((r) => r.teste(s));
  function desenharRegras(lista, senha) {
    lista.innerHTML = REGRAS_SENHA.map((r) => `<li class="${r.teste(senha) ? "ok" : ""}">${r.texto}</li>`).join("");
  }

  let modoAuth = "entrar";
  function trocarModoAuth(modo) {
    modoAuth = modo;
    const cadastro = modo === "cadastrar";
    $("aba-entrar").setAttribute("aria-selected", !cadastro);
    $("aba-cadastrar").setAttribute("aria-selected", cadastro);
    $("auth-titulo").textContent = cadastro ? "Criar conta" : "Entrar";
    $("auth-sub").textContent = cadastro ? "Só precisa de um login e uma senha segura." : "Use seu login para acessar seus chats.";
    $("auth-enviar").textContent = cadastro ? "Criar conta e entrar" : "Entrar";
    $("auth-senha").autocomplete = cadastro ? "new-password" : "current-password";
    $("auth-regras").hidden = !cadastro;
    desenharRegras($("auth-regras"), $("auth-senha").value);
    $("auth-erro").textContent = "";
  }
  $("aba-entrar").addEventListener("click", () => trocarModoAuth("entrar"));
  $("aba-cadastrar").addEventListener("click", () => trocarModoAuth("cadastrar"));
  $("auth-senha").addEventListener("input", () => desenharRegras($("auth-regras"), $("auth-senha").value));
  $("auth-login").addEventListener("input", (e) => { e.target.value = e.target.value.toLowerCase().replace(/\s/g, ""); });

  $("form-auth").addEventListener("submit", async (e) => {
    e.preventDefault();
    const login = $("auth-login").value.trim().toLowerCase();
    const senha = $("auth-senha").value;
    const falha = (msg, campo) => {
      $("auth-erro").textContent = msg;
      if (campo) { $(campo).setAttribute("aria-invalid", "true"); $(campo).focus(); }
      Som.tocar("erro");
    };
    $("auth-login").removeAttribute("aria-invalid");
    $("auth-senha").removeAttribute("aria-invalid");
    if (!login) return falha("Digite o seu login.", "auth-login");
    if (!senha) return falha("Digite a sua senha.", "auth-senha");
    if (modoAuth === "cadastrar") {
      if (!/^[a-z0-9._-]{3,32}$/.test(login)) return falha("O login deve ter de 3 a 32 caracteres: letras sem acento, números, ponto, hífen ou sublinhado.", "auth-login");
      if (!senhaValida(senha)) return falha("A senha ainda não cumpre todos os requisitos abaixo.", "auth-senha");
    }
    const botao = $("auth-enviar");
    botao.disabled = true;
    try {
      const dados = await api(modoAuth === "cadastrar" ? "/api/auth/register" : "/api/auth/login", { metodo: "POST", corpo: { login, senha } });
      estado.token = dados.token;
      gravarLocal(CHAVES.token, dados.token);
      $("form-auth").reset();
      await abrirApp(dados.usuario);
    } catch (erro) {
      falha(erro.message);
    } finally {
      botao.disabled = false;
    }
  });

  function mostrarLogin() {
    $("boot").hidden = true;
    $("app").hidden = true;
    $("auth").hidden = false;
    trocarModoAuth("entrar");
    criarConfetes();
    $("auth-login").focus();
  }

  // Confetes de comemoração caindo sobre o gramado da tela de login (efeito visual)
  function criarConfetes() {
    const area = $("confetes");
    if (area.childElementCount) return;
    const cores = ["var(--confete-1)", "var(--confete-2)", "var(--confete-3)"];
    for (let i = 0; i < 28; i++) {
      const c = document.createElement("span");
      c.className = "confete";
      c.style.setProperty("--x", Math.random() * 100 + "%");
      c.style.setProperty("--cor", cores[i % cores.length]);
      c.style.setProperty("--d", 6 + Math.random() * 6 + "s");
      c.style.setProperty("--atraso", -Math.random() * 12 + "s");
      c.style.setProperty("--deriva", (Math.random() * 120 - 60) + "px");
      c.style.setProperty("--giro", (Math.random() > 0.5 ? 1 : -1) * (360 + Math.random() * 540) + "deg");
      area.appendChild(c);
    }
  }

  function encerrarSessao(mensagem) {
    estado.token = "";
    estado.usuario = null;
    estado.chats = [];
    estado.cache = {};
    estado.chatAtual = null;
    gravarLocal(CHAVES.token, null);
    document.querySelectorAll("dialog[open]").forEach((d) => d.close());
    mostrarLogin();
    if (mensagem) toast(mensagem, true);
  }
  $("btn-sair").addEventListener("click", () => { encerrarSessao(); toast("Fim de jogo! Você saiu do CopaBot."); });

  /* =======================================================================
     8. APLICATIVO: abrir, lista de chats e navegação
     ======================================================================= */
  async function abrirApp(usuario) {
    estado.usuario = usuario;
    $("boot").hidden = true;
    $("auth").hidden = true;
    $("app").hidden = false;
    $("usuario-nome").textContent = usuario.login;
    $("usuario-letra").textContent = usuario.login.charAt(0).toUpperCase();
    $("usuario-selo").hidden = !usuario.is_admin;
    $("btn-admin").hidden = !usuario.is_admin;
    atualizarBotaoSom();
    novoChat();
    await carregarChats();
    Som.tocar("abrir");
    // Na primeira vez de cada usuário, mostra as instruções de uso
    if (lerLocal(CHAVES.ajudaVista + usuario.login, "0") !== "1") {
      gravarLocal(CHAVES.ajudaVista + usuario.login, "1");
      abrirAjuda();
    }
  }

  async function carregarChats() {
    $("lista-chats").innerHTML = '<p class="lista-vazia">Carregando chats...</p>';
    try {
      estado.chats = (await api("/api/chats")).chats;
      desenharLista();
    } catch (e) {
      $("lista-chats").innerHTML = `<p class="lista-vazia">Não foi possível carregar os chats. <button class="btn btn-sm" type="button" id="recarregar-chats">Tentar de novo</button></p>`;
      $("recarregar-chats").addEventListener("click", carregarChats);
    }
  }

  function grupoDaData(iso) {
    const data = new Date(iso), hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const dia = 86400000;
    if (data >= hoje) return "Hoje";
    if (data >= hoje - dia) return "Ontem";
    if (data >= hoje - 7 * dia) return "Últimos 7 dias";
    if (data >= hoje - 30 * dia) return "Últimos 30 dias";
    return "Mais antigos";
  }

  function desenharLista() {
    const nav = $("lista-chats");
    const termo = $("busca").value.trim().toLowerCase();
    const lista = estado.chats.filter((c) => !termo || c.titulo.toLowerCase().includes(termo));
    if (!estado.chats.length) { nav.innerHTML = '<p class="lista-vazia">Nenhum chat ainda. Faça sua primeira pergunta!</p>'; return; }
    if (!lista.length) { nav.innerHTML = `<p class="lista-vazia">Nenhum chat com "${esc(termo)}".</p>`; return; }
    let grupo = "", html = "";
    lista.forEach((c, i) => {
      const g = grupoDaData(c.atualizado_em);
      if (g !== grupo) { grupo = g; html += `<p class="grupo">${g}</p>`; }
      html += `<button class="item-chat" type="button" data-id="${c.id}" style="--i:${Math.min(i, 12)}" aria-current="${c.id === estado.chatAtual}"><span>${esc(c.titulo)}</span></button>`;
    });
    nav.innerHTML = html;
  }
  $("busca").addEventListener("input", desenharLista);
  $("lista-chats").addEventListener("click", (e) => {
    const item = e.target.closest(".item-chat");
    if (item) abrirChat(Number(item.dataset.id));
  });

  function atualizarTopo() {
    const chat = estado.chats.find((c) => c.id === estado.chatAtual);
    $("titulo-chat").textContent = chat ? chat.titulo : "Novo chat";
    $("btn-renomear").hidden = !chat;
    $("btn-excluir").hidden = !chat;
  }

  function novoChat() {
    estado.visao++;
    estado.chatAtual = null;
    atualizarTopo();
    desenharBoasVindas();
    desenharLista();
    fecharMenu();
    $("pergunta").focus({ preventScroll: true });
  }
  $("btn-novo").addEventListener("click", novoChat);

  async function abrirChat(id) {
    const visao = ++estado.visao;
    estado.chatAtual = id;
    atualizarTopo();
    desenharLista();
    fecharMenu();
    const area = $("mensagens");
    if (!estado.cache[id]) {
      area.innerHTML = '<div class="trilha"><p class="sub">Carregando conversa...</p></div>';
      try {
        estado.cache[id] = (await api(`/api/chats/${id}/mensagens`)).mensagens;
      } catch (e) {
        if (visao !== estado.visao) return;
        area.innerHTML = `<div class="trilha"><div class="erro-msg"><strong>Não foi possível abrir este chat.</strong><span>${esc(e.message)}</span><button class="btn btn-sm" type="button" id="reabrir">Tentar de novo</button></div></div>`;
        $("reabrir").addEventListener("click", () => abrirChat(id));
        return;
      }
    }
    if (visao !== estado.visao) return;   // o usuário já trocou de chat
    desenharConversa(estado.cache[id]);
  }

  // Renomear e excluir o chat aberto
  $("btn-renomear").addEventListener("click", async () => {
    const chat = estado.chats.find((c) => c.id === estado.chatAtual);
    if (!chat) return;
    const titulo = await pedirTexto("Renomear chat", "Nome do chat", chat.titulo);
    if (!titulo || titulo === chat.titulo) return;
    try {
      const { chat: atualizado } = await api(`/api/chats/${chat.id}`, { metodo: "PATCH", corpo: { titulo } });
      Object.assign(chat, atualizado);
      atualizarTopo();
      desenharLista();
      toast("Chat renomeado.");
    } catch (e) { toast(e.message, true); }
  });
  $("btn-excluir").addEventListener("click", async () => {
    const chat = estado.chats.find((c) => c.id === estado.chatAtual);
    if (!chat) return;
    if (!(await confirmar("Excluir chat?", `"${chat.titulo}" e todas as mensagens dele serão apagados. Não dá para desfazer.`, "Excluir"))) return;
    try {
      await api(`/api/chats/${chat.id}`, { metodo: "DELETE" });
      estado.chats = estado.chats.filter((c) => c.id !== chat.id);
      delete estado.cache[chat.id];
      novoChat();
      toast("Chat excluído.");
    } catch (e) { toast(e.message, true); }
  });

  /* =======================================================================
     9. CONVERSA: desenhar mensagens, enviar e receber
     ======================================================================= */
  function desenharBoasVindas() {
    const nome = estado.usuario ? estado.usuario.login : "";
    $("mensagens").innerHTML = `
      <div class="boas-vindas"><div class="boas-vindas-caixa">
        <svg class="logo-grande" aria-hidden="true"><use href="#logo"/></svg>
        <h2>Olá${nome ? ", " + esc(nome) : ""}! Bola rolando: o que você quer saber das Copas?</h2>
        <p>Pergunte sobre campeões, sedes, finais, artilheiros, goleiros, defesas menos vazadas e recordes de todas as Copas do Mundo.</p>
        <div class="sugestoes">${SUGESTOES.map(([t, p], i) => `<button class="sugestao" type="button" style="--i:${i}" data-pergunta="${esc(p)}"><b>${esc(t)}</b>${esc(p)}</button>`).join("")}</div>
      </div></div>`;
  }
  $("mensagens").addEventListener("click", (e) => {
    const s = e.target.closest(".sugestao");
    if (s) enviar(s.dataset.pergunta);
  });

  function trilha() {
    let t = $("mensagens").querySelector(".trilha");
    if (!t) { $("mensagens").innerHTML = '<div class="trilha"></div>'; t = $("mensagens").querySelector(".trilha"); }
    return t;
  }
  const rolarParaFim = () => { const a = $("mensagens"); a.scrollTop = a.scrollHeight; };

  function elementoMensagem(m) {
    const el = document.createElement("article");
    if (m.papel === "user") {
      el.className = "msg msg-usuario";
      el.innerHTML = '<div class="bolha"></div>';
      el.querySelector(".bolha").textContent = m.conteudo;
      return el;
    }
    el.className = "msg msg-ia";
    const env = {};
    el.innerHTML = `<span class="avatar-ia" aria-hidden="true"><svg><use href="#logo"/></svg></span>
      <div class="corpo-ia"><span class="nome-ia">CopaBot</span><div class="md">${formatar(m.conteudo, env)}</div>
      <div class="acoes-msg"><button class="btn" type="button" data-copiar>${icone("i-copiar")}Copiar</button></div></div>`;
    // Troca cada espaço reservado pelo quiz interativo
    (env.quizzes || []).forEach((corpo, i) => {
      const vaga = el.querySelector(`.quiz-vaga[data-quiz="${i}"]`);
      if (vaga) vaga.replaceWith(criarQuiz(corpo, m.id != null ? `${m.id}.${i}` : null));
    });
    el.querySelector("[data-copiar]").addEventListener("click", async (e) => {
      const b = e.currentTarget;
      try { await navigator.clipboard.writeText(textoParaCopiar(m.conteudo)); b.innerHTML = icone("i-check") + "Copiado"; }
      catch { b.textContent = "Não foi possível copiar"; }
      setTimeout(() => { b.innerHTML = icone("i-copiar") + "Copiar"; }, 1600);
    });
    return el;
  }

  function desenharConversa(mensagens) {
    if (!mensagens.length) { desenharBoasVindas(); return; }
    $("mensagens").innerHTML = '<div class="trilha"></div>';
    const t = trilha();
    mensagens.forEach((m) => t.appendChild(elementoMensagem(m)));
    rolarParaFim();
  }

  function indicadorDigitando() {
    const el = document.createElement("article");
    el.className = "msg msg-ia";
    el.innerHTML = `<span class="avatar-ia" aria-hidden="true"><svg><use href="#logo"/></svg></span>
      <div class="corpo-ia"><span class="nome-ia">CopaBot está consultando a súmula</span><span class="digitando" aria-label="Gerando resposta"><i></i><i></i><i></i></span></div>`;
    const timer = setTimeout(() => {
      el.querySelector(".corpo-ia").insertAdjacentHTML("beforeend", '<p class="aviso-lento">Ainda trabalhando... se o servidor estava em repouso, a primeira resposta pode levar até 1 minuto.</p>');
      rolarParaFim();
    }, 8000);
    el.remover = () => { clearTimeout(timer); el.remove(); };
    return el;
  }

  function modoEnviando(sim) {
    estado.enviando = sim;
    const b = $("btn-enviar");
    b.disabled = sim;
    b.classList.toggle("ocupado", sim);
    b.innerHTML = icone(sim ? "logo" : "i-enviar");   // enviando: a bola rola no botão
  }

  async function enviar(textoBruto) {
    const texto = (textoBruto ?? $("pergunta").value).trim();
    if (!texto || estado.enviando) return;
    if (texto.length > MAX_CARACTERES) { toast(`A pergunta pode ter no máximo ${MAX_CARACTERES} caracteres.`, true); return; }
    const visao = estado.visao, chatId = estado.chatAtual;
    if (textoBruto === undefined) { $("pergunta").value = ""; ajustarAltura(); }
    modoEnviando(true);
    Som.tocar("enviar");

    const t = trilha();
    const pendente = elementoMensagem({ papel: "user", conteudo: texto });
    pendente.classList.add("pendente");
    t.appendChild(pendente);
    const digitando = indicadorDigitando();
    t.appendChild(digitando);
    rolarParaFim();

    try {
      const dados = await api("/api/mensagens", { metodo: "POST", corpo: { chat_id: chatId, conteudo: texto } });
      // Atualiza a lista de chats (chat novo entra no topo)
      const existente = estado.chats.find((c) => c.id === dados.chat.id);
      if (existente) Object.assign(existente, dados.chat);
      else estado.chats.unshift(dados.chat);
      estado.chats.sort((a, b) => b.atualizado_em.localeCompare(a.atualizado_em));
      estado.cache[dados.chat.id] = (estado.cache[dados.chat.id] || []).concat(dados.mensagens);
      if (visao === estado.visao) {          // ainda estamos no mesmo chat: desenha a resposta
        estado.chatAtual = dados.chat.id;
        digitando.remover();
        pendente.classList.remove("pendente");
        t.appendChild(elementoMensagem(dados.mensagens[1]));
        rolarParaFim();
        atualizarTopo();
      }
      desenharLista();
      Som.tocar("resposta");
    } catch (erro) {
      digitando.remover();
      if (visao !== estado.visao) { toast("Sua última pergunta não foi respondida: " + erro.message, true); return; }
      const caixa = document.createElement("div");
      caixa.className = "erro-msg";
      caixa.setAttribute("role", "alert");
      caixa.innerHTML = `<strong>Não foi possível responder.</strong><span>${esc(erro.message)}</span><button class="btn btn-sm" type="button">${icone("i-recarregar")}Tentar de novo</button>`;
      caixa.querySelector("button").addEventListener("click", () => { caixa.remove(); pendente.remove(); enviar(texto); });
      t.appendChild(caixa);
      rolarParaFim();
      Som.tocar("erro");
    } finally {
      modoEnviando(false);
      if (visao === estado.visao) $("pergunta").focus({ preventScroll: true });
    }
  }

  $("compositor").addEventListener("submit", (e) => { e.preventDefault(); enviar(); });
  $("pergunta").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); enviar(); }
  });
  function ajustarAltura() {
    const t = $("pergunta");
    t.style.height = "auto";
    t.style.height = Math.min(t.scrollHeight, 200) + "px";
    const n = t.value.length, c = $("contador");
    c.textContent = `${n}/${MAX_CARACTERES}`;
    c.classList.toggle("alerta", n > MAX_CARACTERES * 0.9);
  }
  $("pergunta").addEventListener("input", ajustarAltura);

  /* =======================================================================
     10. JANELAS: instruções, confirmação, texto e senha
     ======================================================================= */
  document.querySelectorAll("dialog").forEach((d) => {
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });          // clique fora fecha
    d.querySelectorAll("[data-fechar]").forEach((b) => b.addEventListener("click", () => d.close()));
  });

  function abrirAjuda() { $("dlg-ajuda").showModal(); Som.tocar("abrir"); }
  $("btn-ajuda").addEventListener("click", abrirAjuda);
  $("btn-ajuda-topo").addEventListener("click", abrirAjuda);

  function confirmar(titulo, texto, rotulo = "Confirmar") {
    return new Promise((resolver) => {
      const d = $("dlg-confirmar");
      $("confirmar-titulo").textContent = titulo;
      $("confirmar-texto").textContent = texto;
      $("confirmar-sim").textContent = rotulo;
      d.returnValue = "";
      d.addEventListener("close", () => resolver(d.returnValue === "sim"), { once: true });
      d.showModal();
    });
  }

  function pedirTexto(titulo, rotulo, valor) {
    return new Promise((resolver) => {
      const d = $("dlg-texto"), campo = $("texto-valor");
      $("texto-titulo").textContent = titulo;
      $("texto-rotulo").textContent = rotulo;
      $("texto-erro").textContent = "";
      campo.value = valor || "";
      let resultado = null;
      const enviarForm = (e) => {
        e.preventDefault();
        const v = campo.value.trim();
        if (!v) { $("texto-erro").textContent = "Digite um nome."; return; }
        resultado = v;
        d.close();
      };
      $("form-texto").addEventListener("submit", enviarForm);
      d.addEventListener("close", () => { $("form-texto").removeEventListener("submit", enviarForm); resolver(resultado); }, { once: true });
      d.showModal();
      campo.select();
    });
  }

  // Janela de senha: troca da própria senha ou redefinição feita pelo admin
  let acaoSenha = null;
  function abrirSenha({ titulo, sub, pedirAtual, aoSalvar }) {
    $("senha-titulo").textContent = titulo;
    $("senha-sub").textContent = sub || "";
    $("senha-sub").hidden = !sub;
    $("senha-atual-campo").hidden = !pedirAtual;
    $("form-senha").reset();
    $("senha-erro").textContent = "";
    desenharRegras($("senha-regras"), "");
    acaoSenha = { pedirAtual, aoSalvar };
    $("dlg-senha").showModal();
    (pedirAtual ? $("senha-atual") : $("senha-nova")).focus();
  }
  $("senha-nova").addEventListener("input", () => desenharRegras($("senha-regras"), $("senha-nova").value));
  $("form-senha").addEventListener("submit", async (e) => {
    e.preventDefault();
    const atual = $("senha-atual").value, nova = $("senha-nova").value;
    if (acaoSenha.pedirAtual && !atual) { $("senha-erro").textContent = "Digite a senha atual."; return; }
    if (!senhaValida(nova)) { $("senha-erro").textContent = "A nova senha ainda não cumpre todos os requisitos."; Som.tocar("erro"); return; }
    try {
      await acaoSenha.aoSalvar(atual, nova);
      $("dlg-senha").close();
    } catch (erro) { $("senha-erro").textContent = erro.message; Som.tocar("erro"); }
  });
  $("btn-minha-senha").addEventListener("click", () => abrirSenha({
    titulo: "Alterar minha senha",
    sub: "Os outros aparelhos conectados à sua conta serão desconectados.",
    pedirAtual: true,
    aoSalvar: async (atual, nova) => {
      const dados = await api("/api/auth/senha", { metodo: "POST", corpo: { atual, nova } });
      estado.token = dados.token;
      gravarLocal(CHAVES.token, dados.token);
      toast("Senha alterada com sucesso.");
    },
  }));

  // Botões de mostrar/ocultar senha
  document.querySelectorAll("[data-ver-senha]").forEach((b) => b.addEventListener("click", () => {
    const campo = $(b.dataset.verSenha), mostrar = campo.type === "password";
    campo.type = mostrar ? "text" : "password";
    b.innerHTML = icone(mostrar ? "i-olho-off" : "i-olho");
    b.setAttribute("aria-label", mostrar ? "Ocultar senha" : "Mostrar senha");
  }));

  /* =======================================================================
     11. PAINEL DO ADMINISTRADOR
     ======================================================================= */
  const fmtData = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "nunca");

  function abrirAdmin() {
    trocarAbaAdmin("usuarios");
    $("dlg-admin").showModal();
    Som.tocar("abrir");
  }
  $("btn-admin").addEventListener("click", abrirAdmin);

  function trocarAbaAdmin(aba) {
    document.querySelectorAll("[data-aba]").forEach((b) => b.setAttribute("aria-selected", b.dataset.aba === aba));
    document.querySelectorAll("[data-painel]").forEach((p) => { p.hidden = p.dataset.painel !== aba; });
    ({ usuarios: carregarUsuarios, config: carregarConfig, status: carregarStatus })[aba]();
  }
  document.querySelectorAll("[data-aba]").forEach((b) => b.addEventListener("click", () => trocarAbaAdmin(b.dataset.aba)));

  // ----- Usuários -----
  async function carregarUsuarios() {
    const area = $("admin-usuarios");
    area.innerHTML = '<p class="estado-carregando">Carregando usuários...</p>';
    try {
      const { usuarios } = await api("/api/admin/usuarios");
      area.innerHTML = `<table class="tabela-usuarios"><thead><tr><th>Login</th><th>Perfil</th><th>Situação</th><th>Chats</th><th>Último acesso</th><th></th></tr></thead><tbody>
        ${usuarios.map((u, i) => `<tr style="animation-delay:${Math.min(i, 10) * 30}ms">
          <td><b>${esc(u.login)}</b>${u.voce ? ' <span class="pilula">você</span>' : ""}</td>
          <td>${u.is_admin ? '<span class="pilula admin">Admin</span>' : '<span class="pilula">Usuário</span>'}</td>
          <td>${u.ativo ? '<span class="pilula ok">Ativo</span>' : '<span class="pilula ruim">Bloqueado</span>'}</td>
          <td>${u.chats}</td>
          <td>${fmtData(u.ultimo_acesso)}</td>
          <td>${u.voce ? "" : `<div class="acoes-usuario">
            <button class="btn btn-sm btn-contorno" type="button" data-acao="ativo" data-id="${u.id}" data-valor="${!u.ativo}">${u.ativo ? "Bloquear" : "Desbloquear"}</button>
            <button class="btn btn-sm btn-contorno" type="button" data-acao="senha" data-id="${u.id}" data-login="${esc(u.login)}">Senha</button>
            <button class="btn btn-sm btn-contorno" type="button" data-acao="admin" data-id="${u.id}" data-valor="${!u.is_admin}">${u.is_admin ? "Tirar admin" : "Tornar admin"}</button>
            <button class="btn btn-sm btn-perigo" type="button" data-acao="excluir" data-id="${u.id}" data-login="${esc(u.login)}">Excluir</button></div>`}</td>
        </tr>`).join("")}</tbody></table>`;
    } catch (e) {
      area.innerHTML = `<p class="erro-texto">${esc(e.message)}</p>`;
    }
  }
  $("admin-usuarios").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-acao]");
    if (!b) return;
    const id = b.dataset.id, valor = b.dataset.valor === "true";
    try {
      if (b.dataset.acao === "ativo") {
        await api(`/api/admin/usuarios/${id}`, { metodo: "PATCH", corpo: { ativo: valor } });
        toast(valor ? "Usuário desbloqueado." : "Usuário bloqueado.");
      } else if (b.dataset.acao === "admin") {
        await api(`/api/admin/usuarios/${id}`, { metodo: "PATCH", corpo: { is_admin: valor } });
        toast(valor ? "Agora é administrador." : "Permissão de administrador removida.");
      } else if (b.dataset.acao === "senha") {
        abrirSenha({
          titulo: "Redefinir senha", sub: `Nova senha para "${b.dataset.login}".`, pedirAtual: false,
          aoSalvar: async (_atual, nova) => { await api(`/api/admin/usuarios/${id}/senha`, { metodo: "POST", corpo: { senha: nova } }); toast("Senha redefinida."); },
        });
        return;
      } else if (b.dataset.acao === "excluir") {
        $("dlg-admin").close();
        const ok = await confirmar("Excluir usuário?", `A conta "${b.dataset.login}" e todos os chats dela serão apagados.`, "Excluir");
        $("dlg-admin").showModal();
        if (!ok) return;
        await api(`/api/admin/usuarios/${id}`, { metodo: "DELETE" });
        toast("Usuário excluído.");
      }
      carregarUsuarios();
    } catch (erro) { toast(erro.message, true); }
  });

  // ----- Configurações -----
  async function carregarConfig() {
    try {
      const { valores, padroes, chaves } = await api("/api/admin/config");
      const nomes = { groq: "Groq", gemini: "Gemini" };
      $("cfg-provider").innerHTML = `
        <option value="env">Definido pelo servidor (.env: ${nomes[padroes.provider]})</option>
        <option value="groq">Groq${chaves.groq ? "" : " (sem chave configurada)"}</option>
        <option value="gemini">Gemini${chaves.gemini ? "" : " (sem chave configurada)"}</option>`;
      $("cfg-provider").value = valores.provider || "env";
      $("cfg-groq").value = valores.groq_model;
      $("cfg-groq").placeholder = padroes.groq_model;
      $("cfg-gemini").value = valores.gemini_model;
      $("cfg-gemini").placeholder = padroes.gemini_model;
      $("cfg-temp").value = valores.temperature;
      $("cfg-temp-valor").textContent = valores.temperature;
      $("cfg-cadastro").checked = valores.allow_signup === "1";
      $("cfg-extra").value = valores.info_extra;
    } catch (e) { toast(e.message, true); }
  }
  $("cfg-temp").addEventListener("input", () => { $("cfg-temp-valor").textContent = $("cfg-temp").value; });
  $("form-config").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/api/admin/config", { metodo: "PUT", corpo: {
        provider: $("cfg-provider").value,
        groq_model: $("cfg-groq").value,
        gemini_model: $("cfg-gemini").value,
        temperature: Number($("cfg-temp").value),
        allow_signup: $("cfg-cadastro").checked,
        info_extra: $("cfg-extra").value,
      } });
      toast("Configurações salvas.");
    } catch (erro) { toast(erro.message, true); }
  });

  // ----- Status da IA -----
  async function carregarStatus() {
    const area = $("admin-status");
    area.innerHTML = '<p class="estado-carregando">Carregando situação da IA...</p>';
    try {
      const s = await api("/api/admin/status");
      desenharStatus(s);
    } catch (e) { area.innerHTML = `<p class="erro-texto">${esc(e.message)}</p>`; }
  }
  const NOMES_PROVEDOR = { groq: "Groq", gemini: "Gemini" };
  // Resultado do "Testar conexão": uma linha por chave; se o modelo sumiu, mostra os que a chave aceita
  function desenharTeste(t) {
    if (!t.testes || !t.testes.length) return `<p class="erro-texto">${esc(t.erro || "Nenhuma chave configurada.")}</p>`;
    return `<div class="testes">${t.testes.map((x) => `
      <div class="teste ${x.ok ? "ok" : "ruim"}">
        <div><b>${NOMES_PROVEDOR[x.provedor] || esc(x.provedor)}</b> <span class="mono">${esc(x.chave)}</span> · <span class="mono">${esc(x.modelo)}</span></div>
        <span>${x.ok ? `Respondeu em ${(x.ms / 1000).toFixed(1)} s.` : esc(x.erro)}</span>
        ${x.modelos_disponiveis && x.modelos_disponiveis.length ? `<small>Modelos que esta chave aceita: ${x.modelos_disponiveis.map((m) => `<span class="mono">${esc(m)}</span>`).join(", ")}. Copie um deles para o campo do modelo na aba Configurações e salve.</small>` : ""}
      </div>`).join("")}</div>`;
  }
  function desenharStatus(s, teste) {
    const nomes = NOMES_PROVEDOR;
    $("admin-status").innerHTML = `
      <div class="cartoes">
        <div class="cartao"><b>${s.totais.usuarios}</b><span>usuários</span></div>
        <div class="cartao"><b>${s.totais.chats}</b><span>chats</span></div>
        <div class="cartao"><b>${s.totais.mensagens}</b><span>perguntas</span></div>
        <div class="cartao"><b>${s.totais.bloqueadas}</b><span>tentativas de burlar</span></div>
      </div>
      <p><b>Provedor principal:</b> ${nomes[s.provedor_principal]} · Groq: <span class="mono">${esc(s.modelos.groq)}</span> · Gemini: <span class="mono">${esc(s.modelos.gemini)}</span></p>
      <div class="slots">${s.slots.length ? s.slots.map((k) => `
        <div class="slot"><div><b>${nomes[k.provedor]}</b> <span class="mono">${esc(k.chave)}</span>
          <small>${k.respostas} respostas${k.ultimo_erro ? " · último aviso: " + esc(k.ultimo_erro) : ""}</small></div>
          ${k.status === "ativa" ? '<span class="pilula ok">Ativa</span>' : `<span class="pilula ruim">Em pausa (${k.pausa_segundos}s)</span>`}</div>`).join("")
        : '<p class="erro-texto">Nenhuma chave configurada. Preencha GROQ_API_KEY e/ou GEMINI_API_KEY no .env do backend.</p>'}</div>
      ${teste ? desenharTeste(teste) : ""}
      <p class="dica">A situação das chaves é contada em cada processo do servidor e volta a zero quando ele reinicia.</p>
      <div class="dlg-acoes"><button class="btn btn-contorno" type="button" id="status-atualizar">${icone("i-recarregar")}Atualizar</button><button class="btn btn-primario" type="button" id="status-testar">Testar conexão com a IA</button></div>`;
    $("status-atualizar").addEventListener("click", carregarStatus);
    $("status-testar").addEventListener("click", async (e) => {
      e.currentTarget.disabled = true;
      e.currentTarget.textContent = "Testando...";
      try {
        const resultado = await api("/api/admin/testar", { metodo: "POST" });
        desenharStatus({ ...(await api("/api/admin/status")) }, resultado);
        Som.tocar(resultado.ok ? "resposta" : "erro");
      } catch (erro) { toast(erro.message, true); carregarStatus(); }
    });
  }

  /* =======================================================================
     12. MENU LATERAL NO CELULAR
     ======================================================================= */
  function abrirMenu() { $("app").classList.add("menu-aberto"); $("btn-abrir-menu").setAttribute("aria-expanded", "true"); }
  function fecharMenu() { $("app").classList.remove("menu-aberto"); $("btn-abrir-menu").setAttribute("aria-expanded", "false"); }
  $("btn-abrir-menu").addEventListener("click", abrirMenu);
  $("btn-fechar-menu").addEventListener("click", fecharMenu);
  $("veu").addEventListener("click", fecharMenu);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("app").classList.contains("menu-aberto")) fecharMenu(); });

  /* =======================================================================
     13. INÍCIO
     ======================================================================= */
  $("btn-som").addEventListener("click", () => Som.alternar());
  atualizarBotaoSom();
  iniciar();
})();
