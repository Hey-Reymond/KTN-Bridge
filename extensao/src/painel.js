// Painel lateral: chat com uma IA por API que controla este navegador (sem hub, sem instalar nada).
const ext = globalThis.ktnBrowser;
const $ = (s) => document.querySelector(s);
const sessao = ext.storage.session ?? null; // some quando o navegador fecha

let contas = []; // { id, provedor, nome, tipo, base, modelo, modelos[], lembrar }
let historico = []; // { papel: "usuario" | "ia", texto }
let controle = null;
let pausado = false;
let confirmarSensiveis = true;

// ---------- Armazenamento (a chave fica só no navegador; em "não lembrar", só até fechar) ----------

async function carregar() {
  const d = await ext.storage.local.get(["ktn_contas", "ktn_conta_atual", "ktn_confirmar"]);
  contas = Array.isArray(d.ktn_contas) ? d.ktn_contas : [];
  confirmarSensiveis = d.ktn_confirmar !== false;
  $("#chkConfirmar").checked = confirmarSensiveis;
  const s = sessao ? await sessao.get("ktn_chat") : {};
  historico = Array.isArray(s.ktn_chat) ? s.ktn_chat : [];
  desenharContas(d.ktn_conta_atual);
  desenharChat();
  if (!contas.length) mostrarConfig(true);
}

async function chaveDe(conta) {
  const k = `ktn_chave_${conta.id}`;
  const area = conta.lembrar || !sessao ? ext.storage.local : sessao;
  return (await area.get(k))[k] || "";
}

async function salvarChave(conta, chave) {
  const k = `ktn_chave_${conta.id}`;
  await ext.storage.local.remove(k);
  if (sessao) await sessao.remove(k);
  if (!chave) return;
  await (conta.lembrar || !sessao ? ext.storage.local : sessao).set({ [k]: chave });
}

const salvarContas = () => ext.storage.local.set({ ktn_contas: contas });
const salvarChat = () => sessao?.set({ ktn_chat: historico.slice(-60) });

// ---------- Chat ----------

const escapar = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function md(t) {
  return escapar(t)
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
}

function desenharChat() {
  const chat = $("#chat");
  if (!historico.length) {
    chat.innerHTML = `<div class="vazio"><b>IA no seu navegador</b><span>Peça, por exemplo: "abre o site da minha escola e me diz as notícias de hoje" ou "resume esta página".</span>
      <small>Funciona sem instalar nada: usa a chave de API que você cadastrar em ⚙.</small></div>`;
    return;
  }
  chat.innerHTML = historico.map((m) => `<div class="msg ${m.papel === "usuario" ? "eu" : "ia"}">${m.papel === "usuario" ? escapar(m.texto) : md(m.texto)}</div>`).join("");
  chat.scrollTop = chat.scrollHeight;
}

function adicionar(html, classe) {
  $("#chat .vazio")?.remove();
  const el = document.createElement("div");
  el.className = classe;
  el.innerHTML = html;
  $("#chat").append(el);
  $("#chat").scrollTop = $("#chat").scrollHeight;
  return el;
}

function contaAtual() {
  return contas.find((c) => c.id === $("#selConta").value);
}

const SENSIVEIS = new Set(["enviar_formulario", "executar_js", "fechar_aba"]);
const DESCRICAO = {
  enviar_formulario: "enviar um formulário",
  executar_js: "rodar JavaScript na página",
  fechar_aba: "fechar uma aba",
};

function pedirConfirmacao(nome, args) {
  return new Promise((ok) => {
    const detalhe = nome === "executar_js" ? `<code>${escapar(String(args.codigo || "").slice(0, 300))}</code>` : "";
    const el = adicionar(`<b>A IA quer ${DESCRICAO[nome]}.</b>${detalhe}<div class="linha"><button class="btn primario">Permitir</button><button class="btn">Negar</button></div>`, "confirmar");
    const [sim, nao] = el.querySelectorAll("button");
    sim.focus();
    const fim = (v) => { el.querySelector(".linha").remove(); el.append(v ? "✔ permitido" : "✖ negado"); ok(v); };
    sim.onclick = () => fim(true);
    nao.onclick = () => fim(false);
  });
}

async function executar(nome, args) {
  if (pausado) return { texto: "Erro: PAUSADO pelo usuário.", erro: true };
  if (confirmarSensiveis && SENSIVEIS.has(nome) && !(await pedirConfirmacao(nome, args))) {
    return { texto: "O usuário não permitiu esta ação.", erro: true };
  }
  return ext.runtime.sendMessage({ tipo: "ferramenta_painel", nome, args });
}

