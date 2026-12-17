const express = require('express');

const { pool } = require('../db');
const { requireAuth } = require('../auth');
const { asyncHandler, fail, isDate, isTime, minutes, text } = require('../http');

const router = express.Router();
router.use(requireAuth);

const classSelect = `
  SELECT
    c.id,
    c.name,
    c.trainer_id AS "trainerId",
    u.name AS "trainerName",
    to_char(c.scheduled_date, 'YYYY-MM-DD') AS "scheduledDate",
    to_char(c.start_time, 'HH24:MI') AS "startTime",
    to_char(c.end_time, 'HH24:MI') AS "endTime"
  FROM classes c
  JOIN users u ON u.id = c.trainer_id
`;

function scheduleFrom(body) {
  const name = text(body.name, 40, 'Class');
  const scheduledDate = text(body.scheduledDate, 10, 'Date');
  const startTime = text(body.startTime, 5, 'Start time');
  const endTime = text(body.endTime, 5, 'End time');
  if (!name) throw fail(400, 'Choose a class.');
  if (!scheduledDate || !isDate(scheduledDate)) throw fail(400, 'Choose a valid date.');
  if (!startTime || !isTime(startTime) || !endTime || !isTime(endTime)) {
    throw fail(400, 'Use times like 09:30.');
  }
  if (minutes(endTime) <= minutes(startTime)) {
    throw fail(400, 'The class has to end after it starts.');
  }
  return { name, scheduledDate, startTime, endTime };
}

async function trainerFor(req) {
  if (req.user.role === 'user') {
    const { rows } = await pool.query('SELECT id, therapy_type FROM users WHERE id = $1', [req.user.id]);
    if (!rows[0]?.therapy_type) throw fail(403, 'Only a trainer can save a class.');
    return req.user.id;
  }
  const trainerId = Number(req.body.trainerId);
  if (!Number.isInteger(trainerId)) throw fail(400, 'Choose a trainer.');
  const { rows } = await pool.query(
    'SELECT id FROM users WHERE id = $1 AND therapy_type IS NOT NULL',
    [trainerId],
  );
  if (!rows[0]) throw fail(400, 'Choose a trainer.');
  return trainerId;
}

async function overlaps(trainerId, schedule, ignoreId) {
  const { rows } = await pool.query(
    `
    SELECT id
    FROM classes
    WHERE trainer_id = $1
      AND scheduled_date = $2::date
      AND ($3::int IS NULL OR id <> $3)
      AND start_time < $5::time
      AND end_time > $4::time
    `,
    [trainerId, schedule.scheduledDate, ignoreId ?? null, schedule.startTime, schedule.endTime],
  );
  if (rows[0]) throw fail(409, 'That trainer already has a class in this time.');
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const date = String(req.query.date || '');
    if (!isDate(date)) throw fail(400, 'Choose a valid date.');
    const { rows } = await pool.query(
      `${classSelect} WHERE c.scheduled_date = $1::date ORDER BY c.start_time, u.name`,
      [date],
    );
    res.json({ classes: rows });
  }),
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const schedule = scheduleFrom(req.body);
    const trainerId = await trainerFor(req);
    await overlaps(trainerId, schedule, null);
    const inserted = await pool.query(
      `
      INSERT INTO classes (name, trainer_id, scheduled_date, start_time, end_time, created_by)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id
      `,
      [schedule.name, trainerId, schedule.scheduledDate, schedule.startTime, schedule.endTime, req.user.id],
    );
    const { rows } = await pool.query(`${classSelect} WHERE c.id = $1`, [inserted.rows[0].id]);
    res.status(201).json({ class: rows[0] });
  }),
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw fail(400, 'Unknown class.');
    const { rows } = await pool.query('SELECT trainer_id FROM classes WHERE id = $1', [id]);
    if (!rows[0]) throw fail(404, 'Class not found.');
    if (req.user.role === 'user' && Number(req.user.id) !== rows[0].trainer_id) {
      throw fail(403, 'Your role cannot do that.');
    }
    await pool.query('DELETE FROM classes WHERE id = $1', [id]);
    res.json({ ok: true });
  }),
);

module.exports = router;
