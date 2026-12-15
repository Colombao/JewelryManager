/**
 * Etiquetas para a Argox OS-214 plus (203 dpi), em dois modelos de bobina:
 * - Brinco: cartela com 2 etiquetas de 46 x 15 mm por fileira (medido do Documento3.btw).
 * - Rabicho: 1 etiqueta por fileira, corpo dobrável em duas metades + cauda (demais produtos).
 * Em ambos, uma metade leva dois textos e a outra o Code 128 com o valor embaixo.
 * Todas as medidas em milímetros; o SVG usa viewBox em mm.
 */

export const LABEL_FONT_FAMILY = '"Segoe UI", Calibri, Arial, sans-serif';

/**
 * Largura do módulo do código de barras, da mais larga para a mais fina: usa a maior que
 * couber no espaço (3 pontos só quando o espaço foi aumentado no editor; 2 pontos lê melhor;
 * 1 ponto é o mínimo).
 */
export const BARCODE_MODULE_WIDTHS = [0.375, 0.25, 0.125];

// ---------- Bobina (papel) ----------

/** 0 = normal; 90/270 = gira a página para drivers que imprimem de lado */
export type LabelRotation = 0 | 90 | 270;

/** Formato da bobina: cada página impressa é uma fileira com `columns` etiquetas. */
export interface LabelStock {
  pageWidth: number;
  columns: number;
  labelWidth: number;
  labelHeight: number;
  marginLeft: number;
  columnGap: number;
  /** Ajuste fino de alinhamento (mm), positivo = direita / baixo */
  offsetX: number;
  offsetY: number;
  /** Escala da impressão em %, para compensar driver que reduz ou amplia */
  scale: number;
  rotation: LabelRotation;
}

/** Brinco: página 100 x 15 mm, 2 colunas de 46 x 15 mm, 4 mm entre elas (Documento3.btw). */
export const DEFAULT_LABEL_STOCK: LabelStock = {
  pageWidth: 100,
  columns: 2,
  labelWidth: 46,
  labelHeight: 15,
  marginLeft: 0,
  columnGap: 4,
  offsetX: 0,
  offsetY: 0,
  scale: 100,
  rotation: 0,
};

/**
 * Rabicho: 1 por fileira. labelWidth/labelHeight são só o corpo impresso (as duas metades),
 * sem a cauda. Medido com régua na bobina: liner ~95 mm, corpo 51 x 11 mm (dobra no meio,
 * ~25,5 mm cada metade) a ~2 mm da borda, cauda até ~87 mm, ~13 mm de uma etiqueta à outra.
 * offsetX: na Argox a impressão saiu ~6 mm para a esquerda (texto e barras deslocados por
 * igual, "R$" cortado na borda e barras encostadas na dobra), então o padrão já compensa.
 */
export const DEFAULT_RABICHO_STOCK: LabelStock = {
  pageWidth: 95,
  columns: 1,
  labelWidth: 51,
  labelHeight: 11,
  marginLeft: 2,
  columnGap: 0,
  offsetX: 6,
  offsetY: 0,
  scale: 100,
  rotation: 0,
};

type NumericStockKey = Exclude<keyof LabelStock, "rotation">;

const STOCK_LIMITS: Record<NumericStockKey, [number, number]> = {
  pageWidth: [10, 120],
  columns: [1, 8],
  labelWidth: [5, 120],
  labelHeight: [5, 100],
  marginLeft: [0, 100],
  columnGap: [0, 40],
  offsetX: [-20, 20],
  offsetY: [-20, 20],
  scale: [50, 200],
};

export function clampStockValue(key: NumericStockKey, value: number): number {
  const [min, max] = STOCK_LIMITS[key];
  if (!Number.isFinite(value)) return DEFAULT_LABEL_STOCK[key];
  const n = key === "columns" ? Math.round(value) : value;
  return Math.min(max, Math.max(min, n));
}

