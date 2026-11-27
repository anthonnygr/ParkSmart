/**
 * ParkSmart — Lógica Principal do Frontend
 * 
 * Gerencia o estado das vagas, reservas, estatísticas,
 * gráficos e sincronização com o módulo de hardware/Arduino.
 */

const $ = s => document.querySelector(s);
const pad = n => 'V' + String(n).padStart(2, '0');

const TOTAL_SPOTS = 6;
const TYPE = { 1: 'PcD', 2: 'PcD', 6: 'EV' };
const NAME = { free: 'Livre', busy: 'Ocupada', res: 'Reservada' };
const TAG_HTML = {
  PcD: '<span class="tag tag-pcd" title="Vaga PcD">♿</span>',
  EV: '<span class="tag tag-ev" title="Vaga para carro elétrico">⚡</span>'
};
// Carro visto de cima (SVG) usado nas vagas ocupadas
const CAR_SVG = '<svg class="car" viewBox="0 0 40 72" aria-hidden="true"><rect x="3" y="2" width="34" height="68" rx="11" fill="currentColor"/><path d="M9 20 Q20 14 31 20 L29 30 H11 Z" fill="rgba(255,255,255,.45)"/><path d="M11 52 H29 L31 60 Q20 64 9 60 Z" fill="rgba(255,255,255,.3)"/><rect x="0" y="16" width="4" height="9" rx="2" fill="currentColor"/><rect x="36" y="16" width="4" height="9" rx="2" fill="currentColor"/></svg>';
const isAdmin = () => document.body.classList.contains('admin-mode');
const plural = (n, um, varios) => n === 1 ? um : varios;

// Transforma texto digitado pelo usuário em texto "seguro" antes de colocar no HTML.
// Ex.: se alguém digitar <b>oi</b> no nome, aparece literalmente "<b>oi</b>" na tela,
// em vez de o navegador interpretar como código.
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

// Horário de funcionamento usado na validação da reserva (em minutos do dia)
const HORA_MIN_RESERVA = 8 * 60;        // 08:00
const HORA_MAX_RESERVA = 22 * 60 + 30;  // 22:30 (fica guardada até 23:00, quando o parque fecha)

// Configuração das 6 vagas (V01 a V06)
const spots = Array.from({ length: TOTAL_SPOTS }, (_, i) => ({
  id: i + 1,
  t: TYPE[i + 1] || '',
  s: 'free'
}));

// Vaga conectada ao hardware físico do Arduino Uno
const ARDUINO_SPOT_ID = 1;

// =============================================================================
// TRAVA DE SEGURANÇA: ESTRUTURA DE RESERVAS ATIVAS DO USUÁRIO
// Armazena as vagas reservadas ativamente pelo usuário no site.
// Uma vaga travada NÃO pode ser alterada, sobrescrita ou piscar
// em nenhum refresh automático de 10 segundos ou dados externos.
// =============================================================================
const userReservations = new Map();

/**
 * Verifica se a vaga possui uma reserva travada ativa feita pelo usuário.
 * @param {number} spotId ID da vaga (1 a 12)
 * @returns {boolean}
 */
function isSpotLocked(spotId) {
  return userReservations.has(Number(spotId));
}

// =============================================================================
// MODELO DE FLUXO REAL: DETECÇÃO DO DIA DA SEMANA E HORÁRIO ATUAL
// Sexta-feira às 21h representa o pico máximo de carros e estacionamento
// no Parque Ecológico devido ao lazer noturno, quiosques e restaurantes.
// =============================================================================
const nowReal = new Date();
let selectedDay = nowReal.getDay(); // 0 (Dom) a 6 (Sáb) - Sexta é 5
const nowHourReal = nowReal.getHours();

// Detecta se estamos no horário de pico noturno de sexta-feira (19h às 22h)
const isFridayNightPeak = (selectedDay === 5 && nowHourReal >= 19 && nowHourReal <= 22);

if (isFridayNightPeak) {
  // Configuração real do pico de sexta-feira (6 vagas): 5 vagas preenchidas, 1 livre!
  [1, 2, 3, 6].forEach(id => {
    spots[id - 1].s = 'busy';
  });
  spots[3].s = 'res';  // Vaga V04 com reserva
  spots[4].s = 'free'; // Vaga V05 livre para reserva imediata
} else {
  // Padrão fora de pico (6 vagas: 3 ocupadas, 1 reservada, 2 livres)
  [2, 3, 6].forEach(i => spots[i - 1].s = 'busy');
  spots[4].s = 'res';
}
let last = Date.now();

// --- SISTEMA DE TOAST / NOTIFICAÇÃO ---
let toastTimer = null;
function showToast(text) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = text;
  t.style.display = 'block';
  // Cancela o timer anterior, senão um aviso novo sumiria antes da hora
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.style.display = 'none'; }, 4000);
}

// --- RENDERIZAÇÃO DO ESTACIONAMENTO ---
function row(list) {
  return '<div class="row">' + list.map(p => {
    // =========================================================================
    // TRAVA DE SEGURANÇA: Renderização visual de vaga travada
    // Identifica se a vaga foi reservada pelo usuário e adiciona classe interativa
    // =========================================================================
    const locked = isSpotLocked(p.id);
    const ariaText = locked 
      ? `Vaga ${pad(p.id)}${p.t ? ', ' + p.t : ''}, reservada por você (clique para cancelar)`
      : `Vaga ${pad(p.id)}${p.t ? ', ' + p.t : ''}, ${NAME[p.s].toLowerCase()}`;

    return `
      <button class="spot ${p.s} ${p.id === ARDUINO_SPOT_ID ? 'iot-spot' : ''} ${locked ? 'locked-res' : ''}" 
        data-id="${p.id}" 
        ${p.s !== 'free' && !locked ? 'tabindex="-1"' : ''} 
        aria-label="${ariaText}">
        ${p.t ? TAG_HTML[p.t] : ''}
        <b>${pad(p.id)}</b>
        ${p.s === 'busy' ? CAR_SVG : ''}
        <em>${locked ? 'Sua reserva' : NAME[p.s]}</em>
        ${locked ? '<span class="cancel-badge" title="Clique para cancelar esta reserva">✕</span>' : ''}
      </button>
    `;
  }).join('') + '</div>';
}

