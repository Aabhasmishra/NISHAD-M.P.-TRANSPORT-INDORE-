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
  keepAlive: true,
});

// Prevent an idle-client disconnect from crashing the entire Node process
pool.on('error', (err) => {
  console.error('Unexpected error on idle challanDB client:', err.message);
});

// Initialize challan table with all current columns
async function initialize() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS challan (
          challan_no VARCHAR(50) PRIMARY KEY,
          date VARCHAR(255) NOT NULL,
          truck_no VARCHAR(255) NOT NULL,
          driver_no VARCHAR(255) NOT NULL,
          from_location VARCHAR(255) NOT NULL,
          destination VARCHAR(255) NOT NULL,
          builty_no TEXT NOT NULL,

          -- Freight fields
          weight DECIMAL(12,2) DEFAULT 0,
          total_freight DECIMAL(12,2) DEFAULT 0,
          advance_deduction DECIMAL(12,2) DEFAULT 0,
          freight_raipur DECIMAL(12,2) DEFAULT 0,
          balance_indore DECIMAL(12,2) DEFAULT 0,
          transaction_date DATE,
          transaction_id VARCHAR(100) DEFAULT '',
          to_pay DECIMAL(12,2) DEFAULT 0,
          paid DECIMAL(12,2) DEFAULT 0,
          plpl DECIMAL(12,2) DEFAULT 0,
          crossing DECIMAL(12,2) DEFAULT 0,
          freight_created_at TIMESTAMPTZ,

          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    console.log("Challan table initialized successfully");
  } catch (err) {
    console.error("Challan initialization error:", err);
    throw err;
  }
}

// Generate new challan number with year prefix (e.g., 25CH00001)
async function generateChallanNo() {
  const currentYear = new Date().getFullYear().toString().slice(-2);
  const prefix = `${currentYear}CH`;

  const { rows } = await pool.query(
    `SELECT challan_no FROM challan
     WHERE challan_no LIKE $1
     ORDER BY challan_no DESC LIMIT 1`,
    [`${prefix}%`]
  );

  if (rows.length === 0) {
    return `${prefix}00001`;
  }

  const lastChallanNo = rows[0].challan_no;
  const numericPart = parseInt(lastChallanNo.substring(prefix.length)) || 0;
  const newNumericPart = numericPart + 1;
  return `${prefix}${newNumericPart.toString().padStart(5, "0")}`;
}

// Save challan record – to_pay, paid, plpl, crossing are provided by frontend
async function saveChallan(challanData) {
  const challanNo = await generateChallanNo();

  const {
    date, truck_no, driver_no, from, destination, builty_no,
    weight = 0,
    total_freight = 0,
    advance_deduction = 0,
    freight_raipur = 0,
    balance_indore = 0,
    transaction_date = null,
    transaction_id = '',
    to_pay = 0,
    paid = 0,
    plpl = 0,
    crossing = 0,
    freight_created_at = null
  } = challanData;

  await pool.query(
    `INSERT INTO challan (
      challan_no, date, truck_no, driver_no, from_location, destination, builty_no,
      weight, total_freight, advance_deduction,
      freight_raipur, balance_indore, transaction_date, transaction_id,
      to_pay, paid, plpl, crossing, freight_created_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8, $9, $10,
      $11, $12, $13, $14,
      $15, $16, $17, $18, $19
    )`,
    [
      challanNo,
      date,
      truck_no,
      driver_no,
      from,
      destination,
      builty_no,
      weight,
      total_freight,
      advance_deduction,
      freight_raipur,
      balance_indore,
      transaction_date,
      transaction_id,
      to_pay,
      paid,
      plpl,
      crossing,
      freight_created_at
    ]
  );

  return {
    challan_no: challanNo,
    created_at: new Date().toISOString(),
  };
}

// Get challan by number (all fields)
async function getChallan(challanNo) {
  const { rows } = await pool.query(`SELECT * FROM challan WHERE challan_no = $1`, [challanNo]);
  return rows[0];
}

