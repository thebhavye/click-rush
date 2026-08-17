import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

const CHROME =
  process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9222
const APP = 'http://localhost:5173/game'
const API = 'http://localhost:8080'
const PROF_S = Number(process.env.PROF_S || 5)
const CPS = Number(process.env.CPS || 12)
const TOTAL_CLICKS = PROF_S * CPS
const USER_DATA_DIR = process.env.USER_DATA_DIR
const OUT = process.env.OUT

let nextId = 1
const pending = new Map()
let ws

function send(method, params = {}) {
  const id = nextId++
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error(`timeout: ${method}`))
    }, 30000)
    pending.set(id, { resolve, reject, timer })
    ws.send(JSON.stringify({ id, method, params }))
  })
}

function sleepMs(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

async function connect() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`)
      if (res.ok) {
        const targets = await res.json()
        const page = targets.find((t) => t.type === 'page')
        ws = new WebSocket(page.webSocketDebuggerUrl)
        await new Promise((resolve, reject) => {
          ws.onopen = resolve
          ws.onerror = reject
        })
        ws.onmessage = (ev) => {
          const msg = JSON.parse(ev.data)
          if (msg.id && pending.has(msg.id)) {
            const p = pending.get(msg.id)
            pending.delete(msg.id)
            clearTimeout(p.timer)
            if (msg.error) p.reject(new Error(msg.error.message))
            else p.resolve(msg.result)          }
        }
        await send('Page.enable')
        await send('Runtime.enable')
        return
      }
    } catch {}
    await sleepMs(250)
  }
  throw new Error('could not connect to chrome debugging port')
}

async function evaluate(expression) {
  const res = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  })
  if (res.exceptionDetails) {
    const d = res.exceptionDetails
    const detail = d.exception?.description || d.text
    throw new Error(`evaluate failed: ${detail}`)
  }
  return res.result.value
}

async function clickAt(x, y) {
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    clickCount: 1,
  })
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x,
    y,
    button: 'left',
    clickCount: 1,
  })
}

async function waitFor(expression, timeoutMs = 15000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      if (await evaluate(expression)) return
    } catch {}
    await sleepMs(100)
  }
  throw new Error(`waitFor timeout: ${expression}`)
}

async function rectOf(selector) {
  return evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)})
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })()`)
}

async function main() {
  const runId = `cr_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6)}`
  const email = `${runId}@perf.local`
  const password = 'password123'

  const signup = await fetch(`${API}/api/auth/signup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: runId, email, password }),
  })
  if (!signup.ok) throw new Error(`signup failed ${signup.status}`)
  const login = await fetch(`${API}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (!login.ok) throw new Error(`login failed ${login.status}`)
  const { token } = await login.json()

  const userDataDir = USER_DATA_DIR || path.join(process.env.TEMP, `cr-chrome-${runId}`)
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--disable-default-apps',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--remote-allow-origins=*',
      '--window-size=1280,900',
      'about:blank',
    ],
    { stdio: 'ignore' },
  )

  try {
    await connect()
    await send('Page.navigate', { url: `${APP.replace('/game', '/login')}` })
    await waitFor(`document.readyState === 'complete' && location.href.includes('localhost:5173')`)
    await evaluate(`localStorage.setItem('clickrush_token', ${JSON.stringify(token)})`)
    await send('Page.navigate', { url: APP })
    await evaluate(`localStorage.setItem('clickrush_token', ${JSON.stringify(token)})`)
    await send('Page.navigate', { url: APP })
    await waitFor(`!!document.querySelector('.primary-button')`)

    const startBtn = await rectOf('.primary-button')
    await clickAt(startBtn.x, startBtn.y)
    await waitFor(`!!document.querySelector('.flip-row')`)

    await evaluate(`(() => {
      window.__perf = { clicks: [], textChanges: [], frames: [], remounts: 0, nodeSamples: [], longtasks: [], burstStart: 0, burstEnd: 0 }
      document.addEventListener('click', (e) => {
        const el = e.target && e.target.closest ? e.target.closest('.game-clicker') : null
        if (el) window.__perf.clicks.push(performance.now())
      }, true)
      const cluster = document.querySelectorAll('.flip-panel')[1].querySelector('.flip-cluster')
      window.__perf.cluster = cluster
      new MutationObserver((recs) => {
        for (const r of recs) window.__perf.remounts += r.addedNodes.length
      }).observe(cluster, { childList: true, subtree: true })
      let lastText = cluster.textContent
      let last = performance.now()
      const loop = () => {
        const t = performance.now()
        try {
          window.__perf.frames.push(t - last)
          last = t
          const text = cluster.textContent
          if (text !== lastText) {
            lastText = text
            window.__perf.textChanges.push({ t, text })
          }
        } catch {}
        requestAnimationFrame(loop)
      }
      requestAnimationFrame(loop)
      try {
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) window.__perf.longtasks.push({ start: e.startTime, dur: e.duration })
        }).observe({ entryTypes: ['longtask'] })
      } catch {}
      const sample = setInterval(() => {
        window.__perf.nodeSamples.push(document.querySelectorAll('.flip-inner').length)
        if (window.__perf.burstEnd && performance.now() > window.__perf.burstEnd + 500) clearInterval(sample)
      }, 60)
    })()`)

    const btn = await rectOf('.game-clicker')
    await evaluate(`window.__perf.burstStart = performance.now()`)

    for (let i = 0; i < TOTAL_CLICKS; i++) {
      await clickAt(btn.x, btn.y)
      await sleepMs(1000 / CPS)
    }
    await evaluate(`window.__perf.burstEnd = performance.now()`)
    await sleepMs(800)

    const results = await evaluate(`(() => {
      const p = window.__perf
      const all = {}
      all.burstStart = p.burstStart
      all.burstEnd = p.burstEnd
      all.dispatchCount = ${JSON.stringify(TOTAL_CLICKS)}
      all.clicks = p.clicks
      all.textChanges = p.textChanges
      all.remounts = p.remounts
      all.nodeMax = p.nodeSamples.length ? Math.max(...p.nodeSamples) : 0
      all.frames = p.frames
      all.longtasks = p.longtasks
      all.finalCounter = document.querySelectorAll('.flip-panel')[1].querySelector('.flip-cluster').textContent
      return all
    })()`)

    const out = {
      meta: { cps: CPS, durationS: PROF_S, clicks: TOTAL_CLICKS, runId, at: new Date().toISOString() },
      results,
    }
    if (OUT) {
      mkdirSync(path.dirname(OUT), { recursive: true })
      writeFileSync(OUT, JSON.stringify(out, null, 2))
      console.log(`wrote ${OUT}`)
    } else {
      console.log(JSON.stringify(out, null, 2))
    }
  } finally {
    try {
      await send('Browser.close')
    } catch {}
    chrome.kill()
  }
  process.exit(0)
}

main().catch((err) => {
  console.error('ERROR', err.message)
  process.exit(1)
})