function render() {
  const lot = $('#lot');
  if (lot) {
    lot.innerHTML = row(spots.slice(0, 3)) + '<div class="lane"><i>Sentido de circulação</i></div>' + row(spots.slice(3, 6));
  }

  const free = spots.filter(p => p.s === 'free').length;
  const busy = TOTAL_SPOTS - free;
  const occupied = spots.filter(p => p.s === 'busy').length;
  const reserved = spots.filter(p => p.s === 'res').length;
  const pct = Math.round((busy / TOTAL_SPOTS) * 100);

  if ($('#nFree')) $('#nFree').textContent = free;
  if ($('#rFree')) $('#rFree').textContent = free;
  if ($('#rFree')) $('#rFree').classList.toggle('is-zero', free === 0);
  if ($('#nFreeLabel')) $('#nFreeLabel').textContent = plural(free, 'vaga livre agora', 'vagas livres agora');
  if ($('#rFree') && $('#rFree').nextElementSibling) $('#rFree').nextElementSibling.textContent = plural(free, 'vaga livre agora', 'vagas livres agora');
  if ($('#bigFree')) $('#bigFree').classList.toggle('is-full', free === 0);
  if ($('#fullMsg')) $('#fullMsg').hidden = free !== 0;
  if ($('#heroCta')) $('#heroCta').disabled = free === 0;
  if ($('#sBusy')) $('#sBusy').textContent = occupied;
  if ($('#sRes')) $('#sRes').textContent = reserved;
  if ($('#sPct')) $('#sPct').textContent = pct + '%';
  if ($('#bar')) $('#bar').style.width = pct + '%';

  // Atualização em tempo real da aba de Estatísticas
  renderStats(free, busy, pct);

  const sel = $('#fSpot');
  if (sel) {
    const keep = sel.value;
    const fr = spots.filter(p => p.s === 'free');
    sel.innerHTML = fr.length 
      ? fr.map(p => `<option value="${p.id}">${pad(p.id)}${p.t ? ' · ' + p.t : ''}</option>`).join('') 
      : '<option value="">Nenhuma vaga livre</option>';
    if (fr.some(p => String(p.id) === keep)) sel.value = keep;
    if ($('#bRes')) $('#bRes').disabled = !fr.length;
    if (typeof syncSpotDropdown === 'function') syncSpotDropdown();
  }

  // =========================================================================
  // TRAVA DE SEGURANÇA: Atualiza a lista de vagas com reserva travada no painel
  // =========================================================================
  const resBox = $('#userReservationsBox');
  const resList = $('#userReservationsList');
  if (resBox && resList) {
    if (userReservations.size > 0) {
      resBox.style.display = 'block';
      resList.innerHTML = Array.from(userReservations.entries()).map(([id, info]) => `
        <div class="res-item">
          <div>
            <strong style="color:var(--forest);">Vaga ${pad(id)}</strong> · Placa <span class="plate-code-sm">${escapeHtml(info.plate)}</span> · ${escapeHtml(info.name)}
            <div style="font-size:12px;color:var(--muted);">${info.time === 'now' ? 'Chegada imediata' : 'Chegada às ' + info.time} · guardada até <strong>${validUntil(info)}</strong></div>
          </div>
          <button class="btn-cancel-res" onclick="cancelReservation(${id})" title="Cancelar reserva e liberar vaga">Liberar vaga</button>
        </div>
      `).join('');
    } else {
      resBox.style.display = 'none';
      resList.innerHTML = '';
    }
  }
}

// Momento exato em que a reserva vence (chegada + 30 minutos), como objeto Date
function expiraEm(info) {
  const base = new Date(info.timestamp);
  if (info.time && info.time !== 'now') {
    const [h, m] = info.time.split(':').map(Number);
    base.setHours(h, m, 0, 0);
  }
  return new Date(base.getTime() + 30 * 60000);
}

