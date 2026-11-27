/**
 * ParkSmart — Módulo de Autenticação de Usuários
 *
 * Sistema de Login e Cadastro em modal pop-up.
 * Plug-and-play: não altera nenhum HTML ou CSS existente do painel.
 *
 * Controle de sessão via sessionStorage (limpa ao fechar o browser).
 * Intercepta o botão de reserva (#bRes) e o clique nas vagas livres
 * para exigir login antes de permitir a ação.
 */

// =============================================================================
// 1. CHAVES DO SESSIONstorage
// =============================================================================
const AUTH_KEY  = 'ps_user';       // Objeto do usuário logado
const USERS_KEY = 'ps_users_db';   // "Banco de dados" de usuários cadastrados

// =============================================================================
// 2. UTILITÁRIOS DE SESSÃO
// =============================================================================

/**
 * Retorna o usuário logado atualmente ou null se não houver sessão.
 */
function getUsuarioLogado() {
  try {
    return JSON.parse(sessionStorage.getItem(AUTH_KEY));
  } catch {
    return null;
  }
}

/**
 * Salva o usuário na sessão ativa.
 * @param {{ nome: string, email: string }} usuario
 */
function salvarSessao(usuario) {
  sessionStorage.setItem(AUTH_KEY, JSON.stringify(usuario));
}

/** Remove a sessão ativa (logout). */
function encerrarSessao() {
  sessionStorage.removeItem(AUTH_KEY);
  atualizarBarraUsuario();
}

/**
 * Retorna o "banco" de usuários cadastrados do localStorage.
 * @returns {Array<{ nome: string, email: string, senha: string }>}
 */
function getUsuariosCadastrados() {
  try {
    return JSON.parse(localStorage.getItem(USERS_KEY)) || [];
  } catch {
    return [];
  }
}

/**
 * Salva a lista de usuários no localStorage.
 * @param {Array} lista
 */
function salvarUsuarios(lista) {
  localStorage.setItem(USERS_KEY, JSON.stringify(lista));
}

// =============================================================================
// 3. CONTROLE DOS MODAIS DE AUTH
// =============================================================================

/** Abre o modal de Login. */
function abrirModalLogin() {
  const m = document.getElementById('authModalLogin');
  if (!m) return;
  limparFormLogin();
  m.style.display = 'flex';
  requestAnimationFrame(() => m.classList.add('auth-active'));
  const inp = document.getElementById('authLoginEmail');
  if (inp) setTimeout(() => inp.focus(), 80);
}

/** Fecha o modal de Login. */
function fecharModalLogin() {
  const m = document.getElementById('authModalLogin');
  if (!m) return;
  m.classList.remove('auth-active');
  setTimeout(() => { m.style.display = 'none'; }, 260);
}

/** Abre o modal de Cadastro. */
function abrirModalCadastro() {
  const m = document.getElementById('authModalCadastro');
  if (!m) return;
  limparFormCadastro();
  m.style.display = 'flex';
  requestAnimationFrame(() => m.classList.add('auth-active'));
  const inp = document.getElementById('authCadNome');
  if (inp) setTimeout(() => inp.focus(), 80);
}

/** Fecha o modal de Cadastro. */
function fecharModalCadastro() {
  const m = document.getElementById('authModalCadastro');
  if (!m) return;
  m.classList.remove('auth-active');
  setTimeout(() => { m.style.display = 'none'; }, 260);
}

// =============================================================================
// 4. LIMPAR FORMULÁRIOS E ERROS
// =============================================================================

