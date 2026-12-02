/* ==========================================================================
   ACCOUNTS.JS (Customer & Staff Accounts - SQLite Connected)
   ========================================================================== */

const API_USERS = 'http://localhost:3000/api/users';
const API_REGISTER = 'http://localhost:3000/api/register';

let cachedUsers = [];

/* --- Toast Notifications --- */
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

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeJsString(value) {
    return String(value ?? '')
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'");
}

/* --- Global Initialization --- */
document.addEventListener('DOMContentLoaded', () => {
    initSidebar();
    if (document.getElementById('accounts-table-body')) {
        initAccountsPage();
    }
});

function initSidebar() {
    const sidebar = document.getElementById('sidebar');
    const sidebarToggle = document.getElementById('sidebar-toggle');

    if (sidebarToggle && sidebar) {
        sidebarToggle.addEventListener('click', () => {
            sidebar.classList.toggle('collapsed');
        });
    }
}

/* --- Fetch Users from SQLite --- */
async function fetchUsers() {
    try {
        const response = await fetch(API_USERS);
        const result = await response.json();
        cachedUsers = result.data || [];
        return cachedUsers;
    } catch (error) {
        console.error('Failed to fetch users:', error);
        showToast('Server offline or unreachable.', 'danger');
        return [];
    }
}

