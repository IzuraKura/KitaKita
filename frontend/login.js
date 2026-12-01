const API_BASE = 'http://localhost:3000/api';
const SESSION_STORAGE_KEY = 'kitakita_session_user';

const loginForm = document.getElementById('login-form');
const submitBtn = document.getElementById('login-submit-btn');
const statusBox = document.getElementById('login-status');

function showStatus(message, type = 'error') {
    statusBox.textContent = message;
    statusBox.className = `login-status-box ${type}`;
}

function clearStatus() {
    statusBox.textContent = '';
    statusBox.className = 'login-status-box';
}

function resolveRedirectTarget(user) {
    const role = String(user?.role || '').toLowerCase().trim();
    if (role === 'customer') {
        return 'customer.html';
    }
    return 'index.html';
}

function persistSession(user) {
    const displayName = user.full_name ?? user.name ?? user.username ?? 'User';
    const normalizedUser = {
        id: user.id ?? user._id ?? null,
        username: user.username ?? '',
        full_name: displayName,
        name: displayName,
        role: String(user.role || 'customer').toLowerCase().trim(),
        balance: Number(user.balance ?? 0)
    };
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(normalizedUser));
    return normalizedUser;
}

async function authenticateUser(username, password) {
    try {
        const loginRes = await fetch(`${API_BASE}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });

        if (loginRes.ok) {
            const payload = await loginRes.json();
            const userObj = payload.user || payload.data || payload;
            if (userObj && (userObj.id || userObj.username || userObj.role)) {
                return userObj;
            }
        }

        if (loginRes.status === 401 || loginRes.status === 403) {
            const errPayload = await loginRes.json().catch(() => ({}));
            throw new Error(errPayload.message || 'Invalid username or password.');
        }
    } catch (err) {
        if (
            err.message === 'Invalid username or password.' ||
            err.message.toLowerCase().includes('invalid') ||
            err.message.toLowerCase().includes('incorrect')
        ) {
            throw err;
        }
    }

    const usersRes = await fetch(`${API_BASE}/users`);
    if (!usersRes.ok) {
        throw new Error('Unable to reach authentication service.');
    }

    const usersJson = await usersRes.json();
    const usersList = Array.isArray(usersJson.data)
        ? usersJson.data
        : (Array.isArray(usersJson) ? usersJson : []);

    const needle = username.trim().toLowerCase();
    const matched = usersList.find(u => String(u.username ?? '').toLowerCase() === needle);

    if (!matched) {
        throw new Error('Account not found. Check your username.');
    }

    const storedPassword = matched.password ?? null;
    if (storedPassword !== null && String(storedPassword) !== password) {
        throw new Error('Incorrect password.');
    }

    return matched;
}

loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearStatus();

    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;

    if (!username) {
        showStatus('Please enter your username.', 'error');
        return;
    }

    if (!password) {
        showStatus('Please enter your password.', 'error');
        return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Signing in...';

    try {
        const authenticatedUser = await authenticateUser(username, password);
        const savedSession = persistSession(authenticatedUser);
        const targetPage = resolveRedirectTarget(savedSession);

        showStatus(`Welcome back, ${savedSession.name}. Redirecting...`, 'success');
        setTimeout(() => {
            window.location.href = targetPage;
        }, 400);
    } catch (error) {
        showStatus(error.message || 'Sign-in failed. Please try again.', 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Sign In';
    }
});