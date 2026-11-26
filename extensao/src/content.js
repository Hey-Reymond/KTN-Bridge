(() => {
  if (globalThis.__KTN_BRIDGE__) return;

  const SELETOR_INTERATIVO = [
    "a[href]",
    "button",
    "input",
    "textarea",
    "select",
    '[role="button"]',
    '[role="link"]',
    '[role="tab"]',
    '[role="menuitem"]',
    '[contenteditable="true"]',
  ].join(",");

  function visivel(el) {
    if (!el || !el.getBoundingClientRect) return false;
    const st = getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden" || st.opacity === "0") return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }

  function textoCurto(el) {
    const t = (el.innerText || el.textContent || el.getAttribute("aria-label") || el.getAttribute("title") || "").replace(/\s+/g, " ").trim();
    return t.slice(0, 120);
  }

  function localizarElemento(params) {
    if (params.ref) {
      const el = document.querySelector(`[data-ktn-ref="${CSS.escape(String(params.ref))}"]`);
      if (!el) throw new Error(`Elemento [${params.ref}] não encontrado. Rode ler_pagina novamente para atualizar as referências.`);
      return el;
    }
    if (params.seletor) {
      const el = document.querySelector(String(params.seletor));
      if (!el) throw new Error(`Nenhum elemento encontrado para o seletor: ${params.seletor}`);
      return el;
    }
    throw new Error("Informe ref ou seletor.");
  }

  function destacar(el) {
    try {
      const prev = el.style.outline;
      const prevOffset = el.style.outlineOffset;
      el.style.outline = "3px solid #ff7b39";
      el.style.outlineOffset = "2px";
      setTimeout(() => {
        el.style.outline = prev;
        el.style.outlineOffset = prevOffset;
      }, 900);
    } catch { /* ignora */ }
  }

  function definirValor(el, texto, limparAntes) {
    if (el.isContentEditable) {
      el.focus();
      el.textContent = limparAntes ? texto : (el.textContent || "") + texto;
      el.dispatchEvent(new InputEvent("input", { bubbles: true, data: texto }));
      return;
    }
    const novo = limparAntes ? texto : (el.value || "") + texto;
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, novo);
    else el.value = novo;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  globalThis.__KTN_BRIDGE__ = {
    executar(acao, params = {}) {
      switch (acao) {
        case "ler_pagina": {
          const maxEl = Math.min(300, Math.max(10, Number(params.maxElementos) || 120));
          const maxTxt = Math.min(30000, Math.max(500, Number(params.maxTexto) || 8000));
          // Limpa refs antigas antes de numerar novamente
          for (const antigo of document.querySelectorAll("[data-ktn-ref]")) antigo.removeAttribute("data-ktn-ref");
          const elementos = [];
          let i = 1;
          for (const el of document.querySelectorAll(SELETOR_INTERATIVO)) {
            if (elementos.length >= maxEl) break;
            if (!visivel(el)) continue;
            const ref = `e${i++}`;
            el.setAttribute("data-ktn-ref", ref);
            const tag = el.tagName.toLowerCase();
            const item = { ref, tag };
            if (el.type && tag === "input") item.tipo = el.type;
            const txt = textoCurto(el);
            if (txt) item.texto = txt;
            if (el.placeholder) item.placeholder = String(el.placeholder).slice(0, 80);
            if (tag === "input" && el.type === "password") item.valor = "[oculto]";
            else if ("value" in el && typeof el.value === "string" && el.value) item.valor = el.value.slice(0, 80);
            if (tag === "a" && el.href) item.href = String(el.href).slice(0, 160);
            elementos.push(item);
          }
          const textoBruto = (document.body?.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
          return {
            titulo: document.title,
            url: location.href,
            texto: textoBruto.length > maxTxt ? textoBruto.slice(0, maxTxt) + "\n…(cortado)" : textoBruto,
            elementos,
          };
        }

        case "extrair_texto": {
          const maxC = Math.min(50000, Math.max(200, Number(params.maxCaracteres) || 15000));
          const alvo = params.seletor ? document.querySelector(String(params.seletor)) : document.body;
          if (!alvo) throw new Error(`Seletor não encontrado: ${params.seletor}`);
          const bruto = params.formato === "html" ? alvo.outerHTML : (alvo.innerText || alvo.textContent || "");
          const limpo = bruto.trim();
          return {
            titulo: document.title,
            url: location.href,
            tamanhoOriginal: limpo.length,
            conteudo: limpo.length > maxC ? limpo.slice(0, maxC) + "\n…(cortado)" : limpo,
          };
        }

        case "clicar": {
          const el = localizarElemento(params);
          el.scrollIntoView({ behavior: "instant", block: "center" });
          destacar(el);
          el.click();
          return { ok: true, elemento: textoCurto(el) || el.tagName.toLowerCase(), url: location.href };
        }

        case "digitar": {
          const el = localizarElemento(params);
          el.scrollIntoView({ behavior: "instant", block: "center" });
          destacar(el);
          el.focus();
          definirValor(el, String(params.texto ?? ""), params.limparAntes !== false);
          if (params.pressionarEnter) {
            el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
            el.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true }));
          }
          return { ok: true, preenchido: true };
        }

        case "enviar_formulario": {
          const el = params.ref || params.seletor ? localizarElemento(params) : document.querySelector("form");
          if (!el) throw new Error("Nenhum formulário encontrado na página.");
          const form = el.tagName.toLowerCase() === "form" ? el : el.closest("form");
          if (!form) throw new Error("O elemento informado não pertence a um formulário.");
          destacar(form);
          if (typeof form.requestSubmit === "function") form.requestSubmit();
          else form.submit();
          return { ok: true, enviado: true };
        }

        case "rolar_pagina": {
          if (params.ref) {
            const el = localizarElemento(params);
            el.scrollIntoView({ behavior: "smooth", block: "center" });
            return { ok: true, scrollY: window.scrollY };
          }
          const px = Number(params.pixels) || 600;
          if (params.direcao === "topo") window.scrollTo({ top: 0, behavior: "smooth" });
          else if (params.direcao === "fim") window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
          else if (params.direcao === "cima") window.scrollBy({ top: -px, behavior: "smooth" });
          else window.scrollBy({ top: px, behavior: "smooth" });
          return { ok: true, scrollY: window.scrollY, alturaTotal: document.body.scrollHeight };
        }

        default:
          throw new Error(`Ação de página desconhecida: ${acao}`);
      }
    },
  };
})();
