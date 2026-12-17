const { pool } = require('./db');
const { fail } = require('./http');

const THERAPIES = ['Normal', 'Private coaching', 'Muay Thai', 'Boxing', 'Karate'];
const THERAPY_SET = new Set(THERAPIES);

function therapyOf(value) {
  const therapy = typeof value === 'string' ? value.trim() : '';
  return THERAPY_SET.has(therapy) ? therapy : null;
}

async function doctorFor(doctorId, therapyType) {
  const id = doctorId == null || doctorId === '' ? null : Number(doctorId);
  if (id != null && !Number.isInteger(id)) throw fail(400, 'Choose a trainer.');
  if (therapyType && !THERAPY_SET.has(therapyType)) throw fail(400, 'Choose a type.');
  if (!id) return { doctorId: null, doctorName: null };
  const { rows } = await pool.query(
    'SELECT id, name, therapy_type AS "therapyType" FROM users WHERE id = $1 AND therapy_type IS NOT NULL',
    [id],
  );
  const doctor = rows[0];
  if (!doctor) throw fail(400, 'Choose a trainer.');
  if (therapyType && doctor.therapyType !== therapyType) {
    throw fail(400, 'That trainer does not coach this type.');
  }
  return { doctorId: doctor.id, doctorName: doctor.name };
}

async function listTherapies() {
  const { rows } = await pool.query('SELECT id, name FROM therapies ORDER BY name');
  return rows;
}

async function resolveTherapy(value) {
  const therapy = typeof value === 'string' ? value.trim() : '';
  if (!therapy) return null;
  const { rows } = await pool.query('SELECT name FROM therapies WHERE lower(name) = lower($1)', [therapy]);
  return rows[0]?.name ?? null;
}

async function participantScope(user) {
  if (!user) return { mode: 'none', coachId: null };
  if (user.role === 'admin') return { mode: 'all', coachId: null };
  const { rows } = await pool.query('SELECT therapy_type FROM users WHERE id = $1', [user.id]);
  if (rows[0]?.therapy_type) return { mode: 'coach', coachId: Number(user.id) };
  if (user.role === 'sub-admin') return { mode: 'all', coachId: null };
  return { mode: 'none', coachId: null };
}

function ownedBy(scope, column, params) {
  if (scope.mode === 'all') return '';
  if (scope.mode !== 'coach') return ' AND FALSE';
  params.push(scope.coachId);
  return ` AND ${column} = $${params.length}`;
}

module.exports = { THERAPIES, THERAPY_SET, therapyOf, doctorFor, listTherapies, resolveTherapy, participantScope, ownedBy };
