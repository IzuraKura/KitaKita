const API_BASE = 'http://localhost:3000/api';
const SESSION_STORAGE_KEY = 'kitakita_session_user';

const loginForm = document.getElementById('login-form');
const submitBtn = document.getElementById('login-submit-btn');
const statusBox = document.getElementById('login-status');

function showStatus(message, type = 'error') {
    if (!statusBox) return;
    statusBox.textContent = message;
    statusBox.className = `login-status-box ${type}`;
}

function clearStatus() {
    if (!statusBox) return;
    statusBox.textContent = '';
    statusBox.className = 'login-status-box';
}

function getActiveSession() {
    try {
        const raw = localStorage.getItem(SESSION_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && parsed.id ? parsed : null;
    } catch {
        return null;
    }
}

function resolveRedirectTarget(user) {
    const role = String(user?.role || '').toLowerCase().trim();
    if (role === 'customer') {
        return 'customer.html';
    }
    return 'index.html';
}

function redirectIfAuthenticated() {
    const session = getActiveSession();
    if (!session) return false;

    const targetPage = resolveRedirectTarget(session);
    const currentFile = window.location.pathname.split('/').pop() || '';
    if (currentFile !== targetPage) {
        window.location.replace(targetPage);
    }
    return true;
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

async function authenticateUser(identifier, password) {
    const res = await fetch(`${API_BASE}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            username: identifier,
            identifier,
            password
        })
    });

    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(payload.error || payload.message || 'Invalid name/ID or password.');
    }

    const userObj = payload.user || payload.data || payload;
    if (!userObj || (!userObj.id && !userObj.username && !userObj.full_name)) {
        throw new Error('Invalid authentication response from server.');
    }

    return userObj;
}

document.addEventListener('DOMContentLoaded', () => {
    redirectIfAuthenticated();
});

window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
        redirectIfAuthenticated();
    }
});

if (loginForm) {
    loginForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearStatus();

        const identifierInput = document.getElementById('username') || document.getElementById('identifier');
        const identifier = identifierInput ? identifierInput.value.trim() : '';
        const password = document.getElementById('password')?.value || '';

        if (!identifier) {
            showStatus('Please enter your name or account ID.', 'error');
            return;
        }

        if (!password) {
            showStatus('Please enter your password.', 'error');
            return;
        }

        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Signing in...';
        }

        try {
            const authenticatedUser = await authenticateUser(identifier, password);
            const savedSession = persistSession(authenticatedUser);
            const targetPage = resolveRedirectTarget(savedSession);

            showStatus(`Welcome back, ${savedSession.name}. Redirecting...`, 'success');
            setTimeout(() => {
                window.location.replace(targetPage);
            }, 300);
        } catch (error) {
            showStatus(error.message || 'Sign-in failed. Please try again.', 'error');
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Sign In';
            }
        }
    });
}