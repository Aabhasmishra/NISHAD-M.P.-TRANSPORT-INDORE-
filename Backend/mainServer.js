const express = require("express");
const fs = require("fs");
const http = require("http");
const https = require("https");
const { initializeApp, cert } = require('firebase-admin/app');
const { getMessaging } = require('firebase-admin/messaging');
const transportDB = require("./transportDB");
const customersDB = require("./customersDB");
const transporterDB = require("./transporterDB");
const userDB = require("./userDB");
const challanDB = require("./challanDB");
const crossingDB = require("./crossingDB");
const otherDB = require("./otherDB");
const expenseDB = require("./expenseDB");
const createDatabaseViewer = require("./databaseViewer");
const { startDailyReportScheduler } = require("./dailyReportScheduler");
require("dotenv").config();

const app = express();
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ limit: "10mb", extended: true }));

initializeApp({
  credential: cert(require('./firebase-service-account.json')),
});

async function sendChallanNotification(challanData) {
  const { challan_no, truck_no, from_location, destination } = challanData;
  try {
    await getMessaging().send({
      notification: {
        title: '🚛 New Challan Created',
        body: `${challan_no}  |  ${truck_no}  |  ${from_location} → ${destination}`,
      },
      android: {
        priority: 'high',
        notification: {
          channelId: 'challan-alerts',
          sound: 'default',
          color: '#ed8936',
        },
      },
      data: {
        challan_no: String(challan_no),
        truck_no: String(truck_no),
        from_location: String(from_location),
        destination: String(destination),
        type: 'new_challan',
      },
      topic: 'challan-alerts',
    });
    console.log(`✅ Notification sent: ${challan_no}`);
  } catch (err) {
    console.error('❌ Notification error:', err.message);
  }
}

const formatINR = (n) => Number(n || 0).toLocaleString('en-IN');

async function sendPaymentNotification(summary) {
  const { challan_no, total_to_pay, total_paid, total_collected } = summary;
  try {
    await getMessaging().send({
      notification: {
        title: `💰 Payment Received · ${challan_no}`,
        body: `To Pay ₹${formatINR(total_to_pay)}  |  Paid ₹${formatINR(total_paid)}  |  Collected ₹${formatINR(total_collected)}`,
      },
      android: {
        priority: 'high',
        notification: {
          channelId: 'challan-alerts',
          sound: 'default',
          color: '#38a169',
        },
      },
      data: {
        challan_no: String(challan_no),
        type: 'payment_received',
      },
      topic: 'challan-alerts',
    });
    console.log(`✅ Payment notification sent: ${challan_no}`);
  } catch (err) {
    console.error('❌ Payment notification error:', err.message);
  }
}

const formatMoney = (n) => `${n < 0 ? '-' : ''}₹${Math.abs(Number(n) || 0).toLocaleString('en-IN')}`;

// Builty payment notification – receives a BATCH of changed builties
async function sendBuiltyBatchNotification(items) {
  try {
    const n = items.length;
    let title, body, gr = '';

    const line = (it) => {
      if (it.kind === 'crossing') return `${it.grNo} · Crossing`;
      if (it.kind === 'crossing_removed') return `${it.grNo} · Crossing removed`;
      return `${it.grNo} · ${formatMoney(it.collected)} · ${it.mode || '-'} (${it.kind === 'added' ? 'new' : 'updated'})`;
    };

    if (n === 1) {
      const it = items[0];
      gr = it.rawGrNo;
      if (it.kind === 'crossing' || it.kind === 'crossing_removed') {
        title = `🧾 Builty ${it.grNo} · ${it.kind === 'crossing' ? 'Marked Crossing' : 'Crossing Removed'}`;
        body = `To Pay ${formatMoney(it.toPay)}  |  Paid ${formatMoney(it.paid)}`;
      } else {
        const isToPay = it.paid === 0;
        const amount = isToPay ? it.toPay : it.paid;
        title = `🧾 Payment ${it.kind === 'added' ? 'Added' : 'Updated'} · Builty ${it.grNo}`;
        body = [
          `${isToPay ? 'To Pay' : 'Paid'} ${formatMoney(amount)}  |  Collected ${formatMoney(it.collected)}`,
          [it.mode, isToPay ? `Refund ${formatMoney(it.toPay - it.collected)}` : null].filter(Boolean).join('  |  '),
        ].filter(Boolean).join('\n');
      }
    } else {
      const added = items.filter(i => i.kind === 'added').length;
      const updated = items.filter(i => i.kind === 'updated').length;
      const crossing = items.filter(i => i.kind.startsWith('crossing')).length;
      const totalCollected = items
        .filter(i => i.kind === 'added' || i.kind === 'updated')
        .reduce((s, i) => s + i.collected, 0);

      const summary = [
        added ? `${added} added` : null,
        updated ? `${updated} updated` : null,
        crossing ? `${crossing} crossing` : null,
      ].filter(Boolean).join(' · ');

      const MAX_LINES = 5;
      const shown = items.slice(0, MAX_LINES).map(line);
      if (n > MAX_LINES) shown.push(`+${n - MAX_LINES} more`);

      title = `🧾 ${n} Builty Payments · Last 10 min`;
      body = [summary, `Collected ${formatMoney(totalCollected)}`, '────────────', ...shown].join('\n');
    }

    await getMessaging().send({
      notification: { title, body },
      android: {
        priority: 'high',
        notification: { channelId: 'challan-alerts', sound: 'default', color: '#38a169' },
      },
      data: {
        type: 'builty_payment',
        count: String(n),
        ...(gr ? { gr_no: gr } : {}),
      },
      topic: 'challan-alerts',
    });
    console.log(`✅ Builty payment notification sent (${n} builty)`);
  } catch (err) {
    console.error('❌ Builty payment notification error:', err.message);
  }
}

