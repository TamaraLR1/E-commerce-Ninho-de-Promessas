import { Request, Response } from 'express';
import axios from 'axios';
import crypto from 'crypto';
import { prisma } from '../lib/prisma';
import { getIO } from '../socket';
import { formatarPedidoFiscal } from './notaFiscalController';
import { enfileirarNfeDoPedido } from '../services/blingService';

export type TipoOperacaoPosVenda = 'CANCELAMENTO_ANTES_ENVIO' | 'DEVOLUCAO_POS_ENVIO';
export type MotivoEstoquePosVenda =
  | 'Devolução de Clientes'
  | 'Estorno ou Cancelamento de Pedido';

export type AcaoFiscalBlingTipo =
  | 'CANCELAR_NFE_TOTAL'
  | 'CANCELAR_NFE_24H'
  | 'CANCELAR_E_REEMITIR_NFE'
  | 'EMITIR_NOVA_NFE'
  | 'NFE_DEVOLUCAO_PARCIAL'
  | 'NFE_DEVOLUCAO_TOTAL'
  | 'NENHUMA';

export interface ItemOperacaoInput {
  itemId: string;
  quantidadeOperacao: number;
  reporEstoque?: boolean;
  motivoEstoque?: MotivoEstoquePosVenda;
  avaliacaoObservacao?: string;
}

export interface ProcessarPosVendaBody {
  fluxo: TipoOperacaoPosVenda;
  motivoGeral: string;
  itens: ItemOperacaoInput[];
  incluirFreteNoEstorno?: boolean;
  valorEstornoManual?: number;
  estornarNoMercadoPago?: boolean;
  acaoFiscalBling?: AcaoFiscalBlingTipo;
  executarAcaoFiscalBling?: boolean;
}

const VALOR_MINIMO_ESTORNO_MP = 0.01;

