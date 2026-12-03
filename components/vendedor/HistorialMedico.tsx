'use client'
// Visitas anteriores de la visitadora a un médico, con lo que escribió (pedido de Noelia, 03/12: «ver los comentarios
// que le puse en las visitas anteriores a mis médicos»). Con señal, de la base; sin señal, lo último guardado.
import { useEffect, useState } from 'react'
import { History, MessageSquareText } from 'lucide-react'
import { useVendedor } from '@/components/vendedor/Proveedor'
import { supabaseNavegador } from '@/lib/supabase/client'
import { guardarCache, leerCache } from '@/lib/offline/db'
import { fmtDia, fmtSoloHora } from '@/lib/fechas'
import { conDetalle, noLoVio } from '@/lib/medicos'
import { cn } from '@/lib/utils'

type Visita = {
  id: string; fecha_hora: string; observaciones: string | null; proxima_visita: string | null
  productos: { producto: string; muestras?: number | null }[] | null
  resultado: { nombre: string } | null; detalle: { nombre: string } | null; lugar: { razon_social: string } | null
}

const SELECT = 'id, fecha_hora, observaciones, proxima_visita, productos, '
  + 'resultado:vis_resultados!vis_visitas_resultado_id_fkey(nombre), detalle:vis_resultados!vis_visitas_detalle_id_fkey(nombre), '
  + 'lugar:vis_clientes!vis_visitas_cliente_id_fkey(razon_social)'

/** Lista de visitas anteriores de la visitadora a ese médico, la más nueva primero. */
export function HistorialMedico({ medicoId, limite = 5, className, titulo = true }: { medicoId: string; limite?: number; className?: string; titulo?: boolean }) {
  const { perfil } = useVendedor()
  const [visitas, setVisitas] = useState<Visita[] | null>(null)
  const [todas, setTodas] = useState(false)
  const [sinSenal, setSinSenal] = useState(false)
  const clave = `historial-medico:${perfil.id}:${medicoId}`

  useEffect(() => {
    let vivo = true
    ;(async () => {
      const c = await leerCache<Visita[]>(clave).catch(() => null)
      if (c && vivo) setVisitas(c.datos)
      const { data, error } = await supabaseNavegador().from('vis_visitas').select(SELECT)
        .eq('vendedor_id', perfil.id).eq('medico_id', medicoId).order('fecha_hora', { ascending: false }).limit(30)
      if (!vivo) return
      if (data) { const v = data as unknown as Visita[]; setVisitas(v); setSinSenal(false); void guardarCache(clave, v) }
      else if (error) { setSinSenal(true); if (!c) setVisitas([]) }
    })()
    return () => { vivo = false }
  }, [clave, medicoId, perfil.id])

  if (!visitas) return <div className={cn('h-16 animate-pulse rounded-lg bg-borde/40', className)} />
  const lista = todas ? visitas : visitas.slice(0, limite)
  return (
    <section className={cn('flex flex-col gap-2', className)} aria-label="Visitas anteriores">
      {titulo && <h3 className="flex items-center gap-1.5 text-sm font-semibold"><History className="size-4 text-marca" aria-hidden /> Tus visitas anteriores ({visitas.length}{visitas.length === 30 ? '+' : ''})</h3>}
      {sinSenal && <p className="text-xs text-tenue">Sin señal: lo último guardado en el celular.</p>}
      {visitas.length === 0 && <p className="text-sm text-tenue">Todavía no lo visitaste{sinSenal ? ' (o no está guardado en el celular)' : ''}.</p>}
      <ul className="flex flex-col gap-2">
        {lista.map((v) => {
          const noVio = noLoVio(v.resultado?.nombre)
          const prods = (v.productos ?? []).filter((p) => p.producto)
          return (
            <li key={v.id} className="rounded-lg border border-borde bg-fondo px-3 py-2 text-sm">
              <p className="flex flex-wrap items-baseline gap-x-1.5">
                <span className="font-medium">{fmtDia(diaLocal(v.fecha_hora))}</span>
                <span className="tabular text-tenue">{fmtSoloHora(v.fecha_hora)}</span>
              </p>
              {v.lugar && <p className="text-xs text-tenue">{v.lugar.razon_social}</p>}
              {v.resultado && <p className={cn('text-xs font-medium', noVio ? 'text-amber-800 dark:text-amber-300' : 'text-green-800 dark:text-green-300')}>{conDetalle(v.resultado.nombre, v.detalle?.nombre)}</p>}
              {v.observaciones
                ? <p className="mt-1 flex gap-1.5 whitespace-pre-line"><MessageSquareText className="mt-0.5 size-3.5 shrink-0 text-tenue" aria-hidden />{v.observaciones}</p>
                : <p className="mt-1 text-xs text-tenue">Sin comentario.</p>}
              {prods.length > 0 && <p className="mt-1 text-xs text-tenue">Productos: {prods.map((p) => p.muestras ? `${p.producto} (${p.muestras})` : p.producto).join(', ')}</p>}
              {v.proxima_visita && <p className="text-xs text-tenue">Próxima visita: {fmtDia(v.proxima_visita)}</p>}
            </li>
          )
        })}
      </ul>
      {visitas.length > limite && (
        <button type="button" className="self-start text-sm font-medium text-marca underline" onClick={() => setTodas((x) => !x)}>
          {todas ? 'Ver menos' : `Ver las ${visitas.length} visitas`}
        </button>
      )}
    </section>
  )
}

/** Día (yyyy-MM-dd) en Asunción de un instante. */
const diaLocal = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date(iso))

/** Botón «Ver visitas anteriores» que abre el historial ahí mismo (en las tarjetas de médicos). */
export function HistorialPlegable({ medicoId }: { medicoId: string }) {
  const [abierto, setAbierto] = useState(false)
  return (
    <div className="mt-2">
      <button type="button" aria-expanded={abierto} onClick={() => setAbierto((x) => !x)}
        className="inline-flex items-center gap-1 rounded-lg border border-borde px-2.5 py-1.5 text-sm">
        <History className="size-4 text-marca" aria-hidden /> {abierto ? 'Ocultar visitas anteriores' : 'Ver visitas anteriores'}
      </button>
      {abierto && <HistorialMedico medicoId={medicoId} limite={3} titulo={false} className="mt-2" />}
    </div>
  )
}
