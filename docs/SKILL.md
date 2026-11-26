---
name: ktn-bridge
description: Controla a sessão real do navegador Firefox (ou Chromium) do usuário via KTN Bridge (MCP e REST local em 127.0.0.1:7788) com aprovação por domínio e confirmação de escrita. Use quando precisar abrir abas, ler páginas já logadas, preencher formulários, clicar, rodar JS ou tirar prints no navegador do usuário.
---

# KTN Bridge — Guia para Agentes de IA

Você tem acesso ao navegador real do usuário (principalmente **Firefox**) através do servidor local **KTN Bridge** (`http://127.0.0.1:7788`).

## Fluxo recomendado (econômico em tokens e confiável)

1. **Verifique o que está aberto:** chame `listar_abas` primeiro. Ele mostra o `id`, título, domínio e se cada aba já está liberada.
2. **Leia antes de agir:** chame `ler_pagina` na aba desejada. Ela devolve o texto principal resumido e uma lista de elementos interativos com referências curtas (`e1`, `e2`, `e3`…).
3. **Aja por referência:** passe `ref: "e1"` em `clicar`, `digitar` ou `enviar_formulario`. Evite chutar seletores CSS complexos ou injetar JavaScript quando `clicar`/`digitar` resolvem.
4. **Confira o resultado:** após navegar ou enviar um formulário, use `ler_pagina` ou `screenshot` para confirmar o estado final.

## Regras de segurança

- **Apenas domínios liberados:** se uma ferramenta responder que o domínio ainda não foi liberado, avise o usuário para clicar no ícone do KTN Bridge no Firefox e aprovar o domínio (ou liberar em `http://127.0.0.1:7788`).
- **Sites sensíveis bloqueados por padrão:** bancos, governo e gerenciadores de senha são protegidos automaticamente. Nunca tente contornar esse bloqueio.
- **Confirmação do usuário:** ações que modificam algo (`clicar`, `digitar`, `enviar_formulario`, `executar_js`, `fechar_aba`) podem aguardar o clique de **Permitir** do usuário no painel local. Antes de ações importantes (postar, comprar, apagar, enviar formulário), explique claramente o que você vai fazer.

## Uso via API REST (para scripts ou IAs sem MCP)

- Base: `http://127.0.0.1:7788/api/v1`
- Documentação automática: `GET http://127.0.0.1:7788/openapi.json` e `GET http://127.0.0.1:7788/llms.txt`
- Identifique seu agente/script no cabeçalho `X-Agent: meu-script` para aparecer no log de auditoria.
