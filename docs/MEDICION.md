# Medición de paquetes con fotos (MedicionMX, Fase 1)

App de prueba para medir paquetes con dos fotos del PDA en la estación del cuadro verde. Es aparte de RetornosMX: no toca la hoja ni la recepción. La decisión y el diseño están en [`adr/ADR-003-medicion-con-fotos.md`](adr/ADR-003-medicion-con-fotos.md).

## 1. Instalar en el PDA

1. Bajar el APK:
   - **GitHub → Actions → APK MedicionMX → Run workflow** y descargarlo de *Artifacts*; o
   - el archivo `descargas/MedicionMX.apk` del repositorio.
2. Copiarlo al PDA, abrirlo y permitir "instalar apps de origen desconocido".
3. Al abrir **MedicionMX**, la primera foto pide el permiso de cámara: aceptarlo.
4. Lector láser: igual que en RetornosMX. Puede quedar en **Inputbox Mode**, con el cursor en "Paquete", o en **Broadcast** con `scan.rcv.message`.

Se instala junto a RetornosMX y no la cambia. La versión 1.1.0 (ArUco de las orillas y calibración de la cámara) se instala encima de la 1.0.0 sin desinstalar: tiene la misma firma y no borra las mediciones. Es un APK de prueba con firma de depuración. Si después se instala uno compilado en otra máquina, Android pide desinstalar el anterior, y eso borra las mediciones guardadas en la app. **Exporta el .zip antes.** La copia en `Documentos/MedicionMX` no se borra.

En una computadora también se puede probar sin APK: `npm run medicion:demo` y abrir http://localhost:8124. Ese comando crea dos fotos sintéticas en `medicion-fotos-demo/` para probar.

## 2. Armar la estación y pasar las medidas a Ajustes (⚙️)

| Qué | Cómo | Ajuste |
|---|---|---|
| ArUco de las esquinas | Medir con regla el cuadro negro impreso (debe dar 90 mm) | `ArUco de las esquinas` |
| ArUco de las orillas | Del mismo tamaño que los de las esquinas. 3 por lado: a la mitad (ID 4–7) y a un cuarto (ID 22–29), 12 en total. Si se ponen menos, cambiar el ajuste | `ArUco extra en cada orilla` (0, 1 o 3) |
| ArUco del poste | Medir el cuadro negro (60 mm) | `ArUco del poste` |
| Altura de cada ArUco del poste | El **centro** del ID n a (n − 10) × 150 mm del piso (ID 11 = 15 cm … ID 21 = 165 cm) | `Separación de los ArUco del poste` |
| Lado del poste | Esquina del fondo a la derecha (junto al ID 2) o a la izquierda (junto al ID 3) | `Poste en la esquina del fondo` |
| Posición del poste | Del borde lateral del cuadro al **centro de la cara** del poste, hacia afuera (mm), y del borde del fondo a esa cara, hacia atrás (mm) | `Poste: …` (las dos) |
| "X" del PDA | En línea con el poste, a 50 cm del frente del cuadro | `"X" del PDA: distancia…` |
| Cruz del centro | Cinta angosta (4 cm o menos), brazos cortos (unos 10 cm) | — |