// Horário-limite da reserva formatado para mostrar na tela (ex.: "14:30")
function validUntil(info) {
  return expiraEm(info).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

// =============================================================================
// EXPIRAÇÃO AUTOMÁTICA DAS RESERVAS
// A cada 15 segundos, confere se alguma reserva já passou do horário-limite.
// Se passou (e o carro não chegou), a vaga volta a ficar livre sozinha.
// =============================================================================
function verificarReservasVencidas() {
  const agora = Date.now();
  userReservations.forEach((info, id) => {
    if (agora < expiraEm(info).getTime()) return; // ainda dentro do prazo

    userReservations.delete(id);
    const p = spots.find(x => x.id === id);
    if (p && p.s === 'res') p.s = 'free';
    last = agora;

    // Vaga física: avisa o Arduino para voltar o LED para verde
    if (id === ARDUINO_SPOT_ID && ArduinoSerial.isConnected) {
      ArduinoSerial.send('CMD:FREE');
    }

    logActivity(`🟢 Vaga ${pad(id)} liberada (reserva expirou)`);
    showToast(`⏰ A reserva da vaga ${pad(id)} expirou e a vaga foi liberada.`);
    render();
  });
}
setInterval(verificarReservasVencidas, 15000);

// =============================================================================
// NAVEGAÇÃO COM SCROLL SUAVE + DESTAQUE AUTOMÁTICO (SCROLLSPY)
// =============================================================================
const navButtons = Array.from(document.querySelectorAll('nav button'));
const pageSections = Array.from(document.querySelectorAll('main section'));

// Garante que todas as seções fiquem visíveis para rolagem contínua na página
pageSections.forEach(s => s.removeAttribute('hidden'));

// Atualiza o destaque verde (aria-current="page") no menu
function setActiveNav(sectionId) {
  navButtons.forEach(b => {
    if (b.dataset.v === sectionId) {
      b.setAttribute('aria-current', 'page');
    } else {
      b.removeAttribute('aria-current');
    }
  });
}

// Rola suavemente até a seção clicada sem sobrepor o menu fixo
function go(tabId) {
  const targetSection = document.getElementById(tabId);
  if (!targetSection) return;

  setActiveNav(tabId);

  const headerEl = document.querySelector('header');
  const headerHeight = headerEl ? headerEl.offsetHeight + 16 : 115;
  const topPos = targetSection.getBoundingClientRect().top + window.scrollY - headerHeight;

  window.scrollTo({
    top: Math.max(0, topPos),
    behavior: 'smooth'
  });
}

// Vincula o clique dos botões do menu ao scroll suave
navButtons.forEach(b => {
  b.onclick = () => go(b.dataset.v);
});

// Botão "Reservar vaga" do topo: leva ao formulário com a vaga livre já escolhida
const heroCta = $('#heroCta');
if (heroCta) {
  heroCta.onclick = () => {
    go('reservar');
    setTimeout(() => { if ($('#fName')) $('#fName').focus({ preventScroll: true }); }, 500);
  };
}

// Scrollspy: Muda automaticamente o destaque verde conforme rola a página com o mouse
function updateScrollspy() {
  const headerEl = document.querySelector('header');
  const offset = (headerEl ? headerEl.offsetHeight : 90) + 60;
  const scrollPosition = window.scrollY + offset;

  // Se chegou ao final da página, destaca a última seção ("Sobre")
  if ((window.innerHeight + window.scrollY) >= (document.documentElement.scrollHeight - 20)) {
    const lastSec = pageSections[pageSections.length - 1];
    if (lastSec) setActiveNav(lastSec.id);
    return;
  }

  let currentId = pageSections[0] ? pageSections[0].id : 'visao';
  for (const section of pageSections) {
    if (section.offsetTop <= scrollPosition) {
      currentId = section.id;
    }
  }
  setActiveNav(currentId);
}

window.addEventListener('scroll', updateScrollspy, { passive: true });

// =============================================================================
// MODAL DE CONFIRMAÇÃO CUSTOMIZADO (INTERFACE ELEGANTE PARKMART)
// Substitui o confirm() padrão do navegador por um diálogo modal estilizado,
// harmonizado com as cores da paleta, tipografia, cantos arredondados e glassmorphism.
// =============================================================================
function showCustomCancelModal(spotId, info, spotObj) {
  return new Promise(resolve => {
    const overlay = $('#modalOverlay');
    if (!overlay) {
      // Fallback seguro caso o elemento modal não esteja presente
      const placa = info ? ` (Placa: ${info.plate})` : '';
      resolve(confirm(`Deseja cancelar a sua reserva na Vaga ${pad(spotId)}${placa} e liberá-la novamente?`));
      return;
    }

    const spotVal = $('#modalSpotVal');
    const plateVal = $('#modalPlateVal');
    const extraVal = $('#modalExtraVal');
    const btnKeep = $('#modalBtnKeep');
    const btnConfirm = $('#modalBtnConfirm');
    const btnClose = $('#modalCloseBtn');

    if (spotVal) spotVal.textContent = pad(spotId);
    if (plateVal) plateVal.textContent = (info && info.plate) ? info.plate : '---';
    if (extraVal) {
      const nome = (info && info.name) ? info.name : 'Visitante';
      const horario = (info && info.time) ? (info.time === 'now' ? 'Chegada imediata' : `Previsto: ${info.time}`) : '';
      const tipo = (spotObj && spotObj.t) ? ` · ${spotObj.t}` : '';
      extraVal.innerHTML = `Motorista: <strong>${escapeHtml(nome)}</strong> · ${horario}${tipo}`;
    }

    function cleanup(result) {
      overlay.classList.remove('active');
      overlay.setAttribute('aria-hidden', 'true');
      btnKeep.onclick = null;
      btnConfirm.onclick = null;
      btnClose.onclick = null;
      overlay.onclick = null;
      document.removeEventListener('keydown', onKeyDown);
      resolve(result);
    }

    function onKeyDown(e) {
      if (e.key === 'Escape') cleanup(false);
    }

    btnKeep.onclick = () => cleanup(false);
    btnClose.onclick = () => cleanup(false);
    btnConfirm.onclick = () => cleanup(true);

    overlay.onclick = e => {
      if (e.target === overlay) cleanup(false);
    };

    document.addEventListener('keydown', onKeyDown);

    overlay.classList.add('active');
    overlay.setAttribute('aria-hidden', 'false');
    btnConfirm.focus();
  });
}

// =============================================================================
// CANCELAMENTO ATIVO DA RESERVA (ÚNICA FORMA DE LIBERAR A VAGA)
// Aciona o Modal Customizado e, mediante confirmação, libera a vaga no sistema.
// =============================================================================
window.cancelReservation = async function(id) {
  const p = spots.find(x => x.id === id);
  if (!p) return;

  const info = userReservations.get(id);

  // Exibe a interface modal bonita integrada ao tema
  const confirmed = await showCustomCancelModal(id, info, p);

  if (confirmed) {
    // =========================================================================
    // TRAVA DE SEGURANÇA: Libera a trava somente mediante confirmação no modal
    // =========================================================================
    userReservations.delete(id);
    p.s = 'free';
    last = Date.now();

    // Se for a vaga física conectada ao Arduino Uno, envia comando serial para liberar
    if (id === ARDUINO_SPOT_ID && ArduinoSerial.isConnected) {
      ArduinoSerial.send('CMD:FREE');
    }

    logActivity(`🟢 Vaga ${pad(id)} liberada (reserva cancelada)`);
    render();
    showToast(`🔓 Reserva da Vaga ${pad(id)} cancelada. A vaga voltou a ficar livre!`);
  }
};

const lotEl = $('#lot');
if (lotEl) {
  lotEl.onclick = e => {
    const b = e.target.closest('.spot');
    if (!b) return;
    const id = +b.dataset.id;
    const p = spots.find(x => x.id === id);
    if (!p) return;

    // =========================================================================
    // TRAVA DE SEGURANÇA: Se o usuário clicar em uma vaga com reserva travada,
    // solicita a confirmação para cancelar e liberar ativamente a vaga.
    // =========================================================================
    if (isSpotLocked(id)) {
      cancelReservation(id);
      return;
    }

    // Se a vaga estiver livre, seleciona e abre a aba de reserva
    if (p.s === 'free') {
      if ($('#fSpot')) $('#fSpot').value = id;
      if (typeof syncSpotDropdown === 'function') syncSpotDropdown();
      go('reservar');
      if ($('#fName')) $('#fName').focus();
    }
  };
}

// =============================================================================
// SELETOR DE VAGAS ESTILIZADO (PADRONIZAÇÃO VISUAL ESCURA PARKSMART)
// =============================================================================
const spotCombobox = $('#spotCombobox');
const fSpotBtn     = $('#fSpotBtn');
const fSpotLabel   = $('#fSpotLabel');
const fSpotMenu    = $('#fSpotMenu');

function syncSpotDropdown() {
  const sel = $('#fSpot');
  if (!sel || !fSpotMenu || !fSpotLabel) return;

  const opts = Array.from(sel.options);
  const currentVal = sel.value;
  const selectedOpt = opts.find(o => o.value === currentVal) || opts[0];

  fSpotLabel.textContent = selectedOpt ? selectedOpt.textContent : 'Nenhuma vaga livre';

  fSpotMenu.innerHTML = opts.map(o => {
    const isDis = !o.value;
    const isAct = o.value === currentVal && !isDis;
    return `<li class="spot-option${isAct ? ' active' : ''}${isDis ? ' disabled' : ''}" data-value="${o.value}" role="option" aria-selected="${isAct}">${o.textContent}</li>`;
  }).join('');

  fSpotMenu.querySelectorAll('.spot-option:not(.disabled)').forEach(li => {
    li.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const val = li.getAttribute('data-value');
      sel.value = val;
      fSpotLabel.textContent = li.textContent;
      fSpotMenu.querySelectorAll('.spot-option').forEach(item => item.classList.remove('active'));
      li.classList.add('active');
      if (spotCombobox) spotCombobox.classList.remove('open');
      if (fSpotBtn) fSpotBtn.setAttribute('aria-expanded', 'false');
    });
  });
}

if (fSpotBtn && spotCombobox) {
  fSpotBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (timeCombobox) timeCombobox.classList.remove('open');
    const isOpen = spotCombobox.classList.toggle('open');
    fSpotBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  });
}

// =============================================================================
// MÁSCARA AUTOMÁTICA DE HORÁRIO (HH:MM) + VALIDAÇÃO (08:00 às 23:30)
// =============================================================================
const fTimeInput = $('#fTime');
const fTimeError = $('#fTimeError');

/**
 * Insere automaticamente os dois pontos (:) após os 2 primeiros dígitos (horas),
 * aceita Backspace sem travar/duplicar e limita a 5 caracteres (HH:MM).
 */
