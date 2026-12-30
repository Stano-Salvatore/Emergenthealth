# Data sources

Settings → Health & Wearables → **Data sources** (`/dashboard/settings#data-sources`).

## Choosing a source per metric

Each metric (sleep, steps, active minutes, calories, resting heart rate, HRV,
blood oxygen, skin temperature, breathing rate, scores, weight) can follow one
source: Oura, Health Connect or a single app inside it, Apple Health, the phone's
sleep estimate, manual entries, or an imported file.

- **Automatic** (default) is the unchanged rule in `src/lib/health-precedence.ts`:
  Oura wins where it has a reading, other sources fill the gaps.
- A chosen source wins on every day it has a value. Other days keep the automatic value.
- Sleep is one unit: stages, times and night details come from the same source.
- One value per metric per day. Sources are never summed.

`HealthLog` remains the resolved row that every reader uses.
`HealthSourceSample` keeps each source's own values, so changing a choice
re-resolves history immediately. `_auto` holds what Automatic would have stored
while an override is active. `_before` holds the row as it was before tracking
began; those older values are attributed to Oura when the row carries Oura markers.
Other sources' history starts with the first sync after this shipped (Health
Connect sends its last 30 days).

Code: `src/lib/data-sources.ts` (rules), `src/lib/data-sources-store.ts` (storage),
`src/app/api/data-sources/route.ts`, `src/components/settings/DataSourcesCard.tsx`.
Schema changes are additive and applied by `prisma db push` on deploy.

## Don't send Oura data to Emergy AI

Off by default (`HealthSourceSettings.excludeOuraFromAi`). Oura's API agreement
restricts providing API data to AI models. The switch exists so that can be
enforced per user; it has not been turned on for anyone.

When on, these run inside `withAiScope` (`src/lib/ai-data-scope.ts`): chat (app,
panel, Telegram) and its tools, the daily brief, the weekly review and the health
report. `src/lib/ai-scope-filter.ts` filters their reads:

- HealthLog values are replaced by another source's value (Health Connect, Apple
  Health, manual, import) or removed. Values of unknown origin are removed.
- Oura tags, drinks and caffeine mirrored from them, and Oura detail tables are hidden.
- Cached patterns, anomaly state and earlier nudges are hidden.
- Only chat replies generated under the switch are resent.

Any new AI entry point must be wrapped in `withAiScope`.

Not covered: data Oura shares through Health Connect, facts already saved in
Emergy's memory, the MCP connector, and non-AI notifications. Garden chat, meal
photos and lab reading do not read Oura data.
