(function () {
    const SESSION_STORAGE_KEY = 'kitakita_session_user';

    function getSession() {
        try {
            const raw = localStorage.getItem(SESSION_STORAGE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            return parsed && parsed.id ? parsed : null;
        } catch {
            return null;
        }
    }

    function enforceAdminSession() {
        const session = getSession();
        if (!session) {
            window.location.replace('login.html');
            return false;
        }
        if (String(session.role || '').toLowerCase().trim() === 'customer') {
            window.location.replace('customer.html');
            return false;
        }
        return true;
    }

    function clearSessionAndLogout() {
        localStorage.removeItem(SESSION_STORAGE_KEY);
        window.location.replace('login.html');
    }

    function bindSignOutModal() {
        const signOutBtn = document.getElementById('sign-out-btn');
        if (!signOutBtn) return;

        signOutBtn.addEventListener('click', async (event) => {
            event.preventDefault();

            if (typeof window.confirmModal !== 'function') {
                console.warn('confirmModal is not loaded on this page.');
                return;
            }

            const confirmed = typeof window.confirmModal === 'function'
                ? await window.confirmModal({
                    title: 'Sign Out?',
                    message: 'Are you sure you want to end your current session and return to the login screen?',
                    confirmText: 'Yes, Sign Out',
                    cancelText: 'Cancel',
                    danger: true
                })
                : window.confirm('Are you sure you want to end your current session and return to the login screen?');

            if (confirmed) {
                clearSessionAndLogout();
            }
        });
    }

    if (!enforceAdminSession()) return;

    document.addEventListener('DOMContentLoaded', () => {
        if (!enforceAdminSession()) return;
        bindSignOutModal();
    });

    window.addEventListener('pageshow', (event) => {
        if (event.persisted) {
            enforceAdminSession();
        }
    });
})();