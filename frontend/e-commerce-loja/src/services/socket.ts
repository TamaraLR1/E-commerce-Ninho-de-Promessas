import { io } from 'socket.io-client';

const isDev = import.meta.env.VITE_APP_ENV === 'development';

const apiBaseUrl = (
  (isDev ? import.meta.env.VITE_API_URL_DEV : import.meta.env.VITE_API_URL) ||
  import.meta.env.VITE_API_URL ||
  'https://api.ninhodepromessas.com.br'
)
  .replace(/\/+$/, '')
  .replace(/\/api$/, '');

const SOCKET_URL = (
  (isDev ? import.meta.env.VITE_SOCKET_URL_DEV : import.meta.env.VITE_SOCKET_URL) ||
  import.meta.env.VITE_SOCKET_URL ||
  apiBaseUrl
)
  .replace(/\/+$/, '')
  .replace(/\/api$/, '');

export const socket = io(SOCKET_URL, {
  transports: ['polling', 'websocket'],
  withCredentials: true,
});