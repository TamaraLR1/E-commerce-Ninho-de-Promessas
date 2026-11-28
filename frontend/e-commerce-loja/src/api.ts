import axios from 'axios';

const isDev = import.meta.env.VITE_APP_ENV === 'development';

const rawBaseUrl =
  (isDev ? import.meta.env.VITE_API_URL_DEV : import.meta.env.VITE_API_URL) ||
  import.meta.env.VITE_API_URL ||
  'https://api.ninhodepromessas.com.br';

const normalizedOrigin = rawBaseUrl.replace(/\/+$/, '').replace(/\/api$/, '');
const baseURL = `${normalizedOrigin}/api`;

const api = axios.create({
  baseURL,
  withCredentials: true,
});

export default api;