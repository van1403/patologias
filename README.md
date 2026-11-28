# Patologías del pavimento rígido con IA (método PCI)

Proyecto de clase · SENATI Huánuco · Ingeniería de Software con IA

Página web que usa **dos modelos** de Google Teachable Machine sobre recortes de fotos de dron:

| Modelo | Carpeta | Clases |
|---|---|---|
| Patología | `modelo_patologia/` | grieta_transversal, rotura_esquina, despostillamiento_junta |
| Severidad | `modelo_severidad/` | leve, moderado, grave |

Los modelos **sugieren**. El inspector confirma o corrige la patología y la severidad, y la
**acción recomendada** se calcula con la severidad que él confirma. Todo funciona en el navegador,
sin backend.

---

## Estructura

```
patologías/
├── index.html           ← la página
├── css/estilos.css      ← diseño
├── js/app.js            ← lógica; al inicio está CONFIG (acciones, descripciones, colores)
├── modelo_patologia/    ← model.json, metadata.json, weights.bin del modelo de patología
├── modelo_severidad/    ← model.json, metadata.json, weights.bin del modelo de severidad
└── README.md
```

---

## Paso a paso: lo que debes hacer tú

### Paso 1. Separar y nombrar las fotos
1. Cada recorte debe mostrar **un solo daño**.
2. **Aparta todas las fotos de la losa 07** en una carpeta aparte (ej. `prueba_losa07/`).
   No las uses para entrenar ninguno de los dos modelos.
3. Nombra las fotos de la losa 07 con las dos etiquetas, para que la página las lea solas:
   ```
   L07_<patologia>_<severidad>_<número>.jpg
   ```
   Ejemplos: `L07_rotura_esquina_leve_01.jpg`, `L07_grieta_transversal_grave_02.jpg`,
   `L07_despostillamiento_junta_moderado_03.jpg`

### Paso 2. Entrenar el modelo de PATOLOGÍA
1. Entra a <https://teachablemachine.withgoogle.com/> → **Comenzar** → **Proyecto de imagen** → **Modelo de imagen estándar**.
2. Crea 3 clases con estos nombres: `grieta_transversal`, `rotura_esquina`, `despostillamiento_junta`.
3. Sube los recortes de cada clase (sin la losa 07). Aquí se mezclan todas las severidades.
4. Pulsa **Entrenar modelo** y espera (no cambies de pestaña).

### Paso 3. Entrenar el modelo de SEVERIDAD
1. Abre **otro proyecto nuevo** de imagen (estándar).
2. Crea 3 clases: `leve`, `moderado`, `grave`.
3. Sube los mismos recortes, pero ahora agrupados por severidad (todas las patologías mezcladas, sin la losa 07).
   Usa los criterios de la sección 4 de la página para decidir la severidad de cada foto.
4. Entrena.

> La página lee los nombres de clase de `metadata.json`. Reconoce cada clase por palabras clave
> (*transversal/grieta*, *esquina/rotura*, *despost/junta*, *leve*, *moderad*, *grave*). Funcionan
> tanto `rotura_esquina` como `rotura de esquina`. Si una clase no se reconoce, la página avisa.

### Paso 4. Exportar cada modelo
En cada proyecto: **Exportar modelo** → pestaña **Tensorflow.js** → **Descargar** → **Descargar mi modelo**.
Se baja un ZIP. Descomprímelo.

> Guarda también cada proyecto (menú ☰ → *Guardar el proyecto en Drive*) para poder reentrenarlo luego.

### Paso 5. Copiar los archivos a su carpeta
```
modelo_patologia/model.json      modelo_severidad/model.json
modelo_patologia/metadata.json   modelo_severidad/metadata.json
modelo_patologia/weights.bin     modelo_severidad/weights.bin
```
No cambies los nombres de los archivos. **Cuidado de no cruzarlos:** cada ZIP va a su carpeta.

> Si falta un modelo, la página avisa cuál falta y sigue funcionando con el otro. El campo del
> modelo que falta se elige a mano.

### Paso 6. Abrir la página con un servidor local
⚠ **Abrir `index.html` con doble clic no funciona** (`file://`): el navegador bloquea la carga de los
modelos. Si lo haces, la página te muestra un aviso.

**Opción A: Live Server (VS Code)**
1. Extensiones (Ctrl+Shift+X) → busca **Live Server** (Ritwick Dey) → Instalar.
2. Abre la carpeta del proyecto en VS Code.
3. Clic derecho en `index.html` → **Open with Live Server**.
4. Se abre `http://127.0.0.1:5500/index.html`.

**Opción B: Python**
1. Abre una terminal **dentro de la carpeta del proyecto**.
2. Ejecuta `python -m http.server 8000`
3. Abre <http://localhost:8000>. Para detenerlo, pulsa Ctrl+C.

> Necesitas **internet**: TensorFlow.js y Teachable Machine se cargan por CDN.

### Paso 7. Usar la página
**1. Diagnóstico**
1. Elige un recorte y pulsa **Predecir**. Corren los dos modelos sobre la misma imagen.
2. Revisa la patología y la severidad sugeridas, con el % de las 3 clases de cada modelo.
3. Confirma o corrige en los dos selectores. La acción recomendada cambia según la severidad que elijas.
4. Llena jirón, tramo y losa. El código (H-001, H-002…) es automático.
5. Revisa la descripción sugerida y pulsa **Confirmar y registrar**.

**2. Inventario**
- La tabla patología × severidad suma 1 en la celda que corresponde. Se cuentan las clases **confirmadas**.
- La tabla de hallazgos muestra la miniatura, la acción y si corregiste cada sugerencia. Puedes borrar registros (los códigos no se reutilizan).
- **Exportar CSV** incluye todas las columnas, también lo que sugirió cada modelo, su confianza y si se corrigió (sí / no / sin modelo).

**3. Evaluación con la losa 07**
1. **Agregar recortes de la losa 07** → elige varias fotos.
2. Las dos etiquetas reales se leen del nombre. Corrige en la tabla las que falten.
3. Pulsa **Evaluar**. Se muestran aciertos, errores, accuracy y la matriz de confusión **de cada modelo por separado**, más cuántas fotos acertaron en las dos cosas.
4. Marca **Mostrar solo imágenes con algún error** para analizar las fallas.

> Todos los porcentajes y el accuracy los calcula tu modelo real. La página no inventa resultados.

---

## Editar la configuración
Al inicio de `js/app.js` está el objeto `CONFIG`:
- `acciones`: texto de la acción para leve, moderado y grave.
- `patologias[...].descripcion`: descripción sugerida de cada patología.
- colores y carpetas de los modelos.

## Dónde se guardan los datos
En el **localStorage** del navegador, con una miniatura comprimida (~10 KB por foto). Esto quiere decir que:
- Los datos se quedan en ese navegador y en esa dirección (`127.0.0.1:5500` y `localhost:8000` guardan inventarios distintos).
- Si se borran los datos del navegador, se pierde el inventario. **Exporta el CSV** como respaldo.

## Nota sobre el PCI
El PCI completo requiere el área afectada por unidad de muestra y los valores deducidos; este sistema
genera el inventario de daños con severidad como insumo.

## Problemas comunes
| Síntoma | Solución |
|---|---|
| Aviso "se abrió con doble clic (file://)" | Usa Live Server o `python -m http.server` (Paso 6). |
| Aviso "Falta el modelo de … en …/" | Copia los 3 archivos en esa carpeta y recarga con F5. |
| Aviso "No se cargaron las librerías" | Revisa tu conexión a internet. |
| Aviso "Revisa las clases del modelo" | Corrige los nombres de clase en Teachable Machine y vuelve a exportar. |
| Las severidades salen como patologías | Cruzaste los archivos de carpeta (Paso 5). |
| Reentrenaste y sigue el modelo viejo | Recarga sin caché con Ctrl+F5. |
