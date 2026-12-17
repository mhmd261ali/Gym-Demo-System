const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { pool, waitForDb } = require('./db');
const { runSetup } = require('./setup');
const authRoutes = require('./routes/auth');
const patientRoutes = require('./routes/patients');
const reservationRoutes = require('./routes/reservations');
const documentRoutes = require('./routes/documents');
const userRoutes = require('./routes/users');
const doctorRoutes = require('./routes/doctors');
const instrumentRoutes = require('./routes/instruments');
const incomeRoutes = require('./routes/income');
const outcomeRoutes = require('./routes/outcome');
const dashboardRoutes = require('./routes/dashboard');
const settingsRoutes = require('./routes/settings');
const classRoutes = require('./routes/classes');

const app = express();
app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.use('/api/auth', authRoutes);
app.use('/api/patients', patientRoutes);
app.use('/api/reservations', reservationRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/users', userRoutes);
app.use('/api/doctors', doctorRoutes);
app.use('/api/instruments', instrumentRoutes);
app.use('/api/income', incomeRoutes);
app.use('/api/outcome', outcomeRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/classes', classRoutes);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

app.use((error, _req, res, _next) => {
  if (error.status) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  if (error.code === '23505') {
    res.status(409).json({ error: 'That email is already in use.' });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

async function main() {
  await waitForDb();
  const ready = await pool.query(`SELECT to_regclass('public.users') AS name`);
  if (!ready.rows[0].name) {
    console.log('First start: creating the gym database and demo floor.');
    await runSetup();
  }
  await pool.query(`
    CREATE TABLE IF NOT EXISTS instruments (
      id SERIAL PRIMARY KEY,
      therapy_type TEXT NOT NULL,
      name TEXT NOT NULL,
      used_for TEXT NOT NULL,
      file_name TEXT,
      stored_name TEXT,
      mime_type TEXT,
      added_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await pool.query('CREATE INDEX IF NOT EXISTS instruments_therapy_idx ON instruments (therapy_type, name)');
  await pool.query('ALTER TABLE instruments ADD COLUMN IF NOT EXISTS price NUMERIC(12, 2) NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE instruments ADD COLUMN IF NOT EXISTS priced_at TIMESTAMPTZ');
  await pool.query('UPDATE instruments SET priced_at = created_at WHERE priced_at IS NULL');
  await pool.query('ALTER TABLE instruments ALTER COLUMN priced_at SET DEFAULT now()');
  await pool.query('ALTER TABLE instruments ALTER COLUMN priced_at SET NOT NULL');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS outcome_payments (
      id SERIAL PRIMARY KEY,
      month TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('salaries', 'rent', 'services')),
      label TEXT NOT NULL,
      amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
      created_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await pool.query('CREATE INDEX IF NOT EXISTS outcome_payments_month_idx ON outcome_payments (month, category)');
  await pool.query('ALTER TABLE outcome_payments ADD COLUMN IF NOT EXISTS staff_id INTEGER REFERENCES users (id) ON DELETE SET NULL');
  await pool.query('ALTER TABLE documents ADD COLUMN IF NOT EXISTS staff_id INTEGER REFERENCES users (id) ON DELETE SET NULL');
  await pool.query(`ALTER TABLE patients ADD COLUMN IF NOT EXISTS patient_type TEXT`);
  await pool.query(`ALTER TABLE patients DROP CONSTRAINT IF EXISTS patients_patient_type_check`);
  await pool.query(`UPDATE patients SET patient_type = 'Monthly' WHERE patient_type IS NULL OR btrim(patient_type) = '' OR patient_type NOT IN ('Monthly', 'Corporate', 'Class pack')`);
  await pool.query(`ALTER TABLE patients ADD CONSTRAINT patients_patient_type_check CHECK (patient_type IN ('Monthly', 'Corporate', 'Class pack'))`);
  await pool.query(`ALTER TABLE patients ADD COLUMN IF NOT EXISTS sessions_allotted INTEGER`);
  await pool.query(`ALTER TABLE reservations ADD COLUMN IF NOT EXISTS amount_paid NUMERIC(12, 2)`);
  await pool.query(`UPDATE reservations SET status = 'scheduled' WHERE status = 'arrived'`);
  await pool.query(`
    DO $$
    DECLARE
      constraint_name text;
    BEGIN
      SELECT con.conname INTO constraint_name
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      WHERE rel.relname = 'reservations'
        AND con.contype = 'c'
        AND pg_get_constraintdef(con.oid) ILIKE '%arrived%';
      IF constraint_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE reservations DROP CONSTRAINT %I', constraint_name);
        EXECUTE 'ALTER TABLE reservations ADD CONSTRAINT reservations_status_check CHECK (status IN (''scheduled'', ''completed'', ''cancelled''))';
      END IF;
    END $$;
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS clinic_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      reminder_hours INTEGER NOT NULL DEFAULT 24 CHECK (reminder_hours IN (1, 2, 6, 12, 24, 48))
    )
  `);
  await pool.query('INSERT INTO clinic_settings (id, reminder_hours) VALUES (1, 24) ON CONFLICT (id) DO NOTHING');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS therapies (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS therapies_name_idx ON therapies (lower(name))');
  const memberTypes = ['Normal', 'Private coaching', 'Muay Thai', 'Boxing', 'Karate'];
  for (const name of memberTypes) {
    await pool.query(
      'INSERT INTO therapies (name) SELECT $1 WHERE NOT EXISTS (SELECT 1 FROM therapies WHERE lower(name) = lower($1))',
      [name],
    );
  }
  await pool.query(`
    UPDATE users SET therapy_type = CASE email
      WHEN 'maryam@halden.gym' THEN 'Private coaching'
      WHEN 'khadija@halden.gym' THEN 'Private coaching'
      WHEN 'rana@halden.gym' THEN 'Boxing'
      WHEN 'layla@halden.gym' THEN 'Muay Thai'
      WHEN 'nadia@halden.gym' THEN 'Karate'
      WHEN 'samir@halden.gym' THEN 'Normal'
      ELSE therapy_type
    END
    WHERE email IN (
      'maryam@halden.gym', 'khadija@halden.gym', 'rana@halden.gym',
      'layla@halden.gym', 'nadia@halden.gym', 'samir@halden.gym'
    )
  `);
  await pool.query(`
    UPDATE users SET therapy_type = CASE therapy_type
      WHEN 'Personal training' THEN 'Private coaching'
      WHEN 'Group fitness' THEN 'Normal'
      WHEN 'Yoga' THEN 'Normal'
      ELSE therapy_type
    END
    WHERE therapy_type IN ('Personal training', 'Group fitness', 'Yoga')
  `);
  await pool.query(`
    UPDATE patients p
    SET therapy_type = u.therapy_type
    FROM users u
    WHERE p.doctor_id = u.id
      AND p.therapy_type IN ('Personal training', 'Group fitness', 'Yoga')
  `);
  await pool.query(`
    UPDATE patients SET therapy_type = CASE therapy_type
      WHEN 'Personal training' THEN 'Private coaching'
      WHEN 'Group fitness' THEN 'Normal'
      WHEN 'Yoga' THEN 'Normal'
      ELSE therapy_type
    END
    WHERE therapy_type IN ('Personal training', 'Group fitness', 'Yoga')
  `);
  await pool.query(`
    UPDATE instruments SET therapy_type = CASE name
      WHEN 'Adjustable bench' THEN 'Private coaching'
      WHEN 'Kettlebell' THEN 'Private coaching'
      WHEN 'Cable machine' THEN 'Private coaching'
      WHEN 'Dumbbell set' THEN 'Normal'
      WHEN 'Rowing machine' THEN 'Normal'
      WHEN 'Stationary bike' THEN 'Normal'
      WHEN 'Battle ropes' THEN 'Muay Thai'
      WHEN 'Plyo box' THEN 'Boxing'
      WHEN 'Yoga mat' THEN 'Karate'
      WHEN 'Yoga blocks' THEN 'Karate'
      WHEN 'Strap' THEN 'Karate'
      WHEN 'Bolster' THEN 'Karate'
      ELSE therapy_type
    END
    WHERE therapy_type IN ('Personal training', 'Group fitness', 'Yoga')
  `);
  await pool.query(`DELETE FROM therapies WHERE name IN ('Personal training', 'Group fitness', 'Yoga')`);
  await pool.query(`ALTER TABLE clinic_settings ADD COLUMN IF NOT EXISTS reminder_mode TEXT NOT NULL DEFAULT 'before'`);
  await pool.query(`ALTER TABLE clinic_settings ADD COLUMN IF NOT EXISTS reminder_time TIME NOT NULL DEFAULT '18:00'`);
  await pool.query('DELETE FROM documents WHERE stored_name IS NULL OR file_name IS NULL');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS classes (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      trainer_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      scheduled_date DATE NOT NULL,
      start_time TIME NOT NULL,
      end_time TIME NOT NULL,
      created_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (end_time > start_time)
    )
  `);
  await pool.query('CREATE INDEX IF NOT EXISTS classes_date_idx ON classes (scheduled_date, start_time)');
  const existingClasses = await pool.query('SELECT COUNT(*)::int AS count FROM classes');
  if (existingClasses.rows[0].count === 0) {
    const trainers = await pool.query(
      'SELECT id, email FROM users WHERE email = ANY($1::text[])',
      [['nadia@halden.gym', 'samir@halden.gym', 'rana@halden.gym', 'layla@halden.gym']],
    );
    const trainerId = Object.fromEntries(trainers.rows.map((row) => [row.email, row.id]));
    const samples = [
      [0, '08:00', '09:00', 'Yoga', 'nadia@halden.gym'],
      [0, '09:30', '10:30', 'Aerobics', 'rana@halden.gym'],
      [0, '17:00', '18:00', 'Zumba', 'layla@halden.gym'],
      [0, '18:00', '19:15', 'Yoga', 'samir@halden.gym'],
      [1, '08:00', '09:00', 'Yoga', 'nadia@halden.gym'],
      [1, '10:00', '11:00', 'Zumba', 'layla@halden.gym'],
      [1, '17:30', '18:30', 'Aerobics', 'rana@halden.gym'],
      [-1, '09:00', '10:00', 'Aerobics', 'rana@halden.gym'],
      [-1, '18:00', '19:00', 'Zumba', 'layla@halden.gym'],
    ];
    for (const [offset, start, end, name, email] of samples) {
      const trainer = trainerId[email];
      if (!trainer) continue;
      const when = new Date();
      when.setDate(when.getDate() + offset);
      const month = String(when.getMonth() + 1).padStart(2, '0');
      const day = String(when.getDate()).padStart(2, '0');
      await pool.query(
        `
        INSERT INTO classes (name, trainer_id, scheduled_date, start_time, end_time, created_by)
        VALUES ($1, $2, $3, $4, $5, $2)
        `,
        [name, trainer, `${when.getFullYear()}-${month}-${day}`, start, end],
      );
    }
  }
  const port = Number(process.env.PORT || 4000);
  app.listen(port, () => {
    console.log(`DoubleA API listening on http://localhost:${port}`);
  });
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = { app };
