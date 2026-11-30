// builtyNotificationQueue.js
// Collects real builty payment/crossing changes and sends ONE notification
// after a fixed window (default 10 minutes) starting from the first change.

const WINDOW_MS = 10 * 60 * 1000;

const snap = (r) => ({
  amount: parseFloat(r?.amount_collected) || 0,
  mode: (r?.mode_of_collection || '').trim(),
  crossing: r?.crossing_status || 'NO',
});

const paymentDiffers = (a, b) => a.amount !== b.amount || a.mode !== b.mode;
const crossingDiffers = (a, b) => a.crossing !== b.crossing;

module.exports = function createBuiltyNotificationQueue(sendBatch, windowMs = WINDOW_MS) {
  const pending = new Map(); // gr_no -> { baseline, isNew, latest }
  let timer = null;

  // before = DB row before the update, after = row returned by the update
  function track(before, after) {
    if (!before || !after) return;
    const grNo = after.gr_no;
    const existing = pending.get(grNo);

    if (existing) {
      existing.latest = after;            // keep original baseline, update latest state
    } else {
      const b = snap(before);
      const a = snap(after);
      // Nothing changed -> no notification
      if (!paymentDiffers(b, a) && !crossingDiffers(b, a)) return;
      pending.set(grNo, {
        baseline: b,
        isNew: !before.payment_created_at,  // first payment ever for this builty
        latest: after,
      });
    }

    if (!timer) timer = setTimeout(flush, windowMs);
  }

  async function flush() {
    if (timer) { clearTimeout(timer); timer = null; }

    const items = [];
    for (const { baseline, isNew, latest } of pending.values()) {
      const end = snap(latest);
      const payChanged = paymentDiffers(baseline, end);
      const cxChanged = crossingDiffers(baseline, end);
      if (!payChanged && !cxChanged) continue;   // changed and reverted -> skip

      let kind;
      if (payChanged) kind = isNew ? 'added' : 'updated';
      else kind = end.crossing === 'NO' ? 'crossing_removed' : 'crossing';

      items.push({
        grNo: String(latest.gr_no).replace(/^GR0*/, ''),
        rawGrNo: String(latest.gr_no),
        toPay: parseFloat(latest.to_pay) || 0,
        paid: parseFloat(latest.paid) || 0,
        collected: end.amount,
        mode: end.mode,
        kind,
      });
    }
    pending.clear();

    if (items.length) {
      try { await sendBatch(items); }
      catch (err) { console.error('❌ Builty batch send failed:', err.message); }
    }
  }

  return { track, flush };
};