/* --- Accounts Page Logic --- */
async function initAccountsPage() {
    await renderAccountsTable();

    const accountModal = document.getElementById('account-modal');
    const openAccountBtn = document.getElementById('open-account-modal-btn');
    const closeAccountBtn = document.getElementById('close-account-modal-btn');
    const cancelAccountBtn = document.getElementById('cancel-account-modal-btn');
    const accountForm = document.getElementById('account-form');

    const paymentModal = document.getElementById('payment-modal');
    const closePaymentBtn = document.getElementById('close-payment-modal-btn');
    const cancelPaymentBtn = document.getElementById('cancel-payment-modal-btn');
    const paymentForm = document.getElementById('payment-form');

    const resetModal = document.getElementById('reset-password-modal');
    const closeResetBtn = document.getElementById('close-reset-password-btn');
    const cancelResetBtn = document.getElementById('cancel-reset-password-btn');
    const resetForm = document.getElementById('reset-password-form');

    const searchInput = document.getElementById('account-search');

    // Modal toggles for Registration
    const openAccountModal = () => accountModal?.classList.add('active');
    const closeAccountModal = () => {
        accountModal?.classList.remove('active');
        accountForm?.reset();
    };

    if (openAccountBtn) openAccountBtn.addEventListener('click', openAccountModal);
    if (closeAccountBtn) closeAccountBtn.addEventListener('click', closeAccountModal);
    if (cancelAccountBtn) cancelAccountBtn.addEventListener('click', closeAccountModal);

    // Modal toggles for Payment / Settlement
    const closePaymentModal = () => {
        paymentModal?.classList.remove('active');
        paymentForm?.reset();
    };

    if (closePaymentBtn) closePaymentBtn.addEventListener('click', closePaymentModal);
    if (cancelPaymentBtn) cancelPaymentBtn.addEventListener('click', closePaymentModal);

    // Modal toggles for Reset Password
    const closeResetModal = () => {
        resetModal?.classList.remove('active');
        resetForm?.reset();
    };

    if (closeResetBtn) closeResetBtn.addEventListener('click', closeResetModal);
    if (cancelResetBtn) cancelResetBtn.addEventListener('click', closeResetModal);

    // Handle New Account Registration (KK-XXXX ID, 0 initial balance, [lastname]123 fallback password)
    if (accountForm) {
        accountForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const firstName = document.getElementById('acc-first-name')?.value.trim() || '';
            const middleName = document.getElementById('acc-middle-name')?.value.trim() || '';
            const lastName = document.getElementById('acc-last-name')?.value.trim() || '';
            const rawPassword = document.getElementById('acc-password')?.value.trim() || '';

            if (!firstName || !lastName) {
                showToast('First name and last name are required.', 'danger');
                return;
            }

            const fullName = [firstName, middleName, lastName].filter(Boolean).join(' ');
            const cleanSurname = lastName.toLowerCase().replace(/\s+/g, '');
            const finalPassword = rawPassword || `${cleanSurname}123`;

            const userData = {
                first_name: firstName,
                middle_name: middleName,
                last_name: lastName,
                full_name: fullName,
                password: finalPassword,
                role: 'customer',
                balance: 0
            };

            try {
                const response = await fetch(API_REGISTER, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(userData)
                });

                const result = await response.json();
                if (response.ok && result.message === 'success') {
                    showToast(`Registered ${fullName} (${result.id}) successfully!`, 'success');
                    closeAccountModal();
                    await renderAccountsTable();
                } else {
                    showToast(result.error || 'Failed to register account.', 'danger');
                }
            } catch (error) {
                console.error('Error registering user:', error);
                showToast('Server error during registration.', 'danger');
            }
        });
    }

    // Handle Utang Payment / Settlement
    if (paymentForm) {
        paymentForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const userId = document.getElementById('pay-account-id').value;
            const payAmount = parseFloat(document.getElementById('pay-amount').value) || 0;

            const user = cachedUsers.find(u => u.id === userId);
            if (!user) return;

            const newBalance = Math.max(0, (Number(user.balance) || 0) - payAmount);

            try {
                const response = await fetch(`${API_USERS}/balance`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: userId, balance: newBalance })
                });

                const result = await response.json();
                if (result.message === 'success') {
                    showToast(`Payment of ${peso(payAmount)} recorded for ${user.full_name}!`, 'success');
                    closePaymentModal();
                    await renderAccountsTable();
                }
            } catch (error) {
                console.error('Error processing payment:', error);
                showToast('Failed to update balance on server.', 'danger');
            }
        });
    }

    // Handle Password Reset
    if (resetForm) {
        resetForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const userId = document.getElementById('reset-account-id')?.value || '';
            const customPassword = document.getElementById('reset-new-password')?.value.trim() || '';
            const user = cachedUsers.find(u => u.id === userId);
            if (!user) return;

            const lastNamePart = String(user.full_name || '').trim().split(/\s+/).pop() || 'user';
            const fallbackPassword = `${lastNamePart.toLowerCase().replace(/[^a-z0-9]/g, '')}123`;
            const newPassword = customPassword || fallbackPassword;

            try {
                const response = await fetch(`${API_USERS}/${encodeURIComponent(userId)}/reset-password`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ password: newPassword })
                });

                const result = await response.json().catch(() => ({}));
                if (response.ok && result.message === 'success') {
                    showToast(`Password reset for ${user.full_name} (${user.id}) to "${newPassword}"`, 'success');
                    closeResetModal();
                } else {
                    showToast(result.error || 'Failed to reset password.', 'danger');
                }
            } catch (error) {
                console.error('Error resetting password:', error);
                showToast('Server error while resetting password.', 'danger');
            }
        });
    }

    if (searchInput) {
        searchInput.addEventListener('input', renderAccountsTable);
    }
}

