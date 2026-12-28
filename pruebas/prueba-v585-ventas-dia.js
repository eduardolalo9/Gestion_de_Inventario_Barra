// v5.85/v5.88 — Ventas por día (estática): lo que NO necesita navegador ni emulador.
//   node pruebas/prueba-v585-ventas-dia.js
// El comportamiento real está en prueba-v585-ventas-dia-navegador.js y las reglas en run-rules-tests.js (VEN-11…16).
'use strict';
const fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..');
const leer = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d === undefined ? '' : String(d).slice(0, 300) });
const ventas = leer('js/93-ventas.js'), pap = leer('js/53-papelera.js'), reglas = leer('firestore.rules'), rolesJs = leer('js/50-roles-permisos.js'),
      sw = leer('sw.js'), idx = leer('index.html'), pkg = leer('package.json'), ign = leer('.gitignore'),
      locales = leer('pruebas/todas-locales.js'), nav = leer('pruebas/todas-navegador.js');

// ── Opción B: la herramienta de descarga de Parrot NO viaja en esta versión ──
chk('★ No existe herramientas/parrot-ventas/ (opción B)', !fs.existsSync(path.join(RAIZ, 'herramientas', 'parrot-ventas')));
chk('No quedan pruebas ni simulador de la herramienta Parrot', !fs.readdirSync(path.join(RAIZ, 'pruebas')).some(f => /parrot/i.test(f)));
chk('package.json, .gitignore y los runners no mencionan la herramienta Parrot', ![pkg, ign, locales, nav].some(s => /parrot-ventas|parrot:ventas|test:parrot|_parrot-simulado/i.test(s)));

