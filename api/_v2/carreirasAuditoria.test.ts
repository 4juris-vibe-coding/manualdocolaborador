/* Correções da auditoria do recrutamento/portal de carreiras. */
import { describe, it, expect, beforeAll } from 'vitest'
import { mundoPadrao, GET, POST, PATCH, chamar } from './teste/harness'
import { criarVaga, corpoCandidatura } from './teste/ats-fixtures'

let m: Awaited<ReturnType<typeof mundoPadrao>>
beforeAll(async () => { m = await mundoPadrao() }, 60_000)

let seq = 0
async function candidatar(v: { id: string }) {
  const r = await POST(m, 'ats/candidaturas', m.c.rh1, { vagaId: v.id, nome: `Pessoa ${++seq}`, email: `aud${seq}-${Math.random().toString(36).slice(2, 6)}@ex.com` })
  expect(r.status).toBe(201)
  return r.json.id as string
}
const statusDe = async (id: string) => (await m.pg.query<any>('select status from rec_candidaturas where id = $1', [id])).rows[0].status

describe('auditoria · carreiras', () => {
  it('encerrar a vaga encerra as candidaturas em andamento e as entrevistas agendadas', async () => {
    const v = await criarVaga(m)
    const a = await candidatar(v), b = await candidatar(v)
    await POST(m, `ats/candidaturas/${b}/mover`, m.c.rh1, { status: 'reprovado', motivo: 'Perfil' })
    const ini = new Date(Date.now() + 2 * 86400_000).toISOString()
    expect((await POST(m, `ats/candidaturas/${a}/entrevistas`, m.c.rh1, { inicio: ini, participantes: ['ger1'] })).status).toBe(201)
    const r = await POST(m, `vagas/${v.id}/acoes/encerrar`, m.c.rh1, { motivo: 'Vaga preenchida por fora' })
    expect(r.status).toBe(200)
    expect(await statusDe(a)).toBe('encerrada')
    expect(await statusDe(b)).toBe('reprovado') // quem já tinha saído fica como estava
    expect((await m.pg.query<any>("select status from rec_entrevistas where candidatura_id = $1", [a])).rows[0].status).toBe('cancelada')
  })

  it('reprovar cancela entrevista agendada; cancelar nunca manda "avançou de etapa"', async () => {
    const v = await criarVaga(m)
    const a = await candidatar(v)
    const ini = new Date(Date.now() + 2 * 86400_000).toISOString()
    await POST(m, `ats/candidaturas/${a}/entrevistas`, m.c.rh1, { inicio: ini, participantes: ['ger1'] })
    await POST(m, `ats/candidaturas/${a}/mover`, m.c.rh1, { status: 'reprovado', motivo: 'Perfil' })
    expect((await m.pg.query<any>("select status from rec_entrevistas where candidatura_id = $1", [a])).rows[0].status).toBe('cancelada')

    const c = await candidatar(v)
    const r = await POST(m, `ats/candidaturas/${c}/mover`, m.c.rh1, { status: 'cancelada', motivo: 'Duplicada', notificarCandidato: true })
    expect(r.status).toBe(200)
    expect(r.json.comunicacao).toBeUndefined()
    expect((await m.pg.query("select 1 from rec_comunicacoes where candidatura_id = $1 and template_chave = 'atualizacao_etapa'", [c])).rowCount).toBe(0)
  })

  it('reenviar a confirmação gera um código novo (o antigo deixa de valer) e o e-mail leva o link', async () => {
    const v = await criarVaga(m, { recrutador: null })
    const pub = await chamar(m, 'POST', `publico/vagas/${v.slug}/candidaturas`, { corpo: corpoCandidatura(), ip: '7.7.7.1' })
    expect(pub.status).toBe(201)
    const antigo = pub.json.codigoAcompanhamento as string
    const msg = (await m.pg.query<any>("select m.id, m.candidatura_id from rec_comunicacoes m join rec_candidaturas c on c.id = m.candidatura_id where c.vaga_id = $1 and m.template_chave = 'confirmacao_candidatura'", [v.id])).rows[0]
    const antes = (await m.pg.query<any>('select token_hash from rec_candidaturas where id = $1', [msg.candidatura_id])).rows[0].token_hash
    const r = await POST(m, `ats/comunicacoes/${msg.id}/enviar`, m.c.rh1)
    expect(r.status).toBe(200)
    const depois = (await m.pg.query<any>('select token_hash from rec_candidaturas where id = $1', [msg.candidatura_id])).rows[0].token_hash
    expect(depois).not.toBe(antes)
    expect((await chamar(m, 'POST', 'publico/candidaturas/acompanhar', { corpo: { token: antigo }, ip: '7.7.7.2' })).status).toBe(404)
  })

  it('lista de recrutadores inclui administração; alerta de candidatura parada chega sem recrutador', async () => {
    const op = await GET(m, 'recrutamento/opcoes', m.c.rh1)
    expect(op.json.recrutadores.map((p: any) => p.id)).toEqual(expect.arrayContaining(['admin1', 'rh1']))
    const v = await criarVaga(m, { recrutador: null })
    const a = await candidatar(v)
    await m.pg.query("update rec_candidaturas set etapa_desde = now() - interval '5 days' where id = $1", [a])
    const { processarAlertas } = await import('./modulos/ats')
    await processarAlertas(m.db, new Date(), true)
    const dest = (await m.pg.query<any>("select destinatario_id from ntf_notificacoes where chave = $1 order by 1", [`cand-aguarda-${a}`])).rows.map((x) => x.destinatario_id)
    expect(dest).toEqual(['admin1', 'rh1'])
  })

  it('reagendar entrevista de quem recebeu convite manda o convite novo ao candidato', async () => {
    const v = await criarVaga(m)
    const a = await candidatar(v)
    const ini = new Date(Date.now() + 2 * 86400_000).toISOString()
    const e = await POST(m, `ats/candidaturas/${a}/entrevistas`, m.c.rh1, { inicio: ini, participantes: ['ger1'] })
    // Simula convite já enviado (no teste não há provedor de e-mail configurado).
    await m.pg.query("insert into rec_comunicacoes (candidatura_id, candidato_id, template_chave, assunto, corpo, status) select id, candidato_id, 'convite_entrevista', 'x', 'x', 'enviada' from rec_candidaturas where id = $1", [a])
    const novo = new Date(Date.now() + 3 * 86400_000).toISOString()
    const r = await PATCH(m, `ats/entrevistas/${e.json.id}`, m.c.rh1, { acao: 'reagendar', inicio: novo, motivo: 'Conflito de agenda' })
    expect(r.status).toBe(200)
    expect(r.json.comunicacao).toBeTruthy()
    expect((await m.pg.query("select 1 from rec_comunicacoes where candidatura_id = $1 and template_chave = 'convite_entrevista'", [a])).rowCount).toBe(2)
  })
})
