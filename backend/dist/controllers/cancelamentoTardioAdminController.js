"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.cancelamentoTardioAdminController = void 0;
const axios_1 = __importDefault(require("axios"));
const crypto_1 = __importDefault(require("crypto"));
const prisma_1 = require("../lib/prisma");
const socket_1 = require("../socket");
const notaFiscalController_1 = require("./notaFiscalController");
const blingService_1 = require("../services/blingService");
function obterMpAccessToken() {
    const token = String(process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim();
    if (!token) {
        throw new Error('MERCADOPAGO_ACCESS_TOKEN não configurado nas variáveis de ambiente.');
    }
    return token;
}
function extrairAdminId(req) {
    const raw = req.admin?.id ||
        req.admin?.adminId ||
        req.user?.id ||
        req.user?.adminId ||
        req.userId;
    const num = Number(raw);
    return num && !Number.isNaN(num) ? num : null;
}
function roundMoney(value) {
    return Number(Number(value || 0).toFixed(2));
}
async function obterOuCriarMotivoEstoque(tx, tipo) {
    const nomes = tipo === 'ENTRADA'
        ? ['Cancelamento de Pedido', 'Estorno / Cancelamento Admin', 'Devolução']
        : ['Saída por Pedido / Ajuste Tardio', 'Ajuste de Pedido Admin', 'Venda / Reserva'];
    const existente = await tx.motivoEstoque.findFirst({
        where: {
            tipo,
            nome: { in: nomes },
        },
    });
    if (existente)
        return existente;
    return tx.motivoEstoque.create({
        data: {
            nome: tipo === 'ENTRADA' ? 'Cancelamento de Pedido' : 'Saída por Pedido / Ajuste Tardio',
            tipo,
            ativo: true,
        },
    });
}
async function registrarLogAtividadeSeguro(tx, adminId, acao) {
    if (!adminId)
        return;
    try {
        await tx.logAtividade.create({
            data: {
                adminId,
                acao,
            },
        });
    }
    catch (err) {
        console.warn('[LogAtividade Bloco 3] Falha ao gravar log:', err);
    }
}
async function estornarNoMercadoPago(mpPaymentId, valorEstorno) {
    const mpAccessToken = obterMpAccessToken();
    const idempotencyKey = `refund-${mpPaymentId}-${crypto_1.default.randomUUID()}`;
    const bodyPayload = {};
    if (valorEstorno !== undefined && valorEstorno !== null) {
        const valorNum = roundMoney(valorEstorno);
        if (valorNum <= 0) {
            throw new Error('O valor do estorno deve ser maior que zero.');
        }
        bodyPayload.amount = valorNum;
    }
    const resp = await axios_1.default.post(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(mpPaymentId)}/refunds`, bodyPayload, {
        headers: {
            Authorization: `Bearer ${mpAccessToken}`,
            'Content-Type': 'application/json',
            'X-Idempotency-Key': idempotencyKey,
        },
    });
    return resp.data;
}
async function consultarPagamentoNoMercadoPago(mpPaymentId) {
    const mpAccessToken = obterMpAccessToken();
    const resp = await axios_1.default.get(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(mpPaymentId)}`, {
        headers: {
            Authorization: `Bearer ${mpAccessToken}`,
        },
    });
    return resp.data;
}
async function buscarSaldoVariacao(tx, produtoId, tamanhoId, corId) {
    let registro = await tx.produtoEstoque.findFirst({
        where: {
            produtoId,
            tamanhoId: tamanhoId ?? null,
            corId: corId ?? null,
        },
    });
    if (!registro) {
        registro = await tx.produtoEstoque.findFirst({
            where: {
                produtoId,
                ...(tamanhoId ? { tamanhoId } : {}),
                ...(corId ? { corId } : {}),
            },
        });
    }
    return registro;
}
async function montarChecagemEstoquePedido(pedido) {
    const itens = await Promise.all((pedido.itens || []).map(async (item) => {
        const registroEstoque = await buscarSaldoVariacao(prisma_1.prisma, item.produtoId, item.tamanhoId, item.corId);
        const estoqueAtual = registroEstoque ? Number(registroEstoque.estoque || 0) : 0;
        const quantidadePedida = Number(item.quantidade || 0);
        const disponivel = Boolean(registroEstoque && registroEstoque.ativo !== false && estoqueAtual >= quantidadePedida);
        return {
            itemId: item.id,
            produtoId: item.produtoId,
            tamanhoId: item.tamanhoId,
            corId: item.corId,
            nomeProduto: item.produto?.nome || item.nomeProduto || 'Produto',
            corNome: item.cor?.nome || 'Padrão',
            tamanho: item.tamanho?.nome || 'Único',
            quantidadePedida,
            precoUnitario: roundMoney(Number(item.precoUnitario || 0)),
            estoqueAtual,
            disponivel,
            faltante: disponivel ? 0 : Math.max(0, quantidadePedida - estoqueAtual),
        };
    }));
    return {
        estoqueCompleto: itens.every((i) => i.disponivel),
        itens,
    };
}
function emitirAtualizacaoPedidoSocket(pedidoAtualizado) {
    const io = (0, socket_1.getIO)();
    if (!io)
        return;
    const payload = {
        pedidoId: pedidoAtualizado.id,
        id: pedidoAtualizado.id,
        status: pedidoAtualizado.status,
        pedido: {
            ...pedidoAtualizado,
            ...(0, notaFiscalController_1.formatarPedidoFiscal)(pedidoAtualizado),
        },
    };
    if (pedidoAtualizado.userId) {
        io.to(`usuario_${pedidoAtualizado.userId}`).emit('pedidoAtualizado', payload);
    }
    io.emit('pedidoAtualizado', payload);
}
function verificarEstoqueJaFoiLiberadoPorExpiracao(historicoStatus = []) {
    return historicoStatus.some((h) => h.status === 'CANCELADO' &&
        String(h.observacao || '').toLowerCase().includes('reserva de estoque liberada'));
}
exports.cancelamentoTardioAdminController = {
    // POST /api/pedidos/:id/cancelar-com-estorno
    async cancelarComEstorno(req, res) {
        try {
            const pedidoId = String(req.params.id);
            const { motivo, valorEstorno, tipoEstorno, devolverEstoque } = req.body;
            const motivoLimpo = String(motivo || '').trim();
            if (!motivoLimpo) {
                return res.status(400).json({ message: 'Informe o motivo do cancelamento/estorno.' });
            }
            const adminId = extrairAdminId(req);
            const pedido = await prisma_1.prisma.pedido.findUnique({
                where: { id: pedidoId },
                include: {
                    itens: {
                        include: {
                            produto: true,
                            cor: true,
                            tamanho: true,
                        },
                    },
                    historicoStatus: { orderBy: { data: 'asc' } },
                },
            });
            if (!pedido) {
                return res.status(404).json({ message: 'Pedido não encontrado.' });
            }
            if (pedido.status === 'CANCELADO') {
                return res.status(400).json({ message: 'Este pedido já está cancelado.' });
            }
            const statusAtualStr = String(pedido.status);
            const jaEstavaPagoOuTardio = statusAtualStr === 'PAGO' ||
                statusAtualStr === 'ESTORNO_PARCIAL' ||
                statusAtualStr === 'EM_SEPARACAO' ||
                statusAtualStr === 'ENVIADO' ||
                statusAtualStr === 'ENTREGUE' ||
                statusAtualStr === 'PAGO_APOS_EXPIRACAO';
            const ehEstornoParcial = tipoEstorno === 'PARCIAL' && valorEstorno !== undefined && valorEstorno !== null;
            const valorSolicitadoMp = ehEstornoParcial ? roundMoney(Number(valorEstorno)) : undefined;
            if (ehEstornoParcial && (Number.isNaN(Number(valorSolicitadoMp)) || Number(valorSolicitadoMp) <= 0)) {
                return res.status(400).json({ message: 'Informe um valor de estorno parcial válido.' });
            }
            if (ehEstornoParcial && !jaEstavaPagoOuTardio) {
                return res.status(400).json({
                    message: 'Estorno parcial só pode ser aplicado a pedidos que já tiveram pagamento aprovado.',
                });
            }
            if (pedido.status === 'ENTREGUE' && !ehEstornoParcial) {
                return res.status(400).json({
                    message: 'Pedido já entregue. Para cancelamento integral, utilize o fluxo de troca/devolução, ou realize um estorno parcial.',
                });
            }
            let refundData = null;
            if (jaEstavaPagoOuTardio && pedido.mpPaymentId) {
                try {
                    refundData = await estornarNoMercadoPago(String(pedido.mpPaymentId), valorSolicitadoMp);
                }
                catch (mpErr) {
                    const detalheMp = mpErr?.response?.data?.message ||
                        mpErr?.response?.data?.cause?.[0]?.description ||
                        mpErr?.message ||
                        'Falha ao solicitar estorno no Mercado Pago.';
                    return res.status(502).json({
                        message: `Não foi possível concluir o estorno no Mercado Pago: ${detalheMp}`,
                        detalhes: mpErr?.response?.data || null,
                    });
                }
            }
            const jaTeveReservaLiberadaPorExpiracao = verificarEstoqueJaFoiLiberadoPorExpiracao(pedido.historicoStatus);
            // No estorno parcial, o pedido permanece ativo e NÃO devolve o estoque integral automaticamente,
            // a menos que devolverEstoque === true tenha sido solicitado explicitamente.
            const deveDevolverEstoque = ehEstornoParcial
                ? Boolean(devolverEstoque === true)
                : devolverEstoque !== undefined
                    ? Boolean(devolverEstoque)
                    : pedido.status === 'PENDENTE' ||
                        (jaEstavaPagoOuTardio && !jaTeveReservaLiberadaPorExpiracao);
            const novoStatusPedido = ehEstornoParcial ? 'ESTORNO_PARCIAL' : 'CANCELADO';
            const refundIdFinal = refundData?.id ? String(refundData.id) : pedido.mpRefundId || null;
            const valorEstornadoFinal = refundData?.amount !== undefined
                ? roundMoney(Number(refundData.amount))
                : ehEstornoParcial
                    ? roundMoney(Number(valorSolicitadoMp))
                    : roundMoney(Number(pedido.valorTotal));
            const pedidoAtualizado = await prisma_1.prisma.$transaction(async (tx) => {
                if (deveDevolverEstoque) {
                    const motivoEstoque = await obterOuCriarMotivoEstoque(tx, 'ENTRADA');
                    for (const item of pedido.itens) {
                        const qtd = Number(item.quantidade || 0);
                        if (!item.produtoId || qtd <= 0)
                            continue;
                        const registroEstoque = await buscarSaldoVariacao(tx, item.produtoId, item.tamanhoId, item.corId);
                        if (registroEstoque) {
                            await tx.produtoEstoque.update({
                                where: { id: registroEstoque.id },
                                data: { estoque: { increment: qtd } },
                            });
                        }
                        if (adminId) {
                            await tx.movimentacaoEstoque.create({
                                data: {
                                    produtoId: item.produtoId,
                                    corNome: item.cor?.nome || 'Padrão',
                                    tamanho: item.tamanho?.nome || 'Único',
                                    tipo: 'ENTRADA',
                                    quantidade: qtd,
                                    motivoId: motivoEstoque.id,
                                    adminId,
                                },
                            });
                        }
                    }
                }
                const obsHistorico = ehEstornoParcial
                    ? `Estorno parcial realizado pelo admin no Mercado Pago (R$ ${valorEstornadoFinal.toFixed(2)}${refundIdFinal ? `, Ref: ${refundIdFinal}` : ''}). Motivo: ${motivoLimpo}`
                    : `Cancelado pelo admin${jaEstavaPagoOuTardio && pedido.mpPaymentId
                        ? ` com estorno total no Mercado Pago (R$ ${valorEstornadoFinal.toFixed(2)}${refundIdFinal ? `, Ref: ${refundIdFinal}` : ''})`
                        : ''}. Motivo: ${motivoLimpo}`;
                const atualizado = await tx.pedido.update({
                    where: { id: pedido.id },
                    data: {
                        status: novoStatusPedido,
                        expiraEm: null,
                        mpRefundId: refundIdFinal,
                        motivoCancelamento: motivoLimpo,
                        canceladoPorAdminId: adminId,
                        ...(!ehEstornoParcial ? { dataCancelamento: new Date() } : {}),
                        historicoStatus: {
                            create: {
                                status: novoStatusPedido,
                                observacao: obsHistorico,
                            },
                        },
                    },
                    include: {
                        itens: {
                            include: {
                                produto: { include: { imagens: true } },
                                cor: true,
                                tamanho: true,
                            },
                        },
                        endereco: true,
                        enderecoFiscal: true,
                        historicoStatus: { orderBy: { data: 'asc' } },
                    },
                });
                await registrarLogAtividadeSeguro(tx, adminId, ehEstornoParcial
                    ? `Realizou estorno parcial de R$ ${valorEstornadoFinal.toFixed(2)} no pedido #${pedido.numeroPedido}. Motivo: ${motivoLimpo}`
                    : `Cancelou pedido #${pedido.numeroPedido}${jaEstavaPagoOuTardio && pedido.mpPaymentId
                        ? ` e estornou R$ ${valorEstornadoFinal.toFixed(2)} no MP`
                        : ''}. Motivo: ${motivoLimpo}`);
                return atualizado;
            });
            emitirAtualizacaoPedidoSocket(pedidoAtualizado);
            return res.status(200).json({
                message: ehEstornoParcial
                    ? `Estorno parcial de R$ ${valorEstornadoFinal.toFixed(2)} processado no Mercado Pago com sucesso!`
                    : jaEstavaPagoOuTardio && pedido.mpPaymentId
                        ? 'Pedido cancelado e estorno total processado no Mercado Pago com sucesso!'
                        : 'Pedido cancelado com sucesso!',
                refund: refundData,
                pedido: {
                    ...pedidoAtualizado,
                    ...(0, notaFiscalController_1.formatarPedidoFiscal)(pedidoAtualizado),
                },
            });
        }
        catch (error) {
            console.error('Erro ao cancelar/estornar pedido:', error);
            return res.status(500).json({
                message: error?.message || 'Erro interno ao processar cancelamento/estorno do pedido.',
            });
        }
    },
    // GET /api/pedidos/:id/conferir-mercadopago
    async conferirMercadoPago(req, res) {
        try {
            const pedidoId = String(req.params.id);
            const pedido = await prisma_1.prisma.pedido.findUnique({ where: { id: pedidoId } });
            if (!pedido) {
                return res.status(404).json({ message: 'Pedido não encontrado.' });
            }
            if (!pedido.mpPaymentId) {
                return res.status(400).json({
                    message: 'Este pedido não possui ID de pagamento do Mercado Pago vinculado.',
                });
            }
            const info = await consultarPagamentoNoMercadoPago(String(pedido.mpPaymentId));
            const statusMp = String(info.status || '').toLowerCase();
            return res.status(200).json({
                paymentId: String(info.id),
                status: statusMp,
                statusDetail: info.status_detail || null,
                transactionAmount: roundMoney(Number(info.transaction_amount || 0)),
                amountRefunded: roundMoney(Number(info.transaction_amount_refunded || 0)),
                dateApproved: info.date_approved || null,
                paymentMethodId: info.payment_method_id || null,
                installments: Number(info.installments || 1),
                confirmado: statusMp === 'approved',
            });
        }
        catch (error) {
            const detalheMp = error?.response?.data?.message ||
                error?.message ||
                'Erro ao consultar pagamento no Mercado Pago.';
            return res.status(502).json({ message: detalheMp });
        }
    },
    // GET /api/pedidos/:id/checar-estoque
    async checarEstoque(req, res) {
        try {
            const pedidoId = String(req.params.id);
            const pedido = await prisma_1.prisma.pedido.findUnique({
                where: { id: pedidoId },
                include: {
                    itens: {
                        include: {
                            produto: true,
                            cor: true,
                            tamanho: true,
                        },
                    },
                },
            });
            if (!pedido) {
                return res.status(404).json({ message: 'Pedido não encontrado.' });
            }
            const resultado = await montarChecagemEstoquePedido(pedido);
            return res.status(200).json(resultado);
        }
        catch (error) {
            console.error('Erro ao checar estoque do pedido:', error);
            return res.status(500).json({ message: 'Erro interno ao checar saldo de estoque.' });
        }
    },
    // POST /api/pedidos/:id/confirmar-apos-expiracao
    async confirmarAposExpiracao(req, res) {
        try {
            const pedidoId = String(req.params.id);
            const adminId = extrairAdminId(req);
            const pedido = await prisma_1.prisma.pedido.findUnique({
                where: { id: pedidoId },
                include: {
                    itens: {
                        include: {
                            produto: true,
                            cor: true,
                            tamanho: true,
                        },
                    },
                    historicoStatus: { orderBy: { data: 'asc' } },
                },
            });
            if (!pedido) {
                return res.status(404).json({ message: 'Pedido não encontrado.' });
            }
            const estoqueJaDevolvido = pedido.status === 'CANCELADO' &&
                verificarEstoqueJaFoiLiberadoPorExpiracao(pedido.historicoStatus);
            const pedidoLiberado = await prisma_1.prisma.$transaction(async (tx) => {
                if (estoqueJaDevolvido) {
                    const motivoSaida = await obterOuCriarMotivoEstoque(tx, 'SAIDA');
                    for (const item of pedido.itens) {
                        const qtd = Number(item.quantidade || 0);
                        if (qtd <= 0)
                            continue;
                        const registro = await buscarSaldoVariacao(tx, item.produtoId, item.tamanhoId, item.corId);
                        if (!registro || registro.ativo === false || Number(registro.estoque || 0) < qtd) {
                            throw new Error(`Estoque insuficiente para "${item.produto?.nome || item.nomeProduto}" (${item.cor?.nome || 'Padrão'}/${item.tamanho?.nome || 'Único'}). Disponível: ${registro?.estoque ?? 0}, necessário: ${qtd}.`);
                        }
                        await tx.produtoEstoque.update({
                            where: { id: registro.id },
                            data: { estoque: { decrement: qtd } },
                        });
                        if (adminId) {
                            await tx.movimentacaoEstoque.create({
                                data: {
                                    produtoId: item.produtoId,
                                    corNome: item.cor?.nome || 'Padrão',
                                    tamanho: item.tamanho?.nome || 'Único',
                                    tipo: 'SAIDA',
                                    quantidade: qtd,
                                    motivoId: motivoSaida.id,
                                    adminId,
                                },
                            });
                        }
                    }
                }
                const atualizado = await tx.pedido.update({
                    where: { id: pedido.id },
                    data: {
                        status: 'PAGO',
                        expiraEm: null,
                        historicoStatus: {
                            create: {
                                status: 'PAGO',
                                observacao: 'Pagamento tardio (> 48h) conferido no Mercado Pago com estoque completo; envio liberado pela administradora.',
                            },
                        },
                    },
                    include: {
                        itens: {
                            include: {
                                produto: { include: { imagens: true } },
                                cor: true,
                                tamanho: true,
                            },
                        },
                        endereco: true,
                        enderecoFiscal: true,
                        historicoStatus: { orderBy: { data: 'asc' } },
                    },
                });
                await registrarLogAtividadeSeguro(tx, adminId, `Liberou envio do pedido #${pedido.numeroPedido} (pagamento tardio > 48h com estoque completo).`);
                return atualizado;
            });
            await (0, blingService_1.enfileirarNfeDoPedido)(pedidoLiberado.id);
            emitirAtualizacaoPedidoSocket(pedidoLiberado);
            return res.status(200).json({
                message: 'Estoque reservado, pedido marcado como PAGO e NF-e enfileirada para envio!',
                pedido: {
                    ...pedidoLiberado,
                    ...(0, notaFiscalController_1.formatarPedidoFiscal)(pedidoLiberado),
                },
            });
        }
        catch (error) {
            const msg = String(error?.message || '');
            const ehErroRegra = msg.includes('Estoque insuficiente') || msg.includes('MERCADOPAGO_ACCESS_TOKEN');
            return res.status(ehErroRegra ? 400 : 500).json({
                message: error?.message || 'Erro interno ao confirmar e liberar pedido após expiração.',
            });
        }
    },
    // POST /api/pedidos/:id/ajustar-itens
    async ajustarItens(req, res) {
        try {
            const pedidoId = String(req.params.id);
            const { itens, valorEstornoParcial, motivo } = req.body;
            const adminId = extrairAdminId(req);
            const pedido = await prisma_1.prisma.pedido.findUnique({
                where: { id: pedidoId },
                include: {
                    itens: {
                        include: {
                            produto: true,
                            cor: true,
                            tamanho: true,
                        },
                    },
                    historicoStatus: { orderBy: { data: 'asc' } },
                },
            });
            if (!pedido) {
                return res.status(404).json({ message: 'Pedido não encontrado.' });
            }
            if (!Array.isArray(itens) || itens.length === 0) {
                return res.status(400).json({ message: 'Informe os itens para ajuste do pedido.' });
            }
            const estoqueJaDevolvido = pedido.status === 'CANCELADO' &&
                verificarEstoqueJaFoiLiberadoPorExpiracao(pedido.historicoStatus);
            const mapaQtd = new Map();
            for (const it of itens) {
                mapaQtd.set(String(it.itemId), Math.max(0, Math.floor(Number(it.novaQuantidade || 0))));
            }
            let novoSubtotal = 0;
            const itensFinais = [];
            for (const item of pedido.itens) {
                const novaQtd = mapaQtd.get(item.id) ?? Number(item.quantidade || 0);
                if (novaQtd > 0) {
                    const registro = await buscarSaldoVariacao(prisma_1.prisma, item.produtoId, item.tamanhoId, item.corId);
                    const saldoAtual = registro ? Number(registro.estoque || 0) : 0;
                    if (!registro || registro.ativo === false || saldoAtual < novaQtd) {
                        return res.status(400).json({
                            message: `Saldo insuficiente para manter ${novaQtd}x "${item.produto?.nome || item.nomeProduto}". Disponível: ${saldoAtual}.`,
                        });
                    }
                    novoSubtotal += roundMoney(Number(item.precoUnitario) * novaQtd);
                    itensFinais.push({ item, novaQtd, registroEstoque: registro });
                }
            }
            if (itensFinais.length === 0) {
                return res.status(400).json({
                    message: 'Nenhum item restou no pedido. Utilize a opção de cancelar e estornar 100% no MP.',
                });
            }
            const freteAtual = roundMoney(Number(pedido.valorFrete || 0));
            const novoTotal = roundMoney(novoSubtotal + freteAtual);
            const valorOriginal = roundMoney(Number(pedido.valorTotal || 0));
            const diferencaCalculada = Math.max(0, roundMoney(valorOriginal - novoTotal));
            const valorEstornoFinal = valorEstornoParcial !== undefined && valorEstornoParcial !== null
                ? Math.max(0, roundMoney(Number(valorEstornoParcial)))
                : diferencaCalculada;
            let refundData = null;
            if (valorEstornoFinal > 0 && pedido.mpPaymentId) {
                try {
                    refundData = await estornarNoMercadoPago(String(pedido.mpPaymentId), valorEstornoFinal);
                }
                catch (mpErr) {
                    const detalheMp = mpErr?.response?.data?.message ||
                        mpErr?.message ||
                        'Erro ao estornar diferença no Mercado Pago.';
                    return res.status(502).json({
                        message: `Falha no estorno parcial no Mercado Pago: ${detalheMp}`,
                    });
                }
            }
            const pedidoAjustado = await prisma_1.prisma.$transaction(async (tx) => {
                const motivoSaida = estoqueJaDevolvido ? await obterOuCriarMotivoEstoque(tx, 'SAIDA') : null;
                for (const { item, novaQtd, registroEstoque } of itensFinais) {
                    if (estoqueJaDevolvido) {
                        await tx.produtoEstoque.update({
                            where: { id: registroEstoque.id },
                            data: { estoque: { decrement: novaQtd } },
                        });
                        if (adminId && motivoSaida) {
                            await tx.movimentacaoEstoque.create({
                                data: {
                                    produtoId: item.produtoId,
                                    corNome: item.cor?.nome || 'Padrão',
                                    tamanho: item.tamanho?.nome || 'Único',
                                    tipo: 'SAIDA',
                                    quantidade: novaQtd,
                                    motivoId: motivoSaida.id,
                                    adminId,
                                },
                            });
                        }
                    }
                    await tx.itemPedido.update({
                        where: { id: item.id },
                        data: { quantidade: novaQtd },
                    });
                }
                const idsRemovidos = pedido.itens
                    .filter((it) => !itensFinais.some((f) => f.item.id === it.id))
                    .map((it) => it.id);
                if (idsRemovidos.length > 0) {
                    await tx.itemPedido.deleteMany({
                        where: { id: { in: idsRemovidos } },
                    });
                }
                const statusAposAjuste = valorEstornoFinal > 0 ? 'ESTORNO_PARCIAL' : 'PAGO';
                const atualizado = await tx.pedido.update({
                    where: { id: pedido.id },
                    data: {
                        status: statusAposAjuste,
                        expiraEm: null,
                        subtotal: roundMoney(novoSubtotal),
                        valorTotal: novoTotal,
                        ...(refundData?.id ? { mpRefundId: String(refundData.id) } : {}),
                        historicoStatus: {
                            create: {
                                status: statusAposAjuste,
                                observacao: `Pedido ajustado após pagamento tardio (> 48h). Novo total: R$ ${novoTotal.toFixed(2)}${valorEstornoFinal > 0
                                    ? ` | Estorno parcial de R$ ${valorEstornoFinal.toFixed(2)} no Mercado Pago`
                                    : ''}.${motivo ? ` Obs: ${String(motivo).trim()}` : ''}`,
                            },
                        },
                    },
                    include: {
                        itens: {
                            include: {
                                produto: { include: { imagens: true } },
                                cor: true,
                                tamanho: true,
                            },
                        },
                        endereco: true,
                        enderecoFiscal: true,
                        historicoStatus: { orderBy: { data: 'asc' } },
                    },
                });
                await registrarLogAtividadeSeguro(tx, adminId, `Ajustou pedido #${pedido.numeroPedido} para R$ ${novoTotal.toFixed(2)}${valorEstornoFinal > 0 ? ` com estorno parcial de R$ ${valorEstornoFinal.toFixed(2)}` : ''}.`);
                return atualizado;
            });
            await (0, blingService_1.enfileirarNfeDoPedido)(pedidoAjustado.id);
            emitirAtualizacaoPedidoSocket(pedidoAjustado);
            return res.status(200).json({
                message: valorEstornoFinal > 0
                    ? `Pedido atualizado para R$ ${novoTotal.toFixed(2)}, estorno parcial de R$ ${valorEstornoFinal.toFixed(2)} realizado e NF-e enfileirada!`
                    : 'Pedido atualizado para PAGO e NF-e enfileirada!',
                diferencaEstorno: valorEstornoFinal,
                refund: refundData,
                pedido: {
                    ...pedidoAjustado,
                    ...(0, notaFiscalController_1.formatarPedidoFiscal)(pedidoAjustado),
                },
            });
        }
        catch (error) {
            const msg = String(error?.message || '');
            const ehErroRegra = msg.includes('Saldo insuficiente') || msg.includes('MERCADOPAGO_ACCESS_TOKEN');
            return res.status(ehErroRegra ? 400 : 500).json({
                message: error?.message || 'Erro interno ao ajustar itens do pedido.',
            });
        }
    },
    // Mantidos por compatibilidade com rotas legadas
    async auditarPagamentoTardio(req, res) {
        try {
            const pedidoId = String(req.params.id);
            const pedido = await prisma_1.prisma.pedido.findUnique({
                where: { id: pedidoId },
                include: {
                    itens: {
                        include: {
                            produto: { include: { imagens: true } },
                            cor: true,
                            tamanho: true,
                        },
                    },
                },
            });
            if (!pedido) {
                return res.status(404).json({ message: 'Pedido não encontrado.' });
            }
            const estoque = await montarChecagemEstoquePedido(pedido);
            return res.status(200).json({
                pedidoId: pedido.id,
                numeroPedido: pedido.numeroPedido,
                statusAtual: pedido.status,
                ...estoque,
            });
        }
        catch (error) {
            return res.status(500).json({ message: 'Erro interno ao auditar pagamento tardio.' });
        }
    },
    async resolverPagamentoTardio(req, res) {
        const { acao } = req.body;
        if (acao === 'CANCELAR_ESTORNO_TOTAL') {
            return exports.cancelamentoTardioAdminController.cancelarComEstorno(req, res);
        }
        if (acao === 'LIBERAR_ENVIO') {
            return exports.cancelamentoTardioAdminController.confirmarAposExpiracao(req, res);
        }
        return exports.cancelamentoTardioAdminController.ajustarItens(req, res);
    },
};
