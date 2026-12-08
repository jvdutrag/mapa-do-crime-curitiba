/**
 * Cliente mínimo do Qlik Sense Engine API (JSON-RPC sobre WebSocket), usado
 * para ler o BI público da CAPE/SESP-PR. Sem dependência: o Node 22 já tem
 * `WebSocket` global.
 *
 * O servidor abre sessão anônima (`OnAuthenticationInformation` com usuário
 * `anonymous…`), sem login. É o mesmo canal que o navegador usa para desenhar
 * o painel.
 */

export interface QlikCell {
  qText?: string
  qNum?: number | 'NaN'
  qIsNull?: boolean
}

type Pendente = { resolve: (v: unknown) => void; reject: (e: Error) => void }

export class SessaoQlik {
  private ws: WebSocket
  private seq = 0
  private pendentes = new Map<number, Pendente>()
  private fechada: Error | null = null

  private constructor(ws: WebSocket) {
    this.ws = ws
    ws.onmessage = (e) => {
      const msg = JSON.parse(String(e.data)) as { id?: number; result?: unknown; error?: { message?: string; code?: number } }
      if (msg.id === undefined) return
      const p = this.pendentes.get(msg.id)
      if (!p) return
      this.pendentes.delete(msg.id)
      if (msg.error) p.reject(new Error(`Qlik ${msg.error.code}: ${msg.error.message}`))
      else p.resolve(msg.result)
    }
    ws.onclose = (e) => this.encerrar(new Error(`Conexão com o Qlik fechada (${e.code} ${e.reason})`))
    ws.onerror = () => this.encerrar(new Error('Erro na conexão com o Qlik'))
  }

  /** `servidor`: ex. `bi2.pr.gov.br`. */
  static async abrir(servidor: string, appId: string): Promise<SessaoQlik> {
    const ws = new WebSocket(`wss://${servidor}/app/${appId}`, {
      headers: { Origin: `https://${servidor}` },
    } as unknown as string[])
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => resolve()
      ws.onerror = () => reject(new Error(`Não foi possível conectar em wss://${servidor}/app/${appId}`))
    })
    return new SessaoQlik(ws)
  }

  private encerrar(erro: Error) {
    if (this.fechada) return
    this.fechada = erro
    for (const p of this.pendentes.values()) p.reject(erro)
    this.pendentes.clear()
  }

  call<T = Record<string, unknown>>(handle: number, method: string, params: unknown[] = []): Promise<T> {
    if (this.fechada) return Promise.reject(this.fechada)
    const id = ++this.seq
    return new Promise<T>((resolve, reject) => {
      this.pendentes.set(id, { resolve: resolve as (v: unknown) => void, reject })
      this.ws.send(JSON.stringify({ jsonrpc: '2.0', id, handle, method, params }))
    })
  }

  /** Abre o app e devolve o handle do documento. */
  async abrirDocumento(appId: string): Promise<number> {
    const r = await this.call<{ qReturn: { qHandle: number } }>(-1, 'OpenDoc', [appId])
    return r.qReturn.qHandle
  }

  /** Seleciona valores (por texto) num campo, substituindo a seleção anterior do campo. */
  async selecionar(doc: number, campo: string, valores: (string | number)[]): Promise<void> {
    const f = await this.call<{ qReturn: { qHandle: number } }>(doc, 'GetField', [campo])
    const ok = await this.call<{ qReturn: boolean }>(f.qReturn.qHandle, 'SelectValues', [
      valores.map((v) => (typeof v === 'number' ? { qIsNumeric: true, qNumber: v } : { qText: v })),
      false,
      false,
    ])
    if (!ok.qReturn) throw new Error(`Seleção recusada no campo ${campo}: ${valores.join(', ')}`)
  }

  async limparSelecoes(doc: number): Promise<void> {
    await this.call(doc, 'ClearAll', [false])
  }

  /** Cria um hipercubo de sessão (some ao fechar a conexão) e devolve handle e número de linhas. */
  async criarCubo(doc: number, def: Record<string, unknown>): Promise<{ handle: number; linhas: number; colunas: number }> {
    const o = await this.call<{ qReturn: { qHandle: number } }>(doc, 'CreateSessionObject', [
      { qInfo: { qType: 'mapa-do-crime' }, qHyperCubeDef: def },
    ])
    const l = await this.call<{ qLayout: { qHyperCube: { qSize: { qcx: number; qcy: number } } } }>(o.qReturn.qHandle, 'GetLayout')
    return { handle: o.qReturn.qHandle, linhas: l.qLayout.qHyperCube.qSize.qcy, colunas: l.qLayout.qHyperCube.qSize.qcx }
  }

  async paginaDoCubo(handle: number, topo: number, largura: number, altura: number): Promise<QlikCell[][]> {
    const r = await this.call<{ qDataPages: { qMatrix: QlikCell[][] }[] }>(handle, 'GetHyperCubeData', [
      '/qHyperCubeDef',
      [{ qTop: topo, qLeft: 0, qWidth: largura, qHeight: altura }],
    ])
    return r.qDataPages[0]?.qMatrix ?? []
  }

  fechar() {
    this.encerrar(new Error('Sessão encerrada'))
    this.ws.close()
  }
}
