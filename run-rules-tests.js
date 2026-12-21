/**
 * Prueba REAL de firestore.rules contra el emulador oficial de Firestore.
 * NO es una simulación — usa @firebase/rules-unit-testing, que levanta el
 * motor de reglas real de Google y evalúa el archivo firestore.rules tal
 * cual, byte a byte.
 *
 * ── CÓMO EJECUTAR ──
 *   1. npm install --no-save firebase-tools @firebase/rules-unit-testing
 *   2. Coloca este archivo y firestore.rules en la misma carpeta.
 *   3. npx firebase emulators:exec --only firestore --project demo-barinventory \
 *        "node run-rules-tests.js"
 *
 * ETAPA 15 (INVENTARIO FÍSICO): reiniciarConDatosBase() ahora TAMBIÉN siembra
 * dos inventories/{id} — uno SINCRONIZADO ('inv-activo') y uno CERRADO
 * ('inv-cerrado') — porque la regla de userAuditoria, cuando el ADMIN escribe
 * el doc de OTRO usuario, ahora exige (get()) que el inventario referenciado
 * por sessionId no esté CERRADO (ver firestore.rules). Las pruebas 1-19
 * (usuarios/roles + versionado de stockAreas) se conservan TAL CUAL estaban —
 * solo se actualizó el sessionId de placeholder 'x' a 'inv-activo' donde el
 * admin escribe el doc de otro usuario, para que seguir pasando sea una
 * afirmación real y no un artefacto de un sessionId inexistente.
 */

const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const fs = require('fs');

const PROJECT_ID = 'demo-barinventory';
let testEnv;
let fallos = 0;
let totalPruebas = 0;

async function prueba(nombre, fn) {
    totalPruebas++;
    try {
        await fn();
        console.log('✅ ' + nombre);
    } catch (e) {
        fallos++;
        console.error('❌ ' + nombre + ' — ' + e.message);
    }
}

function docBase(version) {
    return { enteras: 5, abiertas: [], version, actualizadoPor: 'u1', ts: Date.now() };
}

// FIX P0.3.1 (conservado): limpia Firestore Y re-siembra usuarios/roles en el
// MISMO paso — ninguna prueba que dependa de isAdminUser() puede quedar
// corriendo sobre un Firestore sin los documentos de usuario que necesita.
// ETAPA 15: además siembra un inventario SINCRONIZADO y uno CERRADO, porque
// la rama admin de userAuditoria ahora depende de esa referencia también.
async function reiniciarConDatosBase() {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await db.doc('usuarios/admin1').set({ uid: 'admin1', role: 'ADMIN' });
        // HOTFIX 4.19 — como en producción, el documento raíz anuncia la
        // sesión vigente: el documento PROPIO de userAuditoria solo se
        // escribe para ella.
        await db.doc('inventarioApp/barra-principal').set({ _auditoriaSessionId: 'inv-activo' });
        await db.doc('usuarios/bartender1').set({ uid: 'bartender1', role: 'BARTENDER' });
        await db.doc('usuarios/bartender2').set({ uid: 'bartender2', role: 'BARTENDER' });
        await db.doc('roles/BARTENDER').set({ roleId: 'BARTENDER', nombre: 'Bartender', permissions: ['inventory.count'], esSistema: true });
        await db.doc('inventarioApp/barra-principal/inventories/inv-activo').set({
            inventoryId: 'inv-activo', numero: 101, tipo: 'inventario_fisico', branchId: 'barra-principal',
            estado: 'SINCRONIZADO', fechaCreacion: Date.now(), creadoPorUid: 'admin1',
            creadoPorNombre: 'Admin Uno', creadoPorRol: 'ADMIN', fechaCierre: null,
            cerradoPorUid: null, cerradoPorNombre: null, totalProductos: 5, warehousesSnapshot: ['almacen', 'barra1', 'barra2']
        });
        await db.doc('inventarioApp/barra-principal/inventories/inv-cerrado').set({
            inventoryId: 'inv-cerrado', numero: 100, tipo: 'inventario_fisico', branchId: 'barra-principal',
            estado: 'CERRADO', fechaCreacion: Date.now() - 86400000, creadoPorUid: 'admin1',
            creadoPorNombre: 'Admin Uno', creadoPorRol: 'ADMIN', fechaCierre: Date.now(),
            cerradoPorUid: 'admin1', cerradoPorNombre: 'Admin Uno', totalProductos: 5, warehousesSnapshot: ['almacen', 'barra1', 'barra2']
        });
    });
}

