export function saveSession({ token, user }) {
  try {
    localStorage.setItem('token', token);
    localStorage.setItem('role', user.role);
    localStorage.setItem('user', JSON.stringify(user));
  } catch { }
}

export function getToken() {
  try { return localStorage.getItem('token'); } catch { return null; }
}

export function getUser() {
  try { return JSON.parse(localStorage.getItem('user')); } catch { return null; }
}

export function logout() {
  try {
    for (const key of ['token', 'role', 'user']) localStorage.removeItem(key);
  } catch { }
}
