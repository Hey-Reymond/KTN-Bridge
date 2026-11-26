import { conectarCliente, snippetsConexao, type AlvoConexao } from "./conectar.js";

const ALVOS: AlvoConexao[] = ["claude-code", "antigravity", "gemini-cli", "codex", "claude-desktop", "ktn-office"];
const alvo = process.argv[2] as AlvoConexao | undefined;

if (!alvo || !ALVOS.includes(alvo)) {
  console.log("Uso: npm run conectar -- <alvo>\n");
  console.log("Alvos disponíveis:", ALVOS.join(", "));
  console.log("\nURLs locais do KTN Bridge:");
  console.log(JSON.stringify(snippetsConexao(), null, 2));
  process.exit(alvo ? 1 : 0);
}

try {
  console.log(conectarCliente(alvo));
} catch (e) {
  console.error("Erro ao conectar:", e instanceof Error ? e.message : e);
  process.exit(1);
}
