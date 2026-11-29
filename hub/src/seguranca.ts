import crypto from "node:crypto";
import { carregarConfig, gerarCodigoPareamento, gerarToken, salvarConfig, type ConfigBridge } from "./config.js";

/**
 * Domínios sensíveis bloqueados por padrão (bancos, pagamentos, governo, cofres de senha e telas de login).
 * Mesmo se uma IA pedir para abrir ou ler esses domínios, o KTN Bridge bloqueia automaticamente.
 */
export const DOMINIOS_BLOQUEADOS_PADRAO = [
  // Bancos e pagamentos (Brasil e globais)
  "itau.com.br",
  "bradesco.com.br",
  "bb.com.br",
  "santander.com.br",
  "caixa.gov.br",
  "nubank.com.br",
  "inter.co",
  "btgpactual.com",
  "c6bank.com.br",
  "sicredi.com.br",
  "sicoob.com.br",
  "banrisul.com.br",
  "original.com.br",
  "neon.com.br",
  "picpay.com",
  "mercadopago.com.br",
  "pagseguro.uol.com.br",
  "paypal.com",
  "stripe.com",
  "wise.com",
  "chase.com",
  "bankofamerica.com",
  "wellsfargo.com",
  // Governo e documentos
  "gov.br",
  "receita.fazenda.gov.br",
  // Gerenciadores de senha e cofres
  "1password.com",
  "bitwarden.com",
  "lastpass.com",
  "dashlane.com",
  "keepersecurity.com",
  "nordpass.com",
  // Portais críticos de autenticação / conta
  "accounts.google.com",
  "myaccount.google.com",
  "login.microsoftonline.com",
  "account.microsoft.com",
  "appleid.apple.com",
  "icloud.com",
];

const ESQUEMAS_BLOQUEADOS = new Set(["about:", "moz-extension:", "chrome:", "chrome-extension:", "edge:", "file:", "javascript:", "data:"]);

/** Ações que modificam algo na página ou executam código arbitrário e exigem confirmação do humano. */
export const ACOES_ESCRITA = new Set([
  "clicar",
  "digitar",
  "enviar_formulario",
  "executar_js",
  "fechar_aba",
]);

export function normalizarDominio(entrada: string): string {
  const limpo = entrada.trim().toLowerCase();
  if (!limpo) return "";
  try {
    const url = /^https?:\/\//i.test(limpo) ? new URL(limpo) : new URL(`https://${limpo}`);
    return url.hostname.replace(/\.$/, "");
  } catch {
    return limpo.replace(/^www\./, "").replace(/\/.*$/, "").replace(/:\d+$/, "");
  }
}

export function extrairDominio(urlStr: string): { dominio: string; esquema: string } | null {
  try {
    const u = new URL(urlStr);
    return { dominio: u.hostname.toLowerCase().replace(/\.$/, ""), esquema: u.protocol.toLowerCase() };
  } catch {
    return null;
  }
}

function bateDominio(host: string, regra: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  const r = regra.toLowerCase().replace(/^\*\./, "").replace(/\.$/, "");
  if (!r) return false;
  return h === r || h.endsWith("." + r);
}

export interface ResultadoAvaliacaoUrl {
  permitido: boolean;
  dominio?: string;
  bloqueadoPadrao?: boolean;
  motivo?: string;
}

export interface PedidoConfirmacao {
  id: string;
  agente: string;
  acao: string;
  dominio: string;
  detalhe: string;
  criadoEm: string;
}

export interface EntradaLog {
  id: number;
  quando: string;
  agente: string;
  acao: string;
  dominio: string;
  status: "ok" | "negado" | "bloqueado" | "erro";
  resumo: string;
}

/**
 * Núcleo de segurança do KTN Bridge:
 * pareamento por código, lista de domínios liberados/bloqueados, pausa instantânea,
 * confirmação para ações de escrita e log completo de auditoria.
 */
export class SegurancaBridge {
  private cfg: ConfigBridge;
  private codigoAtual: string;
  private pendentes = new Map<string, { pedido: PedidoConfirmacao; resolver: (ok: boolean) => void; timer: ReturnType<typeof setTimeout> }>();
  private logs: EntradaLog[] = [];
  private seqLog = 1;

  constructor(private arquivoConfig?: string) {
    this.cfg = carregarConfig(arquivoConfig);
    this.codigoAtual = gerarCodigoPareamento();
  }

  private salvar() {
    salvarConfig(this.cfg, this.arquivoConfig);
  }

  config(): ConfigBridge {
    return structuredClone(this.cfg);
  }

