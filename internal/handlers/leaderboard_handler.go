package handlers

import (
	"database/sql"
	"net/http"
	"strconv"
)

type LeaderboardHandler struct {
	db *sql.DB
}

func NewLeaderboardHandler(db *sql.DB) *LeaderboardHandler {
	return &LeaderboardHandler{db: db}
}

type leaderboardEntry struct {
	Rank      int64  `json:"rank"`
	UserID    int64  `json:"user_id"`
	Username  string `json:"username"`
	BestScore int    `json:"best_score"`
}

func (h *LeaderboardHandler) Global(w http.ResponseWriter, r *http.Request) {
	h.list(w, r, "")
}

func (h *LeaderboardHandler) Daily(w http.ResponseWriter, r *http.Request) {
	h.list(w, r, "g.created_at::date = CURRENT_DATE")
}

func (h *LeaderboardHandler) Weekly(w http.ResponseWriter, r *http.Request) {
	h.list(w, r, "g.created_at >= date_trunc('week', now())")
}

func (h *LeaderboardHandler) list(w http.ResponseWriter, r *http.Request, where string) {
	limit := queryLimit(r, "limit", 50, 100)

	q := `SELECT u.id, u.username, MAX(g.score) AS best_score
	      FROM games g
	      JOIN users u ON u.id = g.user_id`
	if where != "" {
		q += "\nWHERE " + where
	}
	q += "\nGROUP BY u.id, u.username\nORDER BY best_score DESC, u.id ASC\nLIMIT " + strconv.Itoa(limit)

	rows, err := h.db.QueryContext(r.Context(), q)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not load leaderboard")
		return
	}
	defer rows.Close()

	entries := make([]leaderboardEntry, 0, limit)
	var rank int64
	for rows.Next() {
		rank++
		var e leaderboardEntry
		if err := rows.Scan(&e.UserID, &e.Username, &e.BestScore); err != nil {
			writeError(w, http.StatusInternalServerError, "could not load leaderboard")
			return
		}
		e.Rank = rank
		entries = append(entries, e)
	}
	if err := rows.Err(); err != nil {
		writeError(w, http.StatusInternalServerError, "could not load leaderboard")
		return
	}

	writeJSON(w, http.StatusOK, entries)
}

func queryLimit(r *http.Request, key string, def, max int) int {
	raw := r.URL.Query().Get(key)
	if raw == "" {
		return def
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n < 1 {
		return def
	}
	if n > max {
		return max
	}
	return n
}

func queryOffset(r *http.Request) int {
	raw := r.URL.Query().Get("offset")
	if raw == "" {
		return 0
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n < 0 {
		return 0
	}
	return n
}