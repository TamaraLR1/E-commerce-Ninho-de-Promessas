import { Router } from 'express';
import { clienteAdminController } from '../controllers/clienteAdminController';
import { ensureAdminAuthenticated } from '../middlewares/authAdminMiddleware';

const router = Router();

router.get('/clientes', ensureAdminAuthenticated, clienteAdminController.listarClientes);
router.get('/clientes/crm', ensureAdminAuthenticated, clienteAdminController.listarClientes);
router.get('/clientes/:id/ficha', ensureAdminAuthenticated, clienteAdminController.buscarFichaCompleta);
router.put('/clientes/:id', ensureAdminAuthenticated, clienteAdminController.atualizarCliente);

router.post('/clientes/:id/anotacoes', ensureAdminAuthenticated, clienteAdminController.criarAnotacao);
router.delete('/clientes/:id/anotacoes/:anotacaoId', ensureAdminAuthenticated, clienteAdminController.excluirAnotacao);

export { router as clienteAdminRoutes };