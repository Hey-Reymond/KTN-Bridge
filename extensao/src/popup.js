const ext = globalThis.ktnBrowser;
const $ = (s) => document.querySelector(s);

let ultimoEstado = null;
let dominioAtual = "";

function extrairHost(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.hostname.toLowerCase();
  } catch {
    return "";
  }
}

function render(res) {
  const st = res?.estado;
  if (!st) return;
  ultimoEstado = st;
  $("#linkPainel").href = `http://127.0.0.1:${st.porta || 7788}`;

  const selo = $("#status");
  if (st.pausado) {
    selo.className = "selo erro";
    selo.textContent = "PAUSADO";
  } else if (st.conectado) {
    selo.className = "selo ok";
    selo.textContent = "Conectado";
  } else if (st.pareado || st.autoAutorizado) {
    selo.className = "selo alerta";
    selo.textContent = "Esperando o hub";
  } else {
    selo.className = "selo alerta";
    selo.textContent = "Não pareado";
  }

  $("#boxParear").hidden = !!st.conectado;
  $("#txtHub").textContent = st.hubEncontrado
    ? "✅ KTN Bridge encontrado neste PC."
    : st.autoAutorizado
      ? "O KTN Bridge (ou o KTN Office) não está aberto. Assim que abrir, conecta sozinho."
      : "KTN Bridge não encontrado. Abra o hub (ou o KTN Office) e clique em Conectar.";
  $("#btnConectar").hidden = !!st.autoAutorizado && !st.hubEncontrado;
  $("#msgErro").hidden = !st.ultimoErro;
  $("#msgErro").textContent = st.ultimoErro || "";

  $("#btnPausa").hidden = !st.conectado;
  $("#btnPausa").textContent = st.pausado ? "Retomar controle por IA" : "Pausar controle por IA";
  $("#btnPausa").className = st.pausado ? "btn ok" : "btn perigo";

  dominioAtual = extrairHost(res?.abaAtual?.url || "");
  $("#boxSite").hidden = !st.conectado;
  if (st.conectado) {
    if (!dominioAtual) {
      $("#domAtual").textContent = "Página interna do navegador (protegida)";
      $("#btnDominio").hidden = true;
    } else {
      $("#domAtual").textContent = dominioAtual;
      $("#btnDominio").hidden = false;
      const liberado = (st.dominiosLiberados || []).some((d) => dominioAtual === d || dominioAtual.endsWith("." + d));
      $("#btnDominio").textContent = liberado ? "Remover acesso deste domínio" : "Liberar este domínio";
      $("#btnDominio").className = liberado ? "btn perigo" : "btn primario";
      $("#btnDominio").dataset.liberado = liberado ? "1" : "0";
    }
  }
}

async function atualizar() {
  const res = await ext.runtime.sendMessage({ tipo: "obter_estado" });
  render(res);
}

$("#btnConectar").addEventListener("click", async () => {
  $("#btnConectar").disabled = true;
  $("#btnConectar").textContent = "Conectando…";
  render(await ext.runtime.sendMessage({ tipo: "conectar_auto" }));
  $("#btnConectar").disabled = false;
  $("#btnConectar").textContent = "Conectar";
});

$("#btnParear").addEventListener("click", async () => {
  const codigo = $("#inpCodigo").value.trim();
  if (!codigo) return;
  $("#btnParear").disabled = true;
  await ext.runtime.sendMessage({ tipo: "parear", codigo });
  $("#btnParear").disabled = false;
  await atualizar().then(async () => {
  if (!ultimoEstado?.conectado) render(await ext.runtime.sendMessage({ tipo: "procurar_hub" }).then(async (r) => ({ ...r, abaAtual: (await ext.runtime.sendMessage({ tipo: "obter_estado" })).abaAtual })));
});
});

$("#inpCodigo").addEventListener("keydown", (ev) => {
  if (ev.key === "Enter") $("#btnParear").click();
});

$("#btnDominio").addEventListener("click", async () => {
  if (!dominioAtual) return;
  const jaLiberado = $("#btnDominio").dataset.liberado === "1";
  await ext.runtime.sendMessage({ tipo: jaLiberado ? "remover_dominio" : "liberar_dominio", dominio: dominioAtual });
  await atualizar().then(async () => {
  if (!ultimoEstado?.conectado) render(await ext.runtime.sendMessage({ tipo: "procurar_hub" }).then(async (r) => ({ ...r, abaAtual: (await ext.runtime.sendMessage({ tipo: "obter_estado" })).abaAtual })));
});
});

$("#btnPausa").addEventListener("click", async () => {
  await ext.runtime.sendMessage({ tipo: "pausar", pausado: !ultimoEstado?.pausado });
  await atualizar().then(async () => {
  if (!ultimoEstado?.conectado) render(await ext.runtime.sendMessage({ tipo: "procurar_hub" }).then(async (r) => ({ ...r, abaAtual: (await ext.runtime.sendMessage({ tipo: "obter_estado" })).abaAtual })));
});
});

$("#btnOpcoes").addEventListener("click", () => ext.runtime.openOptionsPage());

atualizar().then(async () => {
  if (!ultimoEstado?.conectado) render(await ext.runtime.sendMessage({ tipo: "procurar_hub" }).then(async (r) => ({ ...r, abaAtual: (await ext.runtime.sendMessage({ tipo: "obter_estado" })).abaAtual })));
});
