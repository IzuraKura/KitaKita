/* ==========================================================================
   POS.JS (Point of Sale & Checkout - SQLite Connected)
   ========================================================================== */

const API_INVENTORY = 'http://localhost:3000/api/inventory';
const API_SALES = 'http://localhost:3000/api/sales';
const API_USERS = 'http://localhost:3000/api/users';

let cart = [];
let activePOSCategory = 'all';
let cachedInventory = [];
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
    toast.innerHTML = `<span>${message}</span>`;

    container.appendChild(toast);

    setTimeout(() => toast.classList.add('show'), 10);

    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 250);
    }, 3000);
}

/* --- Global Initialization --- */
document.addEventListener('DOMContentLoaded', () => {
    initSidebar();
    if (document.getElementById('pos-product-grid')) {
        initPOSPage();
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

/* --- Fetch Helpers from SQLite --- */
async function fetchInventory() {
    try {
        const response = await fetch(API_INVENTORY);
        const result = await response.json();
        cachedInventory = result.data || [];
        return cachedInventory;
    } catch (error) {
        console.error('Error fetching inventory:', error);
        return [];
    }
}

async function fetchUsers() {
    try {
        const response = await fetch(API_USERS);
        const result = await response.json();
        cachedUsers = result.data || [];
        return cachedUsers;
    } catch (error) {
        console.error('Error fetching users:', error);
        return [];
    }
}

/* --- POS Page Logic --- */
async function initPOSPage() {
    await fetchInventory();
    await loadPOSAccounts();
    renderPOSGrid();
    setupCustomPriceModal();

    const checkoutBtn = document.getElementById('checkout-btn');
    const clearBtn = document.getElementById('clear-cart-btn');
    const searchInput = document.getElementById('pos-search');
    const categoryPills = document.getElementById('pos-category-pills');

    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            cart = [];
            renderCart();
        });
    }

    if (checkoutBtn) {
        checkoutBtn.addEventListener('click', processCheckout);
    }

    if (searchInput) {
        searchInput.addEventListener('input', renderPOSGrid);
    }

    if (categoryPills) {
        categoryPills.addEventListener('click', (e) => {
            const button = e.target.closest('button');
            if (!button) return;

            categoryPills.querySelectorAll('button').forEach(btn => btn.classList.remove('active'));
            button.classList.add('active');

            activePOSCategory = button.getAttribute('data-category') || 'all';
            renderPOSGrid();
        });
    }
}

async function renderPOSGrid() {
    const grid = document.getElementById('pos-product-grid');
    if (!grid) return;

    const inventory = await fetchInventory();
    const searchVal = document.getElementById('pos-search')?.value.toLowerCase() || '';

    const filteredInventory = inventory.filter(item => {
        const isAvailable = item.trackStock === 0 || item.stock > 0;
        const matchesSearch = item.name.toLowerCase().includes(searchVal);
        const matchesCategory = activePOSCategory === 'all' || item.category === activePOSCategory;

        return isAvailable && matchesSearch && matchesCategory;
    });

    const customTile = `
        <div class="pos-product-card" onclick="document.getElementById('custom-price-modal').classList.add('active')" style="border: 2px dashed var(--accent);">
            <div>
                <strong class="text-accent">+ Custom Item / Charge</strong>
                <p class="text-muted" style="font-size: 0.8rem;">Flexible amount/discount</p>
            </div>
            <strong class="text-accent">₱ Flexible</strong>
        </div>
    `;

    const productTiles = filteredInventory.map(item => `
        <div class="pos-product-card" onclick="addToCart('${item.id}')">
            <div>
                <strong>${item.name}</strong>
                <p class="text-muted" style="font-size: 0.8rem;">
                    ${item.trackStock === 0 ? 'Fresh Portion' : `Stock: ${commas(item.stock)}`}
                </p>
            </div>
            <strong class="text-accent">${peso(item.price)}</strong>
        </div>
    `).join('');

    grid.innerHTML = customTile + productTiles;
}

