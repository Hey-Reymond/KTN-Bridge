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
