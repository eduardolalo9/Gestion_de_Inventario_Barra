

        // ══════════════════════════════════════════════════════════════════════
        //  RECETARIO-2 (27/09/2026) — Importador de recetas desde Excel
        //  ────────────────────────────────────────────────────────────────────
        //  Lee DIRECTAMENTE la hoja "Recetas" del Excel real de producción
        //  (verificado celda por celda contra Formato_Barra_Actualizado1.0.xlsm
        //  — ver claude/verificacion-excel-formato-barra-2026-09-27.md y
        //  claude/recetario2-analisis-2026-09-27.md). Columnas reales:
        //    PV, Receta, Categoría, Activa, Código insumo, Descripción insumo,
        //    Cantidad, UoM, Almacén, Nombre almacén, VENTA, CONSUMO
        //  Se usan las primeras ocho MÁS `Almacén`, que es el filtro de
        //  alcance de la barra (ver COLUMNAS_EXCEL_RECETARIO y la corrección
        //  de FASE 10). `Nombre almacén`, `VENTA` y `CONSUMO` sí quedan fuera:
        //  son el motor de consumo teórico (FASE 11).
        //
        //  ARQUITECTURA — mismo patrón que Compras (js/88-compras.js), NO el
        //  de Catálogo: cada PV agrupa varias filas (una por ingrediente) y
        //  cada línea se valida contra el catálogo real, así que hace falta
        //  vista previa + incidencias antes de confirmar (decisión del
        //  propietario, 2026-09-27) — un import silencioso como el de
        //  Catálogo no da tiempo de revisar 1,326 recetas antes de publicar.
        //
        //  PV es la llave de coincidencia (código único, verificado 1-a-1 con
        //  el nombre: 1,326 PV, 1,326 nombres, sin cruces) — si ya existe una
        //  receta con ese PV, se actualiza; si no, se crea. Además, para no
        //  duplicar una receta que el admin ya tecleó a mano (sin código PV
        //  todavía), se acepta también una coincidencia por NOMBRE, pero solo
        //  cuando es inequívoca (exactamente una receta sin pv con ese nombre
        //  exacto) — con más de una coincidencia posible, se crea una nueva en
        //  vez de adivinar cuál era. Esto no se le preguntó al propietario en
        //  esos términos exactos; es una extensión directa de "actualizar por
        //  PV para no duplicar" al único caso donde el PV solo no alcanza. Se
        //  documenta así, explícitamente, para que se pueda revisar.
        //
        //  VALIDACIÓN POR LÍNEA (igual espíritu que Compras — nunca se pierde
        //  el dato, se marca la incidencia y se sigue viendo):
        //    - Código insumo Y cantidad vacíos en la misma fila → no es una
        //      línea real, es una receta sin ingredientes en el Excel (caso
        //      real verificado: PVB1001308 "TE GOURMET"). Se importa igual,
        //      activa según la columna, con 0 ingredientes.
        //    - Código vacío pero cantidad presente → incidencia, línea
        //      omitida (no hay a qué insumo referirse).
        //    - Cantidad no numérica o ≤ 0 → incidencia, línea omitida.
        //    - Código que NO existe en el catálogo actual → a diferencia de
        //      lo que describí en el análisis antes de mirar con cuidado
        //      costoReceta()/_recetaRenderIngredientesLista(), NO se excluye:
        //      la app ya sabe mostrar "sin costo"/"no está en el catálogo"
        //      para un productoId que no resuelve, exactamente igual que
        //      cuando se escribe a mano un código que no existe. Excluir la
        //      línea aquí sí perdería el dato (cero pérdida de datos); en vez
        //      de eso, la línea se guarda con el código tal cual y con la
        //      descripción del Excel (ing.descripcionExcel) para que la ficha
        //      y el editor sigan mostrando algo útil, no solo un código. La
        //      incidencia queda igual para que se note al importar.
        //
        //  El importador SOLO llena/actualiza el arreglo local `recetas` — la
        //  publicación a todos sigue siendo un paso aparte y consciente
        //  (publicarRecetarioFirestore(), ya existente), igual que Catálogo.
        // ══════════════════════════════════════════════════════════════════════

        // _normCabCompras / _findColCompras (js/88-compras.js) son utilidades
        // genéricas de lectura de Excel — el nombre viene de dónde se usaron
        // primero, no de que sean exclusivas de Compras. Se reutilizan tal
        // cual en vez de escribir una tercera copia de la misma normalización.
        const COLUMNAS_EXCEL_RECETARIO = {
            pv:          ['PV', 'pv'],
            nombre:      ['Receta', 'receta'],
            categoria:   ['Categoría', 'Categoria', 'categoria'],
            activa:      ['Activa', 'activa'],
            codigo:      ['Código insumo', 'Codigo insumo', 'codigo insumo'],
            descripcion: ['Descripción insumo', 'Descripcion insumo', 'descripcion insumo'],
            cantidad:    ['Cantidad', 'cantidad'],
            uom:         ['UoM', 'uom', 'Unidad', 'UOM'],
            // FASE 10 — corrección: `Almacén` NO era un dato de FASE 11 como
            // supuse al construir Recetario-2, es el filtro de alcance de toda
            // la app. La fórmula real del Excel es
            //   VENTA = IF(Almacén="12", SUMIF(Venta!SKU, PV, Venta!Cantidad), 0)
            // es decir: solo las líneas de la BARRA generan consumo. Sin este
            // filtro se importaban ~393 recetas de cocina y cava (aceites,
            // aguachiles, vinos, las 45 sub-recetas SUB-0XX) y 1,383 líneas de
            // insumos que el catálogo de barra no tiene ni debe tener.
            // Mismo criterio y misma constante que js/88-compras.js (D-2).
            almacen:     ['Almacén', 'Almacen', 'almacen']
        };

        /**
         * _activaExcelBool(v)
         * En los datos reales el único valor presente es "Sí" (2,799/2,799
         * filas) — no hay muestra real de "No", así que se acepta un conjunto
         * de variantes razonable en vez de solo el valor visto, y cualquier
         * otra cosa (incluido vacío) se toma como falso. Reutiliza
         * _normCabCompras para no reimplementar el despojo de acentos.
         */
        function _activaExcelBool(v) {
            if (v === null || v === undefined || v === '') return false;
            if (typeof v === 'boolean') return v;
            var t = _normCabCompras(v);
            return ['si', '1', 'true', 'x', 'yes', 'verdadero'].indexOf(t) !== -1;
        }

        /**
         * _normalizarLineaReceta(cruda, producto)
         * Ver cabecera del archivo — decide qué hacer con una fila de
         * ingrediente: ignorarla en silencio (receta sin ingredientes),
         * marcarla con incidencia y omitirla (código vacío o cantidad
         * inválida), o guardarla con o sin incidencia (código no encontrado
         * en catálogo, pero la línea SÍ se guarda).
         */
        function _normalizarLineaReceta(cruda, producto) {
            var codigoVacio = (cruda.codigo === undefined || cruda.codigo === null || String(cruda.codigo).trim() === '');
            var cantidadVacia = (cruda.cantidad === undefined || cruda.cantidad === null || String(cruda.cantidad).trim() === '');

            if (codigoVacio && cantidadVacia) {
                return { ok: false, vacia: true };
            }
            if (codigoVacio) {
                return { ok: false, incidencia: {
                    tipo: 'codigo_vacio', codigo: '', descripcion: cruda.descripcion || '',
                    detalle: 'Línea con cantidad (' + cruda.cantidad + ') pero sin código de insumo — se omite'
                }};
            }
            var cantidad = _numeroExcel(cruda.cantidad);
            if (cantidad === null || cantidad <= 0) {
                return { ok: false, incidencia: {
                    tipo: 'cantidad_invalida', codigo: cruda.codigo, descripcion: cruda.descripcion || '',
                    detalle: 'Cantidad no numérica o ≤ 0: "' + cruda.cantidad + '" — línea omitida'
                }};
            }

            var codigoStr = String(cruda.codigo).trim();
            var uom = String(cruda.uom || '').trim();

            if (!producto) {
                return {
                    ok: true,
                    linea: { productoId: codigoStr, cantidad: cantidad, uom: uom,
                              descripcionExcel: String(cruda.descripcion || '').trim() || undefined },
                    incidencia: {
                        tipo: 'sin_catalogo', codigo: codigoStr, descripcion: cruda.descripcion || '',
                        detalle: 'Código "' + codigoStr + '" (' + (cruda.descripcion || '—') +
                                 ') no está en el catálogo — se guardó igual, pero el costo de esta receta quedará "incompleto" hasta que lo des de alta'
                    }
                };
            }

            return { ok: true, linea: { productoId: producto.id, cantidad: cantidad, uom: uom } };
        }

        /**
         * _parsearExcelRecetario(filas)
         * Agrupa por PV (código único). Para cada grupo decide si es alta o
         * actualización mirando el `recetas` ya cargado en memoria — no hace
         * falta esperar a Firestore como en Compras, porque aquí el estado
         * local YA es la fuente que se va a publicar.
         */
        function _parsearExcelRecetario(filas) {
            const grupos = {};
            const orden = [];
            let filasSinPV = 0;
            let lineasFueraDeAlcance = 0;   // líneas de cocina (11) / cava (13)

            (filas || []).forEach(function(fila) {
                const pvCrudo = _findColCompras(fila, COLUMNAS_EXCEL_RECETARIO.pv);
                if (pvCrudo === undefined || pvCrudo === null || String(pvCrudo).trim() === '') {
                    filasSinPV++; // sin PV no hay con qué agrupar ni publicar — se descarta la fila
                    return;
                }
                const pv = String(pvCrudo).trim();

                if (!grupos[pv]) {
                    grupos[pv] = {
                        pv: pv,
                        nombre: String(_findColCompras(fila, COLUMNAS_EXCEL_RECETARIO.nombre) || '').trim() || pv,
                        categoria: String(_findColCompras(fila, COLUMNAS_EXCEL_RECETARIO.categoria) || '').trim(),
                        activa: _activaExcelBool(_findColCompras(fila, COLUMNAS_EXCEL_RECETARIO.activa)),
                        ingredientes: [],
                        incidencias: [],
                        lineasOtroAlmacen: 0,
                        lineasConCodigo: 0
                    };
                    orden.push(pv);
                }
                const g = grupos[pv];

                const codigo = _findColCompras(fila, COLUMNAS_EXCEL_RECETARIO.codigo);
                const codigoStr = (codigo === undefined || codigo === null) ? '' : String(codigo).trim();

                // ── Filtro de alcance (D-2, mismo que Compras): solo almacén 12 ──
                // Se aplica por LÍNEA, no por receta, porque es como lo hace el
                // Excel: un platillo de cocina que lleva una cerveza SÍ consume
                // inventario de barra por esa línea, y sus demás líneas no.
                // Sin código no hay línea real que filtrar (receta sin
                // ingredientes) — ese caso lo resuelve _normalizarLineaReceta.
                if (codigoStr) {
                    g.lineasConCodigo++;
                    var almacenCrudo = _findColCompras(fila, COLUMNAS_EXCEL_RECETARIO.almacen);
                    var almacen = (almacenCrudo === undefined || almacenCrudo === null) ? '' : String(almacenCrudo).trim();
                    if (almacen !== ALMACEN_BARRA_CODIGO) {
                        g.lineasOtroAlmacen++;
                        lineasFueraDeAlcance++;
                        return; // cocina, cava o sin almacén: no le compete a la barra
                    }
                }
                const producto = codigoStr ? products.find(function(p) { return String(p.id) === codigoStr; }) : null;
                const cruda = {
                    codigo: codigo,
                    descripcion: _findColCompras(fila, COLUMNAS_EXCEL_RECETARIO.descripcion),
                    cantidad: _findColCompras(fila, COLUMNAS_EXCEL_RECETARIO.cantidad),
                    uom: _findColCompras(fila, COLUMNAS_EXCEL_RECETARIO.uom)
                };
                const norm = _normalizarLineaReceta(cruda, producto);
                if (!norm.ok) {
                    if (norm.incidencia) g.incidencias.push(norm.incidencia);
                    return; // línea vacía (receta sin ingredientes) o con incidencia bloqueante
                }
                g.ingredientes.push(norm.linea);
                if (norm.incidencia) g.incidencias.push(norm.incidencia);
            });

            // ── Recetas que NO son de la barra ───────────────────────────────
            // Una receta que traía líneas de ingrediente y NINGUNA es de
            // almacén 12 es de cocina o cava (aguachiles, aceites, vinos, las
            // sub-recetas SUB-0XX): no se importa. Se cuenta en bloque, no
            // como ~393 incidencias que no se pueden leer.
            // Una receta SIN ninguna línea de ingrediente (caso real:
            // PVB1001308 "TE GOURMET") sí se importa: no hay línea que
            // clasificar, y ya está documentada como el caso borde de
            // Recetario-2.
            const recetasOtroAlmacen = [];
            const ordenBarra = orden.filter(function(pv) {
                const g = grupos[pv];
                const esDeOtroAlmacen = g.lineasConCodigo > 0 && g.ingredientes.length === 0 && g.lineasOtroAlmacen === g.lineasConCodigo;
                if (esDeOtroAlmacen) { recetasOtroAlmacen.push(g.nombre); return false; }
                return true;
            });

            // ── Decidir alta vs actualización contra el `recetas` en memoria ──
            const gruposList = ordenBarra.map(function(pv) {
                const g = grupos[pv];
                var existente = recetas.find(function(r) {
                    return r.pv && String(r.pv).toUpperCase() === pv.toUpperCase();
                });
                var viaNombre = false;
                if (!existente) {
                    // Sin coincidencia por PV: se intenta por nombre, SOLO si es
                    // inequívoco (una única receta sin pv con ese nombre exacto).
                    // Evita duplicar una receta que el admin ya tecleó a mano.
                    var candidatas = recetas.filter(function(r) {
                        return !r.pv && String(r.nombre || '').trim().toLowerCase() === g.nombre.trim().toLowerCase();
                    });
                    if (candidatas.length === 1) { existente = candidatas[0]; viaNombre = true; }
                }
                return {
                    pv: g.pv, nombre: g.nombre, categoria: g.categoria, activa: g.activa,
                    ingredientes: g.ingredientes, incidencias: g.incidencias,
                    totalIngredientes: g.ingredientes.length,
                    esNueva: !existente,
                    recetaExistenteId: existente ? existente.id : null,
                    coincidenciaPorNombre: viaNombre
                };
            });

            return {
                recetas: gruposList,
                filasSinPV: filasSinPV,
                totalFilas: (filas || []).length,
                lineasFueraDeAlcance: lineasFueraDeAlcance,
                recetasOtroAlmacen: recetasOtroAlmacen.length,
                ejemplosOtroAlmacen: recetasOtroAlmacen.slice(0, 5)
            };
        }

        // ══════════════════════════════════════════════════════════════════════
        //  VISTA PREVIA E INCIDENCIAS
        // ══════════════════════════════════════════════════════════════════════

        function renderVistaPreviaRecetario(parsed) {
            if (!parsed || !parsed.recetas || parsed.recetas.length === 0) {
                return '<div style="text-align:center;padding:32px 18px;background:var(--surface);'
                     + 'border:1px solid var(--border-mid);border-radius:12px">'
                     + '<div style="font-weight:600;margin-bottom:6px">No hay ninguna receta con PV reconocible en este archivo</div>'
                     + '<div style="color:var(--txt-secondary);font-size:.86rem">Revisa que sea la hoja "Recetas" del Excel de producción.</div></div>'
                     + '<div style="margin-top:14px"><button type="button" onclick="cancelarImportacionRecetario()" '
                     + 'style="padding:0 15px;min-height:44px;border-radius:var(--r-md);background:var(--surface);'
                     + 'border:1px solid var(--border-mid);color:var(--txt-primary);cursor:pointer">Cerrar</button></div>';
            }

            var nuevas = parsed.recetas.filter(function(r) { return r.esNueva; }).length;
            var actualizadas = parsed.recetas.length - nuevas;
            var totalIncidencias = parsed.recetas.reduce(function(a, r) { return a + r.incidencias.length; }, 0);
            var sinIngredientes = parsed.recetas.filter(function(r) { return r.totalIngredientes === 0; }).length;

            var html = '<div style="margin-bottom:14px">'
                      + '<div style="font-weight:700;font-size:1.05rem;margin-bottom:4px">Vista previa de la importación</div>'
                      + '<div style="color:var(--txt-secondary);font-size:.86rem;line-height:1.5">'
                      + parsed.recetas.length + ' receta(s) · <b>' + nuevas + ' nueva(s)</b> · <b>' + actualizadas + ' se actualizan</b>'
                      + (parsed.filasSinPV ? ' · ' + parsed.filasSinPV + ' fila(s) sin PV (descartadas)' : '')
                      + (totalIncidencias ? ' · <b style="color:var(--warn)">' + totalIncidencias + ' incidencia(s)</b>' : '')
                      + (sinIngredientes ? ' · <b style="color:var(--danger)">' + sinIngredientes + ' sin ingredientes</b>' : '')
                      + '</div></div>';

            html += '<div style="padding:10px 12px;margin-bottom:14px;border-radius:10px;'
                  + 'background:var(--warn-dim);border:1px solid var(--warn-dim);'
                  + 'color:var(--warn);font-size:.82rem;line-height:1.5">'
                  + '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Esto reemplaza los ingredientes de cada receta que ya existe con el mismo PV. '
                  + 'No se publica todavía — después de confirmar, sigue haciendo falta "Publicar recetario" '
                  + 'para que lo vean los demás.</div>';

            // FASE 10 — lo descartado por almacén se informa en bloque: son
            // cientos de líneas y de recetas, y verlas como incidencias una por
            // una escondería las que sí importan.
            if (parsed.recetasOtroAlmacen || parsed.lineasFueraDeAlcance) {
                html += '<div style="padding:10px 12px;margin-bottom:14px;border-radius:10px;'
                      + 'background:var(--surface);border:1px solid var(--border-mid);'
                      + 'color:var(--txt-secondary);font-size:.82rem;line-height:1.5">'
                      + '<i class="fa-solid fa-circle-info" aria-hidden="true"></i> Fuera de alcance de la barra (almacén ' + ALMACEN_BARRA_CODIGO + '): '
                      + '<b>' + (parsed.recetasOtroAlmacen || 0) + '</b> receta(s) de cocina o cava no se importan'
                      + ((parsed.ejemplosOtroAlmacen && parsed.ejemplosOtroAlmacen.length)
                          ? ' (' + escapeHtml(parsed.ejemplosOtroAlmacen.join(', ')) + '…)' : '')
                      + (parsed.lineasFueraDeAlcance
                          ? ', y <b>' + parsed.lineasFueraDeAlcance + '</b> línea(s) de insumo de otros almacenes se omiten '
                            + 'dentro de las recetas que sí son de barra.' : '.')
                      + '</div>';
            }

            var actualizadasPorNombre = parsed.recetas.filter(function(r) { return !r.esNueva && r.coincidenciaPorNombre; });
            if (actualizadasPorNombre.length) {
                html += '<div style="padding:10px 12px;margin-bottom:14px;border-radius:10px;'
                      + 'background:var(--accent-dim);border:1px solid var(--accent-dim2);color:var(--accent);font-size:.82rem">'
                      + '<i class="fa-solid fa-circle-info" aria-hidden="true"></i> ' + actualizadasPorNombre.length + ' receta(s) se emparejaron por NOMBRE (no tenían PV — se crearon a mano antes): '
                      + escapeHtml(actualizadasPorNombre.slice(0, 5).map(function(r) { return r.nombre; }).join(', '))
                      + (actualizadasPorNombre.length > 5 ? '…' : '') + '</div>';
            }

            parsed.recetas.forEach(function(r, idx) {
                html += '<div style="background:var(--surface);border:1px solid var(--border-mid);'
                      + 'border-radius:12px;padding:14px 16px;margin-bottom:10px">'
                      + '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:baseline">'
                      + '<span style="font-weight:700">' + escapeHtml(r.nombre) + '</span>'
                      + '<span style="font-size:.72rem;padding:2px 8px;border-radius:999px;white-space:nowrap;' +
                        (r.esNueva ? 'background:var(--ok-dim);color:var(--ok);' : 'background:var(--accent-dim);color:var(--brass);') + '">' +
                        (r.esNueva ? 'Nueva' : 'Actualiza') + '</span></div>'
                      + '<div style="color:var(--txt-secondary);font-size:.82rem;margin-top:5px">'
                      + 'PV ' + escapeHtml(r.pv) + (r.categoria ? ' · ' + escapeHtml(r.categoria) : '')
                      + (r.activa ? '' : ' · <span style="color:var(--txt-muted)">inactiva</span>') + '</div>'
                      + '<div style="margin-top:7px;font-size:.9rem">'
                      + '<b>' + r.totalIngredientes + '</b> ingrediente' + (r.totalIngredientes === 1 ? '' : 's')
                      + (r.totalIngredientes === 0 ? ' <span style="color:var(--danger)">— sin ingredientes en el Excel</span>' : '') + '</div>';

                if (r.incidencias.length) {
                    html += '<div style="margin-top:4px;font-size:.8rem;color:var(--warn);display:flex;align-items:center;flex-wrap:wrap;gap:4px">'
                          + '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ' + r.incidencias.length + ' incidencia(s) — '
                          + '<button type="button" onclick="_recetarioVerIncidenciasGrupo(\'' + jsArg(r.pv) + '\')" '
                          + 'style="color:var(--warn);text-decoration:underline;background:none;border:0;padding:0 4px;min-height:44px;font:inherit;cursor:pointer">ver detalle</button></div>';
                }
                html += '</div>';
            });

            html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px">'
                  + '<button type="button" onclick="confirmarImportacionRecetario()" '
                  + 'style="padding:0 15px;min-height:44px;border-radius:var(--r-md);background:var(--ok-dim);'
                  + 'border:1px solid var(--ok-dim);color:var(--ok);font-weight:600;cursor:pointer">'
                  + 'Confirmar e importar</button>'
                  + '<button type="button" onclick="cancelarImportacionRecetario()" '
                  + 'style="padding:0 15px;min-height:44px;border-radius:var(--r-md);background:var(--surface);'
                  + 'border:1px solid var(--border-mid);color:var(--txt-primary);cursor:pointer">Cancelar</button>'
                  + '</div>';
            return html;
        }

        function renderIncidenciasImportacionRecetario(resultado) {
            if (!resultado) return '';
            var html = '<div style="margin-bottom:14px">'
                     + '<div style="font-weight:700;font-size:1.05rem;margin-bottom:4px">Resultado de la importación</div>'
                     + '<div style="color:var(--txt-secondary);font-size:.86rem">'
                     + resultado.creadas + ' receta(s) nueva(s) · ' + resultado.actualizadas + ' actualizada(s)'
                     + '</div></div>';

            var todasIncidencias = [];
            (resultado.recetas || []).forEach(function(r) {
                (r.incidencias || []).forEach(function(inc) {
                    todasIncidencias.push(Object.assign({ pv: r.pv, nombre: r.nombre }, inc));
                });
            });
            if (todasIncidencias.length) {
                html += '<div style="font-weight:600;margin-bottom:8px">Incidencias (' + todasIncidencias.length + ')</div>';
                todasIncidencias.forEach(function(inc) {
                    html += '<div style="background:var(--surface);border:1px solid var(--border-mid);'
                          + 'border-radius:10px;padding:10px 12px;margin-bottom:8px;font-size:.84rem">'
                          + '<div style="color:var(--txt-secondary);font-size:.76rem;margin-bottom:2px">'
                          + 'PV ' + escapeHtml(inc.pv) + ' · ' + escapeHtml(inc.nombre) + '</div>'
                          + escapeHtml(inc.detalle) + '</div>';
                });
            } else {
                html += '<div style="color:var(--txt-secondary);font-size:.86rem">Sin incidencias.</div>';
            }

            // v5.70 — sugerir publicar: lo importado solo vive en este dispositivo hasta publicarlo.
            if ((resultado.creadas || resultado.actualizadas) && hasPermission('recipe.edit')) {
                html += '<div style="margin-top:14px;color:var(--txt-secondary);font-size:.86rem"><i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i> '
                      + 'Publica el recetario para que todos vean la última actualización.</div>'
                      + '<div style="margin-top:10px"><button type="button" class="bt bt--primario" id="rcImpPublicar" onclick="publicarRecetarioFirestore()">'
                      + '<i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i> Publicar recetario ahora</button></div>';
            }
            html += '<div style="margin-top:16px"><button type="button" onclick="cerrarResultadoImportacionRecetario()" '
                  + 'style="padding:0 15px;min-height:44px;border-radius:var(--r-md);background:var(--surface);'
                  + 'border:1px solid var(--border-mid);color:var(--txt-primary);cursor:pointer">Aceptar</button></div>';
            return html;
        }

        // ══════════════════════════════════════════════════════════════════════
        //  ORQUESTACIÓN DE LA PANTALLA
        // ══════════════════════════════════════════════════════════════════════

        function recetarioImportarExcel() {
            if (!hasPermission('recipe.edit')) {
                showNotification('⚠️ No tienes permiso para importar recetas');
                return;
            }
            // v5.66 — sin el recetario de la nube, todas saldrían como «Nuevas» y se duplicarían al llegar.
            if (typeof _recetarioNubeLista === 'function' && !_recetarioNubeLista()) {
                showNotification('⏳ Espera a que se cargue el recetario de la nube antes de importar (revisa la conexión)');
                return;
            }
            const input = document.getElementById('fileInputRecetario');
            if (input) input.click();
        }
        window.recetarioImportarExcel = recetarioImportarExcel;

        function handleFileImportRecetario(event) {
            const file = event.target.files[0];
            if (!file) return;
            if (!hasPermission('recipe.edit')) {
                showNotification('⚠️ No tienes permiso para importar recetas');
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
                    // A diferencia de Compras/Catálogo (primera hoja), aquí se busca
                    // la hoja "Recetas" por nombre — el Excel real trae 13 hojas y la
                    // que interesa no es necesariamente la primera.
                    var nombreHoja = workbook.SheetNames.find(function(n) {
                        return _normCabCompras(n) === 'recetas';
                    }) || workbook.SheetNames[0];
                    const sheet = workbook.Sheets[nombreHoja];
                    if (!sheet) { showNotification('No se encontró una hoja "Recetas" en el archivo'); return; }
                    const filas = XLSX.utils.sheet_to_json(sheet);
                    if (!filas || filas.length === 0) { showNotification('La hoja "Recetas" no contiene datos'); return; }

                    const parsed = _parsearExcelRecetario(filas);
                    _recetarioImportPendiente = parsed;
                    recetarioImportView = 'vista_previa';
                    renderTab();
                } catch (err) {
                    console.error('[Recetario] Error leyendo el Excel:', err);
                    showNotification('❌ No se pudo leer el archivo — revisa que sea el Excel real con la hoja "Recetas"');
                }
            };
            reader.onerror = function() { showNotification('❌ Error leyendo el archivo'); };
            reader.readAsArrayBuffer(file);
            event.target.value = '';
        }
        window.handleFileImportRecetario = handleFileImportRecetario;

        function confirmarImportacionRecetario() {
            const parsed = _recetarioImportPendiente;
            if (!parsed || !parsed.recetas || parsed.recetas.length === 0) return;
            if (typeof _recetarioNubeLista === 'function' && !_recetarioNubeLista()) {
                showNotification('⏳ Espera a que se cargue el recetario de la nube antes de importar (revisa la conexión)');
                return;
            }

            _crearBackupNombrado('pre_importacion_recetario_' + Date.now());
            const now = Date.now();
            var creadas = 0, actualizadas = 0;

            parsed.recetas.forEach(function(g) {
                if (g.recetaExistenteId) {
                    var receta = _recetaPorId(g.recetaExistenteId);
                    if (receta) {
                        receta.pv = g.pv; // adopta el código real también cuando venía de una coincidencia por nombre
                        receta.nombre = g.nombre;
                        receta.categoria = g.categoria;
                        receta.activa = g.activa;
                        receta.ingredientes = g.ingredientes;
                        receta._v = (receta._v || 1) + 1;
                        receta.actualizadoPor = currentUserUid;
                        receta.actualizadoEn = now;
                        actualizadas++;
                        return;
                    }
                }
                recetas.push({
                    id: _generarRecetaId(), pv: g.pv, nombre: g.nombre, categoria: g.categoria, activa: g.activa,
                    ingredientes: g.ingredientes, metodo: '', cristaleria: '', hielo: '', decoracion: '', _v: 1,
                    creadoPor: currentUserUid, creadoEn: now, actualizadoPor: currentUserUid, actualizadoEn: now
                });
                creadas++;
            });
            // v5.66 — si el Excel traía el mismo PV en una receta que ya existía dos veces, quedan unificadas.
            if (typeof _consolidarRecetasDuplicadas === 'function') _consolidarRecetasDuplicadas(recetas, 'importar');

            saveToLocalStorage();
            // FASE 11A — cambió el recetario: el consumo teórico se recalcula.
            if (typeof consumoTeoricoInvalidar === 'function') consumoTeoricoInvalidar();
            _recetarioImportPendiente = null;
            _recetarioImportResultado = { creadas: creadas, actualizadas: actualizadas, recetas: parsed.recetas };
            recetarioImportView = 'incidencias';
            showNotification('✅ ' + creadas + ' receta(s) nueva(s), ' + actualizadas + ' actualizada(s) — publica el recetario para que todos las vean');
            if (typeof activeTab !== 'undefined' && activeTab === 'recetario') renderTab();
        }
        window.confirmarImportacionRecetario = confirmarImportacionRecetario;

        function cancelarImportacionRecetario() {
            _recetarioImportPendiente = null;
            recetarioImportView = 'lista';
            renderTab();
        }
        window.cancelarImportacionRecetario = cancelarImportacionRecetario;

        function cerrarResultadoImportacionRecetario() {
            _recetarioImportResultado = null;
            recetarioImportView = 'lista';
            renderTab();
        }
        window.cerrarResultadoImportacionRecetario = cerrarResultadoImportacionRecetario;

        // Enlace "ver detalle" de una tarjeta de la vista previa — mismo patrón
        // que _comprasVerIncidenciasGrupo.
        function _recetarioVerIncidenciasGrupo(pv) {
            if (!_recetarioImportPendiente) return;
            var g = _recetarioImportPendiente.recetas.find(function(r) { return r.pv === pv; });
            if (!g) return;
            _recetarioImportResultado = { creadas: 0, actualizadas: 0, recetas: [g] };
            recetarioImportView = 'incidencias';
            renderTab();
        }
        window._recetarioVerIncidenciasGrupo = _recetarioVerIncidenciasGrupo;

        // ══════════════════════════════════════════════════════════════════════
        //  v5.70 — EXPORTAR EL RECETARIO A EXCEL (pedido de Eduardo, 5-dic-2026)
        //  ────────────────────────────────────────────────────────────────────
        //  Regla que no se negocia: el archivo que sale de aquí se vuelve a
        //  importar con el importador de arriba SIN incidencias nuevas. Por eso
        //  usa exactamente sus columnas (COLUMNAS_EXCEL_RECETARIO), la hoja
        //  «Recetas» que él busca y Almacén = 12 en cada insumo (el filtro de
        //  barra): sin ese 12, el importador omitiría la línea.
        //    · Una fila por insumo; una receta sin insumos sale en una sola fila
        //      con el código y la cantidad vacíos (el importador la acepta así).
        //    · Código como TEXTO: Excel no le quita ceros ni lo vuelve 1.18E+06.
        //    · UoM tal como está en la receta (no se "completa": cambiaría el dato).
        //    · Lo que el importador no podría reconstruir se avisa al exportar:
        //      recetas sin PV (se descartarían), PV repetidos (se unirían) y
        //      cantidades vacías o ≤ 0 (se omitirían).
        //  Solo lee: no toca `recetas`, ni Firestore, ni el localStorage.
        // ══════════════════════════════════════════════════════════════════════
        var RECETARIO_EXPORT_CABECERAS = ['PV', 'Receta', 'Categoría', 'Activa', 'Código insumo', 'Descripción insumo', 'Cantidad', 'UoM', 'Almacén'];
        var _rcExport = { enCurso: false };

        /** Filas (sin cabecera) y avisos del recetario. Función pura: la usan el botón y las pruebas. */
        function recetarioExportFilas(lista, productos) {
            var porId = {};
            (productos || []).forEach(function(p) { if (p && p.id != null) porId[String(p.id)] = p; });
            var orden = (lista || []).slice().sort(function(a, b) {
                return String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es', { sensitivity: 'base' })
                    || String(a.pv || '').localeCompare(String(b.pv || ''));
            });
            var filas = [], sinPV = [], pvVistos = {}, pvRepetidos = [], cantidadesInvalidas = [];
            orden.forEach(function(r) {
                var pv = String(r.pv == null ? '' : r.pv).trim();
                var nombre = String(r.nombre || '').trim();
                var cat = String(r.categoria || '').trim();
                var activa = r.activa === false ? 'No' : 'Sí';
                if (!pv) sinPV.push(nombre || '(sin nombre)');
                else {
                    var k = pv.toUpperCase();
                    if (pvVistos[k] && pvRepetidos.indexOf(pv) === -1) pvRepetidos.push(pv);
                    pvVistos[k] = true;
                }
                var ings = Array.isArray(r.ingredientes) ? r.ingredientes : [];
                var escritas = 0;
                ings.forEach(function(ing) {
                    if (!ing) return;
                    var cod = String(ing.productoId == null ? '' : ing.productoId).trim();
                    var crudo = ing.cantidad;
                    var vacia = crudo === undefined || crudo === null || String(crudo).trim() === '';
                    if (!cod && vacia) return;   // renglón vacío del editor: no es un insumo
                    var n = vacia ? NaN : Number(String(crudo).replace(/,/g, ''));
                    var cant = (isFinite(n) && n > 0) ? n : (vacia ? '' : String(crudo));
                    if (!cod || !(isFinite(n) && n > 0)) cantidadesInvalidas.push((nombre || pv) + (cod ? ' · ' + cod : ''));
                    var p = porId[cod];
                    var desc = (p && p.name) || ing.descripcionExcel || '';
                    filas.push([pv, nombre, cat, activa, cod, desc, cant, String(ing.uom || '').trim(), ALMACEN_BARRA_CODIGO]);
                    escritas++;
                });
                if (!escritas) filas.push([pv, nombre, cat, activa, '', '', '', '', '']);
            });
            return { filas: filas, recetas: orden.length, sinPV: sinPV, pvRepetidos: pvRepetidos, cantidadesInvalidas: cantidadesInvalidas };
        }

        /** Libro .xlsx (bytes) con la hoja «Recetas» y una hoja de instrucciones. */
        function recetarioExportLibro(X, datos) {
            var wb = X.utils.book_new();
            // Vacío = celda en blanco de verdad (no texto vacío): Excel la trata como vacía al filtrar o sumar.
            var ws = X.utils.aoa_to_sheet([RECETARIO_EXPORT_CABECERAS].concat(datos.filas.map(function(f) { return f.map(function(c) { return c === '' ? null : c; }); })));
            // Código insumo y PV siempre como texto (columnas A y E).
            var rango = X.utils.decode_range(ws['!ref']);
            for (var r = 1; r <= rango.e.r; r++) {
                [0, 4, 8].forEach(function(c) {
                    var celda = ws[X.utils.encode_cell({ r: r, c: c })];
                    if (celda && celda.v !== '' && celda.v != null) { celda.t = 's'; celda.v = String(celda.v); celda.z = '@'; }
                });
            }
            ws['!cols'] = [{ wch: 13 }, { wch: 32 }, { wch: 16 }, { wch: 7 }, { wch: 14 }, { wch: 34 }, { wch: 10 }, { wch: 7 }, { wch: 9 }];
            ws['!autofilter'] = { ref: ws['!ref'] };
            X.utils.book_append_sheet(wb, ws, 'Recetas');
            var notas = [['Instrucciones'],
                ['Este archivo se puede volver a importar: Recetario → ⋮ → Importar desde Excel (o Importar desde Excel → Recetario).'],
                ['Una fila por insumo; las filas con el mismo PV forman una receta. El PV manda: si ya existe, se actualiza.'],
                ['No cambies los nombres de las columnas ni el nombre de la hoja «Recetas».'],
                ['Almacén debe ser 12 (barra): las líneas de otro almacén no se importan.'],
                ['Cantidad en la unidad del insumo (0.06 PZA = 6 % de la botella). Mayor que 0.'],
                ['Importar actualiza insumos, nombre, categoría y Activa; el método, la cristalería, el hielo y la decoración se conservan.']];
            if (datos.sinPV.length) notas.push(['⚠ ' + datos.sinPV.length + ' receta(s) sin PV: al importar se descartan. Asígnales PV antes: ' + datos.sinPV.slice(0, 10).join(', ')]);
            if (datos.pvRepetidos.length) notas.push(['⚠ PV repetidos (al importar se unen en una sola receta): ' + datos.pvRepetidos.slice(0, 10).join(', ')]);
            if (datos.cantidadesInvalidas.length) notas.push(['⚠ ' + datos.cantidadesInvalidas.length + ' insumo(s) sin código o con cantidad vacía o ≤ 0 (al importar se omiten): ' + datos.cantidadesInvalidas.slice(0, 10).join(', ')]);
            var wn = X.utils.aoa_to_sheet(notas);
            wn['!cols'] = [{ wch: 110 }];
            X.utils.book_append_sheet(wb, wn, 'Instrucciones');
            return X.write(wb, { bookType: 'xlsx', type: 'array' });
        }

        function _rcDescargar(bytes, nombre) {
            var blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url; a.download = nombre; a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            setTimeout(function() { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 1500);
        }

        /** «Exportar a Excel» del ⋮ de Recetario. Devuelve { ok, motivo?, nombre?, datos? } (las pruebas lo leen). */
        function recetarioExportarExcel() {
            if (_rcExport.enCurso) return { ok: false, motivo: 'en_curso' };
            if (!hasPermission('recipe.read')) { showNotification('⚠️ No tienes permiso para ver el recetario'); return { ok: false, motivo: 'sin_permiso' }; }
            if (typeof XLSX === 'undefined') { showNotification('⏳ La librería de Excel todavía no carga. Intenta en unos segundos'); return { ok: false, motivo: 'sin_xlsx' }; }
            // Sin el recetario de la nube saldría la copia vieja de este teléfono.
            if (typeof _recetarioNubeLista === 'function' && !_recetarioNubeLista()) {
                showNotification('⏳ Espera a que se cargue el recetario de la nube antes de exportar (revisa la conexión)');
                return { ok: false, motivo: 'nube' };
            }
            var lista = (typeof recetas !== 'undefined' && Array.isArray(recetas)) ? recetas : [];
            if (!lista.length) { showNotification('ℹ️ No hay recetas para exportar'); return { ok: false, motivo: 'vacio' }; }
            _rcExport.enCurso = true;
            try {
                var datos = recetarioExportFilas(lista, (typeof products !== 'undefined') ? products : []);
                var hoy = (typeof fechaISOLocal === 'function') ? fechaISOLocal(new Date()) : new Date().toISOString().slice(0, 10);
                var nombre = 'Recetario_BarInventory_' + hoy + '.xlsx';
                _rcDescargar(recetarioExportLibro(XLSX, datos), nombre);
                var avisos = [];
                if (datos.sinPV.length) avisos.push(datos.sinPV.length + ' sin PV');
                if (datos.pvRepetidos.length) avisos.push(datos.pvRepetidos.length + ' PV repetido(s)');
                if (datos.cantidadesInvalidas.length) avisos.push(datos.cantidadesInvalidas.length + ' insumo(s) con cantidad inválida');
                showNotification('📥 ' + datos.recetas + ' receta(s) exportadas a ' + nombre
                    + (avisos.length ? ' — ⚠️ ' + avisos.join(', ') + ': revisa la hoja Instrucciones' : ''));
                return { ok: true, nombre: nombre, datos: datos };
            } catch (e) {
                console.error('[Recetario] Error exportando a Excel:', e);
                showNotification('❌ No se pudo generar el Excel del recetario');
                return { ok: false, motivo: 'error' };
            } finally {
                _rcExport.enCurso = false;
            }
        }

        // ── Menú ⋮ del encabezado de Recetario (Importar · Exportar) ──────────
        // Mismo componente rec-menu que Compras y Conteo. Atributos propios
        // (data-rch-*): el ⋮ de cada receta usa data-rec-* y no se cruzan.
        var _rchMenuAbierto = false;
        function recetarioMenuHtml() {
            if (typeof hasPermission !== 'function' || !hasPermission('recipe.read')) return '';
            _rchMenuAbierto = false;
            var h = '<div class="rec-menu rch-menu" data-rch-menu-wrap>'
                  + '<button type="button" class="rec-menu__btn" id="rchMenuBtn" data-rch-menu aria-haspopup="menu" aria-controls="rchMenuLista"'
                  + ' aria-expanded="false" aria-label="Más opciones del recetario" title="Más opciones">'
                  + '<i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i></button>'
                  + '<div class="rec-menu__lista" id="rchMenuLista" role="menu" aria-label="Recetario" hidden>';
            // v5.70 — «Nueva receta» y «Publicar recetario» también viven aquí (antes en la barra superior).
            if (hasPermission('recipe.edit')) {
                h += '<button type="button" role="menuitem" class="rec-menu__item" data-rch-accion="nueva">'
                   + '<i class="fa-solid fa-plus" aria-hidden="true"></i><span>Nueva receta</span></button>'
                   + '<button type="button" role="menuitem" class="rec-menu__item" data-rch-accion="importar">'
                   + '<i class="fa-solid fa-file-arrow-up" aria-hidden="true"></i><span>Importar desde Excel</span></button>'
                   + '<button type="button" role="menuitem" class="rec-menu__item" data-rch-accion="publicar">'
                   + '<i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i><span>Publicar recetario</span></button>';
            }
            h += '<button type="button" role="menuitem" class="rec-menu__item" data-rch-accion="exportar">'
               + '<i class="fa-solid fa-file-excel" aria-hidden="true"></i><span>Exportar a Excel</span></button>';
            return h + '</div></div>';
        }
        /** Encabezado de Recetario con su ⋮ (lo usa renderRecetarioTab). */
        function recetarioCabeceraHtml() {
            return UI.cabecera('Recetario', 'Recetas con sus insumos y su costo.').replace(/<\/header>$/, recetarioMenuHtml() + '</header>');
        }
        function _rchMenuPintar(enfocar) {
            var w = document.querySelector('[data-rch-menu-wrap]');
            if (!w) return;
            var l = w.querySelector('.rec-menu__lista'), b = w.querySelector('[data-rch-menu]');
            if (l) l.hidden = !_rchMenuAbierto;
            if (b) b.setAttribute('aria-expanded', _rchMenuAbierto ? 'true' : 'false');
            if (_rchMenuAbierto && l) { var it = l.querySelector('[role="menuitem"]'); if (it && it.focus) it.focus(); }
            else if (enfocar && b && b.focus) b.focus();
        }
        if (typeof document !== 'undefined' && document.addEventListener) {
            document.addEventListener('click', function(e) {
                var t = e.target && e.target.closest ? e.target : null;
                if (!t) return;
                if (t.closest('[data-rch-menu]')) { _rchMenuAbierto = !_rchMenuAbierto; _rchMenuPintar(false); return; }
                var item = t.closest('[data-rch-accion]');
                if (item) {
                    _rchMenuAbierto = false; _rchMenuPintar(false);
                    var acc = item.getAttribute('data-rch-accion');
                    if (acc === 'nueva') openRecetaModal();
                    else if (acc === 'importar') recetarioImportarExcel();
                    else if (acc === 'publicar') publicarRecetarioFirestore();
                    else if (acc === 'exportar') recetarioExportarExcel();
                    return;
                }
                if (_rchMenuAbierto && !t.closest('[data-rch-menu-wrap]')) { _rchMenuAbierto = false; _rchMenuPintar(false); }
            });
            document.addEventListener('keydown', function(e) {
                if (!_rchMenuAbierto) return;
                if (e.key === 'Escape') { _rchMenuAbierto = false; _rchMenuPintar(true); return; }
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    var items = Array.prototype.slice.call(document.querySelectorAll('#rchMenuLista [role="menuitem"]'));
                    if (!items.length) return;
                    e.preventDefault();
                    var k = items.indexOf(document.activeElement);
                    k = e.key === 'ArrowDown' ? (k + 1) % items.length : (k - 1 + items.length) % items.length;
                    items[k].focus();
                }
            });
        }

        window.RECETARIO_EXPORT_CABECERAS = RECETARIO_EXPORT_CABECERAS;
        window.recetarioExportFilas   = recetarioExportFilas;
        window.recetarioExportLibro   = recetarioExportLibro;
        window.recetarioExportarExcel = recetarioExportarExcel;
        window.recetarioMenuHtml      = recetarioMenuHtml;
        window.recetarioCabeceraHtml  = recetarioCabeceraHtml;
