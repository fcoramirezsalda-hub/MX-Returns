"""Genera el ícono y la pantalla de arranque de RetornosMX a partir de icono/logo.png.

Uso: python3 icono/generar.py   (desde android-app/)
El logo es ancho: se centra sobre fondo blanco, dentro de la zona segura del ícono adaptable.
"""
import os
from PIL import Image, ImageDraw

AQUI = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(AQUI, '..', 'android', 'app', 'src', 'main', 'res')
BLANCO = (255, 255, 255, 255)
DENS = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}

logo = Image.open(os.path.join(AQUI, 'logo.png')).convert('RGBA')


def lienzo(ancho, alto, fraccion):
    """Logo centrado en un lienzo blanco; ocupa `fraccion` del lado más corto (a lo ancho)."""
    img = Image.new('RGBA', (ancho, alto), BLANCO)
    caja = int(min(ancho, alto) * fraccion)
    esc = min(caja / logo.width, caja / logo.height)
    l = logo.resize((max(1, round(logo.width * esc)), max(1, round(logo.height * esc))), Image.LANCZOS)
    img.alpha_composite(l, ((ancho - l.width) // 2, (alto - l.height) // 2))
    return img


def redondo(img):
    m = Image.new('L', img.size, 0)
    ImageDraw.Draw(m).ellipse((0, 0, img.width - 1, img.height - 1), fill=255)
    r = Image.new('RGBA', img.size, (0, 0, 0, 0))
    r.paste(img, (0, 0), m)
    return r


for d, f in DENS.items():
    carpeta = os.path.join(RES, 'mipmap-' + d)
    os.makedirs(carpeta, exist_ok=True)
    lado = round(48 * f)
    lienzo(lado, lado, 0.92).convert('RGB').save(os.path.join(carpeta, 'ic_launcher.png'))
    redondo(lienzo(lado, lado, 0.80)).save(os.path.join(carpeta, 'ic_launcher_round.png'))
    # Ícono adaptable: 108 dp, la zona visible segura es el círculo central de 66 dp (~0.61).
    fg = round(108 * f)
    lienzo(fg, fg, 0.62).save(os.path.join(carpeta, 'ic_launcher_foreground.png'))

# Pantalla de arranque (splash) en vertical y horizontal.
for nombre in os.listdir(RES):
    ruta = os.path.join(RES, nombre, 'splash.png')
    if os.path.exists(ruta):
        w, h = Image.open(ruta).size
        lienzo(w, h, 0.6).convert('RGB').save(ruta)
print('Íconos y splash generados.')
