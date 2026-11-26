import http from "node:http";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Request, Response } from "express";
import { criarServidorMcp } from "./mcp.js";
import { PonteNavegador } from "./ponte.js";
import { montarRestEPainel } from "./rest.js";
import { SegurancaBridge } from "./seguranca.js";

export interface ServidorBridge {
  servidor: http.Server;
  porta: number;
  ponte: PonteNavegador;
  seguranca: SegurancaBridge;
  fechar: () => Promise<void>;
}

export function criarAppBridge(opcoes: { porta?: number; arquivoConfig?: string } = {}) {
  const porta = opcoes.porta ?? Number(process.env.KTN_BRIDGE_PORT ?? 7788);
  const seguranca = new SegurancaBridge(opcoes.arquivoConfig);
  const ponte = new PonteNavegador(seguranca);

  // Escuta só em 127.0.0.1 com proteção contra DNS rebinding do MCP SDK.
  const app = createMcpExpressApp();

  // MCP Streamable HTTP (modo sem sessão, compatível com Claude Code, Antigravity, Gemini CLI, Codex, KTN Office...)
  app.post("/mcp", async (req: Request, res: Response) => {
    const agente = String(req.query.agent ?? "mcp").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 32) || "mcp";
    const server = criarServidorMcp(ponte, agente);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      transport.close();
      server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Erro interno no MCP do KTN Bridge" }, id: null });
      }
    }
  });

  const metodoNaoPermitido = (_req: Request, res: Response) => {
    res.status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Método não permitido" }, id: null });
  };
  app.get("/mcp", metodoNaoPermitido);
  app.delete("/mcp", metodoNaoPermitido);

  montarRestEPainel(app, ponte, porta);
  return { app, ponte, seguranca, porta };
}

export async function iniciarBridge(opcoes: { porta?: number; arquivoConfig?: string } = {}): Promise<ServidorBridge> {
  const { app, ponte, seguranca, porta } = criarAppBridge(opcoes);
  const servidor = http.createServer(app);
  ponte.anexarServidor(servidor);

  await new Promise<void>((resolve) => {
    servidor.listen(porta, "127.0.0.1", () => resolve());
  });
  const addr = servidor.address();
  const portaReal = typeof addr === "object" && addr ? addr.port : porta;

  return {
    servidor,
    porta: portaReal,
    ponte,
    seguranca,
    fechar: () =>
      new Promise<void>((resolve) => {
        ponte.fechar();
        servidor.close(() => resolve());
      }),
  };
}

// Executa quando rodado diretamente (`npm start` / `node dist/index.js`)
const ehPrincipal = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop() || "");
if (ehPrincipal) {
  iniciarBridge().then(({ porta, seguranca }) => {
    console.log(`\n🦊 KTN Bridge rodando em http://127.0.0.1:${porta}`);
    console.log(`   Painel local : http://127.0.0.1:${porta}/`);
    console.log(`   MCP          : http://127.0.0.1:${porta}/mcp?agent=ia`);
    console.log(`   REST API     : http://127.0.0.1:${porta}/api/v1/status`);
    console.log(`   Guia (llms)  : http://127.0.0.1:${porta}/llms.txt`);
    console.log(`   WebSocket    : ws://127.0.0.1:${porta}/ws`);
    console.log(`   Pareamento   : ${seguranca.codigoPareamento()}\n`);
  });
}
