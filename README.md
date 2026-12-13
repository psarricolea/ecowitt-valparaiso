# Estaciones Ecowitt · Gran Valparaíso

Visor estático (GitHub Pages) de temperatura, humedad relativa, humidex, precipitación e
isla de calor urbana con estaciones meteorológicas ciudadanas publicadas en el
[Ecowitt Weather Map](https://www.ecowitt.net/home/map), en Valparaíso, Viña del Mar,
Quilpué y Villa Alemana.

- `index.html`, `app.js`: la página (Leaflet + Turf, sin servidor).
- `metodologia.js`: texto de la pestaña Metodología.
- `data/*.json`: datos **agregados por hora y por día**, regenerados cada mañana.

**Privacidad:** las estaciones se identifican con un código anónimo y sus coordenadas
están redondeadas a ~110 m. No se publican nombres de dueños ni datos de 5 minutos.

Interpolación por kriging ordinario (variograma lineal, como Surfer) de los residuos de la
regresión con altitud y distancia a la costa, sobre el límite urbano (manzanas Censo 2024,
INE) más 500 m, con población expuesta por manzana. Olas de calor con los umbrales diarios
de Valparaíso-Rodelillo (DMC).

Manzanas y población: Censo 2024, INE. Límites comunales y línea de costa:
© OpenStreetMap contributors (ODbL). Altitud: SRTM 30 m vía OpenTopoData.
