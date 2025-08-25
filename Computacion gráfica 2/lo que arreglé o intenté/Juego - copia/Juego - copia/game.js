// ====== Explicación general ======
// Este archivo implementa un juego simple con THREE.js donde una bola debe
// permanecer sobre un plato que se inclina. La física es simplificada:
// - La posición horizontal de la bola se actualiza por velocidad (velBola.x/z).
// - La velocidad vertical velBola.y se modifica por gravedad y se corrige cuando
//   la bola "toca" el plano inclinado del plato.
// - La interacción con las flechas modifica velBola.x/z (aceleración instantánea).
// - El plato "sigue" a la bola inclinándose ligeramente según la posición de la bola,
//   dando la sensación de equilibrio.
// Matemáticas usadas (resumen):
// 1) Normal del plano del plato en coordenadas mundo:
//    n_world = R * (0,1,0)  donde R es la rotación del plato (applyEuler).
//    Esto transforma la normale local (0,1,0) al espacio global.
// 2) Distancia firmada del centro de la bola al plano:
//    d = (p_bola - p_plato) · n_world
//    (producto punto: proyecta el vector sobre la normal).
//    - Si d > radioBola, la bola está por encima del plano (separada).
//    - Si d <= radioBola, la bola intersecta o toca el plano.
// 3) Proyección del vector sobre el plano (pos en el plano):
//    vEnPlano = v - n * d  (restamos la componente normal).
//    rEnPlano = |vEnPlano|  (distancia radial en el plano al centro del plato).
// 4) Si rEnPlano > radioPlato → bola cae por el borde.
// 5) Cuando hay penetración se corrige moviendo la bola a lo largo de la normal:
//    traslación = n * (radioBola - d)
// 6) Componente tangencial de la gravedad (fuerza que hace rodar la bola):
//    gTang = gVec - (gVec · n) n
//    (restamos la componente normal de la gravedad para obtener sólo la tangencial).
//
// Además se usan:
// - Lerp (interpolación lineal) para el movimiento suave de la cámara y la rotación
//   del plato (aproximación de amortiguamiento).
// - Ruido suavizado 1D para generar viento (interpola valores pseudo-aleatorios).
//
// Los comentarios dentro del código explican cada bloque con más detalle.

// ====== Elementos de la Interfaz (UI) ======
const menu = document.getElementById('menu');
const instrucciones = document.getElementById('instructions');
const hud = document.getElementById('hud');
const btnJugar = document.getElementById('playBtn');
const btnInstrucciones = document.getElementById('instructionsBtn');
const btnVolver = document.getElementById('backBtn');
const btnReiniciar = document.getElementById('restartBtn');
const btnEjes = document.getElementById('toggleAxesBtn');
const btnCamara = document.getElementById('cameraBtn');
const etiquetaPuntaje = document.getElementById('score');
const etiquetaDificultad = document.getElementById('difficulty');
const etiquetaRadioPlato = document.getElementById('plateSize');
const anillo = document.getElementById('ringTimer');
const textoAnillo = document.getElementById('ringText');
const contenedorJuego = document.getElementById('gameContainer');

// ====== Elementos básicos de THREE.js ======
let escena, camara, renderizador;
let plato, bola, ejes;
let radioPlato = 3.0;
let sombrasActivadas = true;
let radioBola = 0.35; // radio de la esfera (se usa para evitar penetración visible)


// Una velocidad máxima para más equilibrio y control
const VEL_MAX = 0.25;

// Estado del juego
// posBola contiene las coordenadas horizontales "fuente de verdad" (x,z).
// La altura (y) de la malla de la bola se maneja por separado en bola.position.y
let posBola = { x: 0, z: 0 };
let velBola = { x: 0, z: 0, y: 0 };
let jugando = false;
let puntaje = 0;
let ejesVisibles = false;
let intervaloPuntaje, intervaloDificultad;
let dificultad = 1;
let camaraDinamica = false;
let enCaida = false;

//contacto de bola con plato
let tmpV;

//Para que el plato arranque con las teclas
let juegoArrancado = false;

// Viento (afecta velBola.x/z)
let viento = { x: 0, z: 0 };
let tiempoViento = 0;