// Sum to_pay / paid / collected across all builties of a challan
async function getPaymentSummary(challanNo) {
  const challan = await getChallan(challanNo);
  if (!challan) return null;

  const grNos = challan.builty_no.split('|').map(s => s.trim()).filter(Boolean);

  const { rows } = await pool.query(
    `SELECT
       COALESCE(SUM(to_pay::numeric), 0)                      AS total_to_pay,
       COALESCE(SUM(paid::numeric), 0)                        AS total_paid,
       COALESCE(SUM(COALESCE(amount_collected::numeric, 0)), 0) AS total_collected
     FROM transport_records
     WHERE gr_no = ANY($1)`,
    [grNos]
  );

  return {
    challan_no: challanNo,
    total_to_pay: parseFloat(rows[0].total_to_pay),
    total_paid: parseFloat(rows[0].total_paid),
    total_collected: parseFloat(rows[0].total_collected),
  };
}

// Get all challans (all fields)
async function getAllChallans() {
  const { rows } = await pool.query(`SELECT * FROM challan ORDER BY created_at DESC`);
  return rows;
}

// Update challan record – accepts any freight fields
async function updateChallan(challanNo, challanData) {
  const {
    date, truck_no, driver_no, from, destination, builty_no,
    weight, total_freight, advance_deduction,
    freight_raipur, balance_indore, transaction_date, transaction_id,
    to_pay, paid, plpl, crossing, freight_created_at
  } = challanData;

  // Build dynamic SET clause
  const updates = [];
  const values = [];
  let idx = 1;

  const fields = [
    { key: 'date', val: date },
    { key: 'truck_no', val: truck_no },
    { key: 'driver_no', val: driver_no },
    { key: 'from_location', val: from },
    { key: 'destination', val: destination },
    { key: 'builty_no', val: builty_no },
    { key: 'weight', val: weight },
    { key: 'total_freight', val: total_freight },
    { key: 'advance_deduction', val: advance_deduction },
    { key: 'freight_raipur', val: freight_raipur },
    { key: 'balance_indore', val: balance_indore },
    { key: 'transaction_date', val: transaction_date },
    { key: 'transaction_id', val: transaction_id },
    { key: 'to_pay', val: to_pay },
    { key: 'paid', val: paid },
    { key: 'plpl', val: plpl },
    { key: 'crossing', val: crossing },
    { key: 'freight_created_at', val: freight_created_at }
  ];

  for (const f of fields) {
    if (f.val !== undefined) {
      updates.push(`${f.key} = $${idx++}`);
      values.push(f.val);
    }
  }

  if (updates.length === 0) {
    throw new Error("No fields to update");
  }

  // Always update updated_at
  updates.push(`updated_at = NOW()`);
  values.push(challanNo);

  const query = `UPDATE challan SET ${updates.join(', ')} WHERE challan_no = $${idx} RETURNING *`;
  const { rows } = await pool.query(query, values);
  return rows[0] || null;
}

// Delete challan record
async function deleteChallan(challanNo) {
  const { rowCount } = await pool.query(`DELETE FROM challan WHERE challan_no = $1`, [challanNo]);
  return rowCount > 0;
}