export function parseLabelStock(raw: string | null, base: LabelStock = DEFAULT_LABEL_STOCK): LabelStock {
  let saved: Partial<Record<keyof LabelStock, unknown>> = {};
  try {
    saved = raw ? JSON.parse(raw) : {};
  } catch {
    saved = {};
  }
  const stock = { ...base };
  for (const key of Object.keys(STOCK_LIMITS) as NumericStockKey[]) {
    if (typeof saved[key] === "number") stock[key] = clampStockValue(key, saved[key] as number);
  }
  if (saved.rotation === 0 || saved.rotation === 90 || saved.rotation === 270) {
    stock.rotation = saved.rotation;
  }
  return stock;
}

/** Posição horizontal (mm) da etiqueta na coluna `column` da fileira. */
export function labelColumnX(stock: LabelStock, column: number): number {
  return stock.marginLeft + stock.offsetX + column * (stock.labelWidth + stock.columnGap);
}

/** Quebra a lista em fileiras de `columns`, completando a última com vazio. */
export function chunkIntoRows<T>(items: T[], columns: number): (T | null)[][] {
  const size = Math.max(1, Math.floor(columns));
  const rows: (T | null)[][] = [];
  for (let i = 0; i < items.length; i += size) {
    const row: (T | null)[] = items.slice(i, i + size);
    while (row.length < size) row.push(null);
    rows.push(row);
  }
  return rows;
}

// ---------- Desenho da etiqueta ----------

export interface TextSlot {
  x: number;
  /** Linha de base do texto */
  y: number;
  size: number;
  /** Largura máxima; acima disso a fonte diminui */
  max: number;
}

export interface BarsSlot {
  centerX: number;
  top: number;
  height: number;
  maxWidth: number;
}

export interface LabelDesign {
  width: number;
  height: number;
  topLeft: TextSlot;
  bottomLeft: TextSlot;
  bars: BarsSlot;
  underBars: TextSlot;
  /** Onde a etiqueta dobra (rabicho), para o teste de alinhamento */
  foldX?: number;
}

/** Brinco 46 x 15: medido do Documento3.btw (o topo fica livre por causa do furo). */
export const BRINCO_DESIGN: LabelDesign = {
  width: 46,
  height: 15,
  topLeft: { x: 13.6, y: 8.9, size: 3.4, max: 21 },
  bottomLeft: { x: 13.6, y: 13.5, size: 3.6, max: 21 },
  bars: { centerX: 34.7, top: 5.8, height: 4.2, maxWidth: 17 },
  underBars: { x: 34.7, y: 13.4, size: 3.4, max: 17 },
};

/**
 * Rabicho: textos na metade esquerda, código de barras na direita, proporcional ao corpo.
 * Fontes um pouco menores e ~2,5 mm livres de cada lado da metade, para sobrar folga
 * se a bobina correr um pouco para o lado.
 */
export function rabichoDesign(width: number, height: number): LabelDesign {
  const half = width / 2;
  const textX = half / 2;
  const barsX = half + half / 2;
  return {
    width,
    height,
    topLeft: { x: textX, y: height * 0.42, size: Math.min(height * 0.27, 3), max: half - 5 },
    bottomLeft: { x: textX, y: height * 0.84, size: Math.min(height * 0.29, 3.2), max: half - 5 },
    bars: { centerX: barsX, top: height * 0.1, height: height * 0.47, maxWidth: half - 5 },
    underBars: { x: barsX, y: height * 0.86, size: Math.min(height * 0.25, 2.8), max: half - 5 },
    foldX: half,
  };
}

// ---------- Layout personalizado (editor) ----------

export type LayoutElementId = "topLeft" | "bottomLeft" | "bars" | "underBars";
export type TextElementId = Exclude<LayoutElementId, "bars">;

export const LAYOUT_ELEMENTS: { id: LayoutElementId; label: string }[] = [
  { id: "topLeft", label: "Texto de cima" },
  { id: "bottomLeft", label: "Texto de baixo" },
  { id: "bars", label: "Código de barras" },
  { id: "underBars", label: "Texto das barras" },
];

/** Só os elementos que o usuário mexeu; o resto vem do desenho padrão do modelo. */
export type LabelLayout = Partial<Pick<LabelDesign, LayoutElementId>>;

const MIN_FONT = 1;
const MAX_FONT = 12;
const MIN_BARS = 1;

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/** Arredonda para 0,05 mm: precisão de sobra para 203 dpi (1 ponto = 0,125 mm). */
export function roundMm(value: number) {
  return Math.round(value * 20) / 20;
}

