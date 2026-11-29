const { Pool } = require("pg");
require("dotenv").config();

const pool = new Pool({
  host: process.env.DB_HOST || "43.230.202.198",
  port: process.env.DB_PORT || 5432,
  user: process.env.DB_USER || "mp_transport",
  password: process.env.DB_PASSWORD || 'abcde"',
  database: process.env.DB_NAME || "mp_transport",
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
});

// Matches cx_number format like 26CX00001
const CX_NUMBER_REGEX = /^\d{2}CX\d{5}$/;

async function initialize() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crossing_statement (
          cx_number VARCHAR(50) PRIMARY KEY,
          date VARCHAR(255) NOT NULL,
          truck_no VARCHAR(50),
          builty_no TEXT NOT NULL,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // Migrate legacy tables
    await pool.query(`ALTER TABLE crossing_statement ADD COLUMN IF NOT EXISTS truck_no VARCHAR(50)`);

    // Drop the old (now unused) crossing_amount column if it survived from earlier versions
    await pool.query(`ALTER TABLE crossing_statement DROP COLUMN IF EXISTS crossing_amount`);

    // Make sure the builty-side column exists — the crossing_amount lives on transport_records now
    await pool.query(`ALTER TABLE transport_records ADD COLUMN IF NOT EXISTS crossing_amount DECIMAL(12, 2)`);

    console.log("Crossing Statement table initialized successfully");
  } catch (err) {
    console.error("Crossing Statement initialization error:", err);
    throw err;
  }
}

async function generateCXNumber(queryable = pool) {
  const currentYear = new Date().getFullYear().toString().slice(-2);
  const prefix = `${currentYear}CX`;

  const { rows } = await queryable.query(
    `SELECT cx_number FROM crossing_statement
     WHERE cx_number LIKE $1
     ORDER BY cx_number DESC LIMIT 1`,
    [`${prefix}%`]
  );

  if (rows.length === 0) {
    return `${prefix}00001`;
  }

  const lastCXNumber = rows[0].cx_number;
  const numericPart = parseInt(lastCXNumber.substring(prefix.length)) || 0;
  const newNumericPart = numericPart + 1;

  return `${prefix}${newNumericPart.toString().padStart(5, "0")}`;
}

// Split "GR00001 | GR00002" → ["GR00001", "GR00002"]
function splitBuiltyNos(builtyString) {
  return (builtyString || '')
    .split('|')
    .map(b => b.trim())
    .filter(Boolean);
}

// Split "1000 | | 500" → ["1000", "", "500"], padded to expectedLength
function splitAmounts(amountString, expectedLength) {
  const parts = (amountString || '').split('|').map(a => a.trim());
  while (parts.length < expectedLength) parts.push('');
  return parts;
}

// '' / null / undefined → null ; otherwise → Number
function toNumericOrNull(value) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Validate that every builty is allowed to be part of a crossing statement.
 *
 * Allowed crossing_status values for a builty:
 *   - 'YES'                       → newly added (from Payment Management)
 *   - currentCxNumber (if given)  → already part of THIS statement (during update)
 *
 * Rejected:
 *   - 'NO'                → user hasn't opted into crossing yet
 *   - any other CX number → builty already belongs to a different crossing
 *   - builty not found    → invalid gr_no
 */
async function validateBuiltyCrossingStatus(builtyNos, currentCxNumber = null) {
  if (!builtyNos || builtyNos.length === 0) return { valid: true, errors: [] };

  // Duplicate check
  const seen = new Set();
  const duplicates = new Set();
  for (const b of builtyNos) {
    if (seen.has(b)) duplicates.add(b);
    seen.add(b);
  }

  const placeholders = builtyNos.map((_, i) => `$${i + 1}`).join(',');
  const { rows } = await pool.query(
    `SELECT gr_no, crossing_status FROM transport_records WHERE gr_no IN (${placeholders})`,
    builtyNos
  );

  const statusMap = new Map();
  rows.forEach(r => statusMap.set(r.gr_no, r.crossing_status));

  const errors = [];
  for (const builty of builtyNos) {
    if (duplicates.has(builty)) {
      errors.push({ builty_no: builty, reason: 'Duplicate builty number in this statement.' });
      continue;
    }

    const status = statusMap.get(builty);

    if (status === undefined) {
      errors.push({ builty_no: builty, reason: 'Builty not found in transport records.' });
    } else if (status === 'YES') {
      // OK – user opted this builty into crossing
    } else if (currentCxNumber && status === currentCxNumber) {
      // OK – builty already belongs to the statement being updated
    } else if (CX_NUMBER_REGEX.test(status || '')) {
      errors.push({
        builty_no: builty,
        reason: `Builty already belongs to crossing statement ${status}.`,
      });
    } else {
      errors.push({
        builty_no: builty,
        reason: `Crossing status is '${status}'. Mark it as YES in Payment Management first.`,
      });
    }
  }

  return { valid: errors.length === 0, errors };
}

