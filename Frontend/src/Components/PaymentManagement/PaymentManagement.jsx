import React, { useState, useEffect, useRef } from 'react';
import './PaymentManagement.css';
import BASE_URL from "../../config";
import PopupAlert from '../PopupAlert/PopupAlert';
import { formatNumericValue } from '../HelpFulComponents/FormatNumericValue';

// Inline SVG icons
import { IoSearch } from "react-icons/io5";
const CX_NUMBER_REGEX = /^\d{2}CX\d{5}$/;

const PaymentManagement = ({ isLightMode, modeOfView, initialGrNumber, initialChallanNo, onGrChange, onChallanChange }) => {
  const [activeTab, setActiveTab] = useState(() => {
    if (modeOfView === 'auto') return 'auto';
    return modeOfView || 'view';
  });

  const [loading, setLoading] = useState(() => (modeOfView === 'auto' && initialGrNumber) ? true : false);
  const [alert, setAlert] = useState({ message: '', type: 'info', show: false });

  // ----- Single‑invoice modes (view, update, delete) -----
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDetails, setInvoiceDetails] = useState(null);
  const [formData, setFormData] = useState({
    amountCollected: '',
    modeOfCollection: 'Cash',
    comments: '',
    customComment: ''
  });
  const [crossingInput, setCrossingInput] = useState('NO');
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [showCommentsField, setShowCommentsField] = useState(false);
  const amountCollectedTimeoutRef = useRef(null);

  // ----- Add mode: challan search & table rows -----
  const [challanSearchTerm, setChallanSearchTerm] = useState('');
  const [challanSearchYear, setChallanSearchYear] = useState(new Date().getFullYear());
  const [challanYears, setChallanYears] = useState([]);
  const [challanFetched, setChallanFetched] = useState(false);
  const [builtyFetched, setBuiltyFetched] = useState(false);
  const [challanTruckNo, setChallanTruckNo] = useState('');
  const [formattedChallanNo, setFormattedChallanNo] = useState('');

  const [rows, setRows] = useState([]);

  const initialRow = () => ({
    id: Date.now() + Math.random(),
    index: 1,
    builty_no: '',
    destination: '',
    crossing: 'NO',
    consignor: '',
    consignee: '',
    to_pay: 0,
    paid: 0,
    amount_collected: '',
    mode_of_collection: 'Cash',
    comments: '',
    isFetched: false,
    // Snapshot of the last-saved values — used to detect user edits and highlight changed rows
    original_crossing: 'NO',
    original_amount_collected: '',
    original_mode_of_collection: 'Cash',
    isDirty: false
  });

  // ----- Utility functions -----
  const showAlert = (message, type = 'info') => {
    setAlert({ message, type, show: true });
  };

  const hideAlert = () => {
    setAlert({ message: '', type: 'info', show: false });
  };

  const normalizeGRNumber = (input) => {
    if (!input) return '';
    let normalized = input.trim().toUpperCase();
    const numbers = normalized.match(/\d+/g);
    if (!numbers) return normalized;
    const numberPart = numbers[0].padStart(6, '0');
    return `GR${numberPart}`;
  };

  const formatDateTime = (date) => {
    if (!date) return '';
    return new Date(date).toLocaleString('en-GB', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    }).replace('am', 'AM').replace('pm', 'PM');
  };

  const formatChallanNo = (input, year) => {
    if (!input || !year) return '';
    const yearPrefix = year.toString().slice(-2);
    let numericPart = input.trim().toUpperCase().replace(/[A-Z]/g, '');
    numericPart = numericPart.replace(/^0+/, '');
    if (!numericPart) return '';
    return `${yearPrefix}CH${numericPart.padStart(5, '0')}`;
  };

  const parseChallanNo = (fullNo) => {
    if (!fullNo) return null;
    const trimmed = String(fullNo).trim().toUpperCase();
    const match = trimmed.match(/^(\d{2})CH(\d+)$/);
    if (match) {
      const yearPrefix = parseInt(match[1], 10);
      const numPart = match[2].replace(/^0+/, '') || '0';
      const currentYear = new Date().getFullYear();
      const currentCentury = Math.floor(currentYear / 100) * 100;
      let fullYear = currentCentury + yearPrefix;
      if (fullYear > currentYear + 1) fullYear -= 100;
      return {
        searchTerm: numPart,
        searchYear: fullYear,
        formattedChallanNo: `${match[1]}CH${match[2].padStart(5, '0')}`
      };
    }
    const numPart = trimmed.replace(/[^0-9]/g, '').replace(/^0+/, '');
    if (!numPart) return null;
    const currentYear = new Date().getFullYear();
    return {
      searchTerm: numPart,
      searchYear: currentYear,
      formattedChallanNo: formatChallanNo(numPart, currentYear)
    };
  };

  const formatBuiltyDisplay = (builty) => {
    if (!builty) return '—';
    return builty.toString().replace(/^GR0*/i, '') || builty;
  };

  // Safe numeric parse — strips commas so "5,000" parses as 5000, not 5
  const safeNum = (v) => {
    if (v === null || v === undefined || v === '') return 0;
    const n = parseFloat(String(v).replace(/,/g, ''));
    return isNaN(n) ? 0 : n;
  };

  useEffect(() => {
    const currentYear = new Date().getFullYear();
    const yearOptions = [];
    for (let i = currentYear + 1; i >= currentYear - 5; i--) {
      yearOptions.push(i);
    }
    setChallanYears(yearOptions);
  }, []);

  // ────────────────────────────────────────────────────────────────────────────
  // Populate invoice from data
  // ────────────────────────────────────────────────────────────────────────────
  const populateInvoiceFromData = (data, mode) => {
    const invoiceAmount = (parseFloat(data.to_pay) || 0) + (parseFloat(data.paid) || 0);
    const invoiceType = parseFloat(data.paid) === 0 ? 'TO PAY' : 'PAID';

    setInvoiceDetails({
      invoiceNumber: data.gr_no,
      invoiceType,
      invoiceAmount,
      toPay: parseFloat(data.to_pay) || 0,
      paid: parseFloat(data.paid) || 0,
      crossingStatus: data.crossing_status || 'NO',
      consignor: data.consignor_name,
      consignee: data.consignee_name,
      date: data.date,
      createdAt: data.created_at,
      amountCollected: data.amount_collected,
      modeOfCollection: data.mode_of_collection,
      comments: data.comments,
      paymentCreatedAt: data.payment_created_at,
      paymentUpdatedAt: data.payment_updated_at,
      challanStatus: data.challan_status,
      paymentStatus: parseFloat(data.payment_status) < parseFloat(invoiceAmount)
        ? 'Paid-D-'
        : parseFloat(data.payment_status) === parseFloat(invoiceAmount)
          ? 'Paid'
          : data.payment_status
    });

    if (CX_NUMBER_REGEX.test(data.crossing_status || '')) {
      setCrossingInput(data.crossing_status);
    } else {
      setCrossingInput(data.crossing_status === 'YES' ? 'YES' : 'NO');
    }

    if (mode === 'update' && data.amount_collected != null) {
      const predefinedModes = ['Incorrect Invoice Freight', 'Damage Deduction', 'Roundoff', 'Party Default'];
      const commentValue = data.comments || '';
      setFormData({
        amountCollected: data.amount_collected || '',
        modeOfCollection: data.mode_of_collection || 'Cash',
        comments: predefinedModes.includes(commentValue) ? commentValue : 'Other',
        customComment: predefinedModes.includes(commentValue) ? '' : commentValue
      });
      if (parseFloat(data.amount_collected) < invoiceAmount) {
        setShowCommentsField(true);
      }
    } else if (mode === 'add') {
      setFormData({
        amountCollected: data.amount_collected || '',
        modeOfCollection: 'Cash',
        comments: '',
        customComment: ''
      });
    }
  };

  const autoDetermineMode = async (gr) => {
    setLoading(true);
    setInvoiceDetails(null);
    hideAlert();
    try {
      const normalizedGR = normalizeGRNumber(gr);
      setInvoiceNumber(normalizedGR);

      const response = await fetch(`${BASE_URL}/transport-records?grNo=${normalizedGR}`);
      if (!response.ok) throw new Error('Invoice not found');
      const data = await response.json();

      const paymentStatus = data.payment_status || '';
      const determinedMode = (!paymentStatus || paymentStatus === 'Pending') ? 'add' : 'update';
      setActiveTab(determinedMode);
      populateInvoiceFromData(data, determinedMode);
      setBuiltyFetched(true);
    } catch (err) {
      showAlert(err.message, 'error');
      setActiveTab('view');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Deep-link: builty flow (single invoice)
    if (initialGrNumber) {
      if (modeOfView === 'auto') {
        autoDetermineMode(initialGrNumber);
      } else {
        setInvoiceNumber(initialGrNumber);
        performInvoiceSearch(initialGrNumber, modeOfView);
      }
      return;
    }

    // 👇 NEW: Deep-link: challan flow (bulk entry)
    if (initialChallanNo) {
      if (modeOfView === 'auto') setActiveTab('add');
      const parsed = parseChallanNo(initialChallanNo);
      if (parsed) {
        setChallanSearchTerm(parsed.searchTerm);
        setChallanSearchYear(parsed.searchYear);
        performChallanSearch(parsed.formattedChallanNo);
      }
      return;
    }

    // No deep-link
    if (modeOfView === 'auto') {
      setActiveTab('add');
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ────────────────────────────────────────────────────────────────────────────
  // Single‑invoice search
  // ────────────────────────────────────────────────────────────────────────────
  const performInvoiceSearch = async (gr, mode) => {
    if (!gr || !gr.trim()) {
      showAlert('Please enter an invoice number (GR No.)', 'error');
      return;
    }

    setLoading(true);
    setInvoiceDetails(null);
    setFormData({ amountCollected: '', modeOfCollection: 'Cash', comments: '', customComment: '' });
    setCrossingInput('NO');
    setShowCommentsField(false);
    setDeleteConfirm(false);
    hideAlert();

    try {
      const normalizedGR = normalizeGRNumber(gr);
      setInvoiceNumber(normalizedGR);
      const response = await fetch(`${BASE_URL}/transport-records?grNo=${normalizedGR}`);
      if (!response.ok) throw new Error('Invoice not found');
      const data = await response.json();

      if (mode === 'add' && data.payment_status !== 'Pending') {
        showAlert(
          `This invoice (${normalizedGR}) already has a payment record. Please use the Update Payment tab to modify existing record.`,
          'error'
        );
        setLoading(false);
        return;
      }

      populateInvoiceFromData(data, mode);
      setBuiltyFetched(true);

      // Derive payment status (same logic as populateInvoiceFromData)
      const invoiceAmount = (parseFloat(data.to_pay) || 0) + (parseFloat(data.paid) || 0);
      const derivedStatus = parseFloat(data.payment_status) < invoiceAmount
        ? 'Paid-D-'
        : parseFloat(data.payment_status) === invoiceAmount
          ? 'Paid'
          : data.payment_status;
      const isPartialPaymentStatus = derivedStatus === 'Paid-D' || derivedStatus === 'Paid-D-' || derivedStatus === 'Paid-D+';

      if (data.amount_collected && parseFloat(data.amount_collected) < invoiceAmount && mode !== 'add' && isPartialPaymentStatus) {
        showAlert('Amount Collected is less than Invoice Amount. Please complete the remaining payment.', 'warning');
      }

      if (onGrChange) {
        onGrChange(normalizedGR);
      }
    } catch (err) {
      showAlert(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleSearchInvoice = () => performInvoiceSearch(invoiceNumber, activeTab);

  // ────────────────────────────────────────────────────────────────────────────
  // Update single invoice (handles crossing YES→NO and NO→YES correctly)
  // ────────────────────────────────────────────────────────────────────────────
  const handleUpdatePayment = async (e) => {
    e.preventDefault();
    if (!invoiceDetails) return;

    const isAlreadyCrossed = CX_NUMBER_REGEX.test(invoiceDetails.crossingStatus || '');
    const currentCrossingNormalized = invoiceDetails.crossingStatus === 'YES' ? 'YES' : 'NO';

    // Case A: builty is NOT in a crossing statement yet, and user wants to mark it as crossing (NO → YES)
    if (!isAlreadyCrossed && crossingInput === 'YES' && currentCrossingNormalized !== 'YES') {
      setLoading(true);
      try {
        const statusResponse = await fetch(`${BASE_URL}/transport-records/${invoiceDetails.invoiceNumber}/status`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ crossingStatus: 'YES' })
        });
        if (!statusResponse.ok) throw new Error('Failed to update crossing status');
        showAlert('Builty marked as crossing successfully', 'success');
        setInvoiceDetails(prev => ({ ...prev, crossingStatus: 'YES' }));
      } catch (err) {
        showAlert(err.message, 'error');
      } finally {
        setLoading(false);
      }
      return;
    }

    // Case B: normal payment update (also reverts crossing YES → NO if applicable)
    const amount = parseFloat(formData.amountCollected);
    let finalComments = formData.comments === "Other" ? formData.customComment : formData.comments;
    if (amount < invoiceDetails.invoiceAmount && (!finalComments || finalComments.trim() === '')) {
      showAlert('Please provide a reason for the amount difference', 'error');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(`${BASE_URL}/transport-records/${invoiceDetails.invoiceNumber}/payment`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountCollected: amount,
          modeOfCollection: formData.modeOfCollection,
          comments: finalComments
        })
      });

      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.error || 'Failed to update payment');
      }

      const updated = await response.json();
      const paymentStatus = amount === 0
        ? 'Pending'
        : amount === invoiceDetails.invoiceAmount
          ? 'Paid'
          : amount > invoiceDetails.invoiceAmount ? 'Paid-D+' : 'Paid-D-';
      await fetch(`${BASE_URL}/transport-records/${invoiceDetails.invoiceNumber}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentStatus })
      });

      // Revert crossing YES → NO when user changes the dropdown back to NO
      let newCrossingStatus = invoiceDetails.crossingStatus;
      if (!isAlreadyCrossed && currentCrossingNormalized === 'YES' && crossingInput === 'NO') {
        const statusResponse = await fetch(`${BASE_URL}/transport-records/${invoiceDetails.invoiceNumber}/status`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ crossingStatus: 'NO' })
        });
        if (statusResponse.ok) {
          newCrossingStatus = 'NO';
        }
      }

      showAlert(`Payment ${activeTab === 'add' ? 'added' : 'updated'} successfully`, 'success');
      setInvoiceDetails(prev => ({
        ...prev,
        crossingStatus: newCrossingStatus,
        amountCollected: updated.amount_collected,
        modeOfCollection: updated.mode_of_collection,
        comments: updated.comments,
        paymentUpdatedAt: updated.payment_updated_at,
        paymentCreatedAt: updated.payment_created_at,
        paymentStatus
      }));
    } catch (err) {
      showAlert(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  // ----- Delete single invoice -----
  const handleDeletePayment = async () => {
    if (!deleteConfirm) {
      setDeleteConfirm(true);
      return;
    }
    setLoading(true);
    try {
      const response = await fetch(`${BASE_URL}/transport-records/${invoiceDetails.invoiceNumber}/payment`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountCollected: 0,
          modeOfCollection: null,
          comments: null
        })
      });
      if (!response.ok) throw new Error('Failed to delete payment');

      await fetch(`${BASE_URL}/transport-records/${invoiceDetails.invoiceNumber}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentStatus: 'Pending' })
      });

      showAlert('Payment deleted successfully', 'success');
      setInvoiceDetails(prev => ({
        ...prev,
        amountCollected: 0,
        modeOfCollection: '',
        comments: '',
        payment_created_at: '',
        paymentUpdatedAt: '',
        paymentStatus: 'Pending',
      }));
      setDeleteConfirm(false);
    } catch (err) {
      showAlert(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  // ----- Add mode: challan search -----
  const performChallanSearch = async (formattedChallanNo) => {
    setLoading(true);
    setChallanFetched(false);
    try {
      setFormattedChallanNo(formattedChallanNo);

      const response = await fetch(`${BASE_URL}/challan?challan_no=${formattedChallanNo}`);
      if (!response.ok) throw new Error('Challan not found.');

      const data = await response.json();
      setChallanTruckNo(data.truck_no || '');

      const builtyNos = data.builty_no.split('|').map(b => b.trim()).filter(b => b);
      if (builtyNos.length === 0) {
        throw new Error('No builties found in this challan.');
      }

      const newRows = builtyNos.map((builty, i) => ({
        ...initialRow(),
        index: i + 1,
        id: Date.now() + i,
        builty_no: builty,
        isFetched: false,
        crossing: 'NO'
      }));

      setRows(newRows);
      setChallanFetched(true);

      // 👇 update the URL so it becomes shareable/bookmarkable
      if (onChallanChange) onChallanChange(formattedChallanNo);
    } catch (err) {
      showAlert(err.message, 'error');
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

const handleChallanSearch = (e) => {
  e.preventDefault();
  const formatted = formatChallanNo(challanSearchTerm, challanSearchYear);
  if (!formatted) {
    showAlert('Invalid challan number format.', 'error');
    return;
  }
  performChallanSearch(formatted);
};

  // ----- Add mode table handlers -----
  const handleRowChange = (id, field, value) => {
    setRows(prev =>
      prev.map(r => {
        if (r.id !== id) return r;
        const updated = { ...r, [field]: value, ...(field === 'builty_no' && { isFetched: false }) };
        const amountChanged = safeNum(updated.amount_collected) !== safeNum(updated.original_amount_collected);
        const crossingChanged = updated.crossing !== updated.original_crossing;
        const modeChanged = updated.mode_of_collection !== updated.original_mode_of_collection;
        updated.isDirty = amountChanged || crossingChanged || modeChanged;
        return updated;
      })
    );
  };

  // Debounced fetch of builty details
  useEffect(() => {
    const fetchBuiltyDetails = async (row) => {
      if (!row.builty_no.trim() || row.isFetched) return;
      try {
        const normalized = normalizeGRNumber(row.builty_no);
        const response = await fetch(`${BASE_URL}/transport-records?grNo=${normalized}`);
        if (!response.ok) throw new Error('Builty not found');
        const data = await response.json();

        const shouldAutoFill = data.to_pay == 0 && parseFloat(data.paid) > 0;

        setRows(prev =>
          prev.map(r => {
            if (r.id !== row.id) return r;
            const newCrossing = data.crossing_status || r.crossing || 'NO';
            const newAmount = data.amount_collected
              ? formatNumericValue(data.amount_collected)
              : shouldAutoFill
                ? formatNumericValue(data.paid)
                : r.amount_collected;
            return {
              ...r,
              destination: data.to_location,
              crossing: newCrossing,
              consignor: data.consignor_name,
              consignee: data.consignee_name,
              to_pay: formatNumericValue(data.to_pay),
              paid: formatNumericValue(data.paid),
              builty_no: normalized,
              isFetched: true,
              amount_collected: newAmount,
              comments: (data.crossing_status === 'YES' || CX_NUMBER_REGEX.test(data.crossing_status || ''))
                ? 'Crossing'
                : shouldAutoFill
                  ? 'Indore'
                  : r.comments,
              original_crossing: newCrossing,
              original_amount_collected: newAmount,
              original_mode_of_collection: r.mode_of_collection || 'Cash',
              isDirty: false
            };
          })
        );
      } catch (err) {
        console.error('Error fetching builty:', err);
      }
    };

    const timeouts = rows.map(row => {
      if (row.builty_no && !row.isFetched) {
        return setTimeout(() => fetchBuiltyDetails(row), 1500);
      }
      return null;
    });

    return () => timeouts.forEach(t => t && clearTimeout(t));
  }, [rows]);

  // ── Totals calculation ────────────────────────────────────────────
  const calculateTotals = () => {
    let toPay = 0;
    let paid = 0;
    let crossing = 0;
    let collected = 0;

    rows.forEach(row => {
      if (!row.builty_no) return;
      const rowToPay = safeNum(row.to_pay);
      const rowPaid = safeNum(row.paid);

      toPay += rowToPay;
      paid += rowPaid;

      const isToPayType = rowPaid === 0;
      if (isToPayType) {
        const isCrossing = row.crossing === 'YES' || CX_NUMBER_REGEX.test(row.crossing || '');
        if (isCrossing) {
          crossing += rowToPay;
        } else {
          collected += safeNum(row.amount_collected);
        }
      }
    });

    return { toPay, paid, collected, crossing };
  };

  // Submit multiple payments (add mode)
  const handleAddPayments = async () => {
    const allFilledRows = rows.filter(r => r.builty_no.trim());
    const lockedRows = allFilledRows.filter(r => CX_NUMBER_REGEX.test(r.crossing || ''));

    // Only send rows whose Amount Collected changed, or whose Crossing changed
    // (YES → NO reverts are now included too). Mode-only changes are still ignored.
    const changedRows = allFilledRows.filter(r => {
      if (CX_NUMBER_REGEX.test(r.crossing || '')) return false;
      const amountChanged = safeNum(r.amount_collected) !== safeNum(r.original_amount_collected);
      const crossingChanged = r.crossing !== r.original_crossing;
      return amountChanged || crossingChanged;
    });

    if (changedRows.length === 0) {
      if (lockedRows.length > 0) {
        showAlert(
          `Nothing to save — ${lockedRows.length} builty(s) already belong to a crossing statement (${lockedRows.map(r => r.builty_no).join(', ')}).`,
          'warning'
        );
      } else {
        showAlert('No changes detected. Update Amount Collected or Crossing to save.', 'warning');
      }
      return;
    }

    setLoading(true);
    let successCount = 0;
    const failedRowIds = [];

    for (const row of changedRows) {
      try {
        const normalized = normalizeGRNumber(row.builty_no);
        const amountChanged = safeNum(row.amount_collected) !== safeNum(row.original_amount_collected);
        const crossingChanged = row.crossing !== row.original_crossing;

        let ok = true;

        // 1) Apply crossing change first (handles both NO→YES and YES→NO)
        if (crossingChanged) {
          const statusResponse = await fetch(`${BASE_URL}/transport-records/${normalized}/status`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ crossingStatus: row.crossing })
          });
          if (!statusResponse.ok) ok = false;
        }

        // 2) Apply payment change (also runs when crossing and amount were both edited)
        if (amountChanged && ok) {
          const paymentResponse = await fetch(`${BASE_URL}/transport-records/${normalized}/payment`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              amountCollected: safeNum(row.amount_collected),
              modeOfCollection: row.mode_of_collection,
              comments: row.comments || null
            })
          });

          if (!paymentResponse.ok) {
            ok = false;
          } else {
            const amountCollected = safeNum(row.amount_collected);
            const invoiceAmount = safeNum(row.to_pay) > 0 ? safeNum(row.to_pay) : safeNum(row.paid);
            const paymentStatus = amountCollected === 0
              ? 'Pending'
              : amountCollected === invoiceAmount
                ? 'Paid'
                : amountCollected > invoiceAmount ? 'Paid-D+' : 'Paid-D-';

            await fetch(`${BASE_URL}/transport-records/${normalized}/status`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ paymentStatus })
            });
          }
        }

        if (ok) {
          successCount++;
        } else {
          failedRowIds.push(row.id);
        }
      } catch (err) {
        failedRowIds.push(row.id);
      }
    }

    const errorCount = failedRowIds.length;

    if (successCount > 0) {
      let msg = `Payments recorded for ${successCount} builty(s).`;
      if (errorCount > 0) msg += ` ${errorCount} builty(s) failed — please retry.`;
      if (lockedRows.length > 0) {
        msg += ` Skipped ${lockedRows.length} builty(s) already in a crossing statement.`;
      }
      showAlert(msg, errorCount > 0 ? 'warning' : 'success');

      if (errorCount > 0) {
        // Keep only failed rows so the user can retry without losing them
        setRows(prev => prev.filter(r => failedRowIds.includes(r.id)));
      } else {
        setRows([]);
        setChallanFetched(false);
        setChallanSearchTerm('');
        setBuiltyFetched(false);
        setChallanTruckNo('');
        setFormattedChallanNo('');
      }
    } else {
      showAlert('No payments were recorded', 'error');
    }
    setLoading(false);
  };

  // Truncate long text for consignor/consignee in print
  const truncateText = (text, maxLength = 25) => {
    if (!text) return '';
    if (text.length <= maxLength) return text;
    return text.substring(0, maxLength) + '…';
  };

  // ----- Print functionality (without saving) -----
  const handlePrint = () => {
    const printRows = rows.filter(row => row.builty_no.trim());
    const totals = calculateTotals();

    const printWindow = window.open('', '_blank');
    const companyName = "NISHAD M.P. TRANSPORT (INDORE)";
    const tagline = "CLEARING, FORWARDING & TRANSPORT AGENT";

    const tableRowsHtml = printRows.map((row, idx) => {
      const modeOfCollectionDisplay = '';

      const rowPaid = parseFloat(row.paid) || 0;
      let refundDisplay = '-';
      if (rowPaid === 0) {
        const rowToPay = parseFloat(row.to_pay) || 0;
        const amountCollected = parseFloat(row.amount_collected) || 0;
        refundDisplay = formatNumericValue(rowToPay - amountCollected);
      }

      return `
      <tr style="border: 1px solid #000;">
        <td style="padding: 6px; text-align: center;">${idx + 1}</td>
        <td style="padding: 6px; text-align: center;">${formatBuiltyDisplay(row.builty_no)}</td>
        <td style="padding: 6px; text-align: center;">${row.destination || ''}</td>
        <td style="padding: 6px; text-align: center;"></td>
        <td style="padding: 6px; text-align: center; max-width: 130px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${truncateText(row.consignor, 25)}</td>
        <td style="padding: 6px; text-align: center; max-width: 130px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${truncateText(row.consignee, 25)}</td>
        <td style="padding: 6px; text-align: center;">${formatNumericValue(row.to_pay)}</td>
        <td style="padding: 6px; text-align: center;">${formatNumericValue(row.paid)}</td>
        <td style="padding: 6px; text-align: center;">${row.amount_collected != 0 ? formatNumericValue(row.amount_collected) : row.paid != 0 ? formatNumericValue(row.paid) : ''}</td>
        <td style="padding: 6px; text-align: center;">${refundDisplay}</td>
        <td style="padding: 6px; text-align: center;">${modeOfCollectionDisplay}</td>
      </tr>
    `;
    }).join('');

    const totalRowHtml = `
      <tr style="border: 1px solid #000; font-weight: bold; background-color: #f8f8f8;">
        <td style="padding: 6px; text-align: center;">Total</td>
        <td style="padding: 6px; text-align: center;"></td>
        <td style="padding: 6px; text-align: center;"></td>
        <td style="padding: 6px; text-align: center;"></td>
        <td style="padding: 6px; text-align: center;"></td>
        <td style="padding: 6px; text-align: center;"></td>
        <td style="padding: 6px; text-align: center;">${formatNumericValue(totals.toPay)}</td>
        <td style="padding: 6px; text-align: center;">${formatNumericValue(totals.paid)}</td>
        <td style="padding: 6px; text-align: center;"></td>
        <td style="padding: 6px; text-align: center;"></td>
        <td style="padding: 6px; text-align: center;"></td>
      </tr>
    `;

    const printHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Challan Payment Print</title>
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; }
          body { font-family: Arial, sans-serif; margin: 20px; background: white; }
          .print-container { max-width: 1200px; margin: 0 auto; background: white; }
          .header-box { text-align: center; border: 2px solid #000; padding: 15px; margin-bottom: 20px; }
          .company-name { font-size: 18px; font-weight: bold; margin-bottom: 5px; }
          .tagline { font-size: 12px; font-style: italic; margin-bottom: 10px; }
          .details-line { font-size: 13px; margin-top: 5px; }
          .details-line strong { font-weight: bold; }
          .payment-table { width: 100%; border-collapse: collapse; margin-top: 10px; }
          .payment-table th, .payment-table td { border: 1px solid #000; padding: 6px; text-align: center; font-size: 11px; line-height: 1.3; height: 28px; }
          .payment-table th { background-color: #f0f0f0; font-weight: bold; }
          .payment-table th:nth-child(1) { width: 4%; }
          .payment-table th:nth-child(2) { width: 9%; }
          .payment-table th:nth-child(3) { width: 8%; }
          .payment-table th:nth-child(4) { width: 6%; }
          .payment-table th:nth-child(5) { width: 13%; }
          .payment-table th:nth-child(6) { width: 13%; }
          .payment-table th:nth-child(7) { width: 8%; }
          .payment-table th:nth-child(8) { width: 8%; }
          .payment-table th:nth-child(9) { width: 9%; }
          .payment-table th:nth-child(10) { width: 9%; }
          .payment-table th:nth-child(11) { width: 13%; }
          @media print { body { margin: 0; padding: 0.5cm; } .no-print { display: none; } }
        </style>
      </head>
      <body>
        <div class="print-container">
          <div class="header-box">
            <div class="company-name">${companyName}</div>
            <div class="tagline">${tagline}</div>
            <div class="details-line"><strong>Challan No:</strong> ${formattedChallanNo}</div>
            <div class="details-line"><strong>Truck No:</strong> ${challanTruckNo}</div>
          </div>
          <table class="payment-table">
            <thead>
              <tr>
                <th>Index</th>
                <th>Builty No</th>
                <th>Destination</th>
                <th>Crossing (✓ || X)</th>
                <th>Consignor</th>
                <th>Consignee</th>
                <th>To Pay</th>
                <th>Paid</th>
                <th>Amount Collected</th>
                <th>Refund</th>
                <th style="font-size: 10px;">Mode<br />(C || P || I || S)</th>
              </tr>
            </thead>
            <tbody>
              ${tableRowsHtml}
              ${totalRowHtml}
            </tbody>
          </table>
        </div>
        <script>
          window.onload = function() {
            window.print();
            setTimeout(() => window.close(), 100);
          }
        </script>
      </body>
      </html>
    `;

    printWindow.document.write(printHtml);
    printWindow.document.close();
  };

  // ----- Aesthetic totals section -----
  const renderTotalsSection = () => {
    const totals = calculateTotals();

    return (
      <div className={`pm-totals-section ${isLightMode ? 'light-mode' : 'dark-mode'}`}>
        <div className="pm-totals-section-title">
          <span className="pm-totals-section-dot"></span>
          Payment Summary
        </div>
        <div className="pm-totals-grid">
          <div className="pm-total-stat pm-total-stat-topay">
            <span className="pm-total-stat-label">To Pay</span>
            <span className="pm-total-stat-value">₹{Number(formatNumericValue(totals.toPay)).toLocaleString('en-IN')}</span>
          </div>
          <div className="pm-total-stat pm-total-stat-paid">
            <span className="pm-total-stat-label">Paid</span>
            <span className="pm-total-stat-value">₹{Number(formatNumericValue(totals.paid)).toLocaleString('en-IN')}</span>
          </div>
          <div className="pm-total-stat pm-total-stat-crossing">
            <span className="pm-total-stat-label">Crossing</span>
            <span className="pm-total-stat-value">₹{Number(formatNumericValue(totals.crossing)).toLocaleString('en-IN')}</span>
          </div>
          <div className="pm-total-stat pm-total-stat-collected">
            <span className="pm-total-stat-label">Collected</span>
            <span className="pm-total-stat-value">₹{Number(formatNumericValue(totals.collected)).toLocaleString('en-IN')}</span>
          </div>
        </div>
      </div>
    );
  };

  // ── Helper: crossing badge style (used only in table view for CX numbers) ──
  const crossingBadgeStyle = {
    display: 'inline-block',
    padding: '4px 8px',
    borderRadius: '4px',
    fontSize: '11px',
    fontWeight: 'bold',
    backgroundColor: isLightMode ? '#fef3c7' : '#422006',
    color: isLightMode ? '#92400e' : '#fbbf24',
    border: `1px solid ${isLightMode ? '#fcd34d' : '#b45309'}`,
    whiteSpace: 'nowrap'
  };

  // ----- Render functions -----
  const renderInvoiceDetails = () => {
    if (!invoiceDetails) return null;

    const refundAmount = (invoiceDetails.paid === 0 && invoiceDetails.amountCollected != null)
      ? (invoiceDetails.toPay - (parseFloat(invoiceDetails.amountCollected) || 0))
      : null;

    return (
      <div className="pm-invoice-details">
        <h3>Invoice Details</h3>
        <div className="pm-detail-grid">
          <div className="pm-detail-item">
            <span className="pm-detail-label">Invoice Number:</span>
            <span className="pm-detail-value">{invoiceDetails.invoiceNumber}</span>
          </div>
          <div className="pm-detail-item">
            <span className="pm-detail-label">Invoice Type:</span>
            <span className="pm-detail-value">{invoiceDetails.invoiceType}</span>
          </div>
          <div className="pm-detail-item">
            <span className="pm-detail-label">Invoice Amount:</span>
            <span className="pm-detail-value">{formatNumericValue(invoiceDetails.invoiceAmount)}</span>
          </div>
          <div className="pm-detail-item">
            <span className="pm-detail-label">Consignor:</span>
            <span className="pm-detail-value">{invoiceDetails.consignor}</span>
          </div>
          <div className="pm-detail-item">
            <span className="pm-detail-label">Consignee:</span>
            <span className="pm-detail-value">{invoiceDetails.consignee}</span>
          </div>
          <div className="pm-detail-item">
            <span className="pm-detail-label">Date:</span>
            <span className="pm-detail-value">{formatDateTime(invoiceDetails.date)}</span>
          </div>
          <div className="pm-detail-item">
            <span className="pm-detail-label">Created:</span>
            <span className="pm-detail-value">{formatDateTime(invoiceDetails.createdAt)}</span>
          </div>

          {/* Crossing shown as plain text */}
          <div className="pm-detail-item">
            <span className="pm-detail-label">Crossing:</span>
            <span className="pm-detail-value">{invoiceDetails.crossingStatus || 'NO'}</span>
          </div>

          {/* Refund shown as plain text (only for TO PAY builties with a payment) */}
          {refundAmount !== null && (
            <div className="pm-detail-item">
              <span className="pm-detail-label">Refund:</span>
              <span className="pm-detail-value">{formatNumericValue(refundAmount)}</span>
            </div>
          )}

          {invoiceDetails.amountCollected != null && (
            <>
              <div className="pm-detail-item">
                <span className="pm-detail-label">Amount Collected:</span>
                <span className="pm-detail-value">{formatNumericValue(invoiceDetails.amountCollected)}</span>
              </div>
              <div className="pm-detail-item">
                <span className="pm-detail-label">Mode of Collection:</span>
                <span className="pm-detail-value">{invoiceDetails.modeOfCollection || '—'}</span>
              </div>
              {invoiceDetails.comments && (
                <div className="pm-detail-item">
                  <span className="pm-detail-label">Comments:</span>
                  <span className="pm-detail-value">{invoiceDetails.comments}</span>
                </div>
              )}
              <div className="pm-detail-item">
                <span className="pm-detail-label">Payment Created:</span>
                <span className="pm-detail-value">{formatDateTime(invoiceDetails.paymentCreatedAt)}</span>
              </div>
              {invoiceDetails.paymentCreatedAt !== invoiceDetails.paymentUpdatedAt && (
                <div className="pm-detail-item">
                  <span className="pm-detail-label">Payment Updated:</span>
                  <span className="pm-detail-value">{formatDateTime(invoiceDetails.paymentUpdatedAt)}</span>
                </div>
              )}
            </>
          )}
          <div className="pm-detail-item">
            <span className="pm-detail-label">Challan Status:</span>
            <span className="pm-detail-value">{invoiceDetails.challanStatus}</span>
          </div>
          <div className="pm-detail-item">
            <span className="pm-detail-label">Payment Status:</span>
            <span className={`pm-detail-value ${
              invoiceDetails.paymentStatus === 'Paid' ? 'pm-status-paid' :
              (invoiceDetails.paymentStatus === 'Paid-D+' || invoiceDetails.paymentStatus === 'Paid-D-') ? 'pm-status-partial' :
              'pm-status-pending'
            }`}>
              {invoiceDetails.paymentStatus || '—'}
            </span>
          </div>
        </div>
      </div>
    );
  };

  const renderEditableSingleForm = () => {
    if (!invoiceDetails) return null;

    const showCustomComment = formData.comments === "Other";
    const isAlreadyCrossed = CX_NUMBER_REGEX.test(invoiceDetails.crossingStatus || '');
    const currentCrossingIsYes = invoiceDetails.crossingStatus === 'YES';
    const isMarkingAsCrossing = !isAlreadyCrossed && crossingInput === 'YES' && !currentCrossingIsYes;

    return (
      <form onSubmit={handleUpdatePayment}>
        <div className="pm-payment-form">
          <div className="pm-form-group">
            <label htmlFor="amountCollected">Amount Collected (₹):</label>
            <input
              id="amountCollected"
              type="number"
              name="amountCollected"
              value={formData.amountCollected}
              onChange={(e) => {
                const value = e.target.value;
                setFormData(prev => ({ ...prev, amountCollected: value }));
                if (amountCollectedTimeoutRef.current) clearTimeout(amountCollectedTimeoutRef.current);
                amountCollectedTimeoutRef.current = setTimeout(() => {
                  if (value && parseFloat(value) < invoiceDetails.invoiceAmount) {
                    setShowCommentsField(true);
                  } else {
                    setShowCommentsField(false);
                  }
                }, 500);
              }}
              required={!isMarkingAsCrossing}
              min="0"
              step="0.01"
              className="pm-input pm-number-input"
              disabled={isMarkingAsCrossing}
            />
          </div>

          <div className="pm-form-group">
            <label htmlFor="modeOfCollection">Mode of Collection:</label>
            <select
              id="modeOfCollection"
              name="modeOfCollection"
              value={formData.modeOfCollection}
              onChange={(e) => setFormData(prev => ({ ...prev, modeOfCollection: e.target.value }))}
              required={!isMarkingAsCrossing}
              className="pm-select"
              disabled={isMarkingAsCrossing}
            >
              <option value="Cash">Cash</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Other">Other</option>
            </select>
          </div>

          {!isAlreadyCrossed && (
            <div className="pm-form-group">
              <label htmlFor="crossingInput">Crossing:</label>
              <select
                id="crossingInput"
                value={crossingInput}
                onChange={(e) => setCrossingInput(e.target.value)}
                className="pm-select"
              >
                <option value="NO">NO</option>
                <option value="YES">YES</option>
              </select>
            </div>
          )}

          {showCommentsField && !isMarkingAsCrossing && (
            <>
              <div className="pm-form-group">
                <label htmlFor="comments">Comments (Reason for difference):</label>
                <select
                  id="comments"
                  name="comments"
                  value={formData.comments}
                  onChange={(e) => setFormData(prev => ({ ...prev, comments: e.target.value }))}
                  className="pm-select"
                  required
                >
                  <option value="">Select a reason</option>
                  <option value="Incorrect Invoice Freight">Incorrect Invoice Freight</option>
                  <option value="Damage Deduction">Damage Deduction</option>
                  <option value="Roundoff">Roundoff</option>
                  <option value="Party Default">Party Default</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              {showCustomComment && (
                <div className="pm-form-group" style={{marginBottom: '7px'}}>
                  <label htmlFor="customComment">Custom Comment:</label>
                  <input
                    id="customComment"
                    type="text"
                    value={formData.customComment || ''}
                    onChange={(e) => setFormData(prev => ({ ...prev, customComment: e.target.value }))}
                    className="pm-input"
                    placeholder="Enter custom reason"
                    required
                  />
                </div>
              )}
            </>
          )}
        </div>

        <div className="pm-form-actions">
          <button type="submit" disabled={loading} className="pm-button pm-primary-button">
            {isMarkingAsCrossing
              ? (loading ? 'Marking...' : 'Mark as Crossing')
              : activeTab === 'update'
                ? (loading ? 'Updating...' : 'Update Payment')
                : (loading ? 'Adding...' : 'Add Payment')}
          </button>
          <button type="button" style={{ marginLeft: '10px' }} onClick={() => {
            setInvoiceNumber('');
            setInvoiceDetails(null);
            setCrossingInput('NO');
            setBuiltyFetched(activeTab === 'add' ? false : true);
          }} className="pm-button pm-secondary-button">
            Cancel
          </button>
        </div>
      </form>
    );
  };

  const renderAddTable = () => {
    return (
      <div className="pm-add-table-container">
        <div className="challan-table-container" style={{ overflowX: 'auto', marginBottom: '10px' }}>
          <table className={`challan-table ${isLightMode ? 'light-mode' : 'dark-mode'}`}>
            <thead>
              <tr
                className="challan-table-header"
                style={{ background: isLightMode ? '#f8fafc' : '#1a202c', 
                  color: isLightMode ? '#4a5568' : '#a0aec0' }}
              >
                <th>Index</th>
                <th>Builty No</th>
                <th>Destination</th>
                <th>Crossing</th>
                <th>Consignor</th>
                <th>Consignee</th>
                <th>To Pay</th>
                <th>Paid</th>
                <th>Amount Collected</th>
                <th>Refund</th>
                <th>Mode of Collection</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className={`challan-table-row${row.isDirty ? ' pm-row-updated' : ''}`}>
                  <td className="text-center">{row.index}</td>
                  <td className="text-center">
                    {formatBuiltyDisplay(row.builty_no)}
                  </td>
                  <td className="text-center">{row.destination || '—'}</td>
                  <td>
                    {CX_NUMBER_REGEX.test(row.crossing || '') ? (
                      <span
                        style={crossingBadgeStyle}
                        title={`Builty is already part of crossing statement ${row.crossing}`}
                      >
                        {row.crossing}
                      </span>
                    ) : (
                      <select
                        value={row.crossing}
                        onChange={(e) => handleRowChange(row.id, 'crossing', e.target.value)}
                        className={`challan-table-input improved-input ${isLightMode ? 'light-mode' : 'dark-mode'}`}
                      >
                        <option value="NO">NO</option>
                        <option value="YES">YES</option>
                      </select>
                    )}
                  </td>
                  <td className="text-center">{row.consignor || '—'}</td>
                  <td className="text-center">{row.consignee || '—'}</td>
                  <td className="text-center">{row.to_pay ? formatNumericValue(row.to_pay) : '—'}</td>
                  <td className="text-center">{row.paid ? formatNumericValue(row.paid) : '—'}</td>
                  <td>
                    <input
                      type="text"
                      value={row.amount_collected}
                      onChange={(e) => handleRowChange(row.id, 'amount_collected', e.target.value)}
                      className={`challan-table-input improved-input ${isLightMode ? 'light-mode' : 'dark-mode'}`}
                    />
                  </td>
                  <td className="text-center">
                    {(() => {
                      const rowPaid = parseFloat(row.paid) || 0;
                      if (rowPaid > 0) return '-';
                      const rowToPay = parseFloat(row.to_pay) || 0;
                      const amountCollected = parseFloat(row.amount_collected) || 0;
                      return formatNumericValue(rowToPay - amountCollected);
                    })()}
                  </td>
                  <td>
                    <select
                      value={row.mode_of_collection}
                      onChange={(e) => handleRowChange(row.id, 'mode_of_collection', e.target.value)}
                      className={`challan-table-input improved-input ${isLightMode ? 'light-mode' : 'dark-mode'}`}
                    >
                      <option value="Cash">Cash</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="Other">Other</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {renderTotalsSection()}

        <div className="challan-add-more-container" style={{ overflowX: 'auto', marginTop: '25px'}}>
          <button
            type="button"
            onClick={handleAddPayments}
            disabled={loading}
            className="pm-button pm-primary-button"
          >
            {loading ? 'Saving...' : 'Save Payments'}
          </button>

          <button
            type="button"
            onClick={handlePrint}
            disabled={rows.filter(r => r.builty_no).length === 0}
            className="pm-button pm-print-button"
            style={{ backgroundColor: '#28a745', color: 'white' }}
          >
            Print
          </button>

          <button
            type="button"
            onClick={() => {
              setRows([]);
              setChallanFetched(false);
              setChallanSearchTerm('');
              setBuiltyFetched(false);
              setChallanTruckNo('');
              setFormattedChallanNo('');
              if (onChallanChange) onChallanChange(null);
            }}
            className="pm-button pm-secondary-button"
          >
            New Search
          </button>
        </div>
      </div>
    );
  };

  // ── Helper: main heading ──
  const getHeading = () => {
    if (activeTab === 'auto') return 'Payment Management';
    if (activeTab === 'view') return 'View Payment';
    if (activeTab === 'add') return builtyFetched ? 'Add Payment' : 'Add Payments';
    if (activeTab === 'update') return 'Update Payment';
    if (activeTab === 'delete') return 'Delete Payment';
    return 'Payment Management';
  };

  // ----- Main render -----
  return (
    <div>
      {activeTab === 'auto' && loading && (
        <div className="pm-container pm-light-mode" style={{ maxWidth: '1000px' }}>
          <div className="pm-loading">Determining payment mode...</div>
        </div>
      )}

      {activeTab === 'add' && (
        <>
          <PopupAlert
            message={alert.message}
            type={alert.type}
            duration={5000}
            onClose={hideAlert}
            isLightMode={isLightMode}
            position="top-right"
          />

          {!challanFetched && !builtyFetched && (
            <div>
              {/* Builty Search */}
              <div className={`invoice-search ${isLightMode ? 'light-mode' : 'dark-mode'}`}>
                <div className="invoice-search-text">Search Single Invoice:</div>

                <div
                  className={`invoice-search-form ${isLightMode ? 'light-mode' : 'dark-mode'}`}
                >
                  <input
                    type="text"
                    placeholder="Enter GR. Number"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    required
                    className={`invoice-search-input ${isLightMode ? 'light-mode' : 'dark-mode'}`}
                  />

                  <button
                    onClick={handleSearchInvoice}
                    className={`invoice-search-button ${isLightMode ? 'light-mode' : 'dark-mode'}`}
                  >
                    <IoSearch className="invoice-search-icon" />
                  </button>
                </div>
              </div>

              {/* Challan Search */}
              <div className={`invoice-search challan-search ${isLightMode ? "light-mode" : "dark-mode"}`}>
                <div className="invoice-search-text">Bulk Entry:</div>
                <form onSubmit={handleChallanSearch} className={`invoice-search-form challan-search-form ${isLightMode ? "light-mode" : "dark-mode"}`}>
                  <input
                    type="text"
                    placeholder="Enter Challan Number"
                    value={challanSearchTerm}
                    onChange={(e) => setChallanSearchTerm(e.target.value)}
                    required
                    className={`invoice-search-input ${isLightMode ? "light-mode" : "dark-mode"}`}
                  />
                  <select
                    value={challanSearchYear}
                    onChange={(e) => setChallanSearchYear(parseInt(e.target.value))}
                    className={`challan-search-select ${isLightMode ? "light-mode" : "dark-mode"}`}
                  >
                    {challanYears.map((y) => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                  <div
                    className={`invoice-search-input challan-search-preview ${isLightMode ? "light-mode" : "dark-mode"}`}
                    style={{ opacity: challanSearchTerm ? 1 : 0.6, borderRadius: '0px' }}
                  >
                    {challanSearchTerm ? formatChallanNo(challanSearchTerm, challanSearchYear) : "Preview"}
                  </div>
                  <button type="submit" className={`invoice-search-button challan-search-button ${isLightMode ? "light-mode" : "dark-mode"}`}>
                    <IoSearch className="invoice-search-icon" />
                  </button>
                </form>
              </div>
            </div>
          )}
        </>
      )}

      {activeTab !== 'auto' && (activeTab !== 'add' || challanFetched || builtyFetched) && (
        <div
          className={`pm-container ${isLightMode ? 'pm-light-mode' : 'pm-dark-mode'}`}
          style={{ maxWidth: activeTab === 'add' ? '1380px' : '1000px' }}
        >
          <PopupAlert
            message={alert.message}
            type={alert.type}
            duration={5000}
            onClose={hideAlert}
            isLightMode={isLightMode}
            position="top-right"
          />

          <div className="pm-header">
            <h1>{getHeading()}</h1>
          </div>

          <div className="pm-content">
            {activeTab === 'add' && challanFetched ? (
              renderAddTable()
            ) : (
              <>
                {/* Search section for single invoice */}
                <div className="pm-search-section">
                  <div className="pm-form-group">
                    <label htmlFor="invoiceNumber">Invoice Number (GR No.):</label>
                    <div className="pm-search-container">
                      <input
                        id="invoiceNumber"
                        type="text"
                        value={invoiceNumber}
                        onChange={(e) => setInvoiceNumber(e.target.value)}
                        placeholder="Enter GR Number (e.g., 15, 015, gr00015)"
                        className="pm-input"
                        disabled={loading}
                      />
                      <button
                        onClick={handleSearchInvoice}
                        disabled={loading || !invoiceNumber.trim()}
                        className="pm-button pm-primary-button"
                      >
                        {loading ? 'Searching...' : 'Search Invoice'}
                      </button>
                      <button
                        onClick={() => {
                          setInvoiceNumber('');
                          setInvoiceDetails(null);
                          setCrossingInput('NO');
                        }}
                        className="pm-button pm-secondary-button"
                      >
                        Clear
                      </button>
                    </div>
                    <small className="pm-input-hint">
                      You can enter: 15, 015, 0015, gr00015, etc. – all will search for GR00015
                    </small>
                  </div>
                </div>

                {loading && <div className="pm-loading">Loading invoice details...</div>}

                {invoiceDetails && (
                  <>
                    {renderInvoiceDetails()}

                    {activeTab === 'view' && !invoiceDetails.amountCollected && (
                      <div className="pm-info-message">No payment record exists for this invoice.</div>
                    )}

                    {(activeTab === 'add' || activeTab === 'update') && renderEditableSingleForm()}

                    {activeTab === 'delete' && (
                      <div className="pm-delete-section">
                        {invoiceDetails.amountCollected != null ? (
                          <>
                            <div className="pm-delete-actions">
                              {!deleteConfirm ? (
                                <button onClick={handleDeletePayment} className="pm-button pm-danger-button">
                                  Delete Payment Record
                                </button>
                              ) : (
                                <>
                                  <p className="pm-confirm-text">Are you sure you want to delete this payment record?</p>
                                  <div className="pm-confirm-actions">
                                    <button onClick={handleDeletePayment} disabled={loading} className="pm-button pm-danger-button">
                                      {loading ? 'Deleting...' : 'Yes, Delete'}
                                    </button>
                                    <button onClick={() => setDeleteConfirm(false)} className="pm-button pm-secondary-button">
                                      Cancel
                                    </button>
                                  </div>
                                </>
                              )}
                            </div>
                          </>
                        ) : (
                          <div className="pm-info-message">No payment record exists for this invoice.</div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default PaymentManagement;