export function clampTextSlot(slot: TextSlot, width: number, height: number): TextSlot {
  return {
    x: roundMm(clamp(slot.x, 0, width)),
    y: roundMm(clamp(slot.y, 0, height)),
    size: roundMm(clamp(slot.size, MIN_FONT, MAX_FONT)),
    max: roundMm(clamp(slot.max, 2, width)),
  };
}

export function clampBarsSlot(slot: BarsSlot, width: number, height: number): BarsSlot {
  const barsHeight = clamp(slot.height, MIN_BARS, height);
  return {
    centerX: roundMm(clamp(slot.centerX, 0, width)),
    top: roundMm(clamp(slot.top, 0, height - barsHeight)),
    height: roundMm(barsHeight),
    maxWidth: roundMm(clamp(slot.maxWidth, 3, width)),
  };
}

function isNumberRecord<K extends string>(value: unknown, keys: K[]): value is Record<K, number> {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return keys.every((k) => typeof record[k] === "number" && Number.isFinite(record[k]));
}

/** Lê o layout salvo, descartando elementos com valores inválidos. */
export function parseLabelLayout(raw: string | null): LabelLayout {
  let saved: Record<string, unknown> = {};
  try {
    saved = raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
  if (!saved || typeof saved !== "object") return {};

  const layout: LabelLayout = {};
  for (const id of ["topLeft", "bottomLeft", "underBars"] as const) {
    if (isNumberRecord(saved[id], ["x", "y", "size", "max"])) layout[id] = saved[id] as TextSlot;
  }
  if (isNumberRecord(saved.bars, ["centerX", "top", "height", "maxWidth"])) {
    layout.bars = saved.bars as BarsSlot;
  }
  return layout;
}

/** Desenho padrão com os elementos personalizados por cima, sempre dentro da etiqueta. */
export function applyLabelLayout(base: LabelDesign, layout: LabelLayout): LabelDesign {
  const { width, height } = base;
  return {
    ...base,
    topLeft: layout.topLeft ? clampTextSlot(layout.topLeft, width, height) : base.topLeft,
    bottomLeft: layout.bottomLeft ? clampTextSlot(layout.bottomLeft, width, height) : base.bottomLeft,
    underBars: layout.underBars ? clampTextSlot(layout.underBars, width, height) : base.underBars,
    bars: layout.bars ? clampBarsSlot(layout.bars, width, height) : base.bars,
  };
}

/** Move um elemento dx/dy mm a partir da posição atual do desenho. */
export function moveLayoutElement(
  design: LabelDesign,
  id: LayoutElementId,
  dx: number,
  dy: number
): LabelLayout {
  const { width, height } = design;
  if (id === "bars") {
    const bars = design.bars;
    return { bars: clampBarsSlot({ ...bars, centerX: bars.centerX + dx, top: bars.top + dy }, width, height) };
  }
  const slot = design[id];
  return { [id]: clampTextSlot({ ...slot, x: slot.x + dx, y: slot.y + dy }, width, height) } as LabelLayout;
}

// ---------- Modelos ----------

export type LabelModelId = "brinco" | "rabicho";

export interface LabelModel {
  id: LabelModelId;
  name: string;
  description: string;
  defaultStock: LabelStock;
  /** Sufixo das chaves de armazenamento ("" mantém as chaves já salvas do brinco) */
  storageSuffix: string;
  /** Sufixo extra só da bobina: trocar descarta a bobina salva sem perder os campos escolhidos */
  stockStorageVersion?: string;
  design: (stock: LabelStock) => LabelDesign;
}

export const LABEL_MODELS: Record<LabelModelId, LabelModel> = {
  brinco: {
    id: "brinco",
    name: "Brinco",
    description: "Cartela com 2 etiquetas por fileira",
    defaultStock: DEFAULT_LABEL_STOCK,
    storageSuffix: "",
    design: () => BRINCO_DESIGN,
  },
  rabicho: {
    id: "rabicho",
    name: "Rabicho",
    description: "Anéis, pulseiras, correntes e demais produtos",
    defaultStock: DEFAULT_RABICHO_STOCK,
    storageSuffix: ".rabicho",
    // .v2: descarta a bobina salva antes da correção de alinhamento (offsetX 0 → 6)
    stockStorageVersion: ".v2",
    design: (stock) => rabichoDesign(stock.labelWidth, stock.labelHeight),
  },
};

/** Brincos vão na cartela; o resto no rabicho. Pela categoria (BR-..., BRINCO ...) ou nome. */
export function isEarring(product: { name?: string | null; category?: { name?: string | null } | null }) {
  const text = `${product.category?.name ?? ""} ${product.name ?? ""}`;
  return /(^|\s)BR-|BRINCO/i.test(text);
}

export function labelModelFor(product: Parameters<typeof isEarring>[0]): LabelModelId {
  return isEarring(product) ? "brinco" : "rabicho";
}

// ---------- Code 128 ----------

// Tabela padrão do Code 128 (valores 0 a 106): larguras barra/espaço em módulos
const CODE128_PATTERNS = (
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 " +
  "221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 " +
  "221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 " +
  "212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 " +
  "231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 " +
  "231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 " +
  "314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 " +
  "112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 " +
  "111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 " +
  "214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 " +
  "114131 311141 411131 211412 211214 211232 2331112"
).split(" ");

const START_B = 104;
const START_C = 105;
const STOP = 106;

/** Code 128 só aceita ASCII: tira acentos e caracteres fora da faixa. */
export function sanitizeBarcodeData(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\x20-\x7E]/g, "")
    .trim();
}

