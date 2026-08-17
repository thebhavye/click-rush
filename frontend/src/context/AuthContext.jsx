import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import client, { TOKEN_KEY } from '../api/client'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY))
  const [loading, setLoading] = useState(() => !!localStorage.getItem(TOKEN_KEY))

  useEffect(() => {
    let cancelled = false
    const restore = async () => {
      const stored = localStorage.getItem(TOKEN_KEY)
      if (!stored) {
        setLoading(false)
        return
      }
      try {
        const res = await client.get('/api/auth/me')
        if (!cancelled) setUser(res.data)
      } catch {
        if (!cancelled) {
          localStorage.removeItem(TOKEN_KEY)
          setToken(null)
          setUser(null)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    restore()
    return () => {
      cancelled = true
    }
  }, [])

  const login = useCallback(async (email, password) => {
    const res = await client.post('/api/auth/login', { email, password })
    const newToken = res.data.token
    localStorage.setItem(TOKEN_KEY, newToken)
    setToken(newToken)
    const me = await client.get('/api/auth/me')
    setUser(me.data)
    return me.data
  }, [])

  const signup = useCallback(async (username, email, password) => {
    await client.post('/api/auth/signup', { username, email, password })
    const res = await client.post('/api/auth/login', { email, password })
    const newToken = res.data.token
    localStorage.setItem(TOKEN_KEY, newToken)
    setToken(newToken)
    const me = await client.get('/api/auth/me')
    setUser(me.data)
    return me.data
  }, [])

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY)
    setToken(null)
    setUser(null)
  }, [])

  const value = useMemo(
    () => ({ user, token, loading, login, signup, logout }),
    [user, token, loading, login, signup, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return ctx
}