// Background do KTN Bridge (Firefox-first MV3 + compatível com Chromium).
// Conecta exclusivamente ao hub local em 127.0.0.1 via WebSocket.
// Fica quieta em segundo plano: assim que alguma IA abrir o KTN Bridge (ou o KTN Office), conecta sozinha,
// sem página, sem código. Instalar a extensão é a permissão; "Desconectar" no popup desliga.

const ext = globalThis.ktnBrowser;
const PORTA_PADRAO = 7788;

const estado = {
  conectado: false,
  pareado: false,
  pausado: false,
  dominiosLiberados: [],
  porta: PORTA_PADRAO,
  ultimoErro: "",
  navegador: "firefox",
  versao: "",
  autoAutorizado: false, // o usuário clicou em "Conectar" nesta extensão
  hubEncontrado: false,
};

let ws = null;
let reconectarTimer = null;
let tokenSalvo = "";
let tentativa = 0;

function portaSegura(p) {
  const n = Number(p);
  return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : PORTA_PADRAO;
}

function atualizarBadge() {
  try {
    if (!ext.action) return;
    if (estado.pausado) {
      ext.action.setBadgeText({ text: "||" });
      ext.action.setBadgeBackgroundColor({ color: "#d99026" });
    } else if (estado.conectado) {
      ext.action.setBadgeText({ text: "ON" });
      ext.action.setBadgeBackgroundColor({ color: "#2d9d6f" });
    } else {
      ext.action.setBadgeText({ text: "OFF" });
      ext.action.setBadgeBackgroundColor({ color: "#6c7488" });
    }
  } catch { /* ignora */ }
}

async function carregarStorage() {
  const dados = await ext.storage.local.get(["ktn_token", "ktn_porta", "ktn_auto"]);
  tokenSalvo = typeof dados.ktn_token === "string" ? dados.ktn_token : "";
  // Instalar a extensão já é a permissão: conecta sozinha. Só para se o usuário clicar em "Desconectar".
  estado.autoAutorizado = dados.ktn_auto !== false;
  estado.porta = portaSegura(dados.ktn_porta ?? PORTA_PADRAO);
  estado.pareado = !!tokenSalvo;
  const nav = await globalThis.ktnDetectarNavegador();
  estado.navegador = nav.nome;
  estado.versao = nav.versao;
}

function agendarReconexao() {
  if (reconectarTimer) clearTimeout(reconectarTimer);
  if (!tokenSalvo && !estado.autoAutorizado) return;
  const espera = Math.min(15_000, 1500 * Math.pow(1.4, tentativa++));
  reconectarTimer = setTimeout(() => conectar(), espera);
}