async function renderAccountsTable() {
    const tableBody = document.getElementById('accounts-table-body');
    if (!tableBody) return;

    const searchVal = document.getElementById('account-search')?.value.toLowerCase() || '';
    const users = await fetchUsers();

    // Filter only customer accounts for the ledger table
    const customers = users.filter(
        u => u.role === 'customer' && String(u.full_name || '').toLowerCase().includes(searchVal)
    );

    if (customers.length === 0) {
        tableBody.innerHTML = `
            <tr>
                <td colspan="4" class="empty-state">
                    <p class="text-muted">No customer accounts found.</p>
                </td>
            </tr>`;
        return;
    }

    const utangLimit = typeof MAX_UTANG_LIMIT === 'number' ? MAX_UTANG_LIMIT : Infinity;

    tableBody.innerHTML = customers.map(acc => {
        const balance = Number(acc.balance) || 0;
        const isFrozen = Number.isFinite(utangLimit) && balance >= utangLimit;

        const rowStyle = isFrozen ? 'style="background-color: rgba(239, 68, 68, 0.08);"' : '';
        const frozenBadge = isFrozen
            ? `<span style="display: inline-block; background-color: #ef4444; color: #ffffff; font-size: 0.7rem; font-weight: 700; padding: 2px 7px; border-radius: 999px; margin-left: 8px; letter-spacing: 0.04em; vertical-align: middle;">FROZEN</span>`
            : '';

        const safeId = escapeJsString(acc.id);
        const safeName = escapeJsString(acc.full_name);

        return `
        <tr ${rowStyle}>
            <td>
                <strong>${escapeHtml(acc.full_name)}</strong>${frozenBadge}
            </td>
            <td><code>${escapeHtml(acc.id)}</code></td>
            <td>
                <strong class="${balance > 0 ? 'text-danger' : 'text-success'}">${peso(balance)}</strong>
                ${isFrozen ? `<div style="color: #ef4444; font-size: 0.75rem; font-weight: 600;">Max limit (${peso(utangLimit)}) reached</div>` : ''}
            </td>
            <td>
                <div style="display: flex; align-items: center; gap: 8px;">
                    <button onclick="openPaymentModal('${safeId}', '${safeName}', ${balance})"
                        style="background-color: #5865f2; color: white; border: none; padding: 6px 12px; font-size: 0.85rem; font-weight: 550; border-radius: 6px; cursor: pointer; white-space: nowrap; transition: opacity 0.2s;"
                        onmouseover="this.style.opacity='0.9'" onmouseout="this.style.opacity='1'">
                        Settle / Pay
                    </button>
                    <button type="button" onclick="openResetPasswordModal('${safeId}', '${safeName}')"
                        style="background-color: #2b2f40; color: #f2f3f5; border: 1px solid rgba(255,255,255,0.12); padding: 6px 10px; font-size: 0.85rem; font-weight: 550; border-radius: 6px; cursor: pointer; white-space: nowrap;">
                        Reset Pass
                    </button>
                    <button class="btn-icon text-danger" onclick="deleteAccount('${safeId}')" title="Delete Account">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                    </button>
                </div>
            </td>
        </tr>`;
    }).join('');
}

function openPaymentModal(id, name, currentBalance) {
    const modal = document.getElementById('payment-modal');
    if (!modal) return;

    document.getElementById('pay-account-id').value = id;
    document.getElementById('pay-account-label').textContent = `Account: ${name}`;
    document.getElementById('pay-account-balance-display').textContent = `Current Balance (Utang): ${peso(currentBalance)}`;
    document.getElementById('pay-amount').value = '';

    modal.classList.add('active');
}

function openResetPasswordModal(id, name) {
    const modal = document.getElementById('reset-password-modal');
    if (!modal) return;

    document.getElementById('reset-account-id').value = id;
    document.getElementById('reset-account-label').textContent = `Account: ${name} (${id})`;
    document.getElementById('reset-new-password').value = '';

    modal.classList.add('active');
}

async function deleteAccount(id) {
    const confirmed = await confirmModal({
        title: 'Delete Customer Account',
        message: 'Are you sure you want to delete this customer account?',
        confirmText: 'Delete Account',
        cancelText: 'Cancel',
        danger: true
    });

    if (!confirmed) return;

    try {
        const response = await fetch(`${API_USERS}/${encodeURIComponent(id)}`, {
            method: 'DELETE'
        });
        const result = await response.json();
        if (result.message === 'success') {
            showToast('Account deleted from database.', 'danger');
            await renderAccountsTable();
        }
    } catch (error) {
        console.error('Error deleting account:', error);
    }
}

// Attach globally for inline HTML template triggers
window.openPaymentModal = openPaymentModal;
window.openResetPasswordModal = openResetPasswordModal;
window.deleteAccount = deleteAccount;