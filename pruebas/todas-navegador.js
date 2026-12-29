#!/usr/bin/env node
/**
 * todas-navegador.js
 * ═══════════════════════════════════════════════════════════════════════════
 * Corre las pruebas que abren la app de verdad en Chromium. Levanta el
 * servidor estático él mismo y lo apaga al terminar, para que no haya que
 * acordarse de arrancarlo en otra terminal.
 *
 *     npm run test:navegador
 *
 * REQUISITOS — si falta alguno, la prueba avisa en vez de fallar en falso:
 *   · playwright instalado (npm i -D playwright)
 *   · salida a internet: prueba-p0 descarga SheetJS de cdnjs. En una red que
 *     bloquee ese dominio verás "XLSX is not defined", que NO significa que el
 *     código esté roto.
 * ═══════════════════════════════════════════════════════════════════════════
 */
'use strict';

const { spawn, spawnSync } = require('child_process');
const path = require('path');
const http = require('http');

const RAIZ   = path.resolve(__dirname, '..');
const PUERTO = 8080;

const PRUEBAS = [
    'prueba-m2a.js',   // M2a — la sesión de auditoría no puede retroceder
    'prueba-c1.js',    // C1  — el aviso de guardado no miente
    'prueba-p0.js',    // P0  — campos de compras en el catálogo (necesita cdnjs)
    'prueba-p1.js',    // P1  — la pestaña de compras
    'prueba-f3-navegador.js',  // F3 — contabilizar: humo en la app real
    'prueba-p2-navegador.js',  // FASE 4 — importación de compras: parseo, vista previa, incidencias
    'prueba-fase6-navegador.js', // FASE 6 — buscadores en la app real
    'prueba-hotfix-decimales.js', // HOTFIX — separador decimal (coma/punto) en conteo físico
    'prueba-reconteo-navegador.js', // RECONTEO — ventana de reconteo en la app real
    'prueba-panel-navegador.js',    // PREMIUM — panel, ficha de producto y Conteo sin inventario
    'prueba-fase8-navegador.js',    // FASE 8 — las dos existencias y el interruptor de fuente
    'prueba-contabilizar-navegador.js', // Contabilizar en Conteo y estado CONTABILIZADO
    'prueba-h40-navegador.js',          // H-40 (hotfix 4.9) — fecha de recuento domingo/fin de mes
    'prueba-recetario1-navegador.js',   // RECETARIO-1 — pestaña, editor, costeo y permisos
    'prueba-recetario2-navegador.js',   // RECETARIO-2 — importador: parseo, vista previa, merge por PV/nombre
    'prueba-fase10-navegador.js',       // FASE 10 — ventas del POS: parseo, semana, vista previa, permisos
    'prueba-v585-ventas-dia-navegador.js', // v5.85 — ventas por día: importar un día, ver día, eliminar con papelera y restaurar
    'prueba-fase11a-navegador.js',      // FASE 11A — costeo por unidad, consumo teórico y enchufe en existencia
    'prueba-fase10b-ui-navegador.js',   // FASE 10B — Inventario Físico para el pulgar: medidas, separación y contraste
    'prueba-fisico-vs-sistema-navegador.js', // FASE 11B — botón por permiso, tabla, búsqueda y chip de filtro
    'prueba-hotfix-4.22-navegador.js',  // HOTFIX 4.22 — recorte de movimientos y aviso de cuota real
    'prueba-fase11b-parte2-navegador.js', // FASE 11B (parte 2) — pedido sugerido y niveles de alerta
    'prueba-fase13-navegador.js',       // FASE 13 — contabilizar el corte de fin de mes
    'prueba-redis-r1-navegador.js',     // REDISEÑO R1 — la app se pinta correcta sin Tailwind ni FontAwesome
    'prueba-redis-r2-navegador.js',     // REDISEÑO R2 — una sola navegación en pantalla, activo en latón
    'prueba-redis-r3-navegador.js',     // REDISEÑO R3 — Inicio en pantalla: tarjetas, cifras y panel del kit
    'prueba-redis-r4-navegador.js',     // REDISEÑO R4 — el modal de captura y la tarjeta de conteo, con el kit
    'prueba-redis-r5-navegador.js',     // REDISEÑO R5 — Historial y detalle cerrado en pantalla, con el kit
    'prueba-redis-r6-navegador.js',     // REDISEÑO R6 — la ficha de producto (#productModal) en pantalla
    'prueba-redis-r7-navegador.js',     // REDISEÑO R7 — Recetario y los modales pendientes, en pantalla
    'prueba-recetario-buscador-unificado-navegador.js', // Recetario — mismo buscador que Inicio: typos, tildes, PV, paginación, teclado
    'prueba-redis-r7b-navegador.js',
    'prueba-inicio-operacion-navegador.js', // Inicio · tarjetas de Operación compactas 2×2 (6 anchos × 2 temas)
    'prueba-v547-pedidos-precios-navegador.js', // v5.47 — Pedidos = Pedido sugerido, Historia Inventario|Pedidos con tarjeta compacta, precio de la última compra
    'prueba-v548-xss-navegador.js',    // v5.48 — un id con sintaxis JS ya no ejecuta código al tocar un botón (Chromium real)
    'prueba-v550-pedido-conteo-navegador.js', // v5.50 — Pedidos: cambiar de base, generar el pedido, táctil
    'prueba-v552-muestreo-filtros-navegador.js', // v5.52 — Muestreo: desviación, grupo, buscador y revisados
    'prueba-v554-exportar-conteo-navegador.js', // v5.54 — exportar / compartir el conteo: hoja, PDF y Excel reales, compartir, permisos
    'prueba-v555-inventario-navegador.js', // v5.55 — contabilizar: descargar/compartir; anular, restaurar y «Mostrar anulados»
    'prueba-v556-menu-usuarios-navegador.js', // v5.56 — menú ⋮, anular el inventario abierto (batch real) y panel de usuarios compacto
    'prueba-v553-csp-estricto-navegador.js', // v5.53 — política estricta en Chromium real (servidor propio): hashes, despachador e inyección
    'prueba-v546-muestreo-compartido-navegador.js', // v5.46 — muestreo compartido (inventario en la nube), lista de reconteo del equipo, insignia sobre el buscador, autoguardado al volver
    'prueba-v545-fvs-navegador.js', // v5.45 — Físico vs Sistema: KPIs, insignias, selección múltiple, edición rápida, grupos plegables y muestreo
    'prueba-v544-auditoria-consolidada-navegador.js', // v5.44 — Auditoría consolidada: 15 columnas + hoja Inventario valorizada (descarga real)
    'prueba-rediseno-ventanas-navegador.js', // v5.43 — encabezado común en las ventanas pendientes (móvil/PC × claro/oscuro)
    'prueba-compras-rediseno-navegador.js', // REDISEÑO DE VENTANAS — Compras y captura manual (4 anchos × 2 temas)
    'prueba-staging-aislado-navegador.js', // STAGING — build de pruebas en modo local, sin Firebase    // REDISEÑO R7b — Compras (y Pedidos, revisado), en pantalla
    'prueba-redis-r7c-navegador.js',    // REDISEÑO R7c — Ventas, en pantalla (oscuro y claro)
    'prueba-redis-r7d-navegador.js',    // REDISEÑO R7d — Historia, Notificaciones, Ajustes, Admin y Roles (oscuro y claro)
    'prueba-redis-r8-navegador.js',     // REDISEÑO R8 — desborde, contraste, nombres, táctil y rendimiento (3 anchos × 2 temas)
    'prueba-fase14-navegador.js',       // FASE 14 — ancla del Total y venta del turno (Simular / Procesar)
    'prueba-posicion-conteo-navegador.js', // v5.17 — posición en el conteo (3 áreas, grupos, modales)
    'prueba-importar-navegador.js',     // v5.18 — módulo Importar desde Excel y detalle de compras
    'prueba-fase16-navegador.js',       // v5.19 — Total publicado, cortesías/2x1 y papelera
    'prueba-icono-navegador.js',        // v5.20 — ícono de la app
    'prueba-corte-total-navegador.js',  // v5.21 — corte de existencias con el reporte de SBO
    'prueba-sync-vivo-navegador.js',    // v5.22 — compras, ventas y cortes en vivo
    'prueba-inicio-conteo-navegador.js', // v5.23 — diseño de Inicio y Conteo
    'prueba-v528-navegador.js',      // v5.28 — rediseño de Productos, Pedido sugerido, Inventario, Equipo y Ventas a 360/390 px
    'prueba-v531-tema-navegador.js', // v5.31 — tema minimalista: contraste AA de 10 pantallas + modal en claro y oscuro
    'prueba-v531-atras-navegador.js', // v5.31 — botón Atrás de Android: modales, Volver, pestañas, conteo intacto, doble Atrás en Inicio
    'prueba-v532-existencias-navegador.js', // v5.32 — exportar existencias: descarga real del .xlsx, 12 escenarios, Excel = app
    'prueba-v533-blindaje-navegador.js', // v5.33 — Etapa 0: blindaje de activeTab contra v5.32 real, 23 comprobaciones
    'prueba-v540-navegador.js', // v5.40 — recetario (insumo, menú ⋮), regla de ceros y control de negativos
    'prueba-v541-navegador.js', // v5.41 — Compras: Importar Excel, rango de fechas de ingreso y resumen
    'prueba-v539-densidad-resto-navegador.js', // v5.39 — densidad en Pedidos, Recetario, Ventas, Ajustes, Admin, Importar, Papelera, Historia
    'prueba-v538-densidad-navegador.js', // v5.38 — densidad medida: barra 56 px, tarjetas, objetivos 44 px, contraste, oscuro por defecto
    'prueba-v537-navegador.js', // v5.37 — mensual cierra la semana (Firestore simulado) y Excel del pedido sugerido
    'prueba-v536-navegador.js', // v5.36 — Diferencias ↓ y Eliminar último corte importado (Firestore simulado)
    'prueba-v535-fvs-navegador.js', // v5.35 — Físico vs Sistema: tabla compacta (390/1280), Grupo, Diferencias ↑, descarga .xlsx real, permisos, Atrás
    'prueba-conteo-compacto-navegador.js', // v5.11 — vista compacta del Conteo, en pantalla
    'prueba-tema-esmeralda-navegador.js', // v5.25 — Verde Esmeralda: barra oscura, fuentes, pasteles, tablet, migración de tema
    'prueba-actualizaciones-navegador.js', // v5.12 — despliegue simulado: detecta, avisa, actualiza con un toque, conserva datos
    'prueba-v560-grupo3-navegador.js', // v5.60 — Grupo 3: «Fecha no registrada», orilla de filtros, Inicio no se mueve al volver a pintar
    'prueba-v561-modulos-navegador.js', // v5.61 — Semana|Mes, Ordenar por ▾, tabla con selección por fila, ⋮ de Control de negativos, 3 Excel reales
    'prueba-v562-conteo-captura-navegador.js', // v5.62 — A1: pie fijo de captura, «Siguiente:», teclado en pantalla, Enter entre campos, cambio de área
    'prueba-v562-reintentos-navegador.js',     // v5.62 — B2: «Reintentar» conectado a la operación real, errores simulados, tope y definitivos
    'prueba-v563-almacenamiento-navegador.js', // v5.63 — almacenamiento: límite real de localStorage, sin copia duplicada (verificada), respaldos en IndexedDB, aviso real
    'prueba-v564-exportar-compras-navegador.js', // v5.64 — Compras: clic real en «Exportar a Excel», descarga y relectura del .xlsx; TOTAL = resumen de la pantalla
    'prueba-v565-fecha-documento-navegador.js', // v5.65 — Importar compras: fecha de ingreso = fecha del documento (automática y editable)
    'prueba-v566-recetas-duplicadas-navegador.js', // v5.66 — Recetario sin duplicados: recarga, contador, búsqueda, importar, publicar/recibir, 4 anchos × 2 temas, sin conexión
    'prueba-sheetjs-0203-navegador.js', // v5.59 — SheetJS 0.20.3 del propio origen: sin CDN, CSP estricta, Excel sin red (Service Worker)
    'prueba-v570-productos-menu-navegador.js', // v5.70 — Productos: todas las acciones en el ⋮ del encabezado
    'prueba-v570-recetario-excel-navegador.js', // v5.70 — Recetario: ⋮ Exportar → ⋮ Importar el mismo archivo, sin incidencias; publicar tras importar
    'prueba-v571-pedidos-menu-navegador.js', // v5.71 — Pedidos: ⋮ en el encabezado, filtros en una franja; Historial: «Eliminar todos» en el ⋮
    'prueba-v572-compras-navegador.js', // v5.72 — Compras: periodo desplegable, resumen en franja, tarjeta compacta
    'prueba-v573-fvs-navegador.js',     // v5.73 — Físico vs Sistema: Dif./Neto junto al producto, franja, ⋮ Exportar, sin Excel de barra
    'prueba-v574-compras-clasificacion-navegador.js', // v5.74 — Compras: clasificación Total · Inventario · Gasto · Otros (se elige en el paso 2)
    'prueba-v575-busqueda-navegador.js',  // v5.75 — Búsqueda: barra fija del Conteo y ✕ borra con UN toque en todos los cuadros
    'prueba-v576-receta-insumo-navegador.js', // v5.76 — Recetario: insumo por nombre (sugerencias solo del catálogo) + ID automático y editable
    'prueba-v577-recetario-navegador.js',    // v5.77 — Recetario: filtros de estado, ficha con % de costo, costo en vivo del editor, vista previa de importación
    'prueba-v578-ventas-navegador.js',       // v5.78 — Ventas: periodos en chips, % junto al importe, Cortesías como tarjeta
    'prueba-v579-historial-navegador.js',    // v5.79 — Historial: un solo filtro, reportes plegables, borrado en el ⋮, tabla legible en teléfono
    'prueba-v583-modales-navegador.js', // v5.83 — showConfirm y foco en modales
    'prueba-v584-perfil-compras-navegador.js', // v5.84 — sin perfil aparte; cantidades de compras a 2 decimales
    'prueba-v588-lista-reconteo-navegador.js', // v5.88 — Lista de reconteo: total del equipo, filtros y actualización de productos
    'prueba-v590-conteo-tarjeta-navegador.js', // v5.90 — Conteo: tarjeta plegable, menú ⋮, «Nuevo inventario» y filtros
    'prueba-v591-pedidos-filtros-navegador.js', // v5.91 — Pedidos: «Mostrar artículos sin sugerido», hoja de Filtros con varios grupos, tarjeta compacta
    'prueba-v593-fvs-filtros-navegador.js', // v5.93 — Físico vs Sistema: filtros Estado y Grupo (varios), tarjeta compacta, tabla en PC
    'prueba-v582-notificaciones-navegador.js', // v5.82 — Notificaciones: avisos de conteo, Sin leer | Anteriores, leído por dispositivo
    'prueba-v581-configuracion-navegador.js', // v5.81 — Configuración (Mi cuenta, Equipo, Publicación, Papelera, Mantenimiento)
    'prueba-v580-ajustes-navegador.js',      // v5.80 — Ajustes: solicitudes primero, filtro Pendientes | Resueltas, insignias, áreas plegables
];

