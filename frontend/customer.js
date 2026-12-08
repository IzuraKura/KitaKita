const API_BASE = 'http://localhost:3000/api';
const SESSION_STORAGE_KEY = 'kitakita_session_user';

let currentUser = null;
let allLedgerEntries = [];
let activeTypeFilter = 'all'; // 'all' | 'charge' | 'payment'

const filterState = {
    mode: 'all', // 'all' | 'week' | 'month' | 'range' | 'date'
    weekNum: 48,
    weekYear: new Date().getFullYear(),
    month: '',
    rangeStart: '',
    rangeEnd: '',
    singleDate: ''
};

const calendarState = {
    viewYear: new Date().getFullYear(),
    viewMonth: new Date().getMonth(),
    rangeStep: 'start'
};

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function showToast(message, type = 'success') {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `<span>${escapeHtml(message)}</span>`;
    container.appendChild(toast);

    setTimeout(() => toast.classList.add('show'), 10);
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 250);
    }, 3000);
}

function formatPeso(amount) {
    if (typeof window.peso === 'function') {
        return window.peso(Number(amount) || 0);
    }
    const num = Number(amount) || 0;
    return `₱${num.toLocaleString('en-PH', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    })}`;
}

function formatDateTime(isoOrString) {
    if (!isoOrString) return 'Unknown date';
    const parsed = new Date(isoOrString);
    if (Number.isNaN(parsed.getTime())) return String(isoOrString);
    return parsed.toLocaleString('en-PH', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit'
    });
}