function obterMpAccessToken(): string {
  const token = String(process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim();
  if (!token) {
    throw new Error('MERCADOPAGO_ACCESS_TOKEN não configurado nas variáveis de ambiente.');
  }
  return token;
}

function extrairAdminId(req: Request): number | null {
  const raw =
    (req as any).admin?.id ||
    (req as any).admin?.adminId ||
    (req as any).user?.id ||
    (req as any).user?.adminId ||
    (req as any).userId;
  const num = Number(raw);
  return num && !Number.isNaN(num) ? num : null;
}

function roundMoney(value: number): number {
  return Number(Number(value || 0).toFixed(2));
}

function montarSnapshotPedido(pedido: any) {
  if (!pedido) return null;

  return {
    status: pedido.status,
    subtotal: roundMoney(Number(pedido.subtotal ?? 0)),
    valorFrete: roundMoney(Number(pedido.valorFrete ?? pedido.freteValor ?? 0)),
    valorTotal: roundMoney(Number(pedido.valorTotal ?? pedido.total ?? 0)),
    metodoPagamento: pedido.metodoPagamento || null,
    mpPaymentId: pedido.mpPaymentId || null,
    mpRefundId: pedido.mpRefundId || null,
    codigoRastreio: pedido.codigoRastreio || null,
    nfe: {
      blingNfeId:
        pedido.blingNfeId !== null && pedido.blingNfeId !== undefined
          ? String(pedido.blingNfeId)
          : null,
      nfeNumero: pedido.nfeNumero || null,
      nfeSerie: pedido.nfeSerie || null,
      chaveAcessoNfe: pedido.chaveAcessoNfe || null,
      nfeStatus: pedido.nfeStatus || null,
      nfeDataAutorizacao: pedido.nfeDataAutorizacao || null,
      nfeLinkDanfe: pedido.nfeLinkDanfe || null,
      nfeLinkXml: pedido.nfeLinkXml || null,
    },
    itens: (pedido.itens || []).map((item: any) => ({
      itemPedidoId: item.id,
      produtoId: item.produtoId || item.produto?.id || null,
      nomeProduto: item.produto?.nome || item.nomeProduto || 'Produto',
      corId: item.corId || item.cor?.id || null,
      corNome: item.cor?.nome || item.corNome || null,
      tamanhoId: item.tamanhoId || item.tamanho?.id || null,
      tamanhoNome: item.tamanho?.nome || item.tamanho || null,
      quantidade: Number(item.quantidade),
      precoUnitario: roundMoney(Number(item.precoUnitario)),
    })),
  };
}

async function registrarHistoricoPedidoSeguro(
  tx: any,
  params: {
    pedidoId: string;
    tipo:
      | 'CRIACAO'
      | 'TROCA'
      | 'DEVOLUCAO_PARCIAL'
      | 'DEVOLUCAO_TOTAL'
      | 'CANCELAMENTO_PARCIAL'
      | 'ATUALIZACAO_NFE'
      | 'ATUALIZACAO';
    observacao?: string | null;
    adminId?: number | null;
    snapshotAnterior?: any;
    snapshotAtual: any;
    pedidoRefNfe?: any;
  }
) {
  try {
    const nfeRef = params.pedidoRefNfe || {};
    await tx.pedidoHistorico.create({
      data: {
        pedidoId: params.pedidoId,
        tipo: params.tipo,
        observacao: params.observacao ? String(params.observacao).slice(0, 255) : null,
        adminId: params.adminId ?? null,
        snapshotAnterior: params.snapshotAnterior ?? undefined,
        snapshotAtual: params.snapshotAtual,
        blingNfeId: nfeRef.blingNfeId ?? null,
        nfeNumero: nfeRef.nfeNumero || null,
        chaveAcessoNfe: nfeRef.chaveAcessoNfe || null,
        nfeStatus: nfeRef.nfeStatus || null,
      },
    });
  } catch (err) {
    console.warn('[PedidoHistorico Pós-Venda] Aviso ao gravar histórico:', err);
  }
}

async function enfileirarNfeSeNecessario(pedido: any, origem: string) {
  if (!pedido || pedido.nfeStatus === 'AUTORIZADA' || pedido.chaveAcessoNfe) {
    return;
  }
  try {
    await enfileirarNfeDoPedido(pedido.id);
  } catch (err: any) {
    console.error(
      `[NF-e Fila ${origem}] Falha ao enfileirar pedido ${pedido.id}:`,
      err?.response?.data || err?.message || err
    );
  }
}

function normalizarPedidoRetorno(pedido: any) {
  const freteNum = roundMoney(Number(pedido?.valorFrete ?? pedido?.freteValor ?? 0));
  const totalNum = roundMoney(Number(pedido?.valorTotal ?? pedido?.total ?? 0));
  const subtotalNum = roundMoney(Number(pedido?.subtotal ?? Math.max(0, totalNum - freteNum)));

  return {
    ...pedido,
    subtotal: subtotalNum,
    valorFrete: freteNum,
    freteValor: freteNum,
    valorTotal: totalNum,
    total: totalNum,
    ...formatarPedidoFiscal(pedido),
  };
}

function calcularTotalJaEstornadoNoHistorico(historicoStatus: any[] = []): number {
  let totalEstornado = 0;
  for (const h of historicoStatus) {
    const obs = String(h?.observacao || '');
    const matches = obs.match(
      /(?:Estorno(?:\s+parcial|\s+total)?(?:\s+realizado\s+pelo\s+admin\s+no\s+Mercado\s+Pago)?|estorno\s+(?:parcial|total)\s+no\s+Mercado\s+Pago)[^\dR$]*R\$\s*([\d.,]+)/gi
    );
    if (matches) {
      for (const m of matches) {
        const numStr = m
          .replace(/.*R\$\s*/i, '')
          .replace(/\./g, '')
          .replace(',', '.');
        const val = Number(numStr);
        if (!Number.isNaN(val) && val > 0) {
          totalEstornado += val;
        }
      }
    }
  }
  return roundMoney(totalEstornado);
}

async function obterOuCriarMotivoEstoque(tx: any, tipo: 'ENTRADA' | 'SAIDA') {
  const nomes =
    tipo === 'ENTRADA'
      ? ['Estorno ou Cancelamento de Pedido', 'Devolução de Clientes', 'Cancelamento de Pedido']
      : ['Saída por Pedido / Ajuste Tardio', 'Ajuste de Pedido Admin', 'Venda / Reserva'];

  const existente = await tx.motivoEstoque.findFirst({
    where: {
      tipo,
      nome: { in: nomes },
    },
  });
  if (existente) return existente;

  return tx.motivoEstoque.create({
    data: {
      nome:
        tipo === 'ENTRADA'
          ? 'Estorno ou Cancelamento de Pedido'
          : 'Saída por Pedido / Ajuste Tardio',
      tipo,
      ativo: true,
    },
  });
}

async function obterOuCriarMotivoEstoqueExato(tx: any, nomeMotivo: MotivoEstoquePosVenda) {
  const existente = await tx.motivoEstoque.findFirst({
    where: {
      tipo: 'ENTRADA',
      nome: nomeMotivo,
    },
  });
  if (existente) return existente;

  return tx.motivoEstoque.create({
    data: {
      nome: nomeMotivo,
      tipo: 'ENTRADA',
      ativo: true,
    },
  });
}

async function registrarLogAtividadeSeguro(tx: any, adminId: number | null, acao: string) {
  if (!adminId) return;
  try {
    await tx.logAtividade.create({
      data: {
        adminId,
        acao: String(acao || '').slice(0, 240),
      },
    });
  } catch (err) {
    console.warn('[LogAtividade Bloco 3] Falha ao gravar log:', err);
  }
}

async function estornarNoMercadoPago(mpPaymentId: string, valorEstorno?: number) {
  const mpAccessToken = obterMpAccessToken();
  const idempotencyKey = `refund-${mpPaymentId}-${crypto.randomUUID()}`;
  const bodyPayload: Record<string, any> = {};

  if (valorEstorno !== undefined && valorEstorno !== null) {
    const valorNum = roundMoney(valorEstorno);
    if (valorNum <= 0) {
      throw new Error('O valor do estorno deve ser maior que zero.');
    }
    bodyPayload.amount = valorNum;
  }

  const resp = await axios.post(
    `https://api.mercadopago.com/v1/payments/${encodeURIComponent(mpPaymentId)}/refunds`,
    bodyPayload,
    {
      timeout: 15000,
      headers: {
        Authorization: `Bearer ${mpAccessToken}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': idempotencyKey,
      },
    }
  );

  return resp.data;
}

async function consultarPagamentoNoMercadoPago(mpPaymentId: string) {
  const mpAccessToken = obterMpAccessToken();
  const resp = await axios.get(
    `https://api.mercadopago.com/v1/payments/${encodeURIComponent(mpPaymentId)}`,
    {
      timeout: 15000,
      headers: {
        Authorization: `Bearer ${mpAccessToken}`,
      },
    }
  );
  return resp.data;
}

async function registrarOrientacaoFiscalBling(params: {
  acaoFiscal: AcaoFiscalBlingTipo;
  executarAutomatico?: boolean;
  pedidoId: string;
}): Promise<{
  executado: boolean;
  sucesso: boolean;
  detalhe: string;
}> {
  const { acaoFiscal, executarAutomatico, pedidoId } = params;

  if (!acaoFiscal || acaoFiscal === 'NENHUMA') {
    return { executado: false, sucesso: true, detalhe: 'Sem ação fiscal registrada.' };
  }

  if (acaoFiscal === 'EMITIR_NOVA_NFE' && executarAutomatico) {
    try {
      await enfileirarNfeDoPedido(pedidoId);
      return {
        executado: true,
        sucesso: true,
        detalhe: 'Nova NF-e enfileirada na Bling com os itens restantes.',
      };
    } catch (err: any) {
      const msgErr =
        err?.response?.data?.error?.description ||
        err?.response?.data?.message ||
        err?.message ||
        'Falha ao enfileirar nova NF-e na Bling.';
      return {
        executado: true,
        sucesso: false,
        detalhe: `Bling informou: ${msgErr}.`,
      };
    }
  }

  const mapaDetalhe: Record<AcaoFiscalBlingTipo, string> = {
    NENHUMA: 'Sem ação fiscal registrada.',
    CANCELAR_NFE_TOTAL:
      'Cancelamento de NF-e registrado: execute o cancelamento na Bling (até 24h / sem circulação) e marque como cancelada no sistema.',
    CANCELAR_NFE_24H:
      'Cancelamento de NF-e (até 24h) registrado: execute na Bling e marque como cancelada no sistema.',
    CANCELAR_E_REEMITIR_NFE:
      'Cancelamento parcial antes do envio registrado: cancele a NF-e original na Bling, confirme a operação e enfileire a nova NF-e com os itens restantes.',
    EMITIR_NOVA_NFE:
      'Emissão de nova NF-e disponível para enfileirar após ajuste dos itens restantes.',
    NFE_DEVOLUCAO_PARCIAL:
      'Devolução parcial registrada: emita a NF-e de devolução parcial na Bling usando a natureza de devolução.',
    NFE_DEVOLUCAO_TOTAL:
      'Devolução total registrada: emita a NF-e de devolução total na Bling usando a natureza de devolução.',
  };

  return {
    executado: true,
    sucesso: true,
    detalhe: mapaDetalhe[acaoFiscal] || 'Ação fiscal registrada.',
  };
}

async function buscarSaldoVariacao(
  tx: any,
  produtoId: string,
  tamanhoId: string | null,
  corId: string | null
) {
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

async function montarChecagemEstoquePedido(pedido: any) {
  const itens = await Promise.all(
    (pedido.itens || []).map(async (item: any) => {
      const registroEstoque = await buscarSaldoVariacao(
        prisma,
        item.produtoId,
        item.tamanhoId,
        item.corId
      );
      const estoqueAtual = registroEstoque ? Number(registroEstoque.estoque || 0) : 0;
      const quantidadePedida = Number(item.quantidade || 0);
      const disponivel = Boolean(
        registroEstoque && registroEstoque.ativo !== false && estoqueAtual >= quantidadePedida
      );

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
    })
  );

  return {
    estoqueCompleto: itens.every((i) => i.disponivel),
    itens,
  };
}

function emitirAtualizacaoPedidoSocket(pedidoAtualizado: any) {
  try {
    const io = getIO();
    if (!io) return;

    const pedidoFormatado = normalizarPedidoRetorno(pedidoAtualizado);

    const payload = {
      pedidoId: pedidoAtualizado.id,
      id: pedidoAtualizado.id,
      status: pedidoAtualizado.status,
      pedido: pedidoFormatado,
    };

    if (pedidoAtualizado.userId) {
      io.to(`usuario_${pedidoAtualizado.userId}`).emit('pedidoAtualizado', payload);
    }
    io.emit('pedidoAtualizado', payload);
  } catch (err) {
    console.warn('[Socket] Falha ao emitir atualização do pedido:', err);
  }
}

function verificarEstoqueJaFoiLiberadoPorExpiracao(historicoStatus: any[] = []): boolean {
  return historicoStatus.some(
    (h: any) =>
      h.status === 'CANCELADO' &&
      String(h.observacao || '').toLowerCase().includes('reserva de estoque liberada')
  );
}

export const cancelamentoTardioAdminController = {
  // POST /api/pedidos/:id/simular-pos-venda
  async simularOperacao(req: Request, res: Response) {
    try {
      const pedidoId = String(req.params.id);
      const {
        fluxo = 'DEVOLUCAO_POS_ENVIO',
        itens = [],
        incluirFreteNoEstorno,
      } = req.body as Partial<ProcessarPosVendaBody>;

      const pedido = await prisma.pedido.findUnique({
        where: { id: pedidoId },
        include: {
          itens: { include: { produto: true, cor: true, tamanho: true } },
          historicoStatus: { orderBy: { data: 'asc' } },
        },
      });

      if (!pedido) {
        return res.status(404).json({ message: 'Pedido não encontrado.' });
      }

      const mapaQtd = new Map<string, number>();
      for (const it of itens || []) {
        mapaQtd.set(
          String(it.itemId),
          Math.max(0, Math.floor(Number(it.quantidadeOperacao || 0)))
        );
      }

      let subtotalOperacao = 0;
      let subtotalRestante = 0;
      let totalUnidadesOriginais = 0;
      let totalUnidadesOperacao = 0;

      const detalhesItens = pedido.itens.map((item) => {
        const qtdOriginal = Number(item.quantidade || 0);
        const precoUnit = roundMoney(Number(item.precoUnitario || 0));
        const qtdOp = Math.min(qtdOriginal, mapaQtd.get(item.id) ?? 0);
        const qtdRestante = Math.max(0, qtdOriginal - qtdOp);

        totalUnidadesOriginais += qtdOriginal;
        totalUnidadesOperacao += qtdOp;
        subtotalOperacao = roundMoney(subtotalOperacao + precoUnit * qtdOp);
        subtotalRestante = roundMoney(subtotalRestante + precoUnit * qtdRestante);

        return {
          itemId: item.id,
          nomeProduto: item.produto?.nome || item.nomeProduto,
          corNome: item.cor?.nome || 'Padrão',
          tamanho: item.tamanho?.nome || 'Único',
          quantidadeOriginal: qtdOriginal,
          quantidadeOperacao: qtdOp,
          quantidadeRestante: qtdRestante,
          precoUnitario: precoUnit,
          valorOperacao: roundMoney(precoUnit * qtdOp),
          valorRestante: roundMoney(precoUnit * qtdRestante),
        };
      });

      const operacaoTotalItens =
        totalUnidadesOriginais > 0 && totalUnidadesOperacao === totalUnidadesOriginais;
      const fretePedido = roundMoney(Number(pedido.valorFrete || 0));
      const valorAtualPedido = roundMoney(Number(pedido.valorTotal || 0));

      const incluirFrete =
        incluirFreteNoEstorno !== undefined
          ? Boolean(incluirFreteNoEstorno)
          : operacaoTotalItens;

      const valorFreteEstorno = incluirFrete ? fretePedido : 0;
      const valorSugeridoEstornoBruto = roundMoney(subtotalOperacao + valorFreteEstorno);

      const jaEstornado = calcularTotalJaEstornadoNoHistorico(pedido.historicoStatus);
      const saldoMaximoEstornavel = Math.max(0, valorAtualPedido);
      const valorSugeridoEstorno = Math.min(saldoMaximoEstornavel, valorSugeridoEstornoBruto);
      const novoValorPedido = Math.max(
        0,
        roundMoney(subtotalRestante + (incluirFrete ? 0 : fretePedido))
      );

      return res.status(200).json({
        fluxo,
        operacaoTotalItens,
        valorOriginalPedido: valorAtualPedido,
        jaEstornado,
        saldoMaximoEstornavel,
        subtotalOperacao,
        subtotalRestante,
        fretePedido,
        incluirFreteNoEstorno: incluirFrete,
        valorFreteEstorno,
        valorSugeridoEstorno,
        novoValorPedido,
        itens: detalhesItens,
      });
    } catch (error: any) {
      console.error('Erro ao simular operação pós-venda:', error);
      return res.status(500).json({ message: 'Erro ao calcular simulação do pedido.' });
    }
  },

  // POST /api/pedidos/:id/processar-pos-venda
  async processarOperacao(req: Request, res: Response) {
    try {
      const pedidoId = String(req.params.id);
      const body = req.body as ProcessarPosVendaBody;

      const fluxo: TipoOperacaoPosVenda =
        body.fluxo === 'CANCELAMENTO_ANTES_ENVIO'
          ? 'CANCELAMENTO_ANTES_ENVIO'
          : 'DEVOLUCAO_POS_ENVIO';
      const motivoGeral = String(body.motivoGeral || '').trim();

      if (!motivoGeral) {
        return res.status(400).json({ message: 'Informe o motivo da operação.' });
      }

      if (!Array.isArray(body.itens) || body.itens.length === 0) {
        return res.status(400).json({ message: 'Selecione ao menos um item para processar.' });
      }

      const adminId = extrairAdminId(req);

      const pedido = await prisma.pedido.findUnique({
        where: { id: pedidoId },
        include: {
          itens: { include: { produto: true, cor: true, tamanho: true } },
          historicoStatus: { orderBy: { data: 'asc' } },
        },
      });

      if (!pedido) {
        return res.status(404).json({ message: 'Pedido não encontrado.' });
      }

      const snapshotAnterior = montarSnapshotPedido(pedido);

      const mapaInput = new Map<string, ItemOperacaoInput>();
      for (const it of body.itens) {
        mapaInput.set(String(it.itemId), it);
      }

      let subtotalOperacao = 0;
      let subtotalRestante = 0;
      let totalUnidadesOriginais = 0;
      let totalUnidadesOperacao = 0;

      const itensPreparados: Array<{
        item: (typeof pedido.itens)[number];
        qtdOriginal: number;
        qtdOperacao: number;
        qtdRestante: number;
        precoUnit: number;
        reporEstoque: boolean;
        motivoEstoque: MotivoEstoquePosVenda;
        avaliacaoObservacao?: string;
      }> = [];

      for (const item of pedido.itens) {
        const qtdOriginal = Number(item.quantidade || 0);
        const precoUnit = roundMoney(Number(item.precoUnitario || 0));
        const cfg = mapaInput.get(item.id);
        const qtdOperacao = Math.max(
          0,
          Math.min(qtdOriginal, Math.floor(Number(cfg?.quantidadeOperacao || 0)))
        );
        const qtdRestante = Math.max(0, qtdOriginal - qtdOperacao);

        totalUnidadesOriginais += qtdOriginal;
        totalUnidadesOperacao += qtdOperacao;
        subtotalOperacao = roundMoney(subtotalOperacao + precoUnit * qtdOperacao);
        subtotalRestante = roundMoney(subtotalRestante + precoUnit * qtdRestante);

        const reporEstoque = qtdOperacao > 0 && cfg?.reporEstoque === true;

        const motivoPadrao: MotivoEstoquePosVenda =
          fluxo === 'CANCELAMENTO_ANTES_ENVIO'
            ? 'Estorno ou Cancelamento de Pedido'
            : 'Devolução de Clientes';

        const motivoEstoque: MotivoEstoquePosVenda =
          cfg?.motivoEstoque === 'Devolução de Clientes' ||
          cfg?.motivoEstoque === 'Estorno ou Cancelamento de Pedido'
            ? cfg.motivoEstoque
            : motivoPadrao;

        itensPreparados.push({
          item,
          qtdOriginal,
          qtdOperacao,
          qtdRestante,
          precoUnit,
          reporEstoque,
          motivoEstoque,
          avaliacaoObservacao: cfg?.avaliacaoObservacao?.trim(),
        });
      }

      if (totalUnidadesOperacao <= 0) {
        return res.status(400).json({
          message: 'Informe quantidade maior que zero em ao menos um item.',
        });
      }

      const operacaoTotalItens = totalUnidadesOperacao === totalUnidadesOriginais;
      const fretePedido = roundMoney(Number(pedido.valorFrete || 0));
      const valorAtualPedido = roundMoney(Number(pedido.valorTotal || 0));
      const saldoMaximoEstornavel = Math.max(0, valorAtualPedido);

      const incluirFrete =
        body.incluirFreteNoEstorno !== undefined
          ? Boolean(body.incluirFreteNoEstorno)
          : operacaoTotalItens;

      const valorSugeridoEstorno = Math.min(
        saldoMaximoEstornavel,
        roundMoney(subtotalOperacao + (incluirFrete ? fretePedido : 0))
      );

      const valorEstornoSolicitado =
        body.valorEstornoManual !== undefined && body.valorEstornoManual !== null
          ? roundMoney(Number(body.valorEstornoManual))
          : valorSugeridoEstorno;

      if (Number.isNaN(valorEstornoSolicitado) || valorEstornoSolicitado < 0) {
        return res.status(400).json({ message: 'Valor de estorno inválido.' });
      }

      if (valorEstornoSolicitado > saldoMaximoEstornavel) {
        return res.status(400).json({
          message: `Valor de estorno (R$ ${valorEstornoSolicitado.toFixed(
            2
          )}) maior que o saldo disponível para estorno (R$ ${saldoMaximoEstornavel.toFixed(2)}).`,
        });
      }

      const querEstornarMp = body.estornarNoMercadoPago === true;
      let refundData: any = null;
      let jaEstornadoNoMp = false;

      if (querEstornarMp) {
        if (!pedido.mpPaymentId) {
          return res.status(400).json({
            message: 'Este pedido não possui pagamento vinculado no Mercado Pago para estorno.',
          });
        }

        if (valorEstornoSolicitado < VALOR_MINIMO_ESTORNO_MP) {
          return res.status(400).json({
            message:
              'Informe um valor de estorno maior que R$ 0,00 ou desmarque o estorno automático no Mercado Pago.',
          });
        }

        try {
          const infoMp = await consultarPagamentoNoMercadoPago(String(pedido.mpPaymentId));
          const statusMp = String(infoMp?.status || '').toLowerCase();
          const valorTransacaoMp = roundMoney(Number(infoMp?.transaction_amount || 0));
          const jaReembolsadoMp = roundMoney(Number(infoMp?.transaction_amount_refunded || 0));
          const saldoDisponivelMp = Math.max(0, roundMoney(valorTransacaoMp - jaReembolsadoMp));

          if (statusMp === 'refunded' || (valorTransacaoMp > 0 && saldoDisponivelMp <= 0)) {
            jaEstornadoNoMp = true;
            return res.status(400).json({
              message:
                'Este pagamento no Mercado Pago já foi estornado integralmente e não permite novo reembolso. Desmarque o estorno automático no Mercado Pago para concluir apenas o registro no painel.',
            });
          }

          if (valorEstornoSolicitado > saldoDisponivelMp) {
            return res.status(400).json({
              message: `O valor solicitado (R$ ${valorEstornoSolicitado.toFixed(
                2
              )}) ultrapassa o saldo ainda estornável no Mercado Pago (R$ ${saldoDisponivelMp.toFixed(
                2
              )}).`,
            });
          }

          refundData = await estornarNoMercadoPago(
            String(pedido.mpPaymentId),
            valorEstornoSolicitado
          );
        } catch (mpErr: any) {
          const detalheRaw = String(
            mpErr?.response?.data?.message ||
              mpErr?.response?.data?.cause?.[0]?.description ||
              mpErr?.message ||
              ''
          );

          const pareceJaEstornado =
            detalheRaw.toLowerCase().includes('refund') ||
            detalheRaw.toLowerCase().includes('reverted') ||
            detalheRaw.toLowerCase().includes('already') ||
            detalheRaw.toLowerCase().includes('transaction intent') ||
            jaEstornadoNoMp;

          if (pareceJaEstornado) {
            return res.status(400).json({
              message:
                'O reembolso deste pagamento já consta como realizado/revertido no Mercado Pago e não pode ser feito novamente. Desmarque o estorno automático no Mercado Pago para registrar apenas a operação no painel.',
              detalhes: mpErr?.response?.data || null,
            });
          }

          return res.status(400).json({
            message: `Mercado Pago recusou o estorno: ${
              detalheRaw || 'Falha ao processar reembolso.'
            }`,
            detalhes: mpErr?.response?.data || null,
          });
        }
      }

      const deveEstornarMp = querEstornarMp && Boolean(pedido.mpPaymentId);

      const valorEstornadoEfetivo =
        refundData?.amount !== undefined
          ? roundMoney(Number(refundData.amount))
          : deveEstornarMp
            ? valorEstornoSolicitado
            : 0;

      const novoFretePedido = incluirFrete ? 0 : fretePedido;
      const novoValorTotalPedido = Math.max(
        0,
        roundMoney(subtotalRestante + novoFretePedido)
      );

      const statusAtualPedido = String(pedido.status || '');
      let novoStatusPedido: string = statusAtualPedido;

      if (operacaoTotalItens && fluxo === 'CANCELAMENTO_ANTES_ENVIO') {
        novoStatusPedido = 'CANCELADO';
      } else if (valorEstornadoEfetivo > 0) {
        novoStatusPedido =
          operacaoTotalItens && fluxo === 'DEVOLUCAO_POS_ENVIO'
            ? 'CANCELADO'
            : 'ESTORNO_PARCIAL';
      } else if (statusAtualPedido === 'PENDENTE') {
        novoStatusPedido = operacaoTotalItens ? 'CANCELADO' : statusAtualPedido;
      }

      const tipoEventoHist =
        fluxo === 'DEVOLUCAO_POS_ENVIO'
          ? operacaoTotalItens
            ? 'DEVOLUCAO_TOTAL'
            : 'DEVOLUCAO_PARCIAL'
          : operacaoTotalItens
            ? 'ATUALIZACAO'
            : 'CANCELAMENTO_PARCIAL';

      const pedidoAtualizado = await prisma.$transaction(async (tx) => {
        const motivoClientes = await obterOuCriarMotivoEstoqueExato(
          tx,
          'Devolução de Clientes'
        );
        const motivoCancelamento = await obterOuCriarMotivoEstoqueExato(
          tx,
          'Estorno ou Cancelamento de Pedido'
        );

        const itensReposicaoLog: string[] = [];
        const itensNaoRepostosLog: string[] = [];

        for (const pItem of itensPreparados) {
          if (pItem.qtdOperacao > 0) {
            if (pItem.reporEstoque) {
              const registroEstoque = await buscarSaldoVariacao(
                tx,
                pItem.item.produtoId,
                pItem.item.tamanhoId,
                pItem.item.corId
              );

              if (registroEstoque) {
                await tx.produtoEstoque.update({
                  where: { id: registroEstoque.id },
                  data: { estoque: { increment: pItem.qtdOperacao } },
                });
              }

              const motivoRegistro =
                pItem.motivoEstoque === 'Devolução de Clientes'
                  ? motivoClientes
                  : motivoCancelamento;

              if (adminId) {
                await tx.movimentacaoEstoque.create({
                  data: {
                    produtoId: pItem.item.produtoId,
                    corNome: pItem.item.cor?.nome || 'Padrão',
                    tamanho: pItem.item.tamanho?.nome || 'Único',
                    tipo: 'ENTRADA',
                    quantidade: pItem.qtdOperacao,
                    motivoId: motivoRegistro.id,
                    adminId,
                  },
                });
              }

              itensReposicaoLog.push(
                `${pItem.qtdOperacao}x ${pItem.item.produto?.nome || pItem.item.nomeProduto} [Reposto: ${pItem.motivoEstoque}]`
              );
            } else {
              itensNaoRepostosLog.push(
                `${pItem.qtdOperacao}x ${pItem.item.produto?.nome || pItem.item.nomeProduto} [Sem reposição${
                  pItem.avaliacaoObservacao ? ` - ${pItem.avaliacaoObservacao}` : ''
                }]`
              );
            }
          }

          if (pItem.qtdRestante > 0) {
            await tx.itemPedido.update({
              where: { id: pItem.item.id },
              data: { quantidade: pItem.qtdRestante },
            });
          } else if (pItem.qtdOperacao > 0) {
            await tx.itemPedido.delete({
              where: { id: pItem.item.id },
            });
          }
        }

        const partesObs: string[] = [
          fluxo === 'CANCELAMENTO_ANTES_ENVIO'
            ? 'Cancelamento/ajuste antes do envio'
            : 'Devolução pós-envio/entrega',
          `Motivo: ${motivoGeral}`,
        ];

        if (valorEstornadoEfetivo > 0) {
          partesObs.push(
            `Estorno ${operacaoTotalItens ? 'total' : 'parcial'} de R$ ${valorEstornadoEfetivo.toFixed(
              2
            )}${refundData?.id ? ` (Ref: ${refundData.id})` : ''}`
          );
        }

        if (itensReposicaoLog.length > 0) {
          partesObs.push(`Estoque reposto: ${itensReposicaoLog.join('; ')}`);
        }
        if (itensNaoRepostosLog.length > 0) {
          partesObs.push(`Não reposto ao estoque: ${itensNaoRepostosLog.join('; ')}`);
        }
        if (body.acaoFiscalBling && body.acaoFiscalBling !== 'NENHUMA') {
          partesObs.push(`Ação fiscal Bling: ${body.acaoFiscalBling}`);
        }

        const atualizado = await tx.pedido.update({
          where: { id: pedido.id },
          data: {
            status: novoStatusPedido as any,
            expiraEm: null,
            subtotal: roundMoney(subtotalRestante),
            valorFrete: novoFretePedido,
            valorTotal: novoValorTotalPedido,
            ...(refundData?.id ? { mpRefundId: String(refundData.id) } : {}),
            ...(novoStatusPedido === 'CANCELADO'
              ? {
                  motivoCancelamento: motivoGeral,
                  canceladoPorAdminId: adminId,
                  dataCancelamento: new Date(),
                }
              : {}),
            historicoStatus: {
              create: {
                status: novoStatusPedido as any,
                observacao: partesObs.join(' | ').slice(0, 190),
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

        await registrarHistoricoPedidoSeguro(tx, {
          pedidoId: atualizado.id,
          tipo: tipoEventoHist,
          observacao: partesObs.join(' | '),
          adminId,
          snapshotAnterior,
          snapshotAtual: montarSnapshotPedido(atualizado),
          pedidoRefNfe: pedido,
        });

        await registrarLogAtividadeSeguro(
          tx,
          adminId,
          `Processou ${
            fluxo === 'CANCELAMENTO_ANTES_ENVIO' ? 'cancelamento/ajuste' : 'devolução'
          } no pedido #${pedido.numeroPedido}${
            valorEstornadoEfetivo > 0
              ? ` com estorno de R$ ${valorEstornadoEfetivo.toFixed(2)}`
              : ''
          }. Motivo: ${motivoGeral}`
        );

        return atualizado;
      });

      const resultadoBling = await registrarOrientacaoFiscalBling({
        acaoFiscal: body.acaoFiscalBling || 'NENHUMA',
        executarAutomatico: Boolean(body.executarAcaoFiscalBling),
        pedidoId: pedidoAtualizado.id,
      });

      emitirAtualizacaoPedidoSocket(pedidoAtualizado);

      const pedidoFormatado = normalizarPedidoRetorno(pedidoAtualizado);

      return res.status(200).json({
        message: resultadoBling.executado
          ? `Operação pós-venda processada! ${resultadoBling.detalhe}`
          : 'Operação pós-venda processada com sucesso!',
        valorEstornado: valorEstornadoEfetivo,
        novoValorPedido: novoValorTotalPedido,
        refund: refundData,
        fiscalBling: resultadoBling,
        pedido: pedidoFormatado,
      });
    } catch (error: any) {
      console.error('Erro ao processar operação pós-venda:', error);
      return res.status(500).json({
        message: error?.message || 'Erro interno ao processar devolução/cancelamento.',
      });
    }
  },

  // POST /api/pedidos/:id/cancelar-com-estorno
  async cancelarComEstorno(req: Request, res: Response) {
    try {
      const pedidoId = String(req.params.id);
      const { motivo, valorEstorno, tipoEstorno, devolverEstoque } = req.body as {
        motivo?: string;
        valorEstorno?: number;
        tipoEstorno?: 'TOTAL' | 'PARCIAL';
        devolverEstoque?: boolean;
        cancelarNfeBling?: boolean;
      };

      const motivoLimpo = String(motivo || '').trim();
      if (!motivoLimpo) {
        return res.status(400).json({ message: 'Informe o motivo do cancelamento/estorno.' });
      }

      const adminId = extrairAdminId(req);

      const pedido = await prisma.pedido.findUnique({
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

      const snapshotAnterior = montarSnapshotPedido(pedido);
      const statusAtualStr = String(pedido.status);
      const jaEstavaPagoOuTardio =
        statusAtualStr === 'PAGO' ||
        statusAtualStr === 'ESTORNO_PARCIAL' ||
        statusAtualStr === 'EM_SEPARACAO' ||
        statusAtualStr === 'ENVIADO' ||
        statusAtualStr === 'ENTREGUE' ||
        statusAtualStr === 'EM_TROCA' ||
        statusAtualStr === 'PAGO_APOS_EXPIRACAO';

      const ehEstornoParcial =
        tipoEstorno === 'PARCIAL' && valorEstorno !== undefined && valorEstorno !== null;
      const valorSolicitadoMp = ehEstornoParcial ? roundMoney(Number(valorEstorno)) : undefined;

      if (
        ehEstornoParcial &&
        (Number.isNaN(Number(valorSolicitadoMp)) || Number(valorSolicitadoMp) <= 0)
      ) {
        return res.status(400).json({ message: 'Informe um valor de estorno parcial válido.' });
      }

      if (ehEstornoParcial && !jaEstavaPagoOuTardio) {
        return res.status(400).json({
          message: 'Estorno parcial só pode ser aplicado a pedidos que já tiveram pagamento aprovado.',
        });
      }

      if (pedido.status === 'ENTREGUE' && !ehEstornoParcial) {
        return res.status(400).json({
          message:
            'Pedido já entregue. Para cancelamento integral, utilize o fluxo de troca/devolução, ou realize um estorno parcial.',
        });
      }

      let refundData: any = null;
      if (jaEstavaPagoOuTardio && pedido.mpPaymentId) {
        try {
          refundData = await estornarNoMercadoPago(String(pedido.mpPaymentId), valorSolicitadoMp);
        } catch (mpErr: any) {
          const detalheMp =
            mpErr?.response?.data?.message ||
            mpErr?.response?.data?.cause?.[0]?.description ||
            mpErr?.message ||
            'Falha ao solicitar estorno no Mercado Pago.';
          return res.status(400).json({
            message: `Não foi possível concluir o estorno no Mercado Pago: ${detalheMp}`,
            detalhes: mpErr?.response?.data || null,
          });
        }
      }

      const deveDevolverEstoque = Boolean(devolverEstoque === true);

      const novoStatusPedido = ehEstornoParcial ? ('ESTORNO_PARCIAL' as any) : 'CANCELADO';
      const refundIdFinal = refundData?.id ? String(refundData.id) : pedido.mpRefundId || null;
      const valorEstornadoFinal =
        refundData?.amount !== undefined
          ? roundMoney(Number(refundData.amount))
          : ehEstornoParcial
            ? roundMoney(Number(valorSolicitadoMp))
            : roundMoney(Number(pedido.valorTotal));

      const pedidoAtualizado = await prisma.$transaction(async (tx) => {
        if (deveDevolverEstoque) {
          const motivoEstoque = await obterOuCriarMotivoEstoque(tx, 'ENTRADA');

          for (const item of pedido.itens) {
            const qtd = Number(item.quantidade || 0);
            if (!item.produtoId || qtd <= 0) continue;

            const registroEstoque = await buscarSaldoVariacao(
              tx,
              item.produtoId,
              item.tamanhoId,
              item.corId
            );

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
          ? `Estorno parcial realizado pelo admin no Mercado Pago (R$ ${valorEstornadoFinal.toFixed(
              2
            )}${refundIdFinal ? `, Ref: ${refundIdFinal}` : ''}). Motivo: ${motivoLimpo}`
          : `Cancelado pelo admin${
              jaEstavaPagoOuTardio && pedido.mpPaymentId
                ? ` com estorno total no Mercado Pago (R$ ${valorEstornadoFinal.toFixed(
                    2
                  )}${refundIdFinal ? `, Ref: ${refundIdFinal}` : ''})`
                : ''
            }. Motivo: ${motivoLimpo}`;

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
                observacao: obsHistorico.slice(0, 190),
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

        await registrarHistoricoPedidoSeguro(tx, {
          pedidoId: atualizado.id,
          tipo: ehEstornoParcial ? 'CANCELAMENTO_PARCIAL' : 'ATUALIZACAO',
          observacao: obsHistorico,
          adminId,
          snapshotAnterior,
          snapshotAtual: montarSnapshotPedido(atualizado),
          pedidoRefNfe: pedido,
        });

        await registrarLogAtividadeSeguro(
          tx,
          adminId,
          ehEstornoParcial
            ? `Realizou estorno parcial de R$ ${valorEstornadoFinal.toFixed(2)} no pedido #${
                pedido.numeroPedido
              }. Motivo: ${motivoLimpo}`
            : `Cancelou pedido #${pedido.numeroPedido}${
                jaEstavaPagoOuTardio && pedido.mpPaymentId
                  ? ` e estornou R$ ${valorEstornadoFinal.toFixed(2)} no MP`
                  : ''
              }. Motivo: ${motivoLimpo}`
        );

        return atualizado;
      });

      emitirAtualizacaoPedidoSocket(pedidoAtualizado);

      const pedidoFormatado = normalizarPedidoRetorno(pedidoAtualizado);

      return res.status(200).json({
        message: ehEstornoParcial
          ? `Estorno parcial de R$ ${valorEstornadoFinal.toFixed(
              2
            )} processado no Mercado Pago com sucesso!`
          : jaEstavaPagoOuTardio && pedido.mpPaymentId
            ? 'Pedido cancelado e estorno total processado no Mercado Pago com sucesso!'
            : 'Pedido cancelado com sucesso!',
        refund: refundData,
        pedido: pedidoFormatado,
      });
    } catch (error: any) {
      console.error('Erro ao cancelar/estornar pedido:', error);
      return res.status(500).json({
        message: error?.message || 'Erro interno ao processar cancelamento/estorno do pedido.',
      });
    }
  },

  // GET /api/pedidos/:id/conferir-mercadopago
  async conferirMercadoPago(req: Request, res: Response) {
    try {
      const pedidoId = String(req.params.id);
      const pedido = await prisma.pedido.findUnique({ where: { id: pedidoId } });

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
    } catch (error: any) {
      const detalheMp =
        error?.response?.data?.message ||
        error?.message ||
        'Erro ao consultar pagamento no Mercado Pago.';
      return res.status(400).json({ message: detalheMp });
    }
  },

  // GET /api/pedidos/:id/checar-estoque
  async checarEstoque(req: Request, res: Response) {
    try {
      const pedidoId = String(req.params.id);
      const pedido = await prisma.pedido.findUnique({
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
    } catch (error: any) {
      console.error('Erro ao checar estoque do pedido:', error);
      return res.status(500).json({ message: 'Erro interno ao checar saldo de estoque.' });
    }
  },

  // POST /api/pedidos/:id/confirmar-apos-expiracao
  async confirmarAposExpiracao(req: Request, res: Response) {
    try {
      const pedidoId = String(req.params.id);
      const adminId = extrairAdminId(req);

      const pedido = await prisma.pedido.findUnique({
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

      const snapshotAnterior = montarSnapshotPedido(pedido);
      const estoqueJaDevolvido =
        pedido.status === 'CANCELADO' &&
        verificarEstoqueJaFoiLiberadoPorExpiracao(pedido.historicoStatus);

      const pedidoLiberado = await prisma.$transaction(async (tx) => {
        if (estoqueJaDevolvido) {
          const motivoSaida = await obterOuCriarMotivoEstoque(tx, 'SAIDA');

          for (const item of pedido.itens) {
            const qtd = Number(item.quantidade || 0);
            if (qtd <= 0) continue;

            const registro = await buscarSaldoVariacao(
              tx,
              item.produtoId,
              item.tamanhoId,
              item.corId
            );

            if (!registro || registro.ativo === false || Number(registro.estoque || 0) < qtd) {
              throw new Error(
                `Estoque insuficiente para "${item.produto?.nome || item.nomeProduto}" (${
                  item.cor?.nome || 'Padrão'
                }/${item.tamanho?.nome || 'Único'}). Disponível: ${registro?.estoque ?? 0}, necessário: ${qtd}.`
              );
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

        const obsLiberacao =
          'Pagamento tardio (> 48h) conferido no Mercado Pago com estoque completo; envio liberado pela administradora.';

        const atualizado = await tx.pedido.update({
          where: { id: pedido.id },
          data: {
            status: 'PAGO',
            expiraEm: null,
            historicoStatus: {
              create: {
                status: 'PAGO',
                observacao: obsLiberacao,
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

        await registrarHistoricoPedidoSeguro(tx, {
          pedidoId: atualizado.id,
          tipo: 'ATUALIZACAO',
          observacao: obsLiberacao,
          adminId,
          snapshotAnterior,
          snapshotAtual: montarSnapshotPedido(atualizado),
          pedidoRefNfe: pedido,
        });

        await registrarLogAtividadeSeguro(
          tx,
          adminId,
          `Liberou envio do pedido #${pedido.numeroPedido} (pagamento tardio > 48h com estoque completo).`
        );

        return atualizado;
      });

      await enfileirarNfeSeNecessario(pedidoLiberado, 'confirmar-apos-expiracao');
      emitirAtualizacaoPedidoSocket(pedidoLiberado);

      const pedidoFormatado = normalizarPedidoRetorno(pedidoLiberado);

      return res.status(200).json({
        message: 'Estoque reservado, pedido marcado como PAGO e NF-e enfileirada para envio!',
        pedido: pedidoFormatado,
      });
    } catch (error: any) {
      const msg = String(error?.message || '');
      const ehErroRegra =
        msg.includes('Estoque insuficiente') || msg.includes('MERCADOPAGO_ACCESS_TOKEN');
      return res.status(ehErroRegra ? 400 : 500).json({
        message: error?.message || 'Erro interno ao confirmar e liberar pedido após expiração.',
      });
    }
  },

  // POST /api/pedidos/:id/ajustar-itens
  async ajustarItens(req: Request, res: Response) {
    try {
      const pedidoId = String(req.params.id);
      const { itens, valorEstornoParcial, motivo } = req.body as {
        itens?: Array<{ itemId: string; novaQuantidade: number }>;
        valorEstornoParcial?: number;
        motivo?: string;
      };

      const adminId = extrairAdminId(req);

      const pedido = await prisma.pedido.findUnique({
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

      const snapshotAnterior = montarSnapshotPedido(pedido);
      const estoqueJaDevolvido =
        pedido.status === 'CANCELADO' &&
        verificarEstoqueJaFoiLiberadoPorExpiracao(pedido.historicoStatus);

      const mapaQtd = new Map<string, number>();
      for (const it of itens) {
        mapaQtd.set(String(it.itemId), Math.max(0, Math.floor(Number(it.novaQuantidade || 0))));
      }

      let novoSubtotal = 0;
      const itensFinais: Array<{
        item: (typeof pedido.itens)[number];
        novaQtd: number;
        registroEstoque: any;
      }> = [];

      for (const item of pedido.itens) {
        const novaQtd = mapaQtd.get(item.id) ?? Number(item.quantidade || 0);
        if (novaQtd > 0) {
          const registro = await buscarSaldoVariacao(
            prisma,
            item.produtoId,
            item.tamanhoId,
            item.corId
          );
          const saldoAtual = registro ? Number(registro.estoque || 0) : 0;
          if (!registro || registro.ativo === false || saldoAtual < novaQtd) {
            return res.status(400).json({
              message: `Saldo insuficiente para manter ${novaQtd}x "${
                item.produto?.nome || item.nomeProduto
              }". Disponível: ${saldoAtual}.`,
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
      const valorEstornoFinal =
        valorEstornoParcial !== undefined && valorEstornoParcial !== null
          ? Math.max(0, roundMoney(Number(valorEstornoParcial)))
          : diferencaCalculada;

      let refundData: any = null;
      if (valorEstornoFinal > 0 && pedido.mpPaymentId) {
        try {
          refundData = await estornarNoMercadoPago(String(pedido.mpPaymentId), valorEstornoFinal);
        } catch (mpErr: any) {
          const detalheMp =
            mpErr?.response?.data?.message ||
            mpErr?.message ||
            'Erro ao estornar diferença no Mercado Pago.';
          return res.status(400).json({
            message: `Falha no estorno parcial no Mercado Pago: ${detalheMp}`,
          });
        }
      }

      const pedidoAjustado = await prisma.$transaction(async (tx) => {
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

        const statusAposAjuste = valorEstornoFinal > 0 ? ('ESTORNO_PARCIAL' as any) : 'PAGO';
        const obsAjuste = `Pedido ajustado após pagamento tardio (> 48h). Novo total: R$ ${novoTotal.toFixed(
          2
        )}${
          valorEstornoFinal > 0
            ? ` | Estorno parcial de R$ ${valorEstornoFinal.toFixed(2)} no Mercado Pago`
            : ''
        }.${motivo ? ` Obs: ${String(motivo).trim()}` : ''}`;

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
                observacao: obsAjuste.slice(0, 190),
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

        await registrarHistoricoPedidoSeguro(tx, {
          pedidoId: atualizado.id,
          tipo: valorEstornoFinal > 0 ? 'CANCELAMENTO_PARCIAL' : 'ATUALIZACAO',
          observacao: obsAjuste,
          adminId,
          snapshotAnterior,
          snapshotAtual: montarSnapshotPedido(atualizado),
          pedidoRefNfe: pedido,
        });

        await registrarLogAtividadeSeguro(
          tx,
          adminId,
          `Ajustou pedido #${pedido.numeroPedido} para R$ ${novoTotal.toFixed(2)}${
            valorEstornoFinal > 0 ? ` com estorno parcial de R$ ${valorEstornoFinal.toFixed(2)}` : ''
          }.`
        );

        return atualizado;
      });

      await enfileirarNfeSeNecessario(pedidoAjustado, 'ajustar-itens');
      emitirAtualizacaoPedidoSocket(pedidoAjustado);

      const pedidoFormatado = normalizarPedidoRetorno(pedidoAjustado);

      return res.status(200).json({
        message:
          valorEstornoFinal > 0
            ? `Pedido atualizado para R$ ${novoTotal.toFixed(
                2
              )}, estorno parcial de R$ ${valorEstornoFinal.toFixed(2)} realizado e NF-e enfileirada!`
            : 'Pedido atualizado para PAGO e NF-e enfileirada!',
        diferencaEstorno: valorEstornoFinal,
        refund: refundData,
        pedido: pedidoFormatado,
      });
    } catch (error: any) {
      const msg = String(error?.message || '');
      const ehErroRegra =
        msg.includes('Saldo insuficiente') || msg.includes('MERCADOPAGO_ACCESS_TOKEN');
      return res.status(ehErroRegra ? 400 : 500).json({
        message: error?.message || 'Erro interno ao ajustar itens do pedido.',
      });
    }
  },

  async auditarPagamentoTardio(req: Request, res: Response) {
    try {
      const pedidoId = String(req.params.id);
      const pedido = await prisma.pedido.findUnique({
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
    } catch (error: any) {
      return res.status(500).json({ message: 'Erro interno ao auditar pagamento tardio.' });
    }
  },

  async resolverPagamentoTardio(req: Request, res: Response) {
    const { acao } = req.body as { acao?: string };
    if (acao === 'CANCELAR_ESTORNO_TOTAL') {
      return cancelamentoTardioAdminController.cancelarComEstorno(req, res);
    }
    if (acao === 'LIBERAR_ENVIO') {
      return cancelamentoTardioAdminController.confirmarAposExpiracao(req, res);
    }
    return cancelamentoTardioAdminController.ajustarItens(req, res);
  },
};