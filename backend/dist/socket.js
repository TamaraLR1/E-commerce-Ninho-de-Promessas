"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initSocket = initSocket;
exports.socketMiddleware = socketMiddleware;
exports.getIO = getIO;
const socket_io_1 = require("socket.io");
let io;
function normalizeOrigin(origin) {
    return typeof origin === 'string' ? origin.trim().replace(/\/+$/, '') : '';
}
function getAllowedOrigins() {
    const extraOrigins = (process.env.CORS_ORIGINS || '')
        .split(',')
        .map((origin) => normalizeOrigin(origin))
        .filter(Boolean);
    return Array.from(new Set([
        'http://localhost:5173',
        'http://localhost:5174',
        normalizeOrigin(process.env.FRONTEND_URL),
        normalizeOrigin(process.env.ADMIN_URL),
        ...extraOrigins,
    ].filter(Boolean)));
}
function initSocket(server) {
    io = new socket_io_1.Server(server, {
        cors: {
            origin: (origin, callback) => {
                const allowed = getAllowedOrigins();
                const cleanOrigin = normalizeOrigin(origin);
                // Permite requisições sem Origin (ex.: healthcheck/server-to-server) ou origens na allowlist
                if (!cleanOrigin || allowed.includes(cleanOrigin)) {
                    callback(null, true);
                }
                else {
                    console.warn(`Socket.IO bloqueou origem não autorizada: ${origin}`);
                    callback(new Error(`Origem não permitida pelo CORS: ${origin}`));
                }
            },
            methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
            credentials: true,
        },
        transports: ['polling', 'websocket'], // O polling deve vir primeiro para o Cloudflare Tunnel fazer o upgrade seguro
    });
    io.on('connection', (socket) => {
        console.log('Novo cliente conectado ao WebSocket:', socket.id);
        // Evento para o cliente (ou admin) entrar em uma sala individual de usuário
        socket.on('joinUserRoom', (userId) => {
            if (userId) {
                const room = `usuario_${userId}`;
                socket.join(room);
                console.log(`Socket ${socket.id} entrou na sala: ${room}`);
            }
        });
        // Evento para o cliente sair da sala ao desconectar/deslogar
        socket.on('leaveUserRoom', (userId) => {
            if (userId) {
                const room = `usuario_${userId}`;
                socket.leave(room);
                console.log(`Socket ${socket.id} saiu da sala: ${room}`);
            }
        });
        socket.on('disconnect', () => {
            console.log('Cliente desconectado do WebSocket:', socket.id);
        });
    });
    return io;
}
function socketMiddleware(req, _res, next) {
    req.io = io;
    next();
}
function getIO() {
    if (!io) {
        throw new Error('Socket.io não foi inicializado!');
    }
    return io;
}
