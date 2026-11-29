import { useState, useEffect } from 'react';
import "./CrossingStatement.css";
import BASE_URL from "../../config";
import PopupAlert from '../PopupAlert/PopupAlert';

// Inlined SVG components
const IoAdd = () => <svg stroke="currentColor" fill="currentColor" strokeWidth="0" viewBox="0 0 512 512" height="1em" width="1em" xmlns="http://www.w3.org/2000/svg"><path d="M256 48C141.1 48 48 141.1 48 256s93.1 208 208 208 208-93.1 208-208S370.9 48 256 48zm96 224h-80v80h-32v-80h-80v-32h80v-80h32v80h80v32z"></path></svg>;
const IoSearch = () => <svg stroke="currentColor" fill="currentColor" strokeWidth="0" viewBox="0 0 512 512" height="1em" width="1em" xmlns="http://www.w3.org/2000/svg"><path d="M456.69 421.39L362.6 327.3a173.81 173.81 0 0034.84-104.58C397.44 126.38 319.06 48 222.72 48S48 126.38 48 222.72s78.38 174.72 174.72 174.72A173.81 173.81 0 00327.3 362.6l94.09 94.09a25 25 0 0035.3-35.3zM97.92 222.72a124.8 124.8 0 11124.8 124.8 124.95 124.95 0 01-124.8-124.8z"></path></svg>;
const IoTrash = () => <svg stroke="currentColor" fill="currentColor" strokeWidth="0" viewBox="0 0 512 512" height="1em" width="1em" xmlns="http://www.w3.org/2000/svg"><path d="M296 64h-80a7.91 7.91 0 00-8 8v24h96V72a7.91 7.91 0 00-8-8z" fill="none"></path><path d="M432 96h-96V72a40 40 0 00-40-40h-80a40 40 0 00-40 40v24H80a16 16 0 000 32h17l19 304.92c1.42 26.85 22 47.08 48 47.08h184c26.13 0 46.3-19.78 48-47.08L415 128h17a16 16 0 000-32zM192 432c-6.62 0-12-5.37-12-12V200c0-6.63 5.38-12 12-12s12 5.37 12 12v220c0 6.63-5.38 12-12 12zm80 0c-6.62 0-12-5.37-12-12V200c0-6.63 5.38-12 12-12s12 5.37 12 12v220c0 6.63-5.38 12-12 12zm80 0c-6.62 0-12-5.37-12-12V200c0-6.63 5.38-12 12-12s12 5.37 12 12v220c0 6.63-5.38 12-12 12z"></path><path d="M200 72h112v24H200z" fill="none"></path></svg>;
const IoSave = () => <svg stroke="currentColor" fill="currentColor" strokeWidth="0" viewBox="0 0 512 512" height="1em" width="1em" xmlns="http://www.w3.org/2000/svg"><path d="M380.44 32H64a32 32 0 00-32 32v384a32 32 0 0032 32h384a32.09 32.09 0 0032-32V131.56zM112 176v-64h192v64zm223.91 179.76a80 80 0 11-83.67-83.67 80.21 80.21 0 0183.67 83.67z"></path></svg>;

// Matches cx_number format like 26CX00001
const CX_NUMBER_REGEX = /^\d{2}CX\d{5}$/;

