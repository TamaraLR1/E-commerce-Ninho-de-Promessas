import { useState, useEffect, useCallback } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { AdminDashboard } from './features/admin/AdminDashboard';
import { AdminLogin } from './features/auth/components/LoginForm/AdminLogin';

axios.defaults.withCredentials = true;

export const ADMIN_SESSION_EXPIRED_EVENT = 'admin:session-expired';

export function triggerAdminSessionExpired() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ADMIN_SESSION_EXPIRED_EVENT));
  }
}

function AppRoutes() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    return localStorage.getItem('@EcommerceAdmin:logged') === 'true';
  });
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  const handleSessionExpired = useCallback(() => {
    localStorage.removeItem('@EcommerceAdmin:logged');
    setIsAuthenticated(false);
    navigate('/login', { replace: true });
  }, [navigate]);

  useEffect(() => {
    window.addEventListener(ADMIN_SESSION_EXPIRED_EVENT, handleSessionExpired);
    return () => {
      window.removeEventListener(ADMIN_SESSION_EXPIRED_EVENT, handleSessionExpired);
    };
  }, [handleSessionExpired]);

  useEffect(() => {
    const interceptorId = axios.interceptors.response.use(
      (response) => response,
      (error) => {
        const requestUrl = String(error?.config?.url || '');
        const isLoginRequest = requestUrl.includes('/login');

        if (error?.response?.status === 401 && !isLoginRequest) {
          handleSessionExpired();
        }
        return Promise.reject(error);
      }
    );

    return () => {
      axios.interceptors.response.eject(interceptorId);
    };
  }, [handleSessionExpired]);

  useEffect(() => {
    setLoading(false);
  }, []);

  if (loading) {
    return null;
  }

  const handleLoginSuccess = () => {
    localStorage.setItem('@EcommerceAdmin:logged', 'true');
    setIsAuthenticated(true);
    navigate('/', { replace: true });
  };

  return (
    <Routes>
      <Route
        path="/login"
        element={!isAuthenticated ? <AdminLogin onLoginSuccess={handleLoginSuccess} /> : <Navigate to="/" replace />}
      />

      <Route
        path="/"
        element={isAuthenticated ? <AdminDashboard /> : <Navigate to="/login" replace />}
      />

      <Route
        path="/dashboard"
        element={isAuthenticated ? <AdminDashboard /> : <Navigate to="/login" replace />}
      />

      <Route path="*" element={<Navigate to={isAuthenticated ? "/" : "/login"} replace />} />
    </Routes>
  );
}

function App() {
  return (
    <Router>
      <AppRoutes />
    </Router>
  );
}

export default App;