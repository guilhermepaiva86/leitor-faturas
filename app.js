let dadosFaturasAcumulados = [];
let editandoId = null;
let chartBarrasInstance = null;
let chartPizzaInstance = null;
const chartsSection = document.getElementById('chartsSection');

const SUPABASE_URL = 'https://nloaqtmynecdrnapvowp.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_ddKApmgnkq9HG4Z3wZRPAw_vAnEmTum';
const supabaseClient = window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
  : null;

const fileInput = document.getElementById('fileInput');
const dropZone = document.getElementById('dropZone');
const fileInfo = document.getElementById('fileInfo');
const summarySection = document.getElementById('summarySection');
const tableSection = document.getElementById('tableSection');
const formManual = document.getElementById('formManual');
const filtrosSection = document.getElementById('filtrosSection');
const entradaSection = document.getElementById('entradaSection');

// --- FILTROS DE VISUALIZAÇÃO ---
const CHAVE_STORAGE_FILTROS = 'leitorFaturas.filtros';

const PRESETS_POR_BASE = {
  fatura: [
    { id: 'ultima', rotulo: 'Última fatura' },
    { id: 'u3', rotulo: 'Últimas 3' },
    { id: 'u6', rotulo: 'Últimas 6' },
    { id: 'u12', rotulo: 'Últimas 12' },
    { id: 'ano', rotulo: 'Este ano' },
    { id: 'tudo', rotulo: 'Tudo' },
    { id: 'proximas', rotulo: 'Próximas faturas' },
    { id: 'personalizado', rotulo: 'Personalizado' }
  ],
  data: [
    { id: 'd30', rotulo: 'Últimos 30 dias' },
    { id: 'd90', rotulo: 'Últimos 90 dias' },
    { id: 'ano', rotulo: 'Este ano' },
    { id: 'd365', rotulo: 'Último ano' },
    { id: 'tudo', rotulo: 'Tudo' },
    { id: 'personalizado', rotulo: 'Personalizado' }
  ]
};

const PRESET_PADRAO = { fatura: 'ultima', data: 'd30' };

function criarFiltrosPadrao() {
  return {
    base: 'fatura',
    preset: PRESET_PADRAO.fatura,
    incluirDebito: true,
    faturaDe: '',
    faturaAte: '',
    dataDe: '',
    dataAte: '',
    categorias: null, // null = todas; array = somente as selecionadas
    tipo: 'todos',
    parcelado: 'todos',
    projecoes: 'incluir', // incluir | ocultar | somente
    busca: ''
  };
}

let filtros = carregarFiltrosSalvos();

function carregarFiltrosSalvos() {
  const padrao = criarFiltrosPadrao();
  try {
    const salvo = JSON.parse(window.localStorage.getItem(CHAVE_STORAGE_FILTROS) || 'null');
    if (!salvo || typeof salvo !== 'object') return padrao;

    const f = { ...padrao, ...salvo };
    if (!PRESETS_POR_BASE[f.base]) f.base = padrao.base;
    if (!PRESETS_POR_BASE[f.base].some(p => p.id === f.preset)) f.preset = PRESET_PADRAO[f.base];
    if (f.categorias !== null && !Array.isArray(f.categorias)) f.categorias = null;
    if (!['todos', 'gastos', 'creditos'].includes(f.tipo)) f.tipo = 'todos';
    if (!['todos', 'sim', 'nao'].includes(f.parcelado)) f.parcelado = 'todos';
    if (!['incluir', 'ocultar', 'somente'].includes(f.projecoes)) f.projecoes = 'incluir';
    f.incluirDebito = f.incluirDebito !== false;
    f.busca = String(f.busca || '');
    return f;
  } catch {
    return padrao;
  }
}

function salvarFiltros() {
  try {
    window.localStorage.setItem(CHAVE_STORAGE_FILTROS, JSON.stringify(filtros));
  } catch {
    // localStorage indisponível (ex.: modo privado): os filtros só não persistem.
  }
}

// "MM/AAAA" -> "AAAA-MM" (comparável como texto); outros valores -> ''
function chaveDaFatura(fatura) {
  const match = String(fatura || '').trim().match(/^(\d{1,2})\/(\d{4})$/);
  if (!match) return '';
  return `${match[2]}-${match[1].padStart(2, '0')}`;
}

function rotuloDaChave(chave) {
  const [a, m] = String(chave).split('-');
  return `${m}/${a}`;
}

