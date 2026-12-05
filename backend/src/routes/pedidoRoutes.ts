import { Router } from 'express';
import { pedidoController } from '../controllers/pedidoController';
import { authMiddleware } from '../middlewares/auth';
import { ensureAdminAuthenticated } from '../middlewares/authAdminMiddleware';

const router = Router();

// ==========================================
// ROTAS DO CLIENTE / COMPRADOR (E-COMMERCE)
// ==========================================

// Histórico "Meus Pedidos" do cliente logado
router.get('/pedidos/meus', authMiddleware, pedidoController.listarMeusPedidos);

// Rota para refazer/atualizar o pagamento do pedido existente (sem gerar ID novo)
router.post(
  '/pedidos/:id/atualizar-pagamento',
  authMiddleware,
  pedidoController.atualizarPagamentoExistente
);

// ==========================================
// ROTAS EXCLUSIVAS DO PAINEL ADMIN
// ==========================================

// Lista TODOS os pedidos da loja
router.get('/pedidos', ensureAdminAuthenticated, pedidoController.listarTodosPedidos);

// Registrar compra no balcão / WhatsApp pelo painel admin
router.post('/pedidos/balcao', ensureAdminAuthenticated, pedidoController.criarPedidoBalcao);

// Registrar troca de peça / variação no pedido pelo painel admin
router.post(
  '/pedidos/:id/registrar-troca',
  ensureAdminAuthenticated,
  pedidoController.registrarTrocaPedido
);

// Gerar link de pagamento para diferença de troca pelo painel admin
router.post(
  '/pedidos/:id/gerar-link-diferenca',
  ensureAdminAuthenticated,
  pedidoController.gerarLinkDiferenca
);

// Atualização de Status (Admin)
router.patch('/pedidos/:id/status', ensureAdminAuthenticated, pedidoController.atualizarStatus);

// Atualização de Rastreio (Admin)
router.patch('/pedidos/:id/rastreio', ensureAdminAuthenticated, pedidoController.atualizarRastreio);

// ==========================================
// DETALHES DO PEDIDO (ADMIN)
// ==========================================

router.get('/pedidos/:id', ensureAdminAuthenticated, pedidoController.buscarPorId);

export { router as pedidoRoutes };