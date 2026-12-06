import React, { useState, useEffect, useMemo } from 'react';
import styles from './PosVendaPedidoBox.module.css';

export type TipoOperacaoPosVenda =
  | 'CANCELAMENTO_ANTES_ENVIO'
  | 'DEVOLUCAO_POS_ENVIO'
  | 'TROCA_PECA';

export type MotivoEstoquePosVenda =
  | 'Troca'
  | 'Devolução de Clientes'
  | 'Estorno ou Cancelamento de Pedido';

export type AcaoFiscalBlingTipo =
  | 'CANCELAR_NFE_TOTAL'
  | 'CANCELAR_E_REEMITIR_NFE'
  | 'EMITIR_NOVA_NFE'
  | 'NFE_DEVOLUCAO_PARCIAL'
  | 'NFE_DEVOLUCAO_TOTAL'
  | 'NENHUMA';

export interface ItemPedidoPosVenda {
  id: string;
  produtoId?: string;
  corId?: string;
  tamanhoId?: string;
  nomeProduto?: string;
  produtoNome?: string;
  corNome?: string | { nome?: string; slug?: string; id?: string | number } | null;
  tamanho?: string | { nome?: string; slug?: string; id?: string | number } | null;
  tamanhoNome?: string | { nome?: string; slug?: string; id?: string | number } | null;
  quantidade: number;
  precoUnitario: number;
  imagemUrl?: string;
}

export interface PedidoPosVenda {
  id: string;
  codigoPedido?: string;
  status: string;
  total?: number;
  valorTotal?: number;
  freteValor?: number;
  valorFrete?: number;
  mpPaymentId?: string | null;
  valorEstornado?: number | null;
  blingNfeId?: string | number | null;
  nfeStatus?: string | null;
  nfeNumero?: string | null;
  chaveAcessoNfe?: string | null;
  temNfeAutorizada?: boolean;
  nfeDataAutorizacao?: string | null;
  dataEmissaoNfe?: string | null;
  dataCriacao?: string;
  createdAt?: string;
  itens: ItemPedidoPosVenda[];
  historicoStatus?: Array<{
    id?: string;
    status: string;
    data: string;
    observacao?: string;
  }>;
}

interface ItemEstadoLocal {
  quantidadeOperacao: number;
  reporEstoque: boolean;
  motivoEstoque: MotivoEstoquePosVenda;
  avaliacaoObservacao: string;
}

interface SimulacaoBackendResponse {
  fluxo: TipoOperacaoPosVenda;
  operacaoTotalItens: boolean;
  valorOriginalPedido: number;
  jaEstornado: number;
  saldoMaximoEstornavel: number;
  subtotalOperacao: number;
  subtotalRestante: number;
  fretePedido: number;
  incluirFreteNoEstorno: boolean;
  valorFreteEstorno: number;
  valorSugeridoEstorno: number;
  novoValorPedido: number;
}

interface VariacaoCatalogoTroca {
  id: string;
  estoque: number;
  ativo?: boolean;
  corId?: string | null;
  tamanhoId?: string | null;
  cor?: { id?: string; nome?: string; hex?: string; ativo?: boolean } | null;
  tamanho?: { id?: string; nome?: string; ativo?: boolean } | null;
}

interface ProdutoCatalogoTroca {
  id: string;
  nome: string;
  preco: number;
  temOferta?: boolean;
  precoPromocional?: number | null;
  ativo?: boolean;
  estoques: VariacaoCatalogoTroca[];
}

interface NovaPecaTrocaLinha {
  idLinha: string;
  produtoId: string;
  variacaoId: string;
  quantidade: number;
}

interface PosVendaPedidoBoxProps {
  pedido: PedidoPosVenda;
  apiUrl: string;
  adminFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  onEmitirNovaNfe: (pedidoId: string) => Promise<void>;
  onSucessoOperacao: () => Promise<void>;
  onMarcarNfeCancelada?: (pedidoId: string) => Promise<void>;
}

const LIMITE_MOTIVO_HISTORICO = 120;

function extrairTextoSeguro(val: unknown, fallback = ''): string {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string' || typeof val === 'number') return String(val);
  if (typeof val === 'object') {
    const obj = val as Record<string, any>;
    if (typeof obj.nome === 'string') return obj.nome;
    if (typeof obj.slug === 'string') return obj.slug;
    if (typeof obj.id === 'string' || typeof obj.id === 'number') return String(obj.id);
  }
  return fallback;
}