function deslocarChaveMes(chave, deltaMeses) {
  const [a, m] = chave.split('-').map(Number);
  const d = new Date(a, m - 1 + deltaMeses, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function ehDebito(linha) {
  return /^d[eé]bito$/i.test(String(linha.fatura || '').trim());
}

// Mês de competência na base Fatura: a própria fatura; para DÉBITO, o mês da data da compra.
function competenciaDaLinha(linha) {
  if (ehDebito(linha)) return normalizarDataISO(linha.data).slice(0, 7);
  return chaveDaFatura(linha.fatura);
}

// apenasReais: ignora as projeções (que ocupam faturas futuras)
function listarChavesFaturas(dados, apenasReais = false) {
  const chaves = new Set();
  dados.forEach(linha => {
    if (apenasReais && ehProjecao(linha)) return;
    const chave = chaveDaFatura(linha.fatura);
    if (chave) chaves.add(chave);
  });
  return [...chaves].sort();
}

function subtrairDiasISO(dias) {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  return formatarDataISO(d);
}

// Converte o preset escolhido em um intervalo { de, ate } (limites vazios = abertos)
function calcularIntervalo(f, dados) {
  if (f.base === 'fatura') {
    // "Última fatura" é a última fatura real, não a última com parcelas projetadas.
    const chaves = listarChavesFaturas(dados, true);
    const ultima = chaves[chaves.length - 1] || '';
    const anoAtual = new Date().getFullYear();

    switch (f.preset) {
      case 'ultima': return { de: ultima, ate: ultima };
      case 'u3': return ultima ? { de: deslocarChaveMes(ultima, -2), ate: ultima } : { de: '', ate: '' };
      case 'u6': return ultima ? { de: deslocarChaveMes(ultima, -5), ate: ultima } : { de: '', ate: '' };
      case 'u12': return ultima ? { de: deslocarChaveMes(ultima, -11), ate: ultima } : { de: '', ate: '' };
      case 'ano': return { de: `${anoAtual}-01`, ate: `${anoAtual}-12` };
      case 'proximas': return ultima ? { de: deslocarChaveMes(ultima, 1), ate: '' } : { de: '', ate: '' };
      case 'personalizado': return { de: f.faturaDe, ate: f.faturaAte };
      default: return { de: '', ate: '' };
    }
  }

  switch (f.preset) {
    case 'd30': return { de: subtrairDiasISO(30), ate: '' };
    case 'd90': return { de: subtrairDiasISO(90), ate: '' };
    case 'd365': return { de: subtrairDiasISO(365), ate: '' };
    case 'ano': return { de: `${new Date().getFullYear()}-01-01`, ate: '' };
    case 'personalizado': return { de: f.dataDe, ate: f.dataAte };
    default: return { de: '', ate: '' };
  }
}

function normalizarTextoBusca(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

function aplicarFiltros(dados, f) {
  const { de, ate } = calcularIntervalo(f, dados);
  const categoriasSelecionadas = Array.isArray(f.categorias) ? new Set(f.categorias) : null;
  const busca = normalizarTextoBusca(f.busca);

  return dados.filter(linha => {
    if (f.projecoes === 'ocultar' && ehProjecao(linha)) return false;
    if (f.projecoes === 'somente' && !ehProjecao(linha)) return false;

    if (f.base === 'fatura') {
      if (!f.incluirDebito && ehDebito(linha)) return false;
      if (de || ate) {
        const competencia = competenciaDaLinha(linha);
        if (!competencia) return false;
        if (de && competencia < de) return false;
        if (ate && competencia > ate) return false;
      }
    } else if (de || ate) {
      const dataISO = normalizarDataISO(linha.data);
      if (!dataISO) return false;
      if (de && dataISO < de) return false;
      if (ate && dataISO > ate) return false;
    }

    if (categoriasSelecionadas && !categoriasSelecionadas.has((linha.categoria || 'Outros').trim())) {
      return false;
    }

    const valor = Number(linha.valor || 0);
    if (f.tipo === 'gastos' && valor <= 0) return false;
    if (f.tipo === 'creditos' && valor >= 0) return false;

    if (f.parcelado === 'sim' && !linha.parcelado) return false;
    if (f.parcelado === 'nao' && linha.parcelado) return false;

    if (busca && !normalizarTextoBusca(linha.descricao).includes(busca)) return false;

    return true;
  });
}

function listarCategoriasParaFiltro(dados) {
  const categorias = obterCategoriasDisponiveis();
  dados.forEach(linha => {
    const cat = (linha.categoria || 'Outros').trim();
    if (!categorias.includes(cat)) categorias.push(cat);
  });
  return categorias;
}

function atualizarFiltros(alteracoes) {
  filtros = { ...filtros, ...alteracoes };
  salvarFiltros();
  exibirDashboard();
}

function isolarCategoria(categoria) {
  const jaIsolada = Array.isArray(filtros.categorias)
    && filtros.categorias.length === 1
    && filtros.categorias[0] === categoria;
  atualizarFiltros({ categorias: jaIsolada ? null : [categoria] });
}

function alternarCategoriaFiltro(categoria, todasCategorias) {
  const selecionadas = new Set(filtros.categorias ?? todasCategorias);
  if (selecionadas.has(categoria)) {
    selecionadas.delete(categoria);
  } else {
    selecionadas.add(categoria);
  }

  const todasMarcadas = todasCategorias.every(cat => selecionadas.has(cat));
  atualizarFiltros({ categorias: todasMarcadas ? null : todasCategorias.filter(cat => selecionadas.has(cat)) });
}

function preencherSelectFaturas(selectEl, chaves, valorAtual, rotuloVazio) {
  selectEl.innerHTML = '';
  const vazio = document.createElement('option');
  vazio.value = '';
  vazio.textContent = rotuloVazio;
  selectEl.appendChild(vazio);

  [...chaves].reverse().forEach(chave => {
    const option = document.createElement('option');
    option.value = chave;
    option.textContent = rotuloDaChave(chave);
    selectEl.appendChild(option);
  });

  selectEl.value = chaves.includes(valorAtual) ? valorAtual : '';
}

// Sincroniza os controles da barra de filtros com o estado atual
function renderizarFiltros(totalGeral, totalFiltrado) {
  document.querySelectorAll('input[name="filtroBase"]').forEach(radio => {
    radio.checked = radio.value === filtros.base;
  });

  document.getElementById('filtroDebitoWrap').classList.toggle('hidden', filtros.base !== 'fatura');
  document.getElementById('filtroIncluirDebito').checked = filtros.incluirDebito;

  const presetsEl = document.getElementById('filtroPresets');
  presetsEl.innerHTML = '';
  PRESETS_POR_BASE[filtros.base].forEach(preset => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip${preset.id === filtros.preset ? ' ativo' : ''}`;
    btn.textContent = preset.rotulo;
    btn.setAttribute('aria-pressed', String(preset.id === filtros.preset));
    btn.addEventListener('click', () => atualizarFiltros({ preset: preset.id }));
    presetsEl.appendChild(btn);
  });

  const personalizado = filtros.preset === 'personalizado';
  const blocoPersonalizado = document.getElementById('filtroPersonalizado');
  blocoPersonalizado.classList.toggle('hidden', !personalizado);
  blocoPersonalizado.querySelectorAll('[data-base]').forEach(campo => {
    campo.classList.toggle('hidden', campo.dataset.base !== filtros.base);
  });

  if (personalizado && filtros.base === 'fatura') {
    const chaves = listarChavesFaturas(dadosFaturasAcumulados);
    preencherSelectFaturas(document.getElementById('filtroFaturaDe'), chaves, filtros.faturaDe, 'Mais antiga');
    preencherSelectFaturas(document.getElementById('filtroFaturaAte'), chaves, filtros.faturaAte, 'Mais recente');
  }
  document.getElementById('filtroDataDe').value = filtros.dataDe;
  document.getElementById('filtroDataAte').value = filtros.dataAte;

  const todasCategorias = listarCategoriasParaFiltro(dadosFaturasAcumulados);
  const selecionadas = new Set(filtros.categorias ?? todasCategorias);
  const categoriasEl = document.getElementById('filtroCategorias');
  categoriasEl.innerHTML = '';
  todasCategorias.forEach(cat => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip${selecionadas.has(cat) ? ' ativo' : ''}`;
    btn.textContent = cat;
    btn.setAttribute('aria-pressed', String(selecionadas.has(cat)));
    btn.addEventListener('click', () => alternarCategoriaFiltro(cat, todasCategorias));
    categoriasEl.appendChild(btn);
  });

  document.getElementById('filtroTipo').value = filtros.tipo;
  document.getElementById('filtroParcelado').value = filtros.parcelado;
  document.getElementById('filtroProjecoes').value = filtros.projecoes;

  const buscaEl = document.getElementById('filtroBusca');
  if (buscaEl.value !== filtros.busca) buscaEl.value = filtros.busca;

  document.getElementById('filtroContador').textContent =
    `Mostrando ${totalFiltrado} de ${totalGeral} lançamentos`;
}

// Liga os eventos dos controles fixos (uma vez só)
function inicializarFiltros() {
  document.querySelectorAll('input[name="filtroBase"]').forEach(radio => {
    radio.addEventListener('change', () => {
      if (radio.checked) atualizarFiltros({ base: radio.value, preset: PRESET_PADRAO[radio.value] });
    });
  });

  document.getElementById('filtroIncluirDebito')
    .addEventListener('change', (e) => atualizarFiltros({ incluirDebito: e.target.checked }));
  document.getElementById('filtroFaturaDe')
    .addEventListener('change', (e) => atualizarFiltros({ faturaDe: e.target.value }));
  document.getElementById('filtroFaturaAte')
    .addEventListener('change', (e) => atualizarFiltros({ faturaAte: e.target.value }));
  document.getElementById('filtroDataDe')
    .addEventListener('change', (e) => atualizarFiltros({ dataDe: normalizarDataISO(e.target.value) }));
  document.getElementById('filtroDataAte')
    .addEventListener('change', (e) => atualizarFiltros({ dataAte: normalizarDataISO(e.target.value) }));
  document.getElementById('filtroCategoriasTodas')
    .addEventListener('click', () => atualizarFiltros({ categorias: null }));
  document.getElementById('filtroCategoriasNenhuma')
    .addEventListener('click', () => atualizarFiltros({ categorias: [] }));
  document.getElementById('filtroTipo')
    .addEventListener('change', (e) => atualizarFiltros({ tipo: e.target.value }));
  document.getElementById('filtroParcelado')
    .addEventListener('change', (e) => atualizarFiltros({ parcelado: e.target.value }));
  document.getElementById('filtroProjecoes')
    .addEventListener('change', (e) => atualizarFiltros({ projecoes: e.target.value }));
  document.getElementById('filtroBusca')
    .addEventListener('input', (e) => atualizarFiltros({ busca: e.target.value }));
  document.getElementById('filtroLimpar')
    .addEventListener('click', () => atualizarFiltros(criarFiltrosPadrao()));
}

function formatarBRL(valor) {
  return Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function atualizarIndicadores(dados) {
  let totalGasto = 0;
  let totalCreditos = 0;
  let totalProjetado = 0;
  const gastoPorCategoria = {};

  dados.forEach(linha => {
    const valor = Number(linha.valor || 0);
    if (ehProjecao(linha)) totalProjetado += valor;
    if (valor > 0) {
      totalGasto += valor;
      const cat = (linha.categoria || 'Outros').trim();
      gastoPorCategoria[cat] = (gastoPorCategoria[cat] || 0) + valor;
    } else if (valor < 0) {
      totalCreditos += valor;
    }
  });

  const [maiorCategoria, maiorValor] = Object.entries(gastoPorCategoria)
    .sort((a, b) => b[1] - a[1])[0] || [];

  document.getElementById('kpiTotalGasto').textContent = formatarBRL(totalGasto);
  document.getElementById('kpiCreditos').textContent = formatarBRL(totalCreditos);
  document.getElementById('kpiQtdLancamentos').textContent = dados.length;
  document.getElementById('kpiProjetado').textContent = formatarBRL(totalProjetado);
  document.getElementById('kpiMaiorCategoria').textContent = maiorCategoria
    ? `${maiorCategoria} · ${((maiorValor / totalGasto) * 100).toFixed(0)}%`
    : '-';
}

document.addEventListener('DOMContentLoaded', () => {
  popularSelectCategorias(document.getElementById('manualCategoria'), 'Outros');
  alternarCamposManualParcela();
  inicializarFiltros();
  inicializarAutenticacao();

  const inputDescricaoManual = document.getElementById('manualDescricao');
  if (inputDescricaoManual) {
    inputDescricaoManual.addEventListener('input', sincronizarParcelaPelaDescricaoManual);
  }

  if (formManual) {
    formManual.addEventListener('submit', inserirManualmente);
  }

  // Máscara de moeda: delegada no document para cobrir também o input de edição da tabela,
  // que é recriado a cada renderização.
  document.addEventListener('input', (e) => {
    if (e.target.matches('input.input-moeda')) aplicarMascaraMoeda(e.target);
  });
});

// --- MÁSCARA DE MOEDA (R$) ---

// Formata um número no padrão brasileiro: 1234.5 -> "1.234,50" (negativos com "-" à frente)
function formatarValorMoeda(valor) {
  const num = Number(valor || 0);
  const texto = Math.abs(num).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return num < 0 ? `-${texto}` : texto;
}

// Formata enquanto o usuário digita: os dígitos entram pela direita como centavos
// (1 -> 0,01; 12 -> 0,12; 123 -> 1,23; 123456 -> 1.234,56). Um "-" em qualquer
// posição torna o valor negativo (créditos/estornos); digitar "-" de novo remove o sinal.
function aplicarMascaraMoeda(input) {
  const bruto = input.value;
  const qtdSinais = (bruto.match(/-/g) || []).length;
  const negativo = qtdSinais % 2 === 1;
  const digitos = bruto.replace(/\D/g, '').replace(/^0+/, '');

  if (!digitos) {
    input.value = negativo ? '-' : '';
    return;
  }

  const centavos = parseInt(digitos.slice(-15), 10); // limita para não perder precisão
  input.value = formatarValorMoeda((negativo ? -centavos : centavos) / 100);
  input.setSelectionRange(input.value.length, input.value.length);
}

// --- AUTENTICAÇÃO (MAGIC LINK) ---
// A proteção real dos dados é feita pelo RLS no Supabase (ver supabase/rls.sql);
// esta camada apenas controla o que a interface exibe.
let usuarioAtualId = null;

function inicializarAutenticacao() {
  const loginSection = document.getElementById('loginSection');
  const appContent = document.getElementById('appContent');
  const sessaoUsuario = document.getElementById('sessaoUsuario');
  const sessaoEmail = document.getElementById('sessaoEmail');
  const formLogin = document.getElementById('formLogin');
  const loginEmail = document.getElementById('loginEmail');
  const loginStatus = document.getElementById('loginStatus');
  const btnLogin = document.getElementById('btnLogin');
  const btnSair = document.getElementById('btnSair');

  if (!supabaseClient) {
    loginSection.classList.remove('hidden');
    loginStatus.textContent = 'Não foi possível carregar o Supabase. Verifique sua conexão.';
    loginStatus.classList.add('erro');
    formLogin.classList.add('hidden');
    return;
  }

  function definirStatus(texto, erro = false) {
    loginStatus.textContent = texto;
    loginStatus.classList.toggle('erro', erro);
  }

  function aplicarSessao(session) {
    const usuario = session ? session.user : null;
    const novoId = usuario ? usuario.id : null;

    if (usuario) {
      loginSection.classList.add('hidden');
      appContent.classList.remove('hidden');
      sessaoEmail.textContent = usuario.email || '';
      sessaoUsuario.classList.remove('hidden');
    } else {
      appContent.classList.add('hidden');
      sessaoUsuario.classList.add('hidden');
      loginSection.classList.remove('hidden');
      dadosFaturasAcumulados = [];
      fileInfo.classList.add('hidden');
    }

    // Recarrega apenas quando o usuário muda (evita recarregar a cada renovação de token).
    if (novoId && novoId !== usuarioAtualId) {
      // Fora do callback de onAuthStateChange, conforme recomendado pelo supabase-js.
      setTimeout(carregarDadosDoBanco, 0);
    }
    usuarioAtualId = novoId;
  }

  supabaseClient.auth.onAuthStateChange((_evento, session) => aplicarSessao(session));

  formLogin.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = loginEmail.value.trim();
    if (!email) return;

    btnLogin.disabled = true;
    definirStatus('Enviando…');

    const { error } = await supabaseClient.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: false,
        emailRedirectTo: window.location.origin + window.location.pathname
      }
    });

    btnLogin.disabled = false;
    if (error) {
      // Não revela se o e-mail está ou não cadastrado.
      console.error('Erro no login:', error);
      definirStatus(error.status === 429
        ? 'Muitas tentativas. Aguarde alguns minutos e tente novamente.'
        : 'Não foi possível enviar o link. Confira o e-mail ou fale com o administrador.', true);
      return;
    }
    definirStatus('Pronto! Abra o link enviado para o seu e-mail neste dispositivo.');
  });

  btnSair.addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
  });
}

