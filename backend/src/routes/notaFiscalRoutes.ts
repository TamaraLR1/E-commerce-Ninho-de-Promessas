import { Router } from 'express';
import { notaFiscalController } from '../controllers/notaFiscalController';

const router = Router();

router.get('/callback', notaFiscalController.oauthCallback);
router.post('/pedidos/emitir-lote', notaFiscalController.emitirEmLote);
router.post('/pedidos/:pedidoId/emitir', notaFiscalController.emitirPorPedido);
router.get('/pedidos/:pedidoId/status', notaFiscalController.consultarPorPedido);
router.get('/pedidos/:pedidoId/danfe', notaFiscalController.baixarDanfe);
router.get('/pedidos/:pedidoId/xml', notaFiscalController.baixarXml);
router.post('/pedidos/:pedidoId/marcar-cancelada', notaFiscalController.marcarCanceladaManual);
router.post('/pedidos/:pedidoId/resetar-nfe', notaFiscalController.resetarParaNovaEmissao);

export default router;