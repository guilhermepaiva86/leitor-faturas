let dadosFaturasAcumulados = [];
let editandoId = null;
let chartBarrasInstance = null;
let chartPizzaInstance = null;
let chartMensalInstance = null;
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
const MESES_HISTORICO = 12; // inclui a última fatura real
const MESES_FUTUROS = 12;

function criarFiltrosPadrao() {
  return {
    fatura: '', // "AAAA-MM"; '' = última fatura real
    categorias: null, // null = todas; array = somente as selecionadas
    busca: ''
  };
}

let filtros = carregarFiltrosSalvos();

function carregarFiltrosSalvos() {
  const padrao = criarFiltrosPadrao();
  try {
    const salvo = JSON.parse(window.localStorage.getItem(CHAVE_STORAGE_FILTROS) || 'null');
    if (!salvo || typeof salvo !== 'object') return padrao;

    return {
      fatura: /^\d{4}-\d{2}$/.test(salvo.fatura) ? salvo.fatura : '',
      categorias: Array.isArray(salvo.categorias) ? salvo.categorias : null,
      busca: String(salvo.busca || '')
    };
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

function chaveMesAtual() {
  return formatarDataISO(new Date()).slice(0, 7);
}

function ehDebito(linha) {
  return /^d[eé]bito$/i.test(String(linha.fatura || '').trim());
}

// Mês de competência: a própria fatura; para DÉBITO, o mês da data da compra.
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

function ultimaFaturaReal(dados) {
  const chaves = listarChavesFaturas(dados, true);
  return chaves[chaves.length - 1] || chaveMesAtual();
}

// Meses oferecidos no seletor e no gráfico mensal: as 12 últimas faturas (até a
// última real) e as 12 seguintes, em ordem cronológica.
function listarMesesDoPeriodo(dados) {
  const ultima = ultimaFaturaReal(dados);
  return Array.from({ length: MESES_HISTORICO + MESES_FUTUROS }, (_, i) =>
    deslocarChaveMes(ultima, i - (MESES_HISTORICO - 1)));
}

function faturaSelecionada(dados) {
  return listarMesesDoPeriodo(dados).includes(filtros.fatura)
    ? filtros.fatura
    : ultimaFaturaReal(dados);
}

function normalizarTextoBusca(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

// Categorias e busca (valem para tudo: tabela, indicadores e gráficos)
function filtrarCategoriaEBusca(dados, f) {
  const categoriasSelecionadas = Array.isArray(f.categorias) ? new Set(f.categorias) : null;
  const busca = normalizarTextoBusca(f.busca);

  return dados.filter(linha => {
    if (categoriasSelecionadas && !categoriasSelecionadas.has((linha.categoria || 'Outros').trim())) {
      return false;
    }
    if (busca && !normalizarTextoBusca(linha.descricao).includes(busca)) return false;
    return true;
  });
}

function filtrarPorFatura(dados, chaveFatura) {
  return dados.filter(linha => competenciaDaLinha(linha) === chaveFatura);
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

function preencherSelectFatura(selectEl, meses, selecionada, ultimaReal) {
  selectEl.innerHTML = '';
  const grupos = [
    { rotulo: `Últimas ${MESES_HISTORICO}`, meses: meses.filter(m => m <= ultimaReal).reverse() },
    { rotulo: `Próximas ${MESES_FUTUROS} (com projeções)`, meses: meses.filter(m => m > ultimaReal) }
  ];

  grupos.forEach(grupo => {
    const optgroup = document.createElement('optgroup');
    optgroup.label = grupo.rotulo;
    grupo.meses.forEach(chave => {
      const option = document.createElement('option');
      option.value = chave;
      option.textContent = chave === ultimaReal ? `${rotuloDaChave(chave)} (última)` : rotuloDaChave(chave);
      optgroup.appendChild(option);
    });
    selectEl.appendChild(optgroup);
  });

  selectEl.value = selecionada;
}

// Sincroniza os controles da barra de filtros com o estado atual
function renderizarFiltros(chaveFatura, totalNaFatura, totalFiltrado) {
  const ultimaReal = ultimaFaturaReal(dadosFaturasAcumulados);
  preencherSelectFatura(
    document.getElementById('filtroFatura'),
    listarMesesDoPeriodo(dadosFaturasAcumulados),
    chaveFatura,
    ultimaReal
  );

  const todasCategorias = listarCategoriasParaFiltro(dadosFaturasAcumulados);
  const selecionadas = new Set(filtros.categorias ?? todasCategorias);
  const categoriasEl = document.getElementById('filtroCategorias');
  categoriasEl.innerHTML = '';
  todasCategorias.forEach(cat => {
    const label = document.createElement('label');
    label.className = 'dropdown-opcao';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = selecionadas.has(cat);
    checkbox.addEventListener('change', () => alternarCategoriaFiltro(cat, todasCategorias));
    label.append(checkbox, ` ${cat}`);
    categoriasEl.appendChild(label);
  });

  const qtdSelecionadas = todasCategorias.filter(cat => selecionadas.has(cat)).length;
  document.getElementById('filtroCategoriasResumo').textContent =
    qtdSelecionadas === todasCategorias.length ? 'Todas'
      : qtdSelecionadas === 0 ? 'Nenhuma'
        : qtdSelecionadas === 1 ? todasCategorias.find(cat => selecionadas.has(cat))
          : `${qtdSelecionadas} selecionadas`;

  const buscaEl = document.getElementById('filtroBusca');
  if (buscaEl.value !== filtros.busca) buscaEl.value = filtros.busca;

  document.getElementById('filtroContador').textContent =
    `Mostrando ${totalFiltrado} de ${totalNaFatura} lançamentos da fatura ${rotuloDaChave(chaveFatura)}`;
}

// Liga os eventos dos controles fixos (uma vez só)
function inicializarFiltros() {
  document.getElementById('filtroFatura')
    .addEventListener('change', (e) => {
      const ultimaReal = ultimaFaturaReal(dadosFaturasAcumulados);
      // A última fatura real fica como '' para acompanhar novas importações.
      atualizarFiltros({ fatura: e.target.value === ultimaReal ? '' : e.target.value });
    });
  document.getElementById('filtroCategoriasTodas')
    .addEventListener('click', () => atualizarFiltros({ categorias: null }));
  document.getElementById('filtroCategoriasNenhuma')
    .addEventListener('click', () => atualizarFiltros({ categorias: [] }));
  document.getElementById('filtroBusca')
    .addEventListener('input', (e) => atualizarFiltros({ busca: e.target.value }));
  document.getElementById('filtroLimpar')
    .addEventListener('click', () => atualizarFiltros(criarFiltrosPadrao()));

  // Fecha o droplist de categorias ao clicar fora dele ou apertar Esc
  const dropdown = document.getElementById('filtroCategoriasDropdown');
  document.addEventListener('click', (e) => {
    if (dropdown.open && !dropdown.contains(e.target)) dropdown.open = false;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dropdown.open) dropdown.open = false;
  });
}

function formatarBRL(valor) {
  return Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

// Média dos gastos por fatura nas últimas 12 faturas lançadas (até a última real).
// Conta só os meses que têm lançamentos reais, para não diluir a média quando há
// menos de 12 meses importados; projeções ficam de fora.
function calcularMediaMensal(dadosSemPeriodo) {
  const ultima = ultimaFaturaReal(dadosFaturasAcumulados);
  const primeira = deslocarChaveMes(ultima, -(MESES_HISTORICO - 1));
  const noPeriodo = (linha) => {
    if (ehProjecao(linha)) return false;
    const mes = competenciaDaLinha(linha);
    return mes >= primeira && mes <= ultima;
  };

  // Meses com lançamentos, sem considerar categoria/busca (o divisor não muda com o filtro)
  const mesesComDados = new Set(dadosFaturasAcumulados.filter(noPeriodo).map(competenciaDaLinha));
  const total = dadosSemPeriodo
    .filter(noPeriodo)
    .reduce((acc, linha) => acc + Math.max(Number(linha.valor || 0), 0), 0);

  return {
    valor: mesesComDados.size > 0 ? total / mesesComDados.size : 0,
    meses: mesesComDados.size
  };
}

// dadosFatura: lançamentos da fatura selecionada; dadosSemPeriodo: todos, já filtrados
// por categoria/busca (para os gastos do mês corrente).
function atualizarIndicadores(dadosFatura, dadosSemPeriodo) {
  let totalGasto = 0;
  let totalCreditos = 0;
  let totalProjetado = 0;

  dadosFatura.forEach(linha => {
    const valor = Number(linha.valor || 0);
    if (ehProjecao(linha)) totalProjetado += valor;
    if (valor > 0) {
      totalGasto += valor;
    } else if (valor < 0) {
      totalCreditos += valor;
    }
  });

  // Gastos do mês: compras feitas no mês corrente (pela data da compra), em qualquer fatura.
  const mesAtual = chaveMesAtual();
  const gastosDoMes = dadosSemPeriodo
    .filter(linha => !ehProjecao(linha) && normalizarDataISO(linha.data).slice(0, 7) === mesAtual)
    .reduce((acc, linha) => acc + Math.max(Number(linha.valor || 0), 0), 0);

  document.getElementById('kpiTotalGasto').textContent = formatarBRL(totalGasto);
  document.getElementById('kpiCreditos').textContent = formatarBRL(totalCreditos);
  const media = calcularMediaMensal(dadosSemPeriodo);
  document.getElementById('kpiMediaMensal').textContent = formatarBRL(media.valor);
  document.getElementById('kpiMediaMensalLegenda').textContent = media.meses > 0
    ? `últimas ${media.meses} ${media.meses === 1 ? 'fatura' : 'faturas'}, sem projeções`
    : 'sem faturas lançadas';
  document.getElementById('kpiProjetado').textContent = formatarBRL(totalProjetado);
  document.getElementById('kpiGastosMes').textContent = formatarBRL(gastosDoMes);
  document.getElementById('kpiGastosMesLegenda').textContent = `compras feitas em ${rotuloDaChave(mesAtual)}`;
}

document.addEventListener('DOMContentLoaded', () => {
  popularSelectCategorias(document.getElementById('manualCategoria'), 'Outros');
  alternarCamposManualParcela();
  preencherFaturaPadraoManual();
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
    if (e.target.matches('input.input-fatura')) aplicarMascaraFatura(e.target);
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

// --- CAMPO FATURA (MM/AAAA) ---

// Formata enquanto o usuário digita: só dígitos, com a barra inserida após o mês (112026 -> 11/2026)
function aplicarMascaraFatura(input) {
  const digitos = input.value.replace(/\D/g, '').slice(0, 6);
  input.value = digitos.length > 2 ? `${digitos.slice(0, 2)}/${digitos.slice(2)}` : digitos;
}

// Aceita apenas "MM/AAAA" com mês válido (DÉBITO não é aceito na inclusão/edição)
function validarFaturaDigitada(texto) {
  const match = String(texto || '').trim().match(/^(\d{2})\/(\d{4})$/);
  if (!match) return '';
  const mes = Number(match[1]);
  return mes >= 1 && mes <= 12 ? `${match[1]}/${match[2]}` : '';
}

// Sugere a última fatura importada no formulário manual, sem sobrescrever o que foi digitado
function preencherFaturaPadraoManual() {
  const input = document.getElementById('manualFatura');
  if (!input) return;
  // Atualiza se o campo está vazio ou ainda tem a sugestão anterior (não foi alterado à mão)
  if (!input.value || input.value === input.dataset.sugestao) {
    input.value = rotuloDaChave(ultimaFaturaReal(dadosFaturasAcumulados));
    input.dataset.sugestao = input.value;
  }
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

// Gastos por fatura: 12 últimas e 12 próximas, separando lançado de projetado.
// Respeita categorias e busca; clicar numa barra seleciona a fatura no filtro.
function atualizarGraficoMensal(dadosSemPeriodo, chaveSelecionada) {
  const secao = document.getElementById('chartMensalSection');
  const canvas = document.getElementById('graficoMensal');
  if (!secao || !canvas || typeof Chart === 'undefined') return;

  const meses = listarMesesDoPeriodo(dadosFaturasAcumulados);
  const ultimaReal = ultimaFaturaReal(dadosFaturasAcumulados);
  const lancado = Object.fromEntries(meses.map(m => [m, 0]));
  const projetado = Object.fromEntries(meses.map(m => [m, 0]));

  dadosSemPeriodo.forEach(linha => {
    const valor = Number(linha.valor || 0);
    if (valor <= 0) return; // mesmo critério do "Total gasto"
    const mes = competenciaDaLinha(linha);
    if (!(mes in lancado)) return;
    if (ehProjecao(linha)) projetado[mes] += valor;
    else lancado[mes] += valor;
  });

  const arred = v => Number(v.toFixed(2));
  const labels = meses.map(rotuloDaChave);
  const indiceSelecionado = meses.indexOf(chaveSelecionada);
  const bordaSelecao = (ctx) => (ctx.dataIndex === indiceSelecionado ? 3 : 0);

  secao.classList.remove('hidden');
  if (chartMensalInstance) chartMensalInstance.destroy();

  chartMensalInstance = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Lançado',
          data: meses.map(m => arred(lancado[m])),
          backgroundColor: '#2563eb',
          borderColor: '#0f172a',
          borderWidth: bordaSelecao,
          borderRadius: 4,
          borderSkipped: false,
          stack: 'total'
        },
        {
          label: 'Projetado',
          data: meses.map(m => arred(projetado[m])),
          backgroundColor: '#60a5fa',
          borderColor: (ctx) => (ctx.dataIndex === indiceSelecionado ? '#0f172a' : '#2563eb'),
          borderWidth: (ctx) => (ctx.dataIndex === indiceSelecionado ? 3 : 1),
          borderDash: [4, 3],
          borderRadius: 4,
          borderSkipped: false,
          stack: 'total'
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      onClick: (_evt, elementos) => {
        if (elementos.length === 0) return;
        const mes = meses[elementos[0].index];
        atualizarFiltros({ fatura: mes === ultimaReal ? '' : mes });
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
            title: (itens) => {
              const mes = meses[itens[0].dataIndex];
              return `Fatura ${rotuloDaChave(mes)}${mes > ultimaReal ? ' (futura)' : ''}`;
            },
            label: (ctx) => ` ${ctx.dataset.label}: ${formatarBRL(ctx.parsed.y)}`,
            footer: (itens) => `Total: ${formatarBRL(itens.reduce((acc, i) => acc + Number(i.parsed.y || 0), 0))}`
          }
        }
      },
      scales: {
        x: {
          stacked: true,
          grid: { display: false },
          ticks: { maxRotation: 0, autoSkip: true }
        },
        y: {
          stacked: true,
          beginAtZero: true,
          grid: { color: '#e2e8f0' },
          ticks: {
            callback: (val) => `R$ ${Number(val).toLocaleString('pt-BR')}`
          }
        }
      }
    }
  });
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

// Regras de categorização automática, avaliadas em ordem: vale a primeira que casar.
// Para criar uma categoria, basta incluir uma regra aqui: ela aparece nos filtros,
// na inclusão manual e na edição.
const REGRAS_CATEGORIAS = [
  {
    categoria: 'Transporte',
    termos: ['UBER', '99APP', 'POSTO', 'COMBU', 'VELOE', 'ESTAPAR']
  },
  {
    categoria: 'Alimentação',
    termos: [
      'SUPERMERCADO', 'HORTIFRUTI', 'ATACADISTA', 'CARNE', 'PADARIA', 'IFOOD', 'REST',
      'LANCHONETE', 'ACAI', 'BURGER', 'MARKET', 'COMPRE BEM', 'PECORINO', 'CONSULADO',
      'BOUTIQUE DE P'
    ]
  },
  {
    categoria: 'Refeições Especiais',
    termos: ['OUTBACK']
  },
  {
    categoria: 'Theo',
    termos: ['PET']
  },
  {
    categoria: 'Lazer',
    termos: ['NETFLIX', 'SPOTIFY', 'YOUTUB', 'STEAM', 'CINEMA', 'DIVERSOES', 'PARQUE', 'AIRBNB']
  },
  {
    categoria: 'Saúde',
    termos: ['FARMA', 'DROGA', 'HOSPITAL', 'DERMATOLOGIA', 'VETERINAR', 'POLI PET']
  },
  {
    categoria: 'Vestuário/Calçados',
    termos: ['SHEIN', 'ZARA', 'RENNER', 'RIACHUELO', 'AREZZO', 'CEA']
  },
  {
    categoria: 'Outras Compras',
    termos: ['AMAZON', 'MERCADOLIVRE', 'SHOPEE', 'IPLACE', 'KALUNGA', 'APPLE.COM']
  }
];

const CATEGORIA_PADRAO = 'Outros';

function categorizarPorTexto(descricao) {
  const desc = String(descricao).toUpperCase();
  const regra = REGRAS_CATEGORIAS.find(r => r.termos.some(termo => desc.includes(termo)));
  return regra ? regra.categoria : CATEGORIA_PADRAO;
}

// Todas as categorias previstas no código (as das regras + "Outros")
function obterCategoriasDisponiveis() {
  return [...new Set([...REGRAS_CATEGORIAS.map(r => r.categoria), CATEGORIA_PADRAO])];
}

function popularSelectCategorias(selectEl, categoriaSelecionada = 'Outros') {
  if (!selectEl) return;

  const categorias = obterCategoriasDisponiveis();
  // Uma categoria antiga, que não existe mais nas regras, continua selecionável na edição.
  if (categoriaSelecionada && !categorias.includes(categoriaSelecionada)) {
    categorias.push(categoriaSelecionada);
  }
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
    const faturaFormatada = validarFaturaDigitada(document.getElementById('manualFatura').value);
    const descricao = document.getElementById('manualDescricao').value.trim();
    const categoria = document.getElementById('manualCategoria').value.trim() || 'Outros';
    const valorTexto = document.getElementById('manualValor').value.trim();
    const valor = /\d/.test(valorTexto) ? parseValorBRL(valorTexto) : NaN;
    const parcelado = document.getElementById('manualParcelado').value === 'true';

    if (!faturaFormatada) {
      window.alert('Informe a fatura no formato MM/AAAA (ex.: 12/2026).');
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
    const faturaFormatada = validarFaturaDigitada(document.getElementById('editFatura').value);
    const dataISO = normalizarDataISO(document.getElementById('editData').value);
    const descricao = document.getElementById('editDescricao').value.replace(/\s+/g, ' ').trim();
    const categoria = document.getElementById('editCategoria').value.trim() || 'Outros';
    const valorTexto = document.getElementById('editValor').value.trim();
    const valor = /\d/.test(valorTexto) ? parseValorBRL(valorTexto) : NaN;
    const parcelado = document.getElementById('editParcelado').value === 'true';

    if (!faturaFormatada) {
      window.alert('Informe a fatura no formato MM/AAAA (ex.: 12/2026).');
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
  preencherFaturaPadraoManual();

  // Só há mensagem ao carregar quando algo deu errado na projeção.
  if (avisoProjecao) {
    fileInfo.textContent = avisoProjecao.trim();
    fileInfo.classList.remove('hidden');
  }

  if (dadosFaturasAcumulados.length > 0) {
    exibirDashboard();
  } else {
    summarySection.classList.add('hidden');
    if (filtrosSection) filtrosSection.classList.add('hidden');
    if (chartsSection) chartsSection.classList.add('hidden');
    document.getElementById('chartMensalSection')?.classList.add('hidden');
    tableSection.classList.add('hidden');
    if (entradaSection) entradaSection.open = true;
  }
}

// --- RENDERIZAÇÃO ---
function exibirDashboard() {
  if (!dadosFaturasAcumulados || dadosFaturasAcumulados.length === 0) return;

  const chaveFatura = faturaSelecionada(dadosFaturasAcumulados);
  const dadosSemPeriodo = filtrarCategoriaEBusca(dadosFaturasAcumulados, filtros);
  const dadosFiltrados = filtrarPorFatura(dadosSemPeriodo, chaveFatura)
    .sort((a, b) => {
      const porData = normalizarDataISO(b.data).localeCompare(normalizarDataISO(a.data));
      return porData !== 0 ? porData : Number(b.id || 0) - Number(a.id || 0);
    });

  renderizarFiltros(
    chaveFatura,
    filtrarPorFatura(dadosFaturasAcumulados, chaveFatura).length,
    dadosFiltrados.length
  );
  filtrosSection.classList.remove('hidden');

  atualizarIndicadores(dadosFiltrados, dadosSemPeriodo);
  summarySection.classList.remove('hidden');
  atualizarGraficos(dadosFiltrados);
  atualizarGraficoMensal(dadosSemPeriodo, chaveFatura);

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
      // Lançamentos antigos em DÉBITO sugerem a fatura do mês da compra
      const faturaEdicao = ehDebito(linha)
        ? rotuloDaChave(competenciaDaLinha(linha) || ultimaFaturaReal(dadosFaturasAcumulados))
        : (linha.fatura ?? '');

      tr.innerHTML = `
        <td class="col-fatura" data-label="Fatura"><input type="text" inputmode="numeric" maxlength="7" class="input-fatura" id="editFatura" value="${faturaEdicao}" placeholder="MM/AAAA" required></td>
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