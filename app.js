/* Interfaz de la app de gastos. Todo el estado vive en localStorage del teléfono.
   Tres pantallas (Inicio, Pagos, Gastos), el botón + y «Más». Los cálculos están en calc.js. */
(function () {
  'use strict';
  const C = window.Calc;
  const CLAVE = 'gastos-app.v1';          // la clave no cambia entre versiones de datos: normalizar() migra
  const VERSION_APP = '4.0.0';

  let S = null;                 // estado (ver Calc.estadoVacio)
  let vista = 'inicio';         // inicio | cuentas (Pagos) | movs (Gastos) | ajustes (Más) | ahorro | sueldos | asistente
  let mesSel = C.mesActual();
  let subPagos = 'mes';         // mes | cuotas
  let subGastos = 'lista';      // lista | categorias
  let filtroCat = '';
  let busca = '';
  let paso = 0;                 // paso del asistente
  let secAj = '';               // Más: grupo abierto ('' = índice)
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
    menu: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
    mas: '<path d="M12 5v14M5 12h14"/>'
  };
  const ico = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

  // ================================================================ render general
  const TITULOS = { ahorro: 'Ahorro', sueldos: 'Mis sueldos' };
  function render() {
    const main = $('#vista');
    if (!S || vista === 'asistente') {
      $('#cab').hidden = true; $('#tabs').hidden = true;
      document.body.classList.add('sin-barras');
      main.innerHTML = S ? vAsistente() : vBienvenida();
      return;
    }
    document.body.classList.remove('sin-barras');
    $('#cab').hidden = false; $('#tabs').hidden = false;
    const ojo = `<button class="btn-ojo" data-act="ocultar" aria-label="${oculto ? 'Mostrar montos' : 'Ocultar montos'}">${oculto ? '🙈' : '👁️'}</button>`;
    const grupo = vista === 'ajustes' && GRUPOS_AJ.find(g => g[0] === secAj);
    const conMes = ['inicio', 'cuentas', 'movs'].includes(vista), raiz = vista === 'ajustes' && !secAj;
    $('#cab').innerHTML = conMes
      ? `<span class="btn-ojo"></span>
         <button class="flecha" data-act="mes" data-d="-1" aria-label="Mes anterior">‹</button>
         <button class="titulo-mes" data-act="mes-hoy">${esc(C.nombreMes(mesSel))}${mesSel === C.mesActual() ? '' : ' <small>volver a hoy</small>'}</button>
         <button class="flecha" data-act="mes" data-d="1" aria-label="Mes siguiente">›</button>${ojo}`
      : `${raiz ? '<span class="btn-ojo"></span>' : '<button class="flecha" data-act="ir-aj" data-sec="" aria-label="Volver">‹</button>'}
         <span class="titulo-mes">${grupo ? grupo[2] : TITULOS[vista] || 'Más'}</span>${ojo}`;
    main.innerHTML = ({ inicio: vInicio, movs: vMovs, cuentas: vPagos, ahorro: vAhorro, ajustes: vAjustes, sueldos: vSueldos })[vista]();
    const clavePantalla = vista + '/' + secAj;
    if (clavePantalla !== vistaPrevia) { main.classList.remove('anim'); void main.offsetWidth; main.classList.add('anim'); vistaPrevia = clavePantalla; }
    const tab = conMes ? vista : 'ajustes';
    document.querySelectorAll('#tabs [data-v]').forEach(b => b.classList.toggle('activa', b.dataset.v === tab));
    if (secAj === 'privacidad' && vista === 'ajustes') faceIdDisponible().then(okFid => {
      const f = $('#fila-faceid');
      if (f && !okFid && !(leerBloqueo() || {}).cred) f.innerHTML = '<p class="nota izq">Face ID no está disponible para esta app en este teléfono (revisa que Face ID esté configurado en Ajustes del iPhone). Puedes usar el PIN.</p>';
    });
  }

  function irA(v, sec = '') {
    if (v === 'ahorro' || v === 'ajustes' || vista === 'sueldos') mesSel = C.mesActual();      // sin selector de mes: siempre el mes en curso
    vista = v; secAj = v === 'ajustes' ? sec : ''; busca = '';
    render(); window.scrollTo(0, 0);
  }

  const segmento = (act, actual, ops) => `<div class="segmento">${ops.map(([v, l]) =>
    `<button class="${actual === v ? 'sel' : ''}" data-act="${act}" data-v="${v}">${l}</button>`).join('')}</div>`;

  // ================================================================ bienvenida y asistente (solo la primera vez)
  function vBienvenida() {
    return `<div class="bienvenida">
      <div class="logo">$</div>
      <h1>¡Hola! 👋</h1>
      <p>Tres pasos y listo: tu sueldo, lo que pagas todos los meses y tus cuotas.</p>
      <p class="chico">Todo queda guardado solo en este teléfono.</p>
      <button class="primario" data-act="empezar">Empezar</button>
      <button class="secundario" data-act="importar">Cargar un respaldo</button>
      <input type="file" id="archivo" accept=".json,application/json" hidden>
    </div>`;
  }

  const PASOS = 3;
  const SUG_FIJOS = [['Arriendo', 'Vivienda'], ['Dividendo', 'Vivienda'], ['Gastos comunes', 'Vivienda'],
    ['Luz', 'Servicios básicos'], ['Agua', 'Servicios básicos'], ['Gas', 'Servicios básicos'],
    ['Internet', 'Telecomunicaciones'], ['Celular', 'Telecomunicaciones'], ['Mercado del mes', 'Alimentación'],
    ['Seguro', 'Seguros'], ['Streaming', 'Suscripciones'], ['Gimnasio', 'Otros fijos']];
  const SUG_DEUDAS = ['Tarjeta de crédito', 'Crédito de consumo', 'Celular en cuotas', 'Compra en cuotas'];
  const SUG_METAS = [['Fondo de emergencia', '🛟'], ['Ahorro general', '🐷'], ['Viaje', '✈️'], ['Auto', '🚗'], ['Estudios', '🎓'], ['Casa propia', '🏡']];

  function vAsistente() {
    const m = C.mesActual(), r = C.resumenMes(S, m), c = S.config;
    const marco = (titulo, ayuda, cuerpo) => `<div class="asis">
      <div class="asis-top"><span>Paso ${paso + 1} de ${PASOS}</span></div>
      <div class="barra"><i style="width:${(paso + 1) / PASOS * 100}%"></i></div>
      <h1>${titulo}</h1><p class="asis-ayuda">${ayuda}</p>${cuerpo}
      <div class="asis-nav">${paso ? '<button class="secundario" data-act="asis" data-d="-1">Atrás</button>' : '<span></span>'}
        <button class="primario" data-act="${paso === PASOS - 1 ? 'asis-fin' : 'asis'}" data-d="1">${paso === PASOS - 1 ? 'Empezar a usar la app' : 'Siguiente'}</button></div></div>`;
    const chips = (lista, act) => `<div class="chips sug">${lista.map(([n, x]) => `<button type="button" class="chip" data-act="${act}" data-n="${esc(n)}" data-x="${esc(x || '')}">+ ${esc(n)}</button>`).join('')}</div>`;
    const fila = (tipo, id, nombre, det, monto) => `<div class="fila-cuenta"><div><b>${esc(nombre)}</b>${det ? `<small>${det}</small>` : ''}</div>
      <span class="monto">${P(monto)}</span><button class="btn-chico gris" data-act="a-quitar" data-tipo="${tipo}" data-id="${id}" aria-label="Quitar">✕</button></div>`;

    if (paso === 0) return marco('Tu sueldo', 'Lo que te llega a la cuenta. Si varía, pon un promedio.', `
      <div class="card">
        <label class="campo"><span>¿Cómo te llamas?</span><input data-cfg="nombre" data-tipo="txt" value="${esc(c.nombre)}" placeholder="Tu nombre" autocomplete="name"></label>
        <label class="campo"><span>Sueldo líquido mensual</span><input class="in-monto grande" data-cfg="sueldo" inputmode="numeric" value="${c.sueldo ? PV(c.sueldo) : ''}" placeholder="$0"></label>
      </div>`);
    if (paso === 1) {
      const fijos = r.cuentas.filter(x => x.clase === 'fijo'), usados = new Set(fijos.map(f => f.nombre.toLowerCase()));
      return marco('Lo que pagas todos los meses', 'Arriendo, luz, internet… Si un monto varía, pon un promedio.', `
        ${chips(SUG_FIJOS.filter(([n]) => !usados.has(n.toLowerCase())), 'a-sug-fijo')}
        <form id="a-fijo" class="card caja-form"><input type="hidden" name="tipo" value="">
          <div class="fila2"><input name="nombre" placeholder="Nombre" autocomplete="off">${campoMonto('monto', 0, 'Monto')}</div>
          <button class="secundario">Agregar</button></form>
        ${fijos.length ? `<section class="card"><div class="card-cab"><h3>${plural(fijos.length, 'pago fijo', 'pagos fijos')}</h3><b>${P(r.totalFijos)}</b></div>
          ${fijos.map(f => fila('fijo', f.ref.id, f.nombre, '', f.monto)).join('')}</section>` : ''}`);
    }
    const ds = S.deudas.filter(d => !C.estadoDeuda(d, m).terminada);
    return marco('¿Pagas algo en cuotas?', 'La app te dice en cuál vas y cuándo terminas. Si no tienes cuotas, sigue.', `
      ${chips(SUG_DEUDAS.map(n => [n]), 'a-sug-deuda')}
      <form id="a-deuda" class="card caja-form">
        <div class="fila2"><input name="nombre" placeholder="¿Qué es?" autocomplete="off">${campoMonto('monto', 0, 'Valor cuota')}</div>
        ${camposCuota('', '', m)}
        <button class="secundario">Agregar</button></form>
      ${ds.length ? `<section class="card"><div class="card-cab"><h3>${plural(ds.length, 'compra')} en cuotas</h3><b>${P(ds.reduce((t, d) => t + d.cuota, 0))}</b></div>
        ${ds.map(d => fila('deuda', d.id, d.nombre, textoCuota(d, m), d.cuota)).join('')}</section>` : ''}`);
  }

  // ================================================================ piezas de pagos
  /** «cuota 3 de 12 · termina en sep 2027» */
  function textoCuota(d, mes, conFin = true) {
    const a = C.avanceDeuda(S, d, mes);
    if (a.terminada) return 'terminó en ' + mesCorto(d.fin);
    if (!d.fin) return 'en cuotas';
    const n = a.numero ? `cuota ${a.numero} de ${a.total}` : a.empezada ? `quedan ${a.restantes}` : 'empieza en ' + mesCorto(d.inicio);
    return n + (conFin ? ' · termina en ' + mesCorto(d.fin) : '');
  }
  function textoVence(c, mes) {
    const e = C.estadoPago(c, mes);
    if (e.estado === 'pagada') return 'pagado el ' + fechaCorta(c.pago.fecha);
    if (e.estado === 'vencida') return `<span class="pend">venció el ${e.dia}</span>`;
    if (e.estado === 'hoy') return '<span class="pend">vence hoy</span>';
    if (e.faltan === 1) return '<span class="pend">vence mañana</span>';
    return e.dia ? 'vence el ' + e.dia : '';
  }
  /** Una fila de pago: el círculo lo marca de un toque; el resto abre el detalle. */
  function filaPago(c, mes) {
    const atrasado = !c.pago && mes < mesSel;        // viene del mes anterior
    const det = [atrasado ? `<span class="pend">quedó de ${mesMin(mes)}</span>` : textoVence(c, mes), c.esCuota ? textoCuota(c.ref, mes, false) : c.clase === 'adicional' ? 'solo este mes' : ''].filter(Boolean).join(' · ');
    return `<div class="pago ${c.pago ? 'pagada' : ''}">
      <button class="tic" data-act="tic" data-k="${c.key}" data-m="${mes}" aria-pressed="${!!c.pago}" aria-label="${c.pago ? 'Desmarcar' : 'Marcar pagado'}: ${esc(c.nombre)}"><span class="check">✓</span></button>
      <button class="pago-det" data-act="cuenta" data-k="${c.key}" data-m="${mes}"><div><b>${esc(c.nombre)}</b>${det ? `<small>${det}</small>` : ''}</div>
        <span class="monto">${P(c.monto)}</span></button></div>`;
  }
  const camposCuota = (va, total, mes) => `<div class="fila-cuota"><span>La de ${mesMin(mes)} es la cuota</span><input name="va" inputmode="numeric" value="${va}" placeholder="1" aria-label="Número de cuota"><span>de</span><input name="total" inputmode="numeric" value="${total}" placeholder="12" aria-label="Total de cuotas"></div>
    <p class="nota izq" id="prev-cuota"></p>`;
  /** Lee «cuota N de M» y devuelve {inicio, fin}, null si está vacío, o un texto de error. */
  function leerCuotas(form, base) {
    const va = parseInt(form.elements.va.value, 10), total = parseInt(form.elements.total.value, 10);
    if (!va && !total) return null;
    if (!(total > 0)) return 'Falta el total de cuotas';
    const n = va > 0 ? va : 1;
    if (n > total) return `No puede ser la cuota ${n} de ${total}`;
    const inicio = C.sumarMeses(base, 1 - n);
    return { inicio, fin: C.sumarMeses(inicio, total - 1) };
  }

  // ================================================================ Inicio
  function vInicio() {
    const r = C.resumenMes(S, mesSel), actual = r.estado === 'actual';
    const usado = r.disponible > 0 ? Math.min(100, Math.max(0, r.gastado / r.disponible * 100)) : 100;
    const dia = actual && r.disponible > 0;
    const neg = r.restante < 0;

    const otroMes = actual ? '' : `<button class="aviso mes-aviso" data-act="mes-hoy">Estás viendo ${mesMin(mesSel)} ${mesSel.slice(0, 4)} · <b>Volver a hoy</b></button>`;
    const hero = !r.ingresos.total
      ? `<section class="hero"><div class="hero-lbl">${conNombre('Hola')}</div><div class="hero-tit">Dime cuánto ganas y te digo cuánto puedes gastar</div>
          <button class="primario claro" data-act="ir-aj" data-sec="tu">Poner mi sueldo</button></section>`
      : `<section class="hero ${neg ? 'neg' : dia && r.quedaHoy < 0 ? 'ojo' : ''}">
          <div class="hero-lbl">${dia ? (r.quedaHoy >= 0 ? (nombreCorto() ? esc(nombreCorto()) + ', hoy' : 'Hoy') + ' puedes gastar' : 'Hoy te pasaste por')
            : neg ? 'Te pasaste por' : r.estado === 'pasado' ? 'Te sobró' : 'Te quedan'}</div>
          <div class="hero-monto">${P(Math.abs(dia ? r.quedaHoy : r.restante))}</div>
          <div class="barra ${usado >= 100 ? 'llena' : usado >= 85 ? 'casi' : ''}"><i style="width:${usado}%"></i></div>
          <div class="hero-pie">${dia ? `<span>${neg ? 'Te pasaste en el mes por' : 'Te quedan en el mes'} <b>${P(Math.abs(r.restante))}</b></span><span>${r.diasRestantes === 1 ? 'último día' : r.diasRestantes + ' días'}</span>`
            : `<span>Gastado <b>${P(r.gastado)}</b></span><span>de ${P(Math.max(0, r.disponible))}</span>`}</div></section>`;

    const ayer = C.sumarDias(C.hoyISO(), -1);
    const faltaAyer = actual && S.movs.length && S.seguimiento.ayer !== ayer && !S.movs.some(m => m.fecha === ayer);
    const anotar = actual ? `<form id="f-rapido" class="card anotar-inicio" autocomplete="off">
        <div class="frase"><input name="frase" placeholder="Anota: 3 lucas bodega" aria-label="Anotar un gasto" enterkeyhint="done" autocomplete="off"><button class="btn-anotar">Anotar</button></div>
        <small id="prev-rapido"></small>${chipsRapidos(6)}
        ${faltaAyer ? `<div class="ayer"><span>Ayer no anotaste gastos</span><button type="button" class="link" data-act="anotar-ayer" data-f="${ayer}">Anotar</button><button type="button" class="link gris" data-act="sin-gastos-ayer" data-f="${ayer}">No gasté</button></div>` : ''}
      </form>` : '';

    const antes = actual ? C.sinMarcarAntes(S, mesSel) : { lista: [] };
    const pend = C.porPagar(S, mesSel), n = pend.length + antes.lista.length;
    const montoPend = r.montoPendiente + antes.lista.reduce((t, c) => t + c.monto, 0);
    const filas = antes.lista.map(c => [c, antes.mes]).concat(pend.map(c => [c, mesSel])).slice(0, 4);
    const pagos = `<section class="card">
        <div class="card-cab"><h3>Por pagar</h3><span>${n ? P(montoPend) : ''}</span></div>
        ${n ? filas.map(([c, m]) => filaPago(c, m)).join('')
          : r.cuentas.length ? `<p class="todo-ok">✓ Todo pagado en ${mesMin(mesSel)}</p>`
            : `<p class="vacio">Agrega tu arriendo, tus cuentas y tus cuotas para no olvidar ninguna.</p><button class="secundario" data-act="nuevo-pago">+ Agregar un pago</button>`}
        ${r.cuentas.length ? `<button class="link centro" data-act="ir" data-v="cuentas">${n > 4 ? `Ver los ${n}` : 'Ver mis pagos'}</button>` : ''}
      </section>`;

    const lin = (l, v, cls = '', act = '') => `<${act ? `button ${act}` : 'div'} class="rep-lin ${cls}"><span>${l}</span><b>${v}${act ? ' <i>›</i>' : ''}</b></${act ? 'button' : 'div'}>`;
    const menos = n => (n ? '−' : '') + P(n);
    const tuMes = r.ingresos.total ? `<section class="card reparto">
        <div class="card-cab"><h3>Tu mes en simple</h3></div>
        ${lin(r.ingresos.extras ? 'Sueldo y extras' : 'Sueldo', P(r.ingresos.total), '', 'data-act="ingresos"')}
        ${lin('Pagos fijos y cuotas', menos(r.totalCuentas), '', 'data-act="ir" data-v="cuentas"')}
        ${r.meta ? lin('Ahorro', '−' + P(r.meta), '', 'data-act="ir" data-v="ahorro"') : ''}
        ${lin('Gastos del día a día', menos(r.gastado), '', 'data-act="ir" data-v="movs"')}
        ${lin(neg ? 'Te pasaste' : r.estado === 'pasado' ? 'Te sobró' : 'Te queda', P(Math.abs(r.restante)), 'total ' + (neg ? 'rojo' : ''))}
      </section>` : '';

    return otroMes + hero + anotar + avisoRespaldo() + pagos + tuMes;
  }
  function avisoRespaldo() {
    if (!S.movs.length && !Object.keys(S.pagos).length) return '';
    const u = S.config.ultimoRespaldo, dias = u ? Math.floor((Date.now() - new Date(u)) / 864e5) : null;
    if (dias != null && dias < 30) return '';
    return `<button class="aviso" data-act="ir-aj" data-sec="respaldo">${dias == null ? 'Aún no guardas un respaldo de tus datos' : `Tu último respaldo es de hace ${dias} días`}. <b>Guardar</b></button>`;
  }

  function chipsRapidos(max) {
    const favs = S.favoritos.slice(0, max), sug = C.sugerirRapidos(S).slice(0, Math.max(0, 4 - favs.length));
    if (!favs.length && !sug.length) return '';
    const chip = (x, tipo, i) => { const c = catDe(x.cat); return `<button type="button" class="chip rapido" data-act="rapido" data-tipo="${tipo}" data-i="${i}">
      <span>${esc(c ? c.emoji : '•')}</span>${esc(x.desc)} <b>${P(x.monto)}</b></button>`; };
    return `<div class="rapidos"><div class="chips scroll">${favs.map((x, i) => chip(x, 'fav', i)).join('')}${sug.map((x, i) => chip(x, 'sug', i)).join('')}</div></div>`;
  }
  /** Anota un gasto con fecha de hoy y lo confirma con opción de deshacer. */
  function anotarHoy(x) {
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

  // ================================================================ Pagos
  function vPagos() {
    const seg = segmento('sub-pagos', subPagos, [['mes', 'Este mes'], ['cuotas', 'Mis cuotas']]);
    return seg + (subPagos === 'cuotas' ? vCuotas() : vPagosMes());
  }
  function vPagosMes() {
    const cs = C.cuentasMes(S, mesSel), suma = l => l.reduce((t, c) => t + c.monto, 0);
    const pend = C.porPagar(S, mesSel), pag = cs.filter(c => c.pago).sort((a, b) => b.pago.fecha.localeCompare(a.pago.fecha));
    const antes = mesSel === C.mesActual() ? C.sinMarcarAntes(S, mesSel) : { lista: [] };
    const otros = [
      ...S.fijos.filter(f => f.desde > mesSel).map(f => ['editar-fijo', f, 'desde ' + mesCorto(f.desde)]),
      ...S.deudas.filter(d => d.inicio && d.inicio > mesSel).map(d => ['editar-deuda', d, 'empieza en ' + mesCorto(d.inicio)]),
      ...S.adicionales.filter(a => a.mes > mesSel).sort((a, b) => a.mes.localeCompare(b.mes)).map(a => ['editar-adicional', a, 'solo en ' + mesCorto(a.mes)]),
      ...S.fijos.filter(f => f.hasta && f.hasta < mesSel).map(f => ['editar-fijo', f, 'lo dejaste de pagar en ' + mesCorto(f.hasta)])
    ];
    if (!cs.length && !otros.length) return `<div class="vacio-guia grande"><span>🧾</span><p>Agrega lo que pagas todos los meses y lo que tienes en cuotas. Cada mes aparece solo y lo marcas con un toque.</p>
      <button class="primario" data-act="nuevo-pago">Agregar un pago</button></div>`;
    return `<section class="card resumen">
        <span>${pend.length ? `Te falta pagar en ${mesMin(mesSel)}` : `${C.nombreMes(mesSel, false)}: todo pagado ✓`}</span>
        <b class="grande">${P(pend.length ? suma(pend) : suma(pag))}</b>
        <div class="barra"><i style="width:${pct(suma(pag), suma(cs))}%"></i></div>
        <small>Pagado ${P(suma(pag))} de ${P(suma(cs))}</small></section>
      ${antes.lista.length ? `<section class="card"><div class="card-cab"><h3>Quedó sin marcar en ${mesMin(antes.mes)}</h3><span>${P(suma(antes.lista))}</span></div>${antes.lista.map(c => filaPago(c, antes.mes)).join('')}
        ${antes.lista.length > 1 ? `<button class="link centro" data-act="tic-todos" data-m="${antes.mes}">Ya los pagué todos</button>` : ''}</section>` : ''}
      ${pend.length ? `<section class="card"><div class="card-cab"><h3>Por pagar</h3><span>${pend.length}</span></div>${pend.map(c => filaPago(c, mesSel)).join('')}</section>` : ''}
      <button class="primario" data-act="nuevo-pago">+ Agregar un pago</button>
      ${pag.length ? `<section class="card"><div class="card-cab"><h3>Pagados</h3><span>${pag.length}</span></div>${pag.map(c => filaPago(c, mesSel)).join('')}</section>` : ''}
      <p class="nota">Toca el círculo para marcarlo pagado. Toca el nombre para cambiar el monto o editarlo.</p>
      ${otros.length ? `<details class="card plegado"><summary>Futuros y terminados (${otros.length})</summary>
        ${otros.map(([act, x, det]) => `<button class="fila-cuenta" data-act="${act}" data-id="${x.id}"><div><b>${esc(x.nombre)}</b><small>${det}</small></div><span class="monto">${P(x.monto != null ? x.monto : x.cuota)}</span></button>`).join('')}</details>` : ''}`;
  }
  function vCuotas() {
    const ds = S.deudas.map(d => ({ d, a: C.avanceDeuda(S, d, mesSel) })).sort((x, y) => (x.d.fin || '9999').localeCompare(y.d.fin || '9999'));
    const act = ds.filter(x => !x.a.terminada), term = ds.filter(x => x.a.terminada).reverse();
    if (!ds.length) return `<div class="vacio-guia grande"><span>💳</span><p>Agrega tus compras en cuotas y verás en cuál vas, cuánto te falta y en qué mes terminas.</p>
      <button class="primario" data-act="nuevo-pago" data-tipo="cuota">Agregar cuotas</button></div>`;
    const alMes = act.filter(x => x.a.empezada).reduce((t, x) => t + x.d.cuota, 0), saldo = act.reduce((t, x) => t + (x.a.saldo || 0), 0);
    const sinFin = act.filter(x => !x.d.fin).length, ultimo = act.map(x => x.d.fin).filter(Boolean).sort().pop();
    return `<section class="card resumen"><span>${act.length ? 'Te falta por pagar en cuotas' : 'No tienes cuotas pendientes 🎉'}</span>
        <b class="grande">${P(saldo)}</b>
        ${act.length ? `<small>${P(alMes)} al mes${ultimo && !sinFin ? ` · terminas todo en <b>${mesCorto(ultimo)}</b>` : ''}${sinFin ? ` · sin contar ${plural(sinFin, 'compra')} sin total de cuotas` : ''}</small>` : ''}</section>
      ${act.map(({ d, a }) => `<button class="card cuota" data-act="editar-deuda" data-id="${d.id}">
        <div class="cuota-cab"><b>${esc(d.nombre)}</b><b>${P(d.cuota)}</b></div>
        ${a.total ? `<div class="barra"><i style="width:${pct(a.hechas, a.total)}%"></i></div>` : ''}
        <div class="cuota-pie">${d.fin ? `<span>${a.total ? `${a.hechas} de ${a.total} pagadas` : `quedan ${a.restantes} cuotas`}</span><span>faltan ${P(a.saldo)}</span></div>
          <small>${a.empezada ? '' : 'Empieza en ' + mesCorto(d.inicio) + ' · '}Termina en ${mesCorto(d.fin)}${a.pagadaMes ? ' · la de ' + mesMin(mesSel) + ' ya está pagada ✓' : ''}</small>`
          : '<span class="pend">Toca para decir en qué cuota vas</span></div>'}</button>`).join('')}
      <button class="primario" data-act="nuevo-pago" data-tipo="cuota">+ Agregar cuotas</button>
      ${term.length ? `<details class="card plegado"><summary>Terminadas (${term.length})</summary>${term.map(({ d }) => `<button class="fila-cuenta" data-act="editar-deuda" data-id="${d.id}">
        <div><b>${esc(d.nombre)}</b><small>terminó en ${mesCorto(d.fin)}</small></div><span class="monto">${P(d.cuota)}</span></button>`).join('')}</details>` : ''}`;
  }

  // ================================================================ Gastos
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

  function porDias(movs) {
    const grupos = [], anio = C.hoyISO().slice(0, 4);
    movs.forEach(m => { const g = grupos[grupos.length - 1]; if (g && g.f === m.fecha) g.l.push(m); else grupos.push({ f: m.fecha, l: [m] }); });
    return grupos.map(g => `<section class="card"><div class="card-cab"><h3>${etiquetaDia(g.f)}${g.f.slice(0, 4) !== anio ? ' ' + g.f.slice(0, 4) : ''}</h3><span>${P(g.l.reduce((t, m) => t + m.monto, 0))}</span></div>
      ${g.l.map(filaMov).join('')}</section>`).join('');
  }
  function vMovs() {
    return `<input id="buscar" class="buscar" type="search" placeholder="Buscar en todos los meses" aria-label="Buscar gastos" value="${esc(busca)}" autocomplete="off" enterkeyhint="search">
      <div id="gastos">${gastosHtml()}</div>`;
  }
  function gastosHtml() {
    if (busca.trim()) {
      const r = C.buscarMovs(S, { q: busca });
      if (!r.n) return '<p class="vacio grande">No encontré gastos con eso.</p>';
      return `<div class="resumen-lin"><span>${plural(r.n, 'gasto')}${r.meses > 1 ? ` · ${P(r.porMes)} al mes` : ''}</span><b>${P(r.total)}</b></div>${porDias(r.lista.slice(0, 150))}
        ${r.n > 150 ? `<p class="nota">Se muestran los 150 más recientes de ${r.n}.</p>` : ''}`;
    }
    const r = C.resumenMes(S, mesSel), a = C.analisisMes(S, mesSel);
    if (!a.n && !a.totalPrev) return `<div class="vacio-guia grande"><span>📝</span><p>No hay gastos en ${mesMin(mesSel)}.<br>Anota hasta lo más chico: así ves en qué se va la plata.</p><button class="primario" data-act="nuevo">Anotar un gasto</button></div>`;
    const dif = a.total - a.totalPrev, mesPrev = mesMin(C.sumarMeses(mesSel, -1));
    const comparar = a.totalPrev && r.estado === 'pasado' ? `${P(Math.abs(dif))} ${dif > 0 ? 'más' : 'menos'} que en ${mesPrev}` : a.totalPrev ? `En ${mesPrev} gastaste ${P(a.totalPrev)}` : plural(a.n, 'gasto');
    return `<section class="card resumen"><span>Gastado en ${mesMin(mesSel)}</span><b class="grande">${P(a.total)}</b>
        ${r.disponible > 0 ? `<div class="barra ${a.total > r.disponible ? 'llena' : a.total > r.disponible * .85 ? 'casi' : ''}"><i style="width:${Math.min(100, pct(a.total, r.disponible))}%"></i></div>` : ''}
        ${r.disponible > 0 ? `<small>de ${P(r.disponible)} que tienes para el mes</small>` : ''}<small>${comparar}</small></section>
      ${segmento('sub-gastos', subGastos, [['lista', 'Por día'], ['categorias', 'Por categoría']])}
      ${subGastos === 'categorias' ? categoriasHtml(a) : listaHtml()}`;
  }
  function listaHtml() {
    let movs = C.movsMes(S, mesSel);
    const c = filtroCat && catDe(filtroCat);
    if (c) movs = movs.filter(m => m.cat === filtroCat);
    return `${c ? `<div class="resumen-lin"><button class="chip sel" data-act="filtro" data-id="">${esc(c.emoji)} ${esc(c.nombre)} ✕</button><b>${P(movs.reduce((t, m) => t + m.monto, 0))}</b></div>` : ''}
      ${porDias(movs) || `<p class="vacio grande">Nada ${c ? 'en esta categoría' : 'anotado'} en ${mesMin(mesSel)}.</p>`}`;
  }
  function categoriasHtml(a) {
    const vistas = a.porCat.slice();
    S.categorias.filter(c => c.tope && !vistas.some(x => x.cat === c)).forEach(c => vistas.push({ cat: c, gastado: 0, prev: 0, n: 0, tope: c.tope }));
    const max = Math.max(1, ...vistas.map(x => x.gastado));
    const h = a.historial.map(x => ({ mes: x.mes, v: x.variable })), maxH = Math.max(1, ...h.map(x => x.v));
    return `<section class="card">${vistas.map(x => {
        const paso = x.tope && x.gastado > x.tope;
        return `<button class="fila-cat" data-act="ver-cat" data-id="${x.cat.id}"><span class="emo">${esc(x.cat.emoji)}</span>
        <div class="cat-info"><div class="cat-lin"><span>${esc(x.cat.nombre)}</span><span>${P(x.gastado)}</span></div>
          <div class="barra fina ${paso ? 'llena' : x.tope && x.gastado > x.tope * .85 ? 'casi' : ''}"><i style="width:${x.tope ? Math.min(100, pct(x.gastado, x.tope)) : pct(x.gastado, max)}%"></i></div>
          <small class="${paso ? 'rojo' : ''}">${paso ? `${P(x.gastado - x.tope)} sobre tu límite de ${P(x.tope)}` : x.tope ? `quedan ${P(x.tope - x.gastado)} de ${P(x.tope)}` : 'sin límite'}</small></div></button>`; }).join('')}
        <button class="link centro" data-act="ir-aj" data-sec="categorias">Cambiar límites</button></section>
      ${h.filter(x => x.v).length > 1 ? `<section class="card"><div class="card-cab"><h3>Últimos 6 meses</h3></div>
        <div class="graf">${h.map(x => `<button class="col ${x.mes === mesSel ? 'sel' : ''}" data-act="ir-mes" data-m="${x.mes}" aria-label="${C.nombreMes(x.mes)}: ${P(x.v)}">
          <small>${oculto || !x.v ? '' : Math.round(x.v / 1000) + 'k'}</small><i style="height:${x.v / maxH * 78}%"></i><span>${MESES_C[Number(x.mes.slice(5)) - 1]}</span></button>`).join('')}</div></section>` : ''}`;
  }

  // ================================================================ Ahorro y sueldos (se entra desde Más o desde el Inicio)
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
    <details class="card plegado"><summary>Mes a mes</summary>
      ${a.filas.map(f => `<div class="fila-cuenta ${f.apartado != null && f.apartado >= f.meta ? 'pagada' : ''}">
        <span class="check">${f.apartado != null && f.apartado >= f.meta ? '✓' : ''}</span>
        <div><b>${C.nombreMes(f.mes)}</b><small>meta ${P(f.meta)}</small></div>
        <span class="monto">${f.apartado == null ? '<small>sin aportes</small>' : P(f.apartado)}</span></div>`).join('')}
    </details>
    <section class="card"><label class="campo switch"><span>Cuando termino unas cuotas, sumar ese monto al ahorro</span>
      <input type="checkbox" data-cfg="sumarCuotas" ${S.config.sumarCuotas ? 'checked' : ''}></label></section>`;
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
    <p class="nota">El sueldo registrado de un mes reemplaza a tu sueldo habitual en los cálculos de ese mes.</p>`;
  }

  function chipsPct(form, ingreso) {
    if (!ingreso) return '';
    return `<div class="chips sug pct">${[5, 10, 15, 20].map(p => `<button type="button" class="chip" data-act="pct-aporte" data-f="${form}" data-m="${Math.round(ingreso * p / 100 / 1000) * 1000}">${p}% · ${P(Math.round(ingreso * p / 100 / 1000) * 1000)}</button>`).join('')}</div>`;
  }


  // ================================================================ Más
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
    ['tu', '👤', 'Tu sueldo'], ['categorias', '🏷️', 'Límites por categoría'], ['rapidos', '⭐', 'Gastos rápidos'],
    ['privacidad', '🔒', 'Privacidad y bloqueo'], ['respaldo', '💾', 'Respaldo']
  ];
  function vAjustes() {
    const c = S.config, r = C.resumenMes(S, C.mesActual()), bl = leerBloqueo();
    const u = c.ultimoRespaldo ? new Date(c.ultimoRespaldo) : null;
    const num = (k, lbl, ayuda = '') => `<label class="campo"><span>${lbl}</span>
      <input class="in-monto" data-cfg="${k}" inputmode="numeric" value="${PV(c[k])}">${ayuda ? `<small>${ayuda}</small>` : ''}</label>`;
    const fila = (attrs, ico, tit, det, cls = '') => `<button class="fila-aj" ${attrs}><span class="aj-ico">${ico}</span><div><b>${tit}</b><small class="${cls}">${esc(det)}</small></div><i>›</i></button>`;
    const grupos = {
      tu: () => `<section class="card">
        <label class="campo"><span>Tu nombre</span><input data-cfg="nombre" data-tipo="txt" value="${esc(c.nombre)}" placeholder="Tu nombre" autocomplete="name"></label>
        ${num('sueldo', 'Sueldo líquido mensual', 'Si un mes te llega distinto, tócalo en el Inicio, en «Tu mes en simple».')}
        <div class="fila2">${num('quincena', 'Adelanto de quincena')}
          <label class="campo"><span>Día del adelanto</span><input data-cfg="diaQuincena" data-tipo="n" inputmode="numeric" value="${c.diaQuincena}"></label></div>
        <p class="nota izq">El adelanto es parte del mismo sueldo: no se suma ni se resta.</p>
        <button class="primario" data-act="guardar-ajustes">Guardar</button>
      </section>${fila('data-act="ver-sueldos"', '📋', 'Historial de sueldos', 'Lo que recibiste cada mes')}`,
      categorias: () => `<section class="card">
        <p class="nota izq">Tienes ${P(r.disponible)} al mes para el día a día. ${r.totalTopes > r.disponible ? '<b class="rojo">Tus límites suman más que eso.</b>' : `Quedan ${P(r.disponible - r.totalTopes)} sin asignar.`}</p>
        ${S.categorias.map(k => `<button class="fila-cuenta" data-act="editar-cat" data-id="${k.id}">
          <span class="emo">${esc(k.emoji)}</span><div><b>${esc(k.nombre)}</b></div>
          <span class="monto">${k.tope ? P(k.tope) : '<small>sin límite</small>'}</span></button>`).join('')}
        <button class="link" data-act="nueva-cat">+ Nueva categoría</button>
        <button class="link" data-act="repartir">Repartir límites automáticamente</button></section>`,
      rapidos: () => `<section class="card">
        ${S.favoritos.map((f, i) => { const k = catDe(f.cat); return `<div class="fila-cuenta"><span class="emo">${esc(k ? k.emoji : '•')}</span>
          <div><b>${esc(f.desc)}</b><small>${esc(k ? k.nombre : '')}</small></div><span class="monto">${P(f.monto)}</span>
          ${i ? `<button class="btn-chico gris" data-act="subir-fav" data-id="${f.id}" aria-label="Subir">↑</button>` : ''}
          <button class="btn-chico gris" data-act="borrar-fav" data-id="${f.id}" aria-label="Quitar">✕</button></div>`; }).join('')
          || '<p class="vacio">Aún no tienes. Al anotar algo que repites (almuerzo, Bip!, café), abre «Más opciones» y marca «Guardar como gasto rápido».</p>'}
        <p class="nota izq">Aparecen bajo el campo de anotar: un toque y listo.</p></section>`,
      privacidad: () => tarjetaPrivacidad(),
      respaldo: () => `<section class="card">
        <p class="nota izq">Tus datos viven solo en este teléfono. Si borras la app o cambias de iPhone, se pierden. Guarda un respaldo en iCloud Drive u OneDrive cada mes.
          <br><b>${u ? 'Último respaldo: ' + u.toLocaleDateString('es-CL') : 'Todavía no guardas ninguno.'}</b></p>
        <button class="primario" data-act="respaldar">Guardar respaldo</button>
        <button class="secundario" data-act="importar">Restaurar un respaldo</button>
        <button class="secundario" data-act="csv">Exportar gastos para Excel</button>
        <input type="file" id="archivo" accept=".json,application/json" hidden></section>
        <button class="peligro" data-act="borrar-todo">Borrar todos los datos</button>`
    };
    if (grupos[secAj]) return grupos[secAj]();
    const det = {
      tu: c.sueldo ? P(c.sueldo) + ' al mes' : 'Falta tu sueldo',
      categorias: r.totalTopes ? P(r.totalTopes) + ' en límites' : 'Cuánto te permites en cada cosa',
      rapidos: S.favoritos.length ? plural(S.favoritos.length, 'guardado') : 'Lo que compras seguido, de un toque',
      privacidad: bl ? 'PIN activo' + (bl.cred ? ' y Face ID' : '') : 'Sin PIN',
      respaldo: u ? 'Último: ' + u.toLocaleDateString('es-CL') : 'Todavía no guardas ninguno'
    };
    const filas = GRUPOS_AJ.map(([k, ico, tit]) => fila(`data-act="ir-aj" data-sec="${k}"`, ico, tit, det[k], k === 'respaldo' && !u ? 'pend' : ''));
    const total = S.metas.reduce((t, m) => t + C.saldoMeta(S, m), 0);
    filas.splice(1, 0, fila('data-act="ir" data-v="ahorro"', '🐷', 'Ahorro', S.metas.length ? `Llevas ${P(total)}` : 'Crea una meta cuando quieras partir'));
    return `<div class="aj-lista">${filas.join('')}</div>
      <p class="nota">Versión ${VERSION_APP} · <button class="link-lin" data-act="buscar-actualizacion">Buscar actualización</button></p>`;
  }

  // ================================================================ hojas (formularios)
  function hojaGasto(m, previo) {
    const nuevo = !m;
    m = m || Object.assign({ fecha: fechaDefault(), cat: '', desc: '', monto: 0, medio: localStorage.getItem(CLAVE + '.medio') || 'Débito', nota: '' }, previo || {});
    const esFav = !nuevo && S.favoritos.some(f => C.normal(f.desc) === C.normal(m.desc) && f.cat === m.cat && f.monto === m.monto);
    const abierto = !nuevo || m.fecha !== C.hoyISO();
    abrirHoja(nuevo ? 'Nuevo gasto' : 'Editar gasto', `<form id="f-gasto" data-id="${m.id || ''}">
      <div class="monto-grande">${campoMonto('monto', m.monto)}</div>
      ${nuevo && !previo ? chipsRapidos(12) : ''}
      <input name="desc" placeholder="¿En qué? (opcional)" value="${esc(m.desc)}" autocomplete="off" enterkeyhint="done">
      <div class="chips grilla">${S.categorias.map(c => `<button type="button" class="chip ${m.cat === c.id ? 'sel' : ''}" data-act="elegir" data-campo="cat" data-id="${c.id}">
        <span>${esc(c.emoji)}</span>${esc(c.nombre)}</button>`).join('')}</div>
      <input type="hidden" name="cat" value="${m.cat}">
      <details class="detalle" ${abierto ? 'open' : ''}><summary>${abierto ? 'Fecha y medio de pago' : `Hoy · ${esc(m.medio)} · Más opciones`}</summary>
        <div class="fila2"><input type="date" name="fecha" value="${m.fecha}" aria-label="Fecha">
          <select name="medio" aria-label="Medio de pago">${C.MEDIOS.map(x => `<option ${x === m.medio ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        <input name="nota" placeholder="Nota (opcional)" value="${esc(m.nota || '')}" autocomplete="off">
        ${nuevo ? '<label class="campo switch"><span>Guardar como gasto rápido</span><input type="checkbox" name="fav"></label>' : ''}</details>
      <button class="primario">${nuevo ? 'Guardar gasto' : 'Guardar cambios'}</button>
      ${nuevo ? '' : `<button type="button" class="secundario" data-act="duplicar-mov" data-id="${m.id}">Anotar otro igual hoy</button>
        ${esFav ? '' : `<button type="button" class="link centro" data-act="fav-de-mov" data-id="${m.id}">Guardar como gasto rápido</button>`}
        <button type="button" class="peligro" data-act="borrar-mov" data-id="${m.id}">Eliminar gasto</button>`}
    </form>`, nuevo ? (previo && previo.monto ? '[name=desc]' : '[name=monto]') : null);
  }

  const fechaPago = (mes, dia) => mes === C.mesActual() ? C.hoyISO() : mes + '-' + String(Math.min(dia || 1, C.diasDelMes(mes))).padStart(2, '0');
  function hojaCuenta(key, mes) {
    const c = C.cuentasMes(S, mes).find(x => x.key === key);
    if (!c) return;
    const editar = { fijo: 'editar-fijo', cuota: 'editar-deuda', adicional: 'editar-adicional' }[c.clase];
    const det = [c.esCuota ? textoCuota(c.ref, mes) : '', textoVence(c, mes)].filter(Boolean).join(' · ');
    const hist = C.historialPago(S, key).filter(h => h.mes !== mes);
    abrirHoja(c.nombre, `<form id="f-pago" data-k="${key}" data-m="${mes}">
      ${det ? `<p class="nota izq">${det}</p>` : ''}
      <label class="campo"><span>${c.pago ? 'Pagaste' : '¿Cuánto pagaste?'}</span>${campoMonto('monto', c.monto)}</label>
      <label class="campo"><span>Fecha</span><input type="date" name="fecha" value="${c.pago ? c.pago.fecha : fechaPago(mes, c.dia)}"></label>
      <button class="primario">${c.pago ? 'Guardar cambios' : 'Marcar pagado'}</button>
      ${c.pago ? `<button type="button" class="secundario" data-act="tic" data-k="${key}" data-m="${mes}">No está pagado</button>` : ''}
      <button type="button" class="link centro" data-act="${editar}" data-id="${c.ref.id}">${c.clase === 'fijo' ? 'Editar o dejar de pagarlo' : c.esCuota ? 'Editar las cuotas' : 'Editar'}</button>
    </form>
    ${hist.length ? `<h3 class="sub">Meses anteriores</h3>${hist.map(h => `<div class="rep-lin"><span>${C.nombreMes(h.mes)}</span><b>${P(h.monto)}</b></div>`).join('')}` : ''}`);
  }

  const CLASES = [['fijo', 'Todos los meses'], ['cuota', 'En cuotas'], ['adicional', 'Una vez']];
  /** Un solo formulario para crear o editar cualquier pago: fijo, en cuotas o de una vez. */
  function hojaDef(clase, x) {
    const nuevo = !x, base = nuevo ? mesSel : C.mesActual();
    x = x || {};
    const a = !nuevo && clase === 'cuota' ? C.estadoDeuda(x, base) : null;
    const conNum = a && a.total && !a.terminada && x.inicio <= base;
    const cancelado = clase === 'fijo' && x.hasta && x.hasta < mesSel;
    abrirHoja(nuevo ? 'Agregar un pago' : 'Editar ' + x.nombre, `<form id="f-def" data-id="${x.id || ''}" data-base="${base}" data-clase="${clase}">
      ${nuevo ? `<div class="segmento n3">${CLASES.map(([k, l]) => `<button type="button" class="${k === clase ? 'sel' : ''}" data-act="clase-pago" data-v="${k}">${l}</button>`).join('')}</div>` : ''}
      <label class="campo"><span>¿Qué es?</span><input name="nombre" value="${esc(x.nombre || '')}" placeholder="Ej.: Luz, iPhone, regalo" autocomplete="off"></label>
      <div class="fila2">
        <label class="campo"><span class="de-cuota">Valor de cada cuota</span><span class="no-cuota">Monto</span>${campoMonto('monto', x.monto || x.cuota || 0)}</label>
        <label class="campo no-adic"><span>Vence el día</span><input name="dia" inputmode="numeric" value="${x.dia || ''}" placeholder="Ej.: 5"></label>
        <label class="campo de-adic"><span>Mes</span><input type="month" name="mes" value="${x.mes || mesSel}"></label>
      </div>
      <div class="de-cuota">${camposCuota(conNum ? a.pagadas + 1 : '', conNum ? a.total : '', base)}</div>
      ${!nuevo && clase === 'cuota' && !conNum && x.fin ? `<p class="nota izq">Hoy: ${textoCuota(x, base)}. Si dejas las cuotas vacías, no cambia.</p>` : ''}
      <button class="primario">${nuevo ? 'Agregar' : 'Guardar cambios'}</button>
      ${nuevo ? '' : clase === 'fijo' ? (cancelado
        ? `<button type="button" class="secundario" data-act="reactivar-fijo" data-id="${x.id}">Volver a pagarlo</button>`
        : `<button type="button" class="secundario" data-act="quitar-fijo" data-id="${x.id}">Ya no lo pago desde ${mesMin(mesSel)}</button>`) : ''}
      ${nuevo ? '' : `<button type="button" class="peligro" data-act="eliminar-pago" data-clase="${clase}" data-id="${x.id}">Eliminar con todo su historial</button>`}
    </form>`, nuevo ? '[name=nombre]' : null);
    prevCuota($('#f-def'));
  }
  /** «Termina en sep 2027 · te faltan 10 cuotas: $500.000» mientras se escribe. */
  function prevCuota(f) {
    const el = f && f.querySelector('#prev-cuota'); if (!el) return;
    const base = f.dataset.base || C.mesActual(), q = leerCuotas(f, base), monto = C.parseMonto(f.elements.monto.value);
    if (!q || typeof q === 'string') { el.textContent = q && f.elements.total.value ? q : ''; return; }
    const n = C.mesesEntre(base, q.fin);
    el.innerHTML = `Termina en <b>${mesCorto(q.fin)}</b> · contando ${mesMin(base)} te ${n === 1 ? 'queda 1 cuota' : `quedan ${n} cuotas`}${monto > 0 ? `: <b>${P(n * monto)}</b>` : ''}`;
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
      <label class="campo"><span>Límite mensual</span>${campoMonto('tope', c.tope)}<small>Cuánto te permites gastar en esto al mes. Déjalo en 0 si no quieres límite.</small></label>
      <button class="primario">${nuevo ? 'Agregar' : 'Guardar cambios'}</button>
      ${nuevo ? '' : usos ? `<p class="nota">Tiene ${plural(usos, 'gasto')} anotado${usos === 1 ? '' : 's'}: no se puede eliminar, pero puedes renombrarla.</p>`
        : `<button type="button" class="peligro" data-act="borrar-cat" data-id="${c.id}">Eliminar categoría</button>`}
    </form>`, nuevo ? '[name=nombre]' : null);
  }


  // ================================================================ formularios
  function enviar(form) {
    const v = n => (form.elements[n] ? String(form.elements[n].value).trim() : '');
    const id = form.dataset.id;
    switch (form.id) {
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
      case 'f-rapido': {
        const txt = v('frase');
        if (!txt) return hojaGasto();
        const r = C.interpretarFrase(S, txt), medio = r.medio || localStorage.getItem(CLAVE + '.medio') || 'Débito';
        if (!(r.monto > 0) || !r.cat)            // falta algo: abrir el formulario con lo que se entendió
          return hojaGasto(null, { monto: r.monto > 0 ? r.monto : 0, desc: r.desc, cat: r.cat || '', medio });
        anotarHoy({ cat: r.cat, desc: r.desc || catDe(r.cat).nombre, monto: r.monto, medio });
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
        const monto = leerMonto(form, 'monto'), mes = form.dataset.m;
        if (!(monto >= 0)) return toast('Revisa el monto');
        cerrarHoja();
        cambiar(() => { (S.pagos[mes] = S.pagos[mes] || {})[form.dataset.k] = { fecha: v('fecha') || C.hoyISO(), monto }; }, { msg: 'Pagado ✓' });
        break;
      }
      case 'a-fijo': case 'a-deuda': case 'f-def': {
        const clase = form.id === 'a-fijo' ? 'fijo' : form.id === 'a-deuda' ? 'cuota' : form.dataset.clase;
        const monto = leerMonto(form, 'monto'), nombre = v('nombre'), base = form.dataset.base || C.mesActual();
        if (!nombre) return toast('Escribe qué es');
        if (!(monto > 0)) return toast('Escribe el monto');
        const q = clase === 'cuota' ? leerCuotas(form, base) : null;
        if (typeof q === 'string') return toast(q);
        const dia = leerDia(v('dia')), nuevoId = { id: C.nuevoId() };
        if (form.id === 'f-def') cerrarHoja();
        cambiar(() => {
          if (clase === 'fijo') {
            if (id) Object.assign(S.fijos.find(f => f.id === id), { nombre, monto, dia });
            else S.fijos.push(Object.assign(nuevoId, { nombre, monto, dia, tipo: v('tipo') || 'Otros fijos', desde: base, hasta: null }));
          } else if (clase === 'cuota') {
            const datos = Object.assign({ nombre, cuota: monto, dia }, q || {});
            const d = id && S.deudas.find(z => z.id === id);
            if (d) {
              if (!d.creado && d.inicio && datos.inicio < d.inicio) d.creado = d.inicio;      // no reclamar meses anteriores a cuando se anotó
              Object.assign(d, datos);
            } else S.deudas.push(Object.assign(nuevoId, { inicio: base, fin: null, creado: base }, datos));
          } else {
            const datos = { nombre, monto, mes: v('mes') || mesSel };
            if (id) {
              const a = S.adicionales.find(z => z.id === id), k = 'a:' + id;
              if (a.mes !== datos.mes && (S.pagos[a.mes] || {})[k]) {      // si cambia de mes, su pago se va con él
                (S.pagos[datos.mes] = S.pagos[datos.mes] || {})[k] = S.pagos[a.mes][k]; delete S.pagos[a.mes][k];
              }
              Object.assign(a, datos);
            } else S.adicionales.push(Object.assign(nuevoId, { nota: '' }, datos));
          }
        }, { msg: id ? 'Cambios guardados' : nombre + ' agregado ✓' });
        if (form.id !== 'f-def') enfocar(`#${form.id} [name=nombre]`);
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
    ir: b => { filtroCat = ''; irA(b.dataset.v); },
    'ir-mes': b => { mesSel = b.dataset.m; render(); },
    mes: b => { mesSel = C.sumarMeses(mesSel, Number(b.dataset.d)); render(); },
    'mes-hoy': () => { mesSel = C.mesActual(); render(); },
    nuevo: () => hojaGasto(),
    'ir-aj': b => { cerrarHoja(); irA('ajustes', b.dataset.sec || ''); },
    'anotar-ayer': b => hojaGasto(null, { fecha: b.dataset.f }),
    'sin-gastos-ayer': b => cambiar(() => { S.seguimiento.ayer = b.dataset.f; }, { msg: '¡Bien! Un día sin gastos' }),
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
      if (b.dataset.campo === 'cat') f.dataset.catMano = '1';
      f.querySelectorAll(`[data-campo="${b.dataset.campo}"]`).forEach(x => x.classList.toggle('sel', x === b));
    },
    filtro: b => { filtroCat = b.dataset.id; render(); },
    'ver-cat': b => { filtroCat = b.dataset.id; subGastos = 'lista'; render(); window.scrollTo(0, 0); },
    'sub-pagos': b => { subPagos = b.dataset.v; render(); },
    'sub-gastos': b => { subGastos = b.dataset.v; filtroCat = ''; render(); },
    // pagos
    tic: b => {
      const { k, m } = b.dataset, c = C.cuentasMes(S, m).find(x => x.key === k); if (!c) return;
      cerrarHoja();
      if (c.pago) return cambiar(() => { delete S.pagos[m][k]; }, { conDeshacer: true, msg: c.nombre + ': por pagar' });
      cambiar(() => { (S.pagos[m] = S.pagos[m] || {})[k] = { fecha: fechaPago(m, c.dia), monto: c.plan }; }, { conDeshacer: true });
      const a = c.esCuota && C.avanceDeuda(S, c.ref, m), fin = a && a.restantes === 0;
      toast(fin ? `🎉 Terminaste de pagar ${c.nombre}` : `${c.nombre} pagado ✓` + (a && a.restantes ? ` · ${a.restantes === 1 ? 'queda 1' : 'quedan ' + a.restantes}` : ''), true);
      try { navigator.vibrate && navigator.vibrate(12); } catch (e) { /* sin vibración */ }
    },
    'tic-todos': b => cambiar(() => {
      const m = b.dataset.m;
      C.sinMarcarAntes(S, C.sumarMeses(m, 1)).lista.forEach(c => { S.pagos[m][c.key] = { fecha: fechaPago(m, c.dia), monto: c.plan }; });
    }, { conDeshacer: true, msg: 'Todo pagado en ' + mesMin(b.dataset.m) + ' ✓' }),
    cuenta: b => hojaCuenta(b.dataset.k, b.dataset.m),
    'nuevo-pago': b => hojaDef(b.dataset.tipo || 'fijo'),
    'clase-pago': b => {
      const f = b.closest('form'); f.dataset.clase = b.dataset.v;
      f.querySelectorAll('[data-act=clase-pago]').forEach(x => x.classList.toggle('sel', x === b));
    },
    'editar-fijo': b => hojaDef('fijo', S.fijos.find(f => f.id === b.dataset.id)),
    'editar-deuda': b => hojaDef('cuota', S.deudas.find(d => d.id === b.dataset.id)),
    'editar-adicional': b => hojaDef('adicional', S.adicionales.find(a => a.id === b.dataset.id)),
    'quitar-fijo': b => {
      const f = S.fijos.find(x => x.id === b.dataset.id);
      cerrarHoja();
      cambiar(() => quitarFijo(f, mesSel), { conDeshacer: true, msg: `${f.nombre}: ya no se cobra desde ${mesMin(mesSel)}` });
    },
    'reactivar-fijo': b => { cerrarHoja(); cambiar(() => { S.fijos.find(x => x.id === b.dataset.id).hasta = null; }, { msg: 'Activo otra vez' }); },
    'eliminar-pago': b => {
      const { clase, id } = b.dataset;
      cerrarHoja();
      cambiar(() => {
        if (clase === 'fijo') eliminarFijo(S.fijos.find(f => f.id === id));
        else if (clase === 'cuota') eliminarDeuda(id);
        else eliminarAdicional(id);
      }, { conDeshacer: true, msg: 'Eliminado' });
    },
    // sueldo y ahorro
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
    'pct-aporte': b => { const f = $('#' + b.dataset.f); if (f) { f.elements.aporte.value = PV(Number(b.dataset.m)); f.elements.aporte.focus(); } },
    'editar-aporte': b => hojaAporte({ aporte: S.aportes.find(a => a.id === b.dataset.id) }),
    'borrar-aporte': b => { cerrarHoja(); cambiar(() => { S.aportes = S.aportes.filter(a => a.id !== b.dataset.id); }, { conDeshacer: true, msg: 'Movimiento eliminado' }); },
    'ver-sueldos': () => { cerrarHoja(); irA('sueldos'); },
    'registrar-sueldo': b => { mesSel = b.dataset.m || C.mesActual(); hojaIngresos(); },
    'borrar-sueldo': () => { cerrarHoja(); cambiar(() => { delete S.sueldos[mesSel]; }, { conDeshacer: true, msg: 'Registro de sueldo borrado' }); },
    // categorías y gastos rápidos
    'editar-cat': b => hojaCategoria(catDe(b.dataset.id)),
    'nueva-cat': () => hojaCategoria(),
    'borrar-cat': b => {
      cerrarHoja();
      cambiar(() => { S.categorias = S.categorias.filter(c => c.id !== b.dataset.id); }, { conDeshacer: true, msg: 'Categoría eliminada' });
    },
    repartir: () => cambiar(repartirTopes, { conDeshacer: true, msg: 'Límites repartidos según lo disponible' }),
    rapido: b => {
      const x = (b.dataset.tipo === 'fav' ? S.favoritos : C.sugerirRapidos(S))[Number(b.dataset.i)]; if (x) anotarHoy(x);
    },
    'fav-de-mov': b => {
      const m = S.movs.find(x => x.id === b.dataset.id);
      cerrarHoja();
      cambiar(() => S.favoritos.push({ id: C.nuevoId(), desc: m.desc || catDe(m.cat).nombre, cat: m.cat, monto: m.monto, medio: m.medio }), { msg: 'Guardado como gasto rápido ✓' });
    },
    'borrar-fav': b => cambiar(() => { S.favoritos = S.favoritos.filter(f => f.id !== b.dataset.id); }, { conDeshacer: true, msg: 'Quitado de gastos rápidos' }),
    'subir-fav': b => cambiar(() => {
      const i = S.favoritos.findIndex(f => f.id === b.dataset.id);
      if (i > 0) S.favoritos.splice(i - 1, 0, S.favoritos.splice(i, 1)[0]);
    }),
    // más
    'guardar-ajustes': () => { render(); toast('Guardado ✓'); },
    'buscar-actualizacion': () => buscarActualizacion(),
    ocultar: () => { oculto = !oculto; localStorage.setItem('gastos-app.v1.oculto', oculto ? '1' : '0'); render(); toast(oculto ? 'Montos ocultos 🙈' : 'Montos visibles 👁️'); },
    pin: b => teclaPin(b.dataset.d),
    'pin-borrar': () => { pinTecleado = pinTecleado.slice(0, -1); pintarPuntos(); },
    faceid: () => usarFaceId(),
    'cambiar-pin': () => hojaPin(),
    'activar-faceid': () => { if (!leerBloqueo()) return hojaPin(true); cerrarHoja(); activarFaceId(); },
    'olvide-pin': () => {
      const bl = leerBloqueo();
      const m = $('#candado .cand-msg');
      if (bl && bl.cred) { m.textContent = 'Desbloquea con Face ID y cambia el PIN en Más → Privacidad.'; return; }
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
    // asistente
    empezar: () => { S = C.estadoVacio(); guardar(); paso = 0; vista = 'asistente'; render(); },
    asis: b => { paso = Math.max(0, Math.min(PASOS - 1, paso + Number(b.dataset.d))); render(); window.scrollTo(0, 0); },
    'asis-fin': () => { S.config.configurado = true; guardar(); irA('inicio'); toast('¡Listo! Toca + para anotar un gasto'); },
    'a-sug-fijo': b => { const f = $('#a-fijo'); f.elements.nombre.value = b.dataset.n; f.elements.tipo.value = b.dataset.x; f.elements.monto.focus(); },
    'a-sug-deuda': b => { const f = $('#a-deuda'); f.elements.nombre.value = b.dataset.n; f.elements.monto.focus(); },
    'a-quitar': b => cambiar(() => {
      if (b.dataset.tipo === 'fijo') quitarFijo(S.fijos.find(f => f.id === b.dataset.id), C.mesActual());
      else eliminarDeuda(b.dataset.id);
    }, { conDeshacer: true, msg: 'Quitado' }),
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
  document.addEventListener('input', e => {
    const t = e.target, f = t.form;
    if (t.id === 'buscar') { busca = t.value; $('#gastos').innerHTML = gastosHtml(); return; }
    if (!f) return;
    if (f.id === 'f-sueldo') {
      const tot = (C.parseMonto(f.elements.pago.value) || 0) + (f.elements.qmonto ? C.parseMonto(f.elements.qmonto.value) || 0 : 0);
      const el = $('#total-sueldo'); if (el) el.textContent = P(tot);
    } else if (f.id === 'f-rapido') {
      const r = C.interpretarFrase(S, t.value), c = r.cat && catDe(r.cat);
      $('#prev-rapido').innerHTML = !t.value.trim() ? '' : `${r.monto ? '<b>' + P(r.monto) + '</b>' : '<span class="pend">¿cuánto?</span>'} · ${c ? esc(c.emoji + ' ' + c.nombre) : 'elegirás la categoría'}`;
    } else if (f.id === 'f-gasto' && t.name === 'desc' && !f.dataset.catMano && !f.dataset.id) {     // la categoría se adivina por lo que escribes
      const cat = C.interpretarFrase(S, t.value).cat || '';
      f.elements.cat.value = cat;
      f.querySelectorAll('[data-campo=cat]').forEach(x => x.classList.toggle('sel', x.dataset.id === cat));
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
  document.addEventListener('input', e => { if (e.target.form && e.target.form.elements.total) prevCuota(e.target.form); });
  document.addEventListener('visibilitychange', () => {
    const bl = leerBloqueo();
    if (document.visibilityState === 'hidden') {
      ocultaDesde = Date.now();
      if (bl || oculto) document.body.classList.add('velo');     // que no se vea en el selector de apps
      return;
    }
    if (ocultaDesde && Date.now() - ocultaDesde > 30 * 60000) mesSel = C.mesActual();
    if (bl && S && !bloqueado && Date.now() - ocultaDesde >= (bl.minutos || 0) * 60000) return bloquear();
    if (!bloqueado) document.body.classList.remove('velo');
    // al volver a la app otro día, que el mes y "hoy" se pongan al día (sin pisar algo a medio escribir)
    const a = document.activeElement, escribiendo = a && /^(INPUT|SELECT)$/.test(a.tagName) && a.value;
    if (S && !bloqueado && !escribiendo && !$('#hoja').classList.contains('ver') && vista !== 'asistente') render();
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
    <button data-act="ir" data-v="cuentas">${ico('cuentas')}<span>Pagos</span></button>
    <button class="mas" data-act="nuevo" aria-label="Anotar gasto">${ico('mas')}</button>
    <button data-act="ir" data-v="movs">${ico('movs')}<span>Gastos</span></button>
    <button data-act="ir" data-v="ajustes">${ico('menu')}<span>Más</span></button>`;
  render();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost'))
    registrarActualizaciones();
  if (S && leerBloqueo()) bloquear();
  else if (location.hash === '#nuevo' && S && vista !== 'asistente') hojaGasto();
})();
