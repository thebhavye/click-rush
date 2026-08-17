CREATE TABLE users (
    id            BIGSERIAL PRIMARY KEY,
    username      TEXT        NOT NULL UNIQUE,
    email         TEXT        NOT NULL UNIQUE,
    password_hash TEXT        NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE games (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    clicks     INT         NOT NULL CHECK (clicks >= 0),
    score      INT         NOT NULL CHECK (score >= 0),
    game_mode  TEXT        NOT NULL DEFAULT 'classic',
    started_at TIMESTAMPTZ NOT NULL,
    ended_at   TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_games_user_id ON games(user_id);
CREATE INDEX idx_games_score ON games(score DESC);
CREATE INDEX idx_games_created_at ON games(created_at);