async function enviar() {
  const texto = $("#txt").value.trim();
  if (!texto || controle) return;
  const conta = contaAtual();
  if (!conta) { mostrarConfig(true); return; }
  const chave = await chaveDe(conta);
  if (KTN_PROVEDORES[conta.provedor]?.chave && !chave) {
    adicionar("A chave desta IA não está salva (ela some ao fechar o navegador quando 'Lembrar' está desmarcado). Cole de novo em ⚙.", "msg erro");
    mostrarConfig(true, conta);
    return;
  }
  $("#txt").value = "";
  historico.push({ papel: "usuario", texto });
  adicionar(escapar(texto), "msg eu");
  controle = new AbortController();
  $("#btnEnviar").hidden = true;
  $("#btnParar").hidden = false;
  const pensando = adicionar("…", "passo");
  try {
    const r = await ktnConversar({ ...conta, chave }, conta.modelo, historico, executar, (nome, a) => {
      const onde = a?.url ? ` · ${String(a.url).replace(/^https?:\/\//, "").slice(0, 40)}` : a?.ref ? ` · ${a.ref}` : "";
      pensando.before(Object.assign(document.createElement("div"), { className: "passo", textContent: `🔧 ${nome}${onde}` }));
    }, controle.signal);
    pensando.remove();
    historico.push({ papel: "ia", texto: r.texto || "(sem resposta)" });
    adicionar(md(r.texto || "(sem resposta)"), "msg ia");
    $("#status").textContent = `${conta.nome} · ${conta.modelo}${r.tokens?.entrada ? ` · ${r.tokens.entrada + r.tokens.saida} tokens` : ""}`;
  } catch (e) {
    pensando.remove();
    const msg = controle.signal.aborted ? "Parado." : String(e?.message || e);
    adicionar(escapar(/\b(401|403)\b/.test(msg) ? `Chave recusada pela API (${msg}). Confira em ⚙.` : /\b429\b/.test(msg) ? `Limite de uso da API atingido (${msg}). Espere um pouco ou troque de IA no topo.` : msg), "msg erro");
  } finally {
    controle = null;
    $("#btnEnviar").hidden = false;
    $("#btnParar").hidden = true;
    salvarChat();
  }
}

$("#btnEnviar").addEventListener("click", enviar);
$("#txt").addEventListener("keydown", (ev) => { if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); enviar(); } });
$("#btnParar").addEventListener("click", () => controle?.abort());
$("#btnNovo").addEventListener("click", () => { historico = []; salvarChat(); desenharChat(); $("#txt").focus(); });
$("#btnPausa").addEventListener("click", async () => {
  pausado = !pausado;
  await ext.runtime.sendMessage({ tipo: "pausar_painel", pausado });
  $("#btnPausa").textContent = pausado ? "Retomar" : "Pausar";
  $("#status").textContent = pausado ? "⏸ Pausado: a IA não mexe no navegador" : "🦊 Controla este navegador · sites protegidos bloqueados";
});
$("#selConta").addEventListener("change", () => ext.storage.local.set({ ktn_conta_atual: $("#selConta").value }));

// ---------- Minhas IAs ----------

function desenharContas(atual) {
  $("#selConta").innerHTML = contas.length
    ? contas.map((c) => `<option value="${escapar(c.id)}">${escapar(c.nome)} · ${escapar(c.modelo)}</option>`).join("")
    : `<option value="">Cadastre uma IA em ⚙</option>`;
  if (atual && contas.some((c) => c.id === atual)) $("#selConta").value = atual;
  $("#listaContas").innerHTML = contas.length
    ? contas.map((c) => `<div class="conta"><div><b>${escapar(c.nome)}</b><small>${escapar(c.modelo)} · ${c.lembrar ? "chave lembrada" : "chave até fechar o navegador"}</small></div>
        <select data-modelo="${escapar(c.id)}" aria-label="Modelo de ${escapar(c.nome)}">${(c.modelos || [c.modelo]).map((m) => `<option ${m === c.modelo ? "selected" : ""}>${escapar(m)}</option>`).join("")}</select>
        <button class="btn perigo" data-remover="${escapar(c.id)}" aria-label="Remover ${escapar(c.nome)}">✕</button></div>`).join("")
    : `<small>Nenhuma ainda. Adicione abaixo: dá para ter várias e trocar no topo do chat.</small>`;
}

function mostrarConfig(sim, contaParaChave) {
  $("#config").hidden = !sim;
  $("#chat").hidden = sim;
  $("#rodape").hidden = sim;
  if (contaParaChave) {
    $("#selProv").value = contaParaChave.provedor;
    trocarProvedor();
    $("#inpChave").focus();
  }
}