  codigoPareamento(): string {
    return this.codigoAtual;
  }

  novoCodigoPareamento(): string {
    this.codigoAtual = gerarCodigoPareamento();
    return this.codigoAtual;
  }

  /** Valida código de 6 dígitos (aceita com ou sem hífen) e emite um token persistente para a extensão. */
  parearComCodigo(codigo: string, navegador: string, versao?: string): string | null {
    const limpo = (codigo || "").replace(/[^0-9]/g, "");
    const esperado = this.codigoAtual.replace(/[^0-9]/g, "");
    if (!limpo || limpo.length !== 6) return null;
    const a = Buffer.from(limpo);
    const b = Buffer.from(esperado);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const token = gerarToken();
    this.cfg.tokensPareados.push({
      token,
      navegador: (navegador || "firefox").slice(0, 40),
      versao: versao?.slice(0, 30),
      pareadoEm: new Date().toISOString(),
    });
    this.salvar();
    // Troca o código após um pareamento bem-sucedido (uso único).
    this.codigoAtual = gerarCodigoPareamento();
    this.registrarLog("extensao", "parear", "local", "ok", `Extensão ${navegador} pareada.`);
    return token;
  }

  /**
   * Pareamento automático: só para conexões vindas de uma extensão de navegador (origem moz-extension:// ou
   * chrome-extension://, que páginas da web não conseguem falsificar), quando o usuário já autorizou na própria extensão.
   */
  parearAutomatico(navegador: string, versao?: string): string | null {
    if (!this.cfg.pareamentoAutomatico) return null;
    const token = gerarToken();
    this.cfg.tokensPareados.push({ token, navegador: (navegador || "firefox").slice(0, 40), versao: versao?.slice(0, 30), pareadoEm: new Date().toISOString() });
    this.salvar();
    this.registrarLog("extensao", "parear", "local", "ok", `Extensão ${navegador} conectada automaticamente.`);
    return token;
  }

  definirLiberarTodos(ligado: boolean) {
    this.cfg.liberarTodos = ligado;
    this.salvar();
  }

  definirPareamentoAutomatico(ligado: boolean) {
    this.cfg.pareamentoAutomatico = ligado;
    this.salvar();
  }

  validarToken(token: string): boolean {
    if (!token) return false;
    return this.cfg.tokensPareados.some((t) => {
      const a = Buffer.from(t.token);
      const b = Buffer.from(token);
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    });
  }

  revogarTokens() {
    this.cfg.tokensPareados = [];
    this.salvar();
    this.codigoAtual = gerarCodigoPareamento();
    this.registrarLog("humano", "revogar_tokens", "local", "ok", "Todos os navegadores pareados foram desconectados.");
  }

  estaPausado(): boolean {
    return this.cfg.pausado;
  }

  definirPausa(pausado: boolean) {
    this.cfg.pausado = !!pausado;
    this.salvar();
    this.registrarLog("humano", pausado ? "pausar" : "retomar", "local", "ok", pausado ? "Controle por IA pausado." : "Controle por IA retomado.");
  }

  definirConfirmarEscrita(confirmar: boolean) {
    this.cfg.confirmarEscrita = !!confirmar;
    this.salvar();
  }

  ehBloqueadoPadrao(dominio: string): boolean {
    return DOMINIOS_BLOQUEADOS_PADRAO.some((b) => bateDominio(dominio, b));
  }

  liberarDominio(entrada: string): string {
    const dom = normalizarDominio(entrada);
    if (!dom || !/^[a-z0-9.-]+$/.test(dom)) throw new Error(`Domínio inválido: "${entrada}".`);
    if (this.ehBloqueadoPadrao(dom)) {
      throw new Error(`"${dom}" faz parte da lista de proteção (bancos, governo ou senhas) e fica bloqueado por padrão.`);
    }
    this.cfg.dominiosBloqueados = this.cfg.dominiosBloqueados.filter((d) => d !== dom);
    if (!this.cfg.dominiosLiberados.includes(dom)) {
      this.cfg.dominiosLiberados.push(dom);
      this.cfg.dominiosLiberados.sort();
    }
    this.salvar();
    this.registrarLog("humano", "liberar_dominio", dom, "ok", `Domínio ${dom} liberado.`);
    return dom;
  }

  removerDominio(entrada: string) {
    const dom = normalizarDominio(entrada);
    this.cfg.dominiosLiberados = this.cfg.dominiosLiberados.filter((d) => d !== dom);
    this.salvar();
    this.registrarLog("humano", "remover_dominio", dom, "ok", `Domínio ${dom} removido da lista liberada.`);
  }

