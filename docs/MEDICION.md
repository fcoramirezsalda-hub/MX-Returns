# Medición de paquetes con fotos (MedicionMX, Fase 1)

App de prueba para medir paquetes con dos fotos del PDA en la estación del cuadro verde. Es aparte de RetornosMX: no toca la hoja ni la recepción. La decisión y el diseño están en [`adr/ADR-003-medicion-con-fotos.md`](adr/ADR-003-medicion-con-fotos.md).

## 1. Instalar en el PDA

1. Bajar el APK:
   - **GitHub → Actions → APK MedicionMX → Run workflow** y descargarlo de *Artifacts*; o
   - el archivo `descargas/MedicionMX.apk` del repositorio.
2. Copiarlo al PDA, abrirlo y permitir "instalar apps de origen desconocido".
3. Al abrir **MedicionMX**, la primera foto pide el permiso de cámara: aceptarlo.
4. Lector láser: igual que en RetornosMX. Puede quedar en **Inputbox Mode**, con el cursor en "Paquete", o en **Broadcast** con `scan.rcv.message`.

Se instala junto a RetornosMX y no la cambia. Es un APK de prueba con firma de depuración. Si después se instala uno compilado en otra máquina, Android pide desinstalar el anterior, y eso borra las mediciones guardadas en la app. **Exporta el .zip antes.** La copia en `Documentos/MedicionMX` no se borra.

En una computadora también se puede probar sin APK: `npm run medicion:demo` y abrir http://localhost:8124. Ese comando crea dos fotos sintéticas en `medicion-fotos-demo/` para probar.

## 2. Armar la estación y pasar las medidas a Ajustes (⚙️)

| Qué | Cómo | Ajuste |
|---|---|---|
| ArUco de las esquinas | Medir con regla el cuadro negro impreso (debe dar 90 mm) | `ArUco de las esquinas` |
| ArUco del poste | Medir el cuadro negro (60 mm) | `ArUco del poste` |
| Altura de cada ArUco del poste | El **centro** del ID n a (n − 10) × 150 mm del piso (ID 11 = 15 cm … ID 21 = 165 cm) | `Separación de los ArUco del poste` |
| Lado del poste | Esquina del fondo a la derecha (junto al ID 2) o a la izquierda (junto al ID 3) | `Poste en la esquina del fondo` |
| Posición del poste | Del borde lateral del cuadro al **centro de la cara** del poste, hacia afuera (mm), y del borde del fondo a esa cara, hacia atrás (mm) | `Poste: …` (las dos) |
| "X" del PDA | En línea con el poste, a 50 cm del frente del cuadro | `"X" del PDA: distancia…` |
| Cruz del centro | Cinta angosta (4 cm o menos), brazos cortos (unos 10 cm) | — |

- Los ArUco de las esquinas van **dentro** del cuadro, con la esquina de afuera del cuadro negro tocando la esquina del verde. No importa de qué lado queden girados.
- Los ArUco del poste van en la cara que mira al frente, hacia la "X".
- Papel mate. Si es etiqueta térmica, cinta transparente mate encima.

## 3. Medir un paquete

1. **Paquete:** escanear la etiqueta R-xxxxxx (o la guía) y elegir Caja, Bolsa o Sobre.
2. **Foto de arriba:** caja sobre la cruz. Desde arriba, **lo más recto posible**, a 1.5–2 m, con los 4 ArUco de las esquinas en la foto. La app marca en verde los ArUco que leyó y en amarillo el contorno de la caja. Si dice "Se ven 3 de 4…", repetirla.
3. **Foto de lado:** desde la "X", con el PDA a la altura del pecho (unos 1.2 m), **en horizontal** y apuntando unos **20° hacia abajo**, entre la caja y el poste. Que se vean la tapa completa de la caja y por lo menos 5 ArUco del poste. La app dibuja la caja en azul a la altura calculada: debe caer sobre la tapa real.
4. Revisar las medidas. Las que salen en amarillo no son confiables; el motivo aparece abajo.
5. **Para la prueba:** medir a mano con flexómetro el largo y el ancho de la base y el alto de piso a tapa, y escribirlos (si el largo y el ancho se escriben al revés, la app los ordena). Aparece la diferencia en cm.
6. **Guardar medición.** Queda como `M-0001`, `M-0002`… con sus dos fotos.

