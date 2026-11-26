// Camada fina de compatibilidade: Firefox nativo (`browser`) primeiro, fallback para `chrome` (Chromium).
const api = typeof globalThis.browser !== "undefined" ? globalThis.browser : globalThis.chrome;
globalThis.ktnBrowser = api;

globalThis.ktnDetectarNavegador = async function () {
  try {
    if (typeof api.runtime?.getBrowserInfo === "function") {
      const info = await api.runtime.getBrowserInfo();
      return { nome: (info.name || "Firefox").toLowerCase(), versao: info.version || "" };
    }
  } catch { /* Chromium não tem getBrowserInfo */ }
  return { nome: "chromium", versao: "" };
};