function setupCustomPriceModal() {
    const modal = document.getElementById('custom-price-modal');
    const priceInput = document.getElementById('custom-item-price');
    const cancelBtn = document.getElementById('cancel-custom-price-btn');
    const confirmBtn = document.getElementById('confirm-custom-price-btn');

    if (!modal) return;

    cancelBtn.onclick = () => modal.classList.remove('active');

    confirmBtn.onclick = () => {
        const val = parseFloat(priceInput.value);
        if (isNaN(val) || val <= 0) {
            showToast('Enter a valid price!', 'warning');
            return;
        }

        const customItem = {
            id: `custom_${Date.now()}`,
            name: `Custom Charge (${peso(val)})`,
            price: val,
            cost: val * 0.6,
            qty: 1,
            trackStock: 0
        };

        cart.push(customItem);
        renderCart();
        showToast(`Added Custom Charge (${peso(val)})`, 'success');
        priceInput.value = '';
        modal.classList.remove('active');
    };
}

function getMaxAvailableQty(item) {
    if (!item || item.trackStock === 0) return Infinity;
    const latestInv = cachedInventory.find(i => String(i.id) === String(item.id));
    const maxStock = latestInv ? Number(latestInv.stock) : Number(item.stock);
    return Number.isFinite(maxStock) ? Math.max(0, maxStock) : Infinity;
}

function addToCart(itemId) {
    const product = cachedInventory.find(i => i.id === itemId);
    if (!product) return;

    const cartItem = cart.find(c => c.id === itemId);
    if (cartItem) {
        const maxQty = getMaxAvailableQty(cartItem);
        if (cartItem.qty < maxQty) {
            cartItem.qty += 1;
        } else {
            showToast('Stock limit reached for this item.', 'warning');
        }
    } else {
        cart.push({
            id: product.id,
            name: product.name,
            price: product.price,
            cost: product.cost,
            qty: 1,
            trackStock: product.trackStock,
            stock: product.stock,
            category: product.category
        });
    }

    renderCart();
}

function updateCartQty(itemId, delta) {
    const index = cart.findIndex(c => String(c.id) === String(itemId));
    if (index === -1) return;

    const item = cart[index];
    const nextQty = item.qty + delta;

    if (nextQty <= 0) {
        cart.splice(index, 1);
        renderCart();
        return;
    }

    const maxQty = getMaxAvailableQty(item);
    if (nextQty > maxQty) {
        showToast(`Only ${commas(maxQty)} in stock for ${item.name}.`, 'warning');
        return;
    }

    item.qty = nextQty;
    renderCart();
}

function removeCartItem(itemId) {
    cart = cart.filter(c => String(c.id) !== String(itemId));
    renderCart();
}

function renderCart() {
    const cartList = document.getElementById('cart-list');
    const totalEl = document.getElementById('cart-total');
    const subtotalEl = document.getElementById('cart-subtotal');
    const checkoutBtn = document.getElementById('checkout-btn');

    if (!cartList) return;

    if (cart.length === 0) {
        cartList.innerHTML = `<li class="empty-state"><p class="text-muted">Cart is empty. Tap products to add.</p></li>`;
        totalEl.textContent = '₱0.00';
        subtotalEl.textContent = '₱0.00';
        checkoutBtn.disabled = true;
        return;
    }

    let subtotal = 0;
    cartList.innerHTML = cart.map(item => {
        const itemTotal = item.price * item.qty;
        subtotal += itemTotal;
        const maxQty = getMaxAvailableQty(item);
        const atMax = item.qty >= maxQty;
        const catTag = item.category ? `<span class="order-line-tag">${item.category}</span>` : '';

        return `
            <li class="order-line">
                <div class="order-line-top">
                    <span class="order-line-name" title="${item.name}">${item.name}</span>
                    ${catTag}
                </div>

                <div class="order-line-bottom">
                    <span class="order-line-sub">${peso(item.price)}</span>

                    <div class="order-line-actions">
                        <div class="qty-control">
                            <button type="button" class="qty-btn" onclick="updateCartQty('${item.id}', -1)" title="Decrease quantity">−</button>
                            <span class="qty-value">${commas(item.qty)}</span>
                            <button type="button" class="qty-btn" onclick="updateCartQty('${item.id}', 1)" ${atMax ? 'disabled' : ''} title="Increase quantity">+</button>
                        </div>

                        <button type="button" class="order-remove-btn" onclick="removeCartItem('${item.id}')" title="Remove item" aria-label="Remove ${item.name}">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <polyline points="3 6 5 6 21 6"/>
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                            </svg>
                        </button>
                    </div>
                </div>
            </li>`;
    }).join('');

    subtotalEl.textContent = `${peso(subtotal)}`;
    totalEl.textContent = `${peso(subtotal)}`;
    checkoutBtn.disabled = false;
}