function conectar(codigoPareamento) {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    try { ws.close(); } catch { /* ignora */ }
  }
  const url = `ws://127.0.0.1:${estado.porta}/ws`;
  estado.ultimoErro = "";

  let socket;
  try {
    socket = new WebSocket(url);
  } catch (e) {
    estado.ultimoErro = String(e);
    atualizarBadge();
    agendarReconexao();
    return;
  }
  ws = socket;

  socket.onopen = () => {
    tentativa = 0;
    estado.hubEncontrado = true;
    const ola = {
      tipo: "ola",
      navegador: estado.navegador,
      versao: estado.versao,
      ...(codigoPareamento ? { codigo: codigoPareamento } : tokenSalvo ? { token: tokenSalvo } : { automatico: true }),
    };
    socket.send(JSON.stringify(ola));
  };

  socket.onmessage = async (ev) => {
    let msg;
    try { msg = JSON.parse(String(ev.data)); } catch { return; }

    if (msg.tipo === "pareado" && msg.token) {
      tokenSalvo = msg.token;
      estado.pareado = true;
      estado.conectado = true;
      estado.ultimoErro = "";
      aplicarEstadoHub(msg.estado);
      await ext.storage.local.set({ ktn_token: tokenSalvo });
      atualizarBadge();
      return;
    }

    if (msg.tipo === "autenticado") {
      estado.conectado = true;
      estado.pareado = true;
      estado.ultimoErro = "";
      aplicarEstadoHub(msg.estado);
      atualizarBadge();
      return;
    }

    if (msg.tipo === "estado") {
      aplicarEstadoHub(msg.estado);
      atualizarBadge();
      return;
    }

    if (msg.tipo === "erro") {
      estado.ultimoErro = msg.mensagem || "Erro no hub KTN Bridge.";
      if (/conexão automática está desligada/i.test(estado.ultimoErro)) {
        estado.autoAutorizado = false; // não fica tentando: o usuário decide no painel ou usa o código
        await ext.storage.local.set({ ktn_auto: false });
      }
      if (/inválido|Não pareado/i.test(estado.ultimoErro)) {
        tokenSalvo = "";
        estado.pareado = false;
        await ext.storage.local.remove("ktn_token");
      }
      atualizarBadge();
      return;
    }

    if (msg.tipo === "comando" && msg.id) {
      try {
        const resultado = await executarComando(msg.acao, msg.params || {});
        socket.send(JSON.stringify({ tipo: "resposta", id: msg.id, ok: true, resultado }));
      } catch (e) {
        socket.send(JSON.stringify({ tipo: "resposta", id: msg.id, ok: false, erro: e instanceof Error ? e.message : String(e) }));
      }
    }
  };

  socket.onerror = () => {
    if (!estado.ultimoErro) estado.ultimoErro = `Não consegui conectar ao hub local em 127.0.0.1:${estado.porta}.`;
  };

  socket.onclose = (ev) => {
    if (ws === socket) ws = null;
    estado.conectado = false;
    atualizarBadge();
    if (ev.code === 4001) {
      const tinhaToken = !!tokenSalvo;
      tokenSalvo = "";
      estado.pareado = false;
      ext.storage.local.remove("ktn_token").catch(() => {});
      // Token antigo recusado (ex.: "Desconectar todos" no painel): com a conexão automática autorizada, tenta de novo sem token.
      if (tinhaToken && estado.autoAutorizado) agendarReconexao();
      return;
    }
    agendarReconexao();
  };
}

function aplicarEstadoHub(st) {
  if (!st) return;
  estado.pausado = !!st.pausado;
  estado.dominiosLiberados = Array.isArray(st.dominiosLiberados) ? st.dominiosLiberados : [];
  estado.liberarTodos = st.liberarTodos !== false;
}

async function esperarCarregamento(tabId, timeoutMs = 15_000) {
  const atual = await ext.tabs.get(tabId);
  if (atual.status === "complete") return atual;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      ext.tabs.onUpdated.removeListener(ouvir);
      ext.tabs.get(tabId).then(resolve).catch(() => resolve(atual));
    }, timeoutMs);
    function ouvir(id, info, tab) {
      if (id === tabId && info.status === "complete") {
        clearTimeout(timer);
        ext.tabs.onUpdated.removeListener(ouvir);
        resolve(tab);
      }
    }
    ext.tabs.onUpdated.addListener(ouvir);
  });
}

async function rodarNaPagina(tabId, acao, params) {
  await ext.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
  const res = await ext.scripting.executeScript({
    target: { tabId },
    func: (a, p) => {
      if (!globalThis.__KTN_BRIDGE__) throw new Error("Helper da página não carregou.");
      return globalThis.__KTN_BRIDGE__.executar(a, p);
    },
    args: [acao, params],
  });
  return res?.[0]?.result;
}

