-- Sprint 3 — painel administrativo (US32–US38), preferências e sincronização (US39–US44, US54), 2FA (US55),
-- câmera/sensores (US45–US49), viagem ativa (US50–US53), pontos (US57) e extras (RF25, RF61, RF63, RF81).
-- Nenhum dado existente é apagado.

-- ---------- Tarifas (US41) ----------
CREATE TABLE fare_zones (
  id          SERIAL PRIMARY KEY,
  code        TEXT NOT NULL,
  name        TEXT NOT NULL,
  fare_cents  INTEGER NOT NULL,
  CONSTRAINT fare_zones_code_key UNIQUE (code),
  CONSTRAINT fare_zones_fare_positive CHECK (fare_cents > 0)
);
ALTER TABLE stops ADD COLUMN zone_id INTEGER;
ALTER TABLE stops ADD CONSTRAINT stops_zone_fk FOREIGN KEY (zone_id) REFERENCES fare_zones(id) ON DELETE SET NULL;

-- ---------- Usuários: 2FA, pontos, tutorial (US55, US56, US57) ----------
ALTER TABLE users
  ADD COLUMN mfa_secret_enc TEXT,
  ADD COLUMN mfa_enabled_at TIMESTAMPTZ,
  ADD COLUMN mfa_last_step BIGINT,
  ADD COLUMN last_seen_at TIMESTAMPTZ,
  ADD COLUMN onboarded_at TIMESTAMPTZ,
  ADD COLUMN points INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD CONSTRAINT users_points_nonneg CHECK (points >= 0);

CREATE TABLE mfa_recovery_codes (
  id         SERIAL PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL,
  used_at    TIMESTAMPTZ
);
CREATE INDEX mfa_recovery_codes_user_idx ON mfa_recovery_codes (user_id);

-- ---------- Preferências no servidor (US54, US39–US44, US47, RF48, RF62) ----------
CREATE TABLE user_preferences (
  user_id             UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme               TEXT NOT NULL DEFAULT 'system',
  units               TEXT NOT NULL DEFAULT 'km',
  fare_zone_id        INTEGER REFERENCES fare_zones(id) ON DELETE SET NULL,
  map_provider        TEXT NOT NULL DEFAULT 'osm',
  data_saver          BOOLEAN NOT NULL DEFAULT false,
  auto_brightness     BOOLEAN NOT NULL DEFAULT false,
  tts                 BOOLEAN NOT NULL DEFAULT false,
  daily_summary_time  TEXT,
  -- US54 — quando cada campo foi alterado no aparelho (último a gravar vence, campo a campo)
  field_updated       JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT user_preferences_theme_check CHECK (theme IN ('system', 'light', 'dark')),
  CONSTRAINT user_preferences_units_check CHECK (units IN ('km', 'mi')),
  CONSTRAINT user_preferences_map_check CHECK (map_provider IN ('osm', 'esri', 'esri_sat', 'carto_light', 'carto_dark', 'google', 'auto')),
  CONSTRAINT user_preferences_summary_check CHECK (daily_summary_time IS NULL OR daily_summary_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);

-- ---------- Sessões por aparelho (US54) ----------
CREATE TABLE sessions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_label  TEXT NOT NULL DEFAULT 'Aparelho',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at    TIMESTAMPTZ
);
CREATE INDEX sessions_user_idx ON sessions (user_id, created_at DESC);