function aplicarMascaraHorario(e) {
  const input = e.target;
  const isDeleting = e.inputType && e.inputType.startsWith('delete');
  let raw = input.value;

  // Se havia o texto "Imediato..." e o usuário começou a apagar ou digitar números
  if (/[a-zA-Z]/.test(raw)) {
    if (isDeleting) {
      input.value = '';
      validarHorarioChegada(false);
      return;
    }
    raw = e.data ? e.data : '';
  }

  // Extrai apenas os dígitos numéricos (máximo de 4 dígitos: HHMM)
  const digits = raw.replace(/\D/g, '').slice(0, 4);

  if (isDeleting) {
    // Permite apagar com Backspace sem travar no separador ":"
    if (digits.length <= 2) {
      input.value = digits;
    } else {
      input.value = `${digits.slice(0, 2)}:${digits.slice(2, 4)}`;
    }
  } else {
    // Injeta ":" automaticamente ao preencher os 2 primeiros dígitos (ex: 09 -> 09:)
    if (digits.length === 0) {
      input.value = '';
    } else if (digits.length < 2) {
      input.value = digits;
    } else if (digits.length === 2) {
      input.value = `${digits}:`;
    } else {
      input.value = `${digits.slice(0, 2)}:${digits.slice(2, 4)}`;
    }
  }

  // Atualiza destaque no menu caso coincida com alguma opção
  if (fTimeMenu) {
    fTimeMenu.querySelectorAll('.time-option').forEach(opt => {
      opt.classList.toggle('active', opt.getAttribute('data-value') === input.value);
    });
  }

  validarHorarioChegada(false);
}

/**
 * Checa se o horário selecionado ou digitado manualmente está dentro
 * da janela de funcionamento permitida (08:00 até 23:30) ou "Imediato".
 * @param {boolean} strict - Quando true (blur/submit), exige os 5 caracteres completos
 * @returns {boolean} true se válido, false se fora do horário permitido
 */
function validarHorarioChegada(strict = true) {
  if (!fTimeInput) return true;
  const val = fTimeInput.value.trim();

  // Funções auxiliares: mostram/escondem o erro com a mensagem certa
  const erro = (msg) => {
    fTimeInput.classList.add('input-time-error');
    if (fTimeError) {
      fTimeError.textContent = msg;
      fTimeError.classList.add('visible');
    }
    return false;
  };
  const ok = () => {
    fTimeInput.classList.remove('input-time-error');
    if (fTimeError) fTimeError.classList.remove('visible');
    return true;
  };
  const MSG_FORA = 'Escolha um horário entre 08:00 e 22:30 (o parque fecha às 23h).';

  // Vazio ou opção "Imediato" no topo são válidos
  if (val === '' || val.toLowerCase().startsWith('imediato') || val === 'now') {
    return ok();
  }

  // Durante a digitação parcial (ex: "09" ou "09:" ou "09:3"), valida se a hora já é inválida
  if (!strict && val.length < 5) {
    const partialHourMatch = /^(\d{2})/.exec(val);
    if (partialHourMatch) {
      const h = Number(partialHourMatch[1]);
      if (h < 8 || h > 22) return erro(MSG_FORA);
    }
    return ok();
  }

  // Verifica formato HH:MM (ex: 08:00, 14:30)
  const match = /^(\d{2}):(\d{2})$/.exec(val);
  if (!match) return erro('Digite o horário no formato HH:MM, por exemplo 14:30.');

  const horas = Number(match[1]);
  const minutos = Number(match[2]);

  // Minutos inválidos (> 59) ou horas inválidas (> 23)
  if (horas > 23 || minutos > 59) return erro('Esse horário não existe. Use HH:MM, por exemplo 14:30.');

  // Converte para minutos totais do dia (08:00 = 480 min | 22:30 = 1350 min)
  const totalMinutos = horas * 60 + minutos;
  if (totalMinutos < HORA_MIN_RESERVA || totalMinutos > HORA_MAX_RESERVA) return erro(MSG_FORA);

  // Não deixa reservar para um horário que já passou hoje
  const agora = new Date();
  const agoraMinutos = agora.getHours() * 60 + agora.getMinutes();
  if (totalMinutos < agoraMinutos) {
    return erro('Esse horário já passou. Escolha um horário a partir de agora ou "Imediato".');
  }

  // Horário válido dentro do funcionamento
  return ok();
}

const timeCombobox = $('#timeCombobox');
const fTimeToggle  = $('#fTimeToggle');
const fTimeMenu    = $('#fTimeMenu');
const fNameInput   = $('#fName');

// Garante que o campo de nome sempre inicie em branco, sem dados salvos
if (fNameInput) {
  fNameInput.value = '';
}

if (fTimeInput) {
  fTimeInput.addEventListener('input', aplicarMascaraHorario);
  fTimeInput.addEventListener('change', () => validarHorarioChegada(true));
  fTimeInput.addEventListener('blur', () => validarHorarioChegada(true));

  // Abre o menu estilizado ao focar ou clicar no campo
  fTimeInput.addEventListener('focus', () => {
    if (spotCombobox) spotCombobox.classList.remove('open');
    if (timeCombobox) timeCombobox.classList.add('open');
    fTimeInput.select();
  });
  fTimeInput.addEventListener('click', () => {
    if (spotCombobox) spotCombobox.classList.remove('open');
    if (timeCombobox) timeCombobox.classList.add('open');
  });
}

if (fTimeToggle && timeCombobox) {
  fTimeToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    if (spotCombobox) spotCombobox.classList.remove('open');
    const isOpen = timeCombobox.classList.toggle('open');
    if (isOpen && fTimeInput) fTimeInput.focus();
  });
}

if (fTimeMenu && fTimeInput) {
  fTimeMenu.querySelectorAll('.time-option').forEach(opt => {
    opt.addEventListener('mousedown', (e) => {
      e.preventDefault(); // Evita perder foco antes de selecionar
      const val = opt.getAttribute('data-value') || opt.textContent.trim();
      fTimeInput.value = val;
      fTimeMenu.querySelectorAll('.time-option').forEach(o => o.classList.remove('active'));
      opt.classList.add('active');
      if (timeCombobox) timeCombobox.classList.remove('open');
      validarHorarioChegada(true);
    });
  });
}

// Fecha os menus suspensos ao clicar fora deles
document.addEventListener('click', (e) => {
  if (timeCombobox && !timeCombobox.contains(e.target)) {
    timeCombobox.classList.remove('open');
  }
  if (spotCombobox && !spotCombobox.contains(e.target)) {
    spotCombobox.classList.remove('open');
    if (fSpotBtn) fSpotBtn.setAttribute('aria-expanded', 'false');
  }
});

// Placa: converte para maiúsculas e remove traço/espaço enquanto digita
const fPlateInput = $('#fPlate');
if (fPlateInput) {
  fPlateInput.addEventListener('input', () => {
    const limpo = fPlateInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
    if (fPlateInput.value !== limpo) fPlateInput.value = limpo;
  });
}

