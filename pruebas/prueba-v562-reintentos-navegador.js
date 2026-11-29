// v5.62 (B2) — «Reintentar» conectado a la operación real, con errores SIMULADOS (red caída, servidor ocupado, permiso
// denegado) en Chromium real. Sin Firebase: las llamadas a la nube se sustituyen por dobles que fallan o responden a voluntad.
//   · recuperable → botón «Reintentar» (un solo uso), tope de 3 intentos; definitivo → mismo aviso, sin botón;
//   · la subida de un producto reintenta con el valor ACTUAL del dispositivo; el conteo sigue guardado (pendiente) mientras;
//   · cada sitio de guardado / sincronización / importación está conectado a su propia función.
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';
const RAIZ = path.join(__dirname, '..');

// ═══ 0 · Estático: cada aviso de error de red usa su propia operación ═══
const leer = (r) => fs.readFileSync(path.join(RAIZ, r), 'utf8');
const SITIOS = [
  ['js/75-auditoria-flujo.js', "'cerrarInventario', function() { return cerrarInventarioFisico(); }"],
  ['js/75-auditoria-flujo.js', "'huerfano:' + inventoryId, function() { return cerrarInventarioHuerfano(inventoryId); }"],
  ['js/75-auditoria-flujo.js', "'contabilizar:' + inventoryId, function() { return contabilizarInventario(inventoryId, numero); }"],
  ['js/75-auditoria-flujo.js', "'exportarCerrado:' + inventoryId, function() { return exportarInventarioCerrado(inventoryId, numero); }"],
  ['js/75-auditoria-flujo.js', "'reabrirArea:' + uid + '|' + area, function() { return reabrirAlmacenAdmin(uid, area); }"],
  ['js/87-reconteo.js', "'reconteo:' + id, function() { return reconteoReabrir(id); }"],
  ['js/50-roles-permisos.js', "'permisos', function() { return permGuardar(); }"],
  ['js/93-ventas.js', "'importarVentas', function() { return confirmarImportacionVentas(); }"],
  ['js/40-firestore.js', "'syncAuditoria', function() {"],
  ['js/70-conversion-render.js', "'conteo:' + prodId + '|' + area, function() {"]];
SITIOS.forEach(([f, s]) => chk('Conectado: ' + f.split('/')[1] + ' → ' + s.split(',')[0].replace(/'/g, ''), leer(f).indexOf(s) !== -1));
chk('★ Cada sitio conserva el aviso de antes si el ayudante no estuviera (else showNotification con el MISMO texto)', (leer('js/75-auditoria-flujo.js').match(/else showNotification\('❌/g) || []).length === 7);

(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  const p = await (await nav.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
  await p.evaluate(async () => { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); });
  await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(800);
  await p.evaluate(() => {
    document.getElementById('authLoadingScreen').classList.add('auth-hidden'); document.getElementById('loginScreen').classList.add('auth-hidden'); document.getElementById('appWrapper').classList.add('auth-visible');
    currentUserUid = 'u1'; _authzState.loaded = true; _authzState.roleId = 'ADMIN'; _authzState.permissions = new Set(['*']); _authzState.overrides = {};
    products = [{ id: 'DJ7', name: 'DON JULIO 70', group: 'TEQUILA', unit: 'PZA', conversion: 700, capacidadMl: 700, pesoBotellaLlenaOz: 53.65, conteoOzHabilitado: true, stockByArea: {} }];
    activeTab = 'inicio'; renderTab();
  });
  const toast = () => p.evaluate(() => ({ visible: !document.getElementById('toast').classList.contains('hidden'), txt: document.getElementById('toastMessage').textContent,
    botones: [...document.querySelectorAll('#toastAcciones .toast-acc__btn')].map(b => b.textContent), rol: document.getElementById('toast').getAttribute('role') }));
  const tocarReintentar = () => p.evaluate(() => { const b = [...document.querySelectorAll('#toastAcciones .toast-acc__btn')].find(x => x.textContent === 'Reintentar'); if (!b) return false; b.click(); b.click(); return true; });

  // ═══ 1 · Clasificación ═══
  const cl = await p.evaluate(() => [errorRecuperable({ code: 'unavailable' }), errorRecuperable({ code: 'firestore/deadline-exceeded' }), errorRecuperable(new TypeError('Failed to fetch')),
    errorRecuperable({ code: 'permission-denied' }), errorRecuperable({ code: 'invalid-argument' }), errorRecuperable({ code: 'failed-precondition' }), errorRecuperable({ code: 'not-found' })]);
  chk('★ Recuperables: red caída, servidor no disponible, tiempo agotado · Definitivos: permiso denegado, dato inválido, estado cambiado, no existe', JSON.stringify(cl) === JSON.stringify([true, true, true, false, false, false, false]), JSON.stringify(cl));

  // ═══ 2 · Subida de UN producto: Reintentar con el valor ACTUAL ═══
  await p.evaluate(() => {
    window.__llamadas = []; window.__respuestas = [Promise.resolve({ ok: true })];
    window.syncConteoProductoAtomico = function(pid, area, ent, abi) { __llamadas.push({ pid, area, ent, abi }); return __respuestas.shift() || Promise.resolve({ ok: true }); };
    inventarioConteo = { DJ7: { almacen: { enteras: 5, abiertas: [12.5] } } };
    _avisarResultadoConteo({ ok: false, motivo: 'excepcion', error: { code: 'unavailable' } }, 'DJ7', 'almacen');
  });
  const t1 = await toast();
  chk('★ Fallo de subida de un producto: el MISMO aviso de siempre («…se reintentará») ahora con «Reintentar» y «✕»', t1.visible && /DON JULIO 70 no se pudo subir a la nube\. Sigue guardado en el dispositivo y se reintentará\./.test(t1.txt) && t1.botones.join() === 'Reintentar,✕' && t1.rol === 'alert', JSON.stringify(t1));
  await p.waitForTimeout(3300);
  chk('Con «Reintentar» el aviso NO se va solo a los 3 s (hay que poder tocarlo)', (await toast()).visible);
  await p.evaluate(() => { inventarioConteo.DJ7.almacen = { enteras: 6, abiertas: [12.5, 3] }; });   // la persona corrigió el conteo antes de reintentar
  await tocarReintentar(); await p.waitForTimeout(200);
  const ll = await p.evaluate(() => ({ llamadas: __llamadas, t: document.getElementById('toastMessage').textContent }));
  chk('★ Reintentar sube UNA vez (doble toque = un intento) y con el valor ACTUAL del dispositivo (6 + 2 abiertas), no con el viejo', ll.llamadas.length === 1 && ll.llamadas[0].ent === 6 && ll.llamadas[0].abi.length === 2 && ll.llamadas[0].pid === 'DJ7' && ll.llamadas[0].area === 'almacen', JSON.stringify(ll));
  chk('Al salir bien se ve el resultado («Conteo confirmado»)', /Conteo confirmado/.test(ll.t), ll.t);
  chk('El conteo local nunca se tocó durante el reintento', await p.evaluate(() => JSON.stringify(inventarioConteo.DJ7.almacen) === JSON.stringify({ enteras: 6, abiertas: [12.5, 3] })));

  // ═══ 3 · Error DEFINITIVO: mismo aviso, sin botón ═══
  await p.evaluate(() => { __llamadas = []; _avisarResultadoConteo({ ok: false, motivo: 'excepcion', error: { code: 'permission-denied' } }, 'DJ7', 'almacen'); });
  const t3 = await toast();
  chk('★ Permiso denegado: se avisa igual pero SIN «Reintentar» (no lo arreglaría)', /no se pudo subir a la nube/.test(t3.txt) && t3.botones.indexOf('Reintentar') === -1, JSON.stringify(t3));

  // ═══ 4 · Tope: 3 intentos seguidos y después se pide revisar la conexión ═══
  await p.evaluate(() => { window.__veces = 0; window.__fallar = function() { __veces++; avisarErrorRecuperable('❌ Error al cerrar el inventario — revisa la conexión y vuelve a intentarlo', 'tope', __fallar, { code: 'unavailable' }); }; __fallar(); });
  for (let i = 0; i < 3; i++) { await p.waitForTimeout(1100); await tocarReintentar(); }
  await p.waitForTimeout(300);
  const t4 = await toast(); const veces = await p.evaluate(() => __veces);
  chk('★ Tras 3 reintentos fallidos ya no ofrece otro: pide revisar la conexión y asegura que lo guardado no se pierde', veces === 4 && t4.botones.indexOf('Reintentar') === -1 && /ya se reintentó 3 veces/.test(t4.txt) && /no se pierde/.test(t4.txt), veces + ' ' + JSON.stringify(t4));

  // ═══ 5 · Conteo de auditoría (el flujo principal): falla la subida, Reintentar, y se sube ═══
  await p.evaluate(() => {
    window.__tx = function() { return Promise.reject({ code: 'unavailable', message: 'simulado' }); };
    const cadena = { collection: function() { return cadena; }, doc: function() { return cadena; } };
    _db = Object.assign(cadena, { runTransaction: function() { return window.__tx(); } });
    myAuditoriaConteo = { DJ7: { barra2: { enteras: 3, abiertas: [], _ts: Date.now() } } };
    try { localStorage.removeItem('inventarioApp_auditSyncPending'); } catch (e) {}
  });
  await p.waitForTimeout(1100);
  await p.evaluate(() => syncMyAuditoriaToFirestore());
  const t5 = await toast(); const pend = await p.evaluate(() => localStorage.getItem('inventarioApp_auditSyncPending'));
  chk('★ Conteo de auditoría: si la subida falla, el aviso de siempre trae «Reintentar» y el conteo queda PENDIENTE (no se pierde)', /Conteo guardado localmente — subirá al reconectar/.test(t5.txt) && t5.botones[0] === 'Reintentar' && pend === '1', JSON.stringify(t5) + ' pend=' + pend);
  await p.evaluate(() => { window.__tx = function() { return Promise.resolve('ok'); }; });
  await tocarReintentar(); await p.waitForTimeout(300);
  const t5b = await toast();
  chk('★ Reintentar lo sube ya (sin esperar a reconectar) y lo confirma («Conteo subido a la nube»)', /Conteo subido a la nube/.test(t5b.txt), JSON.stringify(t5b));
  chk('Los datos del conteo no cambiaron en el intento', await p.evaluate(() => myAuditoriaConteo.DJ7.barra2.enteras === 3));

  // ═══ 6 · Exportar un inventario cerrado sin red: Reintentar vuelve a llamar a la MISMA exportación ═══
  await p.evaluate(() => { window.__lecturas = 0; window._readChunkedSubcollection = function() { __lecturas++; return Promise.reject({ code: 'unavailable' }); }; });
  await p.waitForTimeout(1100);
  await p.evaluate(() => exportarInventarioCerrado('inv-1', 1001)); await p.waitForTimeout(150);
  const t6 = await toast();
  await p.waitForTimeout(1100); await tocarReintentar(); await p.waitForTimeout(300);
  const lect = await p.evaluate(() => __lecturas);
  chk('★ Exportar sin red: «Reintentar» vuelve a leer el mismo inventario (2 lecturas, sin duplicar nada)', /Error al exportar — revisa la conexión/.test(t6.txt) && t6.botones[0] === 'Reintentar' && lect === 2, JSON.stringify(t6) + ' lecturas=' + lect);

  chk('Sin errores de JavaScript', errs.length === 0, errs.join(' | '));
  await nav.close();
  const fallos = C.filter(c => !c.ok);
  C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + ' ' + c.n + (c.ok ? '' : '  ←  ' + String(c.d).slice(0, 500))));
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - fallos.length) + ' pasaron · ' + fallos.length + ' fallaron\n');
  process.exit(fallos.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
