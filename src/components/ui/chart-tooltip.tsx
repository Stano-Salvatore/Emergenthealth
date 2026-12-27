"use client"

/** Shared Recharts tooltip chrome: opaque card, ink figures, no tap outline. */

export const CHART_TOOLTIP_WRAPPER = {
  outline: "none",
  zIndex: 30,
  pointerEvents: "none" as const,
}

type TipEntry = { name?: string; value?: number | string; color?: string; fill?: string }

export function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: TipEntry[]
  label?: string | number
}) {
  if (!active || !payload?.length) return null
  return (
    <div
      className="chart-tooltip rounded-lg border px-2.5 py-1.5 text-[11px] shadow-md"
      style={{
        background: "var(--card)",
        color: "var(--foreground)",
        borderColor: "var(--border)",
        boxShadow: "0 6px 18px color-mix(in oklab, var(--foreground) 14%, transparent)",
      }}
    >
      {label != null && label !== "" && (
        <p className="mb-0.5 font-semibold tabular-nums">{label}</p>
      )}
      {payload.map((p, i) => (
        <p key={i} className="tabular-nums" style={{ color: "var(--foreground)" }}>
          <span
            className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle"
            style={{ background: p.color ?? p.fill ?? "var(--muted-foreground)" }}
            aria-hidden
          />
          {p.name}: <strong>{p.value}</strong>
        </p>
      ))}
    </div>
  )
}
