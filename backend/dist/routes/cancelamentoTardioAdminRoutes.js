"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.cancelamentoTardioAdminRoutes = void 0;
const express_1 = require("express");
const cancelamentoTardioAdminController_1 = require("../controllers/cancelamentoTardioAdminController");
const authAdminMiddleware_1 = require("../middlewares/authAdminMiddleware");
const router = (0, express_1.Router)();
exports.cancelamentoTardioAdminRoutes = router;
// Novas rotas de cancelamento antes do envio e devolução pós-envio (quantidade por item + reposição manual)
router.post('/pedidos/:id/simular-pos-venda', authAdminMiddleware_1.ensureAdminAuthenticated, cancelamentoTardioAdminController_1.cancelamentoTardioAdminController.simularOperacao);
router.post('/pedidos/:id/processar-pos-venda', authAdminMiddleware_1.ensureAdminAuthenticated, cancelamentoTardioAdminController_1.cancelamentoTardioAdminController.processarOperacao);
// Rotas esperadas pelo AdminDashboard.tsx
router.post('/pedidos/:id/cancelar-com-estorno', authAdminMiddleware_1.ensureAdminAuthenticated, cancelamentoTardioAdminController_1.cancelamentoTardioAdminController.cancelarComEstorno);
router.get('/pedidos/:id/conferir-mercadopago', authAdminMiddleware_1.ensureAdminAuthenticated, cancelamentoTardioAdminController_1.cancelamentoTardioAdminController.conferirMercadoPago);
router.get('/pedidos/:id/checar-estoque', authAdminMiddleware_1.ensureAdminAuthenticated, cancelamentoTardioAdminController_1.cancelamentoTardioAdminController.checarEstoque);
router.post('/pedidos/:id/confirmar-apos-expiracao', authAdminMiddleware_1.ensureAdminAuthenticated, cancelamentoTardioAdminController_1.cancelamentoTardioAdminController.confirmarAposExpiracao);
router.post('/pedidos/:id/ajustar-itens', authAdminMiddleware_1.ensureAdminAuthenticated, cancelamentoTardioAdminController_1.cancelamentoTardioAdminController.ajustarItens);
// Rotas alternativas mantidas por compatibilidade
router.post('/admin/pedidos/:id/simular-pos-venda', authAdminMiddleware_1.ensureAdminAuthenticated, cancelamentoTardioAdminController_1.cancelamentoTardioAdminController.simularOperacao);
router.post('/admin/pedidos/:id/processar-pos-venda', authAdminMiddleware_1.ensureAdminAuthenticated, cancelamentoTardioAdminController_1.cancelamentoTardioAdminController.processarOperacao);
router.post('/admin/pedidos/:id/cancelar', authAdminMiddleware_1.ensureAdminAuthenticated, cancelamentoTardioAdminController_1.cancelamentoTardioAdminController.cancelarComEstorno);
router.get('/admin/pedidos/:id/auditar-tardio', authAdminMiddleware_1.ensureAdminAuthenticated, cancelamentoTardioAdminController_1.cancelamentoTardioAdminController.auditarPagamentoTardio);
router.post('/admin/pedidos/:id/resolver-tardio', authAdminMiddleware_1.ensureAdminAuthenticated, cancelamentoTardioAdminController_1.cancelamentoTardioAdminController.resolverPagamentoTardio);
