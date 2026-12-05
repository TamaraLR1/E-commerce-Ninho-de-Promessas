"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.pedidoRoutes = void 0;
const express_1 = require("express");
const pedidoController_1 = require("../controllers/pedidoController");
const auth_1 = require("../middlewares/auth");
const authAdminMiddleware_1 = require("../middlewares/authAdminMiddleware");
const router = (0, express_1.Router)();
exports.pedidoRoutes = router;
// ==========================================
// ROTAS DO CLIENTE / COMPRADOR (E-COMMERCE)
// ==========================================
// Histórico "Meus Pedidos" do cliente logado
router.get('/pedidos/meus', auth_1.authMiddleware, pedidoController_1.pedidoController.listarMeusPedidos);
// Rota para refazer/atualizar o pagamento do pedido existente (sem gerar ID novo)
router.post('/pedidos/:id/atualizar-pagamento', auth_1.authMiddleware, pedidoController_1.pedidoController.atualizarPagamentoExistente);
// ==========================================
// ROTAS EXCLUSIVAS DO PAINEL ADMIN
// ==========================================
// Lista TODOS os pedidos da loja
router.get('/pedidos', authAdminMiddleware_1.ensureAdminAuthenticated, pedidoController_1.pedidoController.listarTodosPedidos);
// Registrar compra no balcão / WhatsApp pelo painel admin
router.post('/pedidos/balcao', authAdminMiddleware_1.ensureAdminAuthenticated, pedidoController_1.pedidoController.criarPedidoBalcao);
// Registrar troca de peça / variação no pedido pelo painel admin
router.post('/pedidos/:id/registrar-troca', authAdminMiddleware_1.ensureAdminAuthenticated, pedidoController_1.pedidoController.registrarTrocaPedido);
// Gerar link de pagamento para diferença de troca pelo painel admin
router.post('/pedidos/:id/gerar-link-diferenca', authAdminMiddleware_1.ensureAdminAuthenticated, pedidoController_1.pedidoController.gerarLinkDiferenca);
// Atualização de Status (Admin)
router.patch('/pedidos/:id/status', authAdminMiddleware_1.ensureAdminAuthenticated, pedidoController_1.pedidoController.atualizarStatus);
// Atualização de Rastreio (Admin)
router.patch('/pedidos/:id/rastreio', authAdminMiddleware_1.ensureAdminAuthenticated, pedidoController_1.pedidoController.atualizarRastreio);
// ==========================================
// DETALHES DO PEDIDO (ADMIN)
// ==========================================
router.get('/pedidos/:id', authAdminMiddleware_1.ensureAdminAuthenticated, pedidoController_1.pedidoController.buscarPorId);
