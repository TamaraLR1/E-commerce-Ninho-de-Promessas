import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import cookieParser from 'cookie-parser';
import cors from 'cors';

import { authRoutes } from './routes/authRoutes';
import adminRoutes from './routes/adminRoutes';
import { clienteAdminRoutes } from './routes/clienteAdminRoutes';
import { cancelamentoTardioAdminRoutes } from './routes/cancelamentoTardioAdminRoutes';
import categoriaRoutes from './routes/categoriaRoutes';
import tamanhoRoutes from './routes/tamanhoRoutes';
import corRoutes from './routes/corRoutes';
import { produtoRoutes } from './routes/produtoRoutes';
import estoqueRoutes from './routes/estoqueRoutes';
import motivoRoutes from './routes/motivoRoutes';
import { pagamentoRoutes } from './routes/pagamentoRoutes';
import { pedidoRoutes } from './routes/pedidoRoutes';
import { freteRoutes } from './routes/freteRoutes';
import { carrinhoRoutes } from './routes/carrinhoRoutes';
import { cupomRoutes } from './routes/cupomRoutes';
import { relatorioRoutes } from './routes/relatorioRoutes';
import checkoutRoutes from './routes/checkoutRoutes';
import { empresaRoutes } from './routes/empresaRoutes';
import notaFiscalRoutes from './routes/notaFiscalRoutes';

import { initSocket, socketMiddleware } from './socket';
import { iniciarWorkerExpiracaoPedidos } from './jobs/expiracaoPedidosJob';
import { iniciarWorkerFilaNfe } from './jobs/nfeFilaWorker';

const app = express();
const server = http.createServer(app);

initSocket(server);

const UPLOADS_PATH = path.join(__dirname, '..', 'uploads');

const extraOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const allowedOrigins = Array.from(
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

app.use(
  express.json({
    verify: (req, _res, buf) => {
      (req as any).rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);

app.use(socketMiddleware);

// Garante que o CORS seja aplicado nas imagens estáticas da pasta uploads
app.use(
  '/uploads',
  cors({ origin: allowedOrigins, credentials: true }),
  express.static(UPLOADS_PATH)
);

app.get('/api/health', (_req, res) => {
  res.status(200).json({ status: 'ok', service: 'ninho-de-promessas-api' });
});

app.use('/api', authRoutes);
app.use('/api', adminRoutes);
app.use('/api', clienteAdminRoutes);
app.use('/api', cancelamentoTardioAdminRoutes);
app.use('/api', categoriaRoutes);
app.use('/api', tamanhoRoutes);
app.use('/api', corRoutes);
app.use('/api', produtoRoutes);
app.use('/api', estoqueRoutes);
app.use('/api', motivoRoutes);
app.use('/api', pagamentoRoutes);
app.use('/api', pedidoRoutes);
app.use('/api', freteRoutes);
app.use('/api', carrinhoRoutes);
app.use('/api', cupomRoutes);
app.use('/api', relatorioRoutes);
app.use('/api/checkout', checkoutRoutes);
app.use('/api', empresaRoutes);
app.use('/api/bling', notaFiscalRoutes);

const PORT = Number(process.env.PORT) || 3333;

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Servidor rodando na porta ${PORT}`);

  iniciarWorkerExpiracaoPedidos();
  iniciarWorkerFilaNfe();
});