async function saveCrossingStatement(crossingData) {
  const builtyNos = splitBuiltyNos(crossingData.builty_no);
  const amounts = splitAmounts(crossingData.crossing_amount, builtyNos.length);

  // 1) Validate
  const validation = await validateBuiltyCrossingStatus(builtyNos, null);
  if (!validation.valid) {
    const err = new Error('Cannot save crossing statement: one or more builties are not ready for crossing.');
    err.validationErrors = validation.errors;
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const cxNumber = await generateCXNumber(client);

    // 2) Insert statement (no crossing_amount column anymore)
    await client.query(
      `INSERT INTO crossing_statement (cx_number, date, truck_no, builty_no)
       VALUES ($1, $2, $3, $4)`,
      [cxNumber, crossingData.date, crossingData.truck_no || null, crossingData.builty_no]
    );

    // 3) Write crossing_status + crossing_amount per builty
    for (let i = 0; i < builtyNos.length; i++) {
      await client.query(
        `UPDATE transport_records
         SET crossing_status = $1, crossing_amount = $2
         WHERE gr_no = $3`,
        [cxNumber, toNumericOrNull(amounts[i]), builtyNos[i]]
      );
    }

    await client.query('COMMIT');

    return {
      cx_number: cxNumber,
      created_at: new Date().toISOString(),
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Read the crossing_amount for a set of builties as a Map(gr_no → amount|null)
async function loadCrossingAmounts(builtyNos) {
  const amountMap = new Map();
  if (!builtyNos || builtyNos.length === 0) return amountMap;

  const placeholders = builtyNos.map((_, i) => `$${i + 1}`).join(',');
  const { rows } = await pool.query(
    `SELECT gr_no, crossing_amount FROM transport_records WHERE gr_no IN (${placeholders})`,
    builtyNos
  );
  rows.forEach(r => amountMap.set(r.gr_no, r.crossing_amount));
  return amountMap;
}

function formatAmountForFrontend(amount) {
  return amount === null || amount === undefined ? '' : String(amount);
}

async function getCrossingStatement(cxNumber) {
  const { rows } = await pool.query(
    `SELECT * FROM crossing_statement WHERE cx_number = $1`,
    [cxNumber]
  );
  if (!rows[0]) return null;

  const stmt = rows[0];
  const builtyNos = splitBuiltyNos(stmt.builty_no);
  const amountMap = await loadCrossingAmounts(builtyNos);
  const crossingAmounts = builtyNos.map(b => formatAmountForFrontend(amountMap.get(b)));

  return {
    ...stmt,
    crossing_amount: crossingAmounts.join(' | '),
  };
}

async function getAllCrossingStatements() {
  const { rows: stmts } = await pool.query(
    `SELECT * FROM crossing_statement ORDER BY created_at DESC`
  );
  if (stmts.length === 0) return [];

  // Collect every builty across all statements so we can batch-fetch amounts
  const allBuilties = new Set();
  stmts.forEach(s => splitBuiltyNos(s.builty_no).forEach(b => allBuilties.add(b)));

  const amountMap = await loadCrossingAmounts(Array.from(allBuilties));

  return stmts.map(stmt => {
    const builtyNos = splitBuiltyNos(stmt.builty_no);
    const crossingAmounts = builtyNos.map(b => formatAmountForFrontend(amountMap.get(b)));
    return {
      ...stmt,
      crossing_amount: crossingAmounts.join(' | '),
    };
  });
}

async function updateCrossingStatement(cxNumber, crossingData) {
  const existing = await getCrossingStatement(cxNumber);
  if (!existing) return null;

  const oldBuiltyNos = splitBuiltyNos(existing.builty_no);
  const newBuiltyNos = splitBuiltyNos(crossingData.builty_no);
  const newAmounts = splitAmounts(crossingData.crossing_amount, newBuiltyNos.length);

  // 1) Validate – allow builties already in THIS statement plus new 'YES' ones
  const validation = await validateBuiltyCrossingStatus(newBuiltyNos, cxNumber);
  if (!validation.valid) {
    const err = new Error('Cannot update crossing statement: one or more builties are not ready for crossing.');
    err.validationErrors = validation.errors;
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rowCount } = await client.query(
      `UPDATE crossing_statement
       SET date = $1, truck_no = $2, builty_no = $3, updated_at = NOW()
       WHERE cx_number = $4`,
      [crossingData.date, crossingData.truck_no || null, crossingData.builty_no, cxNumber]
    );

    if (rowCount === 0) {
      await client.query('ROLLBACK');
      return null;
    }

    // 2) Builties removed from this statement → status back to 'YES', amount cleared
    const removedBuiltyNos = oldBuiltyNos.filter(b => !newBuiltyNos.includes(b));
    for (const builty of removedBuiltyNos) {
      await client.query(
        `UPDATE transport_records
         SET crossing_status = 'YES', crossing_amount = NULL
         WHERE gr_no = $1 AND crossing_status = $2`,
        [builty, cxNumber]
      );
    }

    // 3) Every builty in the new list → status = cx_number, amount = new amount
    for (let i = 0; i < newBuiltyNos.length; i++) {
      await client.query(
        `UPDATE transport_records
         SET crossing_status = $1, crossing_amount = $2
         WHERE gr_no = $3`,
        [cxNumber, toNumericOrNull(newAmounts[i]), newBuiltyNos[i]]
      );
    }

    await client.query('COMMIT');

    const { rows } = await client.query(
      `SELECT * FROM crossing_statement WHERE cx_number = $1`,
      [cxNumber]
    );
    const stmt = rows[0];
    const builtyNos = splitBuiltyNos(stmt.builty_no);
    const amountMap = await loadCrossingAmounts(builtyNos);
    const crossingAmounts = builtyNos.map(b => formatAmountForFrontend(amountMap.get(b)));

    return {
      ...stmt,
      crossing_amount: crossingAmounts.join(' | '),
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function deleteCrossingStatement(cxNumber) {
  const existing = await getCrossingStatement(cxNumber);
  if (!existing) return false;

  const builtyNos = splitBuiltyNos(existing.builty_no);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(
      `DELETE FROM crossing_statement WHERE cx_number = $1`,
      [cxNumber]
    );

    // Revert builties to 'YES' — user still wants them crossed,
    // they just no longer belong to a specific statement.
    // Also clear the crossing_amount since it's no longer associated with a crossing.
    for (const builty of builtyNos) {
      await client.query(
        `UPDATE transport_records
         SET crossing_status = 'YES', crossing_amount = NULL
         WHERE gr_no = $1 AND crossing_status = $2`,
        [builty, cxNumber]
      );
    }

    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function inspectDatabase() {
  try {
    const columnsQuery = `
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns 
      WHERE table_name = 'crossing_statement'
      ORDER BY ordinal_position
    `;

    const columnsResult = await pool.query(columnsQuery);

    const contentResult = await pool.query(
      "SELECT * FROM crossing_statement ORDER BY created_at DESC"
    );

    return {
      database: "mp_transport",
      tables: [
        {
          table: "crossing_statement",
          columns: columnsResult.rows,
          Table_Content: contentResult.rows,
        },
      ],
    };
  } catch (err) {
    console.error("Database inspection error:", err);
    throw err;
  }
}

process.on('SIGINT', async () => {
  await pool.end();
  process.exit(0);
});

module.exports = {
  initialize,
  saveCrossingStatement,
  getCrossingStatement,
  getAllCrossingStatements,
  updateCrossingStatement,
  deleteCrossingStatement,
  validateBuiltyCrossingStatus,
  inspectDatabase,
};
