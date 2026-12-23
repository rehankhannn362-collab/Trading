import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getAuthToken, setAuthToken, setUnauthorizedHandler } from '../services/api.js';

const AuthContext = createContext(null);
const TOKEN_KEY = 'apextrade.session.token';

function readStoredToken() {
  try { return window.sessionStorage.getItem(TOKEN_KEY); }
  catch { return null; }
}

function storeToken(token) {
  try {
    if (token) window.sessionStorage.setItem(TOKEN_KEY, token);
    else window.sessionStorage.removeItem(TOKEN_KEY);
  } catch {}
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('loading');

  const clearSession = useCallback(() => {
    setAuthToken(null);
    storeToken(null);
    setUser(null);
    setStatus('anonymous');
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clearSession);
    const token = readStoredToken();
    if (!token) {
      setStatus('anonymous');
      return () => setUnauthorizedHandler(null);
    }

    setAuthToken(token);
    api.getCurrentUser()
      .then(currentUser => {
        setUser(currentUser);
        setStatus('authenticated');
      })
      .catch(() => clearSession());

    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  const startSession = useCallback(session => {
    setAuthToken(session.token);
    storeToken(session.token);
    setUser(session.user);
    setStatus('authenticated');
  }, []);

  const login = useCallback(async credentials => {
    const session = await api.login(credentials);
    startSession(session);
    return session.user;
  }, [startSession]);

  const register = useCallback(async credentials => {
    const session = await api.register(credentials);
    startSession(session);
    return session.user;
  }, [startSession]);

  const logout = useCallback(async () => {
    try {
      if (getAuthToken()) await api.logout();
    } finally {
      clearSession();
    }
  }, [clearSession]);

  return <AuthContext.Provider value={{ user, status, login, register, logout }}>
    {children}
  </AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
