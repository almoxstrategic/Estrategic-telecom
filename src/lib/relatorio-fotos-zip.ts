import { saveAs } from "file-saver";
import JSZip from "jszip";
import { getSupabaseClient } from "@/lib/supabase";
import {
  looksLikeFotoGrupoPorAmbiente,
  type AmbienteRede,
  type FotoGrupoPayload,
  type FotoGrupoPorAmbientePayload,
  type OutraFotoPayload,
  type RelatorioPayload,
  type RelatorioTransmissao,
  type StoredPhoto,
  type TesteOpticoFaixaPayload,
} from "@/lib/relatorios-transmissao";

const BUCKET = "evidencias-fotos";

export class RelatorioSemFotosError extends Error {
  constructor() {
    super("Este relatório não tem fotos para exportar.");
    this.name = "RelatorioSemFotosError";
  }
}

type CampoZip = { nome: string; fotos: StoredPhoto[] };
type AbaZip = { nome: string; campos: CampoZip[] };

/** Remove caracteres inválidos em pastas do Windows e do macOS. */
export function sanitizeZipSegment(name: string, fallback = "item"): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "");
  return cleaned || fallback;
}

function uniqueName(name: string, used: Set<string>, fallback: string): string {
  const base = sanitizeZipSegment(name, fallback);
  const key = base.toLocaleLowerCase("pt-BR");
  if (!used.has(key)) {
    used.add(key);
    return base;
  }
  let n = 2;
  while (used.has(`${base} (${n})`.toLocaleLowerCase("pt-BR"))) n += 1;
  const next = `${base} (${n})`;
  used.add(next.toLocaleLowerCase("pt-BR"));
  return next;
}

function fotosValidas(fotos: Array<StoredPhoto | null | undefined>): StoredPhoto[] {
  return fotos.filter((foto): foto is StoredPhoto => Boolean(foto?.url || foto?.path));
}

function fotosGrupoPlano(raw: unknown): StoredPhoto[] {
  if (!raw || typeof raw !== "object") return [];
  if (looksLikeFotoGrupoPorAmbiente(raw)) {
    return fotosValidas([...(raw.aereo?.fotos ?? []), ...(raw.subterraneo?.fotos ?? [])]);
  }
  const grupo = raw as FotoGrupoPayload;
  return fotosValidas(grupo.fotos ?? []);
}

function addGrupo(
  campos: CampoZip[],
  nome: string,
  raw: unknown,
  porAmbiente: boolean,
) {
  if (!porAmbiente || !looksLikeFotoGrupoPorAmbiente(raw)) {
    const fotos = fotosGrupoPlano(raw);
    if (fotos.length) campos.push({ nome, fotos });
    return;
  }
  const dual = raw as FotoGrupoPorAmbientePayload;
  for (const ambiente of ["aereo", "subterraneo"] as const satisfies readonly AmbienteRede[]) {
    const fotos = fotosValidas(dual[ambiente]?.fotos ?? []);
    if (!fotos.length) continue;
    const lado = ambiente === "aereo" ? "Aéreo" : "Subterrâneo";
    campos.push({ nome: `${nome} (${lado})`, fotos });
  }
}

function addCabos(
  campos: CampoZip[],
  lancamento: RelatorioPayload["lancamentoCabosRe"] | undefined,
  prefixo: string,
) {
  if (!lancamento) return;
  const lados = (["aereo", "subterraneo"] as const).filter((ambiente) =>
    (lancamento[ambiente]?.metragens ?? []).some((cabo) => cabo.fotoInicio || cabo.fotoFim),
  );
  const sufixo = lados.length > 1;
  for (const ambiente of lados) {
    const lado = ambiente === "aereo" ? "Aéreo" : "Subterrâneo";
    (lancamento[ambiente]?.metragens ?? []).forEach((cabo, index) => {
      const base = `${prefixo} ${index + 1}`;
      const extra = sufixo ? ` (${lado})` : "";
      const inicio = fotosValidas([cabo.fotoInicio]);
      const fim = fotosValidas([cabo.fotoFim]);
      if (inicio.length) campos.push({ nome: `${base} Início${extra}`, fotos: inicio });
      if (fim.length) campos.push({ nome: `${base} Fim${extra}`, fotos: fim });
    });
  }
}

function addEquipamentos(
  campos: CampoZip[],
  itens: Array<{ tipoEquipamento?: string | null; foto?: StoredPhoto | null; etiqueta?: StoredPhoto | null }>,
  rotulo: string,
) {
  itens.forEach((item, index) => {
    const tipo = item.tipoEquipamento?.trim();
    const base = tipo ? `${tipo} ${index + 1}` : `${rotulo} ${index + 1}`;
    const foto = fotosValidas([item.foto]);
    const etiqueta = fotosValidas([item.etiqueta]);
    if (foto.length) campos.push({ nome: base, fotos: foto });
    if (etiqueta.length) campos.push({ nome: `${base} Etiqueta`, fotos: etiqueta });
  });
}

function addOutras(campos: CampoZip[], outras: OutraFotoPayload[] | undefined) {
  (outras ?? []).forEach((item, index) => {
    const fotos = fotosValidas([item.foto]);
    if (!fotos.length) return;
    campos.push({ nome: item.ref?.trim() || `Outra foto ${index + 1}`, fotos });
  });
}

function addFaixas(
  campos: CampoZip[],
  nome: string,
  faixas: Array<{ fotos?: StoredPhoto[] | null; foto?: StoredPhoto | null }> | undefined,
) {
  (faixas ?? []).forEach((faixa, index) => {
    const fotos = fotosValidas([...(faixa.fotos ?? []), faixa.foto]);
    if (!fotos.length) return;
    campos.push({
      nome: faixas && faixas.length > 1 ? `${nome} ${index + 1}` : nome,
      fotos,
    });
  });
}

function pushAba(abas: AbaZip[], nome: string, campos: CampoZip[]) {
  if (campos.length) abas.push({ nome, campos });
}

/** Árvore Aba → Campo, só com pastas que têm ao menos uma foto. */
export function coletarAbasFotos(row: RelatorioTransmissao): AbaZip[] {
  const p = row.payload;
  if (!p) return [];
  const abas: AbaZip[] = [];

  const re: CampoZip[] = [];
  addCabos(re, p.lancamentoCabosRe, "Cabo");
  addGrupo(re, "Sobra técnica", p.sobraTecnica, true);
  addGrupo(re, "Duto subterrâneo", p.dutoSubterraneo, false);
  addGrupo(re, "Poste de conexão", p.posteConexao, false);
  addGrupo(re, "Novo aterramento do poste", p.novoAterramentoPoste, false);
  addGrupo(re, "Caixa de emenda", p.caixaEmenda, true);
  addGrupo(re, "Etiqueta de identificação", p.plaquetaIdentificacao, true);
  addOutras(re, p.outrasFotos);
  pushAba(abas, "Rede Externa (RE)", re);

  const rc: CampoZip[] = [];
  addCabos(rc, p.lancamentoCabosRc, "Cabo");
  addGrupo(rc, "Entrada fachada", p.eqClienteFachada, false);
  addGrupo(rc, "Ambiente", p.eqClienteAmbiente, false);
  addGrupo(rc, "Rack", p.eqClienteRack, false);
  addGrupo(rc, "Entrada externa", p.rcEntradaExterna, false);
  addGrupo(rc, "Entrada interna", p.rcEntradaInterna, false);
  addGrupo(rc, "Terminação do cabo", p.rcTerminacaoCabo, false);
  addGrupo(rc, "Sobra técnica", p.rcSobraTecnica, true);
  addGrupo(rc, "Duto subterrâneo", p.rcDutoSubterraneo, false);
  addGrupo(rc, "Poste de conexão", p.rcPosteConexao, false);
  addGrupo(rc, "Novo aterramento do poste", p.rcNovoAterramentoPoste, false);
  addGrupo(rc, "Caixa de emenda", p.rcCaixaEmenda, true);
  addGrupo(rc, "Etiqueta de identificação", p.rcPlaquetaIdentificacao, true);
  addOutras(rc, p.outrasFotosRc);
  pushAba(abas, "Rede Cliente (RC)", rc);

  const eq: CampoZip[] = [];
  addEquipamentos(eq, p.eqClienteDgo ?? [], "Roseta");
  addEquipamentos(eq, p.eqClienteEquipamentos ?? [], "Equipamento");
  addGrupo(eq, "Identificação SGP no Cliente", p.eqClienteSgp, false);
  addGrupo(eq, "Etiqueta no cliente", p.eqClienteEtiqueta, false);
  addEquipamentos(eq, p.eqEstacaoDgo ?? [], "DGO DID ROUTER");
  addGrupo(eq, "Posição de conexão na estação", p.posicaoConexaoEstacao, false);
  addGrupo(eq, "Etiqueta de identificação na estação", p.etiquetaIdentificacao, false);
  addGrupo(eq, "Estação foto geral", p.eqEstacaoGeral, false);
  addGrupo(eq, "Rack da estação", p.eqEstacaoRack, false);
  addEquipamentos(eq, p.eqEstacaoEquipamento ?? [], "Equipamento estação");
  addGrupo(eq, "Etiqueta na estação", p.eqEstacaoEtiqueta, false);
  addOutras(eq, p.outrasFotosEqCliente);
  addOutras(eq, p.outrasFotosEqEstacao);
  pushAba(abas, "Equipamento", eq);

  const optico: CampoZip[] = [];
  const cliente = p.testeOptico?.cliente;
  const estacao = p.testeOptico?.estacao;
  addFaixas(optico, "Cliente 1550 nm", cliente?.nm1550 as TesteOpticoFaixaPayload[] | undefined);
  addFaixas(optico, "Cliente 1330 nm", cliente?.nm1330 as TesteOpticoFaixaPayload[] | undefined);
  addFaixas(optico, "Estação 1550 nm", estacao?.nm1550);
  addFaixas(optico, "Estação 1330 nm", estacao?.nm1330);
  pushAba(abas, "Teste Óptico", optico);

  const otdrPrincipal =
    row.tipo_execucao === "implantacao" ? p.testePotenciaImplantacao : p.testePotenciaEmpresarial;
  const otdrExtra =
    row.tipo_execucao === "implantacao" ? p.testePotenciaEmpresarial : p.testePotenciaImplantacao;
  const otdr: CampoZip[] = [];
  const pushOtdr = (itens: RelatorioPayload["testePotenciaEmpresarial"]["otdr"] | undefined, prefixo: string) => {
    (itens ?? []).forEach((item, index) => {
      const fotos = fotosValidas([item.foto]);
      if (!fotos.length) return;
      otdr.push({ nome: `${prefixo} ${index + 1}`, fotos });
    });
  };
  pushOtdr(otdrPrincipal?.otdr, "Teste OTDR");
  if ((otdrExtra?.otdr ?? []).some((item) => item.foto)) {
    pushOtdr(otdrExtra?.otdr, "Teste OTDR complementar");
  }
  pushAba(abas, "Teste OTDR", otdr);

  return abas;
}

export function nomePastaContrato(row: RelatorioTransmissao): string {
  return sanitizeZipSegment(row.os_wf?.trim() || row.cliente?.trim() || "contrato", "contrato");
}

function extensao(photo: StoredPhoto, blob: Blob): string {
  const doPath = photo.path?.match(/\.([a-zA-Z0-9]{2,5})$/)?.[1]?.toLowerCase();
  if (doPath && doPath !== "bin") return doPath;
  if (blob.type.includes("png")) return "png";
  if (blob.type.includes("webp")) return "webp";
  if (blob.type.includes("gif")) return "gif";
  if (blob.type.includes("pdf")) return "pdf";
  return "jpg";
}

async function baixarFoto(photo: StoredPhoto): Promise<Blob> {
  if (photo.path?.trim()) {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.storage.from(BUCKET).download(photo.path);
    if (!error && data) return data;
  }
  if (!photo.url?.trim()) throw new Error("Foto sem URL.");
  const response = await fetch(photo.url);
  if (!response.ok) throw new Error(`Falha ao baixar foto (${response.status}).`);
  return response.blob();
}

async function mapPool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      out[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return out;
}

export async function baixarRelatorioFotosZip(
  row: RelatorioTransmissao,
  onProgress?: (texto: string) => void,
): Promise<{ arquivo: string; fotos: number; falhas: number }> {
  const abas = coletarAbasFotos(row);
  const fotos = abas.flatMap((aba) => aba.campos.flatMap((campo) => campo.fotos));
  if (fotos.length === 0) throw new RelatorioSemFotosError();

  const raiz = nomePastaContrato(row);
  const zip = new JSZip();
  let feitas = 0;
  let falhas = 0;
  const usadasAbas = new Set<string>();

  for (const aba of abas) {
    const nomeAba = uniqueName(aba.nome, usadasAbas, "Aba");
    const usadasCampos = new Set<string>();
    for (const campo of aba.campos) {
      const nomeCampo = uniqueName(campo.nome, usadasCampos, "Campo");
      const blobs = await mapPool(campo.fotos, 4, async (foto) => {
        try {
          const blob = await baixarFoto(foto);
          return blob;
        } catch {
          falhas += 1;
          return null;
        } finally {
          feitas += 1;
          onProgress?.(`Baixando ${feitas}/${fotos.length}`);
        }
      });
      let seq = 0;
      blobs.forEach((blob, index) => {
        if (!blob) return;
        seq += 1;
        const ext = extensao(campo.fotos[index], blob);
        zip.file(`${raiz}/${nomeAba}/${nomeCampo}/foto_${seq}.${ext}`, blob);
      });
    }
  }

  if (feitas - falhas <= 0) {
    throw new Error("Não foi possível baixar as fotos deste relatório.");
  }

  onProgress?.("Compactando...");
  const blob = await zip.generateAsync({ type: "blob" });
  const arquivo = `${raiz}.zip`;
  saveAs(blob, arquivo);
  return { arquivo, fotos: feitas - falhas, falhas };
}
