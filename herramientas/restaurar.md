# Recuperar los datos desde un respaldo

`herramientas/restaurar-firestore.js` (v5.62) devuelve a Firestore lo que guardó el respaldo semanal. Trabaja en tres pasos y **nunca borra nada**:

- Los documentos que hoy existen y no están en el respaldo se quedan como están.
- Antes de escribir saca un respaldo del destino tal como estaba, para poder deshacer.

| Paso | Qué hace | Se conecta | Escribe |
|---|---|---|---|
| **Revisar** | Comprueba la integridad, la estructura y la compatibilidad con la versión actual, y muestra qué contiene | No | No |
| **Simular** (`--simular`) | Dice, documento por documento, qué crearía, qué sobrescribiría y qué ya es igual | Sí (solo lee) | No |
| **Restaurar** (`--restaurar --modo …`) | Escribe y después vuelve a leer cada documento para comprobar que quedó idéntico | Sí | Sí, con confirmación |

**Modos de restauración:**
- `--modo faltantes`: crea solo lo que falta y no toca nada de lo que existe. Es el primero que hay que usar.
- `--modo completo`: además devuelve a la versión del respaldo los documentos que hoy son distintos.

**El registro de cada operación** queda en `restauraciones/restauracion-….json`: fecha, destino, huella del respaldo, modo, plan, documentos escritos, verificación y resultado. Ahí mismo queda `antes-de-restaurar-….json`.

## Antes de empezar (una vez)
- **Node 22 o posterior** y las dependencias del repositorio (`npm ci`).
- **gpg**, para los respaldos cifrados `.gpg`. En Windows viene con Git for Windows.
- **La contraseña `RESPALDO_PASSPHRASE`**, la de tu gestor de contraseñas. Sin ella el respaldo no se puede abrir.
- **Java 21**, solo para el ensayo en el emulador.

## 1 · Conseguir el respaldo
- **Desde GitHub:** pestaña **Actions** → **Respaldo semanal de Firestore** → la ejecución → **Artifacts** → `respaldo-firestore-N`. Se baja un `.zip`; descomprímelo en una carpeta `respaldos`.
- **Desde Google Drive** (si ya configuraste `RCLONE_CONF`): carpeta `BarInventory-respaldos`.
- **Comprueba la descarga:** el SHA-256 del `.gpg` debe coincidir con el que muestra el resumen de esa ejecución. En PowerShell: `Get-FileHash respaldos\respaldo-….json.gpg`.

Para ver los respaldos que tienes en la carpeta:
```powershell
node herramientas/restaurar-firestore.js --listar respaldos
```

## 2 · Revisar (no se conecta a nada)
```powershell
$env:RESPALDO_PASSPHRASE = Read-Host "Contraseña del respaldo"
node herramientas/restaurar-firestore.js --respaldo respaldos\respaldo-….json.gpg
```
El `.gpg` se descifra en memoria, así que el JSON en claro no se escribe en el disco.

Debe decir **«Integridad: verificada»** y **«✅ Revisión correcta»**.
- **Sale con 4:** el archivo se alteró, está incompleto o la contraseña es incorrecta. Ese respaldo no se usa.
- **Respaldos anteriores a v5.62:** salen como «sin huella» y no traen el Recetario.

## 3 · Ensayar en el emulador (obligatorio antes de tocar producción)
El emulador es una copia de Firestore que corre solo en tu PC. Lo que pase ahí no afecta a la app.
```powershell
npx firebase emulators:start --only firestore --project demo-barinventory
```
Otra ventana de PowerShell:
```powershell
$env:FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080"
$env:GOOGLE_CLOUD_PROJECT = "demo-barinventory"
node herramientas/restaurar-firestore.js --respaldo respaldos\respaldo-….json.gpg --simular
node herramientas/restaurar-firestore.js --respaldo respaldos\respaldo-….json.gpg --restaurar --modo faltantes --confirmar "RESTAURAR demo-barinventory"
```
Debe terminar en **«✅ Restauración completada y verificada»**. Con el emulador vacío, el número de documentos creados es el total del respaldo.

La prueba automática `npm run test:restaurar` hace este mismo ensayo con datos ficticios:
1. respalda;
2. daña los datos;
3. simula;
4. restaura en los dos modos;
5. borra todo y lo recupera.

## 4 · Restaurar en producción (solo en una emergencia real)
1. **Avisa** a quien esté usando la app y pide que nadie cuente ni guarde mientras restauras.
2. **Saca un respaldo fresco:** Actions → Run workflow. Así el estado actual también queda guardado.
3. **Prepara la credencial:** la clave de cuenta de servicio va en `$env:GOOGLE_APPLICATION_CREDENTIALS = "C:\ruta\clave.json"` y no se sube nunca al repositorio. Quita `FIRESTORE_EMULATOR_HOST` con `Remove-Item Env:FIRESTORE_EMULATOR_HOST`.
4. **Simula** primero:
   ```powershell
   node herramientas/restaurar-firestore.js --respaldo respaldos\respaldo-….json.gpg --simular --permitir-produccion
   ```
5. **Restaura** con el modo más pequeño que resuelva el problema:
   - `--modo faltantes`;
   - `--solo <ruta>` si basta con recuperar una parte, por ejemplo un inventario: `--solo inventarioApp/barra-principal/inventories/<id>`.
   ```powershell
   node herramientas/restaurar-firestore.js --respaldo respaldos\respaldo-….json.gpg --restaurar --modo faltantes --permitir-produccion
   ```
6. **Confirma:** la herramienta pide escribir a mano `RESTAURAR gestor-de-inventarios-76c19 <N>`. Para producción `--confirmar` no sirve, así que no se puede lanzar por accidente desde un script.
7. **Comprueba en la app:** abre Inventario, Compras, Ventas y Recetario.
8. **Si algo salió mal,** el archivo `antes-de-restaurar-….json` de la carpeta `restauraciones` es el estado previo y se restaura igual.

## Qué no hace
- **No restaura las cuentas de Firebase Auth** (correos y contraseñas). Las administra Firebase y no están en el respaldo; los perfiles y permisos (`usuarios`, `roles`) sí.
- **No borra documentos:** si hace falta borrar algo, se hace a mano y con un respaldo previo.
- **No restaura en producción un respaldo del emulador.** Tampoco uno de otro proyecto, salvo con `--permitir-otro-proyecto`.
- **Colecciones fuera de las reglas:** se omiten las que `firestore.rules` ya no declara, porque la app no las usa. Para incluirlas: `--incluir-desconocidas`.
- **Fechas:** se restauran con precisión de milisegundos, que es lo que guarda el respaldo.
