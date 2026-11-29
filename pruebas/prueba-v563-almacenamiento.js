// v5.63 — Almacenamiento local (estática): medida real, copia duplicada quitada solo tras verificar, sin borrados masivos.
//   node pruebas/prueba-v563-almacenamiento.js        (lo dinámico está en prueba-v563-almacenamiento-navegador.js)
const fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..');
const leer = (r) => fs.readFileSync(path.join(RAIZ, r), 'utf8');
const sinCom = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const app = fs.readdirSync(path.join(RAIZ, 'js')).filter(f => /^\d\d-.*\.js$/.test(f)).map(f => ({ f, s: sinCom(leer('js/' + f)) }));
const idb = leer('js/30-indexeddb.js'), pers = leer('js/20-persistencia.js'), arr = leer('js/60-arranque.js');

chk('★ Ningún módulo de la app llama a localStorage.clear()', app.every(x => !/localStorage\.clear\s*\(/.test(x.s)), app.filter(x => /localStorage\.clear\s*\(/.test(x.s)).map(x => x.f).join());
chk('★ Ningún módulo de la app borra una base IndexedDB completa (deleteDatabase)', app.every(x => !/deleteDatabase\s*\(/.test(x.s)));
chk('El límite usado es el real de localStorage: 5,242,880 caracteres (5 × 1024 × 1024)', /const LS_CAPACIDAD_CARACTERES = 5 \* 1024 \* 1024;/.test(idb));
chk('★ El aviso mide caracteres contra ese límite y avisa al 80 % real (no 2 bytes/carácter contra 5 MB)', /estimateStorageChars\(\)[\s\S]{0,200}LS_CAPACIDAD_CARACTERES \* LS_AVISO_FRACCION/.test(idb) && !/Math\.round\(used \/ \(5\*1024\*1024\) \* 100\)/.test(idb));
const fv = idb.slice(idb.indexOf('function _verificarMovidas'), idb.indexOf('async function _rellenarMovidasDesdeIDB'));
chk('★ La copia de localStorage se quita SOLO si el valor leído de IndexedDB es idéntico (texto JSON) al de memoria', /JSON\.stringify\(enIdb\) === texto/.test(fv) && fv.indexOf('removeItem') > fv.indexOf('JSON.stringify(enIdb) === texto'));
chk('★ Sin IndexedDB, una verificación anterior no vale y la copia se vuelve a escribir', /let ok = !!_idb && _textoVerificado\[k\] === texto;/.test(fv) && /localStorage\.setItem\('inventarioApp_' \+ k, texto\)/.test(fv));
chk('Solo se aligeran colecciones que viven en IndexedDB y en la nube (recetas, compras, movimientos, ventas)', /const LS_SOLO_IDB = \['recetas', 'compras', 'movimientos', 'ventas', 'ventasPeriodos'\];/.test(idb));
chk('★ Conteos, catálogo, cola de pendientes y ciclo siguen escribiéndose en localStorage', ['inventarioApp_myAuditoriaConteo', 'inventarioApp_products', 'inventarioApp_cicloEstado'].every(k => idb.indexOf("['" + k + "'") !== -1) && LS_SOLO_IDB_OK(idb));
function LS_SOLO_IDB_OK(s) { const m = s.match(/const LS_SOLO_IDB = \[([^\]]*)\]/); return m && !/conteo|products|syncQueue|ciclo/i.test(m[1]); }
const iLoad1 = arr.indexOf('loadFromLocalStorage();'), iFill1 = arr.indexOf('await _rellenarMovidasDesdeIDB(idbData);'), iSave1 = arr.indexOf('_idbSaveAll();', iLoad1);
chk('★ Arranque: lo que no está en localStorage se toma de IndexedDB ANTES del _idbSaveAll() de arranque', iFill1 > iLoad1 && iFill1 < iSave1 && /await _rellenarMovidasDesdeIDB\(null\)/.test(arr));
chk('★ Respaldos internos: el completo va a IndexedDB y en localStorage solo si cabe sin que la rotación lo borre', /_idbGuardarRespaldo\(key, snapshot, MAX_BACKUPS\)/.test(pers) && /\(key\.length \+ texto\.length\) \* 2 <= MAX_BACKUPS_BYTES/.test(pers));
chk('restaurarBackup lee de IndexedDB si el respaldo no está en localStorage', /_idbLeerRespaldo\(key\)\.then/.test(pers));
const sw = leer('sw.js');
chk('El Service Worker borra al activarse solo las cachés que no son la de su versión (no toca localStorage ni IndexedDB)', /\.filter\(function\(name\) \{ return name !== CACHE_NAME; \}\)/.test(sw) && !/localStorage|indexedDB\.deleteDatabase/.test(sinCom(sw)));
const html = leer('index.html');
chk('Pantalla «Almacenamiento» en Más → Sistema, solo lectura', /onclick="sbClose\(\); abrirAlmacenamiento\(\)"/.test(html) && /id="almOverlay"/.test(html) && /Solo lectura/.test(html.slice(html.indexOf('id="almOverlay"'), html.indexOf('id="almOverlay"') + 600)));

const fallos = C.filter(c => !c.ok);
C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + ' ' + c.n + (c.ok ? '' : '  ←  ' + c.d)));
console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - fallos.length) + ' pasaron · ' + fallos.length + ' fallaron\n');
process.exit(fallos.length ? 1 : 0);
