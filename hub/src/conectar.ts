import { execFileSync } from "node:child_process";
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

/**
 * Conecta automaticamente um cliente de IA (ou o KTN Office) ao servidor MCP local do KTN Bridge.
 */
export function conectarCliente(alvo: AlvoConexao, porta = Number(process.env.KTN_BRIDGE_PORT ?? 7788)): string {
  const url = urlMcpBridge(porta, alvo);
  switch (alvo) {
    case "claude-code": {
      try { execFileSync("claude", ["mcp", "remove", "ktn-bridge", "--scope", "user"], { stdio: "ignore" }); } catch { /* não existia */ }
      execFileSync("claude", ["mcp", "add", "--scope", "user", "--transport", "http", "ktn-bridge", url], { stdio: "pipe" });
      return `Claude Code conectado ao KTN Bridge (${url}).`;
    }
    case "antigravity": {
      const arq = path.join(os.homedir(), ".gemini", "config", "mcp_config.json");
      gravarJsonSeguro(arq, "mcpServers", "ktn-bridge", { serverUrl: url });
      return `Antigravity conectado (${arq}). Reinicie o Antigravity para carregar.`;
    }
    case "gemini-cli": {
      const arq = path.join(os.homedir(), ".gemini", "settings.json");
      gravarJsonSeguro(arq, "mcpServers", "ktn-bridge", { httpUrl: url });
      return `Gemini CLI conectado (${arq}).`;
    }
    case "codex": {
      try { execFileSync("codex", ["mcp", "remove", "ktn-bridge"], { stdio: "ignore" }); } catch { /* não existia */ }
      execFileSync("codex", ["mcp", "add", "ktn-bridge", "--url", url], { stdio: "pipe" });
      return `Codex conectado ao KTN Bridge (${url}).`;
    }
    case "claude-desktop": {
      const arq = arquivoClaudeDesktop();
      // Claude Desktop usa mcp-remote para servidores HTTP locais quando não há suporte direto.
      gravarJsonSeguro(arq, "mcpServers", "ktn-bridge", { command: "npx", args: ["-y", "mcp-remote", url] });
      return `Claude Desktop conectado (${arq}). Reinicie o Claude Desktop para carregar.`;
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
