import { useCallback, useEffect, useState } from 'react'
import client from '../api/client'
import { useAuth } from '../context/AuthContext'

const PAGE_SIZE = 10

export default function Profile() {
  const { user } = useAuth()
  const [rank, setRank] = useState(null)
  const [history, setHistory] = useState(null)
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadHistory = useCallback(async (off) => {
    try {
      const res = await client.get(
        `/api/users/me/history?limit=${PAGE_SIZE}&offset=${off}`,
      )
      setHistory(res.data)
      setError('')
    } catch (err) {
      setError(err.response?.data?.error || 'Could not load history')
    }
  }, [])

  useEffect(() => {
    const load = async () => {
      setLoading(true)
      setError('')
      try {
        const res = await client.get('/api/users/me/rank')
        setRank(res.data)
      } catch (err) {
        setError(err.response?.data?.error || 'Could not load profile')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  useEffect(() => {
    loadHistory(offset)
  }, [offset, loadHistory])

  const total = history?.total ?? 0
  const hasNext = offset + PAGE_SIZE < total
  const pageStart = total === 0 ? 0 : offset + 1
  const pageEnd = Math.min(offset + PAGE_SIZE, total)

  const formatRank = (value) => (value === null || value === undefined ? '—' : value)

  return (
    <div className="page-shell">
      <h1>Profile</h1>

      {error && <p className="form-error">{error}</p>}

      {loading ? (
        <p className="page-loading">Loading…</p>
      ) : (
        <>
          <div className="profile-head">
            <h2>{user?.username}</h2>
            <p className="muted-text">{user?.email}</p>
          </div>

          {rank && (
            <div className="rank-cards">
              <div className="rank-card">
                <span className="rank-card-label">Global</span>
                <span className="rank-card-value">{formatRank(rank.global_rank)}</span>
              </div>
              <div className="rank-card">
                <span className="rank-card-label">Daily</span>
                <span className="rank-card-value">{formatRank(rank.daily_rank)}</span>
              </div>
              <div className="rank-card">
                <span className="rank-card-label">Weekly</span>
                <span className="rank-card-value">{formatRank(rank.weekly_rank)}</span>
              </div>
            </div>
          )}

          <h3>Game History</h3>
          {!history || history.games.length === 0 ? (
            <p className="muted-text">No games played yet.</p>
          ) : (
            <>
              <table className="rank-table">
                <thead>
                  <tr>
                    <th>Score</th>
                    <th>Clicks</th>
                    <th>Mode</th>
                    <th>Played</th>
                  </tr>
                </thead>
                <tbody>
                  {history.games.map((g) => (
                    <tr key={g.id}>
                      <td>{g.score}</td>
                      <td>{g.clicks}</td>
                      <td>{g.game_mode}</td>
                      <td>{new Date(g.ended_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="pagination">
                <button
                  type="button"
                  className="primary-button"
                  disabled={offset === 0}
                  onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
                >
                  Previous
                </button>
                <span className="muted-text">
                  {pageStart}–{pageEnd} of {total}
                </span>
                <button
                  type="button"
                  className="primary-button"
                  disabled={!hasNext}
                  onClick={() => setOffset((o) => o + PAGE_SIZE)}
                >
                  Next
                </button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}