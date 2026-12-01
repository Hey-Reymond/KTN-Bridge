/**
 * Empacota a extensão KTN Bridge para:
 *  - Firefox (principal): extensao/dist/firefox/ e extensao/dist/ktn-bridge-firefox.xpi
 *  - Chromium (secundário): extensao/dist/chromium/ e extensao/dist/ktn-bridge-chromium.zip
 *
 * Zero dependências externas: funciona igual no Windows, Ubuntu e macOS.
 */
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(RAIZ, "src");
const DIST = path.join(RAIZ, "dist");

// ---------- CRC32 + PNG mínimo ----------
const CRC_TABELA = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABELA[i] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABELA[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(tipo, dados) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(dados.length, 0);
  const t = Buffer.from(tipo, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([t, dados])), 0);
  return Buffer.concat([len, t, dados, crcBuf]);
}

function gerarIconePng(tamanho) {
  const raw = Buffer.alloc((tamanho * 4 + 1) * tamanho);
  const rCanto = tamanho * 0.22;
  const cx = tamanho / 2;
  const cy = tamanho * 0.56;
  const rExt = tamanho * 0.34;
  const rInt = tamanho * 0.21;

  for (let y = 0; y < tamanho; y++) {
    const row = y * (tamanho * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < tamanho; x++) {
      const idx = row + 1 + x * 4;
      // Retângulo arredondado
      const dx = Math.max(0, Math.abs(x + 0.5 - tamanho / 2) - (tamanho / 2 - rCanto));
      const dy = Math.max(0, Math.abs(y + 0.5 - tamanho / 2) - (tamanho / 2 - rCanto));
      const dentro = dx * dx + dy * dy <= rCanto * rCanto;
      if (!dentro) {
        raw[idx] = raw[idx + 1] = raw[idx + 2] = raw[idx + 3] = 0;
        continue;
      }
      // Gradiente Firefox-laranja -> índigo KTN
      const t = (x + y) / (tamanho * 2);
      let r = Math.round(255 * (1 - t) + 125 * t);
      let g = Math.round(123 * (1 - t) + 145 * t);
      let b = Math.round(57 * (1 - t) + 255 * t);

      // Arco de ponte branco no centro
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const noArco = y <= cy + tamanho * 0.14 && dist <= rExt && dist >= rInt;
      const naBase = Math.abs(y + 0.5 - (cy + tamanho * 0.14)) <= tamanho * 0.055 && Math.abs(x + 0.5 - cx) <= rExt;
      if (noArco || naBase) {
        r = 255; g = 255; b = 255;
      }
      raw[idx] = r; raw[idx + 1] = g; raw[idx + 2] = b; raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(tamanho, 0);
  ihdr.writeUInt32BE(tamanho, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- Empacotador ZIP/XPI puro ----------
function listarArquivos(dir, base = "") {
  const out = [];
  for (const item of readdirSync(dir)) {
    const abs = path.join(dir, item);
    const rel = base ? `${base}/${item}` : item;
    if (statSync(abs).isDirectory()) out.push(...listarArquivos(abs, rel));
    else out.push({ abs, rel });
  }
  return out;
}

function criarZip(pastaOrigem, arquivoDestino) {
  const arquivos = listarArquivos(pastaOrigem);
  const locais = [];
  const centrais = [];
  let offset = 0;

  for (const arq of arquivos) {
    const nomeBuf = Buffer.from(arq.rel, "utf8");
    const dados = readFileSync(arq.abs);
    const comp = zlib.deflateRawSync(dados);
    const crc = crc32(dados);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(dados.length, 22);
    local.writeUInt16LE(nomeBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locais.push(local, nomeBuf, comp);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(dados.length, 24);
    central.writeUInt16LE(nomeBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrais.push(central, nomeBuf);

    offset += local.length + nomeBuf.length + comp.length;
  }

  const centralBuf = Buffer.concat(centrais);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(0, 4);
  fim.writeUInt16LE(0, 6);
  fim.writeUInt16LE(arquivos.length, 8);
  fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(centralBuf.length, 12);
  fim.writeUInt32LE(offset, 16);
  fim.writeUInt16LE(0, 20);

  writeFileSync(arquivoDestino, Buffer.concat([...locais, centralBuf, fim]));
}

// ---------- Build Firefox (principal) + Chromium ----------
rmSync(DIST, { recursive: true, force: true });
const baseManifest = JSON.parse(readFileSync(path.join(SRC, "manifest.base.json"), "utf8"));

const COMUNS = ["compat.js", "protecao.js", "background.js", "content.js", "popup.html", "popup.js", "options.html", "options.js", "painel.html", "painel.js", "provedores.js"];

function montarAlvo(alvo, extraArquivos, nomePacote) {
  const dir = path.join(DIST, alvo);
  mkdirSync(path.join(dir, "icons"), { recursive: true });
  const override = JSON.parse(readFileSync(path.join(SRC, `manifest.${alvo}.json`), "utf8"));
  const manifest = { ...baseManifest, ...override };
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  for (const arq of [...COMUNS, ...extraArquivos]) {
    copyFileSync(path.join(SRC, arq), path.join(dir, arq));
  }
  writeFileSync(path.join(dir, "icons", "icon48.png"), gerarIconePng(48));
  writeFileSync(path.join(dir, "icons", "icon128.png"), gerarIconePng(128));

  const pacote = path.join(DIST, nomePacote);
  criarZip(dir, pacote);
  console.log(`OK [${alvo}]: ${dir} -> ${pacote}`);
}

montarAlvo("firefox", [], "ktn-bridge-firefox.xpi");
montarAlvo("chromium", ["sw.js"], "ktn-bridge-chromium.zip");