async function executarComando(acao, params) {
  switch (acao) {
    case "listar_abas": {
      const abas = await ext.tabs.query({});
      return abas.map((t) => ({
        id: t.id,
        titulo: t.title || "",
        url: t.url || "",
        ativa: !!t.active,
        janelaId: t.windowId,
      }));
    }

    case "abrir_aba": {
      const tab = await ext.tabs.create({ url: String(params.url), active: params.ativa !== false });
      const final = await esperarCarregamento(tab.id);
      return { id: final.id, titulo: final.title || "", url: final.url || "" };
    }

    case "ativar_aba": {
      const tab = await ext.tabs.update(Number(params.abaId), { active: true });
      if (tab.windowId != null) {
        try { await ext.windows.update(tab.windowId, { focused: true }); } catch { /* opcional */ }
      }
      return { id: tab.id, titulo: tab.title || "", url: tab.url || "" };
    }

    case "fechar_aba": {
      await ext.tabs.remove(Number(params.abaId));
      return { ok: true, fechada: Number(params.abaId) };
    }

    case "navegar": {
      const tabId = params.abaId != null
        ? Number(params.abaId)
        : (await ext.tabs.query({ active: true, currentWindow: true }))[0]?.id;
      if (tabId == null) throw new Error("Nenhuma aba ativa para navegar.");
      await ext.tabs.update(tabId, { url: String(params.url) });
      const final = await esperarCarregamento(tabId);
      return { id: final.id, titulo: final.title || "", url: final.url || "" };
    }

    case "screenshot": {
      const tabId = Number(params.abaId);
      const tab = await ext.tabs.update(tabId, { active: true });
      const dataUrl = await ext.tabs.captureVisibleTab(tab.windowId, { format: "png" });
      return { dataUrl, titulo: tab.title || "", url: tab.url || "" };
    }

    case "executar_js": {
      const tabId = Number(params.abaId);
      const res = await ext.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: async (codigo) => {
          const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
          const fn = new AsyncFn(codigo);
          const valor = await fn();
          try {
            return JSON.parse(JSON.stringify(valor === undefined ? null : valor));
          } catch {
            return String(valor);
          }
        },
        args: [String(params.codigo || "")],
      });
      return { resultado: res?.[0]?.result ?? null };
    }

    case "ler_pagina":
    case "extrair_texto":
    case "clicar":
    case "digitar":
    case "enviar_formulario":
    case "rolar_pagina":
      return rodarNaPagina(Number(params.abaId), acao, params);

    default:
      throw new Error(`Comando não suportado pela extensão: ${acao}`);
  }
}

// ---------- Modo painel (IA por API, sem hub) ----------
// O painel lateral pede ferramentas aqui; as mesmas proteções do hub valem (sites protegidos, pausa).
estado.painelPausado = false;
async function ferramentaDoPainel(nome, args = {}) {
  if (estado.painelPausado) throw new Error("PAUSADO pelo usuário no painel do KTN Bridge.");
  const p = { ...args };
  const precisaAba = !["listar_abas", "abrir_aba"].includes(nome);
  if (precisaAba && p.abaId == null) {
    const [ativa] = await ext.tabs.query({ active: true, lastFocusedWindow: true });
    if (!ativa) throw new Error("Nenhuma aba ativa.");
    p.abaId = ativa.id;
  }
  if (nome === "abrir_aba" || nome === "navegar") {
    const av = ktnAvaliarUrl(p.url);
    if (!av.permitido) throw new Error(av.motivo);
  }
  if (precisaAba) {
    const aba = await ext.tabs.get(Number(p.abaId));
    const av = ktnAvaliarUrl(aba.url || "");
    if (!av.permitido && nome !== "fechar_aba" && nome !== "ativar_aba" && nome !== "navegar") throw new Error(av.motivo);
  }
  let r = await executarComando(nome, p);
  if (nome === "listar_abas") {
    // Abas protegidas aparecem mascaradas (a IA não vê nem o endereço).
    r = r.map((t) => (ktnAvaliarUrl(t.url).permitido || !/^https?:/.test(t.url) ? t : { ...t, titulo: "(protegida)", url: "(protegida)" }));
  }
  if (nome === "screenshot") return { texto: `Print de "${r.titulo}" (${r.url}).`, imagem: r.dataUrl };
  let texto = typeof r === "string" ? r : JSON.stringify(r, null, 1);
  if (texto.length > 40000) texto = texto.slice(0, 40000) + `\n…(cortado, ${texto.length} caracteres)`;
  return { texto };
}

