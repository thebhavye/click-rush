import { useCallback, useEffect, useState } from 'react'
import client from '../api/client'
import { useAuth } from '../context/AuthContext'

const TABS = [
  { key: 'global', label: 'Global' },
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
]

const REFRESH_MS = 15000

export default function Leaderboard() {
  const { user } = useAuth()
  const [tab, setTab] = useState('global')
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async (tabKey) => {
    try {
      const res = await client.get(`/api/leaderboard/${tabKey}?limit=50`)
      setEntries(res.data)
      setError('')
    } catch (err) {
      setError(err.response?.data?.error || 'Could not load leaderboard')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    setEntries([])
    setLoading(true)
    load(tab)
    const interval = setInterval(() => load(tab), REFRESH_MS)
    return () => clearInterval(interval)
  }, [tab, load])

  const showSkeleton = loading && entries.length === 0

  return (
    <div className="page-shell">
      <h1>Leaderboard</h1>

      <div className="tabs">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`tab${t.key === tab ? ' active' : ''}`}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <p className="form-error">{error}</p>}

      {showSkeleton ? (
        <div className="table-skeleton" aria-hidden="true">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skeleton-row" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <p className="muted-text">No scores yet — be the first!</p>
      ) : (
        <div key={tab} className="leaderboard-fade">
          <table className="rank-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Player</th>
                <th>Best Score</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr
                  key={e.user_id}
                  className={e.user_id === user?.id ? 'current-user' : ''}
                >
                  <td className={`rank-cell${e.rank <= 3 ? ` medal-${e.rank}` : ''}`}>
                    {e.rank <= 3 ? <span className="medal">{e.rank}</span> : e.rank}
                  </td>
                  <td>
                    {e.username}
                    {e.user_id === user?.id ? ' (you)' : ''}
                  </td>
                  <td>{e.best_score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="muted-text small">
        Refreshes automatically every {REFRESH_MS / 1000}s.
      </p>
    </div>
  )
}