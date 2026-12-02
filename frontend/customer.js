const API_BASE = 'http://localhost:3000/api';
const SESSION_STORAGE_KEY = 'kitakita_session_user';

let currentUser = null;
let allTransactions = [];

function formatPeso(amount) {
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

function renderSummary(user, transactions) {
    const displayName = user.full_name || user.name || user.username || 'Customer';
    const balance = Number(user.balance) || 0;

    document.getElementById('customer-header-user').textContent = `@${user.username || displayName}`;
    document.getElementById('customer-welcome-title').textContent = `Welcome, ${displayName}`;

    const balanceEl = document.getElementById('customer-balance-value');
    const balanceStatusEl = document.getElementById('customer-balance-status');

    balanceEl.textContent = formatPeso(balance);
    if (balance > 0) {
        balanceEl.classList.add('has-balance');
        balanceEl.classList.remove('settled');
        balanceStatusEl.textContent = 'Unpaid tab balance — settle at the store counter';
    } else {
        balanceEl.classList.add('settled');
        balanceEl.classList.remove('has-balance');
        balanceStatusEl.textContent = 'All settled — no outstanding balance';
    }

    const totalSpent = transactions.reduce((sum, tx) => sum + (Number(tx.revenue) || 0), 0);
    document.getElementById('customer-tx-count').textContent = String(transactions.length);
    document.getElementById('customer-total-spent').textContent = formatPeso(totalSpent);
}

function renderTransactions(transactions) {
    const container = document.getElementById('customer-history-list');
    container.innerHTML = '';

    if (!transactions.length) {
        const empty = document.createElement('div');
        empty.className = 'customer-empty-state';
        empty.innerHTML = `
            <h3>No transactions found</h3>
            <p>Purchases or tab charges linked to your account will appear here.</p>
        `;
        container.appendChild(empty);
        return;
    }

    transactions.forEach((tx) => {
        const items = parseSaleItems(tx.items);
        const card = document.createElement('article');
        card.className = 'customer-tx-card';

        const itemsHtml = items.length
            ? items
                  .map((item) => {
                      const name = item.name || item.title || 'Item';
                      const qty = Number(item.qty ?? item.quantity ?? 1);
                      const unitPrice = Number(item.price ?? item.unitPrice ?? 0);
                      const lineTotal = Number(item.subtotal ?? unitPrice * qty);
                      return `
                        <li class="customer-tx-item-row">
                            <span class="customer-tx-item-name">${escapeHtml(name)} <small>×${qty}</small></span>
                            <span class="customer-tx-item-price">${formatPeso(lineTotal)}</span>
                        </li>
                      `;
                  })
                  .join('')
            : `<li class="customer-tx-item-row"><span class="customer-tx-item-name">Recorded transaction</span><span class="customer-tx-item-price">${formatPeso(tx.revenue)}</span></li>`;

        card.innerHTML = `
            <div class="customer-tx-top">
                <div>
                    <span class="customer-tx-id">Receipt #${escapeHtml(String(tx.id || '—'))}</span>
                    <div class="customer-tx-date">${escapeHtml(formatDateTime(tx.timestamp))}</div>
                </div>
                <div class="customer-tx-total">${formatPeso(tx.revenue)}</div>
            </div>
            <ul class="customer-tx-items">
                ${itemsHtml}
            </ul>
        `;

        container.appendChild(card);
    });
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function applySearchFilter() {
    const query = document.getElementById('customer-search-input').value.trim().toLowerCase();
    if (!query) {
        renderTransactions(allTransactions);
        return;
    }

    const filtered = allTransactions.filter((tx) => {
        const idMatch = String(tx.id || '').toLowerCase().includes(query);
        const dateMatch = formatDateTime(tx.timestamp).toLowerCase().includes(query);
        const items = parseSaleItems(tx.items);
        const itemMatch = items.some((item) =>
            String(item.name || item.title || '').toLowerCase().includes(query)
        );
        return idMatch || dateMatch || itemMatch;
    });

    renderTransactions(filtered);
}

async function loadCustomerData() {
    setBanner('Syncing latest balance and purchase history...');

    try {
        // 1. Refresh live user balance from /api/users
        const usersRes = await fetch(`${API_BASE}/users`);
        if (usersRes.ok) {
            const usersJson = await usersRes.json();
            const usersList = Array.isArray(usersJson.data) ? usersJson.data : [];
            const freshUser = usersList.find(
                (u) =>
                    String(u.id) === String(currentUser.id) ||
                    String(u.username || '').toLowerCase() === String(currentUser.username || '').toLowerCase()
            );

            if (freshUser) {
                currentUser = {
                    ...currentUser,
                    id: freshUser.id,
                    full_name: freshUser.full_name,
                    username: freshUser.username,
                    role: freshUser.role,
                    balance: Number(freshUser.balance) || 0
                };
                localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(currentUser));
            }
        }

        // 2. Fetch customer's sales history via GET /api/users/:id/sales
        const salesRes = await fetch(`${API_BASE}/users/${encodeURIComponent(currentUser.id)}/sales`);
        if (!salesRes.ok) {
            throw new Error('Could not load purchase history.');
        }

        const salesJson = await salesRes.json();
        allTransactions = Array.isArray(salesJson.data) ? salesJson.data : [];

        renderSummary(currentUser, allTransactions);
        applySearchFilter();
        setBanner('');
    } catch (error) {
        renderSummary(currentUser, allTransactions);
        setBanner(error.message || 'Unable to sync with server. Showing cached session data.', 'error');
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const sessionUser = getSessionUser();

    if (!sessionUser || !sessionUser.id) {
        window.location.href = 'login.html';
        return;
    }

    if (String(sessionUser.role || '').toLowerCase() !== 'customer') {
        window.location.href = 'index.html';
        return;
    }

    currentUser = sessionUser;
    renderSummary(currentUser, []);

    document.getElementById('customer-logout-btn').addEventListener('click', signOut);
    document.getElementById('customer-refresh-btn').addEventListener('click', loadCustomerData);
    document.getElementById('customer-search-input').addEventListener('input', applySearchFilter);

    loadCustomerData();
});

window.addEventListener('pageshow', () => {
    const sessionUser = getSessionUser();
    if (!sessionUser || !sessionUser.id) {
        window.location.replace('login.html');
    }
});