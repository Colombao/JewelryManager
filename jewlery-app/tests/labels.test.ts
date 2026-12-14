import { describe, expect, it } from "vitest";
import {
  buildLabelContent,
  chunkIntoRows,
  clampStockValue,
  code128Codes,
  DEFAULT_LABEL_STOCK,
  labelColumnX,
  parseLabelStock,
  code128Modules,
  DEFAULT_LABEL_CONFIG,
  fitFontSize,
  formatLabelPrice,
  getLabelFieldValue,
  BRINCO_DESIGN,
  LABEL_MODELS,
  labelModelFor,
  rabichoDesign,
  layoutBarcode,
  parseLabelConfig,
  sanitizeBarcodeData,
  type LabelProduct,
} from "@/lib/labels";

const product: LabelProduct = {
  id: 1,
  code: "AN-001",
  sku: "SKU-1",
  reference: "REF9",
  barcode: null,
  name: "Anel Solitário",
  priceLevel1: "59.9",
  priceLevel2: "49.9",
  priceLevel3: null,
  adjustedPrice: null,
};

describe("code128", () => {
  it("usa o subconjunto C para dígitos em quantidade par", () => {
    // 105 + 12*1 + 34*2 = 185 -> 185 % 103 = 82
    expect(code128Codes("1234")).toEqual([105, 12, 34, 82, 106]);
  });

  it("usa o subconjunto B para texto", () => {
    // 104 + 33*1 + 34*2 + 35*3 = 310 -> 310 % 103 = 1
    expect(code128Codes("ABC")).toEqual([104, 33, 34, 35, 1, 106]);
  });

  it("usa o subconjunto B para quantidade ímpar de dígitos", () => {
    expect(code128Codes("123")[0]).toBe(104);
  });

  it("tira acentos e devolve vazio sem dado", () => {
    expect(sanitizeBarcodeData(" código ")).toBe("codigo");
    expect(code128Codes("")).toEqual([]);
    expect(code128Codes("   ")).toEqual([]);
  });

  it("cada símbolo tem 11 módulos e a parada 13", () => {
    const modules = code128Modules("AB-12");
    const symbols = code128Codes("AB-12").length;
    expect(modules.reduce((a, b) => a + b, 0)).toBe((symbols - 1) * 11 + 13);
  });
});

describe("layoutBarcode", () => {
  it("usa módulo de 2 pontos quando cabe e centraliza", () => {
    const layout = layoutBarcode("1234")!;
    expect(layout.moduleWidth).toBe(0.25);
    expect(layout.tooDense).toBe(false);
    const first = layout.bars[0];
    const last = layout.bars[layout.bars.length - 1];
    const center = (first.x + last.x + last.width) / 2;
    expect(center).toBeCloseTo(BRINCO_DESIGN.bars.centerX, 6);
  });

  it("marca como denso quando não cabe nem com 1 ponto", () => {
    const layout = layoutBarcode("PRODUTO-MUITO-LONGO-123")!;
    expect(layout.tooDense).toBe(true);
    expect(layout.width).toBeCloseTo(BRINCO_DESIGN.bars.maxWidth, 6);
  });

  it("devolve null sem dado", () => {
    expect(layoutBarcode("")).toBeNull();
  });
});

describe("campos da etiqueta", () => {
  it("formata preço em reais", () => {
    expect(formatLabelPrice("59.9")).toBe("R$ 59,90");
    expect(formatLabelPrice(null)).toBe("");
  });

  it("código de barras cai para SKU e depois código", () => {
    expect(getLabelFieldValue(product, "barcode")).toBe("SKU-1");
    expect(getLabelFieldValue({ ...product, sku: null }, "barcode")).toBe("AN-001");
    expect(getLabelFieldValue({ ...product, barcode: "789" }, "barcode")).toBe("789");
  });

  it("preço de venda usa o ajustado antes do Nvl 1", () => {
    expect(getLabelFieldValue(product, "price")).toBe("R$ 59,90");
    expect(getLabelFieldValue({ ...product, adjustedPrice: "65" }, "price")).toBe("R$ 65,00");
  });

  it("monta o conteúdo com a configuração padrão", () => {
    expect(buildLabelContent(product, DEFAULT_LABEL_CONFIG)).toEqual({
      topLeft: "AN-001",
      bottomLeft: "R$ 59,90",
      barcode: "SKU-1",
    });
  });

  it("ignora configuração salva inválida", () => {
    expect(parseLabelConfig("{quebrado")).toEqual(DEFAULT_LABEL_CONFIG);
    expect(parseLabelConfig(JSON.stringify({ topLeft: "name", barcode: "price" }))).toEqual({
      ...DEFAULT_LABEL_CONFIG,
      topLeft: "name",
    });
  });
});