// Today's date in local time as YYYY-MM-DD (what <input type="date"> expects)
const getToday = () => {
    const d = new Date();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${month}-${day}`;
};

// Keep truck number clean: uppercase letters + digits only (e.g. MP09HG9566)
const normalizeTruckNo = (value) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');

const CrossingStatement = ({ isLightMode, modeOfView }) => {
    const theme = isLightMode ? 'light-mode' : 'dark-mode';

    // Form states
    const [formData, setFormData] = useState({
        date: getToday(),
        truck_no: ''
    });

    // Table states
    const initialRowState = () => ({
        index: 1, builty_no: '', destination: '', units: '',
        weight: '', to_pay: '', paid: '', crossing_amount: '',
        isFetched: false,
        validationError: null          // ← new: per-row gate
    });
    const [rows, setRows] = useState(Array(10).fill(null).map((_, i) => ({ ...initialRowState(), index: i + 1 })));

    // UI states
    const [mode, setMode] = useState(modeOfView);
    const [isLoading, setIsLoading] = useState(false);
    const [cxNumber, setCxNumber] = useState('');
    const [searchTerm, setSearchTerm] = useState('');
    const [searchYear, setSearchYear] = useState(new Date().getFullYear());
    const [years, setYears] = useState([]);
    const [hasFetchedData, setHasFetchedData] = useState(false);

    // Popup Alert State
    const [alert, setAlert] = useState({ message: '', type: 'info', show: false });
    const [confirmAlert, setConfirmAlert] = useState({ message: '', show: false, onConfirm: null });

    // Show alert function
    const showAlert = (message, type = 'info') => {
        setAlert({ message, type, show: true });
    };

    // Hide alert function
    const hideAlert = () => {
        setAlert({ message: '', type: 'info', show: false });
    };

    // Show confirm function
    const showConfirm = (message, onConfirm) => {
        setConfirmAlert({ message, show: true, onConfirm });
    };

    // Hide confirm function
    const hideConfirm = () => {
        setConfirmAlert({ message: '', show: false, onConfirm: null });
    };

    // Handle confirm
    const handleConfirm = () => {
        if (confirmAlert.onConfirm) {
            confirmAlert.onConfirm();
        }
        hideConfirm();
    };

    // Populate year dropdown
    useEffect(() => {
        const currentYear = new Date().getFullYear();
        const yearOptions = [];
        for (let i = currentYear + 1; i >= currentYear - 5; i--) {
            yearOptions.push(i);
        }
        setYears(yearOptions);
    }, []);

    // Format crossing number based on year and input
    const formatCXNumber = (input, year) => {
        if (!input || !year) return '';
        const yearPrefix = year.toString().slice(-2);
        let numericPart = input.trim().toUpperCase().replace(/[A-Z]/g, '');
        numericPart = numericPart.replace(/^0+/, '');
        if (!numericPart) return '';
        return `${yearPrefix}CX${numericPart.padStart(5, '0')}`;
    };

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({
            ...prev,
            [name]: name === 'truck_no' ? normalizeTruckNo(value) : value
        }));
    };

    const handleTableChange = (index, field, value) => {
        setRows(prevRows => {
            const newRows = [...prevRows];
            newRows[index] = {
                ...newRows[index],
                [field]: value,
                // Editing builty_no re-arms the row for a fresh validation
                ...(field === 'builty_no' && { isFetched: false, validationError: null })
            };
            return newRows;
        });
    };

    // Fetch builty details + enforce crossing gate
    useEffect(() => {
        const fetchBuiltyDetails = async (builtyNo, index) => {
            if (!builtyNo.trim()) return;

            let formattedBuilty = builtyNo.trim().toUpperCase();
            if (!formattedBuilty.startsWith("GR")) {
                formattedBuilty = "GR" + formattedBuilty.replace(/\D/g, "").padStart(6, "0");
            }

            try {
                const response = await fetch(`${BASE_URL}/transport-records?grNo=${formattedBuilty}`);

                // --- 404: builty doesn't exist ---
                if (!response.ok) {
                    setRows(prev => {
                        const newRows = [...prev];
                        newRows[index] = {
                            ...newRows[index],
                            isFetched: true,
                            validationError: 'Builty not found in transport records.'
                        };
                        return newRows;
                    });
                    showAlert(`Builty ${formattedBuilty} not found in transport records.`, 'error');
                    return;
                }

                const data = await response.json();
                const crossingStatus = (data.crossing_status || 'NO').toString();

                // Allowed for THIS statement if it's a fresh 'YES'
                // or if it already belongs to the cxNumber we're editing (update mode)
                const allowedHere =
                    crossingStatus === 'YES' ||
                    (cxNumber && crossingStatus === cxNumber);

                // Already part of a *different* crossing statement?
                const inAnotherCrossing = CX_NUMBER_REGEX.test(crossingStatus) && !allowedHere;

                if (inAnotherCrossing) {
                    setRows(prev => {
                        const newRows = [...prev];
                        newRows[index] = {
                            ...newRows[index],
                            isFetched: true,
                            validationError: `Builty already belongs to crossing statement ${crossingStatus}.`
                        };
                        return newRows;
                    });
                    showAlert(
                        `Builty ${formattedBuilty} is already part of crossing statement ${crossingStatus}. ` +
                        `A builty can only belong to one crossing statement. Please remove it from that statement first.`,
                        'error'
                    );
                    return;
                }

                if (!allowedHere) {
                    setRows(prev => {
                        const newRows = [...prev];
                        newRows[index] = {
                            ...newRows[index],
                            isFetched: true,
                            validationError: `Crossing status is '${crossingStatus}'. Please mark this builty as YES in Payment Management first.`
                        };
                        return newRows;
                    });
                    showAlert(
                        `Builty ${formattedBuilty} is not ready for crossing (status: ${crossingStatus}). ` +
                        `Please go to Payment Management and set its Crossing to YES, then come back and try again.`,
                        'warning'
                    );
                    return;
                }

                // --- Valid: populate details ---
                const units = (data.article_no || '').split('|').reduce((sum, val) => sum + parseInt(val || 0), 0);
                const weight = (data.actual_weight || '').split('|').reduce((sum, val) => sum + parseInt(val || 0), 0);

                setRows(prev => {
                    const newRows = [...prev];
                    newRows[index] = {
                        ...newRows[index],
                        builty_no: formattedBuilty,
                        destination: data.to_location,
                        units,
                        weight,
                        to_pay: data.to_pay,
                        paid: data.paid,
                        isFetched: true,
                        validationError: null
                    };
                    return newRows;
                });
            } catch (err) {
                console.error('Error fetching builty:', err);
                setRows(prev => {
                    const newRows = [...prev];
                    newRows[index] = {
                        ...newRows[index],
                        isFetched: true,
                        validationError: 'Failed to fetch builty details.'
                    };
                    return newRows;
                });
                showAlert(`Failed to fetch builty ${formattedBuilty}: ${err.message}`, 'error');
            }
        };

        const timeouts = rows.map((row, index) => {
            if (row.builty_no && !row.isFetched) {
                return setTimeout(() => fetchBuiltyDetails(row.builty_no, index), 1500);
            }
            return null;
        });

        return () => timeouts.forEach(timeout => timeout && clearTimeout(timeout));
    }, [rows, cxNumber]);

    const addMoreRows = () => {
        const lastIndex = rows.length;
        setRows([...rows, ...Array(5).fill(null).map((_, i) => ({ ...initialRowState(), index: lastIndex + i + 1 }))]);
    };

    const deleteRow = (index) => {
        if (rows.length <= 1) return;
        setRows(prev => prev.filter((_, i) => i !== index).map((row, i) => ({ ...row, index: i + 1 })));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setIsLoading(true);
        try {
            if (!formData.date) {
                throw new Error('Please select a date.');
            }
            if (!formData.truck_no.trim()) {
                throw new Error('Please enter the truck number.');
            }
            const filledRows = rows.filter(row => row.builty_no);
            if (filledRows.length === 0) {
                throw new Error('Please add at least one builty number.');
            }

            // ---- Frontend gate: block save if any row is invalid ----
            const invalidRows = filledRows.filter(r => r.validationError);
            if (invalidRows.length > 0) {
                const detail = invalidRows
                    .map(r => `${r.builty_no}: ${r.validationError}`)
                    .join('; ');
                throw new Error(`Cannot save — ${detail}`);
            }

            const builtyNos = filledRows.map(r => r.builty_no.trim().toUpperCase());
            if (new Set(builtyNos).size !== builtyNos.length) {
                throw new Error('Duplicate builty numbers found. Please remove duplicates.');
            }

            const crossingAmounts = filledRows.map(r => r.crossing_amount || '');
            const payload = {
                ...formData,
                builty_no: builtyNos.join(' | '),
                crossing_amount: crossingAmounts.join(' | ')
            };
            const url = mode === 'update' ? `${BASE_URL}/crossing/${cxNumber}` : `${BASE_URL}/crossing`;

            const response = await fetch(url, {
                method: mode === 'update' ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                if (errData.validationErrors && errData.validationErrors.length > 0) {
                    const detail = errData.validationErrors
                        .map(e => `${e.builty_no}: ${e.reason}`)
                        .join('; ');
                    throw new Error(`Cannot save — ${detail}`);
                }
                throw new Error(errData.error || `Failed to ${mode} crossing statement.`);
            }

            const data = await response.json();
            const newCXNumber = data.cx_number || cxNumber;
            setCxNumber(newCXNumber);

            showAlert(`Crossing Statement ${mode}d successfully! Crossing Number: ${newCXNumber}`, 'success');
            if (mode === 'add') {
                setMode('update');
            }
        } catch (err) {
            showAlert(`Error: ${err.message}`, 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const resetForm = () => {
        setFormData({ date: getToday(), truck_no: '' });
        setRows(Array(10).fill(null).map((_, i) => ({ ...initialRowState(), index: i + 1 })));
        setCxNumber('');
        setSearchTerm('');
        setHasFetchedData(false);
    };

    const handleDelete = () => {
        showConfirm('Delete this crossing statement?', async () => {
            setIsLoading(true);
            try {
                const response = await fetch(`${BASE_URL}/crossing/${cxNumber}`, { method: 'DELETE' });
                if (!response.ok) throw new Error('Failed to delete crossing statement');

                showAlert('Crossing statement deleted successfully.', 'success');
                resetForm();

            } catch (err) {
                showAlert(`Error: ${err.message}`, 'error');
            } finally {
                setIsLoading(false);
            }
        });
    };

    const handleSearch = async (e) => {
        e.preventDefault();
        setIsLoading(true);
        setHasFetchedData(false);
        try {
            const formattedCXNumber = formatCXNumber(searchTerm, searchYear);
            if (!formattedCXNumber) throw new Error('Invalid crossing number format.');

            const response = await fetch(`${BASE_URL}/crossing?cx_number=${formattedCXNumber}`);
            if (!response.ok) throw new Error('Crossing statement not found.');

            const data = await response.json();
            setFormData({
                date: data.date,
                truck_no: data.truck_no || ''
            });

            const builtyNos = data.builty_no.split('|').map(b => b.trim());
            const crossingAmounts = data.crossing_amount
                ? data.crossing_amount.split('|').map(a => a.trim())
                : [];

            const newRows = builtyNos.map((builty, i) => ({
                ...initialRowState(),
                index: i + 1,
                builty_no: builty,
                crossing_amount: crossingAmounts[i] || ''
            }));

            // IMPORTANT: set cxNumber BEFORE rows so the fetch effect sees the
            // correct statement context and allows builties with crossing_status === cxNumber
            setCxNumber(data.cx_number);
            setRows(newRows);
            setHasFetchedData(true);
        } catch (err) {
            showAlert(err.message, 'error');
            resetForm();
        } finally {
            setIsLoading(false);
        }
    };

    const calculateTotals = () => {
        return rows.reduce((totals, row) => {
            if (row.builty_no && !row.validationError) {
                totals.units += Number(row.units) || 0;
                totals.weight += Number(row.weight) || 0;
                totals.to_pay += Number(row.to_pay) || 0;
                totals.paid += Number(row.paid) || 0;
                totals.crossing_amount += Number(row.crossing_amount) || 0;
            }
            return totals;
        }, { units: 0, weight: 0, to_pay: 0, paid: 0, crossing_amount: 0 });
    };

    const isEditable = mode === 'add' || mode === 'update';
    const showStatement = mode === 'add' || hasFetchedData;

    const titles = {
        add: 'Create New Crossing Statement',
        view: 'View Crossing Statement',
        update: 'Update Crossing Statement',
        delete: 'Delete Crossing Statement'
    };

    const totals = calculateTotals();

    return (
        <>
            <div className={`crossing-main-container ${theme}`}>
                {/* Popup Alert Component */}
                <PopupAlert
                    message={alert.message}
                    type={alert.type}
                    duration={5000}
                    onClose={hideAlert}
                    isLightMode={isLightMode}
                    position="top-right"
                />

                {/* Confirm Alert Component */}
                {confirmAlert.show && (
                    <div className="crossing-modal-overlay">
                        <div className={`crossing-modal-content ${theme}`}>
                            <p>{confirmAlert.message}</p>
                            <div className="crossing-modal-actions">
                                <button onClick={hideConfirm}>Cancel</button>
                                <button onClick={handleConfirm}>Confirm</button>
                            </div>
                        </div>
                    </div>
                )}

                <div id="crossing-printable-area">
                    {/* Header row: title on the left, fields on the right */}
                    <div className={`crossing-header-row ${theme}`}>
                        <h2 className={`crossing-title ${theme}`}>{titles[mode]}</h2>

                        {showStatement && (
                            <div className="crossing-header-fields">
                                <div className="crossing-field">
                                    <label htmlFor="crossing-date" className={`crossing-field-label ${theme}`}>Date</label>
                                    {isEditable ? (
                                        <input
                                            id="crossing-date"
                                            type="date"
                                            name="date"
                                            value={formData.date}
                                            onChange={handleChange}
                                            required
                                            className={`crossing-field-input ${theme}`}
                                        />
                                    ) : (
                                        <div className={`crossing-field-value ${theme}`}>{formData.date || '-'}</div>
                                    )}
                                </div>

                                <div className="crossing-field">
                                    <label htmlFor="crossing-truck-no" className={`crossing-field-label ${theme}`}>Truck No</label>
                                    {isEditable ? (
                                        <input
                                            id="crossing-truck-no"
                                            type="text"
                                            name="truck_no"
                                            value={formData.truck_no}
                                            onChange={handleChange}
                                            required
                                            maxLength={12}
                                            autoComplete="off"
                                            placeholder="MP09HG9566"
                                            className={`crossing-field-input crossing-truck-input ${theme}`}
                                        />
                                    ) : (
                                        <div className={`crossing-field-value ${theme}`}>{formData.truck_no || '-'}</div>
                                    )}
                                </div>

                                {/* Only shown once the backend has given us a number */}
                                {cxNumber && (
                                    <div className="crossing-field">
                                        <span className={`crossing-field-label ${theme}`}>Crossing Number</span>
                                        <div className={`crossing-field-value crossing-number-value ${theme}`}>{cxNumber}</div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Search (view / update / delete) */}
                    {(mode === 'view' || mode === 'update' || mode === 'delete') && (
                        <form onSubmit={handleSearch} className={`crossing-search-bar no-print ${theme}`}>
                            <div className="crossing-search-field crossing-search-field-grow">
                                <label htmlFor="crossing-search-number" className={`crossing-search-label ${theme}`}>Crossing Number</label>
                                <input
                                    id="crossing-search-number"
                                    type="text"
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                    required
                                    className={`crossing-search-input ${theme}`}
                                    placeholder="Enter number (e.g., 123)"
                                />
                            </div>
                            <div className="crossing-search-field crossing-search-field-year">
                                <label htmlFor="crossing-search-year" className={`crossing-search-label ${theme}`}>Year</label>
                                <select
                                    id="crossing-search-year"
                                    value={searchYear}
                                    onChange={(e) => setSearchYear(e.target.value)}
                                    className={`crossing-search-select ${theme}`}
                                >
                                    {years.map(y => <option key={y} value={y}>{y}</option>)}
                                </select>
                            </div>
                            <button type="submit" className={`crossing-search-button ${theme}`}>
                                <IoSearch />
                                Search
                            </button>
                            {formatCXNumber(searchTerm, searchYear) && (
                                <span className={`crossing-preview ${theme}`}>
                                    Preview: <strong>{formatCXNumber(searchTerm, searchYear)}</strong>
                                </span>
                            )}
                        </form>
                    )}

                    {/* Table */}
                    {showStatement && (
                        <div className={`crossing-table-container`}>
                            <table className={`crossing-table ${theme}`}>
                                <thead>
                                    <tr className={`crossing-table-header ${theme}`}>
                                        <th>Index</th><th>Builty No</th><th>Destination</th>
                                        <th>Units</th><th>Weight</th><th>To Pay</th><th>Paid</th>
                                        <th>Crossing Amount</th>
                                        {isEditable && <th className="no-print">Action</th>}
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map((row, index) => (
                                        <tr key={index} className={`crossing-table-row ${theme}`}>
                                            <td className="text-center">{row.index}</td>
                                            <td>
                                                {isEditable ? (
                                                    <>
                                                        <input
                                                            type="text"
                                                            value={row.builty_no}
                                                            onChange={(e) => handleTableChange(index, 'builty_no', e.target.value)}
                                                            className={`crossing-table-input ${theme}`}
                                                            style={row.validationError ? {
                                                                borderColor: '#e53e3e',
                                                                boxShadow: '0 0 0 1px #e53e3e'
                                                            } : undefined}
                                                            title={row.validationError || ''}
                                                        />
                                                        {row.validationError && (
                                                            <div
                                                                style={{
                                                                    fontSize: '11px',
                                                                    color: '#e53e3e',
                                                                    marginTop: '2px',
                                                                    textAlign: 'center'
                                                                }}
                                                            >
                                                                ⚠ {row.validationError.length > 40
                                                                    ? row.validationError.substring(0, 40) + '…'
                                                                    : row.validationError}
                                                            </div>
                                                        )}
                                                    </>
                                                ) : <div className="text-center">{row.builty_no || '-'}</div>}
                                            </td>
                                            <td className="text-center">{row.destination || '-'}</td>
                                            <td className="text-center">{row.units || '-'}</td>
                                            <td className="text-center">{row.weight || '-'}</td>
                                            <td className="text-center">{row.to_pay != null ? Number(row.to_pay) : '-'}</td>
                                            <td className="text-center">{row.paid != null ? Number(row.paid) : '-'}</td>
                                            <td>
                                                {isEditable ? (
                                                    <input
                                                        type="text"
                                                        value={row.crossing_amount}
                                                        onChange={(e) => handleTableChange(index, 'crossing_amount', e.target.value)}
                                                        className={`crossing-table-input ${theme}`}
                                                    />
                                                ) : (
                                                    <div className="text-center">
                                                        {row.crossing_amount !== '' && row.crossing_amount != null
                                                            ? Number(row.crossing_amount)
                                                            : '-'}
                                                    </div>
                                                )}
                                            </td>
                                            {isEditable && (
                                                <td className="text-center no-print">
                                                    <button type="button" onClick={() => deleteRow(index)} className={`crossing-delete-row-button ${theme}`}><IoTrash /></button>
                                                </td>
                                            )}
                                        </tr>
                                    ))}
                                    {(isEditable || rows.some(row => row.builty_no)) && (
                                        <tr className={`crossing-table-total-row ${theme}`}>
                                            <td className="text-center">Total</td><td colSpan="2"></td>
                                            <td className="text-center">{totals.units}</td>
                                            <td className="text-center">{totals.weight}</td>
                                            <td className="text-center">{totals.to_pay}</td>
                                            <td className="text-center">{totals.paid}</td>
                                            <td className="text-center">{totals.crossing_amount}</td>
                                            {isEditable && <td></td>}
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>

                {/* Bottom actions */}
                {showStatement && (mode === 'add' || mode === 'update' || mode === 'delete') && (
                    <div className="crossing-actions no-print">
                        {isEditable && (
                            <button type="button" onClick={addMoreRows} className={`crossing-add-more-button ${theme}`}>
                                <IoAdd /> Add 5 More Rows
                            </button>
                        )}
                        {isEditable && (
                            <button type="button" onClick={handleSubmit} disabled={isLoading} className={`crossing-submit-button ${theme}`}>
                                <IoSave />
                                {isLoading ? 'Saving...' : (mode === 'add' ? 'Save Crossing Statement' : 'Update Crossing Statement')}
                            </button>
                        )}
                        {mode === 'delete' && (
                            <button type="button" onClick={handleDelete} disabled={isLoading} className={`crossing-delete-button ${theme}`}>
                                <IoTrash />
                                {isLoading ? 'Deleting...' : 'Delete Crossing Statement'}
                            </button>
                        )}
                    </div>
                )}

                {isLoading && (
                    <div className={`crossing-loading-overlay`}>
                        <div className={`crossing-loading-spinner ${theme}`}></div>
                    </div>
                )}
            </div>
        </>
    );
};

export default CrossingStatement;
