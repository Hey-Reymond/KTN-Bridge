# 🦊 KTN Bridge

**Ponte universal aberta para controlar o seu Firefox (e navegadores baseados em Chromium) com qualquer IA do seu PC** — seja app desktop (Claude, ChatGPT, Antigravity, GitHub Copilot), CLIs (Claude Code, Codex, Antigravity, Copilot), scripts via API REST ou integrado ao **[KTN Office](https://github.com/Hey-Reymond/KTN-Office)**.

Feito pela **KTN Dev** com foco principal no **Firefox**.

---

## Por que o KTN Bridge?

- **Firefox em primeiro lugar:** extensões oficiais de IA costumam ser exclusivas de navegadores Chromium. O KTN Bridge nasce pensado para o **Firefox MV3** (`.xpi`), usando o mesmo código-base também para Chrome/Brave/Edge.
- **Uma ponte para TODAS as IAs:** em vez de instalar uma extensão diferente para cada IA, a extensão conecta ao hub local (`127.0.0.1:7788` via WebSocket) e o hub expõe **MCP + API REST** ao mesmo tempo.
- **Na sua sessão real:** roda no Firefox que você já está usando, evitando bloqueios de sites contra navegadores de robô.
- **Integrado ao KTN Office:** todas as IAs da sua equipe no KTN Office podem usar o mesmo navegador com as suas regras de segurança.

---

## Como funciona

A extensão é só uma **ponte**: fica quieta no navegador, sem página nem tela. Quando você pede algo que precisa
do navegador para uma IA do seu PC, a IA abre o KTN Bridge sozinha e a extensão conecta. Mais nada.

```
Claude / ChatGPT / Copilot / Antigravity ──abre sozinha──▶ KTN Bridge (127.0.0.1) ◀──WebSocket── extensão no Firefox
```

- A **primeira IA** que precisar liga o hub; as outras usam o mesmo. Se ela fechar, a próxima religa. Você nunca roda nada.
- Ninguém precisa explicar pra IA: ao conectar, ela recebe o guia de uso e a descrição de cada ferramenta.

## Instalar (uma vez)

1. **Extensão:** Firefox → `ktn-bridge-firefox.xpi` da página de [Releases](https://github.com/Hey-Reymond/KTN-Bridge/releases/latest) (arraste para o Firefox).
   Chrome/Brave/Edge → `ktn-bridge-chromium.zip` (extraia, `chrome://extensions` → Modo do desenvolvedor → Carregar sem compactação).
2. **Avisar as IAs** (precisa do [Node.js](https://nodejs.org) 20+):
   ```bash
   git clone https://github.com/Hey-Reymond/KTN-Bridge.git
   cd KTN-Bridge/hub
   npm run instalar
   ```
   Ele encontra as IAs do PC e registra o KTN Bridge em todas:

   | IA | CLI | App de desktop |
   |---|---|---|
   | Claude | Claude Code | Claude |
   | OpenAI | Codex | ChatGPT (mesma configuração do Codex) |
   | GitHub | Copilot CLI | GitHub Copilot (mesma configuração do CLI) |
   | Google | Antigravity CLI | Antigravity (mesma configuração do CLI) |
   | Editores | | Cursor, VS Code (Copilot Chat, modo agente), Windsurf |
3. Pronto. Peça, por exemplo, pro Antigravity: *"abre o site X no meu Firefox e resume a página"*.

## Sem poder instalar nada? Painel de IA (modo API)

No PC da escola ou do trabalho, sem permissão de administrador, não dá para instalar Node nem os CLIs.
Para isso a extensão tem um **painel lateral de IA**: clique no ícone do KTN Bridge → **💬 Conversar com IA aqui**
(no Firefox também `Alt+Shift+K`). Só precisa da extensão.

1. Em ⚙, escolha o provedor, cole a chave da API, clique em **Buscar modelos** e salve.
   Dá para cadastrar **várias IAs** e trocar a qualquer momento no topo do chat.
2. Peça: *"abre o site da escola e me diz as notícias de hoje"*. A IA usa este navegador com as mesmas ferramentas.

| Provedor | Custo |
|---|---|
| **Google Gemini** (aistudio.google.com/apikey) | grátis, sem cartão: **bom para começar** |
| OpenRouter | modelos `:free` grátis |
| Groq, Cerebras, Hugging Face | cota grátis |
| GitHub Models (token do GitHub) | grátis com limite |
| Anthropic, OpenAI, DeepSeek, xAI (Grok), Mistral, Together, Fireworks, Moonshot (Kimi), Alibaba (Qwen) | pago por uso |
| Ollama / outro compatível com OpenAI | local ou o que você tiver |

- **PC compartilhado:** deixe "Lembrar a chave" **desmarcado**, e a chave some quando o navegador fecha. "Apagar todas as chaves" limpa tudo.
- Mesmas proteções: bancos, gov.br, senhas e contas Google/Microsoft bloqueados; confirmação antes de enviar formulário, rodar JavaScript ou fechar aba; botão Pausar.

## Segurança

- **Instalar a extensão é a permissão.** Para tirar, clique no ícone dela → **Pausar**, ou em Opções → **Desligar acesso das IAs**.
- **Só `127.0.0.1`:** nada sai do seu PC; a extensão só conecta no hub local, e o hub só aceita conexão sem código vinda de extensão de navegador.
- **Sempre protegidos:** bancos, pagamentos, gov.br, cofres de senha e contas Google/Microsoft (as IAs não leem nem mexem, e o título/endereço dessas abas aparece mascarado).
- **Quer mais controle?** No painel `http://127.0.0.1:7788` dá para: liberar só alguns sites, pedir confirmação antes de cada clique/envio, bloquear sites e ver o log de tudo que as IAs fizeram.

## Para desenvolvedores

```bash
cd hub && npm install && npm start      # hub manual (painel em http://127.0.0.1:7788)
node extensao/scripts/build.mjs          # gera extensao/dist/ (firefox .xpi e chromium .zip)
```
Firefox de teste: `about:debugging` → *Carregar extensão temporária* → `extensao/dist/firefox/manifest.json`.

## Como a IA sabe usar o KTN Bridge?

1. **Automático via MCP:** ao conectar em `http://127.0.0.1:7788/mcp?agent=<nome>`, o servidor envia automaticamente as **instruções de uso**, todas as **13 ferramentas** com schemas claros, **Prompts** prontos e o recurso `bridge://guia`.
2. **Conectar em 1 clique:** no painel (`http://127.0.0.1:7788`) ou via terminal:
   ```bash
   cd hub
   npm run conectar -- ktn-office
   npm run conectar                 # todas as IAs encontradas
   npm run conectar -- claude-code
   npm run conectar -- claude-desktop
   npm run conectar -- codex        # Codex CLI + app ChatGPT
   npm run conectar -- copilot      # Copilot CLI + app GitHub Copilot
   npm run conectar -- antigravity  # Antigravity CLI + app
   ```
3. **Para scripts e IAs sem MCP (REST API):**
   - API REST: `http://127.0.0.1:7788/api/v1/*`
   - OpenAPI 3.1: `http://127.0.0.1:7788/openapi.json`
   - Guia automático para LLMs: `http://127.0.0.1:7788/llms.txt`
4. **Skill / Guia opcional:** veja [`docs/SKILL.md`](docs/SKILL.md) e [`docs/INSTRUCOES-IA.md`](docs/INSTRUCOES-IA.md).

---

## Ferramentas disponíveis (MCP e REST)

| Ferramenta MCP | Rota REST | O que faz | Confirmação |
|---|---|---|---|
| `listar_abas` | `GET /api/v1/abas` | Lista abas abertas (mascara sites protegidos) | Não |
| `abrir_aba` | `POST /api/v1/abrir` | Abre nova aba em domínio liberado | Não |
| `ativar_aba` | `POST /api/v1/ativar` | Troca para uma aba pelo ID | Não |
| `navegar` | `POST /api/v1/navegar` | Navega para URL em domínio liberado | Não |
| `ler_pagina` | `POST /api/v1/ler` | Lê texto + elementos interativos com refs (`e1`, `e2`…) | Não |
| `extrair_texto` | `POST /api/v1/extrair` | Extrai texto ou HTML (página ou seletor CSS) | Não |
| `rolar_pagina` | `POST /api/v1/rolar` | Rola a página ou até um elemento | Não |
| `screenshot` | `POST /api/v1/screenshot` | Tira print PNG da aba visível | Não |
| `clicar` | `POST /api/v1/clicar` | Clica por `ref` ou seletor CSS | **Sim** |
| `digitar` | `POST /api/v1/digitar` | Preenche campo por `ref` ou seletor CSS | **Sim** |
| `enviar_formulario` | `POST /api/v1/enviar` | Envia formulário | **Sim** |
| `executar_js` | `POST /api/v1/js` | Executa JavaScript na aba | **Sim** |
| `fechar_aba` | `POST /api/v1/fechar` | Fecha uma aba | **Sim** |

---

## Testes

```bash
cd hub
npm run typecheck
npm test
node ../extensao/scripts/build.mjs
```

---

## Licença

MIT — veja [`LICENSE`](LICENSE).
