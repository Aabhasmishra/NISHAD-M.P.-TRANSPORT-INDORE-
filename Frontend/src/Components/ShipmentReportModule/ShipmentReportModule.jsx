import { useState, useEffect, useMemo } from 'react';
import ExcelJS from 'exceljs';
import BASE_URL from "../../config";
import { saveAs } from 'file-saver';

const ShipmentReportModule = ({ isLightMode, modeOfView }) => {
  const [records, setRecords] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [sortColumn, setSortColumn] = useState(null);
  const [sortDirection, setSortDirection] = useState('asc');

  // ── Determine mode ──────────────────────────────────────────────────────────
  const isPBR = modeOfView === 'PBR';
  const isBR  = modeOfView === 'BR';
  const isPPR = modeOfView === 'PPR';
  const isToday = modeOfView === 'TODAY';
  const isChallanReport = modeOfView === 'CHR';   // 👈 NEW

  // ── Challan Report state (only used in CHR mode) ────────────────────────────
  const firstOfMonth = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  };
  const todayISO = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  };

  const [challanReportFrom, setChallanReportFrom] = useState(firstOfMonth);
  const [challanReportTo, setChallanReportTo] = useState(todayISO);
  const [challanReportData, setChallanReportData] = useState(null);
  const [challanReportLoading, setChallanReportLoading] = useState(false);
  const [challanReportError, setChallanReportError] = useState('');
  const [challanSortColumn, setChallanSortColumn] = useState(null);
  const [challanSortDirection, setChallanSortDirection] = useState('asc');

  // ── Filter state (existing modes) ───────────────────────────────────────────
  const currentMonthValue = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  };

  const [selectedMonth, setSelectedMonth] = useState(currentMonthValue);
  const [previousMonth, setPreviousMonth] = useState(selectedMonth);
  const [isCustomRange, setIsCustomRange] = useState(false);
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // ── Fetch (existing modes — skip when in CHR mode) ──────────────────────────
  useEffect(() => {
    if (isChallanReport) return;
    const fetchRecords = async () => {
      setIsLoading(true);
      setError('');
      try {
        const response = await fetch(`${BASE_URL}/transport-records`);
        if (!response.ok) throw new Error('Failed to fetch data');
        const data = await response.json();
        console.log(data);
        let filtered = Array.isArray(data) ? data : [];

        if (isBR || isToday) {
          filtered = filtered;
        } else if (isPBR) {
          filtered = filtered.filter(rec => (parseFloat(rec.paid) || 0) !== 0);
        } else if (isPPR) {
          filtered = filtered.filter(rec => {
            const status = rec.payment_status || '';
            return status !== 'Paid' && status !== '';
          });
        } else {
          filtered = filtered.filter(rec => String(rec.challan_status).toUpperCase().trim() === 'NOT SHIPPED');
        }
        setRecords(filtered);
      } catch (err) {
        setError(err.message);
      } finally {
        setIsLoading(false);
      }
    };
    fetchRecords();
  }, [isPBR, isBR, isPPR, isToday, isChallanReport]);

  // ── Fetch (CHR mode only) ───────────────────────────────────────────────────
  useEffect(() => {
    if (!isChallanReport) return;
    if (!challanReportFrom || !challanReportTo) {
      setChallanReportData(null);
      setChallanReportError('');
      setChallanReportLoading(false);
      return;
    }
    if (challanReportFrom > challanReportTo) {
      setChallanReportError('"From" date cannot be later than "To" date');
      setChallanReportData(null);
      return;
    }
    const fetchChallanReport = async () => {
      setChallanReportLoading(true);
      setChallanReportError('');
      try {
        const res = await fetch(
          `${BASE_URL}/challan/report?from=${challanReportFrom}&to=${challanReportTo}`
        );
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to fetch challan report');
        }
        setChallanReportData(data);
      } catch (err) {
        setChallanReportError(err.message);
        setChallanReportData(null);
      } finally {
        setChallanReportLoading(false);
      }
    };
    fetchChallanReport();
  }, [isChallanReport, challanReportFrom, challanReportTo]);

  // ── Helpers ────────────────────────────────────────────────────────────────
  const display = (val) => (val !== undefined && val !== null ? val : '-');
  const formatBuilty = (b) => (b ? b.replace(/^GR0*/, '') : '');
  const getMonthYear = (dateStr) => {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return null;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };
  const formatDateDMY = (isoDate) => {
    if (!isoDate) return '';
    const [y, m, d] = isoDate.split('-');
    return `${d}-${m}-${y}`;
  };

  // ── Open payment component in new tab (existing) ────────────────────────────
  const handleBuiltyClick = (grNo) => {
    if (!grNo) return;
    const url = `${window.location.origin}${window.location.pathname}?component=PaymentManagement&gr=${encodeURIComponent(grNo)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  // ── Open challan in view mode in new tab (NEW) ──────────────────────────────
  const handleChallanClick = (fullChallanNo) => {
    if (!fullChallanNo) return;
    const url = `${window.location.origin}${window.location.pathname}?component=PaymentManagement&mode=add&challan=${encodeURIComponent(fullChallanNo)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  // ── Period options (existing modes) ─────────────────────────────────────────
  const availablePeriods = useMemo(() => {
    const periods = [];
    const now = new Date();

    if (isBR) {
      const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
      periods.push({
        value: `fy-${fyStartYear}`,
        label: `Current FY (1 Apr ${fyStartYear} – 31 Mar ${fyStartYear + 1})`,
        start: `${fyStartYear}-04-01`,
        end: `${fyStartYear + 1}-03-31`,
      });
      periods.push({
        value: `fy-${fyStartYear - 1}`,
        label: `Prior FY (1 Apr ${fyStartYear - 1} – 31 Mar ${fyStartYear})`,
        start: `${fyStartYear - 1}-04-01`,
        end: `${fyStartYear}-03-31`,
      });
    }

    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString(undefined, { year: 'numeric', month: 'long' });
      periods.push({ value, label });
    }

    if (isPBR || isPPR) {
      periods.push({ value: 'custom', label: 'Custom' });
    }
    return periods;
  }, [isPBR, isBR, isPPR]);

  const handlePeriodChange = (e) => {
    const value = e.target.value;
    setSelectedMonth(value);
    if (value === 'custom') {
      setIsCustomRange(true);
    } else {
      setIsCustomRange(false);
      setPreviousMonth(value);
      setCustomStartDate('');
      setCustomEndDate('');
    }
  };

  // ── Filter logic (existing modes) ───────────────────────────────────────────
  const filteredRecords = useMemo(() => {
    let base = records;

    if (isPPR) {
      base = records.filter(rec => {
        const status = rec.payment_status || '';
        return status !== 'Paid' && status !== '';
      });
    } else if (isToday) {
      const now = new Date();
      let start = new Date(now);
      start.setHours(7, 0, 0, 0);
      if (now < start) start.setDate(start.getDate() - 1);
      const end = new Date(now);
      base = records.filter(rec => {
        const d = new Date(rec.created_at);
        return !isNaN(d.getTime()) && d >= start && d <= end;
      });
    } else if (isPBR) {
      base = records.filter(rec => (parseFloat(rec.paid) || 0) !== 0);
    } else if (isBR) {
      base = records;
    } else {
      base = records.filter(rec => String(rec.challan_status).toUpperCase().trim() === 'NOT SHIPPED');
    }

    if (isToday || (!isPBR && !isBR && !isPPR)) return base;

    if ((isPBR || isPPR) && isCustomRange && customStartDate && customEndDate) {
      const start = new Date(customStartDate);
      const end = new Date(customEndDate);
      end.setHours(23, 59, 59, 999);
      return base.filter(rec => {
        const d = new Date(rec.date);
        return !isNaN(d.getTime()) && d >= start && d <= end;
      });
    }

    if ((isPBR || isPPR) && isCustomRange && !(customStartDate && customEndDate)) {
      return base.filter(rec => getMonthYear(rec.date) === previousMonth);
    }

    const active = selectedMonth;
    if (!active || active === 'custom') return base;

    if (isBR && active.startsWith('fy-')) {
      const fyOption = availablePeriods.find(p => p.value === active);
      if (fyOption?.start && fyOption?.end) {
        const start = new Date(fyOption.start);
        const end = new Date(fyOption.end);
        end.setHours(23, 59, 59, 999);
        return base.filter(rec => {
          const d = new Date(rec.date);
          return !isNaN(d.getTime()) && d >= start && d <= end;
        });
      }
    }

    return base.filter(rec => getMonthYear(rec.date) === active);
  }, [isPBR, isBR, isPPR, isToday, records, isCustomRange, customStartDate, customEndDate, selectedMonth, previousMonth, availablePeriods]);

  // ── Process records (existing modes) ────────────────────────────────────────
  const processedRecords = useMemo(() => {
    const source = filteredRecords;
    let processed = source.map((rec, idx) => {
      const units = rec.article_no?.split('|').reduce((s, v) => s + (parseInt(v, 10) || 0), 0) || 0;
      const weight = rec.actual_weight?.split('|').reduce((s, v) => s + (parseFloat(v) || 0), 0) || 0;
      const toPay = parseFloat(rec.to_pay) || 0;
      const paid = parseFloat(rec.paid) || 0;
      const rawDate = new Date(rec.date);
      const dateFormatted = isNaN(rawDate.getTime())
        ? display(rec.date)
        : `${String(rawDate.getDate()).padStart(2, '0')}-${String(rawDate.getMonth() + 1).padStart(2, '0')}-${rawDate.getFullYear()}`;

      return {
        gr_no: rec.gr_no,
        builtyDisplay: formatBuilty(rec.gr_no),
        date: dateFormatted,
        destination: rec.to_location || '',
        consignor: rec.consignor_name || '',
        consignee: rec.consignee_name || '',
        units,
        weight,
        goodType: rec.goods_type || '',
        toPay,
        paid,
        challanStatus: rec.challan_status || '',
        paymentStatus: rec.payment_status || '',
        amountCollected: parseFloat(rec.amount_collected) || 0,
        modeOfCollection: rec.mode_of_collection || '',
        crossingStatus: rec.crossing_status || '',
        rawDate: isNaN(rawDate.getTime()) ? null : rawDate,
        originalIndex: idx + 1,
      };
    });

    if (!sortColumn) return processed;
    return [...processed].sort((a, b) => {
      let valA, valB;
      switch (sortColumn) {
        case 'index': valA = a.originalIndex; valB = b.originalIndex; break;
        case 'builty_no': valA = a.gr_no; valB = b.gr_no; break;
        case 'date': valA = a.rawDate ? a.rawDate.getTime() : 0; valB = b.rawDate ? b.rawDate.getTime() : 0; break;
        case 'destination': valA = a.destination.toLowerCase(); valB = b.destination.toLowerCase(); break;
        case 'consignor': valA = a.consignor.toLowerCase(); valB = b.consignor.toLowerCase(); break;
        case 'consignee': valA = a.consignee.toLowerCase(); valB = b.consignee.toLowerCase(); break;
        case 'units': valA = a.units; valB = b.units; break;
        case 'weight': valA = a.weight; valB = b.weight; break;
        case 'good_type': valA = a.goodType.toLowerCase(); valB = b.goodType.toLowerCase(); break;
        case 'to_pay': valA = a.toPay; valB = b.toPay; break;
        case 'paid': valA = a.paid; valB = b.paid; break;
        case 'challan_status': valA = a.challanStatus.toLowerCase(); valB = b.challanStatus.toLowerCase(); break;
        case 'payment_status': valA = a.paymentStatus.toLowerCase(); valB = b.paymentStatus.toLowerCase(); break;
        case 'amount_collected': valA = a.amountCollected; valB = b.amountCollected; break;
        case 'mode_of_collection': valA = a.modeOfCollection.toLowerCase(); valB = b.modeOfCollection.toLowerCase(); break;
        case 'crossing_status': valA = a.crossingStatus.toLowerCase(); valB = b.crossingStatus.toLowerCase(); break;
        default: return 0;
      }
      if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }, [filteredRecords, sortColumn, sortDirection]);

  // ── Totals (existing modes) ─────────────────────────────────────────────────
  const totals = useMemo(() => {
    return processedRecords.reduce(
      (acc, rec) => {
        acc.weight += rec.weight || 0;
        acc.units += rec.units || 0;
        acc.toPay += rec.toPay || 0;
        acc.paid += rec.paid || 0;
        acc.amountCollected += rec.amountCollected || 0;
        return acc;
      },
      { weight: 0, units: 0, toPay: 0, paid: 0, amountCollected: 0 }
    );
  }, [processedRecords]);

  // ── Challan report rows (sorted) — NEW ──────────────────────────────────────
  const challanReportRows = useMemo(() => {
    if (!challanReportData?.challans) return [];
    const rows = challanReportData.challans.map((ch, idx) => ({
      ...ch,
      originalIndex: idx + 1,
    }));
    if (!challanSortColumn) return rows;
    return [...rows].sort((a, b) => {
      let valA, valB;
      switch (challanSortColumn) {
        case 'index': valA = a.originalIndex; valB = b.originalIndex; break;
        case 'challan_no': valA = a.challan_no; valB = b.challan_no; break;
        case 'destination': valA = (a.destination || '').toLowerCase(); valB = (b.destination || '').toLowerCase(); break;
        case 'total_builty': valA = a.total_builty; valB = b.total_builty; break;
        case 'crossing_count': valA = a.crossing_count; valB = b.crossing_count; break;
        case 'to_pay': valA = a.to_pay; valB = b.to_pay; break;
        case 'paid': valA = a.paid; valB = b.paid; break;
        case 'amount_collected': valA = a.amount_collected; valB = b.amount_collected; break;
        case 'refund': valA = a.refund; valB = b.refund; break;
        default: return 0;
      }
      if (valA < valB) return challanSortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return challanSortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }, [challanReportData, challanSortColumn, challanSortDirection]);

  // ── Sort handlers ──────────────────────────────────────────────────────────
  const handleSort = (column) => {
    if (sortColumn === column) setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    else { setSortColumn(column); setSortDirection('asc'); }
  };

  const handleChallanSort = (column) => {
    if (challanSortColumn === column) setChallanSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    else { setChallanSortColumn(column); setChallanSortDirection('asc'); }
  };

  const SortButtons = ({ column }) => {
    const isActive = sortColumn === column;
    if (!isActive) return null;
    return (
      <span
        style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          marginLeft: '6px', width: '18px', height: '18px', borderRadius: '50%',
          transition: 'all 0.2s ease', fontSize: '11px',
          fontWeight: 'bold', userSelect: 'none',
          backgroundColor: isLightMode ? '#4a90e2' : '#63b3ed',
          color: '#ffffff',
          opacity: 1,
        }}
        title="Sort"
      >
        {sortDirection === 'asc' ? '▲' : '▼'}
      </span>
    );
  };

  const ChallanSortButtons = ({ column }) => {
    const isActive = challanSortColumn === column;
    if (!isActive) return null;
    return (
      <span
        style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          marginLeft: '6px', width: '18px', height: '18px', borderRadius: '50%',
          transition: 'all 0.2s ease', fontSize: '11px',
          fontWeight: 'bold', userSelect: 'none',
          backgroundColor: isLightMode ? '#4a90e2' : '#63b3ed',
          color: '#ffffff',
          opacity: 1,
        }}
        title="Sort"
      >
        {challanSortDirection === 'asc' ? '▲' : '▼'}
      </span>
    );
  };

  // ── Excel download (existing modes, unchanged) ──────────────────────────────
  const downloadExcel = async () => {
    // BR mode: fetch challan dates now so we can append a "Challan Date" column
    let challanDateMap = {};
    if (isBR) {
      try {
        const res = await fetch(`${BASE_URL}/challan`);
        if (res.ok) {
          const allChallans = await res.json();
          if (Array.isArray(allChallans)) {
            allChallans.forEach((c) => {
              if (c.challan_no && c.date) {
                challanDateMap[c.challan_no] = c.date;
              }
            });
          }
        }
      } catch (e) {
        console.error('Failed to fetch challan dates for BR export:', e);
      }
    }

    const workbook = new ExcelJS.Workbook();
    let sheetName;
    if (isBR) sheetName = 'Booking Register';
    else if (isPBR) sheetName = 'Paid Builty Report';
    else if (isPPR) sheetName = 'Payment Status Report';
    else if (isToday) sheetName = "Today's Booking";
    else sheetName = 'Outstanding Report';
    const worksheet = workbook.addWorksheet(sheetName, { views: [{ showGridLines: false }] });

    const parseSafeNumber = (val) => {
      const num = Number(val);
      return val !== '' && val !== '-' && val !== null && !isNaN(num) ? num : val;
    };

    let titleText;
    if (isBR) titleText = 'Booking Register';
    else if (isPBR) titleText = 'Paid Builty Report';
    else if (isPPR) titleText = 'Payment Status Report';
    else if (isToday) titleText = "Today's Booking";
    else titleText = 'Outstanding Shipment Report';

    // BR has 13 columns (Challan Date added), PPR has 13 columns (Mode added), others 11
    const colCount = isBR ? 13 : isPPR ? 13 : 11;
    const mergeEnd = String.fromCharCode(64 + colCount) + '1';
    worksheet.mergeCells(`A1:${mergeEnd}`);
    const titleCell = worksheet.getCell('A1');
    titleCell.value = titleText;
    titleCell.font = { name: 'Segoe UI', size: 18, bold: true, color: { argb: 'FFFFFFFF' } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isBR ? 'FF0F766E' : isPPR ? 'FF8B5CF6' : isToday ? 'FFD97706' : 'FF4F46E5' } };
    worksheet.getRow(1).height = 40;

    let headers;
    if (isBR) headers = ['Index', 'Builty No', 'Date', 'Station', 'Consignor', 'Consignee', 'Goods Type', 'Total Qty', 'Weight', 'To Pay', 'Paid', 'Challan Status', 'Challan Date'];
    else if (isToday) headers = ['Index', 'Builty No', 'Date', 'Station', 'Consignor', 'Consignee', 'Total Qty', 'Weight', 'To Pay', 'Paid', 'Challan Status'];
    else if (isPBR) headers = ['Index', 'Builty No', 'Date', 'Destination', 'Consignor', 'Consignee', 'Units', 'Weight', 'Good Type', 'Paid', 'Shipment'];
    else if (isPPR) headers = ['Index', 'Builty No', 'Date', 'Destination', 'Consignor', 'Consignee', 'To Pay', 'Paid', 'Shipment', 'Collected', 'Mode', 'Crossing', 'Payment Status'];
    else headers = ['Index', 'Builty No', 'Date', 'Destination', 'Consignor', 'Consignee', 'Units', 'Weight', 'Good Type', 'To Pay', 'Paid'];

    const dataRows = processedRecords.map((rec, idx) => {
      if (isBR) {
        const statusStr = String(rec.challanStatus || '').trim();
        let challanDateCell = '-';
        if (statusStr && statusStr.toUpperCase() !== 'NOT SHIPPED') {
          const challanNo = statusStr.split(' - ')[0].trim();
          const rawChallanDate = challanDateMap[challanNo];
          if (rawChallanDate) {
            challanDateCell = /^\d{4}-\d{2}-\d{2}$/.test(rawChallanDate)
              ? formatDateDMY(rawChallanDate)
              : rawChallanDate;
          }
        }
        return [idx + 1, parseSafeNumber(rec.builtyDisplay), rec.date, display(rec.destination), display(rec.consignor), display(rec.consignee), display(rec.goodType), parseSafeNumber(rec.units) || '-', parseSafeNumber(rec.weight) || '-', parseSafeNumber(rec.toPay) || '-', parseSafeNumber(rec.paid) || '-', display(rec.challanStatus), challanDateCell];
      }
      if (isToday) return [idx + 1, parseSafeNumber(rec.builtyDisplay), rec.date, display(rec.destination), display(rec.consignor), display(rec.consignee), parseSafeNumber(rec.units) || '-', parseSafeNumber(rec.weight) || '-', parseSafeNumber(rec.toPay) || '-', parseSafeNumber(rec.paid) || '-', display(rec.challanStatus)];
      if (isPBR) return [idx + 1, parseSafeNumber(rec.builtyDisplay), rec.date, display(rec.destination), display(rec.consignor), display(rec.consignee), parseSafeNumber(rec.units) || '-', parseSafeNumber(rec.weight) || '-', display(rec.goodType), parseSafeNumber(rec.paid) || '-', display(rec.challanStatus)];
      if (isPPR) return [idx + 1, parseSafeNumber(rec.builtyDisplay), rec.date, display(rec.destination), display(rec.consignor), display(rec.consignee), parseSafeNumber(rec.toPay) || '-', parseSafeNumber(rec.paid) || '-', display(rec.challanStatus), parseSafeNumber(rec.amountCollected) || '-', display(rec.modeOfCollection), display(rec.crossingStatus), display(rec.paymentStatus)];
      return [idx + 1, parseSafeNumber(rec.builtyDisplay), rec.date, display(rec.destination), display(rec.consignor), display(rec.consignee), parseSafeNumber(rec.units) || '-', parseSafeNumber(rec.weight) || '-', display(rec.goodType), parseSafeNumber(rec.toPay) || '-', parseSafeNumber(rec.paid) || '-'];
    });

    worksheet.addTable({
      name: 'ReportTable', ref: 'A2', headerRow: true, totalsRow: false,
      style: { theme: null, showRowStripes: false },
      columns: headers.map(h => ({ name: h })),
      rows: dataRows,
    });

    const borderThin = { style: 'thin', color: { argb: 'FFD1D5DB' } };
    const borderMedium = { style: 'medium', color: { argb: 'FF9CA3AF' } };

    const headerRow = worksheet.getRow(2);
    headerRow.height = 30;
    headerRow.eachCell((cell, colNumber) => {
      cell.font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF374151' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = { top: borderMedium, bottom: borderThin, left: colNumber === 1 ? borderMedium : borderThin, right: colNumber === colCount ? borderMedium : borderThin };
    });

    const lastDataRow = 2 + dataRows.length;
    for (let r = 3; r <= lastDataRow; r++) {
      const row = worksheet.getRow(r);
      row.height = 24;
      const isEvenRow = r % 2 === 0;
      const rowColor = isEvenRow ? 'FFF9FAFB' : 'FFFFFFFF';
      row.eachCell((cell, colNumber) => {
        cell.font = { name: 'Segoe UI', size: 11, color: { argb: 'FF374151' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowColor } };
        cell.border = { top: borderThin, bottom: borderThin, left: colNumber === 1 ? borderMedium : borderThin, right: colNumber === colCount ? borderMedium : borderThin };
        if (isBR) {
          if ([4, 5, 6, 7].includes(colNumber)) cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true, indent: 1 };
          else if ([8, 9, 10, 11].includes(colNumber)) cell.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
          else cell.alignment = { vertical: 'middle', horizontal: 'center' };
        } else if (isToday) {
          if ([4, 5, 6].includes(colNumber)) cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true, indent: 1 };
          else if ([7, 8, 9, 10].includes(colNumber)) cell.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
          else cell.alignment = { vertical: 'middle', horizontal: 'center' };
        } else if (isPBR) {
          if ([4, 5, 6, 9].includes(colNumber)) cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true, indent: 1 };
          else if ([2, 7, 8, 10, 11].includes(colNumber)) cell.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
          else cell.alignment = { vertical: 'middle', horizontal: 'center' };
        } else if (isPPR) {
          if ([4, 5, 6, 13].includes(colNumber)) cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true, indent: 1 };
          else if ([2, 7, 8, 10].includes(colNumber)) cell.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
          else cell.alignment = { vertical: 'middle', horizontal: 'center' };
        } else {
          if ([4, 5, 6, 9].includes(colNumber)) cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true, indent: 1 };
          else if ([2, 7, 8, 10, 11].includes(colNumber)) cell.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
          else cell.alignment = { vertical: 'middle', horizontal: 'center' };
        }
      });
    }

    const totalsRowNumber = lastDataRow + 1;
    let totalsValues;
    if (isBR) totalsValues = ['Total', '', '', '', '', '', '', parseSafeNumber(totals.units), parseSafeNumber(totals.weight), parseSafeNumber(totals.toPay), parseSafeNumber(totals.paid), '', ''];
    else if (isToday) totalsValues = ['Total', '', '', '', '', '', parseSafeNumber(totals.units), parseSafeNumber(totals.weight), parseSafeNumber(totals.toPay), parseSafeNumber(totals.paid), ''];
    else if (isPBR) totalsValues = ['Total', '', '', '', '', '', parseSafeNumber(totals.units), parseSafeNumber(totals.weight), '', parseSafeNumber(totals.paid), ''];
    else if (isPPR) totalsValues = ['Total', '', '', '', '', '', parseSafeNumber(totals.toPay), parseSafeNumber(totals.paid), '', parseSafeNumber(totals.amountCollected), '', '', ''];
    else totalsValues = ['Total', '', '', '', '', '', parseSafeNumber(totals.units), parseSafeNumber(totals.weight), '', parseSafeNumber(totals.toPay), parseSafeNumber(totals.paid)];

    const totalsRow = worksheet.getRow(totalsRowNumber);
    totalsRow.height = 28;
    totalsValues.forEach((val, colIdx) => {
      const colNumber = colIdx + 1;
      const cell = totalsRow.getCell(colNumber);
      cell.value = val;
      cell.font = { name: 'Segoe UI', size: 12, bold: true, color: { argb: 'FF111827' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } };
      cell.border = { top: { style: 'medium', color: { argb: 'FF9CA3AF' } }, bottom: borderMedium, left: colNumber === 1 ? borderMedium : borderThin, right: colNumber === colCount ? borderMedium : borderThin };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });

    let widths;
    if (isBR) widths = [8, 14, 14, 22, 30, 30, 18, 10, 12, 14, 14, 24, 16];
    else if (isToday) widths = [8, 14, 14, 22, 30, 30, 10, 12, 14, 14, 24];
    else if (isPBR) widths = [8, 14, 14, 20, 30, 30, 10, 12, 18, 14, 18];
    else if (isPPR) widths = [8, 14, 14, 20, 30, 30, 14, 14, 18, 16, 14, 14, 18];
    else widths = [8, 14, 14, 20, 30, 30, 10, 12, 18, 14, 14];
    worksheet.columns = widths.map(w => ({ width: w }));

    const buffer = await workbook.xlsx.writeBuffer();
    const now = new Date();
    const formattedDate = `${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()}`;
    let fileName;
    if (isBR) fileName = `Booking_Register_${formattedDate}.xlsx`;
    else if (isPBR) fileName = `Paid_Builty_Report_${formattedDate}.xlsx`;
    else if (isPPR) fileName = `Payment_Status_Report_${formattedDate}.xlsx`;
    else if (isToday) fileName = `Todays_Booking_${formattedDate}.xlsx`;
    else fileName = `Outstanding_Shipment_Report_${formattedDate}.xlsx`;
    saveAs(new Blob([buffer]), fileName);
  };

  // ── Excel download for Challan Report — NEW ─────────────────────────────────
  const downloadChallanReportExcel = async () => {
    if (!challanReportData?.challans) return;
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Challan Report', { views: [{ showGridLines: false }] });

    const parseSafeNumber = (val) => {
      const num = Number(val);
      return val !== '' && val !== '-' && val !== null && !isNaN(num) ? num : val;
    };

    const headers = ['Index', 'Challan No', 'Destination', 'Total Builty', 'Crossing', 'To Pay', 'Paid', 'Amount Collected', 'Refund'];
    const colCount = headers.length;

    worksheet.mergeCells(`A1:${String.fromCharCode(64 + colCount)}1`);
    const titleCell = worksheet.getCell('A1');
    titleCell.value = `Challan Report  (${formatDateDMY(challanReportFrom)}  →  ${formatDateDMY(challanReportTo)})`;
    titleCell.font = { name: 'Segoe UI', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0EA5E9' } };
    worksheet.getRow(1).height = 40;

    const dataRows = challanReportRows.map((rec, idx) => [
      idx + 1,
      parseSafeNumber(rec.challan_no_short) || rec.challan_no_short,
      display(rec.destination),
      parseSafeNumber(rec.total_builty) || 0,
      parseSafeNumber(rec.crossing_count) || 0,
      parseSafeNumber(rec.to_pay) || 0,
      parseSafeNumber(rec.paid) || 0,
      parseSafeNumber(rec.amount_collected) || 0,
      parseSafeNumber(rec.refund) || 0,
    ]);

    worksheet.addTable({
      name: 'ChallanReportTable', ref: 'A2', headerRow: true, totalsRow: false,
      style: { theme: null, showRowStripes: false },
      columns: headers.map(h => ({ name: h })),
      rows: dataRows,
    });

    const borderThin = { style: 'thin', color: { argb: 'FFD1D5DB' } };
    const borderMedium = { style: 'medium', color: { argb: 'FF9CA3AF' } };

    const headerRow = worksheet.getRow(2);
    headerRow.height = 30;
    headerRow.eachCell((cell, colNumber) => {
      cell.font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF374151' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = { top: borderMedium, bottom: borderThin, left: colNumber === 1 ? borderMedium : borderThin, right: colNumber === colCount ? borderMedium : borderThin };
    });

    const lastDataRow = 2 + dataRows.length;
    for (let r = 3; r <= lastDataRow; r++) {
      const row = worksheet.getRow(r);
      row.height = 24;
      const isEvenRow = r % 2 === 0;
      const rowColor = isEvenRow ? 'FFF9FAFB' : 'FFFFFFFF';
      row.eachCell((cell, colNumber) => {
        cell.font = { name: 'Segoe UI', size: 11, color: { argb: 'FF374151' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowColor } };
        cell.border = { top: borderThin, bottom: borderThin, left: colNumber === 1 ? borderMedium : borderThin, right: colNumber === colCount ? borderMedium : borderThin };
        if ([4, 5, 6, 7, 8, 9].includes(colNumber)) cell.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
        else cell.alignment = { vertical: 'middle', horizontal: 'center' };
      });
    }

    const totalsRowNumber = lastDataRow + 1;
    const t = challanReportData.totals || {};
    const totalsValues = [
      'Total', '', '',
      parseSafeNumber(t.total_builty) || 0,
      parseSafeNumber(t.crossing_count) || 0,
      parseSafeNumber(t.to_pay) || 0,
      parseSafeNumber(t.paid) || 0,
      parseSafeNumber(t.amount_collected) || 0,
      parseSafeNumber(t.refund) || 0,
    ];

    const totalsRow = worksheet.getRow(totalsRowNumber);
    totalsRow.height = 28;
    totalsValues.forEach((val, colIdx) => {
      const colNumber = colIdx + 1;
      const cell = totalsRow.getCell(colNumber);
      cell.value = val;
      cell.font = { name: 'Segoe UI', size: 12, bold: true, color: { argb: 'FF111827' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } };
      cell.border = { top: { style: 'medium', color: { argb: 'FF9CA3AF' } }, bottom: borderMedium, left: colNumber === 1 ? borderMedium : borderThin, right: colNumber === colCount ? borderMedium : borderThin };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });

    worksheet.columns = [8, 14, 22, 14, 12, 14, 14, 18, 14].map(w => ({ width: w }));

    const buffer = await workbook.xlsx.writeBuffer();
    saveAs(new Blob([buffer]), `Challan_Report_${formatDateDMY(challanReportFrom)}_to_${formatDateDMY(challanReportTo)}.xlsx`);
  };

  // ── Table headers (existing modes) ─────────────────────────────────────────
  const tableHeaders = (() => {
    if (isBR) return [
      ['Index', 'index'], ['Builty No', 'builty_no'], ['Date', 'date'],
      ['Station', 'destination'], ['Consignor', 'consignor'], ['Consignee', 'consignee'],
      ['Goods Type', 'good_type'],
      ['Total Qty', 'units'], ['Weight', 'weight'], ['To Pay', 'to_pay'], ['Paid', 'paid'],
      ['Challan Status', 'challan_status'],
    ];
    if (isToday) return [
      ['Index', 'index'], ['Builty No', 'builty_no'], ['Date', 'date'],
      ['Station', 'destination'], ['Consignor', 'consignor'], ['Consignee', 'consignee'],
      ['Total Qty', 'units'], ['Weight', 'weight'], ['To Pay', 'to_pay'], ['Paid', 'paid'],
      ['Challan Status', 'challan_status'],
    ];
    if (isPBR) return [
      ['Index', 'index'], ['Builty No', 'builty_no'], ['Date', 'date'],
      ['Destination', 'destination'], ['Consignor', 'consignor'], ['Consignee', 'consignee'],
      ['Units', 'units'], ['Weight', 'weight'], ['Good Type', 'good_type'],
      ['Paid', 'paid'], ['Shipment', 'challan_status'],
    ];
    if (isPPR) return [
      ['Index', 'index'], ['Builty No', 'builty_no'], ['Date', 'date'],
      ['Destination', 'destination'], ['Consignor', 'consignor'], ['Consignee', 'consignee'],
      ['To Pay', 'to_pay'], ['Paid', 'paid'], ['Shipment', 'challan_status'],
      ['Collected', 'amount_collected'], ['Mode', 'mode_of_collection'], ['Crossing', 'crossing_status'], ['Payment Status', 'payment_status'],
    ];
    return [
      ['Index', 'index'], ['Builty No', 'builty_no'], ['Date', 'date'],
      ['Destination', 'destination'], ['Consignor', 'consignor'], ['Consignee', 'consignee'],
      ['Units', 'units'], ['Weight', 'weight'], ['Good Type', 'good_type'],
      ['To Pay', 'to_pay'], ['Paid', 'paid'],
    ];
  })();

  // ── Challan Report table headers — NEW ─────────────────────────────────────
  const challanTableHeaders = [
    ['Index', 'index'],
    ['Challan No', 'challan_no'],
    ['Destination', 'destination'],
    ['Total Builty', 'total_builty'],
    ['Crossing', 'crossing_count'],
    ['To Pay', 'to_pay'],
    ['Paid', 'paid'],
    ['Amount Collected', 'amount_collected'],
    ['Refund', 'refund'],
  ];

  // ── Active filter label (existing modes) ───────────────────────────────────
  const activeFilterLabel = useMemo(() => {
    if (isToday) {
      const now = new Date();
      let start = new Date(now);
      start.setHours(7, 0, 0, 0);
      if (now < start) start.setDate(start.getDate() - 1);
      const fmt = (d) => `${String(d.getDate()).padStart(2,'0')}-${String(d.getMonth()+1).padStart(2,'0')}-${d.getFullYear()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
      return `Today: ${fmt(start)} → ${fmt(now)}`;
    }
    if (!isPBR && !isBR && !isPPR) return null;
    if ((isPBR || isPPR) && isCustomRange && customStartDate && customEndDate) {
      return `${customStartDate} → ${customEndDate}`;
    }
    const found = availablePeriods.find(p => p.value === selectedMonth);
    return found ? found.label : selectedMonth;
  }, [isToday, isPBR, isBR, isPPR, isCustomRange, customStartDate, customEndDate, selectedMonth, availablePeriods]);

  // ── Render ──────────────────────────────────────────────────────────────────
  const showFilter = (isPBR || isBR || isPPR) && !isToday;

  const getColumnStyle = (key) => {
    const longColumns = ['consignor', 'consignee', 'challan_status', 'payment_status', 'good_type'];
    if (longColumns.includes(key)) {
      const maxWidth = key === 'challan_status' && isPPR ? '120px' : '200px';
      return { fontSize: '13px', padding: '10px 8px', maxWidth, wordBreak: 'break-word', whiteSpace: 'normal' };
    }
    if (key === 'date') return { fontSize: '13.5px', padding: '14px 6px', width: '100px' };
    return { fontSize: '13.5px', padding: '14px 12px' };
  };

  const getPaymentStatusClass = (status) => {
    if (status === 'Paid') return 'pm-status-paid';
    if (status === 'Pending') return 'pm-status-pending';
    if (status === 'Paid-D-' || status === 'Paid-D+') return 'pm-status-partial';
    return '';
  };

  const builtyButtonStyle = {
    display: 'inline-block', padding: '4px 12px', borderRadius: '20px',
    fontWeight: '700', fontSize: '13px',
    backgroundColor: isLightMode ? '#e0e7ff' : '#1e1b4b',
    color: isLightMode ? '#4338ca' : '#818cf8',
    border: `1px solid ${isLightMode ? '#a5b4fc' : '#3730a3'}`,
    cursor: 'pointer', transition: 'all 0.2s ease',
    fontFamily: 'inherit', lineHeight: '1.4',
    boxShadow: '0 1px 3px rgba(0,0,0,0.08)', whiteSpace: 'nowrap',
  };

  // Green pill so it's visually distinct from the blue builty button
  const challanButtonStyle = {
    display: 'inline-block', padding: '4px 12px', borderRadius: '20px',
    fontWeight: '700', fontSize: '14px',
    backgroundColor: isLightMode ? '#dcfce7' : '#052e16',
    color: isLightMode ? '#15803d' : '#4ade80',
    border: `1px solid ${isLightMode ? '#86efac' : '#166534'}`,
    cursor: 'pointer', transition: 'all 0.2s ease',
    fontFamily: 'inherit', lineHeight: '1.4',
    boxShadow: '0 1px 3px rgba(0,0,0,0.08)', whiteSpace: 'nowrap',
  };

  // Unified loading/error flags used by the render below
  const tableLoading = isChallanReport ? challanReportLoading : isLoading;
  const tableError = isChallanReport ? challanReportError : error;
  const recordsCount = isChallanReport
    ? (challanReportData?.challanCount || 0)
    : processedRecords.length;

  const titleText = isBR ? 'Booking Register'
    : isPBR ? 'Paid Builty Report'
    : isPPR ? 'Payment Status Report'
    : isToday ? "Today's Booking"
    : isChallanReport ? 'Challan Report'
    : 'Outstanding Shipment Report';

  return (
    <div className={`challan-main-container ${isLightMode ? 'light-mode' : 'dark-mode'}`} style={{ maxWidth: '1350px', paddingTop: '10px' }}>
      {/* ── Sticky Top Bar ── */}
      <div
        style={{
          position: 'sticky', top: 0, zIndex: 20,
          backgroundColor: isLightMode ? '#ffffff' : '#2d3748',
          padding: '0.75rem 0', marginBottom: '1rem',
          borderBottom: isLightMode ? '1px solid #e2e8f0' : '1px solid #4a5568',
          display: 'flex', justifyContent: 'space-between',
          alignItems: 'center', flexWrap: 'wrap', gap: '1rem',
        }}
      >
        <h2 className={`challan-title ${isLightMode ? 'light-mode' : 'dark-mode'}`} style={{ margin: 0 }}>
          {titleText}
        </h2>

        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <span
            style={{
              display: 'inline-block', padding: '4px 14px', borderRadius: '20px',
              fontWeight: '700', fontSize: '14px',
              backgroundColor: isLightMode ? '#e0e7ff' : '#1e1b4b',
              color: isLightMode ? '#4338ca' : '#818cf8',
              whiteSpace: 'nowrap',
            }}
          >
            Records: {recordsCount}
          </span>

          {/* CHR: From / To dates always visible */}
          {isChallanReport && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <input
                  type="date"
                  value={challanReportFrom}
                  onChange={(e) => setChallanReportFrom(e.target.value)}
                  className={`challan-form-input improved-input ${isLightMode ? 'light-mode' : 'dark-mode'}`}
                />
                <span>to</span>
                <input
                  type="date"
                  value={challanReportTo}
                  onChange={(e) => setChallanReportTo(e.target.value)}
                  className={`challan-form-input improved-input ${isLightMode ? 'light-mode' : 'dark-mode'}`}
                />
              </div>
            </>
          )}

          {showFilter && (
            <div className="challan-form-group" style={{ marginBottom: 0, width: 'auto' }}>
              <label className={`challan-form-label ${isLightMode ? 'light-mode' : 'dark-mode'}`}>
                {isBR ? 'Select Period:' : 'Select Month:'}
              </label>
              <select
                value={selectedMonth}
                onChange={handlePeriodChange}
                className={`challan-form-input improved-input ${isLightMode ? 'light-mode' : 'dark-mode'}`}
                style={{ width: '151px', paddingRight: '15px' }}
              >
                {availablePeriods.map((period) => (
                  <option key={period.value} value={period.value}>{period.label}</option>
                ))}
              </select>
            </div>
          )}

          {(isPBR || isPPR) && isCustomRange && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <input
                type="date" value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className={`challan-form-input improved-input ${isLightMode ? 'light-mode' : 'dark-mode'}`}
                style={{ width: '150px' }}
              />
              <span>to</span>
              <input
                type="date" value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className={`challan-form-input improved-input ${isLightMode ? 'light-mode' : 'dark-mode'}`}
                style={{ width: '150px' }}
              />
            </div>
          )}

          <button
            onClick={isChallanReport ? downloadChallanReportExcel : downloadExcel}
            style={{
              backgroundColor: isLightMode ? '#38a169' : '#48bb78',
              color: '#fff', border: 'none',
              padding: '10px 18px', borderRadius: '6px',
              cursor: 'pointer', fontWeight: '600', fontSize: '14px',
              transition: '0.2s ease', boxShadow: '0 2px 6px rgba(0,0,0,0.15)',
            }}
          >
            Download Excel
          </button>
        </div>
      </div>

      {tableLoading && (
        <div className="challan-loading-overlay">
          <div className={`challan-loading-spinner ${isLightMode ? 'light-mode' : 'dark-mode'}`}></div>
        </div>
      )}

      {tableError && (
        <div className={`challan-form-value ${isLightMode ? 'light-mode' : 'dark-mode'}`} style={{ color: 'red', marginBottom: '1rem' }}>
          Error: {tableError}
        </div>
      )}

      {!tableLoading && !tableError && (
        isChallanReport ? (
          // ─── CHALLAN REPORT TABLE ─────────────────────────────────────────
          <div className="challan-table-container" style={{ marginBottom: '0', overflowX: 'auto' }}>
            <table className={`challan-table ${isLightMode ? 'light-mode' : 'dark-mode'}`} style={{ minWidth: '100%' }}>
              <thead>
                <tr className={`challan-table-header ${isLightMode ? 'light-mode' : 'dark-mode'}`}>
                  {challanTableHeaders.map(([label, key]) => (
                    <th
                      key={key}
                      onClick={key !== 'index' ? () => handleChallanSort(key) : undefined}
                      style={{
                        fontWeight: '700', letterSpacing: '0.2px',
                        background: isLightMode ? '#f8fafc' : '#3c4657',
                        color: isLightMode ? '#2d3748' : '#f7fafc',
                        borderBottom: isLightMode ? '2px solid #dbe4f0' : '2px solid #4a5568',
                        transition: 'all 0.2s ease', whiteSpace: 'nowrap',
                        fontSize: '14.5px', padding: '14px 12px',
                        cursor: key !== 'index' ? 'pointer' : 'default',
                        userSelect: 'none',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                        <span>{label}</span>
                        {key !== 'index' && <ChallanSortButtons column={key} />}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {challanReportRows.length === 0 ? (
                  <tr className={`challan-table-row ${isLightMode ? 'light-mode' : 'dark-mode'}`}>
                    <td colSpan={9} className="text-center">No challans found for the selected date range.</td>
                  </tr>
                ) : (
                  challanReportRows.map((rec, idx) => (
                    <tr key={rec.challan_no} className={`challan-table-row ${isLightMode ? 'light-mode' : 'dark-mode'}`}>
                      <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{idx + 1}</td>

                      <td className="text-center" style={{ padding: '8px 6px', width: '110px' }}>
                        <button
                          type="button"
                          onClick={() => handleChallanClick(rec.challan_no)}
                          title={`Open challan ${rec.challan_no} in view mode (opens in new tab)`}
                          style={challanButtonStyle}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.transform = 'translateY(-1px)';
                            e.currentTarget.style.boxShadow = '0 3px 8px rgba(21,128,61,0.25)';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.transform = 'translateY(0)';
                            e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,0.08)';
                          }}
                        >
                          {rec.challan_no_short}
                        </button>
                      </td>

                      <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>
                        {display(rec.destination)}
                      </td>
                      <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>
                        {rec.total_builty}
                      </td>
                      <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>
                        {rec.crossing_count}
                      </td>
                      <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>
                        {rec.to_pay || '-'}
                      </td>
                      <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>
                        {rec.paid || '-'}
                      </td>
                      <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>
                        {rec.amount_collected || '-'}
                      </td>
                      <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>
                        {rec.refund || '-'}
                      </td>
                    </tr>
                  ))
                )}

                {challanReportRows.length > 0 && challanReportData?.totals && (
                  <tr className={`challan-table-total-row ${isLightMode ? 'light-mode' : 'dark-mode'}`}>
                    <td className="text-center" style={{ fontWeight: 'bold' }}>Total</td>
                    <td></td>
                    <td></td>
                    <td className="text-center" style={{ fontWeight: 'bold' }}>{challanReportData.totals.total_builty}</td>
                    <td className="text-center" style={{ fontWeight: 'bold' }}>{challanReportData.totals.crossing_count}</td>
                    <td className="text-center" style={{ fontWeight: 'bold' }}>{challanReportData.totals.to_pay}</td>
                    <td className="text-center" style={{ fontWeight: 'bold' }}>{challanReportData.totals.paid}</td>
                    <td className="text-center" style={{ fontWeight: 'bold' }}>{challanReportData.totals.amount_collected}</td>
                    <td className="text-center" style={{ fontWeight: 'bold' }}>{challanReportData.totals.refund}</td>
                  </tr>
                )}
              </tbody>
            </table>

            {challanReportRows.length > 0 && (
              <div className={`challan-table-total-row ${isLightMode ? 'light-mode' : 'dark-mode'}`} style={{ fontWeight: 'inherit', marginTop: '10px', marginBottom: '15px', display: 'flex', justifyContent: 'start', padding: '10px' }}>
                <b style={{ marginRight: '4px', marginLeft: '4px' }}>Note:</b>
                Challans created between <b>&nbsp;{formatDateDMY(challanReportFrom)}&nbsp;</b> and <b>&nbsp;{formatDateDMY(challanReportTo)}&nbsp;</b>. Click any challan number to open it in view mode.
              </div>
            )}
          </div>
        ) : (
          // ─── EXISTING REPORTS TABLE ───────────────────────────────────────
          <div className="challan-table-container" style={{ marginBottom: '0', overflowX: 'auto' }}>
            <table className={`challan-table ${isLightMode ? 'light-mode' : 'dark-mode'}`} style={{ minWidth: '100%' }}>
              <thead>
                <tr className={`challan-table-header ${isLightMode ? 'light-mode' : 'dark-mode'}`}>
                  {tableHeaders.map(([label, key]) => {
                    const style = getColumnStyle(key);
                    return (
                      <th
                        key={key}
                        onClick={key !== 'index' ? () => handleSort(key) : undefined}
                        style={{
                          fontWeight: '700', letterSpacing: '0.2px',
                          background: isLightMode ? '#f8fafc' : '#3c4657',
                          color: isLightMode ? '#2d3748' : '#f7fafc',
                          borderBottom: isLightMode ? '2px solid #dbe4f0' : '2px solid #4a5568',
                          transition: 'all 0.2s ease', whiteSpace: 'nowrap', ...style,
                          cursor: key !== 'index' ? 'pointer' : 'default',
                          userSelect: 'none',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                          <span>{label}</span>
                          {key !== 'index' && <SortButtons column={key} />}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {processedRecords.length === 0 ? (
                  <tr className={`challan-table-row ${isLightMode ? 'light-mode' : 'dark-mode'}`}>
                    <td colSpan={tableHeaders.length} className="text-center">No records found.</td>
                  </tr>
                ) : (
                  processedRecords.map((rec, idx) => (
                    <tr key={rec.gr_no} className={`challan-table-row ${isLightMode ? 'light-mode' : 'dark-mode'}`}>
                      <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{idx + 1}</td>

                      <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px', width: '90px' }}>
                        {isPPR ? (
                          <button
                            type="button"
                            onClick={() => handleBuiltyClick(rec.gr_no)}
                            title={`Open payment for GR${rec.builtyDisplay} (opens in new tab)`}
                            style={builtyButtonStyle}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.transform = 'translateY(-1px)';
                              e.currentTarget.style.boxShadow = '0 3px 8px rgba(67,56,202,0.25)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.transform = 'translateY(0)';
                              e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,0.08)';
                            }}
                          >
                            {rec.builtyDisplay}
                          </button>
                        ) : rec.builtyDisplay}
                      </td>

                      <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px', width: '90px' }}>{rec.date}</td>
                      <td className="text-center" style={{ padding: '8px 6px', fontSize: '13px' }}>{display(rec.destination)}</td>
                      <td className="text-center" style={{ padding: '8px 6px', fontSize: '13px', maxWidth: '200px', wordBreak: 'break-word' }}>{display(rec.consignor)}</td>
                      <td className="text-center" style={{ padding: '8px 6px', fontSize: '13px', maxWidth: '200px', wordBreak: 'break-word' }}>{display(rec.consignee)}</td>

                      {isBR ? (
                        <>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '13px', maxWidth: '200px', wordBreak: 'break-word' }}>{display(rec.goodType)}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.units || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.weight || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.toPay || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.paid || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '13px', maxWidth: '200px', wordBreak: 'break-word' }}>{display(rec.challanStatus)}</td>
                        </>
                      ) : isToday ? (
                        <>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.units || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.weight || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.toPay || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.paid || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '13px', maxWidth: '200px', wordBreak: 'break-word' }}>{display(rec.challanStatus)}</td>
                        </>
                      ) : isPBR ? (
                        <>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.units || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.weight || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{display(rec.goodType)}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.paid || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '13px', maxWidth: '200px', wordBreak: 'break-word' }}>{display(rec.challanStatus)}</td>
                        </>
                      ) : isPPR ? (
                        <>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.toPay || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.paid || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '13px', maxWidth: '140px', wordBreak: 'break-word' }}>{display(rec.challanStatus)}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.amountCollected || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{display(rec.modeOfCollection)|| '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{display(rec.crossingStatus)|| '-'}</td>
                          <td className={`text-center ${getPaymentStatusClass(rec.paymentStatus)}`} style={{ padding: '8px 6px', fontSize: '13px', fontWeight: '500' }}>
                            {display(rec.paymentStatus)}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.units || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.weight || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{display(rec.goodType)}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.toPay || '-'}</td>
                          <td className="text-center" style={{ padding: '8px 6px', fontSize: '14px' }}>{rec.paid || '-'}</td>
                        </>
                      )}
                    </tr>
                  ))
                )}

                {processedRecords.length > 0 && (
                  <tr className={`challan-table-total-row ${isLightMode ? 'light-mode' : 'dark-mode'}`}>
                    <td className="text-center" style={{ fontWeight: 'bold' }}>Total</td>
                    <td></td><td></td><td></td><td></td><td></td>

                    {isBR ? (
                      <>
                        <td></td>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.units}</td>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.weight}</td>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.toPay}</td>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.paid}</td>
                        <td></td>
                      </>
                    ) : isToday ? (
                      <>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.units}</td>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.weight}</td>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.toPay}</td>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.paid}</td>
                        <td></td>
                      </>
                    ) : isPBR ? (
                      <>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.units}</td>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.weight}</td>
                        <td></td>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.paid}</td>
                        <td></td>
                      </>
                    ) : isPPR ? (
                      <>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.toPay}</td>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.paid}</td>
                        <td></td>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.amountCollected}</td>
                        <td></td>
                        <td></td>
                        <td></td>
                      </>
                    ) : (
                      <>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.units}</td>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.weight}</td>
                        <td></td>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.toPay}</td>
                        <td className="text-center" style={{ fontWeight: 'bold' }}>{totals.paid}</td>
                      </>
                    )}
                  </tr>
                )}
              </tbody>
            </table>

            {/* Notes for existing modes */}
            {!isPBR && !isBR && !isPPR && !isToday && records.length > 0 && (
              <div className={`challan-table-total-row ${isLightMode ? 'light-mode' : 'dark-mode'}`} style={{ fontWeight: 'inherit', marginTop: '10px', marginBottom: '15px', display: 'flex', justifyContent: 'start', padding: '10px' }}>
                <b style={{ marginRight: '4px', marginLeft: '4px' }}>Note:</b> This report shows all builties that have not yet been assigned to a challan (status = NOT SHIPPED)
              </div>
            )}
            {isPBR && processedRecords.length > 0 && (
              <div className={`challan-table-total-row ${isLightMode ? 'light-mode' : 'dark-mode'}`} style={{ fontWeight: 'inherit', marginTop: '10px', marginBottom: '15px', display: 'flex', justifyContent: 'start', padding: '10px' }}>
                <b style={{ marginRight: '4px', marginLeft: '4px' }}>Note:</b> This report shows all the Paid Builties. You can filter by month or custom date range.
              </div>
            )}
            {isBR && processedRecords.length > 0 && (
              <div className={`challan-table-total-row ${isLightMode ? 'light-mode' : 'dark-mode'}`} style={{ fontWeight: 'inherit', marginTop: '10px', marginBottom: '15px', display: 'flex', justifyContent: 'start', padding: '10px' }}>
                <b style={{ marginRight: '4px', marginLeft: '4px' }}>Note:</b> Booking Register: Showing all bookings for the selected period.
              </div>
            )}
            {isPPR && processedRecords.length > 0 && (
              <div className={`challan-table-total-row ${isLightMode ? 'light-mode' : 'dark-mode'}`} style={{ fontWeight: 'inherit', marginTop: '10px', marginBottom: '15px', display: 'flex', justifyContent: 'start', padding: '10px' }}>
                <b style={{ marginRight: '4px', marginLeft: '4px' }}>Note:</b> This report shows all builties with incomplete payment (Pending, Paid-D-, Paid-D+). Click any builty number to open its payment record in a new tab.
              </div>
            )}
            {isToday && processedRecords.length > 0 && (
              <div className={`challan-table-total-row ${isLightMode ? 'light-mode' : 'dark-mode'}`} style={{ fontWeight: 'inherit', marginTop: '10px', marginBottom: '15px', display: 'flex', justifyContent: 'start', padding: '10px' }}>
                <b style={{ marginRight: '4px', marginLeft: '4px' }}>Note:</b> This report shows all builties created from 7 AM yesterday to now.
              </div>
            )}
          </div>
        )
      )}
    </div>
  );
};

export default ShipmentReportModule;