// --- FORMULÁRIO DE RESERVA ---
const bRes = $('#bRes');
if (bRes) {
  bRes.onclick = () => {
    const id = +$('#fSpot').value;
    const name = $('#fName').value.trim();
    const plate = $('#fPlate').value.trim().toUpperCase();
    const rawTime = $('#fTime') ? $('#fTime').value.trim() : '';
    const time = (!rawTime || rawTime.toLowerCase().startsWith('imediato') || rawTime === 'now') ? 'now' : rawTime;
    const m = $('#msg');

    // Bloqueia o prosseguimento da reserva se o horário digitado for inválido
    if (!validarHorarioChegada()) {
      if (fTimeInput) fTimeInput.focus();
      return;
    }

    if (!name) {
      m.className = 'msg err';
      m.textContent = 'Informe o seu nome.';
      return;
    }
    if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(plate)) {
      m.className = 'msg err';
      m.textContent = 'Placa inválida. Use o formato Mercosul (ABC1D23) ou antigo (ABC1234).';
      return;
    }

    const p = spots.find(x => x.id === id);
    if (!p || p.s !== 'free') {
      m.className = 'msg err';
      m.textContent = 'Essa vaga acabou de ser ocupada. Escolha outra.';
      render();
      return;
    }

    // =========================================================================
    // TRAVA DE SEGURANÇA: APLICA A RESERVA E TRAVA A VAGA NA INTERFACE
    // Garante que a vaga fique "travada" em 'res' e imune aos refreshes automáticos.
    // =========================================================================
    userReservations.set(id, { name, plate, time, timestamp: Date.now() });
    p.s = 'res';
    last = Date.now();
    render();

    $('#fName').value = '';
    $('#fPlate').value = '';

    // Se for a vaga física conectada ao Arduino Uno, envia comando serial
    if (id === ARDUINO_SPOT_ID) {
      ArduinoSerial.send('CMD:RESERVE');
    }

    m.className = 'msg ok';
    let texto = `<strong>Pronto, ${escapeHtml(name.split(' ')[0])}!</strong> A vaga <strong>${pad(id)}</strong> está guardada para a placa <strong>${plate}</strong> até <strong>${validUntil(userReservations.get(id))}</strong>.`;
    if (id === ARDUINO_SPOT_ID && isAdmin()) {
      // Antes era "textContent +=", que apagava o negrito da mensagem
      texto += ' O LED do Arduino acendeu em azul aguardando a chegada!';
    }
    m.innerHTML = texto;
    // Registra no histórico de movimentações
    logActivity(`🔵 Vaga ${pad(id)} reservada`);
  };
}

// --- CONTROLE DE ESTATÍSTICAS E FLUXO EM TEMPO REAL ---
let rotationsCount = 14;
// Converte o emoji inicial do texto em um tipo (cor do marcador na lista)
function splitLogText(text) {
  const map = { '🚗': 'busy', '🟢': 'free', '🔵': 'res' };
  for (const [emo, type] of Object.entries(map)) {
    if (text.startsWith(emo)) return { type, text: text.slice(emo.length).trim() };
  }
  return { type: 'info', text };
}

const activityLog = [
  { text: 'Vaga V02 ocupada', type: 'busy', at: Date.now() - 60000 },
  { text: 'Vaga V04 liberada', type: 'free', at: Date.now() - 120000 },
  { text: 'Vaga V06 ocupada', type: 'busy', at: Date.now() - 240000 },
  { text: 'Vaga V05 reservada', type: 'res', at: Date.now() - 360000 }
];

function logActivity(text) {
  const item = splitLogText(text);
  activityLog.unshift({ ...item, at: Date.now() });
  if (activityLog.length > 6) activityLog.pop();
  rotationsCount++;
}

function tempoRelativo(at) {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 5) return 'agora';
  if (s < 60) return `há ${s} s`;
  const m = Math.round(s / 60);
  return `há ${m} min`;
}

function renderLog() {
  const logEl = $('#statsLogList');
  if (!logEl) return;
  logEl.innerHTML = activityLog.map(item => {
    const hora = new Date(item.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return `
      <li>
        <span class="log-text"><i class="log-dot ${item.type}"></i>${item.text}</span>
        <span class="log-time" data-at="${item.at}" title="${hora}">${tempoRelativo(item.at)} · ${hora}</span>
      </li>`;
  }).join('');
}

// Cor da barra conforme a ocupação
function nivel(val) {
  if (val >= 90) return 'lv-high';
  if (val >= 70) return 'lv-mid';
  return 'lv-low';
}

// Encontra o melhor intervalo para visitar (menor ocupação média em 2 horas seguidas)
function melhorHorario(curve, aPartirDe) {
  let best = null;
  for (let i = 0; i < curve.length - 1; i++) {
    if (aPartirDe !== null && HOURS[i] < aPartirDe) continue;
    if (HOURS[i] + 2 > 23) continue; // o parque fecha às 23h
    const media = (curve[i] + curve[i + 1]) / 2;
    if (!best || media < best.media) best = { i, media };
  }
  if (!best) return null;
  return { de: HOURS[best.i], ate: HOURS[best.i] + 2, media: Math.round(best.media) };
}

// =============================================================================
// CURVAS REAIS DE FLUXO DIÁRIO POR DIA DA SEMANA (08h às 23h)
// Modela o comportamento real do Parque Ecológico: fluxo no almoço e
// GRANDE PICO NOTURNO na Sexta-feira (20h - 22h) com ápice às 21h!
// =============================================================================
const HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];

const WEEK_DATA = {
  // Domingo: Alta lotação contínua a partir das 12h até a noite (lazer de fim de semana)
  0: {
    name: 'Domingo',
    curve: [25, 45, 68, 82, 90, 95, 98, 96, 94, 91, 88, 90, 92, 86, 75, 45],
    peakHour: '12h às 21h',
    peakDesc: 'Fluxo intenso de lazer a partir das 12h (85% a 98%), mantendo alta ocupação de famílias e passeios até a noite.'
  },
  // Segunda-feira: Fluxo regular com pico no almoço
  1: {
    name: 'Segunda-feira',
    curve: [15, 25, 40, 55, 75, 88, 90, 80, 65, 55, 40, 32, 28, 20, 12, 5],
    peakHour: '14h',
    peakDesc: 'Pico moderado às 14h (almoço e caminhada). Noite tranquila.'
  },
  // Terça-feira: Movimento regular ao longo do dia
  2: {
    name: 'Terça-feira',
    curve: [15, 28, 42, 58, 78, 88, 92, 82, 68, 58, 42, 35, 30, 22, 14, 6],
    peakHour: '14h',
    peakDesc: 'Pico às 14h com movimento regular ao longo do dia.'
  },
  // Quarta-feira: Manhã/tarde moderada e PICO ELEVADO NOTURNO (18h às 22h - Feira Noturna)
  3: {
    name: 'Quarta-feira',
    curve: [16, 28, 42, 55, 68, 74, 72, 64, 60, 72, 88, 94, 98, 95, 88, 48],
    peakHour: '18h às 22h (Feira Noturna)',
    peakDesc: 'Ocupação moderada durante o dia e pico elevado à noite (das 18h às 22h, atingindo 88% a 98%) devido ao movimento da Feira Noturna.'
  },
  // Quinta-feira: Movimento regular com leve alta noturna
  4: {
    name: 'Quinta-feira',
    curve: [18, 32, 48, 62, 82, 90, 94, 85, 72, 65, 55, 48, 42, 32, 20, 10],
    peakHour: '14h',
    peakDesc: 'Pico às 14h e início de movimentação pré-fim de semana à noite.'
  },
  // Sexta-feira: Alta ocupação a partir das 12h até o grande pico noturno (lazer e gastronomia)
  5: {
    name: 'Sexta-feira',
    curve: [20, 35, 52, 68, 86, 92, 90, 86, 88, 91, 94, 96, 98, 99, 94, 72],
    peakHour: '12h às 22h (Ápice 21h)',
    peakDesc: 'Alta ocupação contínua a partir das 12h (86% a 99%), mantendo lotação elevada até a noite com o fluxo intenso de lazer e gastronomia.'
  },
  // Sábado: Lotação elevada constante das 12h até a noite (85% a 98%+)
  6: {
    name: 'Sábado',
    curve: [28, 48, 72, 85, 92, 96, 98, 95, 93, 90, 92, 95, 98, 97, 92, 68],
    peakHour: '12h às 22h',
    peakDesc: 'Fluxo intenso de fim de semana a partir das 12h até a noite (90% a 98%), com lotação máxima no almoço, tarde e lazer noturno.'
  }
};

