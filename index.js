import fs from 'fs';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

async function extrairTextoFatura(caminhoDoArquivo, senhaPDF) {
  try {
    const buffer = fs.readFileSync(caminhoDoArquivo);
    const data = new Uint8Array(buffer);

    // Passamos a propriedade 'password' junto com os dados do arquivo
    const loadingTask = pdfjsLib.getDocument({
      data: data,
      password: senhaPDF // <--- Senha do PDF informada aqui
    });

    const pdfDocument = await loadingTask.promise;

    console.log(`=== Documento Desbloqueado e Carregado (${pdfDocument.numPages} páginas) ===\n`);

    let textoCompleto = '';

    for (let pageNum = 1; pageNum <= pdfDocument.numPages; pageNum++) {
      const page = await pdfDocument.getPage(pageNum);
      const textContent = await page.getTextContent();
      
      const pageText = textContent.items.map(item => item.str).join(' ');
      textoCompleto += pageText + '\n';
    }

    console.log("=== Conteúdo Extraído com Sucesso ===");
    console.log(textoCompleto);

    return textoCompleto;
  } catch (erro) {
    console.error("Erro ao ler o arquivo PDF:", erro.message);
  }
}

// Informe o caminho do arquivo e a senha correspondente (string)
extrairTextoFatura('./fatura-exemplo.pdf', '32563');