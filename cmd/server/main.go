package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"github.com/go-chi/cors"

	"clickrush/internal/auth"
	"clickrush/internal/db"
	"clickrush/internal/handlers"
	"clickrush/internal/models"
)

type Config struct {
	DBURL          string
	JWTSecret      string
	Port           string
	AllowedOrigins string
}

func loadConfig() Config {
	return Config{
		DBURL:          getenv("DB_URL", ""),
		JWTSecret:      getenv("JWT_SECRET", ""),
		Port:           getenv("PORT", "8080"),
		AllowedOrigins: getenv("ALLOWED_ORIGINS", "http://localhost:5173"),
	}
}

func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

// allowedOrigins parses a comma-separated origin list, trimming whitespace and
// dropping empty entries. Never returns an empty slice.
func allowedOrigins(raw string) []string {
	var origins []string
	for _, o := range strings.Split(raw, ",") {
		if o = strings.TrimSpace(o); o != "" {
			origins = append(origins, o)
		}
	}
	if len(origins) == 0 {
		return []string{"http://localhost:5173"}
	}
	return origins
}

func main() {
	cfg := loadConfig()

	database, err := db.Open(cfg.DBURL)
	if err != nil {
		log.Fatalf("open db: %v", err)
	}
	defer database.Close()

	startupCtx, startupCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer startupCancel()
	if err := db.Ping(startupCtx, database); err != nil {
		log.Fatalf("ping db: %v", err)
	}

	r := chi.NewRouter()
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   allowedOrigins(cfg.AllowedOrigins),
		AllowedMethods:   []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type"},
		ExposedHeaders:   []string{"Link"},
		AllowCredentials: false,
		MaxAge:           300,
	}))
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)

	r.Get("/health", func(w http.ResponseWriter, req *http.Request) {
		ctx, cancel := context.WithTimeout(req.Context(), 3*time.Second)
		defer cancel()
		if err := database.PingContext(ctx); err != nil {
			http.Error(w, `{"status":"unavailable","db":"down"}`, http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok","db":"up"}`))
	})

	authHandler := handlers.NewAuthHandler(database, cfg.JWTSecret)
	r.Route("/api/auth", func(r chi.Router) {
		r.Post("/signup", authHandler.Signup)
		r.Post("/login", authHandler.Login)
		r.Group(func(r chi.Router) {
			r.Use(auth.JWT(cfg.JWTSecret))
			r.Get("/me", authHandler.Me)
		})
	})

	gameHandler := handlers.NewGameHandler(database, models.NewGameStore())
	r.Route("/api/games", func(r chi.Router) {
		r.Use(auth.JWT(cfg.JWTSecret))
		r.Post("/start", gameHandler.Start)
		r.Post("/{gameID}/submit", gameHandler.Submit)
	})

	leaderboardHandler := handlers.NewLeaderboardHandler(database)
	r.Route("/api/leaderboard", func(r chi.Router) {
		r.Get("/global", leaderboardHandler.Global)
		r.Get("/daily", leaderboardHandler.Daily)
		r.Get("/weekly", leaderboardHandler.Weekly)
	})

	userHandler := handlers.NewUserHandler(database)
	r.Route("/api/users", func(r chi.Router) {
		r.Group(func(r chi.Router) {
			r.Use(auth.JWT(cfg.JWTSecret))
			r.Get("/me/history", userHandler.History)
			r.Get("/me/rank", userHandler.Rank)
		})
	})

	addr := ":" + cfg.Port
	log.Printf("clickrush server listening on %s", addr)
	if err := http.ListenAndServe(addr, r); err != nil {
		log.Fatal(err)
	}
}