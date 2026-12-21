import { stages, reasons } from './generation'
import { useState, useEffect } from 'react'

type Row = {
  id: string
  created: number
  method: string
  status: string
  mail_state?: string
  mail_reason?: string
  mail_attempts?: number
  stage?: string
  started: number
  ended: number
  reason: string
  history: { num: number; started: number; ended: number; reason: string }[]
  metrics?: {
    usd: number
    brl: number
    hits: number
    misses: number
    chars: number
    seconds: number
    calls: number
    film_hit?: boolean
    mock: boolean
  }
  amount: number
}
type Dashboard = {
  totals: { total: number; paid: number; revenue: number }
  rows: Row[]
  mac?: { seen: number; id: string }
}
const money = (value: number) =>
  (value / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const mailLabels: Record<string,string> = {
  pending:'Na fila', sending:'Enviando', accepted:'Aceito pelo Resend',
  failed:'Falhou', disabled:'Envio desativado ou endereço de teste não autorizado',
}
const states = {
  test: 'Teste',
  paid: 'Pago',
  pending: 'Pendente',
  expired: 'Expirado',
}
export function Admin() {
  const [token, setToken] = useState('')
  const [report, setReport] = useState<Dashboard>()
  const [filter, setFilter] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, show] = useState('')
  const [notice, say] = useState('')
  const [auto, refresh] = useState(false)
  useEffect(() => {
    if (!report || !auto || busy) return
    const t = setTimeout(update, 10000)
    return () => clearTimeout(t)
  }, [report, auto, busy])
  async function action(path: string, data: object) {
    setBusy(true)
    say('')
    try {
      const r = await fetch('/api/admin/' + path, {
        method: 'POST',
        body: JSON.stringify(data),
        headers: {
          Authorization: 'Bearer ' + token.trim(),
          'Content-Type': 'application/json',
        },
      })
      if (!r.ok) throw Error()
      const result = await r.json()
      if (result.url) show(result.url)
      else {
        show('')
        say(path === 'resend' ? 'Reenvio solicitado.' : 'Pedido colocado na fila.')
        await update()
      }
    } catch {
      say(
        'Operação indisponível. Verifique os dados, o acesso e o status do pedido.',
      )
    } finally {
      setBusy(false)
    }
  }
  async function update() {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/admin/orders', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token.trim() },
      })
      if (!response.ok) throw new Error()
      setReport(await response.json())
    } catch {
      show('')
      setReport(undefined)
      setError(
        'Acesso indisponível. Confira o token e a configuração do servidor.',
      )
    } finally {
      setBusy(false)
    }
  }
  const rows = report?.rows.filter((r) => !filter || r.status === filter)
  return (
    <main className="wrap dashboard">
      <a href="/">Magia do Noel</a>
      <h1>Pedidos</h1>
      <p>Ambiente de teste · Valores simulados</p>
      {!report ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            update()
          }}
        >
          <label>
            Token administrativo
            <input
              type="password"
              required
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </label>
          <button disabled={busy} className="primary">
            Entrar
          </button>
          {error && <p role="alert">{error}</p>}
        </form>
      ) : (
        <>
          <section>
            {[
              ['Pedidos', report.totals.total],
              ['Pagos', report.totals.paid],
              ['Total confirmado', money(report.totals.revenue)],
            ].map(([label, value]) => (
              <article key={label}>
                {label}
                <h2>{value}</h2>
              </article>
            ))}
          </section>
          <p>
            <strong>Gerador {report.mac?.id}</strong> ·{' '}
            {report.mac && Date.now() - report.mac.seen < 100000
              ? 'Online'
              : 'Offline'}{' '}
            · Último contato{' '}
            {report.mac
              ? new Date(report.mac.seen).toLocaleString('pt-BR')
              : 'ainda não registrado'}
          </p>
          <details>
            <summary>Criar pedido de teste</summary>
            <form
              className="test-form"
              onSubmit={(e) => {
                e.preventDefault()
                const form = new FormData(e.currentTarget)
                action('test', {
                  ...Object.fromEntries(form),
                  child_age: Number(form.get('child_age')),
                })
              }}
            >
              <p>
                Use dados fictícios. O gerador usará o modo configurado no Mac,
                que pode consumir créditos.
              </p>
              <label>
                Nome
                <input
                  name="child_name"
                  required
                  defaultValue="Miguel"
                  maxLength={30}
                />
              </label>
              <label>
                Idade
                <input
                  name="child_age"
                  type="number"
                  min={0}
                  max={17}
                  required
                  defaultValue={6}
                />
              </label>
              <label>
                Conquista
                <input
                  name="achievement"
                  maxLength={110}
                  defaultValue="aprendeu a andar de bicicleta"
                />
              </label>
              <label>
                Desejo
                <input
                  name="gift_wish"
                  maxLength={110}
                  defaultValue="um telescópio"
                />
              </label>
              <button disabled={busy} className="primary">
                Autorizar teste
              </button>
            </form>
          </details>
          {notice && <p role="status">{notice}</p>}
          {preview && (
            <section>
              <video controls src={preview} playsInline />
              <a className="outline" href={preview + '?download=1'}>
                Baixar MP4
              </a>
              <button className="link" onClick={() => show('')}>
                Fechar vídeo
              </button>
            </section>
          )}
          <div className="tools">
            <label>
              <input
                type="checkbox"
                checked={auto}
                onChange={(e) => refresh(e.target.checked)}
              />{' '}
              Atualizar a cada 10s
            </label>
            <select
              aria-label="Filtrar situação"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">Todas as situações</option>
              {Object.entries(states).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <button className="outline" onClick={update} disabled={busy}>
              Atualizar
            </button>
            <button
              className="link"
              onClick={() => {
                setToken('')
                show('')
                say('')
                refresh(false)
                setReport(undefined)
              }}
              disabled={busy}
            >
              Sair
            </button>
          </div>
          <p>Últimos 200 pedidos · {rows.length} exibidos</p>
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Pedido</th>
                  <th>Data</th>
                  <th>Método</th>
                  <th>Valor</th>
                  <th>Pagamento</th>
                  <th>Produção</th>
                  <th>Uso estimado</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td title={r.id}>{r.id.slice(0, 8)}</td>
                    <td>{new Date(r.created).toLocaleString('pt-BR')}</td>
                    <td>
                      {r.method === 'test'
                        ? 'Admin'
                        : r.method === 'pix'
                          ? 'Pix'
                          : 'Stripe'}
                    </td>
                    <td>{money(r.amount)}</td>
                    <td>{states[r.status]}</td>
                    <td>
                      {stages[r.stage]?.[1] || '—'}
                      {r.stage && (
                        <progress value={stages[r.stage]?.[0]} max={100} />
                      )}
                      {r.started && (
                        <small>
                          {Math.max(
                            0,
                            Math.round(
                              ((r.ended || Date.now()) - r.started) / 1000,
                            ),
                          )}{' '}
                          s
                        </small>
                      )}
                      {r.reason && (
                        <p className="history">
                          {reasons[r.reason] || 'Verificar pedido'} ({r.reason})
                        </p>
                      )}
                      {!!r.history?.length && (
                        <details className="history">
                          <summary>Tentativas ({r.history.length})</summary>
                          {r.history.map((a) => (
                            <p key={a.num}>
                              #{a.num} ·{' '}
                              {new Date(a.started).toLocaleString('pt-BR')} ·{' '}
                              {a.reason ||
                                (a.ended ? 'Concluída' : 'Em execução')}
                            </p>
                          ))}
                        </details>
                      )}
                    </td>
                    <td>
                      {r.metrics && (
                        <>
                          US$ {r.metrics.usd?.toFixed(4)} ·{' '}
                          {money(r.metrics.brl * 100)}
                          <br />
                          {r.metrics.film_hit && <>Vídeo reutilizado<br /></>}
                          Cache {r.metrics.hits} acertos / {r.metrics.misses}{' '}
                          faltas
                          <br />
                          {r.metrics.chars} caracteres · {r.metrics.seconds}s
                          Sync · {r.metrics.calls} chamadas{' '}
                          {r.metrics.mock && '· Mock'}
                        </>
                      )}
                    </td>
                    <td>
                      {r.stage === 'ready' && r.mail_state && (
                        <div>
                          E-mail · {mailLabels[r.mail_state]} {r.mail_reason?.startsWith('http_') && r.mail_reason}
                          {['accepted','failed','disabled'].includes(r.mail_state) &&
                            <button className="link" disabled={busy} onClick={() => {
                              if (confirm('Enviar o link privado novamente ao destinatário autorizado?'))
                                action('resend', { id:r.id })
                            }}>Reenviar e-mail</button>}
                        </div>
                      )}
                      {r.stage === 'ready' && (
                        <button
                          className="outline"
                          disabled={busy}
                          onClick={() => action('link', { id: r.id })}
                        >
                          Assistir
                        </button>
                      )}
                      {['failed', 'manual_review', 'ready'].includes(
                        r.stage,
                      ) && (
                        <button
                          className="link"
                          disabled={busy}
                          onClick={() => {
                            if (
                              confirm(
                                'Reprocessar este pedido? A operação pode consumir créditos.',
                              )
                            )
                              action('retry', { id: r.id })
                          }}
                        >
                          Reprocessar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  )
}
