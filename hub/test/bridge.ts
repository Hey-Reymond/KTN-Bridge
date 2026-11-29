/** Teste ponta a ponta do KTN Bridge: pareamento WS, segurança (bancos, domínios, pausa, confirmação), MCP e REST. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import WebSocket from "ws";
import { iniciarBridge } from "../src/index.js";

const tmp = mkdtempSync(path.join(tmpdir(), "ktn-bridge-test-"));
const cfgArq = path.join(tmp, "config.json");
const srv = await iniciarBridge({ porta: 0, arquivoConfig: cfgArq });
// Padrão novo: tudo liberado (menos protegidos) e sem confirmação. Este teste cobre o modo restrito.
assert.equal(srv.seguranca.config().liberarTodos, true);
assert.equal(srv.seguranca.config().confirmarEscrita, false);
assert.equal(srv.seguranca.avaliarUrl("https://app.nubank.com.br").permitido, false, "bancos continuam protegidos");
assert.equal(srv.seguranca.avaliarUrl("https://example.com").permitido, true, "outros sites liberados por padrão");
srv.seguranca.definirLiberarTodos(false);
srv.seguranca.definirConfirmarEscrita(true);
const BASE = `http://127.0.0.1:${srv.porta}`;
const WS_URL = `ws://127.0.0.1:${srv.porta}/ws`;

async function reqJson(rota: string, corpo?: unknown, headers: Record<string, string> = {}) {
  const r = await fetch(BASE + rota, {
    method: corpo === undefined ? "GET" : "POST",
    headers: { ...(corpo !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  return { status: r.status, body: await r.json() };
}

function conectarExtensaoSimulada(ola: Record<string, unknown>, origin?: string) {
  return new Promise<{ ws: WebSocket; primeira: any; codigoFechamento?: number }>((resolve) => {
    const ws = new WebSocket(WS_URL, origin ? { origin } : undefined);
    let resolvido = false;
    ws.on("open", () => ws.send(JSON.stringify({ tipo: "ola", navegador: "firefox", versao: "133.0", ...ola })));
    ws.on("message", (d) => {
      const msg = JSON.parse(String(d));
      if (!resolvido) {
        resolvido = true;
        resolve({ ws, primeira: msg });
        return;
      }
      if (msg.tipo === "comando") {
        // Simula respostas da extensão do Firefox
        if (msg.acao === "listar_abas") {
          ws.send(JSON.stringify({
            tipo: "resposta",
            id: msg.id,
            ok: true,
            resultado: [
              { id: 10, titulo: "Example Domain", url: "https://example.com/docs", ativa: true },
              { id: 20, titulo: "Nubank - Conta", url: "https://app.nubank.com.br/saldo?token=segredo", ativa: false },
            ],
          }));
        } else if (msg.acao === "ler_pagina") {
          ws.send(JSON.stringify({
            tipo: "resposta",
            id: msg.id,
            ok: true,
            resultado: {
              titulo: "Example Domain",
              url: "https://example.com/docs",
              texto: "Conteúdo de teste do Firefox",
              elementos: [{ ref: "e1", tag: "button", texto: "Enviar" }],
            },
          }));
        } else if (msg.acao === "clicar") {
          ws.send(JSON.stringify({ tipo: "resposta", id: msg.id, ok: true, resultado: { ok: true, elemento: "Enviar" } }));
        } else {
          ws.send(JSON.stringify({ tipo: "resposta", id: msg.id, ok: true, resultado: { acao: msg.acao, params: msg.params } }));
        }
      }
    });
    ws.on("close", (code) => {
      if (!resolvido) {
        resolvido = true;
        resolve({ ws, primeira: null, codigoFechamento: code });
      }
    });
  });
}

let wsFirefox: WebSocket | null = null;
try {
  // 1. Código errado deve ser rejeitado
  const errado = await conectarExtensaoSimulada({ codigo: "000-000" });
  assert.equal(errado.primeira?.tipo, "erro");
  errado.ws.close();

  // 2. Código válido pareia e devolve token persistente
  const codigo = srv.seguranca.codigoPareamento();
  const pareado = await conectarExtensaoSimulada({ codigo });
  assert.equal(pareado.primeira?.tipo, "pareado");
  assert.ok(typeof pareado.primeira.token === "string" && pareado.primeira.token.length >= 32);
  wsFirefox = pareado.ws;

  // 2b. Conexão automática (sem código): só para extensão de navegador, e só se estiver ligada no painel
  const semOrigem = await conectarExtensaoSimulada({ automatico: true });
  assert.equal(semOrigem.primeira?.tipo, "erro", "script local sem origem de extensão precisa de código");
  semOrigem.ws.close();
  const auto = await conectarExtensaoSimulada({ automatico: true }, "moz-extension://4b1c2d3e-aaaa-bbbb-cccc-1234567890ab");
  assert.equal(auto.primeira?.tipo, "pareado");
  assert.ok(auto.primeira.token.length >= 32);
  auto.ws.close();
  const autoChrome = await conectarExtensaoSimulada({ automatico: true }, "chrome-extension://abcdefghijklmnopabcdefghijklmnop");
  assert.equal(autoChrome.primeira?.tipo, "pareado");
  autoChrome.ws.close();
  const site = await conectarExtensaoSimulada({ automatico: true }, "https://site-malicioso.com");
  assert.equal(site.primeira, null, "páginas da web são recusadas pela origem");
  const desl = await reqJson("/painel/pareamento-automatico", { ligado: false }, { "X-KTN-Bridge": "1" });
  assert.equal(desl.status, 200);
  const recusado = await conectarExtensaoSimulada({ automatico: true }, "moz-extension://4b1c2d3e-aaaa-bbbb-cccc-1234567890ab");
  assert.match(recusado.primeira?.mensagem ?? "", /automática está desligada/);
  recusado.ws.close();
  await reqJson("/painel/pareamento-automatico", { ligado: true }, { "X-KTN-Bridge": "1" });

  // 3. Bancos bloqueados por padrão (não permite liberar)
  const tentarBanco = await reqJson("/painel/dominio/liberar", { dominio: "nubank.com.br" }, { "X-KTN-Bridge": "1" });
  assert.equal(tentarBanco.status, 403);
  assert.match(tentarBanco.body.erro, /proteção|bloqueado/i);

  // 4. Listar abas via REST mascara aba de banco e mostra example.com como ainda não liberado
  const abasRes = await reqJson("/api/v1/abas");
  assert.equal(abasRes.status, 200);
  assert.equal(abasRes.body.navegador, "firefox");
  const abaBanco = abasRes.body.abas.find((a: any) => a.id === 20);
  assert.equal(abaBanco.titulo, "[Página protegida]");
  assert.doesNotMatch(abaBanco.url, /segredo/);
  assert.equal(abaBanco.bloqueadoPadrao, true);

  // 5. Ler aba antes de liberar domínio é bloqueado
  const lerBloq = await reqJson("/api/v1/ler", { abaId: 10 });
  assert.equal(lerBloq.status, 403);
  assert.match(lerBloq.body.erro, /não foi liberado/i);

  // 6. Liberar example.com e testar leitura via REST + MCP Client!
  const lib = await reqJson("/painel/dominio/liberar", { dominio: "example.com" }, { "X-KTN-Bridge": "1" });
  assert.equal(lib.status, 200);

  const lerRest = await reqJson("/api/v1/ler", { abaId: 10 }, { "X-Agent": "script-teste" });
  assert.equal(lerRest.status, 200);
  assert.equal(lerRest.body.titulo, "Example Domain");
  assert.equal(lerRest.body.elementos[0].ref, "e1");

  // 7. Conectar um cliente MCP real e conferir instruções + ferramentas + chamada ler_pagina
  const mcpClient = new Client({ name: "teste-mcp", version: "1.0.0" });
  await mcpClient.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp?agent=claude`)));
  const listaTools = await mcpClient.listTools();
  assert.ok(listaTools.tools.some((t) => t.name === "ler_pagina"));
  assert.ok(listaTools.tools.some((t) => t.name === "screenshot"));
  const resMcp = await mcpClient.callTool({ name: "ler_pagina", arguments: { abaId: 10 } });
  const txtMcp = (resMcp.content as any[])[0].text;
  assert.match(txtMcp, /Conteúdo de teste do Firefox/);
  await mcpClient.close();

  // 8. Confirmação obrigatória em ação de escrita (clicar)
  const cliqueProm = reqJson("/api/v1/clicar", { abaId: 10, ref: "e1" }, { "X-Agent": "claude" });
  await new Promise((r) => setTimeout(r, 80));
  const pendentes = srv.seguranca.confirmacoesPendentes();
  assert.equal(pendentes.length, 1);
  assert.equal(pendentes[0].dominio, "example.com");
  await reqJson("/painel/confirmacao/responder", { id: pendentes[0].id, permitir: true }, { "X-KTN-Bridge": "1" });
  const cliqueRes = await cliqueProm;
  assert.equal(cliqueRes.status, 200);
  assert.equal(cliqueRes.body.ok, true);

  // 9. Pausa instantânea bloqueia tudo imediatamente
  await reqJson("/painel/pausa", { pausado: true }, { "X-KTN-Bridge": "1" });
  const pausadoRes = await reqJson("/api/v1/ler", { abaId: 10 });
  assert.equal(pausadoRes.status, 403);
  assert.match(pausadoRes.body.erro, /PAUSADO/);

  // 10. Endpoints de descoberta para IAs (/openapi.json e /llms.txt)
  const openapi = await reqJson("/openapi.json");
  assert.equal(openapi.body.openapi, "3.1.0");
  const llms = await fetch(`${BASE}/llms.txt`).then((r) => r.text());
  assert.match(llms, /KTN Bridge/);
  assert.match(llms, /ler_pagina/);

  console.log("OK: KTN Bridge (pareamento WS Firefox, bloqueio de bancos, domínios, confirmação, pausa, MCP e REST).");
} finally {
  try { wsFirefox?.close(); } catch { /* ignora */ }
  await srv.fechar();
  rmSync(tmp, { recursive: true, force: true });
}
