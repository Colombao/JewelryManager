"use client";

import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  clampBarsSlot,
  clampTextSlot,
  fitFontSize,
  LAYOUT_ELEMENTS,
  layoutBarcode,
  moveLayoutElement,
  roundMm,
  type BarsSlot,
  type LabelContent,
  type LabelDesign,
  type LabelLayout,
  type LayoutElementId,
  type TextElementId,
  type TextSlot,
} from "@/lib/labels";
import LabelSvg, { measureText } from "./LabelSvg";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

type DragMode = "move" | "resize";

interface DragState {
  id: LayoutElementId;
  mode: DragMode;
  pointerId: number;
  startX: number;
  startY: number;
  design: LabelDesign;
}

const TEXT_IDS: TextElementId[] = ["topLeft", "bottomLeft", "underBars"];

function textFor(content: LabelContent, id: TextElementId) {
  return id === "underBars" ? content.barcode : content[id];
}

/** Retângulo ocupado pelo texto (centralizado em x, linha de base em y). */
function textBox(slot: TextSlot, text: string): Box | null {
  if (!text) return null;
  const size = fitFontSize(text, slot.size, slot.max, measureText);
  const width = measureText(text, size);
  return { x: slot.x - width / 2, y: slot.y - size * 0.78, width, height: size * 0.98 };
}

function barsBox(slot: BarsSlot, data: string): Box {
  const layout = layoutBarcode(data, slot);
  const width = layout?.width ?? slot.maxWidth;
  return { x: slot.centerX - width / 2, y: slot.top, width, height: slot.height };
}

function NumberField({
  label,
  value,
  onChange,
  step = 0.1,
  hint,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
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
        value={value}
        onChange={(e) => {
          if (e.target.value === "") return;
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(n);
        }}
        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm tabular-nums text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
      />
    </label>
  );
}

/**
 * Editor visual de uma etiqueta: arrastar move o elemento, o quadradinho do canto muda o
 * tamanho e as setas do teclado fazem o ajuste fino (0,1 mm; com Shift, 1 mm).
 */
