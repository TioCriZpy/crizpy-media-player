import { useState, useEffect, useRef } from 'react';

const API_BASE = '/api';

export function useAuth() {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('session_token') || null);
  const [authError, setAuthError] = useState(null);
  const validatedTokenRef = useRef(null);

  const clearLocalSession = () => {
    validatedTokenRef.current = null;
    setToken(null);
    setUser(null);
    localStorage.removeItem('session_token');
    localStorage.removeItem('user');
    window.dispatchEvent(new Event('crizpy-auth-changed'));
  };

  const logout = async () => {
    const currentToken = localStorage.getItem('session_token');
    try {
      const headers = {};
      if (currentToken) headers['x-session-token'] = currentToken;
      await fetch(`${API_BASE}/auth/logout`, {
        method: 'POST',
        headers,
      });
    } catch (e) {
      console.error('Error logging out:', e);
    }
    clearLocalSession();
  };

  useEffect(() => {
    let cancelled = false;

    if (token && validatedTokenRef.current === token) {
      return () => { cancelled = true; };
    }

    (async () => {
      try {
        const headers = {};
        if (token) headers['x-session-token'] = token;

        const res = await fetch(`${API_BASE}/auth/session`, { headers });
        if (cancelled) return;

        if (res.ok) {
          const data = await res.json();
          const activeToken = data.session_token || token;
          validatedTokenRef.current = activeToken;
          if (activeToken) {
            localStorage.setItem('session_token', activeToken);
            if (activeToken !== token) setToken(activeToken);
          }
          if (data.user) {
            localStorage.setItem('user', JSON.stringify(data.user));
            setUser(data.user);
          }
          window.dispatchEvent(new Event('crizpy-auth-changed'));
        } else if (res.status === 401 || res.status === 403) {
          if (token) {
            clearLocalSession();
            setAuthError('Tu acceso fue revocado o debes iniciar sesión nuevamente con Discord.');
          }
        }
      } catch (e) {
        console.error('Error checking session:', e);
      }
    })();

    return () => { cancelled = true; };
  }, [token]);

  const login = async () => {
    try {
      setAuthError(null);
      const res = await fetch(`${API_BASE}/auth/url`);
      const data = await res.json();
      window.location.href = data.url;
    } catch (e) {
      console.error('Error fetching login URL:', e);
      setAuthError('No se pudo iniciar sesión con Discord.');
    }
  };

  const handleCallback = async (code) => {
    try {
      setAuthError(null);
      const res = await fetch(`${API_BASE}/auth/callback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
      });
      if (res.ok) {
        const data = await res.json();
        validatedTokenRef.current = data.session_token;
        localStorage.setItem('session_token', data.session_token);
        localStorage.setItem('user', JSON.stringify(data.user));
        setToken(data.session_token);
        setUser(data.user);
        window.dispatchEvent(new Event('crizpy-auth-changed'));
        return true;
      }
      let errMsg = 'Acceso denegado: no estás en la whitelist ni compartes servidor con Radio CriZpy.';
      try {
        const errData = await res.json();
        if (errData?.detail) errMsg = errData.detail;
      } catch {}
      setAuthError(errMsg);
    } catch (e) {
      console.error('Error in auth callback:', e);
      setAuthError('Error al validar el acceso con el servidor.');
    }
    return false;
  };

  return { user, token, authError, setAuthError, login, logout, handleCallback };
}
