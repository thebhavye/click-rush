package models

import "time"

type User struct {
	ID           int64     `json:"id"`
	Username     string    `json:"username"`
	Email        string    `json:"email"`
	PasswordHash string    `json:"-"`
	CreatedAt    time.Time `json:"created_at"`
}

type Game struct {
	ID        int64     `json:"id"`
	UserID    int64     `json:"user_id"`
	Clicks    int       `json:"clicks"`
	Score     int       `json:"score"`
	GameMode  string    `json:"game_mode"`
	StartedAt time.Time `json:"started_at"`
	EndedAt   time.Time `json:"ended_at"`
	CreatedAt time.Time `json:"created_at"`
}