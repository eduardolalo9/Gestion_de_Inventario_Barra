

        // ══════════════════════════════════════════════════════════════════════
        //  FASE 10 — VENTAS DEL POS (27/09/2026)
        //  ────────────────────────────────────────────────────────────────────
        //  Importa la hoja "Venta" del Excel real (export de Parrot), que es el
        //  insumo que le falta a la cadena del negocio:
        //
        //      Recetas!VENTA   = IF(Almacén="12", SUMIF(Venta!SKU, PV, Venta!Cantidad), 0)
        //      Recetas!CONSUMO = VENTA × Cantidad del ingrediente
        //      Tabla!Venta     = SUMIF(Recetas!Código insumo, Sap, Recetas!CONSUMO)
        //      Tabla!Total     = En Stock − Venta          ← stock teórico
        //      Pedido sugerido = IF(Total < Stock Mínimo, (Stock Mínimo − Total)/Conversión, 0)
        //
        //  ESTA FASE SOLO CARGA EL DATO. El cruce contra el Recetario (CONSUMO,
        //  stock teórico, desviación, pedido sugerido) es FASE 11 — decisión
        //  del propietario, para no mezclar importar con calcular.
        //
        //  Columnas reales verificadas (196 filas):
        //    Nombre, Tipo de artículo, Tipo, Precio actual, Cantidad,
        //    Precio promedio, Total artículos, Descuentos de artículo,
        //    Venta total, Impuestos, Venta neta, SKU
        //
        //  TRES COSAS QUE SE VERIFICARON EN EL ARCHIVO REAL Y QUE UN IMPORTADOR
        //  INGENUO SE COME:
        //
        //  1. Hay SKU REPETIDOS, y son legítimos: PVB1001270 aparece como
        //     "St Germain Sprit" (13) y "St Germain Spritz promo 2x1" (3).
        //     El SUMIF del Excel los SUMA: 16. Un mapa "el último gana"
        //     subcontaría en silencio, que es la peor clase de error. Aquí se
        //     suman, y hay prueba dedicada.
        //  2. La última fila es una NOTA al pie ("Nota: Esta tabla no toma en
        //     cuenta los descuentos de orden."), no un dato. Se descarta sin
        //     incidencia, igual que la fila de totales en Compras.
        //  3. NO se filtran las ventas por tipo de artículo. Importa TODO,
        //     incluidos alimentos: el filtro de barra ya se aplicó del lado de
        //     la receta (almacén 12). Si aquí se importara solo PVB, se
        //     perdería la BOHEMIA que consume la BARBACOA DE SHORT RIB.
        //
        //  EL PERIODO NO VIENE EN EL ARCHIVO. La hoja "Venta" no trae fecha en
        //  ninguna columna. La app propone la semana del inventario abierto y
        //  el admin la confirma o la cambia en la vista previa antes de
        //  guardar — mismo criterio que H-40 con la fecha de recuento: se
        //  propone algo válido, nunca se impone en silencio.
        //
        //  ── FASE 10B (30/09/2026) ─────────────────────────────────────────
        //  1. LA HOJA ES "Detalle". El reporte que exporta Parrot trae tres
        //     hojas: Resumen, Detalle y Cargos (verificado en los tres
        //     archivos reales: Ventas_05092026 y dos Ventas_17-09-2026). Las
        //     ventas por SKU están en "Detalle", con las mismas columnas que la
        //     hoja "Venta" del Formato. El importador anterior buscaba "Venta"
        //     y, al no encontrarla, tomaba la PRIMERA hoja — "Resumen" — y
        //     decía que no había ventas. Ya no se cae nunca a la primera hoja:
        //     sin "Detalle" (o "Venta" del Formato) no se importa y se dice.
        //  2. EL PERIODO ES UN RANGO DE FECHAS (inicio–fin); un solo día es
        //     inicio = fin. Un documento por periodo:
        //         ventas/{fechaInicio}_{fechaFin}
        //     Reglas del propietario:
        //       · Una fecha ya cargada NO se vuelve a subir: se bloquea con un
        //         mensaje que nombra la fecha ("La fecha 23/09/2026 ya se
        //         encuentra en el sistema"). Ya no existe "reimportar
        //         reemplaza" — el servidor lo refuerza: create sí, update no.
        //       · El rango debe caer dentro de una semana lunes–domingo: el
        //         reporte trae las cantidades sumadas, así que no se puede
        //         repartir por día entre dos semanas.
        //       · No se aceptan fechas futuras: cargar hoy "lunes a domingo"
        //         bloquearía para siempre los días que todavía no pasan.
        //     `ventas` en memoria es la SUMA de todos los periodos de la
        //     semana; así el consumo teórico (js/48) no cambia.
        //     Los documentos anteriores (id = semanaId, sin fechas) se leen
        //     como la semana completa: sus fechas cuentan como cargadas.
        // ══════════════════════════════════════════════════════════════════════

        const COLUMNAS_EXCEL_VENTAS = {
            nombre:     ['Nombre', 'nombre'],
            tipo:       ['Tipo de artículo', 'Tipo de articulo', 'tipo de articulo'],
            cantidad:   ['Cantidad', 'cantidad'],
            ventaNeta:  ['Venta neta', 'venta neta', 'VentaNeta'],
            sku:        ['SKU', 'sku', 'PV', 'pv']
        };

        // Tope defensivo alineado con la regla de Firestore (3,000 líneas):
        // la carta actual tiene 1,359 SKU, así que da holgura de sobra sin
        // acercarse al límite de 1 MB por documento.
        const VENTAS_MAX_LINEAS = 3000;

        /**
         * semanaVentasPorDefecto()
         * La semana que la app PROPONE al importar: la del inventario abierto
         * si lo hay (por su fecha de recuento), y si no, la semana en curso.
         * Es una propuesta — la vista previa la muestra y se puede cambiar.
         */
        function semanaVentasPorDefecto() {
            try {
                if (typeof _inventarioActivo !== 'undefined' && _inventarioActivo && _inventarioActivo.fechaRecuento) {
                    var s = semanaId(_inventarioActivo.fechaRecuento);
                    if (s) return s;
                }
            } catch (_) { /* sin inventario cargado: se cae a la semana en curso */ }
            return semanaId(new Date());
        }
        window.semanaVentasPorDefecto = semanaVentasPorDefecto;

        // ══════════════════════════════════════════════════════════════════════
        //  FASE 10B — HOJA Y PERIODO (funciones puras, probadas aparte)
        // ══════════════════════════════════════════════════════════════════════

        /**
         * _ventasElegirHoja(nombres)
         * "Detalle" es la hoja del reporte de Parrot; "Venta"/"Ventas" es la
         * del Formato de barra, con las mismas columnas. Devuelve null si no
         * hay ninguna: NUNCA la primera hoja, que en el reporte es "Resumen".
         */
        function _ventasElegirHoja(nombres) {
            var lista = Array.isArray(nombres) ? nombres : [];
            var buscar = function(objetivos) {
                return lista.find(function(n) { return objetivos.indexOf(_normCabCompras(n)) !== -1; }) || null;
            };
            return buscar(['detalle']) || buscar(['venta', 'ventas']);
        }
        window._ventasElegirHoja = _ventasElegirHoja;

        /** 'YYYY-MM-DD' → '23/09/2026'. */
        function _ventasFmtFecha(iso) {
            var f = parseFechaLocal(iso);
            if (!f) return String(iso || '—');
            return String(f.getDate()).padStart(2, '0') + '/' + String(f.getMonth() + 1).padStart(2, '0') + '/' + f.getFullYear();
        }
        window._ventasFmtFecha = _ventasFmtFecha;

        /** Id del documento de un periodo. Un día: '2026-09-23_2026-09-23'. */
        function _ventasPeriodoId(inicio, fin) { return inicio + '_' + fin; }

        /** Todas las fechas ISO de inicio a fin, ambas incluidas. */
        function _ventasFechasDelRango(inicio, fin) {
            var a = parseFechaLocal(inicio), b = parseFechaLocal(fin);
            if (!a || !b || a > b) return [];
            var out = [];
            for (var d = new Date(a); d <= b && out.length < 400; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
                out.push(fechaISOLocal(d));
            }
            return out;
        }
        window._ventasFechasDelRango = _ventasFechasDelRango;

        /**
         * Normaliza un documento de ventas a periodo. Los anteriores a 10B
         * (id = semanaId, sin fechas) cubren la semana completa.
         */
        function _ventasPeriodoDeDoc(id, d) {
            d = d || {};
            var legado = !d.fechaInicio || !d.fechaFin;
            var semana = d.semanaId || semanaId(d.fechaInicio || id);
            var inicio = legado ? semana : d.fechaInicio;
            var fin    = d.fechaFin;
            if (legado) {
                var l = parseFechaLocal(semana);
                fin = l ? fechaISOLocal(new Date(l.getFullYear(), l.getMonth(), l.getDate() + 6)) : semana;
            }
            return {
                id: id, semanaId: semana, inicio: inicio, fin: fin, legado: legado,
                totalSkus: d.totalSkus || (Array.isArray(d.lineas) ? d.lineas.length : 0),
                totalUnidades: d.totalUnidades || 0,
                importadoEn: d.importadoEn || null
            };
        }
        window._ventasPeriodoDeDoc = _ventasPeriodoDeDoc;

        /**
         * _ventasPeriodoDeNombreArchivo(nombre)
         * PROPUESTA del día a partir del nombre del archivo:
         *     ventas_2026-12-07.xlsx        → 07/12
         *     ventas_2026-12-07_2026-12-07.xlsx → 07/12 (mismo día repetido)
         * Solo reconoce ESE formato (prefijo "ventas_" + fecha ISO): el
         * "Ventas_17-09-2026" que baja Parrot a mano es la fecha de descarga,
         * no la de las ventas, y adivinarla cargaría el día equivocado.
         * La importación es de UN solo día: un nombre con dos fechas distintas
         * no se interpreta (se propone ayer y el admin elige).
         * Devuelve { inicio, fin } (con fin = inicio) o null. Nunca valida la
         * regla del día (hoy, futuro, ya cargado): eso lo hace validarDiaVentas
         * en la vista previa, donde el admin puede corregirlo.
         */
        function _ventasPeriodoDeNombreArchivo(nombre) {
            var m = /^ventas_(\d{4}-\d{2}-\d{2})(?:_(\d{4}-\d{2}-\d{2}))?\.(?:xlsx|xlsm|xls)$/i.exec(String(nombre || '').trim());
            if (!m) return null;
            var dia = m[1];
            if (m[2] && m[2] !== dia) return null;
            if (!parseFechaLocal(dia)) return null;
            return { inicio: dia, fin: dia };
        }
        window._ventasPeriodoDeNombreArchivo = _ventasPeriodoDeNombreArchivo;

        /** Día anterior a hoy (AAAA-MM-DD). */
        function _ventasAyerISO(hoyISO) {
            var h = parseFechaLocal(hoyISO || fechaISOLocal(new Date()));
            return fechaISOLocal(new Date(h.getFullYear(), h.getMonth(), h.getDate() - 1));
        }
        window._ventasAyerISO = _ventasAyerISO;

        /**
         * periodoVentasPorDefecto(hoyISO?)
         * La importación es de UN solo día y se propone AYER (el día de ventas
         * ya terminado). El admin puede cambiarlo, pero nunca a hoy ni al futuro.
         */
        function periodoVentasPorDefecto(hoyISO) {
            var ayer = _ventasAyerISO(hoyISO);
            return { inicio: ayer, fin: ayer };
        }
        window.periodoVentasPorDefecto = periodoVentasPorDefecto;

        /**
         * validarDiaVentas(dia, periodosExistentes, hoyISO?, anclaFecha?)
         * La regla de la importación de UN día: igual que validarPeriodoVentas
         * (semana, ya cargado, cruce con el corte) y además BLOQUEA hoy y el
         * futuro: el día en curso aún no termina y, una vez cargado, las ventas
         * que faltaran ya no se podrían subir. Sin red ni pantalla.
         */
        function validarDiaVentas(dia, periodosExistentes, hoyISO, anclaFecha) {
            var hoy = hoyISO || fechaISOLocal(new Date());
            if (!parseFechaLocal(dia)) {
                return { ok: false, errores: ['Elige la fecha de la venta.'], avisos: [], inicio: dia || '', fin: dia || '',
                         semanaId: null, dias: [], conflictos: [] };
            }
            if (dia >= hoy) {
                var r = { ok: false, errores: [], avisos: [], inicio: dia, fin: dia, semanaId: semanaId(dia), dias: [dia], conflictos: [] };
                r.errores.push(dia === hoy
                    ? 'No se puede importar la venta de hoy (' + _ventasFmtFecha(hoy) + '): el día aún no termina y lo que falte ya no se podría cargar. Importa hasta ayer.'
                    : 'No se pueden cargar fechas futuras (' + _ventasFmtFecha(dia) + ').');
                return r;
            }
            return validarPeriodoVentas(dia, dia, periodosExistentes, hoy, anclaFecha);
        }
        window.validarDiaVentas = validarDiaVentas;

        /**
         * validarPeriodoVentas(inicio, fin, periodosExistentes, hoyISO?)
         * La regla completa del periodo, sin tocar la pantalla ni la red.
         * Fin vacío = un solo día (fin = inicio).
         * Devuelve { ok, errores[], avisos[], inicio, fin, semanaId, dias[], conflictos[] }.
         */
        function validarPeriodoVentas(inicio, fin, periodosExistentes, hoyISO, anclaFecha) {
            var r = { ok: false, errores: [], avisos: [], inicio: inicio || '', fin: fin || inicio || '',
                      semanaId: null, dias: [], conflictos: [] };
            var hoy = hoyISO || fechaISOLocal(new Date());
            if (!parseFechaLocal(r.inicio)) { r.errores.push('Elige la fecha de inicio.'); return r; }
            if (!parseFechaLocal(r.fin))    { r.errores.push('La fecha fin no es válida.'); return r; }
            if (r.fin < r.inicio) { r.errores.push('La fecha fin (' + _ventasFmtFecha(r.fin) + ') es anterior a la de inicio (' + _ventasFmtFecha(r.inicio) + ').'); return r; }
            r.semanaId = semanaId(r.inicio);
            if (semanaId(r.fin) !== r.semanaId) {
                r.errores.push('El rango cruza de semana (' + etiquetaSemana(r.inicio) + ' y ' + etiquetaSemana(r.fin)
                             + '). Las ventas se cargan por semana, de lunes a domingo: importa cada semana con su propio reporte.');
            }
            if (r.fin > hoy) {
                r.errores.push('No se pueden cargar fechas futuras (' + _ventasFmtFecha(r.fin) + '). Si las cargas ahora, '
                             + 'esos días quedarían bloqueados y sus ventas reales ya no se podrían subir.');
            }
            r.dias = _ventasFechasDelRango(r.inicio, r.fin);
            var ocupadas = {};
            (periodosExistentes || []).forEach(function(p) {
                _ventasFechasDelRango(p.inicio, p.fin).forEach(function(f) { ocupadas[f] = true; });
            });
            r.conflictos = r.dias.filter(function(f) { return ocupadas[f]; });
            if (r.conflictos.length === 1) {
                r.errores.push('La fecha ' + _ventasFmtFecha(r.conflictos[0]) + ' ya se encuentra en el sistema. No se puede cargar.');
            } else if (r.conflictos.length > 1) {
                r.errores.push('Las fechas ' + r.conflictos.map(_ventasFmtFecha).join(', ') + ' ya se encuentran en el sistema. No se pueden cargar.');
            }
            // FASE 14 — un periodo que CRUZA la fecha del último corte no se
            // podría repartir después (el reporte trae cantidades sumadas):
            // la parte anterior ya está en el conteo físico y la posterior no.
            if (anclaFecha && typeof periodoCruzaAncla === 'function' && periodoCruzaAncla(r.inicio, r.fin, anclaFecha)) {
                r.errores.push('El rango cruza la fecha del último corte contabilizado (' + _ventasFmtFecha(anclaFecha) + '). '
                             + 'Importa un reporte hasta el ' + _ventasFmtFecha(anclaFecha) + ' y otro desde el día siguiente: '
                             + 'así lo vendido antes del corte no se descuenta dos veces.');
            }
            if (!r.errores.length && r.fin === hoy) {
                r.avisos.push('Incluye hoy (' + _ventasFmtFecha(hoy) + '). Si el día no ha terminado, las ventas que falten de hoy ya no se podrán cargar después.');
            }
            r.ok = r.errores.length === 0;
            return r;
        }
        window.validarPeriodoVentas = validarPeriodoVentas;

        /** Suma por SKU las líneas de varios periodos (misma regla que el parser: se suma). */
        function _ventasAgregarLineas(listas) {
            var porSku = {}, orden = [];
            (listas || []).forEach(function(lineas) {
                (lineas || []).forEach(function(l) {
                    if (!l || !l.sku) return;
                    if (!porSku[l.sku]) { porSku[l.sku] = { sku: l.sku, nombre: l.nombre || '', tipo: l.tipo || '', cantidad: 0, ventaNeta: 0, cortesia: 0, promo: 0 }; orden.push(l.sku); }
                    porSku[l.sku].cantidad  += Number(l.cantidad)  || 0;
                    porSku[l.sku].ventaNeta += Number(l.ventaNeta) || 0;
                    // v5.19 — cortesías y promos 2x1 viajan con la línea (se suman igual)
                    var partes = ventaPartesLinea(l);
                    porSku[l.sku].cortesia += partes.cortesia;
                    porSku[l.sku].promo    += partes.promo;
                });
            });
            return orden.map(function(s) {
                var g = porSku[s];
                return _ventasLineaConPartes({ sku: g.sku, nombre: g.nombre, tipo: g.tipo,
                         cantidad: Math.round(g.cantidad * 1000) / 1000,
                         ventaNeta: Math.round(g.ventaNeta * 100) / 100 }, g.cortesia, g.promo);
            });
        }
        window._ventasAgregarLineas = _ventasAgregarLineas;

        /** Días de la semana con ventas cargadas, a partir de los periodos. */
        function ventasCoberturaSemana(periodos) {
            var dias = {};
            (periodos || []).forEach(function(p) { _ventasFechasDelRango(p.inicio, p.fin).forEach(function(f) { dias[f] = true; }); });
            return Object.keys(dias).sort();
        }
        window.ventasCoberturaSemana = ventasCoberturaSemana;

        // ══════════════════════════════════════════════════════════════════════
        //  v5.19 — CORTESÍAS Y PROMOCIONES 2x1 (decisiones de Eduardo)
        //  ────────────────────────────────────────────────────────────────────
        //  · D-5 (19-sep): las cortesías NO se costean contra la venta, pero SÍ
        //    descuentan stock teórico — el líquido salió de la botella.
        //  · 2x1 (6-oct): Parrot registra la copa cobrada como el artículo normal
        //    y la de regalo como "… promo 2x1" a $0, con el MISMO SKU. Cada
        //    unidad promo es UNA copa: sumarlas (lo que ya se hacía) es correcto.
        //  El consumo NO cambia. Lo nuevo es separarlas para verlas y saber
        //  cuánto cuestan (a precio de insumo), como control.
        //  Una fila es "a $0" si su Venta neta es exactamente 0. Si el archivo
        //  no trae Venta neta no se clasifica nada (no se adivina).
        // ══════════════════════════════════════════════════════════════════════
        var VENTAS_RE_PROMO = /promo|2\s*x\s*1/i;

        /** 'venta' | 'promo' | 'cortesia' para una fila del reporte. */
        function ventaClasificarFila(nombre, ventaNeta, cantidad) {
            if (ventaNeta === null || ventaNeta === undefined || ventaNeta === '' || !isFinite(Number(ventaNeta))) return 'venta';
            if (Number(ventaNeta) !== 0 || !(Number(cantidad) > 0)) return 'venta';
            return VENTAS_RE_PROMO.test(String(nombre || '')) ? 'promo' : 'cortesia';
        }

        /** Agrega cortesia/promo a la línea solo si hay (el formato viejo no cambia). */
        function _ventasLineaConPartes(l, cortesia, promo) {
            var c = Math.round((Number(cortesia) || 0) * 1000) / 1000;
            var p = Math.round((Number(promo) || 0) * 1000) / 1000;
            if (c > 0) l.cortesia = c;
            if (p > 0) l.promo = p;
            return l;
        }

        /**
         * Unidades de cortesía y de promo 2x1 de una línea guardada. Las líneas
         * anteriores a v5.19 no traen el desglose: si la línea entera vale $0 se
         * clasifica por su nombre; si mezcla venta y regalo, no se puede saber.
         */
        function ventaPartesLinea(l) {
            if (!l) return { cortesia: 0, promo: 0 };
            if (typeof l.cortesia === 'number' || typeof l.promo === 'number') {
                return { cortesia: Number(l.cortesia) || 0, promo: Number(l.promo) || 0 };
            }
            var clase = ventaClasificarFila(l.nombre, l.ventaNeta, l.cantidad);
            var n = Number(l.cantidad) || 0;
            return { cortesia: clase === 'cortesia' ? n : 0, promo: clase === 'promo' ? n : 0 };
        }
        /** Etiqueta corta "x cortesía · y 2x1" para una línea (vacía si no hay). */
        function _ventasEtiquetaRegalo(l) {
            var p = ventaPartesLinea(l), t = [];
            if (p.cortesia > 0) t.push(p.cortesia + ' cortesía');
            if (p.promo > 0) t.push(p.promo + ' de regalo 2x1');
            return t.length ? ' <span class="vt-regalo">' + escapeHtml(t.join(' · ')) + '</span>' : '';
        }
        window.ventaClasificarFila = ventaClasificarFila;
        window.ventaPartesLinea = ventaPartesLinea;

        /**
         * _parsearExcelVentas(filas)
         * Agrupa por SKU SUMANDO las cantidades (ver punto 1 de la cabecera).
         * Devuelve las líneas listas para guardar más el detalle de lo que se
         * descartó, para que la vista previa no esconda nada.
         */
        function _parsearExcelVentas(filas) {
            const porSku = {};
            const orden = [];
            const incidencias = [];
            let filasSinSku = 0;
            let filasIgnoradas = 0;   // nota al pie y filas totalmente vacías

            (filas || []).forEach(function(fila) {
                const skuCrudo = _findColCompras(fila, COLUMNAS_EXCEL_VENTAS.sku);
                const nombre = _findColCompras(fila, COLUMNAS_EXCEL_VENTAS.nombre);
                const cantidadCruda = _findColCompras(fila, COLUMNAS_EXCEL_VENTAS.cantidad);

                if (skuCrudo === undefined || skuCrudo === null || String(skuCrudo).trim() === '') {
                    // Sin SKU y sin cantidad no es una venta: es la nota al pie
                    // del reporte o una fila en blanco. Se descarta en silencio.
                    if (cantidadCruda === undefined || cantidadCruda === null || String(cantidadCruda).trim() === '') {
                        filasIgnoradas++;
                    } else {
                        filasSinSku++;
                        incidencias.push({
                            tipo: 'sin_sku', sku: '', nombre: String(nombre || ''),
                            detalle: 'Fila con cantidad (' + cantidadCruda + ') pero sin SKU: "' +
                                     String(nombre || '—') + '" — no se puede cruzar con ninguna receta, se omite'
                        });
                    }
                    return;
                }

                const sku = String(skuCrudo).trim();
                const cantidad = _numeroExcel(cantidadCruda);
                if (cantidad === null) {
                    incidencias.push({
                        tipo: 'cantidad_invalida', sku: sku, nombre: String(nombre || ''),
                        detalle: 'Cantidad no numérica: "' + cantidadCruda + '" en "' + String(nombre || sku) + '" — línea omitida'
                    });
                    return;
                }

                if (!porSku[sku]) {
                    porSku[sku] = {
                        sku: sku,
                        nombre: String(nombre || '').trim(),
                        tipo: String(_findColCompras(fila, COLUMNAS_EXCEL_VENTAS.tipo) || '').trim(),
                        cantidad: 0,
                        ventaNeta: 0,
                        cortesia: 0,
                        promo: 0,
                        filas: 0
                    };
                    orden.push(sku);
                }
                const g = porSku[sku];
                // ── El punto 1 de la cabecera: se SUMA, nunca se reemplaza ──
                g.cantidad += cantidad;
                g.filas++;
                const neta = _numeroExcel(_findColCompras(fila, COLUMNAS_EXCEL_VENTAS.ventaNeta));
                if (neta !== null) g.ventaNeta += neta;
                // v5.19 — una fila a $0 es cortesía o la copa de regalo de una
                // promo 2x1 (decisión de Eduardo, 6-oct-2026: cada unidad "promo
                // 2x1" a $0 es UNA copa). Las dos SÍ descuentan stock (D-5); aquí
                // solo se separan para poder verlas y costearlas aparte.
                const clase = ventaClasificarFila(nombre, neta, cantidad);
                if (clase === 'cortesia') g.cortesia += cantidad;
                else if (clase === 'promo') g.promo += cantidad;
                // El nombre de la variante promo es menos útil que el base:
                // se conserva el primero que llegó, que es el de mayor venta
                // porque el reporte viene ordenado de mayor a menor.
            });

            const lineas = orden.map(function(sku) {
                const g = porSku[sku];
                return _ventasLineaConPartes({
                    sku: g.sku, nombre: g.nombre, tipo: g.tipo,
                    cantidad: Math.round(g.cantidad * 1000) / 1000,
                    ventaNeta: Math.round(g.ventaNeta * 100) / 100
                }, g.cortesia, g.promo);
            });

            const agrupadas = orden.filter(function(sku) { return porSku[sku].filas > 1; })
                                   .map(function(sku) { return { sku: sku, nombre: porSku[sku].nombre, filas: porSku[sku].filas }; });

            return {
                lineas: lineas,
                incidencias: incidencias,
                skusAgrupados: agrupadas,
                filasSinSku: filasSinSku,
                filasIgnoradas: filasIgnoradas,
                totalFilas: (filas || []).length,
                totalUnidades: Math.round(lineas.reduce(function(a, l) { return a + l.cantidad; }, 0) * 1000) / 1000,
                unidadesCortesia: Math.round(lineas.reduce(function(a, l) { return a + (l.cortesia || 0); }, 0) * 1000) / 1000,
                unidadesPromo: Math.round(lineas.reduce(function(a, l) { return a + (l.promo || 0); }, 0) * 1000) / 1000,
                excedeTope: lineas.length > VENTAS_MAX_LINEAS
            };
        }

        // ══════════════════════════════════════════════════════════════════════
        //  CAPA DE DATOS — un documento por PERIODO (FASE 10B)
        // ══════════════════════════════════════════════════════════════════════

        /**
         * leerPeriodosVentasSemana(semana, opts)
         * Todos los documentos de ventas de esa semana: los periodos nuevos y
         * el documento semanal anterior a 10B (también lleva semanaId).
         * opts.servidor = true obliga a preguntar al servidor y no a la caché:
         * es la lectura que decide si una fecha ya está cargada.
         * LANZA si no se puede leer — quien decide bloquear necesita saberlo.
         */
        async function leerPeriodosVentasSemana(semana, opts) {
            if (!_db) throw new Error('sin conexión a Firestore');
            var q = _docPrincipal().collection('ventas').where('semanaId', '==', semana);
            var snap = (opts && opts.servidor) ? await q.get({ source: 'server' }) : await q.get();
            var out = [];
            snap.forEach(function(doc) { out.push({ id: doc.id, data: doc.data() || {} }); });
            return out;
        }
        window.leerPeriodosVentasSemana = leerPeriodosVentasSemana;

        /**
         * guardarVentasPeriodo(periodo, lineas, archivo)
         * CREA ventas/{inicio}_{fin}. Solo crear: si el documento ya existe el
         * servidor lo rechaza (regla create-only). Una fecha cargada no se
         * vuelve a subir — decisión del propietario (30/09/2026).
         */
        async function guardarVentasPeriodo(periodo, lineas, archivo) {
            if (!_db) return { ok: false, motivo: 'sin conexión a Firestore' };
            if (!hasPermission('sales.import')) return { ok: false, motivo: 'sin permiso sales.import' };
            var id = _ventasPeriodoId(periodo.inicio, periodo.fin);
            try {
                const total = lineas.reduce(function(a, l) { return a + (l.cantidad || 0); }, 0);
                await _docPrincipal().collection('ventas').doc(id).set({
                    semanaId: periodo.semanaId,
                    fechaInicio: periodo.inicio,
                    fechaFin: periodo.fin,
                    lineas: lineas,
                    totalSkus: lineas.length,
                    totalUnidades: Math.round(total * 1000) / 1000,
                    origen: 'excel',
                    archivo: archivo ? String(archivo).slice(0, 200) : null,
                    importadoPor: currentUserUid || null,
                    importadoEn: Date.now()
                });
                return { ok: true, id: id };
            } catch (e) {
                console.error('[Ventas] Error guardando el periodo ' + id + ':', e);
                var denegado = !!e && (e.code === 'permission-denied' || /permission/i.test(e.message || ''));
                return { ok: false, motivo: denegado
                    ? 'el servidor rechazó el guardado: esas fechas ya se encuentran en el sistema, o no tienes permiso'
                    : ((e && e.message) ? e.message : 'error desconocido') };
            }
        }
        window.guardarVentasPeriodo = guardarVentasPeriodo;

        /**
         * Deja en memoria la semana: `ventas` = suma por SKU de todos sus
         * periodos, `ventasPeriodos` = qué días cubren.
         */
        function _ventasAplicarSemana(semana, docs) {
            ventas = _ventasAgregarLineas((docs || []).map(function(x) { return (x.data || {}).lineas; }));
            ventasPeriodos = (docs || []).map(function(x) { return _ventasPeriodoDeDoc(x.id, x.data); })
                .sort(function(a, b) { return a.inicio < b.inicio ? -1 : (a.inicio > b.inicio ? 1 : 0); });
            ventasSemanaId = semana;
            saveToLocalStorage();
            // El memo del consumo se huellea con ventas.length: con varios
            // periodos la longitud puede no cambiar aunque las cantidades sí.
            if (typeof consumoTeoricoInvalidar === 'function') consumoTeoricoInvalidar();
        }
        window._ventasAplicarSemana = _ventasAplicarSemana;

        /**
         * cargarVentasSemana(semana)
         * Trae la semana a memoria sumando todos sus periodos. Devuelve true si
         * había al menos uno. No lanza: sin permiso o sin red deja lo que ya
         * hubiera en memoria y devuelve false.
         */
        async function cargarVentasSemana(semana) {
            if (!_db || !semana) return false;
            try {
                var docs = await leerPeriodosVentasSemana(semana);
                _ventasAplicarSemana(semana, docs);
                return docs.length > 0;
            } catch (e) {
                console.warn('[Ventas] No se pudo leer la semana ' + semana + ':', e);
                return false;
            }
        }
        window.cargarVentasSemana = cargarVentasSemana;

        // ══════════════════════════════════════════════════════════════════════
        //  VISTA PREVIA E INCIDENCIAS
        // ══════════════════════════════════════════════════════════════════════

        /** Resultado de validar el periodo de la vista previa con lo que se sabe del servidor. */
        function _ventasValidacionPendiente(parsed) {
            var ex = parsed.existentes || { estado: 'verificando', periodos: [] };
            var v = validarDiaVentas(parsed.periodo.inicio,
                                     ex.estado === 'ok' ? ex.periodos : [], undefined,
                                     (typeof ventaTurnoAnclaFecha === 'function') ? ventaTurnoAnclaFecha() : null);
            v.verificado = (ex.estado === 'ok' && ex.semanaId === v.semanaId);
            v.puedeConfirmar = v.ok && v.verificado && !parsed.excedeTope;
            return v;
        }

        function _ventasTextoRango(inicio, fin) {
            return inicio === fin ? _ventasFmtFecha(inicio)
                                  : _ventasFmtFecha(inicio) + ' al ' + _ventasFmtFecha(fin);
        }

        function _ventasBloquePeriodo(parsed) {
            var p = parsed.periodo;
            var ex = parsed.existentes || { estado: 'verificando', periodos: [] };
            var v = _ventasValidacionPendiente(parsed);
            var ayer = _ventasAyerISO();

            var html = '<section class="vt-periodo" aria-labelledby="vtPeriodoTitulo">'
                     + '<div id="vtPeriodoTitulo" class="vt-periodo__titulo">¿De qué día son estas ventas?</div>'
                     + '<div class="vt-ayuda">El reporte de Parrot no trae la fecha. Se importa <b>un solo día</b> completo; '
                     + 'se propone ayer y puedes cambiarlo. No se puede importar hoy ni fechas futuras.</div>'
                     + (parsed.periodoOrigen === 'archivo'
                         ? '<div class="vt-msg vt-msg--info" role="status"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> '
                           + 'Fecha tomada del nombre del archivo (' + escapeHtml(parsed.archivo || '') + '). Confírmala antes de procesar.</div>'
                         : '')
                     + '<label class="vt-campo">Fecha de la venta'
                     + '<input type="date" id="ventasFechaDia" value="' + escapeHtml(p.inicio || '') + '" max="' + ayer + '" '
                     + 'onchange="_ventasCambiarDia(this.value)"></label>';

            // ¿A qué semana pertenece esta fecha?
            if (v.semanaId) {
                html += '<div class="vt-semana" role="status"><i class="fa-solid fa-calendar-days" aria-hidden="true"></i> Pertenece a la <b>' + escapeHtml(etiquetaSemana(v.inicio)) + '</b>'
                      + '<br>' + (v.dias.length === 1 ? '1 día: ' : v.dias.length + ' días: ') + escapeHtml(_ventasTextoRango(v.inicio, v.fin))
                      + '</div>';
            }

            if (ex.estado === 'verificando') {
                html += '<div class="vt-msg vt-msg--info" role="status"><i class="fa-solid fa-hourglass" aria-hidden="true"></i> Comprobando en el servidor qué fechas ya están cargadas…</div>';
            } else if (ex.estado === 'error') {
                html += '<div class="vt-msg vt-msg--error" role="alert"><i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> ' + escapeHtml(ex.mensaje || 'No se pudo comprobar qué fechas ya están cargadas.') + '</div>';
            } else if (ex.periodos && ex.periodos.length) {
                html += '<div class="vt-msg vt-msg--info">Ya cargadas en esa semana: <b>'
                      + escapeHtml(ex.periodos.map(function(x) { return _ventasTextoRango(x.inicio, x.fin); }).join(' · ')) + '</b></div>';
            }

            v.errores.forEach(function(e) {
                html += '<div class="vt-msg vt-msg--error" role="alert"><i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> ' + escapeHtml(e) + '</div>';
            });
            v.avisos.forEach(function(a) {
                html += '<div class="vt-msg vt-msg--aviso"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ' + escapeHtml(a) + '</div>';
            });
            html += '</section>';
            return html;
        }

        function renderVistaPreviaVentas(parsed) {
            if (!parsed || !parsed.lineas || parsed.lineas.length === 0) {
                return '<div class="vt-vacio vt-vacio--caja">'
                     + '<div class="vt-vacio__tit">No hay ninguna venta con SKU en este archivo</div>'
                     + '<div class="vt-vacio__txt">Revisa que sea el reporte de ventas de Parrot (hoja "Detalle").</div></div>'
                     + '<div class="bt-pila vt-pila"><button type="button" class="bt bt--secundario" onclick="cancelarImportacionVentas()">Cerrar</button></div>';
            }

            var html = '<div class="vt-cab">'
                     + '<div class="vt-cab__tit">Vista previa de la importación de ventas</div>'
                     + '<div class="vt-cab__txt">'
                     + (parsed.hoja ? 'Hoja <b>' + escapeHtml(parsed.hoja) + '</b>' + (parsed.archivo ? ' de ' + escapeHtml(parsed.archivo) : '') + '<br>' : '')
                     + '<b>' + parsed.lineas.length + '</b> SKU · <b>' + parsed.totalUnidades + '</b> unidades vendidas'
                     + (parsed.filasIgnoradas ? ' · ' + parsed.filasIgnoradas + ' fila(s) sin datos (descartadas)' : '')
                     + (parsed.incidencias.length ? ' · <b class="vt-txt-aviso">' + parsed.incidencias.length + ' incidencia(s)</b>' : '')
                     + '</div></div>';

            // ── El periodo: lo más importante de esta pantalla ──────────────
            html += _ventasBloquePeriodo(parsed);

            if (parsed.excedeTope) {
                html += '<div class="vt-msg vt-msg--error vt-msg--sep">'
                      + '<i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> El archivo trae ' + parsed.lineas.length + ' SKU y el tope por periodo es ' + VENTAS_MAX_LINEAS
                      + '. No se puede guardar: revisa que el reporte sea de un solo periodo.</div>';
            }

            if (parsed.skusAgrupados && parsed.skusAgrupados.length) {
                html += '<div class="vt-msg vt-msg--info vt-msg--sep">'
                      + '<i class="fa-solid fa-circle-info" aria-hidden="true"></i> ' + parsed.skusAgrupados.length + ' SKU venían en varias filas (variantes promo, 2x1) y '
                      + '<b>se sumaron</b>, como hace el Excel: '
                      + escapeHtml(parsed.skusAgrupados.slice(0, 4).map(function(s) { return s.nombre + ' (' + s.filas + ')'; }).join(', '))
                      + (parsed.skusAgrupados.length > 4 ? '…' : '') + '</div>';
            }
            // v5.19 — cortesías y copas de regalo 2x1 (filas a $0)
            if (parsed.unidadesCortesia || parsed.unidadesPromo) {
                html += '<div class="vt-msg vt-msg--info vt-msg--sep">'
                      + '<i class="fa-solid fa-gift" aria-hidden="true"></i> Incluye <b>' + (parsed.unidadesCortesia || 0) + '</b> cortesía(s) y <b>'
                      + (parsed.unidadesPromo || 0) + '</b> copa(s) de regalo 2x1 a $0. Descuentan inventario; con <b>Simular</b> ves qué consumieron y su costo.</div>';
            }

            // Las 12 más vendidas, para que se reconozca de un vistazo si el
            // archivo es el correcto sin pintar 200 filas en un teléfono.
            var top = parsed.lineas.slice().sort(function(a, b) { return b.cantidad - a.cantidad; }).slice(0, 12);
            html += '<div class="vt-panel">'
                  + '<div class="vt-etiqueta">Más vendidos en el archivo</div>'
                  + '<table class="vt-tabla">';
            top.forEach(function(l) {
                html += '<tr>'
                      + '<td>' + escapeHtml(l.nombre || l.sku) + _ventasEtiquetaRegalo(l) + '</td>'
                      + '<td class="vt-num">' + l.cantidad + '</td>'
                      + '</tr>';
            });
            html += '</table></div>';

            // FASE 14 — reventar la venta contra las recetas antes de procesar.
            if (typeof renderSimulacionVentaTurno === 'function') html += renderSimulacionVentaTurno(parsed);

            var v = _ventasValidacionPendiente(parsed);
            html += '<div class="bt-pila vt-pila">';
            if (parsed.incidencias.length) {
                html += '<button type="button" class="bt bt--secundario" onclick="_ventasVerIncidencias()"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Ver ' + parsed.incidencias.length + ' incidencia(s)</button>';
            }
            if (!parsed.excedeTope) {
                // FASE 14 — "Procesar" = guardar el periodo; el Total lo resta solo.
                html += '<button type="button" id="ventasBtnConfirmar" class="bt bt--exito" onclick="'
                      + (typeof ventaTurnoProcesar === 'function' ? 'ventaTurnoProcesar()' : 'confirmarImportacionVentas()') + '"'
                      + (v.puedeConfirmar ? '' : ' disabled aria-disabled="true"') + '><i class="fa-solid fa-circle-check" aria-hidden="true"></i> Procesar venta (baja el inventario)</button>';
                if (!v.puedeConfirmar) {
                    html += '<p class="bt-nota">' + (v.errores.length ? 'Corrige las fechas marcadas en rojo para poder procesar.'
                          : 'Se habilita en cuanto termine la comprobación de fechas.') + '</p>';
                }
            }
            html += '<button type="button" class="bt bt--secundario" onclick="cancelarImportacionVentas()">Cancelar</button>'
                  + '</div>';
            return html;
        }

        function renderIncidenciasVentas(resultado) {
            if (!resultado) return '';
            var periodoTxt = (resultado.inicio && resultado.fin) ? _ventasTextoRango(resultado.inicio, resultado.fin) : '';
            var html = '<div class="vt-cab">'
                     + '<div class="vt-cab__tit">Resultado de la importación</div>'
                     + '<div class="vt-cab__txt">'
                     + (resultado.guardado
                         ? resultado.totalSkus + ' SKU guardados · periodo <b>' + escapeHtml(periodoTxt) + '</b>'
                           + (resultado.semanaId ? ' (' + escapeHtml(etiquetaSemana(resultado.semanaId)) + ')' : '')
                         : '<b class="vt-txt-error"><i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> No se guardó: ' + escapeHtml(resultado.motivo || 'error desconocido') + '</b>')
                     + '</div></div>';

            if (resultado.incidencias && resultado.incidencias.length) {
                html += '<div class="vt-subtit">Incidencias (' + resultado.incidencias.length + ')</div>';
                resultado.incidencias.forEach(function(inc) {
                    html += '<div class="vt-inc">'
                          + '<div class="vt-inc__sku">'
                          + escapeHtml(inc.sku || '(sin SKU)') + '</div>'
                          + escapeHtml(inc.detalle) + '</div>';
                });
            } else {
                html += '<div class="vt-ayuda">Sin incidencias.</div>';
            }

            if (typeof renderDescargoVentaTurno === 'function') html += renderDescargoVentaTurno(resultado);
            html += '<div class="bt-pila vt-pila"><button type="button" class="bt bt--primario" onclick="cerrarResultadoImportacionVentas()">Aceptar</button></div>';
            return html;
        }

        // ══════════════════════════════════════════════════════════════════════
        //  ORQUESTACIÓN DE LA PANTALLA
        // ══════════════════════════════════════════════════════════════════════

        function ventasImportarExcel() {
            if (!hasPermission('sales.import')) {
                showNotification('⚠️ No tienes permiso para importar ventas');
                return;
            }
            const input = document.getElementById('fileInputVentas');
            if (input) input.click();
        }
        window.ventasImportarExcel = ventasImportarExcel;

        function handleFileImportVentas(event) {
            const file = event.target.files[0];
            if (!file) return;
            if (!hasPermission('sales.import')) {
                showNotification('⚠️ No tienes permiso para importar ventas');
                event.target.value = '';
                return;
            }
            if (typeof XLSX === 'undefined') {
                showNotification('⏳ Cargando librería Excel… intenta en unos segundos');
                event.target.value = '';
                return;
            }
            showNotification('⏳ Leyendo ' + file.name + '…');
            const reader = new FileReader();
            reader.onload = function(e) {
                try {
                    const data = new Uint8Array(e.target.result);
                    const workbook = XLSX.read(data, { type: 'array' });
                    if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
                        showNotification('El archivo no contiene hojas válidas'); return;
                    }
                    const nombreHoja = _ventasElegirHoja(workbook.SheetNames);
                    const sheet = nombreHoja ? workbook.Sheets[nombreHoja] : null;
                    if (!sheet) {
                        showNotification('❌ El archivo no tiene una hoja "Detalle". Usa el reporte de ventas de Parrot '
                                       + '(hojas encontradas: ' + workbook.SheetNames.join(', ') + ')');
                        return;
                    }
                    const filas = XLSX.utils.sheet_to_json(sheet);
                    if (!filas || filas.length === 0) { showNotification('La hoja "' + nombreHoja + '" no contiene datos'); return; }

                    const parsed = _parsearExcelVentas(filas);
                    parsed.hoja = nombreHoja;
                    parsed.archivo = file.name;
                    // Si el nombre del archivo trae un día (ventas_AAAA-MM-DD.xlsx)
                    // se propone ese; si no, AYER. Ambos son solo una propuesta.
                    const delNombre = _ventasPeriodoDeNombreArchivo(file.name);
                    parsed.periodo = delNombre || periodoVentasPorDefecto();
                    parsed.periodoOrigen = delNombre ? 'archivo' : 'propuesto';
                    parsed.existentes = { semanaId: null, estado: 'verificando', periodos: [] };
                    _ventasImportPendiente = parsed;
                    ventasImportView = 'vista_previa';
                    renderTab();
                    // Qué fechas de esa semana ya están en el servidor: sin esta
                    // respuesta no se habilita "Confirmar".
                    _ventasRevisarPeriodos();
                    // FASE 14 — el corte vigente decide si el periodo baja el
                    // Total o lo cruza: se asegura que esté cargado.
                    if (typeof existenciaCargarInicial === 'function') {
                        existenciaCargarInicial(function() { if (ventasImportView === 'vista_previa') renderTab(); });
                    }
                } catch (err) {
                    console.error('[Ventas] Error leyendo el Excel:', err);
                    showNotification('❌ No se pudo leer el archivo — revisa que sea el reporte de ventas del POS');
                }
            };
            reader.onerror = function() { showNotification('❌ Error leyendo el archivo'); };
            reader.readAsArrayBuffer(file);
            event.target.value = '';
        }
        window.handleFileImportVentas = handleFileImportVentas;

        /**
         * Pregunta al servidor qué periodos tiene ya la semana del periodo
         * elegido. Un fallo NO se trata como "no hay nada": se bloquea.
         */
        async function _ventasRevisarPeriodos() {
            var p = _ventasImportPendiente;
            if (!p || !p.periodo) return;
            var semana = semanaId(p.periodo.inicio);
            if (!semana) return;
            if (p.existentes && p.existentes.semanaId === semana && p.existentes.estado === 'ok') return;
            p.existentes = { semanaId: semana, estado: 'verificando', periodos: [] };
            try {
                var docs = await leerPeriodosVentasSemana(semana, { servidor: true });
                if (_ventasImportPendiente !== p || semanaId(p.periodo.inicio) !== semana) return;
                p.existentes = { semanaId: semana, estado: 'ok',
                                 periodos: docs.map(function(x) { return _ventasPeriodoDeDoc(x.id, x.data); }) };
            } catch (e) {
                if (_ventasImportPendiente !== p) return;
                p.existentes = { semanaId: semana, estado: 'error', periodos: [],
                                 mensaje: 'No se pudo comprobar en el servidor qué fechas ya están cargadas (sin conexión o sin permiso). '
                                        + 'Sin esa comprobación no se puede importar.' };
            }
            if (ventasImportView === 'vista_previa') renderTab();
        }
        window._ventasRevisarPeriodos = _ventasRevisarPeriodos;

        /** Cambia el día desde la vista previa (la importación es de un solo día: fin = inicio). */
        function _ventasCambiarDia(valor) {
            var p = _ventasImportPendiente;
            if (!p || !p.periodo) return;
            p.simulacion = null;   // FASE 14: el efecto sobre el Total depende del día
            p.periodoOrigen = 'manual';   // ya no viene del nombre del archivo
            p.periodo.inicio = valor || '';
            p.periodo.fin = p.periodo.inicio;
            renderTab();
            _ventasRevisarPeriodos();
        }
        window._ventasCambiarDia = _ventasCambiarDia;

        async function confirmarImportacionVentas() {
            const parsed = _ventasImportPendiente;
            if (!parsed || !parsed.lineas || parsed.lineas.length === 0) return;
            if (parsed.excedeTope) { showNotification('⚠️ El archivo excede el tope de ' + VENTAS_MAX_LINEAS + ' SKU'); return; }
            if (parsed._guardando) return;
            parsed._guardando = true;
            try {
                // 1. La forma del periodo (semana, futuro) sin red.
                var previa = validarDiaVentas(parsed.periodo.inicio, []);
                if (!previa.ok) { showNotification('🛑 ' + previa.errores[0]); renderTab(); return; }

                // 2. Lectura FRESCA del servidor justo antes de escribir: lo que
                //    se vio en la vista previa pudo cambiar (otro dispositivo).
                var docs;
                try {
                    docs = await leerPeriodosVentasSemana(previa.semanaId, { servidor: true });
                } catch (e) {
                    parsed.existentes = { semanaId: previa.semanaId, estado: 'error', periodos: [],
                        mensaje: 'No se pudo comprobar en el servidor qué fechas ya están cargadas. No se guardó nada.' };
                    if (typeof avisarErrorRecuperable === 'function') avisarErrorRecuperable('❌ Sin comprobación del servidor no se importa. No se guardó nada.', 'importarVentas', function() { return confirmarImportacionVentas(); }, e); else showNotification('❌ Sin comprobación del servidor no se importa. No se guardó nada.');
                    renderTab();
                    return;
                }
                var existentes = docs.map(function(x) { return _ventasPeriodoDeDoc(x.id, x.data); });
                parsed.existentes = { semanaId: previa.semanaId, estado: 'ok', periodos: existentes };
                var v = validarDiaVentas(parsed.periodo.inicio, existentes, undefined,
                                         (typeof ventaTurnoAnclaFecha === 'function') ? ventaTurnoAnclaFecha() : null);
                if (!v.ok) { showNotification('🛑 ' + v.errores[0]); renderTab(); return; }

                _crearBackupNombrado('pre_importacion_ventas_' + Date.now());
                showNotification('⏳ Guardando ' + parsed.lineas.length + ' SKU del ' + _ventasTextoRango(v.inicio, v.fin) + '…');

                const res = await guardarVentasPeriodo({ inicio: v.inicio, fin: v.fin, semanaId: v.semanaId }, parsed.lineas, parsed.archivo);
                if (res.ok) {
                    // La semana en memoria es la SUMA de todos sus periodos:
                    // se relee; si no se puede, se suma lo recién guardado a lo
                    // que ya se sabía del servidor.
                    var tras = null;
                    try { tras = await leerPeriodosVentasSemana(v.semanaId); } catch (_) { tras = null; }
                    _ventasAplicarSemana(v.semanaId, tras || docs.concat([{ id: res.id, data: {
                        semanaId: v.semanaId, fechaInicio: v.inicio, fechaFin: v.fin,
                        lineas: parsed.lineas, totalSkus: parsed.lineas.length } }]));
                }

                _ventasImportPendiente = null;
                _ventasImportResultado = {
                    guardado: res.ok, motivo: res.motivo || null,
                    semanaId: v.semanaId, inicio: v.inicio, fin: v.fin,
                    totalSkus: parsed.lineas.length,
                    incidencias: parsed.incidencias
                };
                ventasImportView = 'incidencias';
                showNotification(res.ok
                    ? '✅ Ventas del ' + _ventasTextoRango(v.inicio, v.fin) + ' guardadas'
                    : '❌ No se pudieron guardar las ventas: ' + (res.motivo || 'error'));
                renderTab();
            } finally {
                parsed._guardando = false;
            }
        }
        window.confirmarImportacionVentas = confirmarImportacionVentas;

        function cancelarImportacionVentas() {
            _ventasImportPendiente = null;
            ventasImportView = 'lista';
            renderTab();
        }
        window.cancelarImportacionVentas = cancelarImportacionVentas;

        function cerrarResultadoImportacionVentas() {
            _ventasImportResultado = null;
            ventasImportView = 'lista';
            renderTab();
        }
        window.cerrarResultadoImportacionVentas = cerrarResultadoImportacionVentas;

        function _ventasVerIncidencias() {
            if (!_ventasImportPendiente) return;
            _ventasImportResultado = {
                guardado: false, motivo: 'todavía no se ha importado (vista previa)',
                semanaId: semanaId(_ventasImportPendiente.periodo.inicio),
                inicio: _ventasImportPendiente.periodo.inicio, fin: _ventasImportPendiente.periodo.fin,
                totalSkus: _ventasImportPendiente.lineas.length,
                incidencias: _ventasImportPendiente.incidencias,
                desdeVistaPrevia: true
            };
            ventasImportView = 'incidencias';
            renderTab();
        }
        window._ventasVerIncidencias = _ventasVerIncidencias;

        // ══════════════════════════════════════════════════════════════════════
        //  RENDER DE LA PESTAÑA
        // ══════════════════════════════════════════════════════════════════════

        /** Tira de los 7 días de la semana: cuáles tienen ventas cargadas. */
        function _ventasTiraSemana(semana, cubiertos) {
            var l = parseFechaLocal(semana);
            if (!l) return '';
            var letras = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
            var set = {};
            (cubiertos || []).forEach(function(f) { set[f] = true; });
            var html = '<div class="vt-dias" role="list" aria-label="Días con ventas cargadas">';
            for (var i = 0; i < 7; i++) {
                var f = fechaISOLocal(new Date(l.getFullYear(), l.getMonth(), l.getDate() + i));
                var ok = !!set[f];
                html += '<div role="listitem" class="vt-dia' + (ok ? ' vt-dia--ok' : '') + '" title="' + _ventasFmtFecha(f)
                      + (ok ? ' · cargado' : ' · sin ventas') + '" aria-label="' + _ventasFmtFecha(f) + (ok ? ', cargado' : ', sin ventas') + '">'
                      + letras[i] + '<br>' + parseFechaLocal(f).getDate()
                      + (ok ? '<br><i class="fa-solid fa-circle-check" aria-hidden="true"></i>' : '') + '</div>';
            }
            return html + '</div>';
        }

        // ══════════════════════════════════════════════════════════════════════
        //  v5.28 — VENTAS SEMANALES (rediseño, decisión de Eduardo 15-oct-2026)
        //  ────────────────────────────────────────────────────────────────────
        //  Mismo look del resto de los módulos rediseñados: cabecera con volver,
        //  pills de periodo con flechas < >, buscador, Importar / Exportar,
        //  estado vacío, 3 KPIs y "Top productos" con "Ver todo".
        //
        //  Lo que NO cambia (Cero Pérdida de Datos):
        //  · Importar sigue siendo el importador de Parrot de siempre (vista
        //    previa, fechas, bloqueo de duplicados, regla create-only).
        //  · Los globales `ventas`, `ventasPeriodos` y `ventasSemanaId` siguen
        //    siendo la SEMANA ACTIVA: los usan el Total, el consumo teórico y
        //    la sincronización en vivo. Ver otra semana o el mes NO los toca:
        //    se lee aparte (leerPeriodosVentasSemana / consulta por mes) a un
        //    estado de pantalla (_vs.datos) que solo sirve para mirar.
        //  · Sin tickets: el reporte "Detalle" de Parrot no los trae. Los KPIs
        //    son Venta neta, Artículos vendidos y Precio promedio por artículo
        //    COBRADO (venta neta ÷ (artículos − cortesías − regalos 2x1)).
        // ══════════════════════════════════════════════════════════════════════

        var _vs = {
            vista:    'semana',   // 'semana' | 'mes'
            semana:   null,       // null = la semana activa (ventasSemanaId)
            mes:      null,       // 'YYYY-MM' cuando vista === 'mes'
            datos:    {},         // clave → { estado, lineas, periodos, ts, motivo }
            verTodo:  false,
            ayuda:    false,
            busqueda: '',
            dia:      null,       // v5.85: 'YYYY-MM-DD' cuando se mira la venta de UN día
            menu:     false       // v5.85: menú ⋯ del día abierto
        };
        var VENTAS_VISTA_TTL_MS = 120000;   // 2 min: lo leído de otra semana caduca solo
        var VENTAS_TOP_N = 5;

        /** Semana que se está mirando (id = lunes 'YYYY-MM-DD'). */
        function _vsSemanaVista() {
            return _vs.semana || ventasSemanaId || semanaId(new Date());
        }
        function _vsEsActiva() {
            return _vs.vista === 'semana' && (!_vs.semana || _vs.semana === ventasSemanaId);
        }
        function _vsClave() {
            if (_vs.vista === 'mes') return 'mes:' + _vs.mes;
            if (_vs.dia) return 'dia:' + _vs.dia;
            return _vsEsActiva() ? 'activa' : 'semana:' + _vsSemanaVista();
        }

        /**
         * ventasResumen(lineas) — capa de negocio, pura. KPIs del periodo:
         *   ventaNeta       suma de Venta neta del reporte
         *   articulos       unidades vendidas (incluye cortesías y regalos 2x1:
         *                   salieron de la barra igual)
         *   regalos         cortesías + promos 2x1 (a $0)
         *   cobrados        articulos − regalos
         *   precioPromedio  ventaNeta ÷ cobrados (null si no hubo cobrados o el
         *                   archivo no traía Venta neta)
         *   productos       SKU distintos con al menos una unidad
         */
        function ventasResumen(lineas) {
            var r = { ventaNeta: 0, articulos: 0, regalos: 0, cobrados: 0, precioPromedio: null, productos: 0, conImporte: false };
            (lineas || []).forEach(function(l) {
                if (!l) return;
                var n = Number(l.cantidad) || 0;
                if (n > 0) r.productos++;
                r.articulos += n;
                if (typeof l.ventaNeta === 'number' && isFinite(l.ventaNeta)) { r.ventaNeta += l.ventaNeta; if (l.ventaNeta !== 0) r.conImporte = true; }
                var p = ventaPartesLinea(l);
                r.regalos += p.cortesia + p.promo;
            });
            r.ventaNeta = Math.round(r.ventaNeta * 100) / 100;
            r.articulos = Math.round(r.articulos * 1000) / 1000;
            r.regalos   = Math.round(r.regalos * 1000) / 1000;
            r.cobrados  = Math.round(Math.max(0, r.articulos - r.regalos) * 1000) / 1000;
            r.precioPromedio = (r.cobrados > 0 && r.conImporte) ? Math.round(r.ventaNeta / r.cobrados * 100) / 100 : null;
            return r;
        }
        window.ventasResumen = ventasResumen;

        /** Top por venta neta (desempate: cantidad, luego nombre). No muta la lista. */
        function ventasTopProductos(lineas) {
            return (lineas || []).slice().sort(function(a, b) {
                var d = (Number(b.ventaNeta) || 0) - (Number(a.ventaNeta) || 0);
                if (d) return d;
                d = (Number(b.cantidad) || 0) - (Number(a.cantidad) || 0);
                if (d) return d;
                return String(a.nombre || a.sku).localeCompare(String(b.nombre || b.sku), 'es');
            });
        }
        window.ventasTopProductos = ventasTopProductos;

        /** Rango de días 'YYYY-MM-01'..'YYYY-MM-último' de un mes 'YYYY-MM'. */
        function ventasRangoMes(mes) {
            var m = /^(\d{4})-(\d{2})$/.exec(String(mes || ''));
            if (!m) return null;
            var y = Number(m[1]), mm = Number(m[2]);
            if (mm < 1 || mm > 12) return null;
            var ultimo = new Date(y, mm, 0).getDate();
            return { inicio: m[1] + '-' + m[2] + '-01', fin: m[1] + '-' + m[2] + '-' + (ultimo < 10 ? '0' : '') + ultimo };
        }
        window.ventasRangoMes = ventasRangoMes;

        /** Etiqueta corta de la pill: '12–18 oct 2026' / '29 sep – 5 oct 2026'. */
        function ventasEtiquetaCorta(semana) {
            var l = inicioSemana(semana), d = finSemana(semana);
            if (!l || !d) return '—';
            var mc = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
            if (l.getMonth() === d.getMonth()) return l.getDate() + '–' + d.getDate() + ' ' + mc[l.getMonth()] + ' ' + d.getFullYear();
            return l.getDate() + ' ' + mc[l.getMonth()] + ' – ' + d.getDate() + ' ' + mc[d.getMonth()] + ' ' + d.getFullYear();
        }
        function _vsEtiquetaMes(mes) {
            var m = /^(\d{4})-(\d{2})$/.exec(String(mes || ''));
            if (!m) return '—';
            var meses = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
            return meses[Number(m[2]) - 1] + ' ' + m[1];
        }

        /** Datos del periodo que se mira. La semana activa sale de memoria; lo demás, de Firestore. */
        function _vsDatos() {
            if (_vsEsActiva() && !_vs.dia) return { estado: 'ok', lineas: ventas || [], periodos: ventasPeriodos || [], activa: true };
            var clave = _vsClave();
            var d = _vs.datos[clave];
            if (d && d.estado === 'ok' && (Date.now() - d.ts) > VENTAS_VISTA_TTL_MS) d = null;
            if (!d) { _vsCargar(clave); d = _vs.datos[clave]; }
            return d;
        }

        async function _ventasLeerMes(mes) {
            if (!_db) throw new Error('sin conexión a Firestore');
            var r = ventasRangoMes(mes);
            if (!r) throw new Error('mes inválido');
            var snap = await _docPrincipal().collection('ventas')
                .where('fechaInicio', '>=', r.inicio).where('fechaInicio', '<=', r.fin).get();
            var out = [];
            snap.forEach(function(doc) { out.push({ id: doc.id, data: doc.data() || {} }); });
            return out;
        }

        /**
         * v5.85 — La venta de UN día: la semana en memoria es una SUMA (sin líneas por
         * documento), así que el día se lee de Firestore (leerPeriodosVentasSemana).
         * Devuelve { doc, cubiertoPor }: el documento ventas/{dia}_{dia}, o —si el día
         * se cargó dentro de un periodo de varios días o de un documento anterior a
         * 10B— ese periodo (ya viene sumado: no se puede separar por día).
         */
        function _ventasDiaDeDocs(dia, docs) {
            var id = dia + '_' + dia;
            var doc = null, cubierto = null;
            (docs || []).forEach(function(x) {
                if (x.id === id) { doc = x; return; }
                var per = _ventasPeriodoDeDoc(x.id, x.data);
                if (per.inicio <= dia && dia <= per.fin) cubierto = per;
            });
            return { doc: doc, cubiertoPor: doc ? null : cubierto };
        }
        window._ventasDiaDeDocs = _ventasDiaDeDocs;

        function _vsCargarDia(clave) {
            var dia = clave.slice(4);
            _vs.datos[clave] = { estado: 'cargando', lineas: [], periodos: [], ts: Date.now(), dia: dia };
            if (!_db) { _vs.datos[clave] = { estado: 'error', lineas: [], periodos: [], ts: Date.now(), dia: dia, motivo: 'Sin conexión: no se pueden leer las ventas de un día.' }; return; }
            leerPeriodosVentasSemana(semanaId(dia)).then(function(docs) {
                var r = _ventasDiaDeDocs(dia, docs);
                _vs.datos[clave] = {
                    estado: 'ok', ts: Date.now(), dia: dia,
                    lineas: r.doc ? (Array.isArray(r.doc.data.lineas) ? r.doc.data.lineas : []) : [],
                    periodos: r.doc ? [_ventasPeriodoDeDoc(r.doc.id, r.doc.data)] : [],
                    doc: r.doc, cubiertoPor: r.cubiertoPor
                };
            }).catch(function(e) {
                console.warn('[Ventas] No se pudo leer el día ' + dia + ':', e);
                _vs.datos[clave] = { estado: 'error', lineas: [], periodos: [], ts: Date.now(), dia: dia, motivo: 'No se pudieron leer las ventas de este día. Revisa la conexión e inténtalo de nuevo.' };
            }).then(function() {
                if (typeof activeTab !== 'undefined' && activeTab === 'ventas' && _vsClave() === clave && typeof renderTab === 'function') renderTab();
            });
        }

        function _vsCargar(clave) {
            if (clave.indexOf('dia:') === 0) { _vsCargarDia(clave); return; }
            _vs.datos[clave] = { estado: 'cargando', lineas: [], periodos: [], ts: Date.now() };
            if (!_db) { _vs.datos[clave] = { estado: 'error', lineas: [], periodos: [], ts: Date.now(), motivo: 'Sin conexión: solo se puede ver la semana activa.' }; return; }
            var lectura = clave.indexOf('mes:') === 0 ? _ventasLeerMes(clave.slice(4)) : leerPeriodosVentasSemana(clave.slice(7));
            lectura.then(function(docs) {
                _vs.datos[clave] = {
                    estado: 'ok', ts: Date.now(),
                    lineas: _ventasAgregarLineas(docs.map(function(x) { return (x.data || {}).lineas; })),
                    periodos: docs.map(function(x) { return _ventasPeriodoDeDoc(x.id, x.data); })
                        .sort(function(a, b) { return a.inicio < b.inicio ? -1 : (a.inicio > b.inicio ? 1 : 0); })
                };
            }).catch(function(e) {
                console.warn('[Ventas] No se pudo leer ' + clave + ':', e);
                _vs.datos[clave] = { estado: 'error', lineas: [], periodos: [], ts: Date.now(), motivo: 'No se pudieron leer las ventas de este periodo. Revisa la conexión e inténtalo de nuevo.' };
            }).then(function() {
                if (typeof activeTab !== 'undefined' && activeTab === 'ventas' && _vsClave() === clave && typeof renderTab === 'function') renderTab();
            });
        }

        /** Flechas < >: mueve una semana (o un mes en la vista Mes). Nunca pasa de hoy. */
        function ventasMoverPeriodo(delta) {
            delta = delta < 0 ? -1 : 1;
            _vs.dia = null; _vs.menu = false;
            if (_vs.vista === 'mes') {
                var m = /^(\d{4})-(\d{2})$/.exec(_vs.mes || '');
                if (!m) return;
                var f = new Date(Number(m[1]), Number(m[2]) - 1 + delta, 1);
                var nuevo = f.getFullYear() + '-' + (f.getMonth() < 9 ? '0' : '') + (f.getMonth() + 1);
                var hoy = fechaISOLocal(new Date()).slice(0, 7);
                if (nuevo > hoy) return;
                _vs.mes = nuevo;
            } else {
                var s = delta < 0 ? semanaAnterior(_vsSemanaVista()) : semanaSiguiente(_vsSemanaVista());
                if (!s || s > semanaId(new Date())) return;
                _vs.semana = (s === ventasSemanaId) ? null : s;
            }
            _vs.verTodo = false;
            renderTab();
        }
        function ventasVerSemanaActiva() { _vs.vista = 'semana'; _vs.semana = null; _vs.dia = null; _vs.menu = false; _vs.verTodo = false; renderTab(); }
        function ventasVerSemanaAnterior() {
            _vs.vista = 'semana';
            _vs.semana = semanaAnterior(ventasSemanaId || semanaId(new Date()));
            _vs.dia = null; _vs.menu = false;
            _vs.verTodo = false; renderTab();
        }
        function ventasVerMes() {
            if (_vs.vista === 'mes') { ventasVerSemanaActiva(); return; }
            _vs.vista = 'mes';
            _vs.mes = String(_vsSemanaVista()).slice(0, 7);
            _vs.dia = null; _vs.menu = false;
            _vs.verTodo = false; renderTab();
        }
        /**
         * v5.61 — selector «Semana | Mes» (propuesta 3.7). Elegir el segmento que ya está activo no hace
         * nada. Mes abre el mes de la semana que se mira. Semana vuelve a la semana activa, que es la
         * que usan el Total y el consumo teórico. Misma lógica de siempre: ventasVerMes y ventasVerSemanaActiva.
         */
        function ventasVerVista(v) {
            if (v === 'mes') { if (_vs.vista !== 'mes') ventasVerMes(); return; }
            if (v === 'semana' && _vs.vista === 'mes') ventasVerSemanaActiva();
        }
        function ventasRecargarVista() { delete _vs.datos[_vsClave()]; renderTab(); }
        function ventasToggleVerTodo() { _vs.verTodo = !_vs.verTodo; if (typeof BusquedaUI !== 'undefined') BusquedaUI.refrescar('ventas', { sinAnimacion: true }); }
        function ventasToggleAyuda() { _vs.ayuda = !_vs.ayuda; renderTab(); }
        function ventasImportarDesdeModulo() {
            if (!hasPermission('sales.import')) { showNotification('⚠️ No tienes permiso para importar ventas'); return; }
            _vs.datos = {};   // lo importado debe verse al volver
            if (typeof importarElegirArchivo === 'function') importarElegirArchivo('ventas'); else ventasImportarExcel();
        }

        /** Exporta a .xlsx lo que se está mirando (semana o mes). Solo lectura. */
        function ventasExportarExcel() {
            if (!hasPermission('sales.read')) { showNotification('⚠️ No tienes acceso a las ventas'); return; }
            var d = _vsDatos();
            if (!d || d.estado !== 'ok' || !d.lineas.length) { showNotification('ℹ️ No hay ventas que exportar en este periodo'); return; }
            if (typeof XLSX === 'undefined') { showNotification('⏳ Cargando librería Excel… intenta en unos segundos'); return; }
            var r = ventasResumen(d.lineas);
            var esMes = _vs.vista === 'mes';
            var etiqueta = esMes ? _vsEtiquetaMes(_vs.mes) : (_vs.dia ? _ventasFmtFecha(_vs.dia) : etiquetaSemana(_vsSemanaVista()));
            var filas = ventasTopProductos(d.lineas).map(function(l) {
                var p = ventaPartesLinea(l);
                return [l.sku, l.nombre || '', l.tipo || '', Number(l.cantidad) || 0, p.cortesia, p.promo,
                        (typeof l.ventaNeta === 'number') ? l.ventaNeta : ''];
            });
            var wb = XLSX.utils.book_new();
            var ws = XLSX.utils.aoa_to_sheet([['SKU', 'Producto', 'Tipo', 'Cantidad', 'Cortesía', 'Regalo 2x1', 'Venta neta']].concat(filas));
            ws['!cols'] = [{ wch: 12 }, { wch: 34 }, { wch: 16 }, { wch: 10 }, { wch: 10 }, { wch: 11 }, { wch: 12 }];
            XLSX.utils.book_append_sheet(wb, ws, 'Ventas');
            var res = XLSX.utils.aoa_to_sheet([
                ['Periodo', etiqueta],
                ['Días con ventas', ventasCoberturaSemana(d.periodos).length],
                ['Venta neta', r.ventaNeta],
                ['Artículos vendidos', r.articulos],
                ['Cortesías y regalos 2x1', r.regalos],
                ['Precio promedio por artículo cobrado', r.precioPromedio === null ? '' : r.precioPromedio],
                ['Productos distintos', r.productos],
                ['Exportado', new Date().toLocaleString('es-MX')]
            ]);
            res['!cols'] = [{ wch: 36 }, { wch: 40 }];
            XLSX.utils.book_append_sheet(wb, res, 'Resumen');
            var nombre = 'ventas_' + (esMes ? 'mes_' + _vs.mes : (_vs.dia ? 'dia_' + _vs.dia : 'semana_' + _vsSemanaVista())) + '.xlsx';
            XLSX.writeFile(wb, nombre);
            showNotification('✅ Ventas exportadas: ' + nombre);
        }

        // D6 (v5.61) — importes con 2 decimales siempre ($1,500.00), con el formateador común de js/00.
        // Solo cambia cómo se ven: los valores guardados, los cálculos y el Excel no cambian.
        function _vsMoneda(n) {
            var v = Number(n) || 0;
            return (typeof biDinero === 'function') ? biDinero(v) : '$' + v.toFixed(2);
        }
        function _vsNum(n) { return (Math.round((Number(n) || 0) * 1000) / 1000).toLocaleString('es-MX'); }

        /** v5.61 — «18.2 %» de la venta neta del periodo (null si no hay importe con qué comparar). */
        function _vsParte(ventaNeta, total) {
            if (typeof ventaNeta !== 'number' || !(total > 0)) return null;
            var p = Math.round(ventaNeta / total * 1000) / 10;
            return p.toLocaleString('es-MX', { maximumFractionDigits: 1 }) + ' %';
        }

        function _vsFila(l, pos, totalVenta) {
            var n = Number(l.cantidad) || 0;
            var p = ventaPartesLinea(l);
            var cobr = Math.max(0, n - p.cortesia - p.promo);
            var tieneImp = typeof l.ventaNeta === 'number';
            var prom = (tieneImp && cobr > 0) ? (l.ventaNeta / cobr) : null;
            var parte = tieneImp ? _vsParte(l.ventaNeta, totalVenta) : null;
            return '<li class="vs-fila">'
                 + (pos ? '<span class="vs-fila__pos num" aria-hidden="true">' + pos + '</span>' : '')
                 + '<div class="vs-fila__izq">'
                 + (l.tipo ? '<span class="vs-pill">' + escapeHtml(l.tipo) + '</span>' : '')
                 + '<span class="vs-fila__nom">' + escapeHtml(l.nombre || l.sku) + '</span>'
                 + '<span class="vs-fila__sku">' + escapeHtml(l.sku) + _ventasEtiquetaRegalo(l)
                 + '</span>'
                 + '</div>'
                 + '<div class="vs-fila__der">'
                 + '<span class="vs-fila__imp num">' + (tieneImp ? _vsMoneda(l.ventaNeta) : '—')
                 + (parte ? ' <span class="vs-fila__parte" title="Parte de la venta total">' + parte + '</span>' : '') + '</span>'
                 + '<span class="vs-fila__cant num">' + _vsNum(n) + ' u.' + (prom !== null ? ' · ' + _vsMoneda(Math.round(prom * 100) / 100) + ' c/u' : '') + '</span>'
                 + '</div></li>';
        }

        /** Región del buscador: microcopy + top productos (o coincidencias). */
        function _renderVentasResultados() {
            var d = _vsDatos();
            var base = (d && d.estado === 'ok') ? d.lineas : [];
            var lista = ventasTopProductos(base);
            // v5.61 — lugar en el top (por venta neta) y parte de la venta del periodo completo:
            // al buscar, cada producto conserva su lugar real, no el de la lista filtrada.
            var orden = {};
            lista.forEach(function(l, i) { orden[l.sku] = i; });
            var totalVenta = ventasResumen(base).ventaNeta;
            var filtrando = !!(_vs.busqueda && _vs.busqueda.trim());
            if (filtrando && typeof _motorVentas !== 'undefined') {
                var hallados = _motorVentas.buscar(base, _vs.busqueda).items;
                lista = hallados.slice().sort(function(a, b) { return orden[a.sku] - orden[b.sku]; });
            }
            var r = ventasResumen(lista);
            var h = '<div class="vs-micro"><span>' + lista.length + ' producto' + (lista.length === 1 ? '' : 's')
                  + ' • ' + _vsNum(r.articulos) + ' artículo' + (r.articulos === 1 ? '' : 's') + '</span>'
                  + (filtrando ? '<span class="vs-micro__der">de ' + base.length + '</span>' : '') + '</div>';
            if (!base.length) return { html: h, coincidencias: 0, total: 0 };   // el estado vacío lo pinta renderVentasTab
            if (!lista.length) {
                h += '<div class="vs-vacio vs-vacio--chico"><div class="vs-vacio__t">Sin coincidencias</div>'
                   + '<div class="vs-vacio__s">Prueba con otra palabra o con el SKU.</div></div>';
                return { html: h, coincidencias: 0, total: base.length };
            }
            var mostrar = (filtrando || _vs.verTodo) ? lista : lista.slice(0, VENTAS_TOP_N);
            h += '<section class="vs-top" aria-labelledby="vsTopTit">'
               + '<div class="vs-top__cab"><h3 id="vsTopTit" class="vs-top__tit">' + (filtrando ? 'Coincidencias' : 'Top productos vendidos') + '</h3>'
               + ((!filtrando && lista.length > VENTAS_TOP_N)
                    ? '<button type="button" class="vs-link" onclick="ventasToggleVerTodo()" aria-expanded="' + _vs.verTodo + '">'
                      + (_vs.verTodo ? 'Ver menos' : 'Ver todo (' + lista.length + ')') + '</button>' : '')
               + '</div><ol class="vs-lista">' + mostrar.map(function(l) { return _vsFila(l, orden[l.sku] + 1, totalVenta); }).join('') + '</ol></section>';
            return { html: h, coincidencias: lista.length, total: base.length };
        }
        window._renderVentasResultados = _renderVentasResultados;

        /**
         * v5.61 — selector de periodo ÚNICO (propuesta 3.7, auditoría O-3.7):
         *   «Semana | Mes»  (segmentado, mismo componente que Historia)
         *   ‹  16–22 nov 2026  ›   y debajo qué es: Semana activa · Solo consulta · Mes
         * Antes competían tres controles: flechas, una pill central que regresaba a la semana activa
         * y los atajos «Semana anterior» y «Mes». La flecha ‹ ya lleva a la semana anterior y el
         * segmento Mes cambia de vista, así que esos atajos se quitaron. Volver a la semana activa
         * sigue en el aviso «Solo consulta» y en el segmento Semana. La navegación es la de siempre
         * (ventasMoverPeriodo, _vs): no cambia qué periodo se lee ni cómo se calcula.
         */
        function _vsPeriodoPills() {
            var esMes = _vs.vista === 'mes';
            var activa = _vsEsActiva();
            var etiqueta = esMes ? _vsEtiquetaMes(_vs.mes) : ventasEtiquetaCorta(_vsSemanaVista());
            var completa = esMes ? _vsEtiquetaMes(_vs.mes) : etiquetaSemana(_vsSemanaVista());
            var tope = esMes ? (_vs.mes >= fechaISOLocal(new Date()).slice(0, 7)) : (_vsSemanaVista() >= semanaId(new Date()));
            var nota = esMes ? 'Periodos que inician en el mes' : (activa ? 'Semana activa' : 'Solo consulta');
            var seg = function(v, txt, on) {
                return '<button type="button" class="fvs-tab' + (on ? ' fvs-tab--on' : '') + '" aria-pressed="' + on + '"'
                     + ' onclick="ventasVerVista(\'' + jsArg(v) + '\')">' + txt + '</button>';
            };
            return '<div class="vs-sel">'
                 + '<div class="fvs-tabs vs-seg" role="group" aria-label="Ver las ventas por">'
                 + seg('semana', 'Semana', !esMes) + seg('mes', 'Mes', esMes) + '</div>'
                 + '<div class="vs-periodo" role="group" aria-label="' + (esMes ? 'Cambiar de mes' : 'Cambiar de semana') + '">'
                 + '<button type="button" class="vs-flecha" onclick="ventasMoverPeriodo(-1)" aria-label="' + (esMes ? 'Mes anterior' : 'Semana anterior a la mostrada') + '">'
                 + '<i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>'
                 + '<p class="vs-periodo__actual" role="status" aria-live="polite" aria-label="' + escapeHtml(completa) + (activa ? ' (semana activa)' : (esMes ? '' : ' (solo consulta)')) + '">'
                 + '<b class="vs-periodo__txt">' + escapeHtml(etiqueta) + '</b>'
                 + '<span class="vs-periodo__nota' + (activa ? ' vs-periodo__nota--activa' : '') + '">' + nota + '</span></p>'
                 + '<button type="button" class="vs-flecha" onclick="ventasMoverPeriodo(1)" aria-label="' + (esMes ? 'Mes siguiente' : 'Semana siguiente') + '"' + (tope ? ' disabled' : '') + '>'
                 + '<i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>'
                 + '</div></div>';
        }

        function _vsKpis(d) {
            var r = ventasResumen(d.lineas);
            // v5.61 — un «—» siempre dice por qué (propuesta 3.7: «KPI con guion sin explicar»).
            var porQuePromedio = !r.conImporte ? 'el reporte no trae importe' : (r.cobrados > 0 ? 'por artículo cobrado' : 'sin artículos cobrados');
            return '<div class="vs-kpis">'
                 + '<div class="vs-kpi"><span class="vs-kpi__ico"><i class="fa-solid fa-chart-line" aria-hidden="true"></i></span>'
                 + '<span class="vs-kpi__lbl">Venta neta</span><span class="vs-kpi__val num">' + (r.conImporte ? _vsMoneda(r.ventaNeta) : '—') + '</span>'
                 + (r.conImporte ? '' : '<span class="vs-kpi__sub">el reporte no trae importe</span>') + '</div>'
                 + '<div class="vs-kpi"><span class="vs-kpi__ico"><i class="fa-solid fa-ticket" aria-hidden="true"></i></span>'
                 + '<span class="vs-kpi__lbl">Artículos vendidos</span><span class="vs-kpi__val num">' + _vsNum(r.articulos) + '</span>'
                 + (r.regalos > 0 ? '<span class="vs-kpi__sub">' + _vsNum(r.regalos) + ' de regalo</span>' : '') + '</div>'
                 + '<div class="vs-kpi"><span class="vs-kpi__ico"><i class="fa-solid fa-receipt" aria-hidden="true"></i></span>'
                 + '<span class="vs-kpi__lbl">Precio promedio</span><span class="vs-kpi__val num">' + (r.precioPromedio === null ? '—' : _vsMoneda(r.precioPromedio)) + '</span>'
                 + '<span class="vs-kpi__sub">' + (r.precioPromedio === null ? porQuePromedio : 'por artículo cobrado') + '</span></div>'
                 + '</div>';
        }

        // ══════════════════════════════════════════════════════════════════════
        //  v5.85 — VER LA VENTA DE UN DÍA y ELIMINAR UNA VENTA IMPORTADA
        //  ────────────────────────────────────────────────────────────────────
        //  · «Ver un día»: un selector de fecha junto al de semana/mes. Lee
        //    ventas/{día}_{día} (ver _vsCargarDia). No toca la semana en memoria.
        //  · «⋯ → Eliminar venta»: solo administración con sales.import, solo la
        //    venta de UN día importada por día, solo en la semana ACTIVA y solo si
        //    el inventario de ese día ya está contabilizado (hay un corte vigente —
        //    el mismo que usa el Total, incluidos los importados de Excel — con
        //    fecha ≥ el día). Con ese corte, la venta ya está dentro del conteo
        //    físico: borrarla NO mueve el Total. Siempre con copia en la Papelera
        //    (mismo batch) y restaurable 30 días.
        // ══════════════════════════════════════════════════════════════════════

        /** Selector «Ver un día» (solo en la vista Semana). */
        function _vsSelectorDia() {
            if (_vs.vista === 'mes') return '';
            return '<div class="vs-sel">'
                 + '<label class="vt-campo">Ver la venta de un día'
                 + '<input type="date" id="ventasVerDiaInput" value="' + escapeHtml(_vs.dia || '') + '" max="' + fechaISOLocal(new Date()) + '" '
                 + 'onchange="ventasVerDia(this.value)"></label>'
                 + (_vs.dia ? '<button type="button" class="vs-link" onclick="ventasVerDia(\'\')">Ver semana completa</button>' : '')
                 + '</div>';
        }

        function ventasVerDia(iso) {
            _vs.menu = false;
            if (!iso) { _vs.dia = null; renderTab(); return; }
            if (!parseFechaLocal(iso)) return;
            if (iso > fechaISOLocal(new Date())) { showNotification('ℹ️ No hay ventas de fechas futuras'); return; }
            _vs.vista = 'semana';
            var s = semanaId(iso);
            _vs.semana = (s === ventasSemanaId) ? null : s;
            _vs.dia = iso;
            _vs.verTodo = false;
            renderTab();
        }

        /**
         * ventaEliminarPermitida(c) — la regla de la eliminación, PURA (sin red ni pantalla).
         * c: { esAdmin, puedeImportar, enLinea, inicio, fin, legado, semanaActiva, semanaHoy, anclaFecha }
         * Devuelve { ok, motivo }. El servidor solo exige una parte (ver firestore.rules);
         * el resto —semana activa y corte contabilizado— lo comprueba ESTA función en la app.
         */
        function ventaEliminarPermitida(c) {
            c = c || {};
            var no = function(m) { return { ok: false, motivo: m }; };
            if (!c.esAdmin || !c.puedeImportar) return no('Solo administración, con permiso para importar ventas, puede eliminar una venta.');
            if (c.legado || !c.inicio || c.inicio !== c.fin) return no('Solo se elimina la venta de un día importada por día. Este periodo abarca varios días o es anterior al registro por día.');
            if (!c.enLinea) return no('Sin conexión: conéctate a internet para eliminar la venta.');
            var sem = semanaId(c.inicio);
            if (!sem || !c.semanaActiva || sem !== c.semanaActiva || c.semanaActiva !== c.semanaHoy) {
                return no('Solo se puede eliminar una venta dentro de la semana activa.');
            }
            if (!c.anclaFecha) return no('Primero debe contabilizarse el inventario: no hay un corte contabilizado vigente.');
            if (c.anclaFecha < c.inicio) {
                return no('El inventario del ' + _ventasFmtFecha(c.inicio) + ' todavía no está contabilizado (último corte: ' + _ventasFmtFecha(c.anclaFecha)
                        + '). Contabilízalo y vuelve a intentar.');
            }
            return { ok: true, motivo: null };
        }

        function _ventasContextoEliminar(per) {
            return {
                esAdmin: (typeof isAdmin === 'function') && isAdmin(),
                puedeImportar: hasPermission('sales.import'),
                enLinea: (typeof navigator === 'undefined') || navigator.onLine !== false,
                inicio: per && per.inicio, fin: per && per.fin, legado: !!(per && per.legado),
                semanaActiva: ventasSemanaId, semanaHoy: semanaId(new Date()),
                anclaFecha: (typeof ventaTurnoAnclaFecha === 'function') ? ventaTurnoAnclaFecha() : null
            };
        }

        /** Corte vigente RELEÍDO del servidor (el que usa el Total). null si no hay o no se pudo leer. */
        function _ventasAnclaFresca() {
            return new Promise(function(resolve) {
                if (typeof existenciaInvalidarInicial !== 'function' || typeof existenciaCargarInicial !== 'function') { resolve(null); return; }
                var t = setTimeout(function() { resolve(null); }, 10000);
                existenciaInvalidarInicial();
                existenciaCargarInicial(function() { clearTimeout(t); resolve(ventaTurnoAnclaFecha()); });
            });
        }

        /** Banner de la venta del día + menú ⋯ (solo administración con sales.import). */
        function _vsBannerDia(d) {
            var puede = (typeof isAdmin === 'function') && isAdmin() && hasPermission('sales.import');
            var per = d.periodos && d.periodos[0];
            var menu = '';
            if (puede && d.doc && per && !per.legado && per.inicio === per.fin) {
                menu = '<div class="rec-menu vs-menu" data-vs-menu-wrap>'
                     + '<button type="button" class="rec-menu__btn" data-vs-menu aria-haspopup="menu" aria-expanded="' + (_vs.menu ? 'true' : 'false') + '"'
                     + ' aria-label="Opciones de la venta del ' + escapeHtml(_ventasFmtFecha(_vs.dia)) + '" title="Opciones"><i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i></button>'
                     + '<div class="rec-menu__lista" role="menu"' + (_vs.menu ? '' : ' hidden') + '>'
                     + '<button type="button" role="menuitem" class="rec-menu__item rec-menu__item--peligro" data-vs-accion="eliminar">'
                     + '<i class="fa-solid fa-trash" aria-hidden="true"></i> Eliminar venta</button>'
                     + '</div></div>';
            }
            var archivo = d.doc && d.doc.data && d.doc.data.archivo;
            return '<div class="vs-aviso" role="status"><i class="fa-solid fa-calendar-check" aria-hidden="true"></i>'
                 + '<span class="flex-1">Venta del <b>' + escapeHtml(_ventasFmtFecha(_vs.dia)) + '</b>'
                 + (archivo ? ' · ' + escapeHtml(String(archivo)) : '') + '</span>' + menu + '</div>';
        }

        function _vsMenuPintar() {
            Array.prototype.forEach.call(document.querySelectorAll('[data-vs-menu-wrap]'), function(w) {
                var l = w.querySelector('.rec-menu__lista'), b = w.querySelector('[data-vs-menu]');
                if (l) l.hidden = !_vs.menu;
                if (b) b.setAttribute('aria-expanded', _vs.menu ? 'true' : 'false');
                if (_vs.menu && l) { var it = l.querySelector('[role="menuitem"]'); if (it && it.focus) it.focus(); }
            });
        }
        if (typeof document !== 'undefined' && document.addEventListener) {
            document.addEventListener('click', function(e) {
                var t = e.target && e.target.closest ? e.target : null;
                if (!t) return;
                if (t.closest('[data-vs-menu]')) { _vs.menu = !_vs.menu; _vsMenuPintar(); return; }
                if (t.closest('[data-vs-accion]')) { _vs.menu = false; _vsMenuPintar(); ventasEliminarDia(); return; }
                if (_vs.menu && !t.closest('[data-vs-menu-wrap]')) { _vs.menu = false; _vsMenuPintar(); }
            });
            document.addEventListener('keydown', function(e) {
                if (e.key === 'Escape' && _vs.menu) { _vs.menu = false; _vsMenuPintar(); }
            });
        }

        var _ventasEliminando = false;
        /**
         * Elimina la venta importada del día que se mira. Orden: permisos → lectura FRESCA
         * del documento y del corte vigente → la misma regla (ventaEliminarPermitida) →
         * confirmación → UN batch con la copia en la papelera + el borrado (si falla uno,
         * no se hace ninguno). Después se relee la semana activa y se invalidan los cachés.
         */
        async function ventasEliminarDia() {
            var dia = _vs.dia;
            if (!dia || _ventasEliminando) return;
            if (!hasPermission('sales.import') || !(typeof isAdmin === 'function' && isAdmin())) {
                showNotification('⚠️ Solo administración puede eliminar una venta importada'); return;
            }
            if (!_db) { showNotification('📴 Sin conexión a Firestore'); return; }
            if (typeof navigator !== 'undefined' && navigator.onLine === false) { showNotification('📴 Sin conexión — conéctate para eliminar la venta'); return; }
            _ventasEliminando = true;
            try {
                var id = _ventasPeriodoId(dia, dia);
                var ref = _docPrincipal().collection('ventas').doc(id);
                var snap;
                try { snap = await ref.get({ source: 'server' }); }
                catch (e) { console.error('[Ventas] No se pudo leer la venta:', e); showNotification('❌ No se pudo consultar la venta en el servidor. No se eliminó nada.'); return; }
                if (!snap.exists) {
                    _vs.datos = {}; renderTab();
                    showNotification('ℹ️ Esa venta ya no existe'); return;
                }
                var data = snap.data() || {};
                var per = _ventasPeriodoDeDoc(id, data);
                var ancla = await _ventasAnclaFresca();
                var ctx = _ventasContextoEliminar(per);
                ctx.anclaFecha = ancla;
                var v = ventaEliminarPermitida(ctx);
                if (!v.ok) { showNotification('🛑 ' + v.motivo); return; }
                var reg = (typeof papeleraRegistroVenta === 'function')
                    ? papeleraRegistroVenta(id, data, { uidActor: (typeof currentUserUid !== 'undefined') ? currentUserUid : null })
                    : null;
                if (!reg) { showNotification('🛑 La papelera no está disponible. No se eliminó nada.'); return; }
                if (JSON.stringify(reg.data).length > (typeof PAPELERA_MAX_BYTES !== 'undefined' ? PAPELERA_MAX_BYTES : 700000)) {
                    showNotification('🛑 La venta es demasiado grande para guardarla en la papelera. No se eliminó nada.'); return;
                }
                var res = ventasResumen(Array.isArray(data.lineas) ? data.lineas : []);
                showConfirm('🗑️ ELIMINAR LA VENTA IMPORTADA\n\nDía: ' + _ventasFmtFecha(dia) + (data.archivo ? ' · ' + data.archivo : '') + '\n'
                    + (Array.isArray(data.lineas) ? data.lineas.length : 0) + ' SKU · ' + _vsNum(res.articulos) + ' artículos\n\n'
                    + 'El inventario de ese día ya está contabilizado (corte del ' + _ventasFmtFecha(ancla) + '): el Total NO cambia. '
                    + 'Dejará de contar para el consumo teórico de la semana.\n\n'
                    + 'Se guarda una copia completa en la Papelera: se puede restaurar durante 30 días.\n\n¿Eliminar?',
                    async function() {
                        try {
                            if (typeof _crearBackupNombrado === 'function') _crearBackupNombrado('pre_eliminar_venta_' + Date.now());
                            var base = _docPrincipal();
                            var batch = _db.batch();
                            batch.set(base.collection('papelera').doc(reg.id), reg.data);
                            batch.delete(base.collection('ventas').doc(id));
                            await batch.commit();
                        } catch (e) {
                            console.error('[Ventas] Error eliminando la venta:', e);
                            var denegado = e && (e.code === 'permission-denied' || /permission/i.test(e.message || ''));
                            showNotification(denegado ? '🛑 El servidor rechazó la eliminación (faltan las reglas nuevas: despliega firestore.rules). No se borró nada.'
                                                      : '❌ No se pudo eliminar la venta: ' + (e && e.message ? e.message : 'error') + '. No se borró nada.');
                            return;
                        }
                        // La venta YA se eliminó (con copia en la papelera): lo que sigue nunca debe decir «no se borró».
                        try {
                            if (typeof _registrarEnSyncQueue === 'function') {
                                _registrarEnSyncQueue({ tipo: 'venta_eliminada', detalle: 'Venta importada del ' + dia + ' eliminada (copia en la papelera)',
                                                        ventaId: id, papeleraId: reg.id, motivo: 'Eliminación de una venta importada' });
                            }
                            await cargarVentasSemana(ventasSemanaId);
                            if (typeof existenciaInvalidarInicial === 'function') existenciaInvalidarInicial();
                            if (typeof existenciaCargarInicial === 'function') existenciaCargarInicial(function() { if (typeof renderTab === 'function') renderTab(); });
                            if (typeof consumoTeoricoInvalidar === 'function') consumoTeoricoInvalidar();
                        } catch (e2) {
                            console.warn('[Ventas] Venta eliminada; falló una tarea posterior (se recalculará al recargar):', e2);
                        }
                        _vs.datos = {};
                        showNotification('✅ Venta del ' + _ventasFmtFecha(dia) + ' eliminada — copia en la Papelera');
                        renderTab();
                    });
            } finally {
                _ventasEliminando = false;
            }
        }

        function renderVentasTab() {
            if (!hasPermission('sales.read')) {
                return '<div class="vt-vacio"><p><i class="fa-solid fa-lock" aria-hidden="true"></i> No tienes acceso a las ventas.</p></div>';
            }
            if (typeof ventasImportView === 'undefined') ventasImportView = 'lista';
            if (ventasImportView === 'vista_previa' && _ventasImportPendiente) {
                _vs.datos = {};
                return '<div class="vt-wrap">' + renderVistaPreviaVentas(_ventasImportPendiente) + '</div>';
            }
            if (ventasImportView === 'incidencias' && _ventasImportResultado) {
                _vs.datos = {};
                return '<div class="vt-wrap">' + renderIncidenciasVentas(_ventasImportResultado) + '</div>';
            }

            // v5.40 — Control de negativos (js/94-control-negativos.js).
            if (typeof controlNegativosActivo === 'function' && controlNegativosActivo()) return renderControlNegativos();

            var puedeImportar = hasPermission('sales.import');
            var d = _vsDatos();
            var esMes = _vs.vista === 'mes';
            var hayDatos = d.estado === 'ok' && d.lineas.length > 0;
            var estadoSync = (typeof _syncEnabled !== 'undefined' && !_syncEnabled) ? 'pendiente' : 'ok';

            var html = '<div class="vt-wrap vs-pantalla">';
            html += moduloCabecera('Ventas', "switchTab('inicio')", estadoSync, 'Ventas del POS por semana: impórtalas y revisa el consumo de insumos.');
            // v5.43 — como Compras: encabezado, luego las acciones (Importar primero),
            // luego periodo y búsqueda.
            html += '<div class="vs-acciones">'
                  + (puedeImportar ? '<button type="button" class="vs-btn vs-btn--primario" onclick="ventasImportarDesdeModulo()">'
                                   + '<span class="vs-btn__circulo"><i class="fa-solid fa-file-arrow-up" aria-hidden="true"></i></span> Importar Ventas</button>' : '')
                  + '<button type="button" class="vs-btn vs-btn--secundario" onclick="ventasExportarExcel()"' + (hayDatos ? '' : ' disabled') + '>'
                  + '<i class="fa-solid fa-download" aria-hidden="true"></i> Exportar</button>'
                  + '</div>';
            html += _vsPeriodoPills();
            html += _vsSelectorDia();
            html += BusquedaUI.barra('ventas', { placeholder: 'Buscar por producto o SKU', etiqueta: 'Buscar en las ventas' });
            // v5.40 — acceso al Control de negativos, con cuántos insumos están por debajo de cero.
            if (typeof controlNegativosAbrir === 'function' && hasPermission('purchases.read')) {
                var nNeg = (typeof controlNegativosConteo === 'function') ? controlNegativosConteo() : null;
                html += '<button type="button" class="ps-acceso cn-acceso' + (nNeg ? ' cn-acceso--neg' : '') + '" onclick="controlNegativosAbrir()">'
                      + '<i class="fa-solid fa-scale-unbalanced" aria-hidden="true"></i><span>Control de negativos</span>'
                      + (nNeg ? '<b class="cn-acceso__n num">' + nNeg + '</b>' : '')
                      + '<i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>';
            }

            if (!_vsEsActiva()) {
                html += '<div class="vs-aviso" role="status"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> '
                      + 'Solo consulta. El Total y el consumo teórico usan la <b>' + escapeHtml(ventasSemanaId ? etiquetaSemana(ventasSemanaId) : 'semana activa') + '</b>.'
                      + (esMes ? ' El mes suma los periodos que <b>inician</b> en él.' : '')
                      + ' <button type="button" class="vs-link" onclick="ventasVerSemanaActiva()">Ir a la semana activa</button></div>';
            }

            if (_vs.dia && d.estado === 'ok') html += _vsBannerDia(d);

            if (d.estado === 'cargando') {
                html += '<div class="vs-vacio" role="status" aria-live="polite"><i class="fa-solid fa-arrows-rotate fa-spin" aria-hidden="true"></i>'
                      + '<div class="vs-vacio__t">Cargando ventas…</div></div></div>';
                return html;
            }
            if (d.estado === 'error') {
                html += '<div class="vs-vacio" role="alert"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>'
                      + '<div class="vs-vacio__t">No disponible</div><div class="vs-vacio__s">' + escapeHtml(d.motivo || '') + '</div>'
                      + (_db ? '<button type="button" class="vs-link" onclick="ventasRecargarVista()">Reintentar</button>' : '') + '</div></div>';
                return html;
            }

            if (!hayDatos) {
                var periodoTxt = esMes ? 'el mes de ' + _vsEtiquetaMes(_vs.mes).toLowerCase() : (_vs.dia ? 'el ' + _ventasFmtFecha(_vs.dia) : 'la ' + etiquetaSemana(_vsSemanaVista()));
                html += BusquedaUI.region('ventas', _renderVentasResultados().html);
                html += '<div class="vs-vacio">'
                      + '<span class="vs-vacio__ico"><i class="fa-solid fa-chart-line" aria-hidden="true"></i></span>'
                      + '<div class="vs-vacio__t">' + (esMes ? 'Sin ventas este mes' : (_vs.dia ? 'Sin venta importada este día' : 'Sin ventas esta semana')) + '</div>'
                      + '<div class="vs-vacio__s">' + (_vs.dia && d.cubiertoPor
                            ? 'Ese día se cargó dentro de un periodo de varios días (' + escapeHtml(_ventasTextoRango(d.cubiertoPor.inicio, d.cubiertoPor.fin))
                              + ') y las cantidades ya vienen sumadas: no se puede ver ni eliminar por día. '
                            : 'Todavía no hay ventas cargadas para ' + escapeHtml(periodoTxt) + '. ')
                      + (puedeImportar ? 'Impórtalas desde el reporte del POS (Parrot, hoja "Detalle") con <b>Importar Ventas</b>.'
                                       : 'El administrador todavía no las importa.') + '</div>'
                      + '</div>'
                      + '<div class="vs-total"><span>Venta neta <b class="num">' + _vsMoneda(0) + '</b></span>'
                      + (puedeImportar ? '<button type="button" class="mc-pill" onclick="ventasToggleAyuda()" aria-expanded="' + _vs.ayuda + '">Cómo importar</button>' : '')
                      + '</div>';
                if (_vs.ayuda && puedeImportar) {
                    html += '<ol class="vs-ayuda">'
                          + '<li>En Parrot descarga el reporte de ventas por producto (.xlsx); la app lee la hoja <b>"Detalle"</b>.</li>'
                          + '<li>Toca <b>Importar Ventas</b> y elige el archivo.</li>'
                          + '<li>Indica el día de la venta (se propone ayer; nunca hoy ni fechas futuras) y confirma.</li>'
                          + '<li>Una fecha ya cargada no se puede volver a subir: el sistema la bloquea.</li>'
                          + '</ol>';
                }
                html += '</div>';
                return html;
            }

            html += _vsKpis(d);

            // Días cargados (semana): la misma tira de siempre.
            if (!esMes && !_vs.dia && d.periodos && d.periodos.length) {
                var semanaVista = _vsSemanaVista();
                var cubiertos = ventasCoberturaSemana(d.periodos);
                html += '<div class="vs-dias">'
                      + '<div class="vs-dias__cab"><span>Días cargados</span><b class="num">' + cubiertos.length + ' de 7</b></div>'
                      + _ventasTiraSemana(semanaVista, cubiertos)
                      + '<div class="vs-periodos" aria-label="Periodos cargados"><span class="vs-periodos__t">Periodos</span>'
                      + d.periodos.map(function(x) { return '<span class="vs-periodos__chip">' + escapeHtml(_ventasTextoRango(x.inicio, x.fin)) + '</span>'; }).join('') + '</div>';
                if (cubiertos.length < 7 && d.activa) {
                    html += '<div class="vt-msg vt-msg--aviso"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Faltan ' + (7 - cubiertos.length) + ' día(s) de esta semana: '
                          + 'el consumo teórico de abajo es parcial.</div>';
                }
                html += '</div>';
            } else if (esMes && !_vs.dia) {
                html += '<div class="vs-dias"><div class="vs-dias__cab"><span>Días con ventas en el mes</span><b class="num">' + ventasCoberturaSemana(d.periodos).length + '</b></div>'
                      + '<div class="vt-ayuda">' + d.periodos.length + ' periodo' + (d.periodos.length === 1 ? '' : 's') + ' importado' + (d.periodos.length === 1 ? '' : 's') + '</div></div>';
            }

            html += BusquedaUI.region('ventas', _renderVentasResultados().html);

            // Solo la semana activa: consumo teórico (FASE 11A) y cortesías (v5.19), sin cambios.
            if (d.activa) {
                html += _renderConsumoTeorico();
                if (typeof ventaCortesiasAnalizar === 'function' && typeof renderCortesiasVenta === 'function') {
                    html += renderCortesiasVenta(ventaCortesiasAnalizar(ventas, { productos: (typeof products !== 'undefined') ? products : [] }), {
                        claseExtra: 'vs-dias', notaHistorica: 'En ventas importadas antes del 6-oct-2026, una promo 2x1 que comparte SKU con la venta normal no se puede separar (sí está en el consumo).'
                    });
                }
            }
            html += '</div>';
            return html;
        }
        window.renderVentasTab = renderVentasTab;
        window.ventasMoverPeriodo = ventasMoverPeriodo;
        window.ventasVerSemanaActiva = ventasVerSemanaActiva;
        window.ventasVerSemanaAnterior = ventasVerSemanaAnterior;
        window.ventasVerMes = ventasVerMes;
        window.ventasVerVista = ventasVerVista;
        window.ventasRecargarVista = ventasRecargarVista;
        window.ventasToggleVerTodo = ventasToggleVerTodo;
        window.ventasToggleAyuda = ventasToggleAyuda;
        window.ventasImportarDesdeModulo = ventasImportarDesdeModulo;
        window.ventasExportarExcel = ventasExportarExcel;
        window.ventasVerDia = ventasVerDia;
        window.ventasEliminarDia = ventasEliminarDia;
        window.ventaEliminarPermitida = ventaEliminarPermitida;
        window.ventasEtiquetaCorta = ventasEtiquetaCorta;

        /**
         * _renderConsumoTeorico()
         * FASE 11A — la pantalla donde se verifica el cruce contra el Excel
         * antes de confiar en él. Muestra los insumos más consumidos y, sobre
         * todo, los avisos: un PV vendido sin receta no descuenta nada de
         * ningún insumo y haría que el stock teórico salga alto sin que nada
         * falle a la vista.
         */
        function _renderConsumoTeorico() {
            if (typeof consumoTeorico !== 'function') return '';
            var r = consumoTeorico();
            var html = '<div class="vt-panel">'
                     + '<div class="vt-panel__tit">Consumo teórico</div>'
                     + '<div class="vt-ayuda vt-ayuda--chica">'
                     + 'Lo que el recetario dice que debió salir de la barra con estas ventas. '
                     + 'Es el mismo cálculo del Excel: unidades vendidas × cantidad de cada receta.</div>';

            if (!recetas || !recetas.length) {
                html += '<div class="vt-nota vt-nota--aviso"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> No hay recetario cargado: sin recetas no hay consumo que calcular.</div></div>';
                return html;
            }

            var top = consumoTeoricoTop(10);
            if (!top.length) {
                html += '<div class="vt-ayuda">Ningún SKU vendido cruzó con una receta.</div>';
            } else {
                html += '<div class="vt-ayuda vt-ayuda--chica">'
                      + Object.keys(r.consumo).length + ' insumo(s) con consumo · ' + r.lineasCalculadas + ' línea(s) de receta aplicadas</div>'
                      + '<table class="vt-tabla vt-tabla--densa">';
                top.forEach(function(x) {
                    html += '<tr>'
                          + '<td>' + escapeHtml(x.nombre)
                          + (x.enCatalogo ? '' : ' <span class="vt-txt-error vt-txt-chico">(no está en el catálogo)</span>') + '</td>'
                          + '<td class="vt-num">'
                          + x.cantidad + ' ' + escapeHtml(x.unidad) + '</td></tr>';
                });
                html += '</table>';
            }

            var a = r.avisos;
            if (a.sinReceta.length) {
                html += '<div class="vt-nota vt-nota--aviso">'
                      + '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> <b>' + a.sinReceta.length + ' producto(s) vendidos sin receta</b> — su consumo NO se descuenta de ningún insumo, '
                      + 'así que el stock teórico de esos insumos saldrá alto: '
                      + escapeHtml(a.sinReceta.slice(0, 4).map(function(x) { return x.nombre; }).join(', '))
                      + (a.sinReceta.length > 4 ? '…' : '') + '</div>';
            }
            if (a.sinCatalogo.length) {
                html += '<div class="vt-nota vt-nota--error">'
                      + '<i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> <b>' + a.sinCatalogo.length + ' insumo(s) de receta no están en el catálogo</b> — su consumo se calcula pero no hay stock del cual restarlo: '
                      + escapeHtml(a.sinCatalogo.slice(0, 4).map(function(x) { return x.descripcion; }).join(', '))
                      + (a.sinCatalogo.length > 4 ? '…' : '') + '</div>';
            }
            if (a.uomDistinta.length) {
                html += '<div class="vt-nota vt-nota--info">'
                      + '<i class="fa-solid fa-circle-info" aria-hidden="true"></i> ' + a.uomDistinta.length + ' insumo(s) con una unidad de receta que no se pudo convertir a la del catálogo — se descuenta la cantidad tal cual, sin convertir, y conviene revisarlos: '
                      + escapeHtml(a.uomDistinta.slice(0, 3).map(function(x) { return x.nombre + ' (' + x.uomReceta + ' vs ' + x.unidadProducto + ')'; }).join(', '))
                      + (a.uomDistinta.length > 3 ? '…' : '') + '</div>';
            }

            html += '<div class="vt-ayuda vt-ayuda--chica vt-ayuda--sep">'
                  + (EXISTENCIA_FUENTE_OFICIAL_ACTIVA
                     ? 'La fuente oficial ya está encendida: en cuanto haya un inicial contabilizado para esta semana, '
                       + 'esta cifra pasa a decidir "bajo mínimo" y la existencia en catálogo. Compárala contra tu Excel '
                       + 'antes de cerrar y contabilizar el inventario — después de eso ya no es solo informativa.'
                     : 'La app todavía NO decide con esta cifra: la fuente oficial sigue apagada hasta que la compares con tu Excel.')
                  + '</div>';
            html += '</div>';
            return html;
        }
