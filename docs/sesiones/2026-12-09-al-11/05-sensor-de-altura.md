# Sensor fijo de altura en el rack

## Cómo funciona

```
        viga o brazo del rack (1.8–2.2 m del piso)
        ┌──────────────┐
        │ sensor láser │──── cable ──► ESP32 ── Bluetooth ──► PDA (app)
        └──────┬───────┘
               │  punto rojo hacia abajo
               ▼
          ┌─────────┐   ← cara de arriba del paquete bajo el punto
     ─────┴─────────┴─────  piso, cuadro verde con una cruz en el centro
```

- Altura del paquete = altura del sensor al piso (medida una vez, sin paquete) − distancia medida.
- El operador escanea la guía y pone el paquete con el punto rojo sobre la cara de arriba.
- La app espera a que la lectura se estabilice, promedia unas 5 lecturas y luego toma la foto de arriba.
- Con la altura conocida se corrige la foto, que da largo y ancho.

## Qué sensor sirve

A 2 m, la zona que mide el sensor tiene que ser más chica que la caja; si no, mezcla la caja con el piso.

| Sensor | Precisión | Zona a 2 m | ¿Sirve? | Precio encontrado (dic. 2026) |
| --- | --- | --- | --- | --- |
| Módulo láser JRT (serial/USB) | ±1–2 mm | punto de pocos mm | Sí, recomendado | US$157.50 (±2 mm), US$206.59 (±1 mm) |
| VL53L1X (ToF) | unos cm, baja con luz fuerte | cono de unos 27° | Solo para prototipo | MXN 128–279 |
| Waveshare TOF Laser Range Sensor (C) | ±3 cm | punto chico | No cumple 2 cm | US$22.99–24.99 |
| TF-Luna (LiDAR) | ±6 cm (0.2–3 m) | unos 2° | No | US$20.96–24.90 |

La precisión del VL53L1X es estimada; no se encontraron las cifras de su hoja técnica.

## Costo aproximado

| Pieza | Costo |
| --- | --- |
| Módulo láser JRT | US$157–207 (unos MXN 2,900–4,100), más envío |
| ESP32 | MXN 160–255 |
| Fuente USB 5 V, cables, caja, escuadra o brazo | MXN 300–600 (estimado) |
| Total | Unos MXN 3,500–5,000 |

## Instalación

1. **Lugar:** bajo una viga del rack o con un brazo atornillado al poste, sobre el centro del cuadro, a 1.8–2.2 m. No en un rack donde se carguen tarimas o pase montacargas.
2. **Montaje:** escuadra metálica y nivel, apuntando recto hacia abajo.
3. **Centro:** encender el láser y marcar con una cruz de cinta donde cae el punto.
4. **Conexión:** sensor al ESP32 por serial (TX, RX, alimentación y tierra; confirmar si es de 3.3 V o 5 V). ESP32 con cargador USB.
5. **Calibración:** 20 lecturas con el cuadro vacío para la altura al piso; probar con 3 cajas medidas con flexómetro (menos de 2 cm de diferencia). Repetir si se mueve el sensor.
6. **Seguridad:** láser visible de baja potencia apuntando al piso; no mirarlo de frente.

## Lo que hay que construir

- Programa del ESP32: leer, promediar, revisar estabilidad y mandar por Bluetooth.
- APK: leer la altura por Bluetooth al tomar la foto. Requiere un APK nuevo, así que antes va la firma fija.

## Limitaciones

- La cara de arriba debe ser plana donde cae el punto; en bolsas, apuntar al centro.
- Cinta negra o brillante en el punto puede dar lecturas falsas; la app descarta lecturas que saltan.
- Un sensor atiende un cuadro a la vez.

## Fuentes

- [VL53L1X en Walmart México](https://www.walmart.com.mx/ip/sensor-de-rango-tof-vl53l1x-macarena-modulo-de-rango-laser/00009262468779)
- [VL53L1X en Amazon México](https://www.amazon.com.mx/Srutueo-VL53L1X-M%C3%B3dulo-distancia-extensi%C3%B3n/dp/B0CPM1DXG4)
- [VL53L1X en Lionchip México](https://www.lionchipmexico.com/product-page/modulo-vl53l1x-sensor-de-distancia-laser-400-cm)
- [Manual UM2510 del VL53L1X](https://www.st.com/resource/en/user_manual/um2510-a-guide-to-using-the-vl53l1x-ultra-lite-driver-stmicroelectronics.pdf)
- [JRT M88B 40 m](https://rcdrone.top/products/jrt-30meters-distance-meter-measuring-optic-module-20hz-40m-laser-distance-sensor-price-with-usb)
- [JRT, módulo de 40 m](https://www.jrt-measure.com/distance-sensor-short-range/56586958.html)
- [Waveshare TOF Laser Range Sensor (C)](https://www.waveshare.com/tof-laser-range-sensor-c.htm?sku=28760)
- [TF-Luna en DFRobot](https://www.dfrobot.com/product-1995.html)
- [TF-Luna en RobotShop](https://www.robotshop.com/es/products/benewake-tf-luna-8m-lidar-distance-sensor)
- [Especificaciones del TF-Luna](https://en.benewake.com/TFLuna)
- [ESP32 en Mercado Libre México](https://listado.mercadolibre.com.mx/esp)
