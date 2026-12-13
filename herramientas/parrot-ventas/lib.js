/**
 * lib.js — lógica PURA de la descarga de ventas de Parrot (sin red, sin navegador).
 * ═══════════════════════════════════════════════════════════════════════════
 * Se separa de descargar.js para poder probarla a fondo sin Parrot.
 *
 * Las reglas del rango son las MISMAS que aplica la app al importar
 * (js/93-ventas.js · validarPeriodoVentas): dentro de una sola semana
 * lunes–domingo y sin fechas futuras. Así el script nunca baja un reporte
 * que la app luego rechazaría. La app sigue siendo la que decide al final.
 *
 * El nombre del archivo es el contrato con la app:
 *     ventas_2026-12-07_2026-12-09.xlsx   (rango)
 *     ventas_2026-12-07_2026-12-07.xlsx   (un día)
 * La app lo lee para PRELLENAR las fechas (js/93-ventas.js ·
 * _ventasPeriodoDeNombreArchivo); el admin las confirma en la vista previa.
 * ═══════════════════════════════════════════════════════════════════════════
 */
'use strict';

const fs = require('fs');
const path = require('path');

// Códigos de salida: distinguen "qué falló" para quien programe la tarea.
const SALIDA = {
    OK: 0,
    YA_EXISTE: 0,          // idempotente: no es un error
    ERROR_GENERAL: 1,
    CONFIG: 2,             // falta configuración, credenciales o rango inválido
    LOGIN: 3,              // Parrot rechazó el acceso (o pide 2FA/captcha)
    SIN_DATOS: 4,          // el rango no tiene ventas: no se guarda nada
    DESCARGA: 5,           // no se pudo bajar el reporte
    EXCEL: 6               // el archivo bajado no es el reporte esperado
};

const RE_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseISO(iso) {
    const m = RE_ISO.exec(String(iso || '').trim());
    if (!m) return null;
    const y = +m[1], mes = +m[2], d = +m[3];
    const f = new Date(y, mes - 1, d);
    if (f.getFullYear() !== y || f.getMonth() !== mes - 1 || f.getDate() !== d) return null;
    return f;
}
function aISO(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function sumarDias(iso, n) {
    const f = parseISO(iso);
    return aISO(new Date(f.getFullYear(), f.getMonth(), f.getDate() + n));
}
/** Lunes de la semana (ISO) de una fecha. */
function lunesDe(iso) {
    const f = parseISO(iso);
    const dow = (f.getDay() + 6) % 7;            // lunes = 0 … domingo = 6
    return sumarDias(iso, -dow);
}

/** Rango por omisión: el día de AYER (el día de hoy no ha terminado). */
function rangoPorDefecto(hoyISO) {
    const ayer = sumarDias(hoyISO, -1);
    return { inicio: ayer, fin: ayer };
}

/**
 * validarRango(inicio, fin, hoyISO) → { ok, errores[] }
 * Mismas reglas que validarPeriodoVentas de la app (salvo "ya cargado", que
 * solo el servidor sabe).
 */
function validarRango(inicio, fin, hoyISO) {
    const errores = [];
    if (!parseISO(inicio)) errores.push('La fecha de inicio no es válida (usa AAAA-MM-DD): "' + inicio + '".');
    if (!parseISO(fin)) errores.push('La fecha fin no es válida (usa AAAA-MM-DD): "' + fin + '".');
    if (errores.length) return { ok: false, errores };
    if (fin < inicio) errores.push('La fecha fin (' + fin + ') es anterior a la de inicio (' + inicio + ').');
    if (lunesDe(inicio) !== lunesDe(fin)) {
        errores.push('El rango cruza de semana (' + inicio + ' a ' + fin + '). Descarga cada semana lunes–domingo por separado.');
    }
    if (fin >= hoyISO) {
        errores.push('No se descargan ventas de hoy ni futuras (' + fin + '): el día no ha terminado y, una vez cargado, ya no se puede completar.');
    }
    return { ok: errores.length === 0, errores };
}

/** Nombre contrato con la app. */
function nombreArchivo(inicio, fin) {
    return 'ventas_' + inicio + '_' + (fin || inicio) + '.xlsx';
}

/** 'AAAA-MM-DD' → 'DD/MM/AAAA' u otro formato simple del portal. */
function formatearFecha(iso, formato) {
    const f = parseISO(iso);
    if (!f) return iso;
    const d = String(f.getDate()).padStart(2, '0');
    const m = String(f.getMonth() + 1).padStart(2, '0');
    const y = String(f.getFullYear());
    return String(formato || 'YYYY-MM-DD').replace('YYYY', y).replace('MM', m).replace('DD', d);
}

/** Nombre de hoja normalizado, igual criterio que la app (_normCabCompras). */
function normHoja(n) {
    return String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
}

/**
 * recortarADetalle(buffer, XLSX) → { buffer, filas, hojasDescartadas }
 * Conserva SOLO la hoja de ventas por SKU. Minimiza el dato antes de
 * guardarlo: "Resumen" y "Cargos" no se necesitan para el inventario y
 * podrían traer información que no debe viajar (folios, propinas, clientes).
 * Lanza Error con .codigo='EXCEL' si no hay hoja Detalle/Venta/Ventas
 * (nunca cae a la primera hoja: es "Resumen" en el reporte de Parrot).
 */
function recortarADetalle(buffer, XLSX) {
    const wb = XLSX.read(buffer, { type: 'buffer' });
    const nombres = wb.SheetNames || [];
    const buscar = (objetivos) => nombres.find(n => objetivos.indexOf(normHoja(n)) !== -1) || null;
    const hoja = buscar(['detalle']) || buscar(['venta', 'ventas']);
    if (!hoja) {
        const e = new Error('El archivo no tiene hoja "Detalle" (hojas encontradas: ' + nombres.join(', ') + ').');
        e.codigo = 'EXCEL';
        throw e;
    }
    const filas = XLSX.utils.sheet_to_json(wb.Sheets[hoja]);
    const salida = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(salida, wb.Sheets[hoja], hoja);
    return {
        buffer: Buffer.from(XLSX.write(salida, { type: 'buffer', bookType: 'xlsx' })),   // Buffer real (SheetJS devuelve Uint8Array)
        filas: filas.length,
        hojasDescartadas: nombres.filter(n => n !== hoja)
    };
}

/** Línea de log JSON. Nunca recibe credenciales: solo hechos de la corrida. */
function lineaLog(evento) {
    return JSON.stringify(Object.assign({ ts: new Date().toISOString() }, evento));
}
function escribirLog(carpeta, evento) {
    fs.mkdirSync(carpeta, { recursive: true });
    fs.appendFileSync(path.join(carpeta, 'parrot-ventas.log'), lineaLog(evento) + '\n');
}

module.exports = {
    SALIDA, parseISO, aISO, sumarDias, lunesDe, rangoPorDefecto, validarRango,
    nombreArchivo, formatearFecha, recortarADetalle, lineaLog, escribirLog
};
