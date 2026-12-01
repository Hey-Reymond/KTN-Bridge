// Proteção usada no modo painel (sem hub): os mesmos sites protegidos do hub.
// Gerado a partir de hub/src/seguranca.ts (DOMINIOS_BLOQUEADOS_PADRAO) — mantenha os dois iguais.
globalThis.KTN_PROTEGIDOS = ["itau.com.br", "bradesco.com.br", "bb.com.br", "santander.com.br", "caixa.gov.br", "nubank.com.br", "inter.co", "btgpactual.com", "c6bank.com.br", "sicredi.com.br", "sicoob.com.br", "banrisul.com.br", "original.com.br", "neon.com.br", "picpay.com", "mercadopago.com.br", "pagseguro.uol.com.br", "paypal.com", "stripe.com", "wise.com", "chase.com", "bankofamerica.com", "wellsfargo.com", "gov.br", "receita.fazenda.gov.br", "1password.com", "bitwarden.com", "lastpass.com", "dashlane.com", "keepersecurity.com", "nordpass.com", "accounts.google.com", "myaccount.google.com", "login.microsoftonline.com", "account.microsoft.com", "appleid.apple.com", "icloud.com"];

globalThis.ktnAvaliarUrl = function (url) {
  let u;
  try { u = new URL(String(url)); } catch { return { permitido: false, motivo: "Endereço inválido." }; }
  if (!/^https?:$/.test(u.protocol)) return { permitido: false, motivo: "Só páginas http(s) podem ser controladas." };
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const protegido = globalThis.KTN_PROTEGIDOS.find((d) => host === d || host.endsWith("." + d));
  if (protegido) return { permitido: false, motivo: `"${host}" é protegido (banco, governo, senhas ou conta) e não pode ser controlado por IA.` };
  return { permitido: true, dominio: host };
};
