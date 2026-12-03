// Capturas para los manuales: levanta el simulador con cada perfil y saca las pantallas.
// Uso: node capturas.mjs <grupo>   (grupos: vend-c44, vend-vit, medica, panel-c44, panel-vit)
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'

const DIR = new URL('.', import.meta.url).pathname
const B = 'http://127.0.0.1:3100'
const grupo = process.argv[2]
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date())
const espera = (ms) => new Promise((r) => setTimeout(r, ms))
mkdirSync(`${DIR}salida/shots`, { recursive: true })

async function conMock(perfil, jornada, fn) {
  const m = spawn('node', [`${DIR}mock.mjs`], { env: { ...process.env, PERFIL: perfil, ...(jornada ? { JORNADA: '1' } : {}) }, stdio: 'ignore' })
  await espera(700)
  try { await fn() } finally { m.kill(); await espera(300) }
}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const exp = Math.floor(Date.now() / 1000) + 86400 * 400
const tok = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', role: 'authenticated', exp })}.firma`
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/opt/pw-browsers/chromium', args: ['--lang=es-PY'] })
const errores = []
async function contexto(movil, { sesion = true, oscuro = false } = {}) {
  const c = await browser.newContext(movil
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-PY', timezoneId: 'America/Asuncion', colorScheme: oscuro ? 'dark' : 'light', geolocation: { latitude: -25.2905, longitude: -57.6278, accuracy: 9 }, permissions: ['geolocation'] }
    : { viewport: { width: 1360, height: 860 }, deviceScaleFactor: 2, locale: 'es-PY', timezoneId: 'America/Asuncion', colorScheme: 'light' })
  if (sesion) await c.addCookies([{ name: 'sb-127-auth-token', domain: '127.0.0.1', path: '/', value: 'base64-' + b64({ access_token: tok, token_type: 'bearer', expires_in: 86400, expires_at: exp, refresh_token: 'r', user: { id: 'u1' } }) }])
  const p = await c.newPage()
  await p.clock.setFixedTime(new Date(`${hoy}T16:30:00-03:00`))
  p.on('pageerror', (e) => errores.push(`${p.url()}: ${e.message}`))
  return p
}
async function foto(p, nombre, { completa = false } = {}) {
  // La dirección del simulador se muestra como la de producción.
  await p.evaluate(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.nodeValue.includes('127.0.0.1:3100')) n.nodeValue = n.nodeValue.replaceAll('http://127.0.0.1:3100', 'https://gestion-visitas-eight.vercel.app') }).catch(() => {})
  await p.screenshot({ path: `${DIR}salida/shots/${nombre}.png`, fullPage: completa })
  console.log('·', nombre)
}
const ir = async (p, ruta, ms = 2600) => { await p.goto(B + ruta); await espera(ms) }

async function vendedor(pref, perfil) {
  await conMock(perfil, false, async () => {
    const p = await contexto(true, { sesion: false })
    await ir(p, '/login', 1500); await foto(p, `${pref}-login`)
    const q = await contexto(true)
    await ir(q, '/hoy'); await foto(q, `${pref}-sin-jornada`)
  })
  await conMock(perfil, true, async () => {
    const p = await contexto(true)
    await ir(p, '/hoy', 3500); await foto(p, `${pref}-hoy`); await foto(p, `${pref}-hoy-completa`, { completa: true })
    await p.getByLabel(/Buscar|cliente/i).first().fill('pint').catch(() => {}); await espera(900); await foto(p, `${pref}-buscar`)
    const c = perfil === 'hum' ? 'c5' : 'c11'
    await ir(p, `/visita?c=${c}&parada=p3`, 3200); await foto(p, `${pref}-visita`)
    await p.selectOption('#resultado', { label: 'Pedido' }).catch(() => {}); await espera(400)
    await p.getByRole('button', { name: 'Guardar visita' }).scrollIntoViewIfNeeded(); await espera(300); await foto(p, `${pref}-visita-abajo`)
    await ir(p, `/visita?c=${c}`, 3000); await p.getByRole('button', { name: 'Guardar visita' }).click(); await espera(700); await foto(p, `${pref}-visita-error`)
    await ir(p, '/prospecto/nuevo', 3000); await foto(p, `${pref}-nuevo-cliente`)
    await ir(p, '/mapa', 3000); await foto(p, `${pref}-clientes`)
    await ir(p, '/mapa?vista=mapa', 6000); await foto(p, `${pref}-clientes-mapa`)
    await ir(p, '/visitas', 3000); await foto(p, `${pref}-mis-visitas`)
    await ir(p, '/gps', 2500); await foto(p, `${pref}-gps`); await foto(p, `${pref}-gps-completa`, { completa: true })
    const o = await contexto(true, { oscuro: true }); await ir(o, '/hoy', 3500); await foto(o, `${pref}-hoy-oscuro`)
  })
}

async function medica() {
  await conMock('noe', true, async () => {
    const p = await contexto(true)
    await p.context().setGeolocation({ latitude: -25.3011, longitude: -57.5961, accuracy: 9 })
    await ir(p, '/hoy', 3500); await foto(p, 'm-hoy'); await foto(p, 'm-hoy-completa', { completa: true })
    await ir(p, '/lugar?c=l3&parada=q3', 3200); await foto(p, 'm-lugar-llegar')
    await ir(p, '/lugar?c=l1&parada=q1', 3200); await foto(p, 'm-lugar-llego')
    await p.getByRole('button', { name: 'Ya lo tengo cargado' }).click().catch(() => {}); await espera(500); await foto(p, 'm-ya-cargado')
    await ir(p, '/visita?c=l1&m=m2', 3200); await foto(p, 'm-visita')
    await p.selectOption('#resultado', { label: 'Presentó productos' }).catch(() => {}); await espera(300)
    await p.getByRole('checkbox', { name: 'Pedifer gotas' }).check().catch(() => {}); await p.getByLabel('Muestras de Pedifer gotas').fill('3').catch(() => {})
    await p.getByRole('checkbox', { name: 'Gastrovit' }).check().catch(() => {}); await espera(300)
    await p.getByText('Productos', { exact: false }).first().scrollIntoViewIfNeeded().catch(() => {}); await espera(300); await foto(p, 'm-visita-productos')
    await ir(p, '/medicos', 3000); await foto(p, 'm-medicos')
    await ir(p, '/medicos/nuevo?lugar=l1', 3000); await foto(p, 'm-medico-nuevo'); await foto(p, 'm-medico-nuevo-completa', { completa: true })
    await ir(p, '/lugar/nuevo', 3000); await foto(p, 'm-lugar-nuevo')
    await ir(p, '/mapa', 3000); await foto(p, 'm-lugares')
    await ir(p, '/visitas', 3000); await foto(p, 'm-mis-visitas')
  })
}

async function panelC44() {
  await conMock('jor', false, async () => {
    const p = await contexto(false)
    await ir(p, '/tablero', 3500); await foto(p, 's-tablero')
    await p.locator('tbody button').first().click().catch(() => {}); await espera(1500)
    await p.getByText('Visitados (').first().scrollIntoViewIfNeeded().catch(() => {}); await espera(400); await foto(p, 's-tablero-detalle')
    await ir(p, '/reportes', 3500); await foto(p, 's-reportes')
    await ir(p, '/rutas', 3000); await foto(p, 's-rutas')
    await ir(p, '/rutas/r1', 6000); await foto(p, 's-ruta-planificador')
    await ir(p, '/en-vivo', 7000); await foto(p, 's-en-vivo')
    await p.getByText('Recorrido del día').first().scrollIntoViewIfNeeded().catch(() => {}); await espera(400)
    await p.getByLabel('Vendedor').selectOption({ label: 'Humberto Benítez' }).catch(() => {}); await espera(6000)
    await p.getByText('Recorrido del día').first().evaluate((e) => e.scrollIntoView({ block: 'start' })).catch(() => {}); await p.evaluate(() => window.scrollBy(0, -20)); await espera(800); await foto(p, 's-recorrido')
    await p.evaluate(() => window.scrollBy(0, 700)); await espera(500); await foto(p, 's-recorrido-detalle')
    await ir(p, '/clientes', 3500); await foto(p, 's-clientes')
    await p.getByRole('button', { name: 'Ferretería San Roque' }).click().catch(() => {}); await espera(3500); await foto(p, 's-cliente-detalle')
    await p.keyboard.press('Escape'); await espera(300)
    await p.locator('tbody input[type=checkbox]').nth(1).check().catch(() => {}); await p.locator('tbody input[type=checkbox]').nth(2).check().catch(() => {}); await espera(300)
    await p.getByLabel('Vendedor a asignar').selectOption({ label: 'Dan Velastiqui' }).catch(() => {}); await espera(300); await foto(p, 's-clientes-masivo')
    await ir(p, '/altas', 3500); await foto(p, 's-altas')
    await ir(p, '/zonas', 3000); await foto(p, 's-zonas')
    await ir(p, '/vendedores', 3000); await foto(p, 's-usuarios')
    await ir(p, '/ver-como', 2500); await foto(p, 's-ver-como')
  })
}

async function panelVit() {
  await conMock('ser', false, async () => {
    const p = await contexto(false)
    await ir(p, '/tablero', 3500); await foto(p, 't-tablero-ventas')
    await ir(p, '/medica', 3500); await foto(p, 't-actividad'); await foto(p, 't-actividad-completa', { completa: true })
    await ir(p, '/medica/medicos', 3000)
    await p.getByRole('button', { name: 'Martes', exact: true }).click(); await espera(400); await foto(p, 't-medicos-martes')
    await p.getByRole('button', { name: 'Martes', exact: true }).click(); await espera(300)
    await p.getByRole('button', { name: 'Dr. Ramón Pérez', exact: true }).click(); await espera(1500); await foto(p, 't-medico-historial')
    await ir(p, '/medica/lugares', 3000); await p.getByRole('button', { name: 'Sanatorio San Sebastián', exact: true }).click(); await espera(500); await foto(p, 't-lugares'); await foto(p, 't-lugares-completa', { completa: true })
    await ir(p, '/medica/especialidades', 3000); await foto(p, 't-especialidades')
    await ir(p, '/medica/ruteo', 3500); await foto(p, 't-ruteo'); await foto(p, 't-ruteo-completa', { completa: true })
    await ir(p, '/medica/en-vivo', 7000); await foto(p, 't-en-vivo')
    await ir(p, '/medica/productos', 3000); await foto(p, 't-productos')
    await ir(p, '/ver-como', 2500); await foto(p, 't-ver-como')
    await ir(p, '/reportes', 3500); await foto(p, 't-reportes')
    await ir(p, '/rutas', 3000); await foto(p, 't-rutas')
    await ir(p, '/clientes', 3500); await foto(p, 't-clientes')
    await ir(p, '/en-vivo', 7000); await foto(p, 't-en-vivo-ventas')
    await p.getByLabel('Vendedor').selectOption({ label: 'Hugo Jara' }).catch(() => {}); await espera(6000)
    await p.getByText('Recorrido del día').first().evaluate((e) => e.scrollIntoView({ block: 'start' })).catch(() => {}); await p.evaluate(() => window.scrollBy(0, -20)); await espera(800); await foto(p, 't-recorrido')
    await ir(p, '/vendedores', 3000); await foto(p, 't-usuarios')
  })
}

async function noVisita() {
  await conMock('noe', true, async () => {
    const p = await contexto(true)
    await p.context().setGeolocation({ latitude: -25.2900, longitude: -57.5800, accuracy: 9 })
    await ir(p, '/lugar?c=l4', 3200)
    await p.getByRole('button', { name: 'No pude visitar este lugar' }).evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(300); await foto(p, 'n-boton')
    await p.getByRole('button', { name: 'No pude visitar este lugar' }).click(); await espera(300)
    await p.getByLabel('No había médicos').check(); await p.getByLabel(/Observación/).fill('Hay congreso de diabetes, vuelven el jueves.')
    await p.getByRole('button', { name: 'Guardar', exact: true }).evaluate((e) => e.scrollIntoView({ block: 'end' })); await espera(300); await foto(p, 'n-form')
    await p.getByRole('button', { name: 'Guardar', exact: true }).click()
    await p.getByText('Tu supervisor ya lo ve.').last().waitFor({ timeout: 20000 }); await espera(500)
    await p.getByText('Tu supervisor ya lo ve.').last().evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(300); await foto(p, 'n-guardado')
    await ir(p, '/hoy', 3500); await p.getByText('No pudiste visitar (').first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(400); await foto(p, 'n-hoy')
  })
  await conMock('ser', false, async () => {
    const p = await contexto(false)
    await ir(p, '/medica', 3500); await foto(p, 'n-actividad')
    await ir(p, '/medica/ruteo', 3500); await foto(p, 'n-ruteo')
  })
}

async function medicoAusente() {
  await conMock('noe', true, async () => {
    const p = await contexto(true)
    await p.context().setGeolocation({ latitude: -25.3011, longitude: -57.5961, accuracy: 9 })
    await ir(p, '/visita?c=l1&m=m2', 3200)
    await p.selectOption('#resultado', { label: 'No estaba / no atendió' }); await p.locator('#obs').fill('Está de vacaciones hasta el 30. Volver en diciembre.'); await espera(300)
    await p.locator('#obs').evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(300); await foto(p, 'a-no-estaba')
    await ir(p, '/visita?c=l1&m=m2', 3200)
    await p.selectOption('#resultado', { label: 'Ya no atiende acá' }); await p.locator('#obs').fill('Se mudó al Sanatorio Italiano, atiende martes y jueves de tarde.'); await espera(300)
    await p.locator('#resultado').evaluate((e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -90)); await espera(300); await foto(p, 'a-ya-no-atiende')
    await p.getByRole('button', { name: 'Guardar visita' }).click(); await p.getByText('ya no figura en').waitFor({ timeout: 20000 }); await espera(500); await foto(p, 'a-guardado')
  })
}

async function paraHoy() {
  await conMock('noe', true, async () => {
    const p = await contexto(true)
    await p.context().setGeolocation({ latitude: -25.3011, longitude: -57.5961, accuracy: 9 })
    await ir(p, '/lugar?c=l1&parada=q1', 3500)
    await p.getByText('Para ver hoy').first().evaluate((e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -110)); await espera(300); await foto(p, 'p-para-hoy')
    await p.getByRole('button', { name: 'No está' }).first().click(); await espera(300)
    await p.getByLabel('¿Querés anotar algo? (opcional)').fill('De vacaciones hasta el lunes.'); await espera(200); await foto(p, 'p-no-esta')
    await p.getByRole('button', { name: /Confirmar: no está/ }).click(); await p.getByText('No estaba (').first().waitFor({ timeout: 20000 }); await espera(400); await foto(p, 'p-no-estaba')
  })
  await conMock('ser', false, async () => {
    const p = await contexto(false)
    await ir(p, '/medica/armar', 4000); await foto(p, 't-armar'); await foto(p, 't-armar-completa', { completa: true })
  })
}

// Panel editable de visita médica: posibles repetidos, editar, unir, papelera (médicos y lugares) y el plan del día.
async function gestion() {
  await conMock('ser', false, async () => {
    const p = await contexto(false)
    await ir(p, '/medica/medicos', 3000)
    await p.getByRole('button', { name: 'Revisar' }).click(); await espera(300); await foto(p, 'g-repetidos')
    await p.getByRole('button', { name: 'Dra. Yanina Meza', exact: true }).click(); await espera(800)
    await p.getByRole('button', { name: 'Editar' }).click(); await espera(400); await foto(p, 'g-editar', { completa: true })
    await p.getByRole('button', { name: 'Unir con…' }).click(); await espera(400); await foto(p, 'g-unir')
    await p.getByRole('button', { name: 'Papelera' }).click(); await espera(800); await foto(p, 'g-papelera', { completa: true })
    await ir(p, '/medica/lugares', 3000)
    await p.getByRole('button', { name: 'Sanatorio San Sebastián' }).first().click(); await espera(500)
    await p.getByRole('button', { name: 'Editar' }).click(); await espera(400); await foto(p, 'g-lugar-editar', { completa: true })
    await p.getByRole('button', { name: 'Papelera' }).click(); await espera(800); await foto(p, 'g-lugar-papelera', { completa: true })
    await ir(p, '/resultados', 3000); await foto(p, 'g-resultados', { completa: true })
    await p.getByRole('tab', { name: 'Visita de venta' }).click(); await espera(300)
    await espera(300); await foto(p, 'g-resultados-venta', { completa: true })
    await ir(p, '/medica', 4000); await p.getByText('Plan del día y lo que hizo').first().evaluate((e) => e.scrollIntoView({ block: 'start' })); await espera(300); await foto(p, 'g-plan')
  })
  await conMock('noe', true, async () => {
    const p = await contexto(true)
    await ir(p, '/hoy', 3000); await foto(p, 'g-hoy-noe', { completa: true })
  })
  await conMock('noe', true, async () => {
    const p = await contexto(true)
    await ir(p, '/visita?c=l1&m=m2', 3000)
    await p.getByLabel('Resultado', { exact: true }).selectOption({ label: 'Visita no efectiva' })
    await p.getByLabel('Motivo').selectOption({ label: 'Está en un congreso' }); await espera(300)
    await p.getByText('Resultado', { exact: true }).first().evaluate((e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -80)); await espera(300)
    await foto(p, 'g-noe-no-efectiva')
    await p.getByLabel('Resultado', { exact: true }).selectOption({ label: 'Visita efectiva' }); await espera(400)
    await foto(p, 'g-noe-efectiva')
  })
  await conMock('noe', true, async () => {
    const p = await contexto(true)
    await ir(p, '/hoy', 3000); await foto(p, 'g-hoy-boton-semana')
    await ir(p, '/semana', 3500); await foto(p, 'g-semana', { completa: true })
  })
  await conMock('ser', false, async () => {
    const p = await contexto(false)
    await ir(p, '/resultados', 3000); await p.getByRole('tab', { name: 'Visita médica' }).click(); await espera(400)
    await foto(p, 'g-resultados-medica', { completa: true })
  })
  await conMock('hug', true, async () => {
    const p = await contexto(true)
    await ir(p, '/visita?c=c11', 3000)
    await p.getByLabel('Resultado', { exact: true }).selectOption({ label: 'Seguimiento' })
    await p.getByLabel('Detalle').selectOption({ label: 'Hizo pedido' }); await espera(300)
    await p.getByText('Resultado', { exact: true }).first().evaluate((e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -80)); await espera(300)
    await foto(p, 'g-hugo-visita')
  })
}

// TI-0115: ciclos de rutas, «No pude visitarlo» en la venta y cumplimiento por ruta (Vitalica).
async function ciclos() {
  await conMock('ser', false, async () => {
    const p = await contexto(false)
    await ir(p, '/rutas', 4000)
    const ciclo = p.getByRole('heading', { name: 'Ciclos de rutas' })
    await ciclo.evaluate((e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -20)); await espera(400); await foto(p, 'c-ciclo')
    await p.getByRole('button', { name: 'Nuevo ciclo' }).click(); await espera(300)
    await p.selectOption('#ci-vend', { label: 'Hugo Jara' }); await p.locator('#ci-nombre').fill('Ciclo Mayorista – Hugo'); await p.selectOption('#ci-semanas', '4'); await espera(300)
    await ciclo.evaluate((e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -20)); await espera(300); await foto(p, 'c-nuevo')
    await ir(p, '/rutas/rm1', 5000); await foto(p, 'c-modelo')
    await ir(p, '/rutas/rg1', 5000); await foto(p, 'c-generada')
    await ir(p, '/tablero', 4500); await foto(p, 'c-tablero')
    await p.locator('tbody button').first().click(); await espera(1800); await foto(p, 'c-detalle')
  })
  await conMock('hug', true, async () => {
    const p = await contexto(true)
    await ir(p, '/hoy', 3500)
    const b = p.getByRole('button', { name: 'No pude visitarlo' }).last()
    await b.evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(300); await foto(p, 'c-hoy'); await foto(p, 'h-no-pude')
    await b.click(); await espera(400)
    await p.getByText('No estaba el encargado').first().click(); await espera(200)
    await p.locator('textarea').last().fill('El encargado vuelve el jueves.'); await espera(300)
    await p.getByText('¿Por qué no pudiste visitar').first().evaluate((e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -120)); await espera(300); await foto(p, 'c-motivo'); await foto(p, 'h-no-pude-motivo')
    await p.getByRole('button', { name: /^Guardar|Confirmar/ }).last().click(); await p.getByText('Tu supervisor ya lo ve.').first().waitFor({ timeout: 20000 }); await espera(400)
    await p.getByText('Tu supervisor ya lo ve.').first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(300); await foto(p, 'c-guardado'); await foto(p, 'h-no-pude-guardado')
  })
}

// Tablero de visita médica y Actividad del día en el Tablero de Ventas (Vitalica).
async function tableros() {
  await conMock('ser', false, async () => {
    const p = await contexto(false)
    await ir(p, '/medica', 4500); await foto(p, 'k-tablero-medica', { completa: true })
    await ir(p, '/medica/ruteo', 4500); await foto(p, 'k-ruteo-pactada')
    await ir(p, '/tablero', 4500); await foto(p, 'k-tablero-ventas')
    await p.getByRole('heading', { name: 'Actividad del día' }).evaluate((e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -20)); await espera(500); await foto(p, 'k-actividad-ventas')
    await foto(p, 'k-tablero-ventas-completo', { completa: true })
  })
  await conMock('jor', false, async () => {
    const p = await contexto(false)
    await ir(p, '/tablero', 4500); await foto(p, 'k-tablero-c44-completo', { completa: true })
  })
  await conMock('noe', true, async () => {
    const p = await contexto(true)
    await ir(p, '/hoy', 4000); await p.getByText('del plan').first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(400); await foto(p, 'k-hoy-plan')
    await p.getByText('Hora pactada').first().evaluate((e) => e.scrollIntoView({ block: 'center' })).catch(() => {}); await espera(300); await foto(p, 'k-hoy-pactada')
  })
}

// Respuesta a Noelia (28/11): médico en otro lugar, médicos que cancelaron con ella ya en el lugar.
async function noelia() {
  const enLugar = { latitude: -25.3011, longitude: -57.5961, accuracy: 9 }
  await conMock('noe', true, async () => {
    const p = await contexto(true); await p.context().setGeolocation(enLugar)
    await ir(p, '/lugar?c=l3&parada=q3', 3200); await foto(p, 'x1-llegue')
    await ir(p, '/lugar?c=l1&parada=q1', 3200)
    await p.getByRole('button', { name: 'Ya lo tengo cargado' }).click(); await espera(500)
    await p.getByText('Ya lo tengo cargado').first().evaluate((e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -90)); await espera(300); await foto(p, 'x2-ya-cargado')
  })
  process.env.LEJOS = '1'
  await conMock('noe', true, async () => {
    const p = await contexto(true); await p.context().setGeolocation({ latitude: -25.2600, longitude: -57.5600, accuracy: 9 })
    await ir(p, '/visita?c=l1&m=m2', 3500)
    await p.getByText(/Estás lejos de/).first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(300); await foto(p, 'x3-lejos')
    await p.getByLabel('Resultado', { exact: true }).selectOption({ label: 'Visita efectiva' }); await espera(300)
    await p.getByRole('button', { name: 'Guardar visita' }).click(); await p.getByText('¿El consultorio está acá?').first().waitFor({ timeout: 20000 }); await espera(400); await foto(p, 'x4-otro-lado')
  })
  delete process.env.LEJOS
  await conMock('noe', true, async () => {
    const p = await contexto(true); await p.context().setGeolocation(enLugar)
    await p.context().setGeolocation({ latitude: -25.2870, longitude: -57.6350, accuracy: 9 })
    await ir(p, '/lugar?c=l2&parada=q2', 3500)
    await p.getByRole('button', { name: 'No está' }).first().click(); await espera(400)
    const sel = p.locator('select[id^="motivo-no-esta-"]').first()
    await sel.selectOption({ label: 'Canceló porque no tiene pacientes' })
    await p.getByLabel(/anotar algo/).fill('Llegué 10:05 y canceló, no tenía pacientes. Vuelvo el martes.').catch(() => {}); await espera(300)
    await sel.evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(300); await foto(p, 'x5-no-esta-cancelo')
  })
  await conMock('noe', true, async () => {
    const p = await contexto(true); await p.context().setGeolocation(enLugar)
    await ir(p, '/visita?c=l1&m=m2', 3200)
    await p.getByLabel('Resultado', { exact: true }).selectOption({ label: 'Visita no efectiva' })
    await p.getByLabel('Motivo').selectOption({ label: 'Canceló porque no tiene pacientes' })
    await p.locator('#obs').fill('Llegué 10:05 y canceló, no tenía pacientes. Vuelvo el martes.').catch(() => {}); await espera(300)
    await p.getByText('Resultado', { exact: true }).first().evaluate((e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -80)); await espera(300); await foto(p, 'x6-no-efectiva')
  })
  await conMock('noe', true, async () => {
    const p = await contexto(true); await p.context().setGeolocation(enLugar)
    await ir(p, '/lugar?c=l4', 3200)
    await p.getByRole('button', { name: 'No pude visitar este lugar' }).click(); await espera(300)
    await p.getByLabel('No había médicos').check(); await p.getByLabel(/Observación/).fill('Cancelaron todos, no había pacientes. Llegué 15:10.')
    await p.getByRole('button', { name: 'Guardar', exact: true }).evaluate((e) => e.scrollIntoView({ block: 'end' })); await espera(300); await foto(p, 'x7-no-pude')
    const q = await contexto(true); await ir(q, '/semana', 3500)
    const pasar = q.getByLabel(/^Pasar .* a otro día/).first()
    await pasar.evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(300); await foto(q, 'x8-semana')
  })
}

// Recuperar visitas no efectivas en la última semana del mes (0051).
async function recupero() {
  await conMock('noe', true, async () => {
    const p = await contexto(true); await p.context().setGeolocation({ latitude: -25.2870, longitude: -57.6350, accuracy: 9 })
    await ir(p, '/hoy', 3500)
    await p.getByText(/Recupera la visita no efectiva/).first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(300); await foto(p, 'r-hoy')
    await ir(p, '/lugar?c=l2&parada=q2', 3500)
    await p.getByText(/Recupera la visita no efectiva/).first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(300); await foto(p, 'r-lugar')
  })
  await conMock('ser', false, async () => {
    const p = await contexto(false)
    await ir(p, '/medica', 4500)
    await p.getByText(/Recupera la visita no efectiva/).first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(400); await foto(p, 'r-plan')
  })
}

// Visitas anteriores a cada médico con los comentarios (pedido de Noelia, 03/12).
async function historial() {
  await conMock('noe', true, async () => {
    const p = await contexto(true); await p.context().setGeolocation({ latitude: -25.3011, longitude: -57.5961, accuracy: 9 })
    await ir(p, '/visita?c=l1&m=m1', 3500)
    await p.getByText(/Tus visitas anteriores/).first().evaluate((e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -140)); await espera(300); await foto(p, 'v-visita')
    await ir(p, '/medicos', 3500)
    const card = p.locator('li').filter({ has: p.getByText('Dr. Ramón Pérez', { exact: true }) }).first()
    await card.getByRole('button', { name: 'Ver visitas anteriores' }).click(); await espera(2000)
    await card.evaluate((e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -80)); await espera(300); await foto(p, 'v-medicos')
  })
}

// «Ya lo viste esta semana» (pedido de Noelia, 03/12).
async function yaVisto() {
  await conMock('noe', true, async () => {
    const p = await contexto(true); await p.context().setGeolocation({ latitude: -25.2870, longitude: -57.6350, accuracy: 9 })
    await ir(p, '/visita?c=l2&m=m4', 3500)
    await p.getByText(/Ya lo viste hace/).first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(300); await foto(p, 'y-visita')
    await ir(p, '/hoy', 3500)
    await p.getByText(/Ya lo viste hace/).first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(300); await foto(p, 'y-hoy')
    await ir(p, '/lugar?c=l2&parada=q2', 3500)
    await p.getByText(/Ya lo viste hace/).first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(300); await foto(p, 'y-lugar')
  })
}

const grupos = { yaVisto, historial, recupero, noelia, tableros, ciclos, 'vend-c44': () => vendedor('v', 'hum'), 'vend-vit': () => vendedor('h', 'hug'), medica, 'panel-c44': panelC44, 'panel-vit': panelVit, 'no-visita': noVisita, 'medico-ausente': medicoAusente, 'para-hoy': paraHoy, gestion }
for (const g of grupo === 'todos' ? Object.keys(grupos).filter((x) => !['no-visita', 'medico-ausente', 'para-hoy', 'ciclos', 'tableros', 'gestion'].includes(x)) : [grupo]) await grupos[g]()
await browser.close()
if (errores.length) console.log('ERRORES:\n' + [...new Set(errores)].join('\n'))
