const PORT = Number(process.env.PORT) || 3333;

export const API_URL =
  process.env.API_URL ||
  process.env.BACKEND_URL ||
  `http://localhost:${PORT}`;

export const FRONTEND_URL =
  process.env.FRONTEND_URL || 'http://localhost:5173';

export const ADMIN_URL =
  process.env.ADMIN_URL || 'http://localhost:5174';