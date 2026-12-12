# MX-Returns: escáner de retornos

App web para teléfono/PDA con la que la bodega registra los retornos que entregan las paqueterías. Todo se guarda en la hoja de Google "Escaneo de Retornos".

- **Pantalla:** `apps-script/Index.html`. Se publica en GitHub Pages (`index.html` de la raíz), donde el teléfono puede usar la cámara en vivo.
- **Servidor:** el proyecto de Apps Script "Escaneo Retornos — Eyoyo" (`apps-script/*.gs`). La pantalla le habla por `doPost` con un código de acceso.

El plan de trabajo está en [`docs/BLOQUES.md`](docs/BLOQUES.md) y las reglas del proyecto en [`CLAUDE.md`](CLAUDE.md).

## Comandos

| Comando | Qué hace |
|---|---|
| `npm test` | Pruebas del servidor sobre una hoja simulada. No requiere instalar nada (Node 20 o superior). |
| `npm run demo` | App completa en http://localhost:8123 con datos inventados. `/hoja` muestra lo guardado. |
| `npm run pagina` | Genera `index.html` (raíz) desde `apps-script/Index.html`. |
| `npm run test:pantalla` | Flujo en un teléfono simulado. Antes: `npm install` y `npx playwright install chromium`. |
| `npm run test:medicion` | Pruebas del cálculo de medidas con escenas sintéticas (sin instalar nada). |
| `npm run test:medicion-pantalla` | La app de medición en un teléfono simulado. |
| `npm run medicion:demo` | App de medición en http://localhost:8124 con dos fotos sintéticas. |
| `npm run medicion:analizar -- archivo.zip` | Vuelve a calcular en la PC las mediciones exportadas del PDA. |

## Publicar

Solo cuando Francisco lo pida. **Siempre va primero el servidor**: el servidor nuevo acepta la pantalla anterior, pero no al revés.

1. `npm test` y `npm run test:pantalla` pasan.
2. **Servidor.** Con clasp: `npx @google/clasp login` (una vez) y `npx @google/clasp push`. Sin clasp: en el proyecto de Apps Script, pegar cada archivo de `apps-script/` sobre el suyo y guardar. Si un archivo no existe en el proyecto (por ejemplo `Entregas.gs`), crearlo con **+ → Secuencia de comandos** y el mismo nombre sin `.gs`. No se agrega ninguna pestaña: los encabezados de las columnas T, U y V de Registro los escribe el script la primera vez.
3. **Solo la primera vez que se publica la foto de entregas (Bloque 6):**
   1. En Apps Script: **⚙️ Configuración del proyecto → Propiedades de la secuencia de comandos → Agregar propiedad**. Propiedad: `CARPETA_FOTOS`. Valor: el ID de la carpeta de Drive, que es la parte de su enlace después de `/folders/` y antes de `?`.
   2. En el editor, elegir la función **`configurarFotos`** y tocar **Ejecutar**. Google pide el permiso de Drive: aceptarlo. El registro de ejecución debe decir "Las fotos se guardan en la carpeta: …".
   Sin este paso la app avisa "Falta configurar la carpeta de fotos". El ID de la carpeta no se sube a este repositorio.
   La carpeta va en una **unidad compartida** del Drive del trabajo, con la cuenta dueña del script como *Administrador de contenido*. Así las fotos cuentan en el espacio de la empresa y no en el Drive personal: en una carpeta normal, aunque sea de otra cuenta, cada foto ocupa espacio de la cuenta que ejecuta el script. Para cambiar de carpeta se edita el valor de `CARPETA_FOTOS` y se vuelve a ejecutar `configurarFotos`, sin crear una versión nueva.
4. En Apps Script: **Implementar → Administrar implementaciones → ✏️ → Versión: Nueva versión → Implementar**. La URL `/exec` no cambia.
5. **Pantalla.** `npm run pagina`, hacer commit y subir la rama `app-recepcion` (GitHub Pages publica desde esa rama: subirla publica la pantalla, por eso va después del servidor). Si cambió `apps-script/Index.html`, el workflow **APK RetornosMX** compila un APK nuevo.
6. Recargar la página en los teléfonos.

## Configurar un teléfono

1. Abrir **https://fcoramirezsalda-hub.github.io/MX-Returns/** en Chrome.
2. En "Conectar con la hoja", escribir la URL de la app (Implementar → Administrar implementaciones; termina en `/exec`) y el código de acceso (función `configurarAcceso` en el editor, o `TOKEN_APP` en Propiedades del script).
3. Menú ⋮ → **Agregar a pantalla principal**.

También sirve un enlace de configuración, que se manda solo por mensaje privado:
`https://fcoramirezsalda-hub.github.io/MX-Returns/#api=<URL /exec>&k=<código>`.
La URL y el código no se guardan en este repositorio.

## App de Android (RetornosMX)

La carpeta `android-app/` hace el APK con Capacitor: lleva la misma pantalla y recibe el láser de la PDA por Broadcast.

- Compilar: GitHub → **Actions → APK RetornosMX → Run workflow**; el APK queda en *Artifacts*. En una computadora con el Android SDK: `cd android-app && npm install && npm run apk` (sale en `android/app/build/outputs/apk/debug/`).
- Instalar en la PDA: copiar el APK, abrirlo y permitir "instalar apps de origen desconocido".
- Configurar: al abrir sale "Conectar con la hoja"; leer con el láser el QR de configuración.
- Lector: en Scan Tools se puede dejar **Inputbox Mode** o usar **Broadcast** con la acción `scan.rcv.message` (la app la escucha mientras está abierta).
- Al cambiar `apps-script/Index.html` hay que volver a compilar el APK.

## Medición de paquetes (MedicionMX, prueba)

App aparte para medir paquetes con dos fotos en la estación del cuadro verde con ArUco. No toca la hoja ni la recepción. Instalación, armado de la estación y prueba de 50 paquetes: [`docs/MEDICION.md`](docs/MEDICION.md). Decisión: [`docs/adr/ADR-003-medicion-con-fotos.md`](docs/adr/ADR-003-medicion-con-fotos.md).
