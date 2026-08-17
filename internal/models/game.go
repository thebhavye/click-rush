package models

import (
	"crypto/rand"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"
)

var (
	ErrNotFound         = errors.New("game not found")
	ErrForbidden        = errors.New("game does not belong to user")
	ErrAlreadySubmitted = errors.New("game already submitted")
)

const sessionRetention = 24 * time.Hour

type GameSession struct {
	GameID    string
	UserID    int64
	Mode      string
	StartedAt time.Time
	Submitted bool
}

type GameStore struct {
	mu       sync.Mutex
	sessions map[string]*GameSession
}

func NewGameStore() *GameStore {
	return &GameStore{sessions: make(map[string]*GameSession)}
}

func NewGameID() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	var sb strings.Builder
	for i, v := range b {
		if i == 4 || i == 6 || i == 8 || i == 10 {
			sb.WriteByte('-')
		}
		fmt.Fprintf(&sb, "%02x", v)
	}
	return sb.String(), nil
}

func (s *GameStore) Start(userID int64, mode string) (*GameSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.sweep()
	id, err := NewGameID()
	if err != nil {
		return nil, err
	}
	session := &GameSession{GameID: id, UserID: userID, Mode: mode, StartedAt: time.Now()}
	s.sessions[id] = session
	return session, nil
}

func (s *GameStore) Run(id string, userID int64, fn func(*GameSession) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	session, ok := s.sessions[id]
	if !ok {
		return ErrNotFound
	}
	if session.UserID != userID {
		return ErrForbidden
	}
	if session.Submitted {
		return ErrAlreadySubmitted
	}
	if err := fn(session); err != nil {
		return err
	}
	session.Submitted = true
	return nil
}

func (s *GameStore) sweep() {
	cutoff := time.Now().Add(-sessionRetention)
	for id, session := range s.sessions {
		if session.StartedAt.Before(cutoff) {
			delete(s.sessions, id)
		}
	}
}