// format.js
const MAX_UTANG_LIMIT = 2000;

function peso(value, decimals = 2) {
  const num = Number(value) || 0;
  return "₱" + num.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

function commas(value) {
  return (Number(value) || 0).toLocaleString("en-US");
}

function confirmModal({
    title = 'Confirm Action',
    message = 'Are you sure you want to proceed?',
    confirmText = 'Confirm',
    cancelText = 'Cancel',
    danger = false
} = {}) {
    return new Promise((resolve) => {
        const modal = document.getElementById('confirm-modal');
        const titleEl = document.getElementById('confirm-modal-title');
        const msgEl = document.getElementById('confirm-modal-message');
        const okBtn = document.getElementById('confirm-modal-ok');
        const cancelBtn = document.getElementById('confirm-modal-cancel');
        const closeBtn = document.getElementById('confirm-modal-close');

        if (!modal || !titleEl || !msgEl || !okBtn || !cancelBtn) {
            resolve(window.confirm(message));
            return;
        }

        titleEl.textContent = title;
        msgEl.textContent = message;
        okBtn.textContent = confirmText;
        cancelBtn.textContent = cancelText;

        okBtn.classList.remove('btn-primary', 'btn-danger');
        okBtn.classList.add(danger ? 'btn-danger' : 'btn-primary');

        let settled = false;

        const cleanup = (result) => {
            if (settled) return;
            settled = true;
            modal.classList.remove('active');
            okBtn.removeEventListener('click', onConfirm);
            cancelBtn.removeEventListener('click', onCancel);
            closeBtn?.removeEventListener('click', onCancel);
            modal.removeEventListener('click', onBackdropClick);
            document.removeEventListener('keydown', onKeyDown);
            resolve(result);
        };

        const onConfirm = () => cleanup(true);
        const onCancel = () => cleanup(false);
        const onBackdropClick = (e) => {
            if (e.target === modal) cleanup(false);
        };
        const onKeyDown = (e) => {
            if (e.key === 'Escape') cleanup(false);
        };

        okBtn.addEventListener('click', onConfirm);
        cancelBtn.addEventListener('click', onCancel);
        closeBtn?.addEventListener('click', onCancel);
        modal.addEventListener('click', onBackdropClick);
        document.addEventListener('keydown', onKeyDown);

        modal.classList.add('active');
        okBtn.focus();
    });
}

window.confirmModal = confirmModal;

(function () {
    const END_DAY_API_BASE = 'http://localhost:3000/api';

    function endDayToast(message, type = 'success') {
        if (typeof window.showToast === 'function') {
            window.showToast(message, type);
            return;
        }

        let container = document.getElementById('toast-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'toast-container';
            container.className = 'toast-container';
            document.body.appendChild(container);
        }

        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        const span = document.createElement('span');
        span.textContent = message;
        toast.appendChild(span);
        container.appendChild(toast);

        setTimeout(() => toast.classList.add('show'), 10);
        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => toast.remove(), 250);
        }, 3000);
    }

    function ensureEndDayModal() {
        const existing = document.getElementById('end-day-modal');
        if (existing) existing.remove();

        const modal = document.createElement('div');
        modal.className = 'modal-overlay';
        modal.id = 'end-day-modal';
        modal.innerHTML = `
            <div class="card modal-card" style="max-width: 420px; text-align: center;">
                <div class="card-header" style="justify-content: center; border: none; padding-bottom: 0;">
                    <h3 class="text-danger">Clear Shift Register?</h3>
                </div>
                <p class="text-muted" style="margin: 16px 0;">
                    This logs a shift summary to daily history and resets your active register display. Calendar-based analytics and customer records remain intact.
                </p>
                <div style="display: flex; gap: 12px; justify-content: center;">
                    <button type="button" class="btn-secondary" id="cancel-end-day-btn">Cancel</button>
                    <button type="button" class="btn-primary" id="confirm-end-day-btn" style="background: var(--danger);">Yes, Clear Shift</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        return modal;
    }

    async function closeBusinessDay(modal) {
        const confirmBtn = document.getElementById('confirm-end-day-btn');
        if (confirmBtn) confirmBtn.disabled = true;

        try {
            const [salesRes, historyRes, shiftRes] = await Promise.all([
                fetch(`${END_DAY_API_BASE}/sales`),
                fetch(`${END_DAY_API_BASE}/daily-history`),
                fetch(`${END_DAY_API_BASE}/shift`)
            ]);

            const salesJson = await salesRes.json().catch(() => ({}));
            const historyJson = await historyRes.json().catch(() => ({}));
            const shiftJson = await shiftRes.json().catch(() => ({}));

            const allSales = salesJson.data || [];
            const dailyHistory = historyJson.data || [];
            const lastClearedAt = shiftJson.data?.lastClearedAt || null;
            const lastClearedMs = lastClearedAt ? new Date(lastClearedAt).getTime() : -Infinity;

            const activeSales = allSales.filter((s) => {
                if (!Number.isFinite(lastClearedMs)) return true;
                const ts = new Date(s.timestamp).getTime();
                return Number.isNaN(ts) || ts > lastClearedMs;
            });

            if (activeSales.length === 0) {
                endDayToast('No active shift sales to summarize!', 'warning');
                modal.classList.remove('active');
                return;
            }

            const totalRevenue = activeSales.reduce((sum, s) => sum + Number(s.revenue || 0), 0);
            const totalProfit = activeSales.reduce((sum, s) => sum + Number(s.profit || 0), 0);

            const dayRecord = {
                dayNumber: dailyHistory.length + 1,
                date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
                totalSalesCount: activeSales.length,
                revenue: totalRevenue,
                profit: totalProfit
            };

            const saveRes = await fetch(`${END_DAY_API_BASE}/daily-history`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(dayRecord)
            });
            if (!saveRes.ok) throw new Error('Failed to archive shift summary.');

            const clearRes = await fetch(`${END_DAY_API_BASE}/shift/clear`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ clearedAt: new Date().toISOString() })
            });
            if (!clearRes.ok) throw new Error('Failed to clear shift on server.');

            modal.classList.remove('active');
            endDayToast(`Shift cleared! ${peso(totalRevenue)} saved to daily history.`, 'success');

            if (typeof window.initDashboard === 'function' && document.getElementById('revenueChart')) {
                window.initDashboard();
            }
        } catch (err) {
            console.error('Error clearing shift:', err);
            endDayToast('Failed to clear shift on server.', 'danger');
        } finally {
            if (confirmBtn) confirmBtn.disabled = false;
        }
    }

    function initSharedEndDay() {
        const endDayBtn = document.getElementById('end-day-btn');
        if (!endDayBtn || endDayBtn.dataset.endDayBound === 'true') return;
        endDayBtn.dataset.endDayBound = 'true';

        const modal = ensureEndDayModal();
        const cancelBtn = document.getElementById('cancel-end-day-btn');
        const confirmBtn = document.getElementById('confirm-end-day-btn');

        endDayBtn.addEventListener('click', () => {
            modal.classList.add('active');
        });

        cancelBtn?.addEventListener('click', () => {
            modal.classList.remove('active');
        });

        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                modal.classList.remove('active');
            }
        });

        confirmBtn?.addEventListener('click', () => {
            closeBusinessDay(modal);
        });
    }

    document.addEventListener('DOMContentLoaded', initSharedEndDay);
    window.initSharedEndDay = initSharedEndDay;
})();