// Freight-completed notification: one variable per line
async function sendFreightNotification(d) {
  const lines = [
    `Challan No: ${d.challanNo}`,
    `Vehicle: ${d.vehicle}`,
    `Driver Name: ${d.driverName}`,
    `Driver PAN: ${d.driverPan}`,
    `Weight: ${formatINR(d.weight)}`,
    `Total Freight: ${formatMoney(d.totalFreight)}`,
    `Advance/Deduct: ${formatMoney(d.advanceDeduction)}`,
    `Freight Raipur: ${formatMoney(d.freightRaipur)}`,
    `Balance Indore: ${formatMoney(d.balanceIndore)}`,
  ];

  try {
    await getMessaging().send({
      notification: {
        title: `🚚 Freight ${d.isUpdate ? 'Updated' : 'Completed'} · Challan ${d.challanNo}`,
        body: lines.join('\n'),
      },
      android: {
        priority: 'high',
        notification: {
          channelId: 'challan-alerts',
          sound: 'default',
          color: '#ed8936',
        },
      },
      data: {
        challan_no: String(d.challanNo),
        type: 'freight_completed',
      },
      topic: 'challan-alerts',
    });
    console.log(`✅ Freight notification sent: ${d.challanNo}`);
  } catch (err) {
    console.error('❌ Freight notification error:', err.message);
  }
}

// Initialize all databases
async function initialize() {
  try {
    await transportDB.initialize();
    await customersDB.initialize();
    await transporterDB.initialize();
    await userDB.initialize();
    await challanDB.initialize();
    await crossingDB.initialize();
    await otherDB.initialize();
    await expenseDB.initialize();
    console.log("All databases initialized successfully");

    // Start the daily WhatsApp report job (runs every day at 10 PM)
    startDailyReportScheduler();
  } catch (err) {
    console.error("Failed to initialize databases:", err);
    process.exit(1);
  }
}

// Enable CORS
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE");
  res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
  next();
});

const createBuiltyNotificationQueue = require("./builtyNotificationQueue");
const builtyQueue = createBuiltyNotificationQueue(sendBuiltyBatchNotification); // 10-min window
const transportRoutes = require("./transportRoutes")(transportDB, builtyQueue);

// Send any pending notifications before the server stops (pm2 restart / Ctrl+C)
const flushAndExit = async () => {
  try { await builtyQueue.flush(); } finally { process.exit(0); }
};
process.on('SIGTERM', flushAndExit);
process.on('SIGINT', flushAndExit);

// Import route modules
const customerRoutes = require("./customerRoutes")(customersDB);
const transporterRoutes = require("./transporterRoutes")(transporterDB);
const userRoutes = require("./userRoutes")(userDB);
const challanRoutes = require("./challanRoutes")(challanDB, sendChallanNotification, sendPaymentNotification, sendFreightNotification);
const crossingRoutes = require("./crossingRoutes")(crossingDB);
const otherRoutes = require("./otherRoutes")(otherDB);
const expenseRoutes = require("./expenseRoutes")(expenseDB);

// Create database viewer routes  ← expenseDB added as 8th argument
const databaseViewerRoutes = createDatabaseViewer(
  transportDB,
  customersDB,
  transporterDB,
  userDB,
  challanDB,
  crossingDB,
  otherDB,
  expenseDB
);

// Use routes
app.use("/api", transportRoutes);
app.use("/api", customerRoutes);
app.use("/api", transporterRoutes);
app.use("/api", userRoutes);
app.use("/api", challanRoutes);
app.use("/api", crossingRoutes);
app.use("/api", otherRoutes);
app.use("/api", expenseRoutes);
app.use("/", databaseViewerRoutes);

// TEMPORARY: manual trigger to test the WhatsApp report without waiting for 10 PM
// Remove this route once you've confirmed everything works end-to-end.
app.get("/api/test-whatsapp-report", async (req, res) => {
  try {
    const { runDailyReportJob } = require("./dailyReportScheduler");
    await runDailyReportJob();
    res.json({ success: true, message: "Test report triggered. Check WhatsApp and server logs." });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Database inspection endpoint
app.get("/api/AabhasServer", async (req, res) => {
  try {
    const inspection = await transporterDB.inspectDatabase();
    res.json(inspection);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------- START BOTH HTTP (port 3000) & HTTPS (port 3001) ----------
initialize()
  .then(() => {
    // ----- HTTP Server (port 3000) -----
    const httpPort = 3000;
    const httpServer = http.createServer(app);
    httpServer.listen(httpPort, () => {
      console.log(`✅ HTTP server running on http://localhost:${httpPort}`);
      console.log(`   (for existing web application)`);
    });

    // ----- HTTPS Server (port 3001) -----
    const httpsPort = 3001;
    let options;
    try {
      options = {
        key: fs.readFileSync('/etc/ssl/fintr/fintr.in.key'),
        cert: fs.readFileSync('/etc/ssl/fintr/fintr_in.crt')
      };
    } catch (err) {
      console.error("❌ Failed to read SSL certificate files:");
      console.error(`   Key: /etc/ssl/fintr/fintr.in.key`);
      console.error(`   Cert: /etc/ssl/fintr/fintr_in.crt`);
      console.error(`   Error: ${err.message}`);
      process.exit(1); // Exit because HTTPS is required for Android app
    }

    const httpsServer = https.createServer(options, app);
    httpsServer.listen(httpsPort, () => {
      console.log(`✅ HTTPS server running on https://localhost:${httpsPort}`);
      console.log(`   (for Android mobile application)`);
    });

    // Print endpoints once (shared for both servers)
    printEndpoints();
  })
  .catch((err) => {
    console.error("Failed to initialize server:", err);
  });

// Helper function to print all registered endpoints (unchanged from original)
function printEndpoints() {
  console.log("Available endpoints:");
  console.log("Transport Records:");
  console.log("  POST   /api/transport-records");
  console.log("  GET    /api/transport-records");
  console.log("  GET    /api/transport-records?grNo=...");
  console.log("  PUT    /api/transport-records/:grNo");
  console.log("  DELETE /api/transport-records/:grNo");

  console.log("\nCustomers:");
  console.log("  GET    /api/customers?name=...");
  console.log("  GET    /api/customers/all-names");
  console.log("  GET    /api/customers/all");
  console.log("  POST   /api/customers");
  console.log("  PUT    /api/customers/:name");
  console.log("  DELETE /api/customers/:name");

  console.log("\nTransporters:");
  console.log("  POST   /api/transporters");
  console.log("  GET    /api/transporters?search=...");
  console.log("  GET    /api/transporters/all");
  console.log("  PUT    /api/transporters/:vehicleNumber");
  console.log("  DELETE /api/transporters/:vehicleNumber");

  console.log("\nUsers:");
  console.log("  POST   /api/users");
  console.log("  GET    /api/users/search?name=...");
  console.log("  GET    /api/users/all");
  console.log("  GET    /api/users/:id");
  console.log("  PUT    /api/users/:id");
  console.log("  DELETE /api/users/:id");

  console.log("\nChallan:");
  console.log("  POST   /api/challan");
  console.log("  GET    /api/challan");
  console.log("  GET    /api/challan?challan_no=...");
  console.log("  PUT    /api/challan/:challan_no");
  console.log("  DELETE /api/challan/:challan_no");

  console.log("\nCrossing Statements:");
  console.log("  POST   /api/crossing");
  console.log("  GET    /api/crossing");
  console.log("  GET    /api/crossing?cx_number=...");
  console.log("  PUT    /api/crossing/:cx_number");
  console.log("  DELETE /api/crossing/:cx_number");

  console.log("\nOther / Stations:");
  console.log("  GET    /api/other/stations");
  console.log("  POST   /api/other/stations");

  console.log("\nExpenses:");
  console.log("  GET    /api/expenses?station=...&year=...&month=...");
  console.log("  POST   /api/expenses");
  console.log("  DELETE /api/expenses");

  console.log("\nDatabase Inspection:");
  console.log("  GET    /api/AabhasServer (JSON API)");
  console.log("  GET    /AabhasServer (HTML Viewer)");
  console.log("  GET    /export/:dbName (Excel Export)");

  console.log("\nDatabase Viewer available at: http://43.230.202.198:3000/AabhasServer");
}