// Comunicação com popup.html, options.html e painel.html
ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (msg?.tipo === "ferramenta_painel") {
      try {
        return await ferramentaDoPainel(msg.nome, msg.args);
      } catch (e) {
        return { texto: `Erro: ${e?.message || e}`, erro: true };
      }
    }
    if (msg?.tipo === "pausar_painel") {
      estado.painelPausado = !!msg.pausado;
      return { pausado: estado.painelPausado };
    }
    if (msg?.tipo === "obter_estado") {
      const [aba] = await ext.tabs.query({ active: true, currentWindow: true });
      return { estado, abaAtual: aba ? { id: aba.id, url: aba.url || "", titulo: aba.title || "" } : null };
    }
    if (msg?.tipo === "parear") {
      conectar(String(msg.codigo || ""));
      await new Promise((r) => setTimeout(r, 700));
      return { estado };
    }
    if (msg?.tipo === "conectar_auto") {
      estado.autoAutorizado = true;
      await ext.storage.local.set({ ktn_auto: true });
      conectar();
      for (let i = 0; i < 10 && !estado.conectado; i++) await new Promise((r) => setTimeout(r, 200));
      if (!estado.conectado && !estado.ultimoErro) estado.ultimoErro = "O KTN Bridge não está aberto neste PC. Ele conecta sozinho assim que for aberto.";
      return { estado };
    }
    if (msg?.tipo === "procurar_hub") {
      estado.hubEncontrado = await hubAberto();
      return { estado };
    }
    if (msg?.tipo === "desparear") {
      estado.autoAutorizado = false;
      await ext.storage.local.set({ ktn_auto: false });
      tokenSalvo = "";
      estado.pareado = false;
      estado.conectado = false;
      await ext.storage.local.remove("ktn_token");
      try { ws?.close(4000); } catch { /* ignora */ }
      atualizarBadge();
      return { estado };
    }
    if (msg?.tipo === "salvar_porta") {
      estado.porta = portaSegura(msg.porta);
      await ext.storage.local.set({ ktn_porta: estado.porta });
      if (tokenSalvo || estado.autoAutorizado) conectar();
      return { estado };
    }
    if (msg?.tipo === "pausar" && ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ tipo: "pausar", pausado: !!msg.pausado }));
      estado.pausado = !!msg.pausado;
      atualizarBadge();
      return { estado };
    }
    if (msg?.tipo === "liberar_dominio" && ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ tipo: "liberar_dominio", dominio: String(msg.dominio || "") }));
      await new Promise((r) => setTimeout(r, 250));
      return { estado };
    }
    if (msg?.tipo === "remover_dominio" && ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ tipo: "remover_dominio", dominio: String(msg.dominio || "") }));
      await new Promise((r) => setTimeout(r, 250));
      return { estado };
    }
    return { estado };
  })()
    .then(sendResponse)
    .catch((e) => sendResponse({ erro: e instanceof Error ? e.message : String(e) }));
  return true;
});

// Keepalive periódico (útil tanto no Firefox quanto no service worker Chromium)
ext.alarms?.create("ktn-keepalive", { periodInMinutes: 0.4 });
ext.alarms?.onAlarm.addListener((alarm) => {
  if (alarm.name !== "ktn-keepalive") return;
  if (ws && ws.readyState === WebSocket.OPEN) {
    try { ws.send(JSON.stringify({ tipo: "ping" })); } catch { /* reconecta no close */ }
  } else if (tokenSalvo || estado.autoAutorizado) {
    conectar(); // o hub foi aberto depois do navegador: conecta sozinho
  }
});

/** O hub está aberto neste PC? (só consulta o status público em 127.0.0.1) */
async function hubAberto() {
  try {
    const r = await fetch(`http://127.0.0.1:${estado.porta}/api/v1/status`, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

carregarStorage().then(() => {
  atualizarBadge();
  if (tokenSalvo || estado.autoAutorizado) conectar();
});
