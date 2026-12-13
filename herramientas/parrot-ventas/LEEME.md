# Descarga de ventas de Parrot → BarInventory (Fase 1)

Baja el reporte de ventas de Parrot y lo deja como `ventas_<inicio>_<fin>.xlsx`, con **solo la hoja `Detalle`**. Luego lo subes tú en **Ventas → Importar**. La app lee las fechas del nombre y las **prellena**; tú las confirmas y pulsas **Procesar** (esa operación no se puede deshacer).

**Esta herramienta no escribe en Firestore ni cambia ninguna regla, permiso o colección.**

## Antes de usarla

1. **Términos de Parrot.** No se pudieron revisar desde el entorno de desarrollo. Confirma con soporte de Parrot que la automatización del portal está permitida, o pídeles acceso a su API / reportes por correo (más estable que un navegador automatizado).
2. **Instalación (una vez):** `npm install` y `npx playwright install chromium`.
3. **Configuración:** copia `config.ejemplo.json` a `config.json` y completa la URL del reporte y los selectores del portal. `config.json` está en `.gitignore`. Sin esto el script se detiene con el código 2 diciendo qué falta (nunca adivina).
4. **Credenciales:** solo por variables de entorno, nunca en archivos del repositorio:

   ```bash
   export PARROT_USUARIO='tu-usuario'
   export PARROT_PASSWORD='tu-contraseña'
   ```

   En Windows (PowerShell): `$env:PARROT_USUARIO='…'; $env:PARROT_PASSWORD='…'`.

## Uso

```bash
npm run parrot:ventas                                     # ayer
npm run parrot:ventas -- --inicio 2026-12-07 --fin 2026-12-13   # una semana lunes–domingo
npm run parrot:ventas -- --inicio 2026-12-07 --ver              # muestra el navegador (para ajustar selectores)
```

Reglas del rango (las mismas que aplica la app al importar): dentro de **una sola semana lunes–domingo**, **sin hoy ni fechas futuras**. Un día ya descargado no se vuelve a bajar (`--forzar` lo permite). El archivo queda en `herramientas/parrot-ventas/salida/` (ignorado por git).

## Códigos de salida y log

| Código | Significado |
|---|---|
| 0 | Descargado, o ya existía |
| 2 | Falta configuración/credenciales o el rango es inválido |
| 3 | Login rechazado, o Parrot pide 2FA/captcha |
| 4 | Sin ventas en ese rango (no se guarda nada) |
| 5 | No se pudo descargar |
| 6 | El Excel no trae hoja `Detalle` |

Cada corrida agrega una línea JSON a `salida/parrot-ventas.log` (fecha, rango, resultado, filas). **Nunca** incluye usuario ni contraseña.

## Datos personales

Del Excel de Parrot solo se conserva la hoja `Detalle` (ventas por SKU). `Resumen` y `Cargos` se descartan antes de guardar el archivo. El script no hace capturas de pantalla.

## Pruebas

`npm run test:parrot` (lógica + flujo completo contra un portal **simulado**, sin red ni credenciales reales) y `npm run test:parrotnav` (la app real prellena las fechas).
