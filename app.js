/* Interfaz de la app de gastos. Todo el estado vive en localStorage del teléfono. */
(function () {
  'use strict';
  const C = window.Calc;
  const CLAVE = 'gastos-app.v1';          // la clave no cambia entre versiones de datos: normalizar() migra
  const VERSION_APP = '3.0.0';

  let S = null;                 // estado (ver Calc.estadoVacio)
  let vista = 'inicio';
  let mesSel = C.mesActual();
  let subCuentas = 'mes';       // mes | fijas | deudas | adicionales
  let subGastos = 'lista';      // lista | analisis
  let filtroCat = '';
  let paso = 0;                 // paso del asistente
  let verMas = false;           // Inicio: secciones extra abiertas
  let secAj = '';               // Ajustes: grupo abierto ('' = índice)
  let vistaPrevia = '';         // para animar solo al cambiar de pantalla
  let deshacer = null;          // copia del estado antes de un borrado

  const $ = sel => document.querySelector(sel);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let oculto = localStorage.getItem('gastos-app.v1.oculto') === '1';
  const P = n => oculto ? '$ •••••' : C.fmtCLP(n);     // para mostrar
  const PV = C.fmtCLP;                                    // para el valor de un campo (nunca se oculta)
  const catDe = id => S.categorias.find(c => c.id === id);
  const metaDe = id => S.metas.find(m => m.id === id);
  const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const MESES_C = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const mesCorto = m => m ? MESES_C[Number(m.slice(5)) - 1] + ' ' + m.slice(0, 4) : '';
  const fechaCorta = f => Number(f.slice(8)) + ' ' + MESES_C[Number(f.slice(5, 7)) - 1];
  const mesMin = m => C.nombreMes(m, false).toLowerCase();
  const pct = (a, b) => b > 0 ? Math.round(a / b * 100) : 0;
  const plural = (n, s, p) => n + ' ' + (n === 1 ? s : (p || s + 's'));
  const fechaDefault = () => mesSel === C.mesActual() ? C.hoyISO() : mesSel + '-01';
  const nombreCorto = () => ((S && S.config.nombre) || '').trim().split(/\s+/)[0] || '';
  const conNombre = (txt, sep = ', ') => nombreCorto() ? txt + sep + nombreCorto() : txt;
  function saludo() {
    const h = new Date().getHours();
    return h < 6 ? 'Buenas noches' : h < 13 ? 'Buenos días' : h < 20 ? 'Buenas tardes' : 'Buenas noches';
  }
  const FRASES = [
    'Cada gasto que anotas es un paso hacia tu meta.',
    'Págate primero: tu yo del futuro te lo va a agradecer.',
    'Hoy es buen día para un día sin gastos.',
    'No se trata de no gastar, sino de gastar en lo que importa.',
    'Ahorrar poco todos los meses gana a ahorrar mucho una vez.',
    'Antes de comprar algo, espera 24 horas. Si lo sigues queriendo, adelante.',
    'Lo que no ves, no lo gastas: aparta el ahorro apenas te paguen.',
    'Vas bien. Lo importante es no soltar el hábito.',
    'Un café menos a la semana también suma.',
    'Tu plata, tus reglas. Esta app solo te ayuda a cumplirlas.'
  ];
  const fraseDelDia = () => FRASES[Math.floor(Date.now() / 864e5) % FRASES.length];

  // ================================================================ persistencia
  function cargar() {
    const t = localStorage.getItem(CLAVE);
    if (!t) return null;
    try { return C.normalizar(JSON.parse(t)); }
    catch (e) {
      // nunca pisar datos que no se pudieron leer: se apartan y se avisa
      localStorage.setItem(CLAVE + '.ilegible.' + Date.now(), t);
      localStorage.removeItem(CLAVE);
      setTimeout(() => toast('No pude leer los datos guardados. Quedaron apartados; restaura un respaldo.'), 300);
      return null;
    }
  }
  function guardar() {
    try {
      const hoy = C.hoyISO();
      if (localStorage.getItem(CLAVE + '.dia') !== hoy) {        // copia del día anterior, por si acaso
        const prev = localStorage.getItem(CLAVE);
        if (prev) localStorage.setItem(CLAVE + '.anterior', prev);
        localStorage.setItem(CLAVE + '.dia', hoy);
      }
      localStorage.setItem(CLAVE, JSON.stringify(S));
    } catch (e) {
      toast('No se pudo guardar: ' + e.message);
    }
  }
  function cambiar(fn, { conDeshacer = false, msg = '' } = {}) {
    if (conDeshacer) deshacer = JSON.stringify(S);
    fn();
    guardar();
    render();
    if (msg) toast(msg, conDeshacer);
  }
  // tras editar un campo suelto: re-dibujar sin robarle el foco a otro campo ni comerse el toque en curso
  function refrescarLuego() {
    setTimeout(() => {
      const a = document.activeElement;
      if (!a || !/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) render();
    }, 400);
  }

  // ================================================================ operaciones que comparten varias pantallas
  function quitarFijo(f, mes) {
    const hasta = C.sumarMeses(mes, -1);
    if (hasta < f.desde) return eliminarFijo(f);
    f.hasta = hasta;
    Object.keys(S.pagos).filter(m => m > hasta).forEach(m => delete S.pagos[m]['f:' + f.id]);
  }
  function eliminarFijo(f) {
    S.fijos = S.fijos.filter(x => x !== f);
    Object.values(S.pagos).forEach(p => delete p['f:' + f.id]);
  }
  function eliminarDeuda(id) {
    S.deudas = S.deudas.filter(d => d.id !== id);
    Object.values(S.pagos).forEach(p => delete p['d:' + id]);
  }
  function eliminarAdicional(id) {
    S.adicionales = S.adicionales.filter(a => a.id !== id);
    Object.values(S.pagos).forEach(p => delete p['a:' + id]);
  }
  function cerrarMeta(m, mes) {
    const hasta = C.sumarMeses(mes, -1);
    if (hasta < m.desde && !S.aportes.some(a => a.meta === m.id)) return eliminarMeta(m.id);
    m.hasta = hasta < m.desde ? m.desde : hasta;
  }
  function eliminarMeta(id) {
    S.metas = S.metas.filter(m => m.id !== id);
    S.aportes = S.aportes.filter(a => a.meta !== id);
  }
  function marcarPrincipal(id) { S.metas.forEach(m => { m.principal = m.id === id; }); }

  // ================================================================ bloqueo con PIN / Face ID
  // Es un candado de la interfaz: impide que alguien abra la app en tu teléfono, pero los datos
  // siguen guardados sin cifrar en el almacenamiento de la app. Vive aparte del estado, así que
  // no viaja en los respaldos (un respaldo restaurado en otro teléfono no queda bloqueado).
  const CLAVE_BLOQ = CLAVE + '.bloqueo';
  const leerBloqueo = () => { try { return JSON.parse(localStorage.getItem(CLAVE_BLOQ)) || null; } catch (e) { return null; } };
  let bloqueado = false, ocultaDesde = 0, intentos = 0, esperarHasta = 0, pinTecleado = '';
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const deB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function hashPin(pin, sal) {
    const datos = new TextEncoder().encode(sal + ':' + pin);
    if (window.crypto && crypto.subtle) return b64(await crypto.subtle.digest('SHA-256', datos));
    let h = 0; for (const x of datos) h = (h * 31 + x) | 0; return 'h' + h;   // sin crypto.subtle (no debería pasar con https)
  }
  const faceIdDisponible = async () => !!(window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable
    && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false));

  function bloquear() {
    const bl = leerBloqueo();
    if (!bl || !bl.pin) return;
    bloqueado = true; pinTecleado = '';
    cerrarHoja();
    let c = $('#candado');
    if (!c) { c = document.createElement('div'); c.id = 'candado'; document.body.appendChild(c); }
    const nombre = S && S.config.nombre ? ', ' + esc(nombreCorto()) : '';
    c.innerHTML = `<div class="cand-caja">
      <div class="logo">$</div>
      <h2>Hola${nombre} 🔒</h2><p class="cand-msg">Ingresa tu PIN</p>
      <div class="cand-puntos">${Array.from({ length: bl.largo }, () => '<i></i>').join('')}</div>
      <div class="cand-teclado">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-act="pin" data-d="${n}">${n}</button>`).join('')}
        ${bl.cred ? '<button data-act="faceid" class="cand-face" aria-label="Face ID">👤</button>' : '<span></span>'}
        <button data-act="pin" data-d="0">0</button><button data-act="pin-borrar" aria-label="Borrar">⌫</button></div>
      ${bl.cred ? '<button class="primario" data-act="faceid">Desbloquear con Face ID</button>' : ''}
      <button class="link centro" data-act="olvide-pin">Olvidé mi PIN</button></div>`;
    c.classList.add('ver');
    document.body.classList.add('con-candado');
  }
  function desbloquear() {
    bloqueado = false; intentos = 0; pinTecleado = '';
    const c = $('#candado'); if (c) { c.classList.remove('ver'); c.innerHTML = ''; }
    if (recargaPendiente) { recargaPendiente = false; return location.reload(); }
    document.body.classList.remove('con-candado', 'velo');
    render();
    setTimeout(revisarSeguimiento, 300);
    setTimeout(() => sincronizarBuzon(), 500);
  }
  function pintarPuntos(error) {
    const c = $('#candado'); if (!c) return;
    c.querySelectorAll('.cand-puntos i').forEach((i, k) => i.classList.toggle('lleno', k < pinTecleado.length));
    if (error) { c.querySelector('.cand-puntos').classList.add('mal'); setTimeout(() => { const x = c.querySelector('.cand-puntos'); if (x) x.classList.remove('mal'); }, 450); }
  }
  async function teclaPin(d) {
    const bl = leerBloqueo(); if (!bl) return desbloquear();
    if (Date.now() < esperarHasta) { $('#candado .cand-msg').textContent = `Espera ${Math.ceil((esperarHasta - Date.now()) / 1000)} s`; return; }
    if (pinTecleado.length >= bl.largo) return;
    pinTecleado += d; pintarPuntos();
    if (pinTecleado.length < bl.largo) return;
    if (await hashPin(pinTecleado, bl.sal) === bl.pin) return desbloquear();
    intentos++; pinTecleado = ''; pintarPuntos(true);
    try { navigator.vibrate && navigator.vibrate(120); } catch (e) { /* sin vibración */ }
    const msg = $('#candado .cand-msg');
    if (intentos >= 5) { esperarHasta = Date.now() + 30000; intentos = 0; msg.textContent = 'Demasiados intentos. Espera 30 segundos.'; }
    else msg.textContent = 'PIN incorrecto';
  }
  async function usarFaceId() {
    const bl = leerBloqueo(); if (!bl || !bl.cred) return;
    try {
      await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [{ type: 'public-key', id: deB64(bl.cred) }], userVerification: 'required', timeout: 60000 } });
      desbloquear();
    } catch (e) { const m = $('#candado .cand-msg'); if (m) m.textContent = 'No se pudo con Face ID. Usa tu PIN.'; }
  }
  async function activarFaceId() {
    const bl = leerBloqueo(); if (!bl) return toast('Primero crea un PIN');
    try {
      const cred = await navigator.credentials.create({ publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: 'Gastos', id: location.hostname },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'gastos', displayName: (S && S.config.nombre) || 'Gastos' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        timeout: 60000 } });
      bl.cred = b64(cred.rawId);
      localStorage.setItem(CLAVE_BLOQ, JSON.stringify(bl));
      toast('Face ID activado ✓'); render();
    } catch (e) { toast('No se pudo activar Face ID' + (e && e.name === 'NotAllowedError' ? ' (cancelado)' : '')); }
  }

  // ================================================================ utilidades de UI
  let toastTimer = null;
  function toast(msg, conBoton = false) {
    const t = $('#toast');
    t.innerHTML = `<span>${esc(msg)}</span>` + (conBoton ? '<button data-act="deshacer">Deshacer</button>' : '');
    t.classList.add('ver');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.classList.remove('ver'); if (conBoton) deshacer = null; }, conBoton ? 5000 : 2600);
  }

  function abrirHoja(titulo, cuerpo, foco) {
    const h = $('#hoja');
    h.innerHTML = `<div class="hoja-fondo" data-act="cerrar"></div>
      <div class="hoja-panel" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
        <div class="hoja-cab"><h2>${esc(titulo)}</h2><button class="x" data-act="cerrar" aria-label="Cerrar">✕</button></div>
        <div class="hoja-cuerpo">${cuerpo}</div></div>`;
    h.classList.add('ver');
    document.body.classList.add('con-hoja');
    if (foco) { const el = h.querySelector(foco); if (el) el.focus(); }   // en el mismo toque: iOS abre el teclado
  }
  function cerrarHoja() {
    if (recargaPendiente) { recargaPendiente = false; setTimeout(() => location.reload(), 300); }
    $('#hoja').classList.remove('ver');
    document.body.classList.remove('con-hoja');
    setTimeout(() => { if (!$('#hoja').classList.contains('ver')) $('#hoja').innerHTML = ''; }, 250);
  }

  const campoMonto = (name, valor, ph = '$0') =>
    `<input class="in-monto" name="${name}" inputmode="numeric" autocomplete="off" placeholder="${ph}" value="${valor ? PV(valor) : ''}">`;
  const leerMonto = (form, name) => C.parseMonto(form.elements[name].value);
  const leerDia = v => { const d = parseInt(v, 10); return d >= 1 && d <= 31 ? d : null; };

  async function compartirArchivo(nombre, contenido, tipo) {
    const file = new File([contenido], nombre, { type: tipo });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: nombre }); return true; }
      catch (e) { if (e.name === 'AbortError') return false; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = nombre;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    return true;
  }

  const ICON = {
    inicio: '<path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    movs: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
    cuentas: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    ahorro: '<path d="M12 3v18M17 7.5C17 5.6 14.8 4.5 12 4.5S7 5.6 7 7.5s2.2 2.9 5 3.5 5 1.6 5 3.5-2.2 3-5 3-5-1.1-5-3"/>',
    ajustes: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    mas: '<path d="M12 5v14M5 12h14"/>'
  };
  const ico = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

  // ================================================================ render general
  function render() {
    const main = $('#vista');
    if (!S) {
      $('#cab').hidden = true; $('#tabs').hidden = true;
      document.body.classList.add('sin-barras');
      main.innerHTML = vBienvenida();
      return;
    }
    if (vista === 'asistente') {
      $('#cab').hidden = true; $('#tabs').hidden = true;
      document.body.classList.add('sin-barras');
      main.innerHTML = vAsistente();
      return;
    }
    document.body.classList.remove('sin-barras');
    $('#cab').hidden = false; $('#tabs').hidden = false;
    const conMes = vista !== 'ajustes' && vista !== 'plan' && vista !== 'sueldos';
    $('#cab').innerHTML = conMes
      ? `<button class="btn-ojo" data-act="ocultar" aria-label="${oculto ? 'Mostrar montos' : 'Ocultar montos'}">${oculto ? '🙈' : '👁️'}</button>
         <button class="flecha" data-act="mes" data-d="-1" aria-label="Mes anterior">‹</button>
         <button class="titulo-mes" data-act="mes-hoy">${esc(C.nombreMes(mesSel))}${mesSel === C.mesActual() ? '' : ' <small>volver a hoy</small>'}</button>
         <button class="flecha" data-act="mes" data-d="1" aria-label="Mes siguiente">›</button>
         <button class="engranaje" data-act="ir-aj" data-sec="" aria-label="Ajustes">${ico('ajustes')}</button>`
      : `<button class="flecha" data-act="${vista === 'ajustes' && secAj ? 'aj-volver' : 'ir'}" data-v="inicio" aria-label="Volver">‹</button>
         <span class="titulo-mes">${({ plan: 'Mi plan', sueldos: 'Mis sueldos' })[vista] || (secAj ? (GRUPOS_AJ.find(g => g[0] === secAj) || [, , 'Ajustes'])[2] : 'Ajustes')}</span><span class="flecha"></span><span class="engranaje"></span>`;
    main.innerHTML = ({ inicio: vInicio, movs: vMovs, cuentas: vCuentas, ahorro: vAhorro, ajustes: vAjustes, plan: vPlan, sueldos: vSueldos })[vista]();
    const clavePantalla = vista + '/' + secAj;
    if (clavePantalla !== vistaPrevia) { main.classList.remove('anim'); void main.offsetWidth; main.classList.add('anim'); vistaPrevia = clavePantalla; }
    document.querySelectorAll('#tabs [data-v]').forEach(b => b.classList.toggle('activa', b.dataset.v === vista));
    if (vista === 'ajustes') faceIdDisponible().then(okFid => {
      const f = $('#fila-faceid');
      if (f && !okFid && !(leerBloqueo() || {}).cred) f.innerHTML = '<p class="nota izq">Face ID no está disponible para esta app en este teléfono (revisa que Face ID esté configurado en Ajustes del iPhone). Puedes usar el PIN.</p>';
    });
  }

  function irA(v, sec = '') { vista = v; if (v === 'ajustes') secAj = sec; else verMas = verMas && v === 'inicio'; render(); window.scrollTo(0, 0); }

  const segmento = (act, actual, ops) => `<div class="segmento n${ops.length}">${ops.map(([v, l]) =>
    `<button class="${actual === v ? 'sel' : ''}" data-act="${act}" data-v="${v}">${l}</button>`).join('')}</div>`;

  // ================================================================ bienvenida y asistente
  function vBienvenida() {
    return `<div class="bienvenida">
      <div class="logo">$</div>
      <h1>¡Hola! 👋</h1>
      <p>Vamos a ordenar tu plata para que puedas ahorrar de verdad. Te tomará unos 3 minutos: tu sueldo, tus cuentas y cuánto quieres ahorrar.</p>
      <p class="chico">Todo queda guardado solo en este teléfono.</p>
      <button class="primario" data-act="empezar">Configurar desde cero</button>
      <button class="secundario" data-act="importar">Cargar un respaldo (archivo .json)</button>
      <input type="file" id="archivo" accept=".json,application/json" hidden>
    </div>`;
  }

  const PASOS = ['Ingresos', 'Cuentas fijas', 'Deudas', 'Ahorro', 'Día a día', 'Listo'];
  const SUG_FIJOS = [['Arriendo', 'Vivienda'], ['Dividendo', 'Vivienda'], ['Gastos comunes', 'Vivienda'],
    ['Luz', 'Servicios básicos'], ['Agua', 'Servicios básicos'], ['Gas', 'Servicios básicos'],
    ['Internet', 'Telecomunicaciones'], ['Celular', 'Telecomunicaciones'], ['Mercado del mes', 'Alimentación'],
    ['Transporte / bencina', 'Transporte'], ['Seguro', 'Seguros'], ['Isapre / salud', 'Salud'],
    ['Streaming', 'Suscripciones'], ['Gimnasio', 'Otros fijos'], ['Estudios', 'Educación']];
  const SUG_DEUDAS = ['Tarjeta de crédito', 'Crédito de consumo', 'Celular en cuotas', 'Crédito automotriz', 'Compra en cuotas'];
  const SUG_METAS = [['Fondo de emergencia', '🛟'], ['Ahorro general', '🐷'], ['Viaje', '✈️'], ['Auto', '🚗'], ['Estudios', '🎓'], ['Casa propia', '🏡']];

  function vAsistente() {
    const m = C.mesActual();
    const r = C.resumenMes(S, m);
    const c = S.config;
    const marco = (titulo, ayuda, cuerpo, sig = 'Siguiente') => `<div class="asis">
      <div class="asis-top"><span>Paso ${paso + 1} de ${PASOS.length} · ${PASOS[paso]}</span>
        ${c.configurado ? '<button class="link" data-act="asis-salir">Cerrar</button>' : ''}</div>
      <div class="barra"><i style="width:${(paso + 1) / PASOS.length * 100}%"></i></div>
      <h1>${titulo}</h1><p class="asis-ayuda">${ayuda}</p>${cuerpo}
      <div class="asis-nav">${paso ? '<button class="secundario" data-act="asis" data-d="-1">Atrás</button>' : '<span></span>'}
        <button class="primario" data-act="${paso === PASOS.length - 1 ? 'asis-fin' : 'asis'}" data-d="1">${sig}</button></div></div>`;
    const quitar = (tipo, id) => `<button class="btn-chico gris" data-act="a-quitar" data-tipo="${tipo}" data-id="${id}" aria-label="Quitar">✕</button>`;
    const chips = (lista, act) => lista.length ? `<div class="chips sug">${lista.map(x =>
      `<button type="button" class="chip" data-act="${act}" data-n="${esc(x[0])}" data-x="${esc(x[1] || '')}">${x[1] && act === 'a-sug-meta' ? esc(x[1]) + ' ' : '+ '}${esc(x[0])}</button>`).join('')}</div>` : '';

    switch (paso) {
      case 0: return marco(nombreCorto() ? `Hola, ${esc(nombreCorto())} 👋` : '¡Hola! Partamos por ti', 'Primero tu sueldo líquido: lo que te llega a la cuenta. Si te varía, pon un promedio; después puedes ajustar cada mes.', `
        <div class="card">
          <label class="campo"><span>¿Cómo te llamas?</span><input data-cfg="nombre" data-tipo="txt" value="${esc(c.nombre)}" placeholder="Tu nombre" autocomplete="name"></label>
          <label class="campo"><span>Sueldo líquido mensual</span><input class="in-monto grande" data-cfg="sueldo" inputmode="numeric" value="${c.sueldo ? P(c.sueldo) : ''}" placeholder="$0"></label>
          <label class="campo"><span>¿Te adelantan una parte a mitad de mes? ¿Cuánto?</span><input class="in-monto" data-cfg="quincena" inputmode="numeric" value="${c.quincena ? P(c.quincena) : ''}" placeholder="$0 si no">
            <small>Es parte del mismo sueldo, no plata extra: solo se muestra como aviso.</small></label>
          <label class="campo"><span>Día del adelanto</span><input data-cfg="diaQuincena" data-tipo="n" inputmode="numeric" value="${c.diaQuincena}"></label>
        </div>`);

      case 1: {
        const fijos = r.cuentas.filter(x => x.clase === 'fijo');
        const usados = new Set(fijos.map(f => f.nombre.toLowerCase()));
        return marco('Tus cuentas fijas', 'Lo que pagas todos los meses: arriendo, luz, internet, el mercado grande… Si un monto varía, pon un promedio.', `
        ${chips(SUG_FIJOS.filter(([n]) => !usados.has(n.toLowerCase())), 'a-sug-fijo')}
        <form id="a-fijo" class="card caja-form">
          <input name="nombre" placeholder="Nombre (ej.: Luz)" autocomplete="off" enterkeyhint="next">
          <div class="fila2">${campoMonto('monto', 0, 'Monto al mes')}
            <select name="tipo">${C.TIPOS_FIJO.map(t => `<option>${t}</option>`).join('')}</select></div>
          <button class="secundario">Agregar cuenta</button>
        </form>
        <section class="card">
          <div class="card-cab"><h3>${plural(fijos.length, 'cuenta')}</h3><b>${P(r.totalFijos)}</b></div>
          ${fijos.map(f => `<div class="fila-cuenta"><div><b>${esc(f.nombre)}</b><small>${esc(f.tipo)}</small></div>
            <span class="monto">${P(f.monto)}</span>${quitar('fijo', f.ref.id)}</div>`).join('') || '<p class="vacio">Todavía no agregas ninguna.</p>'}
        </section>`);
      }

      case 2: {
        const ds = S.deudas.filter(d => !C.estadoDeuda(d, m).terminada);
        return marco('¿Pagas algo en cuotas?', 'Tarjeta, crédito, el celular… Con las cuotas que te quedan, la app sabe cuándo te liberas y deja de cobrarlas sola. Si no tienes, sigue.', `
        ${chips(SUG_DEUDAS.map(n => [n]), 'a-sug-deuda')}
        <form id="a-deuda" class="card caja-form">
          <input name="nombre" placeholder="Nombre (ej.: Cuota iPhone)" autocomplete="off">
          <div class="fila2">${campoMonto('cuota', 0, 'Cuota al mes')}
            <input name="quedan" inputmode="numeric" placeholder="N° de cuotas"></div>
          <small class="ayuda-form">Cuenta la de este mes. Si no sabes cuántas quedan, déjalo vacío.</small>
          <button class="secundario">Agregar deuda</button>
        </form>
        <section class="card">
          <div class="card-cab"><h3>${plural(ds.length, 'deuda')}</h3><b>${P(ds.reduce((t, d) => t + d.cuota, 0))} al mes</b></div>
          ${ds.map(d => { const e = C.estadoDeuda(d, m); return `<div class="fila-cuenta"><div><b>${esc(d.nombre)}</b>
            <small>${d.fin ? `quedan ${e.cuotasRestantes} · termina en ${mesCorto(d.fin)}` : 'sin fecha de término'}</small></div>
            <span class="monto">${P(d.cuota)}</span>${quitar('deuda', d.id)}</div>`; }).join('') || '<p class="vacio">Sin deudas en cuotas.</p>'}
        </section>`);
      }

      case 3: {
        const ms = S.metas.filter(x => !x.hasta);
        const total = ms.reduce((t, x) => t + x.aporte, 0);
        const ing = r.ingresos.total, rec = Math.round(ing * 0.2 / 1000) * 1000;
        const fondo = c.colchon * (r.totalFijos + r.totalCuotas);
        const usados = new Set(ms.map(x => x.nombre.toLowerCase()));
        return marco('Tus metas de ahorro', `Esto es lo más importante: apartar plata apenas te pagan, antes de gastar. Lo ideal es el 20% del sueldo${rec ? ' (' + P(rec) + ')' : ''}, pero si nunca has podido ahorrar, <b>parte con 5% o 10%</b> y súbelo después. Lo que cuenta es partir.`, `
        <div class="aviso-meta ${total >= rec && rec ? 'ok' : ''}">Apartas ${P(total)} al mes${ing ? ` · ${pct(total, ing)}% de tu sueldo` : ''}${total && ing ? ` · en un año: ${P(total * 12)}` : ''}</div>
        ${chips(SUG_METAS.filter(([n]) => !usados.has(n.toLowerCase())), 'a-sug-meta')}
        <form id="a-meta" class="card caja-form" data-fondo="${fondo}">
          <div class="fila2 emoji-fila"><input name="emoji" value="🎯" maxlength="4" aria-label="Emoji"><input name="nombre" placeholder="Nombre de la meta" autocomplete="off"></div>
          ${chipsPct('a-meta', ing)}
          <div class="fila2">${campoMonto('aporte', 0, 'Aporte al mes')}${campoMonto('objetivo', 0, 'Objetivo (opcional)')}</div>
          <small class="ayuda-form">Sin objetivo, es un ahorro que sigue cada mes. Con objetivo, la app te dice cuándo llegas.</small>
          <button class="secundario">Agregar meta</button>
        </form>
        <section class="card">
          ${ms.map(x => `<div class="fila-cuenta"><span class="emo">${esc(x.emoji)}</span><div><b>${esc(x.nombre)}</b>
            <small>${x.objetivo ? 'objetivo ' + P(x.objetivo) : 'sin objetivo'}</small></div>
            <span class="monto">${P(x.aporte)}<small>al mes</small></span>${quitar('meta', x.id)}</div>`).join('') || '<p class="vacio">Todavía no agregas metas.</p>'}
        </section>`);
      }

      case 4: {
        const libre = r.ingresos.total - r.totalCuentas - r.meta;
        return marco('Tu día a día', `Después de cuentas, cuotas y ahorro te quedan <b>${P(libre)}</b> al mes. Ponle un tope a cada categoría: es cuánto te permites gastar en eso.`, `
        ${libre <= 0 ? '<p class="aviso rojo-bg">Tus cuentas y tu ahorro ya superan tu sueldo. Revisa los pasos anteriores.</p>' : ''}
        <button class="secundario" data-act="a-repartir">Repartir automáticamente</button>
        <p class="asis-libre" id="asis-libre" data-libre="${libre}">${textoLibre(libre)}</p>
        <section class="card">
          ${S.categorias.map(k => `<div class="fila-cuenta"><span class="emo">${esc(k.emoji)}</span><div><b>${esc(k.nombre)}</b></div>
            <input class="in-monto tope" data-tope="${k.id}" inputmode="numeric" value="${k.tope ? P(k.tope) : ''}" placeholder="$0">
            ${quitar('cat', k.id)}</div>`).join('')}
          <form id="a-cat" class="fila2 emoji-fila agregar-cat"><input name="emoji" value="•" maxlength="4" aria-label="Emoji"><input name="nombre" placeholder="+ Otra categoría" autocomplete="off" enterkeyhint="done"></form>
        </section>`);
      }

      default: {
        const libre = r.ingresos.total - r.totalCuentas - r.meta;
        const lin = (l, v, cls = '') => `<div class="rep-lin ${cls}"><span>${l}</span><b>${v}</b></div>`;
        return marco(conNombre('¡Listo') + '! 🎉', 'Así queda tu mes. Puedes cambiar cualquier cosa después desde la app.', `
        <section class="card reparto">
          ${lin('Sueldo', P(r.ingresos.total))}
          ${lin('Cuentas fijas', '−' + P(r.totalFijos))}
          ${r.totalCuotas ? lin('Cuotas', '−' + P(r.totalCuotas)) : ''}
          ${lin('Ahorro', '−' + P(r.meta))}
          ${lin('Para el día a día', P(libre), 'total')}
          ${lin('Topes por categoría', P(r.totalTopes))}
          ${lin('Sin asignar (colchón)', P(libre - r.totalTopes), libre - r.totalTopes < 0 ? 'rojo' : '')}
        </section>
        <div class="card consejos"><div class="consejo"><span class="c-emo">💡</span><div><b>Tres hábitos que hacen la diferencia</b>
          <p>1. El día que te pagan, aparta tu ahorro antes de gastar.<br>2. Anota cada gasto apenas lo haces: toca el botón <b>+</b> verde.<br>3. Mira cada mañana cuánto <b>puedes gastar hoy</b>.</p></div></div></div>`, 'Empezar a usar la app');
      }
    }
  }
  function chipsPct(form, ingreso) {
    if (!ingreso) return '';
    return `<div class="chips sug pct">${[5, 10, 15, 20].map(p => `<button type="button" class="chip" data-act="pct-aporte" data-f="${form}" data-m="${Math.round(ingreso * p / 100 / 1000) * 1000}">${p}% · ${P(Math.round(ingreso * p / 100 / 1000) * 1000)}</button>`).join('')}</div>`;
  }
  function textoLibre(libre) {
    const asig = S.categorias.reduce((t, k) => t + k.tope, 0);
    const resto = libre - asig;
    return `Asignado ${P(asig)} de ${P(libre)} · ` + (resto >= 0 ? `quedan ${P(resto)} sin asignar` : `<b class="rojo">te pasas por ${P(-resto)}</b>`);
  }

  // ================================================================ vistas
  const SECCIONES_INICIO = [
    ['anotar', '✨ Anotar un gasto', 'Escribe o dicta «3 lucas bodega»'],
    ['hoy', '💰 Hoy puedes gastar', 'Tu límite de hoy y lo que queda del mes'],
    ['consejo', '💡 Consejo del día', 'El consejo más importante del asistente'],
    ['rapidos', '⭐ Gastos rápidos', 'Tus favoritos de un toque'],
    ['resumen', '📊 Ingresos, cuentas y ahorro', 'Las tres tarjetas del mes'],
    ['semana', '🔥 Tu semana', 'Racha y reto semanal'],
    ['asistente', '🤖 Todos los consejos', 'El asistente de ahorro completo'],
    ['porpagar', '🧾 Por pagar', 'Cuentas del mes sin pagar'],
    ['reparto', '🥧 Cómo se reparte tu plata', 'Ingresos, cuentas, ahorro y gastos'],
    ['categorias', '🏷️ Por categoría', 'Cuánto llevas contra cada tope'],
    ['ultimos', '🕒 Últimos gastos', 'Los 5 más recientes']
  ];
  const SECCIONES_BASE = ['anotar', 'hoy', 'consejo', 'rapidos', 'ultimos'];
  const seccionesVisibles = () => Array.isArray(S.config.seccionesInicio) ? S.config.seccionesInicio : SECCIONES_BASE;

  function primerosPasos() {
    if (S.config.guiaOculta) return '';
    const ing = C.ingresosMes(S, C.mesActual());
    const pasos = [
      [S.config.sueldo > 0, 'Escribe tu sueldo', 'ir-aj', 'tu'],
      [S.movs.length > 0, 'Anota tu primer gasto', 'enfocar-anotar', ''],
      [S.metas.some(m => !m.hasta), 'Crea una meta de ahorro', 'nueva-meta', ''],
      [ing.recibido, 'Registra el sueldo de este mes', 'ingresos', ''],
      [!!S.config.ultimoRespaldo, 'Guarda un respaldo', 'ir-aj', 'respaldo']
    ];
    const listos = pasos.filter(p => p[0]).length;
    if (listos === pasos.length) return '';
    return `<section class="card primeros">
      <div class="card-cab"><h3>🚀 Tus primeros pasos</h3><span>${listos} de ${pasos.length}</span></div>
      <div class="barra fina"><i style="width:${listos / pasos.length * 100}%"></i></div>
      ${pasos.map(([ok, txt, act, sec]) => `<button class="paso-ini ${ok ? 'hecho' : ''}" ${ok ? 'disabled' : `data-act="${act}" ${sec ? `data-sec="${sec}"` : ''}`}>
        <span class="check">${ok ? '✓' : ''}</span><span>${txt}</span>${ok ? '' : '<i>›</i>'}</button>`).join('')}
      <button class="link chico" data-act="ocultar-guia">Ocultar esta guía</button>
    </section>`;
  }

  function vInicio() {
    const r = C.resumenMes(S, mesSel);
    const barraPct = r.disponible > 0 ? Math.min(100, Math.max(0, r.gastado / r.disponible * 100)) : 100;
    let sub;
    if (r.disponible <= 0) sub = 'Tus cuentas y tus metas de ahorro ya cubren todo el ingreso del mes';
    else if (r.estado === 'actual') sub = r.restante > 0
      ? `para el día a día · <b>${P(r.porDia)}</b> por día los próximos ${r.diasRestantes} días`
      : 'Ya usaste todo lo disponible del mes';
    else if (r.estado === 'pasado') sub = 'así cerró el mes';
    else sub = 'proyección del mes';

    const avisoRespaldo = (() => {
      if (!S.movs.length) return '';
      const u = S.config.ultimoRespaldo;
      const dias = u ? Math.floor((Date.now() - new Date(u)) / 864e5) : null;
      if (dias != null && dias < 14) return '';
      return `<button class="aviso" data-act="ir-aj" data-sec="respaldo">💾 ${dias == null ? 'Aún no guardas un respaldo' : `Hace ${dias} días que no guardas un respaldo`}. Tócame.</button>`;
    })();

    const q = S.config.quincena;
    let nota = '';
    if (q > 0 && r.estado === 'actual') {
      const dia = Number(C.hoyISO().slice(8));
      nota = dia < S.config.diaQuincena
        ? `El ${S.config.diaQuincena} te adelantan ${P(q)} del sueldo. No es plata extra: ya está contada en tus ingresos.`
        : `Ya te adelantaron ${P(q)}; el resto del sueldo (${P(r.ingresos.sueldo - q)}) llega a fin de mes.`;
    }

    const pend = r.cuentas.filter(c => !c.pago).sort((a, b) => (a.dia || 99) - (b.dia || 99));
    const cats = r.porCat.filter(x => x.tope > 0 || x.gastado > 0).sort((a, b) => b.gastado - a.gastado || b.tope - a.tope);
    const ult = C.movsMes(S, mesSel).slice(0, 5);
    const metaOk = r.apartado != null && r.apartado >= r.meta;

    // barra apilada de cómo se reparte el ingreso
    const base = Math.max(r.ingresos.total, r.totalCuentas + r.meta + r.gastado, 1);
    const segs = [['fijo', r.totalFijos], ['cuota', r.totalCuotas], ['adic', r.totalAdicionales], ['aho', r.meta],
      ['gas', r.gastado], ['libre', Math.max(0, r.restante)]].filter(x => x[1] > 0);
    const lin = (l, v, cls = '', act = '') => `<${act ? `button data-act="${act}"` : 'div'} class="rep-lin ${cls}"><span>${l}</span><b>${v}</b></${act ? 'button' : 'div'}>`;

    const tips = C.consejos(S, mesSel);
    const cabecera = S.config.nombre
      ? `<div class="saludo"><h1>${saludo()}, ${esc(nombreCorto())} 👋</h1><p>${fraseDelDia()}</p></div>`
      : `<form id="f-nombre" class="card pide-nombre"><b>¿Cómo te llamas? 😊</b><p>Para saludarte como corresponde.</p>
          <div class="fila2"><input name="nombre" placeholder="Tu nombre" autocomplete="name"><button class="primario">Listo</button></div></form>`;
    const hoyBloque = r.estado === 'actual' && r.disponible > 0 ? `
      <div class="hero-lbl">${r.quedaHoy >= 0 ? 'Hoy puedes gastar' : 'Hoy te pasaste por'}</div>
      <div class="hero-monto">${P(Math.abs(r.quedaHoy))}</div>
      <div class="hero-sub">${r.gastadoHoy ? `Llevas ${P(r.gastadoHoy)} de ${P(r.presupuestoHoy)} hoy` : `Tu límite de hoy es ${P(r.presupuestoHoy)}`}${r.quedaHoy < 0 ? ' · mañana se ajusta solo' : ''}</div>
      <div class="hero-mes"><span>${r.restante < 0 ? 'Te pasaste en el mes por' : 'Te quedan en el mes'}</span><b>${P(Math.abs(r.restante))}</b></div>` : `
      <div class="hero-lbl">${r.restante < 0 ? 'Te pasaste por' : (r.estado === 'pasado' ? 'Te sobró' : 'Te quedan')}</div>
      <div class="hero-monto">${P(Math.abs(r.restante))}</div>
      <div class="hero-sub">${sub}</div>`;
    const anotar = r.estado === 'actual' ? (() => {
      const hoyN = S.movs.filter(m => m.fecha === C.hoyISO()).length;
      return `<form id="f-rapido" class="card anotar-inicio" autocomplete="off">
        <label class="frase"><span>✨</span><input name="frase" placeholder="${hoyN ? 'Anota otro: «3 lucas bodega»' : '¿Gastaste algo hoy? «3 lucas bodega»'}" enterkeyhint="done" autocomplete="off"></label>
        <div class="fila-anotar"><small id="prev-rapido">${hoyN ? `Hoy llevas ${plural(hoyN, 'gasto')} anotado${hoyN === 1 ? '' : 's'}` : 'Escribe o toca el micrófono del teclado y dicta'}</small><button class="btn-chico">Anotar</button></div>
      </form>`; })() : '';
    const consejoHtml = c => `<div class="consejo c-${c.id}"><span class="c-emo">${c.emoji}</span><div><b>${esc(c.titulo)}</b><p>${esc(c.texto)}</p>
        ${c.accion ? `<button class="btn-chico" data-act="${c.accion.act}" ${c.accion.monto ? `data-monto="${c.accion.monto}"` : ''}>${esc(c.accion.label)}</button>` : ''}</div></div>`;
    const rapidosHtml = r.estado === 'actual' && (chipsRapidos('inicio') || S.config.applePay) ? `<section class="card rapidos-card"><div class="card-cab"><h3>Anotar rápido</h3><span>un toque</span></div>${chipsRapidos('inicio')}
      ${S.config.applePay ? '<button class="link" data-act="importar-ap">📥 Importar compras de Apple Pay</button>' : ''}</section>` : '';
    const secc = {
      anotar: anotar,
      hoy: `<section class="hero ${r.restante < 0 ? 'neg' : (r.estado === 'actual' && r.disponible > 0 && r.quedaHoy < 0) ? 'ojo' : ''}">
        ${hoyBloque}
        <div class="barra ${barraPct >= 100 ? 'llena' : barraPct >= 85 ? 'casi' : ''}"><i style="width:${barraPct}%"></i></div>
        <div class="hero-pie"><span>Gastado ${P(r.gastado)}</span><span>de ${P(Math.max(r.disponible, 0))}</span></div>
      </section>`,
      consejo: tips.length ? `<section class="card consejos">${consejoHtml(tips[0])}
        ${tips.length > 1 && !verMas && !seccionesVisibles().includes('asistente') ? `<button class="link chico" data-act="ver-mas">Ver ${plural(tips.length - 1, 'consejo más', 'consejos más')}</button>` : ''}</section>` : '',
      rapidos: rapidosHtml,
      resumen: `<div class="tiles">
        <button class="tile" data-act="ingresos"><span>Ingresos</span><b>${P(r.ingresos.total)}</b>
          <small class="${r.ingresos.recibido ? 'ok' : ''}">${r.ingresos.recibido ? 'recibido ✓' : r.estado === 'actual' ? 'por recibir' : 'sueldo'}${r.ingresos.extras ? ' + extra' : ''}</small></button>
        <button class="tile" data-act="ir" data-v="cuentas"><span>Cuentas</span><b>${P(r.totalCuentas)}</b>
          <small class="${r.pendientes ? 'pend' : 'ok'}">${r.pendientes ? r.pendientes + ' por pagar' : (r.cuentas.length ? 'todo pagado ✓' : 'sin cuentas')}</small></button>
        <button class="tile" data-act="ir" data-v="ahorro"><span>Ahorro</span><b>${P(r.meta)}</b>
          <small class="${metaOk ? 'ok' : 'pend'}">${r.apartado == null ? 'por apartar' : metaOk ? 'apartado ✓' : 'llevas ' + P(r.apartado)}</small></button>
      </div>${nota ? `<p class="nota">${nota}</p>` : ''}`,
      semana: r.estado === 'actual' ? tarjetaSemana() : '',
      asistente: (() => {
        const resto = seccionesVisibles().includes('consejo') ? tips.slice(1) : tips;
        return resto.length ? `<section class="card consejos"><div class="card-cab"><h3>Tu asistente de ahorro</h3></div>${resto.map(consejoHtml).join('')}</section>` : '';
      })(),
      porpagar: pend.length ? `<section class="card">
        <div class="card-cab"><h3>Por pagar</h3><span>${P(r.montoPendiente)}</span></div>
        ${pend.slice(0, 5).map(c => `<div class="fila-cuenta">
          <div><b>${esc(c.nombre)}</b><small>${c.dia ? 'vence el ' + c.dia : esc(c.tipo)}</small></div>
          <span class="monto">${P(c.monto)}</span>
          <button class="btn-chico" data-act="cuenta" data-k="${c.key}">Pagar</button></div>`).join('')}
        ${pend.length > 5 ? `<button class="link" data-act="ir" data-v="cuentas">Ver las ${pend.length}</button>` : ''}
      </section>` : '',
      reparto: `<section class="card reparto">
        <div class="card-cab"><h3>Cómo se reparte tu plata</h3></div>
        <div class="apilada">${segs.map(([k, v]) => `<i class="s-${k}" style="width:${v / base * 100}%"></i>`).join('')}</div>
        ${lin('Ingresos', P(r.ingresos.total), '', 'ingresos')}
        ${lin('<i class="pt s-fijo"></i>Cuentas fijas', '−' + P(r.totalFijos))}
        ${r.totalCuotas ? lin('<i class="pt s-cuota"></i>Cuotas', '−' + P(r.totalCuotas)) : ''}
        ${r.totalAdicionales ? lin('<i class="pt s-adic"></i>Gastos adicionales', '−' + P(r.totalAdicionales)) : ''}
        ${lin('<i class="pt s-aho"></i>Ahorro', '−' + P(r.meta))}
        ${lin('Para el día a día', P(r.disponible), 'total')}
        ${lin('<i class="pt s-gas"></i>Gastado', '−' + P(r.gastado))}
        ${lin('<i class="pt s-libre"></i>' + (r.restante < 0 ? 'Te pasaste' : 'Te queda'), P(r.restante), 'total ' + (r.restante < 0 ? 'rojo' : ''))}
      </section>`,
      categorias: `<section class="card">
        <div class="card-cab"><h3>Por categoría</h3><span>${r.totalTopes ? 'topes ' + P(r.totalTopes) : ''}</span></div>
        ${cats.length ? cats.map(x => {
          const p = x.tope > 0 ? Math.min(100, x.gastado / x.tope * 100) : (x.gastado ? 100 : 0);
          const cls = x.tope > 0 && x.gastado > x.tope ? 'llena' : x.pct >= 0.85 && x.tope > 0 ? 'casi' : x.tope === 0 && x.gastado ? 'sin' : '';
          return `<button class="fila-cat" data-act="ver-cat" data-id="${x.cat.id}">
            <span class="emo">${esc(x.cat.emoji)}</span>
            <div class="cat-info"><div class="cat-lin"><span>${esc(x.cat.nombre)}</span>
              <span class="${cls === 'llena' ? 'rojo' : ''}">${P(x.gastado)}${x.tope ? ' <small>/ ' + P(x.tope) + '</small>' : ''}</span></div>
              <div class="barra fina ${cls}"><i style="width:${p}%"></i></div></div></button>`;
        }).join('') : `<div class="vacio-guia"><span>🏷️</span><p>Ponle un tope a cada categoría para ver cómo vas en el mes.</p><button class="btn-chico" data-act="ir-aj" data-sec="categorias">Poner topes</button></div>`}
      </section>`,
      ultimos: `<section class="card">
        <div class="card-cab"><h3>Últimos gastos</h3>${ult.length ? '<button class="link" data-act="ir" data-v="movs">Ver todos</button>' : ''}</div>
        ${ult.length ? ult.map(filaMov).join('') : `<div class="vacio-guia"><span>📝</span><p>${r.estado === 'actual' ? 'Aún no anotas gastos este mes. Escribe arriba, en ✨, lo que gastes: «3 lucas bodega», «uber 4500». Hasta lo más chico suma.' : 'Nada anotado en ' + mesMin(mesSel) + '.'}</p>
          ${r.estado === 'actual' ? '<button class="btn-chico" data-act="enfocar-anotar">Anotar ahora</button>' : ''}</div>`}
      </section>`
    };
    // fuera del mes actual se muestra todo (es para revisar)
    const visibles = r.estado === 'actual' ? seccionesVisibles() : SECCIONES_INICIO.map(x => x[0]);
    const orden = SECCIONES_INICIO.map(x => x[0]);
    const avisoRevisar = (() => { const n = S.movs.filter(m => m.revisar).length; return n ? `<button class="aviso" data-act="ver-revisar">🍏 ${plural(n, 'compra de Apple Pay', 'compras de Apple Pay')} sin categoría: tócame para elegirla</button>` : ''; })();
    // lo diario primero (anotar y el monto de hoy); después guía y avisos; después el resto
    const primeras = ['anotar', 'hoy'].filter(k => visibles.includes(k));
    const arriba = primeras.map(k => secc[k]).join('')
      + (r.estado === 'actual' ? primerosPasos() : '') + avisoRespaldo + avisoRevisar
      + orden.filter(k => visibles.includes(k) && !primeras.includes(k)).map(k => secc[k]).join('');
    const ocultas = orden.filter(k => !visibles.includes(k) && secc[k]);
    const otroMes = r.estado !== 'actual' ? `<button class="aviso mes-aviso" data-act="mes-hoy">📅 Estás viendo ${mesMin(mesSel)} ${mesSel.slice(0, 4)} · <b>Volver a hoy</b></button>` : '';
    return `${otroMes}${cabecera}
    ${arriba}
    ${ocultas.length ? `${verMas ? ocultas.map(k => secc[k]).join('') : ''}
      <div class="ver-mas-fila"><button class="secundario" data-act="ver-mas">${verMas ? 'Ver menos' : `Ver más del mes (${ocultas.length})`}</button>
      <button class="link chico" data-act="ir-aj" data-sec="inicio">Personalizar inicio</button></div>` : `<div class="ver-mas-fila"><button class="link chico" data-act="ir-aj" data-sec="inicio">Personalizar inicio</button></div>`}`;
  }

  function tarjetaSemana() {
    const n = C.racha(S), lunes = C.lunesDe(C.hoyISO()), reto = C.retoDeSemana(S, lunes);
    let bloqueReto;
    if (reto) {
      const e = C.evaluarReto(S, reto);
      const est = { cumplido: '<span class="ok">¡Cumplido! 🎉</span>', fallado: '<span class="pend">Esta vez no salió. La próxima semana va de nuevo.</span>',
        'en-curso': e.alerta ? '<span class="pend">¡Ojo! Estás cerca del límite</span>' : 'Vas bien' }[e.estado];
      bloqueReto = `<button class="reto" data-act="revision"><div class="cat-lin"><span><b>🎯 ${esc(reto.titulo)}</b></span><span>${e.texto}</span></div>
        <div class="barra fina ${e.estado === 'fallado' ? 'llena' : e.alerta ? 'casi' : ''}"><i style="width:${e.pct * 100}%"></i></div><small>${est}</small></button>`;
    } else bloqueReto = '<button class="secundario" data-act="revision">🎯 Elegir un reto para esta semana</button>';
    return `<section class="card semana">
      <div class="card-cab"><h3>Tu semana</h3><button class="link" data-act="ir" data-v="plan">Mi plan ›</button></div>
      <div class="racha"><span class="fuego ${n ? '' : 'apagado'}">🔥</span><div><b>${n ? plural(n, 'día') + ' seguido' + (n === 1 ? '' : 's') : 'Hoy partes una racha'}</b>
        <small>${n ? 'cumpliendo tu límite diario. ¡No la cortes!' : 'Cumple tu límite de hoy y suma tu primer día.'}</small></div></div>
      ${bloqueReto}
    </section>`;
  }

  function chipsRapidos(donde) {
    const favs = S.favoritos.slice(0, donde === 'inicio' ? 6 : 12), sug = C.sugerirRapidos(S).slice(0, donde === 'inicio' ? Math.max(0, 4 - favs.length) : 4);
    if (!favs.length && !sug.length) return '';
    const chip = (x, tipo, i) => { const c = catDe(x.cat); return `<button type="button" class="chip rapido ${tipo}" data-act="rapido" data-tipo="${tipo}" data-i="${i}">
      <span>${esc(c ? c.emoji : '•')}</span>${esc(x.desc)} <b>${P(x.monto)}</b></button>`; };
    return `<div class="rapidos ${donde}">${donde === 'hoja' ? '<small>Un toque y queda anotado:</small>' : ''}
      <div class="chips scroll">${favs.map((x, i) => chip(x, 'fav', i)).join('')}${sug.map((x, i) => chip(x, 'sug', i)).join('')}</div></div>`;
  }
  function anotarRapido(x) {
    cerrarHoja();
    deshacer = JSON.stringify(S);
    cambiar(() => {
      S.movs.push({ id: C.nuevoId(), creado: Date.now(), fecha: C.hoyISO(), cat: x.cat, desc: x.desc, monto: x.monto, medio: x.medio || 'Débito', nota: '' });
      mesSel = C.mesActual();
    });
    const extra = mensajeGasto(x.monto);
    toast(`${x.desc} ${P(x.monto)} ✓` + (extra.includes('·') ? ' · ' + extra.split('·')[1].trim() : ''), true);
    try { navigator.vibrate && navigator.vibrate(12); } catch (e) { /* sin vibración */ }
  }

  // ---------- buzón automático: el atajo deja cada compra como un issue en un repo privado de GitHub
  // La llave vive aparte del estado (no viaja en los respaldos) y solo debe tener permiso de Issues en ese repo.
  const CLAVE_BUZON = CLAVE + '.buzon';
  const leerBuzon = () => { try { return JSON.parse(localStorage.getItem(CLAVE_BUZON)) || null; } catch (e) { return null; } };
  const guardarBuzon = bz => localStorage.setItem(CLAVE_BUZON, JSON.stringify(bz));
  let sincronizando = false, ultimaSync = 0;
  async function pedirBuzon(bz, ruta = '', opciones = {}) {
    const r = await fetch(`https://api.github.com/repos/${bz.repo}/issues${ruta}`, Object.assign({ cache: 'no-store' }, opciones, {
      headers: Object.assign({ Authorization: 'Bearer ' + bz.token, Accept: 'application/vnd.github+json' }, opciones.headers || {}) }));
    if (!r.ok) throw new Error(r.status === 401 ? 'la llave no sirve o ya venció' : r.status === 404 || r.status === 403
      ? 'no encuentro el buzón o la llave no tiene permiso de Issues' : 'GitHub respondió ' + r.status);
    return r;
  }
  async function sincronizarBuzon(manual = false) {
    const bz = leerBuzon();
    if (!bz || !bz.repo || !bz.token || !S || bloqueado || sincronizando) return;
    if (!manual && Date.now() - ultimaSync < 45000) return;
    if (!navigator.onLine) { if (manual) toast('Sin internet: lo reviso cuando vuelva la señal'); return; }
    sincronizando = true; ultimaSync = Date.now();
    try {
      const issues = (await (await pedirBuzon(bz, '?state=open&per_page=100&sort=created&direction=asc')).json()).filter(i => !i.pull_request);
      const leidas = issues.map(i => ({ n: i.number, compra: C.leerComprasApplePay(i.title)[0] || C.leerComprasApplePay(i.body || '')[0] })).filter(x => x.compra);
      const cand = C.candidatosApplePay(S, leidas.map(x => x.compra));
      if (cand.nuevas.length) {
        const otros = S.categorias.find(c => C.normal(c.nombre) === 'otros') || S.categorias[S.categorias.length - 1];
        const lista = cand.nuevas.slice(0, 3).map(x => `${x.desc} ${P(x.monto)}`).join(', ') + (cand.nuevas.length > 3 ? '…' : '');
        cambiar(() => {
          cand.nuevas.forEach(x => S.movs.push({ id: C.nuevoId(), creado: Date.now(), fecha: x.fecha, cat: x.cat || otros.id, desc: x.desc, monto: x.monto,
            medio: x.medio, nota: x.tarjeta ? 'Apple Pay · ' + x.tarjeta : 'Apple Pay', revisar: !x.cat }));
          S.importados = (S.importados || []).concat(cand.nuevas.map(x => x.clave)).slice(-3000);
          S.config.applePay = Object.assign({}, S.config.applePay, { ultima: new Date().toISOString(), total: ((S.config.applePay || {}).total || 0) + cand.nuevas.length });
        }, { conDeshacer: true, msg: `🍏 ${plural(cand.nuevas.length, 'compra anotada', 'compras anotadas')}: ${lista}` });
      } else if (manual) toast('Al día: no hay compras nuevas ✓');
      // las leídas se cierran en el buzón; si algo falla, igual no se repiten (se recuerdan en «importados»)
      leidas.forEach(x => pedirBuzon(bz, '/' + x.n, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state: 'closed' }) }).catch(() => {}));
      Object.assign(bz, { ultima: new Date().toISOString(), error: null }); guardarBuzon(bz);
    } catch (e) {
      bz.error = e.message; guardarBuzon(bz);
      if (manual) toast('Buzón: ' + e.message);
    } finally { sincronizando = false; if (vista === 'ajustes' && !$('#hoja').classList.contains('ver')) render(); }
  }

  // ---------- compras de Apple Pay (archivo que llena el atajo de iOS)
  let importPend = null;
  function elegirArchivoApplePay() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.txt,.csv,text/plain'; inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => {
      const f = inp.files[0]; inp.remove();
      if (!f) return;
      const fr = new FileReader();
      fr.onload = () => {
        const compras = C.leerComprasApplePay(fr.result);
        if (!compras.length) return toast('El archivo no tiene compras con el formato del atajo. Revisa la guía en Ajustes.');
        const c = C.candidatosApplePay(S, compras);
        if (!c.nuevas.length) return toast(`No hay compras nuevas (${c.repetidas} ya estaban importadas) ✓`);
        importPend = c; hojaImportar();
      };
      fr.readAsText(f);
    });
    inp.click();
  }
  function hojaImportar() {
    const c = importPend, total = c.nuevas.reduce((t, x) => t + x.monto, 0);
    const opts = sel => `<option value="">— Elige categoría —</option>` + S.categorias.map(k => `<option value="${k.id}" ${k.id === sel ? 'selected' : ''}>${esc(k.emoji)} ${esc(k.nombre)}</option>`).join('');
    abrirHoja(`${plural(c.nuevas.length, 'compra nueva', 'compras nuevas')} de Apple Pay`, `<form id="f-importar">
      <p class="nota izq">${P(total)} en total${c.repetidas ? ` · ${c.repetidas} ya estaban importadas y no se repiten` : ''}. Revisa la categoría de cada una: la app la adivina por el comercio y aprende de lo que corriges.</p>
      ${c.nuevas.map((x, i) => `<div class="imp-fila ${x.cat ? '' : 'falta'}" data-i="${i}">
        <label class="imp-check"><input type="checkbox" name="ok${i}" checked></label>
        <div class="imp-datos">
          <input name="desc${i}" value="${esc(x.desc)}" autocomplete="off">
          <small>${fechaCorta(x.fecha)} · ${esc(x.tarjeta || x.medio)}${x.aprendida ? ' · ✓ como la última vez' : ''}</small>
          <select name="cat${i}">${opts(x.cat)}</select>
        </div>
        <b class="imp-monto">${P(x.monto)}</b></div>`).join('')}
      <p class="nota izq">Las que desmarques no se anotan y no se te vuelven a ofrecer (por ejemplo, una transferencia o algo que ya anotaste a mano).</p>
      <button class="primario">Guardar compras</button>
    </form>`);
  }

  function filaMov(m) {
    const c = catDe(m.cat);
    return `<button class="fila-mov" data-act="editar-mov" data-id="${m.id}">
      <span class="emo">${esc(c ? c.emoji : '?')}</span>
      <div><b>${esc(m.desc || (c ? c.nombre : 'Gasto'))}${m.revisar ? ' <i class="revisar">elige categoría</i>' : ''}</b><small>${m.desc && c ? esc(c.nombre) + ' · ' : ''}${esc(m.medio || '')}${m.nota ? ' · ' + esc(m.nota) : ''}</small></div>
      <span class="monto">${P(m.monto)}</span></button>`;
  }

  function etiquetaDia(f) {
    const hoy = C.hoyISO(), ayer = C.hoyISO(new Date(Date.now() - 864e5));
    if (f === hoy) return 'Hoy';
    if (f === ayer) return 'Ayer';
    const d = new Date(f + 'T12:00:00');
    return DIAS[d.getDay()] + ' ' + fechaCorta(f);
  }

  function vMovs() {
    const seg = segmento('sub-gastos', subGastos, [['lista', 'Lista'], ['analisis', 'Análisis'], ['buscar', '🔍 Buscar']]);
    if (subGastos === 'analisis') return seg + vAnalisis();
    if (subGastos === 'buscar') return seg + vBuscar();
    let movs = C.movsMes(S, mesSel);
    const usadas = S.categorias.filter(c => movs.some(m => m.cat === c.id));
    if (filtroCat && !usadas.some(c => c.id === filtroCat)) filtroCat = '';
    if (filtroCat) movs = movs.filter(m => m.cat === filtroCat);
    const total = movs.reduce((t, m) => t + m.monto, 0);
    const grupos = [];
    movs.forEach(m => {
      const g = grupos[grupos.length - 1];
      if (g && g.f === m.fecha) g.l.push(m); else grupos.push({ f: m.fecha, l: [m] });
    });
    const btnAp = S.config.applePay ? '<button class="secundario btn-ap" data-act="importar-ap">📥 Importar compras de Apple Pay</button>' : '';
    return `${seg}${btnAp}<div class="resumen-lin"><span>${plural(movs.length, 'gasto')}${filtroCat ? ' en ' + esc(catDe(filtroCat).nombre) : ''}</span><b>${P(total)}</b></div>
    ${usadas.length > 1 ? `<div class="chips scroll">
      <button class="chip ${filtroCat ? '' : 'sel'}" data-act="filtro" data-id="">Todos</button>
      ${usadas.map(c => `<button class="chip ${filtroCat === c.id ? 'sel' : ''}" data-act="filtro" data-id="${c.id}">${esc(c.emoji)} ${esc(c.nombre)}</button>`).join('')}
    </div>` : ''}
    ${grupos.length ? grupos.map(g => `<section class="card">
      <div class="card-cab"><h3>${etiquetaDia(g.f)}</h3><span>${P(g.l.reduce((t, m) => t + m.monto, 0))}</span></div>
      ${g.l.map(filaMov).join('')}</section>`).join('')
      : `<div class="vacio-guia grande"><span>📝</span><p>No hay gastos en ${mesMin(mesSel)}.<br>Anota todo lo que gastes, hasta lo más chico: es la única forma de ver en qué se va la plata. Toma 5 segundos: escribe «3 lucas bodega».</p><button class="primario" data-act="enfocar-anotar" >Anotar un gasto</button></div>`}`;
  }

  const FB_VACIO = { q: '', rango: '12m', desde: '', hasta: '', cat: '', medio: '', min: 0, max: 0 };
  let fb = Object.assign({}, FB_VACIO);
  function fechasRango() {
    const hoy = C.hoyISO(), m = C.mesActual();
    switch (fb.rango) {
      case 'mes': return [mesSel + '-01', mesSel + '-31'];
      case '3m': return [C.sumarMeses(m, -2) + '-01', hoy];
      case 'anio': return [m.slice(0, 4) + '-01-01', hoy];
      case '12m': return [C.sumarMeses(m, -11) + '-01', hoy];
      case 'custom': return [fb.desde || '', fb.hasta || ''];
      default: return ['', ''];
    }
  }
  function vBuscar() {
    const rangos = [['mes', C.nombreMes(mesSel)], ['3m', 'Últimos 3 meses'], ['anio', 'Este año'], ['12m', 'Últimos 12 meses'], ['todo', 'Todo'], ['custom', 'Elegir fechas']];
    return `<form id="f-buscar" class="card buscador" autocomplete="off">
      <input name="q" type="search" placeholder="🔍 uber, almuerzo, farmacia…" value="${esc(fb.q)}" enterkeyhint="search">
      <div class="fila2">
        <select name="rango">${rangos.map(([k, l]) => `<option value="${k}" ${fb.rango === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <select name="cat"><option value="">Todas las categorías</option>${S.categorias.map(c => `<option value="${c.id}" ${fb.cat === c.id ? 'selected' : ''}>${esc(c.emoji)} ${esc(c.nombre)}</option>`).join('')}</select>
      </div>
      <div class="fila2" id="rango-custom" ${fb.rango === 'custom' ? '' : 'hidden'}><input type="date" name="desde" value="${fb.desde}"><input type="date" name="hasta" value="${fb.hasta}"></div>
      <div class="fila3">
        <select name="medio"><option value="">Todo medio</option>${C.MEDIOS.map(x => `<option ${fb.medio === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
        ${campoMonto('min', fb.min, 'Desde $')}${campoMonto('max', fb.max, 'Hasta $')}
      </div>
      <button type="button" class="link" data-act="limpiar-busqueda">Limpiar filtros</button>
    </form>
    <div id="res-busqueda">${resultadosBusqueda()}</div>`;
  }
  function actualizarBusqueda(f) {
    fb = { q: f.elements.q.value, rango: f.elements.rango.value, desde: f.elements.desde.value, hasta: f.elements.hasta.value,
      cat: f.elements.cat.value, medio: f.elements.medio.value, min: C.parseMonto(f.elements.min.value) || 0, max: C.parseMonto(f.elements.max.value) || 0 };
    $('#rango-custom').hidden = fb.rango !== 'custom';
    $('#res-busqueda').innerHTML = resultadosBusqueda();
  }
  function resultadosBusqueda() {
    const [desde, hasta] = fechasRango();
    const r = C.buscarMovs(S, Object.assign({}, fb, { desde, hasta }));
    if (!r.n) return '<p class="vacio grande">No encontré gastos con esos filtros.</p>';
    const anioHoy = C.hoyISO().slice(0, 4), max = r.porCat.length ? r.porCat[0].total : 1;
    const grupos = [];
    r.lista.slice(0, 150).forEach(m => { const g = grupos[grupos.length - 1]; if (g && g.f === m.fecha) g.l.push(m); else grupos.push({ f: m.fecha, l: [m] }); });
    return `<section class="card">
      <div class="stats">
        <div><span>Total</span><b>${P(r.total)}</b><small>${plural(r.n, 'gasto')}</small></div>
        <div><span>Promedio</span><b>${P(r.promedio)}</b><small>por gasto</small></div>
        <div><span>Al mes</span><b>${P(r.porMes)}</b><small>${plural(r.meses, 'mes', 'meses')} con gastos</small></div>
      </div>
      ${r.porCat.length > 1 ? r.porCat.slice(0, 5).map(x => `<div class="fila-medio"><div class="cat-lin"><span>${esc(x.cat.emoji)} ${esc(x.cat.nombre)} <small>· ${x.n}</small></span><span>${P(x.total)}</span></div>
        <div class="barra fina"><i style="width:${x.total / max * 100}%"></i></div></div>`).join('') : ''}
    </section>
    ${grupos.map(g => `<section class="card"><div class="card-cab"><h3>${etiquetaDia(g.f)}${g.f.slice(0, 4) !== anioHoy ? ' ' + g.f.slice(0, 4) : ''}</h3><span>${P(g.l.reduce((t, m) => t + m.monto, 0))}</span></div>
      ${g.l.map(filaMov).join('')}</section>`).join('')}
    ${r.n > 150 ? `<p class="nota">Se muestran los 150 más recientes de ${r.n}.</p>` : ''}`;
  }

  function vAnalisis() {
    const a = C.analisisMes(S, mesSel);
    if (!a.n && !a.totalPrev) return `<div class="vacio-guia grande"><span>📊</span><p>Aquí verás en qué se va tu plata: por categoría, por medio de pago, tus gastos más grandes y la comparación con el mes anterior.<br><b>Anota tus gastos de esta semana</b> y el análisis aparece solo.</p><button class="primario" data-act="enfocar-anotar" >Anotar un gasto</button></div>`;
    const dif = a.total - a.totalPrev;
    const delta = (act, prev) => {
      if (!prev) return act ? '<small class="pend">nuevo</small>' : '';
      const d = act - prev;
      return `<small class="${d > 0 ? 'rojo' : 'ok'}">${d > 0 ? '▲' : d < 0 ? '▼' : '='} ${P(Math.abs(d))}</small>`;
    };
    const maxCat = Math.max(1, ...a.porCat.map(x => Math.max(x.gastado, x.tope)));
    const maxH = Math.max(1, ...a.historial.map(h => Math.max(h.ingresos, h.cuentas + h.variable + h.ahorro)));
    return `<section class="card">
      <div class="stats">
        <div><span>Gastado</span><b>${P(a.total)}</b><small>${plural(a.n, 'gasto')}</small></div>
        <div><span>vs ${mesMin(C.sumarMeses(mesSel, -1))}</span><b class="${dif > 0 ? 'rojo' : 'ok'}">${dif > 0 ? '+' : dif < 0 ? '−' : ''}${P(Math.abs(dif)).replace('−', '')}</b>
          <small>${a.totalPrev ? (dif > 0 ? 'más' : 'menos') + ' que el mes pasado' : 'sin datos antes'}</small></div>
        <div><span>Promedio diario</span><b>${P(a.promedioDiario)}</b><small>${a.dias ? 'en ' + plural(a.dias, 'día') : ''}</small></div>
      </div>
    </section>
    <section class="card">
      <div class="card-cab"><h3>Por categoría</h3><span>vs mes anterior</span></div>
      ${a.porCat.map(x => `<button class="fila-cat" data-act="ver-cat" data-id="${x.cat.id}">
        <span class="emo">${esc(x.cat.emoji)}</span>
        <div class="cat-info"><div class="cat-lin"><span>${esc(x.cat.nombre)} <small>· ${plural(x.n, 'gasto')}</small></span><span>${P(x.gastado)}</span></div>
          <div class="barra fina doble"><i style="width:${x.gastado / maxCat * 100}%"></i>${x.tope ? `<em style="left:${x.tope / maxCat * 100}%"></em>` : ''}</div>
          <div class="cat-lin sub"><small>${x.tope ? `${pct(x.gastado, x.tope)}% del tope` : 'sin tope'}</small>${delta(x.gastado, x.prev)}</div></div></button>`).join('')}
    </section>
    ${a.porMedio.length ? `<section class="card">
      <div class="card-cab"><h3>Por medio de pago</h3></div>
      ${a.porMedio.map(x => `<div class="fila-medio"><div class="cat-lin"><span>${esc(x.medio)}</span><span>${P(x.gastado)} <small>${pct(x.gastado, a.total)}%</small></span></div>
        <div class="barra fina"><i style="width:${pct(x.gastado, a.total)}%"></i></div></div>`).join('')}
    </section>` : ''}
    ${a.top.length ? `<section class="card"><div class="card-cab"><h3>Gastos más grandes</h3></div>${a.top.map(filaMov).join('')}</section>` : ''}
    <section class="card">
      <div class="card-cab"><h3>Últimos 6 meses</h3></div>
      <div class="graf">${a.historial.map(h => `<button class="col ${h.mes === mesSel ? 'sel' : ''}" data-act="ir-mes" data-m="${h.mes}">
        <div class="col-barra" style="height:${Math.max(h.ingresos, 1) / maxH * 100}%">
          <i class="s-libre" style="flex:${Math.max(0, h.ingresos - h.cuentas - h.variable - h.ahorro)}"></i>
          <i class="s-aho" style="flex:${h.ahorro}"></i><i class="s-gas" style="flex:${h.variable}"></i><i class="s-fijo" style="flex:${h.cuentas}"></i></div>
        <span>${MESES_C[Number(h.mes.slice(5)) - 1]}</span></button>`).join('')}</div>
      <div class="leyenda"><span><i class="pt s-fijo"></i>Cuentas</span><span><i class="pt s-gas"></i>Día a día</span><span><i class="pt s-aho"></i>Ahorro</span><span><i class="pt s-libre"></i>Sobró</span></div>
    </section>`;
  }

  function vCuentas() {
    const seg = segmento('sub', subCuentas, [['mes', 'Este mes'], ['fijas', 'Fijas'], ['deudas', 'Deudas'], ['adicionales', 'Adicionales']]);
    const filaPago = c => `<button class="fila-cuenta ${c.pago ? 'pagada' : ''}" data-act="cuenta" data-k="${c.key}">
        <span class="check">${c.pago ? '✓' : ''}</span>
        <div><b>${esc(c.nombre)}</b><small>${c.pago ? 'pagada el ' + fechaCorta(c.pago.fecha) : (c.dia ? 'vence el ' + c.dia : esc(c.tipo))}</small></div>
        <span class="monto">${P(c.monto)}${c.pago && c.pago.monto !== c.plan ? `<small>plan ${P(c.plan)}</small>` : ''}</span></button>`;

    if (subCuentas === 'mes') {
      const cs = C.cuentasMes(S, mesSel);
      const total = cs.reduce((t, c) => t + c.monto, 0), pag = cs.filter(c => c.pago).reduce((t, c) => t + c.monto, 0);
      const grupo = (cl, titulo, vacio) => {
        const l = cs.filter(c => c.clase === cl);
        if (!l.length && !vacio) return '';
        return `<section class="card"><div class="card-cab"><h3>${titulo}</h3><span>${P(l.reduce((t, c) => t + c.monto, 0))}</span></div>
          ${l.map(filaPago).join('') || `<p class="vacio">${vacio}</p>`}</section>`;
      };
      return `${seg}
      <div class="resumen-lin"><span>Pagado ${P(pag)} de ${P(total)}</span><b>${cs.filter(c => c.pago).length}/${cs.length}</b></div>
      <div class="barra"><i style="width:${total ? pag / total * 100 : 0}%"></i></div>
      ${grupo('fijo', 'Cuentas fijas', 'Sin cuentas fijas este mes. Agrega lo que pagas todos los meses (arriendo, luz, internet) en la pestaña «Fijas» o con el botón de abajo.')}
      ${cs.some(c => c.clase === 'fijo') ? '' : '<button class="primario" data-act="nuevo-fijo">+ Agregar una cuenta fija</button>'}
      ${grupo('cuota', 'Cuotas')}
      ${grupo('adicional', 'Gastos adicionales')}
      <button class="secundario" data-act="nuevo-adicional">+ Gasto adicional de ${mesMin(mesSel)}</button>
      <p class="nota">Toca una cuenta para marcarla pagada. El monto real que anotes reemplaza al plan solo en ese mes.</p>`;
    }

    if (subCuentas === 'fijas') {
      const act = S.fijos.filter(f => (!f.desde || f.desde <= mesSel) && (!f.hasta || f.hasta >= mesSel));
      const fut = S.fijos.filter(f => f.desde > mesSel);
      const baja = S.fijos.filter(f => f.hasta && f.hasta < mesSel);
      const fila = (f, det) => `<button class="fila-cuenta ${f.hasta && f.hasta < mesSel ? 'terminada' : ''}" data-act="editar-fijo" data-id="${f.id}">
        <div><b>${esc(f.nombre)}</b><small>${det}</small></div><span class="monto">${P(f.monto)}</span></button>`;
      const total = act.reduce((t, f) => t + f.monto, 0);
      return `${seg}
      <div class="resumen-lin"><span>${plural(act.length, 'cuenta fija', 'cuentas fijas')} en ${mesMin(mesSel)}</span><b>${P(total)}</b></div>
      <section class="card">${act.map(f => fila(f, esc(f.tipo) + (f.dia ? ' · vence el ' + f.dia : '') + (f.hasta ? ' · hasta ' + mesCorto(f.hasta) : ''))).join('') || '<p class="vacio">Sin cuentas fijas.</p>'}
        <button class="link" data-act="nuevo-fijo">+ Nueva cuenta fija</button></section>
      ${fut.length ? `<section class="card"><div class="card-cab"><h3>Empiezan más adelante</h3></div>${fut.map(f => fila(f, 'desde ' + mesCorto(f.desde))).join('')}</section>` : ''}
      ${baja.length ? `<section class="card"><div class="card-cab"><h3>Dadas de baja</h3></div>${baja.map(f => fila(f, 'hasta ' + mesCorto(f.hasta))).join('')}</section>` : ''}
      <p class="nota">Toca una cuenta para cambiar el monto, darla de baja desde un mes o eliminarla.</p>`;
    }

    if (subCuentas === 'adicionales') {
      const ad = S.adicionales.slice().sort((a, b) => a.mes.localeCompare(b.mes));
      const este = ad.filter(a => a.mes === mesSel), prox = ad.filter(a => a.mes > mesSel), ant = ad.filter(a => a.mes < mesSel).reverse().slice(0, 10);
      const pagos = S.pagos;
      const fila = a => { const p = (pagos[a.mes] || {})['a:' + a.id];
        return `<button class="fila-cuenta ${p ? 'pagada' : ''}" data-act="editar-adicional" data-id="${a.id}">
        <span class="check">${p ? '✓' : ''}</span><div><b>${esc(a.nombre)}</b><small>${C.nombreMes(a.mes)}${a.nota ? ' · ' + esc(a.nota) : ''}</small></div>
        <span class="monto">${P(p ? p.monto : a.monto)}</span></button>`; };
      return `${seg}
      <p class="nota izq">Gastos puntuales que sabes que vienen: regalos de Navidad, permiso de circulación, un cumpleaños, una mantención. Se descuentan de lo disponible solo en su mes.</p>
      <section class="card"><div class="card-cab"><h3>${C.nombreMes(mesSel)}</h3><span>${P(este.reduce((t, a) => t + a.monto, 0))}</span></div>
        ${este.map(fila).join('') || '<p class="vacio">Ninguno este mes.</p>'}
        <button class="link" data-act="nuevo-adicional">+ Nuevo gasto adicional</button></section>
      ${prox.length ? `<section class="card"><div class="card-cab"><h3>Próximos</h3><span>${P(prox.reduce((t, a) => t + a.monto, 0))}</span></div>${prox.map(fila).join('')}</section>` : ''}
      ${ant.length ? `<section class="card"><div class="card-cab"><h3>Anteriores</h3></div>${ant.map(fila).join('')}</section>` : ''}`;
    }

    const ds = S.deudas.slice().sort((a, b) => (a.fin || '9999').localeCompare(b.fin || '9999'));
    const activas = ds.filter(d => !C.estadoDeuda(d, mesSel).terminada), term = ds.filter(d => C.estadoDeuda(d, mesSel).terminada);
    const totalCuota = activas.filter(d => !d.inicio || d.inicio <= mesSel).reduce((t, d) => t + d.cuota, 0);
    const totalSaldo = activas.reduce((t, d) => t + (C.estadoDeuda(d, mesSel).saldo || 0), 0);
    const fila = d => {
      const e = C.estadoDeuda(d, mesSel);
      let det;
      if (e.terminada) det = `terminó en ${mesCorto(d.fin)}${S.config.sumarCuotas && d.fin >= S.config.inicio ? ' · su cuota ahora va a tu ahorro' : ''}`;
      else if (!d.fin) det = '<span class="pend">falta el mes de la última cuota</span>';
      else det = `${e.pagadas != null ? `cuota ${e.pagadas + 1} de ${e.total} · ` : ''}quedan ${e.cuotasRestantes} · termina en ${mesCorto(d.fin)}`;
      return `<button class="fila-deuda ${e.terminada ? 'terminada' : ''}" data-act="editar-deuda" data-id="${d.id}">
        <div><b>${esc(d.nombre)}</b><small>${det}</small></div>
        <span class="monto">${P(d.cuota)}<small>${e.saldo ? 'saldo ' + P(e.saldo) : 'al mes'}</small></span></button>`;
    };
    return `${seg}
    <div class="resumen-lin"><span>Pagas en cuotas al mes</span><b>${P(totalCuota)}</b></div>
    ${totalSaldo ? `<div class="resumen-lin chico"><span>Te queda por pagar (con fecha conocida)</span><b>${P(totalSaldo)}</b></div>` : ''}
    <section class="card">${activas.length ? activas.map(fila).join('') : '<p class="vacio">Sin deudas vigentes. 🎉</p>'}
      <button class="link" data-act="nueva-deuda">+ Nueva deuda en cuotas</button></section>
    ${term.length ? `<section class="card"><div class="card-cab"><h3>Terminadas</h3></div>${term.map(fila).join('')}</section>` : ''}
    <p class="nota">Las cuotas aparecen solas en tus cuentas de cada mes y dejan de cobrarse después de la última.</p>`;
  }

  function vAhorro() {
    const r = C.resumenMes(S, mesSel);
    const a = C.resumenAhorro(S, mesSel < S.config.inicio ? S.config.inicio : mesSel);
    const ap = r.apartado || 0;
    const activas = a.metas.filter(x => x.activa), cerradas = a.metas.filter(x => !x.activa);
    const tarjeta = x => {
      const m = x.meta;
      let info = '';
      if (m.objetivo && x.falta === 0) info = '<span class="ok">Meta cumplida 🎉</span>';
      else if (m.objetivo) {
        info = x.llegaEn ? `A este ritmo llegas en <b>${mesCorto(x.llegaEn)}</b>` : 'Ponle un aporte mensual para saber cuándo llegas';
        if (m.fecha && x.necesario != null) info += `<br>Para llegar en ${mesCorto(m.fecha)} necesitas <b>${P(x.necesario)}</b> al mes`;
      } else info = 'Ahorro sin objetivo: suma mes a mes';
      return `<section class="card meta-card ${x.activa ? '' : 'terminada'}">
        <button class="meta-cab" data-act="editar-meta" data-id="${m.id}">
          <span class="emo">${esc(m.emoji)}</span>
          <div><b>${esc(m.nombre)}</b><small>${P(m.aporte)} al mes${x.extra ? ` + ${P(x.extra)} de cuotas terminadas` : ''}${m.principal && S.metas.length > 1 ? ' · principal' : ''}</small></div>
          <span class="monto">${P(x.saldo)}<small>${m.objetivo ? 'de ' + P(m.objetivo) : 'ahorrado'}</small></span></button>
        ${m.objetivo ? `<div class="barra verde"><i style="width:${x.pct * 100}%"></i></div>` : ''}
        <p class="meta-info">${info}</p>
        ${x.activa ? `<div class="meta-pie"><span>${mesMin(mesSel)}: <b>${P(x.aportadoMes)}</b> de ${P(x.delMes)}</span>
          <button class="btn-chico" data-act="aportar" data-id="${m.id}">Aportar</button></div>` : ''}
      </section>`;
    };
    return `<section class="hero verde">
      <div class="hero-lbl">Ahorro de ${mesMin(mesSel)}</div>
      <div class="hero-monto">${P(ap)} <small>de ${P(r.meta)}</small></div>
      <div class="barra ${ap >= r.meta && r.meta ? '' : 'casi'}"><i style="width:${r.meta ? Math.min(100, ap / r.meta * 100) : 0}%"></i></div>
      <div class="hero-pie"><span>Total ahorrado ${P(a.total)}</span><span>${a.registrados ? `meta cumplida ${a.cumplidos} de ${a.registrados} meses` : ''}</span></div>
      ${S.metas.length ? '<button class="primario claro" data-act="aportar">Anotar aporte</button>' : ''}
    </section>
    ${!a.total && !S.aportes.length ? `<section class="card consejos"><div class="consejo"><span class="c-emo">🌱</span><div>
      <b>${conNombre('Tu primer ahorro empieza hoy')}</b><p>No importa si es poco. Aparta algo este mes, anótalo con «Aportar» y mira cómo crece. Ahorrar es un hábito: se entrena.</p></div></div></section>` : ''}
    ${activas.map(tarjeta).join('')}
    <button class="secundario" data-act="nueva-meta">+ Nueva meta de ahorro</button>
    ${a.movimientos.length ? `<section class="card"><div class="card-cab"><h3>Movimientos de ${mesMin(mesSel)}</h3></div>
      ${a.movimientos.map(x => { const m = metaDe(x.meta); return `<button class="fila-cuenta" data-act="editar-aporte" data-id="${x.id}">
        <span class="emo">${esc(m ? m.emoji : '?')}</span><div><b>${x.monto < 0 ? 'Retiro de ' : ''}${esc(m ? m.nombre : 'Meta borrada')}</b><small>${fechaCorta(x.fecha)}${x.nota ? ' · ' + esc(x.nota) : ''}</small></div>
        <span class="monto ${x.monto < 0 ? 'rojo' : ''}">${P(x.monto)}</span></button>`; }).join('')}</section>` : ''}
    ${cerradas.length ? `<h3 class="sub-sec">Metas cerradas</h3>${cerradas.map(tarjeta).join('')}` : ''}
    <section class="card">
      <div class="card-cab"><h3>Mes a mes</h3></div>
      ${a.filas.map(f => `<div class="fila-cuenta ${f.apartado != null && f.apartado >= f.meta ? 'pagada' : ''}">
        <span class="check">${f.apartado != null && f.apartado >= f.meta ? '✓' : ''}</span>
        <div><b>${C.nombreMes(f.mes)}</b><small>meta ${P(f.meta)}</small></div>
        <span class="monto">${f.apartado == null ? '<small>sin aportes</small>' : P(f.apartado)}</span></div>`).join('')}
    </section>`;
  }

  function vSueldos() {
    const h = C.historialSueldos(S, C.mesActual());
    const actual = C.ingresosMes(S, C.mesActual());
    return `<section class="hero verde">
      <div class="hero-lbl">Sueldos recibidos en ${h.anio}</div>
      <div class="hero-monto">${P(h.totalAnio)}</div>
      <div class="hero-sub">${h.mesesAnio ? `en ${plural(h.mesesAnio, 'mes', 'meses')} · promedio ${P(Math.round(h.totalAnio / h.mesesAnio))} (con ingresos extra)` : 'Registra tu sueldo cada vez que te paguen para tener tu historial.'}</div>
      ${actual.recibido ? '' : `<button class="primario claro" data-act="registrar-sueldo" data-m="${C.mesActual()}">💰 Registrar sueldo de ${mesMin(C.mesActual())}</button>`}
    </section>
    <section class="card">
      <div class="card-cab"><h3>Mes a mes</h3><span>toca para ver o editar</span></div>
      ${h.filas.map(f => {
        const r = f.registro || {};
        const det = [r.fecha ? 'pagado el ' + fechaCorta(r.fecha) : 'por recibir', r.quincena ? 'adelanto ' + P(r.quincena.monto) : '', r.bruto ? 'bruto ' + P(r.bruto) : '', r.descuentos ? 'descuentos ' + P(r.descuentos) : ''].filter(Boolean).join(' · ');
        return `<button class="fila-cuenta ${f.recibido ? 'pagada' : ''}" data-act="registrar-sueldo" data-m="${f.mes}">
          <span class="check">${f.recibido ? '✓' : ''}</span>
          <div><b>${C.nombreMes(f.mes)}</b><small>${det}${r.nota ? ' · ' + esc(r.nota) : ''}</small></div>
          <span class="monto">${f.recibido ? P(f.liquido) : `<small>esperado</small>${P(f.liquido)}`}
            ${f.dif ? `<small class="${f.dif > 0 ? 'ok' : 'rojo'}">${f.dif > 0 ? '▲' : '▼'} ${P(Math.abs(f.dif))}</small>` : ''}</span></button>`;
      }).join('')}
    </section>
    <p class="nota">El sueldo registrado de un mes reemplaza al sueldo base de Ajustes en los cálculos de ese mes.</p>`;
  }

  function vPlan() {
    const d = C.diagnostico(S), rr = C.rachaRetos(S), n = C.racha(S);
    const fila = (lbl, p, rec, mayor, monto, ayuda) => {
      const bien = mayor ? p >= rec : p <= rec;
      return `<div class="regla"><div class="cat-lin"><span>${lbl}</span><span><b class="${bien ? 'ok' : 'pend'}">${Math.round(p * 100)}%</b> <small>· ${P(monto)}</small></span></div>
        <div class="barra fina doble ${bien ? '' : 'casi'}"><i style="width:${Math.min(100, p * 100)}%"></i><em style="left:${rec * 100}%"></em></div>
        <small>${ayuda} ${mayor ? 'mínimo' : 'máximo'} ${Math.round(rec * 100)}%</small></div>`;
    };
    const msgs = [];
    if (d.pAho < 0.1) msgs.push(`Lo primero: llega a apartar el 10% (${P(Math.round(d.ingresos * 0.1 / 1000) * 1000)} al mes). Sube el aporte de a poco: 5% este mes, 10% el próximo.`);
    if (d.pNec > 0.5) msgs.push(`Tus cuentas y cuotas se llevan el ${Math.round(d.pNec * 100)}% del sueldo. Revisa si puedes bajar alguna: plan de celular, internet, streaming o renegociar una cuota.`);
    if (d.pVar > 0.3) msgs.push(`Tu día a día se lleva el ${Math.round(d.pVar * 100)}%. Los retos semanales y el límite diario son tu mejor herramienta aquí.`);
    if (!msgs.length) msgs.push('Tu reparto está sano. Ahora el desafío es la constancia: aparta el ahorro todos los meses y mantén la racha.');
    return `<section class="hero verde plan-hero">
      <div class="hero-lbl">${conNombre('Tu plan')}</div>
      <div class="hero-monto">${P(d.proyeccion12)}</div>
      <div class="hero-sub">es lo que tendrías ahorrado en 12 meses, si apartas ${P(d.aporteMes)} cada mes${d.total ? ` (hoy llevas ${P(d.total)})` : ''}.</div>
    </section>

    <section class="card">
      <div class="card-cab"><h3>Cómo se reparte tu sueldo</h3><span>${d.base === 'real' ? 'promedio de ' + plural(d.meses.length, 'mes', 'meses') : 'según tu plan de este mes'}</span></div>
      <p class="nota izq">La regla 50/30/20: la mitad para lo necesario, un 30% para el día a día y al menos un 20% para ahorrar.</p>
      ${fila('🏠 Cuentas y cuotas', d.pNec, 0.5, false, d.necesidades, '')}
      ${fila('🛒 Día a día', d.pVar, 0.3, false, d.variable, '')}
      ${fila('🐷 Ahorro', d.pAho, 0.2, true, d.ahorro, '')}
      ${msgs.map(m => `<p class="consejo-plan">💡 ${m}</p>`).join('')}
    </section>

    ${d.recortes.length ? `<section class="card">
      <div class="card-cab"><h3>Dónde puedes recortar</h3><span>bajando un 20%</span></div>
      ${d.recortes.map(x => `<div class="fila-cuenta"><span class="emo">${esc(x.cat.emoji)}</span><div><b>${esc(x.cat.nombre)}</b><small>gastas ~${P(x.prom)} al mes</small></div>
        <span class="monto ok">+${P(x.ahorro)}<small>al mes · ${P(x.ahorro * 12)} al año</small></span></div>`).join('')}
    </section>` : ''}

    <section class="card">
      <div class="card-cab"><h3>Tus próximos pasos</h3><span>${d.pasos.filter(x => x.ok).length} de ${d.pasos.length}</span></div>
      ${d.pasos.map(x => `<div class="fila-cuenta paso ${x.ok ? 'pagada' : ''}"><span class="check">${x.ok ? '✓' : ''}</span><div><b>${x.texto}</b></div>
        ${x.ok ? '' : `<button class="btn-chico" data-act="${x.act}">Hacerlo</button>`}</div>`).join('')}
    </section>

    <section class="card">
      <div class="card-cab"><h3>Tu constancia</h3></div>
      <div class="stats">
        <div><span>Racha diaria</span><b>🔥 ${n}</b><small>días cumpliendo el límite</small></div>
        <div><span>Retos</span><b>${rr.cumplidos} de ${rr.total}</b><small>cumplidos</small></div>
        <div><span>Retos seguidos</span><b>${rr.racha}</b><small>${rr.racha ? '¡bien!' : 'parte esta semana'}</small></div>
      </div>
      <button class="secundario" data-act="revision">Revisión de la semana</button>
    </section>`;
  }

  function tarjetaApplePay() {
    const ap = S.config.applePay;
    return `<section class="card" id="sec-applepay">
      <div class="card-cab"><h3>🍏 Apple Pay automático</h3>${ap ? `<span>${ap.total} importados</span>` : ''}</div>
      <p class="nota izq">Cada vez que pagas con Apple Pay, un atajo del iPhone anota la compra en un archivo. Desde aquí la importas con dos toques y la app le pone la categoría.
        ${ap ? `<br><b>Última importación: ${new Date(ap.ultima).toLocaleDateString('es-CL')}</b>` : ''}</p>
      ${tarjetaBuzon()}
      <button class="${leerBuzon() ? 'secundario' : 'primario'}" data-act="importar-ap">📥 Importar desde el archivo</button>
      <details class="detalle guia" ${ap || leerBuzon() ? '' : 'open'}><summary>Cómo crear el atajo (una sola vez, 3 minutos)</summary>
        <ol>
          <li>Abre la app <b>Atajos</b> → pestaña <b>Automatización</b> → <b>+</b> (Nueva automatización).</li>
          <li>Elige <b>Transacción</b>. Marca tus tarjetas (<b>Tenpo</b> y <b>Banco Falabella</b>) y deja todas las categorías y comercios.</li>
          <li>Elige <b>Ejecutar inmediatamente</b> (puedes apagar «Notificar al ejecutar») → <b>Siguiente</b> → <b>Nuevo atajo en blanco</b>.</li>
          <li><b>Agregar acción</b> → busca <b>«Agregar al archivo de texto»</b>.</li>
          <li>En el texto arma esta línea con las variables, separadas por punto y coma:<br>
            <code>Fecha actual ; Importe ; Comercio ; Tarjeta o pase</code><br>
            • <b>Fecha actual</b>: tócala → Formato de fecha <b>Personalizado</b> → <code>yyyy-MM-dd HH:mm</code>.<br>
            • <b>Importe</b>, <b>Comercio</b> y <b>Tarjeta o pase</b>: toca <b>Entrada del atajo</b> y elige esa propiedad (el nombre puede variar un poco según tu iOS).</li>
          <li>En la ruta del archivo escribe <code>Gastos/applepay.txt</code> y activa <b>Crear nueva línea</b>. Listo.</li>
          <li><b>Para que sea automático</b> (con el buzón conectado): agrega otra acción, <b>«Obtener contenido de URL»</b>:<br>
            • URL: <code>https://api.github.com/repos/${esc((leerBuzon() || {}).repo || 'usuario/gastos-buzon')}/issues</code><br>
            • Método <b>POST</b> · Encabezados: <code>Authorization</code> = <code>Bearer</code> + espacio + tu llave, y <code>Accept</code> = <code>application/vnd.github+json</code><br>
            • Cuerpo de la solicitud <b>JSON</b> → campo de texto <code>title</code> con la misma línea del paso 5.<br>
            Deja también la acción del archivo: si pagas sin señal, la compra queda en el archivo y la importas a mano.</li>
        </ol>
        <p class="nota izq">Para importar: toca el botón de arriba → <b>Explorar</b> → <b>iCloud Drive</b> → <b>Atajos</b> → <b>Gastos</b> → <b>applepay.txt</b>. La próxima vez el iPhone recuerda la carpeta. No hace falta borrar el archivo: lo que ya importaste no se repite.</p>
        <p class="nota izq">Requiere iOS 17 o más nuevo. Las compras con la tarjeta física (sin Apple Pay) no pasan por el atajo: esas anótalas con +.</p>
      </details>
    </section>`;
  }

  function tarjetaBuzon() {
    const bz = leerBuzon();
    if (bz) return `<div class="buzon ok-box">
        <b>⚡ Automático activado</b>
        <small>Buzón <code>${esc(bz.repo)}</code> · ${bz.error ? `<span class="rojo">${esc(bz.error)}</span>` : bz.ultima ? 'revisado ' + new Date(bz.ultima).toLocaleString('es-CL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'aún sin revisar'}</small>
        <div class="fila2"><button class="secundario" data-act="sync-buzon">🔄 Revisar ahora</button><button class="secundario" data-act="desconectar-buzon">Desconectar</button></div>
      </div>`;
    return `<details class="detalle buzon"><summary>⚡ Hacerlo 100% automático (sin importar)</summary>
      <p class="nota izq">El atajo manda cada compra a un buzón privado en tu GitHub y la app la anota sola cada vez que la abres. El monto y el comercio quedan guardados en ese repositorio privado.</p>
      <ol class="guia-ol">
        <li>Crea una llave en <b>github.com/settings/personal-access-tokens/new</b> (con tu cuenta): <b>Only select repositories</b> → tu buzón · Permisos → <b>Issues: Read and write</b> · vencimiento a 1 año.</li>
        <li>Pega aquí el buzón y la llave, y toca Conectar.</li>
        <li>En tu atajo de Apple Pay agrega la acción <b>«Obtener contenido de URL»</b> (la guía de abajo, paso 7).</li>
      </ol>
      <form id="f-buzon">
        <input name="repo" placeholder="usuario/gastos-buzon" autocomplete="off" autocapitalize="none" spellcheck="false">
        <input name="token" type="password" placeholder="Llave (github_pat_…)" autocomplete="off" autocapitalize="none" spellcheck="false">
        <button class="primario">Conectar</button>
      </form>
    </details>`;
  }

  function tarjetaPrivacidad() {
    const bl = leerBloqueo();
    const fid = window.PublicKeyCredential ? '' : 'disabled';
    return `<section class="card">
      <div class="card-cab"><h3>Privacidad</h3></div>
      <label class="campo switch"><span>Ocultar los montos <small>(también con el 👁️ de arriba)</small></span><input type="checkbox" data-act-cambio="ocultar" ${oculto ? 'checked' : ''}></label>
      <label class="campo switch"><span>Pedir PIN al abrir la app</span><input type="checkbox" data-act-cambio="bloqueo" ${bl ? 'checked' : ''}></label>
      <div id="fila-faceid">${bl && bl.cred
        ? `<label class="campo switch"><span>Desbloquear con Face ID ✓</span><input type="checkbox" data-act-cambio="faceid" checked></label>`
        : `<button class="secundario" data-act="activar-faceid" ${fid}>🙂 Activar Face ID</button>
           <p class="nota izq">${bl ? 'Desbloquea la app con tu cara; el PIN queda de respaldo.' : 'Primero te pedirá un PIN de respaldo, por si Face ID falla.'}</p>`}</div>
      ${bl ? `
        <label class="campo"><span>Volver a pedirlo si la app estuvo cerrada más de</span>
          <select data-act-cambio="minutos">${[[0, 'nada (siempre)'], [1, '1 minuto'], [5, '5 minutos'], [15, '15 minutos'], [60, '1 hora']].map(([m, l]) => `<option value="${m}" ${bl.minutos === m ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <button class="link" data-act="cambiar-pin">Cambiar el PIN</button>` : ''}
      <p class="nota izq">El PIN impide que alguien abra la app en tu teléfono. Al salir de la app, su contenido se tapa para que no se vea en el selector de apps.</p>
    </section>`;
  }

  const GRUPOS_AJ = [
    ['tu', '👤', 'Tú y tu sueldo'], ['ahorro', '🐷', 'Ahorro'], ['categorias', '🏷️', 'Categorías y topes'],
    ['rapidos', '⭐', 'Gastos rápidos'], ['inicio', '🏠', 'Personalizar inicio'], ['privacidad', '🔒', 'Privacidad y bloqueo'],
    ['respaldo', '💾', 'Respaldo y datos'], ['avanzado', '⚙️', 'Avanzado']
  ];
  function vAjustes() {
    const c = S.config;
    const r = C.resumenMes(S, C.mesActual());
    const libre = r.disponible;
    const u = c.ultimoRespaldo ? new Date(c.ultimoRespaldo) : null;
    const num = (k, lbl, ayuda = '') => `<label class="campo"><span>${lbl}</span>
      <input class="in-monto" data-cfg="${k}" inputmode="numeric" value="${PV(c[k])}">${ayuda ? `<small>${ayuda}</small>` : ''}</label>`;
    const bl = leerBloqueo();
    const resumen = {
      tu: [c.nombre, c.sueldo ? 'sueldo ' + P(c.sueldo) : 'falta tu sueldo'].filter(Boolean).join(' · '),
      ahorro: plural(S.metas.filter(m => !m.hasta).length, 'meta activa', 'metas activas'),
      categorias: `${plural(S.categorias.length, 'categoría')} · topes ${P(r.totalTopes)}`,
      rapidos: S.favoritos.length ? plural(S.favoritos.length, 'favorito') : 'ninguno todavía',
      inicio: plural(seccionesVisibles().length, 'sección visible', 'secciones visibles'),
      privacidad: (bl ? 'PIN activo' + (bl.cred ? ' · Face ID' : '') : 'sin PIN') + (oculto ? ' · montos ocultos' : ''),
      respaldo: u ? 'último: ' + u.toLocaleDateString('es-CL') : '⚠️ sin respaldo',
      avanzado: 'asistente, Apple Pay, actualizaciones'
    };
    const grupos = {
      tu: () => `<section class="card">
        <label class="campo"><span>Tu nombre</span><input data-cfg="nombre" data-tipo="txt" value="${esc(c.nombre)}" placeholder="Tu nombre" autocomplete="name"></label>
        ${num('sueldo', 'Sueldo líquido mensual', 'Se usa en todos los meses; el sueldo real de cada mes lo registras tocando «Ingresos».')}
        ${num('quincena', 'Adelanto de quincena', 'Solo informativo: es parte del mismo sueldo, no se suma ni se resta.')}
        <div class="fila2">
          <label class="campo"><span>Día de la quincena</span><input data-cfg="diaQuincena" data-tipo="n" inputmode="numeric" value="${c.diaQuincena}"></label>
          <label class="campo"><span>Día de pago</span><input data-cfg="diaPago" data-tipo="dia" inputmode="numeric" value="${c.diaPago || ''}" placeholder="Fin de mes"></label>
        </div>
        <button class="primario" data-act="guardar-ajustes">✓ Guardar</button>
        <p class="nota">Los cambios se guardan solos mientras escribes.</p>
      </section>
      <button class="fila-aj" data-act="ver-sueldos"><span class="aj-ico">📋</span><div><b>Historial de sueldos</b><small>Lo que recibiste cada mes</small></div><i>›</i></button>`,
      ahorro: () => `<section class="card">
        <label class="campo switch"><span>Cuando termina una deuda, su cuota pasa al ahorro</span>
          <input type="checkbox" data-cfg="sumarCuotas" ${c.sumarCuotas ? 'checked' : ''}></label>
        <label class="campo"><span>Meses de cuentas que cubre un fondo de emergencia</span><input data-cfg="colchon" data-tipo="n" inputmode="numeric" value="${c.colchon}">
          <small>Se usa para sugerir el objetivo de la meta «Fondo de emergencia».</small></label>
        <label class="campo"><span>Mes en que empezaste a usar la app</span><input type="month" data-cfg="inicio" data-tipo="mes" value="${c.inicio}"></label>
      </section>
      <button class="fila-aj" data-act="ir" data-v="ahorro"><span class="aj-ico">🎯</span><div><b>Tus metas de ahorro</b><small>Crear, editar y aportar</small></div><i>›</i></button>
      <button class="fila-aj" data-act="ir" data-v="plan"><span class="aj-ico">🧭</span><div><b>Mi plan</b><small>Diagnóstico 50/30/20 y próximos pasos</small></div><i>›</i></button>`,
      categorias: () => `<section class="card">
        <p class="nota izq">Este mes tienes ${P(libre)} para el día a día después de cuentas y ahorro.
          ${r.totalTopes > libre ? '<b class="rojo">Tus topes suman más que eso: bájalos.</b>' : `Quedan ${P(libre - r.totalTopes)} sin asignar.`}</p>
        ${S.categorias.map(k => `<button class="fila-cuenta" data-act="editar-cat" data-id="${k.id}">
          <span class="emo">${esc(k.emoji)}</span><div><b>${esc(k.nombre)}</b></div>
          <span class="monto">${k.tope ? P(k.tope) : '<small>sin tope</small>'}</span></button>`).join('')}
        <button class="link" data-act="nueva-cat">+ Nueva categoría</button>
        <button class="link" data-act="repartir">Repartir topes automáticamente</button>
      </section>`,
      rapidos: () => `<section class="card">
        ${S.favoritos.map((f, i) => { const k = catDe(f.cat); return `<div class="fila-cuenta"><span class="emo">${esc(k ? k.emoji : '•')}</span>
          <div><b>${esc(f.desc)}</b><small>${esc(k ? k.nombre : '')} · ${esc(f.medio || '')}</small></div><span class="monto">${P(f.monto)}</span>
          ${i ? `<button class="btn-chico gris" data-act="subir-fav" data-id="${f.id}" aria-label="Subir">↑</button>` : ''}
          <button class="btn-chico gris" data-act="borrar-fav" data-id="${f.id}" aria-label="Quitar">✕</button></div>`; }).join('')
          || '<div class="vacio-guia"><span>⭐</span><p>Aún no tienes. Al anotar un gasto que repites seguido (almuerzo, Bip!, café), marca «⭐ Guardarlo como gasto rápido».</p></div>'}
        <p class="nota izq">Aparecen en el Inicio y al tocar + : un toque y quedan anotados con la fecha de hoy.</p>
      </section>`,
      inicio: () => `<section class="card">
        <p class="nota izq">Elige qué ves siempre en el Inicio. Lo demás queda en «Ver más del mes».</p>
        ${SECCIONES_INICIO.map(([k, tit, det]) => `<label class="campo switch"><span>${tit}<small class="det">${det}</small></span>
          <input type="checkbox" data-act-cambio="seccion" data-k="${k}" ${seccionesVisibles().includes(k) ? 'checked' : ''}></label>`).join('')}
        <button class="link" data-act="secciones-base">Volver a lo recomendado</button>
      </section>`,
      privacidad: () => tarjetaPrivacidad(),
      respaldo: () => `<section class="card">
        <p class="nota izq">Tus datos viven solo en este teléfono. Si borras la app o cambias de iPhone, se pierden: guarda un respaldo en iCloud Drive u OneDrive cada tanto.
          <br><b>${u ? 'Último respaldo: ' + u.toLocaleDateString('es-CL') : 'Todavía no guardas ninguno.'}</b></p>
        <button class="primario" data-act="respaldar">💾 Guardar respaldo</button>
        <button class="secundario" data-act="importar">Restaurar un respaldo</button>
        <button class="secundario" data-act="csv">Exportar gastos para Excel (CSV)</button>
        <input type="file" id="archivo" accept=".json,application/json" hidden>
      </section>
      <section class="card"><button class="peligro" data-act="borrar-todo">Borrar todos los datos</button></section>`,
      avanzado: () => `<button class="fila-aj" data-act="asistente"><span class="aj-ico">🧙</span><div><b>Asistente paso a paso</b><small>Configurar todo de nuevo sin perder tus datos</small></div><i>›</i></button>
        ${tarjetaApplePay()}
        <section class="card"><button class="secundario" data-act="buscar-actualizacion">🔄 Buscar actualización</button>
          <p class="nota">Versión ${VERSION_APP} · ${plural(S.movs.length, 'gasto')} anotados</p></section>`
    };
    if (secAj && grupos[secAj]) return grupos[secAj]();
    return `<div class="aj-lista">${GRUPOS_AJ.map(([k, ico, tit]) => `<button class="fila-aj" data-act="ir-aj" data-sec="${k}">
        <span class="aj-ico">${ico}</span><div><b>${tit}</b><small class="${k === 'respaldo' && !u ? 'pend' : ''}">${esc(resumen[k])}</small></div><i>›</i></button>`).join('')}</div>
      <p class="nota">Versión ${VERSION_APP}</p>`;
  }

  // ================================================================ hojas (formularios)
  function hojaGasto(m, previo) {
    const nuevo = !m;
    m = m || Object.assign({ fecha: fechaDefault(), cat: '', desc: '', monto: 0, medio: localStorage.getItem(CLAVE + '.medio') || 'Débito', nota: '' }, previo || {});
    const descs = [...new Set(S.movs.slice().sort((a, b) => b.fecha.localeCompare(a.fecha)).map(x => x.desc).filter(Boolean))].slice(0, 200);
    const esFav = !nuevo && S.favoritos.some(f => C.normal(f.desc) === C.normal(m.desc) && f.cat === m.cat && f.monto === m.monto);
    abrirHoja(nuevo ? 'Nuevo gasto' : 'Editar gasto', `${nuevo ? chipsRapidos('hoja') : ''}<form id="f-gasto" data-id="${m.id || ''}">
      ${nuevo ? `<label class="frase"><span>✨</span><input name="frase" placeholder="Escribe o dicta: «5 lucas almuerzo»" autocomplete="off" enterkeyhint="done"></label>` : ''}
      <div class="monto-grande">${campoMonto('monto', m.monto)}</div>
      <div class="chips grilla">${S.categorias.map(c => `<button type="button" class="chip ${m.cat === c.id ? 'sel' : ''}" data-act="elegir" data-campo="cat" data-id="${c.id}">
        <span>${esc(c.emoji)}</span>${esc(c.nombre)}</button>`).join('')}</div>
      <input type="hidden" name="cat" value="${m.cat}">
      <input name="desc" placeholder="¿En qué? (opcional)" value="${esc(m.desc)}" autocomplete="off" enterkeyhint="done" list="descs-prev">
      <datalist id="descs-prev">${descs.map(d => `<option value="${esc(d)}">`).join('')}</datalist>
      <div class="fila2">
        <input type="date" name="fecha" value="${m.fecha}">
        <select name="medio">${C.MEDIOS.map(x => `<option ${x === m.medio ? 'selected' : ''}>${x}</option>`).join('')}</select>
      </div>
      <input name="nota" placeholder="Nota (opcional)" value="${esc(m.nota || '')}" autocomplete="off">
      ${nuevo ? '<label class="campo switch chico"><span>⭐ Guardarlo como gasto rápido</span><input type="checkbox" name="fav"></label>' : ''}
      <button class="primario">${nuevo ? 'Guardar gasto' : 'Guardar cambios'}</button>
      ${nuevo ? '' : `<button type="button" class="secundario" data-act="duplicar-mov" data-id="${m.id}">Anotar otro igual hoy</button>
        ${esFav ? '' : `<button type="button" class="secundario" data-act="fav-de-mov" data-id="${m.id}">⭐ Agregar a gastos rápidos</button>`}
        <button type="button" class="peligro" data-act="borrar-mov" data-id="${m.id}">Eliminar gasto</button>`}
    </form>`, nuevo ? (previo && previo.monto ? '[name=desc]' : '[name=frase]') : null);
  }

  function hojaCuenta(key) {
    const c = C.cuentasMes(S, mesSel).find(x => x.key === key);
    if (!c) return;
    const editar = { fijo: ['editar-fijo', 'la cuenta fija'], cuota: ['editar-deuda', 'la deuda'], adicional: ['editar-adicional', 'el gasto adicional'] }[c.clase];
    abrirHoja(c.nombre, `<form id="f-pago" data-k="${key}">
      <p class="nota izq">${esc(c.tipo)} · plan ${P(c.plan)}${c.dia ? ' · vence el ' + c.dia : ''}</p>
      <label class="campo"><span>Monto pagado en ${mesMin(mesSel)}</span>${campoMonto('monto', c.monto)}</label>
      <label class="campo"><span>Fecha de pago</span><input type="date" name="fecha" value="${c.pago ? c.pago.fecha : (mesSel === C.mesActual() ? C.hoyISO() : mesSel + '-' + String(Math.min(c.dia || 1, C.diasDelMes(mesSel))).padStart(2, '0'))}"></label>
      <button class="primario">${c.pago ? 'Guardar cambios' : 'Marcar pagada'}</button>
      ${c.pago ? `<button type="button" class="secundario" data-act="despagar" data-k="${key}">Desmarcar (no está pagada)</button>` : ''}
      <button type="button" class="link centro" data-act="${editar[0]}" data-id="${c.ref.id}">Editar ${editar[1]}</button>
    </form>`);
  }

  function hojaFijo(f) {
    const nuevo = !f;
    f = f || { nombre: '', tipo: 'Servicios básicos', monto: 0, dia: '', desde: mesSel };
    const baja = f.hasta && f.hasta < mesSel;
    abrirHoja(nuevo ? 'Nueva cuenta fija' : 'Editar cuenta fija', `<form id="f-fijo" data-id="${f.id || ''}">
      <label class="campo"><span>Nombre</span><input name="nombre" value="${esc(f.nombre)}" placeholder="Ej.: Luz" autocomplete="off"></label>
      <label class="campo"><span>Monto mensual</span>${campoMonto('monto', f.monto)}<small>Si varía (luz, agua), pon un promedio y anota el real al pagarla.</small></label>
      <label class="campo"><span>Tipo</span><select name="tipo">${C.TIPOS_FIJO.map(t => `<option ${t === f.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <div class="fila2">
        <label class="campo"><span>Día en que vence</span><input name="dia" inputmode="numeric" value="${f.dia || ''}" placeholder="Opcional"></label>
        <label class="campo"><span>Desde</span><input type="month" name="desde" value="${f.desde || mesSel}"></label>
      </div>
      <button class="primario">${nuevo ? 'Agregar cuenta' : 'Guardar cambios'}</button>
      ${nuevo ? '' : baja
        ? `<button type="button" class="secundario" data-act="reactivar-fijo" data-id="${f.id}">Volver a activarla</button>`
        : `<button type="button" class="secundario" data-act="quitar-fijo" data-id="${f.id}">Dejar de pagarla desde ${mesMin(mesSel)}</button>`}
      ${nuevo ? '' : `<button type="button" class="peligro" data-act="eliminar-fijo" data-id="${f.id}">Eliminar del todo (también su historial)</button>
        <p class="nota">«Dejar de pagarla» la saca desde ${mesMin(mesSel)} y deja los meses anteriores como estaban.</p>`}
    </form>`, nuevo ? '[name=nombre]' : null);
  }

  function hojaDeuda(d) {
    const nuevo = !d;
    d = d || { nombre: '', cuota: 0, inicio: mesSel, fin: '', dia: '' };
    abrirHoja(nuevo ? 'Nueva deuda en cuotas' : 'Editar deuda', `<form id="f-deuda" data-id="${d.id || ''}">
      <label class="campo"><span>Nombre</span><input name="nombre" value="${esc(d.nombre)}" placeholder="Ej.: Cuota iPhone" autocomplete="off"></label>
      <label class="campo"><span>Cuota mensual</span>${campoMonto('cuota', d.cuota)}</label>
      <div class="fila2">
        <label class="campo"><span>Primera cuota</span><input type="month" name="inicio" value="${d.inicio || ''}"></label>
        <label class="campo"><span>Última cuota</span><input type="month" name="fin" value="${d.fin || ''}"></label>
      </div>
      <label class="campo"><span>…o cuántas cuotas te quedan desde ${mesMin(mesSel)}</span><input name="quedan" inputmode="numeric" placeholder="Ej.: 8 (calcula la última)"></label>
      <label class="campo"><span>Día en que vence (opcional)</span><input name="dia" inputmode="numeric" value="${d.dia || ''}"></label>
      <button class="primario">${nuevo ? 'Agregar deuda' : 'Guardar cambios'}</button>
      ${nuevo ? '' : `<button type="button" class="peligro" data-act="borrar-deuda" data-id="${d.id}">Eliminar deuda</button>
        <p class="nota">Si ya la terminaste de pagar, mejor pon el mes de la última cuota: así queda en el historial y su cuota pasa al ahorro.</p>`}
    </form>`, nuevo ? '[name=nombre]' : null);
  }

  function hojaAdicional(a) {
    const nuevo = !a;
    a = a || { nombre: '', monto: 0, mes: mesSel, nota: '' };
    abrirHoja(nuevo ? 'Nuevo gasto adicional' : 'Editar gasto adicional', `<form id="f-adicional" data-id="${a.id || ''}">
      <label class="campo"><span>¿Qué es?</span><input name="nombre" value="${esc(a.nombre)}" placeholder="Ej.: Regalos de Navidad" autocomplete="off"></label>
      <label class="campo"><span>Monto</span>${campoMonto('monto', a.monto)}</label>
      <label class="campo"><span>Mes</span><input type="month" name="mes" value="${a.mes}"></label>
      <label class="campo"><span>Repetir</span><select name="repetir"><option value="0">Solo una vez</option><option value="12">Todos los años (próximos 3)</option></select></label>
      <input name="nota" placeholder="Nota (opcional)" value="${esc(a.nota || '')}" autocomplete="off">
      <button class="primario">${nuevo ? 'Agregar' : 'Guardar cambios'}</button>
      ${nuevo ? '' : `<button type="button" class="peligro" data-act="borrar-adicional" data-id="${a.id}">Eliminar</button>`}
    </form>`, nuevo ? '[name=nombre]' : null);
    if (!nuevo) $('#f-adicional [name=repetir]').closest('label').remove();
  }

  function hojaIngresos() {
    const ing = C.ingresosMes(S, mesSel), r = ing.registro || {}, q = r.quincena || {};
    const conQ = S.config.quincena > 0 || q.monto > 0;
    const qMonto = q.monto != null ? q.monto : S.config.quincena;
    const pago = r.pago != null ? r.pago : (r.liquido != null ? r.liquido - (q.monto || 0) : ing.sueldo - (conQ ? qMonto : 0));
    const fechaDef = mesSel === C.mesActual() ? C.hoyISO() : `${mesSel}-${String(C.diasDelMes(mesSel)).padStart(2, '0')}`;
    abrirHoja('Sueldo de ' + mesMin(mesSel), `<form id="f-sueldo">
      <div class="aviso-meta ${ing.recibido ? 'ok' : ''}">${ing.recibido ? `✓ Recibido el ${fechaCorta(r.fecha)} · ${P(r.liquido)}` : `Por recibir · esperado ${P(S.config.sueldo)}`}</div>
      <div class="fila2">
        <label class="campo"><span>${conQ ? 'Pago de fin de mes' : 'Sueldo líquido recibido'}</span>${campoMonto('pago', pago)}</label>
        <label class="campo"><span>Fecha del pago</span><input type="date" name="fecha" value="${r.fecha || fechaDef}"></label>
      </div>
      ${conQ ? `<div class="fila2">
        <label class="campo"><span>Adelanto de quincena</span>${campoMonto('qmonto', qMonto)}</label>
        <label class="campo"><span>Fecha del adelanto</span><input type="date" name="qfecha" value="${q.fecha || (mesSel + '-' + String(S.config.diaQuincena).padStart(2, '0'))}"></label>
      </div>` : ''}
      <div class="rep-lin total"><span>Sueldo líquido del mes</span><b id="total-sueldo">${P(pago + (conQ ? qMonto : 0))}</b></div>
      <details class="detalle" ${r.bruto ? 'open' : ''}><summary>Detalle de la liquidación (opcional)</summary>
        <div class="fila2"><label class="campo"><span>Sueldo bruto</span>${campoMonto('bruto', r.bruto)}</label><label class="campo"><span>AFP</span>${campoMonto('afp', r.afp)}</label></div>
        <div class="fila2"><label class="campo"><span>Salud</span>${campoMonto('salud', r.salud)}</label><label class="campo"><span>Impuesto</span>${campoMonto('impuesto', r.impuesto)}</label></div>
        <div class="fila2"><label class="campo"><span>Seguro de cesantía</span>${campoMonto('cesantia', r.cesantia)}</label><label class="campo"><span>Otros descuentos</span>${campoMonto('otros', r.otros)}</label></div>
      </details>
      <input name="nota" placeholder="Nota (ej.: incluye bono de fiestas patrias)" value="${esc(r.nota || '')}" autocomplete="off">
      <button class="primario">${ing.recibido ? 'Guardar cambios' : '💰 Registrar sueldo recibido'}</button>
      ${ing.registro ? `<button type="button" class="link centro" data-act="borrar-sueldo">Borrar el registro de ${mesMin(mesSel)}</button>` : ''}
    </form>
    <button class="secundario" data-act="ver-sueldos">📋 Historial de sueldos</button>
    <h3 class="sub">Ingresos extra de ${mesMin(mesSel)}</h3>
    ${ing.lista.map(x => `<div class="fila-cuenta"><div><b>${esc(x.concepto)}</b><small>${fechaCorta(x.fecha)}</small></div>
      <span class="monto">${P(x.monto)}</span><button class="btn-chico gris" data-act="borrar-extra" data-id="${x.id}" aria-label="Eliminar">✕</button></div>`).join('') || '<p class="vacio">Ninguno este mes.</p>'}
    <form id="f-extra" class="caja">
      <select name="concepto">${['Bono / aguinaldo', 'Horas extra', 'Trabajos extra / honorarios', 'Reembolsos y devoluciones', 'Venta de algo', 'Otros ingresos'].map(x => `<option>${x}</option>`).join('')}</select>
      <div class="fila2">${campoMonto('monto', 0)}<button class="secundario">Agregar</button></div>
    </form>`);
  }

  function hojaMeta(m) {
    const nuevo = !m;
    const r = C.resumenMes(S, C.mesActual());
    m = m || { nombre: '', emoji: '🎯', objetivo: 0, aporte: 0, saldoInicial: 0, fecha: null, principal: !S.metas.some(x => !x.hasta) };
    const nAp = nuevo ? 0 : S.aportes.filter(a => a.meta === m.id).length;
    abrirHoja(nuevo ? 'Nueva meta de ahorro' : 'Editar meta', `<form id="f-meta" data-id="${m.id || ''}">
      ${nuevo ? `<div class="chips sug">${SUG_METAS.map(([n, e]) => `<button type="button" class="chip" data-act="sug-meta" data-n="${esc(n)}" data-x="${e}">${e} ${esc(n)}</button>`).join('')}</div>` : ''}
      <div class="fila2 emoji-fila"><input name="emoji" value="${esc(m.emoji)}" maxlength="4" aria-label="Emoji"><input name="nombre" value="${esc(m.nombre)}" placeholder="Nombre de la meta" autocomplete="off"></div>
      ${chipsPct('f-meta', S.config.sueldo)}
      <label class="campo"><span>Aporte mensual</span>${campoMonto('aporte', m.aporte)}<small>Lo que apartas cada mes para esta meta. Se descuenta de lo disponible.</small></label>
      <label class="campo"><span>Objetivo (opcional)</span>${campoMonto('objetivo', m.objetivo)}<small id="sug-fondo" data-fondo="${S.config.colchon * (r.totalFijos + r.totalCuotas)}"></small></label>
      <div class="fila2">
        <label class="campo"><span>¿Para cuándo? (opcional)</span><input type="month" name="fecha" value="${m.fecha || ''}"></label>
        <label class="campo"><span>Ya tenía ahorrado</span>${campoMonto('saldoInicial', m.saldoInicial)}</label>
      </div>
      ${S.config.sumarCuotas ? `<label class="campo switch"><span>Recibe las cuotas de las deudas que terminas de pagar</span><input type="checkbox" name="principal" ${m.principal ? 'checked' : ''}></label>` : ''}
      <button class="primario">${nuevo ? 'Crear meta' : 'Guardar cambios'}</button>
      ${nuevo ? '' : m.hasta
        ? `<button type="button" class="secundario" data-act="reabrir-meta" data-id="${m.id}">Reabrir la meta</button>`
        : `<button type="button" class="secundario" data-act="cerrar-meta" data-id="${m.id}">Cerrar la meta desde ${mesMin(mesSel)}</button>`}
      ${nuevo ? '' : `<button type="button" class="peligro" data-act="borrar-meta" data-id="${m.id}">Eliminar meta${nAp ? ' y sus ' + plural(nAp, 'aporte') : ''}</button>
        <p class="nota">Cerrarla deja de pedir aportes y conserva lo que ahorraste en el historial.</p>`}
    </form>`, nuevo ? '[name=nombre]' : null);
  }

  function hojaAporte({ metaId, aporte, monto, fecha } = {}) {
    if (!S.metas.length) return hojaMeta();
    const a = aporte || null;
    const activas = S.metas.filter(m => !m.hasta || m.hasta >= mesSel || (a && a.meta === m.id));
    const sel = a ? a.meta : (metaId || (activas.find(m => m.principal) || activas[0] || S.metas[0]).id);
    const det = C.detalleMetas(S, mesSel).find(i => i.meta.id === sel);
    const sugerido = det ? Math.max(0, det.monto - C.aportesMes(S, mesSel, sel)) : 0;
    const retiro = a && a.monto < 0;
    abrirHoja(a ? 'Editar movimiento' : 'Anotar aporte', `<form id="f-aporte" data-id="${a ? a.id : ''}">
      <div class="segmento n2"><button type="button" class="${retiro ? '' : 'sel'}" data-act="elegir" data-campo="tipo" data-id="aporte">Aporte</button>
        <button type="button" class="${retiro ? 'sel' : ''}" data-act="elegir" data-campo="tipo" data-id="retiro">Retiro</button></div>
      <input type="hidden" name="tipo" value="${retiro ? 'retiro' : 'aporte'}">
      <div class="monto-grande">${campoMonto('monto', a ? Math.abs(a.monto) : (monto || sugerido))}</div>
      <label class="campo"><span>Meta</span><select name="meta">${activas.map(m => `<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${esc(m.emoji)} ${esc(m.nombre)}</option>`).join('')}</select></label>
      <div class="fila2"><input type="date" name="fecha" value="${a ? a.fecha : (fecha || fechaDefault())}"><input name="nota" placeholder="Nota (opcional)" value="${esc(a ? a.nota || '' : '')}"></div>
      <button class="primario">${a ? 'Guardar cambios' : 'Guardar'}</button>
      ${a ? `<button type="button" class="peligro" data-act="borrar-aporte" data-id="${a.id}">Eliminar movimiento</button>` : ''}
    </form>`, a ? null : '[name=monto]');
  }

  function hojaRevision(lunes) {
    const ant = C.sumarDias(lunes, -7), rs = C.resumenSemana(S, ant), retoAnt = C.retoDeSemana(S, ant);
    const actual = C.retoDeSemana(S, lunes), props = C.proponerRetos(S, lunes), rr = C.rachaRetos(S);
    const ea = retoAnt ? C.evaluarReto(S, retoAnt) : null;
    const rango = `${fechaCorta(ant)} al ${fechaCorta(rs.fin)}`;
    const pasada = rs.n ? `
      <section class="card">
        <div class="card-cab"><h3>Semana del ${rango}</h3></div>
        <div class="rep-lin"><span>Gastaste</span><b>${P(rs.gastado)}</b></div>
        <div class="rep-lin"><span>Tu límite de la semana</span><b>${P(rs.limite)}</b></div>
        <div class="rep-lin"><span>Días cumpliendo el límite</span><b>${rs.diasOk} de ${rs.diasContados}</b></div>
        <div class="rep-lin"><span>Días sin gastar</span><b>${rs.sinGasto}</b></div>
        ${rs.topCat ? `<div class="rep-lin"><span>Donde más gastaste</span><b>${esc(rs.topCat.cat.emoji)} ${esc(rs.topCat.cat.nombre)} · ${P(rs.topCat.gastado)}</b></div>` : ''}
        <p class="consejo-plan">${rs.gastado <= rs.limite ? '👏 Gastaste menos que tu límite. ¡Así se construye el ahorro!' : `Te pasaste ${P(rs.gastado - rs.limite)} de tu límite. Esta semana es una nueva oportunidad.`}</p>
      </section>` : `<p class="nota izq">No hay gastos anotados la semana pasada. Si gastaste, anótalos: sin datos no puedo ayudarte a ver dónde se va la plata.</p>`;
    const resultado = ea ? `<div class="aviso-meta ${ea.estado === 'cumplido' ? 'ok' : ''}">${ea.estado === 'cumplido' ? `🏆 ¡Cumpliste el reto «${esc(retoAnt.titulo)}»!` : `El reto «${esc(retoAnt.titulo)}» no salió esta vez (${ea.texto}). No pasa nada: lo importante es seguir.`}
      ${rr.racha > 1 ? `<br>Llevas ${rr.racha} retos seguidos cumplidos 🔥` : ''}</div>` : '';
    abrirHoja(conNombre('Tu semana', ', '), `${resultado}${pasada}
      <h3 class="sub">${actual ? 'Tu reto de esta semana' : 'Elige un reto para esta semana'}</h3>
      <p class="nota izq">Un reto chico y concreto. Lo vas viendo en el Inicio.</p>
      ${props.map((x, i) => {
        const sel = actual && actual.tipo === x.tipo && (x.tipo !== 'cat' || actual.cat === x.cat);
        return `<button class="opcion-reto ${sel ? 'sel' : ''}" data-act="elegir-reto" data-i="${i}" data-l="${lunes}"><b>${esc(x.titulo)}</b><small>${esc(x.detalle)}</small></button>`;
      }).join('')}
      ${actual ? `<button class="link centro" data-act="quitar-reto" data-l="${lunes}">Sin reto esta semana</button>` : ''}
      <button class="primario" data-act="cerrar">${actual ? 'Listo' : 'Ahora no'}</button>`);
  }

  function hojaCierre(mes) {
    const r = C.resumenMes(S, mes), prev = C.resumenMes(S, C.sumarMeses(mes, -1));
    const ap = r.apartado || 0, ok = r.meta > 0 && ap >= r.meta;
    const sig = C.resumenMes(S, C.sumarMeses(mes, 1));
    abrirHoja('Cierre de ' + mesMin(mes), `
      <div class="aviso-meta ${ok ? 'ok' : ''}">${ok ? conNombre('🏆 ¡Cumpliste tu meta de ahorro', ', ') + '!' : r.meta ? `Apartaste ${P(ap)} de ${P(r.meta)}. ${ap ? '¡Algo es algo! El próximo mes, apártalo apenas te paguen.' : 'Este mes no hubo ahorro. Partamos de nuevo: el próximo, apártalo apenas te paguen.'}` : 'Todavía no tienes metas de ahorro.'}</div>
      <section class="card reparto">
        <div class="rep-lin"><span>Ingresos</span><b>${P(r.ingresos.total)}</b></div>
        <div class="rep-lin"><span>Cuentas, cuotas y adicionales</span><b>−${P(r.totalCuentas)}</b></div>
        <div class="rep-lin"><span>Día a día</span><b>−${P(r.gastado)}</b></div>
        <div class="rep-lin"><span>Ahorro</span><b>−${P(ap)}</b></div>
        <div class="rep-lin total ${r.restante < 0 ? 'rojo' : ''}"><span>${r.restante < 0 ? 'Te pasaste' : 'Te sobró'}</span><b>${P(Math.abs(r.restante))}</b></div>
        ${prev.gastado ? `<p class="consejo-plan">En el día a día gastaste ${P(Math.abs(r.gastado - prev.gastado))} ${r.gastado <= prev.gastado ? 'menos 👏' : 'más'} que en ${mesMin(C.sumarMeses(mes, -1))}.</p>` : ''}
      </section>
      ${r.restante > 0 && S.metas.some(m => !m.hasta) ? `<button class="primario" data-act="pasar-sobrante" data-monto="${r.restante}" data-m="${mes}">🎁 Pasar los ${P(r.restante)} que sobraron a mi ahorro</button>` : ''}
      <p class="nota izq">Para ${mesMin(C.sumarMeses(mes, 1))}: tu meta de ahorro es <b>${P(sig.meta)}</b> y tienes <b>${P(sig.disponible)}</b> para el día a día.</p>
      <button class="secundario" data-act="cerrar">Empezar ${mesMin(C.sumarMeses(mes, 1))}</button>`);
  }

  function hojaPago(falta) {
    abrirHoja(conNombre('¡Llegó el sueldo', ', ') + '! 💰', `
      <p class="asis-ayuda">Antes de gastar en cualquier cosa, aparta <b>${P(falta)}</b> para tus metas. Transfiérelo a otra cuenta: lo que no ves, no lo gastas.</p>
      <button class="primario" data-act="aportar">Ya lo aparté</button>
      <button class="secundario" data-act="cerrar">Más tarde</button>
      <p class="nota">Este recordatorio sale una vez al mes. El consejo «Págate primero» queda en el Inicio hasta que lo hagas.</p>`);
  }

  /** Si ayer no se anotó nada, pregunta una vez si hubo gastos. */
  function revisarAyer() {
    const ayer = C.sumarDias(C.hoyISO(), -1);
    if (S.seguimiento.ayer === ayer || C.mesDe(ayer) < S.config.inicio || S.movs.some(m => m.fecha === ayer)) return;
    if (!S.movs.length && !S.config.applePay) { S.seguimiento.ayer = ayer; guardar(); return; }   // recién partiendo: no molestar
    S.seguimiento.ayer = ayer; guardar();
    const d = new Date(ayer + 'T12:00:00');
    abrirHoja(conNombre('Un momento', ', '), `<p class="asis-ayuda">Ayer, <b>${['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][d.getDay()]} ${fechaCorta(ayer)}</b>, no anotaste ningún gasto. ¿Gastaste algo?</p>
      <button class="primario" data-act="anotar-ayer" data-f="${ayer}">Sí, anotar lo de ayer</button>
      <button class="secundario" data-act="sin-gastos-ayer">No gasté nada ✓</button>
      <p class="nota">Anotar todo, hasta lo chico, es lo que te muestra en qué se va la plata.</p>`);
  }

  /** Al abrir la app: muestra un chequeo pendiente (uno a la vez) y lo marca como visto. */
  function revisarSeguimiento() {
    if (bloqueado || !S || !S.config.configurado || vista === 'asistente' || $('#hoja').classList.contains('ver')) return;
    const p = C.chequeoPendiente(S);
    if (!p) return revisarAyer();
    if (p.tipo === 'cierre') { S.seguimiento.cierre = p.mes; guardar(); hojaCierre(p.mes); }
    else if (p.tipo === 'semana') { S.seguimiento.revision = p.lunes; guardar(); hojaRevision(p.lunes); }
    else if (p.tipo === 'pago') { S.seguimiento.avisoPago = p.mes; guardar(); hojaPago(p.falta); }
  }

  function hojaPin(luegoFace) {
    abrirHoja('PIN de la app', `<form id="f-pin" data-face="${luegoFace ? 1 : ''}">
      <p class="nota izq">Elige un PIN de 4 a 6 números. Lo pedirá la app al abrirla.<br><b>Si lo olvidas, solo podrás entrar con Face ID</b> (si lo activas) o borrando los datos de la app, así que guarda un respaldo antes.</p>
      <label class="campo"><span>PIN nuevo</span><input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password"></label>
      <label class="campo"><span>Repítelo</span><input name="pin2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password"></label>
      <button class="primario">Guardar PIN</button>
    </form>`, '[name=pin]');
  }

  function hojaCategoria(c) {
    const nuevo = !c;
    c = c || { nombre: '', emoji: '•', tope: 0 };
    const usos = nuevo ? 0 : S.movs.filter(m => m.cat === c.id).length;
    abrirHoja(nuevo ? 'Nueva categoría' : 'Editar categoría', `<form id="f-cat" data-id="${c.id || ''}">
      <div class="fila2 emoji-fila"><input name="emoji" value="${esc(c.emoji)}" maxlength="4" aria-label="Emoji">
        <input name="nombre" value="${esc(c.nombre)}" placeholder="Nombre"></div>
      <label class="campo"><span>Tope mensual</span>${campoMonto('tope', c.tope)}<small>Cuánto te permites gastar en esto al mes. Déjalo en 0 si no quieres tope.</small></label>
      <button class="primario">${nuevo ? 'Agregar' : 'Guardar cambios'}</button>
      ${nuevo ? '' : usos ? `<p class="nota">Tiene ${plural(usos, 'gasto')} anotado${usos === 1 ? '' : 's'}: no se puede eliminar, pero puedes renombrarla.</p>`
        : `<button type="button" class="peligro" data-act="borrar-cat" data-id="${c.id}">Eliminar categoría</button>`}
    </form>`, nuevo ? '[name=nombre]' : null);
  }

  // ================================================================ formularios
  function enviar(form) {
    const id = form.dataset.id;
    const v = n => (form.elements[n] ? form.elements[n].value.trim() : '');
    switch (form.id) {
      case 'f-nombre': {
        const n = v('nombre').slice(0, 40);
        if (!n) return toast('Escribe tu nombre');
        cambiar(() => { S.config.nombre = n; }, { msg: `¡Un gusto, ${n.split(/\s+/)[0]}! 😊` });
        break;
      }
      case 'f-pin': {
        const pin = v('pin'), pin2 = v('pin2');
        if (!/^\d{4,6}$/.test(pin)) return toast('El PIN debe tener de 4 a 6 números');
        if (pin !== pin2) return toast('Los PIN no coinciden');
        const sal = b64(crypto.getRandomValues(new Uint8Array(12)));
        const prev = leerBloqueo() || {};
        hashPin(pin, sal).then(h => {
          localStorage.setItem(CLAVE_BLOQ, JSON.stringify({ pin: h, sal, largo: pin.length, cred: prev.cred || null, minutos: prev.minutos != null ? prev.minutos : 1 }));
          render();
          if (form.dataset.face) abrirHoja('PIN guardado 🔒', `<p class="asis-ayuda">Ahora activa Face ID: el iPhone te va a pedir confirmar con tu cara.</p>
            <button class="primario" data-act="activar-faceid">🙂 Activar Face ID</button>
            <button class="secundario" data-act="cerrar">Ahora no, solo PIN</button>`);
          else { cerrarHoja(); toast('PIN guardado 🔒'); }
        });
        break;
      }
      case 'f-buzon': {
        const repo = v('repo').replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, ''), token = v('token');
        if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return toast('Escribe el buzón como usuario/repositorio');
        if (token.length < 20) return toast('Pega la llave completa');
        toast('Probando la conexión…');
        pedirBuzon({ repo, token }, '?state=open&per_page=1').then(() => {
          guardarBuzon({ repo, token, ultima: null, error: null });
          render(); toast('⚡ Buzón conectado. Desde ahora tus compras se anotan solas');
          sincronizarBuzon(true);
        }).catch(e => toast('No pude conectar: ' + e.message));
        break;
      }
      case 'f-importar': {
        const c = importPend; if (!c) return cerrarHoja();
        const elegidas = [];
        for (let i = 0; i < c.nuevas.length; i++) {
          if (!form.elements['ok' + i].checked) continue;
          const cat = form.elements['cat' + i].value;
          if (!cat) { form.querySelector(`[data-i="${i}"]`).scrollIntoView({ block: 'center' }); return toast('A «' + (form.elements['desc' + i].value || 'una compra') + '» le falta la categoría'); }
          elegidas.push(Object.assign({}, c.nuevas[i], { cat, desc: form.elements['desc' + i].value.trim() || c.nuevas[i].desc }));
        }
        cerrarHoja();
        cambiar(() => {
          elegidas.forEach(x => S.movs.push({ id: C.nuevoId(), creado: Date.now(), fecha: x.fecha, cat: x.cat, desc: x.desc, monto: x.monto,
            medio: x.medio, nota: x.tarjeta ? 'Apple Pay · ' + x.tarjeta : 'Apple Pay' }));
          S.importados = (S.importados || []).concat(c.nuevas.map(x => x.clave)).slice(-3000);
          S.config.applePay = { ultima: new Date().toISOString(), total: ((S.config.applePay || {}).total || 0) + elegidas.length };
          mesSel = C.mesActual();
        }, { conDeshacer: true, msg: `${plural(elegidas.length, 'gasto importado', 'gastos importados')} de Apple Pay ✓` });
        importPend = null;
        break;
      }
      case 'f-rapido': {
        const txt = v('frase');
        if (!txt) return hojaGasto();
        const r = C.interpretarFrase(S, txt);
        const medio = r.medio || localStorage.getItem(CLAVE + '.medio') || 'Débito';
        if (!(r.monto > 0) || !r.cat) {            // falta algo: abrir el formulario con lo que se entendió
          return hojaGasto(null, { monto: r.monto > 0 ? r.monto : 0, desc: r.desc, cat: r.cat || '', medio });
        }
        deshacer = JSON.stringify(S);
        cambiar(() => {
          S.movs.push({ id: C.nuevoId(), creado: Date.now(), fecha: C.hoyISO(), cat: r.cat, desc: r.desc || catDe(r.cat).nombre, monto: r.monto, medio, nota: '' });
          mesSel = C.mesActual();
        });
        const extra = mensajeGasto(r.monto);
        toast(`${r.desc || catDe(r.cat).nombre} ${P(r.monto)} ✓` + (extra.includes('·') ? ' · ' + extra.split('·')[1].trim() : ''), true);
        try { navigator.vibrate && navigator.vibrate(12); } catch (e) { /* sin vibración */ }
        break;
      }
      case 'f-gasto': {
        const monto = leerMonto(form, 'monto');
        if (!(monto > 0)) return toast('Escribe el monto');
        if (!v('cat')) return toast('Elige una categoría');
        if (!v('fecha')) return toast('Falta la fecha');
        const datos = { fecha: v('fecha'), cat: v('cat'), desc: v('desc'), monto, medio: v('medio'), nota: v('nota') };
        localStorage.setItem(CLAVE + '.medio', datos.medio);
        if (!id && form.elements.fav && form.elements.fav.checked)
          S.favoritos.push({ id: C.nuevoId(), desc: datos.desc || catDe(datos.cat).nombre, cat: datos.cat, monto, medio: datos.medio });
        cerrarHoja();
        cambiar(() => {
          if (id) { const mv = S.movs.find(m => m.id === id); Object.assign(mv, datos); delete mv.revisar; }
          else S.movs.push(Object.assign({ id: C.nuevoId(), creado: Date.now() }, datos));
          mesSel = C.mesDe(datos.fecha);
        }, { msg: id ? 'Gasto actualizado' : mensajeGasto(monto) });
        break;
      }
      case 'f-pago': {
        const monto = leerMonto(form, 'monto');
        if (!(monto >= 0)) return toast('Revisa el monto');
        cerrarHoja();
        cambiar(() => {
          S.pagos[mesSel] = S.pagos[mesSel] || {};
          S.pagos[mesSel][form.dataset.k] = { fecha: v('fecha') || C.hoyISO(), monto };
        }, { msg: 'Pagada ✓' });
        break;
      }
      case 'f-fijo': case 'a-fijo': {
        const monto = leerMonto(form, 'monto');
        if (!v('nombre')) return toast('Ponle nombre');
        if (!(monto > 0)) return toast('Escribe el monto');
        const datos = { nombre: v('nombre'), tipo: v('tipo'), monto };
        if (form.id === 'a-fijo') {
          return cambiar(() => S.fijos.push(Object.assign({ id: C.nuevoId(), dia: null, desde: C.mesActual(), hasta: null }, datos)),
            { msg: datos.nombre + ' agregada' }), enfocar('#a-fijo [name=nombre]');
        }
        datos.dia = leerDia(v('dia'));
        datos.desde = v('desde') || mesSel;
        cerrarHoja();
        cambiar(() => {
          if (id) Object.assign(S.fijos.find(f => f.id === id), datos);
          else S.fijos.push(Object.assign({ id: C.nuevoId(), hasta: null }, datos));
        }, { msg: id ? 'Cuenta actualizada' : 'Cuenta agregada' });
        break;
      }
      case 'f-deuda': case 'a-deuda': {
        const cuota = leerMonto(form, 'cuota');
        if (!v('nombre')) return toast('Ponle nombre');
        if (!(cuota > 0)) return toast('Escribe la cuota');
        const base = form.id === 'a-deuda' ? C.mesActual() : mesSel;
        const quedan = parseInt(v('quedan'), 10);
        let ini = form.id === 'a-deuda' ? null : (v('inicio') || null);
        let fin = form.id === 'a-deuda' ? null : (v('fin') || null);
        if (quedan > 0) fin = C.sumarMeses(base, quedan - 1);
        if (ini && fin && fin < ini) return toast('La última cuota no puede ser antes de la primera');
        const datos = { nombre: v('nombre'), cuota, inicio: ini, fin, dia: leerDia(v('dia')) };
        if (form.id === 'a-deuda') {
          return cambiar(() => S.deudas.push(Object.assign({ id: C.nuevoId() }, datos)), { msg: datos.nombre + ' agregada' }), enfocar('#a-deuda [name=nombre]');
        }
        cerrarHoja();
        cambiar(() => {
          if (id) Object.assign(S.deudas.find(d => d.id === id), datos);
          else S.deudas.push(Object.assign({ id: C.nuevoId() }, datos));
        }, { msg: id ? 'Deuda actualizada' : 'Deuda agregada' });
        break;
      }
      case 'f-adicional': {
        const monto = leerMonto(form, 'monto');
        if (!v('nombre')) return toast('Ponle nombre');
        if (!(monto > 0)) return toast('Escribe el monto');
        const datos = { nombre: v('nombre'), monto, mes: v('mes') || mesSel, nota: v('nota') };
        const rep = parseInt(v('repetir'), 10) || 0;
        cerrarHoja();
        cambiar(() => {
          if (id) Object.assign(S.adicionales.find(a => a.id === id), datos);
          else for (let i = 0; i <= (rep ? 2 : 0); i++)
            S.adicionales.push(Object.assign({ id: C.nuevoId() }, datos, { mes: C.sumarMeses(datos.mes, i * 12) }));
        }, { msg: id ? 'Gasto adicional actualizado' : 'Gasto adicional agregado' });
        break;
      }
      case 'f-sueldo': {
        const pago = leerMonto(form, 'pago'), qm = form.elements.qmonto ? (leerMonto(form, 'qmonto') || 0) : 0;
        if (!(pago > 0)) return toast('Escribe cuánto te llegó');
        const n = k => Math.max(0, leerMonto(form, k) || 0);
        const d = { afp: n('afp'), salud: n('salud'), impuesto: n('impuesto'), cesantia: n('cesantia'), otros: n('otros') };
        const reg = Object.assign({ liquido: pago + qm, pago, fecha: v('fecha') || C.hoyISO(),
          quincena: qm ? { monto: qm, fecha: v('qfecha') || null } : null, bruto: n('bruto'), nota: v('nota') }, d,
          { descuentos: Object.values(d).reduce((a, b) => a + b, 0) });
        const mes = mesSel, eraNuevo = !(S.sueldos[mes] && S.sueldos[mes].fecha);
        cerrarHoja();
        cambiar(() => { S.sueldos[mes] = reg; if (S.ingresos[mes]) delete S.ingresos[mes].sueldo; },
          { msg: eraNuevo ? conNombre('¡Sueldo registrado', ', ') + '! 💰' : 'Registro de sueldo actualizado' });
        if (eraNuevo && mes === C.mesActual()) {
          const r = C.resumenMes(S, mes), falta = r.meta - (r.apartado || 0);
          if (falta > 0) setTimeout(() => hojaPago(falta), 400);           // págate primero, justo ahora
        }
        break;
      }
      case 'f-ingresos': {
        const sueldo = leerMonto(form, 'sueldo');
        if (!(sueldo >= 0)) return toast('Revisa el monto');
        cambiar(() => {
          S.ingresos[mesSel] = S.ingresos[mesSel] || {};
          if (sueldo === S.config.sueldo) delete S.ingresos[mesSel].sueldo; else S.ingresos[mesSel].sueldo = sueldo;
        }, { msg: 'Sueldo del mes guardado' });
        hojaIngresos();
        break;
      }
      case 'f-extra': {
        const monto = leerMonto(form, 'monto');
        if (!(monto > 0)) return toast('Escribe el monto');
        cambiar(() => {
          S.ingresos[mesSel] = S.ingresos[mesSel] || {};
          (S.ingresos[mesSel].extras = S.ingresos[mesSel].extras || []).push({ id: C.nuevoId(), concepto: v('concepto'), monto, fecha: fechaDefault() });
        }, { msg: 'Ingreso agregado' });
        hojaIngresos();
        break;
      }
      case 'f-meta': case 'a-meta': {
        if (!v('nombre')) return toast('Ponle nombre a la meta');
        const aporte = Math.max(0, leerMonto(form, 'aporte') || 0), objetivo = Math.max(0, leerMonto(form, 'objetivo') || 0);
        if (!aporte && !objetivo) return toast('Pon un aporte mensual o un objetivo');
        const datos = { nombre: v('nombre'), emoji: v('emoji') || '🎯', aporte, objetivo };
        if (form.id === 'a-meta') {
          return cambiar(() => {
            const m = Object.assign({ id: C.nuevoId(), saldoInicial: 0, fecha: null, desde: C.mesActual(), hasta: null, principal: false }, datos);
            S.metas.push(m);
            if (!S.metas.some(x => x.principal && !x.hasta)) marcarPrincipal(m.id);
          }, { msg: datos.nombre + ' agregada' }), enfocar('#a-meta [name=nombre]');
        }
        Object.assign(datos, { fecha: v('fecha') || null, saldoInicial: Math.max(0, leerMonto(form, 'saldoInicial') || 0) });
        const principal = form.elements.principal ? form.elements.principal.checked : false;
        cerrarHoja();
        cambiar(() => {
          let m = id && metaDe(id);
          if (m) Object.assign(m, datos);
          else { m = Object.assign({ id: C.nuevoId(), desde: mesSel > C.mesActual() ? mesSel : C.mesActual(), hasta: null, principal: false }, datos); S.metas.push(m); }
          if (principal) marcarPrincipal(m.id); else m.principal = false;
        }, { msg: id ? 'Meta actualizada' : 'Meta creada' });
        break;
      }
      case 'f-aporte': {
        let monto = leerMonto(form, 'monto');
        if (!(monto > 0)) return toast('Escribe el monto');
        if (v('tipo') === 'retiro') monto = -monto;
        const datos = { meta: v('meta'), monto, fecha: v('fecha') || C.hoyISO(), nota: v('nota') };
        cerrarHoja();
        cambiar(() => {
          if (id) Object.assign(S.aportes.find(a => a.id === id), datos);
          else S.aportes.push(Object.assign({ id: C.nuevoId() }, datos));
        }, { msg: monto < 0 ? 'Retiro anotado. Cuando puedas, lo repones 💪' : mensajeAporte(datos.meta) });
        break;
      }
      case 'f-cat': case 'a-cat': {
        const datos = { nombre: v('nombre'), emoji: v('emoji') || '•' };
        if (!datos.nombre) return toast('Ponle nombre');
        if (form.id === 'a-cat') {
          return cambiar(() => S.categorias.push(Object.assign({ id: C.nuevoId(), tope: 0 }, datos)), { msg: 'Categoría agregada' });
        }
        datos.tope = Math.max(0, leerMonto(form, 'tope') || 0);
        cerrarHoja();
        cambiar(() => {
          if (id) Object.assign(catDe(id), datos);
          else S.categorias.push(Object.assign({ id: C.nuevoId() }, datos));
        }, { msg: 'Categoría guardada' });
        break;
      }
    }
  }
  function enfocar(sel) { const el = $(sel); if (el) el.focus(); }
  function mensajeGasto(monto) {
    const r = C.resumenMes(S, C.mesActual());
    if (C.mesDe(C.hoyISO()) !== mesSel || r.disponible <= 0) return `Anotado: ${P(monto)} ✓`;
    return r.quedaHoy >= 0 ? `Anotado ✓ · Hoy te quedan ${P(r.quedaHoy)}` : `Anotado ✓ · Hoy vas ${P(-r.quedaHoy)} sobre tu límite`;
  }
  function mensajeAporte(metaId) {
    const m = metaDe(metaId), saldo = m ? C.saldoMeta(S, m) : 0;
    const total = S.metas.reduce((t, x) => t + C.saldoMeta(S, x), 0);
    if (m && m.objetivo && saldo >= m.objetivo) return `🏆 ¡Cumpliste «${m.nombre}»! ` + conNombre('Felicitaciones', ', ') + '.';
    return conNombre('¡Bien', ', ') + `! 🎉 Llevas ${P(total)} ahorrados`;
  }

  // ================================================================ acciones
  function importar(file) {
    const fr = new FileReader();
    fr.onload = () => {
      let nuevo;
      try { nuevo = C.normalizar(JSON.parse(fr.result)); }
      catch (e) { return toast(e instanceof SyntaxError ? 'El archivo no es un respaldo válido.' : e.message); }
      if (S && !confirm(`Esto reemplaza todo lo que hay en la app por el respaldo (${plural(nuevo.movs.length, 'gasto')}). ¿Seguir?`)) return;
      if (S) deshacer = JSON.stringify(S);
      S = nuevo;
      mesSel = C.mesActual(); vista = S.config.configurado ? 'inicio' : 'asistente'; paso = 0;
      guardar(); render();
      toast('Datos cargados', !!deshacer);
    };
    fr.readAsText(file);
  }

  function repartirTopes() {
    const r = C.resumenMes(S, C.mesActual());
    const t = C.sugerirTopes(S, r.disponible);
    S.categorias.forEach(c => { c.tope = t[c.id]; });
  }

  const acciones = {
    ir: b => irA(b.dataset.v),
    'ir-mes': b => { mesSel = b.dataset.m; render(); },
    mes: b => { mesSel = C.sumarMeses(mesSel, Number(b.dataset.d)); render(); },
    'mes-hoy': () => { mesSel = C.mesActual(); render(); },
    nuevo: () => hojaGasto(),
    'ir-aj': b => { cerrarHoja(); irA('ajustes', b.dataset.sec || ''); },
    'aj-volver': () => { secAj = ''; render(); window.scrollTo(0, 0); },
    'ver-mas': () => { verMas = !verMas; render(); },
    'ocultar-guia': () => cambiar(() => { S.config.guiaOculta = true; }, { msg: 'Guía oculta. Tus pasos siguen en Ajustes → Avanzado → Asistente.' }),
    'enfocar-anotar': () => { if (vista !== 'inicio' || mesSel !== C.mesActual()) { mesSel = C.mesActual(); irA('inicio'); } const i = $('#f-rapido [name=frase]'); if (i) { i.scrollIntoView({ block: 'center' }); i.focus(); } else hojaGasto(); },
    'secciones-base': () => cambiar(() => { delete S.config.seccionesInicio; }, { msg: 'Inicio como lo recomendado ✓' }),
    'anotar-ayer': b => hojaGasto(null, { fecha: b.dataset.f }),
    'sin-gastos-ayer': () => { cerrarHoja(); toast('¡Bien! Un día sin gastos ⭐'); },
    'editar-mov': b => hojaGasto(S.movs.find(m => m.id === b.dataset.id)),
    'duplicar-mov': b => {
      const m = S.movs.find(x => x.id === b.dataset.id);
      cerrarHoja();
      cambiar(() => { S.movs.push(Object.assign({}, m, { id: C.nuevoId(), creado: Date.now(), fecha: C.hoyISO() })); mesSel = C.mesActual(); },
        { msg: `Anotado otra vez: ${P(m.monto)}` });
    },
    'borrar-mov': b => {
      cerrarHoja();
      cambiar(() => { S.movs = S.movs.filter(m => m.id !== b.dataset.id); }, { conDeshacer: true, msg: 'Gasto eliminado' });
    },
    elegir: b => {
      const f = b.closest('form');
      f.elements[b.dataset.campo].value = b.dataset.id;
      f.querySelectorAll(`[data-campo="${b.dataset.campo}"]`).forEach(x => x.classList.toggle('sel', x === b));
    },
    filtro: b => { filtroCat = b.dataset.id; render(); },
    'ver-cat': b => { if (b.dataset.id) { filtroCat = b.dataset.id; subGastos = 'lista'; irA('movs'); } },
    sub: b => { subCuentas = b.dataset.v; render(); },
    'sub-gastos': b => { subGastos = b.dataset.v; render(); },
    cuenta: b => hojaCuenta(b.dataset.k),
    despagar: b => {
      cerrarHoja();
      cambiar(() => { delete S.pagos[mesSel][b.dataset.k]; }, { msg: 'Marcada como pendiente' });
    },
    'nuevo-fijo': () => hojaFijo(),
    'editar-fijo': b => hojaFijo(S.fijos.find(f => f.id === b.dataset.id)),
    'quitar-fijo': b => {
      const f = S.fijos.find(x => x.id === b.dataset.id);
      cerrarHoja();
      cambiar(() => quitarFijo(f, mesSel), { conDeshacer: true, msg: `${f.nombre}: ya no se cobra desde ${mesMin(mesSel)}` });
    },
    'reactivar-fijo': b => { cerrarHoja(); cambiar(() => { S.fijos.find(x => x.id === b.dataset.id).hasta = null; }, { msg: 'Cuenta activa otra vez' }); },
    'eliminar-fijo': b => {
      const f = S.fijos.find(x => x.id === b.dataset.id);
      cerrarHoja();
      cambiar(() => eliminarFijo(f), { conDeshacer: true, msg: `${f.nombre} eliminada` });
    },
    'nueva-deuda': () => hojaDeuda(),
    'editar-deuda': b => hojaDeuda(S.deudas.find(d => d.id === b.dataset.id)),
    'borrar-deuda': b => { cerrarHoja(); cambiar(() => eliminarDeuda(b.dataset.id), { conDeshacer: true, msg: 'Deuda eliminada' }); },
    'nuevo-adicional': () => hojaAdicional(),
    'editar-adicional': b => hojaAdicional(S.adicionales.find(a => a.id === b.dataset.id)),
    'borrar-adicional': b => { cerrarHoja(); cambiar(() => eliminarAdicional(b.dataset.id), { conDeshacer: true, msg: 'Gasto adicional eliminado' }); },
    ingresos: () => hojaIngresos(),
    'borrar-extra': b => {
      cambiar(() => { const im = S.ingresos[mesSel]; im.extras = im.extras.filter(x => x.id !== b.dataset.id); });
      hojaIngresos();
    },
    'nueva-meta': () => hojaMeta(),
    'editar-meta': b => hojaMeta(metaDe(b.dataset.id)),
    'sug-meta': b => {
      const f = b.closest('form');
      f.elements.nombre.value = b.dataset.n; f.elements.emoji.value = b.dataset.x;
      const sug = $('#sug-fondo');
      if (/emergencia/i.test(b.dataset.n) && sug && Number(sug.dataset.fondo) > 0) {
        f.elements.objetivo.value = PV(Number(sug.dataset.fondo));
        sug.textContent = `Sugerido: ${S.config.colchon} meses de tus cuentas fijas y cuotas.`;
      }
      f.elements.aporte.focus();
    },
    'cerrar-meta': b => { const m = metaDe(b.dataset.id); cerrarHoja(); cambiar(() => cerrarMeta(m, mesSel), { conDeshacer: true, msg: m.nombre + ' cerrada' }); },
    'reabrir-meta': b => { cerrarHoja(); cambiar(() => { metaDe(b.dataset.id).hasta = null; }, { msg: 'Meta reabierta' }); },
    'borrar-meta': b => { cerrarHoja(); cambiar(() => eliminarMeta(b.dataset.id), { conDeshacer: true, msg: 'Meta eliminada' }); },
    aportar: b => hojaAporte({ metaId: b.dataset.id }),
    'pasar-sobrante': b => hojaAporte({ monto: Number(b.dataset.monto), fecha: b.dataset.m ? b.dataset.m + '-' + C.diasDelMes(b.dataset.m) : undefined }),
    revision: () => hojaRevision(C.lunesDe(C.hoyISO())),
    'elegir-reto': b => {
      const lunes = b.dataset.l, x = C.proponerRetos(S, lunes)[Number(b.dataset.i)];
      S.retos = S.retos.filter(r => r.semana !== lunes);
      S.retos.push(Object.assign({ id: C.nuevoId(), semana: lunes }, x));
      guardar(); render(); hojaRevision(lunes);
      toast(conNombre('¡Reto aceptado', ', ') + '! 💪');
    },
    'quitar-reto': b => { S.retos = S.retos.filter(r => r.semana !== b.dataset.l); guardar(); render(); hojaRevision(b.dataset.l); },
    'ir-ahorro': () => { cerrarHoja(); irA('ahorro'); },
    'ir-ajustes': () => { cerrarHoja(); irA('ajustes', 'categorias'); },
    'pct-aporte': b => { const f = $('#' + b.dataset.f); if (f) { f.elements.aporte.value = PV(Number(b.dataset.m)); f.elements.aporte.focus(); } },
    'editar-aporte': b => hojaAporte({ aporte: S.aportes.find(a => a.id === b.dataset.id) }),
    'borrar-aporte': b => { cerrarHoja(); cambiar(() => { S.aportes = S.aportes.filter(a => a.id !== b.dataset.id); }, { conDeshacer: true, msg: 'Movimiento eliminado' }); },
    'editar-cat': b => hojaCategoria(catDe(b.dataset.id)),
    'nueva-cat': () => hojaCategoria(),
    'borrar-cat': b => {
      cerrarHoja();
      cambiar(() => { S.categorias = S.categorias.filter(c => c.id !== b.dataset.id); }, { conDeshacer: true, msg: 'Categoría eliminada' });
    },
    repartir: () => cambiar(repartirTopes, { conDeshacer: true, msg: 'Topes repartidos según lo disponible' }),
    'ver-sueldos': () => { cerrarHoja(); irA('sueldos'); },
    'registrar-sueldo': b => { mesSel = b.dataset.m || C.mesActual(); hojaIngresos(); },
    'borrar-sueldo': () => { cerrarHoja(); cambiar(() => { delete S.sueldos[mesSel]; }, { conDeshacer: true, msg: 'Registro de sueldo borrado' }); },
    'limpiar-busqueda': () => { fb = Object.assign({}, FB_VACIO); render(); },
    rapido: b => {
      const lista = b.dataset.tipo === 'fav' ? S.favoritos : C.sugerirRapidos(S);
      const x = lista[Number(b.dataset.i)]; if (x) anotarRapido(x);
    },
    'fav-de-mov': b => {
      const m = S.movs.find(x => x.id === b.dataset.id);
      cerrarHoja();
      cambiar(() => S.favoritos.push({ id: C.nuevoId(), desc: m.desc || catDe(m.cat).nombre, cat: m.cat, monto: m.monto, medio: m.medio }), { msg: '⭐ Agregado a gastos rápidos' });
    },
    'borrar-fav': b => cambiar(() => { S.favoritos = S.favoritos.filter(f => f.id !== b.dataset.id); }, { conDeshacer: true, msg: 'Quitado de gastos rápidos' }),
    'subir-fav': b => cambiar(() => {
      const i = S.favoritos.findIndex(f => f.id === b.dataset.id);
      if (i > 0) S.favoritos.splice(i - 1, 0, S.favoritos.splice(i, 1)[0]);
    }),
    'guardar-ajustes': () => { render(); toast('Guardado ✓'); },
    'buscar-actualizacion': () => buscarActualizacion(),
    'importar-ap': () => elegirArchivoApplePay(),
    'sync-buzon': () => sincronizarBuzon(true),
    'desconectar-buzon': () => { if (confirm('¿Desconectar el buzón? La llave se borra de este teléfono (en GitHub sigue existiendo hasta que la borres allá).')) { localStorage.removeItem(CLAVE_BUZON); render(); toast('Buzón desconectado'); } },
    'ver-revisar': () => { const m = S.movs.find(x => x.revisar); if (m) { mesSel = C.mesDe(m.fecha); hojaGasto(m); } },
    'guia-ap': () => { irA('ajustes', 'avanzado'); setTimeout(() => { const s = $('#sec-applepay'); if (s) s.scrollIntoView({ behavior: 'smooth' }); }, 60); },
    ocultar: () => { oculto = !oculto; localStorage.setItem('gastos-app.v1.oculto', oculto ? '1' : '0'); render(); toast(oculto ? 'Montos ocultos 🙈' : 'Montos visibles 👁️'); },
    pin: b => teclaPin(b.dataset.d),
    'pin-borrar': () => { pinTecleado = pinTecleado.slice(0, -1); pintarPuntos(); },
    faceid: () => usarFaceId(),
    'cambiar-pin': () => hojaPin(),
    'activar-faceid': () => { if (!leerBloqueo()) return hojaPin(true); cerrarHoja(); activarFaceId(); },
    'olvide-pin': () => {
      const bl = leerBloqueo();
      const m = $('#candado .cand-msg');
      if (bl && bl.cred) { m.textContent = 'Desbloquea con Face ID y cambia el PIN en Ajustes.'; return; }
      if (prompt('Sin el PIN, la única forma de entrar es quitar el bloqueo BORRANDO los datos de la app (después puedes restaurar un respaldo). Para hacerlo, escribe BORRAR') !== 'BORRAR') return;
      localStorage.setItem(CLAVE + '.borrado', JSON.stringify(S));
      localStorage.removeItem(CLAVE); localStorage.removeItem(CLAVE_BLOQ);
      S = null; vista = 'inicio'; desbloquear();
    },
    respaldar: async () => {
      const ok = await compartirArchivo(`gastos-respaldo-${C.hoyISO()}.json`, JSON.stringify(S, null, 1), 'application/json');
      if (ok) cambiar(() => { S.config.ultimoRespaldo = new Date().toISOString(); }, { msg: 'Respaldo listo' });
    },
    csv: () => compartirArchivo(`gastos-${C.hoyISO()}.csv`, C.csvMovs(S), 'text/csv'),
    importar: () => $('#archivo').click(),
    empezar: () => { S = C.estadoVacio(); guardar(); paso = 0; vista = 'asistente'; render(); },
    asistente: () => { paso = 0; vista = 'asistente'; render(); window.scrollTo(0, 0); },
    asis: b => {
      paso = Math.max(0, Math.min(PASOS.length - 1, paso + Number(b.dataset.d)));
      if (paso === 4 && !S.categorias.some(c => c.tope > 0)) { repartirTopes(); guardar(); }
      render(); window.scrollTo(0, 0);
    },
    'asis-fin': () => { S.config.configurado = true; guardar(); mesSel = C.mesActual(); irA('inicio'); toast('¡Listo! Toca + para anotar tu primer gasto'); },
    'asis-salir': () => irA('inicio'),
    'a-sug-fijo': b => { const f = $('#a-fijo'); f.elements.nombre.value = b.dataset.n; f.elements.tipo.value = b.dataset.x; f.elements.monto.focus(); },
    'a-sug-deuda': b => { const f = $('#a-deuda'); f.elements.nombre.value = b.dataset.n; f.elements.cuota.focus(); },
    'a-sug-meta': b => {
      const f = $('#a-meta'); f.elements.nombre.value = b.dataset.n; f.elements.emoji.value = b.dataset.x;
      if (/emergencia/i.test(b.dataset.n) && Number(f.dataset.fondo) > 0) f.elements.objetivo.value = PV(Number(f.dataset.fondo));
      f.elements.aporte.focus();
    },
    'a-quitar': b => {
      const id = b.dataset.id, mes = C.mesActual();
      if (b.dataset.tipo === 'cat' && S.movs.some(m => m.cat === id)) return toast('Tiene gastos anotados: no se puede quitar');
      cambiar(() => {
        if (b.dataset.tipo === 'fijo') quitarFijo(S.fijos.find(f => f.id === id), mes);
        if (b.dataset.tipo === 'deuda') eliminarDeuda(id);
        if (b.dataset.tipo === 'meta') cerrarMeta(metaDe(id), mes);
        if (b.dataset.tipo === 'cat') S.categorias = S.categorias.filter(c => c.id !== id);
      }, { conDeshacer: true, msg: 'Quitado' });
    },
    'a-repartir': () => { repartirTopes(); guardar(); render(); toast('Topes repartidos'); },
    'borrar-todo': () => {
      if (prompt('Se borra todo lo anotado en este teléfono. Si estás seguro, escribe BORRAR') !== 'BORRAR') return;
      deshacer = JSON.stringify(S);
      localStorage.setItem(CLAVE + '.borrado', deshacer);
      localStorage.removeItem(CLAVE);
      S = null; vista = 'inicio'; render();
    },
    deshacer: () => {
      if (!deshacer) return;
      S = C.normalizar(JSON.parse(deshacer)); deshacer = null;
      guardar(); render();
      $('#toast').classList.remove('ver');
    },
    cerrar: () => cerrarHoja()
  };

  // ================================================================ eventos
  /** Guarda un campo de configuración o un tope. Devuelve true si es un campo de esos. */
  function guardarCampo(t) {
    if (!S) return false;
    if (t.dataset.tope) {
      const k = catDe(t.dataset.tope);
      if (k) { k.tope = Math.max(0, C.parseMonto(t.value) || 0); guardar(); }
      const l = $('#asis-libre'); if (l) l.innerHTML = textoLibre(Number(l.dataset.libre));
      return true;
    }
    if (!t.dataset.cfg) return false;
    const k = t.dataset.cfg;
    let val;
    if (t.type === 'checkbox') val = t.checked;
    else if (t.dataset.tipo === 'txt') val = t.value.trim().slice(0, 40);
    else if (t.dataset.tipo === 'dia') { const n = parseInt(t.value, 10); val = n >= 1 && n <= 31 ? n : 0; }
    else if (t.dataset.tipo === 'mes') val = t.value || S.config.inicio;
    else if (t.dataset.tipo === 'n') val = Math.max(1, parseInt(t.value, 10) || S.config[k]);
    else val = Math.max(0, C.parseMonto(t.value) || 0);
    S.config[k] = val;
    guardar();
    return true;
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = document.activeElement;
    if (a && a !== b && a.dataset && (a.dataset.cfg || a.dataset.tope)) { guardarCampo(a); a.blur(); }
    const fn = acciones[b.dataset.act];
    if (fn) { e.preventDefault(); fn(b); }
  });
  document.addEventListener('submit', e => { e.preventDefault(); enviar(e.target); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.form && e.target.form.id === 'f-rapido') return;      // Enter = Anotar
    if (e.key === 'Enter' && (e.target.name === 'frase' || (e.target.form && e.target.form.id === 'f-buscar'))) { e.preventDefault(); e.target.blur(); }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'archivo' && t.files[0]) { importar(t.files[0]); t.value = ''; return; }
    if (t.dataset.actCambio) {
      const a = t.dataset.actCambio, bl = leerBloqueo();
      if (a === 'ocultar') acciones.ocultar();
      if (a === 'seccion') {
        const k = t.dataset.k, vis = seccionesVisibles().filter(x => x !== k);
        if (t.checked) vis.push(k);
        S.config.seccionesInicio = SECCIONES_INICIO.map(x => x[0]).filter(x => vis.includes(x));
        guardar(); toast(t.checked ? 'Se verá siempre en el Inicio' : 'Pasa a «Ver más del mes»');
      }
      if (a === 'bloqueo') { if (t.checked) { t.checked = false; hojaPin(); } else if (confirm('¿Quitar el PIN de la app?')) { localStorage.removeItem(CLAVE_BLOQ); render(); toast('PIN quitado'); } else t.checked = true; }
      if (a === 'faceid' && bl) { if (t.checked) { t.checked = false; activarFaceId(); } else { bl.cred = null; localStorage.setItem(CLAVE_BLOQ, JSON.stringify(bl)); toast('Face ID desactivado'); } }
      if (a === 'minutos' && bl) { bl.minutos = Number(t.value); localStorage.setItem(CLAVE_BLOQ, JSON.stringify(bl)); toast('Guardado'); }
      return;
    }
    if ((t.dataset.tope || t.dataset.cfg) && guardarCampo(t) && t.dataset.cfg && vista !== 'asistente') { toast('Guardado ✓'); refrescarLuego(); }
  });
  // Los campos de Ajustes y del asistente se guardan mientras se escriben. Antes se guardaban solo al
  // perder el foco, y en el iPhone tocar un botón no le quita el foco al campo: la pantalla se redibujaba
  // y el valor se perdía (así el sueldo quedaba en $0).
  document.addEventListener('input', e => {
    const t = e.target;
    if ((t.dataset.cfg && t.type !== 'checkbox') || t.dataset.tope) guardarCampo(t);
  });
  // frase dictada o escrita: completa monto, categoría, descripción y medio
  function aplicarFrase(f, texto) {
    const r = C.interpretarFrase(S, texto);
    if (r.monto) f.elements.monto.value = PV(r.monto);
    if (r.desc) f.elements.desc.value = r.desc;
    if (r.medio) f.elements.medio.value = r.medio;
    if (r.cat) {
      f.elements.cat.value = r.cat;
      f.querySelectorAll('[data-campo=cat]').forEach(x => x.classList.toggle('sel', x.dataset.id === r.cat));
    }
  }
  document.addEventListener('input', e => {
    const t = e.target, f = t.form;
    if (f && f.id === 'f-sueldo') {
      const tot = (C.parseMonto(f.elements.pago.value) || 0) + (f.elements.qmonto ? C.parseMonto(f.elements.qmonto.value) || 0 : 0);
      const el = $('#total-sueldo'); if (el) el.textContent = P(tot);
      return;
    }
    if (f && f.id === 'f-buscar') return actualizarBusqueda(f);
    if (f && f.id === 'f-rapido') {
      const r = C.interpretarFrase(S, t.value), el = $('#prev-rapido'), c = r.cat && catDe(r.cat);
      if (el) el.innerHTML = !t.value.trim() ? 'Escribe o toca el micrófono del teclado y dicta'
        : `→ ${r.monto ? '<b>' + P(r.monto) + '</b>' : '<span class="pend">¿cuánto?</span>'} · ${c ? esc(c.emoji + ' ' + c.nombre) : '<span class="pend">elegirás la categoría</span>'}${r.desc ? ' · ' + esc(r.desc) : ''}${r.medio ? ' · ' + esc(r.medio) : ''}`;
      return;
    }
    if (f && f.id === 'f-gasto' && t.name === 'frase') return aplicarFrase(f, t.value);
    if (f && f.id === 'f-gasto' && t.name === 'desc' && !f.elements.cat.value) {
      const prev = S.movs.find(x => x.desc && C.normal(x.desc) === C.normal(t.value));
      if (prev) aplicarFrase(f, t.value);
    }
  });
  // formatea los montos mientras se escriben: 15000 -> $15.000
  document.addEventListener('input', e => {
    const t = e.target;
    if (!t.classList.contains('in-monto')) return;
    const n = C.parseMonto(t.value);
    t.value = isNaN(n) ? '' : PV(n);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') cerrarHoja(); });
  document.addEventListener('visibilitychange', () => {
    const bl = leerBloqueo();
    if (document.visibilityState === 'hidden') {
      ocultaDesde = Date.now();
      if (bl || oculto) document.body.classList.add('velo');     // que no se vea en el selector de apps
      return;
    }
    if (ocultaDesde && Date.now() - ocultaDesde > 30 * 60000) { mesSel = C.mesActual(); verMas = false; }
    if (bl && S && !bloqueado && Date.now() - ocultaDesde >= (bl.minutos || 0) * 60000) return bloquear();
    if (!bloqueado) document.body.classList.remove('velo');
    // al volver a la app otro día, que el mes y "hoy" se pongan al día
    if (S && !bloqueado && !$('#hoja').classList.contains('ver') && vista !== 'asistente') { render(); revisarSeguimiento(); }
    if (S && !bloqueado) sincronizarBuzon();
  });
  window.addEventListener('pagehide', () => { if (leerBloqueo()) document.body.classList.add('velo'); });

  // ================================================================ actualizaciones
  // El service worker nuevo se activa solo (skipWaiting + claim). Cuando toma el control, la página
  // se recarga una vez para usar los archivos nuevos; si hay una hoja abierta, espera a que se cierre.
  let swReg = null, recargaPendiente = false;
  function registrarActualizaciones() {
    const habiaControl = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => { swReg = r; }).catch(() => {});
    let recargado = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!habiaControl || recargado) return;
      recargado = true;
      if ($('#hoja').classList.contains('ver') || bloqueado) { recargaPendiente = true; return; }
      location.reload();
    });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && swReg) swReg.update().catch(() => {}); });
  }
  async function buscarActualizacion() {
    toast('Buscando actualización…');
    try {
      const txt = await (await fetch('app.js?nc=' + Date.now(), { cache: 'no-store' })).text();
      const nueva = (txt.match(/VERSION_APP = '([\d.]+)'/) || [])[1];
      if (!nueva) return toast('No pude revisar. ¿Tienes internet?');
      if (nueva === VERSION_APP) return toast(`Ya tienes la última versión (${VERSION_APP}) ✓`);
      toast(`Actualizando a la versión ${nueva}…`);
      if (swReg) await swReg.update().catch(() => {});
      setTimeout(() => location.reload(), 2500);      // por si el cambio de service worker no recarga solo
    } catch (e) { toast('No pude revisar. ¿Tienes internet?'); }
  }

  // ================================================================ inicio
  S = cargar();
  if (S && !S.config.configurado) vista = 'asistente';
  if (S) guardar();                                          // deja guardado el formato nuevo si hubo migración
  document.getElementById('tabs').innerHTML = `
    <button data-act="ir" data-v="inicio">${ico('inicio')}<span>Inicio</span></button>
    <button data-act="ir" data-v="movs">${ico('movs')}<span>Gastos</span></button>
    <button class="mas" data-act="nuevo" aria-label="Anotar gasto">${ico('mas')}</button>
    <button data-act="ir" data-v="cuentas">${ico('cuentas')}<span>Cuentas</span></button>
    <button data-act="ir" data-v="ahorro">${ico('ahorro')}<span>Ahorro</span></button>`;
  render();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost'))
    registrarActualizaciones();
  if (S && leerBloqueo()) bloquear();
  else if (location.hash === '#nuevo' && S && vista !== 'asistente') hojaGasto();
  else setTimeout(revisarSeguimiento, 600);
  if (S && !bloqueado) setTimeout(() => sincronizarBuzon(), 300);
  window.addEventListener('online', () => sincronizarBuzon());
})();
