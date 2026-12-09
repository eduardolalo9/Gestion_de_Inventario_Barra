        // ══════════════════════════════════════════════════════════════════════
        //  v5.28 — PEDIDO SUGERIDO (pantalla propia)
        //  ────────────────────────────────────────────────────────────────────
        //  Pedido de Eduardo (15-oct-2026): pantalla 390 px estilo Toast / Meta
        //  Business Suite con filtros, buscador, selección múltiple y cantidad
        //  editable por producto, y un botón fijo "Generar pedido".
        //  Decisión de Eduardo: SIN el filtro "Máximo stock" (el catálogo no
        //  tiene stock máximo); quedan "Bajo stock" y "Grupos".
        //
        //  No inventa números: la cantidad sugerida es pedidoSugeridoProducto()
        //  (js/49, fórmula verificada contra el Excel: TECHO del déficit en
        //  unidades de compra) y la existencia es existenciaMostrada() — la
        //  misma cifra del catálogo y de "Bajo mínimo". El total estimado usa
        //  product.precio (precio por unidad de compra); un producto sin precio
        //  no suma y se avisa.
        //
        //  "Generar pedido" usa el carrito de siempre (addToCart fija la
        //  cantidad, es idempotente) y abre el modal "Generar Pedido". No
        //  escribe nada por su cuenta: ni en Firestore ni en el catálogo.
        // ══════════════════════════════════════════════════════════════════════

        var _ps = {
            soloBajo:    true,       // filtro "Bajo stock" (predeterminado)
            grupo:       '',         // '' = todos
            orden:       { campo: 'nombre', dir: 1 },
            seleccion:   null,       // { pid: true } — null = aún no se inicializó en esta sesión
            cantidades:  {},         // { pid: n } — lo que la persona escribió
            busqueda:    '',
            fuente:      'sistema'   // v5.50 — base de la existencia: 'sistema' (arrastre + compras − ventas) | 'conteo' (suma del conteo de todas las áreas)
        };

        /**
         * v5.50/5.51 — total del CONTEO FÍSICO de todas las áreas del inventario EN CURSO.
         * Lee del MISMO sitio que Físico vs Sistema (fvsConteoFisicoProducto → auditoriaConteo, el
         * agregado en vivo de todos los contadores), con las botellas abiertas ya convertidas a puntos.
         * NO lee product.stockByArea: ese campo no es el conteo del inventario abierto (v5.50 lo leía
         * y mostraba ceros aunque las áreas sí estuvieran contadas).
         * null = nadie contó ese producto en ninguna área: no se inventa un 0 (pediría el mínimo entero
         * de algo que simplemente no se ha contado).
         */
        function pedidoSugeridoConteoTotal(p) {
            if (!p || typeof fvsConteoFisicoProducto !== 'function') return null;
            var t = fvsConteoFisicoProducto(p.id);
            return (typeof t === 'number' && isFinite(t)) ? t : null;
        }

        /**
         * El conteo de TODAS las áreas solo lo ve quien tiene «Ver todos los conteos»
         * (inventory.viewAll): para el resto el conteo es ciego y auditoriaConteo trae solo lo suyo,
         * así que mostrarlo como «total de todas las áreas» sería falso.
         */
        function _psPuedeConteo() {
            return typeof hasPermission === 'function' && hasPermission('inventory.viewAll');
        }

        /**
         * Cabecera de módulo (Ventas, Pedido sugerido, Control de negativos, Equipo).
         * v5.43 — mismo lenguaje que UI.cabecera (js/03): título a la izquierda,
         * descripción breve debajo y Volver con la clase mc-cab__volver (la que
         * pulsa Atrás de Android, js/98). El punto de sincronización se conserva
         * a la derecha, con su texto accesible.
         */
        function moduloCabecera(titulo, onVolver, estado, descripcion, extra) {
            var tono = estado === 'pendiente' ? 'warn' : 'ok';
            return '<header class="pg-cab">'
                 + '<button type="button" class="mc-cab__volver" onclick="' + onVolver + '" aria-label="Volver">'
                 + '<i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>'
                 + '<div class="pg-cab__txt"><h1 class="pg-cab__tit">' + escapeHtml(titulo) + '</h1>'
                 + (descripcion ? '<p class="pg-cab__desc">' + escapeHtml(descripcion) + '</p>' : '') + '</div>'
                 + '<span class="mc-cab__punto mc-cab__punto--' + tono + '" role="img" aria-label="'
                 + (tono === 'ok' ? 'Sincronizado' : 'Sincronización pendiente') + '" title="'
                 + (tono === 'ok' ? 'Sincronizado' : 'Sincronización pendiente') + '"></span>'
                 // v5.61 — patrón 3.0: el menú ⋮ de la pantalla va al final del encabezado (HTML ya armado por el módulo).
                 + (extra || '')
                 + '</header>';
        }

        function _psRed(n, d) { var f = Math.pow(10, d === undefined ? 3 : d); var x = Number(n); return isFinite(x) ? Math.round(x * f) / f : 0; }

        /**
         * pedidoSugeridoFilas(lista, opciones) — capa de datos (pura respecto
         * a la pantalla). Devuelve una fila por producto con mínimo definido:
         * { id, nombre, grupo, unidad, enStock, minimo, sugerido, precio, proveedor }.
         * `opciones.soloBajo` deja solo los que tienen sugerido > 0.
         */
        function pedidoSugeridoFilas(lista, opciones) {
            opciones = opciones || {};
            var out = [];
            (lista || []).forEach(function(p) {
                if (!p || typeof p.stockMinimo !== 'number' || p.stockMinimo <= 0) return;
                if (opciones.grupo && (p.group || 'General') !== opciones.grupo) return;
                var conteo = opciones.fuente === 'conteo';   // v5.50: base = conteo total de las áreas
                var stock = conteo ? pedidoSugeridoConteoTotal(p)
                                   : ((typeof existenciaMostrada === 'function') ? existenciaMostrada(p) : null);
                var sug = conteo ? ((typeof pedidoSugeridoDesdeTotal === 'function') ? pedidoSugeridoDesdeTotal(p, stock) : null)
                                 : ((typeof pedidoSugeridoProducto === 'function') ? pedidoSugeridoProducto(p) : null);
                if (opciones.soloBajo && !(typeof sug === 'number' && sug > 0)) return;
                out.push({
                    sinConteo: conteo && stock === null,
                    id: p.id, nombre: p.name || p.id, grupo: p.group || 'General', unidad: p.unit || '',
                    enStock: (typeof stock === 'number') ? _psRed(stock) : null,
                    minimo: p.stockMinimo,
                    sugerido: (typeof sug === 'number') ? sug : null,
                    precio: (typeof precioProducto(p) === 'number' && precioProducto(p) >= 0) ? precioProducto(p) : null,   // v5.47: precio vigente (última compra)
                    proveedor: p.proveedor || ''
                });
            });
            return out;
        }

        /** Ordena filas por campo ('nombre'|'enStock'|'sugerido'|'proveedor'), dir 1 asc / -1 desc. Nulos al final. */
        function pedidoSugeridoOrdenar(filas, campo, dir) {
            dir = dir === -1 ? -1 : 1;
            return filas.slice().sort(function(a, b) {
                var va = a[campo], vb = b[campo];
                var na = (va === null || va === undefined || va === ''), nb = (vb === null || vb === undefined || vb === '');
                if (na !== nb) return na ? 1 : -1;
                var r = (typeof va === 'number' && typeof vb === 'number') ? (va - vb)
                      : String(va).localeCompare(String(vb), 'es');
                return (r * dir) || String(a.nombre).localeCompare(String(b.nombre), 'es');
            });
        }

        /** Cantidad efectiva de una fila: lo escrito, o el sugerido. */
        function _psCantidad(f) {
            var v = _ps.cantidades[f.id];
            if (typeof v === 'number' && isFinite(v)) return v;
            return (typeof f.sugerido === 'number') ? f.sugerido : 0;
        }

        /** Resumen de lo seleccionado: { productos, total, sinPrecio }. */
        function pedidoSugeridoResumen(filas, seleccion, cantidadDe) {
            var r = { productos: 0, total: 0, sinPrecio: 0 };
            (filas || []).forEach(function(f) {
                if (!seleccion || !seleccion[f.id]) return;
                var q = cantidadDe(f);
                if (!(q > 0)) return;
                r.productos++;
                if (typeof f.precio === 'number') r.total += q * f.precio;
                else r.sinPrecio++;
            });
            r.total = Math.round(r.total * 100) / 100;
            return r;
        }

        function _psFilasBase() {
            return pedidoSugeridoFilas(typeof products !== 'undefined' ? products : [], { soloBajo: _ps.soloBajo, grupo: _ps.grupo, fuente: _ps.fuente });
        }

        function _psInicializarSeleccion() {
            if (_ps.seleccion) return;
            // Primera vez en la sesión: todo lo que tiene sugerido > 0 ya va
            // marcado — es lo que se pide 9 de cada 10 veces; se desmarca lo que no.
            _ps.seleccion = {};
            pedidoSugeridoFilas(typeof products !== 'undefined' ? products : [], { soloBajo: true, fuente: _ps.fuente }).forEach(function(f) {
                _ps.seleccion[f.id] = true;
            });
        }

        function _psFiltradas() {
            var base = _psFilasBase();
            if (_ps.busqueda && typeof _motorPedidoSugerido !== 'undefined') {
                base = _motorPedidoSugerido.buscar(base, _ps.busqueda).items;
            }
            return pedidoSugeridoOrdenar(base, _ps.orden.campo, _ps.orden.dir);
        }

        // D6 (v5.61) — total de documento y precios con 2 decimales siempre ($24,467.50), con el formateador
        // común de js/00. Solo presentación: el Excel y el pedido llevan los mismos números de antes.
        function _psMoneda(n) {
            var v = Number(n) || 0;
            return (typeof biDinero === 'function') ? biDinero(v) : '$' + v.toFixed(2);
        }

        // v5.61 — propuesta 3.8: un solo «Ordenar por ▾» con los 4 campos × 2 sentidos, en lugar de 4 chips
        // que se cortaban a 360 px (H11). Misma función de orden (pedidoSugeridoOrdenar) y mismo estado (_ps.orden).
        var PS_ORDENES = [
            ['nombre', 1, 'Producto (A–Z)'], ['nombre', -1, 'Producto (Z–A)'],
            ['sugerido', -1, 'Sugerido (mayor primero)'], ['sugerido', 1, 'Sugerido (menor primero)'],
            ['enStock', 1, 'En stock (menor primero)'], ['enStock', -1, 'En stock (mayor primero)'],
            ['proveedor', 1, 'Proveedor (A–Z)'], ['proveedor', -1, 'Proveedor (Z–A)']
        ];
        function _psOrdenValor() { return _ps.orden.campo + ':' + (_ps.orden.dir === -1 ? -1 : 1); }
        function _psOrdenarHtml() {
            var v = _psOrdenValor();
            return '<label class="mc-pill mc-pill--select ps-ordenar">'
                 + '<i class="fa-solid fa-sort ps-ordenar__ico" aria-hidden="true"></i>'
                 + '<select id="psOrdenSel" onchange="pedidoSugeridoOrden(this.value)" aria-label="Ordenar por">'
                 + PS_ORDENES.map(function(o) {
                       var val = o[0] + ':' + o[1];
                       return '<option value="' + val + '"' + (val === v ? ' selected' : '') + '>' + o[2] + '</option>';
                   }).join('')
                 + '</select><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></label>';
        }
        /** «Ordenar por ▾»: 'campo:dir' (p. ej. 'sugerido:-1'). Un valor desconocido no cambia nada. */
        function pedidoSugeridoOrden(valor) {
            var m = /^(nombre|enStock|sugerido|proveedor):(-?1)$/.exec(String(valor || ''));
            if (!m) return false;
            _ps.orden = { campo: m[1], dir: Number(m[2]) };
            _psRepintar();
            return true;
        }

        // v5.61 — en escritorio (≥ 1280 px) la lista es una TABLA con selección por fila; en teléfono y
        // tableta, tarjetas compactas. Misma decisión y mismo ancho que el panel de Recetario (D8-B).
        function _psEsTabla() {
            return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1280px)').matches;
        }

        function _psNum(n) {
            if (typeof n !== 'number') return '—';
            return String(Math.round(n * 100) / 100);
        }

        /**
         * v5.38 — tarjeta DENSA (encargo «Ultra Pro Emerald»): una sola fila de
         * ~60 px. El nombre tiene todo el ancho libre (hasta 2 renglones, ya no
         * se corta a los 12 caracteres); Stock y Mín van apilados en una
         * columna de cifras mono; «Pedir» es el campo editable. El estado
         * (crítico / bajo) es una marca mínima: borde izquierdo de color Y la
         * palabra en 9 px — el color nunca va solo.
         */
        function _psEstado(f) {
            if (typeof f.enStock !== 'number' || typeof f.minimo !== 'number' || !(f.minimo > 0)) return null;
            if (f.enStock < f.minimo / 2) return { clase: 'critico', txt: 'Crítico' };
            if (f.enStock < f.minimo) return { clase: 'bajo', txt: 'Bajo' };
            return null;
        }

        function _psCheckHtml(f, sel) {
            return '<button type="button" class="ps-check' + (sel ? ' ps-check--on' : '') + '" role="checkbox" aria-checked="' + sel + '"'
                 + ' data-ps-accion="marcar" data-ps-pid="' + escapeHtml(String(f.id)) + '" aria-label="Incluir ' + escapeHtml(f.nombre) + ' en el pedido">'
                 + '<span class="ps-check__c" aria-hidden="true">' + (sel ? '<i class="fa-solid fa-check"></i>' : '') + '</span></button>';
        }
        function _psInputHtml(f, q) {
            return '<input type="text" inputmode="decimal" class="ps-input" value="' + (q > 0 ? q : 0) + '"'
                 + ' data-ps-pid="' + escapeHtml(String(f.id)) + '" aria-label="Cantidad a pedir de ' + escapeHtml(f.nombre) + '">';
        }
        function _psNombreHtml(f) {
            return (typeof resaltarBusqueda === 'function' ? resaltarBusqueda(f.nombre, _ps.busqueda) : escapeHtml(f.nombre));
        }
        function _psMetaHtml(f, est, conSugerido) {
            return '<div class="ps-card__meta"><span class="ps-card__cod">' + escapeHtml(String(f.id)) + '</span>'
                 + (f.unidad ? '<span class="ps-uom">' + escapeHtml(f.unidad) + '</span>' : '')
                 + (est ? '<span class="ps-estado ps-estado--' + est.clase + '">' + est.txt + '</span>' : '')
                 + (conSugerido ? '<span class="ps-card__sug">Sug. <span class="num">' + _psNum(f.sugerido) + '</span></span>' : '') + '</div>';
        }
        /** Importe de la fila (cantidad × precio) o null si el producto no tiene precio válido. */
        function _psImporte(f, q) { return (typeof f.precio === 'number') ? Math.round(q * f.precio * 100) / 100 : null; }

        /**
         * v5.61 — tarjeta del TELÉFONO en tres líneas (propuesta 3.8, H12):
         *   1 · casilla · nombre (2 renglones)          · Pedir
         *   2 · código · unidad · estado · sugerido      ·
         *   3 · proveedor en SU línea (antes se cortaba a 1 carácter) · Stock y Mín
         * Mismos datos, mismos data-ps-* y la misma casilla de selección.
         */
        function _psTarjeta(f) {
            var sel = !!(_ps.seleccion && _ps.seleccion[f.id]);
            var q = _psCantidad(f);
            var id = escapeHtml(String(f.id));
            var est = _psEstado(f);
            var h = '<div class="ps-card' + (sel ? ' ps-card--sel' : '') + (est ? ' ps-card--' + est.clase : '') + '" data-sbx-item data-ps-card="' + id + '">';
            h += _psCheckHtml(f, sel);
            h += '<div class="ps-card__info"><div class="ps-card__nom">' + _psNombreHtml(f) + '</div>' + _psMetaHtml(f, est, true) + '</div>';
            h += '<label class="ps-card__cant"><span class="ps-card__etq">Pedir</span>' + _psInputHtml(f, q) + '</label>';
            h += '<div class="ps-card__pie">'
               + '<span class="ps-card__prov' + (f.proveedor ? '' : ' ps-card__prov--sin') + '"' + (f.proveedor ? ' title="' + escapeHtml(f.proveedor) + '"' : '') + '>'
               + '<i class="fa-solid fa-truck" aria-hidden="true"></i><span>' + (f.proveedor ? escapeHtml(f.proveedor) : 'Sin proveedor') + '</span></span>'
               + '<span class="ps-card__cifras">'
               + '<span class="ps-card__num"><span class="ps-card__etq">' + (_ps.fuente === 'conteo' ? 'Conteo' : 'Stock') + '</span><b class="num' + (typeof f.enStock === 'number' && f.enStock < f.minimo ? ' ps-bajo' : '') + '">' + _psNum(f.enStock) + '</b></span>'
               + '<span class="ps-card__num ps-card__num--muted"><span class="ps-card__etq">Mín</span><span class="num">' + _psNum(f.minimo) + '</span></span>'
               + '</span></div>';
            h += '</div>';
            return h;
        }

        /** Encabezado ordenable de la tabla: el mismo data-ps-orden de siempre (mismo campo invierte el sentido). */
        function _psTh(campo, texto, clase) {
            var on = _ps.orden.campo === campo;
            var sentido = on ? (_ps.orden.dir === 1 ? 'ascending' : 'descending') : 'none';
            return '<th scope="col" class="' + (clase || '') + '" aria-sort="' + sentido + '">'
                 + '<button type="button" class="ps-tabla__orden' + (on ? ' ps-tabla__orden--on' : '') + '" data-ps-orden="' + campo + '">' + texto
                 + (on ? ' <span aria-hidden="true">' + (_ps.orden.dir === 1 ? '↑' : '↓') + '</span>' : ' <i class="fa-solid fa-sort" aria-hidden="true"></i>') + '</button></th>';
        }

        /**
         * v5.61 — ESCRITORIO: tabla con selección por fila (propuesta 3.8). Tocar cualquier parte de la
         * fila (que no sea el campo Pedir) la marca o desmarca; la casilla sigue siendo el control
         * accesible con teclado. Importe = Pedir × Precio, igual que el total de la barra.
         */
        function _psTablaHtml(filas, todas) {
            var nSel = todas.filter(function(f) { return _ps.seleccion && _ps.seleccion[f.id]; }).length;
            var todo = todas.length && nSel === todas.length, alguno = nSel > 0 && !todo;
            var h = '<div class="ps-tabla-wrap"><table class="ps-tabla"><caption class="sbx-sr">Pedido sugerido: marca los productos y ajusta la cantidad a pedir</caption><thead><tr>'
                  + '<th scope="col" class="ps-tabla__sel"><button type="button" class="ps-check' + (todo ? ' ps-check--on' : '') + '" role="checkbox"'
                  + ' aria-checked="' + (todo ? 'true' : (alguno ? 'mixed' : 'false')) + '" data-ps-accion="todos" aria-label="Marcar o quitar todos">'
                  + '<span class="ps-check__c" aria-hidden="true">' + (todo ? '<i class="fa-solid fa-check"></i>' : (alguno ? '<span class="ps-check__medio"></span>' : '')) + '</span></button></th>'
                  + _psTh('nombre', 'Producto', 'ps-tabla__prod') + _psTh('proveedor', 'Proveedor', 'ps-tabla__prov')
                  + _psTh('enStock', _ps.fuente === 'conteo' ? 'Conteo' : 'Stock', 'ps-tabla__n')
                  + '<th scope="col" class="ps-tabla__n">Mín</th>'
                  + _psTh('sugerido', 'Sugerido', 'ps-tabla__n')
                  + '<th scope="col" class="ps-tabla__n">Pedir</th><th scope="col" class="ps-tabla__n">Precio</th><th scope="col" class="ps-tabla__n">Importe</th>'
                  + '</tr></thead><tbody>';
            filas.forEach(function(f) {
                var sel = !!(_ps.seleccion && _ps.seleccion[f.id]);
                var q = _psCantidad(f), est = _psEstado(f), imp = _psImporte(f, q);
                var id = escapeHtml(String(f.id));
                h += '<tr class="ps-fila' + (sel ? ' ps-fila--sel' : '') + (est ? ' ps-fila--' + est.clase : '') + '" data-sbx-item data-ps-fila="' + id + '">'
                   + '<td class="ps-tabla__sel">' + _psCheckHtml(f, sel) + '</td>'
                   + '<td class="ps-tabla__prod"><div class="ps-card__nom">' + _psNombreHtml(f) + '</div>' + _psMetaHtml(f, est) + '</td>'
                   + '<td class="ps-tabla__prov">' + (f.proveedor ? escapeHtml(f.proveedor) : '<span class="ps-tabla__vacio">Sin proveedor</span>') + '</td>'
                   + '<td class="ps-tabla__n num' + (typeof f.enStock === 'number' && f.enStock < f.minimo ? ' ps-bajo' : '') + '">' + _psNum(f.enStock) + '</td>'
                   + '<td class="ps-tabla__n num">' + _psNum(f.minimo) + '</td>'
                   + '<td class="ps-tabla__n num">' + _psNum(f.sugerido) + '</td>'
                   + '<td class="ps-tabla__n ps-tabla__cant">' + _psInputHtml(f, q) + '</td>'
                   + '<td class="ps-tabla__n num">' + (typeof f.precio === 'number' ? _psMoneda(f.precio) : '<span class="ps-tabla__vacio">sin precio</span>') + '</td>'
                   + '<td class="ps-tabla__n num" data-ps-importe="' + id + '">' + (imp === null ? '—' : _psMoneda(imp)) + '</td>'
                   + '</tr>';
            });
            return h + '</tbody></table></div>';
        }

        function _renderPedidoSugeridoResultados() {
            var filas = _psFiltradas();
            var todas = _psFilasBase();
            var tabla = _psEsTabla();
            var nSel = todas.filter(function(f) { return _ps.seleccion && _ps.seleccion[f.id]; }).length;
            var cuenta = nSel + ' seleccionado' + (nSel === 1 ? '' : 's');
            var h = '<div class="ps-micro"><span>' + filas.length + ' producto' + (filas.length === 1 ? '' : 's') + ' sugerido' + (filas.length === 1 ? '' : 's') + '</span>'
                  // En la tabla, «marcar todos» es la casilla del encabezado: aquí solo se cuenta.
                  + (tabla ? '<span class="ps-micro__n">' + cuenta + '</span>'
                           : '<button type="button" class="ps-micro__sel" data-ps-accion="todos">' + cuenta
                             + ' · ' + (nSel === todas.length && todas.length ? 'quitar todos' : 'marcar todos') + '</button>') + '</div>';
            if (!filas.length) {
                h += '<div class="ps-vacio"><i class="fa-solid fa-circle-check" aria-hidden="true"></i>'
                   + '<div class="ps-vacio__t">' + (_ps.busqueda ? 'Sin coincidencias' : (_ps.soloBajo ? 'Nada que pedir' : 'Sin productos con mínimo')) + '</div>'
                   + '<div class="ps-vacio__s">' + (_ps.busqueda ? 'Prueba con otra palabra o quita el filtro de grupo.'
                        : (_ps.soloBajo ? 'Ningún producto está por debajo de su stock mínimo.' : 'Define el stock mínimo en el catálogo para que aparezcan aquí.')) + '</div></div>';
            } else if (tabla) {
                h += _psTablaHtml(filas, todas);
            } else {
                h += '<div class="ps-lista">' + filas.map(_psTarjeta).join('') + '</div>';
            }
            return { html: h, coincidencias: filas.length, total: todas.length };
        }

        function _psBarraInferior() {
            var r = pedidoSugeridoResumen(_psFilasBase(), _ps.seleccion, _psCantidad);
            return '<div class="ps-pie" id="ps-pie">'
                 + '<div class="ps-pie__txt"><b>' + r.productos + ' producto' + (r.productos === 1 ? '' : 's') + '</b>'
                 + ' · Total est. <b class="num">' + _psMoneda(r.total) + '</b>'
                 + (r.sinPrecio ? '<span class="ps-pie__nota">' + r.sinPrecio + ' sin precio</span>' : '') + '</div>'
                 + '<button type="button" class="ps-pie__btn" data-ps-accion="generar"' + (r.productos ? '' : ' disabled') + '>'
                 + 'Generar pedido <i class="fa-solid fa-cart-shopping" aria-hidden="true"></i></button>'
                 + '</div>';
        }

        function renderPedidoSugeridoTab() {
            _psInicializarSeleccion();
            var grupos = [];
            (typeof products !== 'undefined' ? products : []).forEach(function(p) {
                if (typeof p.stockMinimo === 'number' && p.stockMinimo > 0) {
                    var g = p.group || 'General';
                    if (grupos.indexOf(g) === -1) grupos.push(g);
                }
            });
            grupos.sort(function(a, b) { return a.localeCompare(b, 'es'); });
            var h = '<div class="ps-pantalla">';
            // v5.47 — esta ES la pestaña Pedidos: encabezado común sin Volver y acceso al historial de lo generado.
            // v5.71 — rediseño Pedidos (opción A): cabecera con ⋮ (Pedidos generados · Exportar Excel), acceso
            // compacto al historial, base de la existencia como selector de dos mitades y UNA franja de filtros.
            // Mismas funciones, mismos ids y mismos data-ps-accion que antes; solo cambia el acomodo.
            h += UI.cabecera('Pedidos', 'Productos bajo su mínimo y cuánto reponer.')
                   .replace(/<\/header>$/, pedidosMenuHtml() + '</header>');
            h += '<button type="button" class="ps-acceso" id="psHistorialBtn" onclick="abrirHistorialPedidos()">'
               + '<i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i><span>Pedidos generados</span>'
               + '<b class="num">' + (typeof orders !== 'undefined' ? orders.length : 0) + '</b><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>';
            // v5.50 — base de la existencia: la del sistema o el conteo total de todas las áreas.
            if (_ps.fuente === 'conteo' && !_psPuedeConteo()) _ps.fuente = 'sistema';
            var _psConteo = _ps.fuente === 'conteo';
            var _psSinConteo = _psConteo ? pedidoSugeridoFilas(typeof products !== 'undefined' ? products : [], { soloBajo: false, fuente: 'conteo' })
                                           .filter(function(f) { return f.sinConteo; }).length : 0;
            if (_psPuedeConteo()) h += '<div class="fvs-tabs ps-fuente" role="group" aria-label="Base de la existencia">'
               + '<button type="button" class="fvs-tab' + (!_psConteo ? ' fvs-tab--on' : '') + '" aria-pressed="' + !_psConteo + '" data-ps-accion="fuente" data-ps-fuente="sistema"'
               + ' aria-label="Existencia del sistema"><i class="fa-solid fa-boxes-stacked" aria-hidden="true"></i><span>Sistema</span></button>'
               + '<button type="button" class="fvs-tab' + (_psConteo ? ' fvs-tab--on' : '') + '" aria-pressed="' + _psConteo + '" data-ps-accion="fuente" data-ps-fuente="conteo"'
               + ' aria-label="Conteo de todas las áreas"><i class="fa-solid fa-list-check" aria-hidden="true"></i><span>Conteo</span></button>'
               + '</div>';
            if (_psPuedeConteo()) h += '<p class="ps-fuente__nota" id="psFuenteNota">' + (_psConteo
                 ? 'Usando el conteo físico del inventario en curso (todas las áreas). ' + (_psSinConteo ? _psSinConteo + ' producto' + (_psSinConteo === 1 ? '' : 's') + ' con mínimo sin conteo: no se sugieren.' : 'Todos los productos con mínimo tienen conteo.')
                 : 'Usando la existencia del sistema (arrastre + compras − ventas).') + '</p>';
            h += '<div class="ps-filtros" role="group" aria-label="Filtros">'
               + '<button type="button" class="mc-pill' + (_ps.soloBajo ? ' mc-pill--on' : '') + '" aria-pressed="' + _ps.soloBajo + '" data-ps-accion="bajo">Bajo stock</button>'
               + '<label class="mc-pill mc-pill--select' + (_ps.grupo ? ' mc-pill--on' : '') + '"><span class="sbx-sr">Grupo</span>'
               + '<select onchange="pedidoSugeridoGrupo(this.value)" aria-label="Filtrar por grupo">'
               + '<option value="">Grupos</option>'
               + grupos.map(function(g) { return '<option value="' + escapeHtml(g) + '"' + (g === _ps.grupo ? ' selected' : '') + '>' + escapeHtml(g) + '</option>'; }).join('')
               + '</select><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></label>'
               + _psOrdenarHtml()
               + '</div>';
            h += BusquedaUI.barra('pedsug', { placeholder: 'Buscar por nombre, código o proveedor', etiqueta: 'Buscar en el pedido sugerido' });
            h += BusquedaUI.region('pedsug', _renderPedidoSugeridoResultados().html);
            h += _psBarraInferior();
            h += '</div>';
            return h;
        }

        // ── v5.71 — ⋮ de Pedidos y del historial de pedidos ───────────────────
        // Mismo componente que Productos/Recetario (.rec-menu). Un solo controlador para los dos menús
        // (nunca están a la vez en pantalla). Llama a las MISMAS funciones de antes: abrirHistorialPedidos,
        // exportarPedidoSugeridoExcel (conserva el id #psExportBtn) y deleteAllOrders (solo administrador,
        // con su confirmación). Sin manejadores en línea: delegación por data-psm-*.
        var _psmAbierto = false;
        function _psmHtml(id, etiqueta, items) {
            _psmAbierto = false;   // cada pintado arranca con el menú cerrado
            return '<div class="rec-menu ps-menu" data-psm-wrap>'
                 + '<button type="button" class="rec-menu__btn" id="' + id + 'Btn" data-psm-btn aria-haspopup="menu" aria-controls="' + id + 'Lista"'
                 + ' aria-expanded="false" aria-label="' + etiqueta + '" title="' + etiqueta + '"><i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i></button>'
                 + '<div class="rec-menu__lista" id="' + id + 'Lista" role="menu" aria-label="' + etiqueta + '" hidden>' + items + '</div></div>';
        }
        /** ⋮ de la pantalla Pedidos: Pedidos generados (n) · Exportar Excel (si tiene permiso). */
        function pedidosMenuHtml() {
            var n = (typeof orders !== 'undefined' ? orders.length : 0);
            var items = '<button type="button" role="menuitem" class="rec-menu__item" data-psm-accion="historial">'
                      + '<i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i><span>Pedidos generados (' + n + ')</span></button>';
            if (_psPuedeExportar()) items += '<button type="button" role="menuitem" class="rec-menu__item" id="psExportBtn" data-psm-accion="exportar"'
                      + ' aria-label="Exportar pedido sugerido a Excel" title="Descargar en Excel todos los productos con pedido sugerido">'
                      + '<i class="fa-solid fa-file-excel" aria-hidden="true"></i><span>Exportar Excel</span></button>';
            return _psmHtml('psMenu', 'Acciones de pedidos', items);
        }
        /** ⋮ de Historial → Pedidos: solo administrador (Eliminar todos los pedidos). */
        function historialPedidosMenuHtml() {
            if (typeof isAdmin !== 'function' || !isAdmin()) return '';
            var n = (typeof orders !== 'undefined' ? orders.length : 0);
            return _psmHtml('hpMenu', 'Acciones del historial de pedidos',
                '<button type="button" role="menuitem" class="rec-menu__item rec-menu__item--peligro" data-psm-accion="eliminar-todos"'
                + ' aria-label="Eliminar todos los pedidos"' + (n ? '' : ' disabled') + '>'
                + '<i class="fa-solid fa-trash" aria-hidden="true"></i><span>Eliminar todos los pedidos</span></button>');
        }
        // v5.79 — «Eliminar historial» de conteos vive en el ⋮ del encabezado de Historial (igual que en Pedidos).
        function historialInventariosMenuHtml() {
            if (typeof isAdmin !== 'function' || !isAdmin()) return '';
            var n = (typeof inventories !== 'undefined' ? inventories.length : 0);
            return _psmHtml('hiMenu', 'Acciones del historial de conteos',
                '<button type="button" role="menuitem" class="rec-menu__item rec-menu__item--peligro" data-psm-accion="eliminar-conteos"'
                + ' aria-label="Eliminar todo el historial de conteos"' + (n ? '' : ' disabled') + '>'
                + '<i class="fa-solid fa-trash" aria-hidden="true"></i><span>Eliminar historial de conteos</span></button>');
        }
        function _psmPintar(enfocar) {
            var w = document.querySelector('[data-psm-wrap]');
            if (!w) return;
            var l = w.querySelector('.rec-menu__lista'), b = w.querySelector('[data-psm-btn]');
            if (l) l.hidden = !_psmAbierto;
            if (b) b.setAttribute('aria-expanded', _psmAbierto ? 'true' : 'false');
            if (_psmAbierto && l) { var it = l.querySelector('[role="menuitem"]:not([disabled])'); if (it && it.focus) it.focus(); }
            else if (enfocar && b && b.focus) b.focus();
        }
        if (typeof document !== 'undefined' && document.addEventListener) {
            document.addEventListener('click', function(e) {
                var t = e.target && e.target.closest ? e.target : null;
                if (!t) return;
                if (t.closest('[data-psm-btn]')) { _psmAbierto = !_psmAbierto; _psmPintar(false); return; }
                var item = t.closest('[data-psm-accion]');
                if (item) {
                    _psmAbierto = false; _psmPintar(false);
                    if (item.disabled) return;
                    var acc = item.getAttribute('data-psm-accion');
                    if (acc === 'historial') abrirHistorialPedidos();
                    else if (acc === 'exportar') exportarPedidoSugeridoExcel();
                    else if (acc === 'eliminar-todos') deleteAllOrders();
                    else if (acc === 'eliminar-conteos') deleteAllInventories();   // v5.79
                    else if (acc === 'fvs-exportar') exportarDiferenciasExcel();   // v5.73 — ⋮ de Físico vs Sistema
                    return;
                }
                if (_psmAbierto && !t.closest('[data-psm-wrap]')) { _psmAbierto = false; _psmPintar(false); }
            });
            document.addEventListener('keydown', function(e) {
                if (!_psmAbierto) return;
                if (e.key === 'Escape') { _psmAbierto = false; _psmPintar(true); return; }
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    var items = Array.prototype.slice.call(document.querySelectorAll('[data-psm-wrap] [role="menuitem"]:not([disabled])'));
                    if (!items.length) return;
                    e.preventDefault();
                    var k = items.indexOf(document.activeElement);
                    k = e.key === 'ArrowDown' ? (k + 1) % items.length : (k - 1 + items.length) % items.length;
                    items[k].focus();
                }
            });
        }

        function _psRepintar() {
            if (typeof BusquedaUI !== 'undefined') BusquedaUI.refrescar('pedsug', { sinAnimacion: false });
            var pie = document.getElementById('ps-pie');
            if (pie) pie.outerHTML = _psBarraInferior();
            // El selector vive fuera de la región: si se ordenó desde la tabla, se pone al día.
            var sel = document.getElementById('psOrdenSel');
            if (sel && sel.value !== _psOrdenValor()) sel.value = _psOrdenValor();
        }

        /** v5.61 — refleja en pantalla, sin repintar la lista, que un producto quedó marcado (al escribir su cantidad). */
        function _psMarcarEnPantalla(pid, on) {
            var q = (typeof CSS !== 'undefined' && CSS.escape) ? CSS.escape(pid) : String(pid).replace(/["\\]/g, '\\$&');
            Array.prototype.forEach.call(document.querySelectorAll('.ps-check[data-ps-pid="' + q + '"]'), function(b) {
                b.classList.toggle('ps-check--on', on);
                b.setAttribute('aria-checked', on ? 'true' : 'false');
                var c = b.querySelector('.ps-check__c'); if (c) c.innerHTML = on ? '<i class="fa-solid fa-check"></i>' : '';
                var cont = b.closest('[data-ps-card],[data-ps-fila]');
                if (cont) cont.classList.toggle(cont.hasAttribute('data-ps-fila') ? 'ps-fila--sel' : 'ps-card--sel', on);
            });
        }

        function pedidoSugeridoGrupo(g) { _ps.grupo = String(g || ''); renderTab(); }

        function abrirPedidoSugerido() { switchTab('pedidos'); }   // v5.47: Pedidos ES el pedido sugerido

        // ══════════════════════════════════════════════════════════════════════
        //  v5.37 — EXPORTAR EL PEDIDO SUGERIDO A EXCEL
        //  ────────────────────────────────────────────────────────────────────
        //  Pedido de Eduardo (1-nov-2026): «exportar en Excel todos los
        //  productos con pedido sugerido». Alcance FIJO: todos los productos con
        //  sugerido > 0 (pedidoSugeridoFilas con soloBajo). No lo recortan el
        //  filtro de grupo, la búsqueda ni la selección: el archivo es la lista
        //  completa de lo que hace falta pedir.
        //  Columnas: Grupo · ID · Descripción · Unidad · Proveedor · Existencia ·
        //            Stock mínimo · Pedido sugerido · Cantidad a pedir · Precio ·
        //            Total estimado
        //    Cantidad a pedir = la que se escribió en pantalla, o el sugerido.
        //    Total estimado   = Cantidad a pedir × Precio (2 decimales). Sin
        //                       precio → Precio y Total VACÍOS (no se inventan).
        //  SOLO LEE: no escribe en el catálogo, el carrito ni Firestore.
        // ══════════════════════════════════════════════════════════════════════
        var PS_EXPORT_COLUMNAS = ['Grupo', 'ID', 'Descripción', 'Unidad', 'Proveedor', 'Existencia', 'Stock mínimo',
                                  'Pedido sugerido', 'Cantidad a pedir', 'Precio', 'Total estimado'];
        var _psExport = { enCurso: false };

        function pedidoSugeridoExportNombre(fecha) {
            var d = fecha || new Date();
            var p = function(n) { return (n < 10 ? '0' : '') + n; };
            return 'Pedido_Sugerido_' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '.xlsx';
        }

        /** Pura: filas del Excel, ordenadas por grupo y nombre. cantidadDe(fila) → cantidad a pedir. */
        function pedidoSugeridoExportFilas(filas, cantidadDe) {
            var num = function(v) { return typeof v === 'number' && isFinite(v); };
            return (filas || []).filter(function(f) { return f && num(f.sugerido) && f.sugerido > 0; })
                .slice().sort(function(a, b) {
                    return String(a.grupo).localeCompare(String(b.grupo), 'es') || String(a.nombre).localeCompare(String(b.nombre), 'es')
                        || String(a.id).localeCompare(String(b.id), 'es');
                })
                .map(function(f) {
                    var q = cantidadDe ? cantidadDe(f) : f.sugerido;
                    if (!num(q) || q < 0) q = f.sugerido;
                    var precio = (num(f.precio) && f.precio >= 0) ? f.precio : null;
                    var total = precio !== null ? Math.round(q * precio * 100) / 100 : null;
                    return { grupo: f.grupo || 'General', id: String(f.id), descripcion: String(f.nombre || ''), unidad: f.unidad || '',
                             proveedor: f.proveedor || '', existencia: num(f.enStock) ? f.enStock : null, minimo: num(f.minimo) ? f.minimo : null,
                             sugerido: f.sugerido, cantidad: q, precio: precio, total: total };
                });
        }

        /** Arma el libro (sin escribirlo). X = la librería XLSX. */
        function pedidoSugeridoExportLibro(X, filas, info) {
            var aoa = [PS_EXPORT_COLUMNAS.slice()];
            filas.forEach(function(f) {
                aoa.push([f.grupo, f.id, f.descripcion, f.unidad, f.proveedor, f.existencia, f.minimo, f.sugerido, f.cantidad, f.precio, f.total]);
            });
            var ws = X.utils.aoa_to_sheet(aoa);
            var CANT = '#,##0.00#;-#,##0.00#;0.00', MON = '"$"#,##0.00;-"$"#,##0.00;"$"0.00';
            var fmt = { 5: CANT, 6: CANT, 7: CANT, 8: CANT, 9: MON, 10: MON };
            for (var r = 1; r < aoa.length; r++) {
                ws[X.utils.encode_cell({ r: r, c: 1 })] = { t: 's', v: filas[r - 1].id };   // "0012" sigue siendo "0012"
                for (var c = 5; c <= 10; c++) {
                    var ref = X.utils.encode_cell({ r: r, c: c });
                    if (aoa[r][c] === null || aoa[r][c] === undefined) { delete ws[ref]; continue; }
                    ws[ref] = { t: 'n', v: aoa[r][c], z: fmt[c] };
                }
            }
            if (aoa.length > 1) {
                var rt = aoa.length;   // fila de total (índice 0-based)
                ws[X.utils.encode_cell({ r: rt, c: 9 })] = { t: 's', v: 'Total' };
                var suma = filas.reduce(function(a, f) { return a + (f.total || 0); }, 0);
                ws[X.utils.encode_cell({ r: rt, c: 10 })] = { t: 'n', v: Math.round(suma * 100) / 100, z: MON,
                    f: 'SUM(' + X.utils.encode_cell({ r: 1, c: 10 }) + ':' + X.utils.encode_cell({ r: rt - 1, c: 10 }) + ')' };
                ws['!ref'] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rt, c: PS_EXPORT_COLUMNAS.length - 1 } });
            }
            ws['!cols'] = [{ wch: 16 }, { wch: 10 }, { wch: 42 }, { wch: 10 }, { wch: 22 }, { wch: 12 }, { wch: 13 },
                           { wch: 16 }, { wch: 17 }, { wch: 12 }, { wch: 16 }];
            ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, filas.length), c: PS_EXPORT_COLUMNAS.length - 1 } }) };
            var sinPrecio = filas.filter(function(f) { return f.precio === null; }).length;
            var inf = [['Concepto', 'Valor'], ['Generado', info.generado || ''], ['Usuario', info.usuario || ''], ['Versión de la app', info.version || ''],
                       ['Productos con pedido sugerido', filas.length], ['Sin precio válido', sinPrecio],
                       ['Base de la existencia', info.fuente === 'conteo' ? 'Conteo físico del inventario en curso (suma de todas las áreas)' : 'Existencia del sistema (arrastre + compras − ventas)'],
                       ['Alcance', 'Todos los productos con pedido sugerido (existencia por debajo del stock mínimo). No lo recortan el filtro de grupo, la búsqueda ni la selección.'],
                       ['Pedido sugerido', 'Redondeo hacia arriba de (Stock mínimo − Existencia) en unidades de compra (la misma cifra de la pantalla).'],
                       ['Cantidad a pedir', 'La cantidad escrita en la pantalla; si no se cambió, el pedido sugerido.'],
                       ['Total estimado', 'Cantidad a pedir × Precio. Vacío = el producto no tiene precio válido en el catálogo (no se inventa).']];
            var wsI = X.utils.aoa_to_sheet(inf);
            wsI['!cols'] = [{ wch: 30 }, { wch: 110 }];
            var wb = X.utils.book_new();
            X.utils.book_append_sheet(wb, ws, 'Pedido sugerido');
            X.utils.book_append_sheet(wb, wsI, 'Información');
            wb.Props = { Title: 'Pedido sugerido', Author: info.usuario || 'BarInventory', CreatedDate: new Date() };
            return wb;
        }

        function _psPuedeExportar() {
            return typeof hasPermission === 'function' && hasPermission('inventory.export');
        }

        /** Botón «Exportar Excel». Devuelve { ok, motivo, nombre?, filas? } (lo leen las pruebas). */
        function exportarPedidoSugeridoExcel() {
            if (_psExport.enCurso) return { ok: false, motivo: 'en_curso' };
            if (!_psPuedeExportar()) { showNotification('⚠️ No tienes permiso para exportar'); return { ok: false, motivo: 'sin_permiso' }; }
            if (typeof XLSX === 'undefined') { showNotification('⏳ Cargando la librería de Excel… intenta en unos segundos'); return { ok: false, motivo: 'sin_xlsx' }; }
            var filas = pedidoSugeridoExportFilas(pedidoSugeridoFilas(typeof products !== 'undefined' ? products : [], { soloBajo: true, fuente: _ps.fuente }), _psCantidad);
            if (!filas.length) { showNotification('ℹ️ Ningún producto tiene pedido sugerido'); return { ok: false, motivo: 'sin_filas' }; }
            _psExport.enCurso = true;
            try {
                var ahora = new Date();
                var cuenta = (typeof _auth !== 'undefined' && _auth && _auth.currentUser) ? _auth.currentUser : null;
                var info = { fuente: _ps.fuente, generado: ahora.toLocaleString('es-MX', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
                             usuario: cuenta ? (cuenta.email || cuenta.uid) : ((typeof currentUserUid !== 'undefined' && currentUserUid) ? currentUserUid : 'Sin sesión'),
                             version: (typeof _exVersionApp === 'function') ? _exVersionApp() : '' };
                var nombre = pedidoSugeridoExportNombre(ahora);
                var bytes = XLSX.write(pedidoSugeridoExportLibro(XLSX, filas, info), { bookType: 'xlsx', type: 'array', compression: true });
                var fijo = (typeof existenciasExportCongelar === 'function') ? existenciasExportCongelar(XLSX, bytes, 1) : null;
                if (typeof _fvsDescargar === 'function') _fvsDescargar(fijo || bytes, nombre);
                else if (typeof _exDescargar === 'function') _exDescargar(fijo || bytes, nombre);
                var sinPrecio = filas.filter(function(f) { return f.precio === null; }).length;
                showNotification('✅ ' + nombre + ' — ' + filas.length + ' producto(s)' + (sinPrecio ? ' · ' + sinPrecio + ' sin precio' : ''));
                return { ok: true, motivo: null, nombre: nombre, filas: filas };
            } catch (e) {
                console.error('[PedidoSugerido] Error al generar el Excel:', e);
                showNotification('❌ No se pudo generar el Excel: ' + (e && e.message ? e.message : e));
                return { ok: false, motivo: 'error_generar' };
            } finally {
                _psExport.enCurso = false;
            }
        }

        function pedidoSugeridoGenerar() {
            var filas = _psFilasBase();
            var elegidas = filas.filter(function(f) { return _ps.seleccion && _ps.seleccion[f.id] && _psCantidad(f) > 0; });
            if (!elegidas.length) { showNotification('Marca al menos un producto con cantidad'); return; }
            elegidas.forEach(function(f) { addToCart(f.id, _psCantidad(f)); });
            showNotification(elegidas.length + ' producto' + (elegidas.length === 1 ? '' : 's') + ' en el pedido');
            if (typeof openOrderModal === 'function') openOrderModal();
        }

        // ── Eventos (delegados, una sola vez) ──────────────────────────────
        if (typeof document !== 'undefined' && document.addEventListener) {
            document.addEventListener('click', function(e) {
                var el = e.target && e.target.closest ? e.target.closest('[data-ps-accion],[data-ps-orden]') : null;
                // v5.61 — tabla de escritorio: tocar la fila (fuera de la casilla, el campo Pedir u otro
                // control) la marca o desmarca, igual que la casilla.
                if (!el && e.target && e.target.closest) {
                    var fila = e.target.closest('[data-ps-fila]');
                    if (fila && !e.target.closest('input,button,select,label,a')) {
                        var fid = fila.getAttribute('data-ps-fila');
                        _psInicializarSeleccion();
                        if (_ps.seleccion[fid]) delete _ps.seleccion[fid]; else _ps.seleccion[fid] = true;
                        _psRepintar();
                        return;
                    }
                }
                if (!el || el.disabled) return;
                var orden = el.getAttribute('data-ps-orden');
                if (orden) {
                    _ps.orden = (_ps.orden.campo === orden) ? { campo: orden, dir: -_ps.orden.dir } : { campo: orden, dir: 1 };
                    _psRepintar();
                    return;
                }
                var acc = el.getAttribute('data-ps-accion');
                if (acc === 'marcar') {
                    var pid = el.getAttribute('data-ps-pid');
                    _psInicializarSeleccion();
                    if (_ps.seleccion[pid]) delete _ps.seleccion[pid]; else _ps.seleccion[pid] = true;
                    _psRepintar();
                } else if (acc === 'todos') {
                    var todas = _psFilasBase();
                    var todasMarcadas = todas.length && todas.every(function(f) { return _ps.seleccion[f.id]; });
                    todas.forEach(function(f) { if (todasMarcadas) delete _ps.seleccion[f.id]; else _ps.seleccion[f.id] = true; });
                    _psRepintar();
                } else if (acc === 'bajo') {
                    _ps.soloBajo = !_ps.soloBajo;
                    renderTab();
                } else if (acc === 'fuente') {
                    var nueva = el.getAttribute('data-ps-fuente') === 'conteo' ? 'conteo' : 'sistema';
                    if (nueva === 'conteo' && !_psPuedeConteo()) return;
                    if (nueva === _ps.fuente) return;
                    // Cambia la base → cambian los sugeridos: se vuelve a marcar lo que ahora hace falta y
                    // se descartan las cantidades escritas sobre la base anterior (ya no corresponden).
                    _ps.fuente = nueva; _ps.seleccion = null; _ps.cantidades = {};
                    renderTab();
                } else if (acc === 'generar') {
                    pedidoSugeridoGenerar();
                }
            });
            // Cantidad: se valida al salir del campo (no en cada tecla, para no
            // mover la lista bajo el dedo). Mismos límites que el conteo.
            document.addEventListener('change', function(e) {
                var t = e.target;
                if (!t || !t.classList || !t.classList.contains('ps-input')) return;
                var pid = t.getAttribute('data-ps-pid');
                var raw = String(t.value || '').trim().replace(/,/g, '.');
                var v = /e/i.test(raw) ? NaN : parseFloat(raw);
                if (!isFinite(v) || v < 0 || v > 9999) {
                    showNotification('⚠️ Cantidad no válida (0 a 9999)');
                    var f0 = _psFilasBase().find(function(x) { return x.id === pid; });
                    t.value = f0 ? _psCantidad(f0) : 0;
                    return;
                }
                _ps.cantidades[pid] = Math.round(v * 1000) / 1000;
                _psInicializarSeleccion();
                if (v > 0) { _ps.seleccion[pid] = true; _psMarcarEnPantalla(pid, true); }
                // v5.61 — el importe de la fila (tabla) se pone al día con la cantidad escrita.
                var fImp = _psFilasBase().find(function(x) { return x.id === pid; });
                var celda = fImp ? document.querySelector('[data-ps-importe="' + ((typeof CSS !== 'undefined' && CSS.escape) ? CSS.escape(pid) : pid) + '"]') : null;
                if (celda) { var imp = _psImporte(fImp, _psCantidad(fImp)); celda.textContent = imp === null ? '—' : _psMoneda(imp); }
                var pie = document.getElementById('ps-pie');
                if (pie) pie.outerHTML = _psBarraInferior();
            });
        }

        // v5.61 — si la ventana cruza los 1280 px con Pedidos abierto, se vuelve a pintar (tarjetas ↔ tabla).
        // Solo presentación; la selección y las cantidades viven en _ps y se conservan.
        if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
            try {
                var _psMq = window.matchMedia('(min-width: 1280px)');
                var _psAlCruzar = function() {
                    if (typeof activeTab !== 'undefined' && (activeTab === 'pedidos' || activeTab === 'pedido_sugerido') && typeof renderTab === 'function') renderTab();
                };
                if (_psMq.addEventListener) _psMq.addEventListener('change', _psAlCruzar);
                else if (_psMq.addListener) _psMq.addListener(_psAlCruzar);
            } catch (_) { /* sin matchMedia: tarjetas */ }
        }

        window.renderPedidoSugeridoTab = renderPedidoSugeridoTab;
        window.abrirPedidoSugerido = abrirPedidoSugerido;
        window.pedidoSugeridoGrupo = pedidoSugeridoGrupo;
        window.pedidoSugeridoOrden = pedidoSugeridoOrden;
        window.moduloCabecera = moduloCabecera;
        window.exportarPedidoSugeridoExcel = exportarPedidoSugeridoExcel;
        window.pedidosMenuHtml = pedidosMenuHtml;
        window.menuCabeceraHtml = _psmHtml;   // v5.73 — mismo ⋮ (y mismo controlador) para Físico vs Sistema
        window.historialPedidosMenuHtml = historialPedidosMenuHtml;
        window.historialInventariosMenuHtml = historialInventariosMenuHtml;
        window.pedidoSugeridoConteoTotal = pedidoSugeridoConteoTotal;
