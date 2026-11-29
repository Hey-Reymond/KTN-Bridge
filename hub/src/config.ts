import crypto from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export interface ConfigBridge {
  /** Tokens das extensões já pareadas (Firefox / Chromium). */
  tokensPareados: { token: string; navegador: string; versao?: string; pareadoEm: string }[];
  /** Domínios liberados um a um pelo usuário (ex.: "example.com", "github.com"). */
  dominiosLiberados: string[];
  /** Domínios bloqueados manualmente pelo usuário (além da lista de bancos/senhas). */
  dominiosBloqueados: string[];
  /** Quando true, trava TODAS as ações de IA no navegador imediatamente. */
  pausado: boolean;
  /** Quando true (padrão), ações que alteram a página (clicar, digitar, enviar formulário, JS) pedem confirmação. */
  confirmarEscrita: boolean;
  /** Endereço local do KTN Office para integração direta. */
  ktnOfficeUrl: string;
  /** Quando true (padrão), as IAs usam qualquer site, menos os protegidos (bancos, governo, senhas) e os que você bloquear. */
  liberarTodos: boolean;
  /** Quando true (padrão), a extensão instalada no navegador conecta sozinha, sem digitar código (o "sim" é dado nela, num clique). */
  pareamentoAutomatico: boolean;
}

const PADRAO: ConfigBridge = {
  tokensPareados: [],
  dominiosLiberados: [],
  dominiosBloqueados: [],
  pausado: false,
  confirmarEscrita: false,
  ktnOfficeUrl: "http://127.0.0.1:7777",
  liberarTodos: true,
  pareamentoAutomatico: true,
};

export function caminhoConfig(): string {
  if (process.env.KTN_BRIDGE_CONFIG) return path.resolve(process.env.KTN_BRIDGE_CONFIG);
  return path.join(os.homedir(), ".ktn-bridge", "config.json");
}

export function carregarConfig(arquivo = caminhoConfig()): ConfigBridge {
  if (!existsSync(arquivo)) return structuredClone(PADRAO);
  try {
    const bruto = JSON.parse(readFileSync(arquivo, "utf8")) as Partial<ConfigBridge>;
    return {
      tokensPareados: Array.isArray(bruto.tokensPareados) ? bruto.tokensPareados : [],
      dominiosLiberados: Array.isArray(bruto.dominiosLiberados) ? bruto.dominiosLiberados : [],
      dominiosBloqueados: Array.isArray(bruto.dominiosBloqueados) ? bruto.dominiosBloqueados : [],
      pausado: !!bruto.pausado,
      confirmarEscrita: bruto.confirmarEscrita === true,
      ktnOfficeUrl: typeof bruto.ktnOfficeUrl === "string" && bruto.ktnOfficeUrl ? bruto.ktnOfficeUrl : PADRAO.ktnOfficeUrl,
      pareamentoAutomatico: bruto.pareamentoAutomatico !== false,
      liberarTodos: bruto.liberarTodos !== false,
    };
  } catch {
    return structuredClone(PADRAO);
  }
}

export function salvarConfig(cfg: ConfigBridge, arquivo = caminhoConfig()): void {
  mkdirSync(path.dirname(arquivo), { recursive: true });
  writeFileSync(arquivo, JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
}

export function gerarToken(): string {
  return crypto.randomBytes(24).toString("hex");
}

export function gerarCodigoPareamento(): string {
  const n = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
  return `${n.slice(0, 3)}-${n.slice(3)}`;
}
