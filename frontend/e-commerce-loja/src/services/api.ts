import axios, { AxiosError } from 'axios';

export const SESSION_EXPIRED_EVENT = 'loja:session-expired';

const isDev = import.meta.env.VITE_APP_ENV === 'development';

const RAW_API_URL: string =
  (isDev ? import.meta.env.VITE_API_URL_DEV : import.meta.env.VITE_API_URL) ||
  import.meta.env.VITE_API_URL ||
  'https://api.ninhodepromessas.com.br';

const BASE_URL = RAW_API_URL.replace(/\/+$/, '').replace(/\/api$/, '');

export const api = axios.create({
  baseURL: `${BASE_URL}/api`,
  withCredentials: true,
});

let isHandling401 = false;

api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    const status = error.response?.status;
    const url = error.config?.url || '';

    const isLoginRequest = url.includes('/login');
    const isPerfilCheck = url.includes('/perfil') && (error.config?.method || '').toLowerCase() === 'get';

    if (status === 401 && !isLoginRequest && !isPerfilCheck) {
      if (!isHandling401) {
        isHandling401 = true;
        window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));

        if (window.location.pathname !== '/login') {
          window.location.replace('/login');
        }

        setTimeout(() => {
          isHandling401 = false;
        }, 800);
      }
    }

    return Promise.reject(error);
  }
);