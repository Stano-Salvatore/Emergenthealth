export function CraftedRingArc({
  score,
  color,
  active,
}: {
  score: number | null
  color: string
  active?: boolean
}) {
  const size = 66
  const sw = active ? 5.5 : 4.5
  const r = (size - 8) / 2
  const c = 2 * Math.PI * r
  const muted = score == null
  const dash = muted ? 0 : (Math.max(0, Math.min(100, score)) / 100) * c

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="mx-auto block" aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--crafted-track, var(--border))" strokeWidth={4.5} />
      {!muted && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={sw}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      )}
      <text
        x="50%"
        y="52%"
        textAnchor="middle"
        dominantBaseline="middle"
        fill={muted ? "var(--muted-foreground)" : "var(--foreground)"}
        fontSize="18"
        fontWeight="600"
        className="tabular-nums"
      >
        {muted ? "—" : score}
      </text>
    </svg>
  )
}

export function ringToneColor(tone: "sleep" | "recovery" | "move"): string {
  if (tone === "sleep") return "var(--crafted-sleep, var(--domain-sleep))"
  if (tone === "recovery") return "var(--crafted-good, var(--domain-move))"
  return "var(--primary)"
}
