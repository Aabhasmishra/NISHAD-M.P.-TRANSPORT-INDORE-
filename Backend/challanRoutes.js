module.exports = (challanDB, sendChallanNotification, sendPaymentNotification, sendFreightNotification) => {
  const router = require('express').Router();

  // ================= FREIGHT-COMPLETED NOTIFICATION =================
  const FREIGHT_NOTIFY_DELAY_MS = 5 * 60 * 1000; // wait 5 minutes of no freight changes

  const freightTimers = new Map();   // challan_no -> { timer, signature }
  const freightNotified = new Map(); // challan_no -> last signature we notified about
  const freightDrivers = new Map();  // challan_no -> { name, pan } (last known real values)

  const num = (v) => Number(v) || 0;

  // All 4 freight inputs must be filled (non-zero)
  const isFreightComplete = (c) =>
    num(c.weight) !== 0 &&
    num(c.total_freight) !== 0 &&
    num(c.advance_deduction) !== 0 &&
    num(c.freight_raipur) !== 0;

  // Only the 4 freight inputs matter for "did the user change something?"
  const freightSignature = (c) =>
    [c.weight, c.total_freight, c.advance_deduction, c.freight_raipur].map(num).join('|');

  // 26CH00264 -> "264", 27CH00005 -> "5"
  const shortChallanNo = (no) => {
    const m = String(no).match(/CH0*(\d+)$/i);
    return m ? m[1] : String(no);
  };

  const realValue = (v) => {
    const s = String(v ?? '').trim();
    return s && s.toUpperCase() !== 'NA' ? s : null;
  };

  async function fireFreightNotification(challanNo) {
    const entry = freightTimers.get(challanNo);
    freightTimers.delete(challanNo);
    if (!entry) return;

    try {
      // Re-read from DB so we always notify with the latest saved values
      const challan = await challanDB.getChallan(challanNo);
      if (!challan || !isFreightComplete(challan)) return;

      const signature = freightSignature(challan);
      if (freightNotified.get(challanNo) === signature) return; // already notified these values

      const driver = freightDrivers.get(challanNo) || {};
      const totalFreight = num(challan.total_freight);
      const advance = num(challan.advance_deduction);
      const raipur = num(challan.freight_raipur);

      const isUpdate = freightNotified.has(challanNo);
      freightNotified.set(challanNo, signature);

      await sendFreightNotification({
        isUpdate,
        challanNo: shortChallanNo(challanNo),
        vehicle: challan.truck_no || 'NA',
        driverName: driver.name || 'NA',
        driverPan: driver.pan || 'NA',
        weight: num(challan.weight),
        totalFreight,
        advanceDeduction: advance,
        freightRaipur: raipur,
        balanceIndore: totalFreight - advance - raipur,
      });
    } catch (err) {
      console.error('Freight notification job error:', err.message);
    }
  }

  function handleFreightChange(challan, body = {}) {
    const challanNo = challan.challan_no;
    const existing = freightTimers.get(challanNo);

    // Remember driver details sent by the app (ignore "NA" so a stale value can't overwrite a good one)
    const name = realValue(body.driver_name);
    const pan = realValue(body.driver_pan);
    if (name || pan) {
      const prev = freightDrivers.get(challanNo) || {};
      freightDrivers.set(challanNo, { name: name || prev.name, pan: pan || prev.pan });
    }

    // A field was erased -> freight not complete -> cancel any waiting notification
    if (!isFreightComplete(challan)) {
      if (existing) {
        clearTimeout(existing.timer);
        freightTimers.delete(challanNo);
      }
      return;
    }

    const signature = freightSignature(challan);

    // Same freight values as the waiting timer -> keep waiting, don't restart
    if (existing && existing.signature === signature) return;

    // Same values we already notified about -> nothing to do
    if (!existing && freightNotified.get(challanNo) === signature) return;

    // New or changed freight values -> (re)start the 5-minute wait
    if (existing) clearTimeout(existing.timer);
    const timer = setTimeout(() => fireFreightNotification(challanNo), FREIGHT_NOTIFY_DELAY_MS);
    freightTimers.set(challanNo, { timer, signature });
  }

  function clearFreightState(challanNo) {
    const existing = freightTimers.get(challanNo);
    if (existing) clearTimeout(existing.timer);
    freightTimers.delete(challanNo);
    freightNotified.delete(challanNo);
    freightDrivers.delete(challanNo);
  }
  // ==================================================================

  // Save challan – now accepts advance_deduction, to_pay, paid, plpl (optional)
  router.post('/challan', async (req, res) => {
    try {
      const { date, truck_no, driver_no, from, destination, builty_no } = req.body;
      if (!date || !truck_no || !driver_no || !from || !destination || !builty_no) {
        return res.status(400).json({
          success: false,
          error: "Missing required fields: date, truck_no, driver_no, from, destination, or builty_no"
        });
      }

      const result = await challanDB.saveChallan(req.body);

      sendChallanNotification({
        challan_no: result.challan_no,
        truck_no: req.body.truck_no,
        from_location: req.body.from,
        destination: req.body.destination,
      });

      res.status(201).json({
        success: true,
        challan_no: result.challan_no,
        created_at: result.created_at,
        message: "Challan saved successfully",
      });
    } catch (err) {
      res.status(400).json({ 
        success: false, 
        error: err.message 
      });
    }
  });

  // Called once by the app after payments for a whole challan are saved
  router.post('/challan/:challan_no/payment-notify', async (req, res) => {
    try {
      const summary = await challanDB.getPaymentSummary(req.params.challan_no);
      if (!summary) return res.status(404).json({ error: "Challan not found" });
      sendPaymentNotification(summary);
      res.json({ success: true });
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  });

  router.get('/challan/latest', async (req, res) => {
    try {
      const challanNo = await challanDB.getLatestChallan();
      res.json({ challan_no: challanNo });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Challan Report for a date range
  router.get('/challan/report', async (req, res) => {
    try {
      const { from, to } = req.query;

      if (!from || !to) {
        return res.status(400).json({
          success: false,
          error: 'Both "from" and "to" query parameters are required (format: YYYY-MM-DD)',
        });
      }

      const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
      if (!dateRegex.test(from) || !dateRegex.test(to)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid date format. Both "from" and "to" must be YYYY-MM-DD',
        });
      }

      if (from > to) {
        return res.status(400).json({
          success: false,
          error: '"from" date cannot be later than "to" date',
        });
      }

      const report = await challanDB.getChallanReport(from, to);
      res.json({ success: true, ...report });
    } catch (err) {
      console.error('Challan report error:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Get challan(s) – includes all freight fields
  router.get('/challan', async (req, res) => {
    try {
      if (req.query.challan_no) {
        const challan = await challanDB.getChallan(req.query.challan_no);
        if (challan) {
          res.json(challan);
        } else {
          res.status(404).json({ error: "Challan not found" });
        }
      } else {
        const challans = await challanDB.getAllChallans();
        res.json(challans);
      }
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Update challan – accepts any freight fields including advance_deduction, to_pay, paid, plpl
  router.put('/challan/:challan_no', async (req, res) => {
    try {
      // Ensure at least one field is provided
      if (Object.keys(req.body).length === 0) {
        return res.status(400).json({
          success: false,
          error: "No fields to update"
        });
      }

      // Basic validation for required core fields if they are present
      const { date, truck_no, driver_no, from, destination, builty_no } = req.body;
      if (date !== undefined && !date) {
        return res.status(400).json({ success: false, error: "date cannot be empty" });
      }
      if (truck_no !== undefined && !truck_no) {
        return res.status(400).json({ success: false, error: "truck_no cannot be empty" });
      }
      if (driver_no !== undefined && !driver_no) {
        return res.status(400).json({ success: false, error: "driver_no cannot be empty" });
      }
      if (from !== undefined && !from) {
        return res.status(400).json({ success: false, error: "from cannot be empty" });
      }
      if (destination !== undefined && !destination) {
        return res.status(400).json({ success: false, error: "destination cannot be empty" });
      }
      if (builty_no !== undefined && !builty_no) {
        return res.status(400).json({ success: false, error: "builty_no cannot be empty" });
      }

      const challan = await challanDB.updateChallan(req.params.challan_no, req.body);
      if (challan) {
        // Freight-completed notification logic (must never break the save)
        try {
          handleFreightChange(challan, req.body);
        } catch (e) {
          console.error('Freight notify scheduling error:', e.message);
        }

        res.json({
          success: true,
          updated_at: challan.updated_at,
          message: "Challan updated successfully"
        });
      } else {
        res.status(404).json({ error: "Challan not found" });
      }
    } catch (err) {
      res.status(400).json({ 
        success: false, 
        error: err.message 
      });
    }
  });

  // Delete challan
  router.delete('/challan/:challan_no', async (req, res) => {
    try {
      const success = await challanDB.deleteChallan(req.params.challan_no);
      if (success) {
        clearFreightState(req.params.challan_no);
        res.json({
          success: true,
          message: "Challan deleted successfully"
        });
      } else {
        res.status(404).json({ error: "Challan not found" });
      }
    } catch (err) {
      res.status(400).json({ 
        success: false, 
        error: err.message 
      });
    }
  });

  return router;
};