function toLocalDateStr(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function toLocalMonthStr(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
}

function getIsoWeekInfo(dateObj) {
    const d = new Date(Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const isoYear = d.getUTCFullYear();
    const yearStart = new Date(Date.UTC(isoYear, 0, 1));
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return { weekNo, isoYear };
}

function getIsoWeekBounds(year, weekNo) {
    const jan4 = new Date(year, 0, 4);
    const jan4Day = jan4.getDay() || 7;
    const week1Monday = new Date(year, 0, 4 - (jan4Day - 1));

    const start = new Date(week1Monday);
    start.setDate(week1Monday.getDate() + (weekNo - 1) * 7);
    start.setHours(0, 0, 0, 0);

    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);

    return { start, end };
}

function getDateFilteredEntries(entries) {
    if (filterState.mode === 'all') return entries;

    if (filterState.mode === 'date') {
        if (!filterState.singleDate) return entries;
        const start = new Date(`${filterState.singleDate}T00:00:00`).getTime();
        const end = new Date(`${filterState.singleDate}T23:59:59.999`).getTime();
        return entries.filter((e) => {
            const ts = new Date(e.timestamp).getTime();
            return !Number.isNaN(ts) && ts >= start && ts <= end;
        });
    }

    if (filterState.mode === 'range') {
        const start = filterState.rangeStart ? new Date(`${filterState.rangeStart}T00:00:00`).getTime() : -Infinity;
        const end = filterState.rangeEnd ? new Date(`${filterState.rangeEnd}T23:59:59.999`).getTime() : Infinity;
        return entries.filter((e) => {
            const ts = new Date(e.timestamp).getTime();
            return !Number.isNaN(ts) && ts >= start && ts <= end;
        });
    }

    if (filterState.mode === 'month') {
        if (!filterState.month) return entries;
        const [yearStr, monthStr] = filterState.month.split('-');
        const year = Number(yearStr);
        const monthIdx = Number(monthStr) - 1;
        const start = new Date(year, monthIdx, 1, 0, 0, 0, 0).getTime();
        const end = new Date(year, monthIdx + 1, 0, 23, 59, 59, 999).getTime();
        return entries.filter((e) => {
            const ts = new Date(e.timestamp).getTime();
            return !Number.isNaN(ts) && ts >= start && ts <= end;
        });
    }

    if (filterState.mode === 'week') {
        const bounds = getIsoWeekBounds(filterState.weekYear, filterState.weekNum);
        const start = bounds.start.getTime();
        const end = bounds.end.getTime();
        return entries.filter((e) => {
            const ts = new Date(e.timestamp).getTime();
            return !Number.isNaN(ts) && ts >= start && ts <= end;
        });
    }

    return entries;
}

function updateFilterSummary() {
    const labelEl = document.getElementById('customer-filter-summary');
    if (!labelEl) return;

    if (filterState.mode === 'all') {
        labelEl.textContent = 'Showing: All Time';
    } else if (filterState.mode === 'week') {
        labelEl.textContent = `Showing: Week ${filterState.weekNum} (${filterState.weekYear})`;
    } else if (filterState.mode === 'month') {
        labelEl.textContent = `Showing: Month (${filterState.month || 'Current'})`;
    } else if (filterState.mode === 'range') {
        labelEl.textContent = `Showing: ${filterState.rangeStart || 'Start'} to ${filterState.rangeEnd || 'End'}`;
    } else if (filterState.mode === 'date') {
        labelEl.textContent = `Showing: ${filterState.singleDate || 'Selected Date'}`;
    }
}

function syncPickerLabels() {
    const dateLabel = document.getElementById('date-picker-label');
    const rangeLabel = document.getElementById('range-picker-label');

    if (dateLabel) dateLabel.textContent = filterState.singleDate || 'Select date';
    if (rangeLabel) {
        rangeLabel.textContent = `${filterState.rangeStart || 'Start'} → ${filterState.rangeEnd || 'End'}`;
    }
}

function renderCalendarPopover(popoverEl, pickerType) {
    if (!popoverEl) return;

    const year = calendarState.viewYear;
    const month = calendarState.viewMonth;
    const monthName = new Date(year, month, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
    const todayStr = toLocalDateStr(new Date());

    const firstDayIndex = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const prevMonthDays = new Date(year, month, 0).getDate();

    let cellsHtml = '';
    for (let i = 0; i < 42; i++) {
        let cellDate;
        let isMuted = false;

        if (i < firstDayIndex) {
            cellDate = new Date(year, month - 1, prevMonthDays - firstDayIndex + i + 1);
            isMuted = true;
        } else if (i < firstDayIndex + daysInMonth) {
            cellDate = new Date(year, month, i - firstDayIndex + 1);
        } else {
            cellDate = new Date(year, month + 1, i - (firstDayIndex + daysInMonth) + 1);
            isMuted = true;
        }

        const iso = toLocalDateStr(cellDate);
        const classes = ['cal-day-btn'];
        if (isMuted) classes.push('muted');
        if (iso === todayStr) classes.push('today');

        if (pickerType === 'date' && iso === filterState.singleDate) {
            classes.push('selected');
        } else if (pickerType === 'range') {
            if (iso === filterState.rangeStart || iso === filterState.rangeEnd) {
                classes.push('range-edge');
            } else if (filterState.rangeStart && filterState.rangeEnd && iso > filterState.rangeStart && iso < filterState.rangeEnd) {
                classes.push('in-range');
            }
        }

        cellsHtml += `<button type="button" class="${classes.join(' ')}" data-date="${iso}">${cellDate.getDate()}</button>`;
    }

    popoverEl.innerHTML = `
        <div class="cal-header">
            <button type="button" class="cal-nav-btn" data-cal-nav="prev">‹</button>
            <span class="cal-title">${monthName}</span>
            <button type="button" class="cal-nav-btn" data-cal-nav="next">›</button>
        </div>
        <div class="cal-weekdays">
            <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
        </div>
        <div class="cal-days-grid">${cellsHtml}</div>
        <div class="cal-footer">
            <button type="button" class="cal-mini-btn" data-cal-today="1">Today</button>
            <button type="button" class="cal-mini-btn" data-cal-close="1">Done</button>
        </div>
    `;

    popoverEl.querySelector('[data-cal-nav="prev"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        calendarState.viewMonth -= 1;
        if (calendarState.viewMonth < 0) {
            calendarState.viewMonth = 11;
            calendarState.viewYear -= 1;
        }
        renderCalendarPopover(popoverEl, pickerType);
    });

    popoverEl.querySelector('[data-cal-nav="next"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        calendarState.viewMonth += 1;
        if (calendarState.viewMonth > 11) {
            calendarState.viewMonth = 0;
            calendarState.viewYear += 1;
        }
        renderCalendarPopover(popoverEl, pickerType);
    });

    popoverEl.querySelector('[data-cal-today="1"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const now = new Date();
        calendarState.viewYear = now.getFullYear();
        calendarState.viewMonth = now.getMonth();
        const todayIso = toLocalDateStr(now);
        if (pickerType === 'date') filterState.singleDate = todayIso;
        if (pickerType === 'range') {
            filterState.rangeStart = todayIso;
            filterState.rangeEnd = todayIso;
        }
        syncPickerLabels();
        renderCalendarPopover(popoverEl, pickerType);
    });

    popoverEl.querySelector('[data-cal-close="1"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        popoverEl.classList.remove('open');
    });

    popoverEl.querySelectorAll('.cal-day-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const picked = btn.dataset.date;
            if (!picked) return;

            if (pickerType === 'date') {
                filterState.singleDate = picked;
                popoverEl.classList.remove('open');
            } else if (pickerType === 'range') {
                if (calendarState.rangeStep === 'start') {
                    filterState.rangeStart = picked;
                    filterState.rangeEnd = picked;
                    calendarState.rangeStep = 'end';
                } else {
                    if (picked < filterState.rangeStart) {
                        filterState.rangeEnd = filterState.rangeStart;
                        filterState.rangeStart = picked;
                    } else {
                        filterState.rangeEnd = picked;
                    }
                    calendarState.rangeStep = 'start';
                    popoverEl.classList.remove('open');
                }
            }

            syncPickerLabels();
            renderCalendarPopover(popoverEl, pickerType);
        });
    });
}

