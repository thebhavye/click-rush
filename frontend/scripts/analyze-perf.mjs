import { readFileSync } from 'node:fs'

const file = process.argv[2]
if (!file) {
  console.error('usage: node analyze-perf.mjs perf/baseline.json')
  process.exit(1)
}

const { meta, results } = JSON.parse(readFileSync(file, 'utf8'))
const { burstStart, burstEnd, dispatchCount, clicks, textChanges, remounts, nodeMax, frames, longtasks, finalCounter } = results

const pct = (arr, p) => {
  if (!arr.length) return 0
  const s = [...arr].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]
}
const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0)
const round = (x) => Math.round(x * 10) / 10

const win = { a: burstStart, b: burstEnd }

const windowFrames = []
for (let i = 0; i < frames.length; i++) {
  const t = burstStart + frames.slice(0, i + 1).reduce((s, x) => s + x, 0)
  if (t >= win.a && t <= win.b) windowFrames.push(frames[i])
}

const longFrames = windowFrames.filter((d) => d > 50)
const taskCount = longtasks.filter((e) => e.start >= win.a && e.start <= win.b)
const taskMax = taskCount.length ? Math.round(Math.max(...taskCount.map((e) => e.dur))) : 0

const sortedClicks = [...clicks].filter((c) => c >= win.a && c <= win.b).sort((a, b) => a - b)
const latencies = []
for (const c of sortedClicks) {
  const next = textChanges.find((tc) => tc.t >= c)
  if (next) latencies.push(next.t - c)
}

const fmt = (arr) =>
  `n=${arr.length} avg=${round(avg(arr))}ms p95=${round(pct(arr, 95))}ms p99=${round(pct(arr, 99))}ms max=${round(Math.max(...arr))}ms`

const report = {
  burst: `${meta.durationS}s at ${meta.cps} cps`,
  dispatched: dispatchCount,
  clicksRegistered: sortedClicks.length,
  finalCounterText: finalCounter,
  counterMatchesDispatched: parseInt(finalCounter, 10) === dispatchCount,
  clickToCounterUpdateMs: fmt(latencies),
  frameDelays: fmt(windowFrames),
  framesOver50ms: longFrames.length,
  longtasks: `count=${taskCount.length} max=${taskMax}ms`,
  flipRemounts: `${remounts} node remounts`,
  flipNodeMaxConcurrent: nodeMax,
}

console.log(JSON.stringify(report, null, 2))
