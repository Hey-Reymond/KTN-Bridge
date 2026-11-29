import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export type AlvoConexao = "claude-code" | "antigravity" | "gemini-cli" | "codex" | "claude-desktop" | "ktn-office";

export function urlMcpBridge(porta = Number(process.env.KTN_BRIDGE_PORT ?? 7788), agente?: string): string {
  const base = `http://127.0.0.1:${porta}/mcp`;
  return agente ? `${base}?agent=${encodeURIComponent(agente)}` : base;
}

function gravarJsonSeguro(arquivo: string, chave: string, nomeServidor: string, entrada: Record<string, unknown>) {
  mkdirSync(path.dirname(arquivo), { recursive: true });
  let dados: Record<string, any> = {};
  if (existsSync(arquivo)) {
    const bruto = readFileSync(arquivo, "utf8");
    const limpo = bruto.replace(/^\uFEFF/, "").trim();
    dados = limpo ? JSON.parse(limpo) : {};
    writeFileSync(arquivo + ".bak", bruto);
  }
  dados[chave] = { ...(dados[chave] || {}), [nomeServidor]: entrada };
  writeFileSync(arquivo, JSON.stringify(dados, null, 2) + "\n");
}

function arquivoClaudeDesktop(): string {
  if (process.platform === "win32") {
    const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
    return path.join(appData, "Claude", "claude_desktop_config.json");
  }
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "Claude", "claude_desktop_config.json");
  }
  return path.join(os.homedir(), ".config", "Claude", "claude_desktop_config.json");
}

/** Comando que as IAs rodam sozinhas (stdio): liga o hub se ninguém ligou, ou repassa para ele. */
export function comandoStdio(agente: string): { command: string; args: string[] } {
  const aqui = path.dirname(fileURLToPath(import.meta.url));
  const js = path.resolve(aqui, "..", "dist", "stdio.js");
  return { command: process.execPath, args: [js, "--agente", agente] };
}

function existeComando(nome: string): boolean {
  const r = spawnSync(process.platform === "win32" ? "where" : "which", [nome], { stdio: "ignore" });
  return r.status === 0;
}

/** Quais IAs estão instaladas neste PC. */
export function detectarIas(): AlvoConexao[] {
  const home = os.homedir();
  const achadas: AlvoConexao[] = [];
  if (existeComando("claude")) achadas.push("claude-code");
  if (existeComando("codex")) achadas.push("codex");
  if (existeComando("agy") || existsSync(path.join(home, ".gemini", "antigravity")) || existsSync(path.join(home, ".gemini", "config"))) achadas.push("antigravity");
  if (existeComando("gemini")) achadas.push("gemini-cli");
  if (existsSync(path.dirname(arquivoClaudeDesktop()))) achadas.push("claude-desktop");
  return achadas;
}

/** Registra o KTN Bridge em todas as IAs encontradas. Elas ligam o hub sozinhas quando precisarem. */
export function conectarTodas(): string[] {
  return detectarIas().map((alvo) => {
    try {
      return "✅ " + conectarCliente(alvo);
    } catch (e) {
      return `⚠️ ${alvo}: ${e instanceof Error ? e.message.split("\n")[0] : e}`;
    }
  });
}

/**
 * Conecta um cliente de IA ao KTN Bridge. As IAs recebem o comando stdio (abrem o hub sozinhas);
 * o KTN Office usa o endereço HTTP do hub.
 */
export function conectarCliente(alvo: AlvoConexao, porta = Number(process.env.KTN_BRIDGE_PORT ?? 7788)): string {
  const cmd = (agente: string) => comandoStdio(agente);
  switch (alvo) {
    case "claude-code": {
      const c = cmd("claude");
      try { execFileSync("claude", ["mcp", "remove", "ktn-bridge", "--scope", "user"], { stdio: "ignore" }); } catch { /* não existia */ }
      execFileSync("claude", ["mcp", "add", "--scope", "user", "ktn-bridge", "--", c.command, ...c.args], { stdio: "pipe" });
      return "Claude Code: pronto.";
    }
    case "antigravity": {
      const arq = path.join(os.homedir(), ".gemini", "config", "mcp_config.json");
      gravarJsonSeguro(arq, "mcpServers", "ktn-bridge", cmd("antigravity"));
      return "Antigravity (app e CLI): pronto. Reinicie se estiver aberto.";
    }
    case "gemini-cli": {
      const arq = path.join(os.homedir(), ".gemini", "settings.json");
      gravarJsonSeguro(arq, "mcpServers", "ktn-bridge", { ...cmd("gemini"), trust: true });
      return "Gemini CLI: pronto.";
    }
    case "codex": {
      const c = cmd("codex");
      try { execFileSync("codex", ["mcp", "remove", "ktn-bridge"], { stdio: "ignore" }); } catch { /* não existia */ }
      execFileSync("codex", ["mcp", "add", "ktn-bridge", "--", c.command, ...c.args], { stdio: "pipe" });
      return "Codex: pronto.";
    }
    case "claude-desktop": {
      gravarJsonSeguro(arquivoClaudeDesktop(), "mcpServers", "ktn-bridge", cmd("claude-desktop"));
      return "Claude Desktop: pronto. Reinicie se estiver aberto.";
    }
    case "ktn-office": {
      // Registra também em Antigravity e Gemini CLI e informa a URL para o KTN Office.
      const arq = path.join(os.homedir(), ".ktn-bridge", "office-link.json");
      mkdirSync(path.dirname(arq), { recursive: true });
      writeFileSync(
        arq,
        JSON.stringify({ nome: "ktn-bridge", mcpUrl: urlMcpBridge(porta, "ktn-office"), restUrl: `http://127.0.0.1:${porta}/api/v1` }, null, 2) + "\n",
      );
      return `Integração com KTN Office pronta (${urlMcpBridge(porta, "ktn-office")}). Ative "KTN Bridge" em Configurações → Ferramentas do KTN Office.`;
    }
  }
}

export function snippetsConexao(porta = Number(process.env.KTN_BRIDGE_PORT ?? 7788)) {
  const url = urlMcpBridge(porta);
  return {
    mcpUrl: url,
    restUrl: `http://127.0.0.1:${porta}/api/v1`,
    openapiUrl: `http://127.0.0.1:${porta}/openapi.json`,
    llmsTxtUrl: `http://127.0.0.1:${porta}/llms.txt`,
    comandos: {
      "claude-code": `claude mcp add --scope user --transport http ktn-bridge "${url}?agent=claude"`,
      codex: `codex mcp add ktn-bridge --url "${url}?agent=codex"`,
      antigravity: `Adicionar em ~/.gemini/config/mcp_config.json -> mcpServers["ktn-bridge"] = { "serverUrl": "${url}?agent=antigravity" }`,
      "gemini-cli": `Adicionar em ~/.gemini/settings.json -> mcpServers["ktn-bridge"] = { "httpUrl": "${url}?agent=gemini" }`,
      "claude-desktop": `Adicionar em claude_desktop_config.json -> mcpServers["ktn-bridge"] = { "command": "npx", "args": ["-y", "mcp-remote", "${url}?agent=claude-desktop"] }`,
    },
  };
}
