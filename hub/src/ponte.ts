import crypto from "node:crypto";
import type { Server as HttpServer } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { ACOES_ESCRITA, extrairDominio, type SegurancaBridge } from "./seguranca.js";

export interface AbaInfo {
  id: number;
  titulo: string;
  url: string;
  ativa: boolean;
  janelaId?: number;
  liberado?: boolean;
  bloqueadoPadrao?: boolean;
}

export interface ClienteNavegador {
  id: string;
  navegador: string;
  versao?: string;
  conectadoEm: string;
  ws: WebSocket;
}

interface ChamadaPendente {
  resolver: (valor: unknown) => void;
  rejeitar: (erro: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Hub WebSocket que conecta a extensão do Firefox (e Chromium) ao servidor local.
 * Todas as chamadas do MCP e da API REST passam por aqui e pelas regras de segurança.
 */
export class PonteNavegador {
  private wss: WebSocketServer | null = null;
  private clientes = new Map<string, ClienteNavegador>();
  private pendentes = new Map<string, ChamadaPendente>();

  constructor(public readonly seguranca: SegurancaBridge) {}

  anexarServidor(servidor: HttpServer) {
    this.wss = new WebSocketServer({ server: servidor, path: "/ws" });
    this.wss.on("connection", (ws, req) => {
      const origem = req.headers.origin;
      // Aceita apenas extensões (moz-extension://, chrome-extension://) ou clientes locais sem Origin (testes/Node).
      if (origem && !/^(moz-extension|chrome-extension):\/\/|^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origem)) {
        ws.close(4003, "Origem não permitida");
        return;
      }
      this.gerenciarConexao(ws, !!origem && /^(moz-extension|chrome-extension):\/\//i.test(origem));
    });
  }

  private gerenciarConexao(ws: WebSocket, deExtensao = false) {
    let clienteId: string | null = null;
    const timeoutAuth = setTimeout(() => {
      if (!clienteId) ws.close(4008, "Tempo esgotado no pareamento");
    }, 10_000);
    timeoutAuth.unref();

    ws.on("message", (bruto) => {
      let msg: any;
      try {
        msg = JSON.parse(String(bruto));
      } catch {
        return;
      }

      // 1. Handshake inicial: pareamento com código de 6 dígitos ou reconexão com token salvo.
      if (!clienteId) {
        if (msg?.tipo !== "ola") {
          ws.send(JSON.stringify({ tipo: "erro", mensagem: "Envie mensagem 'ola' com código ou token." }));
          ws.close(4001, "Não autenticado");
          return;
        }
        const nav = String(msg.navegador || "firefox").slice(0, 40);
        const versao = typeof msg.versao === "string" ? msg.versao.slice(0, 30) : undefined;
        let novoToken: string | null = null;

        if (typeof msg.token === "string" && this.seguranca.validarToken(msg.token)) {
          // Reconexão autenticada
        } else if (msg.automatico === true && deExtensao && (novoToken = this.seguranca.parearAutomatico(nav, versao))) {
          // Extensão instalada no navegador e autorizada pelo usuário nela: conecta sem código.
        } else if (typeof msg.codigo === "string") {
          novoToken = this.seguranca.parearComCodigo(msg.codigo, nav, versao);
          if (!novoToken) {
            ws.send(JSON.stringify({ tipo: "erro", mensagem: "Código de pareamento inválido." }));
            ws.close(4001, "Código inválido");
            return;
          }
        } else {
          ws.send(JSON.stringify({ tipo: "erro", mensagem: msg.automatico ? "A conexão automática está desligada no painel do KTN Bridge. Use o código de pareamento." : "Informe o código de pareamento exibido no KTN Bridge." }));
          ws.close(4001, "Não pareado");
          return;
        }

        clearTimeout(timeoutAuth);
        clienteId = crypto.randomBytes(6).toString("hex");
        this.clientes.set(clienteId, {
          id: clienteId,
          navegador: nav,
          versao,
          conectadoEm: new Date().toISOString(),
          ws,
        });
        const cfg = this.seguranca.config();
        ws.send(
          JSON.stringify({
            tipo: novoToken ? "pareado" : "autenticado",
            ...(novoToken ? { token: novoToken } : {}),
            estado: {
              pausado: cfg.pausado,
              confirmarEscrita: cfg.confirmarEscrita,
              dominiosLiberados: cfg.dominiosLiberados,
              liberarTodos: cfg.liberarTodos,
            },
          }),
        );
        return;
      }

      // 2. Mensagens após autenticado
      if (msg?.tipo === "ping") {
        ws.send(JSON.stringify({ tipo: "pong" }));
        return;
      }
      if (msg?.tipo === "resposta" && typeof msg.id === "string") {
        const p = this.pendentes.get(msg.id);
        if (!p) return;
        clearTimeout(p.timer);
        this.pendentes.delete(msg.id);
        if (msg.ok) p.resolver(msg.resultado);
        else p.rejeitar(new Error(String(msg.erro || "Erro na extensão do navegador.")));
        return;
      }
      // Ações vindas do popup da extensão Firefox/Chromium (liberar domínio, pausar)
      if (msg?.tipo === "liberar_dominio" && typeof msg.dominio === "string") {
        try {
          this.seguranca.liberarDominio(msg.dominio);
          this.difundirEstado();
        } catch (e) {
          ws.send(JSON.stringify({ tipo: "aviso", erro: e instanceof Error ? e.message : String(e) }));
        }
        return;
      }
      if (msg?.tipo === "remover_dominio" && typeof msg.dominio === "string") {
        this.seguranca.removerDominio(msg.dominio);
        this.difundirEstado();
        return;
      }
      if (msg?.tipo === "pausar" && typeof msg.pausado === "boolean") {
        this.seguranca.definirPausa(msg.pausado);
        this.difundirEstado();
        return;
      }
    });

    ws.on("close", () => {
      clearTimeout(timeoutAuth);
      if (clienteId) this.clientes.delete(clienteId);
    });
  }

  /** Envia estado atualizado (pausa + domínios) para todas as extensões conectadas. */
  difundirEstado() {
    const cfg = this.seguranca.config();
    const payload = JSON.stringify({
      tipo: "estado",
      estado: {
        pausado: cfg.pausado,
        confirmarEscrita: cfg.confirmarEscrita,
        dominiosLiberados: cfg.dominiosLiberados,
              liberarTodos: cfg.liberarTodos,
      },
    });
    for (const c of this.clientes.values()) {
      if (c.ws.readyState === WebSocket.OPEN) c.ws.send(payload);
    }
  }

  desconectarTodos() {
    for (const c of this.clientes.values()) {
      try { c.ws.close(4000, "Desconectado pelo usuário"); } catch { /* ignora */ }
    }
    this.clientes.clear();
  }

  navegadoresConectados() {
    return [...this.clientes.values()].map(({ id, navegador, versao, conectadoEm }) => ({
      id,
      navegador,
      versao,
      conectadoEm,
    }));
  }

  private escolherCliente(preferido?: string): ClienteNavegador {
    const abertos = [...this.clientes.values()].filter((c) => c.ws.readyState === WebSocket.OPEN);
    if (!abertos.length) {
      throw new Error(
        "Nenhum navegador conectado ao KTN Bridge. Abra o Firefox com a extensão KTN Bridge instalada e pareie usando o código exibido no painel.",
      );
    }
    if (preferido) {
      const achado = abertos.find((c) => c.navegador.toLowerCase().includes(preferido.toLowerCase()));
      if (achado) return achado;
    }
    // Prioridade para Firefox quando houver mais de um navegador conectado.
    return abertos.find((c) => c.navegador.toLowerCase().includes("firefox")) ?? abertos[0];
  }

  private enviarRpc<T = unknown>(cliente: ClienteNavegador, acao: string, params: Record<string, unknown>, timeoutMs = 30_000): Promise<T> {
    const id = crypto.randomBytes(8).toString("hex");
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendentes.delete(id);
        reject(new Error(`Tempo esgotado aguardando o navegador (${acao}).`));
      }, timeoutMs);
      timer.unref();
      this.pendentes.set(id, {
        resolver: (v) => resolve(v as T),
        rejeitar: reject,
        timer,
      });
      cliente.ws.send(JSON.stringify({ tipo: "comando", id, acao, params }));
    });
  }

  private descreverAcao(acao: string, params: Record<string, unknown>): string {
    switch (acao) {
      case "clicar":
        return `Clicar em ${params.ref ? `[${params.ref}]` : params.seletor || "elemento"}`;
      case "digitar":
        return `Digitar em ${params.ref ? `[${params.ref}]` : params.seletor || "campo"} (${String(params.texto || "").length} caracteres)`;
      case "enviar_formulario":
        return `Enviar formulário ${params.ref ? `[${params.ref}]` : params.seletor || "ativo"}`;
      case "executar_js":
        return `Executar JavaScript: ${String(params.codigo || "").slice(0, 140)}`;
      case "fechar_aba":
        return `Fechar aba #${params.abaId ?? "ativa"}`;
      default:
        return acao;
    }
  }

  /**
   * Executa qualquer ação de controle do navegador aplicando TODAS as camadas de segurança:
   * pausa -> navegador conectado -> domínio liberado (e fora da lista de bancos) -> confirmação em escrita -> log.
   */
  async executar(agente: string, acao: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const quem = agente || "ia";
    if (this.seguranca.estaPausado()) {
      this.seguranca.registrarLog(quem, acao, "-", "bloqueado", "Bloqueado: KTN Bridge está em pausa.");
      throw new Error("O KTN Bridge está PAUSADO pelo usuário. Aguarde o usuário retomar no popup do Firefox ou no painel.");
    }

    const cliente = this.escolherCliente(typeof params.navegador === "string" ? params.navegador : undefined);

    // 1. Listar abas: retorna metadados, mas oculta query/caminho de domínios bloqueados (bancos/senhas).
    if (acao === "listar_abas") {
      const abas = await this.enviarRpc<AbaInfo[]>(cliente, "listar_abas", {});
      const tratadas = abas.map((a) => {
        const av = this.seguranca.avaliarUrl(a.url);
        const dom = av.dominio ?? extrairDominio(a.url)?.dominio ?? "";
        return {
          id: a.id,
          titulo: av.bloqueadoPadrao ? "[Página protegida]" : a.titulo,
          url: av.bloqueadoPadrao ? `https://${dom}/[protegido]` : a.url,
          dominio: dom,
          ativa: a.ativa,
          liberado: av.permitido,
          bloqueadoPadrao: !!av.bloqueadoPadrao,
        };
      });
      this.seguranca.registrarLog(quem, "listar_abas", "-", "ok", `${tratadas.length} aba(s) listada(s).`);
      return { navegador: cliente.navegador, abas: tratadas };
    }

    // 2. Ações que navegam para uma URL nova: validar URL de destino antes!
    let dominioAlvo = "-";
    if (acao === "abrir_aba" || acao === "navegar") {
      const url = String(params.url ?? "").trim();
      const av = this.seguranca.avaliarUrl(url);
      if (!av.permitido) {
        this.seguranca.registrarLog(quem, acao, av.dominio ?? url, "bloqueado", av.motivo || "URL não permitida.");
        throw new Error(av.motivo || "URL não permitida.");
      }
      dominioAlvo = av.dominio!;
    } else if (acao === "ativar_aba") {
      const abas = await this.enviarRpc<AbaInfo[]>(cliente, "listar_abas", {});
      const alvo = abas.find((a) => a.id === Number(params.abaId));
      if (!alvo) throw new Error(`Aba #${params.abaId} não encontrada.`);
      const av = this.seguranca.avaliarUrl(alvo.url);
      if (!av.permitido) {
        this.seguranca.registrarLog(quem, acao, av.dominio ?? "-", "bloqueado", av.motivo || "Domínio não liberado.");
        throw new Error(av.motivo || "Domínio não liberado.");
      }
      dominioAlvo = av.dominio!;
    } else {
      // 3. Ações sobre uma aba existente (ler, clicar, digitar, JS, screenshot, rolar, fechar):
      const abas = await this.enviarRpc<AbaInfo[]>(cliente, "listar_abas", {});
      const alvo = params.abaId != null ? abas.find((a) => a.id === Number(params.abaId)) : abas.find((a) => a.ativa) ?? abas[0];
      if (!alvo) throw new Error("Nenhuma aba aberta encontrada no navegador.");
      const av = this.seguranca.avaliarUrl(alvo.url);
      if (!av.permitido) {
        this.seguranca.registrarLog(quem, acao, av.dominio ?? "-", "bloqueado", av.motivo || "Domínio não liberado.");
        throw new Error(av.motivo || "Domínio não liberado.");
      }
      dominioAlvo = av.dominio!;
      params = { ...params, abaId: alvo.id };
    }

    // 4. Confirmação humana obrigatória para ações que modificam algo na página
    if (ACOES_ESCRITA.has(acao)) {
      const detalhe = this.descreverAcao(acao, params);
      const aprovado = await this.seguranca.pedirConfirmacao({
        agente: quem,
        acao,
        dominio: dominioAlvo,
        detalhe,
      });
      if (!aprovado) {
        throw new Error(`Ação "${detalhe}" em ${dominioAlvo} foi negada (ou expirou) pelo usuário.`);
      }
    }

    try {
      const resultado = await this.enviarRpc(cliente, acao, params);
      this.seguranca.registrarLog(quem, acao, dominioAlvo, "ok", this.descreverAcao(acao, params));
      return resultado;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      this.seguranca.registrarLog(quem, acao, dominioAlvo, "erro", msg);
      throw e;
    }
  }

  fechar() {
    for (const p of this.pendentes.values()) {
      clearTimeout(p.timer);
      p.rejeitar(new Error("Servidor encerrado."));
    }
    this.pendentes.clear();
    this.desconectarTodos();
    this.wss?.close();
  }
}
