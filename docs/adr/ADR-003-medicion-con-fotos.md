# ADR-003: Medición de paquetes con dos fotos del PDA y ArUco (Fase 1, prueba)

**Estado:** Propuesto (código listo para la prueba de 50 paquetes)
**Fecha:** 12/12/2026
**Decide:** Francisco

## Contexto

En la sesión del 11/12/2026 (chat) se diseñó la estación de medición y se decidió la Fase 1: solo fotos del PDA y marcadores ArUco. El láser JRT + ESP32 queda como plan B si la altura sale con más de 2 cm de error.

La estación:

- Cuadro verde de 1.5 × 1.5 m con ArUco ID 0–3 en las esquinas (cuadro negro de 90 mm, etiqueta 4×6). ID 0 frente-izquierda, 1 frente-derecha, 2 fondo-derecha, 3 fondo-izquierda.
- Poste en la esquina del fondo a la derecha (junto al ID 2), con ArUco ID 11–21 de 60 mm. El centro del ID n queda a (n − 10) × 15 cm del piso.
- Cruz de cinta en el centro para la caja y una "X" para el PDA, en línea con el poste, a 50 cm del frente del cuadro.
- Dos fotos por paquete: de arriba (lo más recta posible) y de lado (desde la "X").

Para la prueba hay que:

- Medir cada paquete (`R-xxxxxx`): largo, ancho y alto, tamaño B/M/S, si cada medida es confiable, y guardar las fotos.
- Medir 50 paquetes también a mano. La meta es un error de 2 cm o menos.
- Decidir dónde corre el cálculo: en el PDA (dentro del APK) o en un servicio aparte que llame Apps Script.

Restricciones:

- El servidor es Apps Script. No puede correr OpenCV ni procesar imágenes de 13 MP en el tiempo que da por llamada.
- El repositorio es público: nada de URLs `/exec`, códigos ni guías reales.
- La app de recepción (RetornosMX) está en uso. Este trabajo no la debe tocar.
- El APK actual tiene firma de depuración. Para actualizarlo con otra firma hay que desinstalarlo, y eso borra lo guardado en el teléfono.

## Decisión

