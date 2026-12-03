'use client'
// Médicos que la visitadora ya vio en los últimos 7 días (pedido de Noelia, 03/12: «que aparezca un mensaje si ya le vi
// en un lapso de una semana, porque están en otras instituciones y me marea todo»). Solo visitas en que lo vio
// (no las no efectivas). Con señal, de la base; sin señal, lo último guardado.
import { useEffect, useState } from 'react'
import { useVendedor } from '@/components/vendedor/Proveedor'
import { supabaseNavegador } from '@/lib/supabase/client'
import { guardarCache, leerCache } from '@/lib/offline/db'
import { fmtDia, fmtSoloHora } from '@/lib/fechas'
import { noLoVio } from '@/lib/medicos'

export const DIAS_YA_VISTO = 7
export type YaVisto = { fecha_hora: string; lugar_id: string; lugar: string; resultado: string | null }

const diaLocal = (d: string | Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(typeof d === 'string' ? new Date(d) : d)

/** Última visita (en que lo vio) de cada médico en los últimos 7 días. */
export function useVistosSemana(activo = true): Map<string, YaVisto> | null {
  const { perfil } = useVendedor()
  const [vistos, setVistos] = useState<Map<string, YaVisto> | null>(null)
  const clave = `vistos-semana:${perfil.id}`

  useEffect(() => {
    if (!activo) return
    let vivo = true
    const armar = (filas: (YaVisto & { medico_id: string })[]) => {
      const desde = Date.now() - DIAS_YA_VISTO * 86_400_000
      const m = new Map<string, YaVisto>()
      for (const f of filas) {
        if (new Date(f.fecha_hora).getTime() < desde || noLoVio(f.resultado)) continue
        const ya = m.get(f.medico_id)
        if (!ya || ya.fecha_hora < f.fecha_hora) m.set(f.medico_id, { fecha_hora: f.fecha_hora, lugar_id: f.lugar_id, lugar: f.lugar, resultado: f.resultado })
      }
      return m
    }
    ;(async () => {
      const c = await leerCache<(YaVisto & { medico_id: string })[]>(clave).catch(() => null)
      if (c && vivo) setVistos(armar(c.datos))
      const desde = new Date(Date.now() - DIAS_YA_VISTO * 86_400_000).toISOString()
      const { data } = await supabaseNavegador().from('vis_visitas')
        .select('medico_id, fecha_hora, cliente_id, lugar:vis_clientes!vis_visitas_cliente_id_fkey(razon_social), resultado:vis_resultados!vis_visitas_resultado_id_fkey(nombre)')
        .eq('vendedor_id', perfil.id).not('medico_id', 'is', null).gte('fecha_hora', desde).limit(1000)
      if (!vivo) return
      if (data) {
        const filas = (data as unknown as { medico_id: string; fecha_hora: string; cliente_id: string; lugar: { razon_social: string } | null; resultado: { nombre: string } | null }[])
          .map((v) => ({ medico_id: v.medico_id, fecha_hora: v.fecha_hora, lugar_id: v.cliente_id, lugar: v.lugar?.razon_social ?? 'otro lugar', resultado: v.resultado?.nombre ?? null }))
        setVistos(armar(filas)); void guardarCache(clave, filas)
      } else if (!c) setVistos(new Map())
    })()
    return () => { vivo = false }
  }, [clave, perfil.id, activo])
  return vistos
}

/** «Ya lo viste hoy a las 09:35 en …» / «Ya lo viste hace 3 días (lun, 30/11/2026) en …». */
export function textoYaVisto(v: YaVisto, ahora = new Date()): string {
  const hoy = diaLocal(ahora), dia = diaLocal(v.fecha_hora)
  if (dia === hoy) return `Ya lo viste hoy a las ${fmtSoloHora(v.fecha_hora)} en ${v.lugar}`
  const dias = Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${dia}T12:00:00Z`)) / 86_400_000)
  return `Ya lo viste ${dias === 1 ? 'ayer' : `hace ${dias} días`} (${fmtDia(dia)}) en ${v.lugar}`
}
