/* =========================================================
   Patologías del pavimento rígido · PCI (ASTM D6433) con IA
   SENATI Huánuco · Ingeniería de Software con IA
   ---------------------------------------------------------
   - Usa DOS modelos de Google Teachable Machine:
       modelo_patologia/  → tipo de daño
       modelo_severidad/  → leve / moderado / grave
   - Los modelos SUGIEREN; el inspector confirma o corrige.
   - La acción recomendada sale de la severidad CONFIRMADA.
   - Inventario guardado en localStorage del navegador.
   - Evaluación con fotos de la losa 07 (no usadas al entrenar).
   ========================================================= */
'use strict';

/* =========================================================
   CONFIGURACIÓN (edita aquí sin tocar el resto del código)
   ========================================================= */
const CONFIG = {
  claveStorage: 'patologias_pci_inventario_v2',
  tamanoMiniatura: 200, // px del lado mayor de la foto guardada

  // Carpetas de los modelos. Las clases reales se leen de metadata.json;
  // "clasesRespaldo" solo se usa para el selector manual si el modelo falta.
  modelos: {
    patologia: {
      nombre: 'Patología',
      carpeta: 'modelo_patologia',
      clasesRespaldo: ['grieta_transversal', 'rotura_esquina', 'despostillamiento_junta']
    },
    severidad: {
      nombre: 'Severidad',
      carpeta: 'modelo_severidad',
      clasesRespaldo: ['leve', 'moderado', 'grave']
    }
  },

  // Acción recomendada según la severidad confirmada
  acciones: {
    leve: 'Mantenimiento preventivo: sellado de grietas y juntas',
    moderado: 'Reparación: relleno con mortero/concreto de reparación y sellado (reparación parcial)',
    grave: 'Reemplazo de la losa o de la zona afectada con concreto nuevo'
  },

  // Cada patología se reconoce por palabras clave en el nombre de la clase
  // o del archivo (sin tildes, en minúsculas). Se revisan en este orden.
  patologias: {
    despostillamiento: {
      palabras: ['despost', 'junta'],
      color: '#0f7c80',
      descripcion: 'Se observa fracturación y desprendimiento del concreto en el borde de la junta, a menos de 0,60 m de ella.'
    },
    esquina: {
      palabras: ['esquina', 'rotura'],
      color: '#6a4c93',
      descripcion: 'Se observa una grieta que une dos bordes contiguos y separa una porción de la esquina'
    },
    grieta: {
      palabras: ['transversal', 'grieta'],
      color: '#1f6fb2',
      descripcion: 'Se observa una grieta que atraviesa la losa en dirección aproximadamente perpendicular al eje de la vía, dividiéndola en dos partes.'
    }
  },

  // Severidades: verde, ámbar, rojo
  severidades: {
    leve: { palabras: ['leve'], color: '#2e8b57', texto: '#ffffff' },
    moderado: { palabras: ['moderad'], color: '#e0a100', texto: '#3d2c00' },
    grave: { palabras: ['grave'], color: '#c0392b', texto: '#ffffff' }
  },

  colorGenerico: '#6b7785'
};

const TIPOS = ['patologia', 'severidad'];

/* ===================== ESTADO DE LA APP ===================== */
const estado = {
  modelos: {
    patologia: { modelo: null, etiquetas: [] },
    severidad: { modelo: null, etiquetas: [] }
  },
  imagenActual: null,   // <img> del recorte cargado
  archivoActual: null,  // File del recorte
  prediccion: null,     // { patologia: {...}|null, severidad: {...}|null }
  ultimaSugerencia: '', // último texto sugerido en la descripción
  datos: { siguiente: 1, registros: [] },
  evaluacion: []        // fotos de la losa 07
};

/* ===================== UTILIDADES ===================== */
const $ = (id) => document.getElementById(id);

// Quita tildes, pasa a minúsculas y cambia _ - . por espacios.
function normalizar(texto) {
  return String(texto)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_\-.]+/g, ' ');
}

// Nombre legible: "rotura_esquina" → "rotura esquina"
function bonito(etiqueta) {
  return String(etiqueta ?? '').replace(/_/g, ' ');
}

// Evita que texto escrito por el usuario se interprete como HTML.
function escaparHTML(texto) {
  return String(texto ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatoPorcentaje(p) {
  return (p * 100).toFixed(1) + ' %';
}

function codigoHallazgo(n) {
  return 'H-' + String(n).padStart(3, '0');
}

function nuevoId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// Diccionario de palabras clave según el tipo
function diccionario(tipo) {
  return tipo === 'patologia' ? CONFIG.patologias : CONFIG.severidades;
}

// Reconoce a qué clase se refiere un texto. Devuelve la clave interna o null.
// Ej.: claveDe('severidad', 'L07_rotura_esquina_leve_01') → 'leve'
function claveDe(tipo, texto) {
  const t = normalizar(texto);
  for (const [clave, info] of Object.entries(diccionario(tipo))) {
    if (info.palabras.some((p) => t.includes(p))) return clave;
  }
  return null;
}

// Clave para agrupar: la reconocida o, si no se reconoce, el texto tal cual.
function grupoDe(tipo, etiqueta) {
  return claveDe(tipo, etiqueta) || 'otro:' + etiqueta;
}

function modeloListo(tipo) {
  return estado.modelos[tipo].modelo !== null;
}

// Clases disponibles: las del modelo (metadata.json) o las de respaldo si falta.
function etiquetasDe(tipo) {
  return modeloListo(tipo) ? estado.modelos[tipo].etiquetas : CONFIG.modelos[tipo].clasesRespaldo;
}

// Busca la etiqueta actual que corresponde a una clave interna.
function etiquetaPorClave(tipo, clave) {
  if (!clave) return '';
  return etiquetasDe(tipo).find((e) => claveDe(tipo, e) === clave) || '';
}

function colorDe(tipo, etiqueta) {
  const clave = claveDe(tipo, etiqueta);
  return clave ? diccionario(tipo)[clave].color : CONFIG.colorGenerico;
}

function colorTextoDe(tipo, etiqueta) {
  const clave = claveDe(tipo, etiqueta);
  return (tipo === 'severidad' && clave) ? CONFIG.severidades[clave].texto : '#ffffff';
}

function descripcionSugerida(patologia) {
  const clave = claveDe('patologia', patologia);
  return clave ? CONFIG.patologias[clave].descripcion : '';
}

function accionPara(severidad) {
  const clave = claveDe('severidad', severidad);
  return clave ? CONFIG.acciones[clave] : '';
}

// Etiqueta de color para mostrar una clase
function chip(tipo, etiqueta) {
  if (!etiqueta) return '<span class="texto-tenue">—</span>';
  return `<span class="etiqueta-clase" style="background:${colorDe(tipo, etiqueta)};color:${colorTextoDe(tipo, etiqueta)}">${escaparHTML(bonito(etiqueta))}</span>`;
}

// ¿El nombre parece de la losa 07? (L07, L7, losa07, losa_07…)
function pareceLosa07(nombre) {
  return /(^|[^a-z0-9])(l|losa) ?0*7(?![0-9])/.test(normalizar(nombre));
}

function cargarImagenDesdeURL(url) {
  return new Promise((resolver, rechazar) => {
    const img = new Image();
    img.onload = () => resolver(img);
    img.onerror = () => rechazar(new Error('No se pudo leer la imagen.'));
    img.src = url;
  });
}

// Miniatura JPEG pequeña (data URL) para guardar sin llenar el localStorage.
function crearMiniatura(img, maximo = CONFIG.tamanoMiniatura) {
  const escala = Math.min(1, maximo / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * escala);
  canvas.height = Math.round(img.naturalHeight * escala);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.75);
}

// Corre un modelo y devuelve la clase con mayor probabilidad + todas las probabilidades.
async function predecirCon(tipo, img) {
  const probabilidades = await estado.modelos[tipo].modelo.predict(img);
  let top = probabilidades[0];
  for (const p of probabilidades) if (p.probability > top.probability) top = p;
  return { claseTop: top.className, confianzaTop: top.probability, probabilidades };
}

/* ===================== AVISOS Y CARGA DE MODELOS ===================== */
function ponerChip(tipo, clase, texto) {
  const el = $('estado-' + tipo);
  el.className = 'chip chip--' + clase;
  el.textContent = `${CONFIG.modelos[tipo].nombre}: ${texto}`;
}

function agregarAviso(tipo, html) {
  const div = document.createElement('div');
  div.className = 'aviso aviso--' + tipo;
  div.setAttribute('role', 'alert');
  div.innerHTML = html;
  $('avisos').appendChild(div);
}

// Comprueba que existan model.json, metadata.json y los pesos de una carpeta.
async function verificarArchivos(carpeta) {
  const faltan = [];
  const problemas = [];
  let rutasPesos = ['weights.bin'];

  try {
    const r = await fetch(`${carpeta}/model.json`, { cache: 'no-store' });
    if (!r.ok) {
      faltan.push('model.json');
    } else {
      try {
        const json = await r.json();
        if (Array.isArray(json.weightsManifest)) {
          rutasPesos = json.weightsManifest.flatMap((g) => g.paths || []);
        }
      } catch {
        problemas.push(`<code>${carpeta}/model.json</code> existe pero no es un JSON válido (¿se copió incompleto?).`);
      }
    }
  } catch {
    faltan.push('model.json');
  }

  try {
    const r = await fetch(`${carpeta}/metadata.json`, { cache: 'no-store' });
    if (!r.ok) faltan.push('metadata.json');
  } catch {
    faltan.push('metadata.json');
  }

  for (const ruta of rutasPesos) {
    try {
      const r = await fetch(`${carpeta}/${ruta}`, { method: 'HEAD', cache: 'no-store' });
      if (!r.ok) faltan.push(ruta);
    } catch {
      faltan.push(ruta);
    }
  }
  return { faltan, problemas };
}

// Carga UN modelo. Si falla, avisa y deja que el otro siga funcionando.
async function cargarModelo(tipo) {
  const cfg = CONFIG.modelos[tipo];
  const nombre = cfg.nombre.toLowerCase();
  const manual = `Mientras tanto la página funciona con el otro modelo y la <strong>${nombre}</strong> se elige a mano en el formulario.`;

  const { faltan, problemas } = await verificarArchivos(cfg.carpeta);
  if (faltan.length || problemas.length) {
    ponerChip(tipo, 'error', 'falta el modelo');
    agregarAviso('error', `
      <h3>Falta el modelo de ${nombre} en <code>${cfg.carpeta}/</code></h3>
      ${faltan.length ? `<p>No se encontraron: ${faltan.map((f) => `<code>${cfg.carpeta}/${escaparHTML(f)}</code>`).join(', ')}</p>` : ''}
      ${problemas.map((p) => `<p>${p}</p>`).join('')}
      <p>Exporta el modelo en Teachable Machine (<em>Exportar modelo → Tensorflow.js → Descargar</em>), descomprime el ZIP
         y copia <code>model.json</code>, <code>metadata.json</code> y <code>weights.bin</code> en <code>${cfg.carpeta}/</code>. Luego recarga (F5).</p>
      <p>${manual}</p>`);
    return;
  }

  try {
    const modelo = await tmImage.load(`${cfg.carpeta}/model.json`, `${cfg.carpeta}/metadata.json`);
    estado.modelos[tipo].modelo = modelo;
    estado.modelos[tipo].etiquetas = modelo.getClassLabels();
  } catch (error) {
    console.error(error);
    ponerChip(tipo, 'error', 'error al cargar');
    agregarAviso('error', `
      <h3>El modelo de ${nombre} no se pudo cargar</h3>
      <p>Los archivos están en <code>${cfg.carpeta}/</code>, pero dio este error: <code>${escaparHTML(error.message)}</code></p>
      <p>Vuelve a exportar el modelo (opción <em>Tensorflow.js</em>) y reemplaza los 3 archivos.</p>
      <p>${manual}</p>`);
    return;
  }

  const etiquetas = estado.modelos[tipo].etiquetas;
  ponerChip(tipo, 'ok', `listo · ${etiquetas.length} clases`);

  // Avisos que no bloquean: número de clases o nombres no reconocidos
  const advertencias = [];
  if (etiquetas.length !== 3) {
    advertencias.push(`Tiene <strong>${etiquetas.length}</strong> clases y se esperaban 3.`);
  }
  const noReconocidas = etiquetas.filter((e) => !claveDe(tipo, e));
  if (noReconocidas.length) {
    advertencias.push(`No se reconoce: ${noReconocidas.map((e) => `<code>${escaparHTML(e)}</code>`).join(', ')}.
      ${tipo === 'severidad' ? 'Sin esto no se puede calcular la acción recomendada. ' : ''}
      Usa nombres como: ${cfg.clasesRespaldo.map((c) => `<code>${c}</code>`).join(', ')}.`);
  }
  if (advertencias.length) {
    agregarAviso('alerta', `<h3>Revisa las clases del modelo de ${nombre}</h3>
      <p>Leídas de <code>${cfg.carpeta}/metadata.json</code>: ${etiquetas.map((e) => chip(tipo, e)).join(' ')}</p>
      ${advertencias.map((a) => `<p>${a}</p>`).join('')}`);
  }
}

async function iniciarModelos() {
  // Caso 1: abierto con doble clic
  if (location.protocol === 'file:') {
    TIPOS.forEach((t) => ponerChip(t, 'error', 'no disponible'));
    agregarAviso('error', `
      <h3>La página se abrió con doble clic (file://)</h3>
      <p>El navegador bloquea la carga de los modelos desde archivos locales. Ábrela con un servidor local:</p>
      <ul>
        <li><strong>VS Code:</strong> clic derecho en <code>index.html</code> → <em>Open with Live Server</em>.</li>
        <li><strong>Python:</strong> en la carpeta del proyecto ejecuta <code>python -m http.server 8000</code> y entra a <code>http://localhost:8000</code>.</li>
      </ul>`);
    return;
  }

  // Caso 2: no cargaron las librerías (sin internet)
  if (typeof tf === 'undefined' || typeof tmImage === 'undefined') {
    TIPOS.forEach((t) => ponerChip(t, 'error', 'no disponible'));
    agregarAviso('error', `
      <h3>No se cargaron las librerías de TensorFlow.js / Teachable Machine</h3>
      <p>Se descargan por internet (CDN jsdelivr). Revisa tu conexión y recarga la página (F5).</p>`);
    return;
  }

  // Caso 3: cargar cada modelo por separado (uno puede fallar sin afectar al otro)
  await Promise.all(TIPOS.map(cargarModelo));

  // Ahora que conocemos las clases reales, actualizamos lo que depende de ellas
  TIPOS.forEach(llenarSelector);
  actualizarBotonPredecir();
  // Ajusta las etiquetas reales de la evaluación a los nombres del modelo
  for (const item of estado.evaluacion) {
    for (const tipo of TIPOS) {
      if (item.real[tipo]) item.real[tipo] = etiquetaPorClave(tipo, claveDe(tipo, item.real[tipo])) || item.real[tipo];
      else item.real[tipo] = etiquetaDesdeNombre(tipo, item.nombre);
    }
  }
  renderInventario();
  renderEvaluacion();
}

/* ===================== 1. DIAGNÓSTICO ===================== */
function llenarSelector(tipo) {
  const select = $('sel-' + tipo);
  const actual = select.value;
  select.innerHTML = `<option value="">— Elige la ${CONFIG.modelos[tipo].nombre.toLowerCase()} —</option>` +
    etiquetasDe(tipo).map((e) => `<option value="${escaparHTML(e)}">${escaparHTML(bonito(e))}</option>`).join('');
  if (etiquetasDe(tipo).includes(actual)) select.value = actual;
}

function actualizarBotonPredecir() {
  const hayModelo = TIPOS.some(modeloListo);
  $('btnPredecir').disabled = !(hayModelo && estado.imagenActual);
}

async function alElegirImagen(evento) {
  const archivo = evento.target.files[0];
  if (!archivo) return;

  let img;
  try {
    img = await cargarImagenDesdeURL(URL.createObjectURL(archivo));
  } catch {
    alert('No se pudo abrir la imagen. Usa un archivo JPG o PNG.');
    return;
  }
  if (estado.imagenActual) URL.revokeObjectURL(estado.imagenActual.src);
  estado.imagenActual = img;
  estado.archivoActual = archivo;

  $('vistaPrevia').src = img.src;
  $('contenedorVista').classList.remove('oculto');
  $('nombreArchivo').textContent = archivo.name;
  $('textoZonaCarga').textContent = 'Cambiar recorte';
  $('avisoLosa07').classList.toggle('oculto', !pareceLosa07(archivo.name));
  $('mensajeRegistro').textContent = '';

  limpiarPrediccion(); // una imagen nueva invalida la predicción anterior
  actualizarBotonPredecir();
}

function limpiarPrediccion() {
  estado.prediccion = null;
  $('resultados').classList.add('oculto');
  $('resultadoVacio').classList.remove('oculto');
  for (const tipo of TIPOS) {
    $('sel-' + tipo).value = '';
    $('sel-' + tipo).disabled = true;
    $('nota-' + tipo).className = 'nota oculto';
  }
  $('btnRegistrar').disabled = true;
  actualizarAccion();
}

async function alPredecir() {
  if (!estado.imagenActual || !TIPOS.some(modeloListo)) return;
  const boton = $('btnPredecir');
  boton.disabled = true;
  boton.textContent = 'Analizando…';

  // Corre los dos modelos sobre la MISMA imagen
  const prediccion = { patologia: null, severidad: null };
  for (const tipo of TIPOS) {
    if (!modeloListo(tipo)) continue;
    try {
      prediccion[tipo] = await predecirCon(tipo, estado.imagenActual);
    } catch (error) {
      console.error(error);
      alert(`Error al predecir con el modelo de ${CONFIG.modelos[tipo].nombre.toLowerCase()}: ${error.message}`);
    }
  }
  estado.prediccion = prediccion;
  boton.textContent = 'Predecir';
  actualizarBotonPredecir();

  // Muestra resultados
  $('resultadoVacio').classList.add('oculto');
  $('resultados').classList.remove('oculto');
  TIPOS.forEach((tipo) => renderPanelResultado(tipo, prediccion[tipo]));

  // Prepara la revisión: los selectores parten con la sugerencia (si la hay)
  for (const tipo of TIPOS) {
    const select = $('sel-' + tipo);
    select.disabled = false;
    select.value = prediccion[tipo] ? prediccion[tipo].claseTop : '';
    actualizarNota(tipo);
  }
  aplicarDescripcionSugerida($('sel-patologia').value);
  actualizarAccion();
  $('btnRegistrar').disabled = false;
}

function renderPanelResultado(tipo, pred) {
  const panel = $('resultado-' + tipo);
  const nombre = CONFIG.modelos[tipo].nombre;

  if (!modeloListo(tipo) || !pred) {
    panel.className = 'panel-resultado panel-resultado--sin-modelo';
    panel.innerHTML = `
      <p class="panel-resultado__titulo">${nombre}</p>
      <p><strong>Sin sugerencia:</strong> el modelo de ${nombre.toLowerCase()} no está disponible.
         Elige la ${nombre.toLowerCase()} manualmente en el formulario.</p>`;
    return;
  }

  panel.className = 'panel-resultado';
  // Barras en el mismo orden que metadata.json
  const barras = pred.probabilidades.map((p) => `
    <div class="barra ${p.className === pred.claseTop ? 'barra--top' : ''}">
      <div class="barra__cabecera">
        <span class="barra__nombre">${escaparHTML(bonito(p.className))}</span>
        <span class="barra__valor">${formatoPorcentaje(p.probability)}</span>
      </div>
      <div class="barra__pista">
        <div class="barra__relleno" style="width:${(p.probability * 100).toFixed(1)}%;background:${colorDe(tipo, p.className)}"></div>
      </div>
    </div>`).join('');

  panel.innerHTML = `
    <p class="panel-resultado__titulo">${nombre} sugerida</p>
    <p class="panel-resultado__clase" style="color:${colorDe(tipo, pred.claseTop)}">${escaparHTML(bonito(pred.claseTop))}</p>
    <p class="panel-resultado__conf">Confianza: ${formatoPorcentaje(pred.confianzaTop)}</p>
    <div class="barras">${barras}</div>`;
}

// Indica si el inspector confirma, corrige o elige manualmente.
function actualizarNota(tipo) {
  const nota = $('nota-' + tipo);
  const elegida = $('sel-' + tipo).value;
  const pred = estado.prediccion ? estado.prediccion[tipo] : null;
  if (!elegida || !estado.prediccion) {
    nota.className = 'nota oculto';
  } else if (!pred) {
    nota.className = 'nota';
    nota.textContent = 'Elegida a mano (sin sugerencia del modelo).';
  } else if (elegida !== pred.claseTop) {
    nota.className = 'nota nota--correccion';
    nota.innerHTML = `Estás <strong>corrigiendo</strong> al modelo (sugirió “${escaparHTML(bonito(pred.claseTop))}”).`;
  } else {
    nota.className = 'nota';
    nota.textContent = 'Confirmas la sugerencia del modelo.';
  }
}

// La acción se calcula SIEMPRE con la severidad del selector (la confirmada).
function actualizarAccion() {
  const caja = $('cajaAccion');
  const severidad = $('sel-severidad').value;
  const clave = claveDe('severidad', severidad);
  if (!severidad) {
    caja.className = 'caja-accion caja-accion--vacia';
    caja.textContent = 'Elige la severidad para ver la acción.';
  } else if (!clave) {
    caja.className = 'caja-accion caja-accion--vacia';
    caja.textContent = `No hay acción configurada para “${bonito(severidad)}”. Revisa CONFIG.acciones en js/app.js.`;
  } else {
    caja.className = 'caja-accion caja-accion--' + clave;
    caja.textContent = CONFIG.acciones[clave];
  }
}

// Pone la descripción sugerida sin pisar lo que el usuario escribió a mano.
function aplicarDescripcionSugerida(patologia) {
  const area = $('descripcion');
  const nueva = descripcionSugerida(patologia);
  if (area.value.trim() === '' || area.value === estado.ultimaSugerencia) area.value = nueva;
  estado.ultimaSugerencia = nueva;
}

function validarFormulario() {
  let valido = true;
  for (const id of ['jiron', 'tramo', 'losa', 'sel-patologia', 'sel-severidad']) {
    const campo = $(id);
    const ok = campo.value.trim() !== '';
    campo.closest('.campo').classList.toggle('campo--invalido', !ok);
    if (!ok) valido = false;
  }
  return valido;
}

function alRegistrar(evento) {
  evento.preventDefault();
  if (!estado.prediccion || !estado.imagenActual) {
    alert('Primero carga un recorte y pulsa "Predecir".');
    return;
  }
  if (!validarFormulario()) {
    $('mensajeRegistro').textContent = 'Completa los campos marcados con *.';
    return;
  }

  const patologia = $('sel-patologia').value;
  const severidad = $('sel-severidad').value;
  const pp = estado.prediccion.patologia;
  const ps = estado.prediccion.severidad;

  const registro = {
    id: nuevoId(),
    codigo: codigoHallazgo(estado.datos.siguiente),
    fecha: new Date().toISOString(),
    jiron: $('jiron').value.trim(),
    tramo: $('tramo').value.trim(),
    losa: $('losa').value.trim(),
    patologia,                         // confirmada por el inspector
    severidad,                         // confirmada por el inspector
    accion: accionPara(severidad),     // calculada con la severidad confirmada
    descripcion: $('descripcion').value.trim(),
    // Lo que sugirió cada modelo (referencia). null = no había modelo.
    patologiaModelo: pp ? pp.claseTop : null,
    confPatologia: pp ? pp.confianzaTop : null,
    corrigioPatologia: pp ? patologia !== pp.claseTop : null,
    severidadModelo: ps ? ps.claseTop : null,
    confSeveridad: ps ? ps.confianzaTop : null,
    corrigioSeveridad: ps ? severidad !== ps.claseTop : null,
    archivo: estado.archivoActual ? estado.archivoActual.name : '',
    miniatura: crearMiniatura(estado.imagenActual)
  };

  estado.datos.registros.push(registro);
  estado.datos.siguiente += 1;
  if (!guardarDatos()) {
    // No se guardó: deshacemos para no mostrar algo que se perdería
    estado.datos.registros.pop();
    estado.datos.siguiente -= 1;
    return;
  }

  renderInventario(`${grupoDe('patologia', patologia)}|${grupoDe('severidad', severidad)}`);
  reiniciarDiagnostico();
  $('mensajeRegistro').innerHTML = `<span class="mensaje-ok">✔ ${registro.codigo} registrado: ${escaparHTML(bonito(patologia))} · ${escaparHTML(bonito(severidad))}.</span>`;
}

// Limpia la imagen y la predicción; conserva jirón, tramo y losa (suelen repetirse).
function reiniciarDiagnostico() {
  if (estado.imagenActual) URL.revokeObjectURL(estado.imagenActual.src);
  estado.imagenActual = null;
  estado.archivoActual = null;
  $('archivoImagen').value = '';
  $('vistaPrevia').removeAttribute('src');
  $('contenedorVista').classList.add('oculto');
  $('nombreArchivo').textContent = '';
  $('textoZonaCarga').textContent = 'Haz clic aquí para elegir un recorte (JPG o PNG)';
  $('avisoLosa07').classList.add('oculto');
  $('descripcion').value = '';
  estado.ultimaSugerencia = '';
  limpiarPrediccion();
  actualizarBotonPredecir();
  actualizarCodigo();
}

function actualizarCodigo() {
  $('codigo').value = codigoHallazgo(estado.datos.siguiente);
}

/* ===================== 2. INVENTARIO ===================== */
function cargarDatos() {
  try {
    const texto = localStorage.getItem(CONFIG.claveStorage);
    if (texto) {
      const datos = JSON.parse(texto);
      if (datos && Array.isArray(datos.registros)) estado.datos = datos;
    }
  } catch (e) {
    console.warn('No se pudo leer el inventario guardado:', e);
  }
}

function guardarDatos() {
  try {
    localStorage.setItem(CONFIG.claveStorage, JSON.stringify(estado.datos));
    return true;
  } catch (e) {
    console.error(e);
    alert('No se pudo guardar: el almacenamiento del navegador está lleno. Exporta el CSV y borra registros antiguos.');
    return false;
  }
}

// Filas/columnas de la tabla de conteo: clases del modelo + otras que existan en registros.
function categoriasConteo(tipo) {
  const lista = etiquetasDe(tipo).map((e) => ({ grupo: grupoDe(tipo, e), etiqueta: e }));
  for (const r of estado.datos.registros) {
    const g = grupoDe(tipo, r[tipo]);
    if (!lista.some((x) => x.grupo === g)) lista.push({ grupo: g, etiqueta: r[tipo] });
  }
  return lista;
}

function renderInventario(celdaNueva = null) {
  const registros = estado.datos.registros;
  const filas = categoriasConteo('patologia');
  const columnas = categoriasConteo('severidad');

  // --- Conteo patología × severidad (con las clases CONFIRMADAS) ---
  const conteo = {};
  for (const r of registros) {
    const k = `${grupoDe('patologia', r.patologia)}|${grupoDe('severidad', r.severidad)}`;
    conteo[k] = (conteo[k] || 0) + 1;
  }

  let html = '<thead><tr><th>Patología \\ Severidad</th>' +
    columnas.map((c) => `<th class="encab-sev" style="background:${colorDe('severidad', c.etiqueta)};color:${colorTextoDe('severidad', c.etiqueta)}">${escaparHTML(bonito(c.etiqueta))}</th>`).join('') +
    '<th>Total</th></tr></thead><tbody>';

  const totalesColumna = columnas.map(() => 0);
  for (const f of filas) {
    let totalFila = 0;
    html += `<tr><td>${chip('patologia', f.etiqueta)}</td>`;
    columnas.forEach((c, i) => {
      const k = `${f.grupo}|${c.grupo}`;
      const n = conteo[k] || 0;
      totalFila += n;
      totalesColumna[i] += n;
      html += `<td class="celda-num ${n ? 'con-valor' : 'cero'} ${k === celdaNueva ? 'celda--animada' : ''}">${n}</td>`;
    });
    html += `<td class="celda-num col-total">${totalFila}</td></tr>`;
  }
  html += '<tr class="fila-total"><td><strong>Total</strong></td>' +
    totalesColumna.map((n) => `<td class="celda-num">${n}</td>`).join('') +
    `<td class="celda-num total-general ${celdaNueva ? 'celda--animada' : ''}">${registros.length}</td></tr></tbody>`;
  $('tablaConteo').innerHTML = html;

  // --- Tabla de hallazgos (más recientes arriba) ---
  const marca = (corrigio) =>
    corrigio === null ? '<span class="marca-correccion">elegida a mano</span>'
      : corrigio ? '<span class="marca-correccion">corregida por el inspector</span>' : '';

  $('cuerpoInventario').innerHTML = [...registros].reverse().map((r) => `
    <tr>
      <td><img class="miniatura" src="${r.miniatura}" alt="Foto ${escaparHTML(r.codigo)}"></td>
      <td class="nowrap"><strong>${escaparHTML(r.codigo)}</strong></td>
      <td>${escaparHTML(r.jiron)}</td>
      <td>${escaparHTML(r.tramo)}</td>
      <td>${escaparHTML(r.losa)}</td>
      <td>${chip('patologia', r.patologia)}${marca(r.corrigioPatologia)}</td>
      <td>${chip('severidad', r.severidad)}${marca(r.corrigioSeveridad)}</td>
      <td class="celda-accion">${escaparHTML(r.accion)}</td>
      <td class="celda-desc">${escaparHTML(r.descripcion)}</td>
      <td class="nowrap">${new Date(r.fecha).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' })}</td>
      <td><button class="boton boton--peligro" data-borrar="${escaparHTML(r.id)}" title="Borrar registro">Borrar</button></td>
    </tr>`).join('');

  $('inventarioVacio').classList.toggle('oculto', registros.length > 0);
  $('btnExportar').disabled = registros.length === 0;
  actualizarCodigo();
}

function alClicTablaInventario(evento) {
  const boton = evento.target.closest('[data-borrar]');
  if (!boton) return;
  const registro = estado.datos.registros.find((r) => r.id === boton.dataset.borrar);
  if (!registro) return;
  if (!confirm(`¿Borrar el hallazgo ${registro.codigo} (${bonito(registro.patologia)} · ${bonito(registro.severidad)})?`)) return;

  estado.datos.registros = estado.datos.registros.filter((r) => r.id !== registro.id);
  // "siguiente" no retrocede: los códigos borrados no se reutilizan.
  guardarDatos();
  renderInventario();
}

function exportarCSV() {
  const registros = estado.datos.registros;
  if (!registros.length) return;

  const siNo = (v) => (v === null || v === undefined) ? 'sin modelo' : (v ? 'sí' : 'no');
  const pct = (v) => (v === null || v === undefined) ? '' : (v * 100).toFixed(1);
  const celda = (valor) => `"${String(valor ?? '').replace(/"/g, '""')}"`;

  const columnas = [
    'codigo', 'fecha', 'jiron', 'tramo', 'losa',
    'patologia', 'severidad', 'accion_recomendada', 'descripcion',
    'patologia_sugerida_modelo', 'confianza_patologia_%', 'corrigio_patologia',
    'severidad_sugerida_modelo', 'confianza_severidad_%', 'corrigio_severidad',
    'archivo'
  ];
  const filas = registros.map((r) => [
    r.codigo, new Date(r.fecha).toLocaleString('es-PE'), r.jiron, r.tramo, r.losa,
    bonito(r.patologia), bonito(r.severidad), r.accion, r.descripcion,
    bonito(r.patologiaModelo ?? ''), pct(r.confPatologia), siNo(r.corrigioPatologia),
    bonito(r.severidadModelo ?? ''), pct(r.confSeveridad), siNo(r.corrigioSeveridad),
    r.archivo
  ].map(celda).join(','));

  // El BOM (﻿) hace que Excel muestre bien tildes y ñ.
  const contenido = '﻿' + [columnas.map(celda).join(','), ...filas].join('\r\n');
  const blob = new Blob([contenido], { type: 'text/csv;charset=utf-8' });
  const enlace = document.createElement('a');
  enlace.href = URL.createObjectURL(blob);
  enlace.download = `inventario_pci_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
}

/* ===================== 3. EVALUACIÓN LOSA 07 ===================== */

// Lee la etiqueta real del nombre: L07_rotura_esquina_leve_01.jpg
function etiquetaDesdeNombre(tipo, nombre) {
  const sinExtension = nombre.replace(/\.[^.]+$/, '');
  return etiquetaPorClave(tipo, claveDe(tipo, sinExtension));
}

function alAgregarFotosEval(evento) {
  for (const archivo of evento.target.files) {
    const real = {};
    const leido = {};
    for (const tipo of TIPOS) {
      real[tipo] = etiquetaDesdeNombre(tipo, archivo.name);
      leido[tipo] = real[tipo] !== '';
    }
    estado.evaluacion.push({
      id: nuevoId(),
      nombre: archivo.name,
      url: URL.createObjectURL(archivo),
      real,
      leido,
      pred: { patologia: null, severidad: null },
      conf: { patologia: null, severidad: null }
    });
  }
  evento.target.value = ''; // permite volver a elegir los mismos archivos
  renderEvaluacion();
}

function limpiarEvaluacion() {
  estado.evaluacion.forEach((item) => URL.revokeObjectURL(item.url));
  estado.evaluacion = [];
  $('progresoEval').textContent = '';
  $('filtroErrores').checked = false;
  renderEvaluacion();
}

// 'ok' | 'error' | null (si falta predicción o etiqueta real)
function resultadoDe(item, tipo) {
  if (!item.pred[tipo] || !item.real[tipo]) return null;
  return item.pred[tipo] === item.real[tipo] ? 'ok' : 'error';
}

function renderEvaluacion() {
  const items = estado.evaluacion;
  const soloErrores = $('filtroErrores').checked;
  const visibles = soloErrores ? items.filter((i) => TIPOS.some((t) => resultadoDe(i, t) === 'error')) : items;

  const selector = (item, tipo) => `
    <select data-id="${item.id}" data-tipo="${tipo}">
      <option value="">— elegir —</option>
      ${etiquetasDe(tipo).map((e) => `<option value="${escaparHTML(e)}" ${e === item.real[tipo] ? 'selected' : ''}>${escaparHTML(bonito(e))}</option>`).join('')}
    </select>
    ${!item.real[tipo] ? '<span class="origen-etiqueta origen-etiqueta--falta">falta la etiqueta</span>'
      : item.leido[tipo] ? '<span class="origen-etiqueta">leída del nombre</span>' : ''}`;

  const celdasTipo = (item, tipo) => {
    if (!modeloListo(tipo)) {
      return `<td>${selector(item, tipo)}</td><td colspan="2" class="texto-tenue">modelo no cargado</td>`;
    }
    const res = resultadoDe(item, tipo);
    const pred = item.pred[tipo]
      ? `${chip(tipo, item.pred[tipo])}<span class="origen-etiqueta">${formatoPorcentaje(item.conf[tipo])}</span>`
      : '<span class="texto-tenue">—</span>';
    const marca = res === 'ok' ? '<span class="resultado-ok">✔ Acierto</span>'
      : res === 'error' ? '<span class="resultado-error">✘ Error</span>'
      : '<span class="texto-tenue">pendiente</span>';
    return `<td>${selector(item, tipo)}</td><td>${pred}</td><td>${marca}</td>`;
  };

  $('cuerpoEval').innerHTML = visibles.map((item) => {
    const hayError = TIPOS.some((t) => resultadoDe(item, t) === 'error');
    const avisoLosa = pareceLosa07(item.nombre) ? '' :
      '<span class="origen-etiqueta origen-etiqueta--falta">⚠ el nombre no indica losa 07</span>';
    return `
      <tr class="${hayError ? 'fila-error' : ''}">
        <td><img class="miniatura" src="${item.url}" alt="${escaparHTML(item.nombre)}"></td>
        <td>${escaparHTML(item.nombre)}${avisoLosa}</td>
        ${celdasTipo(item, 'patologia')}
        ${celdasTipo(item, 'severidad')}
      </tr>`;
  }).join('');

  $('evalVacio').classList.toggle('oculto', items.length > 0);
  $('btnEvaluar').disabled = !TIPOS.some(modeloListo) || items.length === 0;
  $('btnLimpiarEval').disabled = items.length === 0;
  $('filtroErroresCont').classList.toggle('oculto', !items.some((i) => TIPOS.some((t) => i.pred[t])));
  renderResultadosEval();
}

function alCambiarEtiquetaReal(evento) {
  const { id, tipo } = evento.target.dataset;
  const item = estado.evaluacion.find((i) => i.id === id);
  if (!item || !tipo) return;
  item.real[tipo] = evento.target.value;
  item.leido[tipo] = false;
  renderEvaluacion(); // recalcula las métricas con la etiqueta corregida
}

async function evaluar() {
  const tiposActivos = TIPOS.filter(modeloListo);
  if (!tiposActivos.length) return;
  const items = estado.evaluacion;

  // Toda foto necesita su etiqueta real para cada modelo que se va a evaluar
  for (const tipo of tiposActivos) {
    const faltan = items.filter((i) => !i.real[tipo]).length;
    if (faltan) {
      alert(`Hay ${faltan} foto(s) sin etiqueta real de ${CONFIG.modelos[tipo].nombre.toLowerCase()}. Elígela en la tabla.`);
      return;
    }
  }

  $('btnEvaluar').disabled = true;
  for (let i = 0; i < items.length; i++) {
    $('progresoEval').textContent = `Evaluando ${i + 1} de ${items.length}…`;
    try {
      const img = await cargarImagenDesdeURL(items[i].url);
      for (const tipo of tiposActivos) {
        const p = await predecirCon(tipo, img);
        items[i].pred[tipo] = p.claseTop;
        items[i].conf[tipo] = p.confianzaTop;
      }
    } catch (e) {
      console.error(e);
    }
  }
  $('progresoEval').textContent = `Evaluación terminada: ${items.length} foto(s) procesadas.`;
  renderEvaluacion();
}

// Métricas + matriz de confusión de UN modelo
function bloqueMetricas(tipo) {
  const nombre = CONFIG.modelos[tipo].nombre;
  if (!modeloListo(tipo)) {
    return `<div class="tarjeta bloque-eval"><h3>${nombre}</h3>
      <p class="texto-tenue">El modelo de ${nombre.toLowerCase()} no está cargado; no se evalúa.</p></div>`;
  }
  const listos = estado.evaluacion.filter((i) => resultadoDe(i, tipo) !== null);
  if (!listos.length) return '';

  const aciertos = listos.filter((i) => resultadoDe(i, tipo) === 'ok').length;
  const clases = etiquetasDe(tipo);
  const matriz = clases.map(() => clases.map(() => 0));
  for (const item of listos) {
    const f = clases.indexOf(item.real[tipo]);
    const c = clases.indexOf(item.pred[tipo]);
    if (f >= 0 && c >= 0) matriz[f][c] += 1;
  }

  let tabla = '<thead><tr><th>Real \\ Predicho</th>' +
    clases.map((c) => `<th>${escaparHTML(bonito(c))}</th>`).join('') +
    '<th>Total</th><th>% acierto</th></tr></thead><tbody>';
  matriz.forEach((fila, f) => {
    const total = fila.reduce((a, b) => a + b, 0);
    tabla += `<tr><td>${chip(tipo, clases[f])}</td>`;
    fila.forEach((n, c) => {
      tabla += `<td class="celda-num ${n === 0 ? 'cero' : (f === c ? 'diag' : 'confusion')}">${n}</td>`;
    });
    tabla += `<td class="celda-num col-total">${total}</td>
      <td class="celda-num">${total ? ((fila[f] / total) * 100).toFixed(1) + ' %' : '—'}</td></tr>`;
  });
  tabla += '</tbody>';

  return `
    <div class="tarjeta bloque-eval">
      <h3>${nombre}</h3>
      <div class="metricas">
        <div class="metrica"><span>${listos.length}</span><small>Fotos evaluadas</small></div>
        <div class="metrica metrica--ok"><span>${aciertos}</span><small>Aciertos</small></div>
        <div class="metrica metrica--error"><span>${listos.length - aciertos}</span><small>Errores</small></div>
        <div class="metrica metrica--destacada"><span>${((aciertos / listos.length) * 100).toFixed(1)} %</span><small>Accuracy</small></div>
      </div>
      <p class="texto-tenue">Matriz de confusión · filas = etiqueta real · columnas = predicción. La diagonal verde son los aciertos.</p>
      <div class="tabla-scroll"><table class="tabla matriz">${tabla}</table></div>
    </div>`;
}

function renderResultadosEval() {
  const algunaPrediccion = estado.evaluacion.some((i) => TIPOS.some((t) => i.pred[t]));
  if (!algunaPrediccion) { $('resultadosEval').innerHTML = ''; return; }

  // Si se evaluaron los dos modelos: ¿cuántas fotos tienen ambas etiquetas correctas?
  let resumen = '';
  const completas = estado.evaluacion.filter((i) => TIPOS.every((t) => resultadoDe(i, t) !== null));
  if (TIPOS.every(modeloListo) && completas.length) {
    const ambas = completas.filter((i) => TIPOS.every((t) => resultadoDe(i, t) === 'ok')).length;
    resumen = `<div class="resumen-ambas">Patología <strong>y</strong> severidad correctas a la vez:
      <strong>${ambas} de ${completas.length}</strong> (${((ambas / completas.length) * 100).toFixed(1)} %)</div>`;
  }
  $('resultadosEval').innerHTML = resumen + TIPOS.map(bloqueMetricas).join('');
}

/* ===================== ARRANQUE ===================== */
function conectarEventos() {
  $('archivoImagen').addEventListener('change', alElegirImagen);
  $('btnPredecir').addEventListener('click', alPredecir);
  $('sel-patologia').addEventListener('change', () => {
    aplicarDescripcionSugerida($('sel-patologia').value);
    actualizarNota('patologia');
  });
  $('sel-severidad').addEventListener('change', () => {
    actualizarAccion();
    actualizarNota('severidad');
  });
  $('formRegistro').addEventListener('submit', alRegistrar);
  for (const id of ['jiron', 'tramo', 'losa', 'sel-patologia', 'sel-severidad']) {
    const quitarMarca = () => $(id).closest('.campo').classList.remove('campo--invalido');
    $(id).addEventListener('input', quitarMarca);
    $(id).addEventListener('change', quitarMarca);
  }
  $('cuerpoInventario').addEventListener('click', alClicTablaInventario);
  $('btnExportar').addEventListener('click', exportarCSV);

  $('archivosEval').addEventListener('change', alAgregarFotosEval);
  $('btnEvaluar').addEventListener('click', evaluar);
  $('btnLimpiarEval').addEventListener('click', limpiarEvaluacion);
  $('cuerpoEval').addEventListener('change', alCambiarEtiquetaReal);
  $('filtroErrores').addEventListener('change', renderEvaluacion);
}

document.addEventListener('DOMContentLoaded', () => {
  conectarEventos();
  cargarDatos();
  TIPOS.forEach(llenarSelector);
  renderInventario();
  renderEvaluacion();
  actualizarCodigo();
  iniciarModelos(); // asíncrono: la página se puede usar mientras carga
});
