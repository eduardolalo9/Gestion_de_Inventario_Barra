// v5.62 — Respaldo semanal (rama, aviso, integridad, Drive sin sobrescribir) y herramienta de restauración, sin emulador.
//   node pruebas/prueba-v562-respaldos.js
// La restauración de punta a punta contra Firestore está en prueba-v562-restaurar-integracion.js (emulador).
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process');
const RAIZ = path.join(__dirname, '..');
const leer = (r) => fs.readFileSync(path.join(RAIZ, r), 'utf8');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const wf = leer('.github/workflows/respaldo.yml');
const R = require('../herramientas/restaurar-firestore');
const { huellaContenido, analizar } = require('../herramientas/verificar-respaldo');
const resp = leer('herramientas/respaldo-firestore.js');

// ═══ 1 · Workflow ═══
let Y = null; try { Y = require('yaml').parse(wf); } catch (e) { chk('El workflow es YAML válido', false, e.message); }
if (Y) {
  const pasos = Y.jobs.respaldo.steps.map(s => s.name);
  chk('El workflow es YAML válido y conserva el cron de los lunes', Y.on.schedule[0].cron === '17 9 * * 1');
  chk('Permisos mínimos: contents read + issues write (nada más)', JSON.stringify(Y.permissions) === JSON.stringify({ contents: 'read', issues: 'write' }));
  chk('★ Registra al inicio fecha y hora (UTC y Monterrey), rama y commit en el resumen', /Inicio: \$\(date -u/.test(wf) && /America\/Monterrey/.test(wf) && /Rama: \$\{\{ github\.ref_name \}\}/.test(wf) && pasos[0] === 'Registrar inicio, rama y commit');
  chk('★ Avisa si el programado no corre en produccion', /github\.event_name \}\}" = "schedule" \] && \[ "\$\{\{ github\.ref_name \}\}" != "produccion" \]/.test(wf));
  const iAv = pasos.indexOf('Avisar del fallo (issue «Falló el respaldo de Firestore»)'), av = Y.jobs.respaldo.steps[iAv];
  chk('★ Si falla, abre o comenta un issue que menciona al dueño (correo de GitHub)', av && av.if === 'failure()' && /@\$\{\{ github\.repository_owner \}\}/.test(av.run) && /gh issue create/.test(av.run) && /gh issue comment/.test(av.run));
  const ce = Y.jobs.respaldo.steps.find(s => /Cerrar el aviso/.test(s.name));
  chk('Si sale bien, cierra el aviso de fallo anterior', ce && ce.if === 'success()' && /gh issue close/.test(ce.run));
  const sim = Y.jobs.respaldo.steps.find(s => /Prueba del aviso/.test(s.name));
  chk('★ La prueba del aviso (simular_fallo) solo a mano y falla ANTES de descargar el código o leer Firestore', Y.on.workflow_dispatch.inputs.simular_fallo.default === false && sim && /workflow_dispatch/.test(sim.if) && pasos.indexOf(sim.name) < pasos.indexOf('Descargar el código') && pasos.indexOf(sim.name) < pasos.indexOf('Generar el respaldo'));
  const cif = Y.jobs.respaldo.steps.find(s => /^Cifrar/.test(s.name)).run;
  chk('★ Ida y vuelta: descifra el .gpg y compara su SHA-256 con el JSON original ANTES de borrar el claro', /claro=\$\(sha256sum "\$f"/.test(cif) && /vuelta=\$\(gpg --batch --quiet --passphrase "\$PASSPHRASE" --decrypt "\$f\.gpg" \| sha256sum/.test(cif) && cif.indexOf('vuelta=') < cif.indexOf('rm -f "$f"') && /\[ "\$claro" != "\$vuelta" \][^\n]*exit 1/.test(cif));
  chk('El resumen guarda documentos, colecciones, huella y SHA-256 de cada .gpg', /__integridad/.test(cif) && /SHA-256 del \.gpg/.test(cif));
  const dr = Y.jobs.respaldo.steps.find(s => /Google Drive/.test(s.name)).run;
  chk('★ Drive: --immutable (nunca reemplaza un respaldo ya copiado) y verificación por MD5 además del tamaño', /--include '\*\.gpg' --immutable/.test(dr) && /check respaldos\/ "\$DESTINO" --one-way --include "\$n"/.test(dr) && /remoto_size/.test(dr));
  chk('Al final siempre registra fin y resultado', Y.jobs.respaldo.steps.some(s => s.name === 'Resultado' && s.if === 'always()' && /job\.status/.test(s.run)));
}

// ═══ 2 · Script de respaldo ═══
chk('★ El respaldo copia «recetario» (antes se omitía)', /COLECCIONES_RAIZ = \['usuarios', 'roles', 'catalogo', 'recetario'\]/.test(resp));
chk('Descubre cualquier otra colección raíz y otros documentos de inventarioApp', /db\.listCollections\(\)/.test(resp) && /inventarioAppOtros/.test(resp));
chk('Escribe la huella de integridad y nunca sobrescribe un archivo (flag wx)', /__integridad = \{ algoritmo: 'sha256'/.test(resp) && /flag: 'wx'/.test(resp));
chk('Se puede usar como módulo sin ejecutarse (require.main)', /if \(require\.main === module\)/.test(resp) && typeof require('../herramientas/respaldo-firestore').generarRespaldo === 'function');

// ═══ 3 · Herramienta de restauración (funciones puras) ═══
const esq = R.coleccionesDelEsquema();
chk('El esquema actual se lee de firestore.rules (incluye recetario, inventories, stockAreas/productos, snapshotChunks)', esq && ['recetario', 'inventories', 'stockAreas', 'productos', 'snapshotChunks', 'usuarios'].every(c => esq.has(c)) && !esq.has('databases'));
const nodo = (ruta, datos, subs) => ({ __id: ruta.split('/').pop(), __ruta: ruta, __existe: datos !== null, datos, subcolecciones: subs || {} });
const P = 'inventarioApp/barra-principal';
const base = () => { const r = { __version: 1, __generado: new Date().toISOString(), __proyecto: 'demo', __emulador: true, __docPrincipal: 'barra-principal',
  inventarioApp: nodo(P, { a: 1 }, { compras: [nodo(P + '/compras/c1', { t: 1 })], inventories: [nodo(P + '/inventories/i1', { e: 'X' }, { snapshotChunks: [nodo(P + '/inventories/i1/snapshotChunks/k0', { p: 0 })] })] }),
  inventarioAppOtros: [], raiz: { usuarios: [nodo('usuarios/u1', { role: 'admin' })], recetario: [nodo('recetario/recetas', { r: [] })] } };
  r.__integridad = { algoritmo: 'sha256', huella: huellaContenido(r), documentos: 6, colecciones: 0 }; return r; };
const ok = R.revisar(base(), { esquema: esq });
chk('★ Un respaldo correcto: revisión ok, 6 documentos a restaurar, integridad verificada', ok.ok && ok.docs.length === 6 && ok.resumen.integridad === 'verificada', JSON.stringify(ok.bloqueos));
const t1 = base(); t1.raiz.usuarios[0].datos.role = 'bartender';
chk('★ Un valor alterado sin actualizar la huella BLOQUEA la restauración', !R.revisar(t1, { esquema: esq }).ok && R.revisar(t1, { esquema: esq }).bloqueos.some(b => /huella/.test(b)));
const t2 = base(); t2.inventarioApp.subcolecciones.compras[0].__ruta = 'usuarios/hack'; t2.__integridad.huella = huellaContenido(t2);
chk('★ Una ruta fabricada BLOQUEA aunque la huella se recalcule', R.revisar(t2, { esquema: esq }).bloqueos.some(b => /Ruta que no corresponde/.test(b)));
const t3 = base(); t3.raiz['../x'] = []; t3.__integridad.huella = huellaContenido(t3);
const t4 = base(); t4.inventarioApp.subcolecciones.compras.push(nodo(P + '/compras/c1', { t: 2 })); t4.__integridad.huella = huellaContenido(t4); t4.__integridad.documentos = 7;
chk('Nombres inválidos y documentos repetidos BLOQUEAN', R.revisar(t3, { esquema: esq }).bloqueos.some(b => /inválido/.test(b)) && R.revisar(t4, { esquema: esq }).bloqueos.some(b => /repetido/.test(b)));
const t5 = base(); t5.__version = 9;
chk('Una versión de respaldo desconocida BLOQUEA', R.revisar(t5, { esquema: esq }).bloqueos.some(b => /Versión/.test(b)));
const viejo = base(); delete viejo.__integridad; delete viejo.raiz.recetario;
const rv = R.revisar(viejo, { esquema: esq });
chk('Un respaldo anterior a v5.62 (sin huella ni recetario) se puede restaurar, con avisos', rv.ok && rv.avisos.some(a => /sin huella/.test(a)) && rv.avisos.some(a => /recetario/.test(a)));
const so = R.revisar(base(), { esquema: esq, solo: P + '/inventories/i1' });
chk('--solo limita a esa ruta y lo que cuelga de ella (i1 + su chunk)', so.ok && so.docs.length === 2 && so.docs.every(d => d.ruta.indexOf(P + '/inventories/i1') === 0));
chk('--solo sin coincidencias BLOQUEA (no restaura «nada» en silencio)', !R.revisar(base(), { esquema: esq, solo: 'no/existe' }).ok);
const des = base(); des.raiz.zzz = [nodo('zzz/a', { x: 1 })]; des.__integridad.huella = huellaContenido(des); des.__integridad.documentos = 7;
const rd = R.revisar(des, { esquema: esq }), rdi = R.revisar(des, { esquema: esq, incluirDesconocidas: true });
chk('Colecciones que firestore.rules no declara: se omiten por defecto y se incluyen con --incluir-desconocidas', rd.ok && rd.docs.length === 6 && rd.omitidos.length === 1 && rdi.docs.length === 7);
class TS { constructor(d) { this.d = d; } static fromDate(d) { return new TS(d); } } class GP { constructor(a, b) { this.a = a; this.b = b; } }
const tipos = { Timestamp: TS, GeoPoint: GP, doc: (r) => ({ ref: r }) };
const ds = R.deserializar({ f: { __tipo: 'timestamp', valor: '2026-01-02T03:04:05.006Z' }, g: { __tipo: 'geopoint', lat: 1, lng: 2 }, r: { __tipo: 'referencia', ruta: 'a/b' }, b: { __tipo: 'bytes', base64: Buffer.from('ñ').toString('base64') }, n: null, l: [{ __tipo: 'timestamp', valor: '2026-01-01T00:00:00.000Z' }], m: { __tipo: 'otro', x: 1 } }, tipos);
chk('★ deserializar devuelve los tipos de Firestore (Timestamp, GeoPoint, referencia, bytes) también dentro de listas', ds.f instanceof TS && ds.f.d.toISOString() === '2026-01-02T03:04:05.006Z' && ds.g instanceof GP && ds.r.ref === 'a/b' && Buffer.isBuffer(ds.b) && ds.b.toString() === 'ñ' && ds.n === null && ds.l[0] instanceof TS && ds.m.__tipo === 'otro');
let fechaMala = false; try { R.deserializar({ __tipo: 'timestamp', valor: 'no-es-fecha' }, tipos); } catch (e) { fechaMala = /Fecha inválida/.test(e.message); }
chk('Una fecha inválida en el respaldo es un error (no se escribe basura)', fechaMala);
chk('canonico() no depende del orden de las claves', R.canonico({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: null } }) === R.canonico({ a: { c: null, d: [1, { x: 1, y: 2 }] }, b: 1 }));

// ═══ 4 · Barreras de la línea de comandos (sin emulador ni credenciales) ═══
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'v562-loc-'));
const f = path.join(TMP, 'respaldo-2026-11-28T10-00-00.json'); fs.writeFileSync(f, JSON.stringify(base()));
const env = Object.assign({}, process.env); delete env.FIRESTORE_EMULATOR_HOST; delete env.GOOGLE_APPLICATION_CREDENTIALS;
const run = (a, e) => spawnSync(process.execPath, [path.join(RAIZ, 'herramientas', 'restaurar-firestore.js')].concat(a), { encoding: 'utf8', env: e || env, cwd: TMP });
const r0 = run(['--respaldo', f]);
chk('Revisar sale con 0 sin conexión y dice «Integridad: verificada»', r0.status === 0 && /Integridad: verificada/.test(r0.stdout), r0.stdout + r0.stderr);
const r1 = run(['--respaldo', f, '--restaurar', '--modo', 'faltantes', '--confirmar', 'RESTAURAR demo']);
chk('★ --restaurar sin emulador ni --permitir-produccion: se detiene (3) sin conectarse', r1.status === 3 && /NO es el emulador/.test(r1.stderr));
const r2 = run(['--respaldo', f, '--restaurar']);
chk('--restaurar sin --modo: se detiene (3)', r2.status === 3);
const r3 = run(['--respaldo', f, '--simular', '--restaurar', '--modo', 'completo']);
chk('--simular y --restaurar juntos: no se acepta', r3.status === 2);
const r4 = run(['--listar', TMP]);
chk('--listar encuentra el respaldo', r4.status === 0 && /respaldo-2026-11-28T10-00-00\.json/.test(r4.stdout));
const r5 = run(['--respaldo', f, '--json']);
let j5 = null; try { j5 = JSON.parse(r5.stdout); } catch (e) {}
chk('--json da la revisión en JSON (ok, resumen, sha256 del archivo)', j5 && j5.ok === true && /^[0-9a-f]{64}$/.test(j5.sha256Archivo));
chk('Revisar no deja archivos en disco', fs.readdirSync(TMP).length === 1);
fs.rmSync(TMP, { recursive: true, force: true });
const src = leer('herramientas/restaurar-firestore.js');
chk('★ No existe ningún modo de borrado: la herramienta nunca llama a delete()', !/\.delete\(/.test(src) && !/recursiveDelete/.test(src));
chk('★ Producción exige escribir la frase a mano en una terminal (--confirmar no vale) y saca un respaldo previo antes de escribir', /--confirmar no se acepta para un proyecto real/.test(src) && /process\.stdin\.isTTY/.test(src) && src.indexOf('Respaldo previo del destino') < src.indexOf('Escritura y verificación'));
chk('La contraseña del .gpg nunca va en la línea de comandos (variable de entorno o gpg la pide)', /--passphrase-fd', '0'/.test(src) && !/'--passphrase', /.test(src));

// ═══ 5 · Documentación y CI ═══
const guia = leer('herramientas/restaurar.md'), pkg = JSON.parse(leer('package.json'));
chk('La guía de recuperación explica revisar → emulador → producción, el respaldo previo y lo que NO hace (Auth)', /Revisar/.test(guia) && /emulador/.test(guia) && /antes-de-restaurar/.test(guia) && /Firebase Auth/.test(guia));
chk('★ La prueba de restauración contra el emulador corre en la CI (test:integracion) y por separado (test:restaurar)', /prueba-v562-restaurar-integracion\.js/.test(pkg.scripts['test:integracion']) && /prueba-v562-restaurar-integracion\.js/.test(pkg.scripts['test:restaurar']));
chk('La guía de Drive incluye permisos mínimos, dónde crear el secreto y cómo comprobarlo', (() => { const g = leer('herramientas/respaldo-externo.md'); return /drive\.file/.test(g) && /Settings → Secrets and variables → Actions/.test(g) && /MD5 igual/.test(g) && /--immutable/.test(g); })());

const fallos = C.filter(c => !c.ok);
C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + ' ' + c.n + (c.ok ? '' : '  ←  ' + String(c.d).slice(0, 400))));
console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - fallos.length) + ' pasaron · ' + fallos.length + ' fallaron\n');
process.exit(fallos.length ? 1 : 0);
