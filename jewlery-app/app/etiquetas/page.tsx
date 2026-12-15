"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal, flushSync } from "react-dom";
import toast from "react-hot-toast";
import { apiUrl } from "@/lib/api";
import {
  applyLabelLayout,
  buildLabelContent,
  chunkIntoRows,
  clampStockValue,
  DEFAULT_LABEL_CONFIG,
  LABEL_MODELS,
  labelModelFor,
  LABEL_BARCODE_OPTIONS,
  LABEL_TEXT_OPTIONS,
  labelColumnX,
  layoutBarcode,
  parseLabelConfig,
  parseLabelLayout,
  parseLabelStock,
  type BarcodeField,
  type LabelConfig,
  type LabelContent,
  type LabelField,
  type LabelLayout,
  type LabelProduct,
  type LayoutElementId,
  type LabelRotation,
  type LabelDesign,
  type LabelModelId,
  type LabelStock,
} from "@/lib/labels";
import MainLayout from "../components/MainLayout";
import RequireAuth from "../components/RequireAuth";
import LabelLayoutEditor from "./LabelLayoutEditor";
import LabelSvg from "./LabelSvg";

interface Product extends LabelProduct {
  quantity: number;
  active: boolean;
  category?: { id: number; name: string } | null;
}

const CONFIG_STORAGE_KEY = "empodere.etiquetas.config";
const STOCK_STORAGE_KEY = "empodere.etiquetas.papel";
const LAYOUT_STORAGE_KEY = "empodere.etiquetas.layout";
const MAX_COPIES = 999;
const PREVIEW_ROWS = 12;

const TEST_CONTENT: LabelContent = { topLeft: "TESTE", bottomLeft: "R$ 0,00", barcode: "1234" };
/** Exemplo do editor quando nenhum produto está marcado */
const SAMPLE_CONTENT: LabelContent = { topLeft: "PL06", bottomLeft: "R$ 109,00", barcode: "PL06" };

const noopSubscribe = () => () => {};

function clampCopies(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_COPIES, Math.max(0, Math.floor(value)));
}

/**
 * Cada página impressa é uma fileira da bobina (ex.: 100 x 15 mm com 2 etiquetas).
 * Com rotação, a página vira 15 x 100 e o conteúdo é girado para o driver que imprime de lado.
 */
function buildPrintCss(stock: LabelStock) {
  const rotated = stock.rotation !== 0;
  const pageW = rotated ? stock.labelHeight : stock.pageWidth;
  const pageH = rotated ? stock.pageWidth : stock.labelHeight;
  const rotate =
    stock.rotation === 90
      ? `translateX(${stock.labelHeight}mm) rotate(90deg)`
      : stock.rotation === 270
        ? `translateY(${stock.pageWidth}mm) rotate(-90deg)`
        : "";
  const transform = `${rotate} scale(${stock.scale / 100})`.trim();

  return `
.label-print-root { display: none; }
@media print {
  @page { size: ${pageW}mm ${pageH}mm; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
  body > *:not(.label-print-root) { display: none !important; }
  .label-print-root { display: block; }
  .label-print-page {
    position: relative; width: ${pageW}mm; height: ${pageH}mm;
    overflow: hidden; break-after: page; page-break-after: always;
  }
  .label-print-page:last-child { break-after: auto; page-break-after: auto; }
  .label-print-row {
    position: absolute; top: 0; left: 0;
    width: ${stock.pageWidth}mm; height: ${stock.labelHeight}mm;
    transform-origin: 0 0; transform: ${transform};
  }
}
`;
}

/** Uma fileira, em % da página: serve igual para a prévia e para a impressão. */
function LabelRow({
  row,
  stock,
  design,
  outline = false,
  showSlots = false,
}: {
  row: (LabelContent | null)[];
  stock: LabelStock;
  design: LabelDesign;
  outline?: boolean;
  showSlots?: boolean;
}) {
  const pctX = (mm: number) => `${(mm / stock.pageWidth) * 100}%`;
  const pctY = (mm: number) => `${(mm / stock.labelHeight) * 100}%`;

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      {row.map((content, column) => {
        if (!content && !showSlots) return null;
        return (
          <div
            key={column}
            style={{
              position: "absolute",
              left: pctX(labelColumnX(stock, column)),
              top: pctY(stock.offsetY),
              width: pctX(stock.labelWidth),
              height: "100%",
            }}
            className={showSlots ? "rounded-[3px] outline-1 outline-dashed outline-slate-300" : undefined}
          >
            {content && (
              <LabelSvg
                content={content}
                design={design}
                outline={outline}
                className="block h-full w-full"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function FieldSelect<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-500">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

type NumericStockKey = Exclude<keyof LabelStock, "rotation">;

function StockInput({
  label,
  field,
  stock,
  onChange,
  step = 0.5,
  hint,
}: {
  label: string;
  field: NumericStockKey;
  stock: LabelStock;
  onChange: (patch: Partial<LabelStock>) => void;
  step?: number;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-500" title={hint}>
        {label}
      </span>
      <input
        type="number"
        step={step}
        value={stock[field]}
        onChange={(e) => {
          if (e.target.value === "") return;
          onChange({ [field]: clampStockValue(field, Number(e.target.value)) });
        }}
        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm tabular-nums text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
      />
    </label>
  );
}

export default function Etiquetas() {
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [modelId, setModelId] = useState<LabelModelId>("brinco");
  const [showAllProducts, setShowAllProducts] = useState(false);
  // Seleção separada por modelo: cada um é uma bobina diferente na impressora
  const [copiesByModel, setCopiesByModel] = useState<Record<LabelModelId, Record<number, number>>>({
    brinco: {},
    rabicho: {},
  });
  const [printTest, setPrintTest] = useState(false);

  const model = LABEL_MODELS[modelId];
  const configKey = CONFIG_STORAGE_KEY + model.storageSuffix;
  const stockKey = STOCK_STORAGE_KEY + model.storageSuffix + (model.stockStorageVersion ?? "");
  const layoutKey = LAYOUT_STORAGE_KEY + model.storageSuffix;

  // false no servidor e na hidratação, true depois: evita divergência ao ler o localStorage
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const saved = useMemo(
    () =>
      isClient
        ? {
            config: parseLabelConfig(window.localStorage.getItem(configKey)),
            stock: parseLabelStock(window.localStorage.getItem(stockKey), model.defaultStock),
            layout: parseLabelLayout(window.localStorage.getItem(layoutKey)),
          }
        : { config: DEFAULT_LABEL_CONFIG, stock: model.defaultStock, layout: {} as LabelLayout },
    [isClient, configKey, stockKey, layoutKey, model.defaultStock]
  );
  const [configOverrides, setConfigOverrides] = useState<Partial<Record<LabelModelId, LabelConfig>>>({});
  const [stockOverrides, setStockOverrides] = useState<Partial<Record<LabelModelId, LabelStock>>>({});
  const [layoutOverrides, setLayoutOverrides] = useState<Partial<Record<LabelModelId, LabelLayout>>>({});
  const config = configOverrides[modelId] ?? saved.config;
  const stock = stockOverrides[modelId] ?? saved.stock;
  const layout = layoutOverrides[modelId] ?? saved.layout;
  const design = useMemo(() => applyLabelLayout(model.design(stock), layout), [model, stock, layout]);
  const customizedElements = Object.keys(layout) as LayoutElementId[];
  const copies = copiesByModel[modelId];

  function setCopies(update: (prev: Record<number, number>) => Record<number, number>) {
    setCopiesByModel((all) => ({ ...all, [modelId]: update(all[modelId]) }));
  }

  useEffect(() => {
    async function load() {
      try {
        setIsLoading(true);
        const res = await fetch(`${apiUrl}/products?active=true`);
        if (!res.ok) throw new Error("Erro ao buscar produtos");
        setProducts(await res.json());
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Erro ao buscar produtos");
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, []);

  function updateConfig(patch: Partial<LabelConfig>) {
    const next = { ...config, ...patch };
    window.localStorage.setItem(configKey, JSON.stringify(next));
    setConfigOverrides((all) => ({ ...all, [modelId]: next }));
  }

  function updateStock(patch: Partial<LabelStock>) {
    const next = { ...stock, ...patch };
    window.localStorage.setItem(stockKey, JSON.stringify(next));
    setStockOverrides((all) => ({ ...all, [modelId]: next }));
  }

  function resetStock() {
    window.localStorage.removeItem(stockKey);
    setStockOverrides((all) => ({ ...all, [modelId]: { ...model.defaultStock } }));
  }

  function saveLayout(next: LabelLayout) {
    if (Object.keys(next).length === 0) window.localStorage.removeItem(layoutKey);
    else window.localStorage.setItem(layoutKey, JSON.stringify(next));
    setLayoutOverrides((all) => ({ ...all, [modelId]: next }));
  }

  function updateLayout(patch: LabelLayout) {
    saveLayout({ ...layout, ...patch });
  }

  function resetLayoutElement(id: LayoutElementId) {
    const next = { ...layout };
    delete next[id];
    saveLayout(next);
  }

  function setProductCopies(id: number, value: number) {
    setCopies((prev) => {
      const next = { ...prev };
      const n = clampCopies(value);
      if (n > 0) next[id] = n;
      else delete next[id];
      return next;
    });
  }

  /** Ao marcar, já vem uma etiqueta por peça em estoque (no mínimo 1). */
  function toggleProduct(p: Product, checked: boolean) {
    setProductCopies(p.id, checked ? Math.max(p.quantity, 1) : 0);
  }

  const countByModel = useMemo(() => {
    const counts: Record<LabelModelId, number> = { brinco: 0, rabicho: 0 };
    for (const p of products) counts[labelModelFor(p)]++;
    return counts;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products.filter((p) => {
      if (!showAllProducts && labelModelFor(p) !== modelId) return false;
      if (!term) return true;
      return [p.name, p.code, p.sku, p.reference, p.barcode, p.category?.name]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(term);
    });
  }, [products, search, showAllProducts, modelId]);

  const selected = useMemo(
    () =>
      products
        .filter((p) => (copies[p.id] ?? 0) > 0)
        .map((p) => ({
          product: p,
          copies: copies[p.id],
          content: buildLabelContent(p, config),
        })),
    [products, copies, config]
  );

  const labels = useMemo(() => {
    const list: LabelContent[] = [];
    for (const s of selected) {
      for (let i = 0; i < s.copies; i++) list.push(s.content);
    }
    return list;
  }, [selected]);

  const rows = useMemo(() => chunkIntoRows(labels, stock.columns), [labels, stock.columns]);
  const testRows = useMemo(
    () => [Array.from({ length: stock.columns }, () => TEST_CONTENT)],
    [stock.columns]
  );

  const totalLabels = labels.length;
  const withoutBarcode = selected.filter((s) => !layoutBarcode(s.content.barcode, design.bars));
  const denseBarcode = selected.filter(
    (s) => layoutBarcode(s.content.barcode, design.bars)?.tooDense
  );
  const usedWidth = labelColumnX({ ...stock, offsetX: 0 }, stock.columns) - stock.columnGap;
  const overflows = usedWidth > stock.pageWidth + 0.01;

  function selectFiltered() {
    setCopies((prev) => {
      const next = { ...prev };
      for (const p of filteredProducts) {
        const n = clampCopies(p.quantity);
        if (n > 0) next[p.id] = n;
        else delete next[p.id];
      }
      return next;
    });
  }

  function handlePrint() {
    if (totalLabels === 0) {
      toast.error("Selecione ao menos um produto.");
      return;
    }
    window.print();
  }

  function handlePrintTest() {
    flushSync(() => setPrintTest(true));
    window.print();
    setPrintTest(false);
  }

  const allFilteredSelected =
    filteredProducts.length > 0 && filteredProducts.every((p) => (copies[p.id] ?? 0) > 0);

  const printRows = printTest ? testRows : rows;

  return (
    <RequireAuth>
      <MainLayout>
        <style>{buildPrintCss(stock)}</style>
        <div className="min-h-screen bg-slate-100 p-4 sm:p-6">
          <div className="mx-auto max-w-7xl">
            <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                  Etiquetas
                </h1>
                <p className="mt-1 text-sm text-slate-500">
                  Etiquetas com código de barras para a impressora Argox, uma fileira da bobina por vez
                </p>
              </div>
              <button
                type="button"
                onClick={handlePrint}
                disabled={totalLabels === 0}
                className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {totalLabels > 0
                  ? `Imprimir ${totalLabels} etiqueta${totalLabels === 1 ? "" : "s"}`
                  : "Imprimir"}
              </button>
            </div>

            <div className="mb-5 grid gap-3 sm:grid-cols-2" role="tablist" aria-label="Modelo de etiqueta">
              {(Object.values(LABEL_MODELS)).map((m) => {
                const active = m.id === modelId;
                const count = Object.keys(copiesByModel[m.id]).length;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setModelId(m.id)}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-4 text-left shadow-sm transition ${
                      active
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-900 hover:border-slate-300"
                    }`}
                  >
                    <span>
                      <span className="block text-sm font-semibold">Etiqueta {m.name.toLowerCase()}</span>
                      <span className={`block text-xs ${active ? "text-slate-300" : "text-slate-500"}`}>
                        {m.description} · {countByModel[m.id]} produtos
                      </span>
                    </span>
                    {count > 0 && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          active ? "bg-white text-slate-900" : "bg-slate-900 text-white"
                        }`}
                      >
                        {count} marcado{count === 1 ? "" : "s"}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_400px]">
              {/* Produtos */}
              <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center">
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar por nome, código, SKU ou categoria..."
                    className="w-full flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
                  />
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1.5 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={showAllProducts}
                        onChange={(e) => setShowAllProducts(e.target.checked)}
                      />
                      Mostrar todos
                    </label>
                    <button
                      type="button"
                      onClick={selectFiltered}
                      className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                      title="Marca todos os produtos da lista com uma etiqueta por peça em estoque"
                    >
                      Todos pelo estoque
                    </button>
                    <button
                      type="button"
                      onClick={() => setCopies(() => ({}))}
                      className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                    >
                      Limpar
                    </button>
                  </div>
                </div>

                <div className="max-h-[65vh] overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 z-10 bg-slate-50 text-left text-xs font-medium text-slate-500">
                      <tr>
                        <th className="w-10 px-4 py-2">
                          <input
                            type="checkbox"
                            aria-label="Selecionar todos os produtos da lista"
                            checked={allFilteredSelected}
                            onChange={(e) =>
                              e.target.checked
                                ? filteredProducts.forEach((p) => toggleProduct(p, true))
                                : filteredProducts.forEach((p) => setProductCopies(p.id, 0))
                            }
                          />
                        </th>
                        <th className="px-2 py-2">Código</th>
                        <th className="px-2 py-2">Produto</th>
                        <th className="px-2 py-2 text-right">Estoque</th>
                        <th className="px-4 py-2 text-right">Etiquetas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {isLoading ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                            Carregando produtos...
                          </td>
                        </tr>
                      ) : filteredProducts.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                            {search ? "Nenhum produto encontrado." : "Nenhum produto ativo."}
                          </td>
                        </tr>
                      ) : (
                        filteredProducts.map((p) => {
                          const count = copies[p.id] ?? 0;
                          return (
                            <tr key={p.id} className={count > 0 ? "bg-slate-50/70" : undefined}>
                              <td className="px-4 py-2">
                                <input
                                  type="checkbox"
                                  aria-label={`Selecionar ${p.name}`}
                                  checked={count > 0}
                                  onChange={(e) => toggleProduct(p, e.target.checked)}
                                />
                              </td>
                              <td className="whitespace-nowrap px-2 py-2 font-mono text-xs text-slate-500">
                                {p.code || p.sku || "—"}
                              </td>
                              <td className="px-2 py-2 text-slate-900">{p.name}</td>
                              <td className="px-2 py-2 text-right tabular-nums text-slate-500">
                                {p.quantity}
                              </td>
                              <td className="px-4 py-2 text-right">
                                <input
                                  type="number"
                                  min={0}
                                  max={MAX_COPIES}
                                  value={count || ""}
                                  placeholder="0"
                                  aria-label={`Quantidade de etiquetas de ${p.name}`}
                                  onChange={(e) => setProductCopies(p.id, Number(e.target.value))}
                                  className="w-16 rounded-md border border-slate-200 px-2 py-1 text-right text-sm tabular-nums focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
                                />
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Layout, prévia e papel */}
              <aside className="space-y-5">
                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="mb-3 flex items-baseline justify-between">
                    <h2 className="text-sm font-semibold text-slate-900">Prévia da bobina</h2>
                    <span className="text-xs text-slate-400">
                      {totalLabels > 0
                        ? `${totalLabels} etiqueta${totalLabels === 1 ? "" : "s"} · ${rows.length} fileira${rows.length === 1 ? "" : "s"}`
                        : "nenhuma etiqueta"}
                    </span>
                  </div>

                  <div className="space-y-1.5 rounded-lg bg-slate-200/70 p-2">
                    {(rows.length > 0 ? rows.slice(0, PREVIEW_ROWS) : [Array(stock.columns).fill(null)]).map(
                      (row, i) => (
                        <div
                          key={i}
                          className="bg-white"
                          style={{ aspectRatio: `${stock.pageWidth} / ${stock.labelHeight}` }}
                        >
                          <LabelRow row={row} stock={stock} design={design} showSlots />
                        </div>
                      )
                    )}
                  </div>
                  {rows.length > PREVIEW_ROWS && (
                    <p className="mt-2 text-xs text-slate-400">
                      + {rows.length - PREVIEW_ROWS} fileira(s) na impressão
                    </p>
                  )}
                  {rows.length === 0 && (
                    <p className="mt-2 text-xs text-slate-400">
                      Marque os produtos na lista: cada peça em estoque vira uma etiqueta.
                    </p>
                  )}

                  {withoutBarcode.length > 0 && (
                    <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      Sem valor para o código de barras:{" "}
                      {withoutBarcode.map((s) => s.product.name).join(", ")}
                    </p>
                  )}
                  {denseBarcode.length > 0 && (
                    <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      Código longo demais para ler bem nesse espaço:{" "}
                      {denseBarcode.map((s) => s.content.barcode).join(", ")}
                    </p>
                  )}
                </section>

                <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <h2 className="text-sm font-semibold text-slate-900">O que vai na etiqueta</h2>
                  <FieldSelect<LabelField>
                    label="Texto de cima (esquerda)"
                    value={config.topLeft}
                    options={LABEL_TEXT_OPTIONS}
                    onChange={(topLeft) => updateConfig({ topLeft })}
                  />
                  <FieldSelect<LabelField>
                    label="Texto de baixo (esquerda)"
                    value={config.bottomLeft}
                    options={LABEL_TEXT_OPTIONS}
                    onChange={(bottomLeft) => updateConfig({ bottomLeft })}
                  />
                  <FieldSelect<BarcodeField>
                    label="Código de barras (direita)"
                    value={config.barcode}
                    options={LABEL_BARCODE_OPTIONS}
                    onChange={(barcode) => updateConfig({ barcode })}
                  />
                </section>

                <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Personalizar etiqueta {model.name.toLowerCase()}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Fica salvo neste navegador e vale para a prévia e a impressão.
                    </p>
                  </div>

                  <div>
                    <p className="mb-2 text-xs font-semibold text-slate-700">Etiqueta inteira</p>
                    <div className="grid grid-cols-2 gap-3">
                      <StockInput label="Largura (mm)" field="labelWidth" stock={stock} onChange={updateStock} />
                      <StockInput label="Altura (mm)" field="labelHeight" stock={stock} onChange={updateStock} />
                      <StockInput
                        label="Mover → direita (mm)"
                        field="offsetX"
                        stock={stock}
                        onChange={updateStock}
                        hint="Negativo move para a esquerda"
                      />
                      <StockInput
                        label="Mover ↓ baixo (mm)"
                        field="offsetY"
                        stock={stock}
                        onChange={updateStock}
                        hint="Negativo move para cima"
                      />
                    </div>
                  </div>

                  <div>
                    <p className="mb-2 text-xs font-semibold text-slate-700">Textos e código de barras</p>
                    <LabelLayoutEditor
                      design={design}
                      content={selected[0]?.content ?? SAMPLE_CONTENT}
                      customized={customizedElements}
                      onChange={updateLayout}
                      onResetElement={resetLayoutElement}
                      onResetAll={() => saveLayout({})}
                    />
                  </div>
                </section>

                <details className="group rounded-xl border border-slate-200 bg-white shadow-sm">
                  <summary className="flex cursor-pointer list-none items-center justify-between p-4 text-sm font-semibold text-slate-900">
                    Papel e alinhamento
                    <span className="text-xs font-normal text-slate-400 group-open:hidden">
                      {stock.pageWidth} × {stock.labelHeight} mm · {stock.columns} por fileira
                    </span>
                  </summary>
                  <div className="space-y-4 border-t border-slate-100 p-4">
                    <div className="grid grid-cols-2 gap-3">
                      <StockInput label="Largura da página (mm)" field="pageWidth" stock={stock} onChange={updateStock} />
                      <StockInput label="Etiquetas por fileira" field="columns" stock={stock} onChange={updateStock} step={1} />
                      <StockInput label="Margem esquerda (mm)" field="marginLeft" stock={stock} onChange={updateStock} />
                      <StockInput label="Espaço entre etiquetas (mm)" field="columnGap" stock={stock} onChange={updateStock} />
                      <StockInput
                        label="Escala (%)"
                        field="scale"
                        stock={stock}
                        onChange={updateStock}
                        step={1}
                        hint="Use só se, com a escala do navegador em Padrão, ainda sair menor ou maior"
                      />
                    </div>

                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-slate-500">
                        Girar página (se sair de lado)
                      </span>
                      <select
                        value={stock.rotation}
                        onChange={(e) => updateStock({ rotation: Number(e.target.value) as LabelRotation })}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
                      >
                        <option value={0}>Não girar</option>
                        <option value={90}>Girar 90°</option>
                        <option value={270}>Girar 270°</option>
                      </select>
                    </label>

                    {overflows && (
                      <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                        As etiquetas somam {usedWidth.toFixed(1)} mm e passam da página de {stock.pageWidth} mm.
                      </p>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handlePrintTest}
                        className="rounded-lg border border-slate-900 px-3 py-2 text-xs font-semibold text-slate-900 transition hover:bg-slate-50"
                      >
                        Imprimir teste de alinhamento
                      </button>
                      <button
                        type="button"
                        onClick={resetStock}
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
                      >
                        Voltar ao padrão
                      </button>
                    </div>

                    <div className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
                      {modelId === "rabicho" && (
                        <p className="rounded-md bg-white px-2.5 py-2 text-slate-600 ring-1 ring-slate-200">
                          No rabicho, <b>largura e altura da etiqueta</b> (em Personalizar etiqueta) são só a parte que recebe a
                          impressão (as duas metades), <b>sem a cauda</b>. A <b>margem esquerda</b> é a
                          distância da borda do papel até o começo dessa parte. Os valores iniciais são
                          estimados: meça com uma régua.
                        </p>
                      )}
                      <p className="font-semibold text-slate-700">Na primeira vez, configure:</p>
                      <p>
                        <b>Driver da Argox</b> (Preferências de impressão): papel de{" "}
                        <b>
                          {stock.pageWidth} × {stock.labelHeight} mm
                        </b>
                        , orientação Retrato.
                      </p>
                      <p>
                        <b>Janela de impressão</b> (Mais definições): tamanho do papel{" "}
                        <b>
                          {stock.pageWidth} × {stock.labelHeight} mm
                        </b>{" "}
                        (não “4 x 1”), margens <b>Nenhuma</b>, escala <b>Padrão</b> e{" "}
                        <b>desmarque “Cabeçalhos e rodapés”</b>.
                      </p>
                      <p>
                        Imprima o teste: cada contorno tem que cair dentro de uma etiqueta. Se ficar
                        deslocado, corrija em <b>Personalizar etiqueta → Mover</b> e teste de novo.
                      </p>
                    </div>
                  </div>
                </details>
              </aside>
            </div>
          </div>
        </div>

        {isClient &&
          createPortal(
            <div className="label-print-root">
              {printRows.map((row, i) => (
                <div key={i} className="label-print-page">
                  <div className="label-print-row">
                    <LabelRow row={row} stock={stock} design={design} outline={printTest} />
                  </div>
                </div>
              ))}
            </div>,
            document.body
          )}
      </MainLayout>
    </RequireAuth>
  );
}