-- ---------- Auditoria (RF63) ----------
CREATE TABLE audit_log (
  id          BIGSERIAL PRIMARY KEY,
  actor_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,
  entity      TEXT NOT NULL,
  entity_id   TEXT,
  details     JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip          TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_created_idx ON audit_log (created_at DESC);
CREATE INDEX audit_log_actor_idx ON audit_log (actor_id);

-- ---------- Uso do app para relatórios (US35) ----------
CREATE TABLE usage_events (
  id          BIGSERIAL PRIMARY KEY,
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  kind        TEXT NOT NULL,
  line_id     INTEGER REFERENCES lines(id) ON DELETE SET NULL,
  stop_id     INTEGER REFERENCES stops(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT usage_events_kind_check CHECK (kind IN ('line_search', 'line_view', 'stop_view', 'plan', 'login', 'qr_scan', 'voice_search'))
);
CREATE INDEX usage_events_kind_created_idx ON usage_events (kind, created_at);
CREATE INDEX usage_events_created_idx ON usage_events (created_at);

-- ---------- Comunicados em massa (US37) ----------
CREATE TABLE announcements (
  id          SERIAL PRIMARY KEY,
  author_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  title       TEXT NOT NULL,
  message     TEXT NOT NULL,
  audience    TEXT NOT NULL,
  line_id     INTEGER REFERENCES lines(id) ON DELETE SET NULL,
  recipients  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT announcements_title_len CHECK (length(title) BETWEEN 1 AND 120),
  CONSTRAINT announcements_message_len CHECK (length(message) BETWEEN 1 AND 600),
  CONSTRAINT announcements_audience_check CHECK (audience IN ('all', 'line_favorites'))
);

-- ---------- Manutenção (US38): novo tipo de aviso de serviço ----------
ALTER TABLE service_alerts DROP CONSTRAINT service_alerts_kind_check;
ALTER TABLE service_alerts ADD CONSTRAINT service_alerts_kind_check CHECK (kind IN ('delay', 'detour', 'suspension', 'maintenance'));
ALTER TABLE service_alerts ADD COLUMN created_by UUID REFERENCES users(id) ON DELETE SET NULL;

-- ---------- Linhas arquivadas (US33) ----------
ALTER TABLE lines ADD COLUMN archived_at TIMESTAMPTZ;

-- ---------- Rotas personalizadas (US52) ----------
CREATE TABLE custom_routes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT custom_routes_name_len CHECK (length(name) BETWEEN 1 AND 60)
);
CREATE INDEX custom_routes_user_idx ON custom_routes (user_id, updated_at DESC);
CREATE TABLE custom_route_stops (
  route_id  UUID NOT NULL REFERENCES custom_routes(id) ON DELETE CASCADE,
  stop_id   INTEGER NOT NULL REFERENCES stops(id) ON DELETE CASCADE,
  seq       INTEGER NOT NULL,
  PRIMARY KEY (route_id, seq)
);

-- ---------- Fotos de pontos (US48, RF41) ----------
CREATE TABLE stop_photos (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stop_id      INTEGER NOT NULL REFERENCES stops(id) ON DELETE CASCADE,
  user_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  file_name    TEXT NOT NULL,
  mime         TEXT NOT NULL,
  bytes        INTEGER NOT NULL,
  lat          DOUBLE PRECISION,
  lng          DOUBLE PRECISION,
  kind         TEXT NOT NULL DEFAULT 'photo',
  description  TEXT,
  status       TEXT NOT NULL DEFAULT 'pending',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT stop_photos_kind_check CHECK (kind IN ('photo', 'damage')),
  CONSTRAINT stop_photos_status_check CHECK (status IN ('pending', 'approved', 'rejected')),
  CONSTRAINT stop_photos_desc_len CHECK (description IS NULL OR length(description) <= 500)
);
CREATE INDEX stop_photos_stop_status_idx ON stop_photos (stop_id, status);
ALTER TABLE reports ADD COLUMN photo_id UUID REFERENCES stop_photos(id) ON DELETE SET NULL;

-- ---------- Sugestões (RF42, RF43) ----------
CREATE SEQUENCE suggestion_protocol_seq;
CREATE TABLE suggestions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  protocol    TEXT NOT NULL,
  category    TEXT NOT NULL,
  message     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'received',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT suggestions_protocol_key UNIQUE (protocol),
  CONSTRAINT suggestions_category_check CHECK (category IN ('app', 'line', 'stop', 'other')),
  CONSTRAINT suggestions_message_len CHECK (length(message) BETWEEN 1 AND 1000),
  CONSTRAINT suggestions_status_check CHECK (status IN ('received', 'in_review', 'done', 'dismissed'))
);
CREATE INDEX suggestions_user_idx ON suggestions (user_id, created_at DESC);

-- ---------- Cartões de transporte (US49; saldo simulado) ----------
CREATE TABLE transport_cards (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label          TEXT NOT NULL,
  number_masked  TEXT NOT NULL,
  number_hash    TEXT NOT NULL,
  balance_cents  INTEGER NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT transport_cards_user_hash_key UNIQUE (user_id, number_hash),
  CONSTRAINT transport_cards_balance_nonneg CHECK (balance_cents >= 0),
  CONSTRAINT transport_cards_label_len CHECK (length(label) BETWEEN 1 AND 40)
);

-- ---------- Pontos (US57) ----------
CREATE TABLE points_ledger (
  id          BIGSERIAL PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason      TEXT NOT NULL,
  ref_id      TEXT NOT NULL,
  points      INTEGER NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT points_ledger_reason_check CHECK (reason IN ('report_resolved', 'photo_approved', 'rating', 'suggestion_done', 'boarding_feedback')),
  CONSTRAINT points_ledger_unique UNIQUE (user_id, reason, ref_id)
);
CREATE INDEX points_ledger_user_idx ON points_ledger (user_id, created_at DESC);

-- ---------- Lugares próximos (RF25) ----------
CREATE TABLE pois (
  id        SERIAL PRIMARY KEY,
  name      TEXT NOT NULL,
  category  TEXT NOT NULL,
  lat       DOUBLE PRECISION NOT NULL,
  lng       DOUBLE PRECISION NOT NULL,
  CONSTRAINT pois_category_check CHECK (category IN ('hospital', 'shopping', 'school', 'park', 'pharmacy', 'terminal', 'other')),
  CONSTRAINT pois_lat_check CHECK (lat BETWEEN -90 AND 90),
  CONSTRAINT pois_lng_check CHECK (lng BETWEEN -180 AND 180)
);

-- ---------- Favoritas personalizadas (RF47) ----------
ALTER TABLE favorites ADD COLUMN icon TEXT, ADD COLUMN color TEXT;
ALTER TABLE favorites ADD CONSTRAINT favorites_color_check CHECK (color IS NULL OR color ~ '^#[0-9A-Fa-f]{6}$');

-- ---------- Contato de emergência (RF61) ----------
CREATE TABLE emergency_contacts (
  user_id  UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  phone    TEXT,
  email    TEXT,
  CONSTRAINT emergency_contacts_one_way CHECK (phone IS NOT NULL OR email IS NOT NULL)
);

-- ---------- Resultado do embarque (RF81) ----------
ALTER TABLE trips ADD COLUMN boarding_outcome TEXT;
ALTER TABLE trips ADD CONSTRAINT trips_boarding_outcome_check CHECK (boarding_outcome IS NULL OR boarding_outcome IN ('ok', 'missed', 'wrong_bus'));
