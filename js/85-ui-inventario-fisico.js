        function renderInventarioTab() {
            if (auditoriaView !== 'selection') _ifMenuAbierto = false;   // v5.56: el menú ⋮ no se queda abierto al volver
            // ── PANTALLA DE CONTEO ─────────────────────────────────────────────
            if (auditoriaView === 'counting' && auditoriaAreaActiva) {
                return renderAuditoriaConteo();
            }
            // ETAPA 15 — HISTORIAL DE INVENTARIOS FÍSICOS
            if (auditoriaView === 'historial') {
                return renderHistorialInventarios();
            }
            if (auditoriaView === 'detalle_cerrado' && _detalleInventarioCerradoId) {
                return renderDetalleInventarioCerrado();
            }
            // RECONTEO (js/87-reconteo.js) — solo administrador
            if (auditoriaView === 'reconteo')           return renderReconteo();
            if (auditoriaView === 'reconteo_historial') return renderReconteoHistorial();
            if (auditoriaView === 'reconteo_detalle')   return renderReconteoDetalle();
            // FASE 11B — FÍSICO VS SISTEMA (js/49-fisico-vs-sistema.js)
            if (auditoriaView === 'fisico_vs_sistema')  return renderFisicoVsSistema();
            // v5.46 — lista de reconteo que armó administración (todos los que cuentan)
            if (auditoriaView === 'muestreo_conteo')    return renderMuestreoConteo();
            // ── PANTALLA DE SELECCIÓN DE ÁREAS (default) ───────────────────────
            return renderAuditoriaSeleccion();
        }

        // ── Pantalla 1: Selección de área ──────────────────────────────────────
        // ══════════════════════════════════════════════════════════════════════
        //  ETAPA 15 — UI del Inventario Físico
        // ══════════════════════════════════════════════════════════════════════

        // Tarjeta de estado en tiempo real — visible para admin y usuario.
        // Se alimenta de _inventarioActivo (mantenido por _suscribirInventarioActivo).
        // ¿Hay una sesión de conteo cuyo Inventario Físico todavía no se ha
        // podido leer? En ese estado `_inventarioActivo` vale null igual que
        // cuando no hay inventario, pero NO significa lo mismo: puede haber uno
        // abierto con conteos. Mientras no se sepa, no se ofrece "Crear".
        function _inventarioActivoSinResolver() {
            return !!_auditoriaSessionId && typeof _inventarioActivoCarga !== 'undefined'
                && (_inventarioActivoCarga === 'cargando' || _inventarioActivoCarga === 'error');
        }

        // ══════════════════════════════════════════════════════════════════════
        //  FASE 10B (30/09/2026) — PANTALLA PRINCIPAL EN UNA SOLA COLUMNA
        //  Pedido del propietario: organización vertical y limpia, botones
        //  grandes para el pulgar, bien separados y con alto contraste.
        //  Antes: datos a la izquierda y una columna de 4 botones de 11-12 px
        //  a la derecha, con "Cerrar Inventario Físico" (irreversible) pegado
        //  a "Reconteo" y con texto blanco sobre rosa (1.7:1, ilegible en
        //  oscuro). Ahora, de arriba abajo, en el orden del trabajo:
        //    1. Estado y avance            (qué inventario y cuánto va)
        //    2. Datos                      (una fila por dato, sin columnas)
        //    3. Acciones de consulta       (Reconteo, Reconteos, Historial)
        //    4. Áreas                      (entrar a contar)
        //    5. Zona de peligro, al final  (Cerrar Inventario Físico)
        //  Solo cambia la presentación: las mismas funciones, los mismos
        //  permisos y los mismos atributos data-* que ya escuchaba la app.
        // ══════════════════════════════════════════════════════════════════════

        function _ifBtn(clase, contenido, atributos) {
            return '<button type="button" class="bt ' + clase + '" ' + (atributos || '') + '>' + contenido + '</button>';
        }
        // Abrir el Historial: se invalida y renderHistorialInventarios() lo
        // carga una sola vez (_asegurarHistorialCargado). Antes se pedía dos veces.
        // v5.53 — navegación de Conteo como FUNCIONES con nombre (antes eran sentencias dentro de onclick="…"):
        // una política de contenido sin 'unsafe-inline' no ejecuta asignaciones en línea. Misma lógica, mismas variables.
        function auditoriaIrAHistorial() { auditoriaView = 'historial'; _historialInventarios = null; _historialLimite = 30; renderTab(); }
        function auditoriaIrAFisicoVsSistema() { auditoriaView = 'fisico_vs_sistema'; renderTab(); }
        function auditoriaIrAMuestreoConteo() { auditoriaView = 'muestreo_conteo'; renderTab(); }
        function auditoriaVerDetalleCerrado(id) { _detalleInventarioCerradoId = String(id); _detalleInventarioCerradoData = null; auditoriaView = 'detalle_cerrado'; renderTab(); }
        function auditoriaVolverASeleccion() { auditoriaView = 'selection'; _ifDetalleDesdeConteo = false; renderTab(); }
        // v5.60 — H10 (auditoría): un inventario cerrado sin fechaCierre válida se pintaba
        // «31/12/1969» (campo en null) o «Invalid Date» (campo ausente o ilegible).
        // Ahora dice «Fecha no registrada». Una fecha válida se pinta igual que antes
        // (y un Timestamp de Firestore se lee como fecha, en vez de dar «Invalid Date»).
        var FECHA_NO_REGISTRADA = 'Fecha no registrada';
        function _fechaCierreTexto(v) {
            if (v && typeof v.toMillis === 'function') v = v.toMillis();
            var d = (v === null || v === undefined || v === '' || v === 0) ? null : new Date(v);
            return (d && !isNaN(d.getTime())) ? d.toLocaleDateString('es-MX') : FECHA_NO_REGISTRADA;
        }
        function _cerradoTexto(fechaCierre, nombre) {
            var f = _fechaCierreTexto(fechaCierre);
            return escapeHtml(f) + (f === FECHA_NO_REGISTRADA ? ' · por ' : ' por ') + escapeHtml(nombre || '—');
        }
        function auditoriaVolverAHistorial() { auditoriaView = _ifDetalleDesdeConteo ? 'selection' : 'historial'; _ifDetalleDesdeConteo = false; renderTab(); }
        function fvsVolverAConteo() { fvsCerrarFiltros(); auditoriaView = 'selection'; _fvsSearchTerm = ''; fvsReiniciarVista(); renderTab(); }
        function cerrarInventarioHuerfanoActivo() { cerrarInventarioHuerfano(_inventarioActivoId); }
        var _IF_ABRIR_HISTORIAL = 'onclick="auditoriaIrAHistorial()"';

        // ═════════════════════════════════════════════════════════════
        //  v5.56 — MENÚ ⋮ DE LA TARJETA DEL INVENTARIO (Anular / Restaurar)
        //  Pedido de Eduardo (21-nov-2026): «en la tarjeta del inventario activo, #1008 · Inventario Barra, un botón de
        //  3 puntos; al seleccionarlo, se despliega "Anular"». Solo administración.
        //    · inventario ABIERTO de la sesión → «Anular inventario» (anularInventarioAbierto, js/75);
        //    · inventario CERRADO sin anular   → «Anular inventario» (anularInventario, js/75);
        //    · inventario ANULADO              → «Restaurar inventario»;
        //    · CONTABILIZADO (o abandonado)    → sin menú: es el stock inicial / no hay nada que anular.
        //  Mismo menú y mismas clases que el ⋮ de Recetario (densidad.css). Sin manejadores en línea: delegación.
        // ═════════════════════════════════════════════════════════════
        var _ifMenuAbierto = false;
        function _ifMenuAccionDe(inv) {
            if (!inv || !isAdmin()) return null;
            if (inv.anulado === true) return 'restaurar';
            if (inv.estado === 'CONTABILIZADO') return null;
            if (inventarioAbierto(inv)) {
                // solo el inventario de la sesión vigente; uno huérfano se cierra como abandonado (aviso aparte)
                var huerfano = (typeof _esInventarioHuerfano === 'function') && _esInventarioHuerfano();
                return (!huerfano && hasPermission('inventory.closeGlobal')) ? 'anular_abierto' : null;
            }
            return (typeof inventarioAnulable === 'function' && inventarioAnulable(inv)) ? 'anular' : null;
        }
        // v5.90 — en un inventario que ya no se cuenta, Descargar y Compartir viven en el ⋮. Mismo permiso que antes
        // (conteoExportAplicable); cada opción abre la hoja de exportación mostrando solo sus botones.
        function _ifIdDe(inv) {
            return inv.inventoryId || (typeof _inventarioActivoId !== 'undefined' ? _inventarioActivoId : null);
        }
        function _ifMenuPuedeExportar(inv) {
            if (!inv || typeof conteoExportAplicable !== 'function') return false;
            if (inventarioAbierto(inv)) return conteoExportAplicable();
            var id = _ifIdDe(inv);
            return !!id && conteoExportAplicable({ inventoryId: id });
        }
        function _ifMenuItem(accion, icono, texto, extra) {
            return '<button type="button" role="menuitem" class="rec-menu__item' + (extra || '') + '" data-if-accion="' + accion + '">'
                 + '<i class="fa-solid ' + icono + '" aria-hidden="true"></i> ' + texto + '</button>';
        }
        function _ifMenuInventarioHtml(inv) {
            var accion = _ifMenuAccionDe(inv);
            var exportar = _ifMenuPuedeExportar(inv);
            if (!accion && !exportar) return '';
            // abierto: una sola opción que abre la hoja completa (PDF y Excel); cerrado: Descargar y Compartir por separado
            var items = !exportar ? '' : (inventarioAbierto(inv) ? _ifMenuItem('exportar', 'fa-download', 'Exportar / Compartir')
                : _ifMenuItem('descargar', 'fa-download', 'Descargar') + _ifMenuItem('compartir', 'fa-paper-plane', 'Compartir'));
            if (accion === 'restaurar') items += _ifMenuItem(accion, 'fa-rotate-left', 'Restaurar inventario');
            else if (accion) items += _ifMenuItem(accion, 'fa-ban', 'Anular inventario', ' rec-menu__item--peligro');
            return '<div class="rec-menu if-menu" data-if-menu-wrap>'
                 + '<button type="button" class="rec-menu__btn" data-if-menu aria-haspopup="menu" aria-expanded="' + (_ifMenuAbierto ? 'true' : 'false') + '"'
                 + ' aria-label="Opciones del inventario #' + (Number(inv.numero) || 0) + '" title="Opciones"><i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i></button>'
                 + '<div class="rec-menu__lista" role="menu"' + (_ifMenuAbierto ? '' : ' hidden') + '>'
                 + items
                 + '</div></div>';
        }
        function _ifMenuPintar() {
            Array.prototype.forEach.call(document.querySelectorAll('[data-if-menu-wrap]'), function(w) {
                var l = w.querySelector('.rec-menu__lista'), b = w.querySelector('[data-if-menu]');
                if (l) l.hidden = !_ifMenuAbierto;
                if (b) b.setAttribute('aria-expanded', _ifMenuAbierto ? 'true' : 'false');
                if (_ifMenuAbierto && l) { var it = l.querySelector('[role="menuitem"]'); if (it && it.focus) it.focus(); }
            });
        }
        document.addEventListener('click', function(e) {
            var t = e.target && e.target.closest ? e.target : null;
            if (!t) return;
            var btn = t.closest('[data-if-menu]');
            if (btn) { _ifMenuAbierto = !_ifMenuAbierto; _ifMenuPintar(); return; }
            var item = t.closest('[data-if-accion]');
            if (item) {
                var accion = item.getAttribute('data-if-accion');
                _ifMenuAbierto = false; _ifMenuPintar();
                var inv = (typeof _inventarioActivo !== 'undefined') ? _inventarioActivo : null;
                var id = (typeof _inventarioActivoId !== 'undefined') ? _inventarioActivoId : null;
                var kebab = document.querySelector('[data-if-menu]'); if (kebab) kebab.focus();   // al cerrar la hoja el foco vuelve al ⋮
                if (accion === 'exportar') { conteoExportAbrir(); return; }
                if (!inv || !id) return;
                if (accion === 'descargar' || accion === 'compartir') conteoExportAbrirInventario(id, inv.numero, accion);
                else if (accion === 'anular_abierto') anularInventarioAbierto();
                else if (accion === 'anular') anularInventario(id, inv.numero);
                else if (accion === 'restaurar') restaurarInventario(id, inv.numero);
                return;
            }
            if (_ifMenuAbierto && !t.closest('[data-if-menu-wrap]')) { _ifMenuAbierto = false; _ifMenuPintar(); }
        });
        document.addEventListener('keydown', function(e) {
            if (e.key === 'Escape' && _ifMenuAbierto) { _ifMenuAbierto = false; _ifMenuPintar(); }
        });

        // v5.90 — la tarjeta muestra el título y, al tocarlo, despliega su información. Un inventario ABIERTO empieza
        // desplegado (ahí se trabaja); uno que ya no se cuenta, plegado. Lo elegido se conserva entre repintados.
        var _ifDetalle = { id: null, abierto: null };
        function _ifDetalleAbierto(inv) {
            var id = String(_ifIdDe(inv) || inv.numero || '') + ':' + inv.estado + ':' + (inv.anulado === true);
            if (_ifDetalle.id !== id) _ifDetalle = { id: id, abierto: null };
            // plegado por defecto; abierto solo si falta registrar la fecha de recuento (hay algo que hacer adentro)
            return _ifDetalle.abierto === null ? (!!inventarioAbierto(inv) && !inv.fechaRecuento) : _ifDetalle.abierto;
        }
        document.addEventListener('click', function(e) {
            var b = e.target && e.target.closest ? e.target.closest('[data-if-detalle]') : null;
            if (!b) return;
            var card = b.closest('.if-card');
            var abrir = card.classList.contains('if-card--plegada');
            _ifDetalle.abierto = abrir;
            card.classList.toggle('if-card--plegada', !abrir);   // sin repintar: no se pierde el desplazamiento
            b.setAttribute('aria-expanded', abrir ? 'true' : 'false');
        });

        function _renderInventarioFisicoHeader() {
            if (!_inventarioActivo && _inventarioActivoSinResolver()) {
                var hCarga = '<div class="pm-paso' + (_inventarioActivoCarga === 'error' ? ' pm-paso--aviso' : '') + '" role="status">';
                if (_inventarioActivoCarga === 'error') {
                    hCarga += '<div class="pm-paso__titulo"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> No se pudo leer el Inventario Físico activo</div>'
                           +  '<div class="pm-paso__txt">Revisa la conexión. Mientras tanto no se ofrece crear otro: '
                           +  'podría haber uno abierto con conteos.</div>';
                } else {
                    hCarga += '<div class="pm-paso__titulo"><i class="fa-solid fa-hourglass" aria-hidden="true"></i> Cargando el Inventario Físico activo…</div>';
                }
                hCarga += '</div>';
                return '<div class="if-card">' + hCarga + '</div>';
            }

            if (!_inventarioActivo) {
                // PREMIUM (sep 2026, decisión del dueño): sin el cuadro "Sin
                // Inventario Físico abierto". Crear (admin), historial y
                // reconteos siempre visibles, ahora apilados a lo ancho.
                var hAcc = '<div class="if-card"><div class="if-card__titulo">Inventario Físico</div>';
                if (!isAdmin()) {
                    hAcc += '<p class="pm-nota" style="margin:0;font-size:.95rem;">El administrador todavía no ha abierto el inventario de esta semana.</p>';
                }
                // v5.43 — jerarquía como en Compras: Crear (la acción principal) a lo
                // ancho; Historial y Reconteos (consulta) lado a lado, secundarios.
                if (isAdmin() && hasPermission('inventory.create')) {
                    hAcc += '<div class="bt-pila">' + _ifBtn('bt--primario', '<i class="fa-solid fa-plus" aria-hidden="true"></i> Crear Inventario Físico', 'onclick="abrirModalNuevoInventario()"') + '</div>';
                }
                hAcc += '<div class="bt-pila bt-pila--rejilla">';
                if (hasPermission('inventory.history')) {
                    // A media anchura «Historial de inventarios» se partía en dos líneas:
                    // se ve «Historial» y el nombre completo queda en aria-label.
                    hAcc += _ifBtn('bt--secundario', '<i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i> Historial', 'aria-label="Historial de inventarios" ' + _IF_ABRIR_HISTORIAL);
                }
                if (isAdmin()) {
                    hAcc += _ifBtn('bt--secundario', '<i class="fa-solid fa-clipboard-list" aria-hidden="true"></i> Reconteos', 'data-rc-accion="historial"');
                }
                hAcc += '</div></div>';
                return hAcc;
            }

            const inv = _inventarioActivo;
            // Solo lectura es todo lo que no está abierto (ver inventarioAbierto,
            // 10-multiusuario): un CONTABILIZADO no es "SINCRONIZADO".
            const esCerrado = !inventarioAbierto(inv);
            const esContab  = inv.estado === 'CONTABILIZADO';
            const badge = !esCerrado
                ? '<span class="pm-estado pm-estado--abierto pm-estado--cab"><span class="audit-live-dot" aria-hidden="true"></span> <span class="if-badge-pre">INVENTARIO BARRA </span>SINCRONIZADO</span>'
                : (esContab
                    ? '<span class="pm-estado pm-estado--contab pm-estado--cab"><i class="fa-solid fa-book" aria-hidden="true"></i> <span class="if-badge-pre">INVENTARIO BARRA </span>CONTABILIZADO</span>'
                    : (inv.anulado === true
                        ? '<span class="pm-estado pm-estado--cerrado pm-estado--cab"><i class="fa-solid fa-ban" aria-hidden="true"></i> <span class="if-badge-pre">INVENTARIO BARRA </span>ANULADO</span>'
                        : '<span class="pm-estado pm-estado--cerrado pm-estado--cab"><i class="fa-solid fa-lock" aria-hidden="true"></i> <span class="if-badge-pre">INVENTARIO BARRA </span>CERRADO</span>'));

            // Artículos contados = productos con al menos una entrada de conteo
            // de ALGÚN usuario (unión, no suma) — dato ya en memoria.
            const productosContados = new Set();
            Object.values(allUsersAuditoria).forEach(function(u) {
                Object.keys(u.conteo || {}).forEach(function(pid) { productosContados.add(pid); });
            });
            var _pctCont = products.length ? Math.min(100, Math.round(productosContados.size / products.length * 100)) : 0;

            // ── 1. Estado y avance ──────────────────────────────────────────
            var desplegada = _ifDetalleAbierto(inv);
            let html = '<div class="if-card' + (desplegada ? '' : ' if-card--plegada') + '">';
            // v5.56 — con el menú ⋮ (Anular / Restaurar) el título y el botón comparten renglón y el estado baja a la línea
            // siguiente: título + estado + botón no caben juntos en 390 px sin partir el título en dos.
            var _tituloInv = '<button type="button" class="if-titulo" data-if-detalle aria-expanded="' + (desplegada ? 'true' : 'false') + '">'
                + '<span class="if-card__titulo">#' + (inv.numero || '—') + ' · Inventario Barra</span>'
                + '<i class="fa-solid fa-chevron-down if-titulo__flecha" aria-hidden="true"></i></button>';
            html += '<div class="if-cab">' + _tituloInv + _ifMenuInventarioHtml(inv) + '</div>';
            html += badge;
            // v5.90 — el avance sale del conteo cargado en la app: solo vale para el inventario ABIERTO. En uno que ya
            // no se cuenta puede no estar cargado y mostraría un número engañoso (0 / N), así que no se pinta.
            if (inventarioAbierto(inv)) {
                var _nAreas = AREAS_CONTEO.length || 1, _nCerr = auditoriaTotalAreasCompletadas();
                var _pctA = Math.min(100, Math.round(_nCerr / _nAreas * 100));
                html += '<div class="if-avance-areas if-siempre"><div class="if-avance__txt"><span>' + _nCerr + ' de ' + _nAreas + ' áreas completadas</span><span>' + _pctA + '%</span></div>'
                     +  '<div class="pm-progreso" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + _pctA + '" aria-label="Áreas completadas">'
                     +  '<div class="pm-progreso__barra" style="width:' + _pctA + '%;"></div></div></div>';
                html += '<div class="if-avance">'
                     +  '<div class="if-avance__txt"><span>Artículos contados</span><span>' + productosContados.size + ' / ' + products.length + '</span></div>'
                     +  '<div class="pm-progreso" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + _pctCont + '" aria-label="Avance del conteo">'
                     +  '<div class="pm-progreso__barra" style="width:' + _pctCont + '%;"></div></div></div>';
            }

            // ── 2. Datos: una fila por dato ─────────────────────────────────
            html += '<dl class="if-datos">';
            var dato = function(etiqueta, valor, claseValor, claseDato) {
                return '<div class="if-dato' + (claseDato ? ' ' + claseDato : '') + '"><dt>' + etiqueta + '</dt><dd' + (claseValor ? ' class="' + claseValor + '"' : '') + '>' + valor + '</dd></div>';
            };
            // R7: lo que el formulario dejó escrito — se lee a la defensiva: los
            // inventarios anteriores a R7 no tienen estos campos.
            if (inv.fechaRecuento) {
                var _cl = (typeof clasificarRecuento === 'function') ? clasificarRecuento(inv.fechaRecuento) : null;
                html += dato('Recuento',
                    escapeHtml(inv.fechaRecuento)
                    + (_cl && typeof etiquetaSemana === 'function' ? '<span class="if-dato__semana"> · ' + escapeHtml(etiquetaSemana(inv.fechaRecuento)) + '</span>' : '')
                    + (_cl && _cl.cierraSemana ? ' · <span style="color:var(--ok);font-weight:700;">cierra semana</span>' : '')
                    // FASE 13 — el corte de fin de mes es una condición aparte
                    // (puede darse sola o junto con "cierra semana"), así que
                    // lleva su propio indicador en vez de pisar al anterior.
                    + (_cl && _cl.esCorteMensual ? ' · <span style="color:var(--book);font-weight:700;">corte de mes</span>' : ''), '', 'if-dato--recuento');
            } else {
                // H-40 (hotfix 4.9): inventarios anteriores a R7/FASE 3 no tienen
                // fechaRecuento y, tal cual, nunca se podrán contabilizar.
                // Mientras siga abierto, el admin puede registrarla una vez.
                html += dato('Recuento', '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> No registrado (inventario creado antes de esta regla)', 'if-dato--aviso');
            }
            html += dato('Creado', escapeHtml(new Date(inv.fechaCreacion).toLocaleDateString('es-MX')) + ' · '
                         + escapeHtml(inv.creadoPorNombre || '—') + (inv.creadoPorRol ? ' (' + escapeHtml(inv.creadoPorRol) + ')' : ''));
            if (esCerrado) {
                html += dato('Cerrado', _cerradoTexto(inv.fechaCierre, inv.cerradoPorNombre));
            }
            if (Array.isArray(inv.warehousesSnapshot) && inv.warehousesSnapshot.length) {
                html += dato('Áreas', escapeHtml(inv.warehousesSnapshot.map(function(a) {
                    return (typeof areasAuditoria !== 'undefined' && areasAuditoria[a]) ? areasAuditoria[a] : a;
                }).join(', ')), '', 'if-dato--areas');
            }
            // Cuántas personas tienen algo contado: es el dato que el admin mira
            // antes de cerrar (cerrar con gente contando pierde su trabajo).
            var _contando = (typeof _usuariosContando === 'function') ? _usuariosContando() : 0;
            if (!esCerrado) {
                html += dato('Usuarios contando', String(_contando), _contando ? 'if-dato--resalte' : '');
            }
            html += '</dl>';
            if (inv.comentario) {
                html += '<div class="if-comentario">' + escapeHtml(inv.comentario) + '</div>';
            }

            if (_esInventarioHuerfano()) {
                html += '<div class="pm-paso pm-paso--aviso if-siempre" role="status"><div class="pm-paso__titulo"><i class="fa-solid fa-folder-open" aria-hidden="true"></i> Inventario abandonado</div>'
                     +  '<div class="pm-paso__txt">Este inventario quedó abierto de una versión anterior y no pertenece a la sesión actual: '
                     +  'sus conteos ya no existen. Ciérralo con el botón del final ("Cerrar inventario abandonado") y después crea el nuevo.</div></div>';
            }

            // ── 3. Acciones de consulta, apiladas a lo ancho ────────────────
            var acc = '';
            if (!inv.fechaRecuento && !esCerrado && isAdmin() && hasPermission('inventory.create')) {
                acc += _ifBtn('bt--secundario', '<i class="fa-solid fa-calendar-days" aria-hidden="true"></i> Registrar fecha de recuento', 'onclick="abrirModalRegistrarFechaRecuento()"');
            }
            // RECONTEO — solo admin, mientras el inventario esté abierto.
            if (isAdmin() && !esCerrado && !_esInventarioHuerfano()) {
                acc += _ifBtn('bt--primario', '<i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i> Reconteo', 'data-rc-accion="iniciar"');
            }
            if (isAdmin()) {
                acc += _ifBtn('bt--secundario', '<i class="fa-solid fa-clipboard-list" aria-hidden="true"></i> Reconteos', 'data-rc-accion="historial"');
            }
            if (hasPermission('inventory.history')) {
                acc += _ifBtn('bt--secundario', '<i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i> Historial', _IF_ABRIR_HISTORIAL);
            }
            // FASE 11B — rompe el conteo ciego (muestra el consolidado de
            // todos los que están contando), así que usa el mismo permiso
            // que ya protege "ver todos los conteos". Solo mientras el
            // inventario sigue SINCRONIZADO: cerrado, es cosa del Historial.
            if (hasPermission('inventory.viewAll') && !esCerrado) {
                acc += _ifBtn('bt--secundario', '<i class="fa-solid fa-file-chart-column" aria-hidden="true"></i> Físico vs Sistema',
                    'onclick="auditoriaIrAFisicoVsSistema()"');
            }
            if (acc) html += '<div class="bt-pila bt-pila--rejilla">' + acc + '</div>';

            html += _renderSiguientePasoInventario(inv);
            html += '</div>';
            return html;
        }

        // HOTFIX 4.20 — ¿Lo que se ve es un inventario abierto que NO es el de
        // la sesión vigente? (huérfano de una versión anterior, p. ej. #102).
        function _esInventarioHuerfano() {
            return !!(_inventarioActivo && inventarioAbierto(_inventarioActivo) && _inventarioActivoId
                      && _auditoriaSessionId && String(_inventarioActivoId) !== String(_auditoriaSessionId));
        }

        /**
         * Zona de peligro: "Cerrar Inventario Físico" va SOLO y AL FINAL de la
         * pantalla, después de las áreas — que es donde termina el trabajo —
         * y lejos de "Reconteo", con el que antes compartía fila.
         */
        function _renderZonaCerrarInventario() {
            var inv = _inventarioActivo;
            if (!inv || !inventarioAbierto(inv)) return '';
            if (!(isAdmin() && hasPermission('inventory.closeGlobal'))) return '';
            if (_esInventarioHuerfano()) {
                return '<div class="bt-zona-peligro">'
                     + '<button type="button" onclick="cerrarInventarioHuerfanoActivo()" class="bt bt--peligro"><i class="fa-solid fa-folder-open" aria-hidden="true"></i> Cerrar inventario abandonado #' + (inv.numero || '—') + '</button>'
                     + '<p class="bt-nota">Quedó abierto de una versión anterior y ya no tiene conteos. Se cierra sin contabilizar.</p>'
                     + '</div>';
            }
            return '<div class="bt-zona-peligro">'
                 + '<button type="button" onclick="cerrarInventarioFisico()" class="bt bt--peligro"><i class="fa-solid fa-lock" aria-hidden="true"></i> Cerrar Inventario Físico</button>'
                 + '<p class="bt-nota">Congela los conteos de todas las áreas. No se puede deshacer.</p>'
                 + '</div>';
        }

        // ── Siguiente paso de un inventario que ya no se cuenta ─────────────
        //
        //  Antes, al cerrar un inventario el encabezado de Conteo se quedaba
        //  mudo: ni "Contabilizar" (vivía tres pantallas más adentro:
        //  Historial → inventario → Contabilizar) ni "Crear el siguiente".
        //  Y tras contabilizar, la app creía que el inventario seguía abierto
        //  y no dejaba crear otro. Aquí se dice qué toca hacer ahora y se
        //  ofrece el botón para hacerlo, sin salir de Conteo.
        //
        //  Solo pinta. La regla de si se puede contabilizar es
        //  evaluarContabilizable(); la acción es contabilizarInventario(), la
        //  misma que usa el Historial.
        function _renderSiguientePasoInventario(inv) {
            if (!inv || inventarioAbierto(inv)) return '';
            var ev          = evaluarContabilizable(inv);
            var puedeContab = hasPermission('inventory.post');
            var semana = function(id) {
                return (id && typeof etiquetaSemana === 'function') ? etiquetaSemana(id) : ('semana ' + (id || '—'));
            };
            // FASE 13 — un domingo-fin-de-mes genera dos destinos a la vez;
            // esto arma la frase ("stock inicial de la semana X" / "corte
            // contable del mes X" / las dos) una sola vez para los tres
            // estados (hecho, pendiente, bloqueado) de abajo.
            // FASE 14 — tercer destino posible: el ancla del Total (fin de mes
            // entre semana o recuento de mitad de semana).
            var destinos = function(semanaId, mesId, anclaFecha) {
                var partes = [];
                if (semanaId)   partes.push('el stock inicial de la ' + escapeHtml(semana(semanaId)));
                if (mesId)      partes.push('el corte contable del mes ' + escapeHtml(mesId));
                if (anclaFecha) partes.push('el punto de partida (ancla) del Total desde el ' + escapeHtml(anclaFecha));
                return partes.length ? partes.join(' y ') : 'el stock inicial de la ' + escapeHtml(semana(null));
            };
            var h = '';
            if (inv.anulado === true) {
                h += '<div class="pm-paso pm-paso--aviso" role="status">'
                   + '<div class="pm-paso__titulo"><i class="fa-solid fa-ban" aria-hidden="true"></i> Inventario anulado</div>'
                   + '<div class="pm-paso__txt">' + escapeHtml(inv.motivoAnulacion || 'Sin motivo registrado')
                   + (inv.anuladoPorNombre ? ' · ' + escapeHtml(inv.anuladoPorNombre) : '')
                   + (inv.anuladoEn ? ' · ' + escapeHtml(new Date(inv.anuladoEn).toLocaleDateString('es-MX')) : '')
                   + '. No se puede contabilizar. Los datos se conservan.</div>';
                return h + '</div>';
            }

            if (ev.hecho) {
                h += '<div class="pm-paso pm-paso--hecho" role="status">'
                   + '<div class="pm-paso__titulo"><i class="fa-solid fa-book" aria-hidden="true"></i> Contabilizado</div>'
                   + '<div class="pm-paso__txt">Su resultado ya es ' + destinos(ev.semanaDestino, ev.mesDestino, ev.anclaDestino)
                   + (inv.contabilizadoEn ? ' · ' + escapeHtml(new Date(inv.contabilizadoEn).toLocaleDateString('es-MX')) : '')
                   + '. Queda de solo lectura.</div>';
                h += '</div>';
                return h;
            }

            if (ev.puede) {
                h += '<div class="pm-paso pm-paso--pendiente">'
                   + '<div class="pm-paso__titulo"><i class="fa-solid fa-book" aria-hidden="true"></i> Siguiente paso: contabilizar</div>'
                   + '<div class="pm-paso__txt">'
                   + (puedeContab
                        ? 'El resultado físico de este inventario pasará a ser ' + destinos(ev.semanaDestino, ev.mesId, ev.anclaFecha)
                          + '. <b>Es irreversible</b>: no se corrige ni se deshace.'
                          + (ev.haceAncla ? ' Si ya existe un corte más nuevo, el ancla no se crea (y un recuento de mitad de semana no se contabiliza).' : '')
                        : 'Pendiente de que administración lo contabilice como ' + destinos(ev.semanaDestino, ev.mesId, ev.anclaFecha) + '.')
                   + '</div>';
                var acc = '';
                if (puedeContab) {
                    var etiquetaBtn = (ev.haceSemanal && ev.haceMensual) ? '<i class="fa-solid fa-book" aria-hidden="true"></i> Contabilizar (semana + mes)'
                                     : (ev.haceMensual ? '<i class="fa-solid fa-calendar-days" aria-hidden="true"></i> Contabilizar cierre de mes'
                                     : (ev.haceAncla ? '<i class="fa-solid fa-book" aria-hidden="true"></i> Contabilizar como ancla del Total'
                                                     : '<i class="fa-solid fa-book" aria-hidden="true"></i> Contabilizar'));
                    acc += '<button type="button" class="bt bt--primario" data-inv-accion="contabilizar">' + etiquetaBtn + '</button>';
                }
                if (acc) h += '<div class="pm-paso__acc">' + acc + '</div>';
                h += '</div>';
                return h;
            }

            // Cerrado, pero no se puede contabilizar (recuento a media semana,
            // o inventario anterior a que se guardara la semana). Se dice por
            // qué, con el mismo texto que usa el Historial.
            h += '<div class="pm-paso pm-paso--aviso">'
               + '<div class="pm-paso__titulo"><i class="fa-solid fa-lock" aria-hidden="true"></i> Inventario cerrado</div>'
               + '<div class="pm-paso__txt">'
               + (puedeContab ? '<i class="fa-solid fa-book" aria-hidden="true"></i> No se puede contabilizar. ' + escapeHtml(ev.motivo) : 'Queda de solo lectura.')
               + '</div>';
            h += '</div>';
            return h;
        }

        // v5.90 — crear el siguiente: botón propio, fuera de la tarjeta. Mismos permisos y misma función que antes.
        // Es el primario salvo que todavía falte contabilizar (entonces el primario es «Contabilizar»).
        function _ifBotonNuevoHtml() {
            var inv = _inventarioActivo;
            if (!inv || inventarioAbierto(inv) || !(isAdmin() && hasPermission('inventory.create'))) return '';
            var falta = inv.anulado !== true && inv.estado !== 'CONTABILIZADO' && evaluarContabilizable(inv).puede;
            return '<button type="button" class="bt ' + (falta ? 'bt--secundario' : 'bt--primario') + ' if-nuevo" onclick="abrirModalNuevoInventario()">'
                 + '<i class="fa-solid fa-plus" aria-hidden="true"></i> Nuevo inventario</button>';
        }

        // ── v5.90 — Filtros de Conteo (estado y rango de fechas), como en el portal de operaciones ──
        //  Sin filtro, la pantalla es la de siempre. Con filtro, en lugar de la tarjeta se listan los inventarios que
        //  coinciden: el activo más los del Historial (misma consulta y mismas reglas de quién ve qué). Solo lee.
        var _ifFiltro = { estado: 'todos', desde: '', hasta: '' };
        var _ifDetalleDesdeConteo = false;
        function _ifHayFiltro() { return _ifFiltro.estado !== 'todos' || !!_ifFiltro.desde || !!_ifFiltro.hasta; }
        function _ifEstadoDe(inv) {
            if (inv.anulado === true) return 'anulado';
            if (inv.estado === 'CONTABILIZADO') return 'contabilizado';
            return inventarioAbierto(inv) ? 'sincronizado' : 'cerrado';
        }
        /** Fecha de recuento (AAAA-MM-DD); los inventarios antiguos no la tienen y usan la de creación. */
        function _ifFechaDe(inv) {
            if (inv.fechaRecuento) return String(inv.fechaRecuento).slice(0, 10);
            var d = new Date(inv.fechaCreacion);
            if (isNaN(d.getTime())) return '';
            return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        }
        var _ifFiltrosVer = false;
        function _ifFiltrosAbiertos() { return _ifFiltrosVer || _ifHayFiltro(); }
        function _ifFiltrosBotonHtml() {
            if (!hasPermission('inventory.history')) return '';
            return '<button type="button" class="bt bt--secundario if-filtros-btn" data-if-filtros-ver aria-expanded="' + (_ifFiltrosAbiertos() ? 'true' : 'false') + '">'
                 + '<i class="fa-solid fa-sliders" aria-hidden="true"></i> Filtros</button>';
        }
        function _ifFiltrosHtml() {
            if (!hasPermission('inventory.history') || !_ifFiltrosAbiertos()) return '';
            var opciones = [['todos', 'Todos los estados'], ['sincronizado', 'Sincronizado'], ['cerrado', 'Cerrado'], ['contabilizado', 'Contabilizado']];
            if (isAdmin()) opciones.push(['anulado', 'Anulado']);
            var h = '<section class="if-filtros" aria-label="Filtros de inventarios">'
                  + '<label class="if-filtros__campo if-filtros__campo--ancho"><span>Estado</span><select data-if-filtro="estado">';
            opciones.forEach(function(o) {
                h += '<option value="' + o[0] + '"' + (_ifFiltro.estado === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
            });
            h += '</select></label>'
               + '<label class="if-filtros__campo"><span>Desde</span><input type="date" data-if-filtro="desde" value="' + escapeHtml(_ifFiltro.desde) + '"></label>'
               + '<label class="if-filtros__campo"><span>Hasta</span><input type="date" data-if-filtro="hasta" value="' + escapeHtml(_ifFiltro.hasta) + '"></label>';
            if (_ifHayFiltro()) h += '<button type="button" class="bt bt--secundario if-filtros__limpiar" data-if-filtro-limpiar>Quitar filtros</button>';
            return h + '</section>';
        }
        function _ifResultadosHtml() {
            var h = '<div class="if-card if-resultados">';
            if (_historialInventarios === null) {
                if (typeof _asegurarHistorialCargado === 'function') _asegurarHistorialCargado();
                return h + '<p class="pm-nota" style="margin:0;"><i class="fa-solid fa-hourglass" aria-hidden="true"></i> Buscando inventarios…</p></div>';
            }
            var activo = _inventarioActivo;
            var activoId = activo ? String(_ifIdDe(activo)) : null;
            var lista = _historialInventarios.filter(function(i) { return String(i.inventoryId) !== activoId; });
            if (!isAdmin()) {
                lista = lista.filter(function(i) {
                    return Array.isArray(i.participantesUids) && i.participantesUids.indexOf(currentUserUid) !== -1;
                });
            }
            if (activo) lista.unshift(activo);
            lista = lista.filter(function(i) {
                var estado = _ifEstadoDe(i), fecha = _ifFechaDe(i);
                if (estado === 'anulado' && !isAdmin()) return false;
                if (_ifFiltro.estado !== 'todos' && estado !== _ifFiltro.estado) return false;
                if (_ifFiltro.desde && fecha < _ifFiltro.desde) return false;
                if (_ifFiltro.hasta && fecha > _ifFiltro.hasta) return false;
                return true;
            });
            var TEXTO = { sincronizado: 'Sincronizado', cerrado: 'Cerrado', contabilizado: 'Contabilizado', anulado: 'Anulado' };
            if (!lista.length) h += '<p class="pm-nota" style="margin:0;">Ningún inventario coincide con los filtros.</p>';
            lista.forEach(function(i) {
                var estado = _ifEstadoDe(i);
                var id = activo && i === activo ? activoId : String(i.inventoryId);
                h += '<button type="button" class="rc-hist if-resultado' + (estado === 'anulado' ? ' rc-hist--anulado' : '') + '" data-if-resultado="' + escapeHtml(id) + '">'
                   + '<span class="rc-hist__fila"><span class="rc-hist__titulo">#' + (Number(i.numero) || 0) + ' · Inventario Barra</span>'
                   + UI.badge(estado === 'contabilizado' ? 'contabilizado' : 'cerrado', { texto: TEXTO[estado] }) + '</span>'
                   + '<span class="rc-hist__dato">Fecha: ' + escapeHtml(_ifFechaDe(i).split('-').reverse().join('/')) + '</span></button>';
            });
            if (typeof _historialHayMas !== 'undefined' && _historialHayMas) {
                h += '<button type="button" class="bt bt--secundario" onclick="historialVerMas()">Buscar en inventarios más antiguos</button>';
            }
            return h + '</div>';
        }
        document.addEventListener('change', function(e) {
            var c = e.target && e.target.closest ? e.target.closest('[data-if-filtro]') : null;
            if (!c) return;
            var habia = _ifHayFiltro();
            _ifFiltro[c.getAttribute('data-if-filtro')] = c.value;
            if (!habia && _ifHayFiltro()) _historialInventarios = null;   // al empezar a filtrar, datos frescos
            renderTab();
        });
        document.addEventListener('click', function(e) {
            var t = e.target && e.target.closest ? e.target : null;
            if (!t) return;
            if (t.closest('[data-if-filtros-ver]')) {
                // cerrar el panel también quita el filtro: nunca queda uno aplicado sin verse
                if (_ifFiltrosAbiertos()) { _ifFiltrosVer = false; _ifFiltro = { estado: 'todos', desde: '', hasta: '' }; }
                else _ifFiltrosVer = true;
                renderTab(); return;
            }
            if (t.closest('[data-if-filtro-limpiar]')) { _ifFiltro = { estado: 'todos', desde: '', hasta: '' }; renderTab(); return; }
            var r = t.closest('[data-if-resultado]');
            if (!r) return;
            var id = r.getAttribute('data-if-resultado');
            if (_inventarioActivo && id === String(_ifIdDe(_inventarioActivo))) {   // el activo: volver a su tarjeta, desplegada
                _ifFiltro = { estado: 'todos', desde: '', hasta: '' };
                _ifDetalleAbierto(_inventarioActivo); _ifDetalle.abierto = true;
                renderTab();
                return;
            }
            _ifDetalleDesdeConteo = true;
            auditoriaVerDetalleCerrado(id);
        });

        // Contabilizar desde Conteo: acción delegada, sin onclick en línea. El
        // id se toma al hacer clic de _inventarioActivoId —el inventario que
        // está escuchando la app— y no de un atributo pintado en el HTML, que
        // podría haberse quedado viejo si el inventario activo cambió.
        document.addEventListener('click', function(e) {
            var b = e.target && e.target.closest ? e.target.closest('[data-inv-accion="contabilizar"]') : null;
            if (!b) return;
            if (!_inventarioActivo || !_inventarioActivoId) return;
            // Evita el doble toque mientras se prepara. El servidor ya es
            // idempotente (el inicial solo se puede crear una vez); esto evita
            // además dos ventanas de confirmación seguidas. Se rehabilita solo:
            // si el administrador cancela la confirmación, tiene que poder
            // volver a intentarlo sin salir de la pantalla.
            if (b.disabled) return;
            b.disabled = true;
            setTimeout(function() { b.disabled = false; }, 2000);
            contabilizarInventario(_inventarioActivoId, _inventarioActivo.numero);
        });

        // Historial — carga bajo demanda (ver _cargarHistorialInventarios).
        // Admin ve todos los cerrados; usuario normal ve solo aquellos donde
        // participó (filtrado por participantesUids, ya viene en el doc — sin
        // leer snapshots para armar la lista).
        // v5.55 — el Historial oculta los inventarios ANULADOS; administración los puede mostrar (para restaurarlos).
        var _historialMostrarAnulados = false;
        function historialAlternarAnulados() { _historialMostrarAnulados = !_historialMostrarAnulados; renderTab(); }
        window.historialAlternarAnulados = historialAlternarAnulados;

        function renderHistorialInventarios() {
            // v5.43 — encabezado común (UI.cabecera) con Volver a la izquierda, fuera de la tarjeta.
            let html = '<div class="audit-screen">'
                     + UI.cabecera('Historial de inventarios', 'Inventarios físicos cerrados y contabilizados.',
                                   { volver: 'auditoriaVolverASeleccion()', volverEtiqueta: 'Volver a Conteo' })
                     + '<div class="if-card">';

            if (_historialInventarios === null) {
                html += '<p class="pm-nota" style="margin:0;"><i class="fa-solid fa-hourglass" aria-hidden="true"></i> Cargando historial…</p></div></div>';
                if (typeof _asegurarHistorialCargado === 'function') _asegurarHistorialCargado();
                return html;
            }

            let lista = _historialInventarios;
            if (!isAdmin()) {
                lista = lista.filter(function(inv) {
                    return Array.isArray(inv.participantesUids) && inv.participantesUids.indexOf(currentUserUid) !== -1;
                });
            }
            // v5.55 — los anulados no se ven salvo que administración pida «Mostrar anulados».
            var _nAnulados = lista.filter(function(inv) { return inv.anulado === true; }).length;
            if (!(isAdmin() && _historialMostrarAnulados)) lista = lista.filter(function(inv) { return inv.anulado !== true; });
            if (isAdmin() && _nAnulados > 0) {
                html += '<button type="button" class="bt bt--secundario if-hist-anulados" aria-pressed="' + (_historialMostrarAnulados ? 'true' : 'false') + '" onclick="historialAlternarAnulados()">'
                      + '<i class="fa-solid fa-ban" aria-hidden="true"></i> ' + (_historialMostrarAnulados ? 'Ocultar anulados' : 'Mostrar anulados (' + _nAnulados + ')') + '</button>';
            }

            if (lista.length === 0) {
                html += '<p class="pm-nota" style="margin:0;">' + (isAdmin() ? 'Todavía no hay inventarios cerrados ni contabilizados.' : 'Todavía no participaste en ningún inventario cerrado.') + '</p>';
            } else {
                html += '<div class="if-areas">';
                lista.forEach(function(inv) {
                    html += '<div class="rc-hist' + (inv.anulado === true ? ' rc-hist--anulado' : '') + '" onclick="auditoriaVerDetalleCerrado(\'' + jsArg(inv.inventoryId) + '\')">';
                    html += '<div class="rc-hist__fila"><span class="rc-hist__titulo">#' + inv.numero + ' · Inventario Barra</span>';
                    // FASE 3 — un inventario contabilizado ya no es solo
                    // "cerrado": su resultado pasó a ser el inicial de la
                    // semana siguiente, y eso se ve de un vistazo.
                    var _contab = (inv.estado === 'CONTABILIZADO');
                    html += UI.badge(_contab ? 'contabilizado' : 'cerrado', {
                        texto: inv.anulado === true ? 'Anulado' : (_contab ? 'Contabilizado' : (inv.cierreTipo === 'abandonado' ? 'Cerrado · abandonado' : 'Cerrado'))
                    });
                    html += '</div>';
                    html += '<div class="rc-hist__dato">Fecha: ' + new Date(inv.fechaCreacion).toLocaleDateString('es-MX') + ' &nbsp;·&nbsp; Artículos: ' + (inv.totalProductos || '—') + '</div>';
                    if (inv.anulado === true) {
                        html += '<div class="rc-hist__dato"><i class="fa-solid fa-ban" aria-hidden="true"></i> ' + escapeHtml(inv.motivoAnulacion || 'Sin motivo') + '</div>';
                    }
                    if (_contab && inv.semanaDestino) {
                        html += '<div class="rc-hist__dato" style="color:var(--accent);font-weight:600;"><i class="fa-solid fa-book" aria-hidden="true"></i> Inicial de la semana '
                             +  escapeHtml(inv.semanaDestino) + '</div>';
                    }
                    // FASE 13 — el corte mensual es un segundo destino,
                    // independiente del semanal: se muestra aparte para que
                    // un domingo-fin-de-mes no esconda que también generó un
                    // corte contable.
                    if (_contab && inv.mesDestino) {
                        html += '<div class="rc-hist__dato" style="color:var(--book);font-weight:600;"><i class="fa-solid fa-calendar-days" aria-hidden="true"></i> Corte mensual '
                             +  escapeHtml(inv.mesDestino) + '</div>';
                    }
                    // FASE 14 — ancla del Total (fin de mes entre semana o mitad de semana).
                    if (_contab && inv.anclaDestino) {
                        html += '<div class="rc-hist__dato" style="color:var(--accent);font-weight:600;"><i class="fa-solid fa-book" aria-hidden="true"></i> Ancla del Total '
                             +  escapeHtml(inv.anclaDestino) + '</div>';
                    }
                    html += '</div>';
                });
                html += '</div>';
                if (typeof _historialHayMas !== 'undefined' && _historialHayMas) {
                    html += '<button type="button" class="bt bt--secundario" onclick="historialVerMas()">Ver inventarios más antiguos</button>';
                }
            }
            html += '</div></div>';
            return html;
        }

        // ══════════════════════════════════════════════════════════════════
        //  FASE 11B — FÍSICO VS SISTEMA
        //  La lógica vive en js/49-fisico-vs-sistema.js (capa pura); aquí
        //  solo se pinta y se conecta a la barra de búsqueda unificada
        //  (06-busqueda-ui.js), igual que Historial y Reconteos.
        // ══════════════════════════════════════════════════════════════════

        function _fvsNum(n) {
            return (typeof n === 'number')
                ? n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                : '—';
        }
        function _fvsMoneda(n) {
            if (typeof n !== 'number') return '—';
            // El signo va ANTES del símbolo ($-250.00 se lee como un precio
            // raro; -$250.00 se lee como lo que es: un faltante en dinero).
            if (typeof biDinero === 'function') return biDinero(n);   // D6: misma regla, formateador común
            var neg = n < 0;
            return (neg ? '-' : '') + '$' + Math.abs(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }
        /** 'menor_mayor' (predeterminado) | 'mayor_menor' («Ordenar» = por grupo mayor → menor, o el chip antiguo). */
        function _fvsOrden() {
            return (_fvsVista.ordenDesc || BusquedaUI.filtroActivo('fvs', 'orden_desc')) ? 'mayor_menor' : 'menor_mayor';
        }

        /** v5.93 — «Estado» (varios): Faltante, Sobrante, Coincide (según la diferencia) y Sin contar. Vacío = todos. */
        var FVS_ESTADOS = [['faltante', 'Faltante'], ['sobrante', 'Sobrante'], ['coincide', 'Coincide'], ['sin_contar', 'Sin contar']];
        function _fvsEsEstado(f, e, tol) {
            return e === 'sin_contar' ? f.estado === 'sin_contar' : _fvsTono(f, tol) === e;
        }

        /** Aplica el filtro de Estado (y la búsqueda) sobre las filas ya calculadas. «Solo con diferencias» = Faltante + Sobrante. */
        function _buscarFvs(datos) {
            var tol = (typeof EXISTENCIA_TOLERANCIA === 'number') ? EXISTENCIA_TOLERANCIA : 0.001;
            var est = _fvsVista.estados;
            return _motorFvs.buscar(datos.filas, _fvsSearchTerm, {
                filtro: est.length ? function(f) { return est.some(function(e) { return _fvsEsEstado(f, e, tol); }); } : null
            });
        }

        // ── v5.27 — tarjetas tipo reconteo, con todas las áreas ──────────────

        function _fvsAreasLista() {
            return (typeof AREAS_CONTEO !== 'undefined' && AREAS_CONTEO.length) ? AREAS_CONTEO.slice() : ['almacen', 'barra1', 'barra2'];
        }

        function _fvsEtiquetaArea(a) {
            if (typeof areasAuditoria !== 'undefined' && areasAuditoria && areasAuditoria[a]) return areasAuditoria[a];
            if (typeof areas !== 'undefined' && areas && areas[a]) return areas[a];
            return a;
        }

        function _fvsUsaBotella(p) {
            return !!(p && typeof tieneConversion === 'function' && tieneConversion(p));
        }

        function _fvsFmtCant(p, n) {
            if (typeof n !== 'number') return '—';
            return _fvsUsaBotella(p) ? n.toFixed(2) : String(Math.round(n * 1000) / 1000);
        }

        function _fvsDesglose(p, reg) {
            if (!reg) return 'sin contar';
            if (_fvsUsaBotella(p)) {
                var ab = (reg.abiertas || []).filter(function(v) { return v > 0; });
                return (reg.enteras || 0) + ' ent' + (ab.length ? ' · ' + ab.length + ' ab' : '');
            }
            return (p && p.unit) ? String(p.unit) : '';
        }

        /**
         * Solo administración corrige desde aquí (decisión de Eduardo,
         * 12-oct-2026: corrección DIRECTA, sin pasar por el reconteo), y solo
         * con el Inventario Físico abierto: un CERRADO es inmutable.
         */
        function _fvsPuedeCorregir() {
            return typeof isAdmin === 'function' && isAdmin()
                && typeof _inventarioActivo !== 'undefined' && !!_inventarioActivo
                && typeof inventarioAbierto === 'function' && inventarioAbierto(_inventarioActivo)
                && typeof _auditoriaSessionId !== 'undefined' && !!_auditoriaSessionId;
        }

        // ── v5.35 — tabla compacta, filtro por grupo y «Diferencias ↑» ──────
        //  Pedido de Eduardo (26-oct-2026): la misma información que tenían
        //  las tarjetas (nombre, ID, unidad, lo contado por área con su
        //  desglose, físico, sistema, diferencia con su etiqueta y neto en
        //  dinero), en una tabla densa. En el teléfono se desplaza a lo ancho
        //  con la columna del producto fija.
        //  El estado de la vista (grupo elegido, orden) vive SOLO en memoria:
        //  no se guarda, no se sincroniza y se reinicia al salir con Volver.
        // v5.45 — también: pestaña (comparativo | muestreo), grupos plegados y
        // selección múltiple. Todo en memoria, como el resto de la vista.
        var _fvsVista = { grupos: [], estados: [], abiertas: {}, difAsc: false, difDesc: false, tab: 'comparativo', colapsados: {}, sel: {},
                          muDesv: 'todas', muGrupo: null, muRev: 'todos',   // v5.52 — filtros de la pestaña Muestreo (solo memoria)
                          ordenDesc: false };   // D7 — «Ordenar ▾»: grupo de mayor a menor (solo memoria)
        var _fvsMuTerm = '';   // v5.52 — texto del buscador de Muestreo (propio: no pisa el del Comparativo)

        function fvsReiniciarVista() { _fvsVista.grupos = []; _fvsVista.estados = []; _fvsVista.ordenDesc = false; _fvsVista.difAsc = false; _fvsVista.difDesc = false; _fvsVista.tab = 'comparativo'; _fvsVista.colapsados = {}; _fvsVista.abiertas = {}; _fvsVista.sel = {}; _fvsVista.muDesv = 'todas'; _fvsVista.muGrupo = null; _fvsVista.muRev = 'todos'; _fvsMuTerm = ''; }

        /** Compatibilidad: deja UN solo grupo («» = todos). La pantalla elige varios desde la hoja de filtros (v5.93). Solo cambia lo que se ve. */
        function fvsElegirGrupo(valor) {
            _fvsVista.grupos = (valor === undefined || valor === null || valor === '') ? [] : [String(valor)];
            renderTab();
        }

        /** «Diferencias ↑»: activa el orden global de menor a mayor; otro toque vuelve al orden por grupo. */
        function fvsAlternarDifAsc() {
            _fvsVista.difAsc = !_fvsVista.difAsc;
            if (_fvsVista.difAsc) _fvsVista.difDesc = false;   // un solo orden a la vez
            renderTab();
        }

        /** «Diferencias ↓» (v5.36): orden global de mayor a menor; otro toque vuelve al orden por grupo. */
        function fvsAlternarDifDesc() {
            _fvsVista.difDesc = !_fvsVista.difDesc;
            if (_fvsVista.difDesc) _fvsVista.difAsc = false;   // un solo orden a la vez
            renderTab();
        }

        /**
         * D7 (rediseño 2026-11) — «Ordenar ▾»: un solo selector con los cuatro
         * órdenes que antes estaban repartidos entre el chip «Mayor diferencia
         * primero» y los botones «Diferencias ↑/↓». Solo cambia la vista: fija
         * el mismo estado que lee la capa pura (difAsc, difDesc y el orden por
         * grupo), así que pantalla y Excel ordenan exactamente igual que antes.
         */
        var FVS_ORDENES = [
            { v: 'grupo_asc',  corto: 'Por grupo ↑',   t: 'Por grupo · menor → mayor' },
            { v: 'grupo_desc', corto: 'Por grupo ↓',   t: 'Por grupo · mayor → menor' },
            { v: 'plano_asc',  corto: 'Sin agrupar ↑', t: 'Sin agrupar · menor → mayor' },
            { v: 'plano_desc', corto: 'Sin agrupar ↓', t: 'Sin agrupar · mayor → menor' }
        ];

        /** Orden visible actual: 'grupo_asc' (predeterminado) | 'grupo_desc' | 'plano_asc' | 'plano_desc'. */
        function fvsOrdenActual() {
            if (_fvsVista.difAsc) return 'plano_asc';
            if (_fvsVista.difDesc) return 'plano_desc';
            return _fvsOrden() === 'mayor_menor' ? 'grupo_desc' : 'grupo_asc';
        }

        /** «Ordenar»: elige uno de los cuatro órdenes. Un valor desconocido no cambia nada. */
        function fvsElegirOrden(valor) {
            if (!FVS_ORDENES.some(function(o) { return o.v === valor; })) return;
            _fvsVista.difAsc = (valor === 'plano_asc');
            _fvsVista.difDesc = (valor === 'plano_desc');
            _fvsVista.ordenDesc = (valor === 'grupo_desc');
            delete BusquedaUI.filtros('fvs').orden_desc;   // un solo orden a la vez: el selector manda
            renderTab();
        }

        /** Opciones de la vista para la capa pura (las mismas para pantalla y Excel). */
        function _fvsOpcionesVista() {
            return { grupo: _fvsVista.grupos.length ? _fvsVista.grupos.slice() : null, difAsc: _fvsVista.difAsc, difDesc: _fvsVista.difDesc, orden: _fvsOrden() };
        }

        function _fvsTono(f, tol) {
            if (f.estado === 'pendiente') return 'pendiente';
            return f.diferencia < -tol ? 'faltante' : (f.diferencia > tol ? 'sobrante' : 'coincide');
        }

        function _fvsFilaHtml(f, tol, editable, areasL, conGrupo) {
            var p = (typeof products !== 'undefined' && Array.isArray(products)) ? products.find(function(x) { return x.id === f.id; }) : null;
            var pendiente = f.estado === 'pendiente';
            var tono = _fvsTono(f, tol);
            var etiqueta = { pendiente: 'Sin contar', faltante: 'Faltante', sobrante: 'Sobrante', coincide: 'Coincide' }[tono];
            // v5.40 — sin contar = 0 (regla de Eduardo): la cifra se calcula, y se dice que no se contó.
            if (f.estado === 'sin_contar') etiqueta += ' · sin contar';
            var marcado = !!_fvsVista.sel[f.id];
            var h = '<tr class="fvs-t__fila fvs-t__fila--' + tono + (marcado ? ' fvs-t__fila--sel' : '') + '" data-sbx-item>';
            // v5.45 — la casilla va DENTRO de la celda fija del producto: no agrega
            // columna (la tabla y su desplazamiento no cambian).
            h += '<th scope="row" class="fvs-t__prod"><span class="fvs-t__prodin">'
               + '<label class="fvs-t__selw"><input type="checkbox" class="fvs-t__chk" data-fvs-sel="' + escapeHtml(String(f.id)) + '"'
               + (marcado ? ' checked' : '') + ' aria-label="Seleccionar ' + escapeHtml(f.nombre) + '"></label>'
               + '<span class="fvs-t__protxt"><span class="fvs-t__nom">' + resaltarBusqueda(f.nombre, _fvsSearchTerm) + '</span>'
               + '<span class="fvs-t__sub">' + escapeHtml(String(f.id)) + (f.unidad ? ' · ' + escapeHtml(f.unidad) : '')
               + (conGrupo ? ' · ' + escapeHtml(f.grupo || 'General') : '') + '</span></span></span></th>';
            // v5.73 — Dif. y Neto van junto al producto: en el teléfono se leen sin deslizar la tabla.
            h += '<td class="fvs-t__dif fvs-t__dif--' + tono + '"><span class="fvs-t__difval num">'
               + (pendiente ? '—' : (f.diferencia > 0 ? '+' : '') + _fvsNum(f.diferencia)) + '</span>'
               + '<span class="fvs-t__etq">' + etiqueta + '</span></td>';
            h += '<td class="fvs-t__n fvs-t__neto fvs-t__dif--' + tono + ' num">' + (pendiente ? '—' : _fvsMoneda(f.neto)) + '</td>';
            areasL.forEach(function(area) {
                var reg = f.areas ? f.areas[area] : null;
                var cuerpo = '<span class="fvs-t__val num">' + (reg ? _fvsFmtCant(p, reg.total) : '—') + '</span>'
                           + '<span class="fvs-t__det">' + escapeHtml(_fvsDesglose(p, reg)) + '</span>';
                if (editable && p) {
                    h += '<td class="fvs-t__area"><button type="button" class="fvs-t__celda" data-fvs-accion="editar"'
                       + ' data-fvs-pid="' + escapeHtml(String(f.id)) + '" data-fvs-area="' + escapeHtml(area) + '"'
                       + ' aria-label="Corregir ' + escapeHtml(f.nombre) + ' en ' + escapeHtml(_fvsEtiquetaArea(area)) + '">'
                       + cuerpo + '<i class="fa-solid fa-pen fvs-t__lapiz" aria-hidden="true"></i></button></td>';
                } else {
                    h += '<td class="fvs-t__area"><span class="fvs-t__celda">' + cuerpo + '</span></td>';
                }
            });
            h += '<td class="fvs-t__n num">' + (pendiente ? '—' : _fvsNum(f.fisico)) + '</td>';
            h += '<td class="fvs-t__n num">' + _fvsNum(f.sistema) + '</td>';
            return h + '</tr>';
        }

        function _fvsCabeceraTabla(areasL) {
            var h = '<thead><tr><th scope="col" class="fvs-t__prod"><span class="fvs-t__prodin">'
                  + '<label class="fvs-t__selw"><input type="checkbox" class="fvs-t__chk" id="fvsSelTodos" data-fvs-sel-todos aria-label="Seleccionar todos los visibles"></label>'
                  + '<span class="fvs-t__protxt">Producto</span></span></th>'
                  + '<th scope="col" class="fvs-t__dif"><abbr title="Diferencia = físico − sistema">Dif.</abbr></th>'
                  + '<th scope="col" class="fvs-t__n">Neto</th>';   // v5.73 — junto al producto
            areasL.forEach(function(a) { h += '<th scope="col" class="fvs-t__area">' + escapeHtml(_fvsEtiquetaArea(a)) + '</th>'; });
            return h + '<th scope="col" class="fvs-t__n">Físico</th><th scope="col" class="fvs-t__n">Sistema</th></tr></thead>';
        }

        /** v5.93 — ≥ 1280 px: la tabla completa con las columnas por área; en teléfono y tableta, tarjetas compactas. */
        function _fvsEsTabla() {
            return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1280px)').matches;
        }

        /** Filas que quedan con Grupo y Estado (sin la búsqueda): la base de «N de M». */
        function _fvsTotalBase(datos) {
            var tol = (typeof EXISTENCIA_TOLERANCIA === 'number') ? EXISTENCIA_TOLERANCIA : 0.001;
            var est = _fvsVista.estados;
            return fisicoVsSistemaFiltrarGrupo(datos.filas, _fvsVista.grupos).filter(function(f) {
                return !est.length || est.some(function(e) { return _fvsEsEstado(f, e, tol); });
            }).length;
        }

        /**
         * v5.93 — tarjeta compacta (≈ 60 px). Lo importante primero: producto, DIFERENCIA con su etiqueta, y debajo
         * Físico · Sistema · Neto. El desglose por área (con el lápiz de corrección de administración) se abre al tocar.
         */
        function _fvsTarjetaHtml(f, tol, editable, areasL, conGrupo) {
            var p = (typeof products !== 'undefined' && Array.isArray(products)) ? products.find(function(x) { return x.id === f.id; }) : null;
            var tono = _fvsTono(f, tol);
            var sinC = f.estado === 'sin_contar';
            var etiqueta = { pendiente: 'Sin contar', faltante: 'Faltante', sobrante: 'Sobrante', coincide: 'Coincide' }[tono];
            var abierta = !!_fvsVista.abiertas[f.id], marcado = !!_fvsVista.sel[f.id];
            var id = escapeHtml(String(f.id));
            var h = '<div class="fvs-c fvs-c--' + tono + (marcado ? ' fvs-c--sel' : '') + (abierta ? ' fvs-c--abierta' : '') + '" data-sbx-item data-fvs-card="' + id + '">';
            h += '<label class="fvs-c__chk"><input type="checkbox" class="fvs-t__chk" data-fvs-sel="' + id + '"' + (marcado ? ' checked' : '')
               + ' aria-label="Seleccionar ' + escapeHtml(f.nombre) + '"></label>';
            h += '<button type="button" class="fvs-c__main" data-fvs-accion="abrir" data-fvs-pid="' + id + '" aria-expanded="' + abierta + '">'
               + '<span class="fvs-c__nom">' + resaltarBusqueda(f.nombre, _fvsSearchTerm) + '</span>'
               + '<span class="fvs-c__meta"><span>Fís <b class="num' + (sinC ? ' fvs-c__sc' : '') + '">' + (sinC ? 'sin contar' : _fvsNum(f.fisico)) + '</b></span>'
               + '<span>Sis <b class="num">' + _fvsNum(f.sistema) + '</b></span>'
               + '<b class="num fvs-t__dif--' + tono + '">' + _fvsMoneda(f.neto) + '</b>'
               + (conGrupo ? '<span class="fvs-c__g">' + escapeHtml(f.grupo || 'General') + '</span>' : '') + '</span></button>';
            h += '<div class="fvs-c__dif fvs-t__dif--' + tono + '"><b class="num">' + (f.diferencia > 0 ? '+' : '') + _fvsNum(f.diferencia) + '</b><span>' + etiqueta + '</span></div>';
            if (abierta) {
                h += '<div class="fvs-c__det"><span class="fvs-c__id">' + id + (f.unidad ? ' · ' + escapeHtml(f.unidad) : '') + '</span>';
                areasL.forEach(function(area) {
                    var reg = f.areas ? f.areas[area] : null;
                    var cuerpo = '<span class="fvs-c__an">' + escapeHtml(_fvsEtiquetaArea(area)) + '</span><b class="num">' + (reg ? _fvsFmtCant(p, reg.total) : '—') + '</b>'
                               + '<span class="fvs-c__ad">' + escapeHtml(_fvsDesglose(p, reg)) + '</span>';
                    if (editable && p) {
                        h += '<button type="button" class="fvs-c__area" data-fvs-accion="editar" data-fvs-pid="' + id + '" data-fvs-area="' + escapeHtml(area) + '"'
                           + ' aria-label="Corregir ' + escapeHtml(f.nombre) + ' en ' + escapeHtml(_fvsEtiquetaArea(area)) + '">'
                           + cuerpo + '<i class="fa-solid fa-pen fvs-c__lapiz" aria-hidden="true"></i></button>';
                    } else {
                        h += '<span class="fvs-c__area">' + cuerpo + '</span>';
                    }
                });
                h += '</div>';
            }
            return h + '</div>';
        }

        function _renderFvsResultados() {
            var datos = fisicoVsSistemaCalcular();
            if (!datos) {
                return {
                    html: '<p class="pm-nota" style="margin:0;font-size:.85rem;">No hay un Inventario Físico abierto (SINCRONIZADO) para comparar.</p>',
                    coincidencias: 0, total: 0
                };
            }
            var tol = (typeof EXISTENCIA_TOLERANCIA === 'number') ? EXISTENCIA_TOLERANCIA : 0.001;
            var r = _buscarFvs(datos);
            var lim = BusquedaUI.limite('fvs');
            var orden = _fvsOrden();
            var editable = _fvsPuedeCorregir();
            var html = '';

            // v5.45 — el resumen (KPIs), el aviso de stock operativo y la ayuda de
            // edición viven arriba, fuera de la región de búsqueda (_fvsKpisHtml).

            // v5.35 — el grupo elegido se aplica DESPUÉS de búsqueda y chips.
            var vista = fisicoVsSistemaOrdenVisible(r.items, _fvsOpcionesVista());
            var coinc = vista.filas.length;
            var total = _fvsTotalBase(datos);   // v5.93 — filas que quedan con Grupo y Estado, antes de la búsqueda

            if (coinc === 0) {
                return { html: html + BusquedaUI.vacio('fvs', 'productos'), coincidencias: 0, total: total };
            }

            var tabla = _fvsEsTabla();
            html += tabla ? BusquedaUI.resumen('fvs', coinc, total, 'producto', 'productos')
                          : '<div class="fvs-sum">' + BusquedaUI.resumen('fvs', coinc, total, 'producto', 'productos')
                            + '<label class="fvs-sum__todos"><input type="checkbox" class="fvs-t__chk" id="fvsSelTodos" data-fvs-sel-todos> Seleccionar todos</label></div>';
            // v5.73 — sin la leyenda del orden: «Ordenar ▾» ya lo dice.

            var areasL = _fvsAreasLista();
            var pintadas = 0;
            if (!tabla) {
                // v5.93 — teléfono y tableta: tarjetas compactas por grupo; el detalle por área se abre al tocar la tarjeta.
                var tarjetas = function(filas, conGrupo) {
                    var t = '';
                    filas.forEach(function(f) { if (pintadas >= lim) return; t += _fvsTarjetaHtml(f, tol, editable, areasL, conGrupo); pintadas++; });
                    return t;
                };
                if (vista.modo === 'plano') {
                    html += tarjetas(vista.filas, true);
                } else {
                    vista.grupos.forEach(function(g) {
                        if (pintadas >= lim) return;
                        var netoG = g.neto < 0 ? 'var(--danger)' : (g.neto > 0 ? 'var(--ok)' : 'var(--txt-secondary)');
                        var plegado = !!_fvsVista.colapsados[g.grupo];
                        var nDif = g.filas.filter(function(f) { return f.estado !== 'pendiente' && Math.abs(f.diferencia) > tol; }).length;
                        html += '<button type="button" class="fvs-cg" data-fvs-accion="plegar" data-fvs-grupo="' + escapeHtml(g.grupo) + '" aria-expanded="' + (plegado ? 'false' : 'true') + '">'
                             +  '<i class="fa-solid ' + (plegado ? 'fa-chevron-right' : 'fa-chevron-down') + ' fvs-grupo__ico" aria-hidden="true"></i>'
                             +  '<span class="fvs-grupo__nom">' + escapeHtml(g.grupo) + '</span>'
                             +  '<span class="fvs-grupo__dat">' + g.filas.length + ' prod.' + (nDif ? ' · ' + nDif + ' con dif.' : '') + '</span>'
                             +  '<b class="num fvs-cg__neto" style="color:' + netoG + ';">' + _fvsMoneda(g.neto) + '</b></button>';
                        if (!plegado) html += tarjetas(g.filas, false);
                    });
                }
                return { html: html + BusquedaUI.centinela('fvs', coinc - lim), coincidencias: coinc, total: total };
            }
            html += '<div class="fvs-t-wrap" role="region" aria-label="Tabla Físico vs Sistema" tabindex="0">';
            html += '<table class="fvs-t">' + _fvsCabeceraTabla(areasL);
            var columnas = areasL.length + 5;
            if (vista.modo === 'plano') {
                html += '<tbody>';
                vista.filas.forEach(function(f) {
                    if (pintadas >= lim) return;
                    html += _fvsFilaHtml(f, tol, editable, areasL, true);
                    pintadas++;
                });
                html += '</tbody>';
            } else {
                vista.grupos.forEach(function(g) {
                    if (pintadas >= lim) return;
                    var netoG = g.neto < 0 ? 'var(--danger)' : (g.neto > 0 ? 'var(--ok)' : 'var(--txt-secondary)');
                    // v5.45 — la cabecera del grupo lo pliega/despliega (solo la vista).
                    var plegado = !!_fvsVista.colapsados[g.grupo];
                    html += '<tbody class="fvs-grupo' + (plegado ? ' fvs-grupo--plegado' : '') + '" aria-label="Grupo ' + escapeHtml(g.grupo) + '">';
                    html += '<tr class="fvs-t__grupo"><th scope="colgroup" colspan="' + columnas + '"><button type="button" class="fvs-t__gcab"'
                         +  ' data-fvs-accion="plegar" data-fvs-grupo="' + escapeHtml(g.grupo) + '" aria-expanded="' + (plegado ? 'false' : 'true') + '">'
                         +  '<i class="fa-solid ' + (plegado ? 'fa-chevron-right' : 'fa-chevron-down') + ' fvs-grupo__ico" aria-hidden="true"></i>'
                         +  '<span class="fvs-grupo__nom">' + escapeHtml(g.grupo) + '</span>'
                         +  '<span class="fvs-grupo__dat">' + g.contados + ' contado' + (g.contados === 1 ? '' : 's')
                         +  (g.pendientes ? ' · ' + g.pendientes + ' sin contar' : '')
                         +  ' · <b class="num" style="color:' + netoG + ';">' + _fvsMoneda(g.neto) + '</b></span></button></th></tr>';
                    if (plegado) { html += '</tbody>'; return; }
                    g.filas.forEach(function(f) {
                        if (pintadas >= lim) return;
                        html += _fvsFilaHtml(f, tol, editable, areasL, false);
                        pintadas++;
                    });
                    html += '</tbody>';
                });
            }
            html += '</table></div>';
            html += BusquedaUI.centinela('fvs', coinc - lim);
            return { html: html, coincidencias: coinc, total: total };
        }

        // ── v5.93 — Filtros: «Estado» y «Grupo de artículo» (varios) en una hoja inferior ─────────────────
        //  La búsqueda, el icono Ordenar y el botón Filtros van en UNA fila (como Pedidos). Los cambios se aplican en vivo;
        //  «Ver N productos» solo cierra la hoja. Estado y Grupo SOLO cambian lo que se ve: el Excel conserva su alcance
        //  (el grupo elegido; no lo recortan la búsqueda ni el Estado), igual que con «Solo con diferencias».
        function _fvsFiltrosActivos() { return (_fvsVista.grupos.length ? 1 : 0) + (_fvsVista.estados.length ? 1 : 0); }

        /**
         * Controles de la vista: «Ordenar» (icono con el selector nativo encima; D7) y «Filtros» (con el número de filtros
         * activos). Van FUERA de la región de resultados para que el buscador no los reescriba en cada tecla.
         */
        function _fvsControlesHtml(datos) {
            if (!datos) return '';
            var ord = fvsOrdenActual();
            var ordOpc = FVS_ORDENES.filter(function(o) { return o.v === ord; })[0] || FVS_ORDENES[0];
            var nFil = _fvsFiltrosActivos();
            var h = '<label class="ps-ico' + (ord !== 'grupo_asc' ? ' ps-ico--on' : '') + '" title="Ordenar: ' + escapeHtml(ordOpc.t) + '">'
                  + '<i class="fa-solid fa-sort" aria-hidden="true"></i>'
                  + '<select id="fvsOrdenSel" aria-label="Ordenar" onchange="fvsElegirOrden(this.value)">';
            FVS_ORDENES.forEach(function(o) { h += '<option value="' + o.v + '"' + (o.v === ord ? ' selected' : '') + '>' + escapeHtml(o.t) + '</option>'; });
            h += '</select></label>';
            h += '<button type="button" class="ps-ico' + (nFil ? ' ps-ico--on' : '') + '" id="fvsFiltrosBtn" data-fvs-accion="filtros" aria-haspopup="dialog" aria-controls="fvsFiltrosModal"'
               + ' aria-label="Filtros' + (nFil ? ' (' + nFil + ' activo' + (nFil === 1 ? '' : 's') + ')' : '') + '"><i class="fa-solid fa-sliders" aria-hidden="true"></i>'
               + (nFil ? '<b class="num">' + nFil + '</b>' : '') + '</button>';
            return h;
        }

        /** Etiquetas de los filtros activos (cada una se quita con un toque). Vacío si no hay filtros. */
        function _fvsChipsHtml() {
            var c = [];
            var chip = function(acc, txt) {
                return '<button type="button" class="sbx-chip sbx-chip--on" data-fvs-accion="' + acc + '" aria-label="Quitar filtro: ' + escapeHtml(txt) + '">'
                     + escapeHtml(txt) + ' <i class="fa-solid fa-xmark" aria-hidden="true"></i></button>';
            };
            if (_fvsVista.grupos.length) c.push(chip('quitar-grupos', _fvsVista.grupos.join(' · ')));
            if (_fvsVista.estados.length) c.push(chip('quitar-estados', FVS_ESTADOS.filter(function(e) { return _fvsVista.estados.indexOf(e[0]) !== -1; }).map(function(e) { return e[1]; }).join(' · ')));
            return c.length ? '<div class="ps-chips" role="group" aria-label="Filtros activos">' + c.join('') + '</div>' : '';
        }

        function _fvsFilaFiltro(acc, on, titulo, sub, derecha, extra) {
            return '<button type="button" class="ps-fil' + (on ? ' ps-fil--on' : '') + '" role="checkbox" aria-checked="' + !!on + '" data-fvs-accion="' + acc + '"' + (extra || '') + '>'
                 + '<span class="ps-check__c" aria-hidden="true">' + (on ? '<i class="fa-solid fa-check"></i>' : '') + '</span>'
                 + '<span class="ps-fil__t">' + titulo + (sub ? '<small>' + sub + '</small>' : '') + '</span>' + (derecha || '') + '</button>';
        }

        /** Cuerpo de la hoja. Los conteos de cada sección respetan el filtro de la otra. */
        function _fvsFiltrosHtml() {
            var datos = fisicoVsSistemaCalcular();
            if (!datos) return '';
            var tol = (typeof EXISTENCIA_TOLERANCIA === 'number') ? EXISTENCIA_TOLERANCIA : 0.001;
            var porGrupo = fisicoVsSistemaFiltrarGrupo(datos.filas, _fvsVista.grupos);
            var est = _fvsVista.estados;
            var porEstado = datos.filas.filter(function(f) { return !est.length || est.some(function(e) { return _fvsEsEstado(f, e, tol); }); });
            var h = '<div class="inv-modal__etq ps-fil__sec"><span>Estado</span><span>' + (est.length ? est.length + ' de 4' : 'Todos') + '</span></div><div class="fvs-fil__est">';
            FVS_ESTADOS.forEach(function(e) {
                var n = porGrupo.filter(function(f) { return _fvsEsEstado(f, e[0], tol); }).length;
                h += _fvsFilaFiltro('fil-estado', est.indexOf(e[0]) !== -1, '<span class="fvs-t__dif--' + (e[0] === 'sin_contar' ? 'pendiente' : e[0]) + '">' + e[1] + '</span>', '',
                                    '<span class="ps-fil__n num">' + n + '</span>', ' data-fvs-estado="' + e[0] + '"');
            });
            h += '</div>';
            var grupos = fisicoVsSistemaGrupos(datos.filas);
            var gs = _fvsVista.grupos;
            h += '<div class="inv-modal__etq ps-fil__sec"><span>Grupo de artículo</span><span>' + (gs.length ? gs.length + ' de ' + grupos.length : 'Todos') + '</span></div>';
            grupos.forEach(function(g) {
                var fs = porEstado.filter(function(f) { return (f.grupo || 'General') === g.grupo; });
                var neto = fs.reduce(function(a, f) { return a + f.neto; }, 0);
                h += _fvsFilaFiltro('fil-grupo', gs.indexOf(g.grupo) !== -1, escapeHtml(g.grupo), fs.length + ' producto' + (fs.length === 1 ? '' : 's'),
                                    '<span class="ps-fil__n num" style="color:' + (neto < 0 ? 'var(--danger)' : (neto > 0 ? 'var(--ok)' : 'var(--txt-secondary)')) + ';">' + _fvsMoneda(neto) + '</span>', ' data-fvs-grupo="' + escapeHtml(g.grupo) + '"');
            });
            var n = fisicoVsSistemaOrdenVisible(_buscarFvs(datos).items, _fvsOpcionesVista()).filas.length;
            h += '<div class="inv-modal__acciones"><button type="button" class="inv-modal__btn" data-fvs-accion="filtros-limpiar">Limpiar</button>'
               + '<button type="button" class="inv-modal__btn inv-modal__btn--primario" data-fvs-accion="filtros-cerrar">Ver ' + n + ' producto' + (n === 1 ? '' : 's') + '</button></div>';
            return h;
        }
        function _fvsPintarHoja() { var c = document.getElementById('fvsFiltrosCuerpo'); if (c) c.innerHTML = _fvsFiltrosHtml(); }
        function _fvsHojaAbierta() { var m = document.getElementById('fvsFiltrosModal'); return !!m && !m.classList.contains('hidden'); }
        function fvsAbrirFiltros() {
            var m = document.getElementById('fvsFiltrosModal');
            if (!m) return false;
            _fvsPintarHoja();
            m.classList.remove('hidden');
            return true;
        }
        function fvsCerrarFiltros() { var m = document.getElementById('fvsFiltrosModal'); if (m) m.classList.add('hidden'); }
        /** Cambia un filtro y pone al día la lista, las etiquetas y la hoja (si está abierta). */
        function _fvsFiltroCambiado() { renderTab(); if (_fvsHojaAbierta()) _fvsPintarHoja(); }

        // ══════════════════════════════════════════════════════════════════
        //  v5.45 — FÍSICO VS SISTEMA: resumen ejecutivo, pestañas, selección
        //  múltiple, edición rápida en la celda y lista de muestreo.
        //  · La edición rápida usa la MISMA vía que la corrección por área de
        //    siempre (fvsAplicarCorreccion: conteo del administrador + sync), con
        //    las mismas validaciones del modal (fvsValidarCantidad, js/49). Solo
        //    se corrige el FÍSICO: «Sistema» es un cálculo y no se edita.
        //  · Productos de botella (onzas por botella) siguen en el modal.
        //  · La lista de muestreo es una lista de trabajo de ESTE dispositivo
        //    (localStorage, por inventario): no crea datos en Firebase.
        // ══════════════════════════════════════════════════════════════════

        /** Insignia con explicación al tocarla (details/summary: sin JS, accesible). */
        function _fvsInsignia(tono, icono, texto, ayuda) {
            return '<details class="fvs-tipd"><summary class="fvs-badge fvs-badge--' + tono + '">'
                 + '<i class="fa-solid ' + icono + '" aria-hidden="true"></i> ' + texto + '</summary>'
                 + '<div class="fvs-tip" role="note">' + ayuda + '</div></details>';
        }

        function _fvsKpisHtml(datos) {
            var pct = datos.totalProductos ? Math.round(datos.contados / datos.totalProductos * 100) : 0;
            var tonoNeto = datos.totalNeto < 0 ? 'faltante' : (datos.totalNeto > 0 ? 'sobrante' : 'coincide');
            // v5.93 — resumen compacto: el Neto manda, con el avance a su lado; debajo, faltante y sobrante en dinero y las
            // insignias (Editable, sin inicial, sin contar = 0) en chips; una barra delgada de avance. Mismos datos que antes.
            var h = '<div class="fvs-kpi fvs-res fvs-kpi--' + tonoNeto + '" role="group" aria-label="Resumen">'
               + '<div class="fvs-res__l1"><span class="fvs-kpi__etq">Neto</span><b class="fvs-kpi__val num">' + _fvsMoneda(datos.totalNeto) + '</b>'
               + '<span class="fvs-kpi__sub fvs-res__av"><b class="num">' + datos.contados + '/' + datos.totalProductos + '</b> contados · <b class="num">' + datos.conDiferencia + '</b> con dif.</span></div>'
               + '<div class="fvs-badges"><span class="fvs-badge fvs-badge--f">Faltante ' + _fvsMoneda(datos.netoFaltante) + '</span>'
               + '<span class="fvs-badge fvs-badge--ok">Sobrante +' + _fvsMoneda(datos.netoSobrante).replace(/^-/, '') + '</span>';
            h += _fvsPuedeCorregir()
                ? _fvsInsignia('ok', 'fa-pen', 'Editable', 'Toca un producto y luego un área para corregir lo contado. Se guarda al instante como conteo del administrador (requiere conexión). «Sistema» no se edita: es inicial + compras − consumo teórico.')
                : _fvsInsignia('neutro', 'fa-eye', 'Solo lectura', 'Las correcciones las hace administración con el Inventario Físico abierto.');
            if (datos.pendientes > 0) {
                h += _fvsInsignia('aviso', 'fa-circle-info', datos.pendientes + ' sin contar', datos.pendientes + ' producto(s) nadie los contó: cuentan como 0 en el físico (y se muestran con «sin contar»).');
            }
            if (datos.sinInicial > 0) {
                h += _fvsInsignia('aviso', 'fa-circle-info', datos.sinInicial + ' sin inicial',
                     datos.sinInicial + ' producto(s) comparan contra el stock operativo: no hay inicial contabilizado para ellos esta semana. '
                     + 'Al cerrar y contabilizar este inventario, «Sistema» pasa a ser inicial + compras − consumo teórico.');
            }
            return h + '</div><span class="fvs-kpi__barra" role="progressbar" aria-label="Avance del conteo" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '">'
               + '<span style="width:' + pct + '%"></span></span></div>';
        }

        function _fvsTabsHtml(nMuestreo) {
            var t = _fvsVista.tab;
            var tab = function(id, icono, texto, extra) {
                var on = t === id;
                return '<button type="button" role="tab" id="fvsTab-' + id + '" class="fvs-tab' + (on ? ' fvs-tab--on' : '') + '"'
                     + ' aria-selected="' + (on ? 'true' : 'false') + '" aria-controls="fvsPanel" onclick="fvsCambiarTab(\'' + jsArg(id) + '\')">'
                     + '<i class="fa-solid ' + icono + '" aria-hidden="true"></i><span>' + texto + '</span>' + (extra || '') + '</button>';
            };
            return '<div class="fvs-tabs" role="tablist" aria-label="Vistas de Físico vs Sistema">'
                 + tab('comparativo', 'fa-list-check', 'Comparativo')
                 + tab('muestreo', 'fa-clipboard-list', 'Reconteo', '<span class="fvs-tab__n num">' + nMuestreo + '</span>')
                 + '</div>';
        }

        function fvsCambiarTab(t) {
            _fvsVista.tab = t === 'muestreo' ? 'muestreo' : 'comparativo';
            renderTab();
        }

        // ── Lista de muestreo ────────────────────────────────────────────────
        //  v5.46 — la lista vive en el DOCUMENTO del Inventario Físico abierto
        //  (inventories/{id}, campo `muestreo`): la escucha de siempre
        //  (_suscribirInventarioActivo, js/45) la lleva al instante a todos los
        //  aparatos —la PC del administrador, su teléfono y los de los usuarios—.
        //  Las reglas ya permiten que administración actualice ese documento
        //  mientras está abierto y que cualquier cuenta activa lo lea: no hubo que
        //  cambiar firestore.rules. Sin Firebase (modo local / staging) la lista
        //  se queda en este dispositivo, como en v5.45.
        //  Escrituras granulares (arrayUnion / arrayRemove / un campo por
        //  producto): dos administradores editando a la vez no se pisan.
        var FVS_MUESTREO_LS = 'inventarioApp_fvsMuestreo';
        var FVS_MUESTREO_MAX = 300;
        var _fvsMuestreoCache = null;
        var _fvsMuestreoMigrado = false;

        function _fvsMuestreoEnNube() {
            return !!(typeof _db !== 'undefined' && _db && typeof _inventarioActivo !== 'undefined' && _inventarioActivo
                && typeof _inventarioActivoId !== 'undefined' && _inventarioActivoId);
        }

        function _fvsMuestreoLocalLeer() {
            var inv = (typeof _auditoriaSessionId !== 'undefined' && _auditoriaSessionId) ? _auditoriaSessionId : null;
            if (_fvsMuestreoCache && _fvsMuestreoCache.inventoryId === inv) return _fvsMuestreoCache;
            var d = null;
            try { d = JSON.parse(localStorage.getItem(FVS_MUESTREO_LS) || 'null'); } catch (_) { d = null; }
            if (!d || d.inventoryId !== inv || !Array.isArray(d.ids)) d = { inventoryId: inv, ids: [], revisados: {} };
            if (!d.revisados || typeof d.revisados !== 'object') d.revisados = {};
            if (!d.corregidos || typeof d.corregidos !== 'object') d.corregidos = {};
            _fvsMuestreoCache = d;
            return d;
        }

        /** La lista vigente: { inventoryId, ids, revisados, nube }. */
        function _fvsMuestreo() {
            if (_fvsMuestreoEnNube()) {
                var m = _inventarioActivo.muestreo || {};
                _fvsMuestreoMigrarLocal(m);
                return {
                    inventoryId: _inventarioActivoId,
                    ids: Array.isArray(m.ids) ? m.ids.map(String) : [],
                    revisados: (m.revisados && typeof m.revisados === 'object') ? m.revisados : {},
                    corregidos: (m.corregidos && typeof m.corregidos === 'object') ? m.corregidos : {},
                    nube: true
                };
            }
            return _fvsMuestreoLocalLeer();
        }

        /** Lista armada en v5.45 (solo en este aparato) → se sube una vez al inventario. */
        function _fvsMuestreoMigrarLocal(m) {
            if (_fvsMuestreoMigrado || !_fvsMuestreoPuedeEditar()) return;
            _fvsMuestreoMigrado = true;
            var local = null;
            try { local = JSON.parse(localStorage.getItem(FVS_MUESTREO_LS) || 'null'); } catch (_) {}
            if (!local || local.inventoryId !== _inventarioActivoId || !Array.isArray(local.ids) || !local.ids.length) return;
            var ya = Array.isArray(m.ids) ? m.ids.map(String) : [];
            var faltan = local.ids.map(String).filter(function(id) { return ya.indexOf(id) === -1; });
            try { localStorage.removeItem(FVS_MUESTREO_LS); } catch (_) {}
            if (faltan.length) setTimeout(function() { fvsMuestreoAgregar(faltan, true); }, 0);
        }

        /** Solo administración arma la lista (las reglas solo le dejan actualizar el inventario). */
        function _fvsMuestreoPuedeEditar() {
            return typeof isAdmin === 'function' && isAdmin()
                && typeof _inventarioActivo !== 'undefined' && !!_inventarioActivo
                && typeof inventarioAbierto === 'function' && inventarioAbierto(_inventarioActivo);
        }

        function _fvsMuestreoRef() {
            return _db.collection('inventarioApp').doc(FIRESTORE_DOC_ID).collection('inventories').doc(String(_inventarioActivoId));
        }

        /**
         * Aplica un cambio a la lista. `cambio(m)` modifica la copia en memoria
         * (se ve al instante en este aparato); `campos` son los pares de
         * update() para Firestore. Sin nube: localStorage.
         */
        function _fvsMuestreoCambiar(cambio, campos) {
            if (_fvsMuestreoEnNube()) {
                if (!_fvsMuestreoPuedeEditar()) { showNotification('⚠️ Solo administración arma la lista, con el Inventario Físico abierto'); return false; }
                var m = _fvsMuestreo();
                var copia = { ids: m.ids.slice(), revisados: Object.assign({}, m.revisados),
                              corregidos: JSON.parse(JSON.stringify(m.corregidos || {})) };
                cambio(copia);
                _inventarioActivo.muestreo = Object.assign({}, _inventarioActivo.muestreo || {}, copia);
                var FV = firebase.firestore.FieldValue;
                var args = campos(FV, firebase.firestore.FieldPath).concat(['muestreo.actualizadoEn', Date.now(), 'muestreo.actualizadoPor', String(currentUserUid || '')]);
                var ref = _fvsMuestreoRef();
                ref.update.apply(ref, args).catch(function(e) {
                    console.warn('[Muestreo] No se pudo guardar la lista:', e);
                    showNotification('⚠️ La lista de reconteo no se pudo guardar en la nube (' + ((e && e.code) || 'error') + ')');
                });
                return true;
            }
            var l = _fvsMuestreoLocalLeer();
            cambio(l);
            try { localStorage.setItem(FVS_MUESTREO_LS, JSON.stringify(l)); } catch (_) {}
            return true;
        }

        /** v5.88 — Comparativo: agrega a la lista de reconteo todo el grupo que está filtrado. */
        function fvsGrupoAMuestreo() {
            var datos = fisicoVsSistemaCalcular();
            if (!datos || !_fvsVista.grupos.length) return;
            var ids = fisicoVsSistemaFiltrarGrupo(datos.filas, _fvsVista.grupos).map(function(f) { return f.id; });
            var k = fvsMuestreoAgregar(ids);
            var gTxt = _fvsVista.grupos.length === 1 ? 'del grupo ' + _fvsVista.grupos[0] : 'de ' + _fvsVista.grupos.length + ' grupos';   // v5.93 — varios grupos
            showNotification(k ? k + ' producto' + (k === 1 ? '' : 's') + ' ' + gTxt + ' en la lista de reconteo'
                               : (_fvsVista.grupos.length === 1 ? 'Todo el grupo ' + _fvsVista.grupos[0] : 'Todos los grupos elegidos') + ' ya ' + (_fvsVista.grupos.length === 1 ? 'está' : 'están') + ' en la lista de reconteo');
            _fvsVista.tab = 'muestreo';
            renderTab();
        }

        /** Agrega ids a la lista (sin repetir, solo productos del catálogo). → cuántos entraron. */
        function fvsMuestreoAgregar(ids, silencioso) {
            var m = _fvsMuestreo(), nuevos = [];
            (ids || []).forEach(function(id) {
                id = String(id);
                if (m.ids.length + nuevos.length >= FVS_MUESTREO_MAX || m.ids.indexOf(id) !== -1 || nuevos.indexOf(id) !== -1) return;
                if (!products.some(function(p) { return String(p.id) === id; })) return;
                nuevos.push(id);
            });
            if (!nuevos.length) return 0;
            var ok = _fvsMuestreoCambiar(function(x) { x.ids = x.ids.concat(nuevos); },
                function(FV) { return ['muestreo.ids', FV.arrayUnion.apply(FV, nuevos)]; });
            if (ok && silencioso && typeof renderTab === 'function') renderTab();
            return ok ? nuevos.length : 0;
        }
        function fvsMuestreoQuitar(id) {
            id = String(id);
            _fvsMuestreoCambiar(function(x) { x.ids = x.ids.filter(function(k) { return k !== id; }); delete x.revisados[id]; if (x.corregidos) delete x.corregidos[id]; },
                function(FV, FP) { return ['muestreo.ids', FV.arrayRemove(id), new FP('muestreo', 'revisados', id), FV.delete(),
                                           new FP('muestreo', 'corregidos', id), FV.delete()]; });
            renderTab();
        }
        function fvsMuestreoRevisado(id) {
            id = String(id);
            var marcar = !_fvsMuestreo().revisados[id], ts = Date.now();
            _fvsMuestreoCambiar(function(x) { if (marcar) x.revisados[id] = ts; else delete x.revisados[id]; },
                function(FV, FP) { return [new FP('muestreo', 'revisados', id), marcar ? ts : FV.delete()]; });
            renderTab();
        }
        function fvsMuestreoVaciar() {
            var vaciar = function() {
                _fvsMuestreoCambiar(function(x) { x.ids = []; x.revisados = {}; x.corregidos = {}; },
                    function() { return ['muestreo.ids', [], 'muestreo.revisados', {}, 'muestreo.corregidos', {}]; });
                renderTab();
            };
            if (typeof showConfirm === 'function') showConfirm('¿Vaciar la lista de reconteo?\n\nSolo se quita la lista; los conteos no cambian.', vaciar);
            else vaciar();
        }
        function fvsMuestreoAleatoria(n) {
            var datos = fisicoVsSistemaCalcular(); if (!datos) return;
            var ids = fvsMuestraAleatoria(datos.filas, n || 5, _fvsMuestreo().ids);
            var k = fvsMuestreoAgregar(ids);
            showNotification(k ? 'Muestra aleatoria: ' + k + ' producto' + (k === 1 ? '' : 's') + ' agregado' + (k === 1 ? '' : 's') : 'No quedan productos por agregar');
            _fvsVista.tab = 'muestreo';
            renderTab();
        }

        // ══════════════════════════════════════════════════════════════════
        //  v5.69 — EL BARTENDER VE EL NÚMERO CORREGIDO POR ADMINISTRACIÓN
        //  ────────────────────────────────────────────────────────────────
        //  Decisión de Eduardo (2-dic-2026): en la «Lista de reconteo», quien
        //  cuenta ve, además de SU conteo, el número que administración dejó
        //  como bueno. Alcance deliberado: SOLO los productos de la lista de
        //  muestreo (los que administración pidió revisar) y SOLO cuando un
        //  administrador corrigió ese producto/área. El resto del inventario
        //  sigue en conteo ciego: el bartender no puede leer conteos ajenos y
        //  las reglas no cambian.
        //  La corrección viaja en el mismo documento del inventario que ya
        //  lleva la lista (inventories/{id}.muestreo.corregidos), que toda
        //  cuenta activa lee y solo administración escribe mientras está
        //  abierto. Solo se publica cuando el conteo del admin YA llegó al
        //  servidor, para que nunca se muestre un número que no es el que rige.
        // ══════════════════════════════════════════════════════════════════
        function _muestreoPublicarCorreccion(pid, area, valor) {
            pid = String(pid);
            if (!_fvsMuestreoPuedeEditar()) return false;
            var m = _fvsMuestreo();
            if (m.ids.indexOf(pid) === -1) return false;
            var reg = {
                enteras:  Number(valor && valor.enteras) || 0,
                abiertas: (valor && Array.isArray(valor.abiertas)) ? valor.abiertas.slice() : [],
                ts:       Date.now(),
                por:      String(currentUserUid || '')
            };
            return _fvsMuestreoCambiar(function(x) {
                x.corregidos = x.corregidos || {};
                x.corregidos[pid] = Object.assign({}, x.corregidos[pid]);
                x.corregidos[pid][area] = reg;
            }, function(FV, FP) { return [new FP('muestreo', 'corregidos', pid, area), reg]; });
        }

        // ══════════════════════════════════════════════════════════════════
        //  v5.46 — LISTA DE RECONTEO PARA EL EQUIPO
        //  Lo que administración agrega al muestreo aparece a TODOS los que
        //  cuentan (Conteo → «Lista de reconteo»), y cada quien puede volver a
        //  contar esos productos aunque ya haya finalizado su área: la lista es
        //  la autorización. Se respeta el conteo ciego: cada persona ve solo SU
        //  conteo (ni lo de otros ni el «Sistema»). La corrección se guarda como
        //  su conteo de siempre (myAuditoriaConteo + sync) con la marca
        //  _muestreo. En la consolidación manda la regla de siempre: el conteo
        //  de administración gana; si no hay, el más reciente.
        // ══════════════════════════════════════════════════════════════════

        function _muestreoConteoIds() {
            if (typeof _inventarioActivo === 'undefined' || !_inventarioActivo || typeof inventarioAbierto !== 'function' || !inventarioAbierto(_inventarioActivo)) return [];
            var m = _fvsMuestreo();
            return m.ids.filter(function(id) { return products.some(function(p) { return String(p.id) === id; }); });
        }
        function _muestreoConteoPuede() {
            return typeof hasPermission === 'function' && hasPermission('inventory.count');
        }

        function _muestreoConteoTarjetaHtml() {
            var ids = _muestreoConteoIds();
            if (!ids.length || !_muestreoConteoPuede()) return '';
            return '<button type="button" class="mc-tarjeta" onclick="auditoriaIrAMuestreoConteo()">'
                 + '<span class="mc-tarjeta__ico"><i class="fa-solid fa-clipboard-list" aria-hidden="true"></i></span>'
                 + '<span class="mc-tarjeta__txt"><b>Lista de reconteo</b><span>' + ids.length + ' producto' + (ids.length === 1 ? '' : 's')
                 + ' por volver a contar</span></span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>';
        }

        /** Lo que ESTA persona contó de un producto en un área (o null). */
        function _muestreoMiRegistro(pid, area) {
            var d = (typeof myAuditoriaConteo !== 'undefined' && myAuditoriaConteo[pid]) ? myAuditoriaConteo[pid][area] : null;
            return d || null;
        }
        function _muestreoTotal(p, reg) {
            if (!reg) return null;
            var t = reg.enteras || 0, botella = _fvsUsaBotella(p);
            (reg.abiertas || []).forEach(function(v) { t += botella ? convertirOzAPuntos(v, p.capacidadMl, p.pesoBotellaLlenaOz) : (v || 0); });
            return Math.round(t * 1000) / 1000;
        }

        // ══════════════════════════════════════════════════════════════════
        //  v5.88 — LISTA DE RECONTEO: FILTROS Y TOTAL POR ALMACÉN
        //  Decisión de Eduardo (21-dic-2026): SOLO ADMINISTRACIÓN ve el total de
        //  todo el equipo por almacén, y lo ve en vivo (se recalcula cuando llega
        //  un conteo nuevo de cualquier usuario). El equipo sigue en conteo ciego
        //  (v5.46 / v5.69): cada quien ve solo su propio conteo, sin Sistema ni
        //  diferencias. Nada del total se publica ni se escribe en Firestore.
        //  Los totales por almacén suman productos contados y valor en pesos,
        //  NO unidades: botellas y piezas no se pueden sumar entre sí.
        // ══════════════════════════════════════════════════════════════════
        var _mcVista = { grupo: null, rev: 'todos' };   // filtros de esta pantalla (solo memoria)

        function _mcProd(id) {
            return products.find(function(x) { return String(x.id) === String(id); }) || null;
        }

        /** Total de todo el equipo en un almacén. Solo existe para administración (m.totales vacío para el equipo). */
        function _mcPublicado(pid, area, m) {
            var t = m.totales && m.totales[pid];
            return (t && t[area]) || null;
        }

        function _mcIdsFiltrados(ids, m) {
            return ids.filter(function(id) {
                var p = _mcProd(id), g = (p && p.group) || 'General';
                if (_mcVista.grupo && g !== _mcVista.grupo) return false;
                if (_mcVista.rev === 'pendientes' && m.revisados[id]) return false;
                if (_mcVista.rev === 'revisados' && !m.revisados[id]) return false;
                return true;
            });
        }

        /** Resumen por almacén (solo administración) sobre TODA la lista, no solo lo filtrado: productos contados y valor en pesos. */
        function _mcTotalesHtml(ids, m, areasL) {
            var h = '<div class="fvs-mu__areas">';
            areasL.forEach(function(area) {
                var n = 0, valor = 0;
                ids.forEach(function(id) {
                    var p = _mcProd(id), pub = _mcPublicado(id, area, m);
                    if (!p || !pub) return;
                    n++;
                    var precio = precioProducto(p);
                    valor += _muestreoTotal(p, pub) * (typeof precio === 'number' ? precio : 0);
                });
                h += '<div class="fvs-mu__area"><span class="fvs-mu__aetq">' + escapeHtml(_fvsEtiquetaArea(area)) + '</span>'
                   + '<span class="fvs-t__val num">' + n + ' <small>contado' + (n === 1 ? '' : 's') + '</small></span>'
                   + '<span class="fvs-t__det num">' + (n ? _fvsMoneda(Math.round(valor * 100) / 100) : 'sin total') + '</span></div>';
            });
            return h + '</div>';
        }

        function _mcFiltrosHtml(ids, m) {
            var grupos = {};
            ids.forEach(function(id) { var p = _mcProd(id), g = (p && p.group) || 'General'; grupos[g] = (grupos[g] || 0) + 1; });
            var nombres = Object.keys(grupos).sort(function(a, b) { return a.localeCompare(b, 'es'); });
            if (_mcVista.grupo && !grupos[_mcVista.grupo]) _mcVista.grupo = null;
            var gsel = _mcVista.grupo, rsel = _mcVista.rev;
            var nRev = ids.filter(function(id) { return m.revisados[id]; }).length;
            var h = '<div class="fvs-ctl fvs-mu__filtros" role="group" aria-label="Filtrar la lista de reconteo">';
            h += '<label class="fvs-ctl__btn fvs-ctl__grupo' + (gsel ? ' fvs-ctl__btn--on' : '') + '">'
               + '<i class="fa-solid fa-boxes-stacked" aria-hidden="true"></i>'
               + '<span class="fvs-ctl__txt">Grupo<span class="fvs-ctl__val">' + escapeHtml(gsel || 'Todos') + '</span></span>'
               + '<i class="fa-solid fa-chevron-down fvs-ctl__flecha" aria-hidden="true"></i>'
               + '<select class="fvs-ctl__sel" aria-label="Grupo" data-mc-grupo>'
               + '<option value=""' + (gsel ? '' : ' selected') + '>Todos los grupos (' + ids.length + ')</option>';
            nombres.forEach(function(g) {
                h += '<option value="' + escapeHtml(g) + '"' + (g === gsel ? ' selected' : '') + '>' + escapeHtml(g) + ' (' + grupos[g] + ')</option>';
            });
            h += '</select></label>';
            [['todos', 'Todos', 'fa-clipboard-list', ids.length],
             ['pendientes', 'Por verificar', 'fa-hourglass', ids.length - nRev],
             ['revisados', 'Verificados', 'fa-check', nRev]].forEach(function(r) {
                h += '<button type="button" class="fvs-ctl__btn' + (rsel === r[0] ? ' fvs-ctl__btn--on' : '') + '" data-mc-accion="mc-rev" data-mc-rev="' + r[0] + '"'
                   + ' aria-pressed="' + (rsel === r[0] ? 'true' : 'false') + '"><i class="fa-solid ' + r[2] + '" aria-hidden="true"></i>'
                   + '<span>' + r[1] + ' <b class="num">' + r[3] + '</b></span></button>';
            });
            return h + '</div>';
        }

        function _mcTarjetaHtml(id, m, areasL, esAdmin) {
            var p = _mcProd(id);
            var verificado = !!m.revisados[id];
            var h = '<article class="fvs-mu__item' + (verificado ? ' fvs-mu__item--hecho' : '') + '">';
            h += '<div class="fvs-mu__cab"><div class="fvs-mu__nomw"><span class="fvs-mu__nom">' + escapeHtml((p && p.name) || id) + '</span>'
               + '<span class="fvs-mu__sub">' + escapeHtml(String(id)) + (p && p.unit ? ' · ' + escapeHtml(p.unit) : '') + ' · ' + escapeHtml((p && p.group) || 'General') + '</span></div>'
               + (verificado ? '<span class="fvs-badge fvs-badge--ok"><i class="fa-solid fa-check" aria-hidden="true"></i> Verificado</span>' : '') + '</div>';
            h += '<div class="fvs-mu__areas">';
            areasL.forEach(function(area) {
                var reg = _muestreoMiRegistro(id, area);
                var pub = esAdmin ? _mcPublicado(id, area, m) : null;   // el equipo NO ve el conteo de otros
                var corr = (m.corregidos && m.corregidos[id]) ? m.corregidos[id][area] : null;
                var valor = pub ? _muestreoTotal(p, pub) : (reg ? _muestreoTotal(p, reg) : null);
                var det = pub ? pub.n + ' persona' + (pub.n === 1 ? '' : 's')
                    : (reg ? 'tu conteo' : 'sin contar');
                var tuyo = (pub && reg) ? '<span class="fvs-t__det">tú: ' + escapeHtml(_fvsFmtCant(p, _muestreoTotal(p, reg))) + '</span>' : '';
                h += '<div class="fvs-mu__area"><span class="fvs-mu__aetq">' + escapeHtml(_fvsEtiquetaArea(area)) + '</span>'
                   + '<button type="button" class="fvs-t__celda" data-mc-accion="contar" data-mc-pid="' + escapeHtml(String(id)) + '" data-mc-area="' + escapeHtml(area) + '"'
                   + ' aria-label="Contar de nuevo ' + escapeHtml((p && p.name) || id) + ' en ' + escapeHtml(_fvsEtiquetaArea(area))
                   + (corr ? ' · Administración: ' + escapeHtml(_fvsFmtCant(p, _muestreoTotal(p, corr))) : '') + '">'
                   + '<span class="fvs-t__val num">' + (valor === null ? '—' : _fvsFmtCant(p, valor)) + '</span>'
                   + '<span class="fvs-t__det">' + escapeHtml(det) + '</span>' + tuyo
                   + (corr ? '<span class="fvs-t__det fvs-mu__corr">Admin: ' + escapeHtml(_fvsFmtCant(p, _muestreoTotal(p, corr))) + '</span>' : '')
                   + '<i class="fa-solid fa-pen fvs-t__lapiz" aria-hidden="true"></i></button></div>';
            });
            return h + '</div></article>';
        }

        function renderMuestreoConteo() {
            var ids = _muestreoConteoIds();
            var areasL = _fvsAreasLista();
            var m = _fvsMuestreo();
            var esAdmin = (typeof isAdmin === 'function') && isAdmin();
            var h = '<div class="audit-screen">'
                  + UI.cabecera('Lista de reconteo', esAdmin
                      ? 'Total de todo el equipo por almacén, en vivo. Toca una celda para corregir la cantidad.'
                      : 'Administración pidió volver a contar estos productos. Cada quien ve solo su conteo.',
                                { volver: 'auditoriaVolverASeleccion()', volverEtiqueta: 'Volver a Conteo' });
            if (!_muestreoConteoPuede()) return h + '<p class="fvs-mu__vacio">No tienes permiso para contar.</p></div>';
            if (!ids.length) return h + '<p class="fvs-mu__vacio">No hay productos por volver a contar.</p></div>';
            var hecho = ids.filter(function(id) { return m.revisados[id]; }).length;
            h += '<div class="fvs-mu">';
            h += '<div class="fvs-mu__barra"><span class="fvs-mu__prog"><b class="num">' + hecho + '</b> de <b class="num">' + ids.length + '</b> verificados'
               + (esAdmin ? ' · en vivo' : '') + '</span></div>';
            // Total de TODOS los usuarios: se calcula aquí, en el aparato de administración, con el conteo
            // consolidado que ya recibe (auditoriaConteo). No se publica; el equipo recibe {}.
            m.totales = (esAdmin && typeof muestreoTotalesCalcular === 'function' && typeof auditoriaConteo !== 'undefined')
                ? muestreoTotalesCalcular(ids, auditoriaConteo, areasL) : {};
            if (esAdmin) h += _mcTotalesHtml(ids, m, areasL);
            h += _mcFiltrosHtml(ids, m);
            var visibles = _mcIdsFiltrados(ids, m);
            if (!visibles.length) {
                h += '<p class="fvs-mu__vacio">Ningún producto coincide con el filtro.</p>';
            } else {
                visibles.forEach(function(id) { h += _mcTarjetaHtml(id, m, areasL, esAdmin); });
            }
            return h + '</div></div>';
        }

        function mcFiltrar(clave, valor) {
            if (clave === 'grupo') _mcVista.grupo = (valor === undefined || valor === null || valor === '') ? null : String(valor);
            else if (clave === 'rev') _mcVista.rev = (valor === 'pendientes' || valor === 'revisados') ? valor : 'todos';
            renderTab();
        }

        /** Abre el modal de conteo de siempre para volver a contar un producto de la lista. */
        function muestreoContar(pid, area) {
            if (_muestreoConteoIds().indexOf(String(pid)) === -1) { showNotification('⚠️ Ese producto ya no está en la lista de reconteo'); return; }
            if (!_muestreoConteoPuede()) { showNotification('⚠️ No tienes permiso para contar'); return; }
            var reg = _muestreoMiRegistro(pid, area);
            var valor = reg ? { enteras: reg.enteras || 0, abiertas: (reg.abiertas || []).slice() } : { enteras: 0, abiertas: [] };
            openInventarioModal(pid, { fvs: { area: area, valor: valor, usuario: true } });
        }

        /** Lo llama saveInventarioModal (valores ya validados igual que un conteo normal). */
        function muestreoAplicarConteoUsuario(pid, area, enteras, abiertas) {
            if (_muestreoConteoIds().indexOf(String(pid)) === -1) { showNotification('⚠️ El inventario ya no está abierto o el producto salió de la lista: no se guardó'); return; }
            var antes = _muestreoMiRegistro(pid, area);
            var nuevo = { enteras: enteras, abiertas: (abiertas || []).slice() };
            if (antes && _fvsMismoConteo(antes, nuevo)) { showNotification('Sin cambios: coincide con lo que contaste'); return; }
            var ts = Date.now();
            if (!myAuditoriaConteo[pid]) myAuditoriaConteo[pid] = {};
            myAuditoriaConteo[pid][area] = { enteras: nuevo.enteras, abiertas: nuevo.abiertas, _ts: ts, _muestreo: true };
            // Estructura multiusuario, igual que el guardado normal del conteo.
            var cu = (typeof auditCurrentUser !== 'undefined' && auditCurrentUser) ? auditCurrentUser : { userId: currentUserUid || 'local', userName: 'Local' };
            if (typeof auditoriaConteoPorUsuario !== 'undefined') {
                if (!auditoriaConteoPorUsuario[pid]) auditoriaConteoPorUsuario[pid] = {};
                if (!auditoriaConteoPorUsuario[pid][area]) auditoriaConteoPorUsuario[pid][area] = {};
                auditoriaConteoPorUsuario[pid][area][cu.userId] = { userId: cu.userId, userName: cu.userName, enteras: nuevo.enteras, abiertas: nuevo.abiertas.slice(), ts: ts };
            }
            saveToLocalStorage();
            var p = products.find(function(x) { return String(x.id) === String(pid); });
            showNotification('✅ Reconteo guardado: ' + ((p && p.name) || pid) + ' en ' + _fvsEtiquetaArea(area));
            if (typeof _db !== 'undefined' && _db && navigator.onLine && typeof syncMyAuditoriaToFirestore === 'function') {
                syncMyAuditoriaToFirestore().then(function() {
                    // v5.69 — el conteo de administración es el que rige: se publica
                    // para el equipo solo cuando ya llegó al servidor.
                    if (typeof isAdmin === 'function' && isAdmin() && !(typeof _auditSyncPending !== 'undefined' && _auditSyncPending)
                        && typeof _muestreoPublicarCorreccion === 'function') {
                        _muestreoPublicarCorreccion(pid, area, nuevo);
                    }
                }).catch(function(e) { console.warn('[Muestreo] Sync del reconteo:', e); });
            }
            renderTab();
        }

        if (typeof document !== 'undefined' && document.addEventListener) {
            document.addEventListener('click', function(e) {
                var el = e.target && e.target.closest ? e.target.closest('[data-mc-accion]') : null;
                if (!el || el.disabled) return;
                var acc = el.getAttribute('data-mc-accion');
                if (acc === 'contar') muestreoContar(el.getAttribute('data-mc-pid'), el.getAttribute('data-mc-area'));
                else if (acc === 'mc-rev') mcFiltrar('rev', el.getAttribute('data-mc-rev'));
            });
            document.addEventListener('change', function(e) {
                var t = e.target;
                if (t && t.matches && t.matches('select[data-mc-grupo]')) mcFiltrar('grupo', t.value);
            });
        }

        // ── Selección múltiple y barra flotante ──────────────────────────────
        function _fvsSeleccionados() { return Object.keys(_fvsVista.sel).filter(function(k) { return _fvsVista.sel[k]; }); }

        function _fvsBarraSelHtml() {
            return '<div id="fvsSelBarra" class="fvs-selbar" role="region" aria-label="Acciones de la selección"' + (_fvsSeleccionados().length ? '' : ' hidden') + '>'
                 + '<span class="fvs-selbar__n"><b class="num" id="fvsSelN">' + _fvsSeleccionados().length + '</b> seleccionados</span>'
                 + '<button type="button" class="fvs-selbar__btn fvs-selbar__btn--prim" data-fvs-accion="sel-muestreo"><i class="fa-solid fa-clipboard-list" aria-hidden="true"></i> Agregar a reconteo</button>'
                 + '<button type="button" class="fvs-selbar__btn" data-fvs-accion="sel-limpiar" aria-label="Quitar la selección"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>'
                 + '</div>';
        }

        function _fvsPintarSel() {
            var n = _fvsSeleccionados().length;
            var bar = document.getElementById('fvsSelBarra');
            if (bar) { bar.hidden = !n; var b = document.getElementById('fvsSelN'); if (b) b.textContent = n; }
            var cajas = Array.prototype.slice.call(document.querySelectorAll('#sbx-res-fvs input[data-fvs-sel]'));
            cajas.forEach(function(c) {
                var tr = c.closest('tr'); if (tr) tr.classList.toggle('fvs-t__fila--sel', c.checked);
                var tj = c.closest('.fvs-c'); if (tj) tj.classList.toggle('fvs-c--sel', c.checked);   // v5.93 — tarjetas
            });
            var todos = document.getElementById('fvsSelTodos');
            if (todos) {
                var marcadas = cajas.filter(function(c) { return c.checked; }).length;
                todos.checked = cajas.length > 0 && marcadas === cajas.length;
                todos.indeterminate = marcadas > 0 && marcadas < cajas.length;
            }
        }

        function fvsSelAMuestreo() {
            var ids = _fvsSeleccionados();
            if (!ids.length) return;
            var k = fvsMuestreoAgregar(ids);
            _fvsVista.sel = {};
            showNotification(k ? k + ' producto' + (k === 1 ? '' : 's') + ' en la lista de reconteo' : 'Ya estaban en la lista de reconteo');
            _fvsVista.tab = 'muestreo';
            renderTab();
        }

        // ── Edición rápida en la celda ───────────────────────────────────────
        var _fvsInl = null;   // { el, html, pid, area } — un solo editor abierto a la vez

        function _fvsInlCerrar() {
            if (!_fvsInl) return;
            var e = _fvsInl; _fvsInl = null;
            if (e.el && e.el.parentNode) e.el.outerHTML = e.html;
        }

        /** Tocar un área: cantidad → editor en la celda; botella → el modal de siempre. */
        function fvsEditarRapido(btn) {
            var pid = btn.getAttribute('data-fvs-pid'), area = btn.getAttribute('data-fvs-area');
            var p = products.find(function(x) { return x.id === pid; });
            if (!p || _fvsUsaBotella(p) || !_fvsPuedeCorregir()) { fvsEditarArea(pid, area); return; }
            _fvsInlCerrar();
            var d = (typeof auditoriaConteo !== 'undefined' && auditoriaConteo[pid]) ? auditoriaConteo[pid][area] : null;
            var actual = d ? String(d.enteras || 0) : '';
            var html = btn.outerHTML;
            var span = document.createElement('span');
            span.className = 'fvs-inl';
            span.innerHTML = '<input type="text" inputmode="decimal" autocomplete="off" class="fvs-inl__in" value="' + escapeHtml(actual) + '"'
                + ' placeholder="0" aria-label="Cantidad de ' + escapeHtml(p.name || pid) + ' en ' + escapeHtml(_fvsEtiquetaArea(area)) + '">'
                + '<button type="button" class="fvs-inl__b fvs-inl__b--ok" data-fvs-accion="inl-ok" aria-label="Guardar"><i class="fa-solid fa-check" aria-hidden="true"></i></button>'
                + '<button type="button" class="fvs-inl__b" data-fvs-accion="inl-no" aria-label="Cancelar"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>';
            btn.parentNode.replaceChild(span, btn);
            _fvsInl = { el: span, html: html, pid: pid, area: area };
            var inp = span.querySelector('input');
            inp.focus(); inp.select();
        }

        function fvsInlGuardar() {
            if (!_fvsInl) return;
            var e = _fvsInl, inp = e.el.querySelector('input');
            var v = fvsValidarCantidad(inp ? inp.value : '');
            if (!v.ok) {
                showNotification('⚠️ ' + v.error);
                if (inp) { inp.setAttribute('aria-invalid', 'true'); inp.focus(); }
                return;
            }
            // Mismo candado que el modal de conteo (saveInventarioModal).
            if (typeof isCicloBloqueado === 'function' && isCicloBloqueado()) {
                showNotification('🔒 La captura está bloqueada en ESTE dispositivo (candado local).');
                _fvsInlCerrar();
                return;
            }
            // La celda vuelve a su estado (también si no hubo cambios); al guardar,
            // fvsAplicarCorreccion repinta la pantalla con el valor nuevo.
            _fvsInlCerrar();
            fvsAplicarCorreccion(e.pid, e.area, v.valor, []);
        }

        // ── Pestaña Muestreo ─────────────────────────────────────────────────
        //  v5.52 — filtros: desviación, grupo, buscador y revisados (solo cambian lo que se ve).
        function _fvsMuTarjetaHtml(f, c) {
            var m = c.m, tol = c.tol, editable = c.editable, areasL = c.areasL, gestiona = c.gestiona, id = f.id;
            var h = '';
                var p = products.find(function(x) { return x.id === id; });
                var tono = _fvsTono(f, tol);
                var hecho = !!m.revisados[id];
                h += '<article class="fvs-mu__item fvs-mu__item--' + tono + (hecho ? ' fvs-mu__item--hecho' : '') + '">';
                h += '<div class="fvs-mu__cab"><div class="fvs-mu__nomw"><span class="fvs-mu__nom">' + escapeHtml(f.nombre) + '</span>'
                   + '<span class="fvs-mu__sub">' + escapeHtml(String(f.id)) + (f.unidad ? ' · ' + escapeHtml(f.unidad) : '') + ' · ' + escapeHtml(f.grupo || 'General') + '</span></div>'
                   + '<span class="fvs-mu__dif fvs-t__dif--' + tono + ' num">' + (f.diferencia > 0 ? '+' : '') + _fvsNum(f.diferencia) + '</span></div>';
                h += '<div class="fvs-mu__areas">';
                areasL.forEach(function(area) {
                    var reg = f.areas ? f.areas[area] : null;
                    var cuerpo = '<span class="fvs-t__val num">' + (reg ? _fvsFmtCant(p, reg.total) : '—') + '</span>'
                               + '<span class="fvs-t__det">' + escapeHtml(_fvsDesglose(p, reg)) + '</span>';
                    h += '<div class="fvs-mu__area"><span class="fvs-mu__aetq">' + escapeHtml(_fvsEtiquetaArea(area)) + '</span>';
                    h += (editable && p)
                        ? '<button type="button" class="fvs-t__celda" data-fvs-accion="editar" data-fvs-pid="' + escapeHtml(String(f.id)) + '" data-fvs-area="' + escapeHtml(area) + '"'
                          + ' aria-label="Corregir ' + escapeHtml(f.nombre) + ' en ' + escapeHtml(_fvsEtiquetaArea(area)) + '">' + cuerpo + '<i class="fa-solid fa-pen fvs-t__lapiz" aria-hidden="true"></i></button>'
                        : '<span class="fvs-t__celda">' + cuerpo + '</span>';
                    h += '</div>';
                });
                h += '</div>';
                h += '<div class="fvs-mu__pie"><span class="fvs-mu__cif">Físico <b class="num">' + _fvsNum(f.fisico) + '</b> · Sistema <b class="num">' + _fvsNum(f.sistema)
                   + '</b> · <b class="num fvs-t__dif--' + tono + '">' + _fvsMoneda(f.neto) + '</b></span>'
                   + (gestiona
                      ? '<span class="fvs-mu__acc"><button type="button" class="fvs-mu__btn' + (hecho ? ' fvs-mu__btn--on' : '') + '" data-fvs-accion="mu-revisado" data-fvs-pid="' + escapeHtml(String(f.id)) + '"'
                        + ' aria-pressed="' + (hecho ? 'true' : 'false') + '"><i class="fa-solid fa-check" aria-hidden="true"></i> ' + (hecho ? 'Revisado' : 'Marcar revisado') + '</button>'
                        + '<button type="button" class="fvs-mu__btn fvs-mu__btn--ico" data-fvs-accion="mu-quitar" data-fvs-pid="' + escapeHtml(String(f.id)) + '"'
                        + ' aria-label="Quitar ' + escapeHtml(f.nombre) + ' de la lista"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></span>'
                      : (hecho ? '<span class="fvs-mu__btn fvs-mu__btn--on"><i class="fa-solid fa-check" aria-hidden="true"></i> Revisado</span>' : ''))
                   + '</div>';
                h += '</article>';
            return h;
        }

        /** Filas del muestreo, en el orden de la lista, ya con su comparación. */
        function _fvsMuBase(datos, m) {
            var porId = {};
            datos.filas.forEach(function(f) { porId[f.id] = f; });
            return m.ids.filter(function(id) { return porId[id]; }).map(function(id) { return porId[id]; });
        }

        function _fvsMuHayFiltros() {
            return _fvsVista.muDesv !== 'todas' || !!_fvsVista.muGrupo || _fvsVista.muRev !== 'todos' || !!_fvsMuTerm;
        }

        /** Resultados (región del buscador): tarjetas filtradas + resumen. Lo repinta el buscador en cada tecla. */
        function _renderFvsMuResultados() {
            var datos = fisicoVsSistemaCalcular();
            if (!datos) return { html: '', coincidencias: 0, total: 0 };
            var m = _fvsMuestreo();
            var tol = (typeof EXISTENCIA_TOLERANCIA === 'number') ? EXISTENCIA_TOLERANCIA : 0.001;
            var base = _fvsMuBase(datos, m);
            var filtradas = fvsMuestreoFiltrar(base, { desv: _fvsVista.muDesv, grupo: _fvsVista.muGrupo, rev: _fvsVista.muRev, revisados: m.revisados, tol: tol });
            var items = _fvsMuTerm ? _motorFvsMu.buscar(filtradas, _fvsMuTerm).items : filtradas;
            var h = '';
            if (_fvsMuHayFiltros()) {
                h += '<div class="fvs-mu__res" role="status"><span><b class="num">' + items.length + '</b> de <b class="num">' + base.length + '</b> en el reconteo</span>'
                   + '<button type="button" class="fvs-mu__limpiar" data-fvs-accion="mu-limpiar">Quitar filtros</button></div>';
            }
            if (!items.length) {
                return { html: h + '<p class="fvs-mu__vacio">Ningún producto del reconteo coincide con los filtros.</p>', coincidencias: 0, total: base.length };
            }
            var c = { m: m, tol: tol, editable: _fvsPuedeCorregir(), areasL: _fvsAreasLista(), gestiona: !m.nube || _fvsMuestreoPuedeEditar() };
            items.forEach(function(f) { h += _fvsMuTarjetaHtml(f, c); });
            return { html: h, coincidencias: items.length, total: base.length };
        }

        /** Controles: Desviación y Grupo (selectores) y Revisados (tres botones). Fuera de la región del buscador. */
        function _fvsMuFiltrosHtml(base, m) {
            var tol = (typeof EXISTENCIA_TOLERANCIA === 'number') ? EXISTENCIA_TOLERANCIA : 0.001;
            var n = fvsMuestreoConteos(base, m.revisados, tol);
            if (_fvsVista.muGrupo && !n.grupos.some(function(g) { return g.grupo === _fvsVista.muGrupo; })) _fvsVista.muGrupo = null;
            var dsel = _fvsVista.muDesv, gsel = _fvsVista.muGrupo, rsel = _fvsVista.muRev;
            var DESV = [['todas', 'Todas las desviaciones'], ['con', 'Con diferencia'], ['faltante', 'Faltante'], ['sobrante', 'Sobrante'], ['coincide', 'Coincide']];
            var dtxt = DESV.filter(function(d) { return d[0] === dsel; })[0][1];
            var h = '<div class="fvs-ctl fvs-mu__filtros" role="group" aria-label="Filtrar el reconteo">';
            h += '<label class="fvs-ctl__btn fvs-ctl__grupo' + (dsel !== 'todas' ? ' fvs-ctl__btn--on' : '') + '">'
               + '<i class="fa-solid fa-scale-unbalanced" aria-hidden="true"></i>'
               + '<span class="fvs-ctl__txt">Desviación<span class="fvs-ctl__val">' + escapeHtml(dsel === 'todas' ? 'Todas' : dtxt) + '</span></span>'
               + '<i class="fa-solid fa-chevron-down fvs-ctl__flecha" aria-hidden="true"></i>'
               + '<select id="fvsMuDesvSel" class="fvs-ctl__sel" aria-label="Desviación" onchange="fvsMuFiltrar(\'desv\', this.value)">';
            DESV.forEach(function(d) { h += '<option value="' + d[0] + '"' + (d[0] === dsel ? ' selected' : '') + '>' + d[1] + ' (' + n.desv[d[0]] + ')</option>'; });
            h += '</select></label>';
            h += '<label class="fvs-ctl__btn fvs-ctl__grupo' + (gsel ? ' fvs-ctl__btn--on' : '') + '">'
               + '<i class="fa-solid fa-boxes-stacked" aria-hidden="true"></i>'
               + '<span class="fvs-ctl__txt">Grupo<span class="fvs-ctl__val">' + escapeHtml(gsel || 'Todos') + '</span></span>'
               + '<i class="fa-solid fa-chevron-down fvs-ctl__flecha" aria-hidden="true"></i>'
               + '<select id="fvsMuGrupoSel" class="fvs-ctl__sel" aria-label="Grupo" onchange="fvsMuFiltrar(\'grupo\', this.value)">'
               + '<option value=""' + (gsel ? '' : ' selected') + '>Todos los grupos (' + base.length + ')</option>';
            n.grupos.forEach(function(g) { h += '<option value="' + escapeHtml(g.grupo) + '"' + (g.grupo === gsel ? ' selected' : '') + '>' + escapeHtml(g.grupo) + ' (' + g.n + ')</option>'; });
            h += '</select></label>';
            [['todos', 'Todos', 'fa-clipboard-list'], ['pendientes', 'Pendientes', 'fa-hourglass'], ['revisados', 'Revisados', 'fa-check']].forEach(function(r) {
                h += '<button type="button" class="fvs-ctl__btn' + (rsel === r[0] ? ' fvs-ctl__btn--on' : '') + '" data-fvs-accion="mu-rev" data-fvs-rev="' + r[0] + '"'
                   + ' aria-pressed="' + (rsel === r[0] ? 'true' : 'false') + '"><i class="fa-solid ' + r[2] + '" aria-hidden="true"></i>'
                   + '<span>' + r[1] + ' <b class="num">' + n.rev[r[0]] + '</b></span></button>';
            });
            return h + '</div>';
        }

        function fvsMuFiltrar(clave, valor) {
            if (clave === 'desv') _fvsVista.muDesv = ['con', 'faltante', 'sobrante', 'coincide'].indexOf(valor) !== -1 ? valor : 'todas';
            else if (clave === 'grupo') _fvsVista.muGrupo = (valor === undefined || valor === null || valor === '') ? null : String(valor);
            else if (clave === 'rev') _fvsVista.muRev = (valor === 'pendientes' || valor === 'revisados') ? valor : 'todos';
            renderTab();
        }

        function fvsMuLimpiarFiltros() {
            _fvsVista.muDesv = 'todas'; _fvsVista.muGrupo = null; _fvsVista.muRev = 'todos'; _fvsMuTerm = '';
            renderTab();
        }

        function _fvsMuestreoHtml(datos) {
            var m = _fvsMuestreo();
            var base = _fvsMuBase(datos, m);
            var ids = base.map(function(f) { return f.id; });
            var rev = ids.filter(function(id) { return m.revisados[id]; }).length;
            // v5.46 — con la lista en la nube solo administración la modifica.
            var gestiona = !m.nube || _fvsMuestreoPuedeEditar();
            var h = '<div class="fvs-mu" id="fvsPanel" role="tabpanel" aria-labelledby="fvsTab-muestreo">';
            h += '<div class="fvs-mu__barra"><span class="fvs-mu__prog"><b class="num">' + rev + '</b> de <b class="num">' + ids.length + '</b> revisados'
               + (m.nube ? ' · <i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i> compartida con el equipo' : '') + '</span>'
               + (gestiona ? '<button type="button" class="fvs-ctl__btn" onclick="fvsMuestreoAleatoria(5)"><i class="fa-solid fa-plus" aria-hidden="true"></i><span>Muestra aleatoria (5)</span></button>' : '')
               + (gestiona && ids.length ? '<button type="button" class="fvs-ctl__btn fvs-ctl__btn--ghost" onclick="fvsMuestreoVaciar()"><i class="fa-solid fa-trash" aria-hidden="true"></i><span>Vaciar</span></button>' : '')
               + '</div>';
            if (!ids.length) {
                return h + '<p class="fvs-mu__vacio">Lista vacía. En <b>Comparativo</b> marca productos y toca «Agregar a reconteo», o pide una muestra aleatoria.</p></div>';
            }
            h += BusquedaUI.barra('fvsmu', { placeholder: 'Buscar en el reconteo…', etiqueta: 'Buscar en el reconteo', sticky: true });
            h += _fvsMuFiltrosHtml(base, m);
            h += BusquedaUI.region('fvsmu', _renderFvsMuResultados().html);
            return h + '</div>';
        }

        // ── v5.27 — corrección DIRECTA desde la tarjeta ──────────────────────
        //  Abre el MISMO modal de conteo de siempre (mismas validaciones:
        //  decimales, negativos, notación científica, tope 9999), precargado
        //  con el valor oficial vigente de ese almacén (la consolidación,
        //  auditoriaConteo). Al guardar, saveInventarioModal() devuelve aquí
        //  los valores y se escriben en el conteo propio del administrador,
        //  que es la autoridad en la consolidación (_recalcAdminAggregatedConteo):
        //  la misma vía probada que usa "Finalizar reconteo".
        //  Exige conexión, como el reconteo: una corrección que solo vive en
        //  el teléfono se perdería si alguien cierra el inventario antes.

        function fvsEditarArea(pid, area) {
            if (!_fvsPuedeCorregir()) {
                showNotification('⚠️ Solo administración corrige, y solo con el Inventario Físico abierto');
                return;
            }
            if (_fvsAreasLista().indexOf(area) === -1) return;
            var p = products.find(function(x) { return x.id === pid; });
            if (!p) { showNotification('⚠️ El producto ya no existe en el catálogo'); return; }
            var d = (typeof auditoriaConteo !== 'undefined' && auditoriaConteo[pid]) ? auditoriaConteo[pid][area] : null;
            var valor = d ? { enteras: d.enteras || 0, abiertas: (d.abiertas || []).slice() } : { enteras: 0, abiertas: [] };
            openInventarioModal(pid, { fvs: { area: area, valor: valor } });
        }

        /** ¿Dos registros {enteras, abiertas} dicen lo mismo? (las abiertas en 0 no cuentan) */
        function _fvsMismoConteo(a, b) {
            var ea = (a && a.enteras) || 0, eb = (b && b.enteras) || 0;
            if (Math.abs(ea - eb) > 0.0005) return false;
            var aa = ((a && a.abiertas) || []).filter(function(v) { return v > 0; }).slice().sort(function(x, y) { return x - y; });
            var ab = ((b && b.abiertas) || []).filter(function(v) { return v > 0; }).slice().sort(function(x, y) { return x - y; });
            if (aa.length !== ab.length) return false;
            for (var i = 0; i < aa.length; i++) if (Math.abs(aa[i] - ab[i]) > 0.0005) return false;
            return true;
        }

        var _fvsGuardando = false;

        async function fvsAplicarCorreccion(pid, area, enteras, abiertas) {
            if (_fvsGuardando) return;
            if (!_fvsPuedeCorregir()) {
                showNotification('⚠️ El inventario ya no está abierto: no se puede corregir');
                return;
            }
            if (!navigator.onLine) {
                showNotification('📴 Sin conexión — la corrección tiene que llegar al servidor antes de que alguien cierre el inventario. No se guardó.');
                return;
            }
            var antes = (typeof auditoriaConteo !== 'undefined' && auditoriaConteo[pid]) ? auditoriaConteo[pid][area] : null;
            var nuevo = { enteras: enteras, abiertas: (abiertas || []).slice() };
            if (_fvsMismoConteo(antes, nuevo)) {
                showNotification('Sin cambios: coincide con lo contado');
                return;
            }
            _fvsGuardando = true;
            try {
                if (!myAuditoriaConteo[pid]) myAuditoriaConteo[pid] = {};
                myAuditoriaConteo[pid][area] = {
                    enteras:   nuevo.enteras,
                    abiertas:  nuevo.abiertas,
                    _ts:       Date.now(),
                    _fvs:      true      // marca de origen: corrección desde Físico vs Sistema
                };
                saveToLocalStorage();
                showNotification('⏳ Guardando corrección…');
                await syncMyAuditoriaToFirestore();
                var p = products.find(function(x) { return x.id === pid; });
                if (typeof _auditSyncPending !== 'undefined' && _auditSyncPending) {
                    showNotification('⚠️ Corrección guardada en este dispositivo, pero no llegó al servidor. Revisa la conexión antes de cerrar el inventario.');
                } else {
                    showNotification('✅ Corregido: ' + ((p && p.name) || pid) + ' en ' + _fvsEtiquetaArea(area));
                    if (typeof _muestreoPublicarCorreccion === 'function') _muestreoPublicarCorreccion(pid, area, nuevo);   // v5.69 — lo ve quien cuenta, si está en la lista
                }
            } finally {
                _fvsGuardando = false;
            }
            renderTab();
        }

        if (typeof document !== 'undefined' && document.addEventListener) {
            document.addEventListener('click', function(e) {
                var el = e.target && e.target.closest ? e.target.closest('[data-fvs-accion]') : null;
                if (!el || el.disabled) return;
                var acc = el.getAttribute('data-fvs-accion');
                var pid = el.getAttribute('data-fvs-pid');
                // v5.45 — tocar un área: edición rápida en la celda (cantidad) o el modal (botella).
                if (acc === 'editar') fvsEditarRapido(el);
                else if (acc === 'inl-ok') fvsInlGuardar();
                else if (acc === 'inl-no') _fvsInlCerrar();
                else if (acc === 'plegar') {
                    var g = el.getAttribute('data-fvs-grupo');
                    _fvsVista.colapsados[g] = !_fvsVista.colapsados[g];
                    BusquedaUI.refrescar('fvs');
                }
                else if (acc === 'abrir') {   // v5.93 — abre/cierra el detalle por área de la tarjeta
                    _fvsInlCerrar();
                    _fvsVista.abiertas[pid] = !_fvsVista.abiertas[pid];
                    BusquedaUI.refrescar('fvs');
                }
                else if (acc === 'filtros') fvsAbrirFiltros();
                else if (acc === 'filtros-cerrar') fvsCerrarFiltros();
                else if (acc === 'filtros-limpiar') { _fvsVista.grupos = []; _fvsVista.estados = []; _fvsFiltroCambiado(); }
                else if (acc === 'fil-grupo' || acc === 'fil-estado') {
                    var lista = acc === 'fil-grupo' ? _fvsVista.grupos : _fvsVista.estados;
                    var val = el.getAttribute(acc === 'fil-grupo' ? 'data-fvs-grupo' : 'data-fvs-estado'), ix = lista.indexOf(val);
                    if (ix === -1) lista.push(val); else lista.splice(ix, 1);
                    _fvsFiltroCambiado();
                }
                else if (acc === 'quitar-grupos') { _fvsVista.grupos = []; _fvsFiltroCambiado(); }
                else if (acc === 'quitar-estados') { _fvsVista.estados = []; _fvsFiltroCambiado(); }
                else if (acc === 'sel-muestreo') fvsSelAMuestreo();
                else if (acc === 'grupo-muestreo') fvsGrupoAMuestreo();
                else if (acc === 'sel-limpiar') { _fvsVista.sel = {}; document.querySelectorAll('#sbx-res-fvs input[data-fvs-sel]').forEach(function(c) { c.checked = false; }); _fvsPintarSel(); }
                else if (acc === 'mu-revisado') fvsMuestreoRevisado(pid);
                else if (acc === 'mu-quitar') fvsMuestreoQuitar(pid);
                else if (acc === 'mu-rev') fvsMuFiltrar('rev', el.getAttribute('data-fvs-rev'));
                else if (acc === 'mu-limpiar') fvsMuLimpiarFiltros();
            });
            document.addEventListener('change', function(e) {
                var t = e.target;
                if (!t || !t.matches) return;
                if (t.matches('input[data-fvs-sel]')) {
                    _fvsVista.sel[t.getAttribute('data-fvs-sel')] = t.checked;
                    _fvsPintarSel();
                } else if (t.matches('input[data-fvs-sel-todos]')) {
                    document.querySelectorAll('#sbx-res-fvs input[data-fvs-sel]').forEach(function(c) {
                        c.checked = t.checked; _fvsVista.sel[c.getAttribute('data-fvs-sel')] = t.checked;
                    });
                    _fvsPintarSel();
                }
            });
            // v5.93 — la hoja de filtros se cierra tocando el fondo o con Escape (Atrás de Android: js/98).
            document.addEventListener('click', function(e) { if (e.target && e.target.id === 'fvsFiltrosModal') fvsCerrarFiltros(); });
            document.addEventListener('keydown', function(e) { if (e.key === 'Escape' && _fvsHojaAbierta()) fvsCerrarFiltros(); });
            // Al cruzar los 1280 px se vuelve a pintar (tarjetas ↔ tabla); solo presentación.
            if (typeof window.matchMedia === 'function') {
                try {
                    var _fvsMq = window.matchMedia('(min-width: 1280px)');
                    var _fvsAlCruzar = function() { if (typeof auditoriaView !== 'undefined' && auditoriaView === 'fisico_vs_sistema' && typeof renderTab === 'function') renderTab(); };
                    if (_fvsMq.addEventListener) _fvsMq.addEventListener('change', _fvsAlCruzar); else if (_fvsMq.addListener) _fvsMq.addListener(_fvsAlCruzar);
                } catch (_) { /* sin matchMedia: tarjetas */ }
            }
            document.addEventListener('keydown', function(e) {
                if (!_fvsInl || !e.target || !e.target.classList || !e.target.classList.contains('fvs-inl__in')) return;
                if (e.key === 'Enter') { e.preventDefault(); fvsInlGuardar(); }
                else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); _fvsInlCerrar(); }
            });
        }

        function renderFisicoVsSistema() {
            if (!hasPermission('inventory.viewAll')) {
                return '<div class="audit-screen"><div class="if-card"><p class="pm-nota" style="margin:0;">'
                     +  'No tienes permiso para ver esta comparación.</p></div></div>';
            }
            // v5.43 — encabezado común (UI.cabecera) con Volver a la izquierda, fuera de la tarjeta.
            var html = '<div class="audit-screen">'
                     + UI.cabecera('Físico vs Sistema', '',
                                   { volver: 'fvsVolverAConteo()', volverEtiqueta: 'Volver a Conteo' })
                     + '<div class="if-card">';
            // v5.45 — resumen ejecutivo (KPIs + insignias) y pestañas arriba.
            _fvsInl = null;
            var datosFvs = fisicoVsSistemaCalcular();
            // v5.73 — «Exportar diferencias a Excel» vive en el ⋮ del encabezado (mismo id #fvsExportBtn).
            var _fvsExp = (datosFvs && typeof fvsExportBotonHtml === 'function' && typeof menuCabeceraHtml === 'function') ? fvsExportBotonHtml(datosFvs, _fvsOpcionesVista()) : '';
            // v5.93 — con grupos elegidos, el ⋮ también ofrece «Agregar … a reconteo» (antes un botón en la franja de controles).
            if (datosFvs && _fvsVista.grupos.length && _fvsMuestreoPuedeEditar()) {
                _fvsExp += '<button type="button" role="menuitem" class="rec-menu__item" data-psm-accion="fvs-grupos-muestreo"><i class="fa-solid fa-clipboard-list" aria-hidden="true"></i>'
                         + '<span>Agregar ' + (_fvsVista.grupos.length === 1 ? 'el grupo' : _fvsVista.grupos.length + ' grupos') + ' a reconteo</span></button>';
            }
            if (_fvsExp) html = html.replace(/<\/header>/, menuCabeceraHtml('fvsMenu', 'Acciones de Físico vs Sistema', _fvsExp) + '</header>');
            if (datosFvs) {
                html += _fvsTabsHtml(_fvsMuestreo().ids.filter(function(id) { return datosFvs.filas.some(function(f) { return f.id === id; }); }).length);
                html += _fvsKpisHtml(datosFvs);
                if (_fvsVista.tab === 'muestreo') return html + _fvsMuestreoHtml(datosFvs) + '</div></div>';
            }
            if (datosFvs) html += '<div id="fvsPanel" role="tabpanel" aria-labelledby="fvsTab-comparativo">';
            // v5.38 (densidad) — se retiró el párrafo descriptivo de la cabecera: la
            // tabla y sus controles ya dicen qué es y cómo está ordenada.
            // v5.93 — búsqueda, Ordenar y Filtros en UNA fila; el Estado (Faltante, Sobrante…) y los grupos viven en la hoja de filtros.
            html += '<div class="ps-bus">' + BusquedaUI.barra('fvs', {
                placeholder: 'Buscar producto o código…',
                etiqueta: 'Buscar en Físico vs Sistema'
            }) + _fvsControlesHtml(datosFvs) + '</div>';
            html += _fvsChipsHtml();
            html += BusquedaUI.region('fvs', _renderFvsResultados().html);
            if (datosFvs) html += '</div>';
            html += '</div>' + (datosFvs ? _fvsBarraSelHtml() : '') + '</div>';
            return html;
        }

        // Detalle de un inventario cerrado — SOLO LECTURA. Carga su snapshot
        // (bajo demanda, la primera vez que se abre) y ofrece exportar.
        function renderDetalleInventarioCerrado() {
            // v5.43 — encabezado común (UI.cabecera) con Volver al historial.
            let html = '<div class="audit-screen">';
            html += UI.cabecera('Inventario físico', 'Solo lectura: lo que quedó registrado al cerrarlo.',
                                { volver: 'auditoriaVolverAHistorial()', volverEtiqueta: _ifDetalleDesdeConteo ? 'Volver a Conteo' : 'Volver al historial' });
            html += '<div class="if-card">';

            if (_detalleInventarioCerradoData === null) {
                html += '<p class="pm-nota" style="margin:0;"><i class="fa-solid fa-hourglass" aria-hidden="true"></i> Cargando snapshot…</p></div></div>';
                const invRef = _db.collection('inventarioApp').doc(FIRESTORE_DOC_ID).collection('inventories').doc(_detalleInventarioCerradoId);
                Promise.all([invRef.get(), _readChunkedSubcollection(invRef, 'snapshotChunks')]).then(function(res) {
                    const invSnap = res[0];
                    _detalleInventarioCerradoData = { meta: invSnap.exists ? invSnap.data() : null, registros: res[1] || [] };
                    renderTab();
                }).catch(function(err) {
                    console.error('[InventarioFisico] Error cargando detalle:', err);
                    _detalleInventarioCerradoData = { meta: null, registros: [] };
                    renderTab();
                });
                return html;
            }

            const meta = _detalleInventarioCerradoData.meta;
            const registros = _detalleInventarioCerradoData.registros;
            if (!meta) {
                html += '<p class="pm-nota" style="color:var(--danger);margin:0;">No se pudo cargar este inventario.</p></div></div>';
                return html;
            }
            const usuarios = registros.filter(function(r) { return r.tipo === 'usuario'; });
            const productosSnap = registros.filter(function(r) { return r.tipo === 'producto'; });

            html += '<dl class="if-datos">';
            html += '<div class="if-dato"><dt>Inventario</dt><dd>#' + meta.numero + ' · Inventario Barra</dd></div>';
            html += '<div class="if-dato"><dt>Creado</dt><dd>' + new Date(meta.fechaCreacion).toLocaleDateString('es-MX') + ' por ' + escapeHtml(meta.creadoPorNombre || '—') + '</dd></div>';
            html += '<div class="if-dato"><dt>Cerrado</dt><dd>' + _cerradoTexto(meta.fechaCierre, meta.cerradoPorNombre) + '</dd></div>';
            html += '<div class="if-dato"><dt>Productos / participantes</dt><dd>' + (meta.totalProductos || productosSnap.length) + ' &nbsp;·&nbsp; ' + usuarios.length + '</dd></div>';
            html += '</dl>';

            // v5.55 — anulado: se dice arriba, con el motivo, y se puede restaurar.
            if (meta.anulado === true) {
                html += '<div class="pm-paso pm-paso--aviso" role="status"><div class="pm-paso__titulo"><i class="fa-solid fa-ban" aria-hidden="true"></i> Inventario anulado</div>'
                     +  '<div class="pm-paso__txt">' + escapeHtml(meta.motivoAnulacion || 'Sin motivo registrado')
                     +  (meta.anuladoPorNombre ? ' · ' + escapeHtml(meta.anuladoPorNombre) : '')
                     +  (meta.anuladoEn ? ' · ' + escapeHtml(new Date(meta.anuladoEn).toLocaleDateString('es-MX')) : '')
                     +  '. No se puede contabilizar. Los datos se conservan.</div>';
                if (isAdmin()) {
                    html += '<div class="pm-paso__acc"><button type="button" class="bt bt--secundario" onclick="restaurarInventario(\'' + jsArg(_detalleInventarioCerradoId) + '\', ' + (Number(meta.numero) || 0) + ')">'
                         +  '<i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Restaurar inventario</button></div>';
                }
                html += '</div>';
            }
            // v5.55 — descargar / compartir el conteo que quedó guardado al cierre (PDF y Excel).
            if (typeof conteoExportBotonInventarioHtml === 'function') html += conteoExportBotonInventarioHtml(_detalleInventarioCerradoId, meta.numero);

            if (hasPermission('inventory.export')) {
                html += '<button type="button" class="bt bt--secundario" onclick="exportarInventarioCerrado(\'' + jsArg(_detalleInventarioCerradoId) + '\', ' + meta.numero + ')"><i class="fa-solid fa-download" aria-hidden="true"></i> Exportar Excel</button>';
            }

            // ── FASE 3 · CONTABILIZAR ────────────────────────────────────────
            // El botón no se limita a estar o no estar: cuando no se puede, dice
            // POR QUÉ. Un control gris sin explicación manda al administrador a
            // adivinar, y aquí las tres razones posibles son muy distintas
            // entre sí.
            if (meta.estado === 'CONTABILIZADO') {
                // FASE 13 — un domingo-fin-de-mes deja los dos destinos
                // escritos en la cabecera (semanaDestino y mesDestino); se
                // muestran los que de verdad existan, en vez de asumir que
                // siempre hay una semana.
                var _destPartes = [];
                if (meta.semanaDestino) _destPartes.push('el stock inicial de la semana ' + escapeHtml(meta.semanaDestino));
                if (meta.mesDestino)    _destPartes.push('el corte contable del mes ' + escapeHtml(meta.mesDestino));
                if (meta.anclaDestino)  _destPartes.push('el ancla del Total desde el ' + escapeHtml(meta.anclaDestino));
                html += '<div class="pm-paso pm-paso--hecho" role="status">'
                     +  '<div class="pm-paso__titulo"><i class="fa-solid fa-book" aria-hidden="true"></i> Contabilizado</div>'
                     +  '<div class="pm-paso__txt">'
                     +  'Su resultado es ' + (_destPartes.length ? _destPartes.join(' y ') : '—')
                     +  (meta.contabilizadoEn ? ' · ' + new Date(meta.contabilizadoEn).toLocaleDateString('es-MX') : '')
                     +  '</div></div>';
            } else if (hasPermission('inventory.post')) {
                // Misma regla que el encabezado de Conteo y que la propia
                // contabilización (evaluarContabilizable, 75-auditoria-flujo).
                var _ev = evaluarContabilizable(meta);
                var _motivo = _ev.puede ? null : _ev.motivo;
                if (_motivo) {
                    html += '<div class="pm-paso pm-paso--aviso">'
                         +  '<div class="pm-paso__txt"><i class="fa-solid fa-book" aria-hidden="true"></i> No se puede contabilizar. ' + escapeHtml(_motivo) + '</div></div>';
                } else {
                    html += '<button type="button" class="bt bt--primario" onclick="contabilizarInventario(\'' + jsArg(_detalleInventarioCerradoId) + '\', ' + meta.numero + ')">'
                         +  '<i class="fa-solid fa-book" aria-hidden="true"></i> Contabilizar</button>';
                }
            }

            if (isAdmin() && inventarioAnulable(meta)) {
                html += '<button type="button" class="bt bt--secundario" onclick="anularInventario(\'' + jsArg(_detalleInventarioCerradoId) + '\', ' + (Number(meta.numero) || 0) + ')">'
                     +  '<i class="fa-solid fa-ban" aria-hidden="true"></i> Anular inventario</button>';
            }

            html += '<p class="if-seccion">Participantes</p>';
            html += '<div style="max-height:320px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;">';
            usuarios.forEach(function(u) {
                const completas = AREAS_CONTEO.filter(function(a) { return u.status && u.status[a] === 'completada'; }).length;
                html += '<div class="rc-hist__dato"><i class="fa-solid fa-user" aria-hidden="true"></i> <b>' + escapeHtml(u.email) + '</b> — ' + completas + '/' + AREAS_CONTEO.length + ' áreas completadas' + (u.isAdmin ? ' (admin)' : '') + '</div>';
            });
            html += '</div>';

            html += '</div></div>';
            return html;
        }


        function renderAuditoriaSeleccion() {
            const totalCompletas = auditoriaTotalAreasCompletadas();
            // FASE 7 (C2) — antes dividía entre 3 fijo: con una 4ª área la barra
            // pasaba de 100 %, y con dos se quedaba corta.
            const totalAreas = (typeof AREAS_CONTEO !== 'undefined' && AREAS_CONTEO.length) ? AREAS_CONTEO.length : 1;
            const porcentaje = Math.min(100, Math.round((totalCompletas / totalAreas) * 100));
            const todasCompletas = auditoriaTodasCompletas();
            const statusRef = isAdmin() ? auditoriaStatus : myAuditoriaStatus;

            // FASE 10B — una sola columna (ver cabecera de _renderInventarioFisicoHeader).
            // v5.28 (pedido de Eduardo, 16-oct-2026) — mismo diseño, más compacto:
            // if-pantalla--compacta reduce márgenes y tipografía y oculta lo que
            // repite información (css/utilidades.css). No cambia ninguna acción.
            let html = '<div class="audit-screen if-pantalla if-pantalla--compacta">';
            // v5.43 — encabezado común de ventana (UI.cabecera, js/03).
            html += UI.cabecera('Conteo', isAdmin()
                ? 'Inventario físico por áreas: crea, cuenta, cierra y revisa.'
                : 'Cuenta los productos de tu área y finaliza.');

            // ── 1-3. Estado, datos y acciones del Inventario Físico ─────────
            html += '<div class="if-barra">' + renderAuditUserPanel() + _ifFiltrosBotonHtml() + '</div>';
            html += _ifBotonNuevoHtml();
            html += _ifFiltrosHtml();
            html += _ifHayFiltro() ? _ifResultadosHtml() : _renderInventarioFisicoHeader();
            html += _muestreoConteoTarjetaHtml();
            // v5.54 — exportar / compartir el conteo activo en PDF o Excel (js/97-exportar-conteo.js)
            if (_ifHayFiltro() && typeof conteoExportBotonHtml === 'function') html += conteoExportBotonHtml();

            html += renderAuditComparePanel();

            // ── 4. Áreas ────────────────────────────────────────────────────
            // v5.90 — una fila por área. Tocar el nombre entra a contar; la flecha despliega quién contó; «Cerrar»
            // (para todos) es un botón aparte, fuera de la zona que entra al área, y siempre pide confirmación.
            html += '<p class="if-seccion">Áreas</p>';
            html += '<div class="if-areas if-areas--compacto">';
            AREAS_CONTEO.forEach(area => { html += _ifAreaHtml(area, statusRef); });
            html += '</div>';

            // ── Exportar (rol-específico) ────────────────────────────────────
            if (todasCompletas) {
                html += '<div class="bt-pila" style="animation: springUp 0.26s var(--ease-out) both;">';
                if (isAdmin()) {
                    html += '<button type="button" class="audit-export-btn" onclick="exportarExcelAdminTotal()">';
                    html += '<i class="fa-solid fa-file-excel" style="font-size:1.1rem;"></i>';
                    html += 'EXPORTAR INVENTARIO TOTAL (TODOS LOS USUARIOS)';
                    html += '</button>';
                    html += '<p class="bt-nota">Inventario consolidado de todos los almacenes y todos los usuarios</p>';
                    html += '<button type="button" class="bt bt--primario" onclick="generarYPublicarReporte()">';
                    html += '<i class="fa-solid fa-cloud-arrow-up"></i> Publicar Inventario Total para Todos los Usuarios';
                    html += '</button>';
                } else if (hasPermission('inventory.export')) {
                    // v5.26/hallazgo#32.8 — antes se mostraba a CUALQUIER
                    // no-admin sin comprobar inventory.export: el Bartender
                    // por defecto (ROLES_SISTEMA_DEFECTO en
                    // js/50-roles-permisos.js) no tiene ese permiso, a
                    // diferencia del Subjefe de Barra. Se oculta el botón en
                    // vez de mostrarlo-y-rechazar, igual que el resto de la UI
                    // gateada por permiso en esta pantalla (p.ej. línea 568).
                    html += '<button type="button" class="audit-export-btn" onclick="exportarExcelMiConteo()">';
                    html += '<i class="fa-solid fa-file-excel" style="font-size:1.1rem;"></i>';
                    html += 'DESCARGAR MI CONTEO (ÁREAS FINALIZADAS)';
                    html += '</button>';
                    html += '<p class="bt-nota">Exporta únicamente tu conteo personal de las ' + AREAS_CONTEO.length + ' áreas</p>';
                }
                html += '</div>';
            }

            // ── 5. Zona de peligro, al final ─────────────────────────────────
            html += _renderZonaCerrarInventario();

            html += '</div>'; // audit-screen
            return html;
        }

        /**
         * _adminRelTime(ts) — formatea un timestamp en texto relativo compacto.
         * Ejemplo: "hace 5 s", "hace 2 min", "hace 1 h"
         */
        function _adminRelTime(ts) {
            if (!ts) return '';
            const diff = Math.floor((Date.now() - ts) / 1000);
            if (diff < 5)   return 'justo ahora';
            if (diff < 60)  return 'hace ' + diff + ' s';
            if (diff < 3600) return 'hace ' + Math.floor(diff / 60) + ' min';
            return 'hace ' + Math.floor(diff / 3600) + ' h';
        }

        // ═════════════════════════════════════════════════════════════
        //  v5.90 — ÁREAS COMPACTAS (pedido de Eduardo, 28-dic-2026)
        //  Lo primero: área, cuántas personas contaron y hace cuánto se movió algo. Al desplegar: cada persona con su
        //  estado, sus productos y las acciones de administración (Ver, Habilitar, Reabrir) de quien ya finalizó.
        //  Reemplaza el panel «Conteos por usuario». Solo ve personas quien puede ver conteos ajenos.
        // ═════════════════════════════════════════════════════════════
        var _ifAreaAbierta = {};   // área → true: desplegada (sobrevive a los repintados en vivo)

        function _ucProductos(u, area) {
            return Object.keys(u.conteo || {}).filter(function(pid) {
                var d = u.conteo[pid] && u.conteo[pid][area];
                return d && (d.enteras > 0 || (d.abiertas || []).some(function(v) { return v > 0; }));
            }).length;
        }
        /** 'ok' finalizada · 'cont' contando (hay cantidades y no finalizó) · 'nada' sin iniciar. */
        function _ucEstadoArea(u, area) {
            if (u.status && u.status[area] === 'completada') return 'ok';
            return _ucProductos(u, area) > 0 ? 'cont' : 'nada';
        }
        function _ucNombre(u) {
            var e = String(u.email || u.uid || '?');
            return e.indexOf('@') > 0 ? e.slice(0, e.indexOf('@')) : e;
        }
        function _ifPlural(n, palabra) { return n + ' ' + palabra + (n === 1 ? '' : 's'); }

        function _ifAreaUsuarioHtml(u, area) {
            var e = _ucEstadoArea(u, area);
            var hace = u.updatedAt ? _adminRelTime(u.updatedAt) : '';
            var h = '<div class="if-usr"><div class="if-usr__txt"><b title="' + escapeHtml(u.email || '') + '">' + escapeHtml(_ucNombre(u)) + '</b>'
                  + '<span>' + (e === 'ok' ? 'Finalizó' : '<span class="audit-counting-badge__punto" aria-hidden="true"></span> Contando') + ' · ' + _ifPlural(_ucProductos(u, area), 'producto')
                  + (hace ? ' · ' + escapeHtml(hace) : '') + '</span></div>';
            if (e === 'ok') {
                h += '<div class="if-acc-usuario">'
                   + '<button type="button" class="bt bt--secundario" onclick="adminVerConteoUsuario(\'' + jsArg(u.uid) + '\',\'' + jsArg(area) + '\')"><i class="fa-solid fa-eye" aria-hidden="true"></i> Ver</button>'
                   + '<button type="button" class="bt bt--secundario" onclick="adminUnlockAreaUsuario(\'' + jsArg(u.uid) + '\',\'' + jsArg(area) + '\')"><i class="fa-solid fa-unlock" aria-hidden="true"></i> Habilitar</button>';
                if (hasPermission('inventory.reopenArea') && _inventarioActivo && _inventarioActivo.estado === 'SINCRONIZADO') {
                    h += '<button type="button" class="bt bt--secundario" onclick="reabrirAlmacenAdmin(\'' + jsArg(u.uid) + '\',\'' + jsArg(area) + '\')"><i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i> Reabrir</button>';
                }
                h += '</div>';
            }
            return h + '</div>';
        }

        function _ifAreaHtml(area, statusRef) {
            var isCompleta = statusRef[area] === 'completada';
            var tieneUnlock = !isAdmin() && Object.keys(myAuditoriaUnlocks)
                .some(k => k.endsWith('__' + area) && !myAuditoriaUnlocks[k].used);
            var verOtros = puedeVerConteosAjenos();
            var personas = !verOtros ? [] : Object.values(allUsersAuditoria).filter(function(u) { return _ucEstadoArea(u, area) !== 'nada'; });
            var ultimo = personas.reduce(function(m, u) { return Math.max(m, u.updatedAt || 0); }, 0);
            var abierta = !!_ifAreaAbierta[area] && personas.length > 0;
            var partes = [];
            if (isCompleta) partes.push('Completada');
            if (verOtros) {
                if (personas.length) partes.push(_ifPlural(personas.length, 'usuario'));
                else if (!isCompleta) partes.push('Sin conteo');
                if (ultimo) partes.push(_adminRelTime(ultimo));
            } else if (!isCompleta) {
                partes.push('Pendiente');
            }

            var accionArea = '';
            var detalle = '';
            if (isCompleta) {
                // FASE 2B — auditoriaConteo es el agregado de TODAS las personas; myAuditoriaConteo es el propio.
                const conteoRef = verOtros ? auditoriaConteo : myAuditoriaConteo;
                const totalProductos = products.filter(p => conteoRef[p.id] && conteoRef[p.id][area] &&
                    (conteoRef[p.id][area].enteras > 0 || (conteoRef[p.id][area].abiertas || []).some(a => a > 0))).length;
                detalle = totalProductos + ' con cantidad';
                // D — según el permiso, no según isAdmin(): el mismo criterio que aplica reabrirArea().
                if (hasPermission('inventory.reopenArea')) {
                    accionArea = '<button type="button" class="bt bt--secundario if-area__accion" onclick="reabrirArea(\'' + jsArg(area) + '\')" aria-label="Reabrir ' + escapeHtml(areasAuditoria[area]) + '"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Reabrir</button>';
                } else if (tieneUnlock) {
                    detalle += ' · <span style="color:var(--amber);font-weight:700;"><i class="fa-solid fa-unlock" aria-hidden="true"></i> Corrección habilitada</span>';
                } else {
                    detalle += ' · <span style="color:var(--green);font-weight:700;"><i class="fa-solid fa-lock" aria-hidden="true"></i> Bloqueada</span>';
                }
            } else if (hasPermission('inventory.closeOther')) {
                // FASE 2A — cerrar el área para TODAS las personas es una acción visible y propia.
                accionArea = '<button type="button" class="bt bt--secundario if-area__accion if-area__cerrar" onclick="auditoriaCerrarArea(\'' + jsArg(area) + '\')" aria-label="Cerrar ' + escapeHtml(areasAuditoria[area]) + ' para todos" title="Cerrar para todos"><i class="fa-solid fa-lock" aria-hidden="true"></i> Cerrar</button>';
            }

            var h = '<div class="if-area"><div class="if-area__fila">';
            h += '<div class="audit-area-card' + (isCompleta ? ' completada' : '') + '"'
               + ' onclick="auditoriaEntrarArea(\'' + jsArg(area) + '\')"'
               + ' data-activar-teclado role="button" tabindex="0" aria-label="Entrar a ' + escapeHtml(areasAuditoria[area]) + '">';
            h += '<span class="if-area__punto' + (isCompleta ? ' if-area__punto--ok' : (personas.length ? ' if-area__punto--cont' : '')) + '" aria-hidden="true"></span>';
            h += '<div class="audit-area-info"><div class="audit-area-name">' + escapeHtml(areasAuditoria[area]) + '</div>';
            h += '<div class="audit-area-status ' + (isCompleta ? 'completada' : 'pendiente') + '">' + escapeHtml(partes.join(' · ')) + '</div>';
            if (detalle) h += '<div class="if-area__detalle">' + detalle + '</div>';
            h += '</div></div>';
            if (personas.length) {
                h += '<button type="button" class="if-area__mas" data-if-area="' + escapeHtml(String(area)) + '" aria-expanded="' + (abierta ? 'true' : 'false') + '"'
                   + ' aria-label="Quién contó en ' + escapeHtml(areasAuditoria[area]) + '"><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button>';
            }
            h += accionArea + '</div>';
            if (abierta) h += '<div class="if-area__usuarios">' + personas.map(function(u) { return _ifAreaUsuarioHtml(u, area); }).join('') + '</div>';
            return h + '</div>';
        }
        document.addEventListener('click', function(e) {
            var b = e.target && e.target.closest ? e.target.closest('[data-if-area]') : null;
            if (!b) return;
            var area = b.getAttribute('data-if-area');
            _ifAreaAbierta[area] = !_ifAreaAbierta[area];
            renderTab();
        });

        /** Admin muestra el conteo de un usuario en un área específica */
        function adminVerConteoUsuario(uid, area) {
            const u = allUsersAuditoria[uid];
            if (!u) return;
            const prods = products.filter(p => u.conteo[p.id] && u.conteo[p.id][area] &&
                (u.conteo[p.id][area].enteras > 0 || (u.conteo[p.id][area].abiertas || []).some(v => v > 0)));
            if (prods.length === 0) { showNotification('Sin productos contados en esta área'); return; }
            const lines = prods.map(p => {
                const d = u.conteo[p.id][area];
                return escapeHtml(p.name) + ': ' + (d.enteras || 0) + ' ent, ' + (d.abiertas || []).length + ' ab';
            }).join('\n');
            showConfirm('Conteo de ' + u.email + ' — ' + areasAuditoria[area] + ':\n\n' + lines, null, { soloInformar: true });
        }

        /** Admin habilita corrección de un área completa para un usuario (por producto) */
        function adminUnlockAreaUsuario(uid, area) {
            const u = allUsersAuditoria[uid];
            if (!u) return;
            // Mostrar lista de productos para elegir cuál desbloquear
            const prods = products.filter(p => u.conteo[p.id] && u.conteo[p.id][area]);
            if (prods.length === 0) { showNotification('No hay productos contados para desbloquear'); return; }
            // Por simplicidad: desbloquear todos los productos del área para ese usuario
            showConfirm('¿Habilitar corrección de TODOS los productos de ' + areasAuditoria[area] + ' para ' + u.email + '?\n\nEl usuario podrá modificar su conteo de esta área.', function() {
                Promise.all(prods.map(p => adminUnlockProducto(uid, p.id, area)))
                    .then(() => showNotification('🔓 Correcciones habilitadas para ' + u.email))
                    .catch(err => { console.error(err); showNotification('❌ Error al habilitar'); });
            });
        }

        // FASE 6 — región de resultados del conteo de un área. La llama
        // renderAuditoriaConteo() y, sin reconstruir la pantalla, BusquedaUI al
        // buscar o filtrar. Recalcula aquí lo que necesita (área, conteo de
        // referencia) para poder llamarse sola.
        function _renderConteoResultados() {
            const area = auditoriaAreaActiva;
            const conteoRef = puedeVerConteosAjenos() ? auditoriaConteo : myAuditoriaConteo;
            const r   = _buscarConteo(area, conteoRef);
            const filteredProducts = r.items;
            const lim = BusquedaUI.limite('conteo');
            let html = '';
            html += BusquedaUI.resumen('conteo', r.coincidencias, r.total, 'producto', 'productos');
            html += '<div class="flex flex-col gap-3 inv-card-list">';

            if (filteredProducts.length === 0) {
                html += BusquedaUI.vacio('conteo', 'productos');
            } else {
                filteredProducts.slice(0, lim).forEach((product, idx) => {
                    // Leer conteo de auditoría (no del inventario operativo)
                    const areaData = (conteoRef[product.id] && conteoRef[product.id][area]) || { enteras: 0, abiertas: [] };
                    const enteras  = areaData.enteras || 0;
                    const abiertas = areaData.abiertas || [];
                    const hasData  = enteras > 0 || abiertas.some(a => a > 0);
                    const hasExtra = abiertas.length > 1;
                    const isExpanded = expandedCards.has(product.id);
                    const delay = Math.min(idx * 35, 350);
                    const usaConversion = tieneConversion(product);

                    // Total con conversión
                    let totalFinal = enteras;
                    if (usaConversion) {
                        abiertas.forEach(oz => { totalFinal += convertirOzAPuntos(oz, product.capacidadMl, product.pesoBotellaLlenaOz); });
                    } else {
                        abiertas.forEach(v => { totalFinal += (v || 0); });
                    }

                    const puntosAbiertas = abiertas.map(pesoOz =>
                        usaConversion
                            ? convertirOzAPuntos(pesoOz, product.capacidadMl, product.pesoBotellaLlenaOz)
                            : pesoOz
                    );

                    // FIX #4: onkeydown para activar la tarjeta con Enter/Espacio desde teclado
                    // FASE 8C: alerta_conflicto (conteoAreas, retirada) → _hayConflicto,
                    // que vive en auditoriaConteo vía _recalcAdminAggregatedConteo y ahora
                    // cubre enteras Y abiertas (ver js/45-inventario-datos.js).
                    html += '<div class="inv-card' + (hasData ? ' has-data' : '') + (areaData._hayConflicto ? ' inv-card--conflict' : '') + '" data-sbx-item'
                          + ' onclick="openInventarioModal(\'' + jsArg(product.id) + '\')"'
                          + ' data-activar-teclado'
                          + ' role="button" tabindex="0" aria-label="Contar ' + escapeHtml(product.name) + '" style="animation-delay:' + delay + 'ms">';
                    html += '<div class="inv-card__ripple"></div>';

                    // ══════════════════════════════════════════════════════
                    //  REDISEÑO R4 — la cabecera de la tarjeta de conteo
                    //  ────────────────────────────────────────────────────
                    //  Mismo contenido, mismo onclick, misma tarjeta: lo que
                    //  cambia es qué se ve primero.
                    //    · Monograma a la izquierda, el MISMO que en Inicio:
                    //      un producto debe verse igual en toda la app.
                    //    · El total pasa de una cajita de 0.6875rem a la
                    //      cifra grande de la tarjeta, en mono tabular. Es lo
                    //      que el jefe de barra mira para saber si un
                    //      producto ya está contado y en cuánto.
                    //    · El conflicto lo pinta UI.badge(), no una píldora
                    //      propia de esta pantalla.
                    // ══════════════════════════════════════════════════════
                    html += '<div class="inv-card__header">';
                    html += (typeof UI !== 'undefined' && UI.mono) ? UI.mono(product.name, product.group) : '';
                    html += '<div style="min-width:0;flex:1">';
                    html += '<div class="inv-card__name">' + resaltarBusqueda(product.name, _conteoSearchTerm) + '</div>';
                    html += '<span class="inv-card__group-badge">' + escapeHtml(product.group || 'General') + '</span>';
                    if (areaData._hayConflicto) {
                        html += '<div class="inv-card__conflict-badge">'
                              + ((typeof UI !== 'undefined' && UI.badge)
                                 ? UI.badge('conflicto', { texto: 'Conflicto de conteo' })
                                 : '<i class="fa-solid fa-triangle-exclamation"></i> Conflicto de conteo')
                              + '</div>';
                    }
                    html += '</div>';
                    // HOTFIX: en modo cantidad (KGS/LTS/PZA) el conteo admite hasta
                    // 3 decimales (ver 70-conversion-render.js); toFixed(2) fijo aqui
                    // redondeaba la vista a 2 y ocultaba, por ejemplo, 1.245 -> "1.25".
                    // El dato guardado siempre fue exacto: esto solo corrige la vista.
                    const totalFinalTexto = usaConversion ? totalFinal.toFixed(2) : String(Math.round(totalFinal * 1000) / 1000);
                    // Sin contar y contado en cero NO son lo mismo: el primero sale
                    // apagado, el segundo con la cifra en firme. En un inventario esa
                    // diferencia decide si hay que volver a pasar por el producto.
                    // v5.23 (diseño Conteo) — bajo la cifra, una palabra: Capturado /
                    // Pendiente. Es el mismo criterio de "hasData" de siempre.
                    html += '<div class="inv-card__valor">';
                    html += '<div class="inv-card__total' + (hasData ? '' : ' inv-card__total--vacio') + '"'
                          + ' title="Total (enteras + fracciones de abiertas)">'
                          + '<span class="num bi-cifra inv-card__total-n">' + totalFinalTexto + '</span>'
                          + '<span class="inv-card__total-u">u</span>'
                          + '</div>';
                    html += '<span class="inv-card__estado' + (hasData ? ' inv-card__estado--ok' : '') + '">' + (hasData ? 'Capturado' : 'Pendiente') + '</span>';
                    html += '</div>';
                    html += '</div>';

                    html += '<div class="inv-card__chips">';
                    html += '<div class="inv-chip entera' + (enteras === 0 ? ' empty' : '') + '">';
                    html += '<span class="inv-chip__val">' + (enteras > 0 ? enteras : '0') + '</span>';
                    html += '<span class="inv-chip__label">Entera</span>';
                    html += '</div>';

                    /**
                     * R4 — EL MISMO NÚMERO, DOS VALORES EN LA MISMA TARJETA.
                     *
                     * El HOTFIX de decimales (ver claude/hotfix-decimales-conteo-fisico)
                     * arregló el TOTAL: en modo cantidad el conteo admite 3 decimales y
                     * toFixed(2) redondeaba 1.245 a "1.25". Pero el chip se quedó con
                     * toFixed(2), así que una aceituna contada en 1.245 salía con el
                     * total en 1.245 y el chip en 1.25, uno al lado del otro.
                     *
                     * Se aplica aquí el mismo redondeo que al total. Solo afecta a la
                     * VISTA: el dato guardado siempre fue exacto.
                     */
                    const _chipCantidad = (v) => String(Math.round((v || 0) * 1000) / 1000);
                    const pt1 = puntosAbiertas.length > 0 ? puntosAbiertas[0] : 0;
                    const ab1Raw = abiertas.length > 0 ? abiertas[0] : 0;
                    const ab1Label = usaConversion ? (pt1 * 100).toFixed(0) + '%' : _chipCantidad(pt1);
                    html += '<div class="inv-chip abierta' + (pt1 === 0 ? ' empty' : '') + '">';
                    html += '<span class="inv-chip__val">' + ab1Label + '</span>';
                    html += '<span class="inv-chip__label">' + (usaConversion ? ab1Raw.toFixed(1) + ' oz' : 'Abierta 1') + '</span>';
                    html += '</div>';

                    html += '</div>'; // FIX-3: cierre de .inv-card__chips ANTES de chips extra

                    if (hasExtra) {
                        // FIX-3: wrap chips extra en .inv-card__extra con id="card-extra-{id}"
                        // para que toggleCardExpand() lo encuentre y aplique la clase .open
                        html += '<div class="inv-card__extra' + (isExpanded ? ' open' : '') + '" id="card-extra-' + escapeHtml(product.id) + '">';
                        puntosAbiertas.slice(1).forEach((pt, i) => {
                            const rawOz = abiertas[i + 1] || 0;
                            const chipLabel = usaConversion ? (pt * 100).toFixed(0) + '%' : _chipCantidad(pt);
                            html += '<div class="inv-chip abierta' + (pt === 0 ? ' empty' : '') + '">';
                            html += '<span class="inv-chip__val">' + chipLabel + '</span>';
                            html += '<span class="inv-chip__label">' + (usaConversion ? rawOz.toFixed(1) + ' oz' : 'Abierta ' + (i + 2)) + '</span>';
                            html += '</div>';
                        });
                        html += '</div>'; // close .inv-card__extra
                    }

                    if (hasExtra) {
                        html += '<button class="inv-card__expand-btn' + (isExpanded ? ' open' : '') + '" id="card-expand-btn-' + escapeHtml(product.id) + '" onclick="toggleCardExpand(\'' + jsArg(product.id) + '\', event)" aria-expanded="' + isExpanded + '">';
                        html += '<svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M19 9l-7 7-7-7"/></svg>';
                        html += '<span>' + (isExpanded ? 'Ocultar' : 'Ver más abiertas') + '</span>';
                        html += '<span style="font-size:0.65rem;opacity:0.7;margin-left:2px">(+' + (abiertas.length - 1) + ')</span>';
                        html += '</button>';
                    }
                    html += '</div>'; // inv-card

                    // ── Trail multiusuario (quién contó, cuánto, cuándo, diferencias) ──
                    html += renderAuditTrailForProduct(product.id, area); // FIX-04: usa var local en lugar de global
                });
            }
            html += '</div>'; // flex flex-col gap-3
            html += BusquedaUI.centinela('conteo', filteredProducts.length - lim);
            return { html: html, coincidencias: r.coincidencias, total: r.total };
        }

        // ── Pantalla 2: Conteo de un área específica ───────────────────────────
        // v5.92 (pedido de Eduardo, 28-dic-2026) — cambiar de almacén DENTRO del conteo pide confirmación, con el avance del
        // área actual. Si el destino está bloqueado no se pregunta: auditoriaEntrarArea() avisa el motivo.
        function conteoCambiarArea(area) {
            if (area === auditoriaAreaActiva) return;
            if (_motivoAreaBloqueada(area)) { auditoriaEntrarArea(area); return; }
            const origen = auditoriaAreaActiva;
            const actual = areasAuditoria[origen] || origen;
            const destino = areasAuditoria[area] || area;
            const conteoRef = puedeVerConteosAjenos() ? auditoriaConteo : myAuditoriaConteo;
            const n = products.filter(function(p) { const d = conteoRef[p.id] && conteoRef[p.id][origen]; return d && (d.enteras > 0 || (d.abiertas || []).some(function(x) { return x > 0; })); }).length;
            showConfirm('¿Cambiar a ' + destino + '?\n\nLlevas ' + n + ' de ' + products.length + ' en ' + actual + '. Lo que capturaste se conserva.',
                function() { auditoriaEntrarArea(area); },
                { tipo: 'normal', textoOk: 'Cambiar a ' + destino, textoCancelar: 'Seguir en ' + actual });
        }

        // v5.62 (A1) — selector de área dentro del conteo. Cada botón llama a conteoCambiarArea(), que confirma y usa la MISMA entrada que
        // las tarjetas del panel de áreas, con sus mismos candados (inventario cerrado, área completada sin corrección).
        // Los conteos ya guardados viven en los datos de cada área, así que cambiar de área no pierde nada.
        function _cntAreasHtml(actual, conteoRef) {
            if (typeof AREAS_CONTEO === 'undefined' || AREAS_CONTEO.length < 2) return '';
            const statusRef = isAdmin() ? auditoriaStatus : myAuditoriaStatus;
            let h = '<nav class="cnt-areas" aria-label="Cambiar de área">';
            AREAS_CONTEO.forEach(function(a) {
                const n = products.filter(function(p) { const d = conteoRef[p.id] && conteoRef[p.id][a]; return d && (d.enteras > 0 || (d.abiertas || []).some(function(x) { return x > 0; })); }).length;
                const comp = statusRef[a] === 'completada', es = a === actual, nom = areasAuditoria[a] || a;
                h += '<button type="button" class="cnt-areas__btn' + (es ? ' cnt-areas__btn--on' : '') + (comp ? ' cnt-areas__btn--ok' : '') + '"'
                   + (es ? ' aria-current="true"' : ' onclick="conteoCambiarArea(\'' + jsArg(a) + '\')"')
                   + ' aria-label="' + escapeHtml(nom + (es ? ' (área actual)' : '') + ': ' + n + ' de ' + products.length + ' capturados' + (comp ? ', completada' : '')) + '">'
                   + '<span class="cnt-areas__nom">' + escapeHtml(nom) + '</span>'
                   + '<span class="cnt-areas__n num">' + (comp ? '<i class="fa-solid fa-circle-check" aria-hidden="true"></i> ' : '') + n + '/' + products.length + '</span></button>';
            });
            return h + '</nav>';
        }

        function renderAuditoriaConteo() {
            const area = auditoriaAreaActiva;
            const nombreArea = areasAuditoria[area];
            // Para el usuario: usa myAuditoriaStatus; para el admin: auditoriaStatus
            const estaCompleta = isAdmin()
                ? (auditoriaStatus[area] === 'completada')
                : (myAuditoriaStatus[area] === 'completada');
            // Usuario con área completada → solo lectura SALVO que tenga unlock pendiente
            const tieneUnlocksPendientes = !isAdmin() && Object.keys(myAuditoriaUnlocks)
                .some(k => k.endsWith('__' + area) && !myAuditoriaUnlocks[k].used);
            const soloLectura = estaCompleta && !isAdmin() && !tieneUnlocksPendientes;
            // Conteo a mostrar en las tarjetas
            // FASE 2B — el criterio deja de ser el rol y pasa a ser el
            // permiso de privacidad: auditoriaConteo agrega el conteo de
            // todas las personas, myAuditoriaConteo es solo el propio.
            const conteoRef = puedeVerConteosAjenos() ? auditoriaConteo : myAuditoriaConteo;

            let html = '<div class="audit-screen">';

            // ── Header sticky del área ────────────────────────────────────────
            // v5.23 (diseño Conteo): fila 1 = volver + "Conteo ciego"; fila 2 =
            // área, inventario y fecha a la izquierda, "capturados" a la derecha;
            // y el medidor segmentado. Mismos datos que antes (productos con
            // cantidad / total), solo ordenados como en el diseño.
            const ingresados = products.filter(p => conteoRef[p.id] && conteoRef[p.id][area] && (conteoRef[p.id][area].enteras > 0 || (conteoRef[p.id][area].abiertas || []).some(a => a > 0))).length;
            const _invCab = (typeof _inventarioActivo !== 'undefined') ? _inventarioActivo : null;
            let _subCab = '';
            if (_invCab) {
                _subCab = 'Inventario #' + escapeHtml(String(_invCab.numero || '—'));
                if (_invCab.fechaRecuento) _subCab += ' · ' + escapeHtml(String(_invCab.fechaRecuento));
            }
            html += '<div class="audit-count-header">';
            html += '<div class="cnt-cab__fila">';
            html += '<button class="audit-back-btn" onclick="auditoriaVolverSeleccion()">';
            html += '<i class="fa-solid fa-chevron-left" aria-hidden="true"></i> Áreas';
            html += '</button>';
            html += '<span class="it-pill it-pill--info">Conteo ciego</span>';
            html += '</div>';
            html += '<div class="cnt-cab__fila cnt-cab__fila--area">';
            html += '<div class="cnt-cab__area">';
            html += '<div class="audit-count-area-badge"><i class="' + (areasAuditoriaFA[area] || 'fa-solid fa-location-dot') + '" aria-hidden="true"></i>&nbsp;' + nombreArea + '</div>';
            if (_subCab) html += '<div class="cnt-cab__sub">' + _subCab + '</div>';
            if (soloLectura) {
                // FIX #4 — Mensaje claro de que el área está bloqueada para el bartender
                html += '<div class="cnt-cab__aviso cnt-cab__aviso--warn"><i class="fa-solid fa-lock" aria-hidden="true"></i> Área completada — solicita al administrador reabrir para corregir</div>';
            } else if (estaCompleta && isAdmin()) {
                html += '<div class="cnt-cab__aviso cnt-cab__aviso--ok"><i class="fa-solid fa-circle-check" aria-hidden="true"></i> Área completada — editando como administrador</div>';
            }
            html += '</div>';
            // Contador de productos ingresados
            html += '<div class="cnt-cab__cifra"><span class="num cnt-cab__n">' + ingresados + '</span><span class="num cnt-cab__de"> / ' + products.length + '</span>'
                  + '<span class="cnt-cab__u">Capturados</span></div>';
            html += '</div>';
            if (typeof inicioMedidor === 'function') html += inicioMedidor(ingresados, products.length);
            html += '</div>'; // end audit-count-header
            html += _cntAreasHtml(area, conteoRef);   // v5.62 (A1) — cambiar de área sin volver al panel

            // ── Pantalla bloqueada para bartender ────────────────────────────
            // FIX #4: Si soloLectura, mostrar vista de resumen en lugar del formulario
            if (soloLectura) {
                html += '<div style="margin:16px 0;padding:20px;background:var(--surface);border:1px solid var(--border);border-radius:var(--r-lg);text-align:center;">';
                html += '<i class="fa-solid fa-lock inicio-vacio__ico" aria-hidden="true"></i>';
                html += '<p style="font-size:0.85rem;font-weight:600;color:var(--txt-primary);margin-bottom:6px;">Tu conteo de "' + nombreArea + '" está registrado</p>';
                html += '<p style="font-size:0.75rem;color:var(--txt-muted);">Si necesitas hacer correcciones, pide al administrador que reabra esta área.</p>';
                html += '<div style="margin-top:16px;padding:12px;background:var(--bg);border-radius:var(--r-md);">';
                html += '<p style="font-size:0.7rem;font-weight:600;color:var(--txt-muted);margin-bottom:8px;">Resumen de tu conteo:</p>';
                const resumen = products.filter(p => {
                    const d = conteoRef[p.id] && conteoRef[p.id][area];
                    return d && (d.enteras > 0 || (d.abiertas || []).some(v => v > 0));
                });
                if (resumen.length === 0) {
                    html += '<p style="font-size:0.72rem;color:var(--txt-muted);">No se registraron cantidades en esta área.</p>';
                } else {
                    resumen.slice(0, 8).forEach(p => {
                        const d = conteoRef[p.id][area];
                        const key = p.id + '__' + area;
                        const hasUnlock = myAuditoriaUnlocks[key] && !myAuditoriaUnlocks[key].used;
                        html += '<div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;border-bottom:1px solid var(--border);font-size:0.72rem;">';
                        html += '<span style="color:var(--txt-primary);">' + escapeHtml(p.name) + (hasUnlock ? ' <i class="fa-solid fa-unlock" style="color:var(--amber);" title="Corrección habilitada"></i>' : '') + '</span>';
                        html += '<span style="color:var(--accent);font-weight:600;">' + (d.enteras || 0) + ' ent · ' + (d.abiertas || []).length + ' ab</span>';
                        html += '</div>';
                    });
                    if (resumen.length > 8) {
                        html += '<p style="font-size:0.68rem;color:var(--txt-muted);margin-top:6px;">... y ' + (resumen.length - 8) + ' producto(s) más</p>';
                    }
                }
                html += '</div>';
                html += '</div>';
                html += '</div>'; // audit-screen
                return html;
            }

            // ── Pill-rail de grupos (horizontal, reemplaza <select>) ──────────
            html += '<div class="grp-rail-wrap"><div class="grp-rail">';
            getAvailableGroups().forEach(function(group) {
                var isActive = selectedGroup === group;
                html += '<button type="button" class="grp-pill' + (isActive ? ' grp-pill--active' : '') + '"'
                      + ' onclick="updateSelectedGroup(\'' + jsArg(group) + '\')">'
                      + escapeHtml(group)
                      + '</button>';
            });
            html += '</div></div>';

            // ── Buscador (FASE 6: barra unificada) ───────────────────────────────
            // v5.75 — la barra queda fija al deslizar la lista (pedido de Eduardo, 7-dic-2026). Antes iba sin `sticky`
            // porque se suponía el encabezado del área pegajoso; hoy es estático (position: static), así que no se apilan.
            html += BusquedaUI.barra('conteo', {
                placeholder: 'Buscar por nombre, código o grupo…',
                etiqueta: 'Buscar producto en el conteo',
                sticky: true
            });
            html += BusquedaUI.chips('conteo', _chipsConteo(area, conteoRef));

            // v5.38 (densidad) — sin la línea "Conteo ciego — toca cada producto…":
            // la insignia CONTEO CIEGO de la cabecera ya lo dice.

            // ── Barra de estado multiusuario para el área actual ─────────────────
            // FIX-06: bloque { } limpio en lugar de IIFE innecesario
            // FASE 2B — esta barra dice cuántos dispositivos contaron el área y
            // cuántas diferencias hay entre ellos. Es información agregada, pero
            // sigue siendo información DERIVADA del conteo de otras personas y no
            // tenía ninguna guarda de rol: un bartender sabía en tiempo real si su
            // cifra discrepaba de la de su compañero, que es justo lo que el
            // conteo ciego debe impedir.
            if (puedeVerConteosAjenos()) {
                const auditUniqUsers = new Set();
                let   auditNConf     = 0;
                products.forEach(p => {
                    const auditSt = calcAuditStats(p.id, area);
                    if (auditSt) {
                        auditSt.totals.forEach(t => auditUniqUsers.add(t.userId));
                        if (auditSt.hasConflict) auditNConf++;
                    }
                });
                if (auditUniqUsers.size > 0) {
                    html += '<div class="audit-counting-status-bar">';
                    html += '<span class="audit-cstat-pill info">'
                          + '<i class="fa-solid fa-users" style="font-size:.63rem;margin-right:3px;"></i>'
                          + auditUniqUsers.size + ' dispositivo'
                          + (auditUniqUsers.size !== 1 ? 's' : '') + ' contaron esta área</span>';
                    if (auditUniqUsers.size >= 2 && auditNConf === 0) {
                        html += '<span class="audit-cstat-pill ok">'
                              + '<i class="fa-solid fa-circle-check" style="font-size:.63rem;margin-right:3px;"></i>'
                              + 'Sin diferencias</span>';
                    }
                    if (auditNConf > 0) {
                        html += '<span class="audit-cstat-pill warn">'
                              + '<i class="fa-solid fa-triangle-exclamation" style="font-size:.63rem;margin-right:3px;"></i>'
                              + auditNConf + ' diferencia'
                              + (auditNConf !== 1 ? 's' : '') + ' detectada'
                              + (auditNConf !== 1 ? 's' : '') + '</span>';
                    }
                    html += '</div>';
                }
            }

            // ── Lista de tarjetas (región que refresca la búsqueda) ───────────
            html += BusquedaUI.region('conteo', _renderConteoResultados().html);

            // ── Botón FINALIZAR ÁREA ──────────────────────────────────────────
            // FIX #4 — Solo mostrar si el área no está completada (o si es admin)
            if (!estaCompleta || isAdmin()) {
                html += '<button class="audit-finish-btn" onclick="auditoriaFinalizarConteo()">';
                html += '<i class="fa-solid fa-circle-check" style="font-size:1.1rem;"></i>';
                html += (estaCompleta && isAdmin() ? 'GUARDAR CORRECCIÓN — ' : 'FINALIZAR ÁREA — ') + nombreArea.toUpperCase();
                html += '</button>';
                html += '<p style="text-align:center;font-size:0.75rem;color:var(--txt-muted);margin-top:8px;margin-bottom:16px;">Guarda el conteo de este área y regresa al panel de áreas</p>';
            }

            html += '</div>'; // audit-screen
            return html;
        }

        // FASE 6 — región de resultados del historial de conteos.
        function _renderHistoriaResultados() {
            let html = '';
            const r = _buscarHistoria();
            const filteredInventories = r.items;
            const lim = BusquedaUI.limite('historia');
            if (filteredInventories.length === 0) {
                return { html: BusquedaUI.vacio('historia', 'conteos'), coincidencias: 0, total: r.total };
            }
            html += BusquedaUI.resumen('historia', r.coincidencias, r.total, 'conteo', 'conteos');
            html += '<div class="space-y-4 hi-lista">';
            filteredInventories.slice(0, lim).forEach((inv, idx) => {
                const isExpanded = expandedInventories.has(inv.id);
                const delay = Math.min(idx * 50, 400);
                const idEsc = escapeHtml(inv.id);
                // B14 (rediseño 2026-11) — tarjeta con clases del tema (antes gradientes fijos y SVG a mano). Mismas
                // funciones, mismos datos y mismo detalle; los botones de icono llevan aria-label.
                html += '<div class="hi-inv' + (isExpanded ? ' hi-inv--abierto' : '') + '" data-sbx-item style="animation: tabContentIn 0.3s ease-out both; animation-delay:' + delay + 'ms">';
                html += '<div class="hi-inv__cab" data-sbx-principal aria-expanded="' + (isExpanded ? 'true' : 'false') + '" onclick="toggleInventory(\'' + jsArg(inv.id) + '\')">';
                html += '<div class="hi-inv__txt"><div class="hi-inv__fila">';
                html += '<h3 class="hi-inv__folio">' + resaltarBusqueda(inv.id, _historiaSearchTerm) + '</h3>';
                html += '<span class="hi-inv__area">' + escapeHtml(areas[inv.area] || inv.area || 'General') + '</span>';
                html += '</div>';
                html += '<p class="hi-inv__meta">' + escapeHtml(inv.date) + ' · ' + inv.products.length + (inv.products.length === 1 ? ' producto' : ' productos') + ' · Cant. total: <span class="num">' + (inv.totalProducts || 0).toFixed(2) + '</span></p>';
                html += '</div>';
                html += '<div class="hi-inv__acc">';
                html += '<button type="button" class="ui-icono-btn" onclick="event.stopPropagation(); downloadInventory(\'' + jsArg(inv.id) + '\')" title="Descargar" aria-label="Descargar el conteo ' + idEsc + '"><i class="fa-solid fa-download" aria-hidden="true"></i></button>';
                html += '<button type="button" class="ui-icono-btn" onclick="event.stopPropagation(); shareInventoryWhatsApp(\'' + jsArg(inv.id) + '\')" title="Compartir" aria-label="Compartir el conteo ' + idEsc + ' por WhatsApp"><i class="fa-solid fa-paper-plane" aria-hidden="true"></i></button>';
                html += '<i class="fa-solid fa-chevron-down hi-inv__flecha" aria-hidden="true"></i>';
                html += '</div></div>';
                if (isExpanded) {
                    html += '<div class="hi-inv__det"><div class="hi-tabla-wrap">';
                    html += '<table class="hi-tabla"><thead><tr><th>Producto</th><th class="num">Stock (Enteras)</th><th class="num">Abiertas</th><th>Grupo</th></tr></thead><tbody>';
                    inv.products.forEach(p => {
                        const abiertasStr = p.abiertas ? p.abiertas.map(a => (a || 0).toFixed(2)).join(' + ') : '';
                        html += '<tr><td class="hi-td-n">' + escapeHtml(p.name) + '</td><td class="num">' + p.stock + ' ' + escapeHtml(p.unit) + '</td><td class="num hi-tabla__abiertas">' + escapeHtml(abiertasStr) + '</td><td class="hi-td-g">' + escapeHtml(p.group || 'General') + '</td></tr>';
                    });
                    html += '</tbody></table></div></div>';
                }
                html += '</div>';
            });
            html += '</div>';
            html += BusquedaUI.centinela('historia', filteredInventories.length - lim);
            return { html: html, coincidencias: r.coincidencias, total: r.total };
        }

        // v5.47 — Historia tiene dos vistas: Inventario (lo de siempre) y Pedidos (los generados). Solo en memoria.
        var _historiaVista = 'inventario';

        function historiaVista(v) {
            _historiaVista = (v === 'pedidos') ? 'pedidos' : 'inventario';
            renderTab();
        }

        function _historiaSegmentadoHtml() {
            var pedidos = _historiaVista === 'pedidos';
            var tab = function(id, icono, texto, n, on) {
                return '<button type="button" role="tab" id="hsTab-' + id + '" class="fvs-tab' + (on ? ' fvs-tab--on' : '') + '"'
                     + ' aria-selected="' + (on ? 'true' : 'false') + '" onclick="historiaVista(\'' + jsArg(id) + '\')">'
                     + '<i class="fa-solid ' + icono + '" aria-hidden="true"></i><span>' + texto + '</span><span class="fvs-tab__n num">' + n + '</span></button>';
            };
            return '<div class="fvs-tabs" role="tablist" aria-label="Historial">'
                 + tab('inventario', 'fa-boxes-stacked', 'Inventario', inventories.length, !pedidos)
                 + tab('pedidos', 'fa-clipboard-list', 'Pedidos', orders.length, pedidos)
                 + '</div>';
        }

        // B14 (rediseño 2026-11) — filtro por tipo de Historia: solo decide qué sección se ve (estado de vista en
        // memoria; no lee ni escribe datos). 'todo' | 'reportes' | 'conteos'.
        var _historiaTipo = 'todo';
        function historiaVerTipo(tipo) {
            _historiaTipo = (tipo === 'reportes' || tipo === 'conteos') ? tipo : 'todo';
            renderTab();
        }


        function renderHistoriaTab() {
            let html = UI.cabecera('Historial', 'Inventarios y pedidos generados.');
            // v5.71 — en la vista Pedidos, «Eliminar todos los pedidos» (solo admin) vive en el ⋮ del encabezado.
            if (_historiaVista === 'pedidos' && typeof historialPedidosMenuHtml === 'function') {
                html = html.replace(/<\/header>$/, historialPedidosMenuHtml() + '</header>');
            }
            // v5.79 — en la vista Inventario, «Eliminar historial» también vive en el ⋮ del encabezado.
            if (_historiaVista !== 'pedidos' && typeof historialInventariosMenuHtml === 'function') {
                html = html.replace(/<\/header>$/, historialInventariosMenuHtml() + '</header>');
            }
            html += _historiaSegmentadoHtml();
            if (_historiaVista === 'pedidos') return html + renderHistorialPedidos();

            // v5.79 — un solo nivel de filtro: se quitó Todo | Reportes | Conteos. Primero el historial de conteos
            // (lo que más se consulta) y debajo los reportes publicados, en una sección plegable.
            if (inventories.length === 0) {
                html += '<div class="ui-vacio ui-vacio--caja"><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i>No hay inventarios guardados</div>';
            } else {
                html += '<div class="hs-cab">';
                html += '<h3 class="ui-titulo ui-titulo--seccion"><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i> Historial de conteos</h3>';
                html += '</div>';
                // FASE 6 — barra unificada sobre folio, área, fecha y productos,
                // con chips por área cuando hay más de una.
                html += BusquedaUI.barra('historia', {
                    placeholder: 'Buscar por folio, área, fecha o producto…',
                    etiqueta: 'Buscar en el historial de conteos',
                    sticky: true
                });
                html += BusquedaUI.chips('historia', _chipsHistoria());
                html += BusquedaUI.region('historia', _renderHistoriaResultados().html);
            }

            // ── Sección plegable: Reportes publicados por admin (visible para todos). Cerrada en teléfono, abierta en PC. ──
            html += '<details id="historiaReportesWrap" class="hs-seccion"' + ((typeof window !== 'undefined' && window.innerWidth >= 768) ? ' open' : '') + '>';
            html += '<summary class="hi-rep__cab"><i class="fa-solid fa-file-chart-column" aria-hidden="true"></i> Reportes publicados <span id="historiaReportesN" class="hi-rep__n num"></span></summary>';
            html += '<div id="historiaReportesList" class="hi-reportes"><p class="ui-nota">Cargando…</p></div>';
            html += '</details>';

            // Cargar reportes async después de render
            setTimeout(function() {
                const el = document.getElementById('historiaReportesList');
                if (!el) return;
                // B14 — vacío y error con el estado común (mismos textos).
                if (!_db) { el.innerHTML = '<div class="ui-vacio"><i class="fa-solid fa-circle-info" aria-hidden="true"></i>Firebase no configurado</div>'; return; }
                _db.collection('reportes').orderBy('fechaTs', 'desc').limit(10).get()
                    .then(function(snap) {
                        if (!el) return;
                        if (snap.empty) { el.innerHTML = '<div class="ui-vacio"><i class="fa-solid fa-file-chart-column" aria-hidden="true"></i>Sin reportes publicados aún</div>'; return; }
                        let rhtml = '';
                        var nRep = document.getElementById('historiaReportesN'); if (nRep) nRep.textContent = snap.docs.length;
                        snap.docs.forEach(function(d) {
                            const r = d.data();
                            rhtml += '<div class="rep-card">';
                            rhtml += '<div class="rep-card-title"><i class="fa-solid fa-file-chart-column" aria-hidden="true"></i> ' + escapeHtml(r.fecha || d.id) + '</div>';
                            rhtml += '<div class="rep-card-meta ui-mono">' + (r.totalProductos || 0) + ' productos · publicado por admin</div>';
                            rhtml += '<div class="hs-rep-acciones">';
                            rhtml += '<button type="button" class="adm-btn" onclick="descargarReporte(\'' + jsArg(d.id) + '\')"><i class="fa-solid fa-download" aria-hidden="true"></i> Descargar Excel</button>';
                            // Icono eliminar — solo visible para admin
                            if (typeof isAdmin === 'function' && isAdmin()) {
                                rhtml += '<button type="button" class="ui-icono-btn ui-icono-btn--peligro" onclick="eliminarReporte(\'' + jsArg(d.id) + '\')" title="Eliminar reporte" aria-label="Eliminar reporte ' + escapeHtml(r.fecha || d.id) + '"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>';
                            }
                            rhtml += '</div>';
                            rhtml += '</div>';
                        });
                        el.innerHTML = rhtml;
                    }).catch(function(e) {
                        if (el) el.innerHTML = '<p class="ui-nota ui-nota--error">Error cargando reportes</p>';
                    });
            }, 80);

            return html;
        }

        function toggleInventory(invId) {
            if (expandedInventories.has(invId)) expandedInventories.delete(invId);
            else expandedInventories.add(invId);
            saveToLocalStorage();
            renderTab();
        }

        function downloadInventory(invId) {
            const inv = inventories.find(i => i.id === invId);
            if (!inv) return;
            // Bug #10 fix: cada botella abierta en su propia columna (igual que exportToExcel)
            const maxAb = Math.max(1, ...inv.products.map(p => (p.abiertas || []).length));
            const abHeaders = Array.from({ length: maxAb }, (_, i) => 'Abierta ' + (i + 1) + ' (oz)');
            const headers = ['Producto', 'Stock (Enteras)', ...abHeaders, 'Unidad', 'Grupo'];
            const rows = inv.products.map(p => {
                const ab = p.abiertas || [];
                const abCells = Array.from({ length: maxAb }, (_, i) =>
                    i < ab.length ? (ab[i] != null ? Number(ab[i]).toFixed(2) : '0.00') : '');
                return [p.name || '', p.stock || 0, ...abCells, p.unit || '', p.group || 'General'];
            });
            const csvEscape = v => { const s = String(v == null ? '' : v); return (s.includes(',') || s.includes('"') || s.includes('\n')) ? '"' + s.replace(/"/g, '""') + '"' : s; };
            const csv = [headers].concat(rows).map(row => row.map(csvEscape).join(',')).join('\n');
            const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            const safeDate = (inv.date || '').replace(/[/:,\s]/g, '-').replace(/-+/g, '-').replace(/-$/, '');
            a.download = inv.id + '_' + safeDate + '.csv';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => window.URL.revokeObjectURL(url), 1000);
            showNotification('Inventario descargado');
        }

        function shareInventoryWhatsApp(invId) {
            const inv = inventories.find(i => i.id === invId);
            if (!inv) return;
            let message = '*INVENTARIO ' + inv.id + '*\n';
            message += '━━━━━━━━━━━━━━━━━━━━━━━━━━\n';
            message += '📅 *Fecha:* ' + inv.date + '\n';
            message += '📍 *Área:* ' + (areas[inv.area] || inv.area || 'N/A') + '\n';
            message += '━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n';
            message += '*PRODUCTOS:*\n';
            inv.products.forEach((p, i) => {
                message += (i + 1) + '. ' + p.name + '\n';
                message += '   • Enteras: ' + p.stock + ' ' + p.unit + '\n';
                if (p.abiertas && p.abiertas.length) {
                    message += '   • Abiertas: ' + p.abiertas.map(a => (a || 0).toFixed(2)).join(' + ') + '\n';
                }
                message += '   • Grupo: ' + p.group + '\n\n';
            });
            message += '━━━━━━━━━━━━━━━━━━━━━━━━━━\n';
            message += '📦 *Total Enteras:* ' + (inv.totalProducts || 0).toFixed(2) + '\n';
            const url = 'https://wa.me/?text=' + encodeURIComponent(message);
            window.open(url, '_blank');
        }

        function generateProductId() {
            let maxNum = 0;
            products.forEach(p => {
                // FIX: guardia — p.id podría ser undefined/null en datos corruptos,
                // y .match() sobre undefined lanza TypeError bloqueando la apertura del modal.
                if (!p.id || typeof p.id !== 'string') return;
                const match = p.id.match(/^PRD-(\d+)$/);
                if (match) maxNum = Math.max(maxNum, parseInt(match[1], 10));
            });
            return 'PRD-' + String(maxNum + 1).padStart(3, '0');
        }

        // ── R1 (regla 14) — La casilla "Habilitar conteo de botella en oz" ─────
        // Vive en el formulario de producto y decide como se contara ese producto.
        // Estas dos funciones son todo su comportamiento en la interfaz.

        /**
         * Lee la casilla al guardar. Devuelve false —no lo que marque la casilla—
         * cuando faltan capacidad o peso lleno: sin esos dos numeros la conversion
         * no existe, y guardar true dejaria un producto que pide oz y no sabe
         * convertirlos. La interfaz ya lo impide; esto lo impide tambien si el
         * producto llega por importacion o por una version vieja de la pantalla.
         */
        function _leerCasillaOz(capacidadMl, pesoBotellaLlenaOz) {
            if (capacidadMl === undefined || pesoBotellaLlenaOz === undefined) return false;
            var el = document.getElementById('productConteoOz');
            return !!(el && el.checked);
        }

        // ── R2 (reglas 2 y 8) — el PV de Parrot ───────────────────────────────
        // Parrot genera un product_id por articulo de venta: PVA1001169. Es la
        // llave con la que se cruzan las ventas contra el catalogo. Cruzar por
        // nombre seria fragil: basta que cambien "Margarita" por "Margarita
        // Clasica" en la carta para que las ventas dejen de encontrar su producto.

        /**
         * Normaliza el PV mientras se escribe: mayusculas y sin espacios.
         * Un PV copiado de un Excel llega con espacios al final mas veces de las
         * que parece, y " PVA1001169" no cruza con "PVA1001169".
         */
        function _normalizarPV(el) {
            if (!el) return;
            var pos   = el.selectionStart;
            var antes = el.value;
            var val   = antes.toUpperCase().replace(/\s+/g, '');
            if (val !== antes) {
                el.value = val;
                // Conservar la posicion del cursor: sin esto, corregir una letra
                // en medio del PV manda el cursor al final en cada tecla.
                try { el.setSelectionRange(pos, pos); } catch (_) {}
            }
            _avisarPVDuplicado(val);
        }

        /**
         * Busca si otro producto ya usa ese PV. Devuelve el producto en conflicto
         * o null. Excluye el que se esta editando.
         */
        function _buscarPVDuplicado(pv) {
            if (!pv) return null;
            for (var i = 0; i < products.length; i++) {
                var p = products[i];
                if (!p.pv) continue;
                if (p.id === editingProductId) continue;
                if (String(p.pv).toUpperCase() === pv) return p;
            }
            return null;
        }

        // Aviso en vivo. No bloquea: avisar mientras se escribe y dejar seguir es
        // menos molesto que pelearse con el campo. El bloqueo real va al guardar.
        function _avisarPVDuplicado(pv) {
            var aviso = document.getElementById('productPVAviso');
            if (!aviso) return;
            var choque = _buscarPVDuplicado(pv);
            if (choque) {
                aviso.textContent = 'Ese PV ya lo usa ' + (choque.name || choque.id) + '.';
                aviso.style.color = 'var(--danger)';
            } else {
                aviso.textContent = 'Déjalo vacío si el producto no se vende tal cual en el punto de venta.';
                aviso.style.color = 'var(--txt-muted)';
            }
        }

        function _ponerCasillaOz(valor) {
            var el = document.getElementById('productConteoOz');
            if (el) el.checked = !!valor;
        }

        /**
         * Mantiene la casilla coherente con los datos que hay capturados.
         * Sin capacidad y peso lleno la conversion daria NaN, asi que la casilla
         * se desactiva y se explica por que, en vez de dejar marcar algo que no
         * puede funcionar y que fallaria despues, durante el conteo.
         */
        function _sincronizarCasillaOz() {
            var chk  = document.getElementById('productConteoOz');
            var hint = document.getElementById('productConteoOzHint');
            if (!chk) return;
            var cap  = parseFloat((document.getElementById('productCapacidadMl') || {}).value);
            var peso = parseFloat((document.getElementById('productPesoLlenaOz') || {}).value);
            var hayDatos = !isNaN(cap) && cap > 0 && !isNaN(peso) && peso > 0;

            chk.disabled = !hayDatos;
            if (!hayDatos && chk.checked) chk.checked = false;

            if (!hint) return;
            if (!hayDatos) {
                hint.textContent = 'Llena capacidad y peso lleno para poder activarlo.';
            } else if (chk.checked) {
                hint.textContent = 'Se contara como botellas enteras + botella abierta en oz.';
            } else {
                hint.textContent = 'Se contara con una sola cantidad, con decimales.';
            }
        }

        function openProductModal(productId) {
            const modal = document.getElementById('productModal');
            const title = document.getElementById('productModalTitle');
            document.getElementById('productId').value = '';
            document.getElementById('productName').value = '';
            document.getElementById('productUnit').value = 'Botellas';
            document.getElementById('productGroup').value = '';
            document.getElementById('productCapacidadMl').value = '';
            document.getElementById('productPesoLlenaOz').value = '';
            // P0 — limpiar tambien los campos de compras
            ['productPrecio','productStockMinimo','productConversion','productProveedor','productPV']
                .forEach(function(id) { var el = document.getElementById(id); if (el) el.value = ''; });
            var _hintPrecio = document.getElementById('productPrecioHint'); if (_hintPrecio) { _hintPrecio.hidden = true; _hintPrecio.textContent = ''; }
            if (productId) {
                const product = products.find(p => p.id === productId);
                if (product) {
                    editingProductId = product.id;
                    title.textContent = 'Editar Producto';
                    document.getElementById('productId').value = product.id;
                    document.getElementById('productName').value = product.name || '';
                    document.getElementById('productUnit').value = product.unit || 'Botellas';
                    document.getElementById('productGroup').value = product.group || '';
                    // Cargar campos de conversión si existen
                    if (product.capacidadMl) document.getElementById('productCapacidadMl').value = product.capacidadMl;
                    if (product.pesoBotellaLlenaOz) document.getElementById('productPesoLlenaOz').value = product.pesoBotellaLlenaOz;
                    // P0 — stockMinimo puede ser 0 y 0 es un valor legitimo ('no se
                    // repone'), asi que aqui NO vale un if(valor) como en los de arriba.
                    if (typeof product.precio      === 'number') document.getElementById('productPrecio').value      = product.precio;
                    // v5.47 — el precio vigente sale de la última compra: se dice aquí para que no sorprenda.
                    var _orig = precioProductoOrigen(product);
                    if (_hintPrecio && _orig.origen === 'compra') {
                        _hintPrecio.textContent = 'Precio vigente: $' + precioProducto(product).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                            + ' (última compra' + (_orig.fecha ? ' ' + _orig.fecha : '') + (_orig.folio ? ', folio ' + _orig.folio : '')
                            + '). Este campo es el precio del catálogo: se usa mientras no haya compra.';
                        _hintPrecio.hidden = false;
                    }
                    if (typeof product.conversion  === 'number') document.getElementById('productConversion').value  = product.conversion;
                    if (typeof product.stockMinimo === 'number') document.getElementById('productStockMinimo').value = product.stockMinimo;
                    if (product.proveedor) document.getElementById('productProveedor').value = product.proveedor;
                    if (product.pv) document.getElementById('productPV').value = product.pv;   // R2
                    // R1 (regla 14) — poblar la casilla con el modo REAL del producto.
                    // Es lo que evita el accidente silencioso: si no se poblara, abrir
                    // y guardar un producto antiguo lo cambiaria de modo de conteo sin
                    // que nadie tocara la casilla.
                    _ponerCasillaOz(tieneConversion(product));
                } else {
                    showNotification('Producto no encontrado');
                    return;
                }
            } else {
                editingProductId = null;
                title.textContent = 'Agregar Producto';
                document.getElementById('productId').value = generateProductId();
                _ponerCasillaOz(false);
            }
            _sincronizarCasillaOz();
            // R2 — recalcular el aviso de PV: si no, queda el rojo de la edicion anterior.
            _avisarPVDuplicado((document.getElementById('productPV') || {}).value || '');
            modal.classList.remove('hidden');
            document.body.classList.add('modal-open');
            setTimeout(() => {
                const firstInput = modal.querySelector('input, select') || modal.querySelector('button');
                if (firstInput) firstInput.focus();
            }, 50);
            // Focus trap
            modal._trapHandler = function(e) {
                if (e.key !== 'Tab') return;
                const focusable = Array.from(modal.querySelectorAll('input, select, textarea, button'));
                const first = focusable[0], last = focusable[focusable.length - 1];
                if (e.shiftKey) { if (document.activeElement === first) { e.preventDefault(); last.focus(); } }
                else { if (document.activeElement === last) { e.preventDefault(); first.focus(); } }
            };
            modal.addEventListener('keydown', modal._trapHandler);
        }

        function closeProductModal() {
            const modal = document.getElementById('productModal');
            if (modal._trapHandler) { modal.removeEventListener('keydown', modal._trapHandler); modal._trapHandler = null; }
            modal.classList.add('hidden');
            document.body.classList.remove('modal-open');
            editingProductId = null;
        }

        function saveProduct() {
            // FASE 2A — catalog.edit sustituye a la comprobación de rol. Sin
            // cambio para el administrador (comodín '*'); delegable a Subjefe
            // desde la pantalla de permisos.
            if (!hasPermission('catalog.edit')) { showNotification('⚠️ No tienes permiso para modificar productos'); return; }
            const name = document.getElementById('productName').value.trim();
            if (!name) { showNotification('La descripción es requerida'); return; }
            let productId = document.getElementById('productId').value.trim();
            if (!productId) productId = generateProductId();
            // Validar duplicado de ID
            const idExists = products.some(p => p.id === productId && p.id !== editingProductId);
            if (idExists) { showNotification('El ID ya existe'); return; }
            // Validar duplicado de nombre + grupo (case-insensitive)
            const group = document.getElementById('productGroup').value.trim() || 'General';
            const nameExists = products.some(p =>
                (p.name || '').toLowerCase() === name.toLowerCase() &&
                (p.group || '').toLowerCase() === group.toLowerCase() &&
                p.id !== editingProductId
            );
            if (nameExists) { showNotification('Ya existe un producto con ese nombre en el mismo grupo'); return; }

            const unit = document.getElementById('productUnit').value;
            // Campos opcionales de conversión
            const capacidadMlRaw    = parseFloat(document.getElementById('productCapacidadMl').value);
            const pesoLlenaOzRaw    = parseFloat(document.getElementById('productPesoLlenaOz').value);
            const capacidadMl       = isNaN(capacidadMlRaw) || capacidadMlRaw <= 0 ? undefined : capacidadMlRaw;
            const pesoBotellaLlenaOz = isNaN(pesoLlenaOzRaw) || pesoLlenaOzRaw <= 0 ? undefined : pesoLlenaOzRaw;

            // P0 — campos de compras y reposicion.
            // stockMinimo admite 0 ('no se repone'); precio y conversion no:
            // un precio de 0 o una conversion de 0 corromperian cualquier costeo.
            function _leerNum(id, permitirCero) {
                var el = document.getElementById(id);
                if (!el || el.value === '') return undefined;
                var n = parseFloat(el.value);
                if (isNaN(n) || !isFinite(n) || n < 0) return undefined;
                if (n === 0 && !permitirCero) return undefined;
                return n;
            }
            const precio      = _leerNum('productPrecio', false);
            const conversion  = _leerNum('productConversion', false);
            const stockMinimo = _leerNum('productStockMinimo', true);
            const provEl      = document.getElementById('productProveedor');
            const proveedor   = provEl ? provEl.value.trim() : '';

            // ── R2 (reglas 2 y 8): PV de Parrot ──────────────────────────────
            // Se bloquea el duplicado. Dos productos con el mismo PV no darian un
            // error visible: repartirian mal las ventas y la desviacion saldria
            // torcida en los dos, que es mucho peor que no guardar.
            const pvEl = document.getElementById('productPV');
            const pv   = pvEl ? pvEl.value.toUpperCase().replace(/\s+/g, '') : '';
            if (pv) {
                const choquePV = _buscarPVDuplicado(pv);
                if (choquePV) {
                    showNotification('⚠️ El PV ' + pv + ' ya lo usa ' + (choquePV.name || choquePV.id) +
                                     '. Cada PV pertenece a un solo producto.');
                    if (pvEl) pvEl.focus();
                    return;
                }
            }

            // Bug #6 fix: validar coherencia física antes de guardar
            // pesoVidrio = pesoLleno - liquidoOz; si es negativo el usuario invirtió los campos
            if (capacidadMl !== undefined && pesoBotellaLlenaOz !== undefined) {
                const liquidoOz  = capacidadMl / 29.5735;
                const pesoVidrio = pesoBotellaLlenaOz - liquidoOz;
                if (pesoVidrio < 0) {
                    showNotification('⚠️ Error: el peso de botella llena (' + pesoBotellaLlenaOz + ' oz) es menor que el líquido (' + liquidoOz.toFixed(2) + ' oz). ¿Invertiste los campos?');
                    return;
                }
            }

            if (editingProductId) {
                const product = products.find(p => p.id === editingProductId);
                if (!product) {
                    // FIX: el producto ya no existe (borrado desde otro dispositivo mientras el modal estaba abierto).
                    // Notificar y salir sin guardar ni cerrar — el usuario debe refrescar.
                    showNotification('⚠️ Producto no encontrado — puede haber sido eliminado por otro usuario');
                    return;
                }
                // Si cambia el ID, migrar TODOS los objetos de conteo que usan el ID como clave
                if (editingProductId !== productId) {
                    // inventarioConteo (conteo regular de áreas)
                    if (inventarioConteo[editingProductId]) {
                        inventarioConteo[productId] = inventarioConteo[editingProductId];
                        delete inventarioConteo[editingProductId];
                    }
                    // FIX: auditoriaConteo (vista agregada del admin) — sin migrar, el producto
                    // mostraba 0 en el panel de auditoría tras cambiar el ID.
                    if (auditoriaConteo[editingProductId]) {
                        auditoriaConteo[productId] = auditoriaConteo[editingProductId];
                        delete auditoriaConteo[editingProductId];
                    }
                    // FIX: myAuditoriaConteo (conteo propio del usuario) — sin migrar, el usuario
                    // perdía su propio conteo al renombrarse el producto.
                    if (myAuditoriaConteo[editingProductId]) {
                        myAuditoriaConteo[productId] = myAuditoriaConteo[editingProductId];
                        delete myAuditoriaConteo[editingProductId];
                    }
                    // FIX: auditoriaConteoPorUsuario (conteos multi-usuario) — sin migrar, todos
                    // los conteos de bartenders quedaban huérfanos bajo el ID antiguo.
                    if (auditoriaConteoPorUsuario[editingProductId]) {
                        auditoriaConteoPorUsuario[productId] = auditoriaConteoPorUsuario[editingProductId];
                        delete auditoriaConteoPorUsuario[editingProductId];
                    }
                }
                product.id = productId;
                product.name = name;
                product.unit = unit;
                product.group = group;
                // Actualizar campos de conversión (quitar si se borraron)
                if (capacidadMl !== undefined) product.capacidadMl = capacidadMl;
                else delete product.capacidadMl;
                if (pesoBotellaLlenaOz !== undefined) product.pesoBotellaLlenaOz = pesoBotellaLlenaOz;
                else delete product.pesoBotellaLlenaOz;
                // R1 (regla 14) — se guarda SIEMPRE, true o false. Dejarlo sin
                // escribir cuando es false lo devolveria al valor heredado de los
                // productos anteriores a R1, que es true, y el administrador no
                // podria desactivar el conteo en oz de un producto que ya lo tenia.
                product.conteoOzHabilitado = _leerCasillaOz(capacidadMl, pesoBotellaLlenaOz);
                // P0 — mismo criterio: si el campo se vacia, el dato se quita.
                if (precio      !== undefined) product.precio      = precio;      else delete product.precio;
                if (conversion  !== undefined) product.conversion  = conversion;  else delete product.conversion;
                if (stockMinimo !== undefined) product.stockMinimo = stockMinimo; else delete product.stockMinimo;
                if (proveedor)                 product.proveedor   = proveedor;   else delete product.proveedor;
                // R2 — mismo criterio: si se vacia el campo, el dato se quita.
                if (pv)                        product.pv          = pv;          else delete product.pv;
                // FASE 8 — sello de versión: es lo que permite que esta edición
                // gane sobre una copia anterior venga de donde venga, en vez de
                // que decida quién sincroniza al final.
                product._v = _versionProducto(product._v);
                // stockByArea se recalcula
                syncStockByAreaFromConteo();
                // CORRECCIÓN 3: Auditoría obligatoria en modificación de producto
                _registrarEnSyncQueue({
                    tipo:         'edicion_producto',
                    prodId:       productId,
                    prodName:     name,
                    detalle:      editingProductId !== productId
                                  ? 'ID renombrado de ' + editingProductId + ' → ' + productId
                                  : 'Campos actualizados',
                    valorAntes:   editingProductId,
                    valorDespues: productId,
                    motivo:       'Edición de catálogo'
                });
                showNotification('Producto actualizado');
            } else {
                const newProduct = {
                    id: productId,
                    name: name,
                    unit: unit,
                    group: group,
                    stockByArea: _stockInicialPorArea(0),
                    _v: _versionProducto(0)   // FASE 8 — nace con versión
                };
                if (capacidadMl !== undefined)       newProduct.capacidadMl = capacidadMl;
                if (pesoBotellaLlenaOz !== undefined) newProduct.pesoBotellaLlenaOz = pesoBotellaLlenaOz;
                // R1 (regla 14)
                newProduct.conteoOzHabilitado = _leerCasillaOz(capacidadMl, pesoBotellaLlenaOz);
                // P0
                if (precio      !== undefined) newProduct.precio      = precio;
                if (conversion  !== undefined) newProduct.conversion  = conversion;
                if (stockMinimo !== undefined) newProduct.stockMinimo = stockMinimo;
                if (proveedor)                 newProduct.proveedor   = proveedor;
                if (pv)                        newProduct.pv          = pv;   // R2
                products.push(newProduct);
                // CORRECCIÓN 3: Auditoría de nuevo producto
                _registrarEnSyncQueue({
                    tipo:         'nuevo_producto',
                    prodId:       productId,
                    prodName:     name,
                    detalle:      'Producto creado: ' + name + ' (' + unit + ' / ' + group + ')',
                    motivo:       'Alta de catálogo'
                });
                showNotification('Producto agregado');
            }
            saveToLocalStorage();
            closeProductModal();
            renderTab();
        }

        function editProduct(id) { if (!hasPermission('catalog.edit')) { showNotification('⚠️ No tienes permiso para editar productos'); return; } openProductModal(id); }

        function deleteProduct(id) {
            if (!hasPermission('catalog.edit')) { showNotification('⚠️ No tienes permiso para eliminar productos'); return; }
            if (isCicloBloqueado()) { showNotification('🔒 No se puede eliminar: el inventario está CERRADO.'); return; }
            const product = products.find(function(p) { return p.id === id; });
            const prodName = product ? product.name : id;
            // PROTECCIÓN: confirmación doble para eliminación de producto
            showConfirm(
                '⚠️ ¿Eliminar el producto "' + prodName + '"?\n\n' +
                'Se borrarán también sus conteos en todas las áreas.\n' +
                'Queda una copia en la Papelera (administración puede restaurarlo).',
                function() {
                    // Segunda confirmación para mayor seguridad
                    showConfirm(
                        '🗑️ CONFIRMAR ELIMINACIÓN\n\n"' + prodName + '" será eliminado del catálogo.\n\n¿Estás seguro?',
                        function() {
                          // v5.19 — PAPELERA: primero la copia en el servidor; solo
                          // si se confirma, se borra (js/53). Sin señal no se borra.
                          var _aplicarBorrado = function() {
                            // Crear respaldo antes de eliminar
                            _crearBackupNombrado('pre_eliminacion_' + id + '_' + Date.now());

                            products = products.filter(p => p.id !== id);
                            _marcarComoBorrado('producto', id); // FIX-CONCURRENCIA: no resucitar en el próximo merge
                            cart = cart.filter(item => item.id !== id);
                            delete inventarioConteo[id];
                            delete auditoriaConteo[id];
                            if (myAuditoriaConteo) delete myAuditoriaConteo[id];
                            if (auditoriaConteoPorUsuario) delete auditoriaConteoPorUsuario[id];

                            // Registrar en auditoría
                            _registrarEnSyncQueue({
                                tipo:     'eliminacion_producto',
                                prodId:   id,
                                prodName: prodName,
                                detalle:  'Producto eliminado por administrador',
                                usuario:  (auditCurrentUser ? auditCurrentUser.userName : null) || currentUserUid || 'admin',
                                uid:      currentUserUid || null
                            });

                            saveToLocalStorage();
                            showNotification('Producto eliminado: ' + prodName + (typeof _db !== 'undefined' && _db ? ' (copia en la Papelera)' : ''));
                            renderTab();
                          };
                          if (product && typeof papeleraProtegerProductos === 'function') papeleraProtegerProductos([product], 'producto', _aplicarBorrado);
                          else _aplicarBorrado();
                        }
                    );
                }
            );
        }

        function deleteAllProducts() {
            if (!hasPermission('catalog.edit')) { showNotification('⚠️ No tienes permiso para eliminar productos'); return; }
            if (products.length === 0) { showNotification('No hay productos para eliminar'); return; }
            if (isCicloBloqueado()) { showNotification('🔒 No se puede eliminar: el inventario está CERRADO.'); return; }
            // PROTECCIÓN: doble confirmación para eliminación masiva del catálogo
            showConfirm(
                '🚨 ¿Eliminar TODOS los ' + products.length + ' productos?\n\n' +
                'Se borrarán el catálogo completo y todos los conteos.\n' +
                'Queda una copia en la Papelera del servidor (administración puede restaurarlo).',
                function() {
                    showConfirm(
                        '🗑️ CONFIRMACIÓN FINAL\n\nSe eliminará TODO el catálogo (' + products.length + ' productos).\n\n' +
                        'Se creará un respaldo automático antes de continuar.\n\n¿Confirmar eliminación total?',
                        function() {
                          // v5.19 — PAPELERA: copia de TODO el catálogo en el servidor
                          // antes de vaciarlo; si no se confirma, no se borra nada.
                          var _aplicarVaciado = function() {
                            // Backup automático antes de eliminar todo
                            _crearBackupNombrado('pre_eliminacion_total_' + Date.now());

                            // Registrar en auditoría ANTES de borrar
                            _registrarEnSyncQueue({
                                tipo:     'eliminacion_catalogo',
                                detalle:  'Catálogo completo eliminado (' + products.length + ' productos)',
                                usuario:  (auditCurrentUser ? auditCurrentUser.userName : null) || currentUserUid || 'admin',
                                uid:      currentUserUid || null
                            });

                            // D — la marca de purga es lo que hace que el
                            // vaciado sea real. Las lápidas por producto se
                            // siguen poniendo (sirven para el borrado suelto),
                            // pero ya no son lo que sostiene esta operación:
                            // con 424 productos y tope de 300, 124 se quedaban
                            // sin lápida y volvían de la nube a los 900 ms.
                            _marcarCatalogoPurgado(Date.now());
                            products.forEach(function(p) { _marcarComoBorrado('producto', p.id); }); // FIX-CONCURRENCIA
                            products = []; cart = []; inventarioConteo = {};
                            auditoriaConteo = {}; myAuditoriaConteo = {}; auditoriaConteoPorUsuario = {};
                            saveToLocalStorage();

                            // D — la segunda copia del catálogo (catalogo/productos)
                            // quedaba intacta con los 424 productos. Bastaba con que
                            // un teléfono entrara por primera vez —con su contador de
                            // versión local en cero— para que el listener le inyectara
                            // el catálogo completo y, si ese teléfono era de un admin,
                            // lo devolviera a la nube. Vaciarla aquí cierra esa puerta.
                            _vaciarCatalogoPublicado().catch(function(e) {
                                console.warn('[Catalogo] No se pudo vaciar el catálogo publicado:', e);
                                showNotification('⚠️ El catálogo se borró aquí, pero no se pudo ' +
                                    'vaciar en la nube. Vuelve a intentarlo con señal.');
                            });

                            showNotification('Todos los productos han sido eliminados. Respaldo guardado' + (typeof _db !== 'undefined' && _db ? ' y copia en la Papelera.' : '.'));
                            renderTab();
                          };
                          if (typeof papeleraProtegerProductos === 'function') papeleraProtegerProductos(products.slice(), 'catalogo', _aplicarVaciado);
                          else _aplicarVaciado();
                        }
                    );
                }
            );
        }

        // Catálogo filtrado por grupo, chips y la búsqueda del catálogo, del
        // más relevante al menos. FASE 6: delega en el motor unificado
        // (_buscarCatalogo, js/80-buscador.js). El conteo YA NO usa esta
        // función: tiene su propia búsqueda (_buscarConteo) y no hereda la de
        // Inicio/Productos.
        function filterByGroup() {
            return _buscarCatalogo().items;
        }

        // FASE 11B (parte 2) — `cantidad` es opcional y SOLO lo pasa
        // agregarPedidoSugerido(): el botón normal 🛒 de toda la app sigue
        // incrementando de uno en uno, sin cambiar nada de su comportamiento
        // de siempre. Cuando sí viene una cantidad (el pedido sugerido), se
        // FIJA ese valor en vez de sumarlo — así tocar "Agregar sugerido" dos
        // veces no duplica la sugerencia, es idempotente.
        function addToCart(productId, cantidad) {
            const product = products.find(p => p.id === productId);
            if (!product || !product.id) return;
            const esSugerido = typeof cantidad === 'number' && cantidad > 0;
            const existingItem = cart.find(item => item.id === productId);
            if (existingItem) {
                if (esSugerido) existingItem.quantity = cantidad;
                else existingItem.quantity++;
            } else {
                cart.push({ id: product.id, name: product.name, unit: product.unit || '', group: product.group || 'General', quantity: esSugerido ? cantidad : 1 });
            }
            saveToLocalStorage();
            showNotification(product.name + (esSugerido ? ' agregado al carrito (sugerido: ' + cantidad + ')' : ' agregado al carrito'));
            updateHeaderActions();
        }

        // FASE 11B (parte 2) — "Cuando seleccione, agregar carrito, se agregue
        // la cantidad sugerida en generar pedido" (Eduardo, 1-oct-2026).
        // Recalcula la cantidad en el momento del clic (no la que se pintó al
        // render original) para no agregar un número desactualizado si el
        // conteo cambió mientras la tarjeta estaba en pantalla.
        function agregarPedidoSugerido(productId) {
            const product = products.find(p => p.id === productId);
            if (!product) return;
            const cantidad = (typeof pedidoSugeridoProducto === 'function') ? pedidoSugeridoProducto(product) : null;
            if (typeof cantidad !== 'number' || cantidad <= 0) {
                showNotification('Ya no hay pedido sugerido para ' + (product.name || productId));
                if (typeof renderTab === 'function') renderTab();
                return;
            }
            addToCart(productId, cantidad);
        }

        function openOrderModal() {
            if (cart.length === 0) { showNotification('Agrega productos al carrito primero'); return; }
            document.getElementById('orderSupplier').value = '';
            document.getElementById('orderDeliveryDate').value = '';
            document.getElementById('orderNote').value = '';
            const modal = document.getElementById('orderModal');
            modal.classList.remove('hidden');
            document.body.classList.add('modal-open');
            renderOrderTable();
            setTimeout(() => {
                const firstInput = modal.querySelector('input, select, textarea') || modal.querySelector('button');
                if (firstInput) firstInput.focus();
            }, 50);
            modal._trapHandler = function(e) {
                if (e.key !== 'Tab') return;
                const focusable = Array.from(modal.querySelectorAll('input, select, textarea, button'));
                const first = focusable[0], last = focusable[focusable.length - 1];
                if (e.shiftKey) { if (document.activeElement === first) { e.preventDefault(); last.focus(); } }
                else { if (document.activeElement === last) { e.preventDefault(); first.focus(); } }
            };
            modal.addEventListener('keydown', modal._trapHandler);
        }

        function closeOrderModal() {
            const modal = document.getElementById('orderModal');
            if (modal._trapHandler) { modal.removeEventListener('keydown', modal._trapHandler); modal._trapHandler = null; }
            modal.classList.add('hidden');
            document.body.classList.remove('modal-open');
        }

        function renderOrderTable() {
            const tbody = document.getElementById('orderProductsTable');
            const emptyCart = document.getElementById('emptyCart');
            const orderTotal = document.getElementById('orderTotal');
            if (cart.length === 0) {
                tbody.innerHTML = '';
                emptyCart.classList.remove('hidden');
                orderTotal.textContent = 'Total: 0';
                return;
            }
            emptyCart.classList.add('hidden');
            let html = '';
            let total = 0;
            // v5.26 (hallazgo del paquete de textos) — misma conversión de
            // Tailwind fijo a tokens de tema que el resto de Pedidos; botón
            // de icono con aria-label (antes solo un icono, sin texto para
            // lectores de pantalla).
            cart.forEach(item => {
                total += item.quantity;
                html += '<tr style="border-top:1px solid var(--border-mid);">'
                      + '<td style="padding:10px;color:var(--txt-primary);">' + escapeHtml(item.name) + '</td>'
                      + '<td style="padding:10px;text-align:center;color:var(--txt-secondary);">' + escapeHtml(item.unit) + '</td>'
                      + '<td style="padding:10px;text-align:center;"><input type="number" value="' + item.quantity + '" min="0.01" step="0.01" onchange="updateCartQuantity(\'' + jsArg(item.id) + '\', this.value)" aria-label="Cantidad de ' + escapeHtml(item.name) + '" style="width:72px;padding:6px;text-align:center;background:var(--surface);color:var(--txt-primary);border:1px solid var(--border-mid);border-radius:6px;font-weight:600;font-family:inherit;"></td>'
                      + '<td style="padding:10px;text-align:center;"><button onclick="removeFromCart(\'' + jsArg(item.id) + '\')" class="ui-icono-btn ui-icono-btn--peligro" aria-label="Quitar ' + escapeHtml(item.name) + ' del pedido" title="Quitar del pedido"><svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg></button></td></tr>';
            });
            tbody.innerHTML = html;
            orderTotal.textContent = 'Total: ' + total.toFixed(2);
        }

        function updateCartQuantity(productId, quantity) {
            const item = cart.find(i => i.id === productId);
            if (!item) return;
            let val = parseFloat(quantity);
            if (isNaN(val) || val <= 0) val = 0.01;
            // Validar según unidad (si es entero, redondear y forzar entero)
            const product = products.find(p => p.id === productId);
            if (product) {
                const integerUnits = ['Piezas', 'Unidad', 'Botellas', 'Paquete', 'Tapas', 'Cartones'];
                if (integerUnits.includes(product.unit)) {
                    val = Math.round(val);
                    if (val < 1) val = 1;
                } else {
                    if (val < 0.01) val = 0.01;
                }
            }
            item.quantity = val;
            saveToLocalStorage();
            renderOrderTable();
        }

        function removeFromCart(productId) {
            cart = cart.filter(item => item.id !== productId);
            saveToLocalStorage();
            renderOrderTable();
            updateHeaderActions();
            if (cart.length === 0) showNotification('Carrito vacío');
        }

        function _sufijoUnico() {
            // FIX-CONCURRENCIA (BarInventory): sufijo corto casi-siempre-único
            // (tiempo + aleatorio) para que dos dispositivos offline no generen
            // el mismo ID (ej. PED-004) al crear un pedido casi al mismo tiempo.
            return Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 4);
        }

        function createOrder() {
            const supplier = document.getElementById('orderSupplier').value.trim();
            if (!supplier) { showNotification('El proveedor es requerido'); return; }
            if (cart.length === 0) { showNotification('Agrega productos al carrito'); return; }
            const deliveryDate = document.getElementById('orderDeliveryDate').value;
            const note = document.getElementById('orderNote').value.trim();
            let maxOrderNum = 0;
            orders.forEach(o => {
                // FIX: guardia — o.id podría ser undefined en datos corruptos
                if (!o.id || typeof o.id !== 'string') return;
                // FIX-CONCURRENCIA: el regex ya no exige fin de cadena ($) para
                // seguir reconociendo el número aunque el id incluya el sufijo único.
                const m = o.id.match(/^PED-(\d+)/);
                if (m) maxOrderNum = Math.max(maxOrderNum, parseInt(m[1], 10));
            });
            const order = {
                id: 'PED-' + String(maxOrderNum + 1).padStart(3, '0') + '-' + _sufijoUnico(),
                date: new Date().toLocaleString(),
                supplier: supplier,
                deliveryDate: deliveryDate || null,
                note: note || null,
                products: [...cart],
                total: cart.reduce((sum, item) => sum + item.quantity, 0)
            };
            orders.push(order);
            // Vaciar el carrito antes de compartir (estado consistente si el popup es bloqueado)
            cart = [];
            saveToLocalStorage();
            shareOrderWhatsApp(order.id);
            closeOrderModal();
            showNotification('Pedido creado');
            updateHeaderActions();
            // v5.47 — el pedido recién generado queda abierto en Historia → Pedidos.
            if (typeof abrirHistorialPedidos === 'function') abrirHistorialPedidos(order.id);
        }

        function deleteOrder(orderId) {
            // v5.26 (hallazgo #10) — deleteOrder() era el único hermano de
            // deleteAllOrders()/deleteAllInventories() sin el candado isAdmin()
            // que el FIX-AUDIT ya les puso a esos dos: cualquier autenticado
            // podía borrar CUALQUIER pedido individual (orders se sincroniza a
            // Firestore vía ordersChunks, así que el borrado llegaba a todos
            // los dispositivos). Mismo candado, por consistencia.
            if (!isAdmin()) { showNotification('⚠️ Solo el administrador puede eliminar pedidos'); return; }
            showConfirm('¿Está seguro de eliminar este pedido?', function() {
                orders = orders.filter(o => o.id !== orderId);
                _marcarComoBorrado('pedido', orderId); // FIX-CONCURRENCIA: no resucitar en el próximo merge
                saveToLocalStorage();
                showNotification('Pedido eliminado');
                renderTab();
            });
        }

        function deleteAllOrders() {
            // FIX-AUDIT (BarInventory): deleteAllOrders() no validaba isAdmin().
            // 'orders' se sincroniza a Firestore (ordersChunks) vía syncToCloud(), así que
            // cualquier usuario no-admin podía vaciar el historial de pedidos de TODOS
            // los dispositivos con un solo confirm(). Se alinea con deleteAllProducts(),
            // que sí exige isAdmin(), sin tocar el resto de la lógica de la función.
            if (!isAdmin()) { showNotification('⚠️ Solo el administrador puede eliminar todos los pedidos'); return; }
            if (orders.length === 0) { showNotification('No hay pedidos para eliminar'); return; }
            showConfirm('¿Está seguro de que desea eliminar TODOS los pedidos? Esta acción no se puede deshacer.', function() {
                orders.forEach(function(o) { _marcarComoBorrado('pedido', o.id); }); // FIX-CONCURRENCIA
                orders = [];
                saveToLocalStorage();
                showNotification('Todos los pedidos han sido eliminados');
                renderTab();
            });
        }

        function deleteAllInventories() {
            // FIX-AUDIT (BarInventory): mismo problema que deleteAllOrders() — sin
            // isAdmin(), cualquier usuario podía borrar el historial de inventarios.
            if (!isAdmin()) { showNotification('⚠️ Solo el administrador puede eliminar el historial de inventarios'); return; }
            if (inventories.length === 0) { showNotification('No hay historial de inventarios para eliminar'); return; }
            showConfirm('¿Está seguro de que desea eliminar TODO el historial de inventarios? Esta acción no se puede deshacer.', function() {
                inventories.forEach(function(inv) { _marcarComoBorrado('inventario', inv.id); }); // FIX-CONCURRENCIA
                inventories = [];
                expandedInventories.clear();
                saveToLocalStorage();
                showNotification('Historial de inventarios eliminado');
                renderTab();
            });
        }

        /**
         * v5.71 — importe estimado de un pedido: Σ cantidad × precio vigente (precioProducto, el mismo del
         * «Total est.» de Pedidos). Pura: no escribe nada. Productos sin precio (o ya no en el catálogo) se
         * cuentan aparte y no suman. → { importe, conPrecio, sinPrecio }
         */
        function pedidoImporteEstimado(order) {
            const r = { importe: 0, conPrecio: 0, sinPrecio: 0 };
            ((order && order.products) || []).forEach(it => {
                const prod = (typeof products !== 'undefined' ? products : []).find(p => p.id === it.id);
                const precio = prod && typeof precioProducto === 'function' ? precioProducto(prod) : null;
                const q = Number(it.quantity);
                if (typeof precio === 'number' && isFinite(precio) && precio >= 0 && isFinite(q)) { r.importe += q * precio; r.conPrecio++; }
                else r.sinPrecio++;
            });
            r.importe = Math.round(r.importe * 100) / 100;
            return r;
        }

        function shareOrderWhatsApp(orderId) {
            const order = orders.find(o => o.id === orderId);
            if (!order) return;
            let message = '*PEDIDO BARRA ' + order.id + '*\n';
            message += '━━━━━━━━━━━━━━━━━━━━━━━━━━\n';
            message += '📋 *Proveedor:* ' + order.supplier + '\n';
            message += '🗓️ *Fecha:* ' + order.date + '\n';
            if (order.deliveryDate) message += '🚚 *Entrega:* ' + order.deliveryDate + '\n';
            message += '━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n';
            message += '*PRODUCTOS:*\n';
            order.products.forEach((p, i) => {
                message += (i + 1) + '. ' + p.name + '\n';
                message += '   • Cantidad: ' + p.quantity + ' ' + p.unit + '\n';
            });
            message += '━━━━━━━━━━━━━━━━━━━━━━━━━━\n';
            // v5.71 — opción (b) de Eduardo: en lugar de «Total Productos» (suma de cantidades de unidades
            // distintas, sin sentido al mezclar PZA y KGS) va el IMPORTE ESTIMADO con el precio vigente del
            // catálogo, el mismo del «Total est.» de Pedidos. Solo cambia el texto del mensaje; el pedido guardado
            // (order.total y su estructura) no se toca.
            const est = pedidoImporteEstimado(order);
            if (est.conPrecio > 0) {
                message += '💰 *Importe estimado:* ' + (typeof biDinero === 'function' ? biDinero(est.importe) : '$' + est.importe.toFixed(2)) + '\n';
                if (est.sinPrecio > 0) message += '   (' + est.sinPrecio + ' producto' + (est.sinPrecio === 1 ? '' : 's') + ' sin precio, no incluido' + (est.sinPrecio === 1 ? '' : 's') + ')\n';
            }
            if (order.note) message += '\n💬 *Nota:*\n' + order.note + '\n';
            const url = 'https://wa.me/?text=' + encodeURIComponent(message);
            window.open(url, '_blank');
        }

        // v5.26 — limpieza de código muerto: saveInventorySnapshot() se quitó
        // de aquí — sin ningún punto de llamada en todo el repositorio.
        // Guardaba un "snapshot" de inventario en el arreglo legacy
        // `inventories` (id INV-NNN-sufijo), un modelo anterior al
        // Inventario Físico actual (colección inventarios de Firestore,
        // con sesión, áreas y conteo por usuario) que lo sustituyó.

        // FIX 5 — Parseo robusto de números provenientes de Excel/CSV
        function parseExcelNumber(val) {
            if (val === null || val === undefined) return 0;
            // SheetJS ya devuelve numbers para celdas numéricas — pasar directo
            if (typeof val === 'number') {
                // Rechazar seriales de fecha Excel (> 2958465 = 31/12/9999)
                if (!isFinite(val) || val > 2958465) return 0;
                return val;
            }
            const str = String(val).trim()
                .replace(/[€$£¥₩₹\s]/g, '');  // quitar monedas y espacios (el signo negativo se preserva automáticamente)

            if (!str || str === '-' || str === '+') return 0;

            // Formato europeo con punto como miles y coma como decimal: 1.234,56
            if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(str)) {
                return parseFloat(str.replace(/\./g, '').replace(',', '.')) || 0;
            }
            // Coma como único separador decimal: 1234,56
            // FIX: (,\d+) sin cuantificador lo hacía obligatorio; se mantiene correcto porque
            // el test ya exige exactamente "dígitos,dígitos" — el $ ancla el fin de cadena.
            if (/^\d+(,\d+)$/.test(str)) {
                return parseFloat(str.replace(',', '.')) || 0;
            }
            // Punto como miles sin decimal: 1.234
            if (/^\d{1,3}(\.\d{3})+$/.test(str)) {
                return parseFloat(str.replace(/\./g, '')) || 0;
            }
            // Formato estándar o ya limpio
            return parseFloat(str) || 0;
        }