/** Símbolos Code 128 (início, dados, verificador, fim). Vazio se não houver dado. */
export function code128Codes(data: string): number[] {
  const clean = sanitizeBarcodeData(data);
  if (!clean) return [];

  const codes: number[] = [];
  if (/^\d+$/.test(clean) && clean.length % 2 === 0) {
    // Só dígitos em quantidade par: subconjunto C, metade da largura
    codes.push(START_C);
    for (let i = 0; i < clean.length; i += 2) {
      codes.push(Number(clean.slice(i, i + 2)));
    }
  } else {
    codes.push(START_B);
    for (const ch of clean) codes.push(ch.charCodeAt(0) - 32);
  }

  const checksum =
    codes.reduce((sum, code, i) => sum + code * (i === 0 ? 1 : i), 0) % 103;
  return [...codes, checksum, STOP];
}

/** Larguras alternadas barra/espaço, em módulos, começando por barra. */
export function code128Modules(data: string): number[] {
  return code128Codes(data).flatMap((code) =>
    CODE128_PATTERNS[code].split("").map(Number)
  );
}

export interface BarcodeLayout {
  bars: { x: number; width: number }[];
  width: number;
  moduleWidth: number;
  /** Código longo demais: as barras ficaram mais finas que 1 ponto da impressora */
  tooDense: boolean;
}

export function layoutBarcode(data: string, slot: BarsSlot = BRINCO_DESIGN.bars): BarcodeLayout | null {
  const modules = code128Modules(data);
  if (modules.length === 0) return null;

  const total = modules.reduce((sum, n) => sum + n, 0);
  const { centerX, maxWidth } = slot;
  const fitting = BARCODE_MODULE_WIDTHS.find((m) => total * m <= maxWidth);
  const moduleWidth = fitting ?? maxWidth / total;
  const width = total * moduleWidth;

  const bars: { x: number; width: number }[] = [];
  let x = centerX - width / 2;
  modules.forEach((n, i) => {
    if (i % 2 === 0) bars.push({ x, width: n * moduleWidth });
    x += n * moduleWidth;
  });

  return { bars, width, moduleWidth, tooDense: fitting === undefined };
}

/** Diminui a fonte na proporção necessária para o texto caber em maxWidth. */
export function fitFontSize(
  text: string,
  size: number,
  maxWidth: number,
  measure: (text: string, size: number) => number
): number {
  const width = measure(text, size);
  return width > maxWidth && width > 0 ? (size * maxWidth) / width : size;
}

// ---------- Campos do produto ----------

export interface LabelProduct {
  id: number;
  code: string | null;
  sku: string | null;
  reference?: string | null;
  barcode?: string | null;
  name: string;
  priceLevel1: string | null;
  priceLevel2: string | null;
  priceLevel3: string | null;
  adjustedPrice: string | null;
}