function setActiveTab(mode) {
    filterState.mode = mode;

    document.querySelectorAll('.analytics-mode-btn').forEach((btn) => {
        const isMatch = btn.dataset.mode === mode;
        btn.classList.toggle('btn-primary', isMatch);
        btn.classList.toggle('active', isMatch);
        btn.classList.toggle('btn-secondary', !isMatch);
    });

    const panels = {
        week: document.getElementById('panel-week'),
        month: document.getElementById('panel-month'),
        range: document.getElementById('panel-range'),
        date: document.getElementById('panel-date')
    };

    Object.entries(panels).forEach(([key, el]) => {
        if (el) el.style.display = key === mode ? 'flex' : 'none';
    });

    updateFilterSummary();
}

function initFilterControls() {
    const now = new Date();
    const todayStr = toLocalDateStr(now);
    const monthStr = toLocalMonthStr(now);
    const { weekNo, isoYear } = getIsoWeekInfo(now);

    filterState.singleDate = todayStr;
    filterState.weekNum = weekNo;
    filterState.weekYear = isoYear;
    filterState.rangeStart = todayStr;
    filterState.rangeEnd = todayStr;
    filterState.month = monthStr;

    const weekSelect = document.getElementById('customer-week-select');
    const weekYearSelect = document.getElementById('customer-week-year-select');
    const monthSelect = document.getElementById('customer-month-select');
    const yearSelect = document.getElementById('customer-year-select');
    const [curYear, curMonth] = monthStr.split('-');

    if (weekSelect) {
        let weeksHtml = '';
        for (let w = 1; w <= 52; w++) {
            weeksHtml += `<option value="${w}">Week ${w}</option>`;
        }
        weekSelect.innerHTML = weeksHtml;
        weekSelect.value = String(weekNo);
    }

    const startY = Number(curYear) - 3;
    const endY = Number(curYear) + 1;
    let yearsHtml = '';
    for (let y = endY; y >= startY; y--) {
        yearsHtml += `<option value="${y}">${y}</option>`;
    }

    if (weekYearSelect) {
        weekYearSelect.innerHTML = yearsHtml;
        weekYearSelect.value = String(isoYear);
    }
    if (yearSelect) {
        yearSelect.innerHTML = yearsHtml;
        yearSelect.value = curYear;
    }
    if (monthSelect) {
        monthSelect.value = curMonth;
    }

    syncPickerLabels();

    const pickerConfigs = [
        { triggerId: 'date-picker-trigger', popoverId: 'date-calendar-popover', type: 'date' },
        { triggerId: 'range-picker-trigger', popoverId: 'range-calendar-popover', type: 'range' }
    ];

    pickerConfigs.forEach(({ triggerId, popoverId, type }) => {
        const trigger = document.getElementById(triggerId);
        const popover = document.getElementById(popoverId);
        if (!trigger || !popover) return;

        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            const isOpen = popover.classList.contains('open');
            document.querySelectorAll('.custom-calendar-popover.open').forEach((p) => p.classList.remove('open'));
            if (!isOpen) {
                if (type === 'range') calendarState.rangeStep = 'start';
                renderCalendarPopover(popover, type);
                popover.classList.add('open');
            }
        });
    });

    document.addEventListener('click', () => {
        document.querySelectorAll('.custom-calendar-popover.open').forEach((p) => p.classList.remove('open'));
    });

    document.querySelectorAll('.analytics-mode-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const mode = btn.dataset.mode;
            setActiveTab(mode);
            if (mode === 'all') {
                applyFiltersAndRender();
            }
        });
    });

    document.getElementById('apply-week-btn')?.addEventListener('click', () => {
        filterState.weekNum = Number(weekSelect?.value || weekNo);
        filterState.weekYear = Number(weekYearSelect?.value || isoYear);
        updateFilterSummary();
        applyFiltersAndRender();
    });

    document.getElementById('apply-month-btn')?.addEventListener('click', () => {
        const mVal = monthSelect?.value || curMonth;
        const yVal = yearSelect?.value || curYear;
        filterState.month = `${yVal}-${mVal}`;
        updateFilterSummary();
        applyFiltersAndRender();
    });

    document.getElementById('apply-range-btn')?.addEventListener('click', () => {
        if (filterState.rangeStart && filterState.rangeEnd && filterState.rangeStart > filterState.rangeEnd) {
            showToast('"From" date cannot be after "To" date.', 'warning');
            return;
        }
        updateFilterSummary();
        applyFiltersAndRender();
    });

    document.getElementById('apply-date-btn')?.addEventListener('click', () => {
        updateFilterSummary();
        applyFiltersAndRender();
    });

    document.querySelectorAll('.customer-type-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            activeTypeFilter = btn.dataset.type || 'all';
            document.querySelectorAll('.customer-type-btn').forEach((b) => {
                const match = b.dataset.type === activeTypeFilter;
                b.classList.toggle('btn-primary', match);
                b.classList.toggle('active', match);
                b.classList.toggle('btn-secondary', !match);
            });
            applyFiltersAndRender();
        });
    });
}

