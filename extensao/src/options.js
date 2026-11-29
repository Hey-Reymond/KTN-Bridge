const ext = globalThis.ktnBrowser;
const $ = (s) => document.querySelector(s);

async function carregar() {
  const res = await ext.runtime.sendMessage({ tipo: "obter_estado" });
  if (res?.estado?.porta) $("#porta").value = String(res.estado.porta);
}

$("#btnSalvar").addEventListener("click", async () => {
  const porta = Number($("#porta").value);
  await ext.runtime.sendMessage({ tipo: "salvar_porta", porta });
  $("#msg").textContent = `Salvo! Conectando em ws://127.0.0.1:${porta}/ws`;
});

$("#btnDesparear").addEventListener("click", async () => {
  await ext.runtime.sendMessage({ tipo: "desparear" });
  $("#msg").textContent = "Desligado. Para ligar de novo, clique no ícone do KTN Bridge → Ligar de novo.";
});

carregar();
