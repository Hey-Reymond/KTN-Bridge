/** As IAs abrem o KTN Bridge sozinhas (stdio): a 1ª liga o hub, a 2ª repassa, e se a 1ª fechar a 2ª religa. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const tmp = mkdtempSync(path.join(tmpdir(), "ktn-bridge-stdio-"));
const porta = String(20000 + Math.floor(Math.random() * 20000));
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = { ...process.env, KTN_BRIDGE_PORT: porta, KTN_BRIDGE_CONFIG: path.join(tmp, "c.json") } as Record<string, string>;
const abrir = async (agente: string) => {
  const c = new Client({ name: agente, version: "1" });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", "tsx", path.join(raiz, "src", "stdio.ts"), "--agente", agente], env, cwd: raiz, stderr: "ignore" }));
  return c;
};
const status = () => fetch(`http://127.0.0.1:${porta}/api/v1/status`).then((r) => r.ok).catch(() => false);

const a = await abrir("claude");
const b = await abrir("codex");
try {
  assert.equal(await status(), true, "a primeira IA ligou o hub");
  const ta = await a.listTools();
  const tb = await b.listTools();
  assert.ok(ta.tools.some((t) => t.name === "listar_abas"), "ferramentas do navegador");
  assert.equal(ta.tools.length, tb.tools.length, "as duas veem o mesmo hub");
  assert.match(a.getInstructions() ?? "", /KTN Bridge/, "a IA recebe o guia de uso sozinha");
  const r = await b.callTool({ name: "listar_abas", arguments: {} });
  assert.match(JSON.stringify(r), /Nenhum navegador conectado/, "sem extensão: explica o que falta");
  await a.close(); // a dona do hub fecha
  await new Promise((r) => setTimeout(r, 500));
  const r2 = await b.callTool({ name: "listar_abas", arguments: {} });
  assert.match(JSON.stringify(r2), /Nenhum navegador conectado/, "a outra IA religou o hub e continuou");
  assert.equal(await status(), true);
  console.log("OK: stdio (IA liga o hub sozinha, outra repassa, religa se a primeira fechar, guia automático).");
} finally {
  await b.close().catch(() => {});
  rmSync(tmp, { recursive: true, force: true });
}

// Registro nas IAs: Codex/ChatGPT (TOML), Copilot e Antigravity (JSON), sem estragar o que já existe.
{
  const { mkdtempSync: md, readFileSync: ler, writeFileSync: gravar, mkdirSync: mk } = await import("node:fs");
  const casa = md(path.join(tmpdir(), "ktn-casa-"));
  const antigo = process.env.HOME;
  process.env.HOME = casa; process.env.USERPROFILE = casa;
  try {
    const { conectarCliente, gravarCodexToml } = await import("../src/conectar.js");
    mk(path.join(casa, ".codex"));
    gravar(path.join(casa, ".codex", "config.toml"), `model = "gpt"\n\n[mcp_servers.ktn-bridge]\ncommand = 'velho'\nargs = []\n\n[mcp_servers.office]\nurl = "http://127.0.0.1:7777/mcp"\n`);
    conectarCliente("codex");
    const toml = ler(path.join(casa, ".codex", "config.toml"), "utf8");
    assert.match(toml, /model = "gpt"/);
    assert.match(toml, /\[mcp_servers\.office\]/, "não apaga outros servidores");
    assert.equal(toml.match(/\[mcp_servers\.ktn-bridge\]/g)?.length, 1, "troca a seção antiga");
    assert.ok(!toml.includes("velho"));
    assert.match(toml, /args = \['.*stdio\.js', '--agente', 'codex'\]/);
    gravarCodexToml(path.join(casa, "w.toml"), { command: "C:\\Program Files\\nodejs\\node.exe", args: [] });
    assert.match(ler(path.join(casa, "w.toml"), "utf8"), /command = 'C:\\Program Files\\nodejs\\node\.exe'/, "barra do Windows sem escape");
    conectarCliente("copilot");
    const cp = JSON.parse(ler(path.join(casa, ".copilot", "mcp-config.json"), "utf8")).mcpServers["ktn-bridge"];
    assert.equal(cp.type, "local"); assert.deepEqual(cp.tools, ["*"]); assert.equal(cp.args.at(-1), "copilot");
    conectarCliente("antigravity");
    assert.equal(JSON.parse(ler(path.join(casa, ".gemini", "config", "mcp_config.json"), "utf8")).mcpServers["ktn-bridge"].args.at(-1), "antigravity");
    conectarCliente("cursor");
    assert.equal(JSON.parse(ler(path.join(casa, ".cursor", "mcp.json"), "utf8")).mcpServers["ktn-bridge"].args.at(-1), "cursor");
    conectarCliente("vscode");
    const vsArq = process.platform === "win32" ? path.join(process.env.APPDATA ?? "", "Code", "User", "mcp.json") : process.platform === "darwin" ? path.join(casa, "Library", "Application Support", "Code", "User", "mcp.json") : path.join(casa, ".config", "Code", "User", "mcp.json");
    if (process.platform !== "win32") assert.equal(JSON.parse(ler(vsArq, "utf8")).servers["ktn-bridge"].type, "stdio");
    console.log("OK: registro (Codex + ChatGPT, Copilot CLI + app, Antigravity CLI + app, Cursor, VS Code).");
  } finally {
    process.env.HOME = antigo; process.env.USERPROFILE = antigo;
  }
}
