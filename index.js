import fs from 'fs';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

/**
 * Função para estruturar os dados chave contidos no texto extraído
 * @param {string} texto 
 */
function extrairDadosFatura(texto) {
  // 1. Captura Vencimento Geral e Valor Total Geral da Fatura
  const regexVencimento = /Vencimento\s+(\d{2}\/\d{2}\/\d{4})/;
  const regexValorTotal = /Valor total devido\s+(\d{1,3}(?:\.\d{3})*,\d{2})/;

  const vencimento = texto.match(regexVencimento);
  const valorTotal = texto.match(regexValorTotal);

  // 2. Regex Flexível:
  // Grupo 1: Data (DD/MM/AA)
  // Grupo 2: Descrição
  // Grupo 3: Valor R$ (aceita valores positivos e negativos)
  // Grupo 4: (Opcional) Valor US$
  const regexItem = /(\d{2}\/\d{2}\/\d{2})\s+(.+?)\s+(-?\d{1,3}(?:\.\d{3})*,\d{2})(?:\s+(-?\d{1,3}(?:\.\d{3})*,\d{2}))?/g;

  const lancamentos = [];
  let match;

  while ((match = regexItem.exec(texto)) !== null) {
    const descricaoLimpa = match[2].trim();

    // Filtra cabeçalhos da tabela e a palavra Subtotal
    if (
      descricaoLimpa.toUpperCase().includes("SUBTOTAL") ||
      descricaoLimpa.toUpperCase() === "DESCRIÇÃO R$ US$" ||
      descricaoLimpa.toUpperCase() === "DESCRIÇÃO"
    ) {
      continue;
    }

    lancamentos.push({
      data: match[1],
      descricao: descricaoLimpa,
      valorRS: parseFloat(match[3].replace('.', '').replace(',', '.')),
      valorUS: match[4] ? parseFloat(match[4].replace('.', '').replace(',', '.')) : 0
    });
  }

  return {
    vencimento: vencimento ? vencimento[1] : 'Não encontrado',
    valorTotalDevido: valorTotal ? parseFloat(valorTotal[1].replace('.', '').replace(',', '.')) : 0,
    totalItens: lancamentos.length,
    lancamentos: lancamentos
  };
}

async function processarFatura(caminhoDoArquivo, senhaPDF) {
  try {
    const buffer = fs.readFileSync(caminhoDoArquivo);
    const data = new Uint8Array(buffer);

    const loadingTask = pdfjsLib.getDocument({
      data: data,
      password: senhaPDF
    });

    const pdfDocument = await loadingTask.promise;
    let textoCompleto = '';

    for (let pageNum = 1; pageNum <= pdfDocument.numPages; pageNum++) {
      const page = await pdfDocument.getPage(pageNum);
      const textContent = await page.getTextContent();
      const pageText = textContent.items.map(item => item.str).join(' ');
      textoCompleto += pageText + '\n';
    }

    // Processa o texto extraído para gerar um objeto JSON limpo
    const dadosEstruturados = extrairDadosFatura(textoCompleto);

    console.log("=== Dados da Fatura Extraídos (JSON) ===");
    console.log(JSON.stringify(dadosEstruturados, null, 2));

    return dadosEstruturados;
  } catch (erro) {
    console.error("Erro ao processar fatura:", erro.message);
  }
}

// Execute informando seu PDF de teste e a senha
processarFatura('./fatura-exemplo.pdf', '32563');