export default function LabelLayoutEditor({
  design,
  content,
  customized,
  onChange,
  onResetElement,
  onResetAll,
}: {
  design: LabelDesign;
  content: LabelContent;
  /** Elementos que já têm posição personalizada */
  customized: LayoutElementId[];
  onChange: (patch: LabelLayout) => void;
  onResetElement: (id: LayoutElementId) => void;
  onResetAll: () => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<DragState | null>(null);
  const [selected, setSelected] = useState<LayoutElementId>("topLeft");
  const { width, height } = design;

  const boxes = useMemo(() => {
    const result: Partial<Record<LayoutElementId, Box>> = {};
    for (const id of TEXT_IDS) {
      const box = textBox(design[id], textFor(content, id));
      if (box) result[id] = box;
    }
    if (content.barcode) result.bars = barsBox(design.bars, content.barcode);
    return result;
  }, [design, content]);

  function toMm(e: PointerEvent) {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return null;
    const point = svg.createSVGPoint();
    point.x = e.clientX;
    point.y = e.clientY;
    return point.matrixTransform(ctm.inverse());
  }

  function startDrag(e: PointerEvent, id: LayoutElementId, mode: DragMode) {
    e.stopPropagation();
    e.preventDefault();
    const p = toMm(e);
    setSelected(id);
    svgRef.current?.focus();
    if (!p) return;
    svgRef.current?.setPointerCapture(e.pointerId);
    drag.current = { id, mode, pointerId: e.pointerId, startX: p.x, startY: p.y, design };
  }

  function resizeFrom(start: LabelDesign, id: LayoutElementId, dx: number, dy: number): LabelLayout {
    if (id === "bars") {
      const bars = start.bars;
      // Parte da largura visível (centralizada): puxar o canto 1 mm abre 2 mm
      const current = barsBox(bars, content.barcode).width;
      return {
        bars: clampBarsSlot(
          { ...bars, height: bars.height + dy, maxWidth: current + dx * 2 },
          width,
          height
        ),
      };
    }
    const slot = start[id];
    const size = slot.size + dy;
    const text = textFor(content, id);
    // Ao aumentar, abre a largura máxima para a fonte não ser reduzida de volta
    const needed = text ? measureText(text, size) : slot.max;
    return {
      [id]: clampTextSlot({ ...slot, size, max: Math.max(slot.max, needed) }, width, height),
    } as LabelLayout;
  }

  function onPointerMove(e: PointerEvent) {
    const state = drag.current;
    if (!state || state.pointerId !== e.pointerId) return;
    const p = toMm(e);
    if (!p) return;
    const dx = roundMm(p.x - state.startX);
    const dy = roundMm(p.y - state.startY);
    onChange(
      state.mode === "move"
        ? moveLayoutElement(state.design, state.id, dx, dy)
        : resizeFrom(state.design, state.id, dx, dy)
    );
  }

  function endDrag(e: PointerEvent) {
    if (drag.current?.pointerId !== e.pointerId) return;
    drag.current = null;
    svgRef.current?.releasePointerCapture(e.pointerId);
  }

  function onKeyDown(e: KeyboardEvent) {
    const step = e.shiftKey ? 1 : 0.1;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = moves[e.key];
    if (!move) return;
    e.preventDefault();
    onChange(moveLayoutElement(design, selected, move[0], move[1]));
  }

  function updateText(id: TextElementId, patch: Partial<TextSlot>) {
    onChange({ [id]: clampTextSlot({ ...design[id], ...patch }, width, height) } as LabelLayout);
  }

  function updateBars(patch: Partial<BarsSlot>) {
    onChange({ bars: clampBarsSlot({ ...design.bars, ...patch }, width, height) });
  }

  const handle = Math.max(0.9, Math.min(width, height) * 0.09);
  const stroke = Math.max(0.12, height * 0.012);
  const selectedLabel = LAYOUT_ELEMENTS.find((el) => el.id === selected)?.label ?? "";

  return (
    <div className="space-y-3">
      <div className="rounded-lg bg-slate-200/70 p-3">
        <div className="relative mx-auto w-full bg-white shadow-sm" style={{ aspectRatio: `${width} / ${height}` }}>
          <LabelSvg content={content} design={design} outline className="block h-full w-full" />
          <svg
            ref={svgRef}
            viewBox={`0 0 ${width} ${height}`}
            className="absolute inset-0 h-full w-full touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            tabIndex={0}
            role="application"
            aria-label={`Editor da etiqueta. Selecionado: ${selectedLabel}. Use as setas para mover.`}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={onKeyDown}
          >
            {LAYOUT_ELEMENTS.map(({ id, label }) => {
              const box = boxes[id];
              if (!box) return null;
              const active = id === selected;
              return (
                <g key={id}>
                  <rect
                    x={box.x - 0.3}
                    y={box.y - 0.3}
                    width={box.width + 0.6}
                    height={box.height + 0.6}
                    fill={active ? "rgba(14,165,233,0.10)" : "transparent"}
                    stroke={active ? "#0ea5e9" : "rgba(100,116,139,0.45)"}
                    strokeWidth={stroke}
                    strokeDasharray={active ? undefined : `${stroke * 3} ${stroke * 3}`}
                    className="cursor-move"
                    onPointerDown={(e) => startDrag(e, id, "move")}
                  >
                    <title>{`${label}: arraste para mover`}</title>
                  </rect>
                  {active && (
                    <rect
                      x={box.x + box.width + 0.3 - handle / 2}
                      y={box.y + box.height + 0.3 - handle / 2}
                      width={handle}
                      height={handle}
                      fill="#fff"
                      stroke="#0ea5e9"
                      strokeWidth={stroke}
                      className="cursor-nwse-resize"
                      onPointerDown={(e) => startDrag(e, id, "resize")}
                    >
                      <title>Arraste para mudar o tamanho</title>
                    </rect>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
        <p className="mt-2 text-center text-[11px] text-slate-500">
          Arraste para mover · quadradinho do canto muda o tamanho · setas ajustam 0,1 mm (Shift: 1 mm)
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Elemento da etiqueta">
        {LAYOUT_ELEMENTS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={id === selected}
            onClick={() => setSelected(id)}
            className={`rounded-full px-3 py-1 text-xs font-medium transition ${
              id === selected
                ? "bg-sky-600 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            {label}
            {customized.includes(id) && <span className="ml-1 opacity-70">•</span>}
          </button>
        ))}
      </div>

      {selected === "bars" ? (
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="Centro → (mm)" value={design.bars.centerX} onChange={(centerX) => updateBars({ centerX })} />
          <NumberField label="Topo ↓ (mm)" value={design.bars.top} onChange={(top) => updateBars({ top })} />
          <NumberField label="Altura (mm)" value={design.bars.height} onChange={(h) => updateBars({ height: h })} />
          <NumberField
            label="Largura máx. (mm)"
            value={design.bars.maxWidth}
            onChange={(maxWidth) => updateBars({ maxWidth })}
            step={0.5}
            hint="As barras usam a maior espessura que couber (1, 2 ou 3 pontos da impressora)"
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            label="Centro → (mm)"
            value={design[selected].x}
            onChange={(x) => updateText(selected, { x })}
            hint="O texto fica centralizado nesse ponto"
          />
          <NumberField
            label="Linha de base ↓ (mm)"
            value={design[selected].y}
            onChange={(y) => updateText(selected, { y })}
          />
          <NumberField
            label="Fonte (mm)"
            value={design[selected].size}
            onChange={(size) => updateText(selected, { size })}
            hint="Altura da fonte em mm (1 mm ≈ 2,8 pt)"
          />
          <NumberField
            label="Largura máx. (mm)"
            value={design[selected].max}
            onChange={(max) => updateText(selected, { max })}
            step={0.5}
            hint="Se o texto passar dessa largura, a fonte diminui sozinha para caber"
          />
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onResetElement(selected)}
          disabled={!customized.includes(selected)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Restaurar {selectedLabel.toLowerCase()}
        </button>
        <button
          type="button"
          onClick={onResetAll}
          disabled={customized.length === 0}
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Restaurar layout padrão
        </button>
      </div>
    </div>
  );
}