describe("bobina", () => {
  it("padrão do BarTender: 100 x 15 com 2 etiquetas de 46 mm", () => {
    expect(parseLabelStock(null)).toEqual(DEFAULT_LABEL_STOCK);
    expect(DEFAULT_LABEL_STOCK.pageWidth).toBe(100);
    expect(DEFAULT_LABEL_STOCK.columns).toBe(2);
    expect(labelColumnX(DEFAULT_LABEL_STOCK, 0)).toBe(0);
    expect(labelColumnX(DEFAULT_LABEL_STOCK, 1)).toBe(50);
  });

  it("aplica margem e ajuste fino na posição da coluna", () => {
    const stock = { ...DEFAULT_LABEL_STOCK, marginLeft: 2, offsetX: -1 };
    expect(labelColumnX(stock, 1)).toBe(2 - 1 + 50);
  });

  it("limita valores salvos e ignora lixo", () => {
    const stock = parseLabelStock(
      JSON.stringify({ columns: 2.6, offsetX: 99, labelWidth: "x", rotation: 45 })
    );
    expect(stock.columns).toBe(3);
    expect(stock.offsetX).toBe(20);
    expect(stock.labelWidth).toBe(DEFAULT_LABEL_STOCK.labelWidth);
    expect(stock.rotation).toBe(0);
    expect(parseLabelStock("{quebrado")).toEqual(DEFAULT_LABEL_STOCK);
    expect(clampStockValue("columns", 0)).toBe(1);
    expect(DEFAULT_LABEL_STOCK.scale).toBe(100);
    expect(clampStockValue("scale", 500)).toBe(200);
    expect(parseLabelStock(JSON.stringify({ scale: 158 })).scale).toBe(158);
  });

  it("3 etiquetas em fileiras de 2 ocupam 2 fileiras, a última com 1 vazia", () => {
    expect(chunkIntoRows(["a", "b", "c"], 2)).toEqual([
      ["a", "b"],
      ["c", null],
    ]);
    expect(chunkIntoRows([], 2)).toEqual([]);
  });
});

describe("modelos", () => {
  it("brincos vão na cartela e o resto no rabicho", () => {
    expect(labelModelFor({ name: "X", category: { name: "BR-ALE Dourado 3 ml" } })).toBe("brinco");
    expect(labelModelFor({ name: "X", category: { name: "BRINCO OURO" } })).toBe("brinco");
    expect(labelModelFor({ name: "Brinco argola", category: null })).toBe("brinco");
    expect(labelModelFor({ name: "X", category: { name: "ANÉIS-ALE Dourado 10 ml" } })).toBe("rabicho");
    expect(labelModelFor({ name: "X", category: { name: "PUL-ALE Dourado 7 ml" } })).toBe("rabicho");
    expect(labelModelFor({ name: "Bracelete", category: null })).toBe("rabicho");
  });

  it("rabicho põe o texto na metade esquerda e as barras na direita", () => {
    const d = rabichoDesign(52, 12);
    expect(d.foldX).toBe(26);
    expect(d.topLeft.x).toBe(13);
    expect(d.bars.centerX).toBe(39);
    expect(d.bars.top + d.bars.height).toBeLessThan(d.underBars.y - d.underBars.size * 0.7);
    expect(d.topLeft.max).toBeLessThanOrEqual(26);
  });

  it("cada modelo lê a bobina salva sobre o próprio padrão", () => {
    const rabicho = LABEL_MODELS.rabicho.defaultStock;
    expect(parseLabelStock(null, rabicho)).toEqual(rabicho);
    expect(parseLabelStock(JSON.stringify({ marginLeft: 5 }), rabicho)).toEqual({ ...rabicho, marginLeft: 5 });
    expect(LABEL_MODELS.brinco.storageSuffix).toBe("");
  });

  it("código de barras respeita a largura da metade do rabicho", () => {
    const d = rabichoDesign(52, 12);
    const layout = layoutBarcode("BR01", d.bars)!;
    expect(layout.width).toBeLessThanOrEqual(d.bars.maxWidth);
    const first = layout.bars[0];
    const last = layout.bars[layout.bars.length - 1];
    expect((first.x + last.x + last.width) / 2).toBeCloseTo(39, 6);
  });
});

describe("fitFontSize", () => {
  const measure = (text: string, size: number) => text.length * size * 0.5;

  it("mantém a fonte quando cabe", () => {
    expect(fitFontSize("abc", 4, 21, measure)).toBe(4);
  });

  it("reduz na proporção quando passa da largura", () => {
    // 20 caracteres * 4 * 0.5 = 40 mm -> metade da fonte para caber em 20 mm
    expect(fitFontSize("x".repeat(20), 4, 20, measure)).toBeCloseTo(2, 6);
  });
});
