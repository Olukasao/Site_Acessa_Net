import type { OltCloudClient } from "./oltCloudClient.js";
import { equipmentState, normalizeEquipment } from "./oltEquipmentNormalizer.js";

export type OltConnectionStatus = "ONLINE" | "OFFLINE" | "UNKNOWN";

export interface OltClientConnection {
  status: OltConnectionStatus;
  lastStatusUpdate: string | null;
  deviceCount: number;
}

/**
 * equipment/list?external_client_contract_id=X faz match por SUBSTRING, nao
 * por igualdade -- confirmado ao vivo em 2026-10-07: filtrar pelo contrato
 * "5932" devolveu tambem um equipamento de OUTRO contrato ("35932", cliente
 * totalmente diferente), junto com o correto quando ele existia na mesma
 * pagina. NUNCA confiar no filtro da API sozinho -- sempre reconferir aqui
 * que externalContractId bate EXATAMENTE com o contrato pesquisado antes de
 * usar qualquer resultado (mesmo principio do resto do backend, ver
 * security/ownership.ts e integrations/sgp/sgpMapper.ts: um vazamento real
 * entre clientes ja aconteceu antes por confiar demais num filtro/id da API
 * sem reconferir igualdade exata).
 */
export async function getClientConnectionStatus(
  client: OltCloudClient,
  contractId: string
): Promise<OltClientConnection> {
  const raw = await client.listEquipment({ external_client_contract_id: contractId });
  const devices = raw.map(normalizeEquipment).filter((item) => item.externalContractId === contractId);

  if (devices.length === 0) {
    return { status: "UNKNOWN", lastStatusUpdate: null, deviceCount: 0 };
  }

  // Algum equipamento caido => OFFLINE. ONLINE so quando TODOS dizem "online"; qualquer status desconhecido => UNKNOWN
  // (a tela mostra "Não confirmado", nunca "Online" so porque o contrato esta ativo).
  const states = devices.map(equipmentState);
  const anyOffline = states.includes("OFFLINE");
  const allOnline = states.every((state) => state === "ONLINE");
  const lastStatusUpdate =
    devices
      .map((item) => item.lastStatusUpdate)
      .filter((value): value is string => Boolean(value))
      .sort()
      .pop() ?? null;

  return {
    status: anyOffline ? "OFFLINE" : allOnline ? "ONLINE" : "UNKNOWN",
    lastStatusUpdate,
    deviceCount: devices.length
  };
}

/**
 * Numero de serie da ONU escrito no texto de um chamado de campo ("SN: HWTC79EDB2B1"). Serve para achar o equipamento na
 * OLT Cloud quando ele nao tem o contrato cadastrado (external_client_contract_id vazio), caso em que a busca por contrato
 * volta sem nada. So aceita o formato de serial de ONU (letras e numeros, 8 a 16 caracteres, com pelo menos uma letra e um numero).
 */
export function extractSerialFromText(text: string): string | null {
  const match = /\bSN\s*[:=]?\s*([A-Za-z0-9]{8,16})\b/i.exec(text);
  const serial = match?.[1]?.toUpperCase();
  return serial && /[A-Z]/.test(serial) && /\d/.test(serial) ? serial : null;
}

/** Equipamento da OLT pelo serial, com o status lido agora. O filtro da API pode casar por trecho: confere igualdade exata. */
export async function getEquipmentBySerial(client: OltCloudClient, serial: string): Promise<{ status: OltConnectionStatus; lastStatusUpdate: string | null } | null> {
  const raw = await client.listEquipment({ serial_number: serial });
  const device = raw.map(normalizeEquipment).find((item) => (item.serialNumber ?? "").toUpperCase() === serial);
  if (!device) {
    return null;
  }
  return { status: equipmentState(device), lastStatusUpdate: device.lastStatusUpdate };
}