// Inspection (unchanged)
async function inspectDatabase() {
  try {
    const columnsQuery = `
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns 
      WHERE table_name = 'challan'
      ORDER BY ordinal_position
    `;
    const columnsResult = await pool.query(columnsQuery);
    const contentResult = await pool.query("SELECT * FROM challan ORDER BY created_at DESC");
    return {
      database: "mp_transport",
      tables: [
        {
          table: "challan",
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

// Helper: get challans for the last 24 hours (used in daily report)
async function getChallansForPeriod() {
  const { rows } = await pool.query(
    `SELECT challan_no, truck_no, builty_no 
     FROM challan 
     WHERE created_at >= (CURRENT_TIMESTAMP - INTERVAL '24 hours')`
  );
  return rows;
}

// Keep getTodayChallans for backward compatibility
async function getTodayChallans() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  const dateStr = `${year}-${month}-${day}`;
  const { rows } = await pool.query(
    `SELECT challan_no, truck_no, builty_no FROM challan WHERE date = $1`,
    [dateStr]
  );
  return rows;
}

async function getLatestChallan() {
  const { rows } = await pool.query(
    `SELECT challan_no FROM challan ORDER BY created_at DESC LIMIT 1`
  );
  return rows[0]?.challan_no || null;
}

// Challan Report for a date range
async function getChallanReport(fromDate, toDate) {
  // 1. Fetch all challans whose (user-entered) date falls in the range.
  //    We only look at rows whose `date` is a clean YYYY-MM-DD string so the
  //    string comparison below is always correct (frontend always sends
  //    `new Date().toISOString().split("T")[0]`).
  const { rows: challans } = await pool.query(
    `SELECT challan_no, date, truck_no, from_location, destination, builty_no
     FROM challan
     WHERE date ~ '^\\d{4}-\\d{2}-\\d{2}$'
       AND date BETWEEN $1 AND $2
     ORDER BY date DESC, challan_no DESC`,
    [fromDate, toDate]
  );

  if (challans.length === 0) {
    return {
      from: fromDate,
      to: toDate,
      challanCount: 0,
      challans: [],
      totals: {
        total_builty: 0,
        crossing_count: 0,
        to_pay: 0,
        paid: 0,
        amount_collected: 0,
        refund: 0,
      },
    };
  }

  // 2. Split builty_no into individual GR numbers and remember the map
  const challanToGRs = {};
  const allGRs = [];
  for (const ch of challans) {
    const grs = (ch.builty_no || '')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    challanToGRs[ch.challan_no] = grs;
    allGRs.push(...grs);
  }

  // 3. Fetch every related builty in a single query
  const uniqueGRs = [...new Set(allGRs)];
  const builtyMap = {};
  if (uniqueGRs.length > 0) {
    const placeholders = uniqueGRs.map((_, i) => `$${i + 1}`).join(',');
    const { rows: builties } = await pool.query(
      `SELECT gr_no, to_pay, paid, amount_collected, crossing_status
       FROM transport_records
       WHERE gr_no IN (${placeholders})`,
      uniqueGRs
    );
    for (const b of builties) {
      builtyMap[b.gr_no] = b;
    }
  }

  // 4. Same regex PaymentManagement uses to recognise a locked crossing
  const CX_NUMBER_REGEX = /^\d{2}CX\d{5}$/;
  const isCrossing = (status) => {
    if (!status) return false;
    return status === 'YES' || CX_NUMBER_REGEX.test(status);
  };

  // 5. Build one row per challan
  const report = challans.map((ch) => {
    const grs = challanToGRs[ch.challan_no] || [];

    // "26CH00046" → "46", "26CH52025" → "52025", "26CH00111" → "111"
    const shortNo = ch.challan_no.replace(/^\d{2}CH0*/, '') || '0';

    let toPay = 0;
    let paid = 0;
    let collected = 0;
    let refund = 0;
    let crossingCount = 0;

    for (const gr of grs) {
      const b = builtyMap[gr];
      if (!b) continue;

      const rowToPay = parseFloat(b.to_pay) || 0;
      const rowPaid = parseFloat(b.paid) || 0;
      const amtColl = parseFloat(b.amount_collected) || 0;

      // To Pay / Paid totals are always summed (across all builties)
      toPay += rowToPay;
      paid += rowPaid;

      if (isCrossing(b.crossing_status)) {
        // Builty is in a crossing statement → only counts toward crossing_count
        crossingCount += 1;
      } else if (rowPaid === 0) {
        // TO PAY builty that isn't crossing → counts toward collected & refund
        collected += amtColl;
        refund += rowToPay - amtColl;
      }
    }

    return {
      challan_no: ch.challan_no,        // full form: "26CH00046"
      challan_no_short: shortNo,        // display form: "46"
      date: ch.date,
      truck_no: ch.truck_no,
      from_location: ch.from_location,
      destination: ch.destination,
      total_builty: grs.length,
      crossing_count: crossingCount,
      to_pay: toPay,
      paid: paid,
      amount_collected: collected,
      refund: refund,
    };
  });

  // 6. Totals row for the footer
  const totals = report.reduce(
    (acc, r) => {
      acc.total_builty += r.total_builty;
      acc.crossing_count += r.crossing_count;
      acc.to_pay += r.to_pay;
      acc.paid += r.paid;
      acc.amount_collected += r.amount_collected;
      acc.refund += r.refund;
      return acc;
    },
    {
      total_builty: 0,
      crossing_count: 0,
      to_pay: 0,
      paid: 0,
      amount_collected: 0,
      refund: 0,
    }
  );

  return {
    from: fromDate,
    to: toDate,
    challanCount: report.length,
    challans: report,
    totals,
  };
}

process.on('SIGINT', async () => {
  await pool.end();
  process.exit(0);
});

module.exports = {
  initialize,
  saveChallan,
  getChallan,
  getPaymentSummary,
  getAllChallans,
  updateChallan,
  deleteChallan,
  inspectDatabase,
  getTodayChallans,
  getChallansForPeriod,
  getLatestChallan,
  getChallanReport,
};
