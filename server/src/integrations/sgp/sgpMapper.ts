import { logAppointmentSource } from "./appointmentSourceLog.js";
import { parsePreferredPeriodLabel } from "../../support/preferredPeriod.js";
import type { ContractSummary, PublicTicketVisit, TicketStatus, TicketSummary } from "../../types.js";
import type { SgpContractRaw, SgpOccurrenceRaw } from "./sgpClient.js";
import { hmacSha256, sha256 } from "../../security/hash.js";
import { mapSgpStatus, normalizeChamadoStatus } from "./statusMapper.js";

/** Alguns campos de ocorrencia trazem ordens de servico aninhadas -- nao e uma chamada SGP separada. */
type SgpServiceOrderRaw = Record<string, unknown>;

/**
 * customerId LEGADO: SHA-256 puro do CPF. Como o CPF tem espaco de busca pequeno, o id (que vai no JWT, nas
 * sessoes e nos logs) permitia recuperar o CPF por forca bruta offline. Mantido para (a) continuar reconhecendo
 * sessoes/contratos emitidos antes da migracao e (b) o modo padrao enquanto CUSTOMER_ID_HMAC nao for ligado.
 */
export function legacyCustomerId(normalizedDocument: string) {
  return `customer_sgp_${sha256(normalizedDocument).slice(0, 16)}`;
}

/** customerId novo: HMAC-SHA256 com segredo do servidor (prefixo diferente: nunca colide com o legado). */
export function hmacCustomerId(normalizedDocument: string, secret: string) {
  return `customer_h1_${hmacSha256(`customer-id:${normalizedDocument}`, secret).slice(0, 24)}`;
}

export interface CustomerIdOptions {
  /** Com segredo informado, o id do cliente e derivado por HMAC (CUSTOMER_ID_HMAC=1). Sem segredo = legado. */
  hmacSecret?: string | undefined;
}

export function deriveCustomerId(normalizedDocument: string, options?: CustomerIdOptions) {
  return options?.hmacSecret ? hmacCustomerId(normalizedDocument, options.hmacSecret) : legacyCustomerId(normalizedDocument);
}

export function mapSgpCustomer(documento: string, contracts: SgpContractRaw[], idOptions?: CustomerIdOptions) {
  const firstContract = contracts[0];
  if (!firstContract) {
    return null;
  }

  const normalizedDocument = documento.replace(/\D/g, "");
  const customerId = deriveCustomerId(normalizedDocument, idOptions);
  const customerName = pickString(firstContract, [
    "cliente",
    "cliente_nome",
    "clienteNome",
    "nome",
    "razao",
    "razao_social",
    "razaoSocial",
    "nome_razaosocial"
  ]) || "Cliente Acessanet";

  const customer = {
    id: customerId,
    name: customerName,
    cpf: normalizedDocument,
    phone: findPhone(contracts),
    email: findCustomerEmail(contracts),
    emails: findCustomerEmails(contracts)
  };

  /**
   * CAUSA RAIZ de um vazamento de dados confirmado entre clientes: "id" de
   * CLIENTE e "id" de CONTRATO compartilham a mesma sequencia numerica no
   * SGP. Um registro de /api/ura/clientes/ (identificado pela presenca da
   * chave "contratos", mesmo vazia) e SEMPRE um CLIENTE, nunca um contrato
   * -- so os itens DENTRO de "contratos" sao contratos de verdade. Antes,
   * quando um cliente nao tinha nenhum contrato aninhado (ex.: cadastro de
   * teste, id de cliente 90007, sem contrato nenhum), o codigo caia num
   * fallback que tratava o PROPRIO registro de cliente como se fosse um
   * contrato, usando o id do CLIENTE (90007) como "contractId". Esse id
   * colidiu com um contratoId real de OUTRO cliente (90007 = contrato de
   * outra pessoa, com clienteId diferente) -- resultado: o cadastro de teste
   * via um "contrato 90007" na propria Central que, ao ser consultado por id,
   * trazia endereco/plano/fatura/conexao do outro cliente.
   *
   * Registros SEM a chave "contratos" vem de um endpoint diferente
   * (/api/ura/consultacliente/, usado como fallback de busca por CPF, e
   * tambem por consultCustomerByContract) -- esses SIM sao contratos
   * "chatos" (sem wrapper de cliente), com cpfCnpj/clienteId proprios.
   * Mesmo nesse caso, nunca aceitar sem checar: o cpf/cnpj do PROPRIO
   * registro precisa bater com o documento pesquisado, nunca confiar so no fato
   * de ter vindo de uma busca por esse documento (SGP pode, em tese, devolver
   * casamento incorreto/parcial).
   */
  const mappedContracts = contracts.flatMap((contract) => {
    const isCustomerWrapper = "contratos" in contract;

    if (isCustomerWrapper) {
      const nestedContracts = Array.isArray(contract.contratos) ? (contract.contratos as SgpContractRaw[]) : [];
      return nestedContracts.map((nested) => mapSgpContract(nested, customerId)).filter(Boolean);
    }

    if (!contractDocumentMatches(contract, normalizedDocument)) {
      return [];
    }

    const direct = mapSgpContract(contract, customerId);
    return direct ? [direct] : [];
  });

  return {
    customer,
    contracts: mappedContracts.filter((contract): contract is ContractSummary => Boolean(contract))
  };
}

/**
 * Defesa extra (nunca confiar so no fato de um registro ter vindo de uma
 * busca por este CPF/CNPJ): se o registro tiver seu proprio campo de cpf/cnpj
 * (acontece no formato "contrato chato" de /api/ura/consultacliente/,
 * ver SgpUraClient#consultCustomerByContract), ele precisa bater com o documento
 * pesquisado. Sem campo proprio pra checar, deixa passar (nao e o caso
 * que causou o vazamento -- esse ja fica bloqueado antes, pelo wrapper de
 * cliente).
 */
function contractDocumentMatches(contract: SgpContractRaw, normalizedDocument: string): boolean {
  const rawDocument = pickString(contract, ["cpfCnpj", "cpfcnpj", "cpf_cnpj", "documento", "cpf", "cnpj"]);
  if (!rawDocument) {
    return true;
  }

  return rawDocument.replace(/\D/g, "") === normalizedDocument;
}

export function mapSgpContract(contract: SgpContractRaw, customerId: string): ContractSummary | null {
  const id = pickString(contract, ["id", "id_contrato", "contratoId", "contrato_id", "idContrato", "contrato"]);

  if (!id) {
    return null;
  }

  const addressLine = buildAddressLine(contract);
  const city = pickString(contract, ["endereco_cidade", "enderecoCidade", "cidade"]);
  const state = pickString(contract, ["endereco_uf", "enderecoUf", "uf"]);
  const planName = pickString(contract, [
    "servicos.0.plano.descricao",
    "plano.descricao",
    "plano",
    "plano_nome",
    "planoNome",
    "servico",
    "servico_nome"
  ]) || "Plano Acessanet";
  const status = mapContractStatus(pickString(contract, ["status", "status_contrato", "situacao"]));

  return { id, customerId, addressLine, city, state, planName, status };
}

export function findPhone(contracts: SgpContractRaw[]) {
  for (const record of contracts) {
    const direct = pickStringDeep(record, [
      "celular",
      "celular1",
      "celular2",
      "cliente_celular",
      "clienteCelular",
      "telefone_celular",
      "telefoneCelular",
      "whatsapp",
      "telefone",
      "telefone1",
      "telefone2",
      "fone",
      "fone1",
      "fone2"
    ]);
    const phone = normalizeBrazilianPhone(direct);
    if (phone) {
      return phone;
    }

    const nestedPhone = pickPhoneFromNestedCollections(record);
    if (nestedPhone) {
      return nestedPhone;
    }

    const contatos = record.contatos as Record<string, unknown> | undefined;
    const celulares = Array.isArray(contatos?.celulares) ? contatos.celulares : [];
    for (const raw of celulares) {
      const normalized = normalizeBrazilianPhone(String(raw));
      if (normalized) {
        return normalized;
      }
    }
  }

  return "";
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Dois formatos confirmados ao vivo (2026-09-28) e um fallback defensivo:
 *  - /api/ura/consultacliente/ (contrato 3005): campo "emails" no proprio
 *    registro, lista de {tipoContato: "E-Mail", contato: "end@dominio.com"}.
 *  - /api/ura/clientes/ (cpfcnpj=22158468874): campo "contatos.emails",
 *    lista de strings puras (["end@dominio.com"]) -- mesmo formato aninhado
 *    que findPhone ja trata para "contatos.celulares".
 *  - Nomes de campo plano abaixo sao so um fallback defensivo, nunca
 *    confirmados nesta instancia do SGP.
 * consultCustomerByDocument tenta /api/ura/clientes/ primeiro e so cai pra
 * /api/ura/consultacliente/ se o primeiro nao achar nada -- entao os dois
 * formatos precisam ser tratados aqui.
 */
export function findCustomerEmail(contracts: SgpContractRaw[]) {
  return findCustomerEmails(contracts)[0] ?? "";
}

/**
 * TODOS os e-mails distintos do cliente, varrendo todos os contratos/registros, na ordem em que aparecem.
 * Um cliente com mais de um ponto pode ter e-mails diferentes por contrato (ex.: atualizaram so o 2o ponto);
 * o fluxo de recuperacao/primeiro acesso usa esta lista para deixar a pessoa escolher o destino do codigo.
 */
export function findCustomerEmails(contracts: SgpContractRaw[]): string[] {
  const vistos = new Set<string>();
  const resultado: string[] = [];
  const adicionar = (bruto: string) => {
    const value = String(bruto ?? "").trim().toLowerCase();
    if (EMAIL_PATTERN.test(value) && !vistos.has(value)) {
      vistos.add(value);
      resultado.push(value);
    }
  };

  for (const record of contracts) {
    const emails = Array.isArray(record.emails) ? (record.emails as Record<string, unknown>[]) : [];
    for (const entry of emails) {
      const tipo = String(entry.tipoContato ?? "").toLowerCase();
      if (tipo.includes("mail")) {
        adicionar(String(entry.contato ?? ""));
      }
    }

    const contatos = record.contatos as Record<string, unknown> | undefined;
    const contatosEmails = Array.isArray(contatos?.emails) ? contatos.emails : [];
    for (const raw of contatosEmails) {
      adicionar(String(raw ?? ""));
    }

    for (const key of ["email", "cliente_email", "clienteEmail", "e_mail"]) {
      adicionar(pickString(record, [key]));
    }
  }

  return resultado;
}

function pickPhoneFromNestedCollections(record: Record<string, unknown>) {
  const collections = ["telefones", "telefone", "telefones_cargos", "phones", "contatos"];
  for (const key of collections) {
    const value = record[key];
    if (!Array.isArray(value)) {
      continue;
    }

    for (const item of value) {
      if (!item || typeof item !== "object") {
        continue;
      }

      const phone = pickStringDeep(item as Record<string, unknown>, [
        "celular",
        "celular1",
        "telefone",
        "telefone1",
        "numero",
        "fone",
        "whatsapp"
      ]);
      const normalized = normalizeBrazilianPhone(phone);
      if (normalized) {
        return normalized;
      }
    }
  }

  return "";
}

function normalizeBrazilianPhone(value: string) {
  const rawDigits = value.replace(/\D/g, "");
  const candidates = [rawDigits, ...Array.from(value.matchAll(/(?:55)?\d{10,11}/g), (match) => match[0])];

  for (const candidate of candidates) {
    let digits = candidate.replace(/\D/g, "");
    if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
      digits = digits.slice(2);
    }

    if (digits.length === 10 || digits.length === 11) {
      return digits;
    }
  }

  return "";
}

function pickStringDeep(record: Record<string, unknown>, fields: string[]) {
  const targets = new Set(fields.map(normalizeFieldName));
  const stack: unknown[] = [record];

  while (stack.length > 0) {
    const current = stack.shift();
    if (!current || typeof current !== "object" || Array.isArray(current)) {
      continue;
    }

    for (const [key, value] of Object.entries(current)) {
      if (targets.has(normalizeFieldName(key)) && value !== undefined && value !== null && String(value).trim()) {
        return String(value).trim();
      }

      if (value && typeof value === "object") {
        stack.push(value);
      }
    }
  }

  return "";
}

function normalizeFieldName(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function buildAddressLine(contract: SgpContractRaw) {
  const endereco = contract.endereco as Record<string, unknown> | undefined;
  const source = endereco && typeof endereco === "object" ? endereco : contract;

  return [
    pickString(source, ["logradouro", "endereco_logradouro", "enderecoLogradouro", "endereco"]),
    pickString(source, ["numero", "endereco_numero", "enderecoNumero"]),
    pickString(source, ["bairro", "endereco_bairro", "enderecoBairro"])
  ]
    .filter(Boolean)
    .join(", ");
}

export function pickString(record: Record<string, unknown>, fields: string[]) {
  for (const field of fields) {
    const value = getNestedValue(record, field);
    if (value !== undefined && value !== null && String(value).trim()) {
      return String(value).trim();
    }
  }

  return "";
}

function getNestedValue(record: Record<string, unknown>, path: string): unknown {
  const parts = path.split(".");
  let current: unknown = record;

  for (const part of parts) {
    if (!current || typeof current !== "object") {
      return undefined;
    }

    if (Array.isArray(current)) {
      const index = Number(part);
      if (Number.isNaN(index) || index < 0 || index >= current.length) {
        return undefined;
      }
      current = current[index];
    } else {
      current = (current as Record<string, unknown>)[part];
    }
  }

  return current;
}

function mapContractStatus(value: string): ContractSummary["status"] {
  const normalized = value.toLowerCase();
  if (normalized.includes("ativo") || normalized.includes("active")) {
    return "ACTIVE";
  }
  if (normalized.includes("susp") || normalized.includes("bloq")) {
    return "SUSPENDED";
  }
  if (normalized.includes("cancel")) {
    return "CANCELED";
  }
  return "UNKNOWN";
}

export function mapSgpOccurrence(raw: SgpOccurrenceRaw, contractId: string): TicketSummary | null {
  const numero = String(pickString(raw, ["numero", "ocorrencia", "protocolo"]) || "");
  if (!numero) {
    return null;
  }

  const status = mapSgpStatus(String(pickString(raw, ["status"]) || ""));
  const openedAt = pickString(raw, ["data_cadastro", "data"]) || new Date().toISOString().slice(0, 10);
  const openedTime = normalizeClock(pickString(raw, ["hora_cadastro", "hora"])) || openingTimeFromProtocol(numero, openedAt) || "00:00";

  const ordensServicos = Array.isArray((raw as Record<string, unknown>).ordens_servicos)
    ? ((raw as Record<string, unknown>).ordens_servicos as SgpServiceOrderRaw[])
    : [];

  const primaryOs = ordensServicos[0];
  const schedule = resolveAppointmentSchedule(raw, ordensServicos);
  const statusOs = schedule?.os ?? primaryOs;
  const osStatus = statusOs ? mapSgpStatus(String(pickString(statusOs, ["status"]) || "")) : undefined;
  const appointmentDate = schedule?.date ?? "";
  // Horario so de campo de agendamento do SGP. Sem hora no SGP: "horario a confirmar" (nunca uma hora achada no texto
  // livre -- o texto traz, por exemplo, a "Ultima leitura" do diagnostico, que virava horario de visita).
  const appointmentStart = schedule?.time ?? "";
  if (schedule) logAppointmentSource(numero, schedule.date, schedule.time, schedule.source);
  const finalStatus = applyAppointmentStatus(osStatus ?? status, appointmentDate);
  const normalized = normalizeChamadoStatus(finalStatus);

  return {
    id: numero,
    protocol: numero,
    contractId,
    status: finalStatus,
    statusInterno: normalized.status,
    title: pickString(raw, ["tipo", "motivo", "assunto"]) || "Chamado",
    description: pickString(raw, ["conteudo", "descricao", "observacao"]) || "",
    createdAt: `${openedAt}T${openedTime}:00`,
    updatedAt: `${openedAt}T${appointmentStart || openedTime}:00`,
    ...(appointmentDate
      ? {
          appointment: {
            id: numero,
            ticketId: numero,
            contractId,
            date: appointmentDate,
            windowStart: appointmentStart,
            windowEnd: "",
            addressLine: pickString(raw, ["endereco", "endereco_instalacao"]) || "",
            city: pickString(raw, ["cidade", "endereco_cidade"]) || "",
            state: pickString(raw, ["uf", "endereco_uf"]) || ""
          }
        }
      : {})
  };
}

/**
 * Tecnico responsavel pela OS, pelos mesmos campos que a Agenda de Tecnicos le do SGP ("responsavel" /
 * "os_tecnico_responsavel": nome quando preenchido, senao username). Vazio quando o SGP nao informa.
 */
export function extractTechnicianName(raw: SgpOccurrenceRaw): string | undefined {
  const orders = Array.isArray((raw as Record<string, unknown>).ordens_servicos)
    ? ((raw as Record<string, unknown>).ordens_servicos as SgpServiceOrderRaw[])
    : [];
  for (const os of orders) {
    const name = pickString(os, ["responsavel", "os_tecnico_responsavel", "tecnico_nome", "tecnico"]);
    const clean = name.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
    if (clean) return clean;
  }
  return undefined;
}

export function mapSgpOsToCustomerVisit(raw: SgpOccurrenceRaw, contractId: string): PublicTicketVisit | null {
  const numero = String(pickString(raw, ["numero", "ocorrencia", "protocolo"]) || "");
  if (!numero) {
    return null;
  }

  const status = mapSgpStatus(String(pickString(raw, ["status"]) || ""));
  const openedAt = pickString(raw, ["data_cadastro", "data"]) || new Date().toISOString().slice(0, 10);
  const openedTime = normalizeClock(pickString(raw, ["hora_cadastro", "hora"])) || openingTimeFromProtocol(numero, openedAt) || "00:00";

  const ordensServicos = Array.isArray((raw as Record<string, unknown>).ordens_servicos)
    ? ((raw as Record<string, unknown>).ordens_servicos as SgpServiceOrderRaw[])
    : [];

  const primaryOs = ordensServicos[0];
  const schedule = resolveAppointmentSchedule(raw, ordensServicos);
  const statusOs = schedule?.os ?? primaryOs;
  const osStatus = statusOs ? mapSgpStatus(String(pickString(statusOs, ["status"]) || "")) : undefined;
  const appointmentDate = schedule?.date ?? "";
  // Horario so de campo de agendamento do SGP. Sem hora no SGP: "horario a confirmar" (nunca uma hora achada no texto
  // livre -- o texto traz, por exemplo, a "Ultima leitura" do diagnostico, que virava horario de visita).
  const appointmentStart = schedule?.time ?? "";
  if (schedule) logAppointmentSource(numero, schedule.date, schedule.time, schedule.source);
  const finalStatus = applyAppointmentStatus(osStatus ?? status, appointmentDate);
  const normalized = normalizeChamadoStatus(finalStatus);

  /** Quando fechado, "data_finalizacao" (confirmado ao vivo em 2026-09-28) e a data real de encerramento -- usada pra "updatedAt", de onde o corte de 30 dias do historico conta. */
  const finalizedAt = normalized.status === "closed" ? pickString(raw, ["data_finalizacao"]) : "";

  const appointment = appointmentDate
    ? {
        id: numero,
        ticketId: numero,
        contractId,
        date: appointmentDate,
        windowStart: appointmentStart,
        windowEnd: "",
        addressLine: pickString(raw, ["endereco", "endereco_instalacao"]) || "",
        city: pickString(raw, ["cidade", "endereco_cidade"]) || "",
        state: pickString(raw, ["uf", "endereco_uf"]) || ""
      }
    : undefined;

  const base = {
    id: numero,
    protocol: numero,
    contractId,
    status: finalStatus,
    statusInterno: normalized.status,
    title: pickString(raw, ["tipo", "motivo", "assunto"]) || "Chamado",
    createdAt: `${openedAt}T${openedTime}:00`,
    updatedAt: finalizedAt ? `${finalizedAt}T${openedTime}:00` : `${openedAt}T${appointmentStart || openedTime}:00`,
    appointment
  };

  /**
   * Quando o chamado e encerrado no SGP, o campo "conteudo" deixa de ser a
   * descricao de abertura e passa a guardar a nota/motivo do encerramento
   * (confirmado ao vivo em 2026-09-28, contrato 3005: status "Encerrada" com
   * conteudo "Chamado finalizado pois o teste foi concluido."). So extrai
   * quando o chamado esta realmente fechado, para nao confundir com a
   * descricao original de um chamado ainda aberto.
   */
  const closureReason = normalized.status === "closed" ? pickString(raw, ["conteudo"]) : "";

  const withClosureReason = closureReason ? { ...base, closureReason } : base;
  const preferredPeriod =
    normalized.status !== "closed"
      ? parsePreferredPeriodLabel(`${pickString(raw, ["conteudo", "descricao", "observacao"]) || ""} ${ordensServicos.map((os) => pickString(os, ["conteudo", "descricao", "observacao"]) || "").join(" ")}`)
      : undefined;
  const connectionStatus = extractConnectionStatus(raw);
  const withPeriod = preferredPeriod ? { ...withClosureReason, preferredPeriod } : withClosureReason;
  return connectionStatus ? { ...withPeriod, connectionStatus } : withPeriod;
}

export function extractConnectionStatus(raw: SgpOccurrenceRaw): "ONLINE" | "OFFLINE" | undefined {
  const content = String(pickString(raw, ["conteudo", "descricao", "observacao"]) || "");
  const osContent = Array.isArray((raw as Record<string, unknown>).ordens_servicos)
    ? ((raw as Record<string, unknown>).ordens_servicos as SgpServiceOrderRaw[])[0]
    : undefined;

  const osContentText = osContent ? String(pickString(osContent, ["conteudo", "descricao", "observacao"]) || "") : "";
  const combined = normalizeDiagnosticText(`${content} ${osContentText}`);

  if (
    /status\s+do\s+equipamento:\s*offline/.test(combined) ||
    /cliente\s+offline\b/.test(combined) ||
    /\bonu\s+offline\b/.test(combined) ||
    /\bsem\s+conexao\b/.test(combined) ||
    /\bsem\s+sinal\b/.test(combined) ||
    /\bperda\s+de\s+sinal\b/.test(combined) ||
    /\blos\b/.test(combined) ||
    // "LOSS" (Loss Of Signal, confirmado ao vivo em ordens de servico reais, contrato 5989:
    // "Status:LOSS" / "Ultimo Alarme:LOSS") e uma palavra DIFERENTE de "LOS" pro regex (o \b
    // final de /\blos\b/ nao bate com o "s" extra de "loss") -- faltava este caso.
    /\bloss\b/.test(combined) ||
    // Formato usado nas anotacoes reais de diagnostico do time (confirmado ao vivo em 2026-09-28,
    // contrato 5989): "DIAGNOSTICO: Cliente OFFLINE ..." / "DIAGNOSTICO: Offline ...", sem
    // "status do equipamento" nem "cliente" logo antes de "offline".
    /diagnostico:\s*(cliente\s+)?offline\b/.test(combined) ||
    // Formato gerado pelo PROPRIO app (DIAGNOSTICO APP ACESSANET, ver diagnosis/engine.ts
    // buildConnectionLines) quando o cliente faz autodiagnose: "ONU: Offline | PON: Offline |
    // PPPoE: Offline". Sem isso, o diagnostico que o proprio sistema gerou numa ocorrencia
    // ficava invisivel pra ele mesmo numa consulta seguinte (confirmado 2026-10-05, contrato
    // 5989 -- nao mudou o resultado desse caso especifico pq a ocorrencia ja estava fora da
    // janela de 48h, mas o gap existia). PPPoE e o sinal mais direto de sessao de internet
    // ativa -- ONU/PON online nao garante PPPoE autenticado.
    /\bpppoe:\s*offline\b/.test(combined)
  ) {
    return "OFFLINE";
  }

  if (
    /status\s+do\s+equipamento:\s*online/.test(combined) ||
    /cliente\s+online\b/.test(combined) ||
    /status\s+da\s+onu:\s*normal/.test(combined) ||
    /verificacao\s+de\s+status\s+da\s+onu:\s*normal/.test(combined) ||
    /analise\s+de\s+extrato\s+de\s+trafego:\s*sem\s+quedas\s+constantes/.test(combined) ||
    // Mesmo formato real acima, variante ONLINE: "DIAGNOSTICO: ONLINE ..." / "DIAGNOSTICO: Online.".
    /diagnostico:\s*(cliente\s+)?online\b/.test(combined) ||
    // Mesmo caso do PPPoE offline acima, variante ONLINE: "PPPoE: Online" gerado pelo proprio app.
    /\bpppoe:\s*online\b/.test(combined)
  ) {
    return "ONLINE";
  }

  return undefined;
}

function normalizeDiagnosticText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/**
 * Horario real da visita no SGP. Fontes, da mais especifica para a mais geral:
 *  1) as ordens de servico da ocorrencia (campo "os_data_agendamento", "AAAA-MM-DD HH:MM:SS", que e o que a
 *     agenda de tecnicos grava ao reagendar; ou "data_agendamento"/"hora_agendamento"), escolhendo a OS aberta com o
 *     agendamento mais adiante (reagendar nao pode ficar preso na primeira OS da lista);
 *  2) a propria ocorrencia ("data_agendamento"/"hora_agendamento").
 * NUNCA usa "data"/"hora" da ocorrencia: sao a data e a hora de ABERTURA, e tratavam a abertura como agendamento,
 * o que congelava o primeiro horario para sempre.
 */
const SCHEDULE_DATETIME_FIELDS = ["os_data_agendamento", "data_agendamento", "data_hora_agendamento", "data_agendada", "agendamento"];
const SCHEDULE_TIME_FIELDS = ["os_hora_agendamento", "hora_agendamento", "hora_agendada"];

/**
 * A lista de ocorrencias traz "data_cadastro" sem hora. O protocolo do SGP e AAMMDDHHMMSS (ex.: 261030085200 =
 * 30/10/26 08:52), entao a hora de abertura sai dele -- so quando a data do protocolo bate com a data de cadastro.
 */
export function openingTimeFromProtocol(protocol: string, openedDate: string): string {
  const match = /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\d{2}$/.exec(protocol);
  if (!match) return "";
  const [, yy, mm, dd, hh, mi] = match;
  if (`20${yy}-${mm}-${dd}` !== openedDate.slice(0, 10) || Number(hh) > 23 || Number(mi) > 59) return "";
  return `${hh}:${mi}`;
}

function normalizeClock(value: string): string {
  const match = value.match(/(\d{1,2}):(\d{2})/);
  return match ? `${match[1]!.padStart(2, "0")}:${match[2]}` : "";
}

function parseScheduleValue(value: string): { date: string; time: string } | undefined {
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}:\d{2}))?/);
  if (iso) {
    return { date: `${iso[1]}-${iso[2]}-${iso[3]}`, time: iso[4] ? normalizeClock(iso[4]) : "" };
  }
  const br = value.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[ T,]+(\d{1,2}:\d{2}))?/);
  if (br) {
    return { date: `${br[3]}-${br[2]}-${br[1]}`, time: br[4] ? normalizeClock(br[4]) : "" };
  }
  return undefined;
}

function readSchedule(record: Record<string, unknown>): { date: string; time: string; source: string } | undefined {
  for (const field of SCHEDULE_DATETIME_FIELDS) {
    const value = pickString(record, [field]);
    const parsed = value ? parseScheduleValue(value) : undefined;
    if (!parsed) continue;
    if (parsed.time) return { date: parsed.date, time: parsed.time, source: field };
    const timeField = SCHEDULE_TIME_FIELDS.find((name) => normalizeClock(pickString(record, [name])));
    return timeField
      ? { date: parsed.date, time: normalizeClock(pickString(record, [timeField])), source: `${field}+${timeField}` }
      : { date: parsed.date, time: "", source: `${field} (sem hora)` };
  }
  return undefined;
}

export function resolveAppointmentSchedule(
  raw: SgpOccurrenceRaw,
  ordensServicos: SgpServiceOrderRaw[]
): { date: string; time: string; source: string; os?: SgpServiceOrderRaw } | undefined {
  const scheduled = ordensServicos
    .map((os) => ({
      os,
      schedule: readSchedule(os),
      open: normalizeChamadoStatus(mapSgpStatus(String(pickString(os, ["status"]) || ""))).status !== "closed"
    }))
    .filter((item): item is { os: SgpServiceOrderRaw; schedule: { date: string; time: string; source: string }; open: boolean } => Boolean(item.schedule));

  if (scheduled.length > 0) {
    const pool = scheduled.some((item) => item.open) ? scheduled.filter((item) => item.open) : scheduled;
    const best = pool.reduce((latest, item) =>
      `${item.schedule.date} ${item.schedule.time}` > `${latest.schedule.date} ${latest.schedule.time}` ? item : latest
    );
    const osId = pickString(best.os, ["id", "os_id"]);
    return { ...best.schedule, source: `OS ${osId || "?"}: ${best.schedule.source}`, os: best.os };
  }

  const own = readSchedule(raw);
  return own ? { ...own, source: `ocorrencia: ${own.source}` } : undefined;
}

function applyAppointmentStatus(status: TicketStatus, appointmentDate: string): TicketStatus {
  if (!appointmentDate) {
    return status;
  }

  const keepStatuses = new Set<TicketStatus>(["TECH_ON_THE_WAY", "IN_PROGRESS", "RESOLVED", "CANCELED"]);
  if (keepStatuses.has(status)) {
    return status;
  }

  return "SCHEDULED";
}
