const fs = require('fs');
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const bcrypt = require('bcryptjs');
const { Client } = require('pg');

const { uploadsDir } = require('./paths');
const { seedInstruments } = require('./seedInstruments');

function shift(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

const members = [
  ['Amira Hassan', '555-0142', 'amira.hassan@email.com', '1988-04-12', 'Female', 'Prefers morning lifting. Working toward a pull-up.', 'Private coaching', 'Monthly', null, 'maryam@halden.gym'],
  ['Jonah Ellis', '555-0177', 'jonah.ellis@email.com', '1975-11-02', 'Male', 'New to the floor. Starting with conditioning.', 'Boxing', 'Monthly', null, 'rana@halden.gym'],
  ['Priya Raman', '555-0190', 'priya.raman@email.com', '1992-07-19', 'Female', 'New member. Learning the basics.', 'Karate', 'Class pack', 8, 'nadia@halden.gym'],
  ['Luis Ortega', '555-0118', 'luis.ortega@email.com', '1964-01-30', 'Male', 'Company plan. Strength twice a week.', 'Private coaching', 'Corporate', 24, 'khadija@halden.gym'],
  ['Hanae Suzuki', '555-0164', 'hanae.suzuki@email.com', '2001-09-08', 'Female', 'Trains around match days. Right knee needs a warm-up.', 'Muay Thai', 'Monthly', null, 'layla@halden.gym'],
  ['Omar Farouk', '555-0133', 'omar.farouk@email.com', '1983-12-21', 'Male', 'Back on a strength block after a month away.', 'Private coaching', 'Monthly', null, 'maryam@halden.gym'],
  ['Elena Varga', '555-0188', 'elena.varga@email.com', '1971-05-14', 'Female', 'Uses a class pack. Trains on the open floor.', 'Normal', 'Class pack', 12, 'samir@halden.gym'],
  ['Marcus Webb', '555-0126', 'marcus.webb@email.com', '1996-03-03', 'Male', 'Returning after time off. Build conditioning first.', 'Boxing', 'Monthly', null, 'rana@halden.gym'],
  ['Leila Nasser', '555-0151', 'leila.nasser@email.com', '1958-08-27', 'Female', 'Company plan. Working on balance and form.', 'Karate', 'Corporate', 16, 'nadia@halden.gym'],
  ['Theo Berg', '555-0104', 'theo.berg@email.com', '2014-02-11', 'Male', 'Youth athlete. Guardian: Sara Berg.', 'Muay Thai', 'Class pack', 10, 'layla@halden.gym'],
];

const visits = [
  [-30, '11:00', '11:30', 'Luis Ortega', 'Strength check-in', 'completed', 'Squat form improved. Add weight next week.', 45],
  [-21, '09:00', '09:30', 'Amira Hassan', 'Intro session', 'completed', 'Baseline: 3 pull-ups. Shoulder feels fine.', 40],
  [-18, '14:00', '14:40', 'Omar Farouk', 'Strength block', 'completed', 'Deadlift moved well. Keep the same load.', 55],
  [-14, '15:00', '15:40', 'Elena Varga', 'Slow flow', 'completed', 'Hips opened up. Repeat the same sequence.', 25],
  [-12, '10:30', '11:00', 'Luis Ortega', 'Upper body', 'completed', 'Bench press steady. Watch the left shoulder.', 45],
  [-10, '13:30', '14:00', 'Leila Nasser', 'Balance flow', 'completed', 'Held the standing poses longer today.', 25],
  [-7, '08:45', '09:15', 'Amira Hassan', 'Pull-up practice', 'completed', 'Added a band. Morning sessions suit her.', 40],
  [-6, '09:30', '09:50', 'Marcus Webb', 'Conditioning', 'completed', 'Finished the intervals. Recovered well.', 30],
  [-4, '15:30', '15:50', 'Theo Berg', 'Youth class', 'completed', 'Cleared for the circuit. Guardian present.', 20],
  [-3, '16:00', '16:20', 'Elena Varga', 'Restore', 'completed', 'Short class. Left feeling loose.', 25],
  [-1, '09:00', '09:20', 'Marcus Webb', 'Row intervals', 'completed', 'Pace held. No knee complaint.', 30],
  [0, '08:30', '09:00', 'Amira Hassan', 'Strength', 'completed', 'Pull-ups up to 4. Keep the morning slot.', 40],
  [0, '09:15', '09:45', 'Jonah Ellis', 'Conditioning', 'scheduled', 'First full class. Start easy.', null],
  [0, '10:00', '10:45', 'Priya Raman', 'Intro flow', 'scheduled', 'Bring a water bottle.', null],
  [0, '11:00', '11:40', 'Luis Ortega', 'Lower body', 'scheduled', 'Squat day.', null],
  [0, '13:00', '13:25', 'Hanae Suzuki', 'Court prep', 'scheduled', 'Extra warm-up for the right knee.', null],
  [0, '14:30', '15:15', 'Omar Farouk', 'Strength', 'scheduled', '', null],
  [0, '16:00', '16:30', 'Elena Varga', 'Evening flow', 'cancelled', 'Called this morning to reschedule.', null],
  [1, '10:00', '10:30', 'Priya Raman', 'Basics', 'scheduled', '', null],
  [1, '11:30', '11:50', 'Marcus Webb', 'Intervals', 'scheduled', '', null],
  [2, '09:00', '09:30', 'Omar Farouk', 'Pull day', 'scheduled', '', null],
  [2, '15:00', '15:30', 'Leila Nasser', 'Mobility', 'scheduled', '', null],
  [3, '13:10', '13:40', 'Hanae Suzuki', 'Conditioning', 'scheduled', '', null],
  [4, '16:00', '16:20', 'Theo Berg', 'Youth class', 'scheduled', 'Guardian will attend.', null],
  [5, '08:40', '09:10', 'Jonah Ellis', 'Conditioning', 'scheduled', '', null],
  [8, '11:15', '11:45', 'Luis Ortega', 'Strength', 'scheduled', '', null],
  [10, '09:00', '09:30', 'Amira Hassan', 'Pull-up practice', 'scheduled', '', null],
];

async function connectWithRetry() {
  let lastError;
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    try {
      await client.connect();
      return client;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  throw lastError;
}

async function runSetup() {
  const client = await connectWithRetry();
  fs.mkdirSync(uploadsDir, { recursive: true });
  const schema = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8');
  try {
    await client.query('BEGIN');
    await client.query(schema);

    const passwordFor = {
      admin: bcrypt.hashSync('admin123', 10),
      subadmin: bcrypt.hashSync('subadmin123', 10),
      user: bcrypt.hashSync('user123', 10),
    };
    const staff = await client.query(
      `
      INSERT INTO users (name, email, password_hash, role)
      VALUES
        ('Amina Farid', 'admin@halden.gym', $1, 'admin'),
        ('Noah Keller', 'subadmin@halden.gym', $2, 'sub-admin'),
        ('Sara Idris', 'user@halden.gym', $3, 'user')
      RETURNING id, email
      `,
      [passwordFor.admin, passwordFor.subadmin, passwordFor.user],
    );
    const adminId = staff.rows.find((row) => row.email === 'admin@halden.gym').id;
    const trainerPassword = bcrypt.hashSync('trainer123', 10);
    const trainers = [
      ['Maryam', 'maryam@halden.gym', 'Private coaching'],
      ['Khadija', 'khadija@halden.gym', 'Private coaching'],
      ['Rana', 'rana@halden.gym', 'Boxing'],
      ['Layla', 'layla@halden.gym', 'Muay Thai'],
      ['Nadia', 'nadia@halden.gym', 'Karate'],
      ['Samir', 'samir@halden.gym', 'Normal'],
    ];
    const trainerIds = {};
    for (const [name, email, program] of trainers) {
      const inserted = await client.query(
        `
        INSERT INTO users (name, email, password_hash, role, therapy_type)
        VALUES ($1, $2, $3, 'user', $4)
        RETURNING id
        `,
        [name, email, trainerPassword, program],
      );
      trainerIds[email] = inserted.rows[0].id;
    }

    const ids = {};
    for (const member of members) {
      const [fullName, phone, email, dateOfBirth, gender, notes, program, membership, sessions, trainer] = member;
      const trainerId = trainerIds[trainer];
      const inserted = await client.query(
        `
        INSERT INTO patients (
          full_name, phone, email, date_of_birth, gender, notes,
          therapy_type, doctor_id, doctor, doctors, patient_type, sessions_allotted
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        RETURNING id
        `,
        [
          fullName,
          phone,
          email,
          dateOfBirth,
          gender,
          notes,
          program,
          trainerId,
          trainers.find((row) => row[1] === trainer)[0],
          [trainers.find((row) => row[1] === trainer)[0]],
          membership,
          sessions,
        ],
      );
      ids[fullName] = { id: inserted.rows[0].id, trainerId };
    }

    for (const visit of visits) {
      const [offset, start, end, name, reason, status, notes, amount] = visit;
      await client.query(
        `
        INSERT INTO reservations (
          patient_id, scheduled_date, start_time, end_time, reason, status, notes, created_by, doctor_id, amount_paid
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        `,
        [ids[name].id, shift(offset), start, end, reason, status, notes || null, adminId, ids[name].trainerId, amount],
      );
    }

    await seedInstruments((text, params) => client.query(text, params), adminId, uploadsDir);

    await client.query('COMMIT');
    console.log('DoubleA demo desk is ready.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  runSetup()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { runSetup };
