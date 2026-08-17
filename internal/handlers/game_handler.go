package handlers

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"

	"clickrush/internal/auth"
	"clickrush/internal/models"
)

const (
	minElapsed = 58 * time.Second
	maxElapsed = 65 * time.Second

	maxClicksPerSecond = 30
)

var (
	errElapsedTooShort = errors.New("elapsed too short")
	errElapsedTooLong  = errors.New("elapsed too long")
	errNegativeClicks  = errors.New("negative clicks")
	errClicksTooHigh   = errors.New("clicks too high")
)

type GameHandler struct {
	db    *sql.DB
	store *models.GameStore
}

func NewGameHandler(db *sql.DB, store *models.GameStore) *GameHandler {
	return &GameHandler{db: db, store: store}
}

type startResponse struct {
	GameID    string    `json:"game_id"`
	StartedAt time.Time `json:"started_at"`
}

type submitRequest struct {
	Clicks int `json:"clicks"`
}

type submitResponse struct {
	ID        int64     `json:"id"`
	Clicks    int       `json:"clicks"`
	Score     int       `json:"score"`
	GameMode  string    `json:"game_mode"`
	StartedAt time.Time `json:"started_at"`
	EndedAt   time.Time `json:"ended_at"`
}

func (h *GameHandler) Start(w http.ResponseWriter, r *http.Request) {
	userID, ok := auth.UserID(r.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	mode := "classic"
	if r.Body != nil {
		var req struct {
			GameMode string `json:"game_mode"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err == nil && req.GameMode != "" {
			mode = req.GameMode
		}
	}

	session, err := h.store.Start(userID, mode)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not start game")
		return
	}

	writeJSON(w, http.StatusCreated, startResponse{GameID: session.GameID, StartedAt: session.StartedAt})
}

func (h *GameHandler) Submit(w http.ResponseWriter, r *http.Request) {
	userID, ok := auth.UserID(r.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	gameID := chi.URLParam(r, "gameID")
	if gameID == "" {
		writeError(w, http.StatusBadRequest, "missing game id")
		return
	}

	var req submitRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	var result submitResponse
	err := h.store.Run(gameID, userID, func(session *models.GameSession) error {
		endedAt := time.Now()
		elapsed := endedAt.Sub(session.StartedAt)
		switch {
		case elapsed < minElapsed:
			return errElapsedTooShort
		case elapsed > maxElapsed:
			return errElapsedTooLong
		case req.Clicks < 0:
			return errNegativeClicks
		case req.Clicks > maxClicksPerSecond*int(elapsed.Seconds()):
			return errClicksTooHigh
		}

		var row models.Game
		err := h.db.QueryRowContext(r.Context(),
			`INSERT INTO games (user_id, clicks, score, game_mode, started_at, ended_at)
			 VALUES ($1, $2, $3, $4, $5, $6)
			 RETURNING id, clicks, score, game_mode, started_at, ended_at`,
			userID, req.Clicks, req.Clicks, session.Mode, session.StartedAt, endedAt,
		).Scan(&row.ID, &row.Clicks, &row.Score, &row.GameMode, &row.StartedAt, &row.EndedAt)
		if err != nil {
			return err
		}
		result = submitResponse{
			ID:        row.ID,
			Clicks:    row.Clicks,
			Score:     row.Score,
			GameMode:  row.GameMode,
			StartedAt: row.StartedAt,
			EndedAt:   row.EndedAt,
		}
		return nil
	})

	switch {
	case err == nil:
		writeJSON(w, http.StatusCreated, result)
	case errors.Is(err, models.ErrNotFound):
		writeError(w, http.StatusNotFound, "game not found")
	case errors.Is(err, models.ErrForbidden):
		writeError(w, http.StatusForbidden, "game does not belong to you")
	case errors.Is(err, models.ErrAlreadySubmitted):
		writeError(w, http.StatusConflict, "game already submitted")
	case errors.Is(err, errElapsedTooShort):
		writeError(w, http.StatusBadRequest, "time check failed: game ended too early")
	case errors.Is(err, errElapsedTooLong):
		writeError(w, http.StatusBadRequest, "time check failed: submission too late")
	case errors.Is(err, errNegativeClicks):
		writeError(w, http.StatusBadRequest, "clicks cannot be negative")
	case errors.Is(err, errClicksTooHigh):
		writeError(w, http.StatusBadRequest, "clicks implausibly high: exceeds 30 clicks/sec sustained")
	default:
		writeError(w, http.StatusInternalServerError, "could not save game")
	}
}