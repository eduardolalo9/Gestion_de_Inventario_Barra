// v5.66 — Recetas duplicadas: comprobaciones estáticas del arreglo (dónde se unifica, con qué criterio y qué NO hace).
const fs = require('fs'), path = require('path');
const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const rec = R('js/91-recetario.js'), roles = R('js/50-roles-permisos.js'), imp = R('js/92-recetario-importar.js');
const idb = R('js/30-indexeddb.js'), fsj = R('js/40-firestore.js'), per = R('js/20-persistencia.js'), sw = R('sw.js'), html = R('index.html');
const LLAMADA = /_consolidarRecetasDuplicadas\(recetas, '([^']+)'\)/g;
const origenes = (s) => [...s.matchAll(LLAMADA)].map(m => m[1]);

const ini = rec.indexOf('function _consolidarRecetasDuplicadas('), fin = rec.indexOf('window._consolidarRecetasDuplicadas', ini);
const cuerpo = rec.slice(ini, fin);
chk('Existe _consolidarRecetasDuplicadas y se publica en window', ini > 0 && fin > ini);
chk('★ La identidad es el PV (código), nunca el nombre', /function _recetaClavePV\(r\)/.test(rec) && /_recetaClavePV\(r\)/.test(cuerpo) && !/nombre/.test(cuerpo.replace(/\/\/.*$/gm, '')));
chk('★ Solo se retiran copias con la MISMA firma (nombre, categoría, activa, ingredientes con cantidad y unidad, método, cristalería, hielo, decoración)',
  /function _recetaFirma\(r\)/.test(rec) && /productoId[\s\S]{0,80}cantidad[\s\S]{0,80}uom/.test(rec) && /metodo[\s\S]{0,60}cristaleria[\s\S]{0,60}hielo[\s\S]{0,60}decoracion/.test(rec) && /porFirma/.test(cuerpo));
chk('Mismo PV con contenido distinto: se cuenta como conflicto y no se retira', /if \(porFirma\.size > 1\) conflictos\+\+/.test(cuerpo));
chk('Se conserva la más antigua (criterio igual en todos los dispositivos)', /function _recetaMasAntigua/.test(rec) && /reduce\(_recetaMasAntigua\)/.test(cuerpo));
chk('Las copias retiradas se guardan completas en IndexedDB (recetasRetiradas), agregando sin reemplazar', /_idbSet\('recetasRetiradas'/.test(rec) && /ya\.has\(e\.receta\.id\)/.test(rec));
chk('Modifica el mismo arreglo (no deja referencias viejas con copias)', /lista\.length = 0;\s*Array\.prototype\.push\.apply\(lista, quedan\)/.test(cuerpo));

chk('★ Se aplica al cargar de IndexedDB (arranque y relleno v5.63)', origenes(idb).filter(o => o === 'IndexedDB').length === 2, JSON.stringify(origenes(idb)));
chk('★ Se aplica al cargar de localStorage', origenes(fsj).includes('localStorage'));
chk('Se aplica al restaurar un respaldo', origenes(per).includes('respaldo'));
chk('★ Se aplica DESPUÉS de unir con la nube', /_mergeArrayByIdPreferCloud\(recetas, data\.recetas\);[\s\S]{0,200}_consolidarRecetasDuplicadas\(recetas, 'nube'\)/.test(roles));
chk('★ Publicar unifica ANTES de subir y recuerda la versión propia', /async function publicarRecetarioFirestore\(\)[\s\S]{0,300}_consolidarRecetasDuplicadas\(recetas, 'publicar'\)[\s\S]{0,700}inventarioApp_recetarioVersion', String\(version\)/.test(roles));
chk('Importar unifica al confirmar', origenes(imp).includes('importar'));
chk('★ Causa: no se importa antes de recibir el recetario de la nube (al abrir el archivo y al confirmar)',
  (imp.match(/_recetarioNubeLista\(\)/g) || []).length === 3 /* abrir, confirmar y (v5.70) exportar */ && /_recetarioNubeRecibida = true;/.test(roles) && /window\._recetarioNubeLista = function\(\) \{ return !_db \|\| _recetarioNubeRecibida; \}/.test(roles));
chk('El importador sigue emparejando por PV y por nombre solo si es inequívoco', /candidatas\.length === 1/.test(imp));

const nuevo = [cuerpo, rec.slice(rec.indexOf('function _guardarRecetasRetiradas'), rec.indexOf('// ── Navegación de la pestaña'))].join('\n');
chk('★ Nada destructivo: sin borrar documentos de Firestore, sin localStorage.clear(), sin deleteDatabase', !/\.delete\(\)|localStorage\.clear|deleteDatabase|removeItem\('inventarioApp_recetas'\)/.test(nuevo));
chk('Recibir de la nube nunca escribe en la nube (la corrección llega cuando alguien publica)', !/_aplicarSnapshotRecetario[\s\S]{0,2500}publicarRecetarioFirestore\(\)/.test(roles.slice(roles.indexOf('function _aplicarSnapshotRecetario'), roles.indexOf('function subscribeRecetarioUsuario'))));
chk('Aviso para quien edita: copias unificadas pendientes de publicar y PV en conflicto', /function _recetarioAvisoDuplicados\(\)/.test(rec) && /if \(puedeEditar\) html \+= _recetarioAvisoDuplicados\(\)/.test(rec) && /removeItem\('inventarioApp_recetasUnificadas'\)/.test(roles));

const ver = (sw.match(/const APP_VERSION = '([\d.]+)'/) || [])[1];
const vs = [...new Set([...html.matchAll(/\?v=([\d.]+)/g)].map(m => m[1]))];
chk('Versión 5.66 o posterior en sw.js, igual en todos los ?v= de index.html', parseFloat(ver) >= 5.66 && vs.length === 1 && vs[0] === ver, ver + ' ' + vs.join(','));

const fallos = C.filter(c => !c.ok);
C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + ' ' + c.n + (c.ok ? '' : '  ←  ' + c.d)));
console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - fallos.length) + ' pasaron · ' + fallos.length + ' fallaron\n');
process.exit(fallos.length ? 1 : 0);