function esperarServidor(intentos) {
    return new Promise(function(resolve) {
        var quedan = intentos;
        (function probar() {
            var req = http.get('http://127.0.0.1:' + PUERTO + '/index.html', function(res) {
                res.resume();
                resolve(res.statusCode === 200);
            });
            req.on('error', function() {
                if (--quedan <= 0) return resolve(false);
                setTimeout(probar, 500);
            });
        })();
    });
}

(async function main() {
    try { require.resolve('playwright'); }
    catch (_) {
        console.error('\n  playwright no está instalado. Ejecuta:  npm i -D playwright\n');
        process.exit(1);
    }

    // v5.53 — con CSP_ESTRICTO=1 se sirve index.html con la política FINAL (sin 'unsafe-inline' en script-src,
    // con el hash de cada <script> en línea): toda la suite corre como correría en producción sin manejadores en línea.
    // Siempre el servidor propio (sin npx): `servidor.kill()` apaga el proceso REAL. Con `npx http-server` solo se
    // apagaba el envoltorio de npx y el servidor quedaba vivo ocupando el puerto, y una segunda corrida (p. ej. la de
    // CSP estricta) hablaba sin saberlo con el servidor anterior, sin política estricta.
    const servidor = spawn(process.execPath, [path.join(RAIZ, 'herramientas', 'servidor-estatico.js'), String(PUERTO)], { cwd: RAIZ, stdio: 'ignore', env: Object.assign({}, process.env) });

    // Pase lo que pase —fallo, Ctrl-C, excepción— el servidor se apaga. Dejarlo
    // vivo bloquearía el puerto 8080 en la siguiente ejecución.
    let cerrado = false;
    const apagar = function() { if (!cerrado) { cerrado = true; try { servidor.kill(); } catch (_) {} } };
    process.on('exit', apagar);
    process.on('SIGINT', function() { apagar(); process.exit(130); });

    if (!await esperarServidor(20)) {
        console.error('\n  No arrancó el servidor en el puerto ' + PUERTO +
                      '. ¿Lo tienes ocupado con otra cosa?\n');
        apagar();
        process.exit(1);
    }

    // Guardia: el servidor que contesta en el puerto debe ser el NUESTRO y servir la política del modo pedido. Si quedó
    // otro servidor vivo de una corrida anterior (que no es estricto), la suite «estricta» mentiría en verde.
    const html = await new Promise(function(resolve) {
        http.get('http://127.0.0.1:' + PUERTO + '/index.html', function(res) { let t = ''; res.setEncoding('utf8'); res.on('data', function(d) { t += d; }); res.on('end', function() { resolve(t); }); })
            .on('error', function() { resolve(''); });
    });
    const scriptSrc = (html.match(/script-src([^;]*)/) || [])[1] || '';
    const esEstricta = scriptSrc !== '' && scriptSrc.indexOf("'unsafe-inline'") === -1;
    // v5.57 — index.html ya es estricto: TODA la suite corre bajo la política final. Si el servidor del puerto no la sirve (otro servidor vivo,
    // CSP_LAXA=1 olvidado…), la suite se niega a correr en vez de dar un verde que no prueba nada.
    if (!esEstricta) {
        console.error('\n  El servidor del puerto ' + PUERTO + ' NO sirve la política ESTRICTA (sin unsafe-inline en script-src). ' +
                      '¿Quedó un servidor de una corrida anterior? Ciérralo y repite.\n');
        apagar();
        process.exit(1);
    }

    const fallaron = [];
    for (const archivo of PRUEBAS) {
        const r = spawnSync(process.execPath, [path.join(__dirname, archivo)], { stdio: 'inherit' });
        if (r.error || r.status !== 0) fallaron.push(archivo);
    }
    apagar();

    if (fallaron.length) {
        console.error('\n  ═══ Fallaron: ' + fallaron.join(', ') + ' ═══');
        console.error('  Si el error dice "XLSX is not defined", es la red bloqueando');
        console.error('  cdnjs.cloudflare.com, no el código.\n');
        process.exit(1);
    }
    console.log('  ═══ ' + PRUEBAS.length + ' pruebas de navegador, todas en verde ═══\n');
})();
