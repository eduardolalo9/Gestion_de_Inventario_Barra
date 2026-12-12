        // ══════════════════════════════════════════════════════════════════════
        //  v5.82 — AVISOS DE CONTEO (fase 1: sin servidor, sin cambios en Firebase)
        //  ────────────────────────────────────────────────────────────────────
        //  Quien puede ver los conteos de todos (administración o inventory.viewAll)
        //  ya recibe en vivo el estado de cada persona (allUsersAuditoria) y el estado
        //  global de las áreas (auditoriaStatus). Este módulo SOLO LEE esos datos y
        //  detecta tres cambios:
        //    · «empezó a contar» : una persona guarda su primer conteo en un área.
        //    · «terminó de contar»: su estado del área pasa a 'completada'.
        //    · «área cerrada»     : auditoriaStatus[área] pasa a 'completada' (cierre para todos).
        //  No escribe en Firestore (las reglas de /notificaciones no permiten avisos de este tipo ni
        //  que un bartender avise a administración). Los avisos y el «leído» viven en este dispositivo.
        //
        //  LÍMITE (por diseño): llega mientras la app esté abierta o en segundo plano. Con la app cerrada no
        //  hay quien la despierte sin un servidor (fase 2: Cloud Functions + FCM, requiere autorización).
        //  Al volver a abrirla, lo ocurrido mientras no estaba se resume en un aviso.
        // ══════════════════════════════════════════════════════════════════════
        var AV_CLAVE_ESTADO = 'inventarioApp_avisosEstado';
        var AV_CLAVE_AVISOS = 'inventarioApp_avisosConteo';
        var AV_CLAVE_LEIDAS = 'inventarioApp_notifLeidas';
        var AV_DIAS = 14;
        var AV_MAX = 60;
        var _avListo = false;      // ya se tomó la primera lectura de esta carga de la página
        var _avEstado = null;      // { sesion, u: {'uid|area': 0|1|2}, c: {area: 0|1} }

        function _avLeer(clave, defecto) {
            try { var v = JSON.parse(localStorage.getItem(clave)); return (v == null) ? defecto : v; } catch (_) { return defecto; }
        }
        function _avGuardar(clave, valor) { try { localStorage.setItem(clave, JSON.stringify(valor)); } catch (_) {} }

        function avisosConteoElegible() {
            return (typeof isAdmin === 'function' && isAdmin()) ||
                   (typeof puedeVerConteosAjenos === 'function' && puedeVerConteosAjenos());
        }

        // ── «Leído» por dispositivo (todos los avisos) ─────────────────────
        function notifEsLeida(id) { var l = _avLeer(AV_CLAVE_LEIDAS, {}); return !!l[id]; }
        function notifMarcarLeidas(ids) {
            var l = _avLeer(AV_CLAVE_LEIDAS, {}), ahora = Date.now(), tope = ahora - 30 * 86400000;
            (ids || []).forEach(function(id) { if (id) l[id] = ahora; });
            Object.keys(l).forEach(function(k) { if (l[k] < tope) delete l[k]; });
            _avGuardar(AV_CLAVE_LEIDAS, l);
        }

        // ── Avisos locales ──────────────────────────────────────────────────
        function avisosConteoLista() {
            var corte = Date.now() - AV_DIAS * 86400000;
            var l = _avLeer(AV_CLAVE_AVISOS, []);
            return Array.isArray(l) ? l.filter(function(a) { return a && a.id && a.creadoEn >= corte; }) : [];
        }
        function _avAgregar(tipo, texto) {
            var lista = avisosConteoLista();
            var a = { id: 'av' + Date.now() + Math.random().toString(36).slice(2, 7), tipo: tipo, texto: texto, creadoEn: Date.now(), leido: false };
            lista.unshift(a);
            _avGuardar(AV_CLAVE_AVISOS, lista.slice(0, AV_MAX));
            return a;
        }

        // ── Permiso y notificación del sistema ─────────────────────────────
        function avisosPermisoEstado() {
            if (typeof Notification === 'undefined' || !('serviceWorker' in navigator)) return 'nosoporta';
            return Notification.permission;   // 'default' | 'granted' | 'denied'
        }
        function avisosPedirPermiso() {
            if (avisosPermisoEstado() !== 'default') { if (typeof renderTab === 'function') renderTab(); return; }
            try {
                var r = Notification.requestPermission(function() { if (typeof renderTab === 'function') renderTab(); });
                if (r && r.then) r.then(function() { if (typeof renderTab === 'function') renderTab(); });
            } catch (_) {}
        }
        function _avSistema(texto) {
            if (avisosPermisoEstado() !== 'granted' || !document.hidden) return false;
            try {
                navigator.serviceWorker.ready.then(function(reg) {
                    reg.showNotification('BarInventory · Conteo', {
                        body: texto, icon: './icons/barinventory-192.png', vibrate: [200, 100, 200],
                        tag: 'conteo', renotify: true, data: { url: self.location.href }
                    });
                });
                return true;
            } catch (_) { return false; }
        }

        // ── Estado actual → rangos (0 pendiente · 1 contando · 2 terminó) ────
        function _avNombre(uid, u) {
            var m = String((u && u.email) || uid || '').split('@')[0];
            return m ? (m.charAt(0).toUpperCase() + m.slice(1)) : 'Alguien';
        }
        function _avNombreArea(area) {
            var n = (typeof areasAuditoria !== 'undefined' && areasAuditoria && areasAuditoria[area]) || null;
            if (!n && typeof areasConteoDef !== 'undefined' && Array.isArray(areasConteoDef)) {
                var d = areasConteoDef.find(function(x) { return x && x.id === area; });
                if (d) n = d.nombre;
            }
            return n || area;
        }
        function _avFoto() {
            var foto = { u: {}, presentes: {}, c: {} };
            var todos = (typeof allUsersAuditoria !== 'undefined' && allUsersAuditoria) ? allUsersAuditoria : {};
            Object.keys(todos).forEach(function(uid) {
                var u = todos[uid]; if (!u) return;
                foto.presentes[uid] = true;
                var areas = {};
                Object.keys(u.status || {}).forEach(function(a) { areas[a] = (u.status[a] === 'completada') ? 2 : 0; });
                Object.keys(u.conteo || {}).forEach(function(pid) {
                    Object.keys(u.conteo[pid] || {}).forEach(function(a) { if (!areas[a]) areas[a] = 1; });
                });
                Object.keys(areas).forEach(function(a) { foto.u[uid + '|' + a] = areas[a]; });
            });
            var st = (typeof auditoriaStatus !== 'undefined' && auditoriaStatus) ? auditoriaStatus : {};
            Object.keys(st).forEach(function(a) { foto.c[a] = (st[a] === 'completada') ? 1 : 0; });
            return foto;
        }

        // El cierre que hace ESTA persona no debe avisarle a ella misma.
        function avisosConteoSilenciarCierre(area) {
            if (!_avEstado) _avEstado = _avLeer(AV_CLAVE_ESTADO, null);
            if (!_avEstado) return;
            if (!_avEstado.c) _avEstado.c = {};
            _avEstado.c[area] = 1;
            _avGuardar(AV_CLAVE_ESTADO, _avEstado);
        }

        function avisosConteoProcesar() {
            try {
                if (!avisosConteoElegible()) return;
                var sesion = (typeof _auditoriaSessionId !== 'undefined') ? _auditoriaSessionId : null;
                if (!sesion) return;
                var foto = _avFoto();
                if (!_avListo) {
                    _avListo = true;
                    var guardado = _avLeer(AV_CLAVE_ESTADO, null);
                    _avEstado = (guardado && String(guardado.sesion) === String(sesion)) ? guardado : null;
                    if (!_avEstado) {       // primera vez en este inventario: se toma la foto sin avisar
                        _avEstado = { sesion: String(sesion), u: foto.u, c: foto.c };
                        _avGuardar(AV_CLAVE_ESTADO, _avEstado);
                        return;
                    }
                }
                if (!_avEstado || String(_avEstado.sesion) !== String(sesion)) {   // cambió de inventario: nueva base
                    _avEstado = { sesion: String(sesion), u: foto.u, c: foto.c };
                    _avGuardar(AV_CLAVE_ESTADO, _avEstado);
                    return;
                }
                var yo = (typeof currentUserUid !== 'undefined') ? currentUserUid : null;
                var eventos = [];
                Object.keys(foto.u).forEach(function(k) {
                    var nuevo = foto.u[k], viejo = _avEstado.u[k] || 0;
                    if (nuevo === viejo) return;
                    if (nuevo < viejo) {    // retroceso (p. ej. reabrieron el área): solo si el documento está presente
                        _avEstado.u[k] = nuevo; return;
                    }
                    _avEstado.u[k] = nuevo;
                    var uid = k.split('|')[0], area = k.slice(uid.length + 1);
                    if (uid === yo) return;
                    var quien = _avNombre(uid, (allUsersAuditoria || {})[uid]);
                    if (nuevo === 2) eventos.push({ tipo: 'conteo-fin', texto: quien + ' terminó de contar ' + _avNombreArea(area) });
                    else eventos.push({ tipo: 'conteo-inicio', texto: quien + ' empezó a contar ' + _avNombreArea(area) });
                });
                Object.keys(foto.c).forEach(function(a) {
                    var nuevo = foto.c[a], viejo = (_avEstado.c || {})[a] || 0;
                    if (nuevo === viejo) return;
                    if (!_avEstado.c) _avEstado.c = {};
                    _avEstado.c[a] = nuevo;
                    if (nuevo === 1) eventos.push({ tipo: 'conteo-cierre', texto: _avNombreArea(a) + ' se cerró para todos' });
                });
                _avGuardar(AV_CLAVE_ESTADO, _avEstado);
                if (!eventos.length) return;
                var avisos = (eventos.length > 4)
                    ? [_avAgregar('conteo', eventos.length + ' novedades de conteo desde la última vez')]
                    : eventos.map(function(e) { return _avAgregar(e.tipo, e.texto); });
                var resumen = avisos.map(function(a) { return a.texto; }).join(' · ');
                if (!_avSistema(resumen) && typeof showNotification === 'function') showNotification(resumen);
                if (typeof actualizarBadgeNotif === 'function') actualizarBadgeNotif();
                if (typeof activeTab !== 'undefined' && activeTab === 'notificaciones' && typeof renderTab === 'function') renderTab();
            } catch (e) { console.warn('[AvisosConteo] No se pudo procesar:', e); }
        }

        window.avisosConteoElegible = avisosConteoElegible;
        window.avisosConteoLista = avisosConteoLista;
        window.avisosConteoProcesar = avisosConteoProcesar;
        window.avisosConteoSilenciarCierre = avisosConteoSilenciarCierre;
        window.avisosPermisoEstado = avisosPermisoEstado;
        window.avisosPedirPermiso = avisosPedirPermiso;
        window.notifEsLeida = notifEsLeida;
        window.notifMarcarLeidas = notifMarcarLeidas;
