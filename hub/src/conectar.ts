import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Onde registrar o KTN Bridge. Alguns apps compartilham a configuração com o CLI:
 * - codex: Codex CLI e app ChatGPT para desktop (~/.codex/config.toml)
 * - copilot: Copilot CLI e app GitHub Copilot (~/.copilot/mcp-config.json)
 * - antigravity: app e CLI do Antigravity (~/.gemini/config/mcp_config.json)
 */
export type AlvoConexao = "claude-code" | "claude-desktop" | "codex" | "copilot" | "antigravity" | "cursor" | "vscode" | "windsurf" | "ktn-office";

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

/** Grava (ou troca) a seção [mcp_servers.ktn-bridge] no config.toml do Codex, sem mexer no resto. */
export function gravarCodexToml(arquivo: string, c: { command: string; args: string[] }) {
  mkdirSync(path.dirname(arquivo), { recursive: true });
  const atual = existsSync(arquivo) ? readFileSync(arquivo, "utf8") : "";
  if (atual) writeFileSync(arquivo + ".bak", atual);
  const lit = (v: string) => (v.includes("'") ? JSON.stringify(v) : `'${v}'`); // literal TOML: barras do Windows sem escape
  const bloco = `[mcp_servers.ktn-bridge]\ncommand = ${lit(c.command)}\nargs = [${c.args.map(lit).join(", ")}]\n`;
  // Tira a seção antiga (até o próximo cabeçalho [ ... ]) e põe a nova no fim.
  const semAntiga = atual.replace(/^\[mcp_servers\.(?:ktn-bridge|"ktn-bridge")\][\s\S]*?(?=^\[|(?![\s\S]))/m, "").replace(/\s+$/, "");
  writeFileSync(arquivo, (semAntiga ? semAntiga + "\n\n" : "") + bloco);
}

/** Pasta de dados de um app (Windows: AppData\Roaming; macOS: Application Support; Linux: ~/.config). */
function pastaApp(nome: string): string {
  if (process.platform === "win32") return path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), nome);
  if (process.platform === "darwin") return path.join(os.homedir(), "Library", "Application Support", nome);
  return path.join(os.homedir(), ".config", nome);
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
  if (existsSync(path.dirname(arquivoClaudeDesktop()))) achadas.push("claude-desktop");
  if (existeComando("codex") || existsSync(path.join(home, ".codex"))) achadas.push("codex");
  if (existeComando("copilot") || existsSync(path.join(home, ".copilot"))) achadas.push("copilot");
  if (existsSync(path.join(home, ".cursor"))) achadas.push("cursor");
  if (existsSync(path.join(pastaApp("Code"), "User"))) achadas.push("vscode");
  if (existsSync(path.join(home, ".codeium", "windsurf"))) achadas.push("windsurf");
  if (existeComando("agy") || existsSync(path.join(home, ".gemini", "antigravity")) || existsSync(path.join(home, ".gemini", "config"))) achadas.push("antigravity");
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
    case "codex": {
      // Codex CLI e app ChatGPT para desktop leem o mesmo ~/.codex/config.toml (funciona mesmo sem o CLI instalado).
      gravarCodexToml(path.join(os.homedir(), ".codex", "config.toml"), cmd("codex"));
      return "Codex e app ChatGPT para desktop: pronto. Reinicie o app se estiver aberto.";
    }
    case "copilot": {
      // Copilot CLI e app GitHub Copilot usam o mesmo ~/.copilot/mcp-config.json.
      gravarJsonSeguro(path.join(os.homedir(), ".copilot", "mcp-config.json"), "mcpServers", "ktn-bridge", { type: "local", ...cmd("copilot"), tools: ["*"] });
      return "GitHub Copilot (CLI e app): pronto.";
    }
    case "claude-desktop": {
      gravarJsonSeguro(arquivoClaudeDesktop(), "mcpServers", "ktn-bridge", cmd("claude-desktop"));
      return "Claude Desktop: pronto. Reinicie se estiver aberto.";
    }
    case "cursor": {
      gravarJsonSeguro(path.join(os.homedir(), ".cursor", "mcp.json"), "mcpServers", "ktn-bridge", cmd("cursor"));
      return "Cursor: pronto.";
    }
    case "vscode": {
      // VS Code (Copilot Chat em modo agente): mcp.json do usuário usa a chave "servers".
      gravarJsonSeguro(path.join(pastaApp("Code"), "User", "mcp.json"), "servers", "ktn-bridge", { type: "stdio", ...cmd("vscode") });
      return "VS Code: pronto (use no Copilot Chat em modo agente).";
    }
    case "windsurf": {
      gravarJsonSeguro(path.join(os.homedir(), ".codeium", "windsurf", "mcp_config.json"), "mcpServers", "ktn-bridge", cmd("windsurf"));
      return "Windsurf: pronto.";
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
      copilot: `Adicionar em ~/.copilot/mcp-config.json -> mcpServers["ktn-bridge"] = { "type": "http", "url": "${url}?agent=copilot", "tools": ["*"] }`,
      "claude-desktop": `Adicionar em claude_desktop_config.json -> mcpServers["ktn-bridge"] = { "command": "npx", "args": ["-y", "mcp-remote", "${url}?agent=claude-desktop"] }`,
    },
  };
}