- Las etiquetas se imprimen desde una computadora con `medicion/etiquetas.html`: abrir el archivo en el navegador (o `npm run medicion:demo` y http://localhost:8124/etiquetas.html), elegir el grupo e imprimir **al 100 %**. Cada etiqueta trae una regla de 50 mm para revisar la escala.
- Los ArUco de las esquinas van **dentro** del cuadro, con la esquina de afuera del cuadro negro tocando la esquina del verde. No importa de qué lado queden girados.
- Plano con la posición de cada ArUco: [`estacion-aruco.svg`](estacion-aruco.svg).
- Los de las orillas también van **dentro**, con un lado del cuadro negro sobre la orilla del verde y su **centro** a la mitad del lado (ID 4–7) o a un cuarto (ID 22–29). Vista desde el frente: 0 · 22 · 4 · 23 · 1 en el frente, 1 · 24 · 5 · 25 · 2 a la derecha, 2 · 26 · 6 · 27 · 3 en el fondo y 3 · 28 · 7 · 29 a la izquierda. Con un cuadro de 1.5 m, la mitad es a 750 mm de la esquina y un cuarto a 375 mm.
- Con los ArUco de las orillas: alcanzan 4 ArUco repartidos alrededor del cuadro, así que una esquina tapada o fuera de la foto ya no obliga a repetirla. Si un ArUco se despega o se mueve, la app lo descarta y avisa cuál es.
- Los ArUco del poste van en la cara que mira al frente, hacia la "X".
- Papel mate. Si es etiqueta térmica, cinta transparente mate encima.

## 3. Medir un paquete

1. **Paquete:** escanear la etiqueta R-xxxxxx (o la guía) y elegir Caja, Bolsa o Sobre.
2. **Foto de arriba:** caja sobre la cruz. Desde arriba, **lo más recto posible**, a 1.5–2 m, con todo el cuadro en la foto. La app marca en verde los ArUco del piso que usó y en amarillo el contorno de la caja. Si dice "Se ven 3 de 16 ArUco del piso…", repetirla.
3. **Foto de lado:** desde la "X", con el PDA a la altura del pecho (unos 1.2 m), **en horizontal** y apuntando unos **20° hacia abajo**, entre la caja y el poste. Que se vean la tapa completa de la caja y por lo menos 5 ArUco del poste. La app dibuja la caja en azul a la altura calculada: debe caer sobre la tapa real.
4. Revisar las medidas. Las que salen en amarillo no son confiables; el motivo aparece abajo.
5. **Para la prueba:** medir a mano con flexómetro el largo y el ancho de la base y el alto de piso a tapa, y escribirlos (si el largo y el ancho se escriben al revés, la app los ordena). Aparece la diferencia en cm.
6. **Guardar medición.** Queda como `M-0001`, `M-0002`… con sus dos fotos.

La foto de lado es la que da la altura. Sin ella, la tapa se ve más grande desde arriba, así que el largo y el ancho salen sin corregir y se marcan como no confiables.

## 4. Calibrar la cámara (una vez por PDA)

Los lentes de los celulares y PDA curvan las orillas de la foto: una línea recta del piso sale un poco combada. Sin corregirlo, en la simulación con un lente típico el largo y el ancho salían de 7 a 16 mm de más; corregido, de 1 a 2 mm. La app avisa "Los ArUco del piso no cuadran en línea recta: calibra la cámara" cuando lo nota.

1. Estación armada con los ArUco del piso (mejor con los 16) y el cuadro **vacío**.
2. ⚙️ **Ajustes → Calibrar cámara → 📷 Agregar foto de calibración**. Tomar de 8 a 10 fotos, sin zoom y con el PDA en la misma posición que al medir, que lleguen a las orillas de la foto:
   - 2 rectas desde arriba (una con el PDA girado);
   - 1 o 2 desde **cada esquina** del cuadro, inclinadas unos 30–45° y viéndolo en **diagonal**, con el cuadro completo en la foto. Las fotos tomadas de frente a un lado (con las orillas paralelas a la foto) casi no sirven para la focal.
3. Cada foto dice cuántos ArUco leyó. Las que no sirven se avisan y no se guardan; una mala se quita con "Quitar".
4. **Calcular.** Sale la focal, k1 y k2, y el error con y sin el lente corregido (normal: menos de 1 px corregido). Si alguna foto no cuadra, quitarla y volver a calcular. Si dice "Focal sin definir", el lente sí sirve y se puede guardar: la focal seguirá saliendo de cada foto de lado. Para fijarla también, agregar fotos en diagonal desde las esquinas.
5. **Guardar calibración.** Desde ahí las fotos de arriba y de lado se corrigen (en la foto de arriba sale "lente corregido") y la focal queda fija.

Si se cambia de PDA, se vuelve a calibrar. Las fotos de calibración no se guardan, solo sus puntos. Los valores quedan en Ajustes (`Focal`, `Lente: k1`, `Lente: k2`), así que se pueden copiar a otro PDA del mismo modelo. **Quitar calibración** los borra.

## 5. La prueba de 50 paquetes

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

## 6. Columnas del CSV

| Columna | Qué es |
|---|---|
| `largo_cm`, `ancho_cm`, `alto_cm`, `tamano` | Lo calculado. El largo es el lado mayor de la base. Tamaño por el lado mayor: S ≤ 30 cm, M ≤ 60 cm, B más (se cambia en Ajustes). |
| `confiable_largo_ancho`, `confiable_alto`, `motivos` | Si cada medida es confiable y, si no, por qué |
| `mano_*`, `dif_*` | Medida a mano y diferencia (calculado − a mano) |
| `error_esquinas_mm`, `error_poste_px` | Qué tan bien cuadran los ArUco del piso y del poste con la estación (de 1 mm y de 1 px o menos es lo normal) |
| `arucos_piso`, `lente_corregido` | Cuántos ArUco del piso se leyeron en la foto de arriba (por ejemplo `16/16`) y si se corrigió el lente |
| `focal_relativa`, `altura_pda_*`, `inclinacion_*` | Cómo se tomó cada foto, según el cálculo |
| `contraste_alto` | Qué tanto resalta el borde de la tapa en la foto de lado (menos de 1.6 = dudoso) |

## 7. Para programar

| Archivo | Qué hace |
|---|---|
| `medicion/geometria.js` | Homografía, cámara (modelo de agujero), lente (`Geo.lente`: distorsión radial k1, k2), Levenberg–Marquardt, casco y rectángulo mínimo |
| `medicion/vision.js` | ArUco (js-aruco2 sin el filtro `notTooNear`, en varias escalas y con esquinas al subpíxel), gradientes, piso rectificado, máscara y componentes |
| `medicion/medir.js` | La estación (`ESTACION`, `posicionesPiso`), `homografiaPiso` (descarta ArUco movidos), `medirArriba`, `calibrarLado`, `alturaDesdeLado`, `medir` |
| `medicion/calibrar.js` | Calibrar cámara: `observar` (puntos de una foto) y `calibrar` (focal, k1, k2 y postura de cada foto a la vez) |
| `medicion/etiquetas.html` | Etiquetas ArUco para imprimir (piso y poste, 4×6 o carta) |
| `medicion/servicio.js`, `trabajador.js` | El cálculo en un worker para que la pantalla no se congele |
| `medicion/almacen.js` | IndexedDB, copia en el PDA, CSV y `.zip` |
| `medicion/index.html`, `app.js` | La pantalla |
| `medicion-app/` | APK con Capacitor (copia `medicion/` a `www/` al compilar) |
| `tests/medicion-escena.js` | Dibuja la estación con trazado de rayos, con medidas conocidas |

Comandos:

- `npm run test:medicion`: 16 pruebas del cálculo, sin instalar nada (alrededor de 1 min).
- `npm run test:medicion-pantalla`: la pantalla en un teléfono simulado (requiere playwright).
- `cd medicion-app && npm install && npm run apk`: compilar el APK (requiere el Android SDK y Java 21).

Errores con las escenas sintéticas: de 1 a 7 mm en largo, ancho y alto. Con un lente de barril (k1 = −0.12) sin calibrar, de 7 a 16 mm; calibrado con 7 fotos, de 1 a 3 mm. Las escenas no tienen sombras ni mala luz; el error real se sabe con la prueba.

El lente se mide en "lados mayores" de la foto (no en focales, como OpenCV), para que no dependa de la focal ni del tamaño de proceso. Para pasar valores de OpenCV: k1 = k1cv·(lado/fx)² y k2 = k2cv·(lado/fx)⁴.
