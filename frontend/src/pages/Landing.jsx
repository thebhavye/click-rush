import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import client from '../api/client'

const TICKS = 24

export default function Landing() {
  const [leaders, setLeaders] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    client
      .get('/api/leaderboard/global?limit=3')
      .then((res) => {
        if (cancelled) return
        setLeaders(res.data)
      })
      .catch(() => {
        if (!cancelled) setError('Could not load the leaderboard right now.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="landing">
      <h1 className="landing-marquee">ClickRush</h1>
      <p className="landing-hero">
        How many clicks in <span className="hero-num">60</span> seconds?
      </p>
      <p className="landing-sub">Race the clock. Beat your best. Climb the board.</p>

      <div className="landing-ctas">
        <Link to="/signup" className="primary-button">
          Play Now
        </Link>
        <Link to="/login" className="ghost-button">
          Log In
        </Link>
      </div>

      <div className="tick-ruler" aria-hidden="true">
        {Array.from({ length: TICKS }).map((_, i) => (
          <span key={i} className={`tick${i % 5 === 0 ? ' thick' : ''}`} />
        ))}
      </div>

      <div className="leaders-panel">
        <h2>Current Leaders</h2>
        {error ? (
          <p className="form-error">{error}</p>
        ) : loading ? (
          <div className="table-skeleton" aria-hidden="true">
            <div className="skeleton-row" />
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        ) : leaders.length === 0 ? (
          <p className="muted-text">No scores yet — be the first!</p>
        ) : (
          <ol className="leaders-list">
            {leaders.map((e) => (
              <li key={e.user_id}>
                <span className="leaders-rank">{e.rank}</span>
                <span className="leaders-name">{e.username}</span>
                <span className="leaders-score">{e.best_score}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="leaders-note">Think you can beat them? It only takes 60 seconds.</p>
      </div>
    </div>
  )
}