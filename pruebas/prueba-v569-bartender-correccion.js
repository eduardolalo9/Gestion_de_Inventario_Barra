#!/usr/bin/env node
/**
 * prueba-v569-bartender-correccion.js — v5.69 · Lo que garantiza el alcance del
 * punto 3 (decisión de Eduardo, 2-dic-2026): el bartender ve el número
 * corregido por administración SOLO para productos de la lista de muestreo, y
 * el resto del inventario sigue en conteo ciego. Estática (sin emulador); el
 * flujo completo con reglas reales está en prueba-v569-bartender-correccion-
 * integracion.js.
 *
 *   node pruebas/prueba-v569-bartender-correccion.js
 */
'use strict';
const fs = require('fs'), path = require('path');
const RAIZ = path.resolve(__dirname, '..');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const leer = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
function extraer(f, nombre) {
    const m = new RegExp('(async\\s+)?function ' + nombre + '\\(').exec(f); if (!m) throw new Error('falta ' + nombre);
    let n = 0, d = false;
    for (let j = m.index; j < f.length; j++) { if (f[j] === '{') { n++; d = true; } else if (f[j] === '}') { n--; if (d && !n) return f.slice(m.index, j + 1); } }
}
const ui = leer('js/85-ui-inventario-fisico.js'), reglas = leer('firestore.rules');
const pub = extraer(ui, '_muestreoPublicarCorreccion');
chk('★ Solo administración con el inventario abierto publica (_fvsMuestreoPuedeEditar)', /if \(!_fvsMuestreoPuedeEditar\(\)\) return false;/.test(pub));
chk('★ Solo productos de la lista de muestreo', /m\.ids\.indexOf\(pid\) === -1\) return false;/.test(pub));
chk('Se guarda en inventories/{id}.muestreo.corregidos.<pid>.<area> (FieldPath: un código con puntos no rompe la ruta)', /new FP\('muestreo', 'corregidos', pid, area\)/.test(pub));
const fvs = extraer(ui, 'fvsAplicarCorreccion');
chk('★ Desde Físico vs Sistema se publica SOLO si la corrección llegó al servidor (rama sin _auditSyncPending)',
    /_auditSyncPending\) \{[\s\S]*?\} else \{[\s\S]*?_muestreoPublicarCorreccion\(pid, area, nuevo\)/.test(fvs));
const mu = extraer(ui, 'muestreoAplicarConteoUsuario');
chk('★ Desde la Lista de reconteo: solo si es admin, tras subir y sin pendientes', /syncMyAuditoriaToFirestore\(\)\.then\([\s\S]*?isAdmin\(\)[\s\S]*?_auditSyncPending[\s\S]*?_muestreoPublicarCorreccion/.test(mu));
chk('Quitar de la lista y vaciarla retiran también lo publicado',
    /new FP\('muestreo', 'corregidos', id\), FV\.delete\(\)/.test(extraer(ui, 'fvsMuestreoQuitar')) && /'muestreo\.corregidos', \{\}/.test(ui));
const vista = extraer(ui, '_mcTarjetaHtml');
// v5.88 — la tarjeta muestra el total del equipo, «tú: X» (tu conteo) y la corrección de administración.
chk('★ La Lista de reconteo muestra «tú: X» y «Admin: X» (v5.88: total del equipo + tu conteo)',
    /tú: /.test(vista) && /Admin: /.test(vista) && /mu__corr/.test(vista));
const ua = (/match \/userAuditoria\/\{uid\} \{([\s\S]*?)allow delete/.exec(reglas) || [])[1] || '';
chk('★ Reglas intactas: leer conteos ajenos sigue siendo solo dueño, admin o inventory.viewAll (el equipo ve el total publicado, no los conteos)',
    /allow read: if request\.auth != null\s*&& \(request\.auth\.uid == uid \|\| isAdminUser\(\) \|\| hasPerm\('inventory\.viewAll'\)\)/.test(ua));

C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + ' ' + c.n + (c.ok ? '' : '  ←  ' + c.d)));
const f = C.filter(c => !c.ok).length;
console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - f) + ' pasaron · ' + f + ' fallaron\n');
process.exit(f ? 1 : 0);