function trocarProvedor() {
  const p = KTN_PROVEDORES[$("#selProv").value];
  $("#dicaProv").textContent = p.dica;
  $("#campoBase").hidden = !(p.base === "" || $("#selProv").value === "ollama");
  $("#inpBase").value = p.base;
  $("#campoChave").hidden = !p.chave && $("#selProv").value !== "outro";
  $("#campoModelo").hidden = true;
  $("#msgConta").textContent = "";
}

function dadosForm() {
  const provedor = $("#selProv").value;
  const p = KTN_PROVEDORES[provedor];
  return { provedor, tipo: p.tipo, base: ($("#inpBase").value || p.base).trim(), chave: $("#inpChave").value.trim() };
}

$("#selProv").innerHTML = Object.entries(KTN_PROVEDORES).map(([k, p]) => `<option value="${k}">${escapar(p.nome)}</option>`).join("");
$("#selProv").addEventListener("change", trocarProvedor);
trocarProvedor();

$("#btnModelos").addEventListener("click", async () => {
  const d = dadosForm();
  const existente = contas.find((c) => c.provedor === d.provedor);
  if (!d.chave && existente) d.chave = await chaveDe(existente);
  if (KTN_PROVEDORES[d.provedor].chave && !d.chave) { $("#msgConta").textContent = "Cole a chave primeiro."; return; }
  $("#msgConta").textContent = "Buscando…";
  try {
    const modelos = await ktnListarModelos(d);
    const dica = KTN_PROVEDORES[d.provedor].sugestao;
    $("#selModelo").innerHTML = modelos.map((m) => `<option>${escapar(m)}</option>`).join("");
    const sugerido = modelos.find((m) => dica && m.includes(dica));
    if (sugerido) $("#selModelo").value = sugerido;
    $("#campoModelo").hidden = !modelos.length;
    $("#msgConta").textContent = modelos.length ? `${modelos.length} modelos. Escolha o padrão e salve.` : "Nenhum modelo encontrado.";
  } catch (e) {
    $("#msgConta").textContent = `Não consegui: ${e.message}`;
  }
});

$("#formConta").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const d = dadosForm();
  const modelo = $("#selModelo").value;
  if (!modelo) { $("#msgConta").textContent = "Clique em Buscar modelos e escolha um."; return; }
  const modelos = [...$("#selModelo").options].map((o) => o.value);
  let conta = contas.find((c) => c.provedor === d.provedor && c.base === d.base);
  if (!conta) {
    conta = { id: `${d.provedor}-${Date.now().toString(36)}`, provedor: d.provedor, nome: KTN_PROVEDORES[d.provedor].nome, tipo: d.tipo, base: d.base };
    contas.push(conta);
  }
  const chaveAntiga = d.chave ? "" : await chaveDe(conta);
  Object.assign(conta, { modelo, modelos, lembrar: $("#chkLembrar").checked });
  await salvarChave(conta, d.chave || chaveAntiga);
  await salvarContas();
  await ext.storage.local.set({ ktn_conta_atual: conta.id });
  $("#inpChave").value = "";
  desenharContas(conta.id);
  $("#msgConta").textContent = "Salvo.";
  mostrarConfig(false);
  $("#txt").focus();
});

$("#listaContas").addEventListener("change", async (ev) => {
  const sel = ev.target.closest("[data-modelo]");
  if (!sel) return;
  const c = contas.find((x) => x.id === sel.dataset.modelo);
  c.modelo = sel.value;
  await salvarContas();
  desenharContas($("#selConta").value);
});
$("#listaContas").addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-remover]");
  if (!b) return;
  const c = contas.find((x) => x.id === b.dataset.remover);
  await salvarChave(c, "");
  contas = contas.filter((x) => x !== c);
  await salvarContas();
  desenharContas();
});
$("#chkConfirmar").addEventListener("change", (ev) => {
  confirmarSensiveis = ev.target.checked;
  ext.storage.local.set({ ktn_confirmar: confirmarSensiveis });
});
$("#btnApagarTudo").addEventListener("click", async () => {
  for (const c of contas) await salvarChave(c, "");
  contas = [];
  historico = [];
  await salvarContas();
  await sessao?.remove("ktn_chat");
  desenharContas();
  desenharChat();
  $("#msgConta").textContent = "Tudo apagado deste navegador.";
});
$("#btnConfig").addEventListener("click", () => mostrarConfig($("#config").hidden));
$("#btnVoltar").addEventListener("click", () => mostrarConfig(false));

carregar();