function getSessionUser() {
    try {
        const raw = localStorage.getItem(SESSION_STORAGE_KEY);
        if (!raw) return null;
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

async function signOut() {
    const confirmed = typeof window.confirmModal === 'function'
        ? await window.confirmModal({
            title: 'Sign Out',
            message: 'Are you sure you want to sign out of your customer account?',
            confirmText: 'Sign Out',
            cancelText: 'Cancel',
            danger: true
        })
        : window.confirm('Are you sure you want to sign out?');

    if (!confirmed) return;

    localStorage.removeItem(SESSION_STORAGE_KEY);
    window.location.replace('login.html');
}

function setBanner(message, type = '') {
    const banner = document.getElementById('customer-status-banner');
    if (!banner) return;
    if (!message) {
        banner.textContent = '';
        banner.className = 'customer-status-banner';
        return;
    }
    banner.textContent = message;
    banner.className = `customer-status-banner ${type}`.trim();
}

function parseSaleItems(rawItems) {
    if (Array.isArray(rawItems)) return rawItems;
    if (typeof rawItems === 'string' && rawItems.trim()) {
        try {
            const parsed = JSON.parse(rawItems);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }
    return [];
}

function renderSummary(user, entries) {
    const displayName = user.full_name || user.name || user.username || 'Customer';
    const balance = Number(user.balance) || 0;
    const utangLimit = typeof window.MAX_UTANG_LIMIT === 'number' ? window.MAX_UTANG_LIMIT : 2000;
    const isFrozen = Number.isFinite(utangLimit) && balance >= utangLimit;
    const isNearLimit = Number.isFinite(utangLimit) && !isFrozen && balance >= utangLimit * 0.8;

    document.getElementById('customer-header-user').textContent = `@${user.username || displayName}`;
    document.getElementById('customer-welcome-title').textContent = `Welcome, ${displayName}`;

    const idBadge = document.getElementById('customer-id-badge');
    if (idBadge) idBadge.textContent = `ID: ${user.id || '—'}`;

    const statusBadge = document.getElementById('customer-status-badge');
    if (statusBadge) {
        if (isFrozen) {
            statusBadge.textContent = 'Tab Frozen';
            statusBadge.className = 'badge badge-danger';
        } else if (isNearLimit) {
            statusBadge.textContent = 'Near Limit';
            statusBadge.className = 'badge badge-neutral';
        } else {
            statusBadge.textContent = 'Good Standing';
            statusBadge.className = 'badge badge-success';
        }
    }

    const balanceEl = document.getElementById('customer-balance-value');
    const balanceStatusEl = document.getElementById('customer-balance-status');

    balanceEl.textContent = formatPeso(balance);
    if (balance > 0) {
        balanceEl.classList.add('has-balance');
        balanceEl.classList.remove('settled');
        balanceStatusEl.textContent = isFrozen
            ? `Tab frozen — limit ${formatPeso(utangLimit)} reached`
            : `Remaining tab balance (Limit: ${formatPeso(utangLimit)})`;
    } else {
        balanceEl.classList.add('settled');
        balanceEl.classList.remove('has-balance');
        balanceStatusEl.textContent = 'No unpaid balance — tab is settled';
    }

    const charges = entries.filter((e) => (e.type || 'charge') === 'charge');
    const payments = entries.filter((e) => e.type === 'payment');
    const totalPurchased = charges.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

    document.getElementById('customer-tx-count').textContent = String(entries.length);
    document.getElementById('customer-tx-breakdown').textContent = `${charges.length} charges · ${payments.length} payments`;
    document.getElementById('customer-total-spent').textContent = formatPeso(totalPurchased);

    const creditRoomEl = document.getElementById('customer-credit-room');
    if (creditRoomEl) {
        const remainingLimit = Math.max(0, utangLimit - balance);
        creditRoomEl.textContent = `Available tab room: ${formatPeso(remainingLimit)}`;
    }

    const syncedEl = document.getElementById('customer-last-synced');
    if (syncedEl) {
        syncedEl.textContent = `Synced: ${new Date().toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}`;
    }
}

function renderHistory(entries, searchQuery = '') {
    const listEl = document.getElementById('customer-history-list');
    const normalizedQuery = searchQuery.trim().toLowerCase();

    const filtered = entries.filter((entry) => {
        const entryType = entry.type || 'charge';
        if (activeTypeFilter !== 'all' && entryType !== activeTypeFilter) {
            return false;
        }

        if (!normalizedQuery) return true;

        const idMatch = String(entry.id || '').toLowerCase().includes(normalizedQuery);
        const noteMatch = String(entry.note || '').toLowerCase().includes(normalizedQuery);
        const items = parseSaleItems(entry.items);
        const itemMatch = items.some((item) =>
            String(item.name || item.title || '').toLowerCase().includes(normalizedQuery)
        );
        return idMatch || noteMatch || itemMatch;
    });

    if (filtered.length === 0) {
        listEl.innerHTML = `
            <div class="customer-empty-state">
                <strong>${entries.length === 0 ? 'No ledger entries yet' : 'No matching records'}</strong>
                <p>
                    ${entries.length === 0
                        ? 'Your store purchases and tab payments will appear here automatically.'
                        : 'Try clearing your search, type filter, or date filter.'}
                </p>
            </div>
        `;
        return;
    }

    listEl.innerHTML = filtered.map((entry) => {
        const isPayment = entry.type === 'payment';
        const items = parseSaleItems(entry.items);
        const amount = Number(entry.amount) || 0;

        const itemsHtml = isPayment
    ? `<div class="customer-item-row" style="display: flex; justify-content: space-between; gap: 12px;"><span>${escapeHtml(entry.note || 'Tab Payment / Settlement')}</span><span>${escapeHtml(formatPeso(amount))}</span></div>`
    : items.length > 0
                ? items.map((item) => {
                    const name = item.name || item.title || 'Item';
                    const qty = Number(item.qty || item.quantity || 1);
                    const lineTotal = item.subtotal != null
                        ? Number(item.subtotal)
                        : Number(item.price || 0) * qty;
                    return `
                        <div class="customer-item-row">
                            <span>${escapeHtml(name)} <small>(x${escapeHtml(qty)})</small></span>
                            <span>${escapeHtml(formatPeso(lineTotal))}</span>
                        </div>
                    `;
                }).join('')
                : `<div class="customer-item-row"><span>${escapeHtml(entry.note || 'POS Tab Charge')}</span><span>${escapeHtml(formatPeso(amount))}</span></div>`;

        return `
            <article class="customer-tx-card">
                <div class="customer-tx-top">
                    <div>
                        <span class="customer-tx-id">${escapeHtml(entry.id || 'TXN')}</span>
                        <span class="badge ${isPayment ? 'badge-success' : 'badge-neutral'}" style="margin-left: 8px;">
                            ${isPayment ? 'Payment' : 'Charge'}
                        </span>
                        <div class="customer-tx-date">${escapeHtml(formatDateTime(entry.timestamp))}</div>
                    </div>
                    <div class="customer-tx-amount" style="${isPayment ? 'color: var(--success, #22c55e);' : ''}">
                        ${isPayment ? '-' : ''}${escapeHtml(formatPeso(amount))}
                    </div>
                </div>
                <div class="customer-tx-items">
                    ${itemsHtml}
                </div>
            </article>
        `;
    }).join('');
}

function applyFiltersAndRender() {
    const searchQuery = document.getElementById('customer-search-input')?.value || '';
    const dateFiltered = getDateFilteredEntries(allLedgerEntries);
    renderSummary(currentUser, allLedgerEntries);
    renderHistory(dateFiltered, searchQuery);
}

async function fetchLatestUserProfile(userId) {
    const res = await fetch(`${API_BASE}/users`);
    if (!res.ok) throw new Error('Failed to fetch account profile.');
    const payload = await res.json();
    const list = Array.isArray(payload.data) ? payload.data : (Array.isArray(payload) ? payload : []);
    return list.find((u) => String(u.id) === String(userId)) || null;
}

async function fetchUserLedger(userId) {
    const res = await fetch(`${API_BASE}/users/${encodeURIComponent(userId)}/ledger`);
    if (!res.ok) throw new Error('Failed to fetch customer ledger.');
    const payload = await res.json();
    const rows = Array.isArray(payload.data) ? payload.data : (Array.isArray(payload) ? payload : []);
    return rows.map((r) => ({
        id: r.id,
        userId: r.userId,
        type: r.type || 'charge',
        amount: Number(r.amount ?? r.revenue) || 0,
        balanceAfter: r.balanceAfter,
        timestamp: r.timestamp,
        items: r.items,
        note: r.note || ((r.type || 'charge') === 'payment' ? 'Tab Payment / Settlement' : 'POS Tab Charge')
    }));
}

async function loadCustomerPortalData(showRefreshingNotice = false) {
    if (!currentUser) return;

    if (showRefreshingNotice) {
        setBanner('Syncing latest account balance and ledger...', 'info');
    }

    try {
        const [freshUser, ledger] = await Promise.all([
            fetchLatestUserProfile(currentUser.id).catch(() => null),
            fetchUserLedger(currentUser.id)
        ]);

        if (freshUser) {
            currentUser = { ...currentUser, ...freshUser };
            try {
                localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(currentUser));
            } catch {
                // ignore storage write errors
            }
        }

        allLedgerEntries = ledger;
        setBanner('');
        applyFiltersAndRender();
    } catch (err) {
        console.error('Customer portal load error:', err);
        setBanner('Unable to load live ledger from server. Showing any cached session state.', 'error');
        renderSummary(currentUser, allLedgerEntries);
        renderHistory(allLedgerEntries, document.getElementById('customer-search-input')?.value || '');
    }
}

function initPasswordModal() {
    const openBtn = document.getElementById('customer-change-pass-btn');
    const modal = document.getElementById('change-password-modal');
    const closeBtn = document.getElementById('close-change-pass-btn');
    const cancelBtn = document.getElementById('cancel-change-pass-btn');
    const form = document.getElementById('change-password-form');

    if (!openBtn || !modal || !form) return;

    const closeModal = () => {
        modal.classList.remove('active');
        form.reset();
    };

    openBtn.addEventListener('click', () => {
        form.reset();
        modal.classList.add('active');
        document.getElementById('cp-current-password')?.focus();
    });

    closeBtn?.addEventListener('click', closeModal);
    cancelBtn?.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!currentUser?.id) return;

        const currentPassword = document.getElementById('cp-current-password')?.value || '';
        const newPassword = document.getElementById('cp-new-password')?.value || '';
        const confirmPassword = document.getElementById('cp-confirm-password')?.value || '';

        if (newPassword.length < 4) {
            showToast('New password must be at least 4 characters.', 'warning');
            return;
        }

        if (newPassword !== confirmPassword) {
            showToast('New passwords do not match.', 'warning');
            return;
        }

        try {
            const res = await fetch(`${API_BASE}/users/${encodeURIComponent(currentUser.id)}/change-password`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ currentPassword, newPassword })
            });
            const data = await res.json().catch(() => ({}));

            if (!res.ok) {
                showToast(data.error || 'Could not update password.', 'danger');
                return;
            }

            closeModal();
            showToast('Password updated successfully!', 'success');
        } catch (err) {
            console.error('Change password error:', err);
            showToast('Server error while updating password.', 'danger');
        }
    });
}

document.addEventListener('DOMContentLoaded', () => {
    const sessionUser = getSessionUser();
    if (!sessionUser || !sessionUser.id) {
        window.location.replace('login.html');
        return;
    }

    if (String(sessionUser.role || '').toLowerCase() !== 'customer') {
        window.location.replace('index.html');
        return;
    }

    currentUser = sessionUser;
    initFilterControls();
    initPasswordModal();

    document.getElementById('customer-refresh-btn')?.addEventListener('click', () => {
        loadCustomerPortalData(true);
    });

    document.getElementById('customer-logout-btn')?.addEventListener('click', signOut);

    document.getElementById('customer-search-input')?.addEventListener('input', () => {
        applyFiltersAndRender();
    });

    loadCustomerPortalData(false);
});