import React, { useState, useEffect, useMemo } from 'react';
import styles from './PosVendaPedidoBox.module.css';

export type TipoOperacaoPosVenda = 'CANCELAMENTO_ANTES_ENVIO' | 'DEVOLUCAO_POS_ENVIO';
export type MotivoEstoquePosVenda =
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

interface PosVendaPedidoBoxProps {
  pedido: PedidoPosVenda;
  apiUrl: string;
  adminFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  onEmitirNovaNfe: (pedidoId: string) => Promise<void>;
  onSucessoOperacao: () => Promise<void>;
  onMarcarNfeCancelada?: (pedidoId: string) => Promise<void>;
}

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

function prepararMotivoParaEnvio(motivo: string, acaoFiscal: AcaoFiscalBlingTipo): string {
  const limpo = motivo.trim();
  const exige15Caracteres =
    acaoFiscal === 'CANCELAR_NFE_TOTAL' || acaoFiscal === 'CANCELAR_E_REEMITIR_NFE';

  if (!exige15Caracteres || limpo.length >= 15) {
    return limpo;
  }

  const complemento = 'Cancelamento de venda solicitado pelo administrador';
  return limpo ? `${limpo} - ${complemento}` : complemento;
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

  const [motivoGeral, setMotivoGeral] = useState<string>('');
  const [acaoFiscalBling, setAcaoFiscalBling] = useState<AcaoFiscalBlingTipo>('NENHUMA');

  const [simulacaoServidor, setSimulacaoServidor] = useState<SimulacaoBackendResponse | null>(null);
  const [processando, setProcessando] = useState<boolean>(false);
  const [marcandoCancelada, setMarcandoCancelada] = useState<boolean>(false);
  const [emitindoNovaNfe, setEmitindoNovaNfe] = useState<boolean>(false);

  useEffect(() => {
    setSimulacaoServidor(null);
    setEstornoEditadoManualmente(false);
  }, [pedido.id, pedido.status, pedido.valorEstornado]);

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
    'PAGO_APOS_EXPIRACAO',
  ].includes(String(pedido.status || ''));

  const infoPrazoNfe = useMemo(() => {
    const referenciaData =
      pedido.nfeDataAutorizacao ||
      pedido.dataEmissaoNfe ||
      pedido.dataCriacao ||
      pedido.createdAt;

    const enviadoOuEntregue = ['ENVIADO', 'ENTREGUE'].includes(String(pedido.status || ''));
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

    if (!referenciaData) {
      const podeCancelar = statusAptoParaCancelamentoFiscal && !enviadoOuEntregue;
      return {
        enviadoOuEntregue,
        dentroDas24h: !enviadoOuEntregue,
        podeCancelarNfe: podeCancelar,
        estaPendenteSemNota: false,
        textoRestante: enviadoOuEntregue
          ? 'Mercadoria enviada/entregue · Estorno/Devolução'
          : 'Dentro das 24h · Conferir NF-e na Bling',
      };
    }

    const inicioMs = new Date(referenciaData).getTime();
    if (Number.isNaN(inicioMs)) {
      const podeCancelar = statusAptoParaCancelamentoFiscal && !enviadoOuEntregue;
      return {
        enviadoOuEntregue,
        dentroDas24h: !enviadoOuEntregue,
        podeCancelarNfe: podeCancelar,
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
      textoRestante = `Restam ${horas}h ${minutos}min (dentro das 24h)`;
    }

    const podeCancelarNfe =
      statusAptoParaCancelamentoFiscal && !enviadoOuEntregue && dentroDas24h;

    return {
      enviadoOuEntregue,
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
      const qtdOp = Math.min(qtdOrig, Math.max(0, toNum(itensState[item.id]?.quantidadeOperacao, 0)));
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

    // Garante que o teto nunca bloqueie o estorno das peças selecionadas na operação atual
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
    if (!painelAberto || resumoCalculado.totalUnidadesOperacao <= 0) {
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
    if (!painelAberto) return;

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
  }, [painelAberto, pedido.id, pedido.itens, itensState, fluxo, incluirFreteNoEstorno, apiUrl, adminFetch]);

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

  const handleConfirmarOperacao = async () => {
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

    const motivoFinalEnvio = prepararMotivoParaEnvio(motivoGeral, acaoFiscalBling);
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
    exigeJustificativaLongaBling && motivoGeral.trim().length > 0 && motivoGeral.trim().length < 15;

  const mostrarBotaoReemitirNfe =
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
            {infoPrazoNfe.podeCancelarNfe
              ? '🚫 Cancelamento de Pedido & Reposição Manual (Até 24h)'
              : '🔄 Devolução / Estorno de Peças & Reposição Manual'}
          </h4>
          <p className={styles.posVendaSubtitle}>
            {infoPrazoNfe.podeCancelarNfe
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
              ? '🚫 Gerenciar Cancelamento'
              : '🛠️ Gerenciar Itens / Devolução'}
        </button>
      </div>

      {painelAberto && (
        <div className={styles.posVendaBody}>
          <div className={styles.fluxoSelectorGrid}>
            {infoPrazoNfe.podeCancelarNfe ? (
              <button
                type="button"
                className={`${styles.fluxoCardBtn} ${styles.fluxoCardActive}`}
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
                className={`${styles.fluxoCardBtn} ${styles.fluxoCardActive}`}
                onClick={() => handleTrocarFluxo('DEVOLUCAO_POS_ENVIO')}
              >
                <strong>↩️ Devolução / Estorno Fiscal (Enviado/Entregue ou &gt; 24h)</strong>
                <span>
                  Faça a triagem manual antes de repor ao estoque e emita NF-e de Devolução (parcial ou total) na Bling referenciando a nota original.
                </span>
              </button>
            )}
          </div>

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
              const nomeTexto = extrairTextoSeguro(item.nomeProduto || item.produtoNome, 'Produto');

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
                      <strong className={styles.itemNome}>
                        {nomeTexto}
                      </strong>
                      <span className={styles.itemMeta}>
                        Cor: <strong>{corTexto}</strong> · Tam:{' '}
                        <strong>{tamanhoTexto}</strong> · Unitário:{' '}
                        <strong>R$ {fmtMoney(precoUnit)}</strong>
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
                          <strong>
                            Repor {qtdOp} un no estoque agora
                          </strong>{' '}
                          (marque somente se a peça já foi avaliada e está apta para revenda)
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
                              <option value="Devolução de Clientes">
                                Devolução de Clientes (peça devolvida apta para revenda)
                              </option>
                              <option value="Estorno ou Cancelamento de Pedido">
                                Estorno ou Cancelamento de Pedido (não expedido / retornou da transportadora)
                              </option>
                            </select>
                          </div>
                        </div>
                      ) : (
                        <div className={styles.triagemAvisoNaoReposto}>
                          <span>
                            ⚠️ <strong>Não voltará ao estoque vendável</strong> (aguardando chegada/avaliação ou reprovada por avaria/mau uso).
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
                  Incluir o valor do frete (<strong>R$ {fmtMoney(resumoCalculado.fretePedido)}</strong>) no estorno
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
                title="Ver os 4 cenários de cancelamento e devolução/estorno"
                aria-label="Ver os 4 cenários de cancelamento e devolução/estorno"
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
                <strong>Cenários da NF-e:</strong>
                <ul style={{ margin: '6px 0 0 0', paddingLeft: '18px' }}>
                  <li>
                    <strong>Dentro de 24h + Pago + Não enviado/entregue:</strong> Pode{' '}
                    <strong>cancelar</strong> a NF-e na Bling (e reemitir com itens restantes se parcial).
                  </li>
                  <li>
                    <strong>Dentro de 24h + Já enviado/entregue:</strong> Não cancela; nota precisa ser{' '}
                    <strong>estornada/devolvida</strong> via NF-e de Devolução na Bling.
                  </li>
                  <li>
                    <strong>Passou de 24h + Não enviado/entregue:</strong> Prazo vencido; nota precisa ser{' '}
                    <strong>estornada/devolvida</strong> via NF-e de Devolução na Bling.
                  </li>
                  <li>
                    <strong>Passou de 24h + Já enviado/entregue:</strong> Nota precisa ser{' '}
                    <strong>estornada/devolvida</strong> via NF-e de Devolução na Bling.
                  </li>
                </ul>
              </div>
            )}

            <p className={styles.fiscalHelpText} style={{ marginTop: '8px' }}>
              {infoPrazoNfe.estaPendenteSemNota
                ? 'Pedido ainda está PENDENTE e sem NF-e vinculada. Não há nota fiscal gerada para cancelar ou devolver.'
                : infoPrazoNfe.podeCancelarNfe
                  ? resumoCalculado.operacaoTotalItens
                    ? '✅ Cenário de cancelamento válido: pedido pago, não enviado/entregue e dentro de 24h. Cancele a NF-e na Bling (se já autorizada) e clique em "Marcar NF-e como Cancelada".'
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
              <label>Motivo da Devolução / Cancelamento (Obrigatório · Auditoria)</label>
              <input
                type="text"
                placeholder="Ex: Cancelamento antes do envio / Devolução parcial de 1 unidade na triagem."
                value={motivoGeral}
                onChange={(e) => setMotivoGeral(e.target.value)}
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
                  A SEFAZ/Bling exige pelo menos 15 caracteres para cancelar NF-e; ao confirmar, o motivo será completado automaticamente para não gerar erro.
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
            </div>
          </div>
        </div>
      )}
    </div>
  );
};