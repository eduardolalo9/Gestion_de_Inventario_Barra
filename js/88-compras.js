        // ══════════════════════════════════════════════════════════════════════
        //  MÓDULO DE COMPRAS
        //  ────────────────────────────────────────────────────────────────────
        //  FASE 4A — persistencia real y libro de movimientos (guardarCompra,
        //  cargarComprasDeLaSemana, cargarComprasIniciales).
        //  FASE 4B — importación desde el Excel real de "Entrada de mercancía"
        //  (columnas verificadas contra archivos reales de SAP — ver
        //  claude/fase4-anexo-excel-real-2026-09-20.md).
        //
        //  Modelo del negocio, tal como lo describió Eduardo:
        //  el almacén "12 — BARRA MOCHOMOS MONTERREY" de SAP NO es ninguna de las
        //  tres zonas de conteo. Es la barra entera, un único stock. Las zonas
        //  almacen / barra1 / barra2 solo existen para contar físicamente y se
        //  totalizan al cerrar. El ciclo es semanal:
        //
        //      inicial de la semana + compras − ventas = teórico
        //      suma de los tres conteos              = físico
        //
        //  Por eso una compra NO se reparte entre zonas: entra al stock de la
        //  barra y punto. Es la razón de que aquí no haya ningún campo de área.
        //
        //  DOS CAPAS, NO UNA (ver diseño §2.2):
        //    compras/{compraId}     EL HECHO — inmutable, tal cual lo dijo SAP.
        //    movimientos/{movId}    EL EFECTO — un asiento por línea, id
        //                           determinista compra_{compraId}_{productoId}.
        //
        //  LO QUE ESTE MÓDULO DELIBERADAMENTE NO HACE (§2.4 del diseño):
        //    no escribe en stockAreas, no mete compras en el payload de
        //    syncToCloud, no persiste el stock teórico (se calcula, no se
        //    guarda), no borra nada. v5.27: purchases.delete CANCELA (marca cancelada,
        //    no borra) — ver cancelarCompra() más abajo.
        //
        //  ALCANCE DE ESTA FASE — nada de lo siguiente se toca aquí:
        //  ventas, recetas, consumo_venta, stockTeorico, calcularDesviacion,
        //  stockAreas, pv, sku, pvParrot. El libro de movimientos solo admite
        //  tipo:'compra' (firestore.rules ya lo exige en el servidor).
        // ══════════════════════════════════════════════════════════════════════

        // ── D-2: el único almacén de SAP que le compete a BarInventory ─────────
        const ALMACEN_BARRA_CODIGO = '12';

        // ══════════════════════════════════════════════════════════════════════
        //  UTILIDADES DE FORMATO (ya existían, sin cambios de comportamiento)
        // ══════════════════════════════════════════════════════════════════════

        function _comprasOrdenadas(lista) {
            // v5.27 — por FECHA DE INGRESO, la más reciente primero (pedido de
            // Eduardo, 12-oct-2026). Misma fecha de ingreso → fecha del
            // documento SAP; y luego folio descendente, el orden en que SAP
            // los genera. `lista` es opcional (por defecto, todas).
            return (lista || compras).slice().sort(function(a, b) {
                var fa = _fechaIngresoDe(a), fb = _fechaIngresoDe(b);
                if (fa !== fb) return fb.localeCompare(fa);
                if ((a.fecha || '') !== (b.fecha || '')) return (b.fecha || '').localeCompare(a.fecha || '');
                return String(b.folio || '').localeCompare(String(a.folio || ''), 'es', { numeric: true });
            });
        }

        function _dineroMX(n) {
            var v = (typeof n === 'number' && isFinite(n)) ? n : 0;
            if (typeof biDinero === 'function') return biDinero(v);   // D6: formateador común
            return '$' + v.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }

        function _fechaLarga(iso) {
            // Las fechas llegan como '2026-09-09'. Se formatean SIN pasar por
            // new Date(iso), que interpreta la cadena como UTC y en México
            // muestra el día anterior.
            var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
            if (!m) return String(iso || '—');
            var meses = ['enero','febrero','marzo','abril','mayo','junio',
                         'julio','agosto','septiembre','octubre','noviembre','diciembre'];
            return parseInt(m[3], 10) + ' de ' + meses[parseInt(m[2], 10) - 1] + ' de ' + m[1];
        }

        // ── v5.27 — estado y fecha de ingreso de una compra ────────────────────
        /** true si la entrada fue cancelada (sigue en el historial, no suma al Total). */
        function compraCancelada(c) {
            return !!(c && c.cancelada === true);
        }

        /**
         * Fecha de ingreso de una compra: la que se pidió al importar
         * (fechaIngreso, v5.27). Las compras importadas antes no la tienen y
         * caen a la fecha del documento de SAP. Decisión de Eduardo
         * (12-oct-2026): la fecha de ingreso es INFORMATIVA — ordena y se
         * muestra, pero la semana y el Total siguen usando `fecha` (SAP).
         */
        function _fechaIngresoDe(c) {
            return (c && (c.fechaIngreso || c.fecha)) || '';
        }

        // ── Total de unidades de una compra: suma de cantidadInventario de sus
        //    líneas. FASE 4 cambió `lineas` de número (conteo, esquema P1) a
        //    ARRAY de renglones reales — este helper es la única fuente de la
        //    verdad para "cuántas unidades trae" y evita repetir el reduce en
        //    cada punto que lo necesita.
        // v5.84 — cantidades que se muestran: máximo dos decimales (sin arrastrar 12.299999 de las sumas), sin ceros de relleno.
        function _cantidad2(n) {
            var x = Number(n);
            if (!isFinite(x)) return '0';
            return String(Math.round((x + (x < 0 ? -1e-9 : 1e-9)) * 100) / 100);
        }
        window._cantidad2 = _cantidad2;

        function _unidadesCompra(c) {
            if (!c || !Array.isArray(c.lineas)) return 0;
            return c.lineas.reduce(function(a, l) { return a + (l.cantidadInventario || 0); }, 0);
        }

        // ══════════════════════════════════════════════════════════════════════
        //  v5.74 — CLASIFICACIÓN DE LAS LÍNEAS: Inventario · Gasto · Otros
        //  (pedido de Eduardo, 7-dic-2026; opción B: se clasifica en el paso 2 de importar)
        //  ────────────────────────────────────────────────────────────────────
        //  · Inventario = la línea es un producto del catálogo (enCatalogo ≠ false): es la que mueve existencias.
        //  · Gasto / Otros = líneas que NO están en el catálogo. La persona elige cuál al importar y queda en
        //    línea.clasificacion ('gasto' | 'otros'). Una línea fuera del catálogo sin ese dato (las anteriores a
        //    v5.74) cuenta como «Otros»: nunca desaparece de ninguna suma, y Inventario + Gasto + Otros = Total.
        //  Solo es una vista sobre datos que ya existían (más ese campo): no toca asientos, costos ni existencias.
        // ══════════════════════════════════════════════════════════════════════
        var COMPRAS_CLASES = ['inventario', 'gasto', 'otros'];
        var COMPRAS_CLASE_ETQ = { total: 'Total', inventario: 'Inventario', gasto: 'Gasto', otros: 'Otros' };
        var COMPRAS_CLASE_LS = 'inventarioApp_comprasClase';   // memoria por código (solo este dispositivo)

        function compraClaseLinea(l) {
            if (!l || l.enCatalogo !== false) return 'inventario';
            return l.clasificacion === 'gasto' ? 'gasto' : 'otros';
        }

        /** La compra solo con las líneas de una clase (copia; la original no se toca). 'total' la devuelve tal cual. */
        function _comprasProyectar(c, clase) {
            if (!clase || clase === 'total' || !c) return c;
            var todas = Array.isArray(c.lineas) ? c.lineas : [];
            var ls = todas.filter(function(l) { return compraClaseLinea(l) === clase; });
            if (!ls.length) return null;
            var cent = 0;
            ls.forEach(function(l) { cent += Math.round((Number(l.importe) || 0) * 100); });
            var o = {};
            Object.keys(c).forEach(function(k) { o[k] = c[k]; });
            o.lineas = ls; o.totalLineas = ls.length; o.importe = cent / 100; o._lineasDe = todas.length;
            return o;
        }

        function _comprasProyectarLista(lista, clase) {
            if (!clase || clase === 'total') return lista;
            return (lista || []).map(function(c) { return _comprasProyectar(c, clase); }).filter(Boolean);
        }

        /** Importe y líneas por clase de las entradas vigentes (las canceladas no suman). */
        function comprasTotalesPorClase(lista) {
            var r = { total: { importe: 0, lineas: 0 }, inventario: { importe: 0, lineas: 0 }, gasto: { importe: 0, lineas: 0 }, otros: { importe: 0, lineas: 0 } };
            var cent = { total: 0, inventario: 0, gasto: 0, otros: 0 };
            (lista || []).forEach(function(c) {
                if (!c || compraCancelada(c)) return;
                (Array.isArray(c.lineas) ? c.lineas : []).forEach(function(l) {
                    var k = compraClaseLinea(l), m = Math.round((Number(l && l.importe) || 0) * 100);
                    cent[k] += m; cent.total += m; r[k].lineas++; r.total.lineas++;
                });
            });
            Object.keys(cent).forEach(function(k) { r[k].importe = cent[k] / 100; });
            return r;
        }

        function _comprasMemoriaClase() {
            try { var m = JSON.parse(localStorage.getItem(COMPRAS_CLASE_LS) || '{}'); return (m && typeof m === 'object') ? m : {}; } catch (_) { return {}; }
        }
        function _comprasGuardarMemoriaClase(parsed) {
            try {
                var m = _comprasMemoriaClase();
                (parsed.grupos || []).forEach(function(g) {
                    (g.lineas || []).forEach(function(l) {
                        if (l.enCatalogo === false && l.productoId && (l.clasificacion === 'gasto' || l.clasificacion === 'otros')) m[String(l.productoId)] = l.clasificacion;
                    });
                });
                localStorage.setItem(COMPRAS_CLASE_LS, JSON.stringify(m));
            } catch (_) {}
        }
        /** Paso 2: cada línea fuera del catálogo nace con lo que se eligió la última vez para ese código (o «Otros»). */
        function _comprasClasificacionInicial(parsed) {
            var mem = _comprasMemoriaClase();
            (parsed.grupos || []).forEach(function(g) {
                (g.lineas || []).forEach(function(l) {
                    if (l.enCatalogo !== false) return;
                    if (l.clasificacion !== 'gasto' && l.clasificacion !== 'otros') l.clasificacion = (mem[String(l.productoId)] === 'gasto') ? 'gasto' : 'otros';
                });
            });
        }
        function _comprasLineasFueraCatalogo(g) {
            return (g.lineas || []).map(function(l, i) { return { l: l, i: i }; }).filter(function(x) { return x.l.enCatalogo === false; });
        }
        function comprasClasificarLinea(compraId, idx, clase) {
            if (!_comprasImportPendiente || (clase !== 'gasto' && clase !== 'otros')) return;
            var g = _comprasImportPendiente.grupos.find(function(x) { return x.compraId === compraId; });
            var l = g && g.lineas[idx];
            if (!l || l.enCatalogo !== false) return;
            l.clasificacion = clase;
            renderTab();
        }
        function comprasClasificarGrupo(compraId, clase) {
            if (!_comprasImportPendiente || (clase !== 'gasto' && clase !== 'otros')) return;
            var g = _comprasImportPendiente.grupos.find(function(x) { return x.compraId === compraId; });
            if (!g) return;
            g.lineas.forEach(function(l) { if (l.enCatalogo === false) l.clasificacion = clase; });
            renderTab();
        }

        // ── Resumen de la cabecera ────────────────────────────────────────────
        function _resumenCompras(lista) {
            // v5.27 — las canceladas no cuentan como documentos ni importe:
            // se informan aparte.
            // v5.41 — `lista` opcional: el resumen del rango de fechas se calcula
            // sobre las entradas del rango, no sobre todo lo cargado.
            var base = Array.isArray(lista) ? lista : compras;
            var activas = base.filter(function(c) { return !compraCancelada(c); });
            var r = { documentos: activas.length, lineas: 0, importe: 0,
                      proveedores: {}, ultima: null,
                      canceladas: base.length - activas.length };
            activas.forEach(function(c) {
                r.lineas  += Array.isArray(c.lineas) ? c.lineas.length : 0;
                r.importe += (c.importe || 0);
                if (c.proveedorNombre) r.proveedores[c.proveedorNombre] = true;
                if (!r.ultima || (c.fecha || '') > r.ultima) r.ultima = c.fecha;
            });
            r.proveedores = Object.keys(r.proveedores).length;
            return r;
        }

        // ══════════════════════════════════════════════════════════════════════
        //  v5.41 — RANGO DE FECHAS DE INGRESO (pedido de Eduardo, 6-nov-2026)
        //  ────────────────────────────────────────────────────────────────────
        //  "Seleccionar la fecha para consultar las entradas que se generaron
        //  dentro de la fecha": Desde / Hasta sobre la FECHA DE INGRESO (la
        //  misma que agrupa la lista). La app solo trae al arrancar la semana
        //  en curso y la anterior ("nunca todas las compras"), así que un rango
        //  más viejo se CONSULTA al servidor, acotado, y vive en una caché
        //  aparte de solo lectura: no toca `compras`, `movimientos` ni el
        //  almacenamiento local, así que no mueve existencias ni sincroniza.
        //  Los totales nunca fingen estar completos: sin conexión, con error o
        //  con tope alcanzado, el resumen lo dice.
        // ══════════════════════════════════════════════════════════════════════

        var COMPRAS_RANGO_MAX = 500;            // tope por consulta (fecha de ingreso / fecha SAP)
        var _comprasFiltroDesde = '';
        var _comprasFiltroHasta = '';
        var _comprasRangoCache = { clave: '', items: [], estado: 'ninguno', truncado: false, motivo: '' };

        function _comprasFechaValida(s) {
            return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !!parseFechaLocal(String(s));
        }
        function comprasRangoActivo() { return !!(_comprasFiltroDesde || _comprasFiltroHasta); }
        function _comprasClaveRango() { return _comprasFiltroDesde + '|' + _comprasFiltroHasta; }

        /**
         * comprasEnRango(lista, desde, hasta) — capa de datos, pura.
         * Entradas cuya fecha de ingreso cae entre `desde` y `hasta`, AMBAS
         * incluidas. Un extremo vacío o inválido queda abierto. Con un rango
         * activo, una entrada sin fecha no se puede ubicar y se excluye.
         */
        function comprasEnRango(lista, desde, hasta) {
            var d = _comprasFechaValida(desde) ? String(desde) : '';
            var h = _comprasFechaValida(hasta) ? String(hasta) : '';
            var base = Array.isArray(lista) ? lista : [];
            if (!d && !h) return base.slice();
            return base.filter(function(c) {
                var f = _fechaIngresoDe(c);
                if (!_comprasFechaValida(f)) return false;
                return (!d || f >= d) && (!h || f <= h);
            });
        }

        /**
         * Lo que la pantalla puede mostrar con el rango actual: lo guardado en
         * este dispositivo + lo consultado al servidor (la versión local gana:
         * una cancelación hecha aquí no se pisa con una copia vieja).
         */
        function _comprasListaBase() {
            if (!comprasRangoActivo()) return compras;
            var porId = {};
            if (_comprasRangoCache.clave === _comprasClaveRango()) {
                _comprasRangoCache.items.forEach(function(c) { if (c && c.compraId) porId[c.compraId] = c; });
            }
            compras.forEach(function(c) { if (c && c.compraId) porId[c.compraId] = c; });
            return comprasEnRango(Object.keys(porId).map(function(k) { return porId[k]; }),
                                  _comprasFiltroDesde, _comprasFiltroHasta);
        }

        /** Rango + proveedor, sin filtrar por clase: de aquí salen los importes de los botones de clasificación. */
        function _comprasAlcanceSinClase() {
            var base = _comprasListaBase();
            if (!_comprasFiltroProveedor) return base;
            return base.filter(function(c) { return _claveProveedorCompra(c) === _comprasFiltroProveedor; });
        }

        /** v5.74 — La lista tal como se ve: el rango con cada entrada reducida a la clase elegida (Total = igual que antes). */
        function _comprasListaVista() { return _comprasProyectarLista(_comprasListaBase(), _comprasFiltroClase); }

        /** El alcance del resumen: rango + proveedor + clase (la búsqueda de texto no lo cambia). */
        function _comprasAlcance() { return _comprasProyectarLista(_comprasAlcanceSinClase(), _comprasFiltroClase); }

        var _COMPRAS_RANGO_MOTIVOS = {
            sin_permiso:      'tu usuario no puede leer compras',
            sin_firestore:    'no hay conexión con la nube',
            sin_conexion:     'sin conexión a internet',
            error_red:        'falló la red',
            permiso_denegado: 'el servidor rechazó la consulta',
            error:            'no se pudo consultar'
        };

        /**
         * comprasConsultarRango(desde, hasta) — consulta al servidor, acotada.
         * Dos consultas de un solo campo (sin índice compuesto): por fecha de
         * ingreso y por fecha del documento SAP (las entradas importadas antes
         * de v5.27 no tienen fecha de ingreso). Después se filtra con la misma
         * regla que la pantalla. Más recientes primero, tope COMPRAS_RANGO_MAX.
         * @returns {Promise<{items, completo, truncado, motivo}>}
         */
        async function comprasConsultarRango(desde, hasta) {
            var vacio = function(m) { return { items: [], completo: false, truncado: false, motivo: m }; };
            if (!hasPermission('purchases.read')) return vacio('sin_permiso');
            if (!_db)              return vacio('sin_firestore');
            if (!navigator.onLine) return vacio('sin_conexion');
            try {
                var consulta = function(campo) {
                    var q = _db.collection('compras');       // referencia propia por consulta: nunca se arrastran filtros
                    if (desde) q = q.where(campo, '>=', desde);
                    if (hasta) q = q.where(campo, '<=', hasta);
                    return q.orderBy(campo, 'desc').limit(COMPRAS_RANGO_MAX).get();
                };
                var snaps = await Promise.all([consulta('fechaIngreso'), consulta('fecha')]);
                var porId = {}, truncado = false;
                snaps.forEach(function(snap) {
                    if (snap.docs.length >= COMPRAS_RANGO_MAX) truncado = true;
                    snap.docs.forEach(function(d) { var c = d.data(); if (c && c.compraId) porId[c.compraId] = c; });
                });
                var items = comprasEnRango(Object.keys(porId).map(function(k) { return porId[k]; }), desde, hasta);
                return { items: items, completo: true, truncado: truncado, motivo: '' };
            } catch (e) {
                console.warn('[Compras] No se pudo consultar el rango ' + desde + ' → ' + hasta + ':', e);
                if (e && e.code === 'permission-denied') return vacio('permiso_denegado');
                return vacio((typeof _esErrorDeRed === 'function' && _esErrorDeRed(e)) ? 'error_red' : 'error');
            }
        }

        function _comprasFechaCorta(iso) {
            var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
            return m ? (m[3] + '/' + m[2] + '/' + m[1]) : '';
        }

        function _comprasPeriodoTexto() {
            var d = _comprasFiltroDesde, h = _comprasFiltroHasta;
            if (!d && !h) return 'Semana en curso y anterior <small>· elegir fechas</small>';   // v5.72: va en el desplegable
            if (d && h && d === h) return 'Ingresos del <b>' + _comprasFechaCorta(d) + '</b>';
            if (d && h) return 'Ingresos del <b>' + _comprasFechaCorta(d) + '</b> al <b>' + _comprasFechaCorta(h) + '</b>';
            return d ? 'Ingresos desde el <b>' + _comprasFechaCorta(d) + '</b>' : 'Ingresos hasta el <b>' + _comprasFechaCorta(h) + '</b>';
        }

        /** KPIs + periodo + avisos de integridad. Se repinta solo al cambiar el rango o el proveedor. */
        function _comprasResumenHtml() {
            var r = _resumenCompras(_comprasAlcance());
            // v5.72 — rediseño Compras (opción A): una franja en lugar de 4 recuadros. El Total manda; las demás
            // cifras van en una línea. Mismos datos (_resumenCompras) y mismo alcance (rango y proveedor).
            var h = '<div class="cp-sum" role="group" aria-label="Resumen de compras">'
                  + '<div class="cp-sum__tot"><span class="cp-sum__etq">Total compras' + (_comprasFiltroClase !== 'total' ? ' · ' + COMPRAS_CLASE_ETQ[_comprasFiltroClase] : '') + '</span><b class="num">' + escapeHtml(_dineroMX(r.importe)) + '</b></div>'
                  + '<div class="cp-sum__det"><span><b class="num">' + r.documentos + '</b> entrada' + (r.documentos === 1 ? '' : 's') + '</span>'
                  + '<span><b class="num">' + r.proveedores + '</b> proveedor' + (r.proveedores === 1 ? '' : 'es') + '</span>'
                  + '<span><b class="num">' + r.lineas + '</b> línea' + (r.lineas === 1 ? '' : 's') + '</span>'
                  + (r.canceladas ? '<span class="cp-sum__canc"><i class="fa-solid fa-ban" aria-hidden="true"></i> '
                      + r.canceladas + ' cancelada' + (r.canceladas === 1 ? '' : 's') + ', no suma' + (r.canceladas === 1 ? '' : 'n') + '</span>' : '')
                  + '</div></div>';
            if (comprasRangoActivo() && _comprasRangoCache.clave === _comprasClaveRango()) {
                var c = _comprasRangoCache;
                if (c.estado === 'cargando') {
                    h += '<div class="cp-aviso" role="status">Consultando las entradas en el servidor…</div>';
                } else if (c.estado === 'parcial') {
                    h += '<div class="cp-aviso cp-aviso--alerta" role="alert">Sin consultar el servidor (' + escapeHtml(_COMPRAS_RANGO_MOTIVOS[c.motivo] || _COMPRAS_RANGO_MOTIVOS.error)
                       + '): solo se cuentan las entradas guardadas en este dispositivo. El rango puede estar incompleto.</div>';
                } else if (c.truncado) {
                    h += '<div class="cp-aviso cp-aviso--alerta" role="alert">Hay más de ' + COMPRAS_RANGO_MAX
                       + ' entradas en este rango: se cuentan las más recientes. Acota las fechas para ver el resto.</div>';
                }
            }
            return h;
        }

        function _comprasRangoHtml() {
            var campo = function(id, etq, valor, extra, campoNom) {
                return '<label class="cp-rango__campo" for="' + id + '"><span class="cp-rango__etq">' + etq + '</span>'
                     + '<input type="date" id="' + id + '" class="cp-rango__fecha" value="' + escapeHtml(valor) + '"' + extra
                     + ' onchange="comprasCambiarRango(\'' + jsArg(campoNom) + '\', this.value)"></label>';
            };
            // v5.72 — el periodo y las fechas en UNA línea desplegable (<details> nativo, sin JS propio).
            // Abierta si hay rango; los campos #cp-desde/#cp-hasta y sus eventos son los de siempre.
            return '<details class="cp-per" id="cp-per"' + (comprasRangoActivo() ? ' open' : '') + '>'
                 + '<summary class="cp-per__sum"><i class="fa-solid fa-calendar-days" aria-hidden="true"></i>'
                 + '<span id="cp-per-txt" class="cp-per__txt">' + _comprasPeriodoTexto() + '</span>'
                 + '<i class="fa-solid fa-chevron-down cp-per__flecha" aria-hidden="true"></i></summary>'
                 + '<div class="cp-rango" role="group" aria-label="Rango de fechas de ingreso">'
                 + campo('cp-desde', 'Desde', _comprasFiltroDesde, _comprasFiltroHasta ? ' max="' + escapeHtml(_comprasFiltroHasta) + '"' : '', 'desde')
                 + campo('cp-hasta', 'Hasta', _comprasFiltroHasta, _comprasFiltroDesde ? ' min="' + escapeHtml(_comprasFiltroDesde) + '"' : '', 'hasta')
                 + '<button type="button" id="cp-rango-limpiar" class="bt bt--secundario bt--auto cp-rango__limpiar"'
                 + (comprasRangoActivo() ? '' : ' hidden') + ' onclick="comprasLimpiarRango()">'
                 + '<i class="fa-solid fa-xmark" aria-hidden="true"></i> Quitar fechas</button></div></details>';
        }

        function _comprasMostrandoLista() { return compras.length > 0 || comprasRangoActivo(); }

        /** Repinta lo que depende del rango sin reconstruir la pantalla (los campos de fecha no se tocan). */
        function _comprasRefrescarPanel() {
            var res = document.getElementById('cp-resumen');
            if (!res) return;                                   // la pestaña no está en pantalla
            if (!!document.getElementById('sbx-res-compras') !== _comprasMostrandoLista()) {
                if (typeof renderTab === 'function') renderTab();   // cambia la estructura (lista ↔ estado vacío)
                return;
            }
            res.innerHTML = _comprasResumenHtml();
            var per = document.getElementById('cp-per-txt');   // v5.72 — el periodo vive en el desplegable de fechas
            if (per) per.innerHTML = _comprasPeriodoTexto();
            if (typeof comprasMenuSincronizar === 'function') comprasMenuSincronizar();   // v5.65 — ⋮ solo con rango de fechas
            var pv = document.getElementById('cp-prov-wrap');
            if (pv) pv.innerHTML = _comprasSelectorProveedor();
            var cl = document.getElementById('cp-clases');
            if (cl) cl.innerHTML = _comprasClasesHtml();   // v5.74 — los importes siguen al rango
            var lim = document.getElementById('cp-rango-limpiar');
            if (lim) lim.hidden = !comprasRangoActivo();
            var d = document.getElementById('cp-desde'), h = document.getElementById('cp-hasta');
            if (d) { d.value = _comprasFiltroDesde; if (_comprasFiltroHasta) d.setAttribute('max', _comprasFiltroHasta); else d.removeAttribute('max'); }
            if (h) { h.value = _comprasFiltroHasta; if (_comprasFiltroDesde) h.setAttribute('min', _comprasFiltroDesde); else h.removeAttribute('min'); }
            if (typeof BusquedaUI !== 'undefined') BusquedaUI.refrescar('compras');
        }

        function _comprasIniciarConsulta() {
            if (!comprasRangoActivo()) {
                _comprasRangoCache = { clave: '', items: [], estado: 'ninguno', truncado: false, motivo: '' };
                _comprasRefrescarPanel();
                return;
            }
            var clave = _comprasClaveRango();
            _comprasRangoCache = { clave: clave, items: [], estado: 'cargando', truncado: false, motivo: '' };
            _comprasRefrescarPanel();
            var desde = _comprasFiltroDesde, hasta = _comprasFiltroHasta;
            return comprasConsultarRango(desde, hasta).then(function(res) {
                if (_comprasRangoCache.clave !== clave) return;     // el usuario ya cambió el rango
                _comprasRangoCache = { clave: clave, items: res.items, estado: res.completo ? 'ok' : 'parcial',
                                       truncado: !!res.truncado, motivo: res.motivo || '' };
                _comprasRefrescarPanel();
            }).catch(function(e) {
                if (_comprasRangoCache.clave !== clave) return;
                console.warn('[Compras] La consulta del rango falló:', e);
                _comprasRangoCache = { clave: clave, items: [], estado: 'parcial', truncado: false, motivo: 'error' };
                _comprasRefrescarPanel();
            });
        }

        function comprasCambiarRango(campo, valor) {
            var v = String(valor || '').trim();
            if (v && !_comprasFechaValida(v)) v = '';
            if (campo === 'desde') {
                _comprasFiltroDesde = v;
                if (v && _comprasFiltroHasta && v > _comprasFiltroHasta) _comprasFiltroHasta = v;   // nunca un rango al revés
            } else {
                _comprasFiltroHasta = v;
                if (v && _comprasFiltroDesde && v < _comprasFiltroDesde) _comprasFiltroDesde = v;
            }
            return _comprasIniciarConsulta();
        }

        function comprasLimpiarRango() {
            _comprasFiltroDesde = '';
            _comprasFiltroHasta = '';
            return _comprasIniciarConsulta();
        }

        /** Busca una compra por id: lo guardado aquí primero, luego lo consultado por rango. */
        function comprasBuscarPorId(compraId) {
            var id = String(compraId);
            var c = compras.find(function(x) { return x && String(x.compraId) === id; });
            if (c) return c;
            return _comprasRangoCache.items.find(function(x) { return x && String(x.compraId) === id; }) || null;
        }

        // ══════════════════════════════════════════════════════════════════════
        //  IDENTIDAD E IDEMPOTENCIA
        // ══════════════════════════════════════════════════════════════════════

        /**
         * _compraId(docSap, folio)
         * Id determinista del documento — la llave de idempotencia. Firestore
         * rechaza en el servidor un create sobre un id que ya existe (ver
         * firestore.rules: compras/{compraId}, allow update, delete: if false),
         * así que reimportar el mismo archivo dos veces no duplica nada.
         *
         * Prioridad: Doc SAP sobre Folio (hallazgo (c) del anexo del 20/09):
         * el Doc SAP ata la entrada a un movimiento YA confirmado en el sistema
         * contable; el Folio es previo a esa confirmación y en teoría podría
         * reasignarse. Si algún día llega una entrada sin Doc SAP (una captura
         * manual, o una del portal que aún no sincronizó), cae al folio.
         */
        function _compraId(docSap, folio) {
            if (docSap !== undefined && docSap !== null && String(docSap).trim() !== '') {
                return 'sap-' + String(docSap).trim();
            }
            return 'folio-' + String(folio || '').trim();
        }

        /**
         * _parsearCodigoNombre(cadena, soloDigitos)
         * El proveedor Y el almacén viajan en el Excel real como una sola
         * celda "código — nombre" (p.ej. "P00106 — VINOTECA MEXICO",
         * "12 — BARRA MOCHOMOS MONTERREY"), separados por un guion largo con
         * espacios. Si el separador no aparece, toda la cadena se guarda como
         * nombre y el código queda vacío — no se descarta la fila por esto.
         *
         * v5.26 (hallazgo #15) — EXCEPCIÓN para el Almacén: su código es
         * siempre puramente numérico ("12"), y algún export lo trae SIN el
         * " — nombre" (solo "12", o "12" con espacios). Sin esta excepción,
         * _parsearExcelCompras() comparaba almacen.codigo ('') contra
         * ALMACEN_BARRA_CODIGO ('12'), nunca coincidía, y la fila se
         * descartaba en silencio como "de otro almacén" — perdiendo una
         * compra real de la barra por un formato de celda más corto, no por
         * pertenecer a otro almacén (D-2). Con soloDigitos:true, una cadena
         * sin separador que son TODO dígitos se trata como código, no como
         * nombre. El proveedor (letras + dígitos, "P00106") no pide esto y
         * sigue exactamente igual que antes.
         */
        function _parsearCodigoNombre(cadena, soloDigitos) {
            var s = String(cadena == null ? '' : cadena).trim();
            var partes = s.split(/\s+—\s+/);
            if (partes.length >= 2) {
                return { codigo: partes[0].trim(), nombre: partes.slice(1).join(' — ').trim() };
            }
            // Respaldo: algún export podría usar un guion simple en vez de em-dash.
            partes = s.split(/\s+-\s+/);
            if (partes.length >= 2) {
                return { codigo: partes[0].trim(), nombre: partes.slice(1).join(' - ').trim() };
            }
            if (soloDigitos && /^\d+$/.test(s)) return { codigo: s, nombre: '' };
            return { codigo: '', nombre: s };
        }

        // ══════════════════════════════════════════════════════════════════════
        //  EL LIBRO DE MOVIMIENTOS — el efecto, derivado del hecho
        // ══════════════════════════════════════════════════════════════════════

        /**
         * _asientosDesdeCompra(compra)
         * Traduce cada línea EN CATÁLOGO a un asiento del libro. Una línea
         * cuyo producto no existe en el catálogo (enCatalogo:false) no genera
         * asiento — se queda registrada en la compra (el hecho no se altera)
         * pero no puede sumar a ningún stock que no exista.
         */
        function _asientosDesdeCompra(compra) {
            if (!compra || !Array.isArray(compra.lineas)) return [];
            // v5.27 — una compra CANCELADA no genera efecto: sigue siendo un
            // hecho registrado (con quién, cuándo y por qué), pero no suma a
            // ningún stock. Como TODO el cálculo del Total pasa por aquí
            // (memoria, arrastre leído de Firestore, sync en vivo), basta con
            // esta guarda para que ninguna ruta la cuente.
            if (compraCancelada(compra)) return [];
            return compra.lineas
                .filter(function(l) { return l.enCatalogo !== false; })
                .map(function(l) {
                    return {
                        movId:       'compra_' + compra.compraId + '_' + l.productoId,
                        tipo:        'compra',
                        productoId:  l.productoId,
                        cantidad:    l.cantidadInventario,
                        fecha:       compra.fecha,
                        semanaId:    compra.semanaId,
                        origen: {
                            tipo:            'compra',
                            compraId:        compra.compraId,
                            folio:           compra.folio,
                            proveedorNombre: compra.proveedorNombre
                        },
                        costoUnitario: l.costoUnitario,
                        creadoPor:     compra.creadoPor,
                        creadoEn:      compra.creadoEn
                    };
                });
        }

        // ══════════════════════════════════════════════════════════════════════
        //  GUARDADO — el batch por folio
        // ══════════════════════════════════════════════════════════════════════

        /**
         * _verificarCompraExistente(compraId)
         * Espejo de _verificarInicialExistente (FASE 3), con una diferencia
         * real: el id de una compra SALE del propio Doc SAP/Folio, así que no
         * existe el caso "otro origen distinto ocupó este id" que sí existe en
         * inventariosIniciales (una semana puede, en teoría, disputarse entre
         * dos inventarios). Si el documento existe, es inequívocamente la
         * misma entrada — por eso `mismoOrigen` siempre es `true` cuando
         * `existe` lo es.
         */
        async function _verificarCompraExistente(compraId) {
            try {
                const snap = await _db.collection('compras').doc(compraId).get();
                if (!snap.exists) return { existe: false };
                return { existe: true, mismoOrigen: true, datos: snap.data() };
            } catch (e) {
                console.warn('[Compras] No se pudo verificar si la compra ya existía:', e);
                return { existe: false, error: true };
            }
        }

        // Aplica una compra ya confirmada por el servidor al estado local, sin
        // duplicar si ya estaba (p.ej. porque cargarComprasIniciales() la trajo
        // primero, o porque guardarCompra() se reintentó tras un timeout).
        //
        // v5.27 — ahora también REEMPLAZA: desde que una compra se puede
        // cancelar (y una cancelada volver a ingresarse), la versión del
        // servidor puede ser distinta de la que guarda el dispositivo. Si
        // difiere, gana el servidor y los asientos de esa compra se
        // reconstruyen desde cero (una cancelada se queda sin ninguno).
        // Devuelve true si cambió algo en `compras`.
        function _agregarCompraLocal(compra, asientos) {
            if (!compra || !compra.compraId) return false;
            var i = -1;
            for (var k = 0; k < compras.length; k++) {
                if (compras[k] && compras[k].compraId === compra.compraId) { i = k; break; }
            }
            var cambio = false;
            if (i === -1) {
                compras.push(compra);
                cambio = true;
            } else {
                var igual = false;
                try { igual = JSON.stringify(compras[i]) === JSON.stringify(compra); } catch (_) { igual = false; }
                if (!igual) {
                    compras[i] = compra;
                    _quitarAsientosDeCompra(compra.compraId);
                    if (typeof existenciaOlvidarCompra === 'function') existenciaOlvidarCompra(compra.compraId);
                    cambio = true;
                }
            }
            (asientos || []).forEach(function(m) {
                if (!movimientos.some(function(x) { return x.movId === m.movId; })) {
                    movimientos.push(m);
                }
            });
            return cambio;
        }

        /**
         * Quita del libro local los asientos de una compra. EN SU LUGAR
         * (splice), no reasignando `movimientos`: js/54 sostiene una
         * referencia al mismo arreglo mientras mezcla un lote del servidor.
         */
        function _quitarAsientosDeCompra(compraId) {
            if (typeof movimientos === 'undefined' || !Array.isArray(movimientos)) return 0;
            var quitados = 0;
            for (var j = movimientos.length - 1; j >= 0; j--) {
                var m = movimientos[j];
                if (m && m.origen && m.origen.compraId === compraId) { movimientos.splice(j, 1); quitados++; }
            }
            return quitados;
        }

        /**
         * guardarCompra(compra)
         * El batch por folio. Un batch, no uno por archivo: el límite real de
         * Firestore son 500 operaciones y una importación interrumpida a
         * medias debe poder reanudarse simplemente reintentando — el id
         * determinista hace que los folios ya escritos se rechacen solos.
         *
         * `compra` ya debe traer compraId, semanaId, lineas[] y demás campos
         * completos (ver _parsearExcelCompras para el camino de importación).
         */
        async function guardarCompra(compra) {
            // v5.26 (hallazgo #15) — purchases.import TAMBIÉN habilita este
            // guardado, no solo purchases.create. guardarCompra() es la
            // única función que escribe en compras/movimientos, y la usan
            // DOS flujos con DOS permisos ya delegables: "Capturar a mano"
            // (purchases.create) y "confirmar importación" al final de
            // Importar desde Excel (purchases.import). Antes, delegar solo
            // purchases.import (más sensible, pensado para esto) dejaba leer
            // el Excel y ver la vista previa, pero CADA fila fallaba aquí al
            // confirmar — la importación nunca se completaba. Decisión de
            // Eduardo (11-oct-2026): alinear, no exigir los dos a la vez.
            if (!hasPermission('purchases.create') && !hasPermission('purchases.import')) {
                return { ok: false, motivo: 'sin_permiso' };
            }
            if (!_db)              return { ok: false, motivo: 'sin_firestore' };
            if (!navigator.onLine) return { ok: false, motivo: 'sin_conexion' };
            if (!compra || !compra.compraId) return { ok: false, motivo: 'compra_invalida' };

            const previo = await _verificarCompraExistente(compra.compraId);
            let reingreso = false;
            if (previo.existe && !compraCancelada(previo.datos)) {
                // Idempotencia real: reimportar el mismo folio no es un error,
                // es un no-op informado.
                _agregarCompraLocal(previo.datos, _asientosDesdeCompra(previo.datos));
                return { ok: true, motivo: 'ya_existia', datos: previo.datos };
            }
            if (previo.existe && compraCancelada(previo.datos)) {
                // v5.27 — REINGRESO: la misma entrada se canceló antes (p.ej. se
                // importó con un dato equivocado) y ahora vuelve. El id es el
                // mismo (Doc SAP / folio), así que se sobrescribe la cancelada
                // — nunca hay dos activas — y el rastro de la cancelación
                // viaja en `cancelaciones` para que no se pierda.
                const d = previo.datos;
                compra = Object.assign({}, compra, {
                    cancelada: false,
                    cancelaciones: (Array.isArray(d.cancelaciones) ? d.cancelaciones : []).concat([{
                        canceladaEn:        d.canceladaEn || null,
                        canceladaPor:       d.canceladaPor || null,
                        canceladaPorNombre: d.canceladaPorNombre || '',
                        motivo:             d.motivoCancelacion || '',
                        fechaIngreso:       d.fechaIngreso || null
                    }]).slice(-20)
                });
                reingreso = true;
            }

            const asientos = _asientosDesdeCompra(compra);
            try {
                const batch = _db.batch();
                const res = _escribirCompraEnBatch(batch, compra, asientos);
                if (!res.ok) return { ok: false, motivo: res.motivo, totalOps: res.totalOps };
                await batch.commit();

                // Solo tras la confirmación del servidor se refleja localmente
                // (mismo principio que contabilizarInventario en FASE 3: nunca
                // avanzar el estado local por delante de lo que el servidor
                // ya aceptó).
                _agregarCompraLocal(compra, asientos);
                // v5.47 — el precio vigente de sus productos pasa a ser el costo de esta compra.
                // No espera ni interrumpe: la compra ya está confirmada.
                try {
                    aplicarCostosDeCompra(compra).then(function(r) { if (r && r.cambios.length) _preciosRepintar(); })
                        .catch(function(ePrecio) { console.warn('[Precios] aplicarCostosDeCompra:', ePrecio); });
                } catch (ePrecio) { console.warn('[Precios] aplicarCostosDeCompra:', ePrecio); }
                saveToLocalStorage();

                _registrarEnSyncQueue({
                    tipo: (compra.origen === 'manual') ? 'compra_manual' : 'compra_importada',
                    detalle: (reingreso ? 'Reingreso de entrada cancelada ' : 'Entrada de mercancía ') +
                             (compra.docSap ? 'Doc SAP ' + compra.docSap : 'folio ' + compra.folio) +
                             ' — ' + compra.proveedorNombre + ' — ' + compra.lineas.length + ' línea(s) — ' +
                             _dineroMX(compra.importe),
                    compraId: compra.compraId,
                    importe:  compra.importe,
                    motivo:   'Registro de compra'
                });

                return { ok: true, motivo: reingreso ? 'reingresada' : 'creada', compra: compra };
            } catch (err) {
                console.error('[Compras] Error guardando compra ' + compra.compraId + ':', err);
                // Mismo manejo que FASE 3: un permission-denied puede significar
                // que el batch SÍ llegó a confirmarse y solo se perdió la
                // respuesta (corte de red justo después del commit).
                if (err && err.code === 'permission-denied') {
                    const post = await _verificarCompraExistente(compra.compraId);
                    // v5.27 — si sigue CANCELADA, el reingreso no llegó: es un rechazo real.
                    if (post.existe && !compraCancelada(post.datos)) {
                        _agregarCompraLocal(post.datos, _asientosDesdeCompra(post.datos));
                        saveToLocalStorage();
                        return { ok: true, motivo: 'ya_existia', datos: post.datos };
                    }
                    return { ok: false, motivo: 'permiso_denegado' };
                }
                return { ok: false, motivo: (typeof _esErrorDeRed === 'function' && _esErrorDeRed(err)) ? 'error_red' : 'error' };
            }
        }

        // ══════════════════════════════════════════════════════════════════════
        //  v5.27 — CANCELAR UNA ENTRADA
        //  ────────────────────────────────────────────────────────────────────
        //  Decisiones de Eduardo (12-oct-2026):
        //    · Se MARCA como cancelada, no se borra: el documento queda en
        //      compras/{id} con cancelada:true, quién, cuándo y el motivo
        //      (obligatorio), y la pantalla la sigue mostrando tachada.
        //    · Deja de sumar al Total en todos los dispositivos (ver la guarda
        //      en _asientosDesdeCompra) y sus asientos de movimientos/ se
        //      BORRAN en el mismo batch: el libro no puede decir que entró
        //      mercancía que la compra ya no respalda.
        //    · Solo administración (isAdmin + purchases.delete, no delegable).
        //      Las reglas lo exigen igual en el servidor (isAdminUser()).
        //    · Si la misma entrada se vuelve a importar, se reingresa (ver
        //      guardarCompra) conservando el rastro en `cancelaciones`.
        //  Integridad: exige conexión (cancelar a medias entre dispositivos
        //  movería el Total de unos y no de otros) y decide con la versión del
        //  SERVIDOR, no con la copia local, que puede estar vieja.
        // ══════════════════════════════════════════════════════════════════════

        const MOTIVO_CANCELACION_MIN = 5;
        const MOTIVO_CANCELACION_MAX = 200;

        function puedeCancelarCompras() {
            return typeof isAdmin === 'function' && isAdmin()
                && typeof hasPermission === 'function' && hasPermission('purchases.delete');
        }

        function _nombreSesionCompras() {
            var n = (typeof auditCurrentUser !== 'undefined' && auditCurrentUser && auditCurrentUser.userName) || '';
            if (!n && typeof _auth !== 'undefined' && _auth && _auth.currentUser) {
                n = _auth.currentUser.displayName || _auth.currentUser.email || '';
            }
            return String(n || '').trim().slice(0, 60);
        }

        /**
         * cancelarCompra(compraId, motivo)
         * @returns {Promise<{ok, motivo, compra?}>} motivo ∈ cancelada |
         *   ya_cancelada | sin_permiso | motivo_corto | sin_firestore |
         *   sin_conexion | compra_invalida | no_existe | permiso_denegado |
         *   error_red | error
         */
        async function cancelarCompra(compraId, motivo) {
            if (!puedeCancelarCompras()) return { ok: false, motivo: 'sin_permiso' };
            var texto = String(motivo == null ? '' : motivo).replace(/\s+/g, ' ').trim();
            if (texto.length < MOTIVO_CANCELACION_MIN) return { ok: false, motivo: 'motivo_corto' };
            texto = texto.slice(0, MOTIVO_CANCELACION_MAX);
            if (!_db)              return { ok: false, motivo: 'sin_firestore' };
            if (!navigator.onLine) return { ok: false, motivo: 'sin_conexion' };
            if (!compraId)         return { ok: false, motivo: 'compra_invalida' };

            var ref = _db.collection('compras').doc(String(compraId));
            var actual;
            try {
                var snap = await ref.get();
                if (!snap.exists) return { ok: false, motivo: 'no_existe' };
                actual = snap.data();
            } catch (e) {
                console.warn('[Compras] No se pudo leer la compra a cancelar:', e);
                return { ok: false, motivo: (typeof _esErrorDeRed === 'function' && _esErrorDeRed(e)) ? 'error_red' : 'error' };
            }
            if (compraCancelada(actual)) {
                // Otro dispositivo se adelantó: no es error, solo se pone al día.
                _agregarCompraLocal(actual, []);
                saveToLocalStorage();
                return { ok: true, motivo: 'ya_cancelada', compra: actual };
            }

            var cambios = {
                cancelada:          true,
                canceladaEn:        Date.now(),
                canceladaPor:       (typeof currentUserUid !== 'undefined' && currentUserUid) || null,
                canceladaPorNombre: _nombreSesionCompras(),
                motivoCancelacion:  texto
            };
            // Los asientos que se borran salen de la versión del servidor
            // (todas sus líneas en catálogo), no de la copia local.
            var asientos = _asientosDesdeCompra(actual);
            try {
                var batch = _db.batch();
                batch.update(ref, cambios);
                asientos.forEach(function(m) {
                    batch.delete(_db.collection('movimientos').doc(m.movId));
                });
                await batch.commit();
            } catch (err) {
                console.error('[Compras] Error cancelando la compra ' + compraId + ':', err);
                if (err && err.code === 'permission-denied') return { ok: false, motivo: 'permiso_denegado' };
                return { ok: false, motivo: (typeof _esErrorDeRed === 'function' && _esErrorDeRed(err)) ? 'error_red' : 'error' };
            }

            // Solo tras la confirmación del servidor se refleja localmente.
            var cancelada = Object.assign({}, actual, cambios);
            _agregarCompraLocal(cancelada, []);
            // v5.47 — si esa compra era la que fijaba el precio, regresa la anterior.
            try {
                revertirCostosDeCompra(cancelada.compraId).then(function(r) { if (r && r.cambios.length) _preciosRepintar(); })
                    .catch(function(ePrecio) { console.warn('[Precios] revertirCostosDeCompra:', ePrecio); });
            } catch (ePrecio) { console.warn('[Precios] revertirCostosDeCompra:', ePrecio); }
            saveToLocalStorage();
            try {
                _registrarEnSyncQueue({
                    tipo: 'compra_cancelada',
                    detalle: 'Entrada cancelada ' +
                             (cancelada.docSap ? 'Doc SAP ' + cancelada.docSap : 'folio ' + cancelada.folio) +
                             ' — ' + (cancelada.proveedorNombre || 'Sin proveedor') + ' — ' + _dineroMX(cancelada.importe) +
                             ' — motivo: ' + texto,
                    compraId: cancelada.compraId,
                    importe:  cancelada.importe,
                    motivo:   'Cancelación de compra'
                });
            } catch (_) { /* el registro nunca interrumpe */ }
            if (typeof existenciaRepintarSeguro === 'function') existenciaRepintarSeguro();
            if (typeof totalPublicadoAlCambiarExistencia === 'function') {
                try { totalPublicadoAlCambiarExistencia(); } catch (_) {}
            }
            return { ok: true, motivo: 'cancelada', compra: cancelada };
        }

        // ══════════════════════════════════════════════════════════════════════
        //  CARGA — siempre acotada, nunca "todas las compras"
        // ══════════════════════════════════════════════════════════════════════

        /** Consulta las compras de UNA semana. Nunca se pide la colección entera. */
        async function cargarComprasDeLaSemana(idSemana) {
            if (!_db || !idSemana) return [];
            try {
                const snap = await _db.collection('compras').where('semanaId', '==', idSemana).get();
                return snap.docs.map(function(d) { return d.data(); });
            } catch (e) {
                console.warn('[Compras] No se pudieron cargar las compras de la semana ' + idSemana + ':', e);
                return [];
            }
        }

        /**
         * cargarComprasIniciales()
         * Se llama UNA vez al arrancar (ver js/60-arranque.js, después de
         * loadFromCloud()). Trae la semana en curso y la anterior — suficiente
         * para que la pestaña no arranque vacía sin violar "nunca todas las
         * compras". Los asientos de movimientos NO se leen de Firestore aparte:
         * son una función determinista de cada compra, así que se derivan
         * localmente con _asientosDesdeCompra (misma fuente de verdad que
         * escribe guardarCompra()).
         */
        async function cargarComprasIniciales() {
            if (!_db || !navigator.onLine) return;
            try {
                const hoy      = semanaId(new Date());
                const anterior = semanaAnterior(hoy);
                const [actual, previa] = await Promise.all([
                    cargarComprasDeLaSemana(hoy),
                    anterior ? cargarComprasDeLaSemana(anterior) : Promise.resolve([])
                ]);
                const traidas = actual.concat(previa);
                let nuevas = 0;
                traidas.forEach(function(c) {
                    // v5.27 — cuenta también las que cambiaron (p.ej. se
                    // cancelaron en otro dispositivo mientras este no estaba).
                    if (_agregarCompraLocal(c, _asientosDesdeCompra(c))) nuevas++;
                });
                if (nuevas > 0) {
                    saveToLocalStorage();
                    if (typeof activeTab !== 'undefined' && activeTab === 'compras') renderTab();
                    console.info('[Compras] ' + nuevas + ' compra(s) cargada(s) desde Firestore al arrancar.');
                }
            } catch (e) {
                console.warn('[Compras] Error en cargarComprasIniciales:', e);
            }
        }

        // ══════════════════════════════════════════════════════════════════════
        //  PRECIO VIGENTE = COSTO DE LA ÚLTIMA COMPRA  (v5.47)
        //  ────────────────────────────────────────────────────────────────────
        //  Pedido del dueño: «los precios de productos se actualizan con el
        //  último precio de compra». Se usa el documento costos/ultimos que el
        //  diseño de FASE 4 ya preveía (y sus reglas: lo escribe quien registra
        //  compras —purchases.import / purchases.create— y lo lee toda cuenta
        //  activa), pero que nunca se había conectado.
        //    · El catálogo NO se reescribe: product.precio sigue siendo el precio
        //      del catálogo (admin lo publica) y es el respaldo cuando un producto
        //      todavía no tiene compra. Así no hay escrituras al catálogo por
        //      quien no puede publicarlo ni diferencias entre dispositivos.
        //    · precioProducto(p) es el ÚNICO lugar que decide el precio vigente:
        //      toda pantalla, cálculo y Excel que usa dinero pasa por ahí.
        //    · Cada entrada: { costo, fecha (ingreso), folio, compraId, ts,
        //      previo }. `previo` guarda la anterior para poder REGRESAR a ella si
        //      la compra vigente se cancela (la cancelación existe justo para
        //      importaciones con un dato equivocado).
        //    · Un 0 NUNCA es precio (la captura manual acepta «0 si no tuvo
        //      costo»): se ignora y queda el anterior.
        //    · Una compra con fecha de ingreso más vieja que la vigente no la
        //      reemplaza (importar tarde una entrada antigua no regresa el precio).
        //  Las funciones de abajo hasta costosAplicar son PURAS (sin red ni DOM).
        // ══════════════════════════════════════════════════════════════════════

        /** Entradas de costo que deja una compra: { productoId: { costo, fecha, folio, compraId, ts } }. Canceladas: ninguna. */
        function costosDeCompra(compra, ts) {
            var out = {};
            if (!compra || !compra.compraId || compraCancelada(compra) || !Array.isArray(compra.lineas)) return out;
            var fecha = String(compra.fechaIngreso || compra.fecha || '');
            compra.lineas.forEach(function(l) {
                if (!l || l.enCatalogo === false || !l.productoId) return;
                var costo = Number(l.costoUnitario);
                if (!isFinite(costo) || costo <= 0) return;
                out[String(l.productoId)] = {
                    costo: Math.round(costo * 10000) / 10000, fecha: fecha,
                    folio: String(compra.folio || compra.docSap || ''), compraId: String(compra.compraId),
                    ts: (typeof ts === 'number') ? ts : (Number(compra.creadoEn) || 0)
                };   // en una misma compra, la última línea del producto manda
            });
            return out;
        }

        /** ¿`nueva` debe reemplazar a `vigente`? Más reciente por fecha de ingreso; a igual fecha, la registrada después. */
        function _costoEsMasNuevo(nueva, vigente) {
            if (!_costoValido(vigente)) return true;
            if (String(nueva.compraId) === String(vigente.compraId)) return nueva.costo !== vigente.costo || nueva.fecha !== vigente.fecha;
            var fn = String(nueva.fecha || ''), fv = String(vigente.fecha || '');
            if (fn !== fv) return fn > fv;
            return (Number(nueva.ts) || 0) > (Number(vigente.ts) || 0);
        }

        function _sinPrevio(e) { var c = Object.assign({}, e); delete c.previo; return c; }

        /**
         * costosAplicar(vigentes, { nuevas, revertir }) — PURA.
         *   nuevas:   { productoId: entrada } (de costosDeCompra)
         *   revertir: [compraId] canceladas: si la vigente es de esa compra, vuelve la previa (o se quita).
         * → { mapa: { productoId: entrada } completo, cambios: [productoId], eliminar: [productoId] }
         */
        function costosAplicar(vigentes, opciones) {
            opciones = opciones || {};
            var mapa = {}, cambios = {}, eliminar = {};
            var base = vigentes && typeof vigentes === 'object' ? vigentes : {};
            Object.keys(base).forEach(function(k) { mapa[k] = base[k]; });
            (opciones.revertir || []).forEach(function(cid) {
                Object.keys(mapa).forEach(function(pid) {
                    var e = mapa[pid];
                    if (!e) return;
                    if (String(e.compraId) === String(cid)) {
                        if (_costoValido(e.previo)) { mapa[pid] = Object.assign({}, e.previo, { previo: null }); delete eliminar[pid]; }
                        else { delete mapa[pid]; eliminar[pid] = true; }
                        cambios[pid] = true;
                    } else if (e.previo && String(e.previo.compraId) === String(cid)) {
                        mapa[pid] = Object.assign({}, e, { previo: null });
                        cambios[pid] = true;
                    }
                });
            });
            var nuevas = opciones.nuevas || {};
            Object.keys(nuevas).forEach(function(pid) {
                var n = nuevas[pid], v = mapa[pid];
                if (!_costoValido(n) || !_costoEsMasNuevo(n, v)) return;
                var mismaCompra = !!v && String(v.compraId) === String(n.compraId);
                mapa[pid] = Object.assign({}, n, { previo: mismaCompra ? (v.previo || null) : (_costoValido(v) ? _sinPrevio(v) : null) });
                cambios[pid] = true; delete eliminar[pid];
            });
            return { mapa: mapa, cambios: Object.keys(cambios), eliminar: Object.keys(eliminar) };
        }

        function _puedeEscribirCostos() {
            return typeof hasPermission === 'function' && (hasPermission('purchases.import') || hasPermission('purchases.create'));
        }

        /**
         * Aplica un cambio a costos/ultimos EN EL SERVIDOR con una transacción (dos
         * aparatos registrando compras a la vez no se pisan) y deja el espejo local
         * igual al resultado. Devuelve el mapa resultante o null si no se pudo.
         * Nunca lanza: registrar la compra ya se confirmó; el precio se reintenta
         * solo en la próxima carga (reconciliarCostosConCompras).
         */
        async function _costosUltimosPersistir(opciones) {
            if (!_db || !navigator.onLine || !_puedeEscribirCostos()) return null;
            try {
                var ref = _db.collection('costos').doc('ultimos');
                var FV = firebase.firestore.FieldValue, FP = firebase.firestore.FieldPath;
                var resultado = null;
                await _db.runTransaction(async function(tx) {
                    var snap = await tx.get(ref);
                    var actual = (snap.exists && snap.data() && snap.data().productos) || {};
                    var r = costosAplicar(actual, opciones);
                    resultado = r.mapa;
                    if (!r.cambios.length) return;
                    if (!snap.exists) { tx.set(ref, { productos: r.mapa }); return; }
                    var args = [];
                    r.cambios.forEach(function(pid) {
                        args.push(new FP('productos', pid));
                        args.push(r.eliminar.indexOf(pid) !== -1 ? FV.delete() : r.mapa[pid]);
                    });
                    tx.update.apply(tx, [ref].concat(args));
                });
                if (resultado) costosUltimos = resultado;
                return resultado;
            } catch (e) {
                console.warn('[Precios] No se pudo guardar el último costo (se reintenta en la próxima carga):', e);
                return null;
            }
        }

        /** Una compra recién guardada: el precio vigente de sus productos pasa a ser su costo. */
        async function aplicarCostosDeCompra(compra) {
            var nuevas = costosDeCompra(compra, Date.now());
            if (!Object.keys(nuevas).length) return { cambios: [] };
            var local = costosAplicar(costosUltimos, { nuevas: nuevas });
            costosUltimos = local.mapa;                       // se ve al instante en este aparato
            var guardado = await _costosUltimosPersistir({ nuevas: nuevas });
            return { cambios: local.cambios, guardado: !!guardado };
        }

        /** Una compra cancelada: el precio regresa a la compra anterior (o al catálogo). */
        async function revertirCostosDeCompra(compraId) {
            var local = costosAplicar(costosUltimos, { revertir: [compraId] });
            costosUltimos = local.mapa;
            var guardado = await _costosUltimosPersistir({ revertir: [compraId] });
            return { cambios: local.cambios, guardado: !!guardado };
        }

        /**
         * Pone al día el espejo local con lo que ya se sabe de las compras
         * cargadas en este aparato (cubre importaciones hechas desde otro
         * aparato antes de que existiera costos/ultimos, un guardado que falló y
         * compras canceladas). Si esta cuenta puede escribir, lo sube también.
         */
        function reconciliarCostosConCompras() {
            var nuevas = {}, canceladas = [];
            (Array.isArray(compras) ? compras : []).forEach(function(c) {
                if (!c) return;
                if (compraCancelada(c)) { canceladas.push(c.compraId); return; }
                var m = costosDeCompra(c);
                Object.keys(m).forEach(function(pid) { if (!nuevas[pid] || _costoEsMasNuevo(m[pid], nuevas[pid])) nuevas[pid] = m[pid]; });
            });
            var op = { nuevas: nuevas, revertir: canceladas };
            var r = costosAplicar(costosUltimos, op);
            if (r.cambios.length) {
                costosUltimos = r.mapa;
                _costosUltimosPersistir(op);   // sin esperar: si falla, se reintenta en la próxima carga
            }
            return r.cambios.length;
        }

        /**
         * Lee costos/ultimos (lo que registró cualquier aparato) y lo reconcilia
         * con las compras locales. Se llama al arrancar y cuando cambian las
         * compras (sync en vivo). Sin red se queda con la copia local.
         */
        async function cargarUltimosCostos() {
            var cambio = false;
            if (_db && navigator.onLine) {
                try {
                    var snap = await _db.collection('costos').doc('ultimos').get();
                    var del = (snap.exists && snap.data() && snap.data().productos) || {};
                    if (JSON.stringify(del) !== JSON.stringify(costosUltimos)) { costosUltimos = del; cambio = true; }
                } catch (e) {
                    console.warn('[Precios] No se pudo leer costos/ultimos:', e);
                }
            }
            if (reconciliarCostosConCompras() > 0) cambio = true;
            if (cambio) {
                try { saveToLocalStorage(); } catch (_) {}
                _preciosRepintar();
            }
            return cambio;
        }

        /** Repinta lo que muestra dinero, sin interrumpir una captura abierta. */
        function _preciosRepintar() {
            // Nunca lanza: corre al final de una compra ya confirmada.
            try {
                if (typeof renderTab !== 'function' || typeof document === 'undefined') return;
                if (document.body && document.body.classList && document.body.classList.contains('modal-open')) return;
                var a = document.activeElement;
                if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
                renderTab();
            } catch (e) { console.warn('[Precios] Repintado falló:', e); }
        }

        // ══════════════════════════════════════════════════════════════════════
        //  DIFERENCIA DE COSTO — solo avisa, nunca reescribe el catálogo (§2.5)
        // ══════════════════════════════════════════════════════════════════════

        /**
         * _diferenciasDeCosto(compra)
         * Compara el costo de cada línea contra product.precio. Devuelve solo
         * diferencias ≥ 1% para no llenar la pantalla de ruido por centavos de
         * redondeo. IMPORTANTE (hallazgo f del anexo): el costo que trae el
         * Excel es precio de LISTA, sin descuento ni IVA — casi siempre será
         * MAYOR que el costo real pagado. Este aviso informa, nunca actualiza
         * product.precio por su cuenta.
         */
        function _diferenciasDeCosto(compra) {
            if (!compra || !Array.isArray(compra.lineas)) return [];
            var out = [];
            compra.lineas.forEach(function(l) {
                if (!l.enCatalogo) return;
                var prod = products.find(function(p) { return p.id === l.productoId; });
                // v5.47 — contra el precio VIGENTE (la última compra, o el catálogo si no hay): el aviso
                // dice cuánto cambió el costo respecto de la compra anterior.
                var pv = precioProducto(prod);
                if (!prod || typeof pv !== 'number' || pv <= 0) return;
                var pct = ((l.costoUnitario - pv) / pv) * 100;
                if (Math.abs(pct) >= 1) {
                    out.push({
                        productoId:     l.productoId,
                        nombre:         prod.name,
                        precioCatalogo: pv,
                        costoCompra:    l.costoUnitario,
                        pct:            Math.round(pct * 10) / 10
                    });
                }
            });
            return out;
        }

        // ══════════════════════════════════════════════════════════════════════
        //  IMPORTACIÓN DESDE EXCEL — mapa de columnas verificado contra el
        //  archivo real de SAP (folio 3646/doc 27615, folio 3350/doc 27568).
        // ══════════════════════════════════════════════════════════════════════

        // _normCabCompras/_findColCompras son una COPIA deliberada de
        // _normCab/findCol (js/90-ciclo-admin.js:104,109), no un reuso. Esas dos
        // viven dentro de la clausura de handleFileImport() y elevarlas al
        // ámbito del módulo tocaría la ruta de importación del catálogo — código
        // en producción por el que pasan 424 productos reales. El plan (§4 del
        // diseño de FASE 4) condicionaba ese refactor a poder correr
        // prueba-p0.js antes y después con las mismas cifras; la red de este
        // entorno bloquea cdnjs.cloudflare.com (verificado: CONNECT tunnel
        // failed, 403), de donde se carga XLSX, así que prueba-p0.js no puede
        // ejecutarse aquí. Se documenta como deuda técnica visible en vez de
        // arriesgar un refactor sin red de seguridad.
        function _normCabCompras(s) {
            return String(s == null ? '' : s)
                .replace(/\s+/g, ' ').trim().toLowerCase()
                .normalize('NFD').replace(/[̀-ͯ]/g, '');
        }
        function _findColCompras(row, keys) {
            if (!keys) return undefined;
            for (var i = 0; i < keys.length; i++) {
                if (row[keys[i]] !== undefined && row[keys[i]] !== null && row[keys[i]] !== '') return row[keys[i]];
            }
            if (!row.__cabNormCompras) {
                var mapa = {};
                Object.keys(row).forEach(function(k) { mapa[_normCabCompras(k)] = k; });
                Object.defineProperty(row, '__cabNormCompras', { value: mapa, enumerable: false });
            }
            for (var j = 0; j < keys.length; j++) {
                var real = row.__cabNormCompras[_normCabCompras(keys[j])];
                if (real !== undefined && row[real] !== undefined && row[real] !== null && row[real] !== '') return row[real];
            }
            return undefined;
        }

        const COLUMNAS_EXCEL_COMPRAS = {
            folio:        ['Folio', 'folio'],
            docSap:       ['Doc SAP', 'DocSAP', 'Doc Sap', 'docSap', 'Doc. SAP'],
            proveedor:    ['Proveedor', 'proveedor'],
            fecha:        ['Fecha', 'fecha'],
            codigo:       ['Código', 'Codigo', 'codigo'],
            articulo:     ['Artículo', 'Articulo', 'articulo'],
            uom:          ['UoM', 'uom', 'Unidad', 'UOM'],
            almacen:      ['Almacén', 'Almacen', 'almacen'],
            cantidad:     ['Cantidad', 'cantidad'],
            precio:       ['Precio', 'precio'],
            importeLinea: ['Total línea', 'Total linea', 'TotalLinea', 'Total Línea', 'Total Linea']
        };

        /** Parseo numérico tolerante: acepta número nativo de XLSX o texto con comas. */
        function _numeroExcel(v) {
            if (typeof v === 'number' && isFinite(v)) return v;
            if (v === null || v === undefined || v === '') return null;
            var n = parseFloat(String(v).replace(/,/g, '').trim());
            return isFinite(n) ? n : null;
        }

        /** Fecha del Excel a 'YYYY-MM-DD': admite Date, texto ISO o serial de Excel. */
        function _fechaExcelAISO(v) {
            if (v instanceof Date) return fechaISOLocal(v);
            var s = String(v == null ? '' : v).trim();
            var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
            if (m) return m[1] + '-' + m[2] + '-' + m[3];
            var n = _numeroExcel(v);
            if (n !== null && n > 20000 && n < 80000) {
                // Serial de Excel: días desde 1899-12-30.
                var base = new Date(Date.UTC(1899, 11, 30));
                var d = new Date(base.getTime() + n * 86400000);
                return fechaISOLocal(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
            }
            return null;
        }

        /**
         * _normalizarLineaCompra(cruda, producto)
         * Valida cantidad/costo/importe, resuelve el producto contra el
         * catálogo y decide si la línea entra al asiento (enCatalogo) o solo
         * queda registrada en el hecho.
         *
         * factorConversion = 1 SIEMPRE en esta fase (hallazgo (a) del anexo):
         * la Cantidad del Excel ya viene en unidad de conteo — el sistema de
         * origen explota cajas a piezas antes de exportar. El campo
         * `conversion` del catálogo NUNCA se usa para multiplicar aquí; solo
         * dispara una incidencia informativa si la UoM de la línea no
         * coincide con la unidad de conteo del producto, para que un caso
         * fuera de PZA (no hay muestras de KG/LTS todavía) se revise a mano
         * en vez de asumirse silenciosamente.
         */
        function _normalizarLineaCompra(cruda, producto) {
            var cantidad = _numeroExcel(cruda.cantidad);
            var precio   = _numeroExcel(cruda.precio);
            var importe  = _numeroExcel(cruda.importeLinea);

            if (cantidad === null || cantidad <= 0) {
                return { ok: false, incidencia: {
                    tipo: 'cantidad_invalida', codigo: cruda.codigo, articulo: cruda.articulo,
                    detalle: 'Cantidad no numérica o ≤ 0: "' + cruda.cantidad + '" — línea omitida'
                }};
            }
            if (precio === null || precio < 0) {
                return { ok: false, incidencia: {
                    tipo: 'precio_invalido', codigo: cruda.codigo, articulo: cruda.articulo,
                    detalle: 'Precio no numérico: "' + cruda.precio + '" — línea omitida'
                }};
            }
            if (importe === null) importe = Math.round(cantidad * precio * 100) / 100;

            if (!producto) {
                return {
                    ok: true,
                    linea: {
                        productoId: String(cruda.codigo || ''),
                        descripcionSap: String(cruda.articulo || ''),
                        cantidadDocumento: cantidad,
                        unidadDocumento: String(cruda.uom || ''),
                        factorConversion: 1,
                        cantidadInventario: cantidad,
                        costoUnitario: precio,
                        importe: importe,
                        enCatalogo: false
                    },
                    incidencia: {
                        tipo: 'sin_catalogo', codigo: cruda.codigo, articulo: cruda.articulo,
                        detalle: 'Código "' + cruda.codigo + '" (' + (cruda.articulo || '—') +
                                 ') no está en el catálogo — se guardó en la compra pero NO generó asiento de movimiento'
                    }
                };
            }

            var incidenciaUnidad = null;
            var uomLinea        = _normCabCompras(cruda.uom);
            var unidadProducto  = _normCabCompras(producto.unit);
            if (uomLinea && unidadProducto && uomLinea !== unidadProducto) {
                incidenciaUnidad = {
                    tipo: 'unidad_distinta', codigo: cruda.codigo, articulo: cruda.articulo,
                    detalle: 'La línea trae UoM "' + cruda.uom + '" pero "' + producto.name + '" se cuenta en "' +
                             producto.unit + '" — se importó tal cual (factor 1). Revisa manualmente si corresponde otra conversión.'
                };
            }

            return {
                ok: true,
                linea: {
                    productoId: producto.id,
                    descripcionSap: String(cruda.articulo || ''),
                    cantidadDocumento: cantidad,
                    unidadDocumento: String(cruda.uom || ''),
                    factorConversion: 1,
                    cantidadInventario: cantidad,
                    costoUnitario: precio,
                    importe: importe,
                    enCatalogo: true
                },
                incidencia: incidenciaUnidad
            };
        }

        /**
         * _parsearExcelCompras(filas)
         * Agrupa las filas por compra (Doc SAP o Folio) — un archivo puede
         * traer varios folios, y cada uno se convierte en un documento propio
         * (batch por folio, §2.3 del diseño). Descarta sin incidencia la fila
         * de totales del pie (sin Código) y sin incidencia las filas de otro
         * almacén (D-2: no le compete a BarInventory — cocina/cava/desechables).
         */
        function _parsearExcelCompras(filas) {
            const grupos = {};
            const orden = [];
            let fueraDeAlcance = 0;
            let filasIgnoradas = 0;

            (filas || []).forEach(function(fila) {
                const codigo = _findColCompras(fila, COLUMNAS_EXCEL_COMPRAS.codigo);
                if (codigo === undefined || codigo === null || String(codigo).trim() === '') {
                    filasIgnoradas++; // fila de totales del pie u otra sin código
                    return;
                }

                const almacen = _parsearCodigoNombre(_findColCompras(fila, COLUMNAS_EXCEL_COMPRAS.almacen), true);
                if (almacen.codigo !== ALMACEN_BARRA_CODIGO) {
                    fueraDeAlcance++; // D-2: compra real, pero no de la barra
                    return;
                }

                const docSap = _findColCompras(fila, COLUMNAS_EXCEL_COMPRAS.docSap);
                const folio  = _findColCompras(fila, COLUMNAS_EXCEL_COMPRAS.folio);
                const compraId = _compraId(docSap, folio);

                if (!grupos[compraId]) {
                    const proveedor = _parsearCodigoNombre(_findColCompras(fila, COLUMNAS_EXCEL_COMPRAS.proveedor));
                    const fechaISO  = _fechaExcelAISO(_findColCompras(fila, COLUMNAS_EXCEL_COMPRAS.fecha));
                    grupos[compraId] = {
                        compraId: compraId,
                        folio: (folio !== undefined && folio !== null) ? String(folio) : '',
                        docSap: (docSap !== undefined && docSap !== null && String(docSap).trim() !== '') ? String(docSap) : null,
                        fecha: fechaISO,
                        semanaId: fechaISO ? semanaId(fechaISO) : null,
                        proveedorCodigo: proveedor.codigo || null,
                        proveedorNombre: proveedor.nombre || 'Sin proveedor',
                        lineas: [],
                        incidencias: []
                    };
                    orden.push(compraId);
                }
                const g = grupos[compraId];

                const productoId = String(codigo).trim();
                const producto = products.find(function(p) { return String(p.id) === productoId; });
                const cruda = {
                    codigo: productoId,
                    articulo: _findColCompras(fila, COLUMNAS_EXCEL_COMPRAS.articulo),
                    uom: _findColCompras(fila, COLUMNAS_EXCEL_COMPRAS.uom),
                    cantidad: _findColCompras(fila, COLUMNAS_EXCEL_COMPRAS.cantidad),
                    precio: _findColCompras(fila, COLUMNAS_EXCEL_COMPRAS.precio),
                    importeLinea: _findColCompras(fila, COLUMNAS_EXCEL_COMPRAS.importeLinea)
                };
                const norm = _normalizarLineaCompra(cruda, producto);
                if (!norm.ok) { g.incidencias.push(norm.incidencia); return; }
                g.lineas.push(norm.linea);
                if (norm.incidencia) g.incidencias.push(norm.incidencia);
            });

            const gruposList = orden.map(function(compraId) {
                const g = grupos[compraId];
                const importe = g.lineas.reduce(function(a, l) { return a + (l.importe || 0); }, 0);
                return {
                    compraId: g.compraId, folio: g.folio, docSap: g.docSap,
                    fecha: g.fecha, semanaId: g.semanaId,
                    proveedorCodigo: g.proveedorCodigo, proveedorNombre: g.proveedorNombre,
                    importe: Math.round(importe * 100) / 100,
                    lineas: g.lineas, totalLineas: g.lineas.length,
                    origen: 'excel', incidencias: g.incidencias,
                    // D-4/sin fecha: si el Excel no trae una fecha reconocible,
                    // no se inventa "hoy" — se marca y se bloquea en la vista previa.
                    fechaInvalida: !g.fecha
                };
            });

            return { grupos: gruposList, fueraDeAlcance: fueraDeAlcance, filasIgnoradas: filasIgnoradas, totalFilas: (filas || []).length };
        }

        // ══════════════════════════════════════════════════════════════════════
        //  v5.27 — DUPLICADOS: detectarlos ANTES de ingresar
        //  ────────────────────────────────────────────────────────────────────
        //  Pedido de Eduardo (12-oct-2026): "no se puede duplicar la misma
        //  compra; detectar en la importación si es duplicado y no permitir
        //  ingresarla si ya está en el sistema".
        //
        //  El id determinista ya impedía escribir dos veces el MISMO id, pero
        //  había un hueco real: si un export trae el Doc SAP y otro no, la
        //  misma entrada recibe dos ids distintos ('sap-27615' y 'folio-3646')
        //  y entraría dos veces. Además, la vista previa no avisaba: el
        //  "ya existía" solo aparecía DESPUÉS de confirmar.
        //
        //  Criterios, en orden (el primero que aplique decide):
        //    · mismo id, activa        → 'activa'    BLOQUEA ("ya ingresada")
        //    · mismo id, cancelada     → 'reingreso' se vuelve a ingresar
        //    · mismo Doc SAP (activa)  → 'activa'    BLOQUEA (otro registro, mismo documento)
        //    · mismo folio + proveedor → 'activa'    BLOQUEA
        //    · repetida en el archivo  → 'archivo'   BLOQUEA (la 2ª aparición)
        //    · mismo proveedor y mismos productos/cantidades que una activa,
        //      con otro folio          → 'contenido' BLOQUEA salvo que se
        //      marque "importar de todos modos" (puede ser un pedido que se
        //      repite igual cada semana: eso solo lo sabe quien importa).
        // ══════════════════════════════════════════════════════════════════════

        function _claveProveedorCompra(c) {
            if (!c) return '';
            if (c.proveedorCodigo) return 'cod:' + String(c.proveedorCodigo).trim().toUpperCase();
            return 'nom:' + String(c.proveedorNombre || 'Sin proveedor').trim().toUpperCase();
        }

        /** Huella del CONTENIDO: productos y cantidades, sin importar el orden de las líneas. */
        function _huellaContenidoCompra(c) {
            if (!c || !Array.isArray(c.lineas) || !c.lineas.length) return '';
            return c.lineas.map(function(l) {
                return String(l.productoId || '') + '=' + (Math.round((Number(l.cantidadInventario) || 0) * 1000) / 1000);
            }).sort().join('|');
        }

        function _folioNorm(f) { return String(f == null ? '' : f).trim().toUpperCase(); }

        /**
         * comprasClasificarDuplicados(grupos, existentes) — capa PURA.
         * Marca cada grupo con `duplicado` = null | { tipo, compraId, folio,
         * docSap, fechaIngreso, proveedor, bloquea } y devuelve el resumen.
         * `existentes`: compras ya en el sistema (memoria + servidor), en
         * cualquier estado. No muta `existentes`.
         */
        function comprasClasificarDuplicados(grupos, existentes) {
            var porId = {}, activas = [];
            (existentes || []).forEach(function(c) {
                if (!c || !c.compraId) return;
                porId[c.compraId] = c;
            });
            Object.keys(porId).forEach(function(k) { if (!compraCancelada(porId[k])) activas.push(porId[k]); });
            var ref = function(tipo, c, bloquea) {
                return { tipo: tipo, compraId: c.compraId, folio: c.folio || '', docSap: c.docSap || null,
                         fechaIngreso: _fechaIngresoDe(c), proveedor: c.proveedorNombre || '', bloquea: bloquea };
            };
            var vistos = [];   // grupos anteriores del mismo archivo
            var r = { activas: 0, reingresos: 0, archivo: 0, contenido: 0 };
            (grupos || []).forEach(function(g) {
                var d = null;
                var mismo = porId[g.compraId];
                if (mismo) {
                    d = compraCancelada(mismo) ? ref('reingreso', mismo, false) : ref('activa', mismo, true);
                }
                if (!d && g.docSap) {
                    var porDoc = activas.find(function(c) { return c.docSap && String(c.docSap).trim() === String(g.docSap).trim(); });
                    if (porDoc) d = ref('activa', porDoc, true);
                }
                if (!d && _folioNorm(g.folio)) {
                    var kp = _claveProveedorCompra(g);
                    var porFolio = activas.find(function(c) {
                        return _folioNorm(c.folio) === _folioNorm(g.folio) && _claveProveedorCompra(c) === kp;
                    });
                    if (porFolio) d = ref('activa', porFolio, true);
                }
                if (!d) {
                    var enArchivo = vistos.find(function(v) {
                        return (g.docSap && v.docSap && String(v.docSap) === String(g.docSap))
                            || (_folioNorm(g.folio) && _folioNorm(v.folio) === _folioNorm(g.folio)
                                && _claveProveedorCompra(v) === _claveProveedorCompra(g));
                    });
                    if (enArchivo) d = { tipo: 'archivo', compraId: enArchivo.compraId, folio: enArchivo.folio || '',
                                         docSap: enArchivo.docSap || null, fechaIngreso: '', proveedor: enArchivo.proveedorNombre || '', bloquea: true };
                }
                if (!d) {
                    var huella = _huellaContenidoCompra(g);
                    if (huella) {
                        var kp2 = _claveProveedorCompra(g);
                        var porContenido = activas.find(function(c) {
                            return c.compraId !== g.compraId && _claveProveedorCompra(c) === kp2 && _huellaContenidoCompra(c) === huella;
                        });
                        if (porContenido) d = ref('contenido', porContenido, !g.importarAunAsi);
                    }
                }
                g.duplicado = d;
                if (d) {
                    if (d.tipo === 'activa') r.activas++;
                    else if (d.tipo === 'reingreso') r.reingresos++;
                    else if (d.tipo === 'archivo') r.archivo++;
                    else if (d.tipo === 'contenido') r.contenido++;
                }
                vistos.push(g);
            });
            return r;
        }

        /**
         * Junta las compras contra las que hay que comparar: las del
         * dispositivo y, del servidor, solo lo necesario — por grupo, su id,
         * su Doc SAP y su folio; y las semanas SAP del archivo (para la huella
         * de contenido). Unas pocas lecturas por importación, nunca la
         * colección entera. Si el servidor no responde, `completa:false`: la
         * confirmación vuelve a verificar antes de escribir.
         */
        async function _comprasExistentesParaDuplicados(grupos) {
            var mapa = {};
            (typeof compras !== 'undefined' && Array.isArray(compras) ? compras : []).forEach(function(c) {
                if (c && c.compraId) mapa[c.compraId] = c;
            });
            var completa = true;
            if (typeof _db === 'undefined' || !_db || (typeof navigator !== 'undefined' && !navigator.onLine)) {
                return { lista: Object.keys(mapa).map(function(k) { return mapa[k]; }), completa: false };
            }
            var col = _db.collection('compras');
            var tareas = [];
            var semanas = {};
            var agregarDoc = function(doc) {
                if (!doc || doc.exists === false) return;
                var d = (typeof doc.data === 'function') ? doc.data() : null;
                if (d && d.compraId) mapa[d.compraId] = d;
            };
            var agregarSnap = function(snap) {
                if (!snap) return;
                if (typeof snap.forEach === 'function') snap.forEach(agregarDoc);
                else agregarDoc(snap);
            };
            var leer = function(p) {
                tareas.push(Promise.resolve(p).then(agregarSnap).catch(function(e) {
                    console.warn('[Compras] Verificación de duplicados incompleta:', e);
                    completa = false;
                }));
            };
            (grupos || []).forEach(function(g) {
                if (g.compraId) leer(col.doc(g.compraId).get());
                if (g.docSap)   leer(col.where('docSap', '==', String(g.docSap)).limit(10).get());
                if (_folioNorm(g.folio)) leer(col.where('folio', '==', String(g.folio)).limit(20).get());
                if (g.semanaId) semanas[g.semanaId] = true;
            });
            Object.keys(semanas).slice(0, 6).forEach(function(w) {
                leer(col.where('semanaId', '==', w).get());
            });
            await Promise.all(tareas);
            return { lista: Object.keys(mapa).map(function(k) { return mapa[k]; }), completa: completa };
        }

        /** Verifica (o re-verifica) una importación pendiente. No pinta. */
        async function comprasVerificarDuplicados(parsed) {
            if (!parsed || !parsed.grupos) return null;
            parsed.verificando = true;
            var ex = await _comprasExistentesParaDuplicados(parsed.grupos);
            var resumen = comprasClasificarDuplicados(parsed.grupos, ex.lista);
            parsed.verificando = false;
            parsed.verificacionCompleta = ex.completa;
            parsed.resumenDuplicados = resumen;
            return resumen;
        }

        // ── Fecha de ingreso (una para todo el archivo) ────────────────────
        /**
         * comprasValidarFechaIngreso(iso, hoyISO) — capa pura.
         * Obligatoria, 'YYYY-MM-DD' real, no futura. Devuelve { ok, error }.
         */
        function comprasValidarFechaIngreso(iso, hoyISO) {
            var s = String(iso || '').trim();
            var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
            if (!m) return { ok: false, error: 'Elige la fecha de ingreso de esta mercancía.' };
            var d = new Date(+m[1], +m[2] - 1, +m[3]);
            if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) {
                return { ok: false, error: 'La fecha de ingreso no es una fecha válida.' };
            }
            if (hoyISO && s > hoyISO) return { ok: false, error: 'La fecha de ingreso no puede ser futura.' };
            return { ok: true, error: null };
        }

        function _comprasHoyISO() {
            return (typeof fechaISOLocal === 'function') ? fechaISOLocal(new Date()) : new Date().toISOString().slice(0, 10);
        }

        // ══════════════════════════════════════════════════════════════════════
        //  v5.65 — FECHA DE INGRESO = FECHA DEL DOCUMENTO, AUTOMÁTICA (pedido de
        //  Eduardo, 30-nov-2026): «al importar, que coloque en automático la
        //  fecha del documento, con opción de modificarla».
        //  ────────────────────────────────────────────────────────────────────
        //  parsed.fechaIngresoModo:
        //    'documento' — (lo que hace la importación al leer el archivo) cada
        //                  entrada usa la fecha de SU documento SAP: un archivo
        //                  puede traer varios documentos de días distintos.
        //    'manual'    — la persona eligió una fecha: se aplica a TODAS las
        //                  entradas del archivo (el comportamiento de v5.27).
        //  Sin el campo (pendientes armados antes de v5.65 o por las pruebas) se
        //  comporta como 'manual': nada cambia para ellos.
        //  Las reglas no cambian: fecha real, nunca futura; una entrada sin fecha
        //  reconocible sigue bloqueada; `fecha` (SAP) y `semanaId` no se tocan.
        // ══════════════════════════════════════════════════════════════════════

        function _comprasModoDocumento(parsed) { return !!parsed && parsed.fechaIngresoModo === 'documento'; }

        /** Fecha de ingreso que se guardará para la entrada `g` del archivo. */
        function comprasFechaIngresoGrupo(parsed, g) {
            if (_comprasModoDocumento(parsed)) return (g && g.fecha) || '';
            return (parsed && parsed.fechaIngreso) || '';
        }

        /** Fechas de documento distintas de las entradas con fecha válida, ordenadas. */
        function comprasFechasDocumento(parsed) {
            var vistas = {};
            (parsed && parsed.grupos ? parsed.grupos : []).forEach(function(g) {
                if (g && !g.fechaInvalida && g.fecha) vistas[g.fecha] = true;
            });
            return Object.keys(vistas).sort();
        }

        /** Pone la importación en modo «fecha del documento». */
        function comprasAplicarFechaDocumento(parsed) {
            if (!parsed) return parsed;
            var f = comprasFechasDocumento(parsed);
            parsed.fechaIngresoModo = 'documento';
            // Con una sola fecha, el campo la muestra; con varias, cada tarjeta muestra la suya.
            parsed.fechaIngreso = f.length === 1 ? f[0] : '';
            return parsed;
        }

        /**
         * Valida las fechas de ingreso de lo que se va a importar.
         * Modo 'documento': la de cada entrada importable. Si no: la única elegida.
         */
        function comprasValidarFechasImportacion(parsed, hoyISO) {
            if (!_comprasModoDocumento(parsed)) return comprasValidarFechaIngreso(parsed && parsed.fechaIngreso, hoyISO);
            var malas = _comprasGruposImportables(parsed).filter(function(g) {
                return !comprasValidarFechaIngreso(g.fecha, hoyISO).ok;
            });
            if (!malas.length) return { ok: true, error: null };
            return { ok: false, error: malas.length === 1
                ? 'El documento ' + (malas[0].docSap || malas[0].folio || '') + ' tiene fecha futura o inválida: elige la fecha de ingreso.'
                : malas.length + ' documentos tienen fecha futura o inválida: elige la fecha de ingreso.' };
        }

        function comprasCambiarFechaIngreso(valor) {
            if (!_comprasImportPendiente) return;
            var v = String(valor || '').trim();
            // v5.65 — borrar el campo regresa a la fecha de cada documento.
            if (!v && _comprasImportPendiente.fechaIngresoModo) { comprasAplicarFechaDocumento(_comprasImportPendiente); renderTab(); return; }
            if (_comprasImportPendiente.fechaIngresoModo) _comprasImportPendiente.fechaIngresoModo = 'manual';
            _comprasImportPendiente.fechaIngreso = v;
            renderTab();
        }

        function comprasFechaIngresoHoy() { comprasCambiarFechaIngreso(_comprasHoyISO()); }

        /** v5.65 — botón «Fecha del documento»: vuelve a la fecha automática. */
        function comprasFechaIngresoDocumento() {
            if (!_comprasImportPendiente) return;
            comprasAplicarFechaDocumento(_comprasImportPendiente);
            renderTab();
        }

        function comprasAlternarImportarAunAsi(compraId, valor) {
            if (!_comprasImportPendiente) return;
            var g = _comprasImportPendiente.grupos.find(function(x) { return x.compraId === compraId; });
            if (!g) return;
            g.importarAunAsi = !!valor;
            if (g.duplicado && g.duplicado.tipo === 'contenido') g.duplicado.bloquea = !g.importarAunAsi;
            renderTab();
        }

        /** Grupos que SÍ se guardarían ahora mismo. */
        function _comprasGruposImportables(parsed) {
            return (parsed && parsed.grupos ? parsed.grupos : []).filter(function(g) {
                return !g.fechaInvalida && !g.excluida && !(g.duplicado && g.duplicado.bloquea);
            });
        }

        // ══════════════════════════════════════════════════════════════════════
        //  VISTA PREVIA E INCIDENCIAS (D-4)
        // ══════════════════════════════════════════════════════════════════════

        /** Texto de una marca de duplicado, para la tarjeta y para el resultado. */
        function _comprasTextoDuplicado(d) {
            if (!d) return '';
            var ref = (d.folio ? 'folio ' + d.folio : '') + (d.docSap ? (d.folio ? ' · ' : '') + 'Doc SAP ' + d.docSap : '');
            if (d.tipo === 'activa') {
                return 'Ya está ingresada' + (ref ? ' (' + ref + ')' : '')
                     + (d.fechaIngreso ? ', ingreso del ' + _fechaLarga(d.fechaIngreso) : '') + ' — no se importará';
            }
            if (d.tipo === 'reingreso') return 'Esta entrada se canceló antes: se volverá a ingresar con los datos de este archivo';
            if (d.tipo === 'archivo')   return 'Repetida dentro de este archivo' + (ref ? ' (' + ref + ')' : '') + ' — se importa una sola vez';
            if (d.tipo === 'contenido') {
                return 'Posible duplicado: mismo proveedor, mismos productos y cantidades que ' + (ref || 'otra entrada')
                     + (d.fechaIngreso ? ' del ' + _fechaLarga(d.fechaIngreso) : '');
            }
            return '';
        }

        function renderVistaPreviaCompras(parsed) {
            if (!parsed || !parsed.grupos || parsed.grupos.length === 0) {
                return '<div style="text-align:center;padding:32px 18px;background:var(--surface);'
                     + 'border:1px solid var(--border-mid);border-radius:12px">'
                     + '<div style="font-weight:600;margin-bottom:6px">No hay ninguna entrada para la barra en este archivo</div>'
                     + '<div style="color:var(--txt-secondary);font-size:.86rem">'
                     + (parsed && parsed.fueraDeAlcance
                         ? parsed.fueraDeAlcance + ' fila(s) eran de otro almacén (cocina, cava o desechables).'
                         : 'Revisa que el archivo sea la exportación de "Entrada de mercancía".')
                     + '</div></div>'
                     + '<div style="margin-top:14px"><button type="button" onclick="cancelarImportacionCompras()" '
                     + 'style="padding:0 15px;min-height:44px;border-radius:var(--r-md);background:var(--surface);'
                     + 'border:1px solid var(--border-mid);color:var(--txt-primary);cursor:pointer">Cerrar</button></div>';
            }

            var totalIncidencias = parsed.grupos.reduce(function(a, g) { return a + g.incidencias.length; }, 0);
            var conFechaInvalida = parsed.grupos.filter(function(g) { return g.fechaInvalida; }).length;
            var hoy = _comprasHoyISO();
            var valFecha = comprasValidarFechasImportacion(parsed, hoy);
            var modoDoc = _comprasModoDocumento(parsed);
            var fechasDoc = comprasFechasDocumento(parsed);
            var importables = _comprasGruposImportables(parsed);
            var bloqueadas = parsed.grupos.filter(function(g) { return g.duplicado && g.duplicado.bloquea; }).length;

            var html = UI.cabecera('Importar archivo', 'Paso 2 de 3: revisa las entradas. No se guarda nada hasta que confirmes.',
                                   { volver: 'cancelarImportacionCompras()', volverEtiqueta: 'Cancelar y volver a Compras' })
                      + '<div style="margin-bottom:14px">'
                      + '<div style="color:var(--txt-secondary);font-size:.86rem;line-height:1.5">'
                      + parsed.grupos.length + ' entrada(s) para la barra'
                      + (parsed.archivosOrigen && parsed.archivosOrigen.length > 1 ? ' en ' + parsed.archivosOrigen.length + ' archivos' : '')
                      + (parsed.fueraDeAlcance ? ' · ' + parsed.fueraDeAlcance + ' fila(s) de otro almacén (descartadas)' : '')
                      + (totalIncidencias ? ' · <b style="color:var(--warn)">' + totalIncidencias + ' incidencia(s)</b>' : '')
                      + '</div></div>';

            // ── v5.27 — Fecha de ingreso: obligatoria ──
            // v5.65 — se llena sola con la fecha del documento; se puede cambiar.
            var ayudaFi;
            if (modoDoc && fechasDoc.length > 1) {
                ayudaFi = 'Automática: cada entrada usa la fecha de <b>su documento</b> (' + fechasDoc.length + ' fechas distintas; la ves en cada tarjeta). '
                        + 'Si eliges una fecha aquí, se aplica a todas las entradas.';
            } else if (modoDoc && fechasDoc.length === 1) {
                ayudaFi = 'Automática: se tomó la <b>fecha del documento</b>. Cámbiala si la mercancía entró otro día; se aplica a todas las entradas.';
            } else if (parsed.fechaIngresoModo === 'manual') {
                ayudaFi = 'Fecha elegida a mano: se aplica a todas las entradas de este archivo.';
            } else {
                ayudaFi = 'Día en que la mercancía entró a la barra; se aplica a todas las entradas de este archivo.';
            }
            ayudaFi += ' Es informativa: la semana y el Total siguen usando la fecha del documento de SAP.';
            html += '<div class="cp-fi' + (valFecha.ok ? ' cp-fi--ok' : '') + '">'
                  + '<label class="cp-fi__etq" for="cp-fecha-ingreso"><i class="fa-solid fa-calendar-check" aria-hidden="true"></i> '
                  + 'Fecha de ingreso <span class="cp-fi__req">' + (modoDoc ? 'del documento' : 'obligatoria') + '</span></label>'
                  + '<div class="cp-fi__fila">'
                  + '<input id="cp-fecha-ingreso" class="cp-fi__input" type="date" max="' + escapeHtml(hoy) + '"' + (modoDoc ? '' : ' required')
                  + ' value="' + escapeHtml(parsed.fechaIngreso || '') + '" onchange="comprasCambiarFechaIngreso(this.value)"'
                  + ' aria-describedby="cp-fi-ayuda">'
                  + '<button type="button" class="cp-fi__hoy" onclick="comprasFechaIngresoHoy()">Hoy</button>'
                  + (parsed.fechaIngresoModo === 'manual' && fechasDoc.length
                      ? '<button type="button" class="cp-fi__hoy cp-fi__doc" onclick="comprasFechaIngresoDocumento()">Fecha del documento</button>' : '')
                  + '</div>'
                  + '<div class="cp-fi__ayuda" id="cp-fi-ayuda">' + ayudaFi + '</div>'
                  + (!valFecha.ok && (parsed.fechaIngreso || modoDoc) ? '<div class="cp-fi__error" role="alert">' + escapeHtml(valFecha.error) + '</div>' : '')
                  + '</div>';

            // ── v5.27 — Duplicados ────────────────────────────────────────────
            if (parsed.verificando) {
                html += '<div class="cp-aviso cp-aviso--info" role="status"><i class="fa-solid fa-hourglass" aria-hidden="true"></i> '
                      + 'Verificando contra lo que ya está ingresado…</div>';
            } else if (parsed.verificacionCompleta === false) {
                html += '<div class="cp-aviso cp-aviso--warn" role="status"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> '
                      + 'No se pudo verificar contra el servidor (sin conexión o sin el permiso "Ver compras"). '
                      + 'No se puede importar hasta poder comprobar que no hay duplicados.</div>';
            }
            if (bloqueadas) {
                html += '<div class="cp-aviso cp-aviso--peligro" role="status"><i class="fa-solid fa-ban" aria-hidden="true"></i> '
                      + bloqueadas + ' entrada(s) ya están en el sistema o repetidas: no se importarán.</div>';
            }

            html += '<div style="padding:10px 12px;margin-bottom:14px;border-radius:10px;'
                  + 'background:var(--warn-dim);border:1px solid var(--warn-dim);'
                  + 'color:var(--warn);font-size:.82rem;line-height:1.5">'
                  + '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> El costo que trae este archivo es precio de <b>lista</b>, sin descuento ni IVA — '
                  + 'no es necesariamente el monto que se pagó. Se importa así, tal cual lo declara SAP, '
                  + 'y el catálogo NO se actualiza automáticamente con él.</div>';

            if (conFechaInvalida > 0) {
                html += '<div style="padding:10px 12px;margin-bottom:14px;border-radius:10px;'
                      + 'background:var(--danger-dim);border:1px solid var(--danger-dim);color:var(--danger);font-size:.82rem">'
                      + '<i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> ' + conFechaInvalida + ' entrada(s) no tienen una fecha reconocible y no se pueden guardar '
                      + '(no se les puede asignar semana). Corrige el archivo y vuelve a intentar.</div>';
            }

            parsed.grupos.forEach(function(g) {
                var diferencias = _diferenciasDeCosto(g);
                var d = g.duplicado;
                var bloq = !!(d && d.bloquea);
                html += '<div class="cp-prev' + (bloq ? ' cp-prev--bloqueada' : '') + (g.excluida ? ' cp-prev--excluida' : '') + '" style="background:var(--surface);border:1px solid var(--border-mid);'
                      + 'border-radius:12px;padding:14px 16px;margin-bottom:10px' + (g.excluida ? ';opacity:.55' : '') + '">'
                      + (!bloq && !g.fechaInvalida
                          ? '<label class="cp-prev__sel" style="display:flex;align-items:center;gap:8px;margin-bottom:8px;font-size:.84rem;cursor:pointer">'
                            + '<input type="checkbox" data-compra-id="' + escapeHtml(g.compraId) + '"' + (g.excluida ? '' : ' checked')
                            + ' onchange="comprasAlternarIncluirEntrada(this.getAttribute(\'data-compra-id\'), this.checked)"> '
                            + (g.excluida ? 'No se importará (marca para incluirla)' : 'Se importará') + '</label>' : '')
                      + (g.archivo ? '<div style="color:var(--txt-secondary);font-size:.76rem;margin-bottom:4px"><i class="fa-solid fa-file-excel" aria-hidden="true"></i> '
                          + escapeHtml(g.archivo) + '</div>' : '')
                      + '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:baseline">'
                      + '<span style="font-weight:700">' + escapeHtml(g.proveedorNombre)
                      + (g.proveedorCodigo ? ' <span style="color:var(--txt-secondary);font-weight:400;font-size:.82rem">('
                        + escapeHtml(g.proveedorCodigo) + ')</span>' : '') + '</span>'
                      + '<span style="color:var(--txt-secondary);font-size:.84rem">'
                      + escapeHtml(g.fechaInvalida ? 'sin fecha válida' : 'Doc. SAP: ' + _fechaLarga(g.fecha)) + '</span></div>'
                      + '<div style="color:var(--txt-secondary);font-size:.82rem;margin-top:5px">'
                      + 'Folio ' + escapeHtml(g.folio || '—') + (g.docSap ? ' · Doc SAP ' + escapeHtml(g.docSap) : '')
                      + (!g.fechaInvalida && comprasFechaIngresoGrupo(parsed, g)
                          ? ' · <span class="cp-prev__ingreso">Ingreso: <b>' + escapeHtml(_fechaLarga(comprasFechaIngresoGrupo(parsed, g))) + '</b></span>' : '')
                      + '</div>'
                      + '<div style="margin-top:7px;font-size:.9rem">'
                      + '<b>' + g.totalLineas + '</b> línea' + (g.totalLineas === 1 ? '' : 's')
                      + ' · <b>' + _dineroMX(g.importe) + '</b> (precio de lista)</div>';

                if (d) {
                    var tono = d.tipo === 'reingreso' ? 'info' : (bloq ? 'bloq' : 'warn');
                    var icono = d.tipo === 'reingreso' ? 'fa-rotate-left' : (bloq ? 'fa-ban' : 'fa-triangle-exclamation');
                    html += '<div class="cp-dup cp-dup--' + tono + '"><i class="fa-solid ' + icono + '" aria-hidden="true"></i> '
                          + escapeHtml(_comprasTextoDuplicado(d)) + '</div>';
                    if (d.tipo === 'contenido') {
                        html += '<label class="cp-dup__opcion"><input type="checkbox" data-compra-id="' + escapeHtml(g.compraId) + '"'
                              + (g.importarAunAsi ? ' checked' : '')
                              + ' onchange="comprasAlternarImportarAunAsi(this.getAttribute(\'data-compra-id\'), this.checked)"> '
                              + 'Importar de todos modos (es otra entrega)</label>';
                    }
                }

                // v5.74 — líneas fuera del catálogo: se clasifican aquí (Gasto u Otros). No suman al inventario.
                var fuera = _comprasLineasFueraCatalogo(g);
                if (fuera.length && !bloq) {
                    html += '<div class="cp-nc"><div class="cp-nc__cab"><b>' + fuera.length + ' línea' + (fuera.length === 1 ? '' : 's') + ' fuera del catálogo</b>'
                          + '<span>no suma' + (fuera.length === 1 ? '' : 'n') + ' al inventario · clasifica:</span>'
                          + '<span class="cp-nc__todas"><button type="button" onclick="comprasClasificarGrupo(\'' + jsArg(g.compraId) + '\',\'gasto\')">Todas Gasto</button>'
                          + '<button type="button" onclick="comprasClasificarGrupo(\'' + jsArg(g.compraId) + '\',\'otros\')">Todas Otros</button></span></div>';
                    fuera.forEach(function(x) {
                        var gas = x.l.clasificacion === 'gasto';
                        html += '<div class="cp-nc__fila"><span class="cp-nc__txt">' + escapeHtml(x.l.descripcionSap || x.l.productoId || '—')
                              + '<small>' + escapeHtml(String(x.l.productoId || '')) + ' · ' + escapeHtml(_dineroMX(x.l.importe)) + '</small></span>'
                              + '<span class="fvs-tabs cp-nc__seg" role="group" aria-label="Clasificación de ' + escapeHtml(x.l.descripcionSap || x.l.productoId || 'la línea') + '">'
                              + '<button type="button" class="fvs-tab' + (gas ? ' fvs-tab--on' : '') + '" aria-pressed="' + gas + '" onclick="comprasClasificarLinea(\'' + jsArg(g.compraId) + '\',' + x.i + ',\'gasto\')">Gasto</button>'
                              + '<button type="button" class="fvs-tab' + (gas ? '' : ' fvs-tab--on') + '" aria-pressed="' + !gas + '" onclick="comprasClasificarLinea(\'' + jsArg(g.compraId) + '\',' + x.i + ',\'otros\')">Otros</button></span></div>';
                    });
                    html += '</div>';
                }

                if (g.incidencias.length) {
                    html += '<div style="margin-top:8px;font-size:.8rem;color:var(--warn)">'
                          + '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ' + g.incidencias.length + ' incidencia(s) — '
                          + '<button type="button" onclick="_comprasVerIncidenciasGrupo(\'' + jsArg(g.compraId) + '\')" '
                          + 'style="color:var(--warn);text-decoration:underline;background:none;border:0;padding:0;font:inherit;cursor:pointer">ver detalle</button></div>';
                }
                if (diferencias.length) {
                    html += '<div style="margin-top:6px;font-size:.8rem;color:var(--txt-secondary)">'
                          + '<i class="fa-solid fa-coins" aria-hidden="true"></i> ' + diferencias.length + ' producto(s) con costo distinto al del catálogo (≥1%)</div>';
                }
                html += '</div>';
            });

            var motivoNo = !valFecha.ok ? 'Elige la fecha de ingreso para continuar.'
                         : parsed.verificando ? 'Esperando la verificación de duplicados…'
                         : parsed.verificacionCompleta === false ? 'Sin verificación de duplicados no se importa.'
                         : !importables.length ? 'No queda ninguna entrada nueva que importar.' : '';
            var puede = !motivoNo;
            // Acciones fijas abajo (siempre a la vista, aunque la lista sea larga) y en el mismo
            // orden que en toda la app: Cancelar a la izquierda, la acción principal a la derecha.
            html += '<div class="pg-fija" style="margin-top:16px">';
            if (motivoNo) html += '<p style="margin:0 0 8px;font-size:.8rem;color:var(--txt-secondary)">' + escapeHtml(motivoNo) + '</p>';
            html += '<div style="display:flex;gap:8px">';
            html += '<button type="button" onclick="cancelarImportacionCompras()" '
                  + 'style="flex:1;padding:0 15px;min-height:48px;border-radius:var(--r-md);background:var(--surface);'
                  + 'border:1px solid var(--border-mid);color:var(--txt-primary);cursor:pointer">Cancelar</button>';
            html += '<button type="button" onclick="confirmarImportacionCompras()"' + (puede ? '' : ' disabled aria-disabled="true"')
                  + ' style="flex:1.6;padding:0 15px;min-height:48px;border-radius:var(--r-md);background:var(--ok-dim);'
                  + 'border:1px solid var(--ok-dim);color:var(--ok);font-weight:600;cursor:' + (puede ? 'pointer' : 'not-allowed') + ';'
                  + (puede ? '' : 'opacity:.5;') + '">'
                  + 'Confirmar e importar' + (importables.length ? ' (' + importables.length + ')' : '') + '</button>';
            html += '</div></div>';
            return html;
        }

        function renderIncidenciasImportacion(resultado) {
            if (!resultado) return '';
            var duplicadas = resultado.duplicadas || [];
            var html = '<div style="margin-bottom:14px">'
                     + '<div style="font-weight:700;font-size:1.05rem;margin-bottom:4px">Resultado de la importación</div>'
                     + '<div style="color:var(--txt-secondary);font-size:.86rem">'
                     + resultado.creadas + ' entrada(s) guardada(s)'
                     + (resultado.reingresadas ? ' · ' + resultado.reingresadas + ' reingresada(s) (estaban canceladas)' : '')
                     + (resultado.yaExistian ? ' · ' + resultado.yaExistian + ' ya existía(n) (sin duplicar)' : '')
                     + (duplicadas.length ? ' · <b style="color:var(--danger)">' + duplicadas.length + ' duplicada(s) no importada(s)</b>' : '')
                     + (resultado.fallidas.length ? ' · <b style="color:var(--danger)">' + resultado.fallidas.length + ' no se pudieron guardar</b>' : '')
                     + (resultado.fechaIngreso ? '<br>Fecha de ingreso: <b>' + escapeHtml(_fechaLarga(resultado.fechaIngreso)) + '</b>'
                        + (resultado.fechaIngresoModo === 'documento' ? ' (la del documento)' : '')
                        : (resultado.fechaIngresoModo === 'documento' ? '<br>Fecha de ingreso: <b>la de cada documento</b>' : ''))
                     + '</div></div>';

            if (duplicadas.length) {
                html += '<div style="padding:10px 12px;margin-bottom:14px;border-radius:10px;'
                      + 'background:var(--danger-dim);border:1px solid var(--danger-dim);color:var(--danger);font-size:.84rem">';
                duplicadas.forEach(function(f) {
                    html += '<div style="margin-bottom:4px">Folio ' + escapeHtml(f.folio || f.compraId) + ': ' + escapeHtml(f.motivo) + '</div>';
                });
                html += '</div>';
            }

            if (resultado.fallidas.length) {
                html += '<div style="padding:10px 12px;margin-bottom:14px;border-radius:10px;'
                      + 'background:var(--danger-dim);border:1px solid var(--danger-dim);color:var(--danger);font-size:.84rem">';
                resultado.fallidas.forEach(function(f) {
                    html += '<div style="margin-bottom:4px">Folio ' + escapeHtml(f.folio || f.compraId) + ': ' + escapeHtml(f.motivo) + '</div>';
                });
                html += '</div>';
            }

            var todasIncidencias = [];
            (resultado.grupos || []).forEach(function(g) {
                (g.incidencias || []).forEach(function(inc) {
                    todasIncidencias.push(Object.assign({ folio: g.folio, proveedor: g.proveedorNombre }, inc));
                });
            });
            if (todasIncidencias.length) {
                html += '<div style="font-weight:600;margin-bottom:8px">Incidencias (' + todasIncidencias.length + ')</div>';
                todasIncidencias.forEach(function(inc) {
                    html += '<div style="background:var(--surface);border:1px solid var(--border-mid);'
                          + 'border-radius:10px;padding:10px 12px;margin-bottom:8px;font-size:.84rem">'
                          + '<div style="color:var(--txt-secondary);font-size:.76rem;margin-bottom:2px">'
                          + 'Folio ' + escapeHtml(inc.folio) + ' · ' + escapeHtml(inc.proveedor) + '</div>'
                          + escapeHtml(inc.detalle) + '</div>';
                });
            } else {
                html += '<div style="color:var(--txt-secondary);font-size:.86rem">Sin incidencias.</div>';
            }

            html += '<div style="margin-top:16px"><button type="button" onclick="cerrarResultadoImportacionCompras()" '
                  + 'style="padding:0 15px;min-height:44px;border-radius:var(--r-md);background:var(--surface);'
                  + 'border:1px solid var(--border-mid);color:var(--txt-primary);cursor:pointer">Aceptar</button></div>';
            return html;
        }

        // ══════════════════════════════════════════════════════════════════════
        //  ORQUESTACIÓN DE LA PANTALLA (estado de importación + acciones)
        // ══════════════════════════════════════════════════════════════════════

        function comprasImportarExcel() {
            if (!hasPermission('purchases.import')) {
                showNotification('⚠️ No tienes permiso para importar compras');
                return;
            }
            const input = document.getElementById('fileInputCompras');
            if (input) input.click();
        }

        function handleFileImportCompras(event) {
            const files = Array.prototype.slice.call(event.target.files || []);
            if (!files.length) return;
            if (!hasPermission('purchases.import')) {
                showNotification('⚠️ No tienes permiso para importar compras');
                event.target.value = '';
                return;
            }
            event.target.value = '';
            comprasPrevisualizarArchivos(files, false);
        }

        // ══════════════════════════════════════════════════════════════════════
        //  v5.86 — VARIOS ARCHIVOS A LA VEZ + CARPETA DE INFORMES
        //  (pedido de Eduardo, 20-dic-2026): cada documento descargado del portal
        //  se puede previsualizar e importar desde una carpeta. Es el MISMO flujo
        //  de siempre (_parsearExcelCompras → fecha del documento → verificación
        //  de duplicados → confirmar): solo cambia que entran varios archivos y
        //  cada entrada se puede desmarcar.
        // ══════════════════════════════════════════════════════════════════════

        /** Lee un File de Excel y devuelve sus filas (hoja 1). Lanza Error con texto para la persona. */
        async function _comprasFilasDeArchivo(file) {
            let data;
            try { data = new Uint8Array(await file.arrayBuffer()); }
            catch (e) { showNotification('❌ Error leyendo el archivo'); throw new Error('no se pudo leer'); }
            const wb = XLSX.read(data, { type: 'array' });
            if (!wb.SheetNames || !wb.SheetNames.length) throw new Error('no contiene hojas válidas');
            const sheet = wb.Sheets[wb.SheetNames[0]];
            if (!sheet) throw new Error('la primera hoja está vacía');
            const filas = XLSX.utils.sheet_to_json(sheet);
            if (!filas || !filas.length) throw new Error('no contiene datos');
            return filas;
        }

        /**
         * Capa pura: junta los resultados de _parsearExcelCompras de varios archivos.
         * `partes` = [{ nombre, clave, parsed }]. Cada entrada recuerda su archivo.
         * Una entrada que aparece en dos archivos queda como «repetida» en la
         * verificación de duplicados (regla 'archivo' de v5.27).
         */
        function comprasFusionarParseos(partes) {
            var out = { grupos: [], fueraDeAlcance: 0, filasIgnoradas: 0, totalFilas: 0, archivosOrigen: [] };
            (partes || []).forEach(function(p) {
                var q = p.parsed || { grupos: [] };
                (q.grupos || []).forEach(function(g) { g.archivo = p.nombre; g.archivoClave = p.clave || p.nombre; out.grupos.push(g); });
                out.fueraDeAlcance += q.fueraDeAlcance || 0;
                out.filasIgnoradas += q.filasIgnoradas || 0;
                out.totalFilas += q.totalFilas || 0;
                out.archivosOrigen.push({ nombre: p.nombre, clave: p.clave || p.nombre, entradas: (q.grupos || []).map(function(g) { return g.compraId; }) });
            });
            return out;
        }

        /** Lee uno o varios archivos y abre la vista previa de todas sus entradas. */
        async function comprasPrevisualizarArchivos(files, desdeCarpeta) {
            if (typeof XLSX === 'undefined') { showNotification('⏳ Cargando librería Excel… intenta en unos segundos'); return; }
            showNotification('⏳ Leyendo ' + (files.length === 1 ? files[0].name : files.length + ' archivos') + '…');
            const partes = [], errores = [];
            for (const f of files) {
                try {
                    const filas = await _comprasFilasDeArchivo(f);
                    partes.push({ nombre: f.name, clave: _comprasClaveArchivo(f), parsed: _parsearExcelCompras(filas) });
                } catch (err) {
                    console.error('[Compras] Error leyendo ' + f.name + ':', err);
                    errores.push(f.name + ' (' + (err && err.message ? err.message : 'no se pudo leer') + ')');
                }
            }
            if (!partes.length) {
                showNotification('❌ No se pudo leer: ' + errores.join(', ') + ' — revisa que sea la exportación de "Entrada de mercancía"');
                return;
            }
            if (errores.length) showNotification('⚠️ No se leyó: ' + errores.join(', '));
            const parsed = comprasFusionarParseos(partes);
            parsed.desdeCarpeta = !!desdeCarpeta;
            // v5.65 — la fecha de ingreso se llena SOLA con la fecha del documento.
            comprasAplicarFechaDocumento(parsed);
            _comprasClasificacionInicial(parsed);   // v5.74
            parsed.verificando = true;
            _comprasImportPendiente = parsed;
            comprasImportView = 'vista_previa';
            renderTab();
            comprasVerificarDuplicados(parsed).then(function() {
                if (_comprasImportPendiente === parsed) renderTab();
            }).catch(function(err) {
                console.warn('[Compras] Verificación de duplicados falló:', err);
                parsed.verificando = false;
                parsed.verificacionCompleta = false;
                if (_comprasImportPendiente === parsed) renderTab();
            });
        }

        /** Incluir / quitar una entrada de lo que se va a importar (v5.86). */
        function comprasAlternarIncluirEntrada(compraId, incluir) {
            if (!_comprasImportPendiente) return;
            var g = _comprasImportPendiente.grupos.find(function(x) { return x.compraId === compraId; });
            if (!g) return;
            g.excluida = !incluir;
            renderTab();
        }

        // ── Carpeta de informes (File System Access API: Chrome/Edge de escritorio) ──
        var _comprasCarpeta = null;   // { nombre, dir, archivos:[{file,nombre,clave,hecho,sel}], verHechos, error }
        var _COMPRAS_HECHOS_LS = 'bi_compras_carpeta_hechos';

        function _comprasClaveArchivo(f) { return [f.name, f.size, f.lastModified].join('|'); }

        function _comprasHechosLeer() {
            try { var v = JSON.parse(localStorage.getItem(_COMPRAS_HECHOS_LS) || '{}'); return v && typeof v === 'object' ? v : {}; }
            catch (e) { return {}; }
        }
        function _comprasHechosGuardar(h) {
            try {
                var ks = Object.keys(h);
                if (ks.length > 300) ks.sort(function(a, b) { return h[a] - h[b]; }).slice(0, ks.length - 300).forEach(function(k) { delete h[k]; });
                localStorage.setItem(_COMPRAS_HECHOS_LS, JSON.stringify(h));
            } catch (e) { /* sin espacio: solo se pierde el recordatorio, no datos */ }
        }

        /** Tras guardar: un archivo queda «hecho» si TODAS sus entradas se guardaron o ya estaban ingresadas. */
        function _comprasCarpetaMarcarHechos(parsed) {
            if (!parsed || !parsed.desdeCarpeta || !parsed.archivosOrigen) return;
            var h = _comprasHechosLeer(), ahora = Date.now(), cambio = false;
            parsed.archivosOrigen.forEach(function(a) {
                var ok = a.entradas.every(function(id) {
                    var g = parsed.grupos.find(function(x) { return x.compraId === id && x.archivoClave === a.clave; })
                         || parsed.grupos.find(function(x) { return x.compraId === id; });
                    if (!g) return true;
                    return !!g.guardada || !!(g.duplicado && (g.duplicado.tipo === 'activa'));
                });
                if (ok) { h[a.clave] = ahora; cambio = true; }
            });
            if (cambio) _comprasHechosGuardar(h);
            if (_comprasCarpeta) (_comprasCarpeta.archivos || []).forEach(function(x) { if (h[x.clave]) { x.hecho = true; x.sel = false; } });
        }

        function _comprasCarpetaSoportada() { return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'; }

        // El permiso de la carpeta se guarda en su propia base: no toca BarInventoryDB.
        function _comprasCarpetaIDB() {
            return new Promise(function(res, rej) {
                var r = indexedDB.open('BarInventoryCarpetas', 1);
                r.onupgradeneeded = function() { r.result.createObjectStore('handles'); };
                r.onsuccess = function() { res(r.result); };
                r.onerror = function() { rej(r.error); };
            });
        }
        async function _comprasCarpetaHandleLeer() {
            try {
                var db = await _comprasCarpetaIDB();
                return await new Promise(function(res) {
                    var q = db.transaction('handles').objectStore('handles').get('comprasInformes');
                    q.onsuccess = function() { res(q.result || null); };
                    q.onerror = function() { res(null); };
                });
            } catch (e) { return null; }
        }
        async function _comprasCarpetaHandleGuardar(dir) {
            try {
                var db = await _comprasCarpetaIDB();
                await new Promise(function(res) {
                    var t = db.transaction('handles', 'readwrite');
                    t.objectStore('handles').put(dir, 'comprasInformes');
                    t.oncomplete = res; t.onerror = res;
                });
            } catch (e) { /* sin recordar: se vuelve a elegir la carpeta */ }
        }

        /** Capa pura: ¿este nombre es un Excel de entrada que vale la pena listar? */
        function comprasEsArchivoExcelCarpeta(nombre) {
            var n = String(nombre || '');
            return /\.xlsx?$/i.test(n) && n.charAt(0) !== '~' && n.charAt(0) !== '.';
        }

        async function comprasAbrirCarpeta(cambiar) {
            if (!hasPermission('purchases.import')) { showNotification('⚠️ No tienes permiso para importar compras'); return; }
            if (!_comprasCarpetaSoportada()) {
                showNotification('Este navegador no puede leer carpetas: usa «Importar archivo» y elige varios a la vez');
                return;
            }
            try {
                var dir = cambiar ? null : await _comprasCarpetaHandleLeer();
                if (dir) {
                    var perm = await dir.queryPermission({ mode: 'read' });
                    if (perm !== 'granted') perm = await dir.requestPermission({ mode: 'read' });
                    if (perm !== 'granted') dir = null;
                }
                if (!dir) {
                    dir = await window.showDirectoryPicker({ id: 'compras-informes', mode: 'read' });
                    await _comprasCarpetaHandleGuardar(dir);
                }
                _comprasCarpeta = { nombre: dir.name, dir: dir, archivos: [], verHechos: false, error: '' };
                comprasImportView = 'carpeta';
                renderTab();
                await comprasCarpetaActualizar();
            } catch (err) {
                if (err && err.name === 'AbortError') return;   // la persona cerró el selector
                console.warn('[Compras] Carpeta:', err);
                showNotification('❌ No se pudo abrir la carpeta');
            }
        }

        async function comprasCarpetaActualizar() {
            var c = _comprasCarpeta;
            if (!c || !c.dir) return;
            try {
                var hechos = _comprasHechosLeer(), lista = [];
                for await (const entrada of c.dir.values()) {
                    if (entrada.kind !== 'file' || !comprasEsArchivoExcelCarpeta(entrada.name)) continue;
                    var f = await entrada.getFile();
                    var clave = _comprasClaveArchivo(f);
                    var hecho = !!hechos[clave];
                    lista.push({ file: f, nombre: f.name, clave: clave, mtime: f.lastModified, size: f.size, hecho: hecho, sel: !hecho });
                }
                lista.sort(function(a, b) { return b.mtime - a.mtime || (a.nombre < b.nombre ? -1 : 1); });
                c.archivos = lista;
                c.error = '';
            } catch (err) {
                console.warn('[Compras] Leyendo la carpeta:', err);
                c.error = 'No se pudo leer la carpeta. Elige «Cambiar carpeta» o vuelve a dar permiso.';
            }
            if (comprasImportView === 'carpeta') renderTab();
        }

        function comprasCarpetaAlternar(i, v) {
            var a = _comprasCarpeta && _comprasCarpeta.archivos[i];
            if (a) { a.sel = !!v; renderTab(); }
        }
        function comprasCarpetaVerHechos(v) { if (_comprasCarpeta) { _comprasCarpeta.verHechos = !!v; renderTab(); } }
        function comprasCarpetaSalir() { _comprasCarpeta = null; comprasImportView = 'lista'; renderTab(); }

        function comprasCarpetaPrevisualizar(i) {
            var c = _comprasCarpeta;
            if (!c) return;
            var files = (i === undefined || i === null)
                ? c.archivos.filter(function(a) { return a.sel; }).map(function(a) { return a.file; })
                : (c.archivos[i] ? [c.archivos[i].file] : []);
            if (!files.length) { showNotification('Marca al menos un archivo'); return; }
            comprasPrevisualizarArchivos(files, true);
        }

        function renderComprasCarpeta() {
            var c = _comprasCarpeta;
            var html = UI.cabecera('Carpeta de informes', 'Elige qué documentos del portal revisar e importar. No se guarda nada hasta confirmar.',
                                   { volver: 'comprasCarpetaSalir()', volverEtiqueta: 'Volver a Compras' });
            html += '<div style="color:var(--txt-secondary);font-size:.84rem;margin-bottom:10px"><i class="fa-solid fa-folder-open" aria-hidden="true"></i> '
                  + escapeHtml(c.nombre) + '</div>'
                  + '<div class="pg-acc cp-acciones" role="group" aria-label="Carpeta">'
                  + '<button type="button" class="bt bt--secundario" onclick="comprasCarpetaActualizar()"><i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i> Actualizar</button>'
                  + '<button type="button" class="bt bt--secundario" onclick="comprasAbrirCarpeta(true)"><i class="fa-solid fa-folder-open" aria-hidden="true"></i> Cambiar carpeta</button></div>';
            if (c.error) html += '<div class="cp-aviso cp-aviso--warn" role="alert">' + escapeHtml(c.error) + '</div>';
            var nuevos = c.archivos.filter(function(a) { return !a.hecho; });
            var hechos = c.archivos.length - nuevos.length;
            var visibles = c.archivos.map(function(a, i) { return { a: a, i: i }; }).filter(function(x) { return c.verHechos || !x.a.hecho; });
            html += '<div style="margin:10px 0;font-size:.84rem;color:var(--txt-secondary)">' + nuevos.length + ' archivo(s) nuevo(s)'
                  + (hechos ? ' · ' + hechos + ' ya importado(s) <label style="display:inline-flex;align-items:center;gap:6px;margin-left:10px;cursor:pointer"><input type="checkbox" onchange="comprasCarpetaVerHechos(this.checked)"'
                      + (c.verHechos ? ' checked' : '') + '> mostrarlos</label>' : '') + '</div>';
            if (!visibles.length) {
                html += '<div class="sbx-vacio cp-vacio" role="note"><div class="sbx-vacio__titulo">No hay archivos nuevos en la carpeta</div>'
                      + '<div class="sbx-vacio__sub">Descarga los Excel del portal en esta carpeta y toca «Actualizar».</div></div>';
            }
            visibles.forEach(function(x) {
                var a = x.a;
                var fecha = new Date(a.mtime).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
                html += '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;background:var(--surface);'
                      + 'border:1px solid var(--border-mid);border-radius:12px;padding:12px 14px;margin-bottom:8px' + (a.hecho ? ';opacity:.65' : '') + '">'
                      + '<input type="checkbox" style="flex:0 0 20px;width:20px;height:20px;margin:0;accent-color:var(--accent)" aria-label="Elegir ' + escapeHtml(a.nombre) + '"' + (a.sel ? ' checked' : '')
                      + ' onchange="comprasCarpetaAlternar(' + x.i + ', this.checked)">'
                      + '<div style="flex:1 1 180px;min-width:0"><div style="font-weight:600;font-size:.9rem;line-height:1.3;overflow-wrap:anywhere">' + escapeHtml(a.nombre) + '</div>'
                      + '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin-top:4px;color:var(--txt-secondary);font-size:.76rem">'
                      + '<span>' + escapeHtml(fecha) + '</span><span>' + Math.max(1, Math.round(a.size / 1024)) + ' KB</span>'
                      + '<span style="padding:1px 8px;border-radius:999px;font-weight:700;font-size:.7rem;'
                      + (a.hecho ? 'background:var(--border-mid);color:var(--txt-secondary)' : 'background:var(--ok-dim);color:var(--ok)') + '">' + (a.hecho ? 'Ya importado' : 'Nuevo') + '</span></div></div>'
                      + '<button type="button" class="bt bt--secundario" style="flex:0 0 auto;width:auto;min-height:40px;padding:0 14px;white-space:nowrap" onclick="comprasCarpetaPrevisualizar(' + x.i + ')">'
                      + '<i class="fa-solid fa-eye" aria-hidden="true"></i> Previsualizar</button></div>';
            });
            var nSel = c.archivos.filter(function(a) { return a.sel; }).length;
            html += '<div class="pg-fija" style="margin-top:16px"><div style="display:flex;gap:8px">'
                  + '<button type="button" class="bt bt--primario" style="flex:1;min-height:48px"' + (nSel ? '' : ' disabled aria-disabled="true"')
                  + ' onclick="comprasCarpetaPrevisualizar()">Previsualizar seleccionados' + (nSel ? ' (' + nSel + ')' : '') + '</button></div></div>';
            return html;
        }

        var _comprasManual = null;         // estado del formulario de captura manual
        var _comprasConfirmando = false;   // evita doble toque en "Confirmar e importar"

        async function confirmarImportacionCompras() {
            const parsed = _comprasImportPendiente;
            if (!parsed || !parsed.grupos || parsed.grupos.length === 0) return;
            if (_comprasConfirmando) return;

            // v5.27 — fecha de ingreso obligatoria. v5.65 — por documento o la elegida.
            const vf = comprasValidarFechasImportacion(parsed, _comprasHoyISO());
            if (!vf.ok) {
                showNotification('⚠️ ' + vf.error);
                const el = document.getElementById('cp-fecha-ingreso');
                if (el) el.focus();
                return;
            }

            _comprasConfirmando = true;
            try {
                // v5.27 — se vuelve a verificar JUSTO antes de escribir: entre la
                // vista previa y este toque, otro dispositivo pudo importar lo mismo.
                showNotification('⏳ Verificando duplicados…');
                await comprasVerificarDuplicados(parsed);
                if (parsed.verificacionCompleta === false) {
                    showNotification('⚠️ No se pudo comprobar contra el servidor que no haya duplicados — revisa la conexión');
                    renderTab();
                    return;
                }
                const importables = _comprasGruposImportables(parsed);
                if (!importables.length) {
                    showNotification('⚠️ No queda ninguna entrada nueva que importar');
                    renderTab();
                    return;
                }

                _comprasClasificacionInicial(parsed);   // por si alguna línea quedó sin clase (nunca se guarda sin ella)
                _crearBackupNombrado('pre_importacion_compras_' + Date.now());
                showNotification('⏳ Guardando ' + importables.length + ' entrada(s)…');

                const resultado = { creadas: 0, reingresadas: 0, yaExistian: 0, duplicadas: [], fallidas: [],
                                    grupos: parsed.grupos, fechaIngreso: parsed.fechaIngreso,
                                    fechaIngresoModo: parsed.fechaIngresoModo || 'manual' };
                for (const g of parsed.grupos) {
                    if (g.excluida) continue;   // v5.86 — la persona la desmarcó en la vista previa
                    if (g.fechaInvalida) {
                        resultado.fallidas.push({ compraId: g.compraId, folio: g.folio, motivo: 'sin fecha válida — no se pudo asignar semana' });
                        continue;
                    }
                    if (g.duplicado && g.duplicado.bloquea) {
                        resultado.duplicadas.push({ compraId: g.compraId, folio: g.folio, motivo: _comprasTextoDuplicado(g.duplicado) });
                        continue;
                    }
                    const compra = {
                        compraId: g.compraId, folio: g.folio, docSap: g.docSap,
                        fecha: g.fecha, semanaId: g.semanaId,
                        fechaIngreso: comprasFechaIngresoGrupo(parsed, g),
                        proveedorCodigo: g.proveedorCodigo, proveedorNombre: g.proveedorNombre,
                        importe: g.importe, lineas: g.lineas, totalLineas: g.totalLineas,
                        origen: (g.origen === 'portal' ? 'portal' : 'excel'),   // v5.89 — puente del portal (88b)
                        creadoPor: currentUserUid || null, creadoEn: Date.now()
                    };
                    const res = await guardarCompra(compra);
                    if (res.ok) g.guardada = true;
                    if (res.ok && res.motivo === 'creada')            resultado.creadas++;
                    else if (res.ok && res.motivo === 'reingresada')  resultado.reingresadas++;
                    else if (res.ok && res.motivo === 'ya_existia')   resultado.yaExistian++;
                    else resultado.fallidas.push({ compraId: g.compraId, folio: g.folio, motivo: res.motivo || 'error desconocido' });
                }

                _comprasCarpetaMarcarHechos(parsed);   // v5.86 — los archivos de la carpeta ya importados dejan de ofrecerse
                _comprasGuardarMemoriaClase(parsed);   // v5.74 — la próxima vez, ese código nace con la misma clase
                _comprasImportPendiente = null;
                _comprasImportResultado = resultado;
                comprasImportView = 'incidencias';
                const guardadas = resultado.creadas + resultado.reingresadas;
                const msg = guardadas + ' entrada(s) guardada(s)'
                          + (resultado.duplicadas.length ? ', ' + resultado.duplicadas.length + ' duplicada(s) omitida(s)' : '')
                          + (resultado.fallidas.length ? ', ' + resultado.fallidas.length + ' con error' : '');
                showNotification((resultado.fallidas.length ? '⚠️ ' : '✅ ') + msg);
                renderTab();
            } finally {
                _comprasConfirmando = false;
            }
        }

        function cancelarImportacionCompras() {
            var deCarpeta = !!(_comprasImportPendiente && _comprasImportPendiente.desdeCarpeta && _comprasCarpeta);
            _comprasImportPendiente = null;
            comprasImportView = deCarpeta ? 'carpeta' : 'lista';
            renderTab();
        }

        function cerrarResultadoImportacionCompras() {
            _comprasImportResultado = null;
            comprasImportView = 'lista';
            renderTab();
        }

        // Enlace "ver detalle" de una tarjeta de la vista previa: reutiliza la
        // misma pantalla de incidencias mostrando solo ese grupo.
        function _comprasVerIncidenciasGrupo(compraId) {
            if (!_comprasImportPendiente) return;
            var g = _comprasImportPendiente.grupos.find(function(x) { return x.compraId === compraId; });
            if (!g) return;
            _comprasImportResultado = { creadas: 0, yaExistian: 0, fallidas: [], grupos: [g] };
            comprasImportView = 'incidencias_previa';
            renderTab();
        }

        // ── Captura a mano: todavía no implementada en esta fase (ver §9/4C
        //    del diseño — queda para después de la importación por Excel).
        // ══════════════════════════════════════════════════════════════
        //  CAPTURA MANUAL — validación pura y guardado
        //  Reutiliza sin cambios: _obtenerSiguienteFolioCompra() (folio
        //  transaccional, js/40), guardarCompra() (el único que escribe) y la
        //  forma del documento del importador, con origen 'manual'.
        // ══════════════════════════════════════════════════════════════

        /** Número de un campo de captura. La coma es DECIMAL ("3,5" = 3.5), igual que en
         *  el conteo (hotfix de decimales). No usar _numeroExcel: ahí la coma es de miles. */
        function _numeroManual(v) {
            var s = String(v == null ? '' : v).trim().replace(',', '.');
            if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
            var n = parseFloat(s);
            return isFinite(n) ? n : null;
        }

        /**
         * comprasValidarManual(datos, hoyISO, catalogo) — capa pura, no escribe.
         * datos: { proveedorNombre, proveedorCodigo, fechaIngreso, lineas:[{productoId,cantidad,costo}] }
         * → { ok:true, grupo } | { ok:false, errores:{ campo: msg, lineasDetalle:{ i:{campo:msg} } } }
         */
        function comprasValidarManual(datos, hoyISO, catalogo) {
            datos = datos || {};
            var errores = {}, detalle = {}, lineas = [], vistos = {};
            var cat = Array.isArray(catalogo) ? catalogo : (typeof products !== 'undefined' && Array.isArray(products) ? products : []);
            var prov = String(datos.proveedorNombre || '').trim();
            if (!prov) errores.proveedorNombre = 'Escribe el nombre del proveedor.';
            else if (prov.length > 120) errores.proveedorNombre = 'El nombre es demasiado largo (máximo 120 caracteres).';
            var vf = comprasValidarFechaIngreso(datos.fechaIngreso, hoyISO);
            if (!vf.ok) errores.fechaIngreso = vf.error;
            var entrada = Array.isArray(datos.lineas) ? datos.lineas : [];
            if (!entrada.length) errores.lineas = 'Agrega al menos un producto.';
            entrada.forEach(function(l, i) {
                var e = {}, id = String((l && l.productoId) || '').trim();
                var p = id ? cat.find(function(x) { return String(x.id) === id; }) : null;
                if (!id) e.productoId = 'Elige un producto.';
                else if (!p) e.productoId = 'Ese producto no está en el catálogo.';
                else if (vistos[id]) e.productoId = 'Este producto ya está en otra línea: suma las cantidades en una sola.';
                else vistos[id] = true;
                var cant = _numeroManual(l && l.cantidad);
                if (cant === null || cant <= 0) e.cantidad = 'Escribe una cantidad mayor que 0.';
                else if (cant > 99999) e.cantidad = 'La cantidad es demasiado grande.';
                var costo = _numeroManual(l && l.costo);
                if (costo === null || costo < 0) e.costo = 'Escribe el costo unitario (0 si no tuvo costo).';
                if (Object.keys(e).length) { detalle[i] = e; return; }
                lineas.push({
                    productoId: id, descripcionSap: p.name || id, cantidadDocumento: cant,
                    unidadDocumento: p.unit || '', factorConversion: 1, cantidadInventario: cant,
                    costoUnitario: costo, importe: Math.round(cant * costo * 100) / 100, enCatalogo: true
                });
            });
            if (Object.keys(detalle).length) errores.lineasDetalle = detalle;
            if (Object.keys(errores).length) return { ok: false, errores: errores };
            var importe = lineas.reduce(function(a, l) { return a + l.importe; }, 0);
            var fecha = String(datos.fechaIngreso).trim();
            return { ok: true, grupo: {
                compraId: null, folio: null, docSap: null,
                fecha: fecha, semanaId: semanaId(fecha), fechaIngreso: fecha,
                proveedorCodigo: String(datos.proveedorCodigo || '').trim(), proveedorNombre: prov,
                importe: Math.round(importe * 100) / 100,
                lineas: lineas, totalLineas: lineas.length, origen: 'manual'
            }};
        }

        /** Valida, toma el siguiente folio manual (M-0001…) y guarda con guardarCompra(). */
        async function comprasGuardarManual(datos) {
            var v = comprasValidarManual(datos, _comprasHoyISO());
            if (!v.ok) return { ok: false, motivo: 'datos_invalidos', errores: v.errores };
            // Antes de gastar un folio: permiso y conexión (un folio quemado no se recupera).
            if (!hasPermission('purchases.create')) return { ok: false, motivo: 'sin_permiso' };
            if (!_db)              return { ok: false, motivo: 'sin_firestore' };
            if (!navigator.onLine) return { ok: false, motivo: 'sin_conexion' };
            var numero;
            try { numero = await _obtenerSiguienteFolioCompra(); }
            catch (e) { console.error('[Compras] Folio manual no disponible:', e); return { ok: false, motivo: 'folio_no_disponible' }; }
            var folio = 'M-' + String(numero).padStart(4, '0');
            var compra = Object.assign({}, v.grupo, {
                compraId: _compraId(null, folio), folio: folio,
                creadoPor: (typeof currentUserUid !== 'undefined' ? currentUserUid : null) || null, creadoEn: Date.now()
            });
            return guardarCompra(compra);
        }

        /** Abre la captura manual (la ventana se pinta en renderComprasTab). */
        function comprasNuevaManual() {
            if (!hasPermission('purchases.create')) { showNotification('No tienes permiso para capturar compras.'); return; }
            comprasImportView = 'manual';
            _comprasManual = { proveedorNombre: '', proveedorCodigo: '', fechaIngreso: _comprasHoyISO(),
                               lineas: [{ productoId: '', texto: '', cantidad: '', costo: '' }], errores: {}, guardando: false };
            renderTab();
        }

        // ══════════════════════════════════════════════════════════════
        //  CAPTURA MANUAL — la ventana
        // ══════════════════════════════════════════════════════════════

        function _cmCampo(id, etiqueta, valor, error, attrs, ayuda) {
            return '<label class="pg-campo' + (error ? ' pg-campo--err' : '') + '" for="' + id + '"><span>' + etiqueta + '</span>'
                 + '<input id="' + id + '" value="' + escapeHtml(valor || '') + '" ' + attrs
                 + (error ? ' aria-invalid="true" aria-describedby="' + id + '-e"' : '') + '>'
                 + (error ? '<p class="pg-err" id="' + id + '-e">' + escapeHtml(error) + '</p>' : (ayuda ? '<p class="pg-ayuda">' + ayuda + '</p>' : ''))
                 + '</label>';
        }

        /** Importe de una línea, o null si todavía no se puede calcular. */
        function _cmImporte(l) {
            var c = _numeroManual(l.cantidad), k = _numeroManual(l.costo);
            return (c !== null && c > 0 && k !== null && k >= 0) ? Math.round(c * k * 100) / 100 : null;
        }
        function _cmTotal(m) {
            return m.lineas.reduce(function(a, l) { var i = _cmImporte(l); return a + (i === null ? 0 : i); }, 0);
        }
        function _cmEtiquetaProducto(p) { return (p.name || p.id) + ' · ' + p.id; }

        function renderCompraManual() {
            var m = _comprasManual, er = m.errores || {}, det = er.lineasDetalle || {};
            var cat = (typeof products !== 'undefined' && Array.isArray(products)) ? products : [];
            var h = '<div style="padding:4px 0 8px">';
            h += UI.cabecera('Captura manual', 'Registra una entrada de mercancía a mano. El folio se asigna solo al guardar.',
                             { volver: 'comprasManualCancelar()', volverEtiqueta: 'Volver a Compras' });
            if (er.general) h += '<p class="pg-aviso" role="alert" style="margin-bottom:12px">' + escapeHtml(er.general) + '</p>';
            h += '<form class="pg-form" id="cm-form" onsubmit="return false" novalidate>';

            h += '<section class="pg-sec" aria-labelledby="cm-t1"><h2 class="pg-sec__tit" id="cm-t1">Proveedor y fecha</h2>';
            h += _cmCampo('cm-prov', 'Proveedor *', m.proveedorNombre, er.proveedorNombre,
                          'type="text" maxlength="120" autocomplete="off" oninput="comprasManualCampo(\'proveedorNombre\', this.value)"');
            h += '<div class="pg-fila pg-fila--2">';
            h += _cmCampo('cm-cod', 'Código del proveedor (opcional)', m.proveedorCodigo, null,
                          'type="text" maxlength="30" autocomplete="off" oninput="comprasManualCampo(\'proveedorCodigo\', this.value)"');
            h += _cmCampo('cm-fecha', 'Fecha de ingreso *', m.fechaIngreso, er.fechaIngreso,
                          'type="date" max="' + _comprasHoyISO() + '" oninput="comprasManualCampo(\'fechaIngreso\', this.value)"',
                          'Cuándo entró la mercancía; define la semana.');
            h += '</div></section>';

            h += '<section class="pg-sec" aria-labelledby="cm-t2"><h2 class="pg-sec__tit" id="cm-t2">Mercancía</h2>';
            h += '<datalist id="cm-productos">' + cat.map(function(p) { return '<option value="' + escapeHtml(_cmEtiquetaProducto(p)) + '"></option>'; }).join('') + '</datalist>';
            if (er.lineas) h += '<p class="pg-err" role="alert">' + escapeHtml(er.lineas) + '</p>';
            m.lineas.forEach(function(l, i) {
                var e = det[i] || {}, imp = _cmImporte(l);
                h += '<div class="cm-linea"><div class="cm-linea__cab"><span>Producto ' + (i + 1) + '</span>';
                if (m.lineas.length > 1) {
                    h += '<button type="button" class="cm-linea__quitar" onclick="comprasManualQuitarLinea(' + i + ')" aria-label="Quitar el producto ' + (i + 1) + '">'
                       + '<i class="fa-solid fa-trash" aria-hidden="true"></i></button>';
                }
                h += '</div>';
                h += _cmCampo('cm-p-' + i, 'Producto *', l.texto, e.productoId,
                              'type="text" list="cm-productos" autocomplete="off" placeholder="Busca por nombre o código" oninput="comprasManualProducto(' + i + ', this.value)"');
                h += '<div class="cm-linea__nums">';
                h += _cmCampo('cm-c-' + i, 'Cantidad *', l.cantidad, e.cantidad,
                              'type="text" inputmode="decimal" autocomplete="off" placeholder="0" oninput="comprasManualLinea(' + i + ', \'cantidad\', this.value)"');
                h += _cmCampo('cm-k-' + i, 'Costo unitario ($) *', l.costo, e.costo,
                              'type="text" inputmode="decimal" autocomplete="off" placeholder="0.00" oninput="comprasManualLinea(' + i + ', \'costo\', this.value)"');
                h += '<div class="cm-linea__imp"><span>Importe</span><b id="cm-i-' + i + '">' + (imp === null ? '—' : _dineroMX(imp)) + '</b></div>';
                h += '</div></div>';
            });
            h += '<button type="button" class="bt bt--secundario" onclick="comprasManualAgregarLinea()" style="min-height:46px;border-width:1px">'
               + '<i class="fa-solid fa-plus" aria-hidden="true"></i> Agregar otro producto</button>';
            h += '</section>';

            h += '<div class="pg-resumen"><span id="cm-n">' + m.lineas.length + ' producto' + (m.lineas.length === 1 ? '' : 's') + '</span>'
               + '<span>Total <b id="cm-total">' + _dineroMX(_cmTotal(m)) + '</b></span></div>';
            h += '</form>';
            h += '<div class="pg-barra pg-fija"><button type="button" class="bt bt--secundario" onclick="comprasManualCancelar()">Cancelar</button>'
               + '<button type="button" class="bt bt--primario" id="cm-guardar" onclick="comprasManualGuardar()"' + (m.guardando ? ' disabled' : '') + '>'
               + '<i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> Guardar entrada</button></div>';
            return h + '</div>';
        }

        /** El error de un campo desaparece en cuanto se corrige (estado y pantalla). */
        function _cmLimpiarError(id, borrar) {
            var m = _comprasManual; if (!m || !m.errores) return;
            borrar(m.errores);
            var el = document.getElementById(id), lab = el && el.closest ? el.closest('.pg-campo') : null;
            if (lab && lab.classList.contains('pg-campo--err')) {
                lab.classList.remove('pg-campo--err');
                el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby');
                var msg = document.getElementById(id + '-e'); if (msg) msg.remove();
            }
        }
        /** Repinta y pone el foco donde se pide. Se quita el foco antes: renderTab() restauraría el anterior en el siguiente frame. */
        function _cmRepintar(idFoco) {
            var a = document.activeElement; if (a && a !== document.body && a.blur) a.blur();
            renderTab();
            if (idFoco) setTimeout(function() { var el = document.getElementById(idFoco); if (el) el.focus(); }, 0);
        }

        function comprasManualCampo(k, v) {
            if (!_comprasManual) return;
            _comprasManual[k] = v;
            var ids = { proveedorNombre: 'cm-prov', fechaIngreso: 'cm-fecha', proveedorCodigo: 'cm-cod' };
            if (ids[k]) _cmLimpiarError(ids[k], function(e) { delete e[k]; });
        }

        /** Actualiza importes y total sin repintar (así no se pierde el foco al escribir). */
        function _cmRefrescarTotales() {
            var m = _comprasManual; if (!m) return;
            m.lineas.forEach(function(l, i) {
                var el = document.getElementById('cm-i-' + i), imp = _cmImporte(l);
                if (el) el.textContent = imp === null ? '—' : _dineroMX(imp);
            });
            var t = document.getElementById('cm-total'); if (t) t.textContent = _dineroMX(_cmTotal(m));
        }

        function comprasManualLinea(i, k, v) {
            if (!_comprasManual || !_comprasManual.lineas[i]) return;
            _comprasManual.lineas[i][k] = v;
            _cmLimpiarError((k === 'cantidad' ? 'cm-c-' : 'cm-k-') + i, function(e) { if (e.lineasDetalle && e.lineasDetalle[i]) delete e.lineasDetalle[i][k]; });
            _cmRefrescarTotales();
        }

        /** Lo escrito en «Producto» se resuelve a un id del catálogo (nombre · id, solo id, o solo nombre). */
        function comprasManualProducto(i, texto) {
            var m = _comprasManual; if (!m || !m.lineas[i]) return;
            var l = m.lineas[i], t = String(texto || '').trim().toLowerCase();
            var cat = (typeof products !== 'undefined' && Array.isArray(products)) ? products : [];
            var hit = t ? cat.filter(function(p) {
                return _cmEtiquetaProducto(p).toLowerCase() === t || String(p.id).toLowerCase() === t || String(p.name || '').toLowerCase() === t;
            }) : [];
            l.texto = texto;
            l.productoId = hit.length === 1 ? String(hit[0].id) : '';
            _cmLimpiarError('cm-p-' + i, function(e) { if (e.lineasDetalle && e.lineasDetalle[i]) delete e.lineasDetalle[i].productoId; });
            var pvM = (l.productoId && hit[0]) ? precioProducto(hit[0]) : 0;   // v5.47: sugiere el costo de la última compra
            if (l.productoId && String(l.costo || '').trim() === '' && pvM > 0) {
                l.costo = String(pvM);
                var k = document.getElementById('cm-k-' + i); if (k) k.value = l.costo;
            }
            _cmRefrescarTotales();
        }

        function comprasManualAgregarLinea() {
            if (!_comprasManual) return;
            if (_comprasManual.lineas.length >= 100) { showNotification('Máximo 100 productos por entrada.'); return; }
            _comprasManual.lineas.push({ productoId: '', texto: '', cantidad: '', costo: '' });
            _cmRepintar('cm-p-' + (_comprasManual.lineas.length - 1));
        }

        function comprasManualQuitarLinea(i) {
            if (!_comprasManual || _comprasManual.lineas.length < 2) return;
            _comprasManual.lineas.splice(i, 1);
            _comprasManual.errores = {};
            _cmRepintar();
        }

        function _cmHayCaptura(m) {
            return !!(m && (String(m.proveedorNombre || '').trim() || String(m.proveedorCodigo || '').trim() ||
                m.lineas.some(function(l) { return String(l.texto || '').trim() || String(l.cantidad || '').trim() || String(l.costo || '').trim(); })));
        }

        function _cmSalir() { _comprasManual = null; comprasImportView = 'lista'; renderTab(); }

        function comprasManualCancelar() {
            if (_cmHayCaptura(_comprasManual) && typeof showConfirm === 'function') {
                showConfirm('¿Descartar esta captura? Se perderá lo que escribiste.', _cmSalir);
            } else { _cmSalir(); }
        }

        function _cmMensaje(motivo) {
            switch (motivo) {
                case 'sin_conexion':        return 'Sin conexión: la entrada no se guardó. Revisa tu internet e inténtalo de nuevo.';
                case 'sin_firestore':       return 'Esta versión no está conectada a la nube (modo local o de pruebas): la entrada no se puede guardar aquí.';
                case 'sin_permiso':         return 'No tienes permiso para capturar compras.';
                case 'folio_no_disponible': return 'No se pudo obtener el folio. Inténtalo de nuevo en unos segundos.';
                default:                    return 'No se pudo guardar la entrada (' + motivo + '). Inténtalo de nuevo.';
            }
        }

        async function comprasManualGuardar() {
            var m = _comprasManual; if (!m || m.guardando) return;
            // Las líneas totalmente vacías no cuentan (si queda al menos una con datos).
            var vacia = function(l) { return !String(l.texto || '').trim() && !String(l.cantidad || '').trim() && !String(l.costo || '').trim(); };
            if (m.lineas.length > 1 && m.lineas.some(function(l) { return !vacia(l); })) m.lineas = m.lineas.filter(function(l) { return !vacia(l); });
            m.guardando = true;
            var btn = document.getElementById('cm-guardar'); if (btn) btn.disabled = true;
            var res;
            try {
                res = await comprasGuardarManual({ proveedorNombre: m.proveedorNombre, proveedorCodigo: m.proveedorCodigo, fechaIngreso: m.fechaIngreso,
                    lineas: m.lineas.map(function(l) { return { productoId: l.productoId, cantidad: l.cantidad, costo: l.costo }; }) });
            } catch (e) { console.error('[Compras] Captura manual:', e); res = { ok: false, motivo: 'error' }; }
            m.guardando = false;
            if (res && res.ok) {
                showNotification('✅ Entrada ' + ((res.compra && res.compra.folio) || '') + ' guardada');
                _cmSalir();
                return;
            }
            m.errores = (res && res.motivo === 'datos_invalidos') ? Object.assign({ general: 'Revisa los campos marcados.' }, res.errores)
                      : { general: _cmMensaje(res && res.motivo) };
            if (m.errores.lineasDetalle) {   // «escribió algo pero no es de la lista» merece su propio mensaje
                Object.keys(m.errores.lineasDetalle).forEach(function(i) {
                    var l = m.lineas[i], e = m.errores.lineasDetalle[i];
                    if (e.productoId && l && String(l.texto || '').trim() && !l.productoId) e.productoId = 'Elige un producto de la lista.';
                });
            }
            _cmRepintar();
            setTimeout(function() { var el = document.querySelector('#cm-form .pg-campo--err input'); if (el) el.focus(); }, 0);
        }

        // ══════════════════════════════════════════════════════════════════════
        //  RENDER PRINCIPAL DE LA PESTAÑA
        // ══════════════════════════════════════════════════════════════════════

        function renderComprasTab() {
            if (!hasPermission('purchases.read')) {
                return '<div class="p-6 text-center" style="color:var(--txt-secondary)">'
                     + 'No tienes permiso para ver las compras.</div>';
            }

            if (typeof comprasImportView === 'undefined') comprasImportView = 'lista';

            if (comprasImportView === 'carpeta' && _comprasCarpeta) {
                return '<div style="padding:4px 0 8px">' + renderComprasCarpeta() + '</div>';
            }
            if (comprasImportView === 'vista_previa' && _comprasImportPendiente) {
                return '<div style="padding:4px 0 8px">' + renderVistaPreviaCompras(_comprasImportPendiente) + '</div>';
            }
            if ((comprasImportView === 'incidencias' || comprasImportView === 'incidencias_previa') && _comprasImportResultado) {
                var html = '<div style="padding:4px 0 8px">' + renderIncidenciasImportacion(_comprasImportResultado) + '</div>';
                return html;
            }
            if (comprasImportView === 'manual' && _comprasManual) {
                return renderCompraManual();
            }

            var html = '<div style="padding:4px 0 8px">';
            // v5.64 — menú ⋮ en el encabezado con «Exportar a Excel» (js/97-exportar-compras.js).
            var _cab = UI.cabecera('Compras', 'Entradas de mercancía del bar.');
            // v5.65 — solo con un rango de fechas elegido (pedido de Eduardo): sin fechas no hay menú de exportar.
            if (comprasRangoActivo() && typeof comprasMenuHtml === 'function') _cab = _cab.replace(/<\/header>$/, comprasMenuHtml() + '</header>');
            html += _cab;

            // ── Acciones ──────────────────────────────────────────────────────
            // «Captura manual» es la acción principal y «Importar archivo» la
            // secundaria (pedido de Eduardo, nov-2026). Importar es el MISMO flujo
            // de siempre — comprasImportarExcel() → vista previa → fecha de
            // ingreso → verificación de duplicados → confirmar — con el mismo
            // permiso (purchases.import). La captura manual usa purchases.create.
            html += '<div class="pg-acc cp-acciones" role="group" aria-label="Registrar una entrada">';
            if (hasPermission('purchases.create')) {
                html += '<button type="button" class="bt bt--primario" onclick="comprasNuevaManual()">'
                      + '<i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> Captura manual</button>';
            }
            if (hasPermission('purchases.import')) {
                html += '<button type="button" class="bt bt--secundario" onclick="comprasImportarExcel()">'
                      + '<i class="fa-solid fa-file-excel" aria-hidden="true"></i> Importar archivo</button>';
                if (_comprasCarpetaSoportada()) {
                    html += '<button type="button" class="bt bt--secundario" onclick="comprasAbrirCarpeta()">'
                          + '<i class="fa-solid fa-folder-open" aria-hidden="true"></i> Carpeta de informes</button>';
                }
            }
            html += '</div>';

            // ── Rango de fechas de ingreso y resumen ──────────────────────────
            html += _comprasRangoHtml();
            html += '<div id="cp-resumen">' + _comprasResumenHtml() + '</div>';

            // ── Lista ─────────────────────────────────────────────────────────
            if (!_comprasMostrandoLista()) {
                // O6 (rediseño 2026-11) — el estado vacío común (mismas clases que el buscador); mismos textos que antes.
                html += '<div class="sbx-vacio cp-vacio" role="note">'
                      + '<div class="sbx-vacio__icono"><i class="fa-solid fa-receipt" aria-hidden="true"></i></div>'
                      + '<div class="sbx-vacio__titulo">Todavía no hay compras registradas</div>'
                      + '<div class="sbx-vacio__texto">'
                      + 'Usa Captura manual para registrar una entrada, o Importar archivo para cargar el Excel de entrada de mercancía de SAP. '
                      + 'Antes de guardar nada verás un resumen por proveedor y fecha para revisarlo. '
                      + 'Para ver entradas más antiguas, elige un rango de fechas.'
                      + '</div></div>';
            } else {
                // v5.27 — buscador por producto y filtro por proveedor (pedido de
                // Eduardo, 12-oct-2026). Misma barra unificada que el resto de
                // la app (06-busqueda-ui.js); el filtro de proveedor es un
                // selector porque la lista de proveedores crece sin tope.
                html += '<div id="cp-clases">' + _comprasClasesHtml() + '</div>';   // v5.74
                html += BusquedaUI.barra('compras', {
                    placeholder: 'Buscar producto, código o folio…',
                    etiqueta: 'Buscar compras por producto, código o folio',
                    sticky: true
                });
                html += '<div id="cp-prov-wrap">' + _comprasSelectorProveedor() + '</div>';
                html += BusquedaUI.region('compras', _renderComprasResultados().html);
            }

            html += '</div>';
            return html;
        }

        // ══════════════════════════════════════════════════════════════════════
        //  v5.27 — LISTA: por fecha de ingreso, filtro por proveedor y búsqueda
        // ══════════════════════════════════════════════════════════════════════

        var _DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

        /** "lunes 12 de octubre de 2026" — sin pasar por new Date(iso) (UTC). */
        function _fechaConDia(iso) {
            var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
            if (!m) return _fechaLarga(iso);
            var d = new Date(+m[1], +m[2] - 1, +m[3]);
            var dia = _DIAS_SEMANA[d.getDay()];
            return dia.charAt(0).toUpperCase() + dia.slice(1) + ' ' + _fechaLarga(iso);
        }

        /** Nombre visible de un producto de una línea (catálogo, o lo que dijo SAP). */
        function _nombreLineaCompra(l) {
            var p = (typeof products !== 'undefined' && Array.isArray(products))
                ? products.find(function(x) { return String(x.id) === String(l.productoId); }) : null;
            return p ? (p.name || l.productoId) : (l.descripcionSap || l.productoId || '—');
        }

        /** Proveedores presentes en la lista: [{ clave, nombre, n }], por nombre. */
        function comprasProveedores(lista) {
            var acc = {};
            (lista || []).forEach(function(c) {
                var k = _claveProveedorCompra(c);
                if (!acc[k]) acc[k] = { clave: k, nombre: c.proveedorNombre || 'Sin proveedor', n: 0 };
                acc[k].n++;
            });
            return Object.keys(acc).map(function(k) { return acc[k]; })
                .sort(function(a, b) { return a.nombre.localeCompare(b.nombre, 'es'); });
        }

        /** v5.74 — Clasificación: Total · Inventario · Gasto · Otros, cada botón con su importe (rango y proveedor elegidos). */
        function _comprasClasesHtml() {
            var t = comprasTotalesPorClase(_comprasAlcanceSinClase());
            var h = '<div class="fvs-tabs cp-cl" role="group" aria-label="Clasificación de las líneas">';
            ['total'].concat(COMPRAS_CLASES).forEach(function(k) {
                var on = k === _comprasFiltroClase;
                h += '<button type="button" class="fvs-tab' + (on ? ' fvs-tab--on' : '') + '" aria-pressed="' + on + '" data-cp-clase="' + k + '"'
                   + ' onclick="comprasFiltrarClase(\'' + jsArg(k) + '\')">' + COMPRAS_CLASE_ETQ[k]
                   + '<span class="cp-cl__v num">' + escapeHtml(_dineroMX(t[k].importe)) + '</span></button>';
            });
            return h + '</div>';
        }

        function comprasFiltrarClase(clase) {
            _comprasFiltroClase = (clase === 'inventario' || clase === 'gasto' || clase === 'otros') ? clase : 'total';
            var cl = document.getElementById('cp-clases');
            if (cl) cl.innerHTML = _comprasClasesHtml();
            var res = document.getElementById('cp-resumen');
            if (res) res.innerHTML = _comprasResumenHtml();
            if (typeof BusquedaUI !== 'undefined') BusquedaUI.refrescar('compras');
        }

        function _comprasSelectorProveedor() {
            // v5.41 — los proveedores son los del rango de fechas activo.
            var base = _comprasListaBase();
            var provs = comprasProveedores(base);
            // Un proveedor elegido que ya no está (p.ej. tras recargar o cambiar el rango) no deja la lista vacía.
            if (_comprasFiltroProveedor && !provs.some(function(p) { return p.clave === _comprasFiltroProveedor; })) {
                _comprasFiltroProveedor = '';
            }
            var h = '<div class="cp-filtro">'
                  + '<label class="sbx-sr" for="cp-filtro-prov">Proveedor</label>'   // v5.72: etiqueta accesible, sin fila propia
                  + '<i class="fa-solid fa-truck cp-filtro__ico" aria-hidden="true"></i>'
                  + '<select id="cp-filtro-prov" class="cp-filtro__sel" onchange="comprasFiltrarProveedor(this.value)">'
                  + '<option value="">Todos los proveedores (' + base.length + ')</option>';
            provs.forEach(function(p) {
                h += '<option value="' + escapeHtml(p.clave) + '"' + (p.clave === _comprasFiltroProveedor ? ' selected' : '') + '>'
                   + escapeHtml(p.nombre) + ' (' + p.n + ')</option>';
            });
            return h + '</select></div>';
        }

        function comprasFiltrarProveedor(clave) {
            _comprasFiltroProveedor = String(clave || '');
            // v5.41 — el resumen sigue al proveedor elegido.
            var res = document.getElementById('cp-resumen');
            if (res) res.innerHTML = _comprasResumenHtml();
            var cl = document.getElementById('cp-clases');
            if (cl) cl.innerHTML = _comprasClasesHtml();   // v5.74 — los importes siguen al proveedor
            if (typeof BusquedaUI !== 'undefined') BusquedaUI.refrescar('compras');
        }

        /**
         * comprasFiltrar(lista, consulta, claveProveedor) — capa de datos.
         * Aplica el proveedor y la búsqueda, y devuelve las compras en orden
         * de FECHA DE INGRESO (no por relevancia: la pantalla se lee por día).
         */
        function comprasFiltrar(lista, consulta, claveProveedor) {
            var base = (lista || []).filter(function(c) {
                return !claveProveedor || _claveProveedorCompra(c) === claveProveedor;
            });
            var coinciden = base;
            if (consulta && typeof _motorCompras !== 'undefined') {
                coinciden = _motorCompras.buscar(base, consulta).items;
            }
            return { items: _comprasOrdenadas(coinciden), total: base.length };
        }

        /** Líneas de una compra que contienen TODAS las palabras buscadas. */
        function _comprasLineasQueCoinciden(c, consulta) {
            if (!consulta || typeof tokenizarBusqueda !== 'function' || typeof normalizarBusqueda !== 'function') return [];
            var tokens = tokenizarBusqueda(consulta);
            if (!tokens.length) return [];
            return (Array.isArray(c.lineas) ? c.lineas : []).filter(function(l) {
                var t = normalizarBusqueda(_nombreLineaCompra(l) + ' ' + (l.productoId || '') + ' ' + (l.descripcionSap || ''));
                return tokens.every(function(k) { return t.indexOf(k) !== -1; });
            });
        }

        function _comprasTarjetaHtml(c, consulta) {
            var totalLineas = Array.isArray(c.lineas) ? c.lineas.length : 0;
            var cancel = compraCancelada(c);
            // v5.18 — la tarjeta abre el detalle (js/89). El id va en
            // data-compra-id: un apóstrofo en el folio no rompe el onclick.
            var _idC = escapeHtml(String(c.compraId || ''));
            // v5.72 — tarjeta compacta: la flecha › va junto al proveedor (toda la tarjeta abre el detalle) y los
            // estilos en línea pasan a clases (.cp-tarjeta__cab / __meta / __cifras).
            var h = '<div class="cp-tarjeta' + (cancel ? ' cp-tarjeta--cancelada' : '') + '" role="button" tabindex="0" data-sbx-item data-compra-id="' + _idC + '"'
                  + ' aria-label="Ver los productos de esta entrada de ' + escapeHtml(c.proveedorNombre || 'Sin proveedor') + (cancel ? ' (cancelada)' : '') + '"'
                  + ' onclick="comprasVerDetalle(this.getAttribute(\'data-compra-id\'))"'
                  + ' data-activar-teclado>'
                  + '<div class="cp-tarjeta__cab">'
                  + '<span class="cp-tarjeta__prov">' + (consulta && typeof resaltarBusqueda === 'function'
                        ? resaltarBusqueda(c.proveedorNombre || 'Sin proveedor', consulta) : escapeHtml(c.proveedorNombre || 'Sin proveedor'))
                  + (c.proveedorCodigo ? ' <span class="cp-tarjeta__cod">(' + escapeHtml(c.proveedorCodigo) + ')</span>' : '')
                  + '</span>'
                  + (cancel ? '<span class="cp-badge-cancelada">Cancelada</span>' : '')
                  + '<i class="fa-solid fa-chevron-right cp-tarjeta__ir" aria-hidden="true"></i>'
                  + '</div>'
                  + '<div class="cp-tarjeta__meta">'
                  + 'Folio ' + escapeHtml(String(c.folio || '—'))
                  + (c.docSap ? ' · Doc SAP ' + escapeHtml(String(c.docSap)) : '')
                  + ' · ' + (c.origen === 'manual' ? 'capturada a mano' : (c.origen === 'portal' ? 'importada del portal' : 'importada de Excel'))
                  + (c.fecha && c.fecha !== _fechaIngresoDe(c) ? ' · documento SAP del ' + escapeHtml(_fechaLarga(c.fecha)) : '')
                  + '</div>'
                  + '<div class="cp-tarjeta__cifras">'
                  + '<b>' + totalLineas + '</b>' + (c._lineasDe && c._lineasDe !== totalLineas ? ' de ' + c._lineasDe : '') + ' línea' + ((c._lineasDe || totalLineas) === 1 ? '' : 's')
                  + ' · ' + _cantidad2(_unidadesCompra(c)) + ' unidades'
                  + ' · <b>' + _dineroMX(c.importe) + '</b></div>';
            if (cancel) {
                h += '<div class="cp-tarjeta__motivo"><i class="fa-solid fa-ban" aria-hidden="true"></i> '
                   + escapeHtml(c.motivoCancelacion || 'Sin motivo') + '</div>';
            }
            var coinc = _comprasLineasQueCoinciden(c, consulta);
            if (coinc.length) {
                h += '<div class="cp-coinc">';
                coinc.slice(0, 3).forEach(function(l) {
                    h += '<div class="cp-coinc__fila"><span>' + (typeof resaltarBusqueda === 'function'
                            ? resaltarBusqueda(_nombreLineaCompra(l), consulta) : escapeHtml(_nombreLineaCompra(l))) + '</span>'
                       + '<b class="num">' + _cantidad2(l.cantidadInventario) + ' ' + escapeHtml(l.unidadDocumento || '') + '</b></div>';
                });
                if (coinc.length > 3) h += '<div class="cp-coinc__mas">y ' + (coinc.length - 3) + ' más</div>';
                h += '</div>';
            }
            h += '</div>';
            return h;
        }

        function _renderComprasResultados() {
            var consulta = (typeof _comprasSearchTerm !== 'undefined') ? _comprasSearchTerm : '';
            var r = comprasFiltrar(_comprasListaVista(), consulta, _comprasFiltroProveedor);   // v5.74 — con la clase elegida
            if (!r.items.length) {
                // v5.41 — un rango sin entradas no es «un filtro de más»: se dice cuál rango y se ofrece quitarlo.
                if (comprasRangoActivo() && !consulta && !_comprasFiltroProveedor) {
                    var cargando = _comprasRangoCache.clave === _comprasClaveRango() && _comprasRangoCache.estado === 'cargando';
                    return { html: '<div class="sbx-vacio" role="note"><div class="sbx-vacio__icono" aria-hidden="true"><i class="fa-solid fa-calendar-days"></i></div>'
                        + '<div class="sbx-vacio__titulo">' + (cargando ? 'Consultando entradas…' : 'Sin entradas en este rango') + '</div>'
                        + (cargando ? '' : '<div class="sbx-vacio__texto">No hay entradas con fecha de ingreso en el periodo elegido.</div>'
                        + '<div class="sbx-vacio__acciones"><button type="button" class="sbx-btn" onclick="comprasLimpiarRango()">Quitar fechas</button></div>')
                        + '</div>', coincidencias: 0, total: 0 };
                }
                return { html: BusquedaUI.vacio('compras', 'compras'), coincidencias: 0, total: r.total };
            }
            var lim = BusquedaUI.limite('compras');
            var visibles = r.items.slice(0, lim);
            var html = BusquedaUI.resumen('compras', r.items.length, r.total, 'entrada', 'entradas');
            // v5.72 — el contador dice cuántas de ellas están canceladas: así cuadra con el resumen (que no las cuenta).
            var nCanc = r.items.filter(compraCancelada).length;
            if (nCanc) html = html.replace('<span class="sbx-resumen__kbd">', '<span class="cp-res-canc"> · ' + nCanc + ' cancelada' + (nCanc === 1 ? '' : 's') + '</span><span class="sbx-resumen__kbd">');
            var fechaActual = null;
            visibles.forEach(function(c) {
                var f = _fechaIngresoDe(c);
                if (f !== fechaActual) {
                    if (fechaActual !== null) html += '</div>';
                    fechaActual = f;
                    // Totales del día sobre TODO lo filtrado, no solo lo visible.
                    var delDia = r.items.filter(function(x) { return _fechaIngresoDe(x) === f; });
                    var activasDia = delDia.filter(function(x) { return !compraCancelada(x); });
                    var importeDia = activasDia.reduce(function(a, x) { return a + (x.importe || 0); }, 0);
                    html += '<div class="cp-dia">'
                          + '<div class="cp-dia__cab"><span class="cp-dia__fecha"><i class="fa-solid fa-calendar-days" aria-hidden="true"></i> '
                          + 'Ingreso: ' + escapeHtml(f ? _fechaConDia(f) : 'sin fecha') + '</span>'
                          + '<span class="cp-dia__tot">' + activasDia.length + ' entrada' + (activasDia.length === 1 ? '' : 's')
                          + ' · ' + _dineroMX(importeDia)
                          + (delDia.length > activasDia.length ? ' · ' + (delDia.length - activasDia.length)
                             + (delDia.length - activasDia.length === 1 ? ' cancelada' : ' canceladas') : '')
                          + '</span></div>';
                }
                html += _comprasTarjetaHtml(c, consulta);
            });
            if (fechaActual !== null) html += '</div>';
            html += BusquedaUI.centinela('compras', r.items.length - lim);
            return { html: html, coincidencias: r.items.length, total: r.total };
        }
