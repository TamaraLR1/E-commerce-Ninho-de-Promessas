import React, { useState, useEffect, useMemo } from 'react';
import styles from './PosVendaPedidoBox.module.css';

export type TipoOperacaoPosVenda = 'CANCELAMENTO_ANTES_ENVIO' | 'DEVOLUCAO_POS_ENVIO';
export type MotivoEstoquePosVenda =
  | 'Devolução de Clientes'
  | 'Estorno ou Cancelamento de Pedido';

export interface ItemPedidoPosVenda {
  id: string;
  produtoId?: string;
  corId?: string;
  tamanhoId?: string;
  nomeProduto?: string;
  produtoNome?: string;
  corNome?: string;
  tamanho?: string;
  tamanhoNome?: string;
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
  nfeStatus?: string | null;
  nfeNumero?: string | null;
  chaveAcessoNfe?: string | null;
  temNfeAutorizada?: boolean;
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
}

export const PosVendaPedidoBox: React.FC<PosVendaPedidoBoxProps> = ({
  pedido,
  apiUrl,
  adminFetch,
  onEmitirNovaNfe,
  onSucessoOperacao,
}) => {
  const pedidoJaEnviadoOuEntregue = ['ENVIADO', 'ENTREGUE'].includes(pedido.status);

  const [painelAberto, setPainelAberto] = useState<boolean>(false);
  const [fluxo, setFluxo] = useState<TipoOperacaoPosVenda>(
    pedidoJaEnviadoOuEntregue ? 'DEVOLUCAO_POS_ENVIO' : 'CANCELAMENTO_ANTES_ENVIO'
  );

  const [itensState, setItensState] = useState<{ [itemId: string]: ItemEstadoLocal }>({});
  const [incluirFreteNoEstorno, setIncluirFreteNoEstorno] = useState<boolean>(false);
  const [freteAlteradoManualmente, setFreteAlteradoManualmente] = useState<boolean>(false);

  const [valorEstornoManual, setValorEstornoManual] = useState<string>('');
  const [estornoEditadoManualmente, setEstornoEditadoManualmente] = useState<boolean>(false);
  const [estornarNoMercadoPago, setEstornarNoMercadoPago] = useState<boolean>(true);

  const [motivoGeral, setMotivoGeral] = useState<string>('');
  const [acaoFiscalBling, setAcaoFiscalBling] = useState<
    | 'CANCELAR_NFE_24H'
    | 'EMITIR_NOVA_NFE'
    | 'NFE_DEVOLUCAO_PARCIAL'
    | 'NFE_DEVOLUCAO_TOTAL'
    | 'NENHUMA'
  >('NENHUMA');

  const [simulacaoServidor, setSimulacaoServidor] = useState<SimulacaoBackendResponse | null>(null);
  const [processando, setProcessando] = useState<boolean>(false);
  const [nfeCanceladaManualmente, setNfeCanceladaManualmente] = useState<boolean>(false);

  // Inicializa o estado por item sempre que o pedido mudar
  useEffect(() => {
    const fluxoInicial: TipoOperacaoPosVenda = ['ENVIADO', 'ENTREGUE'].includes(pedido.status)
      ? 'DEVOLUCAO_POS_ENVIO'
      : 'CANCELAMENTO_ANTES_ENVIO';

    setFluxo(fluxoInicial);
    setFreteAlteradoManualmente(false);
    setEstornoEditadoManualmente(false);
    setIncluirFreteNoEstorno(false);
    setMotivoGeral('');
    setAcaoFiscalBling('NENHUMA');
    setNfeCanceladaManualmente(false);

    const mapaInicial: { [itemId: string]: ItemEstadoLocal } = {};
    (pedido.itens || []).forEach((it) => {
      mapaInicial[it.id] = {
        quantidadeOperacao: 0,
        reporEstoque: false, // Sempre false por padrão (triagem manual obrigatória)
        motivoEstoque:
          fluxoInicial === 'CANCELAMENTO_ANTES_ENVIO'
            ? 'Estorno ou Cancelamento de Pedido'
            : 'Devolução de Clientes',
        avaliacaoObservacao: '',
      };
    });
    setItensState(mapaInicial);
  }, [pedido.id, pedido.status, pedido.itens]);

  // Verifica se a NF-e autorizada ainda está dentro das 24h aproximadas do pedido
  const temNfeAutorizada = Boolean(
    pedido.temNfeAutorizada || (pedido.nfeStatus === 'AUTORIZADA' && pedido.chaveAcessoNfe)
  );

  const dentroDas24Horas = useMemo(() => {
    const dataRef = pedido.dataCriacao || pedido.createdAt;
    if (!dataRef) return true;
    const diffMs = Date.now() - new Date(dataRef).getTime();
    return diffMs <= 24 * 60 * 60 * 1000;
  }, [pedido.dataCriacao, pedido.createdAt]);

  // Cálculo local imediato + sincronia com simulação do backend
  const resumoCalculado = useMemo(() => {
    const fretePedido = Number((pedido.freteValor ?? pedido.valorFrete ?? 0).toFixed(2));
    const valorOriginalPedido = Number((pedido.total ?? pedido.valorTotal ?? 0).toFixed(2));

    let subtotalOperacao = 0;
    let subtotalRestante = 0;
    let totalUnidadesOriginais = 0;
    let totalUnidadesOperacao = 0;

    (pedido.itens || []).forEach((item) => {
      const qtdOrig = Number(item.quantidade || 0);
      const preco = Number(item.precoUnitario || 0);
      const qtdOp = Math.min(qtdOrig, Math.max(0, itensState[item.id]?.quantidadeOperacao ?? 0));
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

    const jaEstornado = simulacaoServidor
      ? simulacaoServidor.jaEstornado
      : Number(pedido.valorEstornado || 0);
    const saldoMaximoEstornavel = Math.max(
      0,
      Number((valorOriginalPedido - jaEstornado).toFixed(2))
    );

    const valorFreteNoEstorno = incluirFreteNoEstorno ? fretePedido : 0;
    const valorSugeridoEstorno = Math.min(
      saldoMaximoEstornavel,
      Number((subtotalOperacao + valorFreteNoEstorno).toFixed(2))
    );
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
      jaEstornado,
      saldoMaximoEstornavel,
      valorFreteNoEstorno,
      valorSugeridoEstorno,
      novoValorPedido,
    };
  }, [pedido, itensState, incluirFreteNoEstorno, simulacaoServidor]);

  // Ajusta automaticamente frete sugerido (inclui frete se devolver/cancelar 100%, mantém frete se parcial)
  useEffect(() => {
    if (!freteAlteradoManualmente) {
      setIncluirFreteNoEstorno(resumoCalculado.operacaoTotalItens);
    }
  }, [resumoCalculado.operacaoTotalItens, freteAlteradoManualmente]);

  // Atualiza input de estorno sugerido quando o usuário ainda não digitou manualmente
  useEffect(() => {
    if (!estornoEditadoManualmente) {
      setValorEstornoManual(resumoCalculado.valorSugeridoEstorno.toFixed(2));
    }
  }, [resumoCalculado.valorSugeridoEstorno, estornoEditadoManualmente]);

  // Consulta simulação oficial no backend sempre que quantidades ou frete mudarem
  useEffect(() => {
    if (!painelAberto) return;

    const itensPayload = (pedido.itens || []).map((it) => ({
      itemId: it.id,
      quantidadeOperacao: itensState[it.id]?.quantidadeOperacao ?? 0,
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
    setFluxo(novoFluxo);
    setAcaoFiscalBling('NENHUMA');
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
    const validada = Math.max(0, Math.min(qtdMax, Math.floor(Number(novaQtd) || 0)));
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
          quantidadeOperacao: Number(it.quantidade || 0),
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
        if ((copia[itemId]?.quantidadeOperacao ?? 0) > 0) {
          copia[itemId] = {
            ...copia[itemId],
            reporEstoque: true,
          };
        }
      });
      return copia;
    });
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

    const valorEstornoNum = Number(String(valorEstornoManual).replace(',', '.'));
    if (
      isNaN(valorEstornoNum) ||
      valorEstornoNum < 0 ||
      valorEstornoNum > resumoCalculado.saldoMaximoEstornavel
    ) {
      alert(
        `Valor de estorno inválido. Informe entre R$ 0,00 e R$ ${resumoCalculado.saldoMaximoEstornavel.toFixed(
          2
        )}.`
      );
      return;
    }

    const itensParaEnviar = (pedido.itens || []).map((it) => {
      const st = itensState[it.id];
      return {
        itemId: it.id,
        quantidadeOperacao: st?.quantidadeOperacao ?? 0,
        reporEstoque: Boolean(st?.reporEstoque && (st?.quantidadeOperacao ?? 0) > 0),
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
          ? 'Cancelamento / Ajuste Antes do Envio'
          : 'Devolução Pós-Envio / Entrega'
      }?`,
      `• Peças selecionadas: ${resumoCalculado.totalUnidadesOperacao} un`,
      `• Peças que retornarão ao estoque: ${qtdItensRepostos} un (triagem manual)`,
      `• Novo valor do pedido: R$ ${resumoCalculado.novoValorPedido.toFixed(2)}`,
      estornarNoMercadoPago && pedido.mpPaymentId && valorEstornoNum > 0
        ? `• Estorno automático no Mercado Pago: R$ ${valorEstornoNum.toFixed(2)}`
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
          motivoGeral: motivoGeral.trim(),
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
      setPainelAberto(false);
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

  return (
    <div className={styles.posVendaWrapper}>
      <div className={styles.posVendaHeaderBar}>
        <div>
          <h4 className={styles.posVendaTitle}>
            🔄 Devolução de Peças, Cancelamento por Item &amp; Reposição Manual
          </h4>
          <p className={styles.posVendaSubtitle}>
            Selecione quantidades fracionadas, avalie peças devolvidas antes de repor no estoque, recalcule o valor do pedido e gerencie a NF-e na Bling.
          </p>
        </div>

        <button
          type="button"
          className={painelAberto ? styles.btnFecharPosVenda : styles.btnAbrirPosVenda}
          onClick={() => setPainelAberto((prev) => !prev)}
        >
          {painelAberto ? '✕ Fechar Painel Pós-Venda' : '🛠️ Gerenciar Itens / Devolução'}
        </button>
      </div>

      {painelAberto && (
        <div className={styles.posVendaBody}>
          {/* 1. SELETOR DE CENÁRIO (ANTES DO ENVIO VS APÓS ENVIO/ENTREGA) */}
          <div className={styles.fluxoSelectorGrid}>
            <button
              type="button"
              className={`${styles.fluxoCardBtn} ${
                fluxo === 'CANCELAMENTO_ANTES_ENVIO' ? styles.fluxoCardActive : ''
              }`}
              onClick={() => handleTrocarFluxo('CANCELAMENTO_ANTES_ENVIO')}
            >
              <strong>📦 1. Antes do Envio (Cancelamento / Ajuste)</strong>
              <span>
                Mercadoria ainda não saiu. Permite cancelar item/quantidade, cancelar NF-e (até 24h) e emitir nova NF-e com os itens restantes.
              </span>
            </button>

            <button
              type="button"
              className={`${styles.fluxoCardBtn} ${
                fluxo === 'DEVOLUCAO_POS_ENVIO' ? styles.fluxoCardActive : ''
              }`}
              onClick={() => handleTrocarFluxo('DEVOLUCAO_POS_ENVIO')}
            >
              <strong>📬 2. Já Enviado / Entregue (Devolução &amp; Triagem)</strong>
              <span>
                Peça retornou do cliente. Avalie o estado físico antes de repor ao estoque e emita NF-e de Devolução (Parcial ou Total) na Bling.
              </span>
            </button>
          </div>

          {/* 2. ATALHOS RÁPIDOS DE SELEÇÃO */}
          <div className={styles.atalhosToolbar}>
            <span className={styles.atalhosLabel}>Atalhos rápidos:</span>
            <button
              type="button"
              className={styles.btnAtalho}
              onClick={handleDevolverOuCancelarTodas}
            >
              {fluxo === 'CANCELAMENTO_ANTES_ENVIO'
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

          {/* 3. LISTA DE ITENS COM QUANTIDADE FRACIONADA E TRIAGEM INDIVIDUAL */}
          <div className={styles.itensList}>
            {pedido.itens.map((item) => {
              const qtdOriginal = Number(item.quantidade || 0);
              const precoUnit = Number(item.precoUnitario || 0);
              const stateItem = itensState[item.id] || {
                quantidadeOperacao: 0,
                reporEstoque: false,
                motivoEstoque:
                  fluxo === 'CANCELAMENTO_ANTES_ENVIO'
                    ? 'Estorno ou Cancelamento de Pedido'
                    : 'Devolução de Clientes',
                avaliacaoObservacao: '',
              };
              const qtdRestante = Math.max(0, qtdOriginal - stateItem.quantidadeOperacao);

              return (
                <div
                  key={item.id}
                  className={`${styles.itemCard} ${
                    stateItem.quantidadeOperacao > 0 ? styles.itemCardSelecionado : ''
                  }`}
                >
                  <div className={styles.itemTopRow}>
                    <div className={styles.itemInfo}>
                      <strong className={styles.itemNome}>
                        {item.nomeProduto || item.produtoNome || 'Produto'}
                      </strong>
                      <span className={styles.itemMeta}>
                        Cor: <strong>{item.corNome || 'Padrão'}</strong> · Tam:{' '}
                        <strong>{item.tamanho || item.tamanhoNome || 'Único'}</strong> · Unitário:{' '}
                        <strong>R$ {precoUnit.toFixed(2)}</strong>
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
                        {fluxo === 'CANCELAMENTO_ANTES_ENVIO'
                          ? 'Qtd a cancelar:'
                          : 'Qtd devolvida:'}
                      </label>
                      <div className={styles.qtdInputGroup}>
                        <button
                          type="button"
                          className={styles.btnStep}
                          onClick={() =>
                            handleAlterarQtdItem(
                              item.id,
                              qtdOriginal,
                              stateItem.quantidadeOperacao - 1
                            )
                          }
                          disabled={stateItem.quantidadeOperacao <= 0}
                        >
                          −
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={qtdOriginal}
                          value={stateItem.quantidadeOperacao}
                          onChange={(e) =>
                            handleAlterarQtdItem(item.id, qtdOriginal, Number(e.target.value))
                          }
                          className={styles.qtdNumberInput}
                        />
                        <button
                          type="button"
                          className={styles.btnStep}
                          onClick={() =>
                            handleAlterarQtdItem(
                              item.id,
                              qtdOriginal,
                              stateItem.quantidadeOperacao + 1
                            )
                          }
                          disabled={stateItem.quantidadeOperacao >= qtdOriginal}
                        >
                          +
                        </button>
                        <span className={styles.qtdMaxHint}>de {qtdOriginal}</span>
                      </div>
                    </div>
                  </div>

                  {/* CONTROLE MANUAL DE TRIAGEM E REPOSIÇÃO DE ESTOQUE */}
                  {stateItem.quantidadeOperacao > 0 && (
                    <div className={styles.triagemBox}>
                      <label className={styles.checkboxReporLabel}>
                        <input
                          type="checkbox"
                          checked={stateItem.reporEstoque}
                          onChange={(e) =>
                            setItensState((prev) => ({
                              ...prev,
                              [item.id]: {
                                ...stateItem,
                                reporEstoque: e.target.checked,
                              },
                            }))
                          }
                        />
                        <span>
                          <strong>
                            Repor {stateItem.quantidadeOperacao} un no estoque agora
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
                            value={stateItem.avaliacaoObservacao}
                            onChange={(e) =>
                              setItensState((prev) => ({
                                ...prev,
                                [item.id]: {
                                  ...stateItem,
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

          {/* 4. RECÁLCULO DO PEDIDO, REGRA DO FRETE E ESTORNO MERCADO PAGO */}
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
                  Incluir o valor do frete (<strong>R$ {resumoCalculado.fretePedido.toFixed(2)}</strong>) no estorno
                  <small className={styles.freteHint}>
                    (Recomendado manter desmarcado em devolução parcial de item e marcar em cancelamento antes do envio ou devolução total)
                  </small>
                </span>
              </label>
            </div>

            <div className={styles.resumoValoresGrid}>
              <div className={styles.valorBox}>
                <span>Valor Original Pago</span>
                <strong>R$ {resumoCalculado.valorOriginalPedido.toFixed(2)}</strong>
              </div>
              <div className={styles.valorBox}>
                <span>Peças Canceladas / Devolvidas</span>
                <strong style={{ color: '#b91c1c' }}>
                  − R$ {resumoCalculado.subtotalOperacao.toFixed(2)}
                </strong>
              </div>
              <div className={styles.valorBox}>
                <span>Frete Estornado</span>
                <strong>R$ {resumoCalculado.valorFreteNoEstorno.toFixed(2)}</strong>
              </div>
              <div className={styles.valorBoxDestaque}>
                <span>Novo Valor do Pedido</span>
                <strong>R$ {resumoCalculado.novoValorPedido.toFixed(2)}</strong>
              </div>
            </div>

            <div className={styles.estornoInputsGrid}>
              <div className={styles.campoGrupo}>
                <label>
                  Valor a Estornar (R$) · Máx. disponível: R${' '}
                  {resumoCalculado.saldoMaximoEstornavel.toFixed(2)}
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

          {/* 5. AÇÕES FISCAIS MANUAIS NA BLING (CONFORME O FLUXO ESCOLHIDO) */}
          <div className={styles.fiscalCard}>
            <h5 className={styles.sectionHeading}>
              🧾 Ação Fiscal Manual na Bling ({temNfeAutorizada ? `NF-e #${pedido.nfeNumero || 'Autorizada'}` : 'Sem NF-e autorizada'})
            </h5>

            {fluxo === 'CANCELAMENTO_ANTES_ENVIO' ? (
              <div className={styles.fiscalContent}>
                <p className={styles.fiscalHelpText}>
                  {temNfeAutorizada && dentroDas24Horas
                    ? '✅ A NF-e está dentro do prazo de 24h e a mercadoria não saiu: cancele a NF-e original na Bling e, se sobraram itens no pedido, emita a nova NF-e.'
                    : temNfeAutorizada
                      ? '⚠️ Atenção: Já se passaram mais de 24h da emissão. Se a SEFAZ não permitir o cancelamento simples na Bling, emita uma NF-e de Entrada/Devolução referenciando a nota original.'
                      : 'Este pedido ainda não possui NF-e autorizada. Após ajustar os itens e valores, você pode emitir a NF-e normalmente.'}
                </p>

                <div className={styles.fiscalButtonsRow}>
                  {temNfeAutorizada && (
                    <>
                      <a
                        href="https://www.bling.com.br/notas.fiscais.php"
                        target="_blank"
                        rel="noopener noreferrer"
                        className={styles.btnFiscalOutline}
                        onClick={() => {
                          setAcaoFiscalBling('CANCELAR_NFE_24H');
                          setNfeCanceladaManualmente(true);
                        }}
                      >
                        1️⃣ Abrir Bling para Cancelar NF-e Original
                      </a>

                      {!resumoCalculado.operacaoTotalItens && (
                        <button
                          type="button"
                          className={styles.btnFiscalPrimary}
                          disabled={!nfeCanceladaManualmente}
                          title={
                            !nfeCanceladaManualmente
                              ? 'Primeiro cancele a NF-e original na Bling para liberar a emissão da nova NF-e'
                              : 'Enfileirar nova NF-e com os itens restantes'
                          }
                          onClick={async () => {
                            setAcaoFiscalBling('EMITIR_NOVA_NFE');
                            await onEmitirNovaNfe(pedido.id);
                          }}
                        >
                          2️⃣ Emitir Nova NF-e (Itens Restantes)
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className={styles.fiscalContent}>
                <p className={styles.fiscalHelpText}>
                  Como a mercadoria já saiu/foi entregue, a NF-e original <strong>não</strong> é cancelada. Na Bling, abra a nota original, clique em <strong>Gerar NF-e de devolução</strong> e use a natureza <strong>Devolução de venda (Entrada · CFOP 1.202 / 2.202)</strong>:
                </p>

                <div className={styles.fiscalButtonsRow}>
                  <a
                    href="https://www.bling.com.br/notas.fiscais.php"
                    target="_blank"
                    rel="noopener noreferrer"
                    className={
                      resumoCalculado.operacaoTotalItens
                        ? styles.btnFiscalOutline
                        : styles.btnFiscalPrimary
                    }
                    onClick={() => setAcaoFiscalBling('NFE_DEVOLUCAO_PARCIAL')}
                  >
                    📄 Emitir NF-e de Devolução Parcial na Bling
                  </a>

                  <a
                    href="https://www.bling.com.br/notas.fiscais.php"
                    target="_blank"
                    rel="noopener noreferrer"
                    className={
                      resumoCalculado.operacaoTotalItens
                        ? styles.btnFiscalPrimary
                        : styles.btnFiscalOutline
                    }
                    onClick={() => setAcaoFiscalBling('NFE_DEVOLUCAO_TOTAL')}
                  >
                    📑 Emitir NF-e de Devolução Total na Bling
                  </a>
                </div>
              </div>
            )}
          </div>

          {/* 6. MOTIVO OBRIGATÓRIO E CONFIRMAÇÃO FINAL */}
          <div className={styles.confirmFooterBox}>
            <div className={styles.campoGrupo}>
              <label>Motivo da Devolução / Cancelamento (Obrigatório · Auditoria)</label>
              <input
                type="text"
                placeholder="Ex: Cliente solicitou troca de tamanho e devolveu 1 unidade; peça aprovada na triagem."
                value={motivoGeral}
                onChange={(e) => setMotivoGeral(e.target.value)}
              />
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
                  : `💾 Confirmar Operação (${resumoCalculado.totalUnidadesOperacao} un · Estorno R$ ${Number(
                      valorEstornoManual || 0
                    ).toFixed(2)})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};