/**
 * Ponto de entrada que as IAs abrem sozinhas (MCP via stdio): ninguém precisa "ligar o hub".
 * - Se o hub já está rodando em 127.0.0.1 (outra IA abriu antes), vira um repasse para ele.
 * - Se não está, liga o hub aqui mesmo (WebSocket da extensão + MCP HTTP + REST) e repassa para ele.
 * - Se a IA dona do hub fechar, a próxima chamada liga o hub de novo aqui.
 * Nada é escrito no stdout além do protocolo MCP (logs vão para o stderr).
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { iniciarBridge } from "./index.js";
import { INSTRUCOES_BRIDGE } from "./mcp.js";

const porta = Number(process.env.KTN_BRIDGE_PORT ?? 7788);
const agente = (() => {
  const i = process.argv.indexOf("--agente");
  const nome = i >= 0 ? process.argv[i + 1] : process.env.KTN_BRIDGE_AGENTE;
  return String(nome || "ia").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 32) || "ia";
})();
const log = (...a: unknown[]) => console.error("[ktn-bridge]", ...a);

async function hubNoAr(): Promise<boolean> {
  try {
    const r = await fetch(`http://127.0.0.1:${porta}/api/v1/status`, { signal: AbortSignal.timeout(1200) });
    return r.ok && (await r.json())?.nome === "KTN Bridge";
  } catch {
    return false;
  }
}

/** Garante um hub rodando: usa o que existe ou liga um neste processo. */
async function garantirHub() {
  if (await hubNoAr()) return;
  try {
    await iniciarBridge({ porta });
    log(`hub ligado por ${agente} em 127.0.0.1:${porta}; a extensão do navegador conecta sozinha.`);
  } catch (e) {
    // Outra IA ligou ao mesmo tempo (porta ocupada): usa o dela.
    if (!(await hubNoAr())) throw e;
  }
}

let cliente: Client | null = null;
async function conectar(): Promise<Client> {
  if (cliente) return cliente;
  await garantirHub();
  const c = new Client({ name: `ktn-bridge-stdio-${agente}`, version: "0.2.0" });
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${porta}/mcp?agent=${agente}`)));
  cliente = c;
  return c;
}

/** Repassa a chamada; se o hub caiu (a IA que o ligou fechou), liga de novo e tenta mais uma vez. */
async function comHub<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  try {
    return await fn(await conectar());
  } catch (e) {
    cliente?.close().catch(() => {});
    cliente = null;
    if (await hubNoAr()) throw e; // o erro veio da ferramenta, não da conexão
    return await fn(await conectar());
  }
}

const servidor = new Server({ name: "ktn-bridge", version: "0.2.0" }, { capabilities: { tools: {} }, instructions: INSTRUCOES_BRIDGE });
servidor.setRequestHandler(ListToolsRequestSchema, async () => comHub((c) => c.listTools()));
servidor.setRequestHandler(CallToolRequestSchema, async (req) =>
  comHub((c) => c.callTool({ name: req.params.name, arguments: req.params.arguments ?? {} })) as never,
);

await garantirHub().catch((e) => log("não consegui ligar o hub agora:", e instanceof Error ? e.message : e));
await servidor.connect(new StdioServerTransport());
