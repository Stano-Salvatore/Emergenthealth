"use client"

import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Target, Save, Loader2 } from "lucide-react"

interface Goals {
  sleepH: number
  steps: number
  waterMl: number
  focusMin: number
  habitsTarget: number
  weightKg: number | null
  readinessMin: number
  coffeeMax: number
}

const FIELDS: { key: keyof Goals; label: string; unit: string; min: number; step: number }[] = [
  { key: "sleepH",      label: "Sleep goal",        unit: "hours",    min: 4,   step: 0.5 },
  { key: "steps",       label: "Daily steps goal",   unit: "steps",    min: 1000, step: 500 },
  { key: "waterMl",     label: "Water goal",         unit: "ml",       min: 500,  step: 100 },
  { key: "focusMin",    label: "Focus goal",         unit: "min/day",  min: 15,   step: 15 },
  { key: "readinessMin",label: "Readiness min",      unit: "score",    min: 50,   step: 5 },
  // Milligrams of caffeine, not millilitres of coffee — it feeds the caffeine
  // tracker's limit line, which counts mg.
  { key: "coffeeMax",   label: "Caffeine max",       unit: "mg/day",   min: 0,    step: 50 },
]

export function GoalsEditor() {
  const [goals, setGoals] = useState<Goals | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch("/api/goals").then(r => r.ok ? r.json() : null).then(d => { if (d) setGoals(d) }).catch(() => {})
  }, [])

  async function save() {
    if (!goals) return
    const incomplete = FIELDS.some(f => goals[f.key] === ("" as unknown as number) || goals[f.key] == null || Number.isNaN(Number(goals[f.key])))
    if (incomplete) {
      setError("Couldn't save your goals. Try again.")
      return
    }
    setSaving(true)
    setError(null)
    try {
      const res = await fetch("/api/goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(goals),
      })
      if (!res.ok) {
        setError("Couldn't save your goals. Try again.")
        return
      }
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch {
      setError("Couldn't save your goals. Try again.")
    } finally {
      setSaving(false)
    }
  }

  if (!goals) return null

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium flex items-center gap-1.5">
          <Target className="h-4 w-4 text-primary" /> Personal Goals
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          {FIELDS.map(f => (
            <div key={f.key}>
              <Label className="text-xs text-muted-foreground">{f.label}</Label>
              <div className="flex items-center gap-1.5 mt-1">
                <Input
                  type="number"
                  min={f.min}
                  step={f.step}
                  value={goals[f.key] ?? ""}
                  onChange={e => {
                    const raw = e.target.value
                    setGoals(g => {
                      if (!g) return g
                      if (raw === "") return { ...g, [f.key]: "" as unknown as number }
                      const n = parseFloat(raw)
                      return { ...g, [f.key]: Number.isFinite(n) ? n : g[f.key] }
                    })
                  }}
                  className="h-8 text-sm"
                />
                <span className="text-xs text-muted-foreground shrink-0 w-16">{f.unit}</span>
              </div>
            </div>
          ))}
        </div>
        <Button onClick={save} disabled={saving} className="gap-1.5 min-h-11">
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          {saved ? "Saved!" : saving ? "Saving…" : "Save goals"}
        </Button>
        {error && <p className="text-xs text-status-off">{error}</p>}
      </CardContent>
    </Card>
  )
}
