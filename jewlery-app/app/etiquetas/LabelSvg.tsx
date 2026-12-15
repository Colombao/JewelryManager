"use client";

import { useMemo } from "react";
import {
  BRINCO_DESIGN,
  fitFontSize,
  LABEL_FONT_FAMILY,
  layoutBarcode,
  type LabelContent,
  type LabelDesign,
  type TextSlot,
} from "@/lib/labels";

let measureCanvas: HTMLCanvasElement | null = null;

/** Largura do texto em mm para uma fonte de `size` mm. */
export function measureText(text: string, size: number) {
  const fallback = text.length * size * 0.55;
  if (typeof document === "undefined") return fallback;
  measureCanvas ??= document.createElement("canvas");
  const ctx = measureCanvas.getContext("2d");
  if (!ctx) return fallback;
  ctx.font = `100px ${LABEL_FONT_FAMILY}`;
  return (ctx.measureText(text).width / 100) * size;
}

function SlotText({ slot, text }: { slot: TextSlot; text: string }) {
  if (!text) return null;
  const size = fitFontSize(text, slot.size, slot.max, measureText);
  return (
    <text x={slot.x} y={slot.y} fontSize={size.toFixed(3)} textAnchor="middle">
      {text}
    </text>
  );
}

export default function LabelSvg({
  content,
  design = BRINCO_DESIGN,
  className,
  outline = false,
}: {
  content: LabelContent;
  design?: LabelDesign;
  className?: string;
  /** Contorno da etiqueta, para o teste de alinhamento */
  outline?: boolean;
}) {
  const barcode = useMemo(
    () => layoutBarcode(content.barcode, design.bars),
    [content.barcode, design.bars]
  );
  const { width, height, bars } = design;
  const middle = design.foldX ?? width / 2;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      shapeRendering="crispEdges"
      fontFamily={LABEL_FONT_FAMILY}
      fill="#000"
      role="img"
      aria-label={[content.topLeft, content.bottomLeft, content.barcode].filter(Boolean).join(" · ")}
    >
      {outline && (
        <g fill="none" stroke="#000" strokeWidth={0.25}>
          <rect x={0.15} y={0.15} width={width - 0.3} height={height - 0.3} />
          {design.foldX !== undefined ? (
            <line x1={middle} y1={0.15} x2={middle} y2={height - 0.15} strokeDasharray="0.6 0.6" />
          ) : (
            <>
              <line x1={middle} y1={0.15} x2={middle} y2={2} />
              <line x1={middle} y1={height - 2} x2={middle} y2={height - 0.15} />
            </>
          )}
        </g>
      )}
      <SlotText slot={design.topLeft} text={content.topLeft} />
      <SlotText slot={design.bottomLeft} text={content.bottomLeft} />
      {barcode?.bars.map((bar, i) => (
        <rect
          key={i}
          x={bar.x.toFixed(4)}
          y={bars.top}
          width={bar.width.toFixed(4)}
          height={bars.height}
        />
      ))}
      {barcode && <SlotText slot={design.underBars} text={content.barcode} />}
    </svg>
  );
}
