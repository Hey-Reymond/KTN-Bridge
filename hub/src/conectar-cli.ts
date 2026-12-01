import { conectarCliente, conectarTodas, detectarIas, snippetsConexao, type AlvoConexao } from "./conectar.js";

const ALVOS: AlvoConexao[] = ["claude-code", "claude-desktop", "codex", "copilot", "antigravity", "cursor", "vscode", "windsurf", "ktn-office"];
const alvo = process.argv[2] as AlvoConexao | "todas" | undefined;

if (!alvo || alvo === "todas") {
  const achadas = detectarIas();
  console.log(achadas.length ? `IAs encontradas: ${achadas.join(", ")}\n` : "Nenhuma IA encontrada neste PC (Claude, ChatGPT/Codex, GitHub Copilot, Antigravity).");
  for (const linha of conectarTodas()) console.log(linha);
  console.log("\nPronto. Agora é só pedir para a IA usar o navegador: ela liga o KTN Bridge sozinha.");
  process.exit(0);
}
if (!ALVOS.includes(alvo)) {
  console.log("Uso: npm run conectar [-- <alvo>]\nAlvos:", ALVOS.join(", "));
  console.log(JSON.stringify(snippetsConexao(), null, 2));
  process.exit(1);
}
try {
  console.log(conectarCliente(alvo));
} catch (e) {
  console.error("Erro ao conectar:", e instanceof Error ? e.message : e);
  process.exit(1);
}