La foto de lado es la que da la altura. Sin ella, la tapa se ve más grande desde arriba, así que el largo y el ancho salen sin corregir y se marcan como no confiables.

## 4. La prueba de 50 paquetes

- Mezclar cajas chicas, medianas y grandes, bolsas y sobres, y poner la caja girada algunas veces.
- La pestaña **Prueba** muestra, por medida, el porcentaje con error de 2 cm o menos, el error medio y el peor caso, contra lo medido a mano.
- **Exportar todo (.zip)**: en el PDA se guarda en `Documentos/MedicionMX/` y abre "Compartir" (Drive, correo, WhatsApp). En el navegador se descarga.
  - El `.zip` trae `mediciones.csv` (una fila por paquete), `mediciones.json` (todo el detalle y los ajustes usados) y `fotos/`.
  - Las fotos ya van reducidas (2000 px). Son las mismas que procesó el PDA y muestran guías reales: no subirlas al repositorio.

### Volver a calcular en la PC

```bash
npm install
```

```bash
npm run medicion:analizar -- mediciones_2026-12-15.zip
```

Escribe `reanalisis.csv` y muestra el resumen por medida. Con `--ajustes '{"esquina": 89.5}'` se cambia un ajuste para todas las fotos (por ejemplo, si la regla dijo otra cosa). Así se prueba un cambio en el algoritmo con los mismos 50 paquetes antes de hacer un APK nuevo.

## 5. Columnas del CSV

| Columna | Qué es |
|---|---|
| `largo_cm`, `ancho_cm`, `alto_cm`, `tamano` | Lo calculado. El largo es el lado mayor de la base. Tamaño por el lado mayor: S ≤ 30 cm, M ≤ 60 cm, B más (se cambia en Ajustes). |
| `confiable_largo_ancho`, `confiable_alto`, `motivos` | Si cada medida es confiable y, si no, por qué |
| `mano_*`, `dif_*` | Medida a mano y diferencia (calculado − a mano) |
| `error_esquinas_mm`, `error_poste_px` | Qué tan bien cuadran los ArUco con la estación (de 1 mm y de 1 px o menos es lo normal) |
| `focal_relativa`, `altura_pda_*`, `inclinacion_*` | Cómo se tomó cada foto, según el cálculo |
| `contraste_alto` | Qué tanto resalta el borde de la tapa en la foto de lado (menos de 1.6 = dudoso) |

## 6. Para programar

| Archivo | Qué hace |
|---|---|
| `medicion/geometria.js` | Homografía, cámara (modelo de agujero), Levenberg–Marquardt, casco y rectángulo mínimo |
| `medicion/vision.js` | ArUco (js-aruco2 sin el filtro `notTooNear`, en varias escalas y con esquinas al subpíxel), gradientes, piso rectificado, máscara y componentes |
| `medicion/medir.js` | La estación (`ESTACION`), `medirArriba`, `calibrarLado`, `alturaDesdeLado`, `medir` |
| `medicion/servicio.js`, `trabajador.js` | El cálculo en un worker para que la pantalla no se congele |
| `medicion/almacen.js` | IndexedDB, copia en el PDA, CSV y `.zip` |
| `medicion/index.html`, `app.js` | La pantalla |
| `medicion-app/` | APK con Capacitor (copia `medicion/` a `www/` al compilar) |
| `tests/medicion-escena.js` | Dibuja la estación con trazado de rayos, con medidas conocidas |

Comandos:

- `npm run test:medicion`: 11 pruebas del cálculo, sin instalar nada (unos 15 s).
- `npm run test:medicion-pantalla`: la pantalla en un teléfono simulado (requiere playwright).
- `cd medicion-app && npm install && npm run apk`: compilar el APK (requiere el Android SDK y Java 21).

Errores con las escenas sintéticas: de 1 a 7 mm en largo, ancho y alto. Las escenas no tienen distorsión del lente, sombras ni mala luz; el error real se sabe con la prueba.