function renderStats(free, busy, pct) {
  const dayInfo = WEEK_DATA[selectedDay] || WEEK_DATA[5];
  const realDay = new Date().getDay();
  const isToday = (selectedDay === realDay);
  const nowH = new Date().getHours();

  if ($('#sStatPct')) $('#sStatPct').textContent = pct + '%';
  if ($('#sStatFree')) $('#sStatFree').textContent = free;
  if ($('#sStatBusy')) $('#sStatBusy').textContent = busy;
  if ($('#sStatRotations')) $('#sStatRotations').textContent = rotationsCount;
  if ($('#sStatBar')) $('#sStatBar').style.width = pct + '%';
  if ($('#sStatPeak')) $('#sStatPeak').textContent = dayInfo.peakHour;

  // Atualiza badge de pico do dia
  const badgeEl = $('#currentDayBadge');
  if (badgeEl) {
    if (isToday && realDay === 5 && nowH >= 19 && nowH <= 22) {
      badgeEl.innerHTML = `<strong>Hoje, sexta-feira</strong> · horário de pico (mais cheio às 21h)`;
    } else if (isToday) {
      badgeEl.innerHTML = `<strong>Hoje, ${dayInfo.name.toLowerCase()}</strong> · ao vivo`;
    } else {
      badgeEl.innerHTML = `Mostrando a média de <strong>${dayInfo.name.toLowerCase()}</strong>`;
    }
  }

  // Descrição explicativa dinâmica
  const lead = $('#statsLead');
  if (lead) {
    if (isToday) {
      lead.innerHTML = `Agora (${nowH}h): <strong>${pct}% ocupado</strong>, com ${free} ${plural(free, 'vaga livre', 'vagas livres')}. A barra marcada com “Agora” mostra o valor ao vivo; as demais são a média de ${dayInfo.name.toLowerCase()}.`;
    } else {
      lead.innerHTML = dayInfo.peakDesc;
    }
  }

  // Destaque: melhor horário para ir
  const bestEl = $('#bestTime');
  if (bestEl) {
    const aPartir = isToday ? Math.max(nowH, HOURS[0]) : null;
    const b = melhorHorario(dayInfo.curve, aPartir);
    const nomeDia = d => (d === 0 || d === 6 ? 'no ' : 'na ') + WEEK_DATA[d].name.toLowerCase();
    if (b && (!isToday || b.media < 85)) {
      const quando = isToday ? 'hoje' : nomeDia(selectedDay);
      bestEl.innerHTML = `<span class="best-label">Melhor horário para vir ${quando}</span><strong>${b.de}h às ${b.ate}h</strong><span class="best-sub">cerca de ${b.media}% de ocupação · mais cheio: ${dayInfo.peakHour}</span>`;
    } else {
      // Hoje já não há horário tranquilo: sugere o próximo dia
      const amanha = (selectedDay + 1) % 7;
      const bt = melhorHorario(WEEK_DATA[amanha].curve, null);
      bestEl.innerHTML = `<span class="best-label">Hoje deve continuar cheio até o fechamento (23h)</span><strong>Amanhã, ${bt.de}h às ${bt.ate}h</strong><span class="best-sub">melhor horário ${nomeDia(amanha)}: cerca de ${bt.media}% de ocupação</span>`;
    }
  }

  // Atualização dinâmica do gráfico de 16 horas (08h às 23h)
  const chart = $('#chart');
  if (chart) {
    chart.innerHTML = HOURS.map((h, i) => {
      // Destaque da coluna atual somente se for o dia de hoje e o horário bater
      const isCurrent = isToday && (h === nowH);
      // Se for a hora atual de hoje, a barra segue a ocupação real do estacionamento
      const val = isCurrent ? pct : dayInfo.curve[i];
      return `
        <div class="${nivel(val)} ${isCurrent ? 'current' : ''}" title="${dayInfo.name} às ${h}h: ${val}%${isCurrent ? ' (agora)' : ''}">
          ${isCurrent ? '<span class="now-tag">Agora</span>' : ''}
          ${val}%
          <i style="height:${Math.max(val * 0.78, 6)}%"></i>
        </div>
      `;
    }).join('');
  }

  const hrsEl = $('#hrs');
  if (hrsEl) {
    hrsEl.innerHTML = HOURS.map(h => `<span>${h}h</span>`).join('');
  }

  // Atualiza botões do seletor de dia
  document.querySelectorAll('#daySelector button').forEach(b => {
    b.classList.toggle('active', Number(b.dataset.day) === selectedDay);
  });

  // Atualização da lista de movimentações recentes
  renderLog();
}

// Configura os cliques dos botões de dia da semana
document.querySelectorAll('#daySelector button').forEach(btn => {
  btn.onclick = () => {
    selectedDay = Number(btn.dataset.day);
    render();
  };
});

// =========================================================================
// CONTROLE DE ACESSO ADMINISTRATIVO (BLOQUEIO DO HARDWARE / ARDUINO)
// =========================================================================
// 1. A senha NÃO fica escrita aqui. Guardamos só o "hash" SHA-256 dela:
//    uma espécie de impressão digital que não dá para converter de volta na senha.
//    Quando alguém digita, calculamos o hash do que foi digitado e comparamos.
//    Para trocar a senha, gere o novo hash (ex.: no PowerShell ou num site de SHA-256)
//    e cole aqui.
//    Obs.: isso só esconde a senha; segurança de verdade exigiria um servidor.
const HASH_SENHA_ADMIN = '633c10c30854844c51f9678fb631250205ea308ff6e4c1881a4fd73294d06d23';