function atualizarGraficos(dados) {
  if (!chartsSection || typeof Chart === 'undefined') return;

  if (!dados || dados.length === 0) {
    chartsSection.classList.add('hidden');
    if (chartBarrasInstance) {
      chartBarrasInstance.destroy();
      chartBarrasInstance = null;
    }
    if (chartPizzaInstance) {
      chartPizzaInstance.destroy();
      chartPizzaInstance = null;
    }
    return;
  }

  // Agrupa gastos (valores > 0) por categoria
  const totaisPorCategoria = {};
  dados.forEach(item => {
    const valor = Number(item.valor || 0);
    if (valor <= 0) return; // Ignora estornos/pagamentos negativos nos gráficos de gasto
    const cat = (item.categoria || 'Outros').trim();
    totaisPorCategoria[cat] = (totaisPorCategoria[cat] || 0) + valor;
  });

  const entradasOrdenadas = Object.entries(totaisPorCategoria)
    .sort((a, b) => b[1] - a[1]);

  if (entradasOrdenadas.length === 0) {
    chartsSection.classList.add('hidden');
    return;
  }

  const labels = entradasOrdenadas.map(([cat]) => cat);
  const valores = entradasOrdenadas.map(([, total]) => Number(total.toFixed(2)));
  const totalGeral = valores.reduce((acc, v) => acc + v, 0);

  const paletaCores = [
    '#2563eb',
    '#059669',
    '#d97706',
    '#7c3aed',
    '#dc2626',
    '#0891b2',
    '#4f46e5',
    '#64748b'
  ];
  const cores = labels.map((_, idx) => paletaCores[idx % paletaCores.length]);

  chartsSection.classList.remove('hidden');

  const ctxBarras = document.getElementById('graficoBarrasCategoria');
  const ctxPizza = document.getElementById('graficoPizzaCategoria');

  if (chartBarrasInstance) chartBarrasInstance.destroy();
  if (chartPizzaInstance) chartPizzaInstance.destroy();

  if (ctxBarras) {
    chartBarrasInstance = new Chart(ctxBarras, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: 'Gasto (R$)',
          data: valores,
          backgroundColor: cores,
          borderRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_evt, elementos) => {
          if (elementos.length > 0) isolarCategoria(labels[elementos[0].index]);
        },
        onHover: (evt, elementos) => {
          if (evt.native) evt.native.target.style.cursor = elementos.length > 0 ? 'pointer' : 'default';
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => ` R$ ${Number(ctx.parsed.y || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
            }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              callback: (val) => `R$ ${Number(val).toLocaleString('pt-BR')}`
            }
          }
        }
      }
    });
  }

  if (ctxPizza) {
    chartPizzaInstance = new Chart(ctxPizza, {
      type: 'pie',
      data: {
        labels,
        datasets: [{
          data: valores,
          backgroundColor: cores,
          borderWidth: 2,
          borderColor: '#ffffff'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_evt, elementos) => {
          if (elementos.length > 0) isolarCategoria(labels[elementos[0].index]);
        },
        onHover: (evt, elementos) => {
          if (evt.native) evt.native.target.style.cursor = elementos.length > 0 ? 'pointer' : 'default';
        },
        plugins: {
          legend: {
            position: 'bottom',
            labels: { boxWidth: 12, padding: 12 }
          },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const val = Number(ctx.parsed || 0);
                const pct = totalGeral > 0 ? ((val / totalGeral) * 100).toFixed(1) : '0.0';
                const valFmt = val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                return ` ${ctx.label}: R$ ${valFmt} (${pct}%)`;
              }
            }
          }
        }
      }
    });
  }
}

// --- UPLOAD & DRAG AND DROP ---
fileInput.addEventListener('change', (e) => {
  if (e.target.files.length > 0) {
    processarArquivo(e.target.files[0]);
  }
});

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('drag-over');
});

dropZone.addEventListener('dragleave', () => {
  dropZone.classList.remove('drag-over');
});

dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  if (e.dataTransfer.files.length > 0) {
    processarArquivo(e.dataTransfer.files[0]);
  }
});

// --- 1. EXTRAIR ANO DO NOME DO ARQUIVO (Bradesco_ddmmYYYY_hhmmss.xls) ---
function extrairAnoDoNomeArquivo(nomeArquivo) {
  const match = String(nomeArquivo).match(/_(\d{2})(\d{2})(\d{4})_/);
  if (match) {
    return Number(match[3]);
  }

  const matchAno = String(nomeArquivo).match(/(20\d{2})/);
  return matchAno ? Number(matchAno[1]) : new Date().getFullYear();
}

// --- 2. CONVERTER TEXTO DE DATA ("DD/MM", "DD/MM/AAAA" ou "AAAA-MM-DD") EM OBJETO Date ---
function criarDataLocalValidada(ano, mes, dia) {
  if (!Number.isInteger(ano) || !Number.isInteger(mes) || !Number.isInteger(dia)) return null;
  if (ano < 1900 || ano > 2100 || mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;

  const dataObj = new Date(ano, mes - 1, dia);
  if (
    Number.isNaN(dataObj.getTime()) ||
    dataObj.getFullYear() !== ano ||
    dataObj.getMonth() !== mes - 1 ||
    dataObj.getDate() !== dia
  ) {
    return null;
  }

  return dataObj;
}

function parseDataLancamento(textoData, anoPadrao) {
  if (textoData instanceof Date) {
    return Number.isNaN(textoData.getTime()) ? null : textoData;
  }

  const limpo = String(textoData || '').trim();
  if (!limpo) return null;

  const matchISO = limpo.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (matchISO) {
    return criarDataLocalValidada(Number(matchISO[1]), Number(matchISO[2]), Number(matchISO[3]));
  }

  const partes = limpo.split('/');
  if (partes.length < 2) return null;

  const dia = Number(partes[0]);
  const mes = Number(partes[1]);
  const anoRaw = partes[2] ? Number(partes[2]) : Number(anoPadrao);
  const ano = anoRaw < 100 ? 2000 + anoRaw : anoRaw;

  return criarDataLocalValidada(ano, mes, dia);
}

function formatarDataISO(dataObj) {
  if (!(dataObj instanceof Date) || Number.isNaN(dataObj.getTime())) return '';
  const a = dataObj.getFullYear();
  const m = String(dataObj.getMonth() + 1).padStart(2, '0');
  const d = String(dataObj.getDate()).padStart(2, '0');
  return `${a}-${m}-${d}`;
}

function normalizarDataISO(valor) {
  if (!valor) return '';
  if (valor instanceof Date) {
    return formatarDataISO(valor);
  }

  const limpo = String(valor).trim();
  if (!limpo) return '';

  const matchISO = limpo.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (matchISO) {
    const dataObj = criarDataLocalValidada(Number(matchISO[1]), Number(matchISO[2]), Number(matchISO[3]));
    return formatarDataISO(dataObj);
  }

  const matchBR = limpo.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (matchBR) {
    const anoRaw = Number(matchBR[3]);
    const ano = anoRaw < 100 ? 2000 + anoRaw : anoRaw;
    const dataObj = criarDataLocalValidada(ano, Number(matchBR[2]), Number(matchBR[1]));
    return formatarDataISO(dataObj);
  }

  return '';
}

function formatarDataBR(valor) {
  if (!valor) return '';
  const dataObj = valor instanceof Date
    ? valor
    : parseDataLancamento(normalizarDataISO(valor));
  if (!(dataObj instanceof Date) || Number.isNaN(dataObj.getTime())) return '';
  const d = String(dataObj.getDate()).padStart(2, '0');
  const m = String(dataObj.getMonth() + 1).padStart(2, '0');
  const a = dataObj.getFullYear();
  return `${d}/${m}/${a}`;
}

function formatarMesAnoFatura(valor) {
  if (!valor) return '';
  if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
    const m = String(valor.getMonth() + 1).padStart(2, '0');
    const a = valor.getFullYear();
    return `${m}/${a}`;
  }

  const limpo = String(valor).trim();
  if (/^d[eé]bito$/i.test(limpo)) return 'DÉBITO';

  const matchMMAAAA = limpo.match(/^(\d{1,2})\s*[\/\-]\s*(\d{4})$/);
  if (matchMMAAAA) {
    const mes = Number(matchMMAAAA[1]);
    if (mes >= 1 && mes <= 12) {
      return `${String(mes).padStart(2, '0')}/${matchMMAAAA[2]}`;
    }
  }

  const matchAAAAMM = limpo.match(/^(\d{4})\s*[\/\-]\s*(\d{1,2})$/);
  if (matchAAAAMM) {
    const mes = Number(matchAAAAMM[2]);
    if (mes >= 1 && mes <= 12) {
      return `${String(mes).padStart(2, '0')}/${matchAAAAMM[1]}`;
    }
  }

  return '';
}

function solicitarMesAnoFatura() {
  while (true) {
    const resposta = window.prompt(
      'Não foi encontrado o mês e o ano da fatura.\nInforme no formato MM/AAAA (ex.: 12/2026) ou digite DÉBITO:'
    );

    if (resposta === null) {
      return null;
    }

    const formatada = formatarMesAnoFatura(resposta);
    if (formatada) {
      return formatada;
    }

    window.alert('Formato inválido. Use MM/AAAA (ex.: 12/2026) ou DÉBITO.');
  }
}

// --- 3. IDENTIFICAR PARCELAMENTO X/Y NA DESCRIÇÃO ---
function extrairParcelamento(descricao) {
  const texto = String(descricao || '');
  const match = texto.match(/(?:^|[^\d])(\d{1,2})\s*\/\s*(\d{1,2})(?!\d)/);

  if (!match) {
    return {
      parcelado: false,
      parcela_atual: null,
      total_parcelas: null
    };
  }

  const atual = parseInt(match[1], 10);
  const total = parseInt(match[2], 10);

  if (atual >= 1 && total > 1 && atual <= total) {
    return {
      parcelado: true,
      parcela_atual: atual,
      total_parcelas: total
    };
  }

  return {
    parcelado: false,
    parcela_atual: null,
    total_parcelas: null
  };
}

// --- LEITURA DA PLANILHA ---
function processarArquivo(file) {
  fileInfo.textContent = `Carregando: ${file.name}...`;
  fileInfo.classList.remove('hidden');

  const anoArquivo = extrairAnoDoNomeArquivo(file.name);
  const reader = new FileReader();

  reader.onload = async function (e) {
    try {
      const data = new Uint8Array(e.target.result);
      const isCsv = file.name.toLowerCase().endsWith('.csv');

      const workbook = isCsv
        ? XLSX.read(new TextDecoder('utf-8').decode(data), { type: 'string', FS: ';' })
        : XLSX.read(data, { type: 'array' });

      const primeiraAba = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[primeiraAba];

      const matrizLinhas = XLSX.utils.sheet_to_json(worksheet, {
        header: 1,
        defval: '',
        blankrows: false
      });

      const lancamentosBrutos = extrairGastosBradesco(matrizLinhas, anoArquivo);

      if (lancamentosBrutos.length === 0) {
        fileInfo.textContent = `⚠️ Nenhum lançamento no padrão de cartões foi encontrado em "${file.name}".`;
        return;
      }

      let dataMaisRecente = null;
      for (const item of lancamentosBrutos) {
        if (item._dataObj instanceof Date && !Number.isNaN(item._dataObj.getTime())) {
          if (!dataMaisRecente || item._dataObj.getTime() > dataMaisRecente.getTime()) {
            dataMaisRecente = item._dataObj;
          }
        }
      }

      let faturaRef = dataMaisRecente ? formatarMesAnoFatura(dataMaisRecente) : '';
      if (!faturaRef) {
        faturaRef = solicitarMesAnoFatura();
        if (!faturaRef) {
          fileInfo.textContent = '⚠️ Importação cancelada: mês e ano da fatura não informados.';
          return;
        }
      }

      const dadosNormalizados = lancamentosBrutos.map(({ _dataObj, valorUSD, ...rest }) => {
        const infoParcela = extrairParcelamento(rest.descricao);
        return {
          ...rest,
          fatura: faturaRef,
          parcelado: infoParcela.parcelado,
          parcela_atual: infoParcela.parcela_atual,
          total_parcelas: infoParcela.total_parcelas
        };
      });

      await salvarNoBanco(dadosNormalizados);
      await carregarDadosDoBanco();
      fileInfo.textContent = `✅ ${dadosNormalizados.length} lançamentos salvos de "${file.name}" • Fatura: ${faturaRef}`;
      exibirDashboard();
    } catch (erro) {
      console.error('Erro ao processar planilha:', erro);
      fileInfo.textContent = `❌ Erro ao ler ou salvar a planilha: ${erro.message || erro}`;
    }
  };

  reader.readAsArrayBuffer(file);
}

// --- EXTRATOR DO PADRÃO BRADESCO ---
function extrairGastosBradesco(matrizLinhas, anoArquivo) {
  const lancamentos = [];
  let cartaoAtual = null;
  let aguardandoCabecalho = false;
  let lendoItens = false;

  for (const linhaRaw of matrizLinhas) {
    if (!Array.isArray(linhaRaw)) continue;

    const cols = linhaRaw.map(c => String(c ?? '').trim());
    if (cols.every(c => c === '')) continue;

    const col0 = cols[0] || '';
    const col0Lower = col0.toLowerCase();
    const outrasColunasVazias = cols.slice(1).every(c => c === '');

    if (col0Lower.startsWith('total da fatura')) {
      break;
    }

    if (col0Lower.startsWith('total para ')) {
      cartaoAtual = null;
      aguardandoCabecalho = false;
      lendoItens = false;
      continue;
    }

    if (/^.+\s+-\s+\d{4}$/.test(col0) && outrasColunasVazias) {
      cartaoAtual = col0;
      aguardandoCabecalho = true;
      lendoItens = false;
      continue;
    }

    if (cartaoAtual && aguardandoCabecalho && col0Lower === 'data') {
      aguardandoCabecalho = false;
      lendoItens = true;
      continue;
    }

    if (cartaoAtual && lendoItens && /^\d{2}\/\d{2}(\/\d{2,4})?$/.test(col0)) {
      const descricao = (cols[1] || '').trim();
      const valorUsStr = cols[3] || '0';
      const valorBrlStr = cols[4] || '';

      if (!descricao || valorBrlStr === '') continue;
      if (ehMovimentoDeFatura(descricao)) continue;

      const dataObj = parseDataLancamento(col0, anoArquivo);
      if (!dataObj) continue;

      const valorBRL = parseValorBRL(valorBrlStr);
      const valorUSD = parseValorBRL(valorUsStr);

      lancamentos.push({
        cartao: cartaoAtual,
        data: formatarDataISO(dataObj),
        _dataObj: dataObj,
        descricao,
        categoria: categorizarPorTexto(descricao),
        valorUSD,
        valor: valorBRL
      });
    }
  }

  return lancamentos;
}

// Saldo anterior e pagamento da fatura anterior constam na planilha,
// mas não são lançamentos: não devem ser importados.
function ehMovimentoDeFatura(descricao) {
  const desc = String(descricao || '').trim().toUpperCase();
  return desc.startsWith('SALDO ANTERIOR') || /^PAGTO\b/.test(desc);
}

function parseValorBRL(valorStr) {
  let s = String(valorStr).replace(/R\$/gi, '').trim();
  if (!s) return 0;

  const negativo = s.startsWith('-') || s.endsWith('-');
  s = s.replace(/-/g, '').trim();

  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.');
  }

  const num = parseFloat(s);
  if (Number.isNaN(num)) return 0;

  const arredondado = Number(num.toFixed(2));
  return negativo ? -Math.abs(arredondado) : arredondado;
}

function categorizarPorTexto(descricao) {
  const desc = String(descricao).toUpperCase();

  if (
    desc.includes('UBER') ||
    desc.includes('99APP') ||
    desc.includes('POSTO') ||
    desc.includes('COMBU') ||
    desc.includes('VELOE') ||
    desc.includes('ESTAPAR')
  ) return 'Transporte';

  if (
    desc.includes('SUPERMERCADO') ||
    desc.includes('HORTIFRUTI') ||
    desc.includes('ATACADISTA') ||
    desc.includes('CARNE') ||
    desc.includes('PADARIA') ||
    desc.includes('IFOOD') ||
    desc.includes('REST') ||
    desc.includes('LANCHONETE') ||
    desc.includes('ACAI') ||
    desc.includes('BURGER') ||
    desc.includes('MARKET') ||
    desc.includes('COMPRE BEM') ||
    desc.includes('PECORINO') ||
    desc.includes('CONSULADO') ||
    desc.includes('BOUTIQUE DE P')
  ) return 'Alimentação';

    if (
    desc.includes('OUTBACK')
  ) return 'Refeições Especiais';

  if (
    desc.includes('NETFLIX') ||
    desc.includes('SPOTIFY') ||
    desc.includes('YOUTUB') ||
    desc.includes('STEAM') ||
    desc.includes('CINEMA') ||
    desc.includes('DIVERSOES') ||
    desc.includes('PARQUE') ||
    desc.includes('AIRBNB')
  ) return 'Lazer';

  if (
    desc.includes('FARMA') ||
    desc.includes('DROGA') ||
    desc.includes('HOSPITAL') ||
    desc.includes('DERMATOLOGIA') ||
    desc.includes('VETERINAR') ||
    desc.includes('POLI PET')
  ) return 'Saúde';

  if (
    desc.includes('SHEIN') ||
    desc.includes('ZARA') ||
    desc.includes('RENNER') ||
    desc.includes('RIACHUELO') ||
    desc.includes('AREZZO') ||
    desc.includes('CEA') 
  ) return 'Vestuário/Calçados';

  if (
    desc.includes('AMAZON') ||
    desc.includes('MERCADOLIVRE') ||
    desc.includes('SHOPEE') ||
    desc.includes('IPLACE') ||
    desc.includes('KALUNGA') ||
    desc.includes('APPLE.COM')
  ) return 'Outras Compras';

  return 'Outros';
}

function obterCategoriasDisponiveis() {
  const amostrasPorCategoria = [
    'UBER',          // Transporte
    'SUPERMERCADO',  // Alimentação
    'OUTBACK',      // Refeições Especiais
    'NETFLIX',       // Lazer
    'FARMA',         // Saúde
    'SHEIN',         // Vestuário/Calçados
    'AMAZON',        // Outras Compras
    ''               // Outros
  ];

  const categorias = amostrasPorCategoria.map(amostra => categorizarPorTexto(amostra));
  if (!categorias.includes('Outros')) {
    categorias.push('Outros');
  }

  return [...new Set(categorias)];
}

function popularSelectCategorias(selectEl, categoriaSelecionada = 'Outros') {
  if (!selectEl) return;

  const categorias = obterCategoriasDisponiveis();
  selectEl.innerHTML = '';

  categorias.forEach(cat => {
    const option = document.createElement('option');
    option.value = cat;
    option.textContent = cat;
    if (cat === categoriaSelecionada) {
      option.selected = true;
    }
    selectEl.appendChild(option);
  });
}

function alternarCamposEdicaoParcela() {
  const selectParcelado = document.getElementById('editParcelado');
  const inputAtual = document.getElementById('editParcelaAtual');
  const inputTotal = document.getElementById('editTotalParcelas');

  if (!selectParcelado || !inputAtual || !inputTotal) return;

  const isParcelado = selectParcelado.value === 'true';

  inputAtual.disabled = !isParcelado;
  inputTotal.disabled = !isParcelado;
  inputAtual.required = isParcelado;
  inputTotal.required = isParcelado;

  if (!isParcelado) {
    inputAtual.value = '';
    inputTotal.value = '';
  }
}

function alternarCamposManualParcela(preservarValores = false) {
  const selectParcelado = document.getElementById('manualParcelado');
  const inputAtual = document.getElementById('manualParcelaAtual');
  const inputTotal = document.getElementById('manualTotalParcelas');

  if (!selectParcelado || !inputAtual || !inputTotal) return;

  const isParcelado = selectParcelado.value === 'true';

  inputAtual.disabled = !isParcelado;
  inputTotal.disabled = !isParcelado;
  inputAtual.required = isParcelado;
  inputTotal.required = isParcelado;

  if (!isParcelado && !preservarValores) {
    inputAtual.value = '';
    inputTotal.value = '';
  }
}

function sincronizarParcelaPelaDescricaoManual() {
  const inputDescricao = document.getElementById('manualDescricao');
  const selectParcelado = document.getElementById('manualParcelado');
  const inputAtual = document.getElementById('manualParcelaAtual');
  const inputTotal = document.getElementById('manualTotalParcelas');

  if (!inputDescricao || !selectParcelado || !inputAtual || !inputTotal) return;

  const infoParcela = extrairParcelamento(inputDescricao.value);
  if (infoParcela.parcelado) {
    selectParcelado.value = 'true';
    alternarCamposManualParcela(true);
    if (!inputAtual.value) inputAtual.value = infoParcela.parcela_atual;
    if (!inputTotal.value) inputTotal.value = infoParcela.total_parcelas;
  }
}

// --- CRUD NO BANCO (SUPABASE) ---
async function salvarNoBanco(novosDados) {
  if (!supabaseClient || SUPABASE_URL === 'SUA_PROJECT_URL') {
    throw new Error('Configure SUPABASE_URL no app.js antes de salvar no banco.');
  }

  const registrosFormatados = novosDados.map(item => {
    const dataISO = normalizarDataISO(item.data);
    if (!dataISO) {
      throw new Error(`Data inválida para salvamento: "${item.data ?? ''}".`);
    }

    return {
      data: dataISO,
      fatura: item.fatura,
      descricao: item.descricao,
      categoria: item.categoria,
      valor: Number(item.valor || 0),
      parcelado: Boolean(item.parcelado),
      parcela_atual: item.parcelado ? item.parcela_atual : null,
      total_parcelas: item.parcelado ? item.total_parcelas : null
    };
  });

  const { error } = await supabaseClient
    .from('lancamentos')
    .insert(registrosFormatados);

  if (error) {
    throw error;
  }
}

async function inserirManualmente(event) {
  event.preventDefault();

  try {
    const dataISO = normalizarDataISO(document.getElementById('manualData').value);
    const faturaFormatada = formatarMesAnoFatura(document.getElementById('manualFatura').value);
    const descricao = document.getElementById('manualDescricao').value.trim();
    const categoria = document.getElementById('manualCategoria').value.trim() || 'Outros';
    const valorTexto = document.getElementById('manualValor').value.trim();
    const valor = /\d/.test(valorTexto) ? parseValorBRL(valorTexto) : NaN;
    const parcelado = document.getElementById('manualParcelado').value === 'true';

    if (!faturaFormatada) {
      window.alert('Informe a fatura no formato MM/AAAA (ex.: 12/2026) ou DÉBITO.');
      return;
    }

    if (!dataISO || !descricao || Number.isNaN(valor)) {
      window.alert('Preencha uma data válida, descrição e valor válido.');
      return;
    }

    let parcelaAtual = null;
    let totalParcelas = null;

    if (parcelado) {
      parcelaAtual = parseInt(document.getElementById('manualParcelaAtual').value, 10);
      totalParcelas = parseInt(document.getElementById('manualTotalParcelas').value, 10);

      if (Number.isNaN(parcelaAtual) || parcelaAtual < 1 || Number.isNaN(totalParcelas) || totalParcelas < 1) {
        window.alert('Para lançamentos parcelados, informe Parcela Atual e Total de Parcelas (números maiores ou iguais a 1).');
        return;
      }

      if (parcelaAtual > totalParcelas) {
        window.alert('A Parcela Atual não pode ser maior que o Total de Parcelas.');
        return;
      }
    }

    await salvarNoBanco([{
      data: dataISO,
      fatura: faturaFormatada,
      descricao,
      categoria,
      valor,
      parcelado,
      parcela_atual: parcelado ? parcelaAtual : null,
      total_parcelas: parcelado ? totalParcelas : null
    }]);

    formManual.reset();
    popularSelectCategorias(document.getElementById('manualCategoria'), 'Outros');
    alternarCamposManualParcela();
    await carregarDadosDoBanco();
    fileInfo.textContent = '✅ Lançamento manual salvo no banco.';
    fileInfo.classList.remove('hidden');
  } catch (erro) {
    console.error('Erro ao inserir manualmente:', erro);
    fileInfo.textContent = `❌ Erro ao inserir lançamento: ${erro.message || erro}`;
    fileInfo.classList.remove('hidden');
  }
}

function iniciarEdicao(id) {
  editandoId = id;
  exibirDashboard();
}

function cancelarEdicao() {
  editandoId = null;
  exibirDashboard();
}

async function salvarEdicao(id) {
  try {
    const faturaFormatada = formatarMesAnoFatura(document.getElementById('editFatura').value);
    const dataISO = normalizarDataISO(document.getElementById('editData').value);
    const descricao = document.getElementById('editDescricao').value.replace(/\s+/g, ' ').trim();
    const categoria = document.getElementById('editCategoria').value.trim() || 'Outros';
    const valorTexto = document.getElementById('editValor').value.trim();
    const valor = /\d/.test(valorTexto) ? parseValorBRL(valorTexto) : NaN;
    const parcelado = document.getElementById('editParcelado').value === 'true';

    if (!faturaFormatada) {
      window.alert('Informe a fatura no formato MM/AAAA ou DÉBITO.');
      return;
    }

    if (!dataISO || !descricao || Number.isNaN(valor)) {
      window.alert('Preencha uma data válida, descrição e valor válido.');
      return;
    }

    let parcelaAtual = null;
    let totalParcelas = null;

    if (parcelado) {
      parcelaAtual = parseInt(document.getElementById('editParcelaAtual').value, 10);
      totalParcelas = parseInt(document.getElementById('editTotalParcelas').value, 10);

      if (Number.isNaN(parcelaAtual) || parcelaAtual < 1 || Number.isNaN(totalParcelas) || totalParcelas < 1) {
        window.alert('Para lançamentos parcelados, informe Parcela Atual e Total de Parcelas (números maiores ou iguais a 1).');
        return;
      }

      if (parcelaAtual > totalParcelas) {
        window.alert('A Parcela Atual não pode ser maior que o Total de Parcelas.');
        return;
      }
    }

    const { error } = await supabaseClient
      .from('lancamentos')
      .update({
        fatura: faturaFormatada,
        data: dataISO,
        descricao,
        categoria,
        valor,
        parcelado,
        parcela_atual: parcelado ? parcelaAtual : null,
        total_parcelas: parcelado ? totalParcelas : null
      })
      .eq('id', id);

    if (error) throw error;

    editandoId = null;
    await carregarDadosDoBanco();
    fileInfo.textContent = '✅ Lançamento atualizado no banco.';
    fileInfo.classList.remove('hidden');
  } catch (erro) {
    console.error('Erro ao atualizar lançamento:', erro);
    fileInfo.textContent = `❌ Erro ao atualizar: ${erro.message || erro}`;
    fileInfo.classList.remove('hidden');
  }
}

async function excluirLancamento(id) {
  if (!window.confirm('Deseja realmente excluir este lançamento do banco?')) return;

  try {
    const { error } = await supabaseClient
      .from('lancamentos')
      .delete()
      .eq('id', id);

    if (error) throw error;

    if (editandoId === id) {
      editandoId = null;
    }

    await carregarDadosDoBanco();
    fileInfo.textContent = '🗑️ Lançamento excluído do banco.';
    fileInfo.classList.remove('hidden');
  } catch (erro) {
    console.error('Erro ao excluir lançamento:', erro);
    fileInfo.textContent = `❌ Erro ao excluir: ${erro.message || erro}`;
    fileInfo.classList.remove('hidden');
  }
}

// --- PROJEÇÃO DE PARCELAS ---
// Para cada compra parcelada, as parcelas que ainda não apareceram em nenhuma fatura
// importada são gravadas no banco com projecao = true, nas faturas seguintes.
// A sincronização é idempotente: cria as que faltam, atualiza as que mudaram e remove
// as que deixaram de fazer sentido (ex.: a fatura real com aquela parcela foi importada,
// ou o lançamento de origem foi editado/excluído).

const REGEX_PARCELA = /(^|[^\d])(\d{1,2})\s*\/\s*(\d{1,2})(?!\d)/;

function ehProjecao(linha) {
  return linha.projecao === true;
}

// Descrição sem o "X/Y" da parcela, para reconhecer a mesma compra em faturas diferentes
function descricaoBaseParcela(descricao) {
  return normalizarTextoBusca(String(descricao || '').replace(REGEX_PARCELA, '$1'))
    .replace(/\s+/g, ' ');
}

// Troca o "X/Y" da descrição pelo número da parcela projetada, mantendo o formato (ex.: "02/10" -> "03/10")
function descricaoComParcela(descricao, parcela, total) {
  const texto = String(descricao || '');
  if (REGEX_PARCELA.test(texto)) {
    return texto.replace(REGEX_PARCELA, (_m, antes, atual, tot) =>
      `${antes}${String(parcela).padStart(atual.length, '0')}/${tot}`);
  }
  return `${texto} ${String(parcela).padStart(2, '0')}/${String(total).padStart(2, '0')}`.trim();
}

// Identifica a compra: descrição sem parcela + total de parcelas + fatura da 1ª parcela.
// Retorna null para lançamentos que não geram projeção (à vista, DÉBITO, dados incompletos).
function chaveSerieParcelada(linha) {
  if (!linha.parcelado) return null;
  const atual = Number(linha.parcela_atual);
  const total = Number(linha.total_parcelas);
  if (!Number.isInteger(atual) || !Number.isInteger(total) || atual < 1 || total < 2 || atual > total) {
    return null;
  }
  const chaveFatura = chaveDaFatura(linha.fatura);
  if (!chaveFatura) return null;

  const inicio = deslocarChaveMes(chaveFatura, -(atual - 1));
  return `${descricaoBaseParcela(linha.descricao)}|${total}|${inicio}`;
}

// Calcula todas as projeções que deveriam existir, agrupadas por "série|parcela"
function calcularProjecoesEsperadas(dados) {
  const series = new Map();

  dados.forEach(linha => {
    if (ehProjecao(linha)) return;
    const chave = chaveSerieParcelada(linha);
    if (!chave) return;

    const atual = Number(linha.parcela_atual);
    const serie = series.get(chave);
    if (!serie || atual > serie.maiorParcela) {
      series.set(chave, { maiorParcela: atual, modelos: [linha] });
    } else if (atual === serie.maiorParcela) {
      // Compras idênticas na mesma fatura (mesma loja, valor e parcelamento): uma projeção para cada.
      serie.modelos.push(linha);
    }
  });

  const esperadas = new Map();
  series.forEach(({ maiorParcela, modelos }, chave) => {
    modelos.sort((a, b) => Number(a.valor) - Number(b.valor) || Number(a.id || 0) - Number(b.id || 0));

    modelos.forEach(modelo => {
      const total = Number(modelo.total_parcelas);
      const chaveFatura = chaveDaFatura(modelo.fatura);

      for (let parcela = maiorParcela + 1; parcela <= total; parcela++) {
        const grupo = `${chave}|${parcela}`;
        if (!esperadas.has(grupo)) esperadas.set(grupo, []);
        esperadas.get(grupo).push({
          data: normalizarDataISO(modelo.data),
          fatura: rotuloDaChave(deslocarChaveMes(chaveFatura, parcela - maiorParcela)),
          descricao: descricaoComParcela(modelo.descricao, parcela, total),
          categoria: modelo.categoria || 'Outros',
          valor: Number(modelo.valor || 0),
          parcelado: true,
          parcela_atual: parcela,
          total_parcelas: total,
          projecao: true
        });
      }
    });
  });

  return esperadas;
}

function projecaoDesatualizada(existente, esperada) {
  return ['data', 'fatura', 'descricao', 'categoria'].some(campo =>
    String(campo === 'data' ? normalizarDataISO(existente.data) : existente[campo] ?? '') !== String(esperada[campo]))
    || Number(existente.valor) !== esperada.valor;
}

// Compara as projeções gravadas com as esperadas e aplica as diferenças no banco.
// Retorna true se algo foi alterado.
async function sincronizarProjecoes(dados) {
  const esperadas = calcularProjecoesEsperadas(dados);

  const existentesPorGrupo = new Map();
  const remover = [];
  dados.filter(ehProjecao).forEach(linha => {
    const chave = chaveSerieParcelada(linha);
    if (!chave) {
      remover.push(linha.id);
      return;
    }
    const grupo = `${chave}|${Number(linha.parcela_atual)}`;
    if (!existentesPorGrupo.has(grupo)) existentesPorGrupo.set(grupo, []);
    existentesPorGrupo.get(grupo).push(linha);
  });

  const inserir = [];
  const atualizar = [];

  esperadas.forEach((lista, grupo) => {
    const existentes = (existentesPorGrupo.get(grupo) || [])
      .sort((a, b) => Number(a.valor) - Number(b.valor) || Number(a.id) - Number(b.id));
    existentesPorGrupo.delete(grupo);

    lista.forEach((esperada, i) => {
      const existente = existentes[i];
      if (!existente) {
        inserir.push(esperada);
      } else if (projecaoDesatualizada(existente, esperada)) {
        atualizar.push({ id: existente.id, ...esperada });
      }
    });
    existentes.slice(lista.length).forEach(linha => remover.push(linha.id));
  });

  // Grupos que não são mais esperados: a parcela real já chegou ou a origem sumiu
  existentesPorGrupo.forEach(lista => lista.forEach(linha => remover.push(linha.id)));

  if (remover.length > 0) {
    const { error } = await supabaseClient.from('lancamentos').delete().in('id', remover);
    if (error) throw error;
  }
  for (const { id, ...campos } of atualizar) {
    const { error } = await supabaseClient.from('lancamentos').update(campos).eq('id', id);
    if (error) throw error;
  }
  if (inserir.length > 0) {
    const { error } = await supabaseClient.from('lancamentos').insert(inserir);
    if (error) throw error;
  }

  return remover.length + atualizar.length + inserir.length > 0;
}

async function buscarLancamentos() {
  const { data, error } = await supabaseClient
    .from('lancamentos')
    .select('*')
    .order('id', { ascending: false });
  if (error) throw error;
  return data || [];
}

// Evita duas sincronizações simultâneas (ex.: login e importação disparando ao mesmo tempo)
let carregamentoEmAndamento = null;

function carregarDadosDoBanco() {
  if (!carregamentoEmAndamento) {
    carregamentoEmAndamento = carregarESincronizar().finally(() => {
      carregamentoEmAndamento = null;
    });
    return carregamentoEmAndamento;
  }
  // Já há um carregamento: roda outro em seguida para pegar alterações recentes.
  return carregamentoEmAndamento.then(() => carregarDadosDoBanco());
}

async function carregarESincronizar() {
  if (!supabaseClient || SUPABASE_URL === 'SUA_PROJECT_URL') {
    return;
  }

  let data;
  let avisoProjecao = '';
  try {
    data = await buscarLancamentos();

    if (data.length > 0 && !('projecao' in data[0])) {
      avisoProjecao = ' ⚠️ Projeção de parcelas desativada: crie a coluna "projecao" (supabase/projecao.sql).';
    } else {
      try {
        if (await sincronizarProjecoes(data)) data = await buscarLancamentos();
      } catch (erroProjecao) {
        console.error('Erro ao projetar parcelas:', erroProjecao);
        avisoProjecao = ` ⚠️ Erro ao projetar parcelas: ${erroProjecao.message || erroProjecao}`;
      }
    }
  } catch (error) {
    console.error('Erro ao carregar dados do Supabase:', error);
    fileInfo.textContent = `❌ Erro ao buscar dados do banco: ${error.message}`;
    fileInfo.classList.remove('hidden');
    return;
  }

  dadosFaturasAcumulados = data;
  if (dadosFaturasAcumulados.length > 0) {
    exibirDashboard();
    const qtdProjecoes = dadosFaturasAcumulados.filter(ehProjecao).length;
    const qtdReais = dadosFaturasAcumulados.length - qtdProjecoes;
    fileInfo.textContent = `☁️ ${qtdReais} lançamentos carregados do banco de dados`
      + (qtdProjecoes > 0 ? ` + ${qtdProjecoes} parcelas projetadas.` : '.')
      + avisoProjecao;
    fileInfo.classList.remove('hidden');
  } else {
    summarySection.classList.add('hidden');
    if (filtrosSection) filtrosSection.classList.add('hidden');
    if (chartsSection) chartsSection.classList.add('hidden');
    tableSection.classList.add('hidden');
    if (entradaSection) entradaSection.open = true;
  }
}

// --- RENDERIZAÇÃO ---
function exibirDashboard() {
  if (!dadosFaturasAcumulados || dadosFaturasAcumulados.length === 0) return;

  const dadosFiltrados = aplicarFiltros(dadosFaturasAcumulados, filtros)
    .sort((a, b) => {
      const porData = normalizarDataISO(b.data).localeCompare(normalizarDataISO(a.data));
      return porData !== 0 ? porData : Number(b.id || 0) - Number(a.id || 0);
    });

  renderizarFiltros(dadosFaturasAcumulados.length, dadosFiltrados.length);
  filtrosSection.classList.remove('hidden');

  atualizarIndicadores(dadosFiltrados);
  summarySection.classList.remove('hidden');
  atualizarGraficos(dadosFiltrados);

  const tableHeader = document.getElementById('tableHeader');
  const tableBody = document.getElementById('tableBody');

  tableHeader.innerHTML = '';
  tableBody.innerHTML = '';

  const titulosColunas = [
    'Fatura',
    'Data',
    'Descrição',
    'Categoria',
    'Valor (R$)',
    'Parcelado',
    'Parcela Atual',
    'Total de Parcelas',
    'Ações'
  ];

  titulosColunas.forEach(titulo => {
    const th = document.createElement('th');
    th.textContent = titulo;
    tableHeader.appendChild(th);
  });

  if (dadosFiltrados.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = titulosColunas.length;
    td.className = 'tabela-vazia';
    td.textContent = 'Nenhum lançamento corresponde aos filtros selecionados.';
    tr.appendChild(td);
    tableBody.appendChild(tr);
  }

  dadosFiltrados.forEach(linha => {
    const tr = document.createElement('tr');

    if (linha.id === editandoId && !ehProjecao(linha)) {
      const isParcelado = Boolean(linha.parcelado);
      const parcelaAtualVal = isParcelado ? (linha.parcela_atual ?? '') : '';
      const totalParcelasVal = isParcelado ? (linha.total_parcelas ?? '') : '';

      tr.innerHTML = `
        <td class="col-fatura" data-label="Fatura"><input type="text" id="editFatura" value="${linha.fatura ?? ''}" required></td>
        <td class="col-data" data-label="Data"><input type="date" id="editData" value="${normalizarDataISO(linha.data)}" required></td>
        <td class="col-descricao" data-label="Descrição"><textarea id="editDescricao" rows="2" required>${linha.descricao ?? ''}</textarea></td>
        <td class="col-categoria" data-label="Categoria"><select id="editCategoria"></select></td>
        <td class="col-valor" data-label="Valor (R$)"><input type="text" inputmode="decimal" class="input-moeda" id="editValor" value="${formatarValorMoeda(linha.valor)}" required></td>
        <td class="col-parcelado" data-label="Parcelado">
          <select id="editParcelado" onchange="alternarCamposEdicaoParcela()">
            <option value="false" ${!isParcelado ? 'selected' : ''}>Não</option>
            <option value="true" ${isParcelado ? 'selected' : ''}>Sim</option>
          </select>
        </td>
        <td class="col-parcela-atual" data-label="Parcela atual">
          <input
            type="number"
            min="1"
            step="1"
            id="editParcelaAtual"
            value="${parcelaAtualVal}"
            ${!isParcelado ? 'disabled' : 'required'}
          >
        </td>
        <td class="col-total-parcelas" data-label="Total de parcelas">
          <input
            type="number"
            min="1"
            step="1"
            id="editTotalParcelas"
            value="${totalParcelasVal}"
            ${!isParcelado ? 'disabled' : 'required'}
          >
        </td>
        <td class="col-acoes">
          <button type="button" onclick="salvarEdicao(${linha.id})">Salvar</button>
          <button type="button" onclick="cancelarEdicao()">Cancelar</button>
        </td>
      `;
      tr.classList.add('linha-edicao');
    } else {
      const resumoParcela = linha.parcelado
        ? `Parcela ${linha.parcela_atual ?? '?'}/${linha.total_parcelas ?? '?'}`
        : 'À Vista';

      // "dd/mm/aaaa" com o ano em um span, que o card do mobile oculta (a fatura já mostra o ano)
      const dataBR = formatarDataBR(linha.data) || linha.data || '-';
      const dataExibicao = /^\d{2}\/\d{2}\/\d{4}$/.test(dataBR)
        ? `${dataBR.slice(0, 5)}<span class="data-ano">${dataBR.slice(5)}</span>`
        : dataBR;

      const projecao = ehProjecao(linha);
      const acoes = projecao
        ? '<span class="acoes-projecao" title="Gerada automaticamente a partir da última parcela lançada. É substituída quando a fatura real for importada.">Automática</span>'
        : `<button type="button" class="btn-editar" title="Editar" aria-label="Editar" onclick="iniciarEdicao(${linha.id})">Editar</button>
          <button type="button" class="btn-excluir" title="Excluir" aria-label="Excluir" onclick="excluirLancamento(${linha.id})">Excluir</button>`;

      if (projecao) tr.classList.add('linha-projecao');

      tr.innerHTML = `
        <td class="col-fatura">${linha.fatura ?? '-'}</td>
        <td class="col-data">${dataExibicao}</td>
        <td class="col-descricao">${projecao ? '<span class="tag-projecao">PROJEÇÃO</span> ' : ''}${linha.descricao ?? '-'}</td>
        <td class="col-categoria">${linha.categoria ?? 'Outros'}</td>
        <td class="col-valor${Number(linha.valor) < 0 ? ' valor-credito' : ''}">R$ ${formatarValorMoeda(linha.valor)}</td>
        <td class="col-parcelado">${linha.parcelado ? 'Sim' : 'Não'}</td>
        <td class="col-parcela-atual">${linha.parcela_atual ?? '-'}</td>
        <td class="col-total-parcelas">${linha.total_parcelas ?? '-'}</td>
        <td class="col-acoes">${acoes}</td>
        <td class="col-parcela-resumo">${resumoParcela}</td>
      `;
    }

    tableBody.appendChild(tr);

    if (linha.id === editandoId && !ehProjecao(linha)) {
      popularSelectCategorias(
        document.getElementById('editCategoria'),
        linha.categoria || 'Outros'
      );
      alternarCamposEdicaoParcela();
    }

  });

  tableSection.classList.remove('hidden');
}