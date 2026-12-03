'use client'
// Visita médica: el lugar (hospital, consultorio…) con los médicos que atienden ahí.
// Desde acá se registra una visita por cada médico. Una sola dirección (/lugar?c=<id>):
// una copia guardada sirve sin señal para cualquier lugar (ver public/sw.js).
import { textoYaVisto, useVistosSemana } from '@/components/vendedor/vistosSemana'
import { HistorialPlegable } from '@/components/vendedor/HistorialMedico'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { CheckCircle2, CircleMinus, MapPin, MessageCircle, Navigation, Pencil, Phone, Plus, Search, Stethoscope, Trash2 } from 'lucide-react'
import { leerGps } from '@/lib/gps'
import { NoPudeVisitar } from '@/components/vendedor/NoPudeVisitar'
import { distanciaM, fmtDistancia } from '@/lib/geo'
import { fmtHoras, fmtSoloHora, hoyIso } from '@/lib/fechas'
import { encolarVisita } from '@/lib/offline/subir'
import { AVISO_SOLO_LECTURA, useVendedor } from '@/components/vendedor/Proveedor'
import { Aviso, Boton, Entrada, Selector, Tarjeta, Vacio, claseBoton } from '@/components/ui'
import { supabaseNavegador } from '@/lib/supabase/client'
import { guardarCache, leerCache } from '@/lib/offline/db'
import { hace } from '@/lib/fechas'
import { esErrorDeRed, linkComoLlegar, linkTel, linkWhatsApp, mensajeError } from '@/lib/utils'
import { urlVisitaMedico } from '@/lib/rutas'
import { esNoEfectiva, noLoVio, tocaVisitar, textoRecupera } from '@/lib/medicos'
import type { Medico, Resultado } from '@/lib/database.types'

type Lugar = { id: string; razon_social: string; ciudad: string | null; direccion: string | null; lat: number | null; lng: number | null; tipo_lugar?: string | null; telefono?: string | null; notas?: string | null }
type Objetivo = { medico_id: string | null; especialidad: string | null; orden: number; hora_pactada?: string | null; recupera_dia?: string | null; recupera_motivo?: string | null }
const NO_ESTABA = 'No estaba / no atendió'

