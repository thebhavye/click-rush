import { memo, useCallback, useEffect, useRef, useState } from 'react'
import client from '../api/client'

const GAME_DURATION_S = 60

function FlipDigit({ digit }) {
  return (
    <span className="flip-digit">
      <span key={digit} className="flip-inner">
        {digit}
      </span>
    </span>
  )
}

function digitSpans(value) {
  return String(value)
    .split('')
    .map((d, i) => <FlipDigit key={`${i}-${d}`} digit={d} />)
}

const TimerPanel = memo(function TimerPanel({ seconds }) {
  const tone =
    seconds <= 10 ? 'timer-danger' : seconds <= 20 ? 'timer-warning' : 'timer-ok'
  return (
    <div className={`flip-panel ${tone}`}>
      <span className="flip-label">Seconds left</span>
      <span className="flip-cluster">{digitSpans(seconds)}</span>
    </div>
  )
})

const ClicksPanel = memo(function ClicksPanel({ counter }) {
  return (
    <div className="flip-panel">
      <span className="flip-label">Clicks</span>
      <span className="flip-cluster static-cluster">
        {counter.split('').map((d, i) => (
          <span key={i} className="flip-digit">
            {d}
          </span>
        ))}
      </span>
    </div>
  )
})

export default function Game() {
  const [phase, setPhase] = useState('idle') // idle | playing | submitting | done | error
  const [clicks, setClicks] = useState(0)
  const [remaining, setRemaining] = useState(GAME_DURATION_S)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [isNewBest, setIsNewBest] = useState(false)

  const clicksRef = useRef(0)
  const gameIdRef = useRef(null)
  const startedAtRef = useRef(0)
  const submitLockRef = useRef(false)
  const bestScoreRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    client
      .get('/api/users/me/history?limit=100&offset=0')
      .then((res) => {
        if (cancelled) return
        const best = res.data.games.reduce((max, g) => Math.max(max, g.score), 0)
        bestScoreRef.current = best
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const startGame = async () => {
    try {
      const res = await client.post('/api/games/start')
      gameIdRef.current = res.data.game_id
      startedAtRef.current = Date.parse(res.data.started_at)
      clicksRef.current = 0
      submitLockRef.current = false
      setClicks(0)
      setRemaining(GAME_DURATION_S)
      setResult(null)
      setError('')
      setIsNewBest(false)
      setPhase('playing')
    } catch (err) {
      setError(err.response?.data?.error || 'Could not start game')
      setPhase('error')
    }
  }

  const handleClick = () => {
    if (phase !== 'playing') return
    clicksRef.current += 1
    setClicks(clicksRef.current)
  }

  const submitGame = useCallback(async () => {
    setPhase('submitting')
    try {
      const res = await client.post(`/api/games/${gameIdRef.current}/submit`, {
        clicks: clicksRef.current,
      })
      const score = res.data.score
      const prevBest = bestScoreRef.current ?? 0
      setIsNewBest(score > prevBest)
      bestScoreRef.current = Math.max(prevBest, score)
      setResult(res.data)
      setPhase('done')
    } catch (err) {
      setError(err.response?.data?.error || 'Could not submit game')
      setPhase('error')
    }
  }, [])

  useEffect(() => {
    if (phase !== 'playing') return
    const interval = setInterval(() => {
      const elapsed = (Date.now() - startedAtRef.current) / 1000
      const left = Math.max(0, GAME_DURATION_S - elapsed)
      setRemaining(left)
      if (left <= 0 && !submitLockRef.current) {
        submitLockRef.current = true
        submitGame()
      }
    }, 100)
    return () => clearInterval(interval)
  }, [phase, submitGame])

  const playAgain = () => {
    setPhase('idle')
    setResult(null)
    setError('')
    setClicks(0)
    setRemaining(GAME_DURATION_S)
    setIsNewBest(false)
  }

  const seconds = String(Math.ceil(remaining)).padStart(2, '0')
  const counter = String(clicks).padStart(3, '0')

  return (
    <div className="page-shell game-page">
      <h1>ClickRush</h1>

      {phase === 'idle' && (
        <>
          <p>How many times can you click in 60 seconds?</p>
          <button type="button" className="primary-button" onClick={startGame}>
            Start Game
          </button>
        </>
      )}

      {phase === 'playing' && (
        <>
          <div className="flip-row">
            <TimerPanel seconds={seconds} />
            <ClicksPanel counter={counter} />
          </div>
          <button type="button" className="game-clicker" onClick={handleClick}>
            CLICK!
          </button>
          <p className="game-hint">Keep clicking until the timer hits zero.</p>
        </>
      )}

      {phase === 'submitting' && (
        <div className="game-status">
          <p>Time&apos;s up — submitting {clicks} clicks…</p>
        </div>
      )}

      {phase === 'done' && result && (
        <div className="game-result">
          <h2>{result.score}</h2>
          {isNewBest && <p className="new-best-badge">New personal best!</p>}
          <p>
            {result.clicks} clicks in 60 seconds · {result.game_mode} mode
          </p>
          <button type="button" className="primary-button" onClick={playAgain}>
            Play Again
          </button>
        </div>
      )}

      {phase === 'error' && (
        <div className="game-error">
          <h2>Something went wrong</h2>
          <p className="form-error">{error}</p>
          <button type="button" className="primary-button" onClick={playAgain}>
            Play Again
          </button>
        </div>
      )}
    </div>
  )
}