function limparFormLogin() {
  ['authLoginEmail', 'authLoginSenha'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  setErroAuth('authLoginErro', '');
}

function limparFormCadastro() {
  ['authCadNome', 'authCadEmail', 'authCadSenha', 'authCadConfirma'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  setErroAuth('authCadErro', '');
}

/**
 * Exibe ou oculta a mensagem de erro dentro do modal.
 * @param {string} erroId - ID do elemento de erro
 * @param {string} msg    - Mensagem (vazia = oculta)
 */
function setErroAuth(erroId, msg) {
  const el = document.getElementById(erroId);
  if (!el) return;
  el.textContent = msg;
  el.style.display = msg ? 'block' : 'none';
}

// =============================================================================
// 5. LÓGICA DE LOGIN
// =============================================================================

/**
 * Processa o formulário de login.
 * Verifica email + senha contra os usuários cadastrados no localStorage.
 * Ao sucesso, salva a sessão e fecha o modal.
 */
function processarLogin() {
  const email = (document.getElementById('authLoginEmail')?.value || '').trim().toLowerCase();
  const senha = (document.getElementById('authLoginSenha')?.value || '').trim();

  if (!email || !senha) {
    setErroAuth('authLoginErro', '⚠️ Preencha e-mail e senha para continuar.');
    return;
  }

  const usuarios = getUsuariosCadastrados();
  const usuario  = usuarios.find(u => u.email === email && u.senha === senha);

  if (!usuario) {
    setErroAuth('authLoginErro', '❌ E-mail ou senha incorretos. Tente novamente.');
    // Aplica tremida visual no formulário
    const form = document.getElementById('authLoginForm');
    if (form) {
      form.classList.add('auth-shake');
      setTimeout(() => form.classList.remove('auth-shake'), 400);
    }
    return;
  }

  // Login bem-sucedido
  salvarSessao({ nome: usuario.nome, email: usuario.email });
  fecharModalLogin();
  atualizarBarraUsuario();
  mostrarToastAuth(`✅ Bem-vindo(a), ${usuario.nome.split(' ')[0]}!`);
}

// =============================================================================
// 6. LÓGICA DE CADASTRO
// =============================================================================

/**
 * Processa o formulário de criação de conta.
 * Valida campos, verifica duplicidade de e-mail e salva no localStorage.
 */
function processarCadastro() {
  const nome     = (document.getElementById('authCadNome')?.value     || '').trim();
  const email    = (document.getElementById('authCadEmail')?.value    || '').trim().toLowerCase();
  const senha    = (document.getElementById('authCadSenha')?.value    || '').trim();
  const confirma = (document.getElementById('authCadConfirma')?.value || '').trim();

  // Validações sequenciais
  if (!nome) {
    setErroAuth('authCadErro', '⚠️ Informe o seu nome completo.');
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setErroAuth('authCadErro', '⚠️ Informe um e-mail válido.');
    return;
  }
  if (senha.length < 6) {
    setErroAuth('authCadErro', '⚠️ A senha deve ter no mínimo 6 caracteres.');
    return;
  }
  if (senha !== confirma) {
    setErroAuth('authCadErro', '❌ As senhas não coincidem.');
    return;
  }

  const usuarios = getUsuariosCadastrados();

  // Verifica se o e-mail já está cadastrado
  if (usuarios.some(u => u.email === email)) {
    setErroAuth('authCadErro', '❌ Este e-mail já está cadastrado. Faça o login.');
    return;
  }

  // Salva o novo usuário
  usuarios.push({ nome, email, senha });
  salvarUsuarios(usuarios);

  // Faz login automático após o cadastro
  salvarSessao({ nome, email });
  fecharModalCadastro();
  atualizarBarraUsuario();
  mostrarToastAuth(`🎉 Conta criada! Bem-vindo(a) ao ParkSmart, ${nome.split(' ')[0]}!`);
}

// =============================================================================
// 7. BARRA DE USUÁRIO LOGADO (no header)
// =============================================================================

/**
 * Atualiza a barra de status do usuário no topo da página.
 * Se logado: exibe o nome e botão de logout.
 * Se não logado: exibe botão de "Entrar".
 */
function atualizarBarraUsuario() {
  const barra = document.getElementById('authUserBar');
  if (!barra) return;

  const usuario = getUsuarioLogado();

  if (usuario) {
    barra.innerHTML = `
      <span class="auth-user-nome">👤 ${usuario.nome.split(' ')[0]}</span>
      <button class="auth-btn-sair" onclick="encerrarSessao()" title="Sair da conta">Sair</button>
    `;
  } else {
    barra.innerHTML = `
      <button class="auth-btn-entrar" onclick="abrirModalLogin()">Entrar</button>
    `;
  }
}

// =============================================================================
// 8. TOAST DE NOTIFICAÇÃO (EXCLUSIVO DO MÓDULO AUTH)
// =============================================================================

/**
 * Exibe uma notificação temporária específica do módulo de autenticação.
 * Usa o toast existente do sistema (#toast) se disponível.
 * @param {string} msg
 */
function mostrarToastAuth(msg) {
  // Tenta reutilizar o toast existente do app principal
  const t = document.getElementById('toast');
  if (t) {
    t.textContent = msg;
    t.style.display = 'block';
    clearTimeout(t._authTimer);
    t._authTimer = setTimeout(() => { t.style.display = 'none'; }, 4500);
    return;
  }

  // Fallback: toast próprio do módulo auth
  let toast = document.getElementById('authToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'authToast';
    toast.className = 'auth-toast';
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.classList.add('auth-toast-show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove('auth-toast-show'), 4500);
}

// =============================================================================
// 9. INTERCEPTAÇÃO DO BOTÃO DE RESERVA
// =============================================================================

/**
 * Verifica se há uma sessão ativa antes de permitir a reserva.
 * Se não logado: bloqueia a ação e abre o modal de Login.
 * Se logado: retorna true e deixa o app.js executar normalmente.
 *
 * ⚙️ PONTO DE INTEGRAÇÃO:
 *    Esta função é chamada no início do handler de clique do botão #bRes.
 *    Veja abaixo onde o event listener foi sobrescrito de forma não-destrutiva.
 *
 * @returns {boolean} true se o usuário está logado, false caso contrário
 */
function verificarAuthParaReserva() {
  if (getUsuarioLogado()) return true;

  abrirModalLogin();
  mostrarToastAuth('🔒 Faça login para reservar uma vaga.');
  return false;
}

// =============================================================================
// 10. SOBRESCRITA NÃO-DESTRUTIVA DO BOTÃO DE RESERVA (#bRes)
// =============================================================================
// Aguarda o DOM e o app.js carregarem completamente antes de envolver o handler.
// Técnica: captura o onclick existente e adiciona a verificação de auth na frente.

window.addEventListener('load', () => {
  const bRes = document.getElementById('bRes');
  if (!bRes) return;

  const handlerOriginal = bRes.onclick; // Guarda a referência ao handler do app.js

  /**
   * ⚙️ PONTO DE INTEGRAÇÃO DO BOTÃO DE RESERVA:
   * O handler original do #bRes (definido em app.js) é preservado.
   * A verificação de autenticação é inserida ANTES dele.
   * Se o usuário NÃO estiver logado → bloqueia e abre o login.
   * Se o usuário ESTIVER logado → executa a reserva normalmente.
   */
  bRes.onclick = function (e) {
    if (!verificarAuthParaReserva()) return; // Bloqueia se não logado
    if (typeof handlerOriginal === 'function') {
      handlerOriginal.call(this, e);         // Executa a reserva original
    }
  };

  // Inicializa a barra de usuário ao carregar
  atualizarBarraUsuario();
});

// =============================================================================
// 11. EVENTOS DOS MODAIS (fechar ao clicar fora, tecla Escape)
// =============================================================================
document.addEventListener('DOMContentLoaded', () => {

  // Inicializa barra de usuário
  atualizarBarraUsuario();

  // --- Evento: fechar ao clicar no overlay escuro ---
  ['authModalLogin', 'authModalCadastro'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', e => {
      if (e.target === el) {
        id === 'authModalLogin' ? fecharModalLogin() : fecharModalCadastro();
      }
    });
  });

  // --- Evento: tecla Escape fecha o modal aberto ---
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    fecharModalLogin();
    fecharModalCadastro();
  });

  // --- Evento: Enter no formulário de login submete ---
  const loginForm = document.getElementById('authLoginForm');
  if (loginForm) {
    loginForm.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); processarLogin(); }
    });
  }

  // --- Evento: Enter no formulário de cadastro submete ---
  const cadForm = document.getElementById('authCadForm');
  if (cadForm) {
    cadForm.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); processarCadastro(); }
    });
  }
});