export default function PaginaLugar() {
  const busqueda = useSearchParams()
  const lugarId = busqueda.get('c') ?? ''
  const parada = busqueda.get('parada')
  const { perfil, soloLectura, esMedica, refrescarPendientes } = useVendedor()
  const [lugar, setLugar] = useState<Lugar | null>(null)
  const [medicos, setMedicos] = useState<Medico[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [hoyVisitados, setHoyVisitados] = useState<Set<string>>(new Set())
  const [objetivos, setObjetivos] = useState<Objetivo[]>([])
  const vistos = useVistosSemana()
  // La parada de hoy de este lugar (la de Hoy, o la que armó el supervisor si se abrió desde Lugares).
  const [paradaHoy, setParadaHoy] = useState<string | null>(parada)
  // Cómo quedó hoy cada médico: visitado o «no estaba» (con la hora).
  const [estadoHoy, setEstadoHoy] = useState<Map<string, { noEstaba: boolean; hora: string; motivo?: string | null }>>(new Map())
  const [idNoEstaba, setIdNoEstaba] = useState<number | null>(null)
  // Con «Visita no efectiva» y sus motivos (Vitalica), «No está» pide el motivo y guarda ese resultado.
  const [noEfectiva, setNoEfectiva] = useState<{ id: number; motivos: { id: number; nombre: string }[] } | null>(null)
  const [motivoNoEsta, setMotivoNoEsta] = useState('')
  const [noEsta, setNoEsta] = useState<string | null>(null) // médico con «No está» abierto
  const [obsNoEsta, setObsNoEsta] = useState('')
  const [guardandoNoEsta, setGuardandoNoEsta] = useState(false)
  const [errorNoEsta, setErrorNoEsta] = useState<string | null>(null)
  // «Llegué acá»: hora y GPS de la llegada; el lugar se suma a la ruta de hoy y Sergio lo ve en el momento.
  // Puede volver al mismo lugar en el día (a la mañana un médico, a la tarde otro): una llegada por vez que llega.
  const [llegadas, setLlegadas] = useState<{ id: string; hora: string; creada: string }[]>([])
  const [horasVisitas, setHorasVisitas] = useState<string[]>([])
  const [quitandoLl, setQuitandoLl] = useState(false)
  const [llegando, setLlegando] = useState(false)
  const [errorLlegada, setErrorLlegada] = useState<string | null>(null)
  // Sumar acá un médico que ya cargó en otro lugar (el mismo médico, no se carga dos veces).
  const [sumar, setSumar] = useState(false)
  const [sumarId, setSumarId] = useState('')
  const [sumarHorario, setSumarHorario] = useState('')
  const [sumando, setSumando] = useState(false)
  const [errorSumar, setErrorSumar] = useState<string | null>(null)
  const [quitando, setQuitando] = useState(false)
  const [errorQuitar, setErrorQuitar] = useState<string | null>(null)
  const router = useRouter()

  useEffect(() => {
    let vivo = true
    ;(async () => {
      if (!lugarId) { setError('Falta el lugar.'); return }
      const [cartera, meds] = await Promise.all([
        leerCache<Lugar[]>(`cartera:${perfil.id}`).catch(() => null),
        leerCache<Medico[]>(`medicos:${perfil.id}`).catch(() => null),
      ])
      if (!vivo) return
      const guardado = cartera?.datos.find((c) => c.id === lugarId)
      if (guardado) setLugar(guardado)
      if (meds) setMedicos(meds.datos)
      const sb = supabaseNavegador()
      const desde = new Date(); desde.setHours(0, 0, 0, 0)
      const [rl, rm, rv] = await Promise.all([
        sb.from('vis_clientes_v').select('id, razon_social, ciudad, direccion, lat, lng, tipo_lugar, telefono, notas').eq('id', lugarId).maybeSingle(),
        sb.from('vis_medicos_v').select('*').order('nombre').limit(3000),
        sb.from('vis_visitas').select('medico_id, fecha_hora, resultado:vis_resultados!vis_visitas_resultado_id_fkey(nombre), detalle:vis_resultados!vis_visitas_detalle_id_fkey(nombre)').eq('vendedor_id', perfil.id).eq('cliente_id', lugarId).gte('fecha_hora', desde.toISOString()),
      ])
      void sb.from('vis_llegadas').select('id, fecha_hora, created_at').eq('vendedor_id', perfil.id).eq('lugar_id', lugarId).gte('fecha_hora', desde.toISOString())
        .order('fecha_hora').then(({ data }) => { if (vivo && data) setLlegadas(data.map((x) => ({ id: x.id, hora: x.fecha_hora, creada: x.created_at }))) })
      if (!vivo) return
      if (rl.data) setLugar(rl.data as Lugar)
      else if (!guardado) setError(rl.error ? 'Sin señal y este lugar no está guardado en el celular. Abrilo una vez con señal.' : 'No encontramos este lugar.')
      if (rm.data) { setMedicos(rm.data); void guardarCache(`medicos:${perfil.id}`, rm.data) }
      // A quién ir hoy en esta parada (lo arma Sergio en el panel). Sin señal, lo guardado en Hoy.
      const pid = parada ?? (await sb.from('vis_ruta_paradas').select('id').eq('cliente_id', lugarId).eq('dia', hoyIso()).limit(1)).data?.[0]?.id ?? null
      if (vivo) setParadaHoy(pid)
      if (pid) {
        const ro = await sb.from('vis_parada_objetivos').select('medico_id, especialidad, orden, hora_pactada, recupera_dia, recupera_motivo').eq('parada_id', pid).order('orden')
        if (vivo && ro.data) setObjetivos(ro.data)
      }
      if (rv.data) {
        const vs = rv.data as unknown as { medico_id: string | null; fecha_hora: string; resultado: { nombre: string } | null; detalle: { nombre: string } | null }[]
        setHoyVisitados(new Set(vs.map((v) => v.medico_id).filter((x): x is string => !!x)))
        setHorasVisitas(vs.map((v) => v.fecha_hora))
        setEstadoHoy(new Map(vs.filter((v) => v.medico_id).map((v) => [v.medico_id!, { noEstaba: noLoVio(v.resultado?.nombre), hora: v.fecha_hora, motivo: v.detalle?.nombre ?? null }])))
      }
      // El resultado «No estaba / no atendió» (para el botón «No está»), de la base o de lo guardado.
      const rr = await sb.from('vis_resultados').select('id, nombre').eq('nombre', NO_ESTABA).is('empresa_id', null).maybeSingle()
      const id = rr.data?.id ?? (await leerCache<Resultado[]>('resultados').catch(() => null))?.datos.find((r) => r.nombre === NO_ESTABA)?.id ?? null
      if (vivo) setIdNoEstaba(id)
      const lista = ((await sb.from('vis_resultados_v').select('*').eq('activo', true).eq('oculto', false).eq('tipo', 'medica').order('orden')).data
        ?? (await leerCache<Resultado[]>('resultados').catch(() => null))?.datos ?? []) as Resultado[]
      const ne = lista.find((r) => r.clase === 'resultado' && esNoEfectiva(r.nombre) && !r.oculto)
      if (vivo && ne) setNoEfectiva({ id: ne.id, motivos: lista.filter((r) => r.clase === 'detalle' && r.padre_id === ne.id && !r.oculto).map((r) => ({ id: r.id, nombre: r.nombre })) })
    })()
    return () => { vivo = false }
  }, [lugarId, perfil.id, parada])

  const otros = useMemo(() => (medicos ?? []).filter((m) => !m.lugares.some((l) => l.lugar_id === lugarId)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')), [medicos, lugarId])
  const objetivoIds = useMemo(() => new Set(objetivos.map((o) => o.medico_id).filter(Boolean)), [objetivos])
  const deAca = useMemo(() => (medicos ?? []).filter((m) => m.lugares.some((l) => l.lugar_id === lugarId))
    .sort((a, b) => Number(tocaVisitar(b)) - Number(tocaVisitar(a)) || a.nombre.localeCompare(b.nombre, 'es')), [medicos, lugarId])
  // «Para ver hoy»: los médicos que puso el supervisor para hoy, en su orden. Abajo, los demás del lugar.
  const paraHoy = useMemo(() => objetivos.filter((o) => o.medico_id).sort((a, b) => a.orden - b.orden)
    .map((o) => (medicos ?? []).find((m) => m.id === o.medico_id)).filter((m): m is Medico => !!m), [objetivos, medicos])
  const otrosDeAca = deAca.filter((m) => !objetivoIds.has(m.id))
  // Especialidades a buscar: las de la ruta sin médico, salvo que ya haya uno de esa especialidad acá.
  const esp = (x: string | null | undefined) => (x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  const aBuscar = objetivos.filter((o) => !o.medico_id && o.especialidad && !deAca.some((m) => esp(m.especialidad) === esp(o.especialidad)))

  const ultima = llegadas.at(-1) ?? null
  // Recién marcada (30 min) y sin visitas después: todavía se puede quitar. Pasado ese rato, puede marcar que volvió.
  const recien = !!ultima && Date.now() - Date.parse(ultima.creada) < 30 * 60000
  const puedeQuitar = recien && !horasVisitas.some((h) => Date.parse(h) >= Date.parse(ultima!.hora))

  async function marcarLlegada() {
    if (!lugar) return
    if (soloLectura) return setErrorLlegada(AVISO_SOLO_LECTURA)
    if (!navigator.onLine) return setErrorLlegada('Sin señal no se puede marcar la llegada. Registrá la visita al médico igual: se guarda en el celular.')
    setLlegando(true); setErrorLlegada(null)
    const gps = await leerGps(15000).catch(() => null) // sin GPS igual se marca la hora
    // ¿Está lejos del lugar? Puede haber tocado otro sin querer.
    if (gps && lugar.lat != null && lugar.lng != null) {
      const d = distanciaM(gps, { lat: lugar.lat, lng: lugar.lng })
      if (d > 500 && !confirm(`Estás a ${fmtDistancia(d)} de ${lugar.razon_social}. ¿Seguro que llegaste acá?`)) { setLlegando(false); return }
    }
    const { data: res, error: e } = await supabaseNavegador().rpc('vis_marcar_llegada', { p: {
      client_uuid: crypto.randomUUID(), lugar_id: lugar.id, lat: gps?.lat ?? null, lng: gps?.lng ?? null, precision_m: gps ? Math.round(gps.precision) : null,
    } })
    setLlegando(false)
    if (e) return setErrorLlegada(mensajeError(e))
    const ahora = new Date().toISOString()
    setLlegadas((ls) => [...ls, { id: (res as { id: string }).id, hora: ahora, creada: ahora }])
  }

  // «Me equivoqué, quitar» (la última): dentro de los 30 minutos y sin visitas registradas después.
  async function quitarLlegada() {
    if (!ultima) return
    if (soloLectura) return setErrorLlegada(AVISO_SOLO_LECTURA)
    if (!confirm(llegadas.length > 1 ? `¿Quitar la llegada de las ${fmtSoloHora(ultima.hora)}? Las anteriores quedan.` : '¿Quitar esta llegada? El lugar sale de tu ruta de hoy.')) return
    setQuitandoLl(true); setErrorLlegada(null)
    const { error: e } = await supabaseNavegador().rpc('vis_quitar_llegada', { p_llegada: ultima.id })
    setQuitandoLl(false)
    if (e) return setErrorLlegada(mensajeError(e))
    setLlegadas((ls) => ls.filter((l) => l.id !== ultima.id))
  }

  // «No está»: registra la visita a ese médico como «No estaba / no atendió», con una observación opcional.
  async function marcarNoEsta(m: Medico) {
    if (!lugar) return
    if (soloLectura) return setErrorNoEsta(AVISO_SOLO_LECTURA)
    if (!noEfectiva && !idNoEstaba) return setErrorNoEsta('Abrí la app una vez con señal para poder marcar «No está».')
    const motivo = noEfectiva?.motivos.find((x) => String(x.id) === motivoNoEsta)
    if (noEfectiva && noEfectiva.motivos.length && !motivo) return setErrorNoEsta('Elegí el motivo.')
    setGuardandoNoEsta(true); setErrorNoEsta(null)
    const gps = await leerGps(10000).catch(() => null)
    const client_uuid = crypto.randomUUID()
    const ahora = new Date().toISOString()
    const payload: Record<string, unknown> = {
      client_uuid, cliente_id: lugar.id, ruta_parada_id: paradaHoy, fecha_hora: ahora, medico_id: m.id, resultado_id: noEfectiva ? noEfectiva.id : idNoEstaba, detalle_id: motivo?.id ?? null,
      lat: gps?.lat ?? null, lng: gps?.lng ?? null, precision_m: gps?.precision ?? null,
      hizo_pedido: false, hizo_cobranza: false, monto_cobrado_gs: null, observaciones: obsNoEsta.trim() || null, proxima_visita: null, fotos: [], productos: [],
    }
    try {
      if (!navigator.onLine) throw new TypeError('Failed to fetch')
      const { error: e } = await supabaseNavegador().rpc('vis_registrar_visita', { p: payload as never })
      if (e) throw e
    } catch (err) {
      if (!esErrorDeRed(err)) { setGuardandoNoEsta(false); return setErrorNoEsta(mensajeError(err)) }
      // Sin señal: queda en el celular y se sube sola.
      await encolarVisita({ client_uuid, payload: { ...payload, capturada_offline: true }, creada: Date.now(), intentos: 0, nombreCliente: `${m.nombre} · ${lugar.razon_social}` })
      await refrescarPendientes()
    }
    setGuardandoNoEsta(false)
    setEstadoHoy((x) => new Map(x).set(m.id, { noEstaba: true, hora: ahora, motivo: motivo?.nombre ?? null }))
    setHoyVisitados((x) => new Set(x).add(m.id))
    setNoEsta(null); setObsNoEsta(''); setMotivoNoEsta('')
  }

  async function sumarMedico() {
    if (!lugar || !sumarId) return
    if (soloLectura) return setErrorSumar(AVISO_SOLO_LECTURA)
    if (!navigator.onLine) return setErrorSumar('Necesitás señal para sumar el médico a este lugar.')
    setSumando(true); setErrorSumar(null)
    const { error: e } = await supabaseNavegador().from('vis_medico_lugares').insert({ medico_id: sumarId, lugar_id: lugar.id, horario: sumarHorario.trim() || null })
    setSumando(false)
    if (e) return setErrorSumar(mensajeError(e))
    const nuevos = (medicos ?? []).map((m) => (m.id === sumarId ? { ...m, lugares: [...m.lugares, { lugar_id: lugar.id, nombre: lugar.razon_social, horario: sumarHorario.trim() || null }] } : m))
    setMedicos(nuevos)
    void guardarCache(`medicos:${perfil.id}`, nuevos).catch(() => {})
    setSumar(false); setSumarId(''); setSumarHorario('')
  }

  // Lugar cargado de más o mal: sale de la lista y de las rutas de hoy en adelante (las visitas quedan).
  async function quitarLugar() {
    if (!lugar) return
    if (soloLectura) return setErrorQuitar(AVISO_SOLO_LECTURA)
    if (!navigator.onLine) return setErrorQuitar('Necesitás señal para quitar un lugar.')
    if (!confirm(`¿Quitar «${lugar.razon_social}» de tus lugares? Sale de la lista, de tus rutas y de los médicos que atienden ahí. Las visitas que ya hiciste quedan en el historial.`)) return
    setQuitando(true); setErrorQuitar(null)
    const { error: e } = await supabaseNavegador().rpc('vis_quitar_lugar', { p_lugar: lugar.id })
    if (e) { setQuitando(false); return setErrorQuitar(mensajeError(e)) }
    const cartera = await leerCache<Lugar[]>(`cartera:${perfil.id}`).catch(() => null)
    if (cartera) await guardarCache(`cartera:${perfil.id}`, cartera.datos.filter((c) => c.id !== lugar.id)).catch(() => {})
    router.push('/mapa')
    router.refresh()
  }

  function tarjeta(m: Medico, orden?: number) {
    if (!lugar) return null
    const estado = estadoHoy.get(m.id)
    const visitado = hoyVisitados.has(m.id)
    const toca = tocaVisitar(m)
    const horario = m.lugares.find((l) => l.lugar_id === lugarId)?.horario
    const objetivo = orden ? objetivos.find((o) => o.medico_id === m.id) : undefined
    const pactada = objetivo?.hora_pactada?.slice(0, 5) ?? null
    const recupera = objetivo ? textoRecupera(objetivo) : null
    const tel = linkTel(m.telefono)
    const wa = linkWhatsApp(m.telefono_norm)
    return (
      <Tarjeta className={orden && visitado ? 'opacity-80' : undefined}>
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2.5">
            {orden && <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-marca text-sm font-semibold text-sobre-marca">{orden}</span>}
            <div className="min-w-0">
              <p className="font-semibold leading-snug">{m.nombre}</p>
              {pactada && <p className="text-sm font-semibold text-marca">Hora pactada {pactada}</p>}
              {recupera && <p className="text-xs font-medium text-sky-800 dark:text-sky-300">↻ {recupera}</p>}
              <p className="text-sm text-tenue">{[m.especialidad, horario].filter(Boolean).join(' · ') || 'Sin especialidad'}</p>
            </div>
          </div>
          {!orden && !visitado && toca && <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">toca visita</span>}
        </div>
        <p className="mt-1 text-xs text-tenue">Última visita: {m.ultima_visita ? hace(m.ultima_visita) : 'nunca'} · cada {m.frecuencia_dias} días</p>
        {(() => {
          // Ya lo vio esta semana en otro lugar (o en este, otro día): aviso para no repetir sin querer.
          const ya = vistos?.get(m.id)
          return ya && !(visitado && ya.lugar_id === lugarId) && <p className="mt-1 rounded-md bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">{textoYaVisto(ya)}</p>
        })()}
        {noEsta === m.id ? (
          <div className="mt-3 flex flex-col gap-2 rounded-lg bg-fondo p-3">
            {noEfectiva && noEfectiva.motivos.length > 0 && (
              <>
                <label htmlFor={`motivo-no-esta-${m.id}`} className="text-sm font-medium">Motivo</label>
                <Selector id={`motivo-no-esta-${m.id}`} value={motivoNoEsta} onChange={(e) => { setMotivoNoEsta(e.target.value); setErrorNoEsta(null) }}>
                  <option value="">Elegí…</option>
                  {noEfectiva.motivos.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
                </Selector>
              </>
            )}
            <label htmlFor={`obs-no-esta-${m.id}`} className="text-sm font-medium">¿Querés anotar algo? (opcional)</label>
            <Entrada id={`obs-no-esta-${m.id}`} value={obsNoEsta} onChange={(e) => setObsNoEsta(e.target.value)} placeholder="Ej.: de vacaciones, viene a la tarde…" autoComplete="off" />
            {errorNoEsta && <Aviso tipo="error">{errorNoEsta}</Aviso>}
            <div className="flex gap-2">
              <Boton variante="secundario" className="flex-1" disabled={guardandoNoEsta} onClick={() => void marcarNoEsta(m)}>
                <CircleMinus className="size-4 text-amber-700 dark:text-amber-300" aria-hidden /> {guardandoNoEsta ? 'Guardando…' : noEfectiva ? 'Confirmar: visita no efectiva' : 'Confirmar: no está'}
              </Boton>
              <Boton variante="fantasma" onClick={() => { setNoEsta(null); setErrorNoEsta(null) }}>Cancelar</Boton>
            </div>
          </div>
        ) : (
          <div className="mt-3 flex gap-2">
            {estado?.noEstaba ? (
              <span className="inline-flex flex-1 items-center justify-center gap-1.5 text-sm font-medium text-amber-700 dark:text-amber-300"><CircleMinus className="size-4" aria-hidden /> {estado.motivo ? `No efectiva: ${estado.motivo}` : 'No estaba'} ({fmtSoloHora(estado.hora)})</span>
            ) : visitado ? (
              <span className="inline-flex flex-1 items-center justify-center gap-1.5 text-sm font-medium text-green-700 dark:text-green-400"><CheckCircle2 className="size-4" aria-hidden /> Visitado hoy{estado && ` (${fmtSoloHora(estado.hora)})`}</span>
            ) : (
              <>
                <Link href={urlVisitaMedico(lugar.id, m.id, { parada: paradaHoy })} className={claseBoton({ className: 'flex-1' })}>Registrar visita</Link>
                {orden && <Boton variante="secundario" onClick={() => { setNoEsta(m.id); setObsNoEsta(''); setMotivoNoEsta(''); setErrorNoEsta(null) }}><CircleMinus className="size-4 text-amber-700 dark:text-amber-300" aria-hidden /> No está</Boton>}
              </>
            )}
            {!orden && tel && <a href={tel} aria-label={`Llamar a ${m.nombre}`} className="grid size-10 place-items-center rounded-lg border border-borde"><Phone className="size-4" aria-hidden /></a>}
            {!orden && wa && <a href={wa} target="_blank" rel="noreferrer" aria-label={`WhatsApp a ${m.nombre}`} className="grid size-10 place-items-center rounded-lg border border-borde"><MessageCircle className="size-4" aria-hidden /></a>}
            <Link href={`/medicos/nuevo?id=${m.id}`} aria-label={`Editar a ${m.nombre}`} className="grid size-10 place-items-center rounded-lg border border-borde"><Pencil className="size-4" aria-hidden /></Link>
          </div>
        )}
        {m.ultima_visita && noEsta !== m.id && <HistorialPlegable medicoId={m.id} />}
      </Tarjeta>
    )
  }

  if (error) return <Aviso tipo="error">{error} <Link href="/hoy" className="underline">Volver</Link></Aviso>
  if (!lugar) return <div className="h-40 animate-pulse rounded-xl bg-borde/40" />
  const comoLlegar = linkComoLlegar(lugar)

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-sm text-tenue">{lugar.tipo_lugar ?? 'Lugar'}</p>
        <h1 className="text-xl font-semibold leading-snug">{lugar.razon_social}</h1>
        <p className="text-sm text-tenue">{[lugar.direccion, lugar.ciudad].filter(Boolean).join(' · ') || 'Sin dirección'}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {comoLlegar && <a href={comoLlegar} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-borde px-3 py-1.5 text-sm font-medium"><Navigation className="size-4 text-marca" aria-hidden /> Cómo llegar</a>}
          <Link href={`/medicos/nuevo?lugar=${lugar.id}${parada ? `&parada=${parada}` : ''}`} className="inline-flex items-center gap-1.5 rounded-lg border border-borde px-3 py-1.5 text-sm font-medium"><Plus className="size-4 text-marca" aria-hidden /> Agregar médico acá</Link>
          {otros.length > 0 && <button type="button" onClick={() => setSumar(!sumar)} className="inline-flex items-center gap-1.5 rounded-lg border border-borde px-3 py-1.5 text-sm font-medium"><Stethoscope className="size-4 text-marca" aria-hidden /> Ya lo tengo cargado</button>}
        </div>
      </div>

      {esMedica && (
        <div className="flex flex-col gap-2">
          {ultima && (
            <Aviso tipo="ok">
              <CheckCircle2 className="-mt-0.5 mr-1 inline size-4" aria-hidden />
              {llegadas.length === 1
                ? <>Llegaste a las <b>{fmtSoloHora(ultima.hora)}</b>.</>
                : <>Hoy llegaste {llegadas.length} veces: <b>{fmtHoras(llegadas.map((l) => l.hora))}</b>.</>}
              {' '}Tu supervisor ya lo ve.
            </Aviso>
          )}
          {puedeQuitar ? (
            <button type="button" onClick={() => void quitarLlegada()} disabled={quitandoLl} className="self-start text-sm text-red-700 underline disabled:opacity-50 dark:text-red-300">
              {quitandoLl ? 'Quitando…' : 'Me equivoqué de lugar, quitar'}
            </button>
          ) : !recien && (
            <>
              <Boton grande variante={ultima ? 'secundario' : 'primario'} onClick={() => void marcarLlegada()} disabled={llegando}>
                <MapPin className="size-5" aria-hidden /> {llegando ? 'Marcando…' : ultima ? 'Volví, llegué de nuevo' : 'Llegué acá'}
              </Boton>
              <p className="text-xs text-tenue">{ultima
                ? 'Si volviste a este lugar (por ejemplo, a la tarde por otro médico), marcalo de nuevo.'
                : 'Marca la hora y tu ubicación de llegada. Si no estaba en tu ruta de hoy, se suma sola.'}</p>
            </>
          )}
          {errorLlegada && <Aviso tipo="error">{errorLlegada}</Aviso>}
          <NoPudeVisitar lugarId={lugar.id} vendedorId={perfil.id} soloLectura={soloLectura} />
        </div>
      )}
      {sumar && (
        <Tarjeta className="flex flex-col gap-2">
          <p className="font-semibold">Sumar un médico que ya cargaste</p>
          <p className="text-xs text-tenue">Es el mismo médico: queda en sus otros lugares y también en este.</p>
          <Selector aria-label="Médico" value={sumarId} onChange={(e) => setSumarId(e.target.value)}>
            <option value="">Elegí el médico…</option>
            {otros.map((m) => <option key={m.id} value={m.id}>{m.nombre}{m.especialidad ? ` · ${m.especialidad}` : ''}</option>)}
          </Selector>
          <Entrada aria-label="Horario en este lugar" placeholder="Horario acá (ej.: mar y jue 9 a 12)" value={sumarHorario} onChange={(e) => setSumarHorario(e.target.value)} />
          {errorSumar && <Aviso tipo="error">{errorSumar}</Aviso>}
          <Boton onClick={() => void sumarMedico()} disabled={!sumarId || sumando}>{sumando ? 'Sumando…' : 'Sumar a este lugar'}</Boton>
        </Tarjeta>
      )}
      {lugar.notas && <Aviso tipo="info">{lugar.notas}</Aviso>}
      {aBuscar.length > 0 && (
        <Tarjeta className="flex flex-col gap-2 border-amber-300 dark:border-amber-800">
          <p className="flex items-center gap-1.5 font-semibold"><Search className="size-4 text-marca" aria-hidden /> Para buscar hoy</p>
          {aBuscar.map((o) => (
            <div key={o.especialidad} className="flex items-center justify-between gap-2 text-sm">
              <span>Médico de <b>{o.especialidad}</b></span>
              <Link href={`/medicos/nuevo?lugar=${lugar.id}${parada ? `&parada=${parada}` : ''}&especialidad=${encodeURIComponent(o.especialidad ?? '')}`} className="shrink-0 font-medium text-marca underline">Cargar médico</Link>
            </div>
          ))}
          <p className="text-xs text-tenue">Preguntá en recepción quién atiende esa especialidad y sus horarios, y cargalo acá.</p>
        </Tarjeta>
      )}

      {paraHoy.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="para-hoy">
          <div>
            <h2 id="para-hoy" className="text-lg font-semibold">Para ver hoy ({paraHoy.length})</h2>
            <p className="text-sm text-tenue">En este orden. Si un médico no está, tocá «No está» y seguí con el próximo.</p>
          </div>
          <ol className="flex flex-col gap-3">{paraHoy.map((m, i) => <li key={m.id}>{tarjeta(m, i + 1)}</li>)}</ol>
        </section>
      )}

      {(!paraHoy.length || otrosDeAca.length > 0) && <h2 className="text-lg font-semibold">{paraHoy.length ? `Otros médicos de este lugar (${otrosDeAca.length})` : `Médicos (${deAca.length})`}</h2>}
      {medicos && deAca.length === 0 && (
        <Vacio titulo="Todavía no cargaste médicos en este lugar">Tocá «Agregar médico acá» para cargar al primero.</Vacio>
      )}
      <ul className="flex flex-col gap-3">
        {otrosDeAca.map((m) => <li key={m.id}>{tarjeta(m)}</li>)}
      </ul>

      {errorQuitar && <Aviso tipo="error">{errorQuitar}</Aviso>}
      <button type="button" disabled={quitando} onClick={() => void quitarLugar()}
        className="mt-4 inline-flex items-center gap-1.5 self-start text-sm text-red-700 underline disabled:opacity-50 dark:text-red-300">
        <Trash2 className="size-4" aria-hidden /> {quitando ? 'Quitando…' : 'Quitar este lugar'}
      </button>
    </div>
  )
}
