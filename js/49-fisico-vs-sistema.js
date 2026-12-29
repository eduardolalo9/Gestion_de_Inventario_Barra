        // ═════════════════════════════════════════════════════════════════════
        //  FASE 11B (parte 1) — FÍSICO VS SISTEMA
        //  ───────────────────────────────────────────────────────────────────
        //  Decisión de Eduardo (1-oct-2026): la desviación se compara contra
        //  el conteo físico del inventario EN CURSO (estado SINCRONIZADO,
        //  sumando todas las áreas), no contra el histórico de un inventario
        //  ya cerrado. Esta capa responde eso: "con lo que llevamos contado
        //  hasta ahora, ¿qué dice el sistema que debería haber?"
        //
        //  Capa de cálculo pura: no pinta, no escribe, no decide permisos.
        //  Reutiliza dos motores que ya existen y ya están probados:
        //
        //    · El conteo físico en vivo         → auditoriaConteo
        //      (45-inventario-datos.js, _recalcAdminAggregatedConteo). Ya
        //      resuelve conflictos entre contadores exactamente como el
        //      cierre lo hace (admin gana; si no, el más reciente).
        //    · El stock de sistema               → existenciaOficial()
        //      (47-existencia.js, FASE 8/11A). Ya distingue con honestidad
        //      si el número es el oficial (inicial + compras − consumo
        //      teórico) o un respaldo operativo porque todavía no hay
        //      inicial contabilizado para esta semana.
        //
        //  UN PUNTO QUE NO SE PUEDE PERDER: "nadie ha contado este producto
        //  todavía" y "se contó y dio cero" son dos hechos distintos. Esta
        //  capa nunca los mezcla — devuelve null para el primer caso, nunca
        //  0. Tratar lo no contado como 0 inventaría una diferencia falsa en
        //  cada producto que todavía no le toca a nadie contar.
        // ═════════════════════════════════════════════════════════════════════

        /**
         * v5.27 — lo contado de un producto, ÁREA POR ÁREA (la tarjeta de
         * Físico vs Sistema muestra cada almacén, como la del reconteo).
         * Devuelve { tocado, areas: { area: { enteras, abiertas, total } | null } }.
         * Un área sin dato es null (no {0}): misma regla de la cabecera.
         */
        function fvsConteoPorArea(prodId) {
            var areasC = (typeof AREAS_CONTEO !== 'undefined' && AREAS_CONTEO.length) ? AREAS_CONTEO : ['almacen', 'barra1', 'barra2'];
            var out = { tocado: false, areas: {} };
            var reg = (typeof auditoriaConteo !== 'undefined' && auditoriaConteo) ? auditoriaConteo[prodId] : null;
            var product = (typeof products !== 'undefined' && Array.isArray(products))
                ? products.find(function(p) { return p.id === prodId; }) : null;
            var botella = !!(product && typeof tieneConversion === 'function' && tieneConversion(product));
            areasC.forEach(function(area) {
                var d = reg ? reg[area] : null;
                if (!d) { out.areas[area] = null; return; }
                out.tocado = true;
                var enteras = d.enteras || 0;
                var suma = 0;
                (d.abiertas || []).forEach(function(v) {
                    suma += botella ? convertirOzAPuntos(v, product.capacidadMl, product.pesoBotellaLlenaOz) : (v || 0);
                });
                out.areas[area] = {
                    enteras:  enteras,
                    abiertas: Array.isArray(d.abiertas) ? d.abiertas.slice() : [],
                    total:    Math.round((enteras + suma) * 1000) / 1000
                };
            });
            return out;
        }

        /**
         * Suma, para un producto, lo que el agregado admin en vivo lleva en
         * TODAS las áreas del inventario en curso, convirtiendo botellas
         * abiertas a puntos con la misma fórmula que usa el resto de la app.
         *
         * Devuelve null si nadie ha contado ese producto en ninguna área
         * todavía (no 0 — ver nota de cabecera).
         */
        function fvsConteoFisicoProducto(prodId) {
            var r = fvsConteoPorArea(prodId);
            if (!r.tocado) return null;
            var total = 0;
            Object.keys(r.areas).forEach(function(a) { if (r.areas[a]) total += r.areas[a].total; });
            return Math.round(total * 1000) / 1000;
        }

        /**
         * Tabla completa "Físico vs Sistema" para el inventario abierto.
         * Devuelve null si no hay un inventario en estado SINCRONIZADO.
         *
         * Cada fila:
         *   { id, nombre, estado: 'contado'|'pendiente',
         *     fisico, sistema, diferencia, neto, origenSistema }
         *
         *   diferencia = físico − sistema   (mismo signo que tu Excel:
         *                negativo = faltante, positivo = sobrante)
         *   neto       = diferencia × precio del producto
         *   origenSistema: 'oficial' | 'operativo_no_reconciliado'
         *
         * Las filas 'pendiente' llevan fisico/diferencia/neto en null: no
         * hay nada que comparar todavía, y no es lo mismo que una diferencia
         * de cero.
         */
        function fisicoVsSistemaCalcular() {
            if (typeof _inventarioActivo === 'undefined' || !_inventarioActivo
                || typeof inventarioAbierto !== 'function' || !inventarioAbierto(_inventarioActivo)) {
                return null;
            }
            // FASE 14 — las entradas y el consumo que dicta la ruta vigente del
            // Total (arrastre desde el ancla o, sin ancla, la semana en curso):
            // el mismo número que muestra el catálogo.
            var ent = (typeof existenciaEntradas === 'function') ? existenciaEntradas()
                    : ((typeof existenciaEntradasSemana === 'function') ? existenciaEntradasSemana() : {});
            var ven = (typeof existenciaVentas === 'function') ? existenciaVentas()
                    : ((typeof existenciaVentasSemana   === 'function') ? existenciaVentasSemana()   : {});
            var tol = (typeof EXISTENCIA_TOLERANCIA === 'number') ? EXISTENCIA_TOLERANCIA : 0.001;
            var redondear = (typeof _existenciaRedondear === 'function')
                ? _existenciaRedondear
                : function(n) { return Math.round((Number(n) || 0) * 1000) / 1000; };

            var filas = [];
            var pendientes = 0, sinInicial = 0;
            var totalNeto = 0, totalFaltante = 0, totalSobrante = 0;
            // v5.45 — resumen ejecutivo: el neto separado en faltante y sobrante
            // (en dinero) y cuántos productos tienen diferencia.
            var netoFaltante = 0, netoSobrante = 0, conDiferencia = 0;

            (typeof products !== 'undefined' && Array.isArray(products) ? products : []).forEach(function(p) {
                var porArea = fvsConteoPorArea(p.id);
                var fisico = fvsConteoFisicoProducto(p.id);
                var r = (typeof existenciaOficial === 'function') ? existenciaOficial(p, ent, ven) : null;
                var sistema = redondear(r ? r.valor : 0);
                var origen  = r ? r.origen : 'operativo_no_reconciliado';
                if (!r || !r.hayInicial) sinInicial++;

                // v5.40 — REGLA DE EDUARDO (6-nov-2026): "si no hay número contado
                // en los almacenes se pone en ceros, nunca se pone vacío". Un
                // producto que nadie contó en ninguna área cuenta como 0 físico
                // (lo mismo que se va a contabilizar al cerrar), y se marca
                // 'sin_contar' para que la pantalla lo diga: no es lo mismo verlo
                // en cero que haberlo contado en cero.
                var sinContar = (fisico === null);
                if (sinContar) { pendientes++; fisico = 0; }

                var pvF = precioProducto(p);   // v5.47: precio vigente (última compra)
                var precio = (typeof pvF === 'number') ? pvF : 0;
                var dif  = redondear(fisico - sistema);
                var neto = Math.round(dif * precio * 100) / 100;
                totalNeto += neto;
                if (dif < -tol) { totalFaltante += dif; netoFaltante += neto; conDiferencia++; }
                if (dif >  tol) { totalSobrante += dif; netoSobrante += neto; conDiferencia++; }

                filas.push({
                    id: p.id, nombre: p.name || p.id, estado: sinContar ? 'sin_contar' : 'contado',
                    fisico: fisico, sistema: sistema, diferencia: dif, neto: neto,
                    origenSistema: origen,
                    grupo: p.group || 'General', unidad: p.unit || '', areas: porArea.areas
                });
            });

            // Diferencias más grandes primero; lo pendiente (sin dato) al final.
            filas.sort(function(a, b) {
                var da = a.diferencia === null ? -1 : Math.abs(a.diferencia);
                var db = b.diferencia === null ? -1 : Math.abs(b.diferencia);
                return db - da;
            });

            return {
                inventoryId:   (typeof _inventarioActivoId !== 'undefined') ? _inventarioActivoId : null,
                numero:        _inventarioActivo.numero || null,
                totalProductos: filas.length,
                contados:      filas.length - pendientes,
                pendientes:    pendientes,
                sinInicial:    sinInicial,
                totalNeto:     Math.round(totalNeto * 100) / 100,
                totalFaltante: redondear(totalFaltante),
                totalSobrante: redondear(totalSobrante),
                netoFaltante:  Math.round(netoFaltante * 100) / 100,
                netoSobrante:  Math.round(netoSobrante * 100) / 100,
                conDiferencia: conDiferencia,
                filas:         filas
            };
        }

        /**
         * v5.45 — fvsValidarCantidad(texto) — capa pura. La edición rápida en la
         * celda (productos que se cuentan por cantidad) valida IGUAL que el modal
         * de conteo: coma o punto decimal, sin notación científica, ≥ 0, tope
         * 9999 y 3 decimales. Más estricta en una cosa: "5abc" no se acepta.
         * → { ok:true, valor } | { ok:false, error }
         */
        function fvsValidarCantidad(texto) {
            var raw = String(texto == null ? '' : texto).trim().replace(/,/g, '.');
            if (/e/i.test(raw)) return { ok: false, error: 'Cantidad no válida. Escribe el número completo, por ejemplo 1.245' };
            if (!/^(\d+\.?\d*|\.\d+)$/.test(raw)) return { ok: false, error: 'La cantidad debe ser un número mayor o igual a 0' };
            var n = parseFloat(raw);
            if (!isFinite(n) || n < 0) return { ok: false, error: 'La cantidad debe ser un número mayor o igual a 0' };
            if (n > 9999) return { ok: false, error: 'Cantidad muy alta (' + n + '). Verifica el valor antes de guardar.' };
            return { ok: true, valor: Math.round(n * 1000) / 1000 };
        }

        /**
         * v5.45 — fvsMuestraAleatoria(filas, n, excluir, azar) — capa pura.
         * Elige hasta n productos al azar para el muestreo, sin repetir los que
         * ya están en la lista. `azar` (0..1) es inyectable para las pruebas.
         * @returns [id]
         */
        function fvsMuestraAleatoria(filas, n, excluir, azar) {
            var fuera = {};
            (excluir || []).forEach(function(id) { fuera[id] = true; });
            var pool = (filas || []).map(function(f) { return f.id; }).filter(function(id) { return !fuera[id]; });
            var r = typeof azar === 'function' ? azar : Math.random;
            for (var i = pool.length - 1; i > 0; i--) {       // Fisher–Yates
                var j = Math.floor(r() * (i + 1));
                var t = pool[i]; pool[i] = pool[j]; pool[j] = t;
            }
            return pool.slice(0, Math.max(0, n | 0));
        }

        /**
         * v5.27 — fisicoVsSistemaAgrupar(filas, orden) — capa pura.
         * Pedido de Eduardo (12-oct-2026): "organizar por grupos, por
         * diferencia de menor a mayor". Agrupa por el grupo del catálogo
         * (orden alfabético) y, dentro de cada grupo, ordena lo contado por
         * diferencia: 'menor_mayor' (predeterminado: el faltante más grande
         * primero, el sobrante más grande al final) o 'mayor_menor'. Lo
         * pendiente (sin contar) va al final de su grupo, por nombre.
         * @returns [{ grupo, filas, contados, pendientes, neto }]
         */
        function fisicoVsSistemaAgrupar(filas, orden) {
            var desc = orden === 'mayor_menor';
            var mapa = {};
            (filas || []).forEach(function(f) {
                var g = f.grupo || 'General';
                if (!mapa[g]) mapa[g] = { grupo: g, filas: [], contados: 0, pendientes: 0, neto: 0 };
                mapa[g].filas.push(f);
                if (f.estado === 'pendiente') { mapa[g].pendientes++; return; }
                // v5.40 — lo sin contar vale 0: entra al neto, y se cuenta aparte.
                if (f.estado === 'sin_contar') mapa[g].pendientes++; else mapa[g].contados++;
                mapa[g].neto += (f.neto || 0);
            });
            var porNombre = function(a, b) { return String(a.nombre).localeCompare(String(b.nombre), 'es'); };
            return Object.keys(mapa).sort(function(a, b) { return a.localeCompare(b, 'es'); }).map(function(k) {
                var g = mapa[k];
                g.filas.sort(function(a, b) {
                    var pa = a.estado === 'pendiente', pb = b.estado === 'pendiente';
                    if (pa !== pb) return pa ? 1 : -1;
                    if (pa) return porNombre(a, b);
                    var d = desc ? (b.diferencia - a.diferencia) : (a.diferencia - b.diferencia);
                    return d || porNombre(a, b);
                });
                g.neto = Math.round(g.neto * 100) / 100;
                return g;
            });
        }

        // ═════════════════════════════════════════════════════════════════════
        //  v5.35 — FILTRO POR GRUPO Y ORDEN «DIFERENCIAS ↑» (capa pura)
        //  ───────────────────────────────────────────────────────────────────
        //  Solo ORDENAN y FILTRAN copias de las filas que ya calculó
        //  fisicoVsSistemaCalcular(). No recalculan la diferencia, no tocan el
        //  conteo, las existencias ni el orden guardado de products.
        //  La pantalla y el Excel usan la MISMA función de orden
        //  (fisicoVsSistemaOrdenVisible), así el archivo sale en el mismo
        //  orden que se ve.
        // ═════════════════════════════════════════════════════════════════════

        /** ¿La fila tiene una diferencia numérica real? (pendiente / inválida → no) */
        function _fvsTieneDif(f) {
            return !!f && f.estado !== 'pendiente' && typeof f.diferencia === 'number' && isFinite(f.diferencia);
        }

        /** Grupos presentes en las filas, alfabéticos: [{ grupo, n }]. */
        function fisicoVsSistemaGrupos(filas) {
            var cuenta = {};
            (filas || []).forEach(function(f) { var g = f.grupo || 'General'; cuenta[g] = (cuenta[g] || 0) + 1; });
            return Object.keys(cuenta).sort(function(a, b) { return a.localeCompare(b, 'es'); })
                .map(function(g) { return { grupo: g, n: cuenta[g] }; });
        }

        /** Solo las filas de un grupo (texto) o de varios (lista; v5.93). Sin grupo (null/''/[]) → todas. Devuelve copia. */
        function fisicoVsSistemaFiltrarGrupo(filas, grupo) {
            var lista = (filas || []).slice();
            if (Array.isArray(grupo)) {
                if (!grupo.length) return lista;
                return lista.filter(function(f) { return grupo.indexOf(f.grupo || 'General') !== -1; });
            }
            if (grupo === null || grupo === undefined || grupo === '') return lista;
            return lista.filter(function(f) { return (f.grupo || 'General') === grupo; });
        }

        // ── v5.52 — MUESTREO: filtros por desviación, grupo y revisados (capa pura) ──
        //  La lista de muestreo es una selección de productos (ya viene en la nube, compartida con el
        //  equipo). Estos filtros SOLO cambian lo que se ve: no tocan la lista, no escriben nada.
        //  «Desviación» = la diferencia físico − sistema de la fila, con la misma tolerancia y el mismo
        //  criterio de signo que el tono de la tarjeta (negativo = faltante, positivo = sobrante).

        /** 'faltante' | 'sobrante' | 'coincide' — idéntico al tono de la tarjeta (_fvsTono). */
        function fvsMuestreoTono(f, tol) {
            if (!f) return 'coincide';
            return f.diferencia < -tol ? 'faltante' : (f.diferencia > tol ? 'sobrante' : 'coincide');
        }

        /**
         * fvsMuestreoFiltrar(filas, o) → copia filtrada, en el MISMO orden recibido.
         *   o.desv      'todas' (def.) | 'con' (faltante o sobrante) | 'faltante' | 'sobrante' | 'coincide'
         *   o.grupo     nombre de grupo | null/'' = todos
         *   o.rev       'todos' (def.) | 'pendientes' (sin revisar) | 'revisados'
         *   o.revisados { id: marca } — lo que la lista tiene como revisado
         *   o.tol       tolerancia de la diferencia (def. 0.001)
         */
        function fvsMuestreoFiltrar(filas, o) {
            o = o || {};
            var tol = (typeof o.tol === 'number') ? o.tol : 0.001;
            // Un valor desconocido NO filtra (se trata como «todas»/«todos»): nunca esconde productos por un error de captura.
            var desv = ['con', 'faltante', 'sobrante', 'coincide'].indexOf(o.desv) !== -1 ? o.desv : 'todas';
            var rev = (o.rev === 'pendientes' || o.rev === 'revisados') ? o.rev : 'todos';
            var revs = o.revisados || {};
            var grupo = (o.grupo === null || o.grupo === undefined) ? '' : String(o.grupo);
            return (filas || []).filter(function(f) {
                if (!f) return false;
                if (grupo && (f.grupo || 'General') !== grupo) return false;
                if (desv !== 'todas') {
                    var t = fvsMuestreoTono(f, tol);
                    if (desv === 'con' ? t === 'coincide' : t !== desv) return false;
                }
                if (rev !== 'todos') {
                    var hecho = !!revs[f.id];
                    if (rev === 'revisados' ? !hecho : hecho) return false;
                }
                return true;
            });
        }

        /**
         * Conteos para rotular los filtros, sobre la lista COMPLETA del muestreo (sin aplicar los otros
         * filtros): { desv: { todas, con, faltante, sobrante, coincide }, rev: { todos, pendientes,
         * revisados }, grupos: [{ grupo, n }] }.
         */
        function fvsMuestreoConteos(filas, revisados, tol) {
            tol = (typeof tol === 'number') ? tol : 0.001;
            var revs = revisados || {};
            var c = { desv: { todas: 0, con: 0, faltante: 0, sobrante: 0, coincide: 0 }, rev: { todos: 0, pendientes: 0, revisados: 0 }, grupos: [] };
            (filas || []).forEach(function(f) {
                if (!f) return;
                var t = fvsMuestreoTono(f, tol);
                c.desv.todas++; c.desv[t]++;
                if (t !== 'coincide') c.desv.con++;
                c.rev.todos++;
                if (revs[f.id]) c.rev.revisados++; else c.rev.pendientes++;
            });
            c.grupos = fisicoVsSistemaGrupos(filas);
            return c;
        }

        /**
         * «Diferencias ↑»: TODAS las filas por diferencia numérica, de menor a
         * mayor (−5, −0.5, 0, 2…). Lo que no tiene diferencia (sin contar o un
         * valor inválido) NO se vuelve 0: va al final, por nombre. Empates por
         * nombre y luego por ID, para que el orden sea siempre el mismo.
         */
        function fisicoVsSistemaOrdenarDifAsc(filas) {
            var porNombre = function(a, b) {
                return String(a.nombre).localeCompare(String(b.nombre), 'es') || String(a.id).localeCompare(String(b.id), 'es');
            };
            return (filas || []).slice().sort(function(a, b) {
                var ca = _fvsTieneDif(a), cb = _fvsTieneDif(b);
                if (ca !== cb) return ca ? -1 : 1;
                if (!ca) return porNombre(a, b);
                return (a.diferencia - b.diferencia) || porNombre(a, b);
            });
        }

        /**
         * «Diferencias ↓» (v5.36): TODAS las filas por diferencia numérica, de
         * mayor a menor (+5, +2, 0, −0.5, −5…). Misma regla que la ascendente:
         * lo sin diferencia NO se vuelve 0 y va al final, por nombre; empates
         * por nombre y luego por ID.
         */
        function fisicoVsSistemaOrdenarDifDesc(filas) {
            var porNombre = function(a, b) {
                return String(a.nombre).localeCompare(String(b.nombre), 'es') || String(a.id).localeCompare(String(b.id), 'es');
            };
            return (filas || []).slice().sort(function(a, b) {
                var ca = _fvsTieneDif(a), cb = _fvsTieneDif(b);
                if (ca !== cb) return ca ? -1 : 1;
                if (!ca) return porNombre(a, b);
                return (b.diferencia - a.diferencia) || porNombre(a, b);
            });
        }

        /**
         * Orden visible de Físico vs Sistema, el mismo para pantalla y Excel.
         * op: { grupo, difAsc, difDesc, orden: 'menor_mayor'|'mayor_menor' }
         * (difAsc y difDesc no se combinan: si llegan los dos, manda difAsc.)
         * → { modo: 'plano'|'grupos', grupos: [..] (solo en 'grupos'), filas: [en orden] }
         */
        function fisicoVsSistemaOrdenVisible(filas, op) {
            op = op || {};
            var base = fisicoVsSistemaFiltrarGrupo(filas, op.grupo);
            if (!op.difAsc && op.difDesc) return { modo: 'plano', grupos: null, filas: fisicoVsSistemaOrdenarDifDesc(base) };
            if (op.difAsc) return { modo: 'plano', grupos: null, filas: fisicoVsSistemaOrdenarDifAsc(base) };
            var grupos = fisicoVsSistemaAgrupar(base, op.orden);
            var planas = [];
            grupos.forEach(function(g) { planas.push.apply(planas, g.filas); });
            return { modo: 'grupos', grupos: grupos, filas: planas };
        }

        // ═════════════════════════════════════════════════════════════════════
        //  FASE 11B (parte 2) — PEDIDO SUGERIDO Y NIVELES DE ALERTA
        //  ───────────────────────────────────────────────────────────────────
        //  Autorizado por Eduardo (1-oct-2026). La "parte 2" que el cierre de
        //  FASE 11B dejó explícitamente fuera de alcance.
        //
        //  Fórmula de pedido sugerido verificada CARÁCTER POR CARÁCTER contra
        //  el Excel real de Eduardo (ver claude/verificacion-excel-formato-
        //  barra-2026-09-27.md, hoja `Tabla!O`):
        //      SI(total < stockMínimo, TECHO((stockMínimo − total) / conversión), 0)
        //  Confirmado también por Eduardo con un ejemplo propio (lychees):
        //  (10.68 − 7.52) / 0.567 = 5.57 → se sugieren 6 latas (TECHO, nunca
        //  trunca: pedir de menos nunca es la opción segura).
        //
        //  "total" es, a propósito, EXACTAMENTE la misma cifra que ya decide
        //  "Bajo mínimo" (existenciaMostrada — FASE 8/11A): catálogo, badges,
        //  pedido sugerido y niveles de alerta leen todos un solo número por
        //  producto. Fragmentarlo en varias cifras "parecidas" es justo el
        //  desorden que FASE 8 existe para evitar.
        //
        //  Nunca se inventa una cantidad: sin `product.conversion` numérica
        //  y mayor que 0 no hay forma honesta de traducir un déficit a
        //  unidades de compra (mismo criterio que costoPorUnidadBase /
        //  factorAUnidadProducto en 91-recetario.js — "nunca se adivina un
        //  factor") y se devuelve null, nunca un número adivinado.
        // ═════════════════════════════════════════════════════════════════════

        /**
         * pedidoSugeridoProducto(product, cacheEntradas, cacheVentas)
         * @returns {number|null} null = sin datos para sugerir (sin mínimo o
         *          sin conversión); 0 = no hace falta pedir; N = cantidad a
         *          pedir, en unidades de compra (TECHO, nunca negativo).
         */
        function pedidoSugeridoProducto(product, cacheEntradas, cacheVentas) {
            if (!product || typeof product.stockMinimo !== 'number' || product.stockMinimo <= 0) return null;
            var total = (typeof existenciaMostrada === 'function')
                ? existenciaMostrada(product, cacheEntradas, cacheVentas) : null;
            return pedidoSugeridoDesdeTotal(product, total);
        }

        /**
         * pedidoSugeridoDesdeTotal(product, total) — v5.50. La MISMA fórmula, pero con el
         * total que se le entregue: la pantalla de Pedidos lo usa con el conteo físico de
         * todas las áreas (getTotalStock) cuando se elige esa base. Sin número → null.
         */
        function pedidoSugeridoDesdeTotal(product, total) {
            if (!product || typeof product.stockMinimo !== 'number' || product.stockMinimo <= 0) return null;
            if (typeof total !== 'number' || !isFinite(total)) return null;
            if (total >= product.stockMinimo) return 0;
            if (typeof product.conversion !== 'number' || product.conversion <= 0) return null;
            var deficit = product.stockMinimo - total;
            // Tolerancia de punto flotante HACIA ABAJO antes de TECHO: un
            // déficit que debería dar exactamente 5.0 no puede convertirse en
            // 6 por una cola binaria (5.000000000000001). Nunca al revés:
            // jamás resta una unidad real, solo descarta ruido de coma
            // flotante muy por debajo de la precisión de cualquier báscula.
            return Math.ceil((deficit / product.conversion) - 1e-9);
        }

        /**
         * nivelAlertaProducto(product)
         * ─────────────────────────────────────────────────────────────────
         * Clasifica un producto en el nivel de alerta MÁS SEVERO que aplique,
         * sobre la misma cifra que ya decide "Bajo mínimo". Umbrales
         * confirmados por Eduardo (1-oct-2026):
         *
         *   'bajo'        → total < stockMínimo                     (ya existía — _bajoMinimo)
         *   'advertencia' → total < stockMínimo − (stockMínimo ÷ 3)  (= ⅔ del mínimo)
         *   'limitado'    → total < stockMínimo ÷ 2                  (el más grave)
         *
         * Los tres umbrales están anidados uno dentro de otro
         * (limitado ⊂ advertencia ⊂ bajo: ½ < ⅔ < 1), así que un producto
         * nunca recibe más de un nivel a la vez: esta función siempre
         * devuelve el más severo que aplique, para no apilar tres etiquetas
         * diciendo básicamente lo mismo en la misma tarjeta.
         *
         * NO reemplaza a _bajoMinimo() (js/80-buscador.js): ese sigue siendo
         * el criterio de filtros y contadores ("Bajo mínimo (N)" del chip y
         * del panel). Esta función es solo para decidir QUÉ ETIQUETA mostrar
         * dentro de ese mismo conjunto de productos.
         *
         * @returns {'limitado'|'advertencia'|'bajo'|null}
         */
        function nivelAlertaProducto(product) {
            if (!product || typeof product.stockMinimo !== 'number' || product.stockMinimo <= 0) return null;
            var total = (typeof existenciaMostrada === 'function') ? existenciaMostrada(product) : null;
            if (typeof total !== 'number') return null;
            var min = product.stockMinimo;
            if (total < min / 2) return 'limitado';
            if (total < min - (min / 3)) return 'advertencia';
            if (total < min) return 'bajo';
            return null;
        }

        // ══════════════════════════════════════════════════════════════════
        //  v5.88 — TOTAL POR ALMACÉN PARA LA LISTA DE RECONTEO (capa pura)
        //  SOLO ADMINISTRACIÓN lo ve, en vivo, desde el conteo consolidado que su
        //  dispositivo ya recibe (auditoriaConteo). NO se publica ni se escribe en
        //  ningún lado: el equipo sigue viendo solo su propio conteo.
        // ══════════════════════════════════════════════════════════════════

        /**
         * muestreoTotalesCalcular(ids, consolidado, areas)
         *   ids         productos de la lista de reconteo
         *   consolidado auditoriaConteo: { pid: { area: { enteras, abiertas, _usuarios } } }
         *   areas       lista de almacenes (AREAS_CONTEO)
         * Devuelve { pid: { area: { enteras, abiertas: [], n } } }. Un almacén
         * sin conteo NO aparece (no es un cero): igual que en el resto de la app.
         */
        function muestreoTotalesCalcular(ids, consolidado, areas) {
            var out = {};
            (ids || []).forEach(function(id) {
                var reg = consolidado ? consolidado[String(id)] : null;
                if (!reg) return;
                (areas || []).forEach(function(area) {
                    var d = reg[area];
                    if (!d) return;
                    var enteras = Number(d.enteras) || 0;
                    var abiertas = Array.isArray(d.abiertas) ? d.abiertas.map(Number) : [];
                    var tiene = enteras > 0 || abiertas.some(function(v) { return v > 0; });
                    if (!tiene) return;
                    if (!out[String(id)]) out[String(id)] = {};
                    out[String(id)][area] = { enteras: enteras, abiertas: abiertas, n: Number(d._usuarios) || 0 };
                });
            });
            return out;
        }