async function main() {
    testEnv = await initializeTestEnvironment({
        projectId: PROJECT_ID,
        firestore: {
            rules: fs.readFileSync('firestore.rules', 'utf8'),
            host: 'localhost',
            port: 8080
        }
    });

    const admin1 = testEnv.authenticatedContext('admin1').firestore();
    const bt1 = testEnv.authenticatedContext('bartender1').firestore();
    const bt2 = testEnv.authenticatedContext('bartender2').firestore();
    const sinAuth = testEnv.unauthenticatedContext().firestore();

    const rutaProducto = (db) => db.doc('inventarioApp/barra-principal/stockAreas/almacen/productos/PRD-001');
    const rutaAuditoria = (db, uid) => db.doc('inventarioApp/barra-principal/userAuditoria/' + uid);
    const rutaInventario = (db, id) => db.doc('inventarioApp/barra-principal/inventories/' + id);

    // ══════════════════════════════════════════════════════════════════
    //  PARTE 1 — USUARIOS Y ROLES (userAuditoria + isAdminUser)
    // ══════════════════════════════════════════════════════════════════

    await prueba('1. Un usuario normal puede escribir su propio userAuditoria', async () => {
        await reiniciarConDatosBase();
        await assertSucceeds(rutaAuditoria(bt1, 'bartender1').set({ sessionId: 'inv-activo', conteo: {} }));
    });

    await prueba('UA-1. HOTFIX 4.19: NO se escribe el documento propio con la sesión de un inventario anterior', async () => {
        await reiniciarConDatosBase();
        // El teléfono sin señal que sube tarde su conteo del inventario cerrado.
        await assertFails(rutaAuditoria(bt1, 'bartender1').set({ sessionId: 'inv-cerrado', conteo: { P: { almacen: { enteras: 9 } } } }));
        await assertFails(rutaAuditoria(bt1, 'bartender1').set({ conteo: {} }));   // sin sesión tampoco
        // Y si ya contó en el vigente, no puede regresar su documento al anterior.
        await assertSucceeds(rutaAuditoria(bt1, 'bartender1').set({ sessionId: 'inv-activo', conteo: {} }));
        await assertFails(rutaAuditoria(bt1, 'bartender1').set({ sessionId: 'inv-cerrado' }, { merge: true }));
        await assertSucceeds(rutaAuditoria(bt1, 'bartender1').set({ status: { almacen: 'completada' } }, { merge: true }));
    });

    await prueba('2. Un usuario normal NO puede escribir userAuditoria de otro usuario', async () => {
        await reiniciarConDatosBase();
        await assertFails(rutaAuditoria(bt1, 'bartender2').set({ sessionId: 'inv-activo', conteo: {} }));
    });

    await prueba('3. Un admin puede escribir userAuditoria de otro usuario (inventario SINCRONIZADO)', async () => {
        await reiniciarConDatosBase();
        await assertSucceeds(rutaAuditoria(admin1, 'bartender2').set({ sessionId: 'inv-activo', conteo: {} }));
    });

    await prueba('4. Un admin puede leer userAuditoria de otro usuario', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaAuditoria(ctx.firestore(), 'bartender2').set({ sessionId: 'inv-activo', conteo: {} });
        });
        await assertSucceeds(rutaAuditoria(admin1, 'bartender2').get());
    });

    await prueba('5. Un usuario normal NO puede leer userAuditoria de otro usuario', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaAuditoria(ctx.firestore(), 'bartender2').set({ sessionId: 'inv-activo', conteo: {} });
        });
        await assertFails(rutaAuditoria(bt1, 'bartender2').get());
    });

    await prueba('6. admin1 puede leer su PROPIO documento usuarios/admin1 (diagnóstico A)', async () => {
        await reiniciarConDatosBase();
        await assertSucceeds(admin1.doc('usuarios/admin1').get());
    });

    await prueba('7. isAdminUser() probado de forma AISLADA: roles/{roleId} exige EXCLUSIVAMENTE ser admin', async () => {
        await reiniciarConDatosBase();
        await assertFails(bt1.doc('roles/BARTENDER').update({ permissions: ['inventory.count', 'inventory.export'] }));
        await assertSucceeds(admin1.doc('roles/BARTENDER').update({ permissions: ['inventory.count', 'inventory.export'] }));
    });

    await prueba('8. isAdminUser() con usuarios/{uid} INEXISTENTE no lanza error, deniega de forma segura', async () => {
        await testEnv.clearFirestore();
        await assertFails(
            testEnv.authenticatedContext('usuario-sin-doc-todavia').firestore()
                .doc('inventarioApp/barra-principal/userAuditoria/otro-uid')
                .set({ sessionId: 'x', conteo: {} })
        );
    });

    // ══════════════════════════════════════════════════════════════════
    //  PARTE 2 — VERSIONADO DE stockAreas (optimistic locking real)
    // ══════════════════════════════════════════════════════════════════

    await prueba('9. Primera escritura (create, version=1) es aceptada', async () => {
        await reiniciarConDatosBase();
        await assertSucceeds(rutaProducto(bt1).set(docBase(1)));
    });

    await prueba('10/11. Dos dispositivos parten de version=3: solo el primero es aceptado, el segundo RECHAZADO', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => { await rutaProducto(ctx.firestore()).set(docBase(3)); });
        await assertSucceeds(rutaProducto(bt1).set(docBase(4)));
        await assertFails(rutaProducto(bt2).set(docBase(4)));
    });

    await prueba('12. version vieja (servidor=5, intenta escribir 4) es rechazada', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => { await rutaProducto(ctx.firestore()).set(docBase(5)); });
        await assertFails(rutaProducto(bt1).set(docBase(4)));
    });

    await prueba('13. misma version (servidor=3, reintenta 3) es rechazada', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => { await rutaProducto(ctx.firestore()).set(docBase(3)); });
        await assertFails(rutaProducto(bt1).set(docBase(3)));
    });

    await prueba('14. salto de version (servidor=3, intenta 7) es rechazado', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => { await rutaProducto(ctx.firestore()).set(docBase(3)); });
        await assertFails(rutaProducto(bt1).set(docBase(7)));
    });

    await prueba('15. usuario NO autenticado no puede escribir, aunque la version sea válida', async () => {
        await reiniciarConDatosBase();
        await assertFails(rutaProducto(sinAuth).set(docBase(1)));
    });

    await prueba('16. documento legacy SIN campo version puede actualizarse escribiendo version=1', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaProducto(ctx.firestore()).set({ enteras: 2, abiertas: [] });
        });
        await assertSucceeds(rutaProducto(bt1).set(docBase(1)));
    });

    await prueba('17. enteras negativo es rechazado', async () => {
        await reiniciarConDatosBase();
        await assertFails(rutaProducto(bt1).set(Object.assign(docBase(1), { enteras: -1 })));
    });

    await prueba('18. abiertas no es una lista → rechazado', async () => {
        await reiniciarConDatosBase();
        await assertFails(rutaProducto(bt1).set(Object.assign(docBase(1), { abiertas: 'no-es-lista' })));
    });

    await prueba('19. falta un campo requerido (ts) → rechazado', async () => {
        await reiniciarConDatosBase();
        const doc = docBase(1); delete doc.ts;
        await assertFails(rutaProducto(bt1).set(doc));
    });

    // ══════════════════════════════════════════════════════════════════
    //  PARTE 3 — ETAPA 15: INVENTARIO FÍSICO (creación, cierre inmutable,
    //  reapertura de almacén, snapshot)
    // ══════════════════════════════════════════════════════════════════

    // FASE 12: crear exige que el folio sea el del contador y que el
    // inventario de la sesión vigente no esté activo.
    const sembrarFolio = async (sesion, ultimo) => {
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            const d = ctx.firestore();
            await d.doc('inventarioApp/barra-principal').set({ _auditoriaSessionId: sesion }, { merge: true });
            await d.doc('inventarioApp/barra-principal/contadores/inventarios').set({ ultimoNumero: ultimo });
        });
    };
    await prueba('20. Solo admin puede crear un Inventario Físico', async () => {
        await reiniciarConDatosBase();
        await sembrarFolio('inv-cerrado', 1001);
        const nuevo = { inventoryId: 'inv-nuevo', numero: 1001, estado: 'SINCRONIZADO', fechaCreacion: Date.now(), creadoPorUid: 'x' };
        await assertFails(rutaInventario(bt1, 'inv-nuevo').set(nuevo));
        await assertSucceeds(rutaInventario(admin1, 'inv-nuevo').set(nuevo));
    });

    await prueba('FOL-1. ★ El folio del inventario debe ser exactamente el del contador (sin repetidos ni inventados)', async () => {
        await reiniciarConDatosBase();
        await sembrarFolio('inv-cerrado', 1005);
        const con = (n) => ({ inventoryId: 'inv-nuevo', numero: n, estado: 'SINCRONIZADO', fechaCreacion: Date.now() });
        await assertFails(rutaInventario(admin1, 'inv-nuevo').set(con(1004)));   // uno anterior
        await assertFails(rutaInventario(admin1, 'inv-nuevo').set(con(1006)));   // uno que no se ha emitido
        await assertFails(rutaInventario(admin1, 'inv-nuevo').set(Object.assign(con(1005), { estado: 'CERRADO' })));  // nace activo
        await assertFails(rutaInventario(admin1, 'inv-nuevo').set(Object.assign(con(1005), { inventoryId: 'otro' }))); // id coherente
        await assertSucceeds(rutaInventario(admin1, 'inv-nuevo').set(con(1005)));
    });

    await prueba('FOL-2. ★ Anti-solapamiento: con el inventario de la sesión vigente ACTIVO no se crea otro, ni siendo admin', async () => {
        await reiniciarConDatosBase();
        await sembrarFolio('inv-activo', 1001);
        await assertFails(rutaInventario(admin1, 'inv-nuevo').set({ inventoryId: 'inv-nuevo', numero: 1001, estado: 'SINCRONIZADO' }));
    });

    await prueba('FOL-3. ★ La sesión del documento raíz solo cambia creando su inventario en la misma escritura', async () => {
        await reiniciarConDatosBase();
        await sembrarFolio('inv-cerrado', 1001);
        const raiz = admin1.doc('inventarioApp/barra-principal');
        // Una copia vieja que regresa la sesión a un inventario que ya existe
        await assertFails(raiz.set({ _auditoriaSessionId: 'inv-activo', _lastModified: Date.now() }, { merge: true }));
        // Una sesión inventada, sin inventario
        await assertFails(raiz.set({ _auditoriaSessionId: 'sesion-sin-inventario' }, { merge: true }));
        // Escribir otros campos sin tocar la sesión sigue funcionando
        await assertSucceeds(raiz.set({ _lastModified: Date.now(), cart: [] }, { merge: true }));
        // El camino real: sesión + inventario nuevo en el mismo batch
        const b = admin1.batch();
        b.set(raiz, { _auditoriaSessionId: 'inv-1001' }, { merge: true });
        b.set(admin1.doc('inventarioApp/barra-principal/inventories/inv-1001'), { inventoryId: 'inv-1001', numero: 1001, estado: 'SINCRONIZADO' });
        await assertSucceeds(b.commit());
    });

    await prueba('21. Inventario SINCRONIZADO puede modificarse por admin (según permisos)', async () => {
        await reiniciarConDatosBase();
        await assertSucceeds(rutaInventario(admin1, 'inv-activo').update({ totalProductos: 6 }));
    });

    await prueba('22. Inventario CERRADO NO puede modificarse — ni siquiera por admin (inmutabilidad real)', async () => {
        await reiniciarConDatosBase();
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update({ totalProductos: 999 }));
    });

    await prueba('23. bartender NO puede cerrar el inventario global (cambiar estado a CERRADO)', async () => {
        await reiniciarConDatosBase();
        await assertFails(rutaInventario(bt1, 'inv-activo').update({ estado: 'CERRADO', fechaCierre: Date.now(), cerradoPorUid: 'bartender1' }));
    });

    await prueba('24. admin SÍ puede cerrar el inventario global', async () => {
        await reiniciarConDatosBase();
        await assertSucceeds(rutaInventario(admin1, 'inv-activo').update({ estado: 'CERRADO', fechaCierre: Date.now(), cerradoPorUid: 'admin1', cerradoPorNombre: 'Admin Uno' }));
    });

    await prueba('25. bartender NO puede reabrir un almacén de otro usuario (no es admin)', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaAuditoria(ctx.firestore(), 'bartender2').set({ sessionId: 'inv-activo', conteo: {}, status: { almacen: 'completada' } });
        });
        await assertFails(rutaAuditoria(bt1, 'bartender2').update({ 'status.almacen': 'pendiente' }));
    });

    await prueba('26. admin SÍ puede reabrir un almacén mientras el inventario está SINCRONIZADO', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaAuditoria(ctx.firestore(), 'bartender2').set({ sessionId: 'inv-activo', conteo: {}, status: { almacen: 'completada' } });
        });
        await assertSucceeds(rutaAuditoria(admin1, 'bartender2').update({ 'status.almacen': 'pendiente' }));
    });

    await prueba('27. admin NO puede reabrir un almacén si el inventario referenciado está CERRADO (Rules, no solo UI)', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaAuditoria(ctx.firestore(), 'bartender2').set({ sessionId: 'inv-cerrado', conteo: {}, status: { almacen: 'completada' } });
        });
        await assertFails(rutaAuditoria(admin1, 'bartender2').update({ 'status.almacen': 'pendiente' }));
    });

    await prueba('28. Un usuario NO autenticado no puede modificar ningún documento de Inventario Físico', async () => {
        await reiniciarConDatosBase();
        await assertFails(rutaInventario(sinAuth, 'inv-activo').update({ totalProductos: 1 }));
    });

    await prueba('29. El snapshot de un inventario (snapshotChunks) no puede alterarse después de creado', async () => {
        await reiniciarConDatosBase();
        const chunkRef = rutaInventario(admin1, 'inv-cerrado').collection('snapshotChunks').doc('chunk_0');
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('inventarioApp/barra-principal/inventories/inv-cerrado/snapshotChunks/chunk_0').set({ items: [{ tipo: 'meta', numero: 100 }] });
        });
        await assertFails(chunkRef.update({ items: [{ tipo: 'meta', numero: 999 }] }));
        await assertFails(chunkRef.delete());
    });

    await prueba('30. bartender NO puede crear snapshotChunks (solo admin, y solo durante el cierre)', async () => {
        await reiniciarConDatosBase();
        await assertFails(
            rutaInventario(bt1, 'inv-activo').collection('snapshotChunks').doc('chunk_0').set({ items: [] })
        );
    });

    await prueba('31. Solo admin puede escribir el contador de numeración (contadores/inventarios)', async () => {
        await reiniciarConDatosBase();
        const c = (db) => db.doc('inventarioApp/barra-principal/contadores/inventarios');
        await assertFails(c(bt1).set({ ultimoNumero: 1001 }));
        // FASE 12: el primer folio es #1001 y solo avanza de uno en uno
        await assertFails(c(admin1).set({ ultimoNumero: 101 }));
        await assertSucceeds(c(admin1).set({ ultimoNumero: 1001 }));
        await assertSucceeds(c(admin1).set({ ultimoNumero: 1002 }, { merge: true }));
        await assertFails(c(admin1).set({ ultimoNumero: 1001 }, { merge: true }));   // atrás
        await assertFails(c(admin1).set({ ultimoNumero: 1010 }, { merge: true }));   // salto
        await assertFails(c(admin1).set({ ultimoNumero: 1003, otro: 1 }, { merge: true }));   // campos extra
        await assertFails(c(admin1).delete());
    });

    await prueba('FOL-4. Migración: desde el contador anterior (#1xx) el único salto permitido es a #1001', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('inventarioApp/barra-principal/contadores/inventarios').set({ ultimoNumero: 108 });
        });
        const c = admin1.doc('inventarioApp/barra-principal/contadores/inventarios');
        await assertFails(c.set({ ultimoNumero: 109 }, { merge: true }));
        await assertFails(c.set({ ultimoNumero: 1500 }, { merge: true }));
        await assertSucceeds(c.set({ ultimoNumero: 1001 }, { merge: true }));
    });

    await prueba('32. Nadie puede eliminar (delete) un documento de Inventario Físico — ni admin', async () => {
        await reiniciarConDatosBase();
        await assertFails(rutaInventario(admin1, 'inv-activo').delete());
    });

    // ═══════════════════════════════════════════════════════════════════════
    //  FASE 0 — SEGURIDAD CRÍTICA
    //  Cada prueba de este bloque reproduce una vulnerabilidad concreta
    //  hallada en la auditoría. Antes de la corrección, TODAS fallan.
    // ═══════════════════════════════════════════════════════════════════════

    await prueba('S1a. bartender NO puede reescribir el catálogo (products) del doc raíz', async () => {
        await reiniciarConDatosBase();
        await assertFails(bt1.doc('inventarioApp/barra-principal')
            .set({ products: [{ id: 'HACK-001', name: 'Producto inyectado' }] }, { merge: true }));
    });

    await prueba('S1b. bartender NO puede VACIAR el catálogo del bar', async () => {
        await reiniciarConDatosBase();
        await assertFails(bt1.doc('inventarioApp/barra-principal').set({ products: [] }, { merge: true }));
    });

    await prueba('S1c. bartender NO puede alterar auditoriaStatus (reabrir/cerrar áreas)', async () => {
        await reiniciarConDatosBase();
        await assertFails(bt1.doc('inventarioApp/barra-principal')
            .set({ auditoriaStatus: { almacen: 'completada', barra1: 'completada', barra2: 'completada' } }, { merge: true }));
    });

    await prueba('S1d. bartender NO puede forzar un cambio de sesión de auditoría', async () => {
        await reiniciarConDatosBase();
        await assertFails(bt1.doc('inventarioApp/barra-principal')
            .set({ _auditoriaSessionId: 'sesion-falsa' }, { merge: true }));
    });

    await prueba('S1e. el sync normal del bartender SIGUE funcionando (no romper la operación)', async () => {
        await reiniciarConDatosBase();
        await assertSucceeds(bt1.doc('inventarioApp/barra-principal').set({
            cart: [], activeTab: 'inventario', selectedArea: 'barra1',
            _lastModified: Date.now(), _syncedAt: Date.now(),
            _ordersInChunks: true, _inventoriesInChunks: true, _conteoInSubcol: true,
            _lastWrittenBy: 'bartender1', _lastWrittenRole: 'user'
        }, { merge: true }));
    });

    // Los tres casos de abajo cubren el camino que ocurre EN PRODUCCION: el
    // documento raiz YA existe, asi que el set(merge:true) del bartender es un
    // UPDATE, no un create. S1e cubre el create (entorno nuevo); estos cubren
    // el update (operacion normal del bar).
    async function sembrarDocRaiz() {
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('inventarioApp/barra-principal').set({
                products: [{ id: 'PRD-001', name: 'Tequila Reposado' }],
                auditoriaStatus: { almacen: 'pendiente', barra1: 'pendiente', barra2: 'pendiente' },
                _auditoriaSessionId: 'sesion-real',
                cart: [], _lastModified: 1
            });
        });
    }

    await prueba('S1g. con el doc raiz YA existente, el sync del bartender funciona (UPDATE)', async () => {
        await reiniciarConDatosBase();
        await sembrarDocRaiz();
        await assertSucceeds(bt1.doc('inventarioApp/barra-principal').set({
            cart: [], activeTab: 'inventario', selectedArea: 'barra1',
            _lastModified: Date.now(), _syncedAt: Date.now(),
            _ordersInChunks: true, _inventoriesInChunks: true, _conteoInSubcol: true,
            _lastWrittenBy: 'bartender1', _lastWrittenRole: 'user'
        }, { merge: true }));
    });

    await prueba('S1h. con el doc raiz existente, el bartender NO puede tocar products', async () => {
        await reiniciarConDatosBase();
        await sembrarDocRaiz();
        await assertFails(bt1.doc('inventarioApp/barra-principal')
            .set({ _lastModified: Date.now(), products: [] }, { merge: true }));
    });

    await prueba('S1i. el catalogo sembrado sigue intacto tras el sync del bartender', async () => {
        await reiniciarConDatosBase();
        await sembrarDocRaiz();
        await assertSucceeds(bt1.doc('inventarioApp/barra-principal')
            .set({ _lastModified: Date.now() }, { merge: true }));
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            const snap = await ctx.firestore().doc('inventarioApp/barra-principal').get();
            const prods = snap.data().products || [];
            if (prods.length !== 1 || prods[0].id !== 'PRD-001') {
                throw new Error('el catalogo se perdio o cambio: ' + JSON.stringify(prods));
            }
        });
    });

    await prueba('S1f. el admin SÍ puede escribir products y auditoriaStatus', async () => {
        await reiniciarConDatosBase();
        await assertSucceeds(admin1.doc('inventarioApp/barra-principal')
            .set({ products: [{ id: 'PRD-001', name: 'Tequila' }],
                   auditoriaStatus: { almacen: 'pendiente' } }, { merge: true }));
    });

    await prueba('S2a. usuario nuevo NO puede autoconcederse permissionOverrides al crear su perfil', async () => {
        await reiniciarConDatosBase();
        const nuevo = testEnv.authenticatedContext('usuario-nuevo').firestore();
        await assertFails(nuevo.doc('usuarios/usuario-nuevo').set({
            uid: 'usuario-nuevo', role: 'BARTENDER',
            permissionOverrides: { 'inventory.closeGlobal': 'allow', 'catalog.edit': 'allow' }
        }));
    });

    await prueba('S2b. usuario nuevo NO puede crearse ya desactivado-inmune (status arbitrario)', async () => {
        await reiniciarConDatosBase();
        const nuevo = testEnv.authenticatedContext('usuario-nuevo2').firestore();
        await assertFails(nuevo.doc('usuarios/usuario-nuevo2').set({
            uid: 'usuario-nuevo2', role: 'BARTENDER', status: 'superadmin'
        }));
    });

    await prueba('S2c. el alta normal de un usuario SIGUE funcionando (forma exacta que escribe la app)', async () => {
        await reiniciarConDatosBase();
        const nuevo = testEnv.authenticatedContext('usuario-nuevo3').firestore();
        await assertSucceeds(nuevo.doc('usuarios/usuario-nuevo3').set({
            uid: 'usuario-nuevo3', role: 'user', creadoEn: Date.now()
        }));
    });

    await prueba('S2d. (v5.50) el alta propia NO admite campos extra (p. ej. esAdmin)', async () => {
        await reiniciarConDatosBase();
        const nuevo = testEnv.authenticatedContext('usuario-nuevo4').firestore();
        await assertFails(nuevo.doc('usuarios/usuario-nuevo4').set({
            uid: 'usuario-nuevo4', role: 'user', creadoEn: Date.now(), esAdmin: true
        }));
    });

    await prueba('S2e. (v5.50) el alta propia exige creadoEn numérico y uid igual al del token', async () => {
        await reiniciarConDatosBase();
        const nuevo = testEnv.authenticatedContext('usuario-nuevo5').firestore();
        await assertFails(nuevo.doc('usuarios/usuario-nuevo5').set({ uid: 'usuario-nuevo5', role: 'user' }));
        await assertFails(nuevo.doc('usuarios/usuario-nuevo5').set({ uid: 'otro-uid', role: 'user', creadoEn: Date.now() }));
    });

    await prueba('S3a. bartender NO puede MODIFICAR un evento del historial permanente', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('historialCambios/ev1')
                .set({ uid: 'admin1', tipo: 'inventario', detalle: 'conteo original' });
        });
        await assertFails(bt1.doc('historialCambios/ev1').update({ detalle: 'borrado' }));
    });

    await prueba('S3b. bartender NO puede BORRAR un evento del historial permanente', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('historialCambios/ev2').set({ uid: 'admin1', tipo: 'inventario' });
        });
        await assertFails(bt1.doc('historialCambios/ev2').delete());
    });

    await prueba('S3c. NI EL ADMIN puede modificar o borrar el historial permanente', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('historialCambios/ev3').set({ uid: 'admin1', tipo: 'inventario' });
        });
        await assertFails(admin1.doc('historialCambios/ev3').update({ tipo: 'nada' }));
        await assertFails(admin1.doc('historialCambios/ev3').delete());
    });

    await prueba('S3d. bartender NO puede escribir un evento a nombre de otro usuario', async () => {
        await reiniciarConDatosBase();
        await assertFails(bt1.doc('historialCambios/ev4')
            .set({ uid: 'admin1', tipo: 'inventario', detalle: 'evento falsificado' }));
    });

    await prueba('S3e. el bartender SÍ puede registrar sus propios eventos', async () => {
        await reiniciarConDatosBase();
        await assertSucceeds(bt1.doc('historialCambios/ev5')
            .set({ uid: 'bartender1', tipo: 'inventario', detalle: 'conteo guardado' }));
    });

    await prueba('S3f. (v5.48) una cuenta DADA DE BAJA ya no puede escribir en historialCambios', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('usuarios/baja9').set({ uid: 'baja9', role: 'BARTENDER', status: 'inactivo' });
        });
        await assertFails(testEnv.authenticatedContext('baja9').firestore().doc('historialCambios/ev6')
            .set({ uid: 'baja9', tipo: 'inventario', detalle: 'x' }));
    });

    await prueba('S3g. (v5.48) un token sin documento usuarios/{uid} no puede escribir en historialCambios', async () => {
        await reiniciarConDatosBase();
        await assertFails(testEnv.authenticatedContext('fantasma9').firestore().doc('historialCambios/ev7')
            .set({ uid: 'fantasma9', tipo: 'inventario', detalle: 'x' }));
    });

    await prueba('S3h. (v5.48) un evento con más de 40 campos se rechaza; con 40 pasa', async () => {
        await reiniciarConDatosBase();
        const campos = (n) => { const o = { uid: 'bartender1', tipo: 'inventario' }; for (let i = 0; i < n - 2; i++) o['c' + i] = i; return o; };
        await assertFails(bt1.doc('historialCambios/ev8').set(campos(41)));
        await assertSucceeds(bt1.doc('historialCambios/ev9').set(campos(40)));
    });

    await prueba('S7a. bartender NO puede marcar leída la notificación de OTRO usuario', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('notificaciones/n1')
                .set({ destinatarioUid: 'bartender2', broadcast: false, leido: false, texto: 'privada' });
        });
        await assertFails(bt1.doc('notificaciones/n1').update({ leido: true }));
    });

    await prueba('S7b. bartender NO puede alterar el TEXTO de una notificación propia', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('notificaciones/n2')
                .set({ destinatarioUid: 'bartender1', broadcast: false, leido: false, texto: 'original' });
        });
        await assertFails(bt1.doc('notificaciones/n2').update({ texto: 'alterado' }));
    });

    await prueba('S7c. el bartender SÍ puede marcar leída SU propia notificación', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('notificaciones/n3')
                .set({ destinatarioUid: 'bartender1', broadcast: false, leido: false, texto: 'para mi' });
        });
        await assertSucceeds(bt1.doc('notificaciones/n3').update({ leido: true }));
    });

    await prueba('S7d. las notificaciones broadcast SIGUEN pudiendo marcarse leídas', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('notificaciones/n4')
                .set({ destinatarioUid: null, broadcast: true, leido: false, texto: 'para todos' });
        });
        await assertSucceeds(bt1.doc('notificaciones/n4').update({ leido: true }));
    });

    // ══════════════════════════════════════════════════════════════════
    //  PARTE D — LAS COLECCIONES QUE ESTABAN ABIERTAS
    //  ────────────────────────────────────────────────────────────────
    //  Antes de la etapa D, cinco rutas decían
    //  `allow read, write: if request.auth != null`. En la práctica eso
    //  significaba que cualquier bartender podía vaciar el conteo de
    //  todos sus compañeros en una sola escritura, y borrar después la
    //  bitácora donde habría quedado constancia.
    //
    //  Cada prueba de abajo FALLA contra las reglas anteriores. Es la
    //  única forma de saber que la regla nueva hace algo de verdad.
    // ══════════════════════════════════════════════════════════════════

    const rutaMulti = (db, area) =>
        db.doc('inventarioApp/barra-principal/conteoMultiUsuario/' + area);
    const rutaDisp = (db, area, dev) =>
        db.doc('inventarioApp/barra-principal/conteoAreas/' + area + '/dispositivos/' + dev);

    await prueba('D1. Un bartender puede crear SU propio bloque de conteo', async () => {
        await reiniciarConDatosBase();
        await assertSucceeds(rutaMulti(bt1, 'barra1').set({
            bartender1: { userId: 'usr-x', userName: 'Ana', uid: 'bartender1', ts: Date.now(), productos: {} }
        }));
    });

    await prueba('D2. Un bartender NO puede crear el bloque de OTRO', async () => {
        await reiniciarConDatosBase();
        await assertFails(rutaMulti(bt1, 'barra1').set({
            bartender2: { userId: 'usr-y', userName: 'Luis', uid: 'bartender2', ts: Date.now(), productos: {} }
        }));
    });

    await prueba('D3. Un bartender NO puede sobrescribir el documento y borrar a los demás', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaMulti(ctx.firestore(), 'barra1').set({
                bartender1: { userId: 'a', uid: 'bartender1', ts: 1, productos: { P1: { enteras: 4 } } },
                bartender2: { userId: 'b', uid: 'bartender2', ts: 1, productos: { P1: { enteras: 9 } } }
            });
        });
        // Este es exactamente el ataque: escribir solo lo mío, sin merge,
        // dejando fuera el bloque del compañero. Antes pasaba sin problema.
        await assertFails(rutaMulti(bt1, 'barra1').set({
            bartender1: { userId: 'a', uid: 'bartender1', ts: 2, productos: {} }
        }));
    });

    await prueba('D4. Un bartender SÍ puede actualizar su bloque sin tocar el del otro', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaMulti(ctx.firestore(), 'barra1').set({
                bartender1: { userId: 'a', uid: 'bartender1', ts: 1, productos: {} },
                bartender2: { userId: 'b', uid: 'bartender2', ts: 1, productos: {} }
            });
        });
        await assertSucceeds(rutaMulti(bt1, 'barra1').set({
            bartender1: { userId: 'a', uid: 'bartender1', ts: 2, productos: { P1: { enteras: 3 } } }
        }, { merge: true }));
    });

    await prueba('D5. Un bartender NO puede modificar el bloque de otro ni con merge', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaMulti(ctx.firestore(), 'barra1').set({
                bartender2: { userId: 'b', uid: 'bartender2', ts: 1, productos: { P1: { enteras: 9 } } }
            });
        });
        await assertFails(rutaMulti(bt1, 'barra1').set({
            bartender2: { userId: 'b', uid: 'bartender2', ts: 2, productos: {} }
        }, { merge: true }));
    });

    await prueba('D6. Un bartender NO puede borrar el conteo del área', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaMulti(ctx.firestore(), 'barra1').set({ bartender1: { uid: 'bartender1', productos: {} } });
        });
        await assertFails(rutaMulti(bt1, 'barra1').delete());
    });

    await prueba('D7. El admin SÍ puede borrarlo (resetear el ciclo)', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaMulti(ctx.firestore(), 'barra1').set({ bartender1: { uid: 'bartender1', productos: {} } });
        });
        await assertSucceeds(rutaMulti(admin1, 'barra1').delete());
    });

    await prueba('D8. Un dispositivo solo escribe con SU propio uid', async () => {
        await reiniciarConDatosBase();
        await assertSucceeds(rutaDisp(bt1, 'barra1', 'dev-a').set({
            _deviceId: 'dev-a', _lastWrite: Date.now(), _area: 'barra1', _userUid: 'bartender1'
        }));
    });

    await prueba('D9. Un dispositivo NO puede escribir firmando como otro usuario', async () => {
        await reiniciarConDatosBase();
        await assertFails(rutaDisp(bt1, 'barra1', 'dev-b').set({
            _deviceId: 'dev-b', _lastWrite: Date.now(), _area: 'barra1', _userUid: 'bartender2'
        }));
    });

    await prueba('D10. Un bartender NO puede borrar el documento de otro dispositivo', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaDisp(ctx.firestore(), 'barra1', 'dev-c').set({ _userUid: 'bartender2' });
        });
        await assertFails(rutaDisp(bt1, 'barra1', 'dev-c').delete());
    });

    await prueba('D11. El admin SÍ puede borrar documentos de dispositivo (reset)', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaDisp(ctx.firestore(), 'barra1', 'dev-d').set({ _userUid: 'bartender2' });
        });
        await assertSucceeds(rutaDisp(admin1, 'barra1', 'dev-d').delete());
    });

    await prueba('D12. Un bartender NO puede borrar el documento padre del área', async () => {
        await reiniciarConDatosBase();
        await assertFails(bt1.doc('inventarioApp/barra-principal/conteoAreas/barra1').delete());
    });

    await prueba('D13. Un bartender NO puede borrar un conflicto registrado', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('inventarioApp/barra-principal/conflictos/c1')
                .set({ tipo: 'version_mismatch', uid: 'bartender1' });
        });
        await assertFails(bt1.doc('inventarioApp/barra-principal/conflictos/c1').delete());
    });

    await prueba('D14. Un bartender SÍ puede registrar un conflicto', async () => {
        await reiniciarConDatosBase();
        await assertSucceeds(bt1.doc('inventarioApp/barra-principal/conflictos/c2')
            .set({ tipo: 'version_mismatch', uid: 'bartender1', ts: Date.now() }));
    });

    await prueba('D15. Un bartender NO puede borrar un evento de la cola de cambios', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('inventarioApp/barra-principal/cambios/e1')
                .set({ tipo: 'inventario', uid: 'bartender1' });
        });
        await assertFails(bt1.doc('inventarioApp/barra-principal/cambios/e1').delete());
    });

    await prueba('D16. Un bartender NO puede reescribir el evento de otro', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('inventarioApp/barra-principal/cambios/e2')
                .set({ tipo: 'inventario', uid: 'bartender2', valorDespues: 9 });
        });
        await assertFails(bt1.doc('inventarioApp/barra-principal/cambios/e2').update({ valorDespues: 0 }));
    });

    await prueba('D17. Reintentar el envío del evento propio sigue funcionando', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('inventarioApp/barra-principal/cambios/e3')
                .set({ tipo: 'inventario', uid: 'bartender1', estado: 'pendiente' });
        });
        await assertSucceeds(bt1.doc('inventarioApp/barra-principal/cambios/e3')
            .set({ tipo: 'inventario', uid: 'bartender1', estado: 'sincronizado' }));
    });

    await prueba('D18. Un evento sin uid todavía se puede completar', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('inventarioApp/barra-principal/cambios/e4')
                .set({ tipo: 'inventario', estado: 'pendiente' });
        });
        await assertSucceeds(bt1.doc('inventarioApp/barra-principal/cambios/e4')
            .update({ uid: 'bartender1', estado: 'sincronizado' }));
    });

    // FASE 2B — esta prueba afirmaba que un bartender podía leer
    // conteoMultiUsuario/{area} al arrancar. Esa lectura ERA la fuga de
    // privacidad: ese documento contiene el bloque de cada persona, con su
    // nombre y sus cantidades. La garantía que sustituye a la anterior es que
    // cerrar esa ruta NO rompe el arranque, porque el conteo propio vive en
    // userAuditoria/{uid}, que sigue siendo legible por su dueño.
    await prueba('D19. El conteo PROPIO se sigue pudiendo leer al arrancar', async () => {
        await reiniciarConDatosBase();
        await assertSucceeds(rutaAuditoria(bt1, 'bartender1').get());
    });

    await prueba('D20. El admin puede reabrir el área en el documento de un bartender', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaAuditoria(ctx.firestore(), 'bartender1')
                .set({ sessionId: 'inv-activo', status: { barra1: 'completada' }, conteo: {} });
        });
        await assertSucceeds(rutaAuditoria(admin1, 'bartender1')
            .update({ 'status.barra1': 'pendiente', updatedAt: Date.now() }));
    });

    await prueba('D21. Reabrir sigue prohibido si el inventario está CERRADO', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaAuditoria(ctx.firestore(), 'bartender1')
                .set({ sessionId: 'inv-cerrado', status: { barra1: 'completada' }, conteo: {} });
        });
        await assertFails(rutaAuditoria(admin1, 'bartender1')
            .update({ 'status.barra1': 'pendiente', updatedAt: Date.now() }));
    });

    await prueba('D22. El rastro de finalización cabe en el documento del usuario', async () => {
        await reiniciarConDatosBase();
        await assertSucceeds(rutaAuditoria(bt1, 'bartender1').set({
            uid: 'bartender1', sessionId: 'inv-activo', conteo: {},
            status: { barra1: 'completada' },
            finalizadas: { barra1: { uid: 'bartender1', nombre: 'ana@bar.mx', ts: Date.now(), rol: 'user' } }
        }));
    });

    await prueba('D23. Un bartender NO puede escribir el rastro en el documento de otro', async () => {
        await reiniciarConDatosBase();
        await assertFails(rutaAuditoria(bt1, 'bartender2').set({
            uid: 'bartender2', sessionId: 'inv-activo', conteo: {},
            finalizadas: { barra1: { uid: 'bartender1', ts: Date.now() } }
        }));
    });


    // ══════════════════════════════════════════════════════════════════
    //  FASE 2 — PERMISOS, PRIVACIDAD Y SEGURIDAD DE SERVIDOR
    //  ────────────────────────────────────────────────────────────────
    //  Todas estas pruebas atacan Firestore DIRECTAMENTE, sin pasar por la
    //  interfaz. Es el requisito explícito del propietario: "probar acceso
    //  autorizado y no autorizado directamente contra las operaciones y
    //  reglas, no únicamente mediante la interfaz".
    // ══════════════════════════════════════════════════════════════════

    // Siembra ampliada: un subjefe, un admin adicional y los roles de sistema
    // con los permisos por defecto de esta versión.
    async function sembrarFase2(extra) {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            const db = ctx.firestore();
            await db.doc('roles/ADMIN').set({ roleId: 'ADMIN', nombre: 'Administrador', permissions: ['*'], esSistema: true });
            await db.doc('roles/SUBJEFE_BARRA').set({
                roleId: 'SUBJEFE_BARRA', nombre: 'Subjefe de Barra', esSistema: true,
                permissions: ['inventory.count','inventory.viewOwn','inventory.closeOwn',
                              'inventory.history','catalog.read','warehouses.read',
                              'inventory.closeOther','inventory.export']
            });
            await db.doc('roles/BARTENDER').set({
                roleId: 'BARTENDER', nombre: 'Bartender', esSistema: true,
                permissions: ['inventory.count','inventory.viewOwn','inventory.closeOwn',
                              'inventory.history','catalog.read','warehouses.read']
            });
            await db.doc('usuarios/subjefe1').set({ uid: 'subjefe1', role: 'SUBJEFE_BARRA' });
            await db.doc('usuarios/admin2').set({ uid: 'admin2', role: 'ADMIN' });
            // Conteo ajeno ya presente, para poder intentar leerlo.
            await db.doc('inventarioApp/barra-principal/conteoMultiUsuario/barra1').set({
                bartender2: { userId: 'bartender2', userName: 'luis@bar.mx', uid: 'bartender2',
                              ts: Date.now(), productos: { 'PRD-001': { enteras: 3, abiertas: [], ts: Date.now() } } }
            });
            await db.doc('inventarioApp/barra-principal/conteoAreas/barra1/dispositivos/dev-de-bartender2').set({
                _deviceId: 'dev-de-bartender2', _userUid: 'bartender2', _area: 'barra1',
                _lastWrite: Date.now(), 'PRD-001': { enteras: 3, abiertas: [], _lastWrite: Date.now() }
            });
            await db.doc('inventarioApp/barra-principal/conteoAreas/barra1/dispositivos/tablet-de-bartender1').set({
                _deviceId: 'tablet-de-bartender1', _userUid: 'bartender1', _area: 'barra1',
                _lastWrite: Date.now(), 'PRD-001': { enteras: 1, abiertas: [], _lastWrite: Date.now() }
            });
            if (extra) await extra(db);
        });
    }

    const subjefe1 = testEnv.authenticatedContext('subjefe1').firestore();
    const admin2   = testEnv.authenticatedContext('admin2').firestore();
    const rutaCatalogo = (db) => db.doc('catalogo/productos');

    // ── P1 ───────────────────────────────────────────────────────────
    await prueba('P1. Un bartender puede contar en su propio inventario', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaAuditoria(bt1, 'bartender1').set({
            uid: 'bartender1', sessionId: 'inv-activo',
            conteo: { 'PRD-001': { barra1: { enteras: 2, abiertas: [], _ts: Date.now() } } }
        }));
    });

    // ── P2 ───────────────────────────────────────────────────────────
    await prueba('P2. Un bartender NO puede leer el conteo individual de otro', async () => {
        await sembrarFase2();
        await assertFails(rutaAuditoria(bt1, 'bartender2').get());
        await assertFails(rutaMulti(bt1, 'barra1').get());
        await assertFails(rutaDisp(bt1, 'barra1', 'dev-de-bartender2').get());
    });

    // ── P3 ───────────────────────────────────────────────────────────
    await prueba('P3. Un subjefe NO puede leer el conteo individual de otro', async () => {
        await sembrarFase2();
        await assertFails(rutaAuditoria(subjefe1, 'bartender2').get());
        await assertFails(rutaMulti(subjefe1, 'barra1').get());
        await assertFails(rutaDisp(subjefe1, 'barra1', 'dev-de-bartender2').get());
    });

    // ── P4 ───────────────────────────────────────────────────────────
    await prueba('P4. El admin SÍ puede consultar la consolidación', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaAuditoria(admin1, 'bartender2').get());
        await assertSucceeds(rutaMulti(admin1, 'barra1').get());
        await assertSucceeds(rutaDisp(admin1, 'barra1', 'dev-de-bartender2').get());
    });

    // ── P5 ───────────────────────────────────────────────────────────
    await prueba('P5. Sin permiso no se puede ejecutar la operación DIRECTAMENTE', async () => {
        await sembrarFase2();
        // catalogo/productos exige catalog.publish, que ni bartender ni
        // subjefe tienen. No hay interfaz de por medio: es la escritura cruda.
        await assertFails(rutaCatalogo(bt1).set({ productos: [], version: Date.now() }));
        await assertFails(rutaCatalogo(subjefe1).set({ productos: [], version: Date.now() }));
        await assertSucceeds(rutaCatalogo(admin1).set({ productos: [], version: Date.now() }));
    });

    // ── P6 ───────────────────────────────────────────────────────────
    await prueba('P6. Marcar la casilla concede la capacidad real (override allow)', async () => {
        await sembrarFase2(async (db) => {
            await db.doc('usuarios/bartender1').set({
                uid: 'bartender1', role: 'BARTENDER',
                permissionOverrides: { 'catalog.publish': 'allow' }
            });
        });
        await assertSucceeds(rutaCatalogo(bt1).set({ productos: [], version: Date.now() }));
    });

    // ── P7 ───────────────────────────────────────────────────────────
    await prueba('P7. Revocar la casilla elimina la capacidad real (override deny)', async () => {
        await sembrarFase2(async (db) => {
            // inventory.closeOther lo hereda el subjefe de su rol; el override
            // 'deny' individual tiene que ganarle.
            await db.doc('usuarios/subjefe1').set({
                uid: 'subjefe1', role: 'SUBJEFE_BARRA',
                permissionOverrides: { 'inventory.viewAll': 'deny' }
            });
            await db.doc('roles/SUBJEFE_BARRA').set({
                roleId: 'SUBJEFE_BARRA', nombre: 'Subjefe de Barra', esSistema: true,
                permissions: ['inventory.count','inventory.viewAll']
            });
        });
        // El rol se lo daba, el override se lo quita.
        await assertFails(rutaMulti(subjefe1, 'barra1').get());
    });

    // ── P8 ───────────────────────────────────────────────────────────
    await prueba('P8. Manipular el cliente no escala privilegios', async () => {
        await sembrarFase2();
        // a) no puede darse overrides a sí mismo
        await assertFails(bt1.doc('usuarios/bartender1')
            .update({ permissionOverrides: { 'catalog.publish': 'allow' } }));
        // b) no puede cambiarse el rol
        await assertFails(bt1.doc('usuarios/bartender1').update({ role: 'ADMIN' }));
        // c) no puede reactivarse ni desactivar a otro
        await assertFails(bt1.doc('usuarios/bartender1').update({ status: 'activo' }));
        // d) FASE 2 — tampoco puede ampliarse las áreas asignadas
        await assertFails(bt1.doc('usuarios/bartender1')
            .update({ areasAsignadas: ['almacen', 'barra1', 'barra2'] }));
        // e) no puede reescribir el rol del sistema para regalarse el comodín
        await assertFails(bt1.doc('roles/BARTENDER').update({ permissions: ['*'] }));
    });

    // ── P18 ──────────────────────────────────────────────────────────
    await prueba('P18. Dos usuarios cuentan a la vez sin mezclar sus datos', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaAuditoria(bt1, 'bartender1').set({
            uid: 'bartender1', sessionId: 'inv-activo',
            conteo: { 'PRD-001': { barra1: { enteras: 2, abiertas: [], _ts: Date.now() } } }
        }));
        await assertSucceeds(rutaAuditoria(bt2, 'bartender2').set({
            uid: 'bartender2', sessionId: 'inv-activo',
            conteo: { 'PRD-001': { barra1: { enteras: 9, abiertas: [], _ts: Date.now() } } }
        }));
        // Ninguno puede pisar el documento del otro…
        await assertFails(rutaAuditoria(bt1, 'bartender2').update({ conteo: {} }));
        // …ni leerlo.
        await assertFails(rutaAuditoria(bt2, 'bartender1').get());
    });

    // ── P19 ──────────────────────────────────────────────────────────
    await prueba('P19. Mismo UID en dos dispositivos conserva su conteo propio', async () => {
        await sembrarFase2();
        // El teléfono y la tablet del MISMO bartender son dos deviceId con un
        // solo uid. La regla cierra por USUARIO, no por dispositivo: si
        // cerrara por dispositivo, la tablet no podría leer lo que escribió el
        // teléfono y el mismo empleado perdería su propio conteo al cambiar de
        // aparato.
        await assertSucceeds(rutaDisp(bt1, 'barra1', 'tablet-de-bartender1').get());
        await assertFails(rutaDisp(bt1, 'barra1', 'dev-de-bartender2').get());
        // Y su documento de conteo propio es compartido por ambos aparatos.
        await assertSucceeds(rutaAuditoria(bt1, 'bartender1').get());
    });

    // ── P22 ──────────────────────────────────────────────────────────
    await prueba('P22. Un usuario INACTIVO no puede escribir (servidor)', async () => {
        await sembrarFase2(async (db) => {
            await db.doc('usuarios/bartender1').set({
                uid: 'bartender1', role: 'BARTENDER', status: 'inactivo'
            });
        });
        // Hasta FASE 2, 'status' solo se respetaba en el cliente: un empleado
        // dado de baja conservaba acceso de escritura mientras su token
        // siguiera vivo.
        await assertFails(rutaAuditoria(bt1, 'bartender1').set({
            uid: 'bartender1', sessionId: 'inv-activo', conteo: {}
        }));
        await assertFails(rutaDisp(bt1, 'barra1', 'dev-nuevo').set({
            _deviceId: 'dev-nuevo', _userUid: 'bartender1', _area: 'barra1', _lastWrite: Date.now()
        }));
    });

    await prueba('P22b. Un usuario SIN campo status sigue pudiendo escribir', async () => {
        await sembrarFase2();
        // Garantía de despliegue: ningún documento usuarios/* tiene hoy el
        // campo 'status'. Si la regla lo exigiera en vez de asumir 'activo'
        // por defecto, el despliegue dejaría fuera a toda la plantilla.
        await assertSucceeds(rutaAuditoria(bt1, 'bartender1').set({
            uid: 'bartender1', sessionId: 'inv-activo', conteo: {}
        }));
    });

    // ── P26 ──────────────────────────────────────────────────────────
    await prueba('P26. No se puede dejar al rol ADMIN sin el comodín', async () => {
        await sembrarFase2();
        await assertFails(admin1.doc('roles/ADMIN').update({ permissions: ['inventory.count'] }));
        await assertSucceeds(admin1.doc('roles/ADMIN').update({ permissions: ['*', 'inventory.count'] }));
    });

    // ── Delegación de la administración de permisos ──────────────────
    await prueba('P26b. Quien recibe permissions.update no puede usarlo sobre sí mismo', async () => {
        await sembrarFase2(async (db) => {
            await db.doc('usuarios/subjefe1').set({
                uid: 'subjefe1', role: 'SUBJEFE_BARRA',
                permissionOverrides: { 'permissions.update': 'allow' }
            });
        });
        // Puede administrar a otros…
        await assertSucceeds(subjefe1.doc('usuarios/bartender1')
            .update({ permissionOverrides: { 'inventory.export': 'allow' } }));
        // …pero no auto-ascenderse.
        await assertFails(subjefe1.doc('usuarios/subjefe1')
            .update({ permissionOverrides: { 'permissions.update': 'allow', 'catalog.publish': 'allow' } }));
    });

    // ── P21b — paridad servidor (la mitad de cliente vive en prueba-f2) ──
    await prueba('P21b. El servidor resuelve la precedencia igual que el cliente', async () => {
        // Matriz rol × override × estado evaluada contra una operación
        // gateada por hasPerm('catalog.publish'). El resultado esperado sale
        // de la MISMA tabla que prueba-f2.js aplica sobre permisosEfectivos()
        // del cliente; si los dos motores divergieran, una de las dos suites
        // fallaría.
        const P = 'catalog.publish';
        const casos = [
            // [rol,            override,  status,     esperado]
            ['ADMIN',           null,      'activo',   true ],
            ['ADMIN',           'deny',    'activo',   true ],  // el comodín gana
            ['ADMIN',           null,      'inactivo', false],
            ['SUBJEFE_BARRA',   null,      'activo',   false],
            ['SUBJEFE_BARRA',   'allow',   'activo',   true ],
            ['SUBJEFE_BARRA',   'deny',    'activo',   false],
            ['BARTENDER',       null,      'activo',   false],
            ['BARTENDER',       'allow',   'activo',   true ],
            ['BARTENDER',       'allow',   'inactivo', false],
            ['BARTENDER',       'deny',    'activo',   false],
            ['ROL_DESCONOCIDO', null,      'activo',   false],
            ['ROL_DESCONOCIDO', 'allow',   'activo',   true ]
        ];
        for (const [rol, ov, status, esperado] of casos) {
            await sembrarFase2(async (db) => {
                const doc = { uid: 'bartender1', role: rol, status: status };
                if (ov) doc.permissionOverrides = { [P]: ov };
                await db.doc('usuarios/bartender1').set(doc);
            });
            const intento = rutaCatalogo(bt1).set({ productos: [], version: Date.now() });
            if (esperado) await assertSucceeds(intento);
            else          await assertFails(intento);
        }
    });

    await prueba('P21c. El permiso HEREDADO del rol funciona sin override', async () => {
        // Sin esta prueba, la matriz de P21b no distinguiría "denegado por
        // regla" de "denegado por error de evaluación": todos sus casos sin
        // override esperan false. Aquí el permiso llega SOLO por el rol, sin
        // ningún override de por medio, así que la rama 5 de la precedencia
        // (el permiso está en la lista del rol) queda comprobada de verdad.
        await sembrarFase2(async (db) => {
            await db.doc('roles/SUBJEFE_BARRA').set({
                roleId: 'SUBJEFE_BARRA', nombre: 'Subjefe de Barra', esSistema: true,
                permissions: ['inventory.count', 'catalog.publish']
            });
            await db.doc('usuarios/subjefe1').set({ uid: 'subjefe1', role: 'SUBJEFE_BARRA' });
        });
        await assertSucceeds(rutaCatalogo(subjefe1).set({ productos: [], version: Date.now() }));
    });

    await prueba('P21d. El rol legacy "user" se resuelve igual que en el cliente', async () => {
        // _roleCanonico() del cliente mapea 'user'→BARTENDER y 'admin'→ADMIN.
        // Las reglas tienen que hacer lo mismo o un usuario sin migrar se
        // comportaría distinto en el servidor que en la pantalla.
        await sembrarFase2(async (db) => {
            await db.doc('usuarios/bartender1').set({ uid: 'bartender1', role: 'user' });
            await db.doc('usuarios/admin2').set({ uid: 'admin2', role: 'admin' });
        });
        await assertFails(rutaCatalogo(bt1).set({ productos: [], version: Date.now() }));
        await assertSucceeds(rutaCatalogo(admin2).set({ productos: [], version: Date.now() }));
    });


    // ══════════════════════════════════════════════════════════════════
    //  PASO PREVIO A FASE 3 — CIERRE ATÓMICO E INMUTABILIDAD DEL SNAPSHOT
    //  ────────────────────────────────────────────────────────────────
    //  X4 es la prueba que sostiene todo el diseño del cierre atómico: si
    //  las reglas NO evaluaran cada escritura del batch contra el estado ya
    //  confirmado, el propio batch que cierra el inventario se rechazaría a
    //  sí mismo y el cierre sería imposible. Se comprueba contra el motor
    //  real de Firestore, no se deduce de la documentación.
    // ══════════════════════════════════════════════════════════════════

    const rutaChunk = (db, invId, chunkId) =>
        db.doc('inventarioApp/barra-principal/inventories/' + invId + '/snapshotChunks/' + chunkId);
    const chunkDemo = (i, n) => ({ items: [{ tipo: 'producto', id: 'PRD-' + i }], chunkIndex: i, totalChunks: n, _updatedAt: Date.now() });

    await prueba('X1. Se pueden crear fragmentos mientras el inventario está abierto', async () => {
        await reiniciarConDatosBase();
        await assertSucceeds(rutaChunk(admin1, 'inv-activo', 'chunk_0').set(chunkDemo(0, 1)));
    });

    await prueba('X2. NO se puede crear un fragmento en un inventario CERRADO', async () => {
        await reiniciarConDatosBase();
        // Este era el hueco H-2: la regla no miraba el estado del padre, así
        // que un admin podía AÑADIR registros a un snapshot ya cerrado y el
        // lector los concatenaba sin distinguirlos de los originales.
        await assertFails(rutaChunk(admin1, 'inv-cerrado', 'chunk_0').set(chunkDemo(0, 1)));
        await assertFails(rutaChunk(admin1, 'inv-cerrado', 'chunk_extra').set(chunkDemo(0, 1)));
    });

    await prueba('X3. Un fragmento existente sigue sin poder actualizarse ni borrarse', async () => {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaChunk(ctx.firestore(), 'inv-activo', 'chunk_0').set(chunkDemo(0, 1));
        });
        await assertFails(rutaChunk(admin1, 'inv-activo', 'chunk_0').set(chunkDemo(9, 1)));
        await assertFails(rutaChunk(admin1, 'inv-activo', 'chunk_0').delete());
    });

    await prueba('X4. ★ El batch atómico de cierre (fragmentos + CERRADO) se confirma entero', async () => {
        await reiniciarConDatosBase();
        const batch = admin1.batch();
        for (let i = 0; i < 3; i++) {
            batch.set(rutaChunk(admin1, 'inv-activo', 'chunk_' + i), chunkDemo(i, 3));
        }
        batch.update(rutaInventario(admin1, 'inv-activo'), {
            estado: 'CERRADO', fechaCierre: Date.now(), cerradoPorUid: 'admin1',
            semanaId: '2026-W38', semanaIdOrigen: 'fechaRecuento'
        });
        await assertSucceeds(batch.commit());
    });

    await prueba('X5. Tras el cierre atómico ya no se puede ampliar el snapshot', async () => {
        await reiniciarConDatosBase();
        const batch = admin1.batch();
        batch.set(rutaChunk(admin1, 'inv-activo', 'chunk_0'), chunkDemo(0, 1));
        batch.update(rutaInventario(admin1, 'inv-activo'), { estado: 'CERRADO', fechaCierre: Date.now() });
        await assertSucceeds(batch.commit());
        // El inventario ya está cerrado: el snapshot queda sellado.
        await assertFails(rutaChunk(admin1, 'inv-activo', 'chunk_1').set(chunkDemo(1, 2)));
        await assertFails(rutaChunk(admin1, 'inv-activo', 'chunk_0').set(chunkDemo(0, 1)));
        // Y el inventario sigue siendo inmutable e imborrable.
        await assertFails(rutaInventario(admin1, 'inv-activo').update({ estado: 'SINCRONIZADO' }));
        await assertFails(rutaInventario(admin1, 'inv-activo').delete());
    });

    await prueba('X5b. Un bartender no puede crear fragmentos ni con el inventario abierto', async () => {
        await reiniciarConDatosBase();
        await assertFails(rutaChunk(bt1, 'inv-activo', 'chunk_0').set(chunkDemo(0, 1)));
    });


    // ══════════════════════════════════════════════════════════════════
    //  FASE 3 — CONTABILIZAR
    //  ────────────────────────────────────────────────────────────────
    //  La idempotencia la garantiza el SERVIDOR: id determinista +
    //  documento inmutable. Estas pruebas atacan Firestore directamente.
    // ══════════════════════════════════════════════════════════════════

    const rutaInicial = (db, semana) =>
        db.doc('inventarioApp/barra-principal/inventariosIniciales/' + semana);
    const inicialDemo = (semana, invId, numero) => ({
        semanaId: semana,
        origen: { tipo: 'cierre_inventario', inventoryId: invId, numero: numero,
                  fechaCierre: '2026-09-13', semanaCerrada: '2026-09-07' },
        saldos: { 'PRD-001': 12.5, 'PRD-002': 0 },
        totalProductos: 2,
        contabilizadoPor: 'admin1',
        contabilizadoEn: Date.now()
    });

    await prueba('P9. Un bartender NO puede contabilizar', async () => {
        await sembrarFase2();
        await assertFails(rutaInicial(bt1, '2026-09-14').set(inicialDemo('2026-09-14', 'inv-cerrado', 100)));
    });

    await prueba('P10. Un subjefe NO puede contabilizar por defecto', async () => {
        await sembrarFase2();
        await assertFails(rutaInicial(subjefe1, '2026-09-14').set(inicialDemo('2026-09-14', 'inv-cerrado', 100)));
    });

    await prueba('P10b. Un subjefe CON inventory.post delegado sí puede', async () => {
        await sembrarFase2(async (db) => {
            await db.doc('usuarios/subjefe1').set({
                uid: 'subjefe1', role: 'SUBJEFE_BARRA',
                permissionOverrides: { 'inventory.post': 'allow' }
            });
        });
        await assertSucceeds(rutaInicial(subjefe1, '2026-09-14').set(inicialDemo('2026-09-14', 'inv-cerrado', 100)));
    });

    await prueba('P11. El admin SÍ puede crear el inicial', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaInicial(admin1, '2026-09-14').set(inicialDemo('2026-09-14', 'inv-cerrado', 100)));
    });

    await prueba('P14. ★ Crear dos veces el inicial de la misma semana es imposible', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaInicial(admin1, '2026-09-14').set(inicialDemo('2026-09-14', 'inv-cerrado', 100)));
        // La idempotencia no depende de que el cliente se acuerde de comprobar:
        // el servidor rechaza el segundo intento, venga de donde venga.
        await assertFails(rutaInicial(admin1, '2026-09-14').set(inicialDemo('2026-09-14', 'inv-cerrado', 100)));
        await assertFails(rutaInicial(admin1, '2026-09-14').update({ totalProductos: 99 }));
        await assertFails(rutaInicial(admin1, '2026-09-14').delete());
    });

    await prueba('F5. Otro inventario tampoco puede ocupar una semana ya usada', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaInicial(admin1, '2026-09-14').set(inicialDemo('2026-09-14', 'inv-cerrado', 100)));
        // Mismo rechazo; lo que cambia es que el cliente, al leer el documento,
        // verá un origen distinto del suyo y lo reportará como conflicto.
        await assertFails(rutaInicial(admin1, '2026-09-14').set(inicialDemo('2026-09-14', 'otro-inventario', 200)));
    });

    await prueba('F6. El documento no puede declarar una semana distinta de su ruta', async () => {
        await sembrarFase2();
        await assertFails(rutaInicial(admin1, '2026-09-14').set(inicialDemo('2026-09-21', 'inv-cerrado', 100)));
    });

    await prueba('F6b. El inicial exige origen e importes con la forma correcta', async () => {
        await sembrarFase2();
        await assertFails(rutaInicial(admin1, '2026-09-14').set({ semanaId: '2026-09-14' }));
        await assertFails(rutaInicial(admin1, '2026-09-14').set({
            semanaId: '2026-09-14', origen: { tipo: 'cierre_inventario' }, saldos: {}
        }));
    });

    await prueba('P12. Un inventario NO cerrado no puede pasar a CONTABILIZADO', async () => {
        await sembrarFase2();
        await assertFails(rutaInventario(admin1, 'inv-activo').update({
            estado: 'CONTABILIZADO', contabilizadoEn: Date.now(),
            contabilizadoPor: 'admin1', semanaDestino: '2026-09-14'
        }));
    });

    await prueba('P13. Un inventario CERRADO sí puede pasar a CONTABILIZADO', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaInventario(admin1, 'inv-cerrado').update({
            estado: 'CONTABILIZADO', contabilizadoEn: Date.now(),
            contabilizadoPor: 'admin1', semanaDestino: '2026-09-14'
        }));
    });

    await prueba('F2. La transición solo admite los cuatro campos de la lista blanca', async () => {
        await sembrarFase2();
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update({
            estado: 'CONTABILIZADO', contabilizadoEn: Date.now(),
            contabilizadoPor: 'admin1', semanaDestino: '2026-09-14',
            totalProductos: 999          // ← un campo de más y se cae entero
        }));
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update({
            estado: 'CONTABILIZADO', contabilizadoEn: Date.now(),
            contabilizadoPor: 'admin1', semanaDestino: '2026-09-14',
            fechaCierre: 1                // ← tocar el cierre queda prohibido
        }));
    });

    await prueba('F1. ★ Un inventario CONTABILIZADO ya no se puede modificar', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaInventario(admin1, 'inv-cerrado').update({
            estado: 'CONTABILIZADO', contabilizadoEn: Date.now(),
            contabilizadoPor: 'admin1', semanaDestino: '2026-09-14'
        }));
        // Este era el agujero: con la regla anterior (estado != 'CERRADO'),
        // CONTABILIZADO habría quedado ABIERTO a cualquier modificación.
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update({ totalProductos: 1 }));
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update({ numero: 999 }));
        await assertFails(rutaInventario(admin1, 'inv-cerrado').delete());
    });

    await prueba('F3. No se puede volver de CONTABILIZADO a CERRADO ni a SINCRONIZADO', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaInventario(admin1, 'inv-cerrado').update({
            estado: 'CONTABILIZADO', contabilizadoEn: Date.now(),
            contabilizadoPor: 'admin1', semanaDestino: '2026-09-14'
        }));
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update({ estado: 'CERRADO' }));
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update({ estado: 'SINCRONIZADO' }));
    });

    // ── v5.55 · ANULAR / RESTAURAR un inventario CERRADO (nunca borrarlo) ─────────────────
    const anula = (motivo) => ({ anulado: true, anuladoEn: Date.now(), anuladoPor: 'admin1', anuladoPorNombre: 'Admin Uno', motivoAnulacion: motivo });
    await prueba('AN1. ★ El administrador puede ANULAR un inventario CERRADO con motivo', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaInventario(admin1, 'inv-cerrado').update(anula('Se creó por error durante una prueba')));
    });
    await prueba('AN2. Anular exige motivo de 5 a 300 caracteres (4 no, 5 sí, 300 sí)', async () => {
        await sembrarFase2();
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update(anula('')));
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update(anula('1234')));
        await assertSucceeds(rutaInventario(admin1, 'inv-cerrado').update(anula('12345')));
        await sembrarFase2();
        await assertSucceeds(rutaInventario(admin1, 'inv-cerrado').update(anula('x'.repeat(300))));
    });
    await prueba('AN3. Un motivo de más de 300 caracteres, un anuladoPor ajeno o la ausencia de motivo se rechazan', async () => {
        await sembrarFase2();
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update(anula('x'.repeat(301))));
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update(Object.assign(anula('Motivo válido'), { anuladoPor: 'otro-uid' })));
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update({ anulado: true, anuladoPor: 'admin1' }));   // sin motivo
    });
    await prueba('AN4. ★ Un inventario CONTABILIZADO NO se puede anular (es el stock inicial)', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaInventario(admin1, 'inv-cerrado').update({ estado: 'CONTABILIZADO', contabilizadoEn: Date.now(), contabilizadoPor: 'admin1', semanaDestino: '2026-09-14' }));
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update(anula('Intento de anular uno contabilizado')));
    });
    await prueba('AN5. Anular no puede tocar nada más: ni estado, ni fechas, ni contenido', async () => {
        await sembrarFase2();
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update(Object.assign(anula('Motivo válido'), { totalProductos: 1 })));
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update(Object.assign(anula('Motivo válido'), { fechaCierre: 1 })));
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update(Object.assign(anula('Motivo válido'), { estado: 'SINCRONIZADO' })));
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update(Object.assign(anula('Motivo válido'), { estado: 'CONTABILIZADO' })));
    });
    await prueba('AN6. Un usuario que no es administrador no puede anular', async () => {
        await sembrarFase2();
        await assertFails(rutaInventario(bt1, 'inv-cerrado').update(Object.assign(anula('Motivo válido'), { anuladoPor: 'bartender1' })));
    });
    await prueba('AN7. ★ Un anulado se puede RESTAURAR (anulado=false) y sigue siendo CERRADO', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaInventario(admin1, 'inv-cerrado').update(anula('Se creó por error durante una prueba')));
        await assertSucceeds(rutaInventario(admin1, 'inv-cerrado').update({ anulado: false, restauradoEn: Date.now(), restauradoPor: 'admin1' }));
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update({ anulado: false, estado: 'SINCRONIZADO' }));
    });
    await prueba('AN8. ★ Un inventario ANULADO no se puede contabilizar (lo impide el servidor)', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaInventario(admin1, 'inv-cerrado').update(anula('Se creó por error durante una prueba')));
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update({ estado: 'CONTABILIZADO', contabilizadoEn: Date.now(), contabilizadoPor: 'admin1', semanaDestino: '2026-09-14' }));
    });
    await prueba('AN9. ★ Borrar un inventario sigue prohibido (anulado o no) y su snapshot sigue inmutable', async () => {
        await sembrarFase2();
        await testEnv.withSecurityRulesDisabled(async (ctx) => { await rutaChunk(ctx.firestore(), 'inv-cerrado', 'chunk_0').set(chunkDemo(0, 1)); });
        await assertSucceeds(rutaInventario(admin1, 'inv-cerrado').update(anula('Se creó por error durante una prueba')));
        await assertFails(rutaInventario(admin1, 'inv-cerrado').delete());
        await assertFails(rutaChunk(admin1, 'inv-cerrado', 'chunk_0').delete());
        await assertFails(rutaChunk(admin1, 'inv-cerrado', 'chunk_0').set(chunkDemo(9, 1)));
    });

    // ── v5.56 · ANULAR el inventario ABIERTO (cierre atómico con snapshot + marca de anulado) ──────────────
    const cierreAnulado = (motivo) => ({
        estado: 'CERRADO', cierreTipo: 'anulado', fechaCierre: Date.now(), cerradoPorUid: 'admin1', cerradoPorNombre: 'Admin Uno',
        totalProductos: 3, participantesUids: ['admin1'], semanaId: '2026-W38', semanaIdOrigen: 'fechaRecuento',
        anulado: true, anuladoEn: Date.now(), anuladoPor: 'admin1', anuladoPorNombre: 'Admin Uno', motivoAnulacion: motivo
    });
    await prueba('AN10. ★ El administrador puede ANULAR el inventario ABIERTO: snapshot + cierre + marca en UN batch', async () => {
        await reiniciarConDatosBase();
        const batch = admin1.batch();
        for (let i = 0; i < 2; i++) batch.set(rutaChunk(admin1, 'inv-activo', 'chunk_' + i), chunkDemo(i, 2));
        batch.update(rutaInventario(admin1, 'inv-activo'), cierreAnulado('Se creó por error'));
        await assertSucceeds(batch.commit());
        // queda sellado como cualquier cierre: no se amplía el snapshot ni se borra
        await assertFails(rutaChunk(admin1, 'inv-activo', 'chunk_2').set(chunkDemo(2, 3)));
        await assertFails(rutaInventario(admin1, 'inv-activo').delete());
        await assertFails(rutaInventario(admin1, 'inv-activo').update({ estado: 'SINCRONIZADO' }));
    });
    await prueba('AN11. ★ El abierto anulado se puede RESTAURAR (queda CERRADO con su snapshot) y no se puede contabilizar mientras esté anulado', async () => {
        await reiniciarConDatosBase();
        const batch = admin1.batch();
        batch.set(rutaChunk(admin1, 'inv-activo', 'chunk_0'), chunkDemo(0, 1));
        batch.update(rutaInventario(admin1, 'inv-activo'), cierreAnulado('Se creó por error'));
        await assertSucceeds(batch.commit());
        await assertFails(rutaInventario(admin1, 'inv-activo').update({ estado: 'CONTABILIZADO', contabilizadoEn: Date.now(), contabilizadoPor: 'admin1', semanaDestino: '2026-09-14' }));
        await assertSucceeds(rutaInventario(admin1, 'inv-activo').update({ anulado: false, restauradoEn: Date.now(), restauradoPor: 'admin1' }));
    });
    await prueba('AN12. Un usuario que no es administrador no puede anular el inventario abierto', async () => {
        await reiniciarConDatosBase();
        await assertFails(rutaInventario(bt1, 'inv-activo').update(Object.assign(cierreAnulado('Intento ajeno'), { cerradoPorUid: 'bartender1', anuladoPor: 'bartender1' })));
    });

    await prueba('F4. El snapshot sigue siendo inmutable tras contabilizar', async () => {
        await sembrarFase2();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaChunk(ctx.firestore(), 'inv-cerrado', 'chunk_0').set(chunkDemo(0, 1));
        });
        await assertSucceeds(rutaInventario(admin1, 'inv-cerrado').update({
            estado: 'CONTABILIZADO', contabilizadoEn: Date.now(),
            contabilizadoPor: 'admin1', semanaDestino: '2026-09-14'
        }));
        await assertFails(rutaChunk(admin1, 'inv-cerrado', 'chunk_0').set(chunkDemo(9, 1)));
        await assertFails(rutaChunk(admin1, 'inv-cerrado', 'chunk_1').set(chunkDemo(1, 2)));
        await assertFails(rutaChunk(admin1, 'inv-cerrado', 'chunk_0').delete());
    });

    await prueba('P20. Los inventarios contabilizados siguen siendo consultables', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaInventario(admin1, 'inv-cerrado').update({
            estado: 'CONTABILIZADO', contabilizadoEn: Date.now(),
            contabilizadoPor: 'admin1', semanaDestino: '2026-09-14'
        }));
        await assertSucceeds(rutaInventario(bt1, 'inv-cerrado').get());
        await assertSucceeds(rutaInicial(bt1, '2026-09-14').get());
    });

    // ══════════════════════════════════════════════════════════════════
    //  FASE 4 — COMPRAS (el hecho) + MOVIMIENTOS (el efecto)
    //  ────────────────────────────────────────────────────────────────
    //  Mismo patrón de idempotencia que inventariosIniciales: id
    //  determinista + create sin update ni delete. Estas pruebas atacan
    //  Firestore directamente, sin pasar por la interfaz.
    // ══════════════════════════════════════════════════════════════════

    const rutaCompra = (db, compraId) =>
        db.doc('compras/' + compraId);
    const rutaMovimiento = (db, movId) =>
        db.doc('movimientos/' + movId);
    const compraDemo = (compraId, overrides) => Object.assign({
        compraId: compraId, folio: '3646', docSap: '27615', fecha: '2026-09-19',
        semanaId: '2026-09-14', proveedorCodigo: 'P00106', proveedorNombre: 'VINOTECA MEXICO',
        importe: 4587.72, origen: 'excel', creadoPor: 'admin1', creadoEn: Date.now(),
        lineas: [{ productoId: '1180015', cantidadInventario: 1, costoUnitario: 661.33, importe: 661.33 }]
    }, overrides || {});
    const movimientoDemo = (movId, compraId, overrides) => Object.assign({
        movId: movId, tipo: 'compra', productoId: '1180015', cantidad: 1,
        fecha: '2026-09-19', semanaId: '2026-09-14',
        origen: { tipo: 'compra', compraId: compraId, folio: '3646', proveedorNombre: 'VINOTECA MEXICO' },
        costoUnitario: 661.33, creadoPor: 'admin1', creadoEn: Date.now()
    }, overrides || {});

    async function sembrarFase4(extra) {
        await sembrarFase2(async (db) => {
            // Un usuario de compras: BARTENDER + los tres permisos delegados,
            // igual que P10b delegó inventory.post a un subjefe.
            await db.doc('usuarios/comprador1').set({
                uid: 'comprador1', role: 'BARTENDER',
                permissionOverrides: {
                    'purchases.read': 'allow', 'purchases.create': 'allow', 'purchases.import': 'allow'
                }
            });
            if (extra) await extra(db);
        });
    }
    const comprador1 = testEnv.authenticatedContext('comprador1').firestore();

    await prueba('C1. Con purchases.create se puede registrar una compra', async () => {
        await sembrarFase4();
        await assertSucceeds(rutaCompra(comprador1, 'sap-27615').set(compraDemo('sap-27615')));
    });

    await prueba('C2. ★ Importar dos veces el mismo documento SAP es imposible', async () => {
        await sembrarFase4();
        await assertSucceeds(rutaCompra(comprador1, 'sap-27615').set(compraDemo('sap-27615')));
        await assertFails(rutaCompra(comprador1, 'sap-27615').set(compraDemo('sap-27615')));
    });

    await prueba('C3. El documento no puede declarar un compraId distinto de su ruta', async () => {
        await sembrarFase4();
        await assertFails(rutaCompra(comprador1, 'sap-27615').set(compraDemo('otro-id')));
    });

    await prueba('C4. Un bartender sin el permiso NO puede registrar una compra', async () => {
        await sembrarFase4();
        await assertFails(rutaCompra(bt1, 'sap-27615').set(compraDemo('sap-27615')));
    });

    await prueba('C5. Una compra ya creada no admite update', async () => {
        await sembrarFase4();
        await assertSucceeds(rutaCompra(comprador1, 'sap-27615').set(compraDemo('sap-27615')));
        await assertFails(rutaCompra(comprador1, 'sap-27615').update({ importe: 1 }));
    });

    await prueba('C6. Una compra ya creada no admite delete', async () => {
        await sembrarFase4();
        await assertSucceeds(rutaCompra(comprador1, 'sap-27615').set(compraDemo('sap-27615')));
        await assertFails(rutaCompra(comprador1, 'sap-27615').delete());
    });

    await prueba('C7. ★ Sin purchases.read (bartender normal) no se puede leer una compra', async () => {
        await sembrarFase4();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaCompra(ctx.firestore(), 'sap-27615').set(compraDemo('sap-27615'));
        });
        await assertFails(rutaCompra(bt1, 'sap-27615').get());
        await assertSucceeds(rutaCompra(comprador1, 'sap-27615').get());
    });

    await prueba('C8. ★ El libro de movimientos NO admite tipo distinto de compra', async () => {
        await sembrarFase4();
        await assertFails(rutaMovimiento(comprador1, 'compra_sap-27615_1180015')
            .set(movimientoDemo('compra_sap-27615_1180015', 'sap-27615', { tipo: 'consumo_venta' })));
        await assertFails(rutaMovimiento(comprador1, 'ajuste_1')
            .set(movimientoDemo('ajuste_1', 'sap-27615', { tipo: 'ajuste' })));
    });

    await prueba('C9. Un movimiento de compra exige origen.compraId', async () => {
        await sembrarFase4();
        const sinOrigen = movimientoDemo('compra_sap-27615_1180015', 'sap-27615');
        delete sinOrigen.origen;
        await assertFails(rutaMovimiento(comprador1, 'compra_sap-27615_1180015').set(sinOrigen));
    });

    await prueba('C10. Una compra con 0 líneas se rechaza', async () => {
        await sembrarFase4();
        await assertFails(rutaCompra(comprador1, 'sap-27615').set(compraDemo('sap-27615', { lineas: [] })));
    });

    await prueba('C11. Una compra con más de 400 líneas se rechaza', async () => {
        await sembrarFase4();
        const muchasLineas = Array.from({ length: 401 }, (_, i) => ({ productoId: 'P' + i, cantidadInventario: 1, costoUnitario: 1, importe: 1 }));
        await assertFails(rutaCompra(comprador1, 'sap-27615').set(compraDemo('sap-27615', { lineas: muchasLineas })));
    });

    await prueba('C12. contadores/compras exige el permiso, no cualquier autenticado', async () => {
        await sembrarFase4();
        await assertFails(bt1.doc('contadores/compras').set({ ultimoNumero: 1 }));
        await assertSucceeds(comprador1.doc('contadores/compras').set({ ultimoNumero: 1 }));
    });

    await prueba('C13. costos/ultimos se escribe con purchases.import', async () => {
        await sembrarFase4();
        await assertSucceeds(comprador1.doc('costos/ultimos').set({ productos: { '1180015': { costo: 661.33 } } }));
    });

    await prueba('C14. Las garantías de FASE 3 siguen en pie tras estos cambios', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaInicial(admin1, '2026-09-14').set(inicialDemo('2026-09-14', 'inv-cerrado', 100)));
        await assertFails(rutaInicial(admin1, '2026-09-14').update({ totalProductos: 99 }));
        await assertSucceeds(rutaInventario(admin1, 'inv-cerrado').update({
            estado: 'CONTABILIZADO', contabilizadoEn: Date.now(),
            contabilizadoPor: 'admin1', semanaDestino: '2026-09-14'
        }));
        await assertFails(rutaInventario(admin1, 'inv-cerrado').update({ estado: 'CERRADO' }));
    });

    // ══════════════════════════════════════════════════════════════════
    //  v5.27 — CANCELAR una compra (solo admin) y REINGRESAR una cancelada
    //  ────────────────────────────────────────────────────────────────
    //  Decisión de Eduardo (12-oct-2026): marcar, no borrar. El batch real
    //  de cancelarCompra() (js/88) es: update de la compra + delete de sus
    //  asientos. Sin el emulador en el entorno de desarrollo de Claude,
    //  estas pruebas son la verificación pendiente de las reglas nuevas.
    // ══════════════════════════════════════════════════════════════════

    const cambiosCancelar = (uid, extra) => Object.assign({
        cancelada: true, canceladaEn: Date.now(), canceladaPor: uid,
        canceladaPorNombre: 'Eduardo', motivoCancelacion: 'Se importó con la fecha equivocada'
    }, extra || {});

    async function sembrarCompraActiva() {
        await sembrarFase4(async (db) => {
            await rutaCompra(db, 'sap-27615').set(compraDemo('sap-27615'));
            await rutaMovimiento(db, 'compra_sap-27615_1180015').set(movimientoDemo('compra_sap-27615_1180015', 'sap-27615'));
        });
    }

    await prueba('C15. ★ El admin cancela: update de la compra + delete de su asiento en un batch', async () => {
        await sembrarCompraActiva();
        const b = admin1.batch();
        b.update(rutaCompra(admin1, 'sap-27615'), cambiosCancelar('admin1'));
        b.delete(rutaMovimiento(admin1, 'compra_sap-27615_1180015'));
        await assertSucceeds(b.commit());
    });

    await prueba('C16. ★ Quien tiene permisos de compras pero NO es admin no puede cancelar', async () => {
        await sembrarCompraActiva();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('usuarios/comprador1').set({
                uid: 'comprador1', role: 'BARTENDER',
                permissionOverrides: { 'purchases.read': 'allow', 'purchases.create': 'allow',
                                       'purchases.import': 'allow', 'purchases.delete': 'allow' }
            });
        });
        await assertFails(rutaCompra(comprador1, 'sap-27615').update(cambiosCancelar('comprador1')));
    });

    await prueba('C17. Cancelar no puede reescribir otros campos (importe, líneas, fechas)', async () => {
        await sembrarCompraActiva();
        await assertFails(rutaCompra(admin1, 'sap-27615').update(cambiosCancelar('admin1', { importe: 1 })));
        await assertFails(rutaCompra(admin1, 'sap-27615').update(cambiosCancelar('admin1', { fecha: '2026-01-01' })));
    });

    await prueba('C18. Cancelar exige motivo (5-200) y canceladaPor = quien cancela', async () => {
        await sembrarCompraActiva();
        await assertFails(rutaCompra(admin1, 'sap-27615').update(cambiosCancelar('admin1', { motivoCancelacion: 'no' })));
        await assertFails(rutaCompra(admin1, 'sap-27615').update(cambiosCancelar('otra-persona')));
    });

    await prueba('C19. ★ Un asiento de una compra ACTIVA no se puede borrar (ni siquiera el admin)', async () => {
        await sembrarCompraActiva();
        await assertFails(rutaMovimiento(admin1, 'compra_sap-27615_1180015').delete());
    });

    await prueba('C20. ★ Reingresar: una cancelada se sobrescribe con la versión nueva (con su rastro)', async () => {
        await sembrarFase4(async (db) => {
            await rutaCompra(db, 'sap-27615').set(compraDemo('sap-27615', cambiosCancelar('admin1')));
        });
        await assertSucceeds(rutaCompra(comprador1, 'sap-27615').set(compraDemo('sap-27615', {
            cancelada: false, fechaIngreso: '2026-09-20',
            cancelaciones: [{ canceladaEn: 1, canceladaPor: 'admin1', motivo: 'Se importó con la fecha equivocada' }]
        })));
    });

    await prueba('C21. Reingresar sin el rastro de la cancelación se rechaza; y una ACTIVA no se sobrescribe', async () => {
        await sembrarFase4(async (db) => {
            await rutaCompra(db, 'sap-27615').set(compraDemo('sap-27615', cambiosCancelar('admin1')));
            await rutaCompra(db, 'sap-27620').set(compraDemo('sap-27620'));
        });
        await assertFails(rutaCompra(comprador1, 'sap-27615').set(compraDemo('sap-27615', { cancelada: false })));
        await assertFails(rutaCompra(comprador1, 'sap-27620').set(compraDemo('sap-27620', {
            cancelada: false, cancelaciones: [{ canceladaEn: 1 }]
        })));
    });

    await prueba('C22. fechaIngreso: si viene, debe ser AAAA-MM-DD', async () => {
        await sembrarFase4();
        await assertFails(rutaCompra(comprador1, 'sap-27615').set(compraDemo('sap-27615', { fechaIngreso: '20/09/2026' })));
        await assertSucceeds(rutaCompra(comprador1, 'sap-27615').set(compraDemo('sap-27615', { fechaIngreso: '2026-09-20' })));
    });

    // ══════════════════════════════════════════════════════════════════
    //  FASE 5 (5B) — CONTEO DE AUDITORÍA HUÉRFANO
    //  ────────────────────────────────────────────────────────────────
    //  Mismo patrón de inmutabilidad que 'compras': id determinista
    //  (uid + '_' + sessionId) + create sin update ni delete. La lectura
    //  está gateada por inventory.reopenArea, no por ser el propio dueño.
    // ══════════════════════════════════════════════════════════════════

    const rutaHuerfano = (db, huerfanoId) =>
        db.doc('inventarioApp/barra-principal/conteosAuditoriaHuerfanos/' + huerfanoId);
    const huerfanoDemo = (overrides) => Object.assign({
        uid: 'bartender1', sessionId: '1788115846917',
        conteo: { almacen: { PRD001: { enteras: 3, abiertas: [] } } },
        status: { almacen: 'completada', barra1: 'pendiente', barra2: 'pendiente' },
        finalizadas: { almacen: { finalizadoEn: Date.now(), finalizadoPor: 'bartender1' } },
        capturadoEn: Date.now()
    }, overrides || {});

    async function sembrarFase5(extra) {
        await sembrarFase2(async (db) => {
            // Un usuario con permiso de reabrir área, delegado igual que
            // C1 delegó purchases.* a un bartender normal.
            await db.doc('usuarios/reabridor1').set({
                uid: 'reabridor1', role: 'BARTENDER',
                permissionOverrides: { 'inventory.reopenArea': 'allow' }
            });
            if (extra) await extra(db);
        });
    }
    const reabridor1 = testEnv.authenticatedContext('reabridor1').firestore();

    await prueba('H1. Un usuario puede archivar su propio conteo huérfano', async () => {
        await sembrarFase5();
        await assertSucceeds(rutaHuerfano(bt1, 'bartender1_1788115846917').set(huerfanoDemo()));
    });

    await prueba('H2. Un usuario NO puede archivar un conteo huérfano a nombre de OTRO uid', async () => {
        await sembrarFase5();
        await assertFails(rutaHuerfano(bt1, 'bartender2_1788115846917')
            .set(huerfanoDemo({ uid: 'bartender2' })));
    });

    await prueba('H3. El id del documento debe coincidir exactamente con uid_sessionId del payload', async () => {
        await sembrarFase5();
        await assertFails(rutaHuerfano(bt1, 'bartender1_otraSesion')
            .set(huerfanoDemo({ sessionId: '1788115846917' })));
    });

    await prueba('H4. ★ Ni siquiera el propio dueño puede update ni delete sobre un huérfano ya creado', async () => {
        await sembrarFase5();
        await assertSucceeds(rutaHuerfano(bt1, 'bartender1_1788115846917').set(huerfanoDemo()));
        await assertFails(rutaHuerfano(bt1, 'bartender1_1788115846917').update({ sessionId: 'otro' }));
        await assertFails(rutaHuerfano(bt1, 'bartender1_1788115846917').delete());
    });

    await prueba('H5. Leer conteosAuditoriaHuerfanos exige inventory.reopenArea', async () => {
        await sembrarFase5();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await rutaHuerfano(ctx.firestore(), 'bartender1_1788115846917').set(huerfanoDemo());
        });
        await assertFails(rutaHuerfano(bt1, 'bartender1_1788115846917').get());
        await assertSucceeds(rutaHuerfano(reabridor1, 'bartender1_1788115846917').get());
        await assertSucceeds(rutaHuerfano(admin1, 'bartender1_1788115846917').get());
    });

    await prueba('H6. Falta un campo requerido (sessionId no string o capturadoEn no number) se rechaza', async () => {
        await sembrarFase5();
        await assertFails(rutaHuerfano(bt1, 'bartender1_1788115846917')
            .set(huerfanoDemo({ sessionId: 1788115846917 })));
        await assertFails(rutaHuerfano(bt1, 'bartender1_1788115846917')
            .set(huerfanoDemo({ capturadoEn: '' + Date.now() })));
    });

    // ══════════════════════════════════════════════════════════════════
    //  FASE 7 — SEGURIDAD: chunks, ajustes, conflictos, cambios
    // ══════════════════════════════════════════════════════════════════
    const R7 = 'inventarioApp/barra-principal';
    const chunk = (i, total, extra) => Object.assign(
        { items: [{ id: 'PED-' + i }], chunkIndex: i, totalChunks: total, _updatedAt: Date.now() }, extra || {});
    async function sembrarFase7() {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('usuarios/baja1').set({ uid: 'baja1', role: 'BARTENDER', status: 'inactivo' });
        });
    }
    const baja1 = testEnv.authenticatedContext('baja1').firestore();

    await prueba('F7-1. Un bartender escribe un fragmento con la forma real de _writeChunkedSubcollection', async () => {
        await sembrarFase7();
        await assertSucceeds(bt1.doc(R7 + '/ordersChunks/chunk_0').set(chunk(0, 2)));
        await assertSucceeds(bt1.doc(R7 + '/inventoriesChunks/chunk_1').set(chunk(1, 2)));
        await assertSucceeds(bt1.doc(R7 + '/ordersChunks/chunk_0').set(chunk(0, 1)));   // sobrescribir = update
    });

    await prueba('F7-2. ★ Un bartender YA NO puede borrar fragmentos; el admin sí', async () => {
        await sembrarFase7();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc(R7 + '/ordersChunks/chunk_3').set(chunk(3, 4));
            await ctx.firestore().doc(R7 + '/inventoriesChunks/chunk_3').set(chunk(3, 4));
        });
        await assertFails(bt1.doc(R7 + '/ordersChunks/chunk_3').delete());
        await assertFails(bt1.doc(R7 + '/inventoriesChunks/chunk_3').delete());
        await assertSucceeds(admin1.doc(R7 + '/ordersChunks/chunk_3').delete());
    });

    await prueba('F7-3. Fragmentos con forma inválida se rechazan (id, índice, campos, tamaño)', async () => {
        await sembrarFase7();
        await assertFails(bt1.doc(R7 + '/ordersChunks/hack').set(chunk(0, 1)));
        await assertFails(bt1.doc(R7 + '/ordersChunks/chunk_1').set(chunk(0, 2)));            // id ≠ índice
        await assertFails(bt1.doc(R7 + '/ordersChunks/chunk_2').set(chunk(2, 2)));            // índice ≥ total
        await assertFails(bt1.doc(R7 + '/ordersChunks/chunk_0').set(chunk(0, 1, { extra: 1 })));
        await assertFails(bt1.doc(R7 + '/ordersChunks/chunk_0').set(
            chunk(0, 1, { items: Array.from({ length: 81 }, (_, k) => ({ id: 'x' + k })) })));
        await assertFails(bt1.doc(R7 + '/ordersChunks/chunk_0').set({ items: [], chunkIndex: 0, totalChunks: 1 }));
    });

    await prueba('F7-4. ★ Una cuenta dada de baja ya no escribe fragmentos ni conflictos ni ajustes', async () => {
        await sembrarFase7();
        await assertFails(baja1.doc(R7 + '/ordersChunks/chunk_0').set(chunk(0, 1)));
        await assertFails(baja1.doc(R7 + '/conflictos/cX').set({ tipo: 'version_mismatch', ts: Date.now() }));
        await assertFails(baja1.collection('ajustes').doc('AbCdEfGhIjKlMnOpQrSt').set({
            productoId: 'P1', productoNombre: 'X', motivo: 'm', cantidadSugerida: 1,
            solicitanteUid: 'baja1', estado: 'pendiente', creadoEn: Date.now() }));
    });

    const ajuste = (extra) => Object.assign({ productoId: 'PRD-001', productoNombre: 'DON JULIO 70',
        motivo: 'Botella rota', cantidadSugerida: 3, solicitanteUid: 'bartender1',
        estado: 'pendiente', creadoEn: Date.now() }, extra || {});
    const AUTO_ID = 'AbCdEfGhIjKlMnOpQrSt';

    await prueba('F7-5. Un bartender crea un ajuste con la forma real de solicitarAjuste()', async () => {
        await sembrarFase7();
        await assertSucceeds(bt1.collection('ajustes').add(ajuste()));
        await assertSucceeds(bt1.collection('ajustes').add(ajuste({ cantidadSugerida: null })));
        await assertSucceeds(bt1.collection('ajustes').add(ajuste({ cantidadSugerida: 0 })));
    });

    await prueba('F7-6. ★ Ajustes maliciosos se rechazan (XSS en cantidad, autoría, estado, id, tamaño)', async () => {
        await sembrarFase7();
        const a = bt1.collection('ajustes');
        await assertFails(a.doc(AUTO_ID).set(ajuste({ cantidadSugerida: '<img src=x onerror=alert(1)>' })));
        await assertFails(a.doc(AUTO_ID).set(ajuste({ solicitanteUid: 'bartender2' })));
        await assertFails(a.doc(AUTO_ID).set(ajuste({ estado: 'aprobado' })));
        await assertFails(a.doc("x');alert(1);-AAAAAAAA").set(ajuste()));    // id que rompería el onclick
        await assertFails(a.doc(AUTO_ID).set(ajuste({ motivo: 'x'.repeat(501) })));
        await assertFails(a.doc(AUTO_ID).set(ajuste({ motivo: '' })));
        await assertFails(a.doc(AUTO_ID).set(ajuste({ campoExtra: true })));
    });

    await prueba('F7-7. Resolver un ajuste: solo el admin y solo los campos de resolución', async () => {
        await sembrarFase7();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('ajustes/' + AUTO_ID).set(ajuste());
        });
        await assertFails(bt1.doc('ajustes/' + AUTO_ID).update({ estado: 'aprobado', resolvidoEn: Date.now(), resolvidoPor: 'bartender1' }));
        await assertFails(admin1.doc('ajustes/' + AUTO_ID).update({ estado: 'aprobado', motivo: 'otro' }));
        await assertFails(admin1.doc('ajustes/' + AUTO_ID).update({ estado: 'cualquiera' }));
        await assertSucceeds(admin1.doc('ajustes/' + AUTO_ID).update({ estado: 'aprobado', resolvidoEn: Date.now(), resolvidoPor: 'admin1' }));
    });

    await prueba('F7-8. ★ Un conflicto registrado ya no se puede reescribir, ni por quien lo creó', async () => {
        await sembrarFase7();
        await assertSucceeds(bt1.doc(R7 + '/conflictos/conf_1').set({ prodName: 'X', area: 'barra1', ts: Date.now() }));
        await assertFails(bt1.doc(R7 + '/conflictos/conf_1').set({ prodName: 'X', area: 'barra1', ts: 0 }));
        await assertFails(bt2.doc(R7 + '/conflictos/conf_1').update({ valorNube: 0 }));
    });

    await prueba('F7-9. ★ Un evento de la cola no se puede crear a nombre de otro', async () => {
        await sembrarFase7();
        await assertFails(bt1.doc(R7 + '/cambios/ev1').set({ tipo: 'inventario', uid: 'bartender2' }));
        await assertSucceeds(bt1.doc(R7 + '/cambios/ev2').set({ tipo: 'inventario', uid: 'bartender1' }));
        await assertSucceeds(bt1.doc(R7 + '/cambios/ev3').set({ tipo: 'inventario', uid: null }));
        await assertSucceeds(bt1.doc(R7 + '/cambios/ev4').set({ tipo: 'inventario' }));
    });

    // ══════════════════════════════════════════════════════════════════
    //  RECONTEO — registro de reconteo (solo admin, solo inventario abierto)
    // ══════════════════════════════════════════════════════════════════
    const RC = 'inventarioApp/barra-principal/reconteos/';
    const reconteo = (extra) => Object.assign({
        inventoryId: 'inv-activo', inventarioNumero: 101, estado: 'abierto', ronda: 1,
        recontadoPor: 'Eduardo', creadoPorUid: 'admin1', creadoPorEmail: 'a@x.mx',
        creadoEn: 1000, actualizadoEn: 1000, finalizadoEn: null, finalizadoPorUid: null,
        rondas: [], orden: ['P1'],
        items: { P1: { nombre: 'GOLOS', unidad: 'KGS', agregadoEn: 1000, areas: {} } }
    }, extra || {});
    async function sembrarReconteo(extra) {
        await reiniciarConDatosBase();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('usuarios/adminBaja').set({ uid: 'adminBaja', role: 'ADMIN', status: 'inactivo' });
            if (extra) await ctx.firestore().doc(RC + 'rc1').set(reconteo(extra));
        });
    }
    const adminBaja = testEnv.authenticatedContext('adminBaja').firestore();

    await prueba('RC-1. El admin crea un reconteo abierto; un bartender ni lo crea ni lo lee', async () => {
        await sembrarReconteo();
        await assertSucceeds(admin1.doc(RC + 'rc1').set(reconteo()));
        await assertSucceeds(admin1.doc(RC + 'rc1').get());
        await assertFails(bt1.doc(RC + 'rc2').set(reconteo({ creadoPorUid: 'bartender1' })));
        await assertFails(bt1.doc(RC + 'rc1').get());
    });

    await prueba('RC-2. ★ No se crea sobre un inventario CERRADO ni con forma inválida', async () => {
        await sembrarReconteo();
        await assertFails(admin1.doc(RC + 'x1').set(reconteo({ inventoryId: 'inv-cerrado' })));
        await assertFails(admin1.doc(RC + 'x2').set(reconteo({ inventoryId: 'no-existe' })));
        await assertFails(admin1.doc(RC + 'x3').set(reconteo({ creadoPorUid: 'otro' })));
        await assertFails(admin1.doc(RC + 'x4').set(reconteo({ estado: 'finalizado', finalizadoEn: 1, finalizadoPorUid: 'admin1' })));
        await assertFails(admin1.doc(RC + 'x5').set(reconteo({ ronda: 2 })));
        await assertFails(admin1.doc(RC + 'x6').set(reconteo({ campoExtra: 1 })));
        await assertFails(admin1.doc(RC + 'x7').set(reconteo({ recontadoPor: 'n'.repeat(61) })));
        await assertFails(adminBaja.doc(RC + 'x8').set(reconteo({ creadoPorUid: 'adminBaja' })));
    });

    await prueba('RC-3. Finalizar: exige fecha, autor y nombre; creador, fecha e inventario no se reescriben', async () => {
        await sembrarReconteo({});
        const fin = { estado: 'finalizado', finalizadoEn: 2000, finalizadoPorUid: 'admin1', actualizadoEn: 2000,
                      rondas: [{ ronda: 1, recontadoPor: 'Eduardo', uid: 'admin1', finalizadoEn: 2000, productos: 1, correcciones: 1 }] };
        await assertFails(admin1.doc(RC + 'rc1').set(reconteo({ estado: 'finalizado' })));
        await assertFails(admin1.doc(RC + 'rc1').set(reconteo(Object.assign({}, fin, { recontadoPor: '' }))));
        await assertFails(admin1.doc(RC + 'rc1').set(reconteo(Object.assign({}, fin, { creadoPorUid: 'otro' }))));
        await assertFails(admin1.doc(RC + 'rc1').set(reconteo(Object.assign({}, fin, { creadoEn: 5 }))));
        await assertFails(admin1.doc(RC + 'rc1').set(reconteo(Object.assign({}, fin, { inventoryId: 'inv-cerrado' }))));
        await assertSucceeds(admin1.doc(RC + 'rc1').set(reconteo(fin)));
    });

    await prueba('RC-4. Reabrir para una segunda ronda; la ronda no puede retroceder', async () => {
        await sembrarReconteo({ estado: 'finalizado', finalizadoEn: 2000, finalizadoPorUid: 'admin1', ronda: 1 });
        await assertSucceeds(admin1.doc(RC + 'rc1').set(reconteo({ ronda: 2, actualizadoEn: 3000 })));
        await assertFails(admin1.doc(RC + 'rc1').set(reconteo({ ronda: 1, actualizadoEn: 4000 })));
    });

    await prueba('RC-5. ★ Cerrado el inventario, el registro queda congelado (se lee, no se escribe)', async () => {
        await sembrarReconteo({});
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('inventarioApp/barra-principal/inventories/inv-activo').update({ estado: 'CERRADO' });
        });
        await assertSucceeds(admin1.doc(RC + 'rc1').get());
        await assertFails(admin1.doc(RC + 'rc1').set(reconteo({ actualizadoEn: 9000 })));
        await assertFails(admin1.doc(RC + 'rc1').set(reconteo({ estado: 'descartado', actualizadoEn: 9000 })));
    });

    await prueba('RC-6. Nunca se borra; un reconteo descartado ya no se modifica', async () => {
        await sembrarReconteo({});
        await assertFails(admin1.doc(RC + 'rc1').delete());
        await assertSucceeds(admin1.doc(RC + 'rc1').set(reconteo({ estado: 'descartado', actualizadoEn: 2000 })));
        await assertFails(admin1.doc(RC + 'rc1').set(reconteo({ estado: 'abierto', actualizadoEn: 3000 })));
        await assertFails(admin1.doc(RC + 'rc1').delete());
    });

    // ══════════════════════════════════════════════════════════════════
    //  RECETARIO-1 (27/09/2026) — recetario/{docId}
    //  ────────────────────────────────────────────────────────────────
    //  Mismo patrón de "documento único" que catalogo/productos (ver P5),
    //  pero con una asimetría deliberada: la LECTURA no exige recipe.read
    //  (decisión del propietario: "admin edita, todos consultan"), solo
    //  estar autenticado — igual que catalogo NO exige catalog.read para
    //  leer. La ESCRITURA sí exige recipe.edit explícito, sin excepción.
    //  La matriz genérica rol × permiso × override para recipe.edit ya
    //  queda cubierta por P21/P21b (paridad, extraída mecánicamente del
    //  catálogo real de permisos); esto prueba el match del documento.
    // ══════════════════════════════════════════════════════════════════
    const rutaRecetario = (db) => db.doc('recetario/recetas');

    await prueba('REC-1. Cualquier autenticado puede LEER recetario/recetas, aunque no tenga recipe.read', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaRecetario(bt1).get());
        await assertSucceeds(rutaRecetario(subjefe1).get());
    });

    await prueba('REC-2. Sin recipe.edit no se puede escribir recetario/recetas DIRECTAMENTE', async () => {
        await sembrarFase2();
        await assertFails(rutaRecetario(bt1).set({ recetas: [], version: Date.now() }));
        await assertFails(rutaRecetario(subjefe1).set({ recetas: [], version: Date.now() }));
        await assertSucceeds(rutaRecetario(admin1).set({ recetas: [], version: Date.now() }));
    });

    await prueba('REC-3. Un override "allow" de recipe.edit concede la escritura real', async () => {
        await sembrarFase2(async (db) => {
            await db.doc('usuarios/bartender1').set({
                uid: 'bartender1', role: 'BARTENDER',
                permissionOverrides: { 'recipe.edit': 'allow' }
            });
        });
        await assertSucceeds(rutaRecetario(bt1).set({ recetas: [], version: Date.now() }));
    });

    await prueba('REC-4. Sin autenticación no se puede ni leer ni escribir recetario/recetas', async () => {
        await sembrarFase2();
        const anonimo = testEnv.unauthenticatedContext().firestore();
        await assertFails(rutaRecetario(anonimo).get());
        await assertFails(rutaRecetario(anonimo).set({ recetas: [], version: Date.now() }));
    });

    // ══════════════════════════════════════════════════════════════════════
    //  FASE 10 / 10B — VENTAS DEL POS, un documento por PERIODO
    //  (inventarioApp/{docId}/ventas/{fechaInicio}_{fechaFin}). Desde 10B
    //  una fecha cargada no se vuelve a subir: create sí, update/delete no.
    // ══════════════════════════════════════════════════════════════════════
    const idPeriodo = (ini, fin) => ini + '_' + fin;
    const rutaVentas = (db, id) => db.doc('inventarioApp/barra-principal/ventas/' + (id || idPeriodo('2026-09-21', '2026-09-27')));
    const ventasValidas = (ini, fin, semana) => ({
        semanaId: semana || '2026-09-21',
        fechaInicio: ini || '2026-09-21', fechaFin: fin || ini || '2026-09-27',
        lineas: [{ sku: 'PVB1000001', nombre: '1800 ANEJO BOTELLA', tipo: 'Bebidas', cantidad: 3, ventaNeta: 100 }],
        totalSkus: 1, totalUnidades: 3, origen: 'excel', archivo: 'Ventas_27-09-2026.xlsx',
        importadoPor: 'admin1', importadoEn: Date.now()
    });

    await prueba('VEN-1. Sin sales.read NO se pueden leer las ventas (información comercial, como compras)', async () => {
        await sembrarFase2();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('inventarioApp/barra-principal/ventas/' + idPeriodo('2026-09-21', '2026-09-27')).set(ventasValidas());
        });
        await assertFails(rutaVentas(bt1).get());
        await assertFails(rutaVentas(subjefe1).get());
        await assertSucceeds(rutaVentas(admin1).get());
    });

    await prueba('VEN-2. Sin sales.import NO se pueden escribir ventas', async () => {
        await sembrarFase2();
        await assertFails(rutaVentas(bt1).set(ventasValidas()));
        await assertFails(rutaVentas(subjefe1).set(ventasValidas()));
        await assertSucceeds(rutaVentas(admin1).set(ventasValidas()));
    });

    await prueba('VEN-3. ★ 10B: un periodo ya cargado NO se vuelve a subir (update denegado, ni por el admin)', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaVentas(admin1).set(ventasValidas()));
        const otraVez = ventasValidas();
        otraVez.lineas = [{ sku: 'PVB1000001', nombre: '1800 ANEJO BOTELLA', tipo: 'Bebidas', cantidad: 9, ventaNeta: 300 }];
        await assertFails(rutaVentas(admin1).set(otraVez));
        await assertFails(rutaVentas(admin1).update({ totalUnidades: 9 }));
    });

    await prueba('VEN-4. ★ Un periodo de ventas de varios días (o de un día VIEJO) NUNCA se borra', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaVentas(admin1).set(ventasValidas()));
        await assertFails(rutaVentas(admin1).delete());   // 21–27 sep: varios días y fuera de la semana en curso
    });

    await prueba('VEN-5. El id debe ser inicio_fin, fechas bien formadas, inicio ≤ fin, y la lista tiene tope', async () => {
        await sembrarFase2();
        // id que no coincide con las fechas del documento
        await assertFails(rutaVentas(admin1, idPeriodo('2026-09-21', '2026-09-27')).set(ventasValidas('2026-09-21', '2026-09-26')));
        // fin antes que inicio
        await assertFails(rutaVentas(admin1, idPeriodo('2026-09-25', '2026-09-23')).set(ventasValidas('2026-09-25', '2026-09-23')));
        // fecha mal formada
        await assertFails(rutaVentas(admin1, idPeriodo('2026-9-21', '2026-9-21')).set(ventasValidas('2026-9-21', '2026-9-21')));
        // sin fechas (la forma anterior a 10B) ya no se puede crear
        const legado = ventasValidas(); delete legado.fechaInicio; delete legado.fechaFin;
        await assertFails(rutaVentas(admin1, '2026-09-21').set(legado));
        const enorme = ventasValidas();
        enorme.lineas = Array.from({ length: 3001 }, (_, i) => ({ sku: 'S' + i, cantidad: 1 }));
        await assertFails(rutaVentas(admin1).set(enorme));
    });

    await prueba('VEN-6. Un override "allow" de sales.read concede la lectura real a un bartender', async () => {
        await sembrarFase2(async (db) => {
            await db.doc('usuarios/bartender1').set({
                uid: 'bartender1', role: 'BARTENDER',
                permissionOverrides: { 'sales.read': 'allow' }
            });
            await db.doc('inventarioApp/barra-principal/ventas/' + idPeriodo('2026-09-21', '2026-09-27')).set(ventasValidas());
        });
        await assertSucceeds(rutaVentas(bt1).get());
        await assertFails(rutaVentas(bt1, idPeriodo('2026-09-14', '2026-09-14')).set(ventasValidas('2026-09-14', '2026-09-14', '2026-09-14')));   // leer no es escribir
    });

    await prueba('VEN-7. Sin autenticación no se puede ni leer ni escribir ventas', async () => {
        await sembrarFase2();
        const anonimo = testEnv.unauthenticatedContext().firestore();
        await assertFails(rutaVentas(anonimo).get());
        await assertFails(rutaVentas(anonimo).set(ventasValidas()));
    });

    await prueba('VEN-8. ★ 10B: un solo día (inicio = fin) y varios periodos distintos en la misma semana', async () => {
        await sembrarFase2();
        await assertSucceeds(rutaVentas(admin1, idPeriodo('2026-09-23', '2026-09-23')).set(ventasValidas('2026-09-23', '2026-09-23')));
        await assertSucceeds(rutaVentas(admin1, idPeriodo('2026-09-21', '2026-09-22')).set(ventasValidas('2026-09-21', '2026-09-22')));
        await assertSucceeds(rutaVentas(admin1, idPeriodo('2026-09-27', '2026-09-27')).set(ventasValidas('2026-09-27', '2026-09-27')));
        // el mismo día otra vez: rechazado por el servidor
        await assertFails(rutaVentas(admin1, idPeriodo('2026-09-23', '2026-09-23')).set(ventasValidas('2026-09-23', '2026-09-23')));
    });

    await prueba('VEN-9. ★ 10B: el servidor no acepta un periodo que se salga de su semana', async () => {
        await sembrarFase2();
        // Sábado 26 → martes 29: cruza al lunes 28
        await assertFails(rutaVentas(admin1, idPeriodo('2026-09-26', '2026-09-29')).set(ventasValidas('2026-09-26', '2026-09-29', '2026-09-21')));
        // semanaId posterior al inicio
        await assertFails(rutaVentas(admin1, idPeriodo('2026-09-21', '2026-09-21')).set(ventasValidas('2026-09-21', '2026-09-21', '2026-09-28')));
        // domingo 27 sí es de la semana del 21 (día 6)
        await assertSucceeds(rutaVentas(admin1, idPeriodo('2026-09-26', '2026-09-27')).set(ventasValidas('2026-09-26', '2026-09-27', '2026-09-21')));
    });

    await prueba('VEN-10. Un documento semanal anterior a 10B se sigue leyendo, pero ya no se reescribe', async () => {
        await sembrarFase2(async (db) => {
            const legado = ventasValidas(); delete legado.fechaInicio; delete legado.fechaFin;
            await db.doc('inventarioApp/barra-principal/ventas/2026-09-14').set(Object.assign(legado, { semanaId: '2026-09-14' }));
        });
        await assertSucceeds(rutaVentas(admin1, '2026-09-14').get());
        await assertFails(rutaVentas(admin1, '2026-09-14').update({ totalUnidades: 1 }));
    });

    // ══════════════════════════════════════════════════════════════════
    //  v5.85 — ELIMINAR LA VENTA IMPORTADA DE UN DÍA (⋯ → Eliminar venta)
    //  El servidor exige: admin + sales.import, documento de UN día con id
    //  D_D, día de hace ≤ 8 días. NO exige (lo comprueba la app): la semana
    //  activa exacta ni que la papelera vaya en el mismo batch. (v5.88: ya no se exige contabilizar.)
    //  Fechas RELATIVAS a hoy: la regla usa request.time (reloj real).
    // ══════════════════════════════════════════════════════════════════
    const _iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const _hace = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return _iso(d); };
    const _lunesDe = (iso) => { const [y, m, dd] = iso.split('-').map(Number); const d = new Date(y, m - 1, dd); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return _iso(d); };
    const ventaDia = (dia) => ventasValidas(dia, dia, _lunesDe(dia));
    const sembrarVentaDia = async (dia, extra) => {
        await sembrarFase2(async (db) => {
            await db.doc('inventarioApp/barra-principal/ventas/' + idPeriodo(dia, dia)).set(Object.assign(ventaDia(dia), extra || {}));
        });
    };
    const regVenta = (uid, extra) => Object.assign({
        origen: 'venta', grupo: 'venta_x_1', parte: 1, partes: 1, rutaOriginal: 'ventas/x',
        contenido: { lineas: [] }, resumen: {}, borradoPor: uid, borradoEn: Date.now()
    }, extra || {});

    await prueba('VEN-11. ★ v5.85: el admin con sales.import SÍ borra la venta de un solo día reciente', async () => {
        const dia = _hace(2);
        await sembrarVentaDia(dia);
        await assertSucceeds(rutaVentas(admin1, idPeriodo(dia, dia)).delete());
    });

    await prueba('VEN-12. ★ v5.85: quien no es admin NO borra la venta (ni con sales.import por override)', async () => {
        const dia = _hace(2);
        await sembrarVentaDia(dia);
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('usuarios/bartender1').set({ uid: 'bartender1', role: 'BARTENDER', permissionOverrides: { 'sales.import': 'allow', 'sales.read': 'allow' } });
        });
        await assertFails(rutaVentas(bt1, idPeriodo(dia, dia)).delete());
        await assertFails(rutaVentas(subjefe1, idPeriodo(dia, dia)).delete());
        await assertFails(rutaVentas(testEnv.unauthenticatedContext().firestore(), idPeriodo(dia, dia)).delete());
    });

    await prueba('VEN-13. ★ v5.85: un admin con la cuenta INACTIVA NO borra (y el admin activo sí)', async () => {
        const dia = _hace(2);
        await sembrarVentaDia(dia);
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('usuarios/admin2').set({ uid: 'admin2', role: 'ADMIN', status: 'inactivo' });
        });
        await assertFails(rutaVentas(admin2, idPeriodo(dia, dia)).delete());
        await assertSucceeds(rutaVentas(admin1, idPeriodo(dia, dia)).delete());
    });

    await prueba('VEN-14. ★ v5.85: NO se borra una venta de varios días, ni una anterior a 10B, ni una vieja (> 8 días)', async () => {
        const d1 = _hace(3), d2 = _hace(2);
        const mismaSemana = _lunesDe(d1) === _lunesDe(d2);
        const viejo = _hace(30);
        await sembrarFase2(async (db) => {
            const base = 'inventarioApp/barra-principal/ventas/';
            if (mismaSemana) await db.doc(base + idPeriodo(d1, d2)).set(ventasValidas(d1, d2, _lunesDe(d1)));
            const leg = ventasValidas(); delete leg.fechaInicio; delete leg.fechaFin;
            await db.doc(base + _lunesDe(d2)).set(Object.assign(leg, { semanaId: _lunesDe(d2) }));
            await db.doc(base + idPeriodo(viejo, viejo)).set(ventaDia(viejo));
        });
        if (mismaSemana) await assertFails(rutaVentas(admin1, idPeriodo(d1, d2)).delete());
        await assertFails(rutaVentas(admin1, _lunesDe(d2)).delete());           // legado: id = semana, sin fechas
        await assertFails(rutaVentas(admin1, idPeriodo(viejo, viejo)).delete()); // un día, pero de hace 30 días
    });

    await prueba('VEN-15. v5.85: borrar sigue sin permitir modificar (update denegado) y el borrado exige el id D_D', async () => {
        const dia = _hace(2);
        await sembrarVentaDia(dia);
        await assertFails(rutaVentas(admin1, idPeriodo(dia, dia)).update({ totalUnidades: 1 }));
        // documento de un día cuyo id NO es D_D (id alterado): el servidor no lo borra
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc('inventarioApp/barra-principal/ventas/' + dia + '_raro').set(ventaDia(dia));
        });
        await assertFails(rutaVentas(admin1, dia + '_raro').delete());
    });

    await prueba('VEN-16. ★ v5.85: la papelera acepta origen "venta" SOLO de un admin activo', async () => {
        await sembrarFase2(async (db) => {
            await db.doc('usuarios/bartender1').set({ uid: 'bartender1', role: 'BARTENDER', permissionOverrides: { 'sales.import': 'allow' } });
            await db.doc('usuarios/admin2').set({ uid: 'admin2', role: 'ADMIN', status: 'inactivo' });
        });
        const pap = (db, id) => db.doc('inventarioApp/barra-principal/papelera/' + id);
        await assertSucceeds(pap(admin1, 'venta_a').set(regVenta('admin1')));
        await assertFails(pap(bt1, 'venta_b').set(regVenta('bartender1')));          // no admin
        await assertFails(pap(admin2, 'venta_c').set(regVenta('admin2')));           // admin con cuenta inactiva
        await assertFails(pap(admin1, 'venta_d').set(regVenta('bartender1')));       // borradoPor ajeno
        await assertFails(pap(admin1, 'venta_e').set(regVenta('admin1', { borradoEn: Date.now() - 3600000 }))); // hora inventada
        await assertFails(pap(admin1, 'venta_f').set(regVenta('admin1', { origen: 'otra' })));
    });

    // ══════════════════════════════════════════════════════════════════
    //  v5.68 — QUIEN PUEDE VER TODOS LOS CONTEOS (inventory.viewAll) LOS
    //  LEE EN VIVO. Antes userAuditoria/{uid} solo se dejaba leer por su
    //  dueño o un admin: un Subjefe con viewAll abría Físico vs Sistema en
    //  el teléfono y no veía los conteos de los demás (números distintos a
    //  la PC del admin). Se abre SOLO la lectura, con el mismo permiso que
    //  ya protege conteoMultiUsuario y conteoAreas. Escribir no cambia.
    // ══════════════════════════════════════════════════════════════════
    async function sembrarViewAll(overrides) {
        await sembrarFase2(async (db) => {
            await db.doc('roles/SUBJEFE_BARRA').set({
                roleId: 'SUBJEFE_BARRA', nombre: 'Subjefe de Barra', esSistema: true,
                permissions: ['inventory.count', 'inventory.viewAll']
            });
            await db.doc('usuarios/subjefe1').set(Object.assign({ uid: 'subjefe1', role: 'SUBJEFE_BARRA' },
                overrides ? { permissionOverrides: overrides } : {}));
            await rutaAuditoria(db, 'bartender2').set({ uid: 'bartender2', sessionId: 'inv-activo', isAdmin: false,
                conteo: { 'PRD-001': { barra1: { enteras: 3, abiertas: [], _ts: 1 } } } });
        });
    }

    await prueba('VA-1. ★ Con inventory.viewAll se lee el conteo de otro usuario', async () => {
        await sembrarViewAll();
        await assertSucceeds(rutaAuditoria(subjefe1, 'bartender2').get());
    });

    await prueba('VA-2. ★ Con inventory.viewAll se escucha la colección completa (así la lee la app)', async () => {
        await sembrarViewAll();
        await assertSucceeds(subjefe1.collection('inventarioApp/barra-principal/userAuditoria').get());
    });

    await prueba('VA-3. ★ inventory.viewAll NO da escritura sobre el conteo de otro', async () => {
        await sembrarViewAll();
        await assertFails(rutaAuditoria(subjefe1, 'bartender2').set({ uid: 'bartender2', sessionId: 'inv-activo', conteo: {} }));
        await assertFails(rutaAuditoria(subjefe1, 'bartender2').delete());
    });

    await prueba('VA-4. Un override "deny" individual de inventory.viewAll quita la lectura', async () => {
        await sembrarViewAll({ 'inventory.viewAll': 'deny' });
        await assertFails(rutaAuditoria(subjefe1, 'bartender2').get());
        await assertFails(subjefe1.collection('inventarioApp/barra-principal/userAuditoria').get());
    });

    await prueba('VA-5. Sin inventory.viewAll (bartender) sigue sin poder leer la colección ajena', async () => {
        await sembrarViewAll();
        await assertFails(bt1.collection('inventarioApp/barra-principal/userAuditoria').get());
    });

    await testEnv.cleanup();

    console.log('\n── Resumen ──');
    console.log('Total de pruebas: ' + totalPruebas);
    console.log('Pasaron: ' + (totalPruebas - fallos));
    console.log('Fallaron: ' + fallos);
    console.log(fallos === 0 ? '\n✅ TODAS LAS PRUEBAS PASARON (motor real de Firestore)' : '\n❌ ' + fallos + ' prueba(s) fallaron');
    process.exit(fallos === 0 ? 0 : 1);
}

main().catch((e) => { console.error('Error fatal ejecutando la suite:', e); process.exit(1); });