export type LabelField =
  | "code"
  | "sku"
  | "reference"
  | "barcode"
  | "name"
  | "price"
  | "priceLevel1"
  | "priceLevel2"
  | "priceLevel3"
  | "none";

export type BarcodeField = Extract<LabelField, "code" | "sku" | "reference" | "barcode">;

export const LABEL_TEXT_OPTIONS: { value: LabelField; label: string }[] = [
  { value: "code", label: "Código" },
  { value: "name", label: "Nome" },
  { value: "price", label: "Preço de venda (ajustado ou Nvl 1)" },
  { value: "priceLevel1", label: "Preço Nvl 1" },
  { value: "priceLevel2", label: "Preço Nvl 2" },
  { value: "priceLevel3", label: "Preço Nvl 3" },
  { value: "sku", label: "SKU" },
  { value: "reference", label: "Referência" },
  { value: "barcode", label: "Código de barras" },
  { value: "none", label: "(vazio)" },
];

export const LABEL_BARCODE_OPTIONS: { value: BarcodeField; label: string }[] = [
  { value: "barcode", label: "Código de barras (ou SKU / código)" },
  { value: "code", label: "Código" },
  { value: "sku", label: "SKU" },
  { value: "reference", label: "Referência" },
];

export interface LabelConfig {
  topLeft: LabelField;
  bottomLeft: LabelField;
  barcode: BarcodeField;
}

export const DEFAULT_LABEL_CONFIG: LabelConfig = {
  topLeft: "code",
  bottomLeft: "price",
  barcode: "barcode",
};

export interface LabelContent {
  topLeft: string;
  bottomLeft: string;
  barcode: string;
}

function parseMoney(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = parseFloat(String(value).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export function formatLabelPrice(value: string | null | undefined): string {
  const n = parseMoney(value);
  if (n === null) return "";
  // O pt-BR separa "R$" do valor com espaço não separável; troca por espaço comum
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\s/g, " ");
}

export function getLabelFieldValue(product: LabelProduct, field: LabelField): string {
  const text = (v: string | null | undefined) => (v ?? "").trim();
  switch (field) {
    case "code":
      return text(product.code);
    case "sku":
      return text(product.sku);
    case "reference":
      return text(product.reference);
    case "barcode":
      return text(product.barcode) || text(product.sku) || text(product.code);
    case "name":
      return text(product.name);
    case "price":
      return formatLabelPrice(
        [product.adjustedPrice, product.priceLevel1, product.priceLevel2, product.priceLevel3].find(
          (v) => parseMoney(v) !== null
        )
      );
    case "priceLevel1":
      return formatLabelPrice(product.priceLevel1);
    case "priceLevel2":
      return formatLabelPrice(product.priceLevel2);
    case "priceLevel3":
      return formatLabelPrice(product.priceLevel3);
    default:
      return "";
  }
}

export function buildLabelContent(product: LabelProduct, config: LabelConfig): LabelContent {
  return {
    topLeft: getLabelFieldValue(product, config.topLeft),
    bottomLeft: getLabelFieldValue(product, config.bottomLeft),
    barcode: getLabelFieldValue(product, config.barcode),
  };
}

const FIELD_VALUES = new Set<string>(LABEL_TEXT_OPTIONS.map((o) => o.value));
const BARCODE_VALUES = new Set<string>(LABEL_BARCODE_OPTIONS.map((o) => o.value));

/** Lê a configuração salva, ignorando valores que não existem mais. */
export function parseLabelConfig(raw: string | null): LabelConfig {
  try {
    const saved = raw ? JSON.parse(raw) : {};
    return {
      topLeft: FIELD_VALUES.has(saved.topLeft) ? saved.topLeft : DEFAULT_LABEL_CONFIG.topLeft,
      bottomLeft: FIELD_VALUES.has(saved.bottomLeft)
        ? saved.bottomLeft
        : DEFAULT_LABEL_CONFIG.bottomLeft,
      barcode: BARCODE_VALUES.has(saved.barcode) ? saved.barcode : DEFAULT_LABEL_CONFIG.barcode,
    };
  } catch {
    return { ...DEFAULT_LABEL_CONFIG };
  }
}