async function processCheckout() {
    if (cart.length === 0) return;

    const customerSelect = document.getElementById('pos-customer-select');
    const selectedUserId = customerSelect ? customerSelect.value : 'walkin';

    let totalRevenue = 0;
    let totalCost = 0;
    for (const cartItem of cart) {
        totalRevenue += cartItem.price * cartItem.qty;
        totalCost += (cartItem.cost || 0) * cartItem.qty;
    }

    let targetUser = null;
    if (selectedUserId !== 'walkin') {
        targetUser = cachedUsers.find(u => u.id === selectedUserId);
        if (targetUser) {
            const currentBalance = Number(targetUser.balance) || 0;
            const projectedBalance = currentBalance + totalRevenue;

            if (projectedBalance > MAX_UTANG_LIMIT) {
                showToast(
                    `UTANG FROZEN: ${targetUser.full_name}'s balance (${peso(currentBalance)}) + order (${peso(totalRevenue)}) exceeds the ${peso(MAX_UTANG_LIMIT)} limit!`,
                    'danger'
                );
                return;
            }
        }
    }

    for (const cartItem of cart) {
        const invItem = cachedInventory.find(i => i.id === cartItem.id);
        if (invItem && invItem.trackStock !== 0) {
            invItem.stock = Math.max(0, invItem.stock - cartItem.qty);

            await fetch(API_INVENTORY, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(invItem)
            });
        }
    }

    if (targetUser) {
        const newBalance = (Number(targetUser.balance) || 0) + totalRevenue;
        await fetch(`${API_USERS}/balance`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: targetUser.id, balance: newBalance })
        });
    }

    const saleRecord = {
        id: Date.now().toString(),
        timestamp: new Date().toISOString(),
        revenue: totalRevenue,
        profit: totalRevenue - totalCost,
        userId: selectedUserId !== 'walkin' ? selectedUserId : null,
        items: cart
    };

    try {
        await fetch(API_SALES, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(saleRecord)
        });

        showToast('Sale completed successfully!', 'success');
        cart = [];
        renderCart();
        await fetchInventory();
        renderPOSGrid();
        await loadPOSAccounts();
    } catch (error) {
        console.error('Checkout error:', error);
        showToast('Failed to record sale on server.', 'danger');
    }
}

async function loadPOSAccounts() {
    const select = document.getElementById('pos-customer-select');
    if (!select) return;

    const users = await fetchUsers();
    const customerAccounts = users.filter(u => u.role === 'customer');

    let optionsHtml = `<option value="walkin">Walk-in Customer (General Cash)</option>`;

    customerAccounts.forEach(acc => {
        const isFrozen = (Number(acc.balance) || 0) >= MAX_UTANG_LIMIT;
        const freezeTag = isFrozen ? ' [FROZEN - LIMIT REACHED]' : '';
        optionsHtml += `<option value="${acc.id}">${acc.full_name} (@${acc.username}) - Tab Balance: ${peso(acc.balance)}${freezeTag}</option>`;
    });

    select.innerHTML = optionsHtml;
}

window.addToCart = addToCart;
window.updateCartQty = updateCartQty;
window.removeCartItem = removeCartItem;