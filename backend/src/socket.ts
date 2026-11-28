import { Server } from 'socket.io';
import http from 'http';
import { NextFunction, Request, Response } from 'express';

let io: Server;

function getAllowedOrigins(): string[] {
  const extraOrigins = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return Array.from(
    new Set(
      [
        'http://localhost:5173',
        'http://localhost:5174',
        process.env.FRONTEND_URL,
        process.env.ADMIN_URL,
        ...extraOrigins,
      ].filter((origin): origin is string => Boolean(origin && origin.trim()))
    )
  );
}

export function initSocket(server: http.Server) {
  io = new Server(server, {
    cors: {
      origin: getAllowedOrigins(),
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      credentials: true,
    },
    transports: ['polling', 'websocket'], // O polling deve vir primeiro para o Cloudflare Tunnel fazer o upgrade seguro
  });

  io.on('connection', (socket) => {
    console.log('Novo cliente conectado ao WebSocket:', socket.id);

    // Evento para o cliente (ou admin) entrar em uma sala individual de usuário
    socket.on('joinUserRoom', (userId: number | string) => {
      if (userId) {
        const room = `usuario_${userId}`;
        socket.join(room);
        console.log(`Socket ${socket.id} entrou na sala: ${room}`);
      }
    });

    // Evento para o cliente sair da sala ao desconectar/deslogar
    socket.on('leaveUserRoom', (userId: number | string) => {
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

export function socketMiddleware(req: Request, _res: Response, next: NextFunction) {
  (req as any).io = io;
  next();
}

export function getIO(): Server {
  if (!io) {
    throw new Error('Socket.io não foi inicializado!');
  }
  return io;
}