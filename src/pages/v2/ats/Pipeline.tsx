import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { PageHeader, Card, Badge, Button, Avatar, EmptyState, Select, SearchBox } from '@/components/ui'
import { ContratarModal } from '@/components/v2/ats/ContratarModal'
import { Aguardar, SoComBanco, CarregandoBloco } from '@/components/v2/estados'
import { StatusBadge } from '@/components/v2/StatusBadge'
import { CadastroManualModal, ImportarModal, MotivoModal } from '@/components/v2/ats/ModaisCandidato'
import { avisarComunicacao, useAtraso, useTitulo } from '@/components/v2/ats/comuns'
import { api, executar, qs, useApi } from '@/data/v2/api'
import { useTem } from '@/data/v2/acesso'
import { ORIGENS, ROTULO_ORIGEM, ROTULO_STATUS_CANDIDATURA } from '@/domain/v2/ats'
import { cn } from '@/lib/utils'
import { hojeISO, numero } from '@/lib/fmt'
import { Dropdown } from '@/components/Dropdown'
import { BadgeStatus } from '@/components/v2/vagas/comum'
import { EditarColunasModal, comColunaNova, hexColuna, salvarColunas, SeletorCor } from '@/components/v2/ats/ColunasKanban'

interface Cartao {
  id: string; nome: string; email: string; cidade?: string; uf?: string; etapaId: string; status: string; origem: string
  diasNaEtapa: number; temCurriculo: boolean; entrevistasAgendadas: number; mediaAvaliacoes: number | null
  criadoEm?: string; pretensao?: number | null; etapaNome?: string
}
interface EtapaCol { id: string; nome: string; tipo: string; cor: string | null; nomePublico?: string | null; candidaturas: Cartao[] }
interface PipelineDados { vaga: { id: string; codigo: string; titulo: string; status: string; qtdPosicoes: number; posicoesPreenchidas: number }; etapas: EtapaCol[]; saidas: Record<string, number>; encerradas?: Cartao[]; total: number }

const STATUS_SAIDA = [{ v: 'reprovado', r: 'Reprovar' }, { v: 'desistiu', r: 'Registrar desistência' }, { v: 'cancelada', r: 'Cancelar candidatura' }]

export default function Pipeline() {
  useTitulo('Candidatos · 4JURIS Pessoas')
  const [sp, setSp] = useSearchParams()
  const vagaId = sp.get('vaga')
  const vagas = useApi<{ itens: any[] }>('ats/vagas')
  const gerenciar = useTem('ats:gerenciar')

  return (
    <SoComBanco>
      <PageHeader title="Candidatos" subtitle="Acompanhe o processo seletivo de cada vaga, da candidatura à contratação."
        actions={vagaId ? <Button variant="ghost" icon="ArrowLeft" onClick={() => setSp({})}>Todas as vagas</Button> : undefined} />
      {!vagaId ? (
        <Aguardar r={vagas} vazio={(d) => d.itens.length === 0 ? (
          <Card><EmptyState icon="BriefcaseBusiness" title="Nenhuma vaga com candidaturas disponíveis" desc="Quando houver vagas aprovadas ou publicadas, elas aparecem aqui para acompanhar o processo seletivo." action={gerenciar ? <Link to="/recrutamento/vagas" className="text-brand font-semibold text-[13.5px]">Ir para as vagas</Link> : undefined} /></Card>
        ) : null}>
          {(d) => (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {d.itens.map((v) => (
                <button key={v.id} onClick={() => setSp({ vaga: v.id })} className="card p-5 text-left hover:border-brand transition outline-none focus-visible:ring-2 focus-visible:ring-brand">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0"><div className="text-[11.5px] text-muted font-semibold">{v.codigo}</div><div className="font-bold text-ink truncate">{v.titulo}</div></div>
                    <BadgeStatus valor={v.status} />
                  </div>
                  <div className="mt-4 flex gap-5 text-[12.5px] text-muted">
                    <span><b className="text-ink text-[18px]">{v.ativas}</b> em andamento</span>
                    <span><b className="text-ink text-[18px]">{v.total}</b> no total</span>
                    <span><b className="text-ink text-[18px]">{v.posicoesPreenchidas}/{v.qtdPosicoes}</b> vagas preench.</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Aguardar>
      ) : <Quadro vagaId={vagaId} vagas={vagas.dados?.itens ?? []} aoTrocar={(id) => setSp({ vaga: id })} />}
    </SoComBanco>
  )
}

function Quadro({ vagaId, vagas, aoTrocar }: { vagaId: string; vagas: any[]; aoTrocar: (id: string) => void }) {
  const gerenciar = useTem('ats:gerenciar')
  const podeExportar = useTem('ats:exportar')
  const podeSalario = useTem('vagas:ver_remuneracao')
  const [busca, setBusca] = useState('')
  const [origem, setOrigem] = useState('')
  const [saidas, setSaidas] = useState(false)
  const [visao, setVisao] = useState<'kanban' | 'lista'>(() => { try { return localStorage.getItem('4juris_pipeline_visao') === 'lista' ? 'lista' : 'kanban' } catch { return 'kanban' } })
  const trocarVisao = (v: 'kanban' | 'lista') => { setVisao(v); try { localStorage.setItem('4juris_pipeline_visao', v) } catch { /* sem armazenamento */ } }
  const [maisFiltros, setMaisFiltros] = useState(false)
  const [desde, setDesde] = useState('')
  const [ate, setAte] = useState('')
  const [local, setLocal] = useState('')
  const [pretMax, setPretMax] = useState('')
  const [notaMin, setNotaMin] = useState('')
  const [ordem, setOrdem] = useState<'etapa' | 'recentes' | 'nota' | 'pretensao'>('etapa')
  const q = useAtraso(busca)
  const r = useApi<PipelineDados>(`ats/vagas/${vagaId}/pipeline${qs({ q, origem, saidas: saidas ? 1 : undefined })}`)
  const [cadastro, setCadastro] = useState(false)
  const [importar, setImportar] = useState(false)
  const [arrastando, setArrastando] = useState<string | null>(null)
  const [sobre, setSobre] = useState<string | null>(null)
  const [motivo, setMotivo] = useState<{ c: Cartao; status: string; titulo: string } | null>(null)
  const [contratar, setContratar] = useState<{ c: Cartao; etapaId: string } | null>(null)
  const [editarColunas, setEditarColunas] = useState<{ foco: string | null } | null>(null)
  const encerrada = r.dados ? ['encerrada', 'cancelada'].includes(r.dados.vaga.status) : false
  const editaColunas = gerenciar && !encerrada

  // Filtros complementares aplicados sobre o que o servidor já autorizou (pretensão só chega a quem pode vê-la).
  const passa = (c: Cartao) => {
    // Dia no calendário local (o ISO do servidor está em UTC: à noite já seria o dia seguinte).
    const dia = c.criadoEm ? hojeISO(new Date(c.criadoEm)) : ''
    if (desde && dia < desde) return false
    if (ate && dia > ate) return false
    if (local.trim() && !`${c.cidade ?? ''} ${c.uf ?? ''}`.toLowerCase().includes(local.trim().toLowerCase())) return false
    if (pretMax && podeSalario && (c.pretensao == null || c.pretensao > Number(pretMax))) return false
    if (notaMin && (c.mediaAvaliacoes == null || c.mediaAvaliacoes < Number(notaMin))) return false
    return true
  }
  const filtrosExtras = [desde, ate, local, pretMax, notaMin].filter(Boolean).length
  const etapasBrutas = r.dados?.etapas ?? []
  const etapas = useMemo(() => etapasBrutas.map((e) => ({ ...e, candidaturas: e.candidaturas.filter(passa) })), [etapasBrutas, desde, ate, local, pretMax, notaMin]) // eslint-disable-line react-hooks/exhaustive-deps
  const todos = useMemo(() => etapas.flatMap((e) => e.candidaturas), [etapas])
  const colunas = useMemo(() => etapas.map((e) => ({ id: e.id, nome: e.nome, tipo: e.tipo, cor: e.cor, nomePublico: e.nomePublico ?? null, ativas: e.candidaturas.length })), [etapas])

  async function mover(c: Cartao, corpo: Record<string, unknown>, ok = 'Candidatura atualizada.') {
    const res = await executar(() => api.post(`ats/candidaturas/${c.id}/mover`, { deEtapaId: c.etapaId, ...corpo }), ok)
    avisarComunicacao(res)
    r.recarregar()
    return res
  }

  function pedirMover(c: Cartao, destino: string) {
    if (!destino) return
    if (STATUS_SAIDA.some((s) => s.v === destino)) { setMotivo({ c, status: destino, titulo: STATUS_SAIDA.find((s) => s.v === destino)!.r }); return }
    const et = etapas.find((e) => e.id === destino)
    if (!et || et.id === c.etapaId) return
    if (et.tipo === 'contratado') { setContratar({ c, etapaId: et.id }); return }
    void mover(c, { etapaId: et.id })
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <Select label="Vaga" value={vagaId} onChange={aoTrocar} className="sm:min-w-[260px]">
          {vagas.map((v) => <option key={v.id} value={v.id}>{v.codigo} · {v.titulo}</option>)}
          {!vagas.some((v) => v.id === vagaId) && <option value={vagaId}>Vaga selecionada</option>}
        </Select>
        <SearchBox value={busca} onChange={setBusca} placeholder="Buscar por nome ou e-mail" label="Buscar candidato" />
        <Select label="Origem" value={origem} onChange={setOrigem}><option value="">Todas as origens</option>{ORIGENS.map((o) => <option key={o} value={o}>{ROTULO_ORIGEM[o]}</option>)}</Select>
        <label className="inline-flex items-center gap-2 text-[13px] text-ink-2"><input type="checkbox" checked={saidas} onChange={(e) => setSaidas(e.target.checked)} /> Mostrar encerrados</label>
        <Button size="sm" variant={maisFiltros || filtrosExtras ? 'soft' : 'ghost'} icon="SlidersHorizontal" onClick={() => setMaisFiltros((x) => !x)} aria-expanded={maisFiltros}>Filtros{filtrosExtras ? ` (${filtrosExtras})` : ''}</Button>
        <div className="inline-flex rounded-xl border border-line p-0.5 bg-surface" role="tablist" aria-label="Visualização">
          {([['kanban', 'Columns3', 'Kanban'], ['lista', 'List', 'Lista']] as const).map(([k, ic, rot]) => (
            <Button key={k} size="sm" variant={visao === k ? 'primary' : 'subtle'} icon={ic} role="tab" aria-selected={visao === k} onClick={() => trocarVisao(k)}>{rot}</Button>
          ))}
        </div>
        <div className="flex gap-2 ml-auto flex-wrap">
          {podeExportar && <a className="inline-flex items-center h-9 px-3 rounded-lg border border-line text-[12.5px] font-semibold text-ink hover:bg-surface-2" href={api.url(`ats/exportar${qs({ vagaId })}`)}>Exportar CSV</a>}
          {editaColunas && <Button size="sm" variant="ghost" icon="Settings2" onClick={() => setEditarColunas({ foco: null })}>Editar colunas</Button>}
          {gerenciar && <Button size="sm" variant="ghost" icon="Upload" onClick={() => setImportar(true)}>Importar CSV</Button>}
          {gerenciar && <Button size="sm" icon="UserPlus" onClick={() => setCadastro(true)}>Cadastrar candidato</Button>}
        </div>
      </div>

      {maisFiltros && (
        <Card className="p-4 mb-4">
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 items-end">
            <label className="text-[12px] font-semibold text-ink-2">Inscrição a partir de<input type="date" className="input mt-1" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
            <label className="text-[12px] font-semibold text-ink-2">Inscrição até<input type="date" className="input mt-1" value={ate} onChange={(e) => setAte(e.target.value)} /></label>
            <label className="text-[12px] font-semibold text-ink-2">Localização<input className="input mt-1" placeholder="Cidade ou UF" value={local} onChange={(e) => setLocal(e.target.value)} /></label>
            {podeSalario && <label className="text-[12px] font-semibold text-ink-2">Pretensão até (R$)<input type="number" min={0} className="input mt-1" value={pretMax} onChange={(e) => setPretMax(e.target.value)} /></label>}
            <label className="text-[12px] font-semibold text-ink-2">Avaliação mínima<Dropdown className="input mt-1" value={notaMin} onChange={(e) => setNotaMin(e.target.value)}><option value="">Qualquer</option>{[2, 3, 3.5, 4, 4.5].map((n) => <option key={n} value={n}>★ {n}+</option>)}</Dropdown></label>
            {filtrosExtras > 0 && <Button size="sm" variant="subtle" onClick={() => { setDesde(''); setAte(''); setLocal(''); setPretMax(''); setNotaMin('') }}>Limpar filtros</Button>}
          </div>
          <p className="text-[11.5px] text-muted mt-2">O responsável pela seleção é definido por vaga (recrutador). Para filtrar por ele, use a lista de vagas.</p>
        </Card>
      )}

      {r.dados && (
        <p className="text-[12.5px] text-muted mb-4">
          <b className="text-ink">{r.dados.vaga.titulo}</b> · {numero(r.dados.total)} candidatura(s) · posições preenchidas {r.dados.vaga.posicoesPreenchidas}/{r.dados.vaga.qtdPosicoes}
          {Object.entries(r.dados.saidas).filter(([, n]) => n > 0).map(([k, n]) => <span key={k}> · {ROTULO_STATUS_CANDIDATURA[k]?.rotulo ?? k}: {n}</span>)}
        </p>
      )}

      <Aguardar r={r} linhas={4}>
        {(d) => (
          <>
            {d.total === 0 && !q && !origem && <Card className="mb-4"><EmptyState icon="Inbox" title="Nenhuma candidatura nesta vaga ainda" desc="As candidaturas enviadas pelo portal de carreiras aparecem aqui automaticamente." /></Card>}
            {visao === 'lista' && <ListaCandidaturas etapas={etapas} ordem={ordem} setOrdem={setOrdem} gerenciar={gerenciar} podeSalario={podeSalario} aoMover={pedirMover} />}
            <div className={cn('flex gap-3 overflow-x-auto pb-4 -mx-4 px-4 sm:mx-0 sm:px-0', visao === 'lista' && 'hidden')} role="list" aria-label="Etapas do processo seletivo">
              {etapas.map((e) => (
                <div key={e.id} role="listitem" aria-label={`${e.nome}: ${e.candidaturas.length} candidato(s)`}
                  onDragOver={(ev) => { if (arrastando && gerenciar) { ev.preventDefault(); setSobre(e.id) } }}
                  onDragLeave={() => setSobre((s) => (s === e.id ? null : s))}
                  onDrop={(ev) => { ev.preventDefault(); setSobre(null); const c = todos.find((x) => x.id === arrastando); setArrastando(null); if (c) pedirMover(c, e.id) }}
                  style={{ borderTop: `3px solid ${hexColuna(e.cor)}` }}
                  className={cn('group w-[272px] shrink-0 rounded-2xl bg-surface-3 border p-2.5 transition', sobre === e.id ? 'border-brand bg-brand-50' : 'border-line')}>
                  <div className="flex items-center gap-1.5 px-1.5 py-1.5 mb-1.5">
                    <span aria-hidden className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: hexColuna(e.cor) }} />
                    <h3 className="text-[12.5px] font-bold text-ink truncate flex-1">{e.nome}</h3>
                    {editaColunas && <Button size="icon-sm" variant="ghost" icon="Pencil" aria-label={`Editar coluna ${e.nome}`} className="sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100" onClick={() => setEditarColunas({ foco: e.id })} />}
                    <Badge tone="neutral">{e.candidaturas.length}</Badge>
                  </div>
                  <div className="space-y-2 min-h-[56px]">
                    {e.candidaturas.map((c) => (
                      <CartaoKanban key={c.id} c={c} etapas={etapas} gerenciar={gerenciar} podeSalario={podeSalario}
                        aoArrastar={(id) => setArrastando(id)} aoSoltar={() => { setArrastando(null); setSobre(null) }} aoMover={(dest) => pedirMover(c, dest)} />
                    ))}
                    {e.candidaturas.length === 0 && <p className="text-[12px] text-muted-2 text-center py-4">{q || origem || filtrosExtras ? 'Nenhum resultado.' : 'Vazio'}</p>}
                  </div>
                </div>
              ))}
              {editaColunas && d.etapas.length < 20 && <NovaColuna aoCriar={(nome, cor) => salvarColunas(vagaId, comColunaNova(colunas, nome, cor), {}, 'Coluna criada.').then((res) => { if (res) r.recarregar(); return !!res })} />}
            </div>

            {saidas && (
              <Card className="mt-2">
                <div className="px-5 py-3.5 border-b border-line font-bold text-[14px]">Candidaturas encerradas</div>
                {(d.encerradas ?? []).length === 0 ? <EmptyState icon="Archive" title="Nenhuma candidatura encerrada" /> : (
                  <ul>
                    {d.encerradas!.map((c) => (
                      <li key={c.id} className="flex items-center gap-3 px-5 py-3 border-b border-line last:border-0">
                        <Avatar nome={c.nome} size="sm" />
                        <Link to={`/recrutamento/candidatos/${c.id}`} className="font-semibold text-ink hover:text-brand flex-1 truncate">{c.nome}</Link>
                        <StatusBadge mapa={ROTULO_STATUS_CANDIDATURA} valor={c.status} />
                        {gerenciar && c.status !== 'contratado' && <Button size="sm" variant="ghost" onClick={() => mover(c, { status: 'ativa', etapaId: d.etapas[0]?.id }, 'Candidatura reativada.')}>Reativar</Button>}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            )}
          </>
        )}
      </Aguardar>
      {!r.dados && r.carregando && <CarregandoBloco linhas={1} />}

      <CadastroManualModal vagaId={vagaId} open={cadastro} onClose={() => setCadastro(false)} onFeito={r.recarregar} podeSalario={podeSalario} />
      <ImportarModal vagaId={vagaId} open={importar} onClose={() => setImportar(false)} onFeito={r.recarregar} />
      <MotivoModal aberto={!!motivo} titulo={motivo?.titulo ?? ''} avisarCandidato={motivo?.status === 'reprovado'} onClose={() => setMotivo(null)}
        onConfirmar={async (m, avisar) => { if (motivo) { await mover(motivo.c, { status: motivo.status, motivo: m, notificarCandidato: avisar }); setMotivo(null) } }} />
      <EditarColunasModal vagaId={vagaId} etapas={colunas} open={!!editarColunas} focoId={editarColunas?.foco} onClose={() => setEditarColunas(null)} onFeito={r.recarregar} />
      <ContratarModal open={!!contratar} onClose={() => setContratar(null)} titulo="Concluir contratação?" pessoa={contratar?.c ?? null}
        texto={<>Isto marca <b>{contratar?.c.nome}</b> como contratado(a), conta uma posição preenchida na vaga e, se for a última, encerra a vaga. Não pode ser desfeito por aqui.</>}
        onContratar={async () => !!contratar && !!(await mover(contratar.c, { etapaId: contratar.etapaId }, 'Contratação concluída.'))} />
    </>
  )
}

/** Coluna fantasma no fim do quadro: cria uma coluna nova (inserida antes da de contratação). */
function NovaColuna({ aoCriar }: { aoCriar: (nome: string, cor: string | null) => Promise<boolean> }) {
  const [aberta, setAberta] = useState(false)
  const [nome, setNome] = useState('')
  const [cor, setCor] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const fechar = () => { setAberta(false); setNome(''); setCor(null) }
  async function criar() {
    if (!nome.trim() || salvando) return
    setSalvando(true)
    const ok = await aoCriar(nome.trim(), cor)
    setSalvando(false)
    if (ok) fechar()
  }
  if (!aberta) return (
    <button type="button" onClick={() => setAberta(true)}
      className="w-[272px] shrink-0 rounded-2xl border-2 border-dashed border-line text-muted hover:text-brand hover:border-brand min-h-[96px] flex items-center justify-center gap-2 text-[13px] font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-brand">
      + Nova coluna
    </button>
  )
  return (
    <form className="w-[272px] shrink-0 rounded-2xl bg-surface-3 border border-brand p-3 space-y-2.5 self-start" onSubmit={(e) => { e.preventDefault(); void criar() }}>
      <input autoFocus aria-label="Nome da nova coluna" className="input w-full" maxLength={80} placeholder="Nome da coluna" value={nome}
        onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') fechar() }} />
      <SeletorCor rotulo="Cor da nova coluna" valor={cor} onChange={setCor} />
      <p className="text-[11.5px] text-muted">Entra antes da coluna de contratação. Depois você pode reordenar em “Editar colunas”.</p>
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={!nome.trim() || salvando}>{salvando ? 'Criando…' : 'Criar coluna'}</Button>
        <Button size="sm" variant="ghost" onClick={fechar}>Cancelar</Button>
      </div>
    </form>
  )
}

function CartaoKanban({ c, etapas, gerenciar, podeSalario, aoArrastar, aoSoltar, aoMover }: {
  c: Cartao; etapas: EtapaCol[]; gerenciar: boolean; podeSalario: boolean
  aoArrastar: (id: string) => void; aoSoltar: () => void; aoMover: (destino: string) => void
}) {
  void podeSalario
  return (
    <article draggable={gerenciar} onDragStart={(e) => { e.dataTransfer.setData('text/plain', c.id); e.dataTransfer.effectAllowed = 'move'; aoArrastar(c.id) }} onDragEnd={aoSoltar}
      className={cn('bg-surface border border-line rounded-xl p-3 shadow-xs', gerenciar && 'cursor-grab active:cursor-grabbing')}>
      <div className="flex items-start gap-2.5">
        <Avatar nome={c.nome} size="sm" />
        <div className="min-w-0 flex-1">
          <Link to={`/recrutamento/candidatos/${c.id}`} className="block text-[13.5px] font-bold text-ink hover:text-brand truncate">{c.nome}</Link>
          <div className="text-[11.5px] text-muted truncate">{c.email}</div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 mt-2.5 text-[11px]">
        <Badge tone="neutral">{ROTULO_ORIGEM[c.origem] ?? c.origem}</Badge>
        <span className={cn('font-medium', c.diasNaEtapa > 7 ? 'text-warning' : 'text-muted')}>{c.diasNaEtapa === 0 ? 'hoje' : `${c.diasNaEtapa} d na etapa`}</span>
        {c.mediaAvaliacoes !== null && <span className="text-ink-2 font-semibold" title="Média das avaliações (1 a 5)">★ {numero(c.mediaAvaliacoes, 1)}</span>}
        {c.entrevistasAgendadas > 0 && <span className="text-brand font-semibold">{c.entrevistasAgendadas} entrevista(s)</span>}
        {!c.temCurriculo && <span className="text-muted-2">sem currículo</span>}
      </div>
      {gerenciar && (
        <Dropdown aria-label={`Mover ${c.nome} para outra etapa`} className="mt-2.5 w-full h-8 rounded-lg border border-line bg-surface-2 text-[12px] text-ink-2 px-2"
          value="" onChange={(e) => { aoMover(e.target.value); e.target.value = '' }}>
          <option value="">Mover para…</option>
          <optgroup label="Etapas">{etapas.filter((e) => e.id !== c.etapaId).map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}</optgroup>
          <optgroup label="Encerrar">{STATUS_SAIDA.map((s) => <option key={s.v} value={s.v}>{s.r}</option>)}</optgroup>
        </Dropdown>
      )}
    </article>
  )
}

/** Visão em lista: todas as candidaturas em andamento numa tabela ordenável, com ação rápida de mover. */
function ListaCandidaturas({ etapas, ordem, setOrdem, gerenciar, podeSalario, aoMover }: {
  etapas: EtapaCol[]; ordem: 'etapa' | 'recentes' | 'nota' | 'pretensao'; setOrdem: (o: 'etapa' | 'recentes' | 'nota' | 'pretensao') => void
  gerenciar: boolean; podeSalario: boolean; aoMover: (c: Cartao, destino: string) => void
}) {
  const linhas = etapas.flatMap((e, i) => e.candidaturas.map((c) => ({ c, etapa: e, i })))
  const ord = [...linhas].sort((a, b) => ordem === 'recentes' ? (b.c.criadoEm ?? '').localeCompare(a.c.criadoEm ?? '')
    : ordem === 'nota' ? (b.c.mediaAvaliacoes ?? -1) - (a.c.mediaAvaliacoes ?? -1)
    : ordem === 'pretensao' ? (a.c.pretensao ?? Infinity) - (b.c.pretensao ?? Infinity)
    : a.i - b.i || b.c.diasNaEtapa - a.c.diasNaEtapa)
  if (!linhas.length) return <Card className="mb-4"><EmptyState icon="SearchX" title="Nenhuma candidatura em andamento com estes filtros" /></Card>
  return (
    <Card className="mb-4 overflow-hidden">
      <div className="flex items-center justify-end gap-2 px-4 py-2.5 border-b border-line">
        <Select label="Ordenar por" value={ordem} onChange={(v) => setOrdem(v as typeof ordem)}>
          <option value="etapa">Etapa do processo</option><option value="recentes">Inscrição mais recente</option><option value="nota">Melhor avaliação</option>{podeSalario && <option value="pretensao">Menor pretensão</option>}
        </Select>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-[13px]">
          <thead><tr className="text-left text-[11.5px] uppercase tracking-wide text-muted border-b border-line">
            <th className="px-4 py-2.5">Candidato</th><th className="px-3 py-2.5">Etapa</th><th className="px-3 py-2.5">Inscrição</th><th className="px-3 py-2.5">Localização</th>
            {podeSalario && <th className="px-3 py-2.5">Pretensão</th>}<th className="px-3 py-2.5">Avaliação</th><th className="px-3 py-2.5">Origem</th>{gerenciar && <th className="px-3 py-2.5">Ação</th>}
          </tr></thead>
          <tbody>{ord.map(({ c, etapa }) => (
            <tr key={c.id} className="border-b border-line last:border-0 hover:bg-brand-50/40">
              <td className="px-4 py-2.5"><Link to={`/recrutamento/candidatos/${c.id}`} className="font-semibold text-ink hover:text-brand">{c.nome}</Link><div className="text-[11.5px] text-muted">{c.email}</div></td>
              <td className="px-3 py-2.5"><span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: hexColuna(etapa.cor) }} />{etapa.nome}</span><div className={cn('text-[11px]', c.diasNaEtapa > 7 ? 'text-warning' : 'text-muted')}>{c.diasNaEtapa} d na etapa</div></td>
              <td className="px-3 py-2.5">{c.criadoEm ? new Date(c.criadoEm).toLocaleDateString('pt-BR') : '—'}</td>
              <td className="px-3 py-2.5">{[c.cidade, c.uf].filter(Boolean).join('/') || '—'}</td>
              {podeSalario && <td className="px-3 py-2.5">{c.pretensao != null ? c.pretensao.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }) : '—'}</td>}
              <td className="px-3 py-2.5">{c.mediaAvaliacoes != null ? `★ ${numero(c.mediaAvaliacoes, 1)}` : '—'}</td>
              <td className="px-3 py-2.5"><Badge tone="neutral">{ROTULO_ORIGEM[c.origem] ?? c.origem}</Badge></td>
              {gerenciar && <td className="px-3 py-2.5"><Dropdown aria-label={`Mover ${c.nome}`} className="h-8 rounded-lg border border-line bg-surface-2 text-[12px] px-2" value="" onChange={(e) => { aoMover(c, e.target.value); e.target.value = '' }}>
                <option value="">Mover para…</option>
                <optgroup label="Etapas">{etapas.filter((e) => e.id !== c.etapaId).map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}</optgroup>
                <optgroup label="Encerrar">{STATUS_SAIDA.map((x) => <option key={x.v} value={x.v}>{x.r}</option>)}</optgroup>
              </Dropdown></td>}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Card>
  )
}
