const ext = globalThis.ktnBrowser;
const $ = (s) => document.querySelector(s);

function mostrar(st) {
  if (!st) return;
  $("#txtStatus").textContent = st.conectado
    ? "✅ Conectado. Pode fechar esta página: a extensão reconecta sozinha."
    : st.autoAutorizado
      ? "Conexão automática ligada. Assim que o KTN Bridge (ou o KTN Office) for aberto, conecta sozinho."
      : st.hubEncontrado ? "✅ KTN Bridge encontrado neste PC." : "KTN Bridge ainda não está aberto neste PC. Você já pode autorizar: ele conecta assim que abrir.";
  $("#btnConectar").textContent = st.conectado ? "Conectado" : "Conectar automaticamente";
  $("#btnConectar").disabled = !!st.conectado;
}

async function carregar() {
  const res = await ext.runtime.sendMessage({ tipo: "obter_estado" });
  if (res?.estado?.porta) $("#porta").value = String(res.estado.porta);
  mostrar((await ext.runtime.sendMessage({ tipo: "procurar_hub" }))?.estado ?? res?.estado);
}

$("#btnConectar").addEventListener("click", async () => {
  $("#btnConectar").disabled = true;
  mostrar((await ext.runtime.sendMessage({ tipo: "conectar_auto" }))?.estado);
});
setInterval(async () => mostrar((await ext.runtime.sendMessage({ tipo: "obter_estado" }))?.estado), 2000);

$("#btnSalvar").addEventListener("click", async () => {
  const porta = Number($("#porta").value);
  await ext.runtime.sendMessage({ tipo: "salvar_porta", porta });
  $("#msg").textContent = `Salvo! Conectando em ws://127.0.0.1:${porta}/ws`;
});

$("#btnDesparear").addEventListener("click", async () => {
  await ext.runtime.sendMessage({ tipo: "desparear" });
  $("#msg").textContent = "Desconectado. Clique em Conectar automaticamente para ligar de novo.";
  mostrar((await ext.runtime.sendMessage({ tipo: "obter_estado" }))?.estado);
});

carregar();
