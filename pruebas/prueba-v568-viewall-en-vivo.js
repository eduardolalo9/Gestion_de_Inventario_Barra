#!/usr/bin/env node
/**
 * prueba-v568-viewall-en-vivo.js — v5.68 · Quien tiene inventory.viewAll (no
 * admin, p. ej. un Subjefe) ve los conteos de todos EN VIVO, y deja de verlos
 * en cuanto se le retira el permiso. Código REAL de js/50-roles-permisos.js,
 * js/45-inventario-datos.js y firestore.rules, sin emulador. Las reglas contra
 * el emulador están en run-rules-tests.js (VA-1…VA-5) y el flujo completo en
 * prueba-dos-dispositivos-integracion.js (D6, D7).
 *
 *   node pruebas/prueba-v568-viewall-en-vivo.js
 */
'use strict';
const fs = require('fs'), path = require('path');
const RAIZ = path.resolve(__dirname, '..');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const leer = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
function extraer(f, nombre) {
    const m = new RegExp('function ' + nombre + '\\(').exec(f); if (!m) throw new Error('falta ' + nombre);
    let n = 0, d = false;
    for (let j = m.index; j < f.length; j++) { if (f[j] === '{') { n++; d = true; } else if (f[j] === '}') { n--; if (d && !n) return f.slice(m.index, j + 1); } }
}
const roles = leer('js/50-roles-permisos.js'), datos = leer('js/45-inventario-datos.js'), reglas = leer('firestore.rules');

function montar(estado) {
    const log = { subs: 0, unsubs: 0, purgas: 0 };
    const deps = Object.assign({
        currentUserUid: 'sub1', admin: false, viewAll: true, _unsubAllUsers: null, allUsersAuditoria: { x: 1 },
        console: { info() {} }
    }, estado);
    deps.isAdmin = () => deps.admin;
    deps.puedeVerConteosAjenos = () => deps.viewAll;
    deps.subscribeAllUsersAuditoria = () => { log.subs++; deps._unsubAllUsers = () => { log.unsubs++; }; };
    deps._purgarConteosAjenosLocales = () => { log.purgas++; };
    const fn = new Function('deps', 'with (deps) { ' + extraer(roles, '_reconciliarConteosAjenosNoAdmin') + '; return _reconciliarConteosAjenosNoAdmin; }')(deps);
    return { fn, deps, log };
}

let t = montar();
t.fn(); t.fn(); t.fn();
chk('★ Con viewAll (no admin) se enciende el listener de todos los conteos, UNA sola vez (idempotente)', t.log.subs === 1, JSON.stringify(t.log));
t.deps.viewAll = false; t.fn();
chk('★ Al retirar viewAll en vivo: se apaga, se vacía allUsersAuditoria y se purga lo ajeno', t.log.unsubs === 1 && t.deps._unsubAllUsers === null && Object.keys(t.deps.allUsersAuditoria).length === 0 && t.log.purgas === 1, JSON.stringify(t.log));
t.fn();
chk('Sin viewAll y ya apagado: no hace nada más', t.log.unsubs === 1 && t.log.purgas === 1);
t = montar({ admin: true }); t.fn();
chk('En modo admin no toca nada (el modo admin enciende su propio listener)', t.log.subs === 0 && t.log.unsubs === 0);
t = montar({ viewAll: false }); t.fn();
chk('Un bartender sin viewAll no lanza la consulta (las reglas se la negarían)', t.log.subs === 0);
t = montar({ currentUserUid: null }); t.fn();
chk('Sin sesión no hace nada', t.log.subs === 0);

const rec = extraer(roles, '_reconciliarListenersPorAutorizacion');
chk('★ Se reconcilia también cuando el modo admin/usuario NO cambia (el permiso cambia solo)',
    /modoNuevo === _modoListenersActual\) \{ _reconciliarConteosAjenosNoAdmin\(\); return; \}/.test(rec));
chk('Y al pasar a modo usuario', /modo USUARIO[\s\S]{0,200}_reconciliarConteosAjenosNoAdmin\(\)/.test(rec));
const sub = extraer(datos, 'subscribeAllUsersAuditoria');
chk('★ subscribeAllUsersAuditoria admite admin O inventory.viewAll', /isAdmin\(\) \|\| \(typeof puedeVerConteosAjenos === 'function' && puedeVerConteosAjenos\(\)\)/.test(sub));
chk('★ …y adopta en el aparato el conteo PROPIO más reciente (admin sin listener propio), solo de la sesión vigente',
    /d\.id === currentUserUid/.test(sub) && /dp\.sessionId === sesionVigente/.test(sub) && /_fusionarConteoPropio\(myAuditoriaConteo/.test(sub));
const ua = (/match \/userAuditoria\/\{uid\} \{([\s\S]*?)allow delete/.exec(reglas) || [])[1] || '';
chk('★ Reglas: leer userAuditoria = dueño, admin o inventory.viewAll', /allow read: if request\.auth != null\s*&& \(request\.auth\.uid == uid \|\| isAdminUser\(\) \|\| hasPerm\('inventory\.viewAll'\)\)/.test(ua));
chk('★ Reglas: la escritura NO se abre a viewAll', !/allow (create|update|write)[^;]*viewAll/.test(ua));

C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + ' ' + c.n + (c.ok ? '' : '  ←  ' + c.d)));
const f = C.filter(c => !c.ok).length;
console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - f) + ' pasaron · ' + f + ' fallaron\n');
process.exit(f ? 1 : 0);