// Calcula o hash SHA-256 de um texto e compara com o hash guardado
async function senhaAdminCorreta(senha) {
  if (!window.crypto || !crypto.subtle) return false;
  const bytes = new TextEncoder().encode(senha);
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
  const hashHex = Array.from(new Uint8Array(hashBuffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  return hashHex === HASH_SENHA_ADMIN;
}

// Libera o painel do Arduino (usado depois que a senha é validada)
function liberarPainelAdmin() {
  if (adminHardwareContainer) adminHardwareContainer.style.display = 'block';
  document.body.classList.add('admin-mode');
  showToast('🔓 Painel Admin liberado! Controles do Arduino ativos.');
}

// Elementos do DOM (Contêiner oculto e elementos de autenticação)
const adminHardwareContainer = document.getElementById('adminHardwareContainer');
const btnAdminLogin          = document.getElementById('btnAdminLogin');
const btnLockAdmin           = document.getElementById('btnLockAdmin');
const adminModal             = document.getElementById('adminModal');
const adminModalClose        = document.getElementById('adminModalClose');
const adminModalCancel       = document.getElementById('adminModalCancel');
const adminLoginForm         = document.getElementById('adminLoginForm');
const adminPasswordInput     = document.getElementById('adminPasswordInput');
const adminPasswordError     = document.getElementById('adminPasswordError');
const btnTogglePassword      = document.getElementById('btnTogglePassword');
const eyeIconOpen            = document.getElementById('eyeIconOpen');
const eyeIconClosed          = document.getElementById('eyeIconClosed');

// =========================================================================
// FUNÇÃO: alternarVisibilidadeSenha
// Alterna o campo de senha entre type="password" e type="text",
// trocando o ícone de olho aberto/fechado conforme o estado atual.
// =========================================================================
function alternarVisibilidadeSenha() {
  if (!adminPasswordInput) return;

  const estaMostrandoSenha = adminPasswordInput.type === 'text';

  // Alterna o tipo do input entre senha oculta e texto visível
  adminPasswordInput.type = estaMostrandoSenha ? 'password' : 'text';

  // Troca o ícone de olho conforme o estado atual
  if (eyeIconOpen)   eyeIconOpen.style.display   = estaMostrandoSenha ? 'block' : 'none';
  if (eyeIconClosed) eyeIconClosed.style.display = estaMostrandoSenha ? 'none'  : 'block';

  // Mantém o foco no input para não atrapalhar a digitação
  adminPasswordInput.focus();
}

// =========================================================================
// FUNÇÃO: mostrarErroSenha
// Aplica a borda vermelha e exibe a mensagem de erro com animação.
// =========================================================================
function mostrarErroSenha() {
  if (adminPasswordError) {
    adminPasswordError.style.display = 'flex';
  }
  if (adminPasswordInput) {
    // Adiciona classe de erro (borda vermelha + animação de shake)
    adminPasswordInput.classList.add('input-error');
    adminPasswordInput.select();

    // Remove a classe de erro após a animação para permitir nova tentativa
    setTimeout(() => {
      adminPasswordInput.classList.remove('input-error');
    }, 600);
  }
}

// =========================================================================
// FUNÇÃO: limparErroSenha
// Remove o feedback de erro ao usuário começar a digitar novamente.
// =========================================================================
function limparErroSenha() {
  if (adminPasswordError) {
    adminPasswordError.style.display = 'none';
  }
  if (adminPasswordInput) {
    adminPasswordInput.classList.remove('input-error');
  }
}

// Registra o evento de toggle do ícone de olho
if (btnTogglePassword) {
  btnTogglePassword.addEventListener('click', alternarVisibilidadeSenha);
}

// Remove o estado de erro conforme o usuário começa a redigitar
if (adminPasswordInput) {
  adminPasswordInput.addEventListener('input', limparErroSenha);

  // =========================================================================
  // EVENTO: Tecla Enter no campo de senha
  // Ao pressionar Enter, simula o clique no botão "Liberar Painel" diretamente,
  // sem depender do submit do formulário (garante compatibilidade e UX).
  // =========================================================================
  adminPasswordInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault(); // Evita comportamento padrão do Enter no form
      const btnSubmit = document.getElementById('adminModalSubmit');
      if (btnSubmit) btnSubmit.click(); // Simula clique no botão de confirmação
    }
  });
}

// Abre o modal de autenticação para o administrador inserir a senha
function abrirModalAdmin() {
  const modal = document.getElementById('adminModal');
  const input = document.getElementById('adminPasswordInput');

  if (!modal) {
    // Fallback nativo imediato com prompt caso o modal não esteja disponível
    const senhaDigitada = prompt('Área Restrita do Administrador\nDigite a senha para liberar os controles do Arduino:');
    if (senhaDigitada === null) return;
    senhaAdminCorreta(senhaDigitada).then(correta => {
      if (correta) liberarPainelAdmin();
      else alert('❌ Senha incorreta! Acesso negado aos controles de hardware.');
    });
    return;
  }

  // Ativa o modal tornando-o visível com animação
  modal.style.display = 'flex';
  modal.classList.add('active');
  modal.setAttribute('aria-hidden', 'false');

  if (input) {
    // Reseta o campo e garante que começa sempre como senha oculta
    input.value = '';
    input.type = 'password';
    if (eyeIconOpen)   eyeIconOpen.style.display   = 'block';
    if (eyeIconClosed) eyeIconClosed.style.display = 'none';
    setTimeout(() => input.focus(), 60);
  }
  limparErroSenha();
}

// Fecha o modal de autenticação
function fecharModalAdmin() {
  const modal = document.getElementById('adminModal');
  const input = document.getElementById('adminPasswordInput');

  if (modal) {
    modal.classList.remove('active');
    modal.style.display = 'none';
    modal.setAttribute('aria-hidden', 'true');
  }
  if (input) {
    input.value = '';
    input.type = 'password';
  }
  limparErroSenha();
  // Reseta os ícones de olho ao fechar
  if (eyeIconOpen)   eyeIconOpen.style.display   = 'block';
  if (eyeIconClosed) eyeIconClosed.style.display = 'none';
}

// Evento: Clicar no botão '🔒 Admin' abre a janela de senha
if (btnAdminLogin) {
  btnAdminLogin.onclick = (e) => {
    e.preventDefault();
    abrirModalAdmin();
  };
}

// Eventos para fechar o modal
if (adminModalClose) adminModalClose.onclick = fecharModalAdmin;
if (adminModalCancel) adminModalCancel.onclick = fecharModalAdmin;
if (adminModal) {
  adminModal.onclick = (e) => {
    if (e.target === adminModal) fecharModalAdmin();
  };
}

// =========================================================================
// VALIDAÇÃO DA SENHA DE ADMIN E REVELAÇÃO DO PAINEL DE HARDWARE
// =========================================================================
if (adminLoginForm) {
  adminLoginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const senhaDigitada = adminPasswordInput ? adminPasswordInput.value.trim() : '';

    // Validação da senha comparando os hashes
    if (await senhaAdminCorreta(senhaDigitada)) {
      // SUCESSO: Revela o contêiner do Arduino que estava oculto com display:none
      fecharModalAdmin();
      liberarPainelAdmin();
    } else {
      // FALHA: Aplica feedback visual de erro (borda vermelha + mensagem)
      mostrarErroSenha();
    }
  });
}