1. **El cálculo corre en el PDA, en JavaScript puro** (`medicion/`), sin servidor ni internet. Los ArUco se leen con [js-aruco2](https://github.com/damianofalcioni/js-aruco2) (MIT, 60 KB, copiado en `medicion/lib/aruco`). Todo lo demás es código propio: homografía, postura de la cámara, Levenberg–Marquardt, silueta y búsqueda de la altura. El mismo código corre en Node, así que las pruebas y el script de la PC usan exactamente lo que corre en el PDA.
2. **App aparte para la prueba: MedicionMX** (`medicion-app/`, `mx.retornos.medicion`). Usa el mismo Capacitor y el mismo lector láser por Broadcast que RetornosMX, pero se instala junto a ella sin tocarla.
3. **Los datos de la prueba se quedan en el PDA** (IndexedDB y una copia en `Documentos/MedicionMX`) y salen en un `.zip` (CSV, JSON y fotos). La hoja y Apps Script no cambian.
4. **Con el mismo `.zip` se vuelve a calcular en la PC** (`npm run medicion:analizar`). Así se puede cambiar el algoritmo o un ajuste y medir el efecto sobre las mismas fotos de los 50 paquetes.

### Cómo se mide

| Paso | Qué hace |
|---|---|
| Foto de arriba | Con los ArUco 0–3 (sus 16 esquinas, afinadas al subpíxel) calcula la homografía piso→foto. Lleva la foto al piso a 2.5 mm por píxel. Lo que no es verde (sin las esquinas ni las tiras angostas de la cinta) es la silueta. Su ángulo sale del rectángulo mínimo y sus extremos de un perfil que ignora las tiras delgadas. |
| Foto de lado | Con las esquinas de los ArUco del poste, a alturas conocidas, ajusta la cámara: focal, rumbo, inclinación, alabeo y altura. La posición sale de la "X"; si se ven ArUco del piso, también se ajusta. La focal que se obtiene se usa en la foto de arriba para conocer la altura y el nadir de esa cámara. |
| Altura y perspectiva | La cara de arriba de la caja se ve más grande desde arriba por un factor k = H/(H − h), centrado en el nadir de la cámara. Para cada altura h posible, el programa corrige la huella con ese k, sube la cara de arriba a h, la proyecta en la foto de lado y suma el gradiente sobre las orillas de la tapa que dan la espalda a la cámara. La h con el pico más alto es la altura. Así queda corregida la distancia caja–poste sin suponer dónde está la caja. |
| Confiable | Largo y ancho: error de las esquinas ≤ 3 mm, el paquete no toca la orilla, es rectangular (≥ 0.85), la foto de arriba tiene menos de 20° de inclinación y hay altura. Alto: 5 o más ArUco del poste, error ≤ 3 px y un pico claro (×1.6 sobre la mediana, sin otro pico parecido a más de 4 cm). |

## Opciones consideradas

### Opción A: cálculo en el PDA, JS puro + js-aruco2 (elegida)

| Dimensión | Evaluación |
|---|---|
| Complejidad | Media: unas 1,000 líneas propias, probadas con escenas sintéticas |
| Costo | $0 |
| Escalabilidad | Una medición por PDA a la vez, 1–4 s por paquete. Suficiente para la recepción. |
| Familiaridad | Alta: mismo lenguaje, mismo Capacitor y las mismas pruebas con Node/Playwright |

**Pros:**
- Funciona sin red.
- El mismo código corre en el PDA, en las pruebas y en la PC.
- No toca Apps Script ni la hoja.
- 60 KB contra 10 MB de opencv.js.

**Contras:**
- js-aruco2 es más simple que el detector de OpenCV. Se compensó con varias escalas, un afinado al subpíxel propio y sin el filtro que perdía marcadores con poco margen blanco.
- Sin corrección de la distorsión del lente: se decide con la prueba.

### Opción B: opencv.js dentro del APK

| Dimensión | Evaluación |
|---|---|
| Complejidad | Media |
| Costo | $0 |
| Escalabilidad | Igual que A |
| Familiaridad | Media |

**Pros:**
- Detector ArUco más robusto.
- `calibrateCamera` para la distorsión, si se compila con calib3d.

**Contras:**
- 10 MB o más de WebAssembly.
- El paquete de npm revisado (`@techstark/opencv-js` 4.10) **no trae el módulo aruco**. Habría que compilar OpenCV a WASM por nuestra cuenta.
- Más lento para arrancar en el PDA.

### Opción C: servicio aparte (Python + OpenCV) llamado por Apps Script

| Dimensión | Evaluación |
|---|---|
| Complejidad | Alta |
| Costo | Hosting y credenciales |
| Escalabilidad | Alta |
| Familiaridad | Baja: otra plataforma |

**Pros:**
- OpenCV completo y calibración del lente.
- Se puede cambiar sin un APK nuevo.

**Contras:**
- Necesita red en la estación.
- Las fotos (con guías y direcciones) viajan a otro servidor.
- Nuevas credenciales que cuidar.
- Más trabajo que la prueba no necesita.

## Análisis de compromisos

- **A contra B:** la diferencia real es el detector y la calibración del lente. Las escenas sintéticas dan errores de 1–7 mm con A, muy por debajo de la meta de 20 mm. Si la prueba real falla por los ArUco o por la distorsión, B (o calibrar el lente una vez con un tablero, ya sea en la PC o con opencv.js) es el siguiente paso. Como el `.zip` guarda las fotos, B se puede evaluar en la PC antes de cambiar el APK.
- **A contra C:** C solo conviene si el cálculo cambia muy seguido o si BringGo quiere las medidas de su lado. Para la prueba, A no necesita red ni mueve fotos sensibles.
- **App aparte contra meterla en RetornosMX:** meterla obligaría a un APK nuevo de la app en producción, que con la firma de depuración implica desinstalar. Además, mezclaría la prueba con la recepción. Cuando la medición se apruebe, se integra como paso de la recepción (después de la firma fija del APK).

### Hallazgos de las escenas sintéticas (antes de la prueba real)

- **Inclinación de la foto de lado:** con el PDA a 1.2 m y a 50 cm del cuadro, la tapa de la caja queda a 30–35° por debajo de la horizontal y el poste llega a +13°. Con 10–15° hacia abajo la caja sale cortada; hacen falta unos **20°**, en horizontal, apuntando entre la caja y el poste. No hace falta ver todo el poste: con 5 ArUco basta. Si en el piso real no entra la tapa, conviene alejar la "X" (por ejemplo a 1 m) y cambiar `marca.distancia` en Ajustes.
- **Margen blanco de las etiquetas:** js-aruco2 descarta un ArUco cuando el borde de la etiqueta queda a menos de 10 px. En las etiquetas 4×6 el margen es de unos 6 mm. Por eso se llama al detector sin ese filtro.
- **Cruz de cinta:** los brazos que salen de debajo de una caja girada agrandaban el ancho 1 cm. Ahora los extremos salen de un perfil que no cuenta tiras delgadas. Aun así, conviene una cruz de cinta angosta (≤ 4 cm) y con brazos cortos.

## Consecuencias

- **Más fácil:**
  - Probar en cualquier PDA sin tocar la recepción ni la hoja.
  - Repetir el cálculo en la PC con las fotos de la prueba.
  - Ajustar la estación (tamaño real de la impresión, posición del poste) desde la pantalla, sin un APK nuevo.
- **Más difícil:**
  - Hay dos APK con firma de depuración. Una versión compilada en otra máquina obliga a desinstalar, y eso borra IndexedDB. La copia en `Documentos/MedicionMX` sí se queda.
  - El cálculo vive en el APK: cada cambio de algoritmo es un APK nuevo. Antes se prueba en la PC con el `.zip`.
- **Por revisar con la prueba:**
  - Distorsión del lente.
  - Bolsas (hoy se marcan como no confiables por forma).
  - Fondo de la foto de lado del mismo color que la caja.
  - Tiempo de proceso en el PDA real.

## Acciones

1. [x] Cálculo en `medicion/` con pruebas sintéticas (`npm run test:medicion`, 11 pruebas).
2. [x] Pantalla de prueba con láser, fotos, medida a mano, resumen de error y exportación (`npm run test:medicion-pantalla`).
3. [x] APK MedicionMX (`medicion-app/`, workflow **APK MedicionMX**, `descargas/MedicionMX.apk`).
4. [x] `npm run medicion:analizar` para volver a calcular el `.zip` en la PC.
5. [ ] Armar la estación, imprimir y medir las etiquetas, y capturar en Ajustes las medidas reales (ver `docs/MEDICION.md`).
6. [ ] Instalar en el PDA y hacer 5 paquetes de práctica. Revisar el tiempo de proceso y que se lean los ArUco.
7. [ ] Prueba de 50 paquetes con medida a mano y exportar el `.zip`.
8. [ ] Con los números de la prueba, decidir:
   - integrar la medición a la recepción;
   - calibrar el lente (Opción B), si el error de largo y ancho viene de la distorsión;
   - el láser JRT + ESP32, si la altura sale con más de 2 cm.
