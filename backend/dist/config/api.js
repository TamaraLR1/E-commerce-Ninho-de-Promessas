"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ADMIN_URL = exports.FRONTEND_URL = exports.API_URL = void 0;
const PORT = Number(process.env.PORT) || 3333;
exports.API_URL = process.env.API_URL ||
    process.env.BACKEND_URL ||
    `http://localhost:${PORT}`;
exports.FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';
exports.ADMIN_URL = process.env.ADMIN_URL || 'http://localhost:5174';
