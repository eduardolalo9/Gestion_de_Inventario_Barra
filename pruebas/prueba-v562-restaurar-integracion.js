// v5.62 — Respaldo → daño → RESTAURACIÓN, de punta a punta, SOLO contra el emulador (demo-barinventory) y con datos FICTICIOS.
//   firebase emulators:exec --only firestore --project demo-barinventory "node pruebas/prueba-v562-restaurar-integracion.js"
// Comprueba la herramienta real (herramientas/restaurar-firestore.js) como la usaría el propietario: por línea de comandos.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), { spawnSync } = require('child_process');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const PROYECTO = 'demo-barinventory';
if (!HOST) { console.error('\n  Esta prueba SOLO corre contra el emulador (falta FIRESTORE_EMULATOR_HOST). Usa firebase emulators:exec.\n'); process.exit(2); }
if (process.env.GOOGLE_APPLICATION_CREDENTIALS) { console.error('\n  Hay GOOGLE_APPLICATION_CREDENTIALS en el entorno: por seguridad esta prueba no corre con credenciales reales cargadas.\n'); process.exit(2); }

const RAIZ = path.join(__dirname, '..');
const HERR = path.join(RAIZ, 'herramientas');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, Timestamp, GeoPoint } = require('firebase-admin/firestore');
const { huellaContenido, analizar } = require(path.join(HERR, 'verificar-respaldo'));
const { generarRespaldo } = require(path.join(HERR, 'respaldo-firestore'));
const { canonico } = require(path.join(HERR, 'restaurar-firestore'));

const app = initializeApp({ projectId: PROYECTO }, 'prueba-v562');
const db = getFirestore(app);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'v562-restaurar-'));
const REG = path.join(TMP, 'registro');
const C = []; let sinVerificar = 0;
const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const ENV_EMU = Object.assign({}, process.env, { FIRESTORE_EMULATOR_HOST: HOST, GOOGLE_CLOUD_PROJECT: PROYECTO });
const ENV_SIN_EMU = Object.assign({}, process.env); delete ENV_SIN_EMU.FIRESTORE_EMULATOR_HOST; delete ENV_SIN_EMU.GOOGLE_APPLICATION_CREDENTIALS; delete ENV_SIN_EMU.RESPALDO_PASSPHRASE;
const herr = (args, env, input) => spawnSync(process.execPath, [path.join(HERR, 'restaurar-firestore.js')].concat(args), { encoding: 'utf8', env: env || ENV_EMU, input: input, cwd: TMP, timeout: 120000 });
const FRASE = 'RESTAURAR ' + PROYECTO;
const estado = async () => (await generarRespaldo(db, { proyecto: PROYECTO, emulador: true })).respaldo;
const docsDe = (r) => { const out = {}; const nodo = (n) => { if (n.__existe) out[n.__ruta] = canonico(n.datos); Object.keys(n.subcolecciones || {}).forEach(s => n.subcolecciones[s].forEach(nodo)); };
  if (r.inventarioApp) nodo(r.inventarioApp); (r.inventarioAppOtros || []).forEach(nodo); Object.keys(r.raiz || {}).forEach(c => r.raiz[c].forEach(nodo)); return out; };
const registros = () => (fs.existsSync(REG) ? fs.readdirSync(REG).filter(n => /^restauracion-/.test(n)).map(n => JSON.parse(fs.readFileSync(path.join(REG, n), 'utf8'))).sort((a, b) => a.inicio.localeCompare(b.inicio)) : []);
const vaciarEmulador = () => new Promise((ok, mal) => { const [h, p] = HOST.split(':'); const q = http.request({ host: h, port: +p, method: 'DELETE', path: '/emulator/v1/projects/' + PROYECTO + '/databases/(default)/documents' }, (res) => { res.resume(); res.on('end', () => res.statusCode < 300 ? ok() : mal(new Error('vaciar: ' + res.statusCode))); }); q.on('error', mal); q.end(); });

(async () => {
  // ═══ 0 · Datos FICTICIOS con todos los tipos de Firestore y la forma real del árbol ═══
  const ts = Timestamp.fromDate(new Date('2026-11-20T15:30:45.123Z'));
  const B = db.collection('inventarioApp').doc('barra-principal');
  const lote = db.batch();
  lote.set(B, { nombre: 'Barra de prueba', actualizado: ts, config: { areas: ['almacen', 'barra1', 'barra2'], iva: 0.16, anidado: { a: [1, 2, { b: null }] } }, ubicacion: new GeoPoint(25.6866, -100.3161), catalogoRef: db.doc('catalogo/productos'), firma: Buffer.from('ficticio-ñ'), nulo: null, negativo: -0.5, grande: 1234567.891, vacio: {}, lista: [] });
  lote.set(B.collection('inventories').doc('inv-1'), { estado: 'CONTABILIZADO', creado: ts, folio: 101 });
  lote.set(B.collection('inventories').doc('inv-2'), { estado: 'SINCRONIZADO', folio: 102 });
  lote.set(B.collection('inventories').doc('inv-3'), { estado: 'CERRADO', folio: 103 });
  lote.set(B.collection('inventories').doc('inv-1').collection('snapshotChunks').doc('c0'), { parte: 0, datos: 'x'.repeat(200) });
  lote.set(B.collection('compras').doc('c1'), { total: 1500.5, proveedor: 'Proveedor ficticio', fecha: ts });
  lote.set(B.collection('compras').doc('c2'), { total: 99.99, proveedor: 'Otro ficticio' });
  lote.set(B.collection('ventas').doc('2026-W48'), { ventaNeta: 24467.5 });
  lote.set(B.collection('movimientos').doc('m1'), { tipo: 'entrada', cantidad: 3 });
  lote.set(B.collection('papelera').doc('r1'), { motivo: 'prueba' });
  // stockAreas/almacen es un documento «fantasma» (solo existe su subcolección): caso real de Firestore
  lote.set(B.collection('stockAreas').doc('almacen').collection('productos').doc('p1'), { cantidad: 12.5, unidad: 'botella' });
  lote.set(B.collection('stockAreas').doc('almacen').collection('productos').doc('p2'), { cantidad: 0, unidad: 'botella' });
  lote.set(db.collection('inventarioApp').doc('otra-barra'), { nombre: 'Documento adicional ficticio' });
  lote.set(db.collection('usuarios').doc('u-admin'), { role: 'admin', email: 'admin@ejemplo.test', activo: true });
  lote.set(db.collection('usuarios').doc('u-bar'), { role: 'bartender', email: 'bar@ejemplo.test', activo: true });
  lote.set(db.collection('roles').doc('admin'), { permissions: { 'inventory.post': true, 'inventory.export': true } });
  lote.set(db.collection('roles').doc('bartender'), { permissions: { 'inventory.count': true } });
  lote.set(db.collection('catalogo').doc('productos'), { lista: [{ id: 'p1', nombre: 'Ron ficticio 750 ml' }, { id: 'p2', nombre: 'Tequila ficticio' }] });
  lote.set(db.collection('recetario').doc('recetas'), { recetas: [{ nombre: 'Mojito ficticio', ingredientes: [{ id: 'p1', ml: 60 }] }] });
  // Como en producción: compras, movimientos e historialCambios son colecciones RAÍZ (hasta v5.61 el respaldo no las copiaba)
  lote.set(db.collection('compras').doc('rc1'), { total: 812.25, proveedor: 'Proveedor raíz ficticio', fecha: ts });
  lote.set(db.collection('movimientos').doc('rm1'), { tipo: 'salida', cantidad: 2.5, producto: 'p1' });
  lote.set(db.collection('historialCambios').doc('h1'), { cambio: 'ficticio' });
  lote.set(db.collection('zzzColeccionVieja').doc('x'), { obsoleto: true });
  await lote.commit();
  const SEMBRADOS = 23;   // documentos existentes (stockAreas/almacen no existe como documento)

  // ═══ 1 · El respaldo real (herramientas/respaldo-firestore.js) ═══
  const dirResp = path.join(TMP, 'respaldos');
  const rr = spawnSync(process.execPath, [path.join(HERR, 'respaldo-firestore.js'), '--salida', dirResp], { encoding: 'utf8', env: ENV_EMU, timeout: 120000 });
  const fJson = rr.status === 0 ? path.join(dirResp, fs.readdirSync(dirResp).find(n => /\.json$/.test(n))) : null;
  const resp = fJson ? JSON.parse(fs.readFileSync(fJson, 'utf8')) : null;
  chk('★ El respaldo del emulador se genera (sale con 0)', rr.status === 0, (rr.stderr || rr.stdout || '').slice(-300));
  if (!resp) return fin();
  chk('★ v5.62: el respaldo ahora incluye «recetario» (antes se perdía) y lo cuenta', Array.isArray(resp.raiz.recetario) && resp.raiz.recetario.length === 1 && resp.raiz.recetario[0].datos.recetas[0].nombre === 'Mojito ficticio');
  chk('★ v5.62: el respaldo incluye las colecciones RAÍZ compras, movimientos e historialCambios (antes se perdían)', ['compras', 'movimientos', 'historialCambios'].every(c => Array.isArray(resp.raiz[c]) && resp.raiz[c].length === 1));
  chk('El respaldo descubre colecciones raíz nuevas (zzzColeccionVieja) y otros documentos de inventarioApp (otra-barra)', Array.isArray(resp.raiz.zzzColeccionVieja) && resp.inventarioAppOtros.length === 1 && resp.inventarioAppOtros[0].__id === 'otra-barra');
  chk('★ El respaldo trae su huella SHA-256 y el conteo exacto (' + SEMBRADOS + ' documentos)', resp.__integridad && resp.__integridad.huella === huellaContenido(resp) && resp.__integridad.documentos === SEMBRADOS, JSON.stringify(resp.__integridad));
  const an = analizar(resp, { permitirEmulador: true });
  chk('verificar-respaldo confirma la integridad («verificada») y el total', an.resumen.integridad === 'verificada' && an.resumen.total === SEMBRADOS, an.resumen.integridad + ' ' + an.resumen.total);
  chk('Los tipos se serializan: Timestamp, GeoPoint, referencia y bytes', (() => { const d = resp.inventarioApp.datos; return d.actualizado.__tipo === 'timestamp' && d.ubicacion.__tipo === 'geopoint' && d.catalogoRef.__tipo === 'referencia' && d.catalogoRef.ruta === 'catalogo/productos' && d.firma.__tipo === 'bytes'; })());
  const dosVeces = spawnSync(process.execPath, [path.join(HERR, 'respaldo-firestore.js'), '--salida', dirResp], { encoding: 'utf8', env: ENV_EMU, timeout: 120000 });
  chk('Dos respaldos seguidos no se sobrescriben (cada uno su archivo)', dosVeces.status === 0 && fs.readdirSync(dirResp).filter(n => /\.json$/.test(n)).length === 2);

  // ═══ 2 · Revisar sin conectarse a nada ═══
  const rev = herr(['--respaldo', fJson], ENV_SIN_EMU);
  chk('★ Revisar NO necesita emulador ni credenciales: sale con 0 y muestra integridad verificada, total y secciones', rev.status === 0 && /Integridad: verificada/.test(rev.stdout) && new RegExp(SEMBRADOS + ' documentos en total').test(rev.stdout) && /recetario/.test(rev.stdout), rev.stdout.slice(-500) + rev.stderr);
  chk('Compatibilidad con el esquema actual: la colección que firestore.rules no declara (zzzColeccionVieja) se OMITE y se avisa', /zzzColeccionVieja/.test(rev.stdout) && /se OMITEN/.test(rev.stdout) && /A restaurar: 22 documentos · omitidos 1/.test(rev.stdout), (rev.stdout.match(/A restaurar[^\n]*/) || [''])[0]);
  chk('Revisar no escribe nada en disco (ni registro ni JSON)', !fs.existsSync(path.join(TMP, 'restauraciones')) && !fs.existsSync(REG));
  const ls = herr(['--listar', dirResp], ENV_SIN_EMU);
  chk('--listar muestra los respaldos disponibles con documentos e integridad', ls.status === 0 && (ls.stdout.match(/integridad verificada/g) || []).length === 2, ls.stdout);

  // ═══ 3 · Archivos alterados: nunca se restauran ═══
  const alterado = JSON.parse(JSON.stringify(resp)); alterado.inventarioApp.subcolecciones.compras.find(d => d.__id === 'c1').datos.total = 1;
  const fAlt = path.join(TMP, 'alterado.json'); fs.writeFileSync(fAlt, JSON.stringify(alterado));
  const rAlt = herr(['--respaldo', fAlt, '--simular']);
  chk('★ Un respaldo con UN valor alterado se rechaza por la huella (sale con 4) sin conectarse', rAlt.status === 4 && /huella SHA-256 del contenido NO coincide/.test(rAlt.stdout), rAlt.status + ' ' + rAlt.stdout.slice(-300));
  const ruta = JSON.parse(JSON.stringify(resp)); ruta.raiz.catalogo[0].__ruta = 'usuarios/u-admin'; ruta.__integridad.huella = huellaContenido(ruta);
  const fRuta = path.join(TMP, 'ruta.json'); fs.writeFileSync(fRuta, JSON.stringify(ruta));
  const rRuta = herr(['--respaldo', fRuta, '--simular']);
  chk('★ Un documento con ruta fabricada (catalogo → usuarios/u-admin) se rechaza aunque la huella se recalcule', rRuta.status === 4 && /Ruta que no corresponde/.test(rRuta.stdout), rRuta.stdout.slice(-300));
  const fNo = path.join(TMP, 'no.json'); fs.writeFileSync(fNo, '{"hola":1}');
  chk('Un archivo que no es respaldo sale con 2', herr(['--respaldo', fNo]).status === 2);

  // ═══ 4 · Respaldo CIFRADO (.gpg) descifrado en memoria ═══
  const gpgOk = spawnSync('gpg', ['--version'], { encoding: 'utf8' }).status === 0;
  if (gpgOk) {
    const fGpg = path.join(TMP, 'respaldo-2026-11-30T09-17-00.json.gpg'), PASS = 'contraseña-ficticia-de-prueba';
    const enc = spawnSync('gpg', ['--batch', '--yes', '--quiet', '--pinentry-mode', 'loopback', '--passphrase-fd', '0', '--symmetric', '--cipher-algo', 'AES256', '-o', fGpg, fJson], { input: PASS + '\n', encoding: 'utf8' });
    const antes = fs.readdirSync(TMP).sort().join();
    const rg = herr(['--respaldo', fGpg], Object.assign({}, ENV_SIN_EMU, { RESPALDO_PASSPHRASE: PASS }));
    chk('★ Un .gpg se descifra en memoria con RESPALDO_PASSPHRASE y su integridad se verifica', enc.status === 0 && rg.status === 0 && /Integridad: verificada/.test(rg.stdout), (enc.stderr || '') + rg.stdout.slice(-300) + rg.stderr);
    chk('Al descifrar no queda ningún JSON en claro en disco', fs.readdirSync(TMP).sort().join() === antes);
    const rMal = herr(['--respaldo', fGpg], Object.assign({}, ENV_SIN_EMU, { RESPALDO_PASSPHRASE: 'otra' }));
    chk('Contraseña equivocada: se detiene (sale con 4) y no se conecta', rMal.status === 4 && /no pudo descifrar/.test(rMal.stderr), rMal.status + ' ' + rMal.stderr.slice(-200));
    const b = fs.readFileSync(fGpg); b[Math.floor(b.length / 2)] ^= 0xff; const fDan = path.join(TMP, 'danado.json.gpg'); fs.writeFileSync(fDan, b);
    const rDan = herr(['--respaldo', fDan], Object.assign({}, ENV_SIN_EMU, { RESPALDO_PASSPHRASE: PASS }));
    chk('★ Un .gpg dañado (1 byte cambiado) se rechaza', rDan.status !== 0, 'salió ' + rDan.status);
  } else { sinVerificar++; chk('gpg no está instalado en esta máquina: la lectura de .gpg queda NO VERIFICADA aquí (la CI sí lo tiene)', true); }

  // ═══ 5 · Barreras de seguridad: producción y confirmación ═══
  const p1 = herr(['--respaldo', fJson, '--simular'], ENV_SIN_EMU);
  chk('★ Sin emulador y sin --permitir-produccion: se detiene (3) sin conectarse a nada', p1.status === 3 && /NO es el emulador/.test(p1.stderr), p1.status + p1.stderr);
  const p2 = herr(['--respaldo', fJson, '--simular', '--permitir-produccion'], ENV_SIN_EMU);
  chk('Con --permitir-produccion pero sin clave de cuenta de servicio: se detiene (3)', p2.status === 3 && /GOOGLE_APPLICATION_CREDENTIALS/.test(p2.stderr));
  const p3 = herr(['--respaldo', fJson, '--restaurar', '--modo', 'completo', '--permitir-produccion', '--confirmar', 'RESTAURAR gestor-de-inventarios-76c19 99'], Object.assign({}, ENV_SIN_EMU, { GOOGLE_APPLICATION_CREDENTIALS: path.join(TMP, 'no-existe.json') }));
  chk('★ Un respaldo del EMULADOR nunca se restaura en un proyecto real, ni con --confirmar (3)', p3.status === 3 && /respaldo del EMULADOR/.test(p3.stderr), p3.status + p3.stderr);
  chk('--restaurar sin --modo se detiene (3)', herr(['--respaldo', fJson, '--restaurar']).status === 3);

  // ═══ 6 · Daño controlado en el emulador ═══
  await B.delete();                                                         // el documento principal (sus subcolecciones siguen)
  await B.collection('inventories').doc('inv-2').delete();
  await B.collection('inventories').doc('inv-1').collection('snapshotChunks').doc('c0').delete();
  await db.collection('recetario').doc('recetas').delete();
  await db.collection('usuarios').doc('u-bar').delete();
  await B.collection('compras').doc('c1').update({ total: 1 });             // modificado
  await B.collection('stockAreas').doc('almacen').collection('productos').doc('p1').set({ cantidad: -4, unidad: 'botella' });
  await B.collection('compras').doc('c-nueva').set({ total: 7, nota: 'posterior al respaldo' });   // no está en el respaldo
  const danado = await estado();
  const nDanado = Object.keys(docsDe(danado)).length;

  // ═══ 7 · Simular: dice exactamente qué haría y no escribe ═══
  const sim = herr(['--respaldo', fJson, '--simular']);
  chk('★ Simular: 5 por crear · 2 distintos · 15 ya iguales', sim.status === 0 && /Plan: 5 por crear \(no existen\) · 2 distintos · 15 ya iguales/.test(sim.stdout), (sim.stdout.match(/Plan:[^\n]*/) || [sim.stdout.slice(-300) + sim.stderr])[0]);
  chk('Simular nombra los documentos distintos (c1 y p1)', /distinto: inventarioApp\/barra-principal\/compras\/c1/.test(sim.stdout) && /distinto: inventarioApp\/barra-principal\/stockAreas\/almacen\/productos\/p1/.test(sim.stdout));
  chk('★ Simular no escribió nada (el destino quedó idéntico)', huellaContenido(await estado()) === huellaContenido(danado));

  // ═══ 8 · Sin confirmación exacta no se escribe ═══
  const nc = herr(['--respaldo', fJson, '--restaurar', '--modo', 'faltantes', '--registro', REG]);
  const mal = herr(['--respaldo', fJson, '--restaurar', '--modo', 'faltantes', '--registro', REG, '--confirmar', 'restaurar']);
  chk('★ --restaurar sin confirmación, o con una frase que no es exacta: se detiene (3) y no escribe nada', nc.status === 3 && mal.status === 3 && huellaContenido(await estado()) === huellaContenido(danado), nc.status + '/' + mal.status);
  chk('La cancelación queda registrada', registros().filter(x => /cancelada/.test(x.resultado)).length === 2);

  // ═══ 9 · Modo faltantes: crea lo que falta, NO toca lo que existe ═══
  const f1 = herr(['--respaldo', fJson, '--restaurar', '--modo', 'faltantes', '--registro', REG, '--confirmar', FRASE]);
  const tras1 = docsDe(await estado()), orig = docsDe(resp);
  const r1 = registros().pop();
  chk('★ Faltantes: sale con 0, crea los 5 que faltaban y verifica 20/20 idénticos', f1.status === 0 && r1.escritos.creados === 5 && r1.escritos.sobrescritos === 0 && r1.verificacion.identicos === 20 && r1.resultado === 'completada y verificada', f1.stdout.slice(-400) + f1.stderr + JSON.stringify(r1 && r1.escritos));
  chk('Faltantes recuperó recetario, inv-2, el chunk c0, u-bar y el documento principal', ['recetario/recetas', 'inventarioApp/barra-principal/inventories/inv-2', 'inventarioApp/barra-principal/inventories/inv-1/snapshotChunks/c0', 'usuarios/u-bar', 'inventarioApp/barra-principal'].every(k => tras1[k] === orig[k]));
  chk('★ Faltantes NO sobrescribió lo modificado (c1 sigue en 1, p1 en -4) ni tocó lo posterior (c-nueva)', JSON.parse(tras1['inventarioApp/barra-principal/compras/c1']).total === 1 && JSON.parse(tras1['inventarioApp/barra-principal/stockAreas/almacen/productos/p1']).cantidad === -4 && !!tras1['inventarioApp/barra-principal/compras/c-nueva']);
  chk('★ Antes de escribir sacó un respaldo previo del destino (con c1 = 1), para poder deshacer', r1.respaldoPrevio && fs.existsSync(r1.respaldoPrevio.archivo) && r1.respaldoPrevio.documentos === nDanado && JSON.parse(fs.readFileSync(r1.respaldoPrevio.archivo, 'utf8')).inventarioApp.subcolecciones.compras.find(d => d.__id === 'c1').datos.total === 1);
  chk('El registro guarda fecha, destino, huella del respaldo, modo, plan y resultado', r1.inicio && r1.fin && r1.destino.tipo === 'emulador' && r1.respaldo.huella === resp.__integridad.huella && r1.modo === 'faltantes' && r1.plan.crear === 5);

  // ═══ 10 · Tipos de Firestore restaurados con su tipo ═══
  const principal = (await B.get()).data();
  chk('★ El documento principal vuelve con sus TIPOS: Timestamp (ms exactos), GeoPoint, referencia, bytes, null, mapas y listas vacías', principal.actualizado instanceof Timestamp && principal.actualizado.toDate().toISOString() === '2026-11-20T15:30:45.123Z' && principal.ubicacion instanceof GeoPoint && principal.ubicacion.latitude === 25.6866 && principal.catalogoRef.path === 'catalogo/productos' && Buffer.isBuffer(principal.firma) && principal.firma.toString() === 'ficticio-ñ' && principal.nulo === null && principal.negativo === -0.5 && JSON.stringify(principal.vacio) === '{}' && Array.isArray(principal.lista));

  // ═══ 11 · Modo completo: además sobrescribe lo distinto; nunca borra ═══
  const f2 = herr(['--respaldo', fJson, '--restaurar', '--modo', 'completo', '--registro', REG, '--confirmar', FRASE]);
  const tras2 = docsDe(await estado()); const r2 = registros().pop();
  chk('★ Completo: sale con 0, sobrescribe los 2 distintos y verifica 22/22 idénticos', f2.status === 0 && r2.escritos.sobrescritos === 2 && r2.escritos.creados === 0 && r2.verificacion.identicos === 22, f2.stdout.slice(-300) + f2.stderr);
  const noOmitidos = Object.keys(orig).filter(k => !/^zzzColeccionVieja\//.test(k));
  chk('★ Tras completo, los 22 documentos del respaldo son IDÉNTICOS en el destino', noOmitidos.length === 22 && noOmitidos.every(k => tras2[k] === orig[k]), noOmitidos.filter(k => tras2[k] !== orig[k]).join());
  chk('★ Nunca borra: el documento posterior al respaldo (c-nueva) sigue ahí', !!tras2['inventarioApp/barra-principal/compras/c-nueva']);
  const f3 = herr(['--respaldo', fJson, '--restaurar', '--modo', 'completo', '--registro', REG, '--confirmar', FRASE]);
  chk('Repetir la restauración no escribe nada (todo ya coincide)', f3.status === 0 && /No hay nada que escribir/.test(f3.stdout));

  // ═══ 12 · --solo: recuperar UN inventario sin tocar nada más ═══
  await B.collection('inventories').doc('inv-3').delete(); await B.collection('compras').doc('c2').delete();
  const f4 = herr(['--respaldo', fJson, '--restaurar', '--modo', 'faltantes', '--solo', 'inventarioApp/barra-principal/inventories/inv-3', '--registro', REG, '--confirmar', FRASE]);
  const tras4 = docsDe(await estado());
  chk('★ --solo recupera solo inv-3 (1 creado) y deja c2 sin restaurar', f4.status === 0 && tras4['inventarioApp/barra-principal/inventories/inv-3'] === orig['inventarioApp/barra-principal/inventories/inv-3'] && !tras4['inventarioApp/barra-principal/compras/c2'] && registros().pop().escritos.creados === 1, f4.stdout.slice(-300));

  // ═══ 13 · Simulacro de desastre: se pierde TODO y se recupera desde el respaldo ═══
  await vaciarEmulador();
  const vacio = Object.keys(docsDe(await estado())).length;
  const f5 = herr(['--respaldo', fJson, '--restaurar', '--modo', 'faltantes', '--registro', REG, '--confirmar', FRASE]);
  const tras5 = docsDe(await estado()); const r5 = registros().pop();
  chk('★ DESASTRE: con el destino vacío (0 documentos), la restauración recrea los 22 y los verifica 22/22 idénticos', vacio === 0 && f5.status === 0 && r5.escritos.creados === 22 && r5.verificacion.identicos === 22 && noOmitidos.every(k => tras5[k] === orig[k]), vacio + ' ' + f5.stdout.slice(-300) + f5.stderr);
  const final = await estado();
  chk('★ Tras el desastre, un respaldo nuevo del destino da el mismo contenido que el original (salvo la colección obsoleta omitida)', (() => { const a = docsDe(final); return Object.keys(a).length === 22 && Object.keys(a).every(k => a[k] === orig[k]); })());
  fin();
})().catch(e => { chk('La prueba terminó sin excepciones', false, e && e.stack); fin(); });

function fin() {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  const fallos = C.filter(c => !c.ok);
  C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + ' ' + c.n + (c.ok ? '' : '  ←  ' + String(c.d).slice(0, 600))));
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - fallos.length) + ' pasaron · ' + fallos.length + ' fallaron' + (sinVerificar ? ' · ' + sinVerificar + ' sin verificar' : '') + '\n');
  process.exit(fallos.length ? 1 : (sinVerificar ? 3 : 0));
}
