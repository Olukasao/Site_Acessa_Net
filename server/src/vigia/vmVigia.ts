import fs from "node:fs";
import path from "node:path";

/**
 * Vigia do servidor do escritorio (VM). O chat interno manda um "estou vivo" por minuto; se parar, este site --
 * que fica fora do escritorio e segue no ar quando a VM cai -- avisa no Telegram, e avisa de novo quando volta.
 *
 * A Hostinger recicla o processo varias vezes por hora e as vezes mantem dois ao mesmo tempo. Por isso o estado
 * fica em arquivos, e quem cria (ou remove) o marcador da queda e o unico que envia: nao perde aviso nem repete.
 */
export interface VigiaProblema {
  id: string;
  texto: string;
}

export type VigiaSend = (text: string) => Promise<boolean>;

interface Queda {
  desde: number;
  enviado: boolean;
}

export const LIMITE_SEM_SINAL_MS = 5 * 60_000;
/** Marcador criado mas aviso nao confirmado (processo reciclado no meio do envio): outro processo tenta de novo. */
const REENVIO_MS = 2 * 60_000;

const hora = (ms: number) =>
  new Date(ms).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");

export function duracao(ms: number) {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
  return `${Math.floor(h / 24)} dias`;
}

export class VmVigia {
  private readonly arquivoSinal: string;
  private readonly arquivoQueda: string;
  private readonly arquivoAvisados: string;
  private fila: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly deps: { dir: string; send: VigiaSend; limiteMs?: number; now?: () => number }
  ) {
    this.arquivoSinal = path.join(deps.dir, "sinal.json");
    this.arquivoQueda = path.join(deps.dir, "queda.json");
    this.arquivoAvisados = path.join(deps.dir, "avisados.json");
  }

  private agora() {
    return this.deps.now?.() ?? Date.now();
  }

  private ler<T>(arquivo: string): T | null {
    try {
      return JSON.parse(fs.readFileSync(arquivo, "utf8")) as T;
    } catch {
      return null;
    }
  }

  private gravar(arquivo: string, valor: unknown) {
    fs.mkdirSync(this.deps.dir, { recursive: true, mode: 0o700 });
    const tmp = `${arquivo}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(valor), { mode: 0o600 });
    fs.renameSync(tmp, arquivo);
  }

  private async enviar(texto: string) {
    try {
      return await this.deps.send(texto);
    } catch {
      return false;
    }
  }

  /** Um de cada vez neste processo: dois sinais seguidos nao avisam a mesma coisa. */
  private emFila<T>(fn: () => Promise<T>): Promise<T> {
    const proxima = this.fila.then(fn, fn);
    this.fila = proxima.catch(() => undefined);
    return proxima;
  }

  /** Chegou o "estou vivo". Avisa se estava fora e o que mudou nos problemas informados. */
  sinal(problemas: VigiaProblema[]) {
    return this.emFila(async () => {
      const agora = this.agora();
      this.gravar(this.arquivoSinal, { em: agora });
      await this.avisarVolta(agora);
      await this.avisarProblemas(problemas);
    });
  }

  private async avisarVolta(agora: number) {
    const queda = this.ler<Queda>(this.arquivoQueda);
    if (!queda) return;
    const meu = `${this.arquivoQueda}.${process.pid}.voltou`;
    try {
      fs.renameSync(this.arquivoQueda, meu);
    } catch {
      return; // outro processo ja esta avisando
    }
    // Queda que nunca chegou a ser avisada: a mensagem de volta conta as duas coisas.
    const ok = await this.enviar(`✅ Servidor do escritório voltou às ${hora(agora)}.\nFicou sem sinal por ${duracao(agora - queda.desde)} (desde ${hora(queda.desde)}).`);
    if (ok) fs.rmSync(meu, { force: true });
    else fs.renameSync(meu, this.arquivoQueda); // tenta no proximo sinal
  }

  private async avisarProblemas(problemas: VigiaProblema[]) {
    const antes = this.ler<VigiaProblema[]>(this.arquivoAvisados) ?? [];
    const novos = problemas.filter((p) => !antes.some((a) => a.id === p.id));
    const resolvidos = antes.filter((a) => !problemas.some((p) => p.id === a.id));
    if (!novos.length && !resolvidos.length) return;
    const texto = [
      ...(novos.length ? ["⚠️ Atenção no servidor do escritório:", ...novos.map((p) => `• ${p.texto}`)] : []),
      ...(resolvidos.length ? [`${novos.length ? "\n" : ""}✅ Resolvido:`, ...resolvidos.map((p) => `• ${p.texto}`)] : [])
    ].join("\n");
    if (await this.enviar(texto)) this.gravar(this.arquivoAvisados, problemas);
  }

  /** Roda a cada minuto: sem sinal alem do limite, avisa uma vez por queda. */
  verificar() {
    return this.emFila(async () => {
      const agora = this.agora();
      const sinal = this.ler<{ em: number }>(this.arquivoSinal);
      if (!sinal || agora - sinal.em < (this.deps.limiteMs ?? LIMITE_SEM_SINAL_MS)) return;

      const aberta = this.ler<Queda>(this.arquivoQueda);
      if (aberta?.enviado) return;
      if (aberta) {
        let idade = 0;
        try {
          idade = agora - fs.statSync(this.arquivoQueda).mtimeMs;
        } catch {
          return;
        }
        if (idade < REENVIO_MS) return;
        this.gravar(this.arquivoQueda, aberta);
      } else {
        try {
          fs.writeFileSync(this.arquivoQueda, JSON.stringify({ desde: sinal.em, enviado: false }), { flag: "wx", mode: 0o600 });
        } catch {
          return; // outro processo chegou primeiro
        }
      }
      const desde = aberta?.desde ?? sinal.em;
      const ok = await this.enviar(
        `🔴 Servidor do escritório sem sinal há ${duracao(agora - desde)}.\nÚltimo sinal: ${hora(desde)}.\nPode ser a VM desligada, o chat interno parado ou a internet do escritório.`
      );
      if (ok) this.gravar(this.arquivoQueda, { desde, enviado: true });
      else fs.rmSync(this.arquivoQueda, { force: true }); // tenta de novo no proximo minuto
    });
  }

  testar() {
    return this.enviar("🔔 Teste do aviso no celular. Se você recebeu, o vigia do servidor está funcionando.");
  }
}

/** Envio pelo Telegram. Texto puro (sem parse_mode) e o token nunca aparece em erro ou log. */
export function createTelegramSend(config: { botToken: string | undefined; chatIds: string[] }, fetchImpl: typeof fetch = fetch): VigiaSend | null {
  const { botToken, chatIds } = config;
  if (!botToken || !chatIds.length) return null;
  return async (text) => {
    const resultados = await Promise.all(
      chatIds.map(async (chat_id) => {
        try {
          const r = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ chat_id, text }),
            signal: AbortSignal.timeout(6_000)
          });
          return r.ok;
        } catch {
          return false;
        }
      })
    );
    return resultados.some(Boolean);
  };
}
