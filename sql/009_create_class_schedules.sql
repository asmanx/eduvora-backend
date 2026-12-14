CREATE TABLE class_schedules (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id    UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  day_of_week SMALLINT NOT NULL,
  start_time  TIME NOT NULL,
  end_time    TIME NOT NULL,
  room        VARCHAR(100),
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT class_schedules_day_check
    CHECK (day_of_week BETWEEN 1 AND 7),

  CONSTRAINT class_schedules_time_check
    CHECK (start_time < end_time),

  CONSTRAINT class_schedules_room_check
    CHECK (room IS NULL OR char_length(btrim(room)) BETWEEN 1 AND 100)
);

CREATE INDEX class_schedules_class_day_time_idx
  ON class_schedules (class_id, day_of_week, start_time);

CREATE INDEX class_schedules_active_idx
  ON class_schedules (is_active)
  WHERE is_active = TRUE;