// Constantes físicas globales y vectores temporales para evitar crear objetos cada frame
const G = 0.01; // magnitud de la "gravedad" usada para la componente vertical
let tmpA, tmpB, tmpC; // vectores temporales inicializados en configurarEscena

//tolerancias numéricas para contacto y estabilidad
const CONTACT_EPS = 1e-4;
const CONTACT_SLOP = 5e-4;
const SLEEP_SPEED = 1e-3;
const BORDE_HISTERESIS = 0.015;

// Constantes plato
let rotObjetivo = { x: 0, z: 0 };
const ROT_MAX  = Math.PI / 4;   // ±45°
const ROT_PASO = Math.PI / 90;  // ~2° por frame

// Constantes teclado
const teclas = { left:false, right:false, up:false, down:false };


// ====== Funciones auxiliares ======
function mostrar(el) {
    el.classList.remove('hidden');
    el.classList.add('visible');
}

function ocultar(el) {
    el.classList.add('hidden');
    el.classList.remove('visible');
}

// ====== Al cargar la página ======
window.onload = () => {
    mostrar(menu);
    ocultar(instrucciones);
    ocultar(hud);
};

// ====== Eventos de la Interfaz ======
btnJugar.onclick = () => {
    ocultar(menu);
    ocultar(instrucciones);
    mostrar(hud);
    iniciarJuego();
};

btnInstrucciones.onclick = () => {
    ocultar(menu);
    mostrar(instrucciones);
};

btnVolver.onclick = () => {
    ocultar(instrucciones);
    mostrar(menu);
};

btnReiniciar.onclick = reiniciarJuego;

btnEjes.onclick = () => {
    ejesVisibles = !ejesVisibles;
    if (ejes) ejes.visible = ejesVisibles;
};

btnCamara.onclick = () => {
    camaraDinamica = !camaraDinamica;
    btnCamara.textContent = `Cámara: ${camaraDinamica ? 'Dinámica' : 'Fija'}`;
};

function iniciarJuego() {
    // Reiniciar valores iniciales
    puntaje = 0;
    dificultad = 1;
    radioPlato = 3.0;
    posBola = { x: 0, z: 0 };
    velBola = { x: 0, z: 0, y: 0 };
    etiquetaPuntaje.textContent = puntaje.toString();
    etiquetaDificultad.textContent = dificultad.toString();
    etiquetaRadioPlato.textContent = radioPlato.toFixed(1);
    enCaida = false;

    jugando = true;
    configurarEscena();
    animar();

    // >>> CAMBIO: no arrancar todavía – esperar primera flecha
    juegoArrancado = false;
    if (intervaloPuntaje) clearInterval(intervaloPuntaje);
    if (intervaloDificultad) clearInterval(intervaloDificultad);

    function arrancarContadores() {
        if (juegoArrancado) return;
        juegoArrancado = true;

        // Intervalo para el puntaje (cada segundo suma 1)
        intervaloPuntaje = setInterval(() => {
            if (!jugando) return;
            puntaje += 1;
            etiquetaPuntaje.textContent = puntaje.toString();
            const grados = Math.min(360, (puntaje % 60) * 6);
            anillo.style.setProperty('--progress', `${grados}deg`);
            textoAnillo.textContent = `${puntaje}s`;
        }, 1000);

        // Intervalo para dificultad
        intervaloDificultad = setInterval(() => {
            if (!jugando) return;
            dificultad += 1;
            etiquetaDificultad.textContent = dificultad.toString();
            radioPlato = Math.max(2.0, radioPlato - 0.1); // puedes ajustar a tu gusto
            if (plato) {
                const nuevaGeo = new THREE.CylinderGeometry(radioPlato, radioPlato, 0.25, 48);
                plato.geometry.dispose();
                plato.geometry = nuevaGeo;
            }
            etiquetaRadioPlato.textContent = radioPlato.toFixed(1);
        }, 20000);
    }

    // >>> CAMBIO: exponemos el arrancador para usarlo desde manejarTeclas
    window._arrancarContadores = arrancarContadores;
}

// ====== Teclado ======
// Las flechas controlan SOLO la rotación del plato (no tocan velBola).
function manejarTeclas(e) {
    if (!jugando) return;

    // arrancar contadores/física en la primera flecha (tu lógica actual)
    if (
        !juegoArrancado &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown')
    ) {
        if (window._arrancarContadores) window._arrancarContadores();
    }

    if (e.key === 'ArrowLeft')  { teclas.left  = true;  e.preventDefault(); }
    else if (e.key === 'ArrowRight') { teclas.right = true;  e.preventDefault(); }
    else if (e.key === 'ArrowUp')    { teclas.up    = true;  e.preventDefault(); }
    else if (e.key === 'ArrowDown')  { teclas.down  = true;  e.preventDefault(); }
}

// al soltar, se detiene el giro; el plato queda con el ángulo alcanzado
function soltarTeclas(e) {
    if (e.key === 'ArrowLeft')  teclas.left  = false;
    else if (e.key === 'ArrowRight') teclas.right = false;
    else if (e.key === 'ArrowUp')    teclas.up    = false;
    else if (e.key === 'ArrowDown')  teclas.down  = false;
}



// ====== Bucle del Juego ======
// Aquí se actualiza la física y se renderiza la escena cada frame.
function animar() {
    if (!jugando) return;
    requestAnimationFrame(animar);

    // >>> CAMBIO: hasta que no arranque, renderiza sin integrar física/tiempo
    if (!juegoArrancado) {
        // Mantén la cámara/escena como quieras; no toques posiciones/velocidades aquí
        renderizador.render(escena, camara);
        return;
    }

    // ----- Física básica -----
    // Gravedad vertical
    velBola.y -= G;

    // Fricción aplicada en los ejes horizontales (reduce velocidad con el tiempo)
    const friccion = 0.985 - Math.min(0.004 * (dificultad - 1), 0.01);
    velBola.x *= friccion;
    velBola.z *= friccion;

    // ----- Viento (ruido) -----
    // Se genera con ruidoSuave (interpolado) y afecta suavemente la velocidad.
    tiempoViento += 0.01 + dificultad * 0.001;
    viento.x = ruidoSuave(tiempoViento) * (0.02 + 0.004 * dificultad);
    viento.z = ruidoSuave(tiempoViento + 100) * (0.02 + 0.004 * dificultad);
    velBola.x += viento.x * 0.05;
    velBola.z += viento.z * 0.05;



    // ----- Integración simple de posición -----
    posBola.x += velBola.x;
    posBola.z += velBola.z;
    bola.position.y += velBola.y;

    // ----- Colisión con el plato (matemáticas principales) -----
    // Usamos vectores temporales tmpA,tmpB,tmpC para evitar allocations por frame.
    {
        // 1) Normal del plato en coordenadas mundo:
        //    partimos de la normal local (0,1,0) y aplicamos la rotación del plato.
        tmpA.set(0, 1, 0).applyQuaternion(plato.quaternion).normalize(); // n_world

        // 2) Posición de la bola en mundo (usando posBola.x/z y la altura actual)
        tmpB.set(posBola.x, bola.position.y, posBola.z);

        // 3) Vector desde el centro del plato hasta la bola: v = p_bola - p_plato
        tmpB.sub(plato.position);

        // 4) Distancia firmada desde el plano del plato hasta el centro de la bola:
        //    d = v · n_world  (producto punto)
        const distanciaAlPlano = tmpB.dot(tmpA);

        // 5) Proyección de v sobre el plano (eliminamos la componente normal):
        //    vEnPlano = v - n * d
        tmpC.copy(tmpA).multiplyScalar(distanciaAlPlano);
        tmpB.sub(tmpC);
        const rEnPlano = tmpB.length(); // radio en el plano (distancia radial al centro)

        // 6) Comprobación del borde: si rEnPlano > radioPlato → cae por el borde
        if (rEnPlano > radioPlato + BORDE_HISTERESIS || enCaida) { // >>> CAMBIO: bloqueo de caída
            enCaida = true; // >>> CAMBIO: desde ahora ignora contacto con el plato
            // Si cae, simplemente bajamos la bola (caída libre) hasta que toque el "suelo"
            bola.position.y -= 0.12;
            // >>> CAMBIO: amortigua un poco la horizontal durante la caída para estabilidad visual
            velBola.x *= 0.995;
            velBola.z *= 0.995;
            if (bola.position.y <= 0) return perderJuego();
        } else {
            // 7) Si la bola intersecta o roza el plano (d <= radioBola) la corregimos:
            if (distanciaAlPlano <= radioBola + CONTACT_EPS) {
                // penetración = radioBola - d  (si d < radioBola hay penetración)
                const penetracion = (radioBola - distanciaAlPlano) + CONTACT_SLOP;
                if (penetracion > 0) {
                    // bola.position += n_world * penetracion
                    bola.position.addScaledVector(tmpA, penetracion);
                }

                // 8) Calculamos la componente tangencial de la gravedad para que la bola ruede:
                //    gVec = (0, -G, 0)
                //    gTang = gVec - (gVec · n) n
                tmpB.set(0, -G, 0);
                const dot = tmpB.dot(tmpA);
                tmpC.copy(tmpA).multiplyScalar(dot);
                tmpB.sub(tmpC); // tmpB ahora contiene gTang

                // Aplicar esa aceleración tangencial a la velocidad horizontal
                velBola.x += tmpB.x;
                velBola.z += tmpB.z;

                // >>> CAMBIO: si por cualquier razón estamos por debajo del plano, considerar caída
                if (distanciaAlPlano < -radioBola - CONTACT_EPS) {
                    enCaida = true;
                }

                // >>> CAMBIO: proyección de la velocidad sobre el plano (evita atravesar el plato)
                // v' = v - n*(v·n)  ⇒ eliminamos la componente normal hacia el plato
                tmpV.set(velBola.x, velBola.y, velBola.z);
                const vn = tmpV.dot(tmpA);
                tmpV.addScaledVector(tmpA, -vn);   // deja v tangencial al plato
                velBola.x = tmpV.x;
                velBola.y = tmpV.y;
                velBola.z = tmpV.z;


                // pequeña fricción tangencial para simular rozamiento
                velBola.x *= 0.995;
                velBola.z *= 0.995;

                // anulamos velocidad vertical mientras está "pegada" al plato
                velBola.y = Math.max(0, velBola.y);
            } else {
                // Si está cerca pero no tocando exactamente, amortiguamos la componente Y
                // para evitar que la bola parezca "flotar".
                velBola.y *= 0.98;
            }
        }


        // >>> CAMBIO: clamp de velocidad horizontal
        velBola.x = THREE.MathUtils.clamp(velBola.x, -VEL_MAX, VEL_MAX);
        velBola.z = THREE.MathUtils.clamp(velBola.z, -VEL_MAX, VEL_MAX);
    }

    // ----- El plato "sigue" a la bola (retroalimentación visual) -----
    // >>> CAMBIO: control tipo Labyrinth por flechas (limite ±45°)
    if (teclas.left)  rotObjetivo.z = Math.min( ROT_MAX,  rotObjetivo.z + ROT_PASO);
    if (teclas.right) rotObjetivo.z = Math.max(-ROT_MAX,  rotObjetivo.z - ROT_PASO);
    if (teclas.up)    rotObjetivo.x = Math.max(-ROT_MAX,  rotObjetivo.x - ROT_PASO);
    if (teclas.down)  rotObjetivo.x = Math.min( ROT_MAX,  rotObjetivo.x + ROT_PASO);

    // Interpolamos suavemente hacia la rotación objetivo (con deadzone)
    const DEAD_ROT = 0.0007;
    const dx = rotObjetivo.x - plato.rotation.x;
    const dz = rotObjetivo.z - plato.rotation.z;
    plato.rotation.x += (Math.abs(dx) < DEAD_ROT ? 0 : dx * 0.18);
    plato.rotation.z += (Math.abs(dz) < DEAD_ROT ? 0 : dz * 0.18);

    // ----- Cámara -----
    if (camaraDinamica) {
        // Cámara sigue suavemente a la bola (lerp)
        const deseadoX = bola.position.x,
            deseadoZ = bola.position.z + 12;
        camara.position.lerp(tmpA.set(deseadoX, 6, deseadoZ), 0.06);
        camara.lookAt(bola.position.x, 3, bola.position.z);
    } else {
        camara.position.set(0, 6, 12);
        camara.lookAt(0, 3, 0);
    }

    // Renderizamos la escena
    renderizador.render(escena, camara);
}

// ====== TODO LO QUE NO SE TRATE DE FISICAS ======

// ====== Perder ======
function perderJuego() {
    if (!jugando) return;
    jugando = false;
    clearInterval(intervaloPuntaje);
    clearInterval(intervaloDificultad);
    setTimeout(() => {
        alert(`¡Perdiste!\nPuntaje: ${puntaje}s\nDificultad alcanzada: ${dificultad}`);
        reiniciarJuego();
    }, 100);
}

// ======= Utilidades ======

// Crear textura de madera procedural (simple): dibuja bandas y vetas en un canvas.
function crearTexturaMadera(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#7b5428';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y++) {
        const t = y / h;
        const ruido = (Math.sin(t * 40) + Math.sin(t * 9 + 1.7) * .5 + Math.sin(t * 3.2 + .6) * .25) * 6;
        const tono = Math.floor(25 + 18 * (Math.sin(t * 18 + ruido * 0.2) + 1));
        ctx.fillStyle = `rgba(${90+tono}, ${55+tono*0.6}, ${30+tono*0.4}, 0.18)`;
        ctx.fillRect(0, y, w, 1);
    }
    ctx.fillStyle = 'rgba(0,0,0,.08)';
    for (let i = 1; i < 4; i++) {
        const y = Math.round((h / 4) * i + Math.sin(i * 1.7) * 10);
        ctx.fillRect(0, y, w, 1);
    }
    const textura = new THREE.CanvasTexture(canvas);
    textura.anisotropy = 8;
    return textura;
}

// Ruido suavizado (1D) para viento
// - Genera dos valores pseudoaleatorios a partir de i y i+1
// - Interpola con fade (u = f*f*(3-2f)) para suavizar la transición
function ruidoSuave(t) {
    const i = Math.floor(t);
    const f = t - i;
    const a = pseudoAleatorio(i);
    const b = pseudoAleatorio(i + 1);
    const u = f * f * (3 - 2 * f); // fade (smoothstep) para suavizar
    return a * (1 - u) + b * u;
}

// Pseudo-aleatorio determinista en [-1,1] a partir de un entero n
// (no es criptográficamente seguro; sirve para ruido reproducible)
function pseudoAleatorio(n) {
    let x = Math.sin(n * 127.1) * 43758.5453;
    return (x - Math.floor(x)) * 2 - 1; // [-1,1]
}

// ====== Ajustar pantalla ======
function ajustarPantalla() {
    if (!renderizador || !camara) return;
    camara.aspect = window.innerWidth / window.innerHeight;
    camara.updateProjectionMatrix();
    renderizador.setSize(window.innerWidth, window.innerHeight);
}

// ====== Configuración de la Escena ======
// Aquí se crean cámara, renderizador, luces y mallas (plato y bola).
// También inicializamos vectores temporales para evitar crear nuevos objetos cada frame.
function configurarEscena() {
    escena = new THREE.Scene();
    escena.fog = new THREE.FogExp2(0x0b1020, 0.03);

    // Cámara: perspectiva estándar
    const aspecto = window.innerWidth / window.innerHeight;
    camara = new THREE.PerspectiveCamera(60, aspecto, 0.1, 100);
    camara.position.set(0, 6, 12);
    camara.lookAt(0, 3, 0);

    // Renderizador: habilitamos sombras
    renderizador = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderizador.setSize(window.innerWidth, window.innerHeight);
    renderizador.shadowMap.enabled = sombrasActivadas;
    renderizador.shadowMap.type = THREE.PCFSoftShadowMap;
    contenedorJuego.appendChild(renderizador.domElement);

    // Luces
    const luzAmbiente = new THREE.AmbientLight(0xffe7c5, 0.35);
    escena.add(luzAmbiente);

    const luzPunto = new THREE.PointLight(0xffffff, 1.1, 100);
    luzPunto.position.set(5, 9, 5);
    luzPunto.castShadow = true;
    escena.add(luzPunto);

    const luzSpot = new THREE.SpotLight(0x7fb5ff, 0.7, 40, Math.PI / 5, 0.3, 1.5);
    luzSpot.position.set(-6, 10, -2);
    luzSpot.target = new THREE.Object3D();
    luzSpot.target.position.set(0, 3, 0);
    escena.add(luzSpot.target);
    luzSpot.castShadow = true;
    escena.add(luzSpot);

    // Plato con textura de madera procedural
    const geoPlato = new THREE.CylinderGeometry(radioPlato, radioPlato, 0.25, 48);
    const texMadera = crearTexturaMadera(512, 512);
    texMadera.wrapS = texMadera.wrapT = THREE.RepeatWrapping;
    const matPlato = new THREE.MeshStandardMaterial({ map: texMadera, roughness: .5, metalness: .05 });
    plato = new THREE.Mesh(geoPlato, matPlato);
    // Colocamos el plato a una altura fija (y = 3)
    plato.position.y = 3;
    plato.castShadow = true;
    plato.receiveShadow = true;
    escena.add(plato);

    // Bola (esfera)
    const geoBola = new THREE.SphereGeometry(radioBola, 32, 32);
    const matBola = new THREE.MeshStandardMaterial({ color: 0x4caf50, metalness: 0.65, roughness: 0.2 });
    bola = new THREE.Mesh(geoBola, matBola);
    bola.castShadow = true;
    bola.receiveShadow = true;
    escena.add(bola);

    // Ejes (para debug)
    ejes = new THREE.AxesHelper(5);
    ejes.visible = ejesVisibles;
    escena.add(ejes);

    // >>> FIX: que aparezca ya “tocando” el plato (visible antes de arrancar)
    bola.position.set(0, plato.position.y + radioBola + 0.001, 0);
    posBola.x = 0;
    posBola.z = 0;

    // Inicializar vectores temporales (evita allocations por frame)
    tmpA = new THREE.Vector3();
    tmpB = new THREE.Vector3();
    tmpC = new THREE.Vector3();
    tmpV = new THREE.Vector3();

    // Guardar referencias a los handlers para poder removerlos al reiniciar
    window._resizeHandler = ajustarPantalla;
    window._keydownHandler = manejarTeclas;
    window._keyupHandler   = soltarTeclas;
    window.addEventListener('resize', window._resizeHandler);
    document.addEventListener('keydown', window._keydownHandler);
    document.addEventListener('keyup', window._keyupHandler);

//---------------------Parte de la animacion del plato-----------------

    // Animación inicial del plato: parte inclinado y vuelve a plano suavemente.
    // Esta animación usa easing para que el movimiento inicial sea más natural.
    plato.rotation.x = 0.15;
    plato.rotation.z = -0.12;
    setTimeout(() => {
        const pasos = 30;
        let i = 0;
        const rx0 = plato.rotation.x,
            rz0 = plato.rotation.z;
        const anim = setInterval(() => {
            i++;
            const t = i / pasos;
            const suavizado = 1 - Math.pow(1 - t, 3); // easing cúbico invertido
            plato.rotation.x = rx0 * (1 - suavizado);
            plato.rotation.z = rz0 * (1 - suavizado);
            if (i >= pasos) clearInterval(anim);
        }, 16);
    }, 300);
}

function reiniciarJuego() {
    clearInterval(intervaloPuntaje);
    clearInterval(intervaloDificultad);
    jugando = false;
    // remover listeners añadidos en configurarEscena
    if (window._resizeHandler) window.removeEventListener('resize', window._resizeHandler);
    if (window._keydownHandler) document.removeEventListener('keydown', window._keydownHandler);
    if (window._keyupHandler) document.removeEventListener('keyup', window._keyupHandler);

    window._resizeHandler = null;
    window._keydownHandler = null;
    window._keyupHandler = null;

    if (renderizador) renderizador.dispose();
    if (contenedorJuego) contenedorJuego.innerHTML = '';
    iniciarJuego();
}