  bloquearDominio(entrada: string): string {
    const dom = normalizarDominio(entrada);
    if (!dom) throw new Error("Domínio inválido.");
    this.cfg.dominiosLiberados = this.cfg.dominiosLiberados.filter((d) => d !== dom);
    if (!this.cfg.dominiosBloqueados.includes(dom)) this.cfg.dominiosBloqueados.push(dom);
    this.salvar();
    this.registrarLog("humano", "bloquear_dominio", dom, "ok", `Domínio ${dom} bloqueado.`);
    return dom;
  }

  /** Confere se uma URL pode ser acessada/controlada pelas IAs. */
  avaliarUrl(urlStr: string): ResultadoAvaliacaoUrl {
    const info = extrairDominio(urlStr);
    if (!info) return { permitido: false, motivo: `URL inválida: "${urlStr}".` };
    if (ESQUEMAS_BLOQUEADOS.has(info.esquema) || (info.esquema !== "http:" && info.esquema !== "https:")) {
      return { permitido: false, bloqueadoPadrao: true, motivo: `Páginas internas do navegador (${info.esquema}) são sempre bloqueadas.` };
    }
    if (this.ehBloqueadoPadrao(info.dominio)) {
      return {
        permitido: false,
        dominio: info.dominio,
        bloqueadoPadrao: true,
        motivo: `O domínio "${info.dominio}" é protegido (banco, senha ou governo) e não pode ser controlado por IA.`,
      };
    }
    if (this.cfg.dominiosBloqueados.some((b) => bateDominio(info.dominio, b))) {
      return {
        permitido: false,
        dominio: info.dominio,
        motivo: `O domínio "${info.dominio}" está bloqueado pelo usuário.`,
      };
    }
    if (!this.cfg.liberarTodos && !this.cfg.dominiosLiberados.some((l) => bateDominio(info.dominio, l))) {
      return {
        permitido: false,
        dominio: info.dominio,
        motivo: `O domínio "${info.dominio}" ainda não foi liberado. Peça ao usuário para liberar "${info.dominio}" no popup do Firefox ou no painel do KTN Bridge (http://127.0.0.1:${process.env.KTN_BRIDGE_PORT ?? 7788}).`,
      };
    }
    return { permitido: true, dominio: info.dominio };
  }

  /** Pede confirmação do usuário para ações que alteram o estado da página (clicar, digitar, enviar, JS). */
  pedirConfirmacao(
    dados: { agente: string; acao: string; dominio: string; detalhe: string },
    timeoutMs = 120_000,
  ): Promise<boolean> {
    if (!this.cfg.confirmarEscrita) return Promise.resolve(true);
    const id = crypto.randomBytes(6).toString("hex");
    const pedido: PedidoConfirmacao = {
      id,
      agente: dados.agente,
      acao: dados.acao,
      dominio: dados.dominio,
      detalhe: dados.detalhe,
      criadoEm: new Date().toISOString(),
    };
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        this.pendentes.delete(id);
        this.registrarLog(dados.agente, dados.acao, dados.dominio, "negado", `Confirmação expirou: ${dados.detalhe}`);
        resolve(false);
      }, timeoutMs);
      timer.unref();
      this.pendentes.set(id, { pedido, resolver: resolve, timer });
    });
  }

  responderConfirmacao(id: string, permitir: boolean): boolean {
    const item = this.pendentes.get(id);
    if (!item) return false;
    clearTimeout(item.timer);
    this.pendentes.delete(id);
    this.registrarLog(
      item.pedido.agente,
      item.pedido.acao,
      item.pedido.dominio,
      permitir ? "ok" : "negado",
      `${permitir ? "Aprovado" : "Negado"} pelo usuário: ${item.pedido.detalhe}`,
    );
    item.resolver(permitir);
    return true;
  }

  confirmacoesPendentes(): PedidoConfirmacao[] {
    return [...this.pendentes.values()].map((p) => p.pedido);
  }

  registrarLog(agente: string, acao: string, dominio: string, status: EntradaLog["status"], resumo: string) {
    this.logs.unshift({
      id: this.seqLog++,
      quando: new Date().toISOString(),
      agente,
      acao,
      dominio,
      status,
      resumo: resumo.slice(0, 300),
    });
    if (this.logs.length > 500) this.logs.length = 500;
  }

  listarLogs(limite = 80): EntradaLog[] {
    return this.logs.slice(0, limite);
  }
}
