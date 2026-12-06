"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.notaFiscalController = void 0;
exports.formatarPedidoFiscal = formatarPedidoFiscal;
const prisma_1 = require("../lib/prisma");
const socket_1 = require("../socket");
const blingService_1 = require("../services/blingService");
// 🔧 Função auxiliar para padronizar dados fiscais e serializar BigInt com segurança
function formatarPedidoFiscal(pedido) {
    if (!pedido)
        return null;
    return {
        blingNfeId: pedido.blingNfeId ? String(pedido.blingNfeId) : null,
        nfeNumero: pedido.nfeNumero || null,
        nfeSerie: pedido.nfeSerie || null,
        chaveAcessoNfe: pedido.chaveAcessoNfe || null,
        nfeStatus: pedido.nfeStatus || null,
        nfeDataAutorizacao: pedido.nfeDataAutorizacao || null,
        nfeLinkDanfe: pedido.nfeLinkDanfe || null,
        nfeLinkXml: pedido.nfeLinkXml || null,
        nfeErroMensagem: pedido.nfeErroMensagem || null,
        temNfeAutorizada: Boolean(pedido.nfeStatus === 'AUTORIZADA' && pedido.chaveAcessoNfe),
    };
}
function extrairAdminId(req) {
    const rawAdminId = req.admin?.id ||
        req.admin?.adminId ||
        req.user?.id ||
        req.user?.adminId ||
        req.userId;
    const parsed = rawAdminId ? Number(rawAdminId) : null;
    return parsed && !Number.isNaN(parsed) ? parsed : null;
}
function emitirEventoNotaFiscal(req, pedido) {
    if (!pedido)
        return formatarPedidoFiscal(pedido);
    const fiscal = formatarPedidoFiscal(pedido);
    const payload = {
        pedidoId: pedido.id,
        ...fiscal,
    };
    const io = req.io || (0, socket_1.getIO)();
    if (io) {
        if (pedido.userId) {
            io.to(`usuario_${pedido.userId}`).emit('notaFiscalAtualizada', payload);
        }
        io.emit('notaFiscalAtualizada', payload);
    }
    return fiscal;
}
exports.notaFiscalController = {
    async oauthCallback(req, res) {
        try {
            const code = req.query.code;
            if (!code) {
                return res
                    .status(400)
                    .json({ message: 'Parâmetro "code" não informado no callback.' });
            }
            const resultado = await (0, blingService_1.trocarCodePorToken)(code);
            return res.status(200).json({
                message: 'Integração com o Bling autorizada com sucesso!',
                expiresAt: resultado.expiresAt,
            });
        }
        catch (error) {
            console.error('Erro no callback OAuth do Bling:', error?.response?.data || error.message);
            return res.status(500).json({
                message: error?.message || 'Erro interno ao concluir autorização com o Bling.',
            });
        }
    },
    async emitirPorPedido(req, res) {
        try {
            const pedidoId = Array.isArray(req.params.pedidoId)
                ? req.params.pedidoId[0]
                : String(req.params.pedidoId);
            const adminId = extrairAdminId(req);
            if (!pedidoId) {
                return res
                    .status(400)
                    .json({ message: 'ID do pedido não informado.' });
            }
            const { jaEmitida, enfileirada, pedido } = await (0, blingService_1.enfileirarNfeDoPedido)(pedidoId);
            if (adminId && enfileirada) {
                await prisma_1.prisma.logAtividade.create({
                    data: {
                        adminId,
                        acao: `Enfileirou emissão de NF-e do pedido #${pedido.numeroPedido}`.slice(0, 240),
                    },
                });
            }
            const fiscal = formatarPedidoFiscal(pedido);
            const statusHttp = jaEmitida ? 200 : enfileirada ? 202 : 200;
            return res.status(statusHttp).json({
                message: jaEmitida
                    ? 'Nota fiscal já estava autorizada para este pedido.'
                    : enfileirada
                        ? 'Pedido adicionado à fila de emissão de NF-e.'
                        : 'Pedido já se encontra na fila ou em processamento de NF-e.',
                jaEmitida,
                enfileirada,
                fiscal,
            });
        }
        catch (error) {
            const detalhes = error?.response?.data?.error?.description ||
                error?.response?.data ||
                error.message;
            console.error('Erro ao enfileirar NF-e por pedido:', detalhes);
            return res.status(500).json({
                message: 'Erro interno ao enfileirar nota fiscal no Bling.',
                detalhes,
            });
        }
    },
    async emitirEmLote(req, res) {
        try {
            const { pedidoIds } = req.body;
            const adminId = extrairAdminId(req);
            if (!Array.isArray(pedidoIds) || pedidoIds.length === 0) {
                return res
                    .status(400)
                    .json({ message: 'Informe ao menos um ID de pedido em pedidoIds.' });
            }
            const { totalEnfileirados } = await (0, blingService_1.enfileirarNfeEmLote)(pedidoIds);
            if (adminId && totalEnfileirados > 0) {
                await prisma_1.prisma.logAtividade.create({
                    data: {
                        adminId,
                        acao: `Enfileirou emissão de NF-e em lote (${totalEnfileirados} pedido(s))`.slice(0, 240),
                    },
                });
            }
            const pedidosAtualizados = await prisma_1.prisma.pedido.findMany({
                where: { id: { in: pedidoIds } },
            });
            return res.status(202).json({
                message: `${totalEnfileirados} pedido(s) adicionado(s) à fila de emissão de NF-e.`,
                totalEnfileirados,
                pedidosFiscais: pedidosAtualizados.map((p) => ({
                    pedidoId: p.id,
                    ...formatarPedidoFiscal(p),
                })),
            });
        }
        catch (error) {
            const detalhes = error?.response?.data?.error?.description ||
                error?.response?.data ||
                error.message;
            console.error('Erro ao enfileirar NF-e em lote:', detalhes);
            return res.status(500).json({
                message: 'Erro interno ao enfileirar lote de notas fiscais no Bling.',
                detalhes,
            });
        }
    },
    async consultarPorPedido(req, res) {
        try {
            const pedidoId = Array.isArray(req.params.pedidoId)
                ? req.params.pedidoId[0]
                : String(req.params.pedidoId);
            if (!pedidoId) {
                return res
                    .status(400)
                    .json({ message: 'ID do pedido não informado.' });
            }
            const pedidoExistente = await prisma_1.prisma.pedido.findUnique({
                where: { id: pedidoId },
            });
            if (!pedidoExistente) {
                return res.status(404).json({ message: 'Pedido não encontrado.' });
            }
            let pedidoFinal = pedidoExistente;
            if (pedidoExistente.blingNfeId) {
                pedidoFinal = await (0, blingService_1.sincronizarNfeNoPedido)(pedidoExistente.id, pedidoExistente.blingNfeId);
            }
            const fiscal = emitirEventoNotaFiscal(req, pedidoFinal);
            return res.status(200).json(fiscal);
        }
        catch (error) {
            console.error('Erro ao consultar NF-e do pedido:', error?.response?.data || error?.message || error);
            return res.status(500).json({
                message: error?.message || 'Erro interno ao consultar dados da NF-e.',
            });
        }
    },
    async baixarDanfe(req, res) {
        try {
            const pedidoId = Array.isArray(req.params.pedidoId)
                ? req.params.pedidoId[0]
                : String(req.params.pedidoId);
            if (!pedidoId) {
                return res
                    .status(400)
                    .json({ message: 'ID do pedido não informado.' });
            }
            const pedido = await prisma_1.prisma.pedido.findUnique({
                where: { id: pedidoId },
            });
            if (!pedido) {
                return res.status(404).json({ message: 'Pedido não encontrado.' });
            }
            if (!pedido.nfeLinkDanfe) {
                return res
                    .status(404)
                    .json({ message: 'DANFE (PDF) ainda não disponível para este pedido.' });
            }
            return res.status(200).json({
                url: pedido.nfeLinkDanfe,
                chaveAcessoNfe: pedido.chaveAcessoNfe,
                nfeNumero: pedido.nfeNumero,
            });
        }
        catch (error) {
            console.error('Erro ao obter link do DANFE:', error);
            return res
                .status(500)
                .json({ message: 'Erro interno ao buscar DANFE.' });
        }
    },
    async baixarXml(req, res) {
        try {
            const pedidoId = Array.isArray(req.params.pedidoId)
                ? req.params.pedidoId[0]
                : String(req.params.pedidoId);
            if (!pedidoId) {
                return res
                    .status(400)
                    .json({ message: 'ID do pedido não informado.' });
            }
            const pedido = await prisma_1.prisma.pedido.findUnique({
                where: { id: pedidoId },
            });
            if (!pedido) {
                return res.status(404).json({ message: 'Pedido não encontrado.' });
            }
            if (!pedido.nfeLinkXml) {
                return res
                    .status(404)
                    .json({ message: 'XML da NF-e ainda não disponível para este pedido.' });
            }
            return res.status(200).json({
                url: pedido.nfeLinkXml,
                chaveAcessoNfe: pedido.chaveAcessoNfe,
                nfeNumero: pedido.nfeNumero,
            });
        }
        catch (error) {
            console.error('Erro ao obter link do XML:', error);
            return res
                .status(500)
                .json({ message: 'Erro interno ao buscar XML da NF-e.' });
        }
    },
    async resetarParaNovaEmissao(req, res) {
        try {
            const pedidoId = Array.isArray(req.params.pedidoId)
                ? req.params.pedidoId[0]
                : String(req.params.pedidoId);
            const pedido = await (0, blingService_1.resetarNfeParaNovaEmissao)(pedidoId);
            const fiscal = emitirEventoNotaFiscal(req, pedido);
            return res.status(200).json({
                message: 'Referência da NF-e anterior removida. Pedido pronto para emitir nova NF-e.',
                fiscal,
            });
        }
        catch (error) {
            console.error('Erro ao resetar NF-e para nova emissão:', error);
            return res.status(500).json({
                message: error?.message || 'Erro interno ao preparar nova emissão de NF-e.',
            });
        }
    },
    async marcarCanceladaManual(req, res) {
        try {
            const pedidoId = Array.isArray(req.params.pedidoId)
                ? req.params.pedidoId[0]
                : String(req.params.pedidoId);
            const adminId = extrairAdminId(req);
            if (!pedidoId) {
                return res
                    .status(400)
                    .json({ message: 'ID do pedido não informado.' });
            }
            const pedidoExistente = await prisma_1.prisma.pedido.findUnique({
                where: { id: pedidoId },
                include: { itens: true },
            });
            if (!pedidoExistente) {
                return res.status(404).json({ message: 'Pedido não encontrado.' });
            }
            const pedidoAtualizado = await prisma_1.prisma.pedido.update({
                where: { id: pedidoId },
                data: {
                    nfeStatus: 'CANCELADA',
                    chaveAcessoNfe: null,
                    nfeDataAutorizacao: null,
                    nfeLinkDanfe: null,
                    nfeLinkXml: null,
                    nfeErroMensagem: null,
                },
                include: { itens: true },
            });
            try {
                await prisma_1.prisma.pedidoHistorico.create({
                    data: {
                        pedidoId: pedidoAtualizado.id,
                        tipo: 'ATUALIZACAO_NFE',
                        observacao: `NF-e ${pedidoExistente.nfeNumero ? `#${pedidoExistente.nfeNumero}` : ''} marcada como CANCELADA manualmente.`.slice(0, 255),
                        adminId,
                        snapshotAnterior: {
                            status: pedidoExistente.status,
                            nfeStatus: pedidoExistente.nfeStatus,
                            nfeNumero: pedidoExistente.nfeNumero,
                            chaveAcessoNfe: pedidoExistente.chaveAcessoNfe,
                            nfeDataAutorizacao: pedidoExistente.nfeDataAutorizacao || null,
                        },
                        snapshotAtual: {
                            status: pedidoAtualizado.status,
                            valorTotal: Number(pedidoAtualizado.valorTotal ?? 0),
                            nfeStatus: 'CANCELADA',
                            nfeDataAutorizacao: null,
                            itens: (pedidoAtualizado.itens || []).map((item) => ({
                                itemPedidoId: item.id,
                                produtoId: item.produtoId,
                                nomeProduto: item.nomeProduto,
                                quantidade: Number(item.quantidade),
                                precoUnitario: Number(item.precoUnitario),
                            })),
                        },
                        blingNfeId: pedidoExistente.blingNfeId ?? null,
                        nfeNumero: pedidoExistente.nfeNumero || null,
                        chaveAcessoNfe: null,
                        nfeStatus: 'CANCELADA',
                    },
                });
            }
            catch (histErr) {
                console.warn('[NF-e Cancelada Manual] Aviso ao registrar histórico:', histErr);
            }
            if (adminId) {
                await prisma_1.prisma.logAtividade.create({
                    data: {
                        adminId,
                        acao: `Marcou NF-e ${pedidoAtualizado.nfeNumero
                            ? `#${pedidoAtualizado.nfeNumero}`
                            : pedidoAtualizado.id.slice(0, 8)} como CANCELADA manualmente após cancelamento na Bling`.slice(0, 240),
                    },
                });
            }
            const fiscal = emitirEventoNotaFiscal(req, pedidoAtualizado);
            return res.status(200).json({
                message: 'NF-e marcada como CANCELADA no sistema com sucesso!',
                fiscal,
            });
        }
        catch (error) {
            console.error('Erro ao marcar NF-e como cancelada manualmente:', error);
            return res.status(500).json({
                message: error?.message || 'Erro interno ao atualizar status da NF-e.',
            });
        }
    },
};
