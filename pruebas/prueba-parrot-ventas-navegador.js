// FASE 1 descarga automática de ventas — la app real prellena las fechas desde el nombre del archivo.
// Sube (por el mismo handler que el botón "Importar") el Excel que produce herramientas/parrot-ventas
// y comprueba: prellenado, aviso, edición manual, nombres que NO deben interpretarse, y que nada se
// guarda sin "Procesar". Sin Firestore: no se llama a ninguna escritura.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const lib = require('../herramientas/parrot-ventas/lib');
const XLSX = require('../js/xlsx.full.min.js');
const sim = require('./_parrot-simulado');

const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8097';
const ARRANQUE = () => {
  document.getElementById('authLoadingScreen').classList.add('auth-hidden');
  document.getElementById('loginScreen').classList.add('auth-hidden');
  document.getElementById('appWrapper').classList.add('auth-visible');
  currentUserUid = 'admin1'; _authzState.loaded = true; _authzState.permissions = new Set(['*']); _authzState.overrides = {};
  products = []; recetas = []; ventas = []; ventasPeriodos = [];
  window.__escrituras = 0;
  // Cualquier intento de escribir ventas se cuenta: esta fase no debe guardar nada sola.
  window.guardarVentasPeriodo = async function() { window.__escrituras++; return { ok: false, motivo: 'bloqueado en la prueba' }; };
  activeTab = 'ventas'; renderTab();
};
// Sube un archivo por el handler real del botón Importar y devuelve el estado de la vista previa.
const SUBIR = async ({ nombre, b64 }) => {
  const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const f = new File([bin], nombre, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  handleFileImportVentas({ target: { files: [f], value: 'x' } });
  for (let i = 0; i < 60 && !(window._ventasImportPendiente && ventasImportView === 'vista_previa'); i++) await new Promise(r => setTimeout(r, 100));
  const p = _ventasImportPendiente;
  const txt = document.getElementById('tabContent').innerText;
  return {
    periodo: p && { inicio: p.periodo.inicio, fin: p.periodo.fin }, origen: p && p.periodoOrigen,
    inputIni: (document.getElementById('ventasFechaInicio') || {}).value, inputFin: (document.getElementById('ventasFechaFin') || {}).value,
    aviso: /Fechas tomadas del nombre del archivo/.test(txt), skus: p && p.lineas.length, unidades: p && p.totalUnidades,
    sinResumen: p && p.hoja === 'Detalle'
  };
};
(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'herramientas', 'servidor-estatico.js'), PUERTO], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1200));
  const b64 = lib.recortarADetalle(sim.excelFicticio(), XLSX).buffer.toString('base64');
  const hoy = lib.aISO(new Date()), ayer = lib.sumarDias(hoy, -1);
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  for (const vp of [{ w: 412, h: 915, t: true }, { w: 1440, h: 900, t: false }]) {
    const ctx = await nav.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.t });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
    await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
    await p.evaluate(async () => { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); });
    await p.waitForFunction(() => typeof XLSX !== 'undefined', null, { timeout: 15000 });
    await p.waitForTimeout(600); await p.evaluate(ARRANQUE); await p.waitForTimeout(300);
    const tag = vp.w + 'px · ';

    // 1. Nombre generado por el script → fechas prellenadas.
    let r = await p.evaluate(SUBIR, { nombre: lib.nombreArchivo(ayer, ayer), b64 });
    chk(tag + 'prellena inicio y fin desde el nombre', r.periodo && r.periodo.inicio === ayer && r.periodo.fin === ayer, JSON.stringify(r));
    chk(tag + 'los campos de fecha de la pantalla muestran ese rango', r.inputIni === ayer && r.inputFin === ayer, r.inputIni + '/' + r.inputFin);
    chk(tag + 'avisa "Fechas tomadas del nombre del archivo"', r.aviso && r.origen === 'archivo');
    chk(tag + 'sigue leyendo la hoja Detalle (2 SKU, 26 unidades: las variantes 2x1 se suman)', r.sinResumen && r.skus === 2 && r.unidades === 26, JSON.stringify(r));
    const confirma = await p.evaluate(() => ({ btn: (document.getElementById('ventasBtnConfirmar') || {}).onclick ? true : /ventaTurnoProcesar/.test((document.getElementById('ventasBtnConfirmar') || { outerHTML: '' }).outerHTML), esc: window.__escrituras }));
    chk(tag + 'subir el archivo NO guarda nada (0 escrituras): falta "Procesar"', confirma.esc === 0 && confirma.btn);

    // 2. Editar una fecha a mano apaga el aviso.
    await p.evaluate(() => { _ventasUnSoloDia(); });
    const man = await p.evaluate(() => ({ origen: _ventasImportPendiente.periodoOrigen, aviso: /Fechas tomadas del nombre/.test(document.getElementById('tabContent').innerText) }));
    chk(tag + 'al editar el periodo a mano ya no dice que vino del archivo', man.origen === 'manual' && !man.aviso, JSON.stringify(man));
    await p.evaluate(() => cancelarImportacionVentas());

    // 3. Rango de varios días válido (lunes–domingo pasado) se respeta tal cual.
    const lun = lib.lunesDe(lib.sumarDias(hoy, -7)), dom = lib.sumarDias(lun, 6);
    r = await p.evaluate(SUBIR, { nombre: lib.nombreArchivo(lun, dom), b64 });
    chk(tag + 'rango lunes–domingo de la semana pasada se prellena completo', r.periodo && r.periodo.inicio === lun && r.periodo.fin === dom, JSON.stringify(r.periodo));
    const habil = await p.evaluate(() => ({ dis: document.getElementById('ventasBtnConfirmar').disabled }));
    chk(tag + 'sin la comprobación del servidor "Procesar" sigue deshabilitado (sin red a Firestore)', habil.dis === true);
    await p.evaluate(() => cancelarImportacionVentas());

    // 4. Rango inválido en el nombre (cruza semana): se prellena pero la validación de la app lo marca.
    const cruza = lib.nombreArchivo(lib.sumarDias(lib.lunesDe(lib.sumarDias(hoy, -7)), -1), lib.lunesDe(lib.sumarDias(hoy, -7)));
    r = await p.evaluate(SUBIR, { nombre: cruza, b64 });
    const err = await p.evaluate(() => /cruza de semana/.test(document.getElementById('tabContent').innerText) && document.getElementById('ventasBtnConfirmar').disabled);
    chk(tag + 'un rango que cruza semana se muestra pero NO se puede procesar', err === true);
    await p.evaluate(() => cancelarImportacionVentas());

    // 5. Nombres que NO deben interpretarse → propuesta de siempre, sin aviso.
    for (const nombre of ['Ventas_17-09-2026.xlsx', 'Ventas_05092026.xlsx', 'ventas.xlsx', 'ventas_2026-02-31_2026-02-31.xlsx', 'ventas_' + ayer + '_' + ayer + ' (1).xlsx']) {
      r = await p.evaluate(SUBIR, { nombre, b64 });
      chk(tag + '«' + nombre + '» no se interpreta como fecha', r.origen === 'propuesto' && !r.aviso, JSON.stringify(r));
      await p.evaluate(() => cancelarImportacionVentas());
    }
    chk(tag + 'ninguna escritura de ventas en toda la prueba', (await p.evaluate(() => window.__escrituras)) === 0);
    chk(tag + 'sin errores de página', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  await nav.close(); srv.kill();
  let mal = 0; C.forEach(c => { console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)); if (!c.ok) mal++; });
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - mal) + ' pasaron · ' + mal + ' fallaron');
  process.exit(mal ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