function toNum(val: unknown, fallback = 0): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : fallback;
  }
  if (typeof val === 'string') {
    const normalizado = val.trim().replace(',', '.');
    const parsed = Number(normalizado);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  const parsed = Number(val);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function fmtMoney(val: unknown, fallback = 0): string {
  return toNum(val, fallback).toFixed(2);
}

function getPrecoEfetivoCatalogo(prod?: ProdutoCatalogoTroca | null): number {
  if (!prod) return 0;
  if (
    prod.temOferta &&
    prod.precoPromocional !== null &&
    prod.precoPromocional !== undefined &&
    toNum(prod.precoPromocional, 0) > 0
  ) {
    return toNum(prod.precoPromocional, 0);
  }
  return toNum(prod.preco, 0);
}

function prepararMotivoParaEnvio(
  motivo: string,
  acaoFiscal: AcaoFiscalBlingTipo,
  maxLen = LIMITE_MOTIVO_HISTORICO
): string {
  const limpo = motivo.trim().slice(0, maxLen);
  const exige15Caracteres =
    acaoFiscal === 'CANCELAR_NFE_TOTAL' || acaoFiscal === 'CANCELAR_E_REEMITIR_NFE';

  if (!exige15Caracteres || limpo.length >= 15) {
    return limpo;
  }

  const complemento = 'Cancelamento de venda solicitado pelo administrador';
  const combinado = limpo ? `${limpo} - ${complemento}` : complemento;
  return combinado.slice(0, maxLen).trim();
}

export const PosVendaPedidoBox: React.FC<PosVendaPedidoBoxProps> = ({
  pedido,
  apiUrl,
  adminFetch,
  onEmitirNovaNfe,
  onSucessoOperacao,
  onMarcarNfeCancelada,
}) => {
  const [painelAberto, setPainelAberto] = useState<boolean>(false);
  const [mostrarGuiaCenarios, setMostrarGuiaCenarios] = useState<boolean>(false);
  const [fluxo, setFluxo] = useState<TipoOperacaoPosVenda>('CANCELAMENTO_ANTES_ENVIO');

  const [itensState, setItensState] = useState<{ [itemId: string]: ItemEstadoLocal }>({});
  const [incluirFreteNoEstorno, setIncluirFreteNoEstorno] = useState<boolean>(false);
  const [freteAlteradoManualmente, setFreteAlteradoManualmente] = useState<boolean>(false);

  const [valorEstornoManual, setValorEstornoManual] = useState<string>('');
  const [estornoEditadoManualmente, setEstornoEditadoManualmente] = useState<boolean>(false);
  const [estornarNoMercadoPago, setEstornarNoMercadoPago] = useState<boolean>(true);

  const [catalogoTroca, setCatalogoTroca] = useState<ProdutoCatalogoTroca[]>([]);
  const [carregandoCatalogoTroca, setCarregandoCatalogoTroca] = useState<boolean>(false);
  const [erroCatalogoTroca, setErroCatalogoTroca] = useState<string | null>(null);

  const [devolucoesTrocaState, setDevolucoesTrocaState] = useState<{
    [itemId: string]: {
      selecionado: boolean;
      quantidade: number;
      reporEstoque: boolean;
      motivoEstoque: MotivoEstoquePosVenda;
      avaliacaoObservacao: string;
    };
  }>({});

  const [novasPecasTroca, setNovasPecasTroca] = useState<NovaPecaTrocaLinha[]>([
    { idLinha: 'linha-inicial', produtoId: '', variacaoId: '', quantidade: 1 },
  ]);
  const [buscaProdutoLinha, setBuscaProdutoLinha] = useState<{ [idLinha: string]: string }>({});
  const [aplicarAjusteMpTroca, setAplicarAjusteMpTroca] = useState<boolean>(true);
  const [gerarLinkAoConfirmar, setGerarLinkAoConfirmar] = useState<boolean>(true);
  const [gerandoLinkAvulso, setGerandoLinkAvulso] = useState<boolean>(false);
  const [linkPagamentoGerado, setLinkPagamentoGerado] = useState<string | null>(null);
  const [avisoLinkGerado, setAvisoLinkGerado] = useState<string | null>(null);
  const [linkCopiado, setLinkCopiado] = useState<boolean>(false);

  const [motivoGeral, setMotivoGeral] = useState<string>('');
  const [acaoFiscalBling, setAcaoFiscalBling] = useState<AcaoFiscalBlingTipo>('NENHUMA');

  const [simulacaoServidor, setSimulacaoServidor] = useState<SimulacaoBackendResponse | null>(null);
  const [processando, setProcessando] = useState<boolean>(false);
  const [marcandoCancelada, setMarcandoCancelada] = useState<boolean>(false);
  const [emitindoNovaNfe, setEmitindoNovaNfe] = useState<boolean>(false);

  useEffect(() => {
    setSimulacaoServidor(null);
    setEstornoEditadoManualmente(false);

    const mapaTroca: {
      [itemId: string]: {
        selecionado: boolean;
        quantidade: number;
        reporEstoque: boolean;
        motivoEstoque: MotivoEstoquePosVenda;
        avaliacaoObservacao: string;
      };
    } = {};

    (pedido.itens || []).forEach((it, idx) => {
      mapaTroca[it.id] = {
        selecionado: idx === 0,
        quantidade: 1,
        reporEstoque: true,
        motivoEstoque: 'Troca',
        avaliacaoObservacao: '',
      };
    });
    setDevolucoesTrocaState(mapaTroca);
    setNovasPecasTroca([
      { idLinha: `linha-${Date.now()}`, produtoId: '', variacaoId: '', quantidade: 1 },
    ]);
    setBuscaProdutoLinha({});
  }, [pedido.id, pedido.status, pedido.itens]);

  const temNfeAutorizada = Boolean(
    pedido.temNfeAutorizada || (pedido.nfeStatus === 'AUTORIZADA' && pedido.chaveAcessoNfe)
  );

  const temNfeVinculada = Boolean(
    temNfeAutorizada ||
      Boolean(pedido.nfeNumero) ||
      Boolean(pedido.blingNfeId) ||
      Boolean(pedido.chaveAcessoNfe)
  );

  const statusAptoParaCancelamentoFiscal = [
    'PAGO',
    'ESTORNO_PARCIAL',
    'EM_SEPARACAO',
    'EM_TROCA',
    'PAGO_APOS_EXPIRACAO',
  ].includes(String(pedido.status || ''));

  const pedidoElegivelParaTroca = [
    'PAGO',
    'ESTORNO_PARCIAL',
    'EM_SEPARACAO',
    'ENVIADO',
    'ENTREGUE',
    'EM_TROCA',
    'PAGO_APOS_EXPIRACAO',
  ].includes(String(pedido.status || ''));

  const infoPrazoNfe = useMemo(() => {
    const dataAutorizacaoNfe = pedido.nfeDataAutorizacao || pedido.dataEmissaoNfe || null;
    const dataPedidoFallback = pedido.dataCriacao || pedido.createdAt || null;

    const jaTeveEnvioOuEntregaNoHistorico = Array.isArray(pedido.historicoStatus)
      ? pedido.historicoStatus.some((h) =>
          ['ENVIADO', 'ENTREGUE'].includes(String(h?.status || ''))
        )
      : false;

    const enviadoOuEntregue =
      ['ENVIADO', 'ENTREGUE'].includes(String(pedido.status || '')) ||
      jaTeveEnvioOuEntregaNoHistorico;

    const estaPendenteSemNota = String(pedido.status || '') === 'PENDENTE' && !temNfeVinculada;

    if (estaPendenteSemNota) {
      return {
        enviadoOuEntregue: false,
        dentroDas24h: true,
        podeCancelarNfe: false,
        estaPendenteSemNota: true,
        textoRestante: 'Pedido pendente · Sem NF-e',
      };
    }

    if (enviadoOuEntregue) {
      return {
        enviadoOuEntregue: true,
        dentroDas24h: false,
        podeCancelarNfe: false,
        estaPendenteSemNota: false,
        textoRestante: 'Mercadoria enviada/entregue · Estorno/Devolução',
      };
    }

    // Se ainda não há NF-e autorizada/emitida, não bloqueia cancelamento por causa da data do pedido
    if (!dataAutorizacaoNfe && !temNfeVinculada) {
      return {
        enviadoOuEntregue: false,
        dentroDas24h: true,
        podeCancelarNfe: statusAptoParaCancelamentoFiscal,
        estaPendenteSemNota: false,
        textoRestante: 'Sem NF-e autorizada · Cancelamento antes do envio',
      };
    }

    const referenciaData = dataAutorizacaoNfe || dataPedidoFallback;
    if (!referenciaData) {
      return {
        enviadoOuEntregue: false,
        dentroDas24h: true,
        podeCancelarNfe: statusAptoParaCancelamentoFiscal,
        estaPendenteSemNota: false,
        textoRestante: 'Dentro das 24h · Conferir NF-e na Bling',
      };
    }

    const inicioMs = new Date(referenciaData).getTime();
    if (Number.isNaN(inicioMs)) {
      return {
        enviadoOuEntregue: false,
        dentroDas24h: true,
        podeCancelarNfe: statusAptoParaCancelamentoFiscal,
        estaPendenteSemNota: false,
        textoRestante: 'Conferir prazo de 24h na Bling',
      };
    }

    const limiteMs = inicioMs + 24 * 60 * 60 * 1000;
    const restanteMs = limiteMs - Date.now();
    const dentroDas24h = restanteMs > 0;

    let textoRestante = 'Prazo de 24h encerrado · Estorno/Devolução';
    if (dentroDas24h) {
      const totalMin = Math.floor(restanteMs / (1000 * 60));
      const horas = Math.floor(totalMin / 60);
      const minutos = totalMin % 60;
      textoRestante = dataAutorizacaoNfe
        ? `Restam ${horas}h ${minutos}min da autorização da NF-e`
        : `Restam ${horas}h ${minutos}min (dentro das 24h)`;
    }

    const podeCancelarNfe = statusAptoParaCancelamentoFiscal && dentroDas24h;

    return {
      enviadoOuEntregue: false,
      dentroDas24h,
      podeCancelarNfe,
      estaPendenteSemNota: false,
      textoRestante,
    };
  }, [pedido, statusAptoParaCancelamentoFiscal, temNfeVinculada]);

  useEffect(() => {
    const fluxoInicial: TipoOperacaoPosVenda = infoPrazoNfe.podeCancelarNfe
      ? 'CANCELAMENTO_ANTES_ENVIO'
      : 'DEVOLUCAO_POS_ENVIO';

    setFluxo(fluxoInicial);
    setFreteAlteradoManualmente(false);
    setEstornoEditadoManualmente(false);
    setIncluirFreteNoEstorno(false);
    setMotivoGeral('');
    setAcaoFiscalBling('NENHUMA');

    const mapaInicial: { [itemId: string]: ItemEstadoLocal } = {};
    (pedido.itens || []).forEach((it) => {
      mapaInicial[it.id] = {
        quantidadeOperacao: 0,
        reporEstoque: false,
        motivoEstoque:
          fluxoInicial === 'CANCELAMENTO_ANTES_ENVIO'
            ? 'Estorno ou Cancelamento de Pedido'
            : 'Devolução de Clientes',
        avaliacaoObservacao: '',
      };
    });
    setItensState(mapaInicial);
  }, [pedido.id, pedido.status, pedido.itens, infoPrazoNfe.podeCancelarNfe]);

  useEffect(() => {
    if (!painelAberto || fluxo !== 'TROCA_PECA' || catalogoTroca.length > 0) return;

    let cancelado = false;
    const carregarCatalogoApi = async () => {
      setCarregandoCatalogoTroca(true);
      setErroCatalogoTroca(null);
      try {
        const res = await adminFetch(`${apiUrl}/produtos`);
        if (!res.ok) {
          throw new Error('Não foi possível carregar os produtos da loja para troca.');
        }
        const data = await res.json();
        const listaBruta = Array.isArray(data)
          ? data
          : Array.isArray(data?.produtos)
          ? data.produtos
          : [];

        const formatados: ProdutoCatalogoTroca[] = listaBruta
          .filter((p: any) => p.ativo !== false && p.ativo !== 0)
          .map((p: any) => {
            const rawList = Array.isArray(p.estoques)
              ? p.estoques
              : Array.isArray(p.tamanhos)
              ? p.tamanhos
              : [];

            const estoquesValidos: VariacaoCatalogoTroca[] = rawList
              .filter(
                (est: any) =>
                  est.ativo !== false &&
                  est.cor?.ativo !== false &&
                  est.tamanho?.ativo !== false &&
                  toNum(est.estoque, 0) > 0
              )
              .map((est: any, idx: number) => ({
                id: String(
                  est.id ||
                    `${p.id}-${est.corId || est.cor?.id || idx}-${
                      est.tamanhoId || est.tamanho?.id || idx
                    }`
                ),
                estoque: toNum(est.estoque, 0),
                ativo: est.ativo !== false,
                corId: est.corId || est.cor?.id || null,
                tamanhoId: est.tamanhoId || est.tamanho?.id || null,
                cor: est.cor || null,
                tamanho: est.tamanho || null,
              }));

            return {
              id: String(p.id),
              nome: String(p.nome || p.name || 'Produto'),
              preco: toNum(p.preco ?? p.originalPrice, 0),
              temOferta: Boolean(p.temOferta || p.hasOffer),
              precoPromocional:
                p.precoPromocional !== null && p.precoPromocional !== undefined
                  ? toNum(p.precoPromocional, 0)
                  : p.offerPrice !== null && p.offerPrice !== undefined
                  ? toNum(p.offerPrice, 0)
                  : null,
              ativo: p.ativo !== false && p.ativo !== 0,
              estoques: estoquesValidos,
            };
          })
          .filter((p: ProdutoCatalogoTroca) => p.estoques.length > 0);

        if (!cancelado) {
          setCatalogoTroca(formatados);
          if (formatados.length > 0) {
            const primeiroItemPedido = pedido.itens?.[0];
            const prodInicial =
              formatados.find((p) => p.id === primeiroItemPedido?.produtoId) || formatados[0];
            const varInicialId = prodInicial.estoques[0]?.id || '';

            setNovasPecasTroca((prev) =>
              prev.map((linha) =>
                linha.produtoId
                  ? linha
                  : {
                      ...linha,
                      produtoId: prodInicial.id,
                      variacaoId: varInicialId,
                    }
              )
            );
          }
        }
      } catch (err: any) {
        if (!cancelado) {
          setErroCatalogoTroca(err?.message || 'Erro ao buscar produtos na API.');
        }
      } finally {
        if (!cancelado) setCarregandoCatalogoTroca(false);
      }
    };

    carregarCatalogoApi();
    return () => {
      cancelado = true;
    };
  }, [painelAberto, fluxo, catalogoTroca.length, apiUrl, adminFetch, pedido.itens]);

  const handleAdicionarLinhaNovaPeca = () => {
    const primeiroItemPedido = pedido.itens?.[0];
    const prodPadrao =
      catalogoTroca.find((p) => p.id === primeiroItemPedido?.produtoId) || catalogoTroca[0];
    setNovasPecasTroca((prev) => [
      ...prev,
      {
        idLinha: `linha-${Date.now()}-${prev.length + 1}`,
        produtoId: prodPadrao?.id || '',
        variacaoId: prodPadrao?.estoques?.[0]?.id || '',
        quantidade: 1,
      },
    ]);
  };

  const handleRemoverLinhaNovaPeca = (idLinha: string) => {
    setNovasPecasTroca((prev) =>
      prev.length <= 1 ? prev : prev.filter((l) => l.idLinha !== idLinha)
    );
    setBuscaProdutoLinha((prev) => {
      const copia = { ...prev };
      delete copia[idLinha];
      return copia;
    });
  };

  const handleAlterarProdutoLinhaTroca = (idLinha: string, novoProdId: string) => {
    const prodObj = catalogoTroca.find((p) => p.id === novoProdId);
    const primeiraVarId = prodObj?.estoques?.[0]?.id || '';
    setNovasPecasTroca((prev) =>
      prev.map((l) =>
        l.idLinha === idLinha
          ? {
              ...l,
              produtoId: novoProdId,
              variacaoId: primeiraVarId,
              quantidade: 1,
            }
          : l
      )
    );
  };

  const handleBuscaProdutoLinhaChange = (idLinha: string, termo: string) => {
    setBuscaProdutoLinha((prev) => ({ ...prev, [idLinha]: termo }));

    const limpo = termo.trim().toLowerCase();
    if (!limpo) return;

    const matchExato = catalogoTroca.find(
      (p) => p.id.toLowerCase() === limpo || p.nome.toLowerCase() === limpo
    );
    const matchParcial =
      matchExato ||
      catalogoTroca.find(
        (p) => p.id.toLowerCase().includes(limpo) || p.nome.toLowerCase().includes(limpo)
      );

    if (matchParcial) {
      handleAlterarProdutoLinhaTroca(idLinha, matchParcial.id);
    }
  };

  const resumoTroca = useMemo(() => {
    const devolucoesSelecionadas = (pedido.itens || [])
      .map((item) => {
        const st = devolucoesTrocaState[item.id];
        if (!st?.selecionado) return null;
        const qtdMax = Math.max(1, toNum(item.quantidade, 1));
        const qtdDev = Math.max(1, Math.min(qtdMax, Math.floor(toNum(st.quantidade, 1))));
        const precoUnit = toNum(item.precoUnitario, 0);
        const subtotalItem = Number((precoUnit * qtdDev).toFixed(2));
        return {
          item,
          qtdMax,
          qtdDev,
          precoUnit,
          subtotalItem,
          reporEstoque: Boolean(st.reporEstoque),
          motivoEstoque: st.motivoEstoque || 'Troca',
          avaliacaoObservacao: st.avaliacaoObservacao || '',
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const totalDevolvido = Number(
      devolucoesSelecionadas.reduce((acc, d) => acc + d.subtotalItem, 0).toFixed(2)
    );
    const totalUnidadesDevolvidas = devolucoesSelecionadas.reduce((acc, d) => acc + d.qtdDev, 0);

    const novasResolvidas = novasPecasTroca
      .map((linha) => {
        const prod = catalogoTroca.find((p) => p.id === linha.produtoId) || null;
        if (!prod) return null;
        const variacoes = prod.estoques || [];
        const variacao =
          variacoes.find((v) => v.id === linha.variacaoId) || variacoes[0] || null;
        if (!variacao) return null;

        const maxEst = Math.max(1, toNum(variacao.estoque, 1));
        const qtdNova = Math.max(1, Math.min(maxEst, Math.floor(toNum(linha.quantidade, 1))));
        const precoUnit = getPrecoEfetivoCatalogo(prod);
        const subtotalNovo = Number((precoUnit * qtdNova).toFixed(2));

        return {
          idLinha: linha.idLinha,
          produto: prod,
          variacao,
          maxEst,
          qtdNova,
          precoUnit,
          subtotalNovo,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const totalNovo = Number(
      novasResolvidas.reduce((acc, n) => acc + n.subtotalNovo, 0).toFixed(2)
    );
    const totalUnidadesNovas = novasResolvidas.reduce((acc, n) => acc + n.qtdNova, 0);

    const diferenca = Number((totalNovo - totalDevolvido).toFixed(2));
    const valorCobrarCliente = diferenca > 0 ? diferenca : 0;
    const valorEstornarCliente = diferenca < 0 ? Math.abs(diferenca) : 0;

    return {
      devolucoesSelecionadas,
      totalDevolvido,
      totalUnidadesDevolvidas,
      novasResolvidas,
      totalNovo,
      totalUnidadesNovas,
      diferenca,
      valorCobrarCliente,
      valorEstornarCliente,
    };
  }, [pedido.itens, devolucoesTrocaState, novasPecasTroca, catalogoTroca]);

  const resumoCalculado = useMemo(() => {
    const fretePedido = Number(toNum(pedido.freteValor ?? pedido.valorFrete ?? 0, 0).toFixed(2));
    const valorOriginalPedido = Number(toNum(pedido.total ?? pedido.valorTotal ?? 0, 0).toFixed(2));

    let subtotalOperacao = 0;
    let subtotalRestante = 0;
    let totalUnidadesOriginais = 0;
    let totalUnidadesOperacao = 0;

    (pedido.itens || []).forEach((item) => {
      const qtdOrig = toNum(item.quantidade, 0);
      const preco = toNum(item.precoUnitario, 0);
      const qtdOp = Math.min(
        qtdOrig,
        Math.max(0, toNum(itensState[item.id]?.quantidadeOperacao, 0))
      );
      const qtdRest = Math.max(0, qtdOrig - qtdOp);

      totalUnidadesOriginais += qtdOrig;
      totalUnidadesOperacao += qtdOp;
      subtotalOperacao += preco * qtdOp;
      subtotalRestante += preco * qtdRest;
    });

    subtotalOperacao = Number(subtotalOperacao.toFixed(2));
    subtotalRestante = Number(subtotalRestante.toFixed(2));

    const operacaoTotalItens =
      totalUnidadesOriginais > 0 && totalUnidadesOperacao === totalUnidadesOriginais;

    const valorFreteNoEstorno = incluirFreteNoEstorno ? fretePedido : 0;
    const calculadoOperacao = Number((subtotalOperacao + valorFreteNoEstorno).toFixed(2));

    const jaEstornadoRaw = simulacaoServidor
      ? toNum(simulacaoServidor.jaEstornado, 0)
      : toNum(pedido.valorEstornado, 0);

    const saldoRestantePedido = Math.max(
      0,
      Number((valorOriginalPedido - jaEstornadoRaw).toFixed(2))
    );

    const saldoMaximoEstornavel = Math.max(
      0,
      Number(Math.max(saldoRestantePedido, calculadoOperacao, valorOriginalPedido).toFixed(2))
    );

    const valorSugeridoEstorno =
      subtotalOperacao > 0 || (incluirFreteNoEstorno && fretePedido > 0)
        ? calculadoOperacao
        : 0;

    const novoValorPedido = Math.max(
      0,
      Number((subtotalRestante + (incluirFreteNoEstorno ? 0 : fretePedido)).toFixed(2))
    );

    return {
      fretePedido,
      valorOriginalPedido,
      subtotalOperacao,
      subtotalRestante,
      totalUnidadesOriginais,
      totalUnidadesOperacao,
      operacaoTotalItens,
      jaEstornado: jaEstornadoRaw,
      saldoMaximoEstornavel,
      valorFreteNoEstorno,
      valorSugeridoEstorno,
      novoValorPedido,
    };
  }, [pedido, itensState, incluirFreteNoEstorno, simulacaoServidor]);

  useEffect(() => {
    if (!freteAlteradoManualmente) {
      setIncluirFreteNoEstorno(resumoCalculado.operacaoTotalItens);
    }
  }, [resumoCalculado.operacaoTotalItens, freteAlteradoManualmente]);

  useEffect(() => {
    if (!estornoEditadoManualmente) {
      setValorEstornoManual(fmtMoney(resumoCalculado.valorSugeridoEstorno));
    }
  }, [resumoCalculado.valorSugeridoEstorno, estornoEditadoManualmente]);

  useEffect(() => {
    if (!painelAberto) {
      setAcaoFiscalBling('NENHUMA');
      return;
    }

    if (fluxo === 'TROCA_PECA') {
      if (!temNfeVinculada || infoPrazoNfe.estaPendenteSemNota) {
        setAcaoFiscalBling('NENHUMA');
      } else if (infoPrazoNfe.podeCancelarNfe) {
        setAcaoFiscalBling('CANCELAR_E_REEMITIR_NFE');
      } else {
        setAcaoFiscalBling('NFE_DEVOLUCAO_PARCIAL');
      }
      return;
    }

    if (resumoCalculado.totalUnidadesOperacao <= 0) {
      setAcaoFiscalBling('NENHUMA');
      return;
    }

    if (fluxo === 'CANCELAMENTO_ANTES_ENVIO' && infoPrazoNfe.podeCancelarNfe) {
      if (temNfeVinculada) {
        setAcaoFiscalBling(
          resumoCalculado.operacaoTotalItens ? 'CANCELAR_NFE_TOTAL' : 'CANCELAR_E_REEMITIR_NFE'
        );
      } else {
        setAcaoFiscalBling('NENHUMA');
      }
    } else if (temNfeVinculada && !infoPrazoNfe.estaPendenteSemNota) {
      setAcaoFiscalBling(
        resumoCalculado.operacaoTotalItens ? 'NFE_DEVOLUCAO_TOTAL' : 'NFE_DEVOLUCAO_PARCIAL'
      );
    } else {
      setAcaoFiscalBling('NENHUMA');
    }
  }, [
    painelAberto,
    fluxo,
    temNfeVinculada,
    infoPrazoNfe.podeCancelarNfe,
    infoPrazoNfe.estaPendenteSemNota,
    resumoCalculado.operacaoTotalItens,
    resumoCalculado.totalUnidadesOperacao,
  ]);

  useEffect(() => {
    if (!painelAberto || fluxo === 'TROCA_PECA') return;

    const itensPayload = (pedido.itens || []).map((it) => ({
      itemId: it.id,
      quantidadeOperacao: toNum(itensState[it.id]?.quantidadeOperacao, 0),
    }));

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const resp = await adminFetch(`${apiUrl}/pedidos/${pedido.id}/simular-pos-venda`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fluxo,
            itens: itensPayload,
            incluirFreteNoEstorno,
          }),
          signal: controller.signal,
        });
        if (resp.ok) {
          const data = await resp.json();
          setSimulacaoServidor(data);
        }
      } catch {
        // Silencioso durante digitação
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    painelAberto,
    fluxo,
    pedido.id,
    pedido.itens,
    itensState,
    incluirFreteNoEstorno,
    apiUrl,
    adminFetch,
  ]);

  const handleTrocarFluxo = (novoFluxo: TipoOperacaoPosVenda) => {
    if (novoFluxo === 'CANCELAMENTO_ANTES_ENVIO' && !infoPrazoNfe.podeCancelarNfe) {
      setFluxo('DEVOLUCAO_POS_ENVIO');
      return;
    }

    setFluxo(novoFluxo);
    const motivoDefault: MotivoEstoquePosVenda =
      novoFluxo === 'CANCELAMENTO_ANTES_ENVIO'
        ? 'Estorno ou Cancelamento de Pedido'
        : 'Devolução de Clientes';

    if (novoFluxo === 'TROCA_PECA') {
      return;
    }

    setItensState((prev) => {
      const copia = { ...prev };
      Object.keys(copia).forEach((itemId) => {
        copia[itemId] = {
          ...copia[itemId],
          motivoEstoque: motivoDefault,
        };
      });
      return copia;
    });
  };

  const handleAlterarQtdItem = (itemId: string, qtdMax: number, novaQtd: number) => {
    const validada = Math.max(0, Math.min(qtdMax, Math.floor(toNum(novaQtd, 0))));
    setEstornoEditadoManualmente(false);
    setItensState((prev) => ({
      ...prev,
      [itemId]: {
        ...prev[itemId],
        quantidadeOperacao: validada,
        reporEstoque: validada === 0 ? false : prev[itemId]?.reporEstoque ?? false,
      },
    }));
  };

  const handleDevolverOuCancelarTodas = () => {
    setEstornoEditadoManualmente(false);
    setFreteAlteradoManualmente(false);
    setItensState((prev) => {
      const copia = { ...prev };
      (pedido.itens || []).forEach((it) => {
        copia[it.id] = {
          ...copia[it.id],
          quantidadeOperacao: toNum(it.quantidade, 0),
        };
      });
      return copia;
    });
  };

  const handleLimparSelecao = () => {
    setEstornoEditadoManualmente(false);
    setFreteAlteradoManualmente(false);
    setItensState((prev) => {
      const copia = { ...prev };
      (pedido.itens || []).forEach((it) => {
        copia[it.id] = {
          ...copia[it.id],
          quantidadeOperacao: 0,
          reporEstoque: false,
          avaliacaoObservacao: '',
        };
      });
      return copia;
    });
  };

  const handleReporTodasAprovadas = () => {
    setItensState((prev) => {
      const copia = { ...prev };
      Object.keys(copia).forEach((itemId) => {
        if (toNum(copia[itemId]?.quantidadeOperacao, 0) > 0) {
          copia[itemId] = {
            ...copia[itemId],
            reporEstoque: true,
          };
        }
      });
      return copia;
    });
  };

  const handleMarcarCanceladaClick = async () => {
    if (!onMarcarNfeCancelada) return;
    setMarcandoCancelada(true);
    try {
      await onMarcarNfeCancelada(pedido.id);
    } finally {
      setMarcandoCancelada(false);
    }
  };

  const handleEmitirNovaNfeClick = async () => {
    setEmitindoNovaNfe(true);
    try {
      await onEmitirNovaNfe(pedido.id);
    } finally {
      setEmitindoNovaNfe(false);
    }
  };

  const handleCopiarLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setLinkCopiado(true);
      setTimeout(() => setLinkCopiado(false), 2500);
    } catch {
      setLinkCopiado(false);
    }
  };

  const handleGerarLinkAvulso = async () => {
    if (resumoTroca.valorCobrarCliente <= 0) {
      alert('Não há diferença a cobrar do cliente no momento.');
      return;
    }
    setGerandoLinkAvulso(true);
    setAvisoLinkGerado(null);
    setLinkCopiado(false);
    try {
      const res = await adminFetch(`${apiUrl}/pedidos/${pedido.id}/gerar-link-diferenca`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          valorCobrarCliente: resumoTroca.valorCobrarCliente,
          descricao: `Diferença de Troca · Pedido #${pedido.codigoPedido || pedido.id.slice(0, 8)}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.message || 'Não foi possível gerar o link de pagamento.');
      }
      if (data?.paymentLink) {
        setLinkPagamentoGerado(String(data.paymentLink));
      } else {
        setAvisoLinkGerado(data?.message || 'Link não retornado pelo Mercado Pago.');
      }
    } catch (err: any) {
      setAvisoLinkGerado(err?.message || 'Erro ao gerar link de pagamento.');
    } finally {
      setGerandoLinkAvulso(false);
    }
  };

  const handleConfirmarTroca = async () => {
    if (resumoTroca.devolucoesSelecionadas.length === 0) {
      alert('Marque ao menos uma peça devolvida pelo cliente para registrar a troca.');
      return;
    }

    if (resumoTroca.novasResolvidas.length === 0) {
      alert('Selecione ao menos uma nova peça/variação em estoque para enviar na troca.');
      return;
    }

    if (!motivoGeral.trim()) {
      alert('Informe o motivo da troca para registro de auditoria.');
      return;
    }

    const motivoFinalEnvio = prepararMotivoParaEnvio(
      motivoGeral,
      acaoFiscalBling,
      LIMITE_MOTIVO_HISTORICO
    );
    if (motivoFinalEnvio !== motivoGeral.trim()) {
      setMotivoGeral(motivoFinalEnvio);
    }

    const itensDevolvidosPayload = resumoTroca.devolucoesSelecionadas.map((d) => ({
      itemPedidoId: d.item.id,
      quantidadeDevolvida: d.qtdDev,
      reporEstoque: d.reporEstoque,
      motivoEstoque: d.motivoEstoque,
      avaliacaoObservacao: d.avaliacaoObservacao.trim(),
    }));

    const itensNovosPayload = resumoTroca.novasResolvidas.map((n) => ({
      novoProdutoId: n.produto.id,
      novoVariacaoId: n.variacao.id,
      novoCorId: n.variacao.corId || n.variacao.cor?.id || null,
      novoCorNome: extrairTextoSeguro(n.variacao.cor?.nome, 'Padrão'),
      novoTamanhoId: n.variacao.tamanhoId || n.variacao.tamanho?.id || null,
      novoTamanho: extrairTextoSeguro(n.variacao.tamanho?.nome, 'Único'),
      quantidadeNova: n.qtdNova,
      precoUnitarioNovo: n.precoUnit,
    }));

    const resumoDevolvidasTexto = resumoTroca.devolucoesSelecionadas
      .map(
        (d) =>
          `${d.qtdDev}x ${extrairTextoSeguro(
            d.item.nomeProduto || d.item.produtoNome,
            'Produto'
          )} (repor: ${d.reporEstoque ? `Sim · ${d.motivoEstoque}` : 'Não'})`
      )
      .join('; ');

    const resumoNovasTexto = resumoTroca.novasResolvidas
      .map(
        (n) =>
          `${n.qtdNova}x ${n.produto.nome} (${extrairTextoSeguro(
            n.variacao.cor?.nome,
            'Padrão'
          )}/${extrairTextoSeguro(n.variacao.tamanho?.nome, 'Único')})`
      )
      .join('; ');

    const linhasResumo = [
      `Confirma a troca no pedido #${pedido.codigoPedido || pedido.id.slice(0, 8)}?`,
      `• Devolvido (${resumoTroca.totalUnidadesDevolvidas} un): ${resumoDevolvidasTexto} — R$ ${fmtMoney(
        resumoTroca.totalDevolvido
      )}`,
      `• Enviado (${resumoTroca.totalUnidadesNovas} un): ${resumoNovasTexto} — R$ ${fmtMoney(
        resumoTroca.totalNovo
      )}`,
    ];

    if (resumoTroca.valorEstornarCliente > 0) {
      linhasResumo.push(
        `• Diferença a estornar ao cliente: R$ ${fmtMoney(resumoTroca.valorEstornarCliente)}${
          aplicarAjusteMpTroca && pedido.mpPaymentId ? ' (via Mercado Pago)' : ' (registro interno)'
        }`
      );
    } else if (resumoTroca.valorCobrarCliente > 0) {
      linhasResumo.push(
        `• Diferença a cobrar do cliente: R$ ${fmtMoney(resumoTroca.valorCobrarCliente)}${
          gerarLinkAoConfirmar ? ' (gerar link de pagamento MP)' : ''
        }`
      );
    } else {
      linhasResumo.push('• Sem diferença de valor (R$ 0,00)');
    }

    if (!window.confirm(linhasResumo.join('\n'))) return;

    const primeiroDev = itensDevolvidosPayload[0];
    const primeiroNovo = itensNovosPayload[0];

    setProcessando(true);
    setAvisoLinkGerado(null);
    setLinkCopiado(false);
    try {
      const response = await adminFetch(`${apiUrl}/pedidos/${pedido.id}/registrar-troca`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itensDevolvidos: itensDevolvidosPayload,
          itensNovos: itensNovosPayload,
          itemPedidoId: primeiroDev.itemPedidoId,
          quantidadeDevolvida: primeiroDev.quantidadeDevolvida,
          reporEstoque: primeiroDev.reporEstoque,
          motivoEstoque: primeiroDev.motivoEstoque,
          avaliacaoObservacao: primeiroDev.avaliacaoObservacao,
          novoProdutoId: primeiroNovo.novoProdutoId,
          novoVariacaoId: primeiroNovo.novoVariacaoId,
          novoCorId: primeiroNovo.novoCorId,
          novoCorNome: primeiroNovo.novoCorNome,
          novoTamanhoId: primeiroNovo.novoTamanhoId,
          novoTamanho: primeiroNovo.novoTamanho,
          quantidadeNova: primeiroNovo.quantidadeNova,
          precoUnitarioNovo: primeiroNovo.precoUnitarioNovo,
          valorEstornarCliente: resumoTroca.valorEstornarCliente,
          valorCobrarCliente: resumoTroca.valorCobrarCliente,
          estornarNoMercadoPago: Boolean(
            aplicarAjusteMpTroca && pedido.mpPaymentId && resumoTroca.valorEstornarCliente > 0
          ),
          gerarLinkPagamento: Boolean(
            gerarLinkAoConfirmar && resumoTroca.valorCobrarCliente > 0
          ),
          acaoFiscalBling,
          motivoGeral: motivoFinalEnvio,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.message || data?.error || 'Erro ao registrar troca.');
      }

      if (data?.paymentLink) {
        setLinkPagamentoGerado(String(data.paymentLink));
      }
      if (data?.avisoLinkDiferenca) {
        setAvisoLinkGerado(String(data.avisoLinkDiferenca));
      }

      await onSucessoOperacao();
      setMotivoGeral('');
      setCatalogoTroca([]);
    } catch (err: any) {
      alert(err?.message || 'Erro ao comunicar com o servidor.');
    } finally {
      setProcessando(false);
    }
  };

  const handleConfirmarOperacao = async () => {
    if (fluxo === 'TROCA_PECA') {
      await handleConfirmarTroca();
      return;
    }

    if (resumoCalculado.totalUnidadesOperacao <= 0) {
      alert('Selecione a quantidade (mínimo 1) de pelo menos um item para continuar.');
      return;
    }

    if (!motivoGeral.trim()) {
      alert('Informe o motivo detalhado da devolução ou cancelamento.');
      return;
    }

    const valorEstornoNum = toNum(valorEstornoManual, NaN);
    if (
      Number.isNaN(valorEstornoNum) ||
      valorEstornoNum < 0 ||
      valorEstornoNum > resumoCalculado.saldoMaximoEstornavel
    ) {
      alert(
        `Valor de estorno inválido. Informe entre R$ 0,00 e R$ ${fmtMoney(
          resumoCalculado.saldoMaximoEstornavel
        )}.`
      );
      return;
    }

    const motivoFinalEnvio = prepararMotivoParaEnvio(
      motivoGeral,
      acaoFiscalBling,
      LIMITE_MOTIVO_HISTORICO
    );
    if (motivoFinalEnvio !== motivoGeral.trim()) {
      setMotivoGeral(motivoFinalEnvio);
    }

    const itensParaEnviar = (pedido.itens || []).map((it) => {
      const st = itensState[it.id];
      const qtdOp = toNum(st?.quantidadeOperacao, 0);
      return {
        itemId: it.id,
        quantidadeOperacao: qtdOp,
        reporEstoque: Boolean(st?.reporEstoque && qtdOp > 0),
        motivoEstoque: st?.motivoEstoque || 'Devolução de Clientes',
        avaliacaoObservacao: st?.avaliacaoObservacao || '',
      };
    });

    const qtdItensRepostos = itensParaEnviar
      .filter((i) => i.reporEstoque)
      .reduce((acc, i) => acc + i.quantidadeOperacao, 0);

    const textoConfirmacao = [
      `Confirma a operação de ${
        fluxo === 'CANCELAMENTO_ANTES_ENVIO'
          ? 'Cancelamento (Até 24h · Não Enviado)'
          : 'Devolução / Estorno Fiscal'
      }?`,
      `• Peças selecionadas: ${resumoCalculado.totalUnidadesOperacao} un`,
      `• Peças que retornarão ao estoque: ${qtdItensRepostos} un (triagem manual)`,
      `• Novo valor do pedido: R$ ${fmtMoney(resumoCalculado.novoValorPedido)}`,
      `• Orientação fiscal Bling: ${acaoFiscalBling}`,
      estornarNoMercadoPago && pedido.mpPaymentId && valorEstornoNum > 0
        ? `• Estorno automático no Mercado Pago: R$ ${fmtMoney(valorEstornoNum)}`
        : `• Estorno no Mercado Pago: Não será disparado nesta ação`,
    ].join('\n');

    if (!window.confirm(textoConfirmacao)) return;

    setProcessando(true);
    try {
      const response = await adminFetch(`${apiUrl}/pedidos/${pedido.id}/processar-pos-venda`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fluxo,
          motivoGeral: motivoFinalEnvio,
          itens: itensParaEnviar,
          incluirFreteNoEstorno,
          valorEstornoManual: valorEstornoNum,
          estornarNoMercadoPago,
          acaoFiscalBling,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.message || data?.error || 'Erro ao processar operação pós-venda.');
      }

      alert(data?.message || 'Operação registrada com sucesso!');
      handleLimparSelecao();
      setMotivoGeral('');
      await onSucessoOperacao();
    } catch (err: any) {
      alert(err?.message || 'Erro ao comunicar com o servidor.');
    } finally {
      setProcessando(false);
    }
  };

  if (!pedido.itens || pedido.itens.length === 0) {
    return null;
  }

  const exigeJustificativaLongaBling =
    infoPrazoNfe.podeCancelarNfe &&
    temNfeVinculada &&
    (acaoFiscalBling === 'CANCELAR_NFE_TOTAL' || acaoFiscalBling === 'CANCELAR_E_REEMITIR_NFE');
  const motivoCurtoParaBling =
    exigeJustificativaLongaBling &&
    motivoGeral.trim().length > 0 &&
    motivoGeral.trim().length < 15;

  const mostrarBotaoReemitirNfe =
    fluxo !== 'TROCA_PECA' &&
    infoPrazoNfe.podeCancelarNfe &&
    statusAptoParaCancelamentoFiscal &&
    !temNfeAutorizada &&
    resumoCalculado.totalUnidadesOperacao === 0 &&
    !processando;

  return (
    <div className={styles.posVendaWrapper}>
      <div className={styles.posVendaHeaderBar}>
        <div>
          <h4 className={styles.posVendaTitle}>
            {fluxo === 'TROCA_PECA'
              ? '🔁 Troca de Peças / Variações & Fiscal Bling'
              : infoPrazoNfe.podeCancelarNfe
              ? '🚫 Cancelamento de Pedido & Reposição Manual (Até 24h)'
              : '🔄 Devolução / Estorno de Peças & Reposição Manual'}
          </h4>
          <p className={styles.posVendaSubtitle}>
            {fluxo === 'TROCA_PECA'
              ? 'Selecione uma ou mais peças devolvidas e uma ou mais variações substitutas em estoque, confira diferença e trate a NF-e na Bling.'
              : infoPrazoNfe.podeCancelarNfe
              ? 'Pedido dentro das 24h e sem envio: selecione quantidades, gerencie reposição manual, calcule o estorno e trate a NF-e na Bling.'
              : 'Selecione quantidades fracionadas, avalie peças devolvidas antes de repor no estoque, recalcule o valor do pedido e gerencie a NF-e na Bling.'}
          </p>
        </div>

        <button
          type="button"
          className={painelAberto ? styles.btnFecharPosVenda : styles.btnAbrirPosVenda}
          onClick={() => setPainelAberto((prev) => !prev)}
        >
          {painelAberto
            ? '✕ Fechar Painel Pós-Venda'
            : infoPrazoNfe.podeCancelarNfe
            ? '🚫 Gerenciar Cancelamento / Troca'
            : '🛠️ Gerenciar Itens / Devolução / Troca'}
        </button>
      </div>

      {painelAberto && (
        <div className={styles.posVendaBody}>
          <div className={styles.fluxoSelectorGrid}>
            {infoPrazoNfe.podeCancelarNfe ? (
              <button
                type="button"
                className={`${styles.fluxoCardBtn} ${
                  fluxo === 'CANCELAMENTO_ANTES_ENVIO' ? styles.fluxoCardActive : ''
                }`}
                onClick={() => handleTrocarFluxo('CANCELAMENTO_ANTES_ENVIO')}
              >
                <strong>📦 Cancelamento (Até 24h · Pago · Não Enviado)</strong>
                <span>
                  Mercadoria não saiu e está dentro de 24h: cancele a NF-e na Bling (se já emitida), faça a reposição manual e o estorno necessário.
                </span>
              </button>
            ) : (
              <button
                type="button"
                className={`${styles.fluxoCardBtn} ${
                  fluxo === 'DEVOLUCAO_POS_ENVIO' ? styles.fluxoCardActive : ''
                }`}
                onClick={() => handleTrocarFluxo('DEVOLUCAO_POS_ENVIO')}
              >
                <strong>↩️ Devolução / Estorno Fiscal (Enviado/Entregue ou &gt; 24h)</strong>
                <span>
                  Faça a triagem manual antes de repor ao estoque e emita NF-e de Devolução (parcial ou total) na Bling referenciando a nota original.
                </span>
              </button>
            )}

            {pedidoElegivelParaTroca && (
              <button
                type="button"
                className={`${styles.fluxoCardBtn} ${
                  fluxo === 'TROCA_PECA' ? styles.fluxoCardActive : ''
                }`}
                onClick={() => handleTrocarFluxo('TROCA_PECA')}
              >
                <strong>🔁 Registrar Troca de Peça / Variação</strong>
                <span>
                  Troque uma ou mais peças (cor, tamanho ou produto) após o pagamento, com triagem de estoque, diferença e NF-e na Bling.
                </span>
              </button>
            )}
          </div>

          {fluxo === 'TROCA_PECA' ? (
            <div className={styles.trocaContainer}>
              {carregandoCatalogoTroca && (
                <p className={styles.fiscalHelpText}>⏳ Buscando produtos e variações na API...</p>
              )}
              {erroCatalogoTroca && (
                <div className={styles.triagemAvisoNaoReposto}>{erroCatalogoTroca}</div>
              )}

              <div className={styles.trocaGridCols}>
                <div className={styles.trocaSubCard}>
                  <h5 className={styles.sectionHeading}>
                    1. Peças Devolvidas pelo Cliente ({resumoTroca.totalUnidadesDevolvidas} un)
                  </h5>

                  {(pedido.itens || []).map((it) => {
                    const st = devolucoesTrocaState[it.id] || {
                      selecionado: false,
                      quantidade: 1,
                      reporEstoque: true,
                      motivoEstoque: 'Troca' as MotivoEstoquePosVenda,
                      avaliacaoObservacao: '',
                    };
                    const qtdMax = Math.max(1, toNum(it.quantidade, 1));
                    const qtdAtual = Math.max(
                      1,
                      Math.min(qtdMax, Math.floor(toNum(st.quantidade, 1)))
                    );
                    const nomeIt = extrairTextoSeguro(it.nomeProduto || it.produtoNome, 'Produto');
                    const corIt = extrairTextoSeguro(it.corNome, 'Padrão');
                    const tamIt = extrairTextoSeguro(it.tamanho || it.tamanhoNome, 'Único');

                    return (
                      <div
                        key={it.id}
                        className={`${styles.trocaDevolucaoItem} ${
                          st.selecionado ? styles.trocaDevolucaoItemAtivo : ''
                        }`}
                      >
                        <label className={styles.checkboxReporLabel}>
                          <input
                            type="checkbox"
                            checked={Boolean(st.selecionado)}
                            onChange={(e) =>
                              setDevolucoesTrocaState((prev) => ({
                                ...prev,
                                [it.id]: {
                                  ...st,
                                  selecionado: e.target.checked,
                                  quantidade: qtdAtual,
                                },
                              }))
                            }
                          />
                          <span>
                            <strong>{nomeIt}</strong> ({corIt} / {tamIt}) · {qtdMax} un · R${' '}
                            {fmtMoney(it.precoUnitario)}
                          </span>
                        </label>

                        {st.selecionado && (
                          <div className={styles.trocaItemDetalhes}>
                            <div className={styles.campoGrupo}>
                              <label>Qtd devolvida (máx. {qtdMax})</label>
                              <input
                                type="number"
                                min={1}
                                max={qtdMax}
                                value={qtdAtual}
                                onChange={(e) =>
                                  setDevolucoesTrocaState((prev) => ({
                                    ...prev,
                                    [it.id]: {
                                      ...st,
                                      selecionado: true,
                                      quantidade: Math.max(
                                        1,
                                        Math.min(qtdMax, Math.floor(toNum(e.target.value, 1)))
                                      ),
                                    },
                                  }))
                                }
                              />
                            </div>

                            <label className={styles.checkboxReporLabel}>
                              <input
                                type="checkbox"
                                checked={Boolean(st.reporEstoque)}
                                onChange={(e) =>
                                  setDevolucoesTrocaState((prev) => ({
                                    ...prev,
                                    [it.id]: {
                                      ...st,
                                      reporEstoque: e.target.checked,
                                    },
                                  }))
                                }
                              />
                              <span>
                                <strong>Repor {qtdAtual} un no estoque</strong> (triagem física aprovada)
                              </span>
                            </label>

                            {st.reporEstoque && (
                              <div className={styles.campoGrupo}>
                                <label>Motivo da entrada no estoque</label>
                                <select
                                  value={st.motivoEstoque}
                                  onChange={(e) =>
                                    setDevolucoesTrocaState((prev) => ({
                                      ...prev,
                                      [it.id]: {
                                        ...st,
                                        motivoEstoque: e.target.value as MotivoEstoquePosVenda,
                                      },
                                    }))
                                  }
                                >
                                  <option value="Troca">
                                    Troca (reposição de peça recebida em troca)
                                  </option>
                                  <option value="Devolução de Clientes">
                                    Devolução de Clientes
                                  </option>
                                  <option value="Estorno ou Cancelamento de Pedido">
                                    Estorno ou Cancelamento de Pedido
                                  </option>
                                </select>
                              </div>
                            )}

                            <div className={styles.campoGrupo}>
                              <label>Observação da triagem</label>
                              <input
                                type="text"
                                placeholder="Ex: Sem avarias / etiqueta ok"
                                value={st.avaliacaoObservacao}
                                onChange={(e) =>
                                  setDevolucoesTrocaState((prev) => ({
                                    ...prev,
                                    [it.id]: {
                                      ...st,
                                      avaliacaoObservacao: e.target.value,
                                    },
                                  }))
                                }
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className={styles.trocaSubCard}>
                  <div className={styles.trocaSubCardHeader}>
                    <h5 className={styles.sectionHeading} style={{ margin: 0 }}>
                      2. Novas Peças / Variações Enviadas ({resumoTroca.totalUnidadesNovas} un)
                    </h5>
                    <button
                      type="button"
                      className={styles.btnAtalho}
                      onClick={handleAdicionarLinhaNovaPeca}
                      disabled={catalogoTroca.length === 0}
                    >
                      + Adicionar Peça
                    </button>
                  </div>

                  {novasPecasTroca.map((linha, idx) => {
                    const termoBusca = buscaProdutoLinha[linha.idLinha] || '';
                    const termoLimpo = termoBusca.trim().toLowerCase();

                    const prodObj = catalogoTroca.find((p) => p.id === linha.produtoId) || null;
                    const produtosFiltrados = termoLimpo
                      ? catalogoTroca.filter(
                          (p) =>
                            p.id === linha.produtoId ||
                            p.nome.toLowerCase().includes(termoLimpo) ||
                            p.id.toLowerCase().includes(termoLimpo)
                        )
                      : catalogoTroca;

                    const opcoesSelect =
                      produtosFiltrados.length > 0
                        ? produtosFiltrados
                        : prodObj
                        ? [prodObj]
                        : catalogoTroca;

                    const variacoes = prodObj?.estoques || [];
                    const varObj =
                      variacoes.find((v) => v.id === linha.variacaoId) || variacoes[0] || null;
                    const maxEst = Math.max(1, toNum(varObj?.estoque, 1));
                    const qtdLinha = Math.max(
                      1,
                      Math.min(maxEst, Math.floor(toNum(linha.quantidade, 1)))
                    );
                    const precoUnitLinha = getPrecoEfetivoCatalogo(prodObj);

                    return (
                      <div key={linha.idLinha} className={styles.trocaNovaLinhaCard}>
                        <div className={styles.trocaNovaLinhaTop}>
                          <strong style={{ fontSize: '0.82rem', color: '#334155' }}>
                            Peça substituta #{idx + 1} · Subtotal: R${' '}
                            {fmtMoney(precoUnitLinha * qtdLinha)}
                          </strong>
                          {novasPecasTroca.length > 1 && (
                            <button
                              type="button"
                              className={styles.btnAtalhoSecundario}
                              onClick={() => handleRemoverLinhaNovaPeca(linha.idLinha)}
                            >
                              Remover
                            </button>
                          )}
                        </div>

                        <div className={styles.campoGrupo}>
                          <label>Buscar produto substituto (nome ou ID)</label>
                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                            <input
                              type="text"
                              placeholder="Digite o nome ou ID do produto..."
                              value={termoBusca}
                              onChange={(e) =>
                                handleBuscaProdutoLinhaChange(linha.idLinha, e.target.value)
                              }
                              disabled={carregandoCatalogoTroca || catalogoTroca.length === 0}
                              style={{ flex: 1 }}
                            />
                            {termoBusca && (
                              <button
                                type="button"
                                className={styles.btnAtalhoSecundario}
                                onClick={() =>
                                  setBuscaProdutoLinha((prev) => ({ ...prev, [linha.idLinha]: '' }))
                                }
                                title="Limpar busca"
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        </div>

                        <div className={styles.campoGrupo}>
                          <label>
                            Produto substituto{' '}
                            {termoLimpo ? `(${produtosFiltrados.length} encontrado(s))` : ''}
                          </label>
                          <select
                            value={prodObj?.id || ''}
                            onChange={(e) =>
                              handleAlterarProdutoLinhaTroca(linha.idLinha, e.target.value)
                            }
                            disabled={carregandoCatalogoTroca || opcoesSelect.length === 0}
                          >
                            {opcoesSelect.length === 0 ? (
                              <option value="">Nenhum produto encontrado</option>
                            ) : (
                              opcoesSelect.map((prod) => (
                                <option key={prod.id} value={prod.id}>
                                  {prod.nome} (ID: {prod.id.slice(0, 8)}) — R${' '}
                                  {fmtMoney(getPrecoEfetivoCatalogo(prod))}
                                </option>
                              ))
                            )}
                          </select>
                        </div>

                        <div className={styles.trocaVariacaoQtdRow}>
                          <div className={styles.campoGrupo} style={{ flex: 2 }}>
                            <label>Cor / Tamanho em estoque</label>
                            <select
                              value={varObj?.id || ''}
                              onChange={(e) =>
                                setNovasPecasTroca((prev) =>
                                  prev.map((l) =>
                                    l.idLinha === linha.idLinha
                                      ? { ...l, variacaoId: e.target.value, quantidade: 1 }
                                      : l
                                  )
                                )
                              }
                              disabled={variacoes.length === 0}
                            >
                              {variacoes.length === 0 ? (
                                <option value="">Sem variação disponível</option>
                              ) : (
                                variacoes.map((v) => (
                                  <option key={v.id} value={v.id}>
                                    {extrairTextoSeguro(v.cor?.nome, 'Padrão')} /{' '}
                                    {extrairTextoSeguro(v.tamanho?.nome, 'Único')} ({v.estoque} un.)
                                  </option>
                                ))
                              )}
                            </select>
                          </div>

                          <div className={styles.campoGrupo} style={{ width: '95px', flex: 'none' }}>
                            <label>Qtd (máx. {maxEst})</label>
                            <input
                              type="number"
                              min={1}
                              max={maxEst}
                              value={qtdLinha}
                              onChange={(e) =>
                                setNovasPecasTroca((prev) =>
                                  prev.map((l) =>
                                    l.idLinha === linha.idLinha
                                      ? {
                                          ...l,
                                          quantidade: Math.max(
                                            1,
                                            Math.min(maxEst, Math.floor(toNum(e.target.value, 1)))
                                          ),
                                        }
                                      : l
                                  )
                                )
                              }
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  <div className={styles.resumoValoresGrid}>
                    <div className={styles.valorBox}>
                      <span>Total Devolvido</span>
                      <strong>R$ {fmtMoney(resumoTroca.totalDevolvido)}</strong>
                    </div>
                    <div className={styles.valorBox}>
                      <span>Total Novas Peças</span>
                      <strong>R$ {fmtMoney(resumoTroca.totalNovo)}</strong>
                    </div>
                    <div className={styles.valorBoxDestaque}>
                      <span>
                        {resumoTroca.valorEstornarCliente > 0
                          ? 'Estornar Cliente'
                          : resumoTroca.valorCobrarCliente > 0
                          ? 'Cobrar Diferença'
                          : 'Diferença'}
                      </span>
                      <strong>
                        {resumoTroca.valorEstornarCliente > 0
                          ? `− R$ ${fmtMoney(resumoTroca.valorEstornarCliente)}`
                          : resumoTroca.valorCobrarCliente > 0
                          ? `+ R$ ${fmtMoney(resumoTroca.valorCobrarCliente)}`
                          : 'R$ 0,00'}
                      </strong>
                    </div>
                  </div>

                  {resumoTroca.valorEstornarCliente > 0 && (
                    <label className={styles.checkboxReporLabel}>
                      <input
                        type="checkbox"
                        checked={aplicarAjusteMpTroca}
                        disabled={!pedido.mpPaymentId}
                        onChange={(e) => setAplicarAjusteMpTroca(e.target.checked)}
                      />
                      <span>
                        {pedido.mpPaymentId
                          ? `Estornar R$ ${fmtMoney(resumoTroca.valorEstornarCliente)} automaticamente no Mercado Pago`
                          : 'Pedido sem ID de pagamento MP (registrar diferença internamente)'}
                      </span>
                    </label>
                  )}

                  {resumoTroca.valorCobrarCliente > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <label className={styles.checkboxReporLabel}>
                        <input
                          type="checkbox"
                          checked={gerarLinkAoConfirmar}
                          onChange={(e) => setGerarLinkAoConfirmar(e.target.checked)}
                        />
                        <span>
                          Gerar link automaticamente ao confirmar a troca (R${' '}
                          {fmtMoney(resumoTroca.valorCobrarCliente)})
                        </span>
                      </label>

                      <button
                        type="button"
                        className={styles.btnAtalho}
                        disabled={gerandoLinkAvulso || processando}
                        onClick={handleGerarLinkAvulso}
                      >
                        {gerandoLinkAvulso
                          ? '⏳ Gerando link...'
                          : `💳 Gerar Link de Pagamento (R$ ${fmtMoney(resumoTroca.valorCobrarCliente)})`}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {avisoLinkGerado && (
                <div className={styles.triagemAvisoNaoReposto}>
                  <span>⚠️ {avisoLinkGerado}</span>
                </div>
              )}

              {linkPagamentoGerado && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: '#eff6ff',
                    border: '1px solid #93c5fd',
                    fontSize: '0.82rem',
                    color: '#1e3a8a',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div>
                    <strong>💳 Link de pagamento da diferença gerado:</strong>
                  </div>
                  <div style={{ wordBreak: 'break-all' }}>
                    <a href={linkPagamentoGerado} target="_blank" rel="noopener noreferrer">
                      {linkPagamentoGerado}
                    </a>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={styles.btnAtalho}
                      onClick={() => handleCopiarLink(linkPagamentoGerado)}
                    >
                      {linkCopiado ? '✅ Link copiado!' : '📋 Copiar Link'}
                    </button>
                    <a
                      href={linkPagamentoGerado}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.btnAtalhoSecundario}
                      style={{ textDecoration: 'none' }}
                    >
                      🔗 Abrir Link
                    </a>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className={styles.atalhosToolbar}>
                <span className={styles.atalhosLabel}>Atalhos rápidos:</span>
                <button
                  type="button"
                  className={styles.btnAtalho}
                  onClick={handleDevolverOuCancelarTodas}
                >
                  {infoPrazoNfe.podeCancelarNfe
                    ? 'Selecionar todas as peças para cancelar'
                    : 'Devolver todas as peças do pedido'}
                </button>

                {resumoCalculado.totalUnidadesOperacao > 0 && (
                  <>
                    <button
                      type="button"
                      className={styles.btnAtalhoVerde}
                      onClick={handleReporTodasAprovadas}
                    >
                      ✅ Aprovar triagem e repor todas selecionadas no estoque
                    </button>
                    <button
                      type="button"
                      className={styles.btnAtalhoSecundario}
                      onClick={handleLimparSelecao}
                    >
                      Zerar quantidades
                    </button>
                  </>
                )}
              </div>

              <div className={styles.itensList}>
                {pedido.itens.map((item) => {
                  const qtdOriginal = toNum(item.quantidade, 0);
                  const precoUnit = toNum(item.precoUnitario, 0);
                  const corTexto = extrairTextoSeguro(item.corNome, 'Padrão');
                  const tamanhoTexto = extrairTextoSeguro(item.tamanho || item.tamanhoNome, 'Único');
                  const nomeTexto = extrairTextoSeguro(
                    item.nomeProduto || item.produtoNome,
                    'Produto'
                  );

                  const stateItem = itensState[item.id] || {
                    quantidadeOperacao: 0,
                    reporEstoque: false,
                    motivoEstoque: infoPrazoNfe.podeCancelarNfe
                      ? 'Estorno ou Cancelamento de Pedido'
                      : 'Devolução de Clientes',
                    avaliacaoObservacao: '',
                  };
                  const qtdOp = toNum(stateItem.quantidadeOperacao, 0);
                  const qtdRestante = Math.max(0, qtdOriginal - qtdOp);

                  return (
                    <div
                      key={item.id}
                      className={`${styles.itemCard} ${
                        qtdOp > 0 ? styles.itemCardSelecionado : ''
                      }`}
                    >
                      <div className={styles.itemTopRow}>
                        <div className={styles.itemInfo}>
                          <strong className={styles.itemNome}>{nomeTexto}</strong>
                          <span className={styles.itemMeta}>
                            Cor: <strong>{corTexto}</strong> · Tam: <strong>{tamanhoTexto}</strong>{' '}
                            · Unitário: <strong>R$ {fmtMoney(precoUnit)}</strong>
                          </span>
                          <span className={styles.itemMeta}>
                            Qtd no pedido: <strong>{qtdOriginal} un</strong> → Ficará no pedido:{' '}
                            <strong style={{ color: qtdRestante === 0 ? '#dc2626' : '#166534' }}>
                              {qtdRestante} un
                            </strong>
                          </span>
                        </div>

                        <div className={styles.qtdControlBox}>
                          <label className={styles.qtdLabel}>
                            {infoPrazoNfe.podeCancelarNfe ? 'Qtd a cancelar:' : 'Qtd devolvida:'}
                          </label>
                          <div className={styles.qtdInputGroup}>
                            <button
                              type="button"
                              className={styles.btnStep}
                              onClick={() =>
                                handleAlterarQtdItem(item.id, qtdOriginal, qtdOp - 1)
                              }
                              disabled={qtdOp <= 0}
                            >
                              −
                            </button>
                            <input
                              type="number"
                              min={0}
                              max={qtdOriginal}
                              value={qtdOp}
                              onChange={(e) =>
                                handleAlterarQtdItem(item.id, qtdOriginal, toNum(e.target.value, 0))
                              }
                              className={styles.qtdNumberInput}
                            />
                            <button
                              type="button"
                              className={styles.btnStep}
                              onClick={() =>
                                handleAlterarQtdItem(item.id, qtdOriginal, qtdOp + 1)
                              }
                              disabled={qtdOp >= qtdOriginal}
                            >
                              +
                            </button>
                            <span className={styles.qtdMaxHint}>de {qtdOriginal}</span>
                          </div>
                        </div>
                      </div>

                      {qtdOp > 0 && (
                        <div className={styles.triagemBox}>
                          <label className={styles.checkboxReporLabel}>
                            <input
                              type="checkbox"
                              checked={Boolean(stateItem.reporEstoque)}
                              onChange={(e) =>
                                setItensState((prev) => ({
                                  ...prev,
                                  [item.id]: {
                                    ...stateItem,
                                    quantidadeOperacao: qtdOp,
                                    reporEstoque: e.target.checked,
                                  },
                                }))
                              }
                            />
                            <span>
                              <strong>Repor {qtdOp} un no estoque agora</strong> (marque somente se a
                              peça já foi avaliada e está apta para revenda)
                            </span>
                          </label>

                          {stateItem.reporEstoque ? (
                            <div className={styles.triagemCamposRow}>
                              <div className={styles.campoGrupo}>
                                <label>Motivo da Entrada no Estoque:</label>
                                <select
                                  value={stateItem.motivoEstoque}
                                  onChange={(e) =>
                                    setItensState((prev) => ({
                                      ...prev,
                                      [item.id]: {
                                        ...stateItem,
                                        quantidadeOperacao: qtdOp,
                                        motivoEstoque: e.target.value as MotivoEstoquePosVenda,
                                      },
                                    }))
                                  }
                                >
                                  <option value="Troca">
                                    Troca (reposição de peça recebida em troca)
                                  </option>
                                  <option value="Devolução de Clientes">
                                    Devolução de Clientes (peça devolvida apta para revenda)
                                  </option>
                                  <option value="Estorno ou Cancelamento de Pedido">
                                    Estorno ou Cancelamento de Pedido (não expedido / retornou da
                                    transportadora)
                                  </option>
                                </select>
                              </div>
                            </div>
                          ) : (
                            <div className={styles.triagemAvisoNaoReposto}>
                              <span>
                                ⚠️ <strong>Não voltará ao estoque vendável</strong> (aguardando
                                chegada/avaliação ou reprovada por avaria/mau uso).
                              </span>
                              <input
                                type="text"
                                placeholder="Obs. da avaliação física (opcional: ex. peça aguardando envio / reprovada por mancha)..."
                                value={stateItem.avaliacaoObservacao || ''}
                                onChange={(e) =>
                                  setItensState((prev) => ({
                                    ...prev,
                                    [item.id]: {
                                      ...stateItem,
                                      quantidadeOperacao: qtdOp,
                                      avaliacaoObservacao: e.target.value,
                                    },
                                  }))
                                }
                                className={styles.obsTriagemInput}
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className={styles.recalculoCard}>
                <h5 className={styles.sectionHeading}>
                  💰 Recálculo do Pedido &amp; Estorno no Mercado Pago
                </h5>

                <div className={styles.freteToggleRow}>
                  <label className={styles.checkboxFreteLabel}>
                    <input
                      type="checkbox"
                      checked={incluirFreteNoEstorno}
                      onChange={(e) => {
                        setFreteAlteradoManualmente(true);
                        setEstornoEditadoManualmente(false);
                        setIncluirFreteNoEstorno(e.target.checked);
                      }}
                    />
                    <span>
                      Incluir o valor do frete (
                      <strong>R$ {fmtMoney(resumoCalculado.fretePedido)}</strong>) no estorno
                    </span>
                  </label>
                </div>

                <div className={styles.resumoValoresGrid}>
                  <div className={styles.valorBox}>
                    <span>Valor Original Pago</span>
                    <strong>R$ {fmtMoney(resumoCalculado.valorOriginalPedido)}</strong>
                  </div>
                  <div className={styles.valorBox}>
                    <span>Peças Canceladas / Devolvidas</span>
                    <strong style={{ color: '#b91c1c' }}>
                      − R$ {fmtMoney(resumoCalculado.subtotalOperacao)}
                    </strong>
                  </div>
                  <div className={styles.valorBox}>
                    <span>Frete Estornado</span>
                    <strong>R$ {fmtMoney(resumoCalculado.valorFreteNoEstorno)}</strong>
                  </div>
                  <div className={styles.valorBoxDestaque}>
                    <span>Novo Valor do Pedido</span>
                    <strong>R$ {fmtMoney(resumoCalculado.novoValorPedido)}</strong>
                  </div>
                </div>

                <div className={styles.estornoInputsGrid}>
                  <div className={styles.campoGrupo}>
                    <label>
                      Valor a Estornar (R$) · Máx. disponível: R${' '}
                      {fmtMoney(resumoCalculado.saldoMaximoEstornavel)}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max={resumoCalculado.saldoMaximoEstornavel}
                      value={valorEstornoManual}
                      onChange={(e) => {
                        setEstornoEditadoManualmente(true);
                        setValorEstornoManual(e.target.value);
                      }}
                    />
                  </div>

                  <div className={styles.campoGrupo} style={{ justifyContent: 'flex-end' }}>
                    <label className={styles.checkboxReporLabel}>
                      <input
                        type="checkbox"
                        checked={estornarNoMercadoPago}
                        disabled={!pedido.mpPaymentId}
                        onChange={(e) => setEstornarNoMercadoPago(e.target.checked)}
                      />
                      <span>
                        {pedido.mpPaymentId
                          ? 'Disparar estorno automaticamente no Mercado Pago'
                          : 'Pedido sem ID de pagamento MP (apenas ajuste interno)'}
                      </span>
                    </label>
                  </div>
                </div>
              </div>
            </>
          )}

          <div className={styles.fiscalCard}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              <h5 className={styles.sectionHeading} style={{ margin: 0 }}>
                🧾 Orientação Fiscal da NF-e (
                {temNfeAutorizada
                  ? `NF-e #${pedido.nfeNumero || 'Autorizada'}`
                  : pedido.nfeStatus === 'CANCELADA'
                  ? 'NF-e Cancelada'
                  : temNfeVinculada
                  ? `NF-e #${pedido.nfeNumero || pedido.blingNfeId}`
                  : 'Sem NF-e'}
                ) · {infoPrazoNfe.textoRestante}
              </h5>

              <button
                type="button"
                onClick={() => setMostrarGuiaCenarios((prev) => !prev)}
                title="Ver os cenários de cancelamento, devolução e troca de NF-e"
                aria-label="Ver os cenários de cancelamento, devolução e troca de NF-e"
                style={{
                  width: '24px',
                  height: '24px',
                  borderRadius: '999px',
                  border: '1px solid #94a3b8',
                  background: '#fff',
                  color: '#0f172a',
                  fontWeight: 700,
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                i
              </button>
            </div>

            {mostrarGuiaCenarios && (
              <div
                style={{
                  marginTop: '10px',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  background: '#fff',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.8rem',
                  color: '#334155',
                  lineHeight: 1.45,
                }}
              >
                <strong>Cenários da NF-e (Cancelamento, Devolução e Troca):</strong>
                <ul style={{ margin: '6px 0 0 0', paddingLeft: '18px' }}>
                  <li>
                    <strong>Dentro de 24h + Sem envio/circulação:</strong> Confirme a troca aqui,{' '}
                    <strong>cancele</strong> a NF-e original na Bling e emita nova NF-e com os
                    itens atualizados da troca.
                  </li>
                  <li>
                    <strong>Após 24h ou Já enviado/entregue:</strong> Não cancela na SEFAZ; confirme a
                    troca aqui, emita <strong>NF-e de Devolução (Entrada)</strong> referenciando a
                    chave original para as peças devolvidas e, em seguida, uma{' '}
                    <strong>nova NF-e de Saída</strong> para as peças enviadas na troca.
                  </li>
                </ul>
              </div>
            )}

            <p className={styles.fiscalHelpText} style={{ marginTop: '8px' }}>
              {infoPrazoNfe.estaPendenteSemNota
                ? 'Pedido ainda está PENDENTE e sem NF-e vinculada. Não há nota fiscal gerada para cancelar ou devolver.'
                : fluxo === 'TROCA_PECA'
                ? infoPrazoNfe.podeCancelarNfe
                  ? '🔁 Troca dentro de 24h e sem envio: confirme a troca aqui primeiro; depois cancele a NF-e original na Bling e emita uma nova NF-e com os itens atualizados.'
                  : '🔁 Troca após 24h ou já enviada/entregue: confirme a troca aqui primeiro; depois emita uma NF-e de Devolução (Entrada) na Bling referenciando a chave da NF-e original para as peças devolvidas e uma nova NF-e de Saída para as peças da troca.'
                : infoPrazoNfe.podeCancelarNfe
                ? resumoCalculado.operacaoTotalItens
                  ? '✅ Cenário de cancelamento válido: pedido pago, não enviado/entregue e dentro de 24h. Confirme aqui, cancele a NF-e na Bling (se já autorizada) e clique em "Marcar NF-e como Cancelada".'
                  : '✅ Cenário de cancelamento parcial válido: pedido pago, não enviado/entregue e dentro de 24h. Cancele a NF-e original na Bling, confirme a operação aqui e só depois clique em "Enfileirar Nova NF-e (Itens Restantes)".'
                : infoPrazoNfe.enviadoOuEntregue
                ? '↩️ Nota precisa ser estornada/devolvida: o pedido já consta como ENVIADO ou ENTREGUE. Emita uma NF-e de Devolução na Bling referenciando a NF-e original.'
                : '↩️ Nota precisa ser estornada/devolvida: o prazo de 24h já passou. Emita uma NF-e de Devolução na Bling referenciando a NF-e original.'}
            </p>

            <div className={styles.fiscalButtonsRow}>
              <a
                href="https://www.bling.com.br/notas.fiscais.php"
                target="_blank"
                rel="noopener noreferrer"
                className={styles.btnFiscalOutline}
              >
                🔗 Abrir Notas Fiscais na Bling
              </a>

              {onMarcarNfeCancelada &&
                infoPrazoNfe.podeCancelarNfe &&
                temNfeVinculada &&
                pedido.nfeStatus !== 'CANCELADA' && (
                  <button
                    type="button"
                    className={styles.btnFiscalOutline}
                    disabled={marcandoCancelada}
                    onClick={handleMarcarCanceladaClick}
                  >
                    {marcandoCancelada ? '⏳ Marcando...' : '🚫 Marcar NF-e como Cancelada'}
                  </button>
                )}

              {mostrarBotaoReemitirNfe && (
                <button
                  type="button"
                  className={styles.btnFiscalPrimary}
                  disabled={emitindoNovaNfe}
                  onClick={handleEmitirNovaNfeClick}
                >
                  {emitindoNovaNfe
                    ? '⏳ Enfileirando...'
                    : '🧾 Enfileirar Nova NF-e (Itens Restantes)'}
                </button>
              )}
            </div>
          </div>

          <div className={styles.confirmFooterBox}>
            <div className={styles.campoGrupo}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <label style={{ margin: 0 }}>
                  Motivo da Operação / Troca (Obrigatório · Auditoria)
                </label>
                <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                  {motivoGeral.length}/{LIMITE_MOTIVO_HISTORICO}
                </span>
              </div>
              <input
                type="text"
                maxLength={LIMITE_MOTIVO_HISTORICO}
                placeholder="Ex: Troca de 2 bodies P para M / Devolução parcial / Cancelamento antes do envio."
                value={motivoGeral}
                onChange={(e) =>
                  setMotivoGeral(e.target.value.slice(0, LIMITE_MOTIVO_HISTORICO))
                }
              />
              {motivoCurtoParaBling && (
                <small
                  style={{
                    color: '#92400e',
                    fontSize: '0.76rem',
                    marginTop: '4px',
                    display: 'block',
                  }}
                >
                  A SEFAZ/Bling exige pelo menos 15 caracteres para cancelar NF-e; ao confirmar, o
                  motivo será completado automaticamente para não gerar erro.
                </small>
              )}
            </div>

            <div className={styles.confirmButtonsRow}>
              <button
                type="button"
                className={styles.btnCancelarAcao}
                onClick={() => setPainelAberto(false)}
                disabled={processando}
              >
                Cancelar
              </button>
              {fluxo === 'TROCA_PECA' ? (
                <button
                  type="button"
                  className={styles.btnConfirmarOperacao}
                  disabled={
                    processando ||
                    resumoTroca.devolucoesSelecionadas.length === 0 ||
                    resumoTroca.novasResolvidas.length === 0
                  }
                  onClick={handleConfirmarOperacao}
                >
                  {processando
                    ? '⏳ Registrando Troca...'
                    : `🔁 Confirmar Troca (${resumoTroca.totalUnidadesDevolvidas}x → ${resumoTroca.totalUnidadesNovas}x)`}
                </button>
              ) : (
                <button
                  type="button"
                  className={styles.btnConfirmarOperacao}
                  disabled={processando || resumoCalculado.totalUnidadesOperacao <= 0}
                  onClick={handleConfirmarOperacao}
                >
                  {processando
                    ? '⏳ Processando...'
                    : `💾 Confirmar Operação (${resumoCalculado.totalUnidadesOperacao} un · Estorno R$ ${fmtMoney(
                        valorEstornoManual
                      )})`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};