import express, { type Express, type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { conectarCliente, snippetsConexao, type AlvoConexao } from "./conectar.js";
import { INSTRUCOES_BRIDGE } from "./mcp.js";
import type { PonteNavegador } from "./ponte.js";
import { DOMINIOS_BLOQUEADOS_PADRAO } from "./seguranca.js";

const PUBLICO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");

function gerarOpenApi(porta: number) {
  return {
    openapi: "3.1.0",
    info: {
      title: "KTN Bridge API",
      version: "0.1.0",
      description:
        "API REST local do KTN Bridge para controlar abas, ler páginas, clicar, preencher formulários, executar JavaScript e tirar prints no Firefox (e Chromium) já logado do usuário.",
    },
    servers: [{ url: `http://127.0.0.1:${porta}` }],
    paths: {
      "/api/v1/status": { get: { summary: "Status do hub e navegadores conectados" } },
      "/api/v1/abas": { get: { summary: "Listar abas abertas e quais domínios estão liberados" } },
      "/api/v1/abrir": { post: { summary: "Abrir nova aba em domínio liberado (body: { url, ativa? })" } },
      "/api/v1/ativar": { post: { summary: "Ativar aba pelo ID (body: { abaId })" } },
      "/api/v1/fechar": { post: { summary: "Fechar aba (pede confirmação) (body: { abaId? })" } },
      "/api/v1/navegar": { post: { summary: "Navegar aba para nova URL em domínio liberado (body: { url, abaId? })" } },
      "/api/v1/ler": { post: { summary: "Ler mapa estruturado da página com refs e1, e2... (body: { abaId?, maxElementos?, maxTexto? })" } },
      "/api/v1/extrair": { post: { summary: "Extrair texto ou HTML da página/seletor (body: { abaId?, seletor?, formato?, maxCaracteres? })" } },
      "/api/v1/clicar": { post: { summary: "Clicar em elemento por ref ou seletor (pede confirmação) (body: { ref?, seletor?, abaId? })" } },
      "/api/v1/digitar": { post: { summary: "Digitar em campo por ref ou seletor (pede confirmação) (body: { ref?, seletor?, texto, limparAntes?, pressionarEnter?, abaId? })" } },
      "/api/v1/enviar": { post: { summary: "Enviar formulário (pede confirmação) (body: { ref?, seletor?, abaId? })" } },
      "/api/v1/rolar": { post: { summary: "Rolar página (body: { direcao?, pixels?, ref?, abaId? })" } },
      "/api/v1/js": { post: { summary: "Executar JavaScript na página (pede confirmação) (body: { codigo, abaId? })" } },
      "/api/v1/screenshot": { post: { summary: "Capturar screenshot PNG (base64 dataUrl) da aba ativa (body: { abaId? })" } },
    },
  };
}

function gerarLlmsTxt(porta: number): string {
  return `# KTN Bridge (http://127.0.0.1:${porta})

${INSTRUCOES_BRIDGE}

## Endpoints
- MCP (Streamable HTTP): http://127.0.0.1:${porta}/mcp?agent=<seu_nome>
- REST API: http://127.0.0.1:${porta}/api/v1/*
- OpenAPI 3.1: http://127.0.0.1:${porta}/openapi.json
- Painel local: http://127.0.0.1:${porta}/

## Exemplo rápido via REST (curl)
curl http://127.0.0.1:${porta}/api/v1/abas
curl -X POST http://127.0.0.1:${porta}/api/v1/ler -H "Content-Type: application/json" -H "X-Agent: meu-script" -d '{}'
`;
}

export function montarRestEPainel(app: Express, ponte: PonteNavegador, porta: number) {
  app.use(express.static(PUBLICO));
  app.use(express.json({ limit: "25mb" }));

  const tentar =
    (fn: (req: Request, res: Response) => Promise<unknown> | unknown) => async (req: Request, res: Response) => {
      try {
        res.json((await fn(req, res)) ?? { ok: true });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const status = /negada|bloqueado|não foi liberado|protegido|PAUSADO/i.test(msg) ? 403 : 400;
        res.status(status).json({ erro: msg });
      }
    };

  const agenteDe = (req: Request) => String(req.get("X-Agent") || req.query.agent || "rest").trim().slice(0, 40) || "rest";

  // ---------- Descoberta para IAs e scripts ----------
  app.get("/openapi.json", (_req, res) => res.json(gerarOpenApi(porta)));
  app.get("/llms.txt", (_req, res) => {
    res.type("text/plain; charset=utf-8").send(gerarLlmsTxt(porta));
  });

  // ---------- REST API v1 (/api/v1/*) ----------
  const v1 = express.Router();
  v1.get("/status", (_req, res) => {
    const cfg = ponte.seguranca.config();
    res.json({
      ok: true,
      nome: "KTN Bridge",
      versao: "0.2.0",
      pausado: cfg.pausado,
      confirmarEscrita: cfg.confirmarEscrita,
      dominiosLiberados: cfg.dominiosLiberados,
      navegadores: ponte.navegadoresConectados(),
    });
  });

  v1.get("/abas", tentar((req) => ponte.executar(agenteDe(req), "listar_abas", { navegador: req.query.navegador })));
  v1.post("/abrir", tentar((req) => ponte.executar(agenteDe(req), "abrir_aba", req.body ?? {})));
  v1.post("/ativar", tentar((req) => ponte.executar(agenteDe(req), "ativar_aba", req.body ?? {})));
  v1.post("/fechar", tentar((req) => ponte.executar(agenteDe(req), "fechar_aba", req.body ?? {})));
  v1.post("/navegar", tentar((req) => ponte.executar(agenteDe(req), "navegar", req.body ?? {})));
  v1.post("/ler", tentar((req) => ponte.executar(agenteDe(req), "ler_pagina", req.body ?? {})));
  v1.post("/extrair", tentar((req) => ponte.executar(agenteDe(req), "extrair_texto", req.body ?? {})));
  v1.post("/clicar", tentar((req) => ponte.executar(agenteDe(req), "clicar", req.body ?? {})));
  v1.post("/digitar", tentar((req) => ponte.executar(agenteDe(req), "digitar", req.body ?? {})));
  v1.post("/enviar", tentar((req) => ponte.executar(agenteDe(req), "enviar_formulario", req.body ?? {})));
  v1.post("/rolar", tentar((req) => ponte.executar(agenteDe(req), "rolar_pagina", req.body ?? {})));
  v1.post("/js", tentar((req) => ponte.executar(agenteDe(req), "executar_js", req.body ?? {})));
  v1.post("/screenshot", tentar((req) => ponte.executar(agenteDe(req), "screenshot", req.body ?? {})));
  app.use("/api/v1", v1);

  // ---------- Painel local (/painel/*, protegido contra CSRF por cabeçalho customizado) ----------
  const protegido = (req: Request, res: Response, next: NextFunction) => {
    if (req.get("X-KTN-Bridge") !== "1") {
      res.status(403).json({ erro: "Use o painel local do KTN Bridge." });
      return;
    }
    next();
  };

  const painel = express.Router();
  painel.get(
    "/estado",
    tentar(() => {
      const cfg = ponte.seguranca.config();
      return {
        codigoPareamento: ponte.seguranca.codigoPareamento(),
        pausado: cfg.pausado,
        confirmarEscrita: cfg.confirmarEscrita,
        pareamentoAutomatico: cfg.pareamentoAutomatico,
        liberarTodos: cfg.liberarTodos,
        dominiosLiberados: cfg.dominiosLiberados,
        dominiosBloqueados: cfg.dominiosBloqueados,
        dominiosProtegidosQtd: DOMINIOS_BLOQUEADOS_PADRAO.length,
        navegadores: ponte.navegadoresConectados(),
        pareadosQtd: cfg.tokensPareados.length,
        pendentes: ponte.seguranca.confirmacoesPendentes(),
        logs: ponte.seguranca.listarLogs(80),
        conexao: snippetsConexao(porta),
      };
    }),
  );

  painel.post("/codigo-novo", protegido, tentar(() => ({ codigoPareamento: ponte.seguranca.novoCodigoPareamento() })));
  painel.post(
    "/pausa",
    protegido,
    tentar((req) => {
      ponte.seguranca.definirPausa(!!req.body?.pausado);
      ponte.difundirEstado();
    }),
  );
  painel.post("/liberar-todos", protegido, tentar((req) => { ponte.seguranca.definirLiberarTodos(!!req.body?.ligado); ponte.difundirEstado(); }));
  painel.post("/pareamento-automatico", protegido, tentar((req) => ponte.seguranca.definirPareamentoAutomatico(!!req.body?.ligado)));
  painel.post(
    "/confirmar-escrita",
    protegido,
    tentar((req) => {
      ponte.seguranca.definirConfirmarEscrita(!!req.body?.confirmar);
      ponte.difundirEstado();
    }),
  );
  painel.post(
    "/dominio/liberar",
    protegido,
    tentar((req) => {
      const dom = ponte.seguranca.liberarDominio(String(req.body?.dominio ?? ""));
      ponte.difundirEstado();
      return { dominio: dom };
    }),
  );
  painel.post(
    "/dominio/remover",
    protegido,
    tentar((req) => {
      ponte.seguranca.removerDominio(String(req.body?.dominio ?? ""));
      ponte.difundirEstado();
    }),
  );
  painel.post(
    "/dominio/bloquear",
    protegido,
    tentar((req) => {
      const dom = ponte.seguranca.bloquearDominio(String(req.body?.dominio ?? ""));
      ponte.difundirEstado();
      return { dominio: dom };
    }),
  );
  painel.post(
    "/confirmacao/responder",
    protegido,
    tentar((req) => {
      const ok = ponte.seguranca.responderConfirmacao(String(req.body?.id ?? ""), !!req.body?.permitir);
      if (!ok) throw new Error("Pedido não encontrado ou já expirou.");
    }),
  );
  painel.post(
    "/revogar",
    protegido,
    tentar(() => {
      ponte.seguranca.revogarTokens();
      ponte.desconectarTodos();
      return { codigoPareamento: ponte.seguranca.codigoPareamento() };
    }),
  );
  painel.post(
    "/conectar",
    protegido,
    tentar((req) => {
      const alvo = String(req.body?.alvo ?? "") as AlvoConexao;
      const validos: AlvoConexao[] = ["claude-code", "claude-desktop", "codex", "copilot", "antigravity", "cursor", "vscode", "windsurf", "ktn-office"];
      if (!validos.includes(alvo)) throw new Error("Alvo de conexão inválido.");
      return { mensagem: conectarCliente(alvo, porta) };
    }),
  );

  app.use("/painel", painel);
}
