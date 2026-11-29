        // v5.63 — Pantalla «Almacenamiento» (Más → Sistema). Módulo aparte de Mi perfil, que por diseño no toca el
        // almacenamiento (prueba-v534-perfil.js). Este también es SOLO LECTURA: mide y muestra, no escribe ni borra nada.
        // ══════════════════════════════════════════════════════════════════════
        //  v5.63 — ALMACENAMIENTO (Más → Sistema → Almacenamiento). Solo lectura: muestra lo que el navegador informa
        //  de verdad (estadoAlmacenamiento(), js/30) y dice «no lo informa» cuando no hay dato. No borra nada.
        // ══════════════════════════════════════════════════════════════════════
        var _almEsc = null, _almAbridor = null;
        function _almMb(n) { return (n / (1024 * 1024)).toFixed(2) + ' MB'; }
        function _almFila(etq, valor) {
            return '<div class="pf-fila"><span class="pf-fila__et">' + escapeHtml(etq) + '</span><span class="pf-fila__val">' + escapeHtml(valor) + '</span></div>';
        }
        function _almNota(txt) { return '<p class="pf-nota">' + escapeHtml(txt) + '</p>'; }
        function _almHtml(e, respaldos) {
            var ls = e.localStorage, pct = Math.round(ls.fraccion * 100);
            var riesgo = ls.fraccion >= 0.8 || !!(e.origen && e.origen.cuota && e.origen.usado / e.origen.cuota >= 0.8);
            var h = '<p class="pf-aviso' + (riesgo ? '' : ' pf-aviso--ok') + '" data-alm-estado="' + (riesgo ? 'atencion' : 'normal') + '">'
                  + escapeHtml(riesgo ? '⚠️ Atención: el almacenamiento se está llenando. No borres nada; avisa al administrador.'
                                      : '✅ Almacenamiento normal. Tus datos están guardados en el dispositivo y en la nube.') + '</p>';
            h += '<section class="pf-sec"><h3 class="pf-sec__tit">Datos de BarInventory en este navegador</h3>';
            h += _almFila('Base principal (IndexedDB)', e.desglose && typeof e.desglose.indexedDB === 'number' ? _almMb(e.desglose.indexedDB) : (e.indexedDB ? 'activa · el navegador no informa su tamaño' : 'no disponible'));
            h += _almFila('Respaldo secundario (localStorage)', pct + ' % · ' + _almMb(ls.caracteres) + ' de 5 MB');
            h += _almNota('Límite real de localStorage: 5,242,880 caracteres. ' + (ls.ligero
                  ? 'Recetas, compras, movimientos y ventas ya no se duplican aquí: viven en la base principal (copia verificada).'
                  : 'Recetas y compras todavía tienen copia aquí; se quita sola en cuanto se verifica la base principal.'));
            if (ls.claves && ls.claves.length) h += _almNota('Lo que más ocupa: ' + ls.claves.map(function(c) { return c.nombre + ' ≈ ' + Math.round(c.caracteres / 1024) + ' KB'; }).join(' · '));
            h += _almFila('Archivos de la app sin conexión (caché)', e.desglose && typeof e.desglose.caches === 'number' ? _almMb(e.desglose.caches) : (e.cacheApp ? e.cacheApp.n + ' caché(s) · el navegador no informa su tamaño' : 'el navegador no lo informa'));
            h += _almFila('Respaldos internos', respaldos === null ? '—' : String(respaldos));
            h += '</section><section class="pf-sec"><h3 class="pf-sec__tit">Espacio disponible para la app</h3>';
            if (e.origen && e.origen.cuota) {
                h += _almFila('Usado / permitido', _almMb(e.origen.usado || 0) + ' de ' + _almMb(e.origen.cuota));
                h += _almNota('Lo decide el navegador según el espacio libre del teléfono. Incluye la base principal y los archivos sin conexión; no incluye localStorage.');
            } else h += _almFila('Usado / permitido', 'el navegador no lo informa');
            h += '</section><section class="pf-sec"><h3 class="pf-sec__tit">Sincronización</h3>';
            h += _almFila('Conexión', e.enLinea === null ? '—' : (e.enLinea ? 'En línea' : 'Sin conexión'));
            h += _almFila('Cambios pendientes de subir', e.pendientes.cola === null ? '—' : String(e.pendientes.cola));
            h += _almFila('Conteo esperando subir', e.pendientes.conteoSinSubir === null ? '—' : (e.pendientes.conteoSinSubir ? 'Sí (sube solo al reconectar)' : 'No'));
            return h + '</section>';
        }
        async function abrirAlmacenamiento() {
            var ov = document.getElementById('almOverlay'), cuerpo = document.getElementById('almCuerpo');
            if (!ov || !cuerpo) return;
            if (ov.classList.contains('hidden')) _almAbridor = document.activeElement;
            cuerpo.innerHTML = '<p class="pf-nota">Midiendo…</p>';
            ov.classList.remove('hidden');
            if (!_almEsc) { _almEsc = function(ev) { if (ev.key === 'Escape') cerrarAlmacenamiento(); }; document.addEventListener('keydown', _almEsc); }
            setTimeout(function() { var b = document.getElementById('almCerrarBtn'); if (b) b.focus(); }, 30);
            try {
                var e = await estadoAlmacenamiento();
                var n = null; try { n = (await listarBackupsTodos()).length; } catch (_) {}
                cuerpo.innerHTML = _almHtml(e, n);
            } catch (err) {
                console.warn('[Almacenamiento] No se pudo medir:', err);
                cuerpo.innerHTML = '<p class="pf-aviso">No se pudo medir el almacenamiento en este navegador.</p>';
            }
        }
        function cerrarAlmacenamientoSiFondo(el, ev) { if (ev && ev.target === el) cerrarAlmacenamiento(); }
        function cerrarAlmacenamiento() {
            var ov = document.getElementById('almOverlay');
            if (!ov || ov.classList.contains('hidden')) return;
            ov.classList.add('hidden');
            if (_almEsc) { document.removeEventListener('keydown', _almEsc); _almEsc = null; }
            var a = _almAbridor; _almAbridor = null;
            if (a && typeof a.focus === 'function' && document.body.contains(a)) { try { a.focus(); } catch (_) {} }
        }
        window.abrirAlmacenamiento = abrirAlmacenamiento;
        window.cerrarAlmacenamiento = cerrarAlmacenamiento;
        window.cerrarAlmacenamientoSiFondo = cerrarAlmacenamientoSiFondo;

