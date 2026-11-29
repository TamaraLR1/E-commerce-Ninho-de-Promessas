import { Router } from 'express';
import { cancelamentoTardioAdminController } from '../controllers/cancelamentoTardioAdminController';
import { ensureAdminAuthenticated } from '../middlewares/authAdminMiddleware';

const router = Router();

// Rotas esperadas pelo AdminDashboard.tsx
router.post(
  '/pedidos/:id/cancelar-com-estorno',
  ensureAdminAuthenticated,
  cancelamentoTardioAdminController.cancelarComEstorno
);

router.get(
  '/pedidos/:id/conferir-mercadopago',
  ensureAdminAuthenticated,
  cancelamentoTardioAdminController.conferirMercadoPago
);

router.get(
  '/pedidos/:id/checar-estoque',
  ensureAdminAuthenticated,
  cancelamentoTardioAdminController.checarEstoque
);

router.post(
  '/pedidos/:id/confirmar-apos-expiracao',
  ensureAdminAuthenticated,
  cancelamentoTardioAdminController.confirmarAposExpiracao
);

router.post(
  '/pedidos/:id/ajustar-itens',
  ensureAdminAuthenticated,
  cancelamentoTardioAdminController.ajustarItens
);

// Rotas alternativas mantidas por compatibilidade
router.post(
  '/admin/pedidos/:id/cancelar',
  ensureAdminAuthenticated,
  cancelamentoTardioAdminController.cancelarComEstorno
);

router.get(
  '/admin/pedidos/:id/auditar-tardio',
  ensureAdminAuthenticated,
  cancelamentoTardioAdminController.auditarPagamentoTardio
);

router.post(
  '/admin/pedidos/:id/resolver-tardio',
  ensureAdminAuthenticated,
  cancelamentoTardioAdminController.resolverPagamentoTardio
);

export { router as cancelamentoTardioAdminRoutes };