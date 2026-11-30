const challanDB = require('./challanDB');

module.exports = (transportDB, builtyQueue) => {
  const router = require('express').Router();
  const puppeteer = require("puppeteer");

  // Save transport record
  router.post('/transport-records', async (req, res) => {
    try {
      const result = await transportDB.saveTransportRecord(req.body);
      res.status(201).json({
        success: true,
        grNo: result.grNo,
        created_at: result.created_at,
        updated_at: result.updated_at,
        message: "Transport record saved successfully",
      });
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  });

  // Get transport records
  router.get('/transport-records', async (req, res) => {
    try {
      if (req.query.grNo) {
        const record = await transportDB.getTransportRecord(req.query.grNo);
        record ? res.json(record) : res.status(404).json({ error: "Transport record not found" });
      } else {
        res.json(await transportDB.getAllTransportRecords());
      }
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Get transport history using unique customer codes
  router.get('/transport-records/history', async (req, res) => {
    try {
      const { consignorGst, consigeeGst } = req.query;
      if (!consignorGst || !consigeeGst) {
        return res.status(400).json({ error: "consignorGst and consigeeGst are required" });
      }
      const history = await transportDB.getTransportHistory(consignorGst, consigeeGst);
      res.json(history);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Update transport record (core fields only)
  router.put('/transport-records/:grNo', async (req, res) => {
    try {
      const record = await transportDB.updateTransportRecord(req.params.grNo, req.body);
      if (record) {
        res.json({
          success: true,
          updated_at: record.updated_at,
          message: "Transport record updated successfully"
        });
      } else {
        res.status(404).json({ error: "Transport record not found" });
      }
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  });

  // Update payment information
  router.put('/transport-records/:grNo/payment', async (req, res) => {
    try {
      // Snapshot BEFORE the update so we can detect real changes
      const before = await transportDB.getTransportRecord(req.params.grNo);
      const record = await transportDB.updatePaymentInfo(req.params.grNo, req.body);
      if (record) {
        // Queue only if amount/mode really changed (delete sends no mode -> skipped)
        if (req.body.modeOfCollection) builtyQueue?.track(before, record);
        res.json({
          success: true,
          message: "Payment information updated successfully",
          payment_created_at: record.payment_created_at,
          payment_updated_at: record.payment_updated_at
        });
      } else {
        res.status(404).json({ error: "Transport record not found" });
      }
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  });

  // Update status information
  router.put('/transport-records/:grNo/status', async (req, res) => {
    try {
      const before = await transportDB.getTransportRecord(req.params.grNo);
      const record = await transportDB.updateStatusInfo(req.params.grNo, req.body);
      if (record) {
        // Only crossing changes are notification-worthy (payment_status is ignored)
        if (req.body.crossingStatus !== undefined) builtyQueue?.track(before, record);
        res.json({
          success: true,
          message: "Status information updated successfully"
        });
      } else {
        res.status(404).json({ error: "Transport record not found" });
      }
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  });

  // Delete transport record
  router.delete('/transport-records/:grNo', async (req, res) => {
    try {
      const success = await transportDB.deleteTransportRecord(req.params.grNo);
      if (success) {
        res.json({ success: true, message: "Transport record deleted successfully" });
      } else {
        res.status(404).json({ error: "Transport record not found" });
      }
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  });

  router.post("/generate-pdf", async (req, res) => {
    try {
      const { html } = req.body;

      if (!html) {
        return res.status(400).json({ error: "HTML content is required" });
      }

      const browser = await puppeteer.launch({
        headless: "new",
        args: ["--no-sandbox", "--disable-setuid-sandbox"]
      });

      const page = await browser.newPage();

      // Set HTML from frontend
      await page.setContent(html, { waitUntil: "networkidle0" });

      // Generate PDF
      const pdfBuffer = await page.pdf({
        format: "A4",
        printBackground: true,
        preferCSSPageSize: true,
        scale: 0.82
      });

      await browser.close();

      res.set({
        "Content-Type": "application/pdf",
        "Content-Disposition": "inline; filename=invoice.pdf",
      });

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Length", pdfBuffer.length);
      res.setHeader("Content-Disposition", "inline; filename=invoice.pdf");

      res.end(pdfBuffer);
    } catch (error) {
      console.error("PDF generation error:", error);
      res.status(500).json({ error: "Failed to generate PDF" });
    }
  });

  // Get today's summary (kept for backward compatibility)
  router.get('/transport-records/summary/today', async (req, res) => {
    try {
      const summary = await transportDB.getTodaySummary();
      res.json({
        success: true,
        summary
      });
    } catch (err) {
      res.status(500).json({
        success: false,
        error: err.message
      });
    }
  });

  router.get('/home-data', async (req, res) => {
    try {
      const data = await transportDB.getHomeData();
      res.json(data);
    } catch (err) {
      console.error('Home data error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // Combined daily report with timestamp – NOW USING LAST 24 HOURS
  router.get('/report/today', async (req, res) => {
    try {
      // Get current IST time for the "generatedAt" field
      const now = new Date();
      const istOptions = { timeZone: 'Asia/Kolkata' };
      const istDate = new Date(now.toLocaleString('en-US', istOptions));
      let hours = istDate.getHours();
      const minutes = String(istDate.getMinutes()).padStart(2, '0');
      const ampm = hours >= 12 ? 'PM' : 'AM';
      hours = hours % 12 || 12;
      const timeFormatted = `${String(hours).padStart(2, '0')}:${minutes} ${ampm}`;

      // 1. Transport report for last 24h
      const transportSummary = await transportDB.getSummaryForPeriod();

      // 2. Challan report for last 24h
      const todayChallans = await challanDB.getChallansForPeriod();
      const totalChallan = todayChallans.length;
      // Collect all GR numbers from challans
      let allGRs = [];
      todayChallans.forEach(ch => {
        if (ch.builty_no) {
          const grs = ch.builty_no.split('|').map(s => s.trim()).filter(s => s);
          allGRs = allGRs.concat(grs);
        }
      });
      const uniqueGRs = [...new Set(allGRs)];
      const challanSummary = await transportDB.getSummaryForGRs(uniqueGRs);

      // Build challan numbers list (comma-separated)
      const challanNos = todayChallans.map(ch => ch.challan_no).join(', ');
      const truckNos = todayChallans.map(ch => ch.truck_no).filter(t => t).join(', ');

      // 3. Outstanding report (already includes totalAmount)
      const osrSummary = await transportDB.getOutstandingSummary();

      // Compute totalAmount for transport and challan
      const transportTotalAmount = transportSummary.totalToPay + transportSummary.totalPaid;
      const challanTotalAmount = challanSummary.totalToPay + challanSummary.totalPaid;

      res.json({
        success: true,
        generatedAt: timeFormatted,
        date: transportSummary.date,
        transportReport: {
          totalBuilty: transportSummary.totalBuilty,
          totalArticles: transportSummary.totalArticles,
          totalWeight: transportSummary.totalActualWeight,
          totalToPay: transportSummary.totalToPay,
          totalPaid: transportSummary.totalPaid,
          totalAmount: transportTotalAmount
        },
        challanReport: {
          totalChallan,
          challanNos: challanNos || 'N/A',
          truckNos: truckNos || 'N/A',
          totalWeight: challanSummary.totalWeight,
          totalToPay: challanSummary.totalToPay,
          totalPaid: challanSummary.totalPaid,
          totalAmount: challanTotalAmount
        },
        outstandingReport: {
          totalBuilty: osrSummary.totalBuilty,
          totalUnits: osrSummary.totalUnits,
          totalWeight: osrSummary.totalWeight,
          totalToPay: osrSummary.totalToPay,
          totalPaid: osrSummary.totalPaid,
          totalAmount: osrSummary.totalAmount
        }
      });
    } catch (err) {
      console.error('Error generating daily report:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
