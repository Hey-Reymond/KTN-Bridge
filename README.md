# 🦊 KTN Bridge

**Ponte universal aberta para controlar o seu Firefox (e navegadores baseados em Chromium) com qualquer IA do seu PC** — seja app desktop (Claude Desktop, Antigravity, ChatGPT), CLIs (Claude Code, Gemini CLI, Codex), scripts via API REST ou integrado ao **[KTN Office](https://github.com/Hey-Reymond/KTN-Office)**.

Feito pela **KTN Dev** com foco principal no **Firefox**.

---

## Por que o KTN Bridge?

- **Firefox em primeiro lugar:** extensões oficiais de IA costumam ser exclusivas de navegadores Chromium. O KTN Bridge nasce pensado para o **Firefox MV3** (`.xpi`), usando o mesmo código-base também para Chrome/Brave/Edge.
- **Uma ponte para TODAS as IAs:** em vez de instalar uma extensão diferente para cada IA, a extensão conecta ao hub local (`127.0.0.1:7788` via WebSocket) e o hub expõe **MCP + API REST** ao mesmo tempo.
- **Na sua sessão real:** roda no Firefox que você já está usando, evitando bloqueios de sites contra navegadores de robô.
- **Integrado ao KTN Office:** todas as IAs da sua equipe no KTN Office podem usar o mesmo navegador com as suas regras de segurança.

---

## Segurança em primeiro lugar

Controlar o navegador onde você está logado exige proteção real:

- **Só `127.0.0.1`:** o hub não escuta na rede externa e a extensão só conecta em `ws://127.0.0.1`.
- **Conexão automática segura:** você clica em **Conectar** uma vez na extensão e ela passa a se conectar sozinha ao hub deste PC (só `127.0.0.1`), sem código. O hub só aceita isso de extensões de navegador (origem `moz-extension://` / `chrome-extension://`, que sites não conseguem imitar) e dá para desligar no painel.
- **Código de 6 dígitos (opcional):** para scripts, ou se você desligar a conexão automática.
- **Domínios liberados um a um:** nada é lido ou controlado até você aprovar o domínio (em 1 clique no popup do Firefox ou no painel local).
- **Bancos, governo e cofres de senha bloqueados por padrão:** domínios sensíveis (Itaú, Bradesco, BB, Nubank, Caixa, gov.br, 1Password, Bitwarden, contas Google/Microsoft etc.) e páginas internas (`about:*`, `moz-extension:*`) são protegidos automaticamente — inclusive com título e URL mascarados em `listar_abas`.
- **Confirmação para ações que alteram algo:** clicar, digitar, enviar formulário, executar JavaScript e fechar aba pedem sua aprovação no painel antes de rodar.
- **Botão de pausa instantânea + log completo:** pause todas as IAs em 1 clique no popup do Firefox ou no painel, e acompanhe tudo no log ao vivo.

---

## Como rodar

Requisitos: **Node.js 20+** e **Firefox 121+** (ou Chrome/Brave/Edge).

### 1. Subir o Hub local

```bash
cd hub
npm install
npm start
```

Abra o painel local em `http://127.0.0.1:7788` — ele mostra o **código de pareamento de 6 dígitos**.

### 2. Empacotar e carregar a extensão no Firefox (principal)

```bash
node extensao/scripts/build.mjs
```

Isso gera:
- **Firefox (principal):** `extensao/dist/firefox/` e `extensao/dist/ktn-bridge-firefox.xpi`
- **Chromium (secundário):** `extensao/dist/chromium/` e `extensao/dist/ktn-bridge-chromium.zip`

**Para testar agora no Firefox:**
1. Abra `about:debugging#/runtime/this-firefox` no Firefox.
2. Clique em **Carregar extensão temporária…** e escolha `extensao/dist/firefox/manifest.json`.
3. Na página de boas-vindas que abre (ou no ícone do **KTN Bridge** na barra), clique em **Conectar**. Pronto: daqui pra frente ela reconecta sozinha sempre que o hub ou o KTN Office estiver aberto, mesmo se você abrir o navegador antes.
4. No site que quiser liberar, clique no ícone do KTN Bridge e clique em **Liberar este domínio**.

> **Instalação permanente no Firefox:** para instalar de forma definitiva no Firefox estável, envie `extensao/dist/ktn-bridge-firefox.xpi` para assinatura na Mozilla (AMO, pode ser *Self-distributed / Unlisted* sem publicar na loja).

**Para navegadores Chromium (Chrome, Brave, Edge):**
1. Abra `chrome://extensions` (ou `brave://extensions`), ative o **Modo do desenvolvedor**.
2. Clique em **Carregar sem compactação** e escolha `extensao/dist/chromium/`.

---

## Como a IA sabe usar o KTN Bridge?

1. **Automático via MCP:** ao conectar em `http://127.0.0.1:7788/mcp?agent=<nome>`, o servidor envia automaticamente as **instruções de uso**, todas as **13 ferramentas** com schemas claros, **Prompts** prontos e o recurso `bridge://guia`.
2. **Conectar em 1 clique:** no painel (`http://127.0.0.1:7788`) ou via terminal:
   ```bash
   cd hub
   npm run conectar -- ktn-office
   npm run conectar -- claude-code
   npm run conectar -- antigravity
   npm run conectar -- gemini-cli
   npm run conectar -- codex
   npm run conectar -- claude-desktop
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
