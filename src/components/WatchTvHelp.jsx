import { ChevronDown, Tv } from "lucide-react";
import { whatsappLink } from "../data/site";
import "./watchTvHelp.css";

/**
 * Explicação "Não encontrei o app Watch na minha TV" — o mesmo texto no site (seção de entretenimento)
 * e na Central do Assinante (Meus serviços). tone="dark" para fundo escuro, "light" para fundo claro.
 */
export default function WatchTvHelp({ tone = "light", className = "" }) {
  return (
    <details className={`watch-help watch-help--${tone} ${className}`.trim()}>
      <summary>
        <span className="watch-help-icon" aria-hidden="true">
          <Tv size={20} />
        </span>
        <span className="watch-help-title">Não encontrei o app Watch na minha TV. E agora?</span>
        <ChevronDown size={18} className="watch-help-chevron" aria-hidden="true" />
      </summary>
      <div className="watch-help-body">
        <p>
          Algumas Smart TVs, principalmente modelos mais antigos ou com sistema próprio da fabricante, não são
          compatíveis com o app da Watch ou estão com o sistema desatualizado.
        </p>
        <strong>Como resolver:</strong>
        <ol>
          <li>
            Tente atualizar o sistema da TV (<em>Configurações › Sistema › Atualização</em>).
          </li>
          <li>
            Se mesmo assim o app não aparecer, a solução mais simples é ligar um <b>Fire TV Stick</b> (da Amazon) na
            entrada HDMI da TV. Ele transforma qualquer TV com HDMI em Smart TV compatível com a Watch.
          </li>
          <li>Enquanto isso, você já pode assistir pelo celular, tablet ou computador.</li>
        </ol>
        <p className="watch-help-foot">
          Ficou com dúvida?{" "}
          <a
            href={whatsappLink("Olá! Quero ajuda para saber se minha TV é compatível com o app da Watch.")}
            target="_blank"
            rel="noopener noreferrer"
          >
            Fale com a gente
          </a>{" "}
          que ajudamos a conferir o modelo da sua TV.
        </p>
      </div>
    </details>
  );
}