// ── Punto 1: un solo día, ayer, nunca hoy ──
chk('★ Existe validarDiaVentas y bloquea hoy y el futuro (dia >= hoy)', /function validarDiaVentas/.test(ventas) && /dia >= hoy/.test(ventas));
chk('★ La vista previa y el guardado usan validarDiaVentas (no el rango)', /validarDiaVentas\(parsed\.periodo\.inicio, \[\]\)/.test(ventas) && !/validarPeriodoVentas\(parsed\.periodo/.test(ventas));
chk('El día propuesto es ayer (periodoVentasPorDefecto)', /return \{ inicio: ayer, fin: ayer \};/.test(ventas));
chk('Se quitó «Fecha fin», «Un solo día» y _ventasCambiarPeriodo', !/ventasFechaFin|_ventasUnSoloDia|_ventasCambiarPeriodo|Fecha fin</.test(ventas));
chk('validarPeriodoVentas (rango) se conserva para los documentos ya cargados y la prueba de FASE 14', /function validarPeriodoVentas/.test(ventas));
chk('El prellenado por nombre solo acepta UN día (un rango distinto no se interpreta)', /if \(m\[2\] && m\[2\] !== dia\) return null;/.test(ventas));

// ── Punto 3: sin permisos nuevos; borrado con copia en el MISMO batch ──
chk('★ NO se creó el permiso sales.delete ni ningún permiso de ventas nuevo', !/sales\.delete/.test(rolesJs + ventas + reglas + pap));
chk('★ Eliminar usa un batch con la copia en la papelera y el borrado juntos',
    /batch\.set\(base\.collection\('papelera'\)\.doc\(reg\.id\), reg\.data\);\s*batch\.delete\(base\.collection\('ventas'\)\.doc\(id\)\);\s*await batch\.commit\(\);/.test(ventas));
chk('Antes de borrar se relee el documento del SERVIDOR (no la memoria)', /ref\.get\(\{ source: 'server' \}\)/.test(ventas));
const fnPermitida = (ventas.match(/function ventaEliminarPermitida[\s\S]*?\n        }\n/) || [''])[0];
chk('★ v5.88: eliminar NO exige contabilizar: la regla no mira ningún corte (solo semana activa)', fnPermitida.length > 100 && !/ancla/i.test(fnPermitida) && /semanaActiva/.test(fnPermitida) && !/_ventasAnclaFresca/.test(ventas));
chk('★ v5.88: la confirmación dice si el Total cambia (día dentro del corte) o vuelve a subir (día posterior)', /el Total NO cambia/.test(ventas) && /vuelve a subir/.test(ventas));
chk('★ v5.88: se quitó «Ver la venta de un día» (selector) y la lista de «Periodos»', !/ventasVerDiaInput|_vsSelectorDia|Ver la venta de un día/.test(ventas) && !/vs-periodos/.test(ventas));
chk('★ v5.88: los días con venta de «Días cargados» son botones que abren la venta de ese día', /<button type="button" class="vt-dia vt-dia--ok"/.test(ventas) && /onclick="ventasVerDia\(/.test(ventas) && /function _vsTarjetaDias/.test(ventas));
chk('Se crea una copia de respaldo nombrada antes de eliminar', /_crearBackupNombrado\('pre_eliminar_venta_'/.test(ventas));
chk('La regla de la app se aplica DESPUÉS de releer el documento', /ventaEliminarPermitida\(_ventasContextoEliminar\(per\)\)/.test(ventas));
chk('Eliminar no toca stockByArea, conteos ni cortes', !/stockByArea|userAuditoria|anclasExistencia/.test((ventas.match(/async function ventasEliminarDia[\s\S]*?\n        }\n/) || [''])[0]));
chk('La Papelera conoce el origen «venta» (guardar, restaurar y textos)', /venta:\s+\{ titulo: 'Venta importada eliminada'/.test(pap) && /function papeleraRegistroVenta/.test(pap) && /_papRestaurarVenta\(g\)/.test(pap) && /window\.papeleraRegistroVenta/.test(pap));

// ── Reglas (texto; el comportamiento real: run-rules-tests.js VEN-11…16 en el emulador) ──
const bloque = (reglas.match(/match \/ventas\/\{periodoId\} \{[\s\S]*?\n                 \}\n/) || [''])[0];
chk('★ ventas: update sigue en false y create no cambió', /allow update: if false;/.test(bloque) && /allow create: if hasPerm\('sales\.import'\)\s*&& _periodoVentasValido/.test(bloque));
chk('★ ventas: delete exige admin + sales.import + un solo día + id D_D + no más de 8 días',
    /allow delete: if isAdminUser\(\)\s*&& hasPerm\('sales\.import'\)/.test(bloque) && /resource\.data\.fechaFin == resource\.data\.fechaInicio/.test(bloque)
    && /periodoId == resource\.data\.fechaInicio \+ '_' \+ resource\.data\.fechaFin/.test(bloque) && /duration\.value\(8, 'd'\)/.test(bloque));
chk('ventas: ninguna regla permite delete a cualquiera (no hay «delete: if true»)', !/allow (update, )?delete: if true/.test(bloque));
chk('★ papelera: origen venta solo con isAdminUser() y sales.import', /origen == 'venta' && isAdminUser\(\) && hasPerm\('sales\.import'\)/.test(reglas));
chk('El resto de las reglas no se tocó: la papelera sigue sin permitir editar ni vaciar antes de 30 días',
    /affectedKeys\(\)\.hasOnly\(\['restauradoEn', 'restauradoPor'\]\)/.test(reglas) && /borradoEn < request\.time\.toMillis\(\) - 2592000000/.test(reglas));
chk('Las pruebas de reglas VEN-11…VEN-16 existen', ['VEN-11', 'VEN-12', 'VEN-13', 'VEN-14', 'VEN-15', 'VEN-16'].every(k => leer('run-rules-tests.js').indexOf("'" + k + '.') !== -1));

// ── Versión: index.html y sw.js, consistentes ──
const vSw = (/const APP_VERSION = '([\d.]+)'/.exec(sw) || [])[1];
const vTodas = new Set((idx.match(/\?v=[\d.]+/g) || []));
chk('★ La versión preparada es 5.85 o posterior en sw.js', parseFloat(vSw.split('.')[1]) >= 85, vSw);
chk('★ TODOS los ?v= de index.html son los de sw.js (57 referencias: +88b-compras-puente en v5.89) y ninguno es de otra versión', vTodas.size === 1 && vTodas.has('?v=' + vSw) && (idx.match(/\?v=[\d.]+/g) || []).length === 57, [...vTodas].join(','));
chk('sw.js precalienta js/93-ventas.js con APP_VERSION (la app recibe el cambio al publicar)', /'\.\/js\/93-ventas\.js\?v=' \+ APP_VERSION/.test(sw) && /'\.\/js\/53-papelera\.js\?v=' \+ APP_VERSION/.test(sw));

// ── Presupuesto de CSS ──
const css = fs.readdirSync(path.join(RAIZ, 'css')).filter(f => f.endsWith('.css')).reduce((a, f) => a + fs.statSync(path.join(RAIZ, 'css', f)).size, 0);
chk('★ Presupuesto de CSS 404,350 B (v5.85: 402,838 B; v5.90 añade la tarjeta plegable y los filtros de Conteo)', css <= 404350, css);

// ── Registro en los runners ──
chk('Las pruebas v5.85 están registradas en todas-locales.js y todas-navegador.js', /prueba-v585-ventas-dia\.js/.test(locales) && /prueba-v585-ventas-dia-navegador\.js/.test(nav));

console.log('\n  ── v5.85 · Ventas por día (estática) ──\n');
C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n.padEnd(112) + (c.ok ? '' : '  ← ' + c.d)));
const mal = C.filter(c => !c.ok).length;
console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - mal) + ' pasaron · ' + mal + ' fallaron');
process.exit(mal ? 1 : 0);
