package handlers

import (
	"database/sql"
	"net/http"
	"time"

	"clickrush/internal/auth"
)

type UserHandler struct {
	db *sql.DB
}

func NewUserHandler(db *sql.DB) *UserHandler {
	return &UserHandler{db: db}
}

type historyGame struct {
	ID        int64     `json:"id"`
	Clicks    int       `json:"clicks"`
	Score     int       `json:"score"`
	GameMode  string    `json:"game_mode"`
	StartedAt time.Time `json:"started_at"`
	EndedAt   time.Time `json:"ended_at"`
}

type historyResponse struct {
	Games []historyGame `json:"games"`
	Total int64         `json:"total"`
}

func (h *UserHandler) History(w http.ResponseWriter, r *http.Request) {
	userID, ok := auth.UserID(r.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	limit := queryLimit(r, "limit", 20, 100)
	offset := queryOffset(r)

	var total int64
	if err := h.db.QueryRowContext(r.Context(),
		`SELECT count(*) FROM games WHERE user_id = $1`, userID,
	).Scan(&total); err != nil {
		writeError(w, http.StatusInternalServerError, "could not load history")
		return
	}

	rows, err := h.db.QueryContext(r.Context(),
		`SELECT id, clicks, score, game_mode, started_at, ended_at
		 FROM games
		 WHERE user_id = $1
		 ORDER BY ended_at DESC, id DESC
		 LIMIT $2 OFFSET $3`,
		userID, limit, offset,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not load history")
		return
	}
	defer rows.Close()

	games := make([]historyGame, 0, limit)
	for rows.Next() {
		var g historyGame
		if err := rows.Scan(&g.ID, &g.Clicks, &g.Score, &g.GameMode, &g.StartedAt, &g.EndedAt); err != nil {
			writeError(w, http.StatusInternalServerError, "could not load history")
			return
		}
		games = append(games, g)
	}
	if err := rows.Err(); err != nil {
		writeError(w, http.StatusInternalServerError, "could not load history")
		return
	}

	writeJSON(w, http.StatusOK, historyResponse{Games: games, Total: total})
}

func (h *UserHandler) Rank(w http.ResponseWriter, r *http.Request) {
	userID, ok := auth.UserID(r.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	global, err := h.rankInWindow(r, userID, "")
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not compute rank")
		return
	}
	daily, err := h.rankInWindow(r, userID, "created_at::date = CURRENT_DATE")
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not compute rank")
		return
	}
	weekly, err := h.rankInWindow(r, userID, "created_at >= date_trunc('week', now())")
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not compute rank")
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"global_rank": global,
		"daily_rank":  daily,
		"weekly_rank": weekly,
	})
}

func (h *UserHandler) rankInWindow(r *http.Request, userID int64, where string) (any, error) {
	bestQuery := `SELECT MAX(score) FROM games WHERE user_id = $1`
	if where != "" {
		bestQuery += " AND " + where
	}
	var best sql.NullInt64
	if err := h.db.QueryRowContext(r.Context(), bestQuery, userID).Scan(&best); err != nil {
		return nil, err
	}
	if !best.Valid {
		return nil, nil
	}

	rankQuery := `SELECT count(*) FROM (SELECT user_id FROM games`
	if where != "" {
		rankQuery += " WHERE " + where
	}
	rankQuery += ` GROUP BY user_id HAVING MAX(score) > $1) AS sub`
	var count int64
	if err := h.db.QueryRowContext(r.Context(), rankQuery, best.Int64).Scan(&count); err != nil {
		return nil, err
	}
	return count + 1, nil
}