const express = require('express');

const { pool } = require('../db');
const { requireAuth } = require('../auth');
const { THERAPIES, participantScope } = require('../care');
const { asyncHandler, fail } = require('../http');

const router = express.Router();
router.use(requireAuth);

const MONTH = /^\d{4}-\d{2}$/;
const THERAPY_OF = `COALESCE(p.therapy_type, d.therapy_type)`;

function monthBounds(month) {
  const [year, part] = month.split('-').map(Number);
  const last = new Date(year, part, 0).getDate();
  return {
    from: `${month}-01`,
    to: `${month}-${String(last).padStart(2, '0')}`,
  };
}

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function monthInstants(month) {
  const [year, part] = month.split('-').map(Number);
  return [new Date(year, part - 1, 1).toISOString(), new Date(year, part, 1).toISOString()];
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const month = String(req.query.month || currentMonth()).trim();
    if (!MONTH.test(month)) throw fail(400, 'Choose a month.');
    const { from, to } = monthBounds(month);
    const range = [from, to];
    const priced = monthInstants(month);
    const scope = await participantScope(req.user);
    const owned = (params, column) => {
      if (scope.mode === 'all') return '';
      if (scope.mode !== 'coach') return ' AND FALSE';
      params.push(scope.coachId);
      return ` AND ${column} = $${params.length}`;
    };
    const sessionParams = [...range];
    const sessionOwned = owned(sessionParams, 'p.doctor_id');
    const incomeParams = [...range];
    const incomeOwned = owned(incomeParams, 'p.doctor_id');
    const trainerParams = [...range];
    const trainerOwned = owned(trainerParams, 'u.id');
    const memberParams = [...range];
    const memberOwned = owned(memberParams, 'p.doctor_id');
    const statusParams = [...range];
    const statusOwned = owned(statusParams, 'p.doctor_id');

    const [therapyResult, incomeResult, outcomeResult, paymentResult, therapistResult, patientResult, cancelledResult] = await Promise.all([
      pool.query(
        `
        SELECT
          ${THERAPY_OF} AS therapy,
          COUNT(*)::int AS sessions,
          COUNT(*) FILTER (WHERE r.status = 'completed')::int AS completed
        FROM reservations r
        JOIN patients p ON p.id = r.patient_id
        LEFT JOIN users d ON d.id = r.doctor_id
        WHERE r.status <> 'cancelled'
          AND r.scheduled_date >= $1::date
          AND r.scheduled_date <= $2::date
          ${sessionOwned}
        GROUP BY 1
        `,
        sessionParams,
      ),
      pool.query(
        `
        SELECT ${THERAPY_OF} AS therapy, COALESCE(SUM(r.amount_paid), 0)::float8 AS income
        FROM reservations r
        JOIN patients p ON p.id = r.patient_id
        LEFT JOIN users d ON d.id = r.doctor_id
        WHERE r.status <> 'cancelled'
          AND r.amount_paid IS NOT NULL
          AND r.scheduled_date >= $1::date
          AND r.scheduled_date <= $2::date
          ${incomeOwned}
        GROUP BY 1
        `,
        incomeParams,
      ),
      pool.query(
        `
        SELECT i.therapy_type AS therapy, COALESCE(SUM(i.price), 0)::float8 AS outcome
        FROM instruments i
        WHERE i.priced_at >= $1::timestamptz
          AND i.priced_at < $2::timestamptz
        GROUP BY 1
        `,
        priced,
      ),
      pool.query(
        `SELECT COALESCE(SUM(amount), 0)::float8 AS total FROM outcome_payments WHERE month = $1`,
        [month],
      ),
      pool.query(
        `
        SELECT
          u.id,
          u.name,
          u.therapy_type AS "therapyType",
          COUNT(r.id) FILTER (WHERE r.status <> 'cancelled')::int AS sessions
        FROM users u
        LEFT JOIN reservations r ON r.doctor_id = u.id
          AND r.scheduled_date >= $1::date
          AND r.scheduled_date <= $2::date
        WHERE u.therapy_type IS NOT NULL
          ${trainerOwned}
        GROUP BY u.id
        ORDER BY sessions DESC, u.name
        `,
        trainerParams,
      ),
      pool.query(
        `
        SELECT
          p.id,
          p.full_name AS "fullName",
          p.therapy_type AS "therapyType",
          COUNT(r.id) FILTER (WHERE r.status <> 'cancelled')::int AS sessions
        FROM patients p
        LEFT JOIN reservations r ON r.patient_id = p.id
          AND r.scheduled_date >= $1::date
          AND r.scheduled_date <= $2::date
        WHERE TRUE
          ${memberOwned}
        GROUP BY p.id
        ORDER BY sessions DESC, p.full_name
        `,
        memberParams,
      ),
      pool.query(
        `
        SELECT
          COUNT(*) FILTER (WHERE r.status = 'completed')::int AS completed,
          COUNT(*) FILTER (WHERE r.status = 'scheduled')::int AS scheduled,
          COUNT(*) FILTER (WHERE r.status = 'cancelled')::int AS cancelled
        FROM reservations r
        JOIN patients p ON p.id = r.patient_id
        WHERE r.scheduled_date >= $1::date
          AND r.scheduled_date <= $2::date
          ${statusOwned}
        `,
        statusParams,
      ),
    ]);

    const sessionMap = new Map(therapyResult.rows.map((row) => [row.therapy, Number(row.sessions) || 0]));
    const completedMap = new Map(therapyResult.rows.map((row) => [row.therapy, Number(row.completed) || 0]));
    const incomeMap = new Map(incomeResult.rows.map((row) => [row.therapy, Number(row.income) || 0]));
    const outcomeMap = new Map(outcomeResult.rows.map((row) => [row.therapy, Number(row.outcome) || 0]));

    const therapies = THERAPIES.map((name) => ({
      name,
      sessions: sessionMap.get(name) ?? 0,
      completed: completedMap.get(name) ?? 0,
      income: incomeMap.get(name) ?? 0,
      outcome: outcomeMap.get(name) ?? 0,
    }));

    const known = new Set(THERAPIES);
    const leftoverSessions = [...sessionMap.entries()].reduce((sum, [name, count]) => (known.has(name) ? sum : sum + count), 0);
    const leftoverCompleted = [...completedMap.entries()].reduce((sum, [name, count]) => (known.has(name) ? sum : sum + count), 0);
    const leftoverIncome = [...incomeMap.entries()].reduce((sum, [name, amount]) => (known.has(name) ? sum : sum + amount), 0);
    const leftoverOutcome = [...outcomeMap.entries()].reduce((sum, [name, amount]) => (known.has(name) ? sum : sum + amount), 0);
    if (leftoverSessions || leftoverIncome || leftoverOutcome) {
      therapies.push({
        name: 'Unassigned',
        sessions: leftoverSessions,
        completed: leftoverCompleted,
        income: leftoverIncome,
        outcome: leftoverOutcome,
      });
    }

    const totalSessions = therapies.reduce((sum, item) => sum + item.sessions, 0);
    const totalIncome = therapies.reduce((sum, item) => sum + item.income, 0);
    const totalOutcome = therapies.reduce((sum, item) => sum + item.outcome, 0) + (Number(paymentResult.rows[0]?.total) || 0);

    const statusRow = cancelledResult.rows[0] ?? {};
    res.json({
      totalSessions,
      totalIncome,
      totalOutcome,
      completed: statusRow.completed ?? 0,
      arrived: statusRow.arrived ?? 0,
      scheduled: statusRow.scheduled ?? 0,
      cancelled: statusRow.cancelled ?? 0,
      therapies,
      therapists: therapistResult.rows,
      patients: patientResult.rows,
    });
  }),
);

module.exports = router;