// =========================================================================
// BLOQUEIO DO PAINEL: Oculta novamente os botões do Arduino com CSS/JS
// =========================================================================
if (btnLockAdmin) {
  btnLockAdmin.addEventListener('click', () => {
    if (adminHardwareContainer) {
      // Esconde o contêiner de hardware da visão do usuário comum
      adminHardwareContainer.style.display = 'none';
    }
    document.body.classList.remove('admin-mode');
    showToast('🔒 Painel administrativo bloqueado.');
  });
}

// Atalho de teclado para a apresentação: Ctrl + Alt + A
// E a tecla Esc fecha a janela de senha do admin, se estiver aberta
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.altKey && (e.key === 'a' || e.key === 'A')) {
    e.preventDefault();
    abrirModalAdmin();
  }
  if (e.key === 'Escape' && adminModal && adminModal.classList.contains('active')) {
    fecharModalAdmin();
  }
});

// --- INTEGRAÇÃO COM ARDUINOSERIAL ---
const btnArduino = $('#btnConnectArduino');
const badgeArduino = $('#arduinoBadge');

if (btnArduino) {
  btnArduino.onclick = async () => {
    try {
      await ArduinoSerial.connect();
    } catch (err) {
      if (err.name !== 'NotFoundError') {
        alert(err.message || 'Falha ao conectar.');
      }
    }
  };
}

ArduinoSerial.onStatusChange(connected => {
  if (btnArduino) {
    btnArduino.textContent = connected ? 'Desconectar Arduino' : '🔌 Conectar Arduino';
  }
  if (badgeArduino) {
    badgeArduino.className = 'arduino-badge ' + (connected ? 'online' : 'offline');
    badgeArduino.textContent = connected ? 'Arduino Uno Conectado' : 'Arduino Offline';
  }
  showToast(connected ? '✅ Arduino Uno conectado com sucesso!' : 'Arduino desconectado.');
});

ArduinoSerial.onMessage(msg => {
  const spotArduino = spots.find(x => x.id === ARDUINO_SPOT_ID);
  if (!spotArduino) return;

  // =========================================================================
  // TRAVA DE SEGURANÇA: Protege a vaga do Arduino se estiver reservada pelo usuário
  // Ignora sinais de 'FREE' ou dados repetidos que poderiam piscar ou resetar a vaga.
  // =========================================================================
  if (isSpotLocked(ARDUINO_SPOT_ID)) {
    if (msg.includes('STATUS:OCCUPIED') || msg.includes('EVENT:CAR_ARRIVED')) {
      showToast('🚗 Veículo reservado chegou e ocupou a Vaga 01 [Arduino]!');
    }
    // Não altera o status para 'free' enquanto a reserva estiver travada pelo usuário
    return;
  }

  if (msg.includes('STATUS:OCCUPIED') || msg.includes('EVENT:CAR_ARRIVED')) {
    spotArduino.s = 'busy';
    last = Date.now();
    logActivity('🚗 Vaga V01 ocupada (sensor)');
    render();
    showToast('🚗 Carro estacionou na Vaga 01! (Sensor físico ativado: LED Vermelho)');
  } else if (msg.includes('STATUS:FREE') || msg.includes('EVENT:CAR_LEFT')) {
    spotArduino.s = 'free';
    last = Date.now();
    logActivity('🟢 Vaga V01 liberada (sensor)');
    render();
    showToast('🟢 Vaga 01 liberada! (Sensor desocupado: LED Verde)');
  } else if (msg.includes('STATUS:RESERVED')) {
    spotArduino.s = 'res';
    last = Date.now();
    logActivity('🔵 Vaga V01 reservada (sensor)');
    render();
    showToast('🔵 Vaga 01 com reserva ativa! (LED Azul)');
  }
});

// =============================================================================
// TRAVA DE SEGURANÇA: ATUALIZAÇÕES VINDAS DO SERVIDOR (API / WEBSOCKET)
// Garante que pacotes recebidos do backend não sobrescrevam a vaga travada.
// =============================================================================
window.updateSpotFromServer = function(spotData) {
  if (!spotData || !spotData.id) return;
  const spotId = Number(spotData.id);

  // Se a vaga estiver com reserva ativa do usuário, ignora os dados do servidor
  if (isSpotLocked(spotId)) {
    console.log(`[Trava de Segurança] Atualização do servidor bloqueada para Vaga ${pad(spotId)}.`);
    return;
  }

  const p = spots.find(x => x.id === spotId);
  if (p && spotData.status) {
    p.s = spotData.status;
    last = Date.now();
    render();
  }
};

// =============================================================================
// REFRESH AUTOMÁTICO DE 10 SEGUNDOS COM TRAVA DE SEGURANÇA
// Atualiza periodicamente o painel de visão geral e estatísticas a cada 10 segundos.
// =============================================================================
function simularMovimento() {
  // =========================================================================
  // TRAVA DE SEGURANÇA: Filtra vagas ignorando qualquer vaga com reserva travada!
  // 'isSpotLocked(p.id)' garante que o sorteio ou refresh NUNCA selecione ou
  // modifique uma vaga reservada ativamente pelo usuário.
  // =========================================================================
  const c = spots.filter(p => !isSpotLocked(p.id) && p.s !== 'res' && (!ArduinoSerial.isConnected || p.id !== ARDUINO_SPOT_ID));
  if (!c.length) return;

  const p = c[Math.floor(Math.random() * c.length)];

  // Dupla proteção da trava de segurança
  if (isSpotLocked(p.id)) return;

  const freeSpots = spots.filter(p => p.s === 'free');
  let willBeBusy = p.s === 'free';
  // No pico noturno de Sexta-feira (19h-22h), o fluxo intenso mantém a ocupação entre 90% e 100%
  if (isFridayNightPeak && freeSpots.length >= 2) {
    willBeBusy = true; // Novos carros chegam prioritariamente no horário de pico
  }

  p.s = willBeBusy ? 'busy' : 'free';
  last = Date.now();
  logActivity(willBeBusy ? `🚗 Vaga ${pad(p.id)} ocupada` : `🟢 Vaga ${pad(p.id)} liberada`);
  render();
}

// Intervalo variável (6 a 15 s) para o movimento parecer natural
(function agendarMovimento() {
  setTimeout(() => {
    simularMovimento();
    agendarMovimento();
  }, 6000 + Math.random() * 9000);
})();

// Timer contínuo de atualização por segundo (Visão Geral e Estatísticas)
setInterval(() => {
  const s = Math.round((Date.now() - last) / 1000);
  const txt = s < 2 ? 'atualizado agora' : `atualizado há ${s} s`;
  if ($('#upd')) {
    $('#upd').textContent = txt;
  }
  if ($('#statsUpd')) {
    $('#statsUpd').textContent = 'Ao vivo · ' + txt;
  }
  // Atualiza só o "há X s" da lista, sem redesenhar os itens
  document.querySelectorAll('#statsLogList .log-time').forEach(el => {
    const at = Number(el.dataset.at);
    el.textContent = `${tempoRelativo(at)} · ${el.title}`;
  });
}, 1000);

// Inicialização da tela
render();
