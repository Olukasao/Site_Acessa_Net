import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppExtrasContext, LoginBackdropContext } from "./homeHeroSlot";
import PageMeta from "./PageMeta";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
	  ArrowUpRight,
	  BadgeCheck,
	  Bell,
	  CalendarClock,
  CheckCircle2,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  ClipboardList,
  Copy,
  CreditCard,
  Ellipsis,
  Eye,
  EyeOff,
  FileSignature,
  Gauge,
  Globe2,
  HandCoins,
  Home,
  KeyRound,
  LifeBuoy,
  Lightbulb,
  Loader2,
  LogOut,
  Megaphone,
  Menu,
  MessageCircle,
  PhoneCall,
  Printer,
  QrCode,
  ReceiptText,
  RefreshCw,
  Router,
  Send,
  ShieldCheck,
  Sparkles,
  Ticket,
  UserRound,
  Wifi,
  WifiOff,
  Wrench,
  Zap,
  Paperclip,
  FileText,
  X
} from "lucide-react";
import logo from "../assets/logo-acessanet-3d.png";
import {
  ClienteApiError,
  getWifiAvailability,
  changePassword,
  chatRequest,
	  checkLocalAccess,
	  clearTokens,
	  clienteRequest,
	  createClientMessageId,
  forgotPassword,
  getChatToken,
  getMaskedEmailForReset,
  getPaymentPromiseStatus,
  getTermoAdesao,
  acceptTermoAdesao,
  isValidDocument,
  listActiveNotices,
  listContractSignatures,
  logSignatureEvent,
  loginLocal,
  logoutCustomer,
  maskDocument,
  normalizeDocument,
  readSelectedContractId,
  readTokens,
  recordCentralActivity,
  recordNoticeView,
  requestFirstAccessCode,
  resetPasswordWithToken,
  saveSelectedContractId,
  setupLocalPassword,
  verifyResetCode,
  consumeSessionExpiredNotice
} from "./clienteApi";
import NoticeBanner from "./central/NoticeBanner";
import VisitLocationCard from "./central/VisitLocationCard";
import WifiManagerCard from "./central/WifiManagerCard";
import ToastHost, { showToast } from "./central/Toast";
import { LocationCaptureField, isNativeApp, submitLocation } from "./central/locationCapture";
import NetworkIncidentBanner from "./central/NetworkIncidentBanner";
import NoticeCard from "./central/NoticeCard";
import NoticeModal from "./central/NoticeModal";
import { hasSeenThisSession, markSeenThisSession } from "./central/noticeSessionState";
import SignaturePendingModal from "./central/SignaturePendingModal";
import SignaturePendingBanner from "./central/SignaturePendingBanner";
import {
  clearSignatureModalSessionState,
  hasShownSignatureModalThisSession,
  markSignatureModalShownThisSession
} from "./central/signaturePendingSessionState";
import PlanUpgradeShowcase from "./central/PlanUpgradeShowcase";
import PlanUpgradeModal from "./central/PlanUpgradeModal";
import PaymentPromiseModal from "./central/PaymentPromiseModal";
import RatingPrompt from "./central/RatingPrompt";
import AppAndroidLaunch from "./central/AppAndroidLaunch";
import {
  PLAN_UPGRADE_BENEFITS,
  RECOMMENDED_PLAN,
  calculatePriceDifference,
  isEligibleForUpgrade,
  resolveCurrentPlanPrice,
  resolveRecommendedPlanPrice
} from "./planUpgradeCatalog";
import { PLAN_UPGRADE_EVENTS, trackPlanUpgradeEvent } from "./planUpgradeAnalytics";
import { formatCurrency } from "./format";
import { company, whatsappLink } from "../data/site";
import "./styles/clienteArea.css";
import "./styles/clienteHome.css";
import "./styles/clienteAreaSkin.css";
import "./styles/clienteLogin.css";
import "./styles/centralNotices.css";
import "./styles/planUpgrade.css";
import "./styles/signatures.css";
import "./styles/paymentPromise.css";
import WatchTvHelp from "../components/WatchTvHelp";
import "./styles/cliente.lab.css";

/**
 * Desativado a pedido do cliente (2026-10-02) enquanto o endpoint real do
 * SGPSign nao e confirmado -- esconde o menu/pagina/modal/banner e para de
 * consultar o backend. Religar (true) quando a integracao real (ou um
 * mock controlado) estiver pronta pra mostrar a clientes de verdade.
 */
const SIGNATURES_FEATURE_ENABLED = false;

const navItems = [
  { to: "/cliente", label: "Início", icon: Home, exact: true },
  { to: "/cliente/internet", label: "Internet", icon: Wifi },
  { to: "/cliente/faturas", label: "Faturas", icon: CircleDollarSign },
  { to: "/cliente/plano", label: "Plano", icon: BadgeCheck },
  { to: "/cliente/atendimento", label: "Atendimento", icon: MessageCircle },
  { to: "/cliente/chamados", label: "Chamados", icon: Ticket },
  { to: "/cliente/assinaturas", label: "Assinaturas", icon: FileSignature },
  { to: "/cliente/perfil", label: "Perfil", icon: UserRound }
];

const mobileNavItems = [
  navItems[0],
  navItems[2],
  navItems[4],
  navItems[5],
  navItems[7]
];

const attendanceCategoryOrder = [
  "router_password",
  "wifi_problem",
  "intermittent",
  "slow_internet",
  "no_internet",
  "websites",
  "equipment",
  "phone",
  "other"
];

const financialAttendanceCategories = [
  {
    id: "billing_second_copy",
    title: "2ª via de boleto",
    description: "Solicitar emissão da segunda via do boleto."
  },
  {
    id: "billing_dispute",
    title: "Contestação de cobrança",
    description: "Informar cobrança indevida ou dúvida sobre valores."
  }
];

const financialAttendanceCategoryIds = new Set(financialAttendanceCategories.map((category) => category.id));

const offlineDiagnosticOptions = [
  { id: "red_light", label: "Luz vermelha no modem/ONU" },
  { id: "no_red_light", label: "Nenhuma luz vermelha" },
  { id: "equipment_off", label: "Modem/ONU está apagado" },
  { id: "lights_normal", label: "As luzes estão normais, mas continuo sem internet" },
  { id: "unknown", label: "Não sei identificar" }
];

const attendanceIssueVisuals = {
  no_internet: {
    icon: WifiOff,
    tone: "red",
    tip: "Antes de abrir o atendimento, confirme se o roteador está ligado e se os cabos estão conectados."
  },
  slow_internet: {
    icon: Gauge,
    tone: "orange",
    tip: "Se possível, faça um teste próximo ao roteador antes de abrir o atendimento."
  },
  intermittent: {
    icon: Zap,
    tone: "green",
    tip: "Observe se as quedas acontecem em todos os aparelhos ou apenas em um dispositivo."
  },
  wifi_problem: {
    icon: Wifi,
    tone: "blue",
    tip: "Tente aproximar o dispositivo do roteador para verificar se o sinal melhora."
  },
  router_password: {
    icon: KeyRound,
    tone: "purple",
    tip: "Tenha em mãos o nome da rede Wi-Fi que deseja alterar para agilizar o atendimento."
  },
  websites: {
    icon: Globe2,
    tone: "amber",
    tip: "Verifique se o problema acontece em mais de um navegador ou apenas em um site específico."
  },
  equipment: {
    icon: Router,
    tone: "teal",
    tip: "Confira se as luzes do modem estão acesas e se os cabos estão bem encaixados."
  },
  phone: {
    icon: PhoneCall,
    tone: "sky",
    tip: "Confira se o aparelho telefônico está ligado corretamente antes de abrir o atendimento."
  },
  other: {
    icon: Ellipsis,
    tone: "slate",
    tip: "Descreva o problema com o máximo de detalhes para direcionarmos melhor seu atendimento."
  },
  billing_second_copy: {
    icon: ClipboardList,
    tone: "amber",
    tip: "Tenha em mãos o mês de referência do boleto para agilizar a solicitação."
  },
  billing_dispute: {
    icon: CircleDollarSign,
    tone: "orange",
    tip: "Tenha em mãos o boleto ou valor que deseja verificar com o atendimento."
  }
};

export default function ClienteArea() {
  const navigate = useNavigate();
  const location = useLocation();
  const [bootstrapping, setBootstrapping] = useState(true);
  const [customer, setCustomer] = useState(null);
  const [contracts, setContracts] = useState([]);
  const [selectedContractId, setSelectedContractId] = useState("");
  // CPF com mais de um ponto: logo após o login, a pessoa escolhe em qual quer entrar.
  const [choosingPoint, setChoosingPoint] = useState(false);
  const [connection, setConnection] = useState(null);
  const [billing, setBilling] = useState(null);
  const [invoiceData, setInvoiceData] = useState(null);
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const [invoicesError, setInvoicesError] = useState("");
  const [promiseStatus, setPromiseStatus] = useState(null);
  const [promiseStatusLoading, setPromiseStatusLoading] = useState(false);
  const [tickets, setTickets] = useState([]);
  const [currentTicket, setCurrentTicket] = useState(null);
  const [categories, setCategories] = useState([]);
  const [signatureData, setSignatureData] = useState(null);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [notices, setNotices] = useState([]);
  const [dismissedNoticeKeys, setDismissedNoticeKeys] = useState(() => new Set());
  const recordedNoticeViewsRef = useRef(new Set());
  /**
   * Cancelamento + guarda contra corrida assincrona: troca de contrato ou
   * novo login na mesma aba precisa invalidar qualquer requisicao ainda em
   * andamento da selecao/sessao anterior -- sem isso, uma resposta lenta de
   * connection/billing/invoices de um cliente anterior pode chegar depois e
   * sobrescrever os dados do cliente atual (causa raiz de um vazamento de
   * dados entre clientes confirmado nesta Central -- ver investigacao).
   */
  const customerDataAbortRef = useRef(null);
  const invoicesAbortRef = useRef(null);
  const promiseStatusAbortRef = useRef(null);
  const selectedContractApiIdRef = useRef("");

  useEffect(() => {
    document.body.classList.add("cliente-area-shell");

    return () => {
      document.body.classList.remove("cliente-area-shell");
    };
  }, []);

  const selectedContract = useMemo(
    () => contracts.find((contract) => contract.id === selectedContractId) || contracts[0],
    [contracts, selectedContractId]
  );
  const selectedContractApiId = selectedContract?.id || "";

  useEffect(() => {
    selectedContractApiIdRef.current = selectedContractApiId;
  }, [selectedContractApiId]);

  const authenticated = Boolean(customer);
  const pageKey = getPageKey(location.pathname);

  useEffect(() => {
    if (!authenticated) return;

    const eventByPage = {
      inicio: "VIEW_HOME",
      plano: "VIEW_PLAN",
      faturas: "VIEW_INVOICES",
      internet: "VIEW_CONNECTION",
      chamados: "VIEW_TICKETS"
    };
    const eventType = eventByPage[pageKey];
    if (!eventType) return;

    void recordCentralActivity({
      eventType,
      page: pageKey,
      contractId: selectedContractApiId || undefined
    }).catch(() => {});
  }, [authenticated, pageKey, selectedContractApiId]);

  const setSelectedContract = useCallback(
    (contractId) => {
      setSelectedContractId(contractId);
      saveSelectedContractId(customer?.id, contractId);
    },
    [customer?.id]
  );

  const bootstrap = useCallback(async () => {
    const { accessToken } = readTokens();
    if (!accessToken) {
      setBootstrapping(false);
      return;
    }

    try {
      const [profile, contractList] = await Promise.all([
        clienteRequest("/api/me"),
        clienteRequest("/v1/contracts")
      ]);

      const nextContracts = Array.isArray(contractList) ? contractList : [];
      const storedContractId = readSelectedContractId(profile?.id);
      const nextContractId = pickDefaultContractId(nextContracts, storedContractId);

      setCustomer(profile);
      setContracts(nextContracts);
      setSelectedContractId(nextContractId);
      saveSelectedContractId(profile?.id, nextContractId);
    } catch {
      clearTokens();
      setCustomer(null);
      setContracts([]);
      setSelectedContractId("");
    } finally {
      setBootstrapping(false);
    }
  }, []);

  const refreshCustomerData = useCallback(async () => {
    if (!selectedContractApiId) {
      return;
    }

    // Cancela qualquer busca anterior ainda em andamento (troca de contrato
    // ou novo login na mesma aba) -- sem isso, uma resposta lenta de um
    // contrato/cliente anterior pode chegar depois e sobrescrever os dados
    // do cliente atual.
    customerDataAbortRef.current?.abort();
    const controller = new AbortController();
    customerDataAbortRef.current = controller;
    const { signal } = controller;
    const contractIdAtRequestTime = selectedContractApiId;

    setDataLoading(true);
    setDataError("");

    /**
     * Cada chamada atualiza seu proprio state assim que ELA resolve, em vez
     * de esperar o Promise.all inteiro -- ConnectionHeroCard/InvoiceHighlightCard
     * ja sao desenhados pra aparecer independentemente (ver "initialLoading"
     * em ClienteHome), mas isso so tinha efeito se os dados chegassem em
     * momentos diferentes. Antes, o set* de tudo so rodava depois que a
     * chamada MAIS LENTA das 7 (ex: SGP externo) terminasse, entao a tela
     * inteira ficava esperando o pior caso. Rede/concorrencia e exatamente a
     * mesma (tudo ainda dispara junto); so a hora de cada setState mudou.
     *
     * Alem do cancelamento acima, cada setter so aplica o resultado se o
     * contrato selecionado NO MOMENTO em que a resposta chega (lido de uma
     * ref, nunca da closure) ainda for o mesmo -- segunda camada de defesa,
     * independente do AbortController, contra dados de um cliente/contrato
     * anterior vazarem para a tela do cliente atual. connection/billing
     * sempre trazem contractId na resposta (ver types.ts) -- comparar contra
     * esse campo, nunca contra o id que foi usado pra montar a URL.
     */
    const connectionPromise = settle(clienteRequest(`/v1/contracts/${selectedContractApiId}/connection`, { signal })).then(
      (result) => {
        if (result.ok && result.data?.contractId === selectedContractApiIdRef.current) {
          setConnection(result.data);
        }
        return result;
      }
    );
    const billingPromise = settle(clienteRequest(`/v1/contracts/${selectedContractApiId}/billing`, { signal })).then(
      (result) => {
        if (result.ok && result.data?.contractId === selectedContractApiIdRef.current) {
          setBilling(result.data);
        }
        return result;
      }
    );
    const ticketsPromise = settle(clienteRequest("/v1/support/tickets", { signal })).then((result) => {
      if (result.ok && selectedContractApiIdRef.current === contractIdAtRequestTime) {
        setTickets(Array.isArray(result.data) ? result.data : []);
      }
      return result;
    });
    const currentTicketPromise = settle(clienteRequest(`/v1/contracts/${selectedContractApiId}/ticket`, { signal })).then(
      (result) => {
        if (result.ok && selectedContractApiIdRef.current === contractIdAtRequestTime) {
          setCurrentTicket(result.data);
        }
        return result;
      }
    );
    const categoriesPromise = settle(clienteRequest("/v1/support/categories", { signal })).then((result) => {
      // Catalogo estatico/global (nao depende de cliente/contrato) -- sem risco de vazamento.
      if (result.ok) setCategories(Array.isArray(result.data) ? result.data : []);
      return result;
    });
    const noticesPromise = settle(listActiveNotices(selectedContractApiId, signal)).then((result) => {
      if (result.ok && selectedContractApiIdRef.current === contractIdAtRequestTime) {
        setNotices(Array.isArray(result.data) ? result.data : []);
      }
      return result;
    });
    // "signatures" fica fora da contagem de falhas criticas abaixo (igual a "notices") --
    // uma falha so na integracao de assinaturas nunca deve acionar o banner global
    // "Dados indisponíveis" da Central inteira.
    const signaturesPromise = SIGNATURES_FEATURE_ENABLED
      ? settle(listContractSignatures(selectedContractApiId, signal)).then((result) => {
          if (selectedContractApiIdRef.current === contractIdAtRequestTime) {
            setSignatureData(result.ok ? result.data : null);
          }
          return result;
        })
      : Promise.resolve().then(() => {
          setSignatureData(null);
          return { ok: false };
        });

    const [nextConnection, nextBilling, nextTickets, nextCurrentTicket, nextCategories] = await Promise.all([
      connectionPromise,
      billingPromise,
      ticketsPromise,
      currentTicketPromise,
      categoriesPromise
    ]);
    await Promise.all([noticesPromise, signaturesPromise]);

    // Esta chamada foi substituida por uma mais nova (troca de contrato/
    // logout) -- quem a substituiu ja esta cuidando de dataLoading/dataError.
    if (signal.aborted) {
      return;
    }

    const failures = [nextConnection, nextBilling, nextTickets, nextCurrentTicket, nextCategories].filter(
      (item) => !item.ok
    );

    // Qualquer chamada recusada com 401 (mesmo depois de tentar renovar) = sessao perdida: volta ao login.
    if (failures.some((item) => item.error instanceof ClienteApiError && item.error.status === 401)) {
      window.dispatchEvent(new Event("acessanet:session-expired"));
      return;
    }

    if (failures.length === 5) {
      setDataError(resolveErrorMessage(failures[0].error, "Não foi possível carregar seus dados."));
    }

    setDataLoading(false);
  }, [selectedContractApiId]);

  const refreshInvoices = useCallback(async () => {
    if (!selectedContractApiId) {
      return;
    }

    invoicesAbortRef.current?.abort();
    const controller = new AbortController();
    invoicesAbortRef.current = controller;

    setInvoicesLoading(true);
    setInvoicesError("");

    try {
      const response = await clienteRequest(`/v1/contracts/${selectedContractApiId}/invoices`, { signal: controller.signal });
      if (response?.contractId === selectedContractApiIdRef.current) {
        setInvoiceData(response);
      }
    } catch (error) {
      if (error?.name === "AbortError") {
        return;
      }
      setInvoiceData(null);
      setInvoicesError(resolveErrorMessage(error, "Não foi possível consultar suas faturas."));
    } finally {
      if (!controller.signal.aborted) {
        setInvoicesLoading(false);
      }
    }
  }, [selectedContractApiId]);

  const refreshPromiseStatus = useCallback(async () => {
    if (!selectedContractApiId) {
      return;
    }

    promiseStatusAbortRef.current?.abort();
    const controller = new AbortController();
    promiseStatusAbortRef.current = controller;

    setPromiseStatusLoading(true);

    try {
      const response = await getPaymentPromiseStatus(selectedContractApiId, controller.signal);
      if (selectedContractApiIdRef.current === selectedContractApiId) {
        setPromiseStatus(response || null);
      }
    } catch (error) {
      if (error?.name === "AbortError") {
        return;
      }
      setPromiseStatus(null);
    } finally {
      if (!controller.signal.aborted) {
        setPromiseStatusLoading(false);
      }
    }
  }, [selectedContractApiId]);

  const handlePromiseSuccess = useCallback(() => {
    void refreshInvoices();
    void refreshPromiseStatus();
    void refreshCustomerData();
  }, [refreshCustomerData, refreshInvoices, refreshPromiseStatus]);

  const refreshPageData = useCallback(async () => {
    await Promise.all([
      refreshCustomerData(),
      pageKey === "faturas" || pageKey === "inicio" ? refreshInvoices() : Promise.resolve()
    ]);
  }, [pageKey, refreshCustomerData, refreshInvoices]);

  const visibleNotices = useMemo(
    () =>
      notices.filter(
        (notice) =>
          !dismissedNoticeKeys.has(`${notice.id}:${notice.version}`) &&
          !(notice.frequency === "once_per_session" && hasSeenThisSession(notice.id, notice.version))
      ),
    [notices, dismissedNoticeKeys]
  );
  const bannerNotices = useMemo(() => visibleNotices.filter((notice) => notice.display === "banner"), [visibleNotices]);
  const cardNotices = useMemo(() => visibleNotices.filter((notice) => notice.display === "card"), [visibleNotices]);
  const modalQueue = useMemo(() => visibleNotices.filter((notice) => notice.display === "modal"), [visibleNotices]);
  const modalNotice = modalQueue[0] || null;
  const shownNotices = useMemo(
    () => [...bannerNotices, ...cardNotices, ...(modalNotice ? [modalNotice] : [])],
    [bannerNotices, cardNotices, modalNotice]
  );

  const handleDismissNotice = useCallback((notice) => {
    setDismissedNoticeKeys((current) => new Set(current).add(`${notice.id}:${notice.version}`));
    if (notice.frequency === "once_per_session") {
      markSeenThisSession(notice.id, notice.version);
    }
  }, []);

  useEffect(() => {
    for (const notice of shownNotices) {
      if (notice.frequency === "once_per_session") {
        markSeenThisSession(notice.id, notice.version);
      }
    }
  }, [shownNotices]);

  useEffect(() => {
    for (const notice of shownNotices) {
      const key = `${notice.id}:${notice.version}`;
      if (recordedNoticeViewsRef.current.has(key)) {
        continue;
      }
      recordedNoticeViewsRef.current.add(key);
      void recordNoticeView(notice.id, selectedContractApiId).catch(() => {});
    }
  }, [shownNotices, selectedContractApiId]);

  const pendingSignatures = useMemo(
    () => (Array.isArray(signatureData?.signatures) ? signatureData.signatures.filter((item) => item.status === "pending") : []),
    [signatureData]
  );

  useEffect(() => {
    // Guarda explicita: nunca abre durante o carregamento inicial, nem
    // empilha com o modal do sistema de avisos administrativo (so um por
    // vez -- o aviso administrativo tem prioridade).
    if (
      SIGNATURES_FEATURE_ENABLED &&
      !dataLoading &&
      signatureData != null &&
      pendingSignatures.length > 0 &&
      !modalNotice &&
      customer?.id &&
      !hasShownSignatureModalThisSession(customer.id, selectedContractApiId)
    ) {
      markSignatureModalShownThisSession(customer.id, selectedContractApiId);
      setSignatureModalOpen(true);
    }
  }, [dataLoading, signatureData, pendingSignatures, modalNotice, customer?.id, selectedContractApiId]);

  function handleSignNow(signature) {
    if (!signature?.signUrl) {
      return;
    }
    window.open(signature.signUrl, "_blank", "noopener,noreferrer");
    if (selectedContractApiId) {
      void logSignatureEvent(selectedContractApiId, signature.id, "sign_redirect").catch(() => {});
    }
  }

  function handleCloseSignatureModal() {
    setSignatureModalOpen(false);
  }

  function handleViewAllSignatures() {
    setSignatureModalOpen(false);
    navigate("/cliente/assinaturas");
  }

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    // Troca de contrato (ou a primeira selecao, inofensiva pois ja esta
    // tudo vazio) -- limpa TUDO que e especifico do contrato anterior ANTES
    // do efeito de busca abaixo comecar a buscar os dados do novo. Sem
    // isso, o contrato selecionado no topo ja muda na hora (vem de
    // `contracts`, carregado no login), mas conexao/boleto/chamados/avisos
    // continuavam mostrando o contrato anterior durante os 1-4s tipicos de
    // latencia do SGP, dando a impressao de que os dados se misturaram
    // entre contratos.
    setConnection(null);
    setBilling(null);
    setInvoiceData(null);
    setInvoicesError("");
    setPromiseStatus(null);
    setTickets([]);
    setCurrentTicket(null);
    setSignatureData(null);
    setNotices([]);
    setDataError("");
  }, [selectedContractApiId]);

  useEffect(() => {
    if (authenticated && selectedContractApiId) {
      void refreshCustomerData();
    }
  }, [authenticated, refreshCustomerData, selectedContractApiId]);

  // O horário da visita e o status do chamado mudam no SGP depois do login, inclusive chamados abertos ou agendados
  // direto pela equipe (sem o app saber). Por isso a tela confere sozinha, com ou sem chamado ativo:
  //  - a cada 30 s (só com a tela visível), uma busca silenciosa dos chamados, sem piscar a tela;
  //  - ao voltar para o app/aba e quando chega uma notificação, uma atualização completa.
  const refreshTicketsQuiet = useCallback(async () => {
    const contractId = selectedContractApiIdRef.current;
    if (!contractId) return;
    const [list, current] = await Promise.all([
      settle(clienteRequest("/v1/support/tickets")),
      settle(clienteRequest(`/v1/contracts/${contractId}/ticket`))
    ]);
    if (selectedContractApiIdRef.current !== contractId) return;
    if (list.ok) setTickets(Array.isArray(list.data) ? list.data : []);
    if (current.ok) setCurrentTicket(current.data);
  }, []);
  useEffect(() => {
    if (!authenticated || !selectedContractApiId) return undefined;
    let lastFull = Date.now();
    const visible = () => document.visibilityState === "visible";
    const refreshFull = () => {
      if (!visible()) return;
      const now = Date.now();
      if (now - lastFull < 10_000) return;
      lastFull = now;
      void refreshCustomerData();
    };
    const onVisibility = () => refreshFull();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("acessanet:resume", refreshFull);
    window.addEventListener("acessanet:push-received", refreshFull);
    const timer = window.setInterval(() => {
      if (visible()) void refreshTicketsQuiet();
    }, 30_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("acessanet:resume", refreshFull);
      window.removeEventListener("acessanet:push-received", refreshFull);
      window.clearInterval(timer);
    };
  }, [authenticated, refreshCustomerData, refreshTicketsQuiet, selectedContractApiId]);

  // Camada nativa do app (push): avisa que há cliente autenticado e quais contratos ele tem. Sem ouvinte (site), nada acontece.
  useEffect(() => {
    if (!authenticated) return;
    window.dispatchEvent(
      new CustomEvent("acessanet:authenticated", { detail: { contractIds: contracts.map((contract) => contract.id) } })
    );
  }, [authenticated, contracts]);

  // Sessão acabou (refresh recusado em qualquer chamada): volta ao login com aviso, em vez de deixar a tela vazia.
  const handleLogoutRef = useRef(null);
  handleLogoutRef.current = handleLogout;
  useEffect(() => {
    const onExpired = () => {
      void handleLogoutRef.current?.();
    };
    window.addEventListener("acessanet:session-expired", onExpired);
    return () => window.removeEventListener("acessanet:session-expired", onExpired);
  }, []);

  useEffect(() => {
    if (authenticated && selectedContractApiId && (pageKey === "faturas" || pageKey === "inicio")) {
      void refreshInvoices();
    }
  }, [authenticated, pageKey, refreshInvoices, selectedContractApiId]);

  useEffect(() => {
    if (authenticated && selectedContractApiId && pageKey === "faturas") {
      void refreshPromiseStatus();
    }
  }, [authenticated, pageKey, refreshPromiseStatus, selectedContractApiId]);

  function handleAuthenticated(response) {
    const nextContracts = Array.isArray(response.contracts) ? response.contracts : [];
    const storedContractId = readSelectedContractId(response.customer?.id);
    const nextContractId = pickDefaultContractId(nextContracts, storedContractId);

    // Cancela qualquer requisicao ainda em andamento de uma sessao anterior
    // nesta mesma aba (ex.: login -> logout -> login rapido, ou sessao
    // anterior expirada sem passar por handleLogout) ANTES de aceitar o
    // novo cliente -- nunca deixar uma resposta antiga sobrescrever os
    // dados do cliente que acabou de autenticar.
    customerDataAbortRef.current?.abort();
    invoicesAbortRef.current?.abort();
    promiseStatusAbortRef.current?.abort();

    // Reset completo do estado do cliente anterior ANTES de carregar os
    // dados do novo: nunca manter na tela conexao/boleto/chamados/avisos/
    // assinaturas de quem autenticou antes nesta mesma aba enquanto os
    // dados do cliente novo ainda estao carregando.
    setConnection(null);
    setBilling(null);
    setInvoiceData(null);
    setInvoicesError("");
    setPromiseStatus(null);
    setTickets([]);
    setCurrentTicket(null);
    setCategories([]);
    setSignatureData(null);
    setSignatureModalOpen(false);
    setNotices([]);
    setDismissedNoticeKeys(new Set());
    recordedNoticeViewsRef.current = new Set();
    setDataError("");
    clearSignatureModalSessionState();

    setCustomer(response.customer);
    setContracts(nextContracts);
    setSelectedContractId(nextContractId);
    saveSelectedContractId(response.customer?.id, nextContractId);
    setChoosingPoint(nextContracts.length > 1);
    navigate("/cliente", { replace: true });
  }

  async function handleLogout() {
    const { accessToken } = readTokens();
    window.dispatchEvent(new CustomEvent("acessanet:logging-out", { detail: { accessToken } }));
    customerDataAbortRef.current?.abort();
    invoicesAbortRef.current?.abort();
    promiseStatusAbortRef.current?.abort();

    // Volta ao login NA HORA, sem esperar o servidor. Antes a tela esperava a chamada de logout (com o token já
    // expirado) terminar antes de limpar tudo, e nesse intervalo as chamadas que falharam deixavam avisos soltos
    // (dados indisponíveis, "contrato com pendência", erro de fatura) por cima da Central. O encerramento no servidor
    // segue em segundo plano (best-effort); o descarte local do token é o que importa.
    clearTokens();
    setCustomer(null);
    setContracts([]);
    setSelectedContractId("");
    setChoosingPoint(false);
    setConnection(null);
    setBilling(null);
    setInvoiceData(null);
    setInvoicesError("");
    setPromiseStatus(null);
    setTickets([]);
    setCurrentTicket(null);
    setCategories([]);
    setSignatureData(null);
    setSignatureModalOpen(false);
    setNotices([]);
    setDataError("");
    // Sem isso, login -> logout -> login na mesma aba nunca reabriria o
    // modal de assinatura pendente, mesmo com pendencia real (o SGP e
    // sempre a fonte da verdade, nunca o navegador).
    clearSignatureModalSessionState();
    navigate("/cliente/login", { replace: true });

    if (accessToken) {
      void logoutCustomer(accessToken).catch(() => {});
    }
  }

  if (bootstrapping) {
    return <ClienteLoadingScreen />;
  }

  if (!authenticated) {
    return <ClienteLogin onAuthenticated={handleAuthenticated} />;
  }

  if (choosingPoint && contracts.length > 1) {
    return (
      <PointChooser
        customerName={customer?.name}
        contracts={contracts}
        suggestedId={selectedContractId}
        onChoose={(contractId) => {
          setSelectedContract(contractId);
          setChoosingPoint(false);
        }}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <>
      <ToastHost />
      <AppAndroidLaunch bloqueado={Boolean(modalNotice) || Boolean(signatureModalOpen)} />
      {selectedContractApiId ? <AtendimentoChatGate contractId={selectedContractApiId} /> : null}
      {modalNotice ? (
        <NoticeModal notice={modalNotice} onDismiss={handleDismissNotice} />
      ) : (
        <SignaturePendingModal
          open={signatureModalOpen}
          signatures={pendingSignatures}
          onClose={handleCloseSignatureModal}
          onSignNow={handleSignNow}
          onViewAll={handleViewAllSignatures}
        />
      )}
	      <ClienteShell
	        customer={customer}
	        contracts={contracts}
        pageKey={pageKey}
        selectedContract={selectedContract}
        selectedContractId={selectedContractId}
        menuOpen={menuOpen}
        onCloseMenu={() => setMenuOpen(false)}
        onToggleMenu={() => setMenuOpen((open) => !open)}
        onSelectContract={setSelectedContract}
        onLogout={handleLogout}
      >
      <PageMeta title="Área do Cliente | AcessaNet" />

      {bannerNotices.length > 0 ? (
        <div className="central-notice-banner-stack">
          {bannerNotices.map((notice) => (
            <NoticeBanner key={notice.id} notice={notice} onDismiss={handleDismissNotice} />
          ))}
        </div>
      ) : null}

      {selectedContractApiId ? <NetworkIncidentBanner contractId={selectedContractApiId} /> : null}

      {dataError ? (
        <InlineNotice tone="danger" title="Dados indisponíveis" message={dataError} />
      ) : null}

      {pageKey === "inicio" ? null : (
        <PageToolbar
          pageKey={pageKey}
          dataLoading={dataLoading || (pageKey === "faturas" && invoicesLoading)}
          onRefresh={refreshPageData}
        />
      )}

      {pageKey === "internet" ? (
        <InternetPage connection={connection} contract={selectedContract} loading={dataLoading} />
      ) : pageKey === "faturas" ? (
        <FaturasPage
          billing={billing}
          contract={selectedContract}
          error={invoicesError}
          invoiceData={invoiceData?.contractId === selectedContractApiId ? invoiceData : null}
          loading={dataLoading || invoicesLoading}
          onPromiseSuccess={handlePromiseSuccess}
          promiseStatus={promiseStatus}
          promiseStatusLoading={promiseStatusLoading}
        />
      ) : pageKey === "plano" ? (
        <PlanoPage contract={selectedContract} customer={customer} />
      ) : pageKey === "atendimento" ? (
        <AtendimentoPage
          categories={categories}
          connection={connection}
          currentTicket={currentTicket}
          loading={dataLoading}
          selectedContract={selectedContract}
          tickets={tickets}
          onRefresh={refreshCustomerData}
        />
      ) : pageKey === "chamados" ? (
        <ChamadosPage currentTicket={currentTicket} tickets={tickets} loading={dataLoading} />
      ) : pageKey === "assinaturas" && SIGNATURES_FEATURE_ENABLED ? (
        <AssinaturasPage
          data={signatureData}
          loading={dataLoading}
          onRefresh={refreshCustomerData}
          onSignNow={handleSignNow}
        />
      ) : pageKey === "perfil" ? (
        <PerfilPage
          customer={customer}
          contracts={contracts}
          selectedContractId={selectedContractId}
          onSelectContract={setSelectedContract}
          onLogout={handleLogout}
        />
      ) : (
        <ClienteHome
          billing={billing}
          connection={connection}
          contract={selectedContract}
          currentTicket={currentTicket}
          customer={customer}
          invoiceData={invoiceData?.contractId === selectedContractApiId ? invoiceData : null}
          loading={dataLoading}
          invoicesLoading={invoicesLoading}
          noticeCards={cardNotices}
          onRefresh={refreshPageData}
          onSignNow={handleSignNow}
          pendingSignatures={pendingSignatures}
          stale={Boolean(dataError)}
          tickets={tickets}
        />
      )}
      </ClienteShell>
    </>
  );
}

const loginHighlights = [
  { icon: ReceiptText, title: "Faturas e Pix", text: "2ª via, código Pix e histórico de pagamentos." },
  { icon: Wifi, title: "Sua conexão", text: "Status da internet e dados técnicos em tempo real." },
  { icon: LifeBuoy, title: "Atendimento", text: "Diagnóstico guiado e acompanhamento de chamados." }
];

/** Lado escuro do login: mesma linguagem do hero do site (navy + aurora + anéis de sinal). */
function LoginBrandPanel() {
  const LoginBackdrop = useContext(LoginBackdropContext);
  return (
    <aside className="login-brand" aria-label="Sobre a Central do Assinante">
      <div className="login-brand-bg" aria-hidden="true">
        <span className="login-brand-aurora" />
        <span className="login-brand-stars" />
        <span className="login-brand-rings" />
        {LoginBackdrop ? <LoginBackdrop /> : null}
      </div>

      <Link to="/" className="login-brand-logo" aria-label="Voltar para o site da AcessaNet">
        <img src={logo} alt="AcessaNet" />
      </Link>

      <div className="login-brand-copy">
        <span className="login-brand-eyebrow">
          <span className="login-brand-dot" aria-hidden="true" />
          Central do Assinante
        </span>
        <h2>
          Sua conexão,
          <span>no seu controle.</span>
        </h2>
        <p>Resolva tudo sem fila: faturas, pagamentos, suporte e o status da sua internet.</p>

        <ul className="login-brand-list">
          {loginHighlights.map((item) => (
            <li key={item.title}>
              <span aria-hidden="true">
                <item.icon size={18} />
              </span>
              <div>
                <strong>{item.title}</strong>
                <small>{item.text}</small>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <a className="login-brand-support" href={company.phoneHref}>
        <PhoneCall size={16} aria-hidden="true" />
        <span>
          Central 24h <strong>{company.phone}</strong>
        </span>
      </a>
    </aside>
  );
}

const OTP_RESEND_COOLDOWN_SECONDS = 60;
const GENERIC_FORGOT_PASSWORD_NOTICE = "Enviamos um código de verificação, caso os dados informados estejam cadastrados.";

function ClienteLogin({ onAuthenticated }) {
  const appExtras = useContext(AppExtrasContext);
  const [step, setStep] = useState("cpf");
  const [cpf, setCpf] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(() => consumeSessionExpiredNotice());
  const [loading, setLoading] = useState(false);
  // "reset" = esqueci minha senha; "first" = primeiro acesso (mesmos passos de OTP, mas termina em criar senha + login).
  const [flow, setFlow] = useState("reset");
  const [firstAccessMessage, setFirstAccessMessage] = useState("");

  const [resetCpf, setResetCpf] = useState("");
  const [resetEmailNotice, setResetEmailNotice] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [resetConfirmPassword, setResetConfirmPassword] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendNotice, setResendNotice] = useState("");
  // Escolha de e-mail quando o CPF tem mais de um cadastrado (vários pontos): opções mascaradas + id opaco.
  const [emailOptions, setEmailOptions] = useState([]);
  const [chosenEmailId, setChosenEmailId] = useState("");

  useEffect(() => {
    document.body.classList.add("cliente-login-shell");

    return () => {
      document.body.classList.remove("cliente-login-shell");
    };
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = window.setInterval(() => {
      setResendCooldown((current) => Math.max(0, current - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  async function handleCpfSubmit(event) {
    event.preventDefault();
    setError("");

    if (!normalizeDocument(cpf)) {
      setError("Informe seu CPF ou CNPJ.");
      return;
    }

    if (!isValidDocument(cpf)) {
      setError("CPF ou CNPJ inválido.");
      return;
    }

    setLoading(true);
    try {
      const result = await checkLocalAccess(cpf);
      if (result?.hasPassword) {
        setStep("password");
      } else {
        await startFirstAccess(cpf);
      }
    } catch (caughtError) {
      setError(resolveErrorMessage(caughtError, "Não foi possível continuar agora."));
    } finally {
      setLoading(false);
    }
  }

  async function handlePasswordSubmit(event) {
    event.preventDefault();
    setError("");

    if (!password) {
      setError("Digite sua senha.");
      return;
    }

    setLoading(true);
    try {
      const response = await loginLocal(cpf, password);
      onAuthenticated(response);
    } catch (caughtError) {
      setError(resolveErrorMessage(caughtError, "Não foi possível entrar agora."));
    } finally {
      setLoading(false);
    }
  }

  /**
   * Primeiro acesso: antes de criar a senha o cliente prova que é o titular digitando o código de 6 dígitos
   * enviado ao e-mail cadastrado. Sem e-mail cadastrado (ou CPF não localizado) -> orientação de suporte.
   */
  /** Busca as opções de e-mail (mascaradas) sem enviar código. Vazio = seguir o fluxo normal (1 e-mail). */
  async function fetchEmailOptions(targetCpf) {
    try {
      const res = await getMaskedEmailForReset(targetCpf);
      return Array.isArray(res?.emails) ? res.emails : [];
    } catch {
      return [];
    }
  }

  async function startFirstAccess(targetCpf) {
    // Vários e-mails: deixa a pessoa escolher o destino ANTES de enviar (o cooldown impediria reenviar a outro).
    const options = await fetchEmailOptions(targetCpf);
    if (options.length > 1) {
      setFlow("first");
      setResetCpf(targetCpf);
      setResetCode("");
      setResetToken("");
      setResetNewPassword("");
      setResetConfirmPassword("");
      setResendNotice("");
      setEmailOptions(options);
      setChosenEmailId(options[0].id);
      setStep("choose-email");
      return;
    }

    const result = await requestFirstAccessCode(targetCpf);

    if (result?.status === "has_password") {
      setStep("password");
      return;
    }

    if (result?.status !== "sent") {
      setFirstAccessMessage(result?.message || "Fale com o nosso suporte para liberar o seu primeiro acesso.");
      setStep("first-support");
      return;
    }

    setFlow("first");
    setResetCpf(targetCpf);
    setResetCode("");
    setResetToken("");
    setResetNewPassword("");
    setResetConfirmPassword("");
    setResendNotice("");
    setResetEmailNotice(
      result.maskedEmail ? `Enviamos um código de verificação para ${result.maskedEmail}` : GENERIC_FORGOT_PASSWORD_NOTICE
    );
    setResendCooldown(OTP_RESEND_COOLDOWN_SECONDS);
    setStep("forgot-otp");
  }

  function handleBackToCpf() {
    setStep("cpf");
    setFlow("reset");
    setPassword("");
    setEmailOptions([]);
    setChosenEmailId("");
    setError("");
  }

  function handleOpenForgotPassword() {
    setFlow("reset");
    setResetCpf(cpf);
    setResetEmailNotice("");
    setResetCode("");
    setResetToken("");
    setResetNewPassword("");
    setResetConfirmPassword("");
    setResendNotice("");
    setEmailOptions([]);
    setChosenEmailId("");
    setError("");
    setStep("forgot-cpf");
  }

  async function requestResetCode(targetCpf, emailId) {
    const chosenMasked = emailId ? emailOptions.find((option) => option.id === emailId)?.maskedEmail : "";
    if (flow === "first") {
      const result = await requestFirstAccessCode(targetCpf, emailId);
      if (result?.status === "sent") {
        const masked = chosenMasked || result.maskedEmail;
        setResetEmailNotice(
          masked ? `Enviamos um código de verificação para ${masked}` : GENERIC_FORGOT_PASSWORD_NOTICE
        );
        setResendCooldown(OTP_RESEND_COOLDOWN_SECONDS);
        return;
      }
      setFirstAccessMessage(result?.message || "Fale com o nosso suporte para liberar o seu primeiro acesso.");
      setStep("first-support");
      return;
    }

    // Dispara os dois em paralelo: forgotPassword sempre "sucede" (mensagem
    // generica, nunca revela se o CPF existe). getMaskedEmailForReset e um
    // endpoint separado, so pra mostrar "lu***@gmail.com" na Etapa 2 -- se
    // falhar (CPF nao encontrado), cai no aviso generico, sem erro visivel.
    const [, maskedEmailResult] = await Promise.allSettled([
      forgotPassword(targetCpf, emailId),
      getMaskedEmailForReset(targetCpf)
    ]);

    const masked = chosenMasked || (maskedEmailResult.status === "fulfilled" ? maskedEmailResult.value?.maskedEmail : "");
    if (masked) {
      setResetEmailNotice(`Enviamos um código para ${masked}`);
    } else {
      setResetEmailNotice(GENERIC_FORGOT_PASSWORD_NOTICE);
    }

    setResendCooldown(OTP_RESEND_COOLDOWN_SECONDS);
  }

  async function handleForgotCpfSubmit(event) {
    event.preventDefault();
    setError("");

    if (!normalizeDocument(resetCpf)) {
      setError("Informe seu CPF ou CNPJ.");
      return;
    }

    if (!isValidDocument(resetCpf)) {
      setError("CPF ou CNPJ inválido.");
      return;
    }

    setLoading(true);
    try {
      // Vários e-mails: escolher antes de enviar. Caso contrário, envia direto como sempre.
      const options = await fetchEmailOptions(resetCpf);
      if (options.length > 1) {
        setResetCode("");
        setResetToken("");
        setResendNotice("");
        setEmailOptions(options);
        setChosenEmailId(options[0].id);
        setStep("choose-email");
      } else {
        await requestResetCode(resetCpf);
        setStep("forgot-otp");
      }
    } catch (caughtError) {
      setError(resolveErrorMessage(caughtError, "Não foi possível enviar o código agora."));
    } finally {
      setLoading(false);
    }
  }

  /** Confirma o e-mail escolhido (vários pontos) e só então envia o código para ele. */
  async function handleChooseEmailSubmit(event) {
    event.preventDefault();
    setError("");
    if (!chosenEmailId) {
      setError("Escolha um e-mail para receber o código.");
      return;
    }
    setLoading(true);
    try {
      await requestResetCode(resetCpf, chosenEmailId);
      setStep((current) => (current === "choose-email" ? "forgot-otp" : current));
    } catch (caughtError) {
      setError(resolveErrorMessage(caughtError, "Não foi possível enviar o código agora."));
    } finally {
      setLoading(false);
    }
  }

  async function handleResendCode() {
    if (resendCooldown > 0 || loading) return;
    setError("");
    setResendNotice("");
    setLoading(true);
    try {
      await requestResetCode(resetCpf, chosenEmailId || undefined);
      setResetCode("");
      setResendNotice("Novo código enviado.");
    } catch (caughtError) {
      setError(resolveErrorMessage(caughtError, "Não foi possível reenviar o código agora."));
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyCodeSubmit(event) {
    event.preventDefault();
    setError("");

    if (resetCode.length !== 6) {
      setError("Digite os 6 dígitos do código.");
      return;
    }

    setLoading(true);
    try {
      const response = await verifyResetCode(resetCpf, resetCode);
      setResetToken(response.resetToken);
      setStep("forgot-new-password");
    } catch (caughtError) {
      setError(resolveErrorMessage(caughtError, "Não foi possível validar o código agora."));
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPasswordSubmit(event) {
    event.preventDefault();
    setError("");

    if (resetNewPassword !== resetConfirmPassword) {
      setError("Nova senha e confirmação não coincidem.");
      return;
    }

    setLoading(true);
    try {
      if (flow === "first") {
        // Cria a senha (sem sessão) e em seguida faz o login normal com ela.
        await setupLocalPassword(resetCpf, resetToken, resetNewPassword, resetConfirmPassword);
        let response;
        try {
          response = await loginLocal(resetCpf, resetNewPassword);
        } catch {
          // Senha criada, mas o login automático falhou (rede, limite...): segue para o login normal.
          setCpf(resetCpf);
          setPassword("");
          setFlow("reset");
          setStep("password");
          setError("Sua senha foi criada. Digite-a para entrar.");
          return;
        }
        onAuthenticated(response);
        return;
      }
      await resetPasswordWithToken(resetToken, resetNewPassword, resetConfirmPassword);
      setStep("forgot-success");
    } catch (caughtError) {
      setError(
        resolveErrorMessage(
          caughtError,
          flow === "first" ? "Não foi possível criar sua senha agora." : "Não foi possível redefinir a senha agora."
        )
      );
    } finally {
      setLoading(false);
    }
  }

  function handleBackToLoginAfterReset() {
    setCpf(resetCpf);
    setPassword("");
    setResetCpf("");
    setResetEmailNotice("");
    setResetCode("");
    setResetToken("");
    setResetNewPassword("");
    setResetConfirmPassword("");
    setResendCooldown(0);
    setResendNotice("");
    setEmailOptions([]);
    setChosenEmailId("");
    setError("");
    setStep("cpf");
  }

  const headline =
    step === "cpf"
      ? "Acompanhe seu contrato AcessaNet com acesso seguro e atendimento integrado."
      : step === "first-support"
        ? "Primeiro acesso: precisamos atualizar o seu cadastro."
        : step === "password"
          ? "Digite sua senha para continuar."
          : step === "forgot-cpf"
            ? "Informe seu CPF ou CNPJ para recuperar o acesso."
            : step === "choose-email"
            ? "Escolha para onde enviar o código de verificação."
            : step === "forgot-otp"
              ? flow === "first"
                ? "Primeiro acesso: confirme o código enviado ao seu e-mail."
                : "Digite o código de verificação enviado por e-mail."
              : step === "forgot-new-password"
                ? flow === "first"
                  ? "Quase lá: crie uma senha para proteger sua conta."
                  : "Crie uma nova senha para sua conta."
                : "Tudo certo!";

  return (
    <main className="login">
      <PageMeta title="Entrar na Área do Cliente | AcessaNet" />

      <LoginBrandPanel />

      <div className="login-stage">
      <div className="login-card">
        <Link to="/" className="login-logo" aria-label="AcessaNet">
          <img src={logo} alt="AcessaNet" />
        </Link>

        <div className="login-head">
          <span className="login-eyebrow">Central do Assinante</span>
          <h1>{flow === "first" && step.startsWith("forgot") ? "Primeiro acesso" : step.startsWith("forgot") ? "Recuperar acesso" : "Área do Cliente"}</h1>
          <p>{headline}</p>
        </div>

        {step === "cpf" ? (
          <form className="login-form" onSubmit={handleCpfSubmit}>
            <label htmlFor="cliente-cpf">CPF ou CNPJ</label>
            <input
              id="cliente-cpf"
              inputMode="numeric"
              autoComplete="username"
              placeholder="Digite seu CPF ou CNPJ"
              value={cpf}
              onChange={(event) => {
                setError("");
                setCpf(maskDocument(event.target.value));
              }}
            />

            {error ? <p className="login-error">{error}</p> : null}

            <button className="home-btn home-btn-primary login-submit" type="submit" disabled={loading}>
              {loading ? <Loader2 size={18} className="cliente-spin" /> : <ArrowRight size={18} />}
              {loading ? "Verificando..." : "Continuar"}
            </button>
          </form>
        ) : step === "first-support" ? (
          <div className="login-form">
            <div className="login-cpf-chip">
              <span>{maskDocument(cpf)}</span>
              <button type="button" onClick={handleBackToCpf}>
                Trocar
              </button>
            </div>

            <p className="login-hint">{firstAccessMessage}</p>

            <a
              className="home-btn home-btn-primary login-submit"
              href={whatsappLink("Olá! Preciso liberar o meu primeiro acesso na Central do Assinante.")}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ArrowRight size={18} />
              Falar com o suporte
            </a>

            <button type="button" className="login-link-forgot" onClick={handleBackToCpf}>
              Voltar
            </button>
          </div>
        ) : step === "password" ? (
          <form className="login-form" onSubmit={handlePasswordSubmit}>
            <div className="login-cpf-chip">
              <span>{maskDocument(cpf)}</span>
              <button type="button" onClick={handleBackToCpf}>
                Trocar
              </button>
            </div>

            <label htmlFor="cliente-password">Senha</label>
            <LoginPasswordField
              autoComplete="current-password"
              id="cliente-password"
              value={password}
              onChange={(event) => {
                setError("");
                setPassword(event.target.value);
              }}
            />

            {error ? <p className="login-error">{error}</p> : null}

            <button className="home-btn home-btn-primary login-submit" type="submit" disabled={loading}>
              {loading ? <Loader2 size={18} className="cliente-spin" /> : <ShieldCheck size={18} />}
              {loading ? "Entrando..." : "Entrar"}
            </button>

            <button type="button" className="login-link-forgot" onClick={handleOpenForgotPassword}>
              Esqueci minha senha
            </button>
          </form>
        ) : step === "forgot-cpf" ? (
          <form className="login-form" onSubmit={handleForgotCpfSubmit}>
            <label htmlFor="cliente-forgot-cpf">CPF ou CNPJ</label>
            <input
              id="cliente-forgot-cpf"
              inputMode="numeric"
              autoComplete="username"
              placeholder="Digite seu CPF ou CNPJ"
              value={resetCpf}
              onChange={(event) => {
                setError("");
                setResetCpf(maskDocument(event.target.value));
              }}
            />

            {error ? <p className="login-error">{error}</p> : null}

            <button className="home-btn home-btn-primary login-submit" type="submit" disabled={loading}>
              {loading ? <Loader2 size={18} className="cliente-spin" /> : <ArrowRight size={18} />}
              {loading ? "Enviando código..." : "Continuar"}
            </button>

            <button type="button" className="login-link-forgot" onClick={handleBackToCpf}>
              Voltar para o login
            </button>
          </form>
        ) : step === "choose-email" ? (
          <form className="login-form" onSubmit={handleChooseEmailSubmit}>
            <p className="login-hint">
              Encontramos mais de um e-mail no seu cadastro. Escolha para qual deles enviar o código de verificação.
            </p>

            <div className="login-email-choices" role="radiogroup" aria-label="E-mail para receber o código">
              {emailOptions.map((option) => (
                <label
                  key={option.id}
                  className={`login-email-choice${chosenEmailId === option.id ? " is-selected" : ""}`}
                >
                  <input
                    type="radio"
                    name="cliente-choose-email"
                    value={option.id}
                    checked={chosenEmailId === option.id}
                    onChange={() => {
                      setError("");
                      setChosenEmailId(option.id);
                    }}
                  />
                  <span>{option.maskedEmail}</span>
                </label>
              ))}
            </div>

            {error ? <p className="login-error">{error}</p> : null}

            <button className="home-btn home-btn-primary login-submit" type="submit" disabled={loading}>
              {loading ? <Loader2 size={18} className="cliente-spin" /> : <ArrowRight size={18} />}
              {loading ? "Enviando código..." : "Enviar código"}
            </button>

            <button
              type="button"
              className="login-link-forgot"
              onClick={() => (flow === "first" ? handleBackToCpf() : setStep("forgot-cpf"))}
            >
              Voltar
            </button>
          </form>
        ) : step === "forgot-otp" ? (
          <form className="login-form" onSubmit={handleVerifyCodeSubmit}>
            <div className="login-cpf-chip">
              <span>{maskDocument(resetCpf)}</span>
              <button type="button" onClick={() => (flow === "first" ? handleBackToCpf() : setStep("forgot-cpf"))}>
                Trocar
              </button>
            </div>

            <p className="login-hint">{resetEmailNotice}</p>

            <label htmlFor="cliente-reset-code">Código de verificação</label>
            <OtpInput id="cliente-reset-code" value={resetCode} onChange={setResetCode} disabled={loading} />

            {error ? <p className="login-error">{error}</p> : null}
            {!error && resendNotice ? <p className="login-hint">{resendNotice}</p> : null}

            <button className="home-btn home-btn-primary login-submit" type="submit" disabled={loading}>
              {loading ? <Loader2 size={18} className="cliente-spin" /> : <ShieldCheck size={18} />}
              {loading ? "Validando..." : "Confirmar código"}
            </button>

            <button
              type="button"
              className="login-link-forgot"
              onClick={handleResendCode}
              disabled={resendCooldown > 0 || loading}
            >
              {resendCooldown > 0 ? `Reenviar código em ${resendCooldown}s` : "Reenviar código"}
            </button>
          </form>
        ) : step === "forgot-new-password" ? (
          <form className="login-form" onSubmit={handleResetPasswordSubmit}>
            <label htmlFor="cliente-reset-new-password">Nova senha</label>
            <LoginPasswordField
              autoComplete="new-password"
              id="cliente-reset-new-password"
              value={resetNewPassword}
              onChange={(event) => {
                setError("");
                setResetNewPassword(event.target.value);
              }}
            />
            <p className="login-hint">Pelo menos 8 caracteres, com letras e números.</p>

            <label htmlFor="cliente-reset-confirm-password">Confirme a nova senha</label>
            <LoginPasswordField
              autoComplete="new-password"
              id="cliente-reset-confirm-password"
              value={resetConfirmPassword}
              onChange={(event) => {
                setError("");
                setResetConfirmPassword(event.target.value);
              }}
            />

            {error ? <p className="login-error">{error}</p> : null}

            <button className="home-btn home-btn-primary login-submit" type="submit" disabled={loading}>
              {loading ? <Loader2 size={18} className="cliente-spin" /> : <KeyRound size={18} />}
              {flow === "first" ? (loading ? "Criando..." : "Criar senha e entrar") : loading ? "Alterando..." : "Redefinir senha"}
            </button>
          </form>
        ) : (
          <div className="login-form login-success">
            <CheckCircle2 size={40} className="login-success-icon" />
            <p>Sua senha foi redefinida com sucesso.</p>

            <button
              className="home-btn home-btn-primary login-submit"
              type="button"
              onClick={handleBackToLoginAfterReset}
            >
              <ArrowRight size={18} />
              Entrar
            </button>
          </div>
        )}

        <div className="login-footnote">
          <ShieldCheck size={15} />
          <span>Sessão protegida por AcessaNet.</span>
        </div>
        {appExtras?.LoginFooter ? <appExtras.LoginFooter /> : null}
      </div>

      <Link to="/" className="login-back">
        <ArrowLeft size={15} />
        Voltar para o site
      </Link>
      </div>
    </main>
  );
}

/** Input de 6 digitos (OTP): caixas separadas, com avanco/retrocesso automatico, colar codigo completo e teclado numerico no mobile. */
function OtpInput({ id, value, onChange, disabled }) {
  const length = 6;
  const digitsArray = value.split("").concat(Array(length).fill("")).slice(0, length);
  const inputRefs = useRef([]);

  function handleChange(index, event) {
    const raw = event.target.value.replace(/[^0-9]/g, "");

    if (!raw) {
      const next = digitsArray.slice();
      next[index] = "";
      onChange(next.join(""));
      return;
    }

    // Pode chegar mais de um digito de uma vez (autofill/colar rapido): distribui a partir daqui.
    const next = digitsArray.slice();
    let cursor = index;
    for (const char of raw) {
      if (cursor >= length) break;
      next[cursor] = char;
      cursor += 1;
    }
    onChange(next.join(""));
    inputRefs.current[Math.min(cursor, length - 1)]?.focus();
  }

  function handleKeyDown(index, event) {
    if (event.key === "Backspace" && !digitsArray[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
    if (event.key === "ArrowLeft" && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
    if (event.key === "ArrowRight" && index < length - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handlePaste(event) {
    const pasted = event.clipboardData.getData("text").replace(/[^0-9]/g, "").slice(0, length);
    if (!pasted) return;
    event.preventDefault();
    onChange(pasted);
    inputRefs.current[Math.min(pasted.length, length - 1)]?.focus();
  }

  return (
    <div className="login-otp-input" role="group" aria-label="Código de verificação de 6 dígitos">
      {digitsArray.map((digit, index) => (
        <input
          key={index}
          ref={(element) => {
            inputRefs.current[index] = element;
          }}
          id={index === 0 ? id : undefined}
          inputMode="numeric"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          maxLength={1}
          disabled={disabled}
          value={digit}
          onChange={(event) => handleChange(index, event)}
          onKeyDown={(event) => handleKeyDown(index, event)}
          onPaste={handlePaste}
          aria-label={`Dígito ${index + 1} de ${length}`}
        />
      ))}
    </div>
  );
}

function LoginPasswordField({ autoComplete, id, onChange, value }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="login-password-field">
      <input
        autoComplete={autoComplete}
        id={id}
        placeholder="••••••••"
        type={visible ? "text" : "password"}
        value={value}
        onChange={onChange}
      />
      <button
        aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
        className="login-password-toggle"
        type="button"
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}

/**
 * Tela exibida logo após o login quando o mesmo CPF/CNPJ tem mais de um ponto
 * (contrato). A senha é uma só; aqui a pessoa escolhe em qual ponto quer entrar.
 * Depois, o seletor do topo continua permitindo trocar de ponto.
 */
function PointChooser({ contracts, customerName, onChoose, onLogout, suggestedId }) {
  const [pickedId, setPickedId] = useState(suggestedId || contracts[0]?.id || "");
  const first = firstName(customerName);

  return (
    <main className="cliente-point-page">
      <section className="cliente-point-card" role="dialog" aria-modal="true" aria-labelledby="cliente-point-title">
        <span className="cliente-point-icon" aria-hidden="true"><Router size={26} /></span>
        <h1 id="cliente-point-title">{first ? `Olá, ${first}!` : "Olá!"} Qual ponto você quer acessar?</h1>
        <p>Encontramos mais de um ponto no seu cadastro. Escolha um para continuar — você pode trocar a qualquer momento.</p>

        <div className="cliente-point-list" role="radiogroup" aria-label="Pontos do seu cadastro">
          {contracts.map((contract, index) => {
            const selected = contract.id === pickedId;
            const place = [contract.addressLine, [contract.city, contract.state].filter(Boolean).join("/")].filter(Boolean).join(" • ");
            return (
              <button
                key={contract.id}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`cliente-point-option${selected ? " is-selected" : ""}`}
                onClick={() => setPickedId(contract.id)}
                onDoubleClick={() => onChoose(contract.id)}
              >
                <span className="cliente-point-number">{index + 1}</span>
                <span className="cliente-point-text">
                  <strong>{contract.planName || `Contrato ${contract.id}`}</strong>
                  <small>{place || "Endereço não informado"}</small>
                  <small>
                    <span className={`cliente-contract-dot tone-${contractStatusTone(contract.status)}`} aria-hidden="true" />
                    {contractStatusLabel(contract.status)} • Contrato {contract.id}
                  </small>
                </span>
                <span className="cliente-point-check" aria-hidden="true">{selected ? <CheckCircle2 size={22} /> : null}</span>
              </button>
            );
          })}
        </div>

        <button type="button" className="cliente-point-continue" disabled={!pickedId} onClick={() => onChoose(pickedId)}>
          Continuar <ArrowRight size={18} />
        </button>
        <button type="button" className="cliente-point-logout" onClick={onLogout}>
          <LogOut size={15} /> Sair
        </button>
      </section>
    </main>
  );
}

function contractStatusTone(status) {
  if (status === "ACTIVE") return "green";
  if (status === "SUSPENDED") return "amber";
  return "slate";
}

/**
 * Contrato padrao quando o CPF tem mais de um: 1) respeita a selecao salva
 * se ela ainda existir na lista atual; 2) senao, prioriza um contrato ATIVO
 * (nunca abrir direto num contrato cancelado so porque veio primeiro na
 * resposta do SGP); 3) senao, o primeiro da lista.
 */
function pickDefaultContractId(contracts, preferredId) {
  if (!Array.isArray(contracts) || contracts.length === 0) {
    return "";
  }

  const preferred = contracts.find((contract) => contract.id === preferredId);
  if (preferred) {
    return preferred.id;
  }

  const active = contracts.find((contract) => contract.status === "ACTIVE");
  return (active || contracts[0]).id;
}

/**
 * Seletor de contrato do topo da Central -- so aparece quando o CPF tem mais
 * de um contrato (ClienteShell mantem o chip simples pro caso de 1 contrato
 * so). Mostra id + status + plano de cada contrato, nunca so o endereco
 * (endereco pode ser igual pra contratos diferentes no mesmo imovel/predio).
 * Dropdown proprio em vez de <select> nativo porque select nao permite
 * estilizar a bolinha de status dentro de cada opcao.
 */
function ContractSwitcher({ contracts, onSelectContract, selectedContractId }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const selected = contracts.find((contract) => contract.id === selectedContractId) || contracts[0];

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    function handlePointerDown(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div className="cliente-contract-switcher" ref={containerRef}>
      <button
        type="button"
        className="cliente-contract-switcher-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span className={`cliente-contract-dot tone-${contractStatusTone(selected?.status)}`} aria-hidden="true" />
        <span className="cliente-contract-switcher-text">
          <strong>Contrato {selected?.id}</strong>
          <small>
            {contractStatusLabel(selected?.status)}
            {selected?.planName ? ` • ${selected.planName}` : ""}
          </small>
        </span>
        <ChevronDown size={15} />
      </button>

      {open ? (
        <ul className="cliente-contract-switcher-list" role="listbox">
          {contracts.map((contract) => (
            <li key={contract.id} role="option" aria-selected={contract.id === selectedContractId}>
              <button
                type="button"
                className={contract.id === selectedContractId ? "is-selected" : ""}
                onClick={() => {
                  onSelectContract(contract.id);
                  setOpen(false);
                }}
              >
                <span className={`cliente-contract-dot tone-${contractStatusTone(contract.status)}`} aria-hidden="true" />
                <span className="cliente-contract-switcher-text">
                  <strong>Contrato {contract.id}</strong>
                  <small>
                    {contractStatusLabel(contract.status)}
                    {contract.planName ? ` • ${contract.planName}` : ""}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ClienteShell({
  children,
  contracts,
  customer,
  menuOpen,
  onCloseMenu,
  onLogout,
  onSelectContract,
  onToggleMenu,
  pageKey,
  selectedContract,
  selectedContractId
}) {
  return (
    <main className="cliente-app">
      <aside className={`cliente-sidebar ${menuOpen ? "is-open" : ""}`}>
        <div className="cliente-sidebar-head">
          <Link to="/" className="cliente-brand" onClick={onCloseMenu}>
            <img src={logo} alt="AcessaNet" />
          </Link>
          <button aria-label="Fechar menu" className="cliente-icon-button cliente-mobile-only" type="button" onClick={onCloseMenu}>
            <X size={19} />
          </button>
        </div>

        <nav className="cliente-nav" aria-label="Navegação da Área do Cliente">
          {navItems
            .filter((item) => SIGNATURES_FEATURE_ENABLED || item.to !== "/cliente/assinaturas")
            .map((item) => (
              <NavItem key={item.to} item={item} onClick={onCloseMenu} />
            ))}
        </nav>

        <div className="cliente-sidebar-footer">
          <span>{customer?.name || "Cliente"}</span>
          <button type="button" onClick={onLogout}>
            <LogOut size={16} />
            Encerrar sessão
          </button>
        </div>
      </aside>

      {menuOpen ? <button className="cliente-scrim" type="button" onClick={onCloseMenu} aria-label="Fechar menu" /> : null}

      <section className="cliente-main">
        <header className="cliente-topbar">
          <button aria-label="Abrir menu" aria-expanded={menuOpen} className="cliente-icon-button cliente-mobile-only" type="button" onClick={onToggleMenu}>
            <Menu size={20} />
          </button>

          <div className="cliente-topbar-title">
            {pageKey === "inicio" ? null : (
              <>
                <span>Olá, {firstName(customer?.name)}</span>
                <strong>{selectedContract?.planName || "Área do Cliente"}</strong>
              </>
            )}
          </div>

          {contracts.length > 1 ? (
            <ContractSwitcher
              contracts={contracts}
              selectedContractId={selectedContractId}
              onSelectContract={onSelectContract}
            />
          ) : (
            <div className="cliente-contract-chip">
              <Router size={16} />
              <span>{selectedContract?.addressLine || "Contrato ativo"}</span>
            </div>
          )}
        </header>

        <div className="cliente-content">{children}</div>
      </section>

	      <nav className="cliente-bottom-nav" aria-label="Navegação rápida">
	        {mobileNavItems.map((item) => (
	          <NavItem compact key={item.to} item={item} />
	        ))}
	      </nav>
	    </main>
	  );
	}

function NavItem({ compact = false, item, onClick }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.exact}
      onClick={onClick}
      className={({ isActive }) => `cliente-nav-item ${compact ? "is-compact" : ""} ${isActive ? "is-active" : ""}`}
    >
      <Icon size={compact ? 20 : 18} />
      <span>{item.label}</span>
    </NavLink>
  );
}

function PageToolbar({ dataLoading, onRefresh, pageKey }) {
  const pageTitle = pageTitles[pageKey] || { eyebrow: "Área do Cliente", title: "Início" };

  return (
    <div className={`cliente-page-toolbar ${pageTitle.description ? "has-description" : ""}`}>
      <div>
        <span>{pageTitle.eyebrow}</span>
        <h2>{pageTitle.title}</h2>
        {pageTitle.description ? <p>{pageTitle.description}</p> : null}
      </div>
      <button aria-label="Atualizar" className="cliente-soft-action" type="button" onClick={onRefresh} disabled={dataLoading}>
        <RefreshCw size={17} className={dataLoading ? "cliente-spin" : ""} />
        <span className="cliente-action-label">Atualizar</span>
      </button>
    </div>
  );
}

function ClienteHome({
  billing,
  connection,
  contract,
  currentTicket,
  customer,
  invoiceData,
  invoicesLoading,
  loading,
  noticeCards,
  onRefresh,
  onSignNow,
  pendingSignatures = [],
  stale = false,
  tickets
}) {
  const activeTicket = getActiveTicket(currentTicket, tickets, contract?.id);
  const offline = isOfflineConnection(connection, contract);
  const payableInvoice = getNextPayableInvoice(invoiceData);
  const announcements = useMemo(
    () => buildHomeAnnouncements({ connection, contract, stale }),
    [connection, contract, stale]
  );
  const benefits = Array.isArray(contract?.benefits) ? contract.benefits : [];
  const initialLoading = loading && !connection && !billing;

  return (
    <div className="home">
      <HomeHeader
        alertCount={announcements.length}
        customer={customer}
        onRefresh={onRefresh}
        refreshing={loading}
      />

      <div className="home-layout">
        <div className="home-main">
          <RatingPrompt />
          {pendingSignatures.length > 0 ? (
            <SignaturePendingBanner
              count={pendingSignatures.length}
              onSignNow={() => onSignNow?.(pendingSignatures[0])}
            />
          ) : null}

          {initialLoading ? (
            <HomeSkeletonCard tall />
          ) : (
            <ConnectionHeroCard contract={contract} offline={offline} />
          )}

          {initialLoading ? (
            <HomeSkeletonCard />
          ) : (
            <InvoiceHighlightCard billing={billing} invoice={payableInvoice} loading={invoicesLoading} />
          )}

          {Array.isArray(noticeCards) && noticeCards.length > 0
            ? noticeCards.map((notice) => <NoticeCard key={notice.id} notice={notice} />)
            : null}

          <BenefitsSection benefits={benefits} />
        </div>

        <div className="home-side">
          <QuickActionsGrid hasActiveTicket={Boolean(activeTicket)} />
          <SupportSection activeTicket={activeTicket} />
          <AnnouncementsSection items={announcements} />
        </div>
      </div>
    </div>
  );
}

function HomeHeader({ alertCount, customer, onRefresh, refreshing }) {
  return (
    <header className="home-header">
      <div className="home-header-greeting">
        <span className="home-header-eyebrow">Central do Assinante</span>
        <h1 className="home-header-hello">Olá, {firstName(customer?.name)}.</h1>
        <p>Tudo da sua AcessaNet em um só lugar.</p>
      </div>

      <div className="home-header-actions">
        <button
          aria-label="Atualizar dados"
          className="home-icon-button"
          disabled={refreshing}
          onClick={onRefresh}
          type="button"
        >
          <RefreshCw size={18} className={refreshing ? "cliente-spin" : ""} />
        </button>
        <a aria-label="Avisos" className="home-icon-button" href="#home-announcements">
          <Bell size={18} />
          {alertCount > 0 ? <span className="home-icon-badge">{alertCount}</span> : null}
        </a>
        <Link aria-label="Meu perfil" className="home-icon-button home-icon-button-profile" to="/cliente/perfil">
          <UserRound size={18} />
        </Link>
      </div>
    </header>
  );
}

// Sem selo "Online/Offline" no Início: o SGP não informa a sessão de conexão do cliente e a OLT não é confiável o
// bastante para isso (contrato ativo nunca é "online"). O selo "Serviço encerrado" foi removido a pedido do
// usuário em 04/11 -- gerava confusão quando aparecia num contrato que, pro cliente, ainda estava ativo.
function ConnectionHeroCard({ contract, offline }) {
  const speed = parsePlanSpeed(contract?.planName);

  return (
    <section className={`home-card home-connection-card tone-blue ${offline ? "is-offline" : ""}`}>
      <div className="home-connection-top">
        <span className="home-card-eyebrow home-card-eyebrow-onlight">
          <Wifi size={16} />
          Sua internet
        </span>
      </div>

      <strong className="home-connection-plan">
        {speed ? (
          <>
            {speed.value}
            <span className="home-connection-plan-unit">{speed.unit}</span>
          </>
        ) : (
          contract?.planName || "Plano não identificado"
        )}
      </strong>

      <p className="home-connection-address">
        {contract ? `${contract.addressLine}, ${contract.city} - ${contract.state}` : "Carregando dados do contrato"}
      </p>

      {offline ? (
        <div className="home-connection-alert">
          <AlertCircle size={18} />
          <p>Detectamos que sua conexão pode estar offline.</p>
        </div>
      ) : null}

      <div className="home-connection-footer">
        {offline ? (
          <Link className="home-btn home-btn-onlight" to="/cliente/atendimento">
            <Wrench size={16} />
            Solucionar problema
          </Link>
        ) : (
          <Link className="home-btn home-btn-text-onlight" to="/cliente/internet">
            Ver detalhes técnicos
            <ArrowUpRight size={15} />
          </Link>
        )}
      </div>
    </section>
  );
}

function InvoiceHighlightCard({ billing, invoice, loading }) {
  const [copied, setCopied] = useState(false);
  const status = billing?.status;
  const overdue = status === "OVERDUE";
  const amount = typeof invoice?.amount === "number" ? invoice.amount : billing?.amountOpen;
  const dueDate = invoice?.dueDate || billing?.nextDueDate;
  const lateDays = Number.isFinite(invoice?.daysLate) ? invoice.daysLate : billing?.maxDaysLate;
  const isPaidUp = status === "PAID" && typeof amount !== "number";
  const payHref = invoice?.pixUrl || invoice?.printUrl;

  async function handleCopyPix() {
    if (!invoice?.pixCopyPaste) return;
    const ok = await copyToClipboard(invoice.pixCopyPaste);
    if (!ok) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <section className={`home-card home-invoice-card ${overdue ? "is-overdue" : ""}`}>
      <div className="home-card-head">
        <span className="home-card-eyebrow">
          <CreditCard size={16} />
          Próxima fatura
        </span>
        {billing ? <span className={`home-badge tone-${billingTone(billing)}`}>{billingStatusLabel(status)}</span> : null}
      </div>

      {!billing && loading ? (
        <div className="home-skeleton-line home-skeleton-line-lg" />
      ) : isPaidUp ? (
        <strong className="home-invoice-amount home-invoice-amount-ok">Você está em dia</strong>
      ) : (
        <strong className="home-invoice-amount">{formatCurrency(amount) || "Indisponível"}</strong>
      )}

      {!isPaidUp ? (
        <p className="home-invoice-due">
          {dueDate
            ? `Vencimento em ${formatDate(dueDate)}`
            : billing?.dueDay
              ? `Vencimento todo dia ${billing.dueDay}`
              : "Sem vencimento em aberto"}
        </p>
      ) : null}

      {overdue && Number.isFinite(lateDays) && lateDays >= 5 ? (
        <>
          <div className="home-invoice-notice">
            <AlertCircle size={15} />
            Pagamento em atraso há {lateDays} {lateDays === 1 ? "dia" : "dias"}
          </div>
          <div className="home-invoice-notice home-invoice-notice-speed">
            <Gauge size={15} />
            Redução de velocidade pode ocorrer por atraso no pagamento
          </div>
        </>
      ) : null}

      <div className="home-invoice-actions">
        {!isPaidUp ? (
          payHref ? (
            <a className="home-btn home-btn-primary" href={payHref} rel="noopener noreferrer" target="_blank">
              Pagar fatura
            </a>
          ) : (
            <Link className="home-btn home-btn-primary" to="/cliente/faturas">
              Pagar fatura
            </Link>
          )
        ) : null}

        {invoice?.pixCopyPaste ? (
          <button className="home-btn home-btn-ghost" onClick={handleCopyPix} type="button">
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? "Pix copiado" : "Copiar Pix"}
          </button>
        ) : null}

        <Link className="home-btn home-btn-text" to="/cliente/faturas">
          Ver faturas
          <ChevronRight size={15} />
        </Link>
      </div>
    </section>
  );
}

function BenefitsSection({ benefits }) {
  if (!benefits.length) {
    return null;
  }

  return (
    <section className="home-card home-benefits">
      <span className="home-card-eyebrow">
        <Sparkles size={16} />
        Seus benefícios
      </span>

      <div className="home-benefits-grid">
        {benefits.map((benefit) => (
          <div className="home-benefit-item" key={benefit.id || benefit.label}>
            <Sparkles size={16} />
            <span>{benefit.label || benefit.name}</span>
          </div>
        ))}
      </div>

      <Link className="home-btn home-btn-text" to="/cliente/plano">
        Ver todos os benefícios
        <ChevronRight size={15} />
      </Link>
    </section>
  );
}

function QuickActionsGrid({ hasActiveTicket }) {
  const actions = [
    { to: "/cliente/faturas", icon: ReceiptText, label: "2ª via" },
    { to: "/cliente/atendimento", icon: LifeBuoy, label: "Suporte" },
    { to: "/cliente/internet", icon: Wifi, label: "Internet" },
    { to: "/cliente/perfil", icon: UserRound, label: "Meus dados" },
    { to: "/cliente/plano", icon: BadgeCheck, label: "Meus serviços" },
    { to: "/cliente/chamados", icon: Ticket, label: "Chamados", badge: hasActiveTicket }
  ];

  return (
    <section className="home-card home-quick-actions">
      <span className="home-card-eyebrow">Acesso rápido</span>
      <div className="home-quick-grid">
        {actions.map((action) => (
          <Link className="home-quick-item" key={action.label} to={action.to}>
            <span className="home-quick-icon">
              <action.icon size={19} />
              {action.badge ? <span className="home-quick-dot" /> : null}
            </span>
            <span>{action.label}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function SupportSection({ activeTicket }) {
  return (
    <section className="home-card home-support">
      <span className="home-card-eyebrow">
        <LifeBuoy size={16} />
        Precisando de ajuda?
      </span>
      <p>Resolva problemas da sua conexão ou fale com nosso suporte.</p>

      <div className="home-support-actions">
        <Link className="home-btn home-btn-primary" to="/cliente/atendimento">
          {activeTicket ? "Continuar atendimento" : "Iniciar atendimento"}
        </Link>
        <Link className="home-btn home-btn-ghost" to="/cliente/chamados">
          Meus chamados
        </Link>
      </div>
    </section>
  );
}

function AnnouncementsSection({ items }) {
  if (!items.length) {
    return null;
  }

  return (
    <section className="home-card home-announcements" id="home-announcements">
      <span className="home-card-eyebrow">
        <Megaphone size={16} />
        Avisos
      </span>

      <div className="home-announcements-list">
        {items.map((item) => (
          <div className={`home-announcement-item tone-${item.tone}`} key={item.id}>
            <strong>{item.title}</strong>
            <p>{item.message}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function HomeSkeletonCard({ tall = false }) {
  return (
    <div aria-hidden="true" className={`home-card home-skeleton-card ${tall ? "is-tall" : ""}`}>
      <div className="home-skeleton-line home-skeleton-line-sm" />
      <div className="home-skeleton-line home-skeleton-line-lg" />
      <div className="home-skeleton-line home-skeleton-line-md" />
    </div>
  );
}

function getNextPayableInvoice(invoiceData) {
  const invoices = Array.isArray(invoiceData?.invoices) ? invoiceData.invoices : [];
  const overdue = invoices.find((invoice) => invoice.status === "OVERDUE");
  if (overdue) return overdue;
  return invoices.find((invoice) => invoice.status === "OPEN") || null;
}

function buildHomeAnnouncements({ connection, contract, stale = false }) {
  const items = [];

  if (connection?.knownIncident) {
    items.push({
      id: "incident",
      tone: "amber",
      title: "Instabilidade identificada",
      message: "Nossa equipe já está atuando em um incidente conhecido na sua região."
    });
  }

  // Só avisa quando o SGP diz que o contrato está suspenso ou cancelado. Status desconhecido (dados ainda não
  // carregados, sessão caindo) não é pendência: antes aparecia "Contrato com pendência / Não informado".
  // Nao avisa com dados velhos: se a ultima carga falhou, o status do contrato pode nao valer mais.
  if (!stale && contract && (contract.status === "SUSPENDED" || contract.status === "CANCELED")) {
    items.push({
      id: "contract",
      tone: "red",
      title: "Contrato com pendência",
      message: `Situação atual: ${contractStatusLabel(contract.status)}.`
    });
  }

  return items;
}

function parsePlanSpeed(planName) {
  const match = String(planName || "").match(/(\d+)\s*(mega|giga|mb|gb)/i);
  if (!match) return null;

  const unitRaw = match[2].toLowerCase();
  const unit = unitRaw.startsWith("g") ? "Giga" : "Mega";
  return { value: match[1], unit };
}

function InternetPage({ connection, contract, loading }) {
  return (
    <div className="cliente-page-grid">
      <WifiManagerCard contract={contract} />
      <section className="cliente-panel cliente-panel-strong">
        <div className="cliente-panel-head">
          <Wifi size={22} />
          <div>
            <span>Status da conexão</span>
            <h3>{connectionLabel(connection, contract)}</h3>
          </div>
        </div>
        <p>{connectionDetail(connection, contract)}</p>
        {loading ? <p className="cliente-muted">Atualizando dados técnicos...</p> : null}
      </section>

      <section className="cliente-panel">
        <h3>Dados técnicos</h3>
        <InfoList
          items={[
            ["Contrato", contract?.id],
            ["Plano", contract?.planName],
            ["Status do contrato", contractStatusLabel(connection?.contractStatus || contract?.status)],
            ["ONU", technicalLabel(connection?.onu)],
            ["PON", technicalLabel(connection?.pon)],
            ["PPPoE", technicalLabel(connection?.pppoe)],
            ["Sinal óptico", opticalLabel(connection?.opticalSignal)],
            ["Incidente conhecido", connection?.knownIncident ? "Sim" : connection ? "Não" : undefined],
            ["Fonte do diagnóstico", connection?.statusSource ? statusSourceLabel(connection.statusSource) : undefined],
            ["Atualizado em", formatDateTime(connection?.updatedAt)]
          ]}
        />
      </section>

    </div>
  );
}

function FaturasPage({ billing, contract, error, invoiceData, loading, onPromiseSuccess, promiseStatus, promiseStatusLoading }) {
  const [selectedStatus, setSelectedStatus] = useState("OPEN");
  const [copiedAction, setCopiedAction] = useState("");
  const [promiseInvoice, setPromiseInvoice] = useState(null);
  const invoices = useMemo(
    () => (Array.isArray(invoiceData?.invoices) ? invoiceData.invoices : []),
    [invoiceData]
  );
  const groupedInvoices = useMemo(
    () => ({
      OPEN: invoices.filter((invoice) => invoice.status === "OPEN"),
      OVERDUE: invoices.filter((invoice) => invoice.status === "OVERDUE"),
      PAID: invoices.filter((invoice) => invoice.status === "PAID")
    }),
    [invoices]
  );
  const payableInvoices = [...groupedInvoices.OVERDUE, ...groupedInvoices.OPEN];
  const payableTotal = payableInvoices.reduce(
    (total, invoice) => total + (typeof invoice.amount === "number" ? invoice.amount : 0),
    0
  );
  const summaryValue = invoiceData
    ? payableInvoices.length > 0
      ? formatCurrency(payableTotal)
      : "Em dia"
    : billingValue(billing);
  const summaryDetail = invoiceData
    ? invoiceListSummary(groupedInvoices)
    : billingDetail(billing);
  const visibleInvoices = groupedInvoices[selectedStatus] || [];

  // Abre na aba que tem o que importa: vencidas primeiro, depois em aberto. Antes abria sempre em "Em aberto",
  // que com fatura vencida mostrava "Nenhuma fatura em aberto" e escondia a cobrança. Respeita a escolha do usuário.
  const pickedStatusRef = useRef(false);
  useEffect(() => {
    if (pickedStatusRef.current) return;
    if (groupedInvoices.OVERDUE.length > 0) setSelectedStatus("OVERDUE");
    else if (groupedInvoices.OPEN.length > 0) setSelectedStatus("OPEN");
  }, [groupedInvoices]);

  async function handleCopy(value, actionId) {
    const copied = await copyToClipboard(value);
    if (!copied) return;

    const isPix = actionId.endsWith(":pix");
    void recordCentralActivity({
      eventType: isPix ? "GENERATE_PIX" : "DOWNLOAD_INVOICE",
      page: "faturas",
      contractId: contract?.id,
      metadata: { method: isPix ? "copy_pix" : "copy_barcode" }
    }).catch(() => {});

    setCopiedAction(actionId);
    window.setTimeout(() => {
      setCopiedAction((current) => (current === actionId ? "" : current));
    }, 1800);
  }

  function handleInvoiceAction(eventType, method) {
    void recordCentralActivity({
      eventType,
      page: "faturas",
      contractId: contract?.id,
      metadata: { method }
    }).catch(() => {});
  }

  return (
    <div className="cliente-invoice-page">
      <section className="cliente-panel cliente-panel-strong cliente-invoice-summary">
        <div className="cliente-panel-head">
          <CircleDollarSign size={22} />
          <div>
            <span>Resumo financeiro</span>
            <h3>{summaryValue}</h3>
          </div>
        </div>
        <div className="cliente-invoice-summary-meta">
          <span>Contrato {contract?.id || "indisponível"}</span>
          <span>{summaryDetail}</span>
        </div>
      </section>

      {error ? <InlineNotice tone="danger" title="Faturas indisponíveis" message={error} /> : null}
      {invoiceData?.source === "unavailable" ? (
        <InlineNotice
          tone="danger"
          title="Consulta indisponível"
          message="Não foi possível consultar as faturas no SGP agora. Tente atualizar em instantes."
        />
      ) : null}

      {!promiseStatusLoading && promiseStatus ? (
        <section className="cliente-panel promise-status-card" aria-labelledby="promise-status-title">
          <div className="cliente-panel-head">
            <HandCoins size={22} />
            <div>
              <span>Promessa de pagamento ativa</span>
              <h3 id="promise-status-title">Serviço liberado temporariamente</h3>
            </div>
          </div>
          <dl className="promise-status-details">
            <div>
              <dt>Solicitada em</dt>
              <dd>{formatDateTime(promiseStatus.requestedAt)}</dd>
            </div>
            {promiseStatus.protocol ? (
              <div>
                <dt>Protocolo</dt>
                <dd>{promiseStatus.protocol}</dd>
              </div>
            ) : null}
            {typeof promiseStatus.releasedDays === "number" ? (
              <div>
                <dt>Liberação temporária</dt>
                <dd>
                  {promiseStatus.releasedDays} {promiseStatus.releasedDays === 1 ? "dia" : "dias"}
                </dd>
              </div>
            ) : null}
          </dl>
          <p className="promise-status-note">
            Atenção: a fatura permanece em aberto até o pagamento.
          </p>
        </section>
      ) : null}

      <section className="cliente-invoice-section" aria-labelledby="cliente-invoice-list-title">
        <div className="cliente-section-heading cliente-invoice-heading">
          <div>
            <span>Histórico financeiro</span>
            <h3 id="cliente-invoice-list-title">Faturas do contrato</h3>
          </div>
          {invoiceData?.updatedAt ? <small>Atualizado em {formatDateTime(invoiceData.updatedAt)}</small> : null}
        </div>

        <div className="cliente-invoice-tabs" role="tablist" aria-label="Status das faturas">
          {[
            ["OPEN", "Em aberto"],
            ["OVERDUE", "Atrasadas/Vencidas"],
            ["PAID", "Pagas"]
          ].map(([status, label]) => (
            <button
              aria-controls={`cliente-invoices-${status.toLowerCase()}`}
              aria-selected={selectedStatus === status}
              className={selectedStatus === status ? "is-active" : ""}
              key={status}
              onClick={() => {
                pickedStatusRef.current = true;
                setSelectedStatus(status);
              }}
              role="tab"
              type="button"
            >
              <span>{label}</span>
              <strong>{groupedInvoices[status].length}</strong>
            </button>
          ))}
        </div>

        {loading && !invoiceData ? <LoadingInline label="Consultando faturas no SGP" /> : null}

        {!loading && invoiceData && invoices.length === 0 ? (
          <div className="cliente-invoice-empty">
            <ReceiptText size={24} />
            <strong>Nenhuma fatura encontrada</strong>
            <span>O SGP não retornou faturas para este contrato.</span>
          </div>
        ) : null}

        {invoiceData && invoices.length > 0 ? (
          <div
            className="cliente-invoice-grid"
            id={`cliente-invoices-${selectedStatus.toLowerCase()}`}
            role="tabpanel"
          >
            {visibleInvoices.length > 0 ? (
              visibleInvoices.map((invoice) => (
                <InvoiceCard
                  copiedAction={copiedAction}
                  invoice={invoice}
                  key={invoice.id}
                  onInvoiceAction={handleInvoiceAction}
                  onCopy={handleCopy}
                  onRequestPromise={() => setPromiseInvoice(invoice)}
                />
              ))
            ) : (
              <div className="cliente-invoice-empty">
                <CheckCircle2 size={24} />
                <strong>{invoiceEmptyTitle(selectedStatus)}</strong>
                <span>{invoiceEmptyDescription(selectedStatus)}</span>
              </div>
            )}
          </div>
        ) : null}
      </section>

      <PaymentPromiseModal
        contractId={contract?.id}
        invoice={promiseInvoice}
        open={Boolean(promiseInvoice)}
        onClose={() => setPromiseInvoice(null)}
        onSuccess={onPromiseSuccess}
        promisesUsedThisMonth={billing?.paymentPromisesUsedThisMonth}
      />
    </div>
  );
}

function InvoiceCard({ copiedAction, invoice, onCopy, onInvoiceAction, onRequestPromise }) {
  const isPaid = invoice.status === "PAID";
  const isOverdue = invoice.status === "OVERDUE";
  const lateNotice = invoiceLateNotice(invoice);
  const barcodeActionId = `${invoice.id}:barcode`;
  const pixActionId = `${invoice.id}:pix`;

  return (
    <article className={`cliente-invoice-card tone-${invoiceStatusTone(invoice.status)}`}>
      <div className="cliente-invoice-card-head">
        <div>
          <span>Boleto</span>
          <h4>
            Boleto: {invoice.number} - {formatDate(invoice.dueDate) || "sem vencimento"}
          </h4>
        </div>
        <span className={`cliente-invoice-status tone-${invoiceStatusTone(invoice.status)}`}>
          {invoiceStatusLabel(invoice.status)}
        </span>
      </div>

      <dl className="cliente-invoice-details">
        <div>
          <dt>Valor</dt>
          <dd>{formatCurrency(invoice.amount) || "Indisponível"}</dd>
        </div>
        <div>
          <dt>Vencimento</dt>
          <dd>{formatDate(invoice.dueDate) || "Indisponível"}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>{invoiceStatusLabel(invoice.status)}</dd>
        </div>
        <div>
          <dt>Número</dt>
          <dd>{invoice.number}</dd>
        </div>
        {isPaid && invoice.paidAt ? (
          <div>
            <dt>Pagamento</dt>
            <dd>{formatDate(invoice.paidAt)}</dd>
          </div>
        ) : null}
      </dl>

      {lateNotice ? (
        <div className={`cliente-invoice-delay-alert tone-${lateNotice.tone}`}>
          <AlertCircle size={19} />
          <strong>{lateNotice.message}</strong>
        </div>
      ) : null}

      {!isPaid && (invoice.printUrl || invoice.pixUrl || invoice.barcode || invoice.pixCopyPaste || isOverdue) ? (
        <div className="cliente-invoice-actions">
          {invoice.printUrl ? (
            <a
              href={invoice.printUrl}
              rel="noopener noreferrer"
              target="_blank"
              onClick={() => onInvoiceAction("DOWNLOAD_INVOICE", "print_url")}
            >
              <Printer size={17} />
              IMPRIMIR
            </a>
          ) : null}
          {invoice.pixUrl ? (
            <a
              href={invoice.pixUrl}
              rel="noopener noreferrer"
              target="_blank"
              onClick={() => onInvoiceAction("GENERATE_PIX", "pix_url")}
            >
              <QrCode size={17} />
              PIX
            </a>
          ) : null}
          {invoice.barcode ? (
            <button type="button" onClick={() => onCopy(invoice.barcode, barcodeActionId)}>
              {copiedAction === barcodeActionId ? <Check size={17} /> : <Copy size={17} />}
              {copiedAction === barcodeActionId ? "CÓDIGO COPIADO" : "COPIAR CÓDIGO DE BARRAS"}
            </button>
          ) : null}
          {invoice.pixCopyPaste ? (
            <button type="button" onClick={() => onCopy(invoice.pixCopyPaste, pixActionId)}>
              {copiedAction === pixActionId ? <Check size={17} /> : <Copy size={17} />}
              {copiedAction === pixActionId ? "PIX COPIADO" : "COPIAR CÓDIGO PIX"}
            </button>
          ) : null}
          {isOverdue ? (
            <button type="button" className="cliente-invoice-promise-action" onClick={onRequestPromise}>
              <HandCoins size={17} />
              FAZER PROMESSA DE PAGAMENTO
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function AssinaturasPage({ data, loading, onRefresh, onSignNow }) {
  const signatures = Array.isArray(data?.signatures) ? data.signatures : [];
  const isUnavailable = data?.source === "unavailable";

  return (
    <div className="cliente-signature-page">
      <section className="cliente-panel cliente-panel-strong">
        <div className="cliente-panel-head">
          <FileSignature size={22} />
          <div>
            <span>Minhas assinaturas</span>
            <h3>Consulte documentos que precisam da sua assinatura e acompanhe o andamento das solicitações.</h3>
          </div>
        </div>
        <button aria-label="Atualizar" className="cliente-soft-action" type="button" onClick={onRefresh} disabled={loading}>
          <RefreshCw size={17} className={loading ? "cliente-spin" : ""} />
          <span className="cliente-action-label">Atualizar status</span>
        </button>
      </section>

      {isUnavailable ? (
        <InlineNotice
          tone="danger"
          title="Consulta indisponível"
          message="Não foi possível consultar suas assinaturas agora. Tente atualizar em instantes."
        />
      ) : null}

      {loading && !data ? <LoadingInline label="Consultando assinaturas" /> : null}

      {!loading && data && !isUnavailable && signatures.length === 0 ? (
        <div className="cliente-invoice-empty">
          <FileSignature size={24} />
          <strong>Nenhuma assinatura pendente</strong>
          <span>Você não possui documentos aguardando assinatura neste contrato.</span>
        </div>
      ) : null}

      {signatures.length > 0 ? (
        <div className="cliente-signature-grid">
          {signatures.map((signature) => (
            <SignatureCard key={signature.id} signature={signature} onSignNow={onSignNow} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function SignatureCard({ signature, onSignNow }) {
  const tone = signatureStatusTone(signature.status);

  return (
    <article className={`cliente-signature-card tone-${tone}`}>
      <div className="cliente-signature-card-head">
        <div>
          <h4>{signature.title}</h4>
          <span>Contrato nº {signature.contractId}</span>
        </div>
        <span className={`cliente-signature-status tone-${tone}`}>{signature.statusLabel}</span>
      </div>

      <p>{signatureStatusDescription(signature.status)}</p>

      {signature.status === "pending" && signature.createdAt ? (
        <span className="cliente-signature-card-meta">Criado em {formatDate(signature.createdAt)}</span>
      ) : null}

      {(signature.status === "signed" || signature.status === "finished") && signature.signedAt ? (
        <span className="cliente-signature-card-meta">Assinado em {formatDateTime(signature.signedAt)}</span>
      ) : null}

      {signature.status === "pending" && signature.signUrl ? (
        <>
          <div className="cliente-signature-card-actions">
            <button className="is-primary" type="button" onClick={() => onSignNow?.(signature)}>
              <FileSignature size={16} />
              Assinar agora
            </button>
          </div>
          {signature.signKey ? (
            <span className="cliente-signature-card-meta">Código de verificação: {signature.signKey}</span>
          ) : null}
        </>
      ) : null}

      {(signature.status === "signed" || signature.status === "finished") && signature.documentUrl ? (
        <div className="cliente-signature-card-actions">
          <a
            href={signature.documentUrl}
            rel="noopener noreferrer"
            target="_blank"
            onClick={() => void logSignatureEvent(signature.contractId, signature.id, "document_view").catch(() => {})}
          >
            <Eye size={16} />
            Visualizar documento
          </a>
          <a href={signature.documentUrl} download rel="noopener noreferrer" target="_blank">
            <ArrowUpRight size={16} />
            Baixar documento
          </a>
        </div>
      ) : null}
    </article>
  );
}

function signatureStatusTone(status) {
  if (status === "signed" || status === "finished") return "green";
  if (status === "pending") return "amber";
  if (status === "awaiting_validation") return "blue";
  if (status === "expired") return "red";
  return "neutral";
}

function signatureStatusDescription(status) {
  switch (status) {
    case "pending":
      return "Este documento ainda precisa da sua assinatura.";
    case "awaiting_validation":
      return "Sua assinatura foi recebida e está aguardando validação.";
    case "signed":
    case "finished":
      return "Documento assinado com sucesso.";
    case "canceled":
      return "Este processo de assinatura foi cancelado.";
    case "expired":
      return "O prazo para esta assinatura expirou.";
    default:
      return "Status indisponível no momento.";
  }
}

function PlanoPage({ contract, customer }) {
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [termoOpen, setTermoOpen] = useState(false);
  const viewTrackedRef = useRef(false);

  const currentSpeed = parsePlanSpeed(contract?.planName);
  const eligibleForUpgrade = isEligibleForUpgrade(currentSpeed);

  const currentPlan = {
    label: contract?.planName || "Plano atual",
    speedValue: currentSpeed?.value,
    speedUnit: currentSpeed?.unit,
    price: resolveCurrentPlanPrice(contract)
  };

  const recommendedPlan = {
    ...RECOMMENDED_PLAN,
    price: resolveRecommendedPlanPrice(contract)
  };

  const priceDifference = calculatePriceDifference(currentPlan.price, recommendedPlan.price);

  useEffect(() => {
    if (eligibleForUpgrade && !viewTrackedRef.current) {
      trackPlanUpgradeEvent(PLAN_UPGRADE_EVENTS.VIEW, { contractId: contract?.id });
      viewTrackedRef.current = true;
    }
  }, [eligibleForUpgrade, contract?.id]);

  function handleOpenUpgradeModal(source) {
    trackPlanUpgradeEvent(PLAN_UPGRADE_EVENTS.DETAILS_CLICK, { contractId: contract?.id, source });
    setUpgradeModalOpen(true);
    trackPlanUpgradeEvent(PLAN_UPGRADE_EVENTS.MODAL_OPEN, { contractId: contract?.id });
  }

  function handleCancelUpgrade() {
    trackPlanUpgradeEvent(PLAN_UPGRADE_EVENTS.CANCEL, { contractId: contract?.id });
    setUpgradeModalOpen(false);
  }

  function handleConfirmUpgrade() {
    trackPlanUpgradeEvent(PLAN_UPGRADE_EVENTS.START, { contractId: contract?.id });
    window.open(getPlanUpgradeWhatsappUrl(contract), "_blank", "noopener,noreferrer");
    setUpgradeModalOpen(false);
  }

  if (termoOpen) {
    return <TermoAdesaoPage onBack={() => setTermoOpen(false)} selectedContract={contract} />;
  }

  return (
    <div className="plano-page">
      {eligibleForUpgrade ? (
        <PlanUpgradeShowcase
          benefits={PLAN_UPGRADE_BENEFITS}
          currentPlan={currentPlan}
          onOpenModal={handleOpenUpgradeModal}
          priceDifference={priceDifference}
          recommendedPlan={recommendedPlan}
        />
      ) : (
        <section className="cliente-panel cliente-panel-strong plano-current-panel">
          <div className="cliente-panel-head">
            <BadgeCheck size={22} />
            <div>
              <span>Seu plano atual</span>
              <h3>{contract?.planName || "Indisponível"}</h3>
            </div>
          </div>
          <p>{contract ? `${contract.addressLine}, ${contract.city} - ${contract.state}` : "Selecione um contrato."}</p>
        </section>
      )}

      <section className="cliente-panel plano-contract-panel">
        <h3>Contrato</h3>
        <InfoList
          items={[
            ["Assinante", customer?.name],
            ["CPF/CNPJ", customer?.maskedCpf],
            ["Telefone", customer?.maskedPhone],
            ["Contrato", contract?.id],
            ["Status", contractStatusLabel(contract?.status)],
            ["Endereço", contract ? `${contract.addressLine}, ${contract.city} - ${contract.state}` : undefined]
          ]}
        />
        {contract ? (
          <div className="cliente-issue-grid">
            <button className="cliente-issue-card tone-blue" type="button" onClick={() => setTermoOpen(true)}>
              <span className="cliente-issue-icon">
                <FileText size={20} />
              </span>
              <span className="cliente-issue-copy">
                <strong>Termo de adesão</strong>
                <small>Veja o termo do seu contrato quando quiser.</small>
              </span>
              <ChevronRight size={18} className="cliente-issue-chevron" />
            </button>
          </div>
        ) : null}
      </section>

      <section className="plano-help-panel" aria-label="Dúvidas frequentes">
        <WatchTvHelp tone="light" />
      </section>

      {eligibleForUpgrade ? (
        <PlanUpgradeModal
          benefits={PLAN_UPGRADE_BENEFITS}
          currentPlan={currentPlan}
          onClose={handleCancelUpgrade}
          onConfirm={handleConfirmUpgrade}
          open={upgradeModalOpen}
          priceDifference={priceDifference}
          recommendedPlan={recommendedPlan}
        />
      ) : null}
    </div>
  );
}

const DIAGNOSIS_REQUEST_TIMEOUT_MS = 15000;
/** Mesmo limite do servidor (supportRoutes.ts). */
const OBSERVATION_MAX_LENGTH = 300;

function AtendimentoPage({ categories, connection, currentTicket, loading: dataLoading, onRefresh, selectedContract, tickets }) {
  const activeTicket = getActiveTicket(currentTicket, tickets, selectedContract?.id);
  const [createdTicket, setCreatedTicket] = useState(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState("");
  const [diagnosis, setDiagnosis] = useState(null);
  const [answers, setAnswers] = useState({});
  const [answerTrail, setAnswerTrail] = useState([]);
  const [textAnswer, setTextAnswer] = useState("");
  const [loading, setLoading] = useState(false);
  const [creatingTicket, setCreatingTicket] = useState(false);
  const [error, setError] = useState("");
  const [connectionChecked, setConnectionChecked] = useState(false);
  const [contactPhone, setContactPhone] = useState("");
  const [preferredPeriod, setPreferredPeriod] = useState("");
  const [observation, setObservation] = useState("");
  const [documentsOpen, setDocumentsOpen] = useState(false);
  const [termoOpen, setTermoOpen] = useState(false);
  // Ponto da casa capturado no passo de revisão; segue com o chamado assim que o protocolo existir.
  const [locationDraft, setLocationDraft] = useState(null);
  // O que falta preencher na revisão, por campo: { phone?: texto, period?: texto }. Mostrado em vermelho.
  const [fieldErrors, setFieldErrors] = useState({});
  const activeDiagnosisRequestRef = useRef(null);

  // O chamado que acabou de ser aberto aqui é só um retrato do momento da criação. Assim que a lista atualizada
  // (a cada 30 s, ao voltar ao app, ao chegar um push) traz o mesmo protocolo, vale o dado novo -- senão o status
  // ficava "Em análise" até fechar o app. Se o chamado já foi encerrado, a tela volta ao início do atendimento.
  const liveCreatedTicket = createdTicket
    ? tickets.find((ticket) => ticket.protocol && ticket.protocol === createdTicket.protocol) ??
      (activeTicket?.protocol && activeTicket.protocol === createdTicket.protocol ? activeTicket : undefined)
    : undefined;
  const createdTicketView =
    createdTicket && !(liveCreatedTicket && isTicketFinished(liveCreatedTicket)) ? { ...createdTicket, ...liveCreatedTicket } : null;
  const chatTicket = createdTicketView || activeTicket;
  const orderedCategories = useMemo(() => orderAttendanceCategories(categories), [categories]);
  const financialCategories = useMemo(() => resolveFinancialAttendanceCategories(categories), [categories]);
  const selectableCategories = useMemo(
    () => [...orderedCategories, ...financialCategories],
    [financialCategories, orderedCategories]
  );
  const selectedCategory = useMemo(
    () => selectableCategories.find((category) => category.id === selectedCategoryId),
    [selectableCategories, selectedCategoryId]
  );
  const latestTicket = createdTicketView || getLatestTicket(tickets, selectedContract?.id);
  const currentStep = getAttendanceStep({ chatTicket, diagnosis, selectedCategoryId });

  useEffect(() => {
    let active = true;
    setConnectionChecked(false);

    void Promise.resolve(onRefresh()).finally(() => {
      if (active) {
        setConnectionChecked(true);
      }
    });

    return () => {
      active = false;
    };
  }, [onRefresh, selectedContract?.id]);

  async function runDiagnosis(categoryId, nextAnswers = {}) {
    if (!selectedContract?.id) {
      return;
    }

    // Cancela a requisição anterior ainda pendente (ex: cliente respondeu a
    // próxima pergunta antes da anterior retornar) para evitar que ela
    // sobrescreva o estado depois desta.
    activeDiagnosisRequestRef.current?.abort();
    const controller = new AbortController();
    activeDiagnosisRequestRef.current = controller;
    const timeoutId = setTimeout(() => controller.abort(), DIAGNOSIS_REQUEST_TIMEOUT_MS);

    setLoading(true);
    setError("");
    setSelectedCategoryId(categoryId);

    try {
      const result = await clienteRequest("/v1/support/diagnosis", {
        method: "POST",
        body: {
          contractId: selectedContract.id,
          categoryId,
          answers: nextAnswers
        },
        signal: controller.signal
      });

      if (activeDiagnosisRequestRef.current !== controller) {
        return;
      }

      setDiagnosis(result);
      setAnswers(nextAnswers);
      setTextAnswer("");
    } catch (caughtError) {
      if (activeDiagnosisRequestRef.current !== controller) {
        return;
      }

      if (caughtError?.name === "AbortError") {
        setError("A triagem demorou mais que o esperado. Tente novamente.");
        return;
      }

      const financialFallback = createFinancialFallbackDiagnosis(categoryId);

      if (financialFallback) {
        setDiagnosis(financialFallback);
        setAnswers(nextAnswers);
        setTextAnswer("");
        return;
      }

      setError(resolveErrorMessage(caughtError, "Não foi possível iniciar a triagem."));
    } finally {
      clearTimeout(timeoutId);
      if (activeDiagnosisRequestRef.current === controller) {
        setLoading(false);
      }
    }
  }

  // Atalho do app (pressionar e segurar o ícone): /cliente/atendimento?categoria=router_password abre direto o fluxo.
  const location = useLocation();
  const navigate = useNavigate();
  const requestedCategory = new URLSearchParams(location.search).get("categoria");
  useEffect(() => {
    if (!requestedCategory || !selectedContract?.id || !categories?.some((category) => category.id === requestedCategory)) return;
    navigate(location.pathname, { replace: true });
    void handleSelectCategory(requestedCategory);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedCategory, selectedContract?.id, categories]);

  async function handleSelectCategory(categoryId) {
    setDiagnosis(null);
    setAnswers({});
    setAnswerTrail([]);
    setTextAnswer("");
    await runDiagnosis(categoryId);
  }

  async function handleOfflineDetails(optionId, description) {
    const option = offlineDiagnosticOptions.find((item) => item.id === optionId);
    if (!option) {
      return;
    }

    const normalizedDescription = description.trim();
    setAnswerTrail([
      { id: "offline_status", label: "Status detectado", value: "OFFLINE" },
      { id: "offline_initial_option", label: "Diagnóstico inicial", value: option.label },
      { id: "offline_customer_description", label: "Descrição do cliente", value: normalizedDescription }
    ]);
    await runDiagnosis("no_internet", {
      offline_initial_option: option.id,
      offline_customer_description: normalizedDescription
    });
  }

  async function handleQuestionAnswer(value) {
    const question = diagnosis?.question;
    const questionId = question?.id;
    if (!questionId || !selectedCategoryId) {
      return;
    }

    const nextAnswers = { ...answers, [questionId]: value };
    const selectedOption = question.options?.find((option) => option.value === value);
    setAnswerTrail((current) => [
      ...current.filter((item) => item.id !== questionId),
      {
        id: questionId,
        label: question.text || "Detalhe informado",
        value: selectedOption?.label || value
      }
    ]);
    await runDiagnosis(selectedCategoryId, nextAnswers);
  }

  function resetAttendanceFlow() {
    setLocationDraft(null);
    setFieldErrors({});
    setSelectedCategoryId("");
    setDiagnosis(null);
    setAnswers({});
    setAnswerTrail([]);
    setTextAnswer("");
    setError("");
  }

  async function handleCreateTicket() {
    if (!diagnosis?.diagnosisId || !selectedContract?.id) {
      return;
    }

    // Mostra TUDO o que falta de uma vez, em vermelho no próprio campo (o botão não fica mais "morto").
    const missing = {};
    if (!isValidBrazilianPhone(contactPhone)) {
      missing.phone = contactPhone.trim()
        ? "Telefone inválido. Informe o DDD e o número, por exemplo (11) 99999-9999."
        : "Informe um telefone ou celular para contato.";
    }
    if (!PREFERRED_PERIOD_OPTIONS.some((option) => option.value === preferredPeriod)) {
      missing.period = "Escolha o horário preferencial de atendimento.";
    }
    setFieldErrors(missing);
    if (Object.keys(missing).length > 0) {
      setError("");
      window.requestAnimationFrame(() => {
        const target = document.getElementById(missing.phone ? "cliente-contact-phone" : "cliente-period-field");
        target?.scrollIntoView({ behavior: "smooth", block: "center" });
        target?.focus({ preventScroll: true });
      });
      return;
    }

    setCreatingTicket(true);
    setError("");

    try {
      const ticket = await clienteRequest("/v1/support/tickets", {
        method: "POST",
        body: {
          contractId: selectedContract.id,
          diagnosisId: diagnosis.diagnosisId,
          contactPhone,
          preferredPeriod,
          ...(observation.trim() ? { observation: observation.trim() } : {}),
          // O ponto vai junto com o pedido: o servidor o coloca dentro do texto do chamado, como a triagem.
          ...(locationDraft && selectedCategoryId !== "router_password"
            ? { location: { latitude: locationDraft.latitude, longitude: locationDraft.longitude, accuracyMeters: locationDraft.accuracyMeters, source: isNativeApp() ? "app" : "web" } }
            : {})
        }
      });
      setCreatedTicket(normalizeTicketVisit(ticket, selectedContract.id));
      setObservation("");
      setFieldErrors({});
      showToast({
        tone: "success",
        title: "Chamado aberto com sucesso!",
        message: `Protocolo #${ticket?.protocol || ticket?.id}. Nossa equipe já recebeu o seu pedido e vai entrar em contato.`
      });
      if (locationDraft && ticket?.protocol) {
        // Se o link não entrou no texto do chamado (servidor antigo ou ponto recusado), usa o envio posterior de antes.
        if (ticket.locationIncluded !== true) {
          try {
            await submitLocation(selectedContract.id, ticket.protocol, locationDraft);
          } catch {
            // sem aviso: nada a desfazer, e o cartão do chamado mostra "Enviar localização da minha casa"
          }
        }
        setLocationDraft(null);
      }
      await onRefresh();
    } catch (caughtError) {
      const message = resolveErrorMessage(caughtError, "Não foi possível abrir o chamado.");
      setError(message);
      showToast({ tone: "danger", title: "Não foi possível abrir o chamado", message });
      await onRefresh();
    } finally {
      setCreatingTicket(false);
    }
  }

  if (termoOpen) {
    return <TermoAdesaoPage onBack={() => setTermoOpen(false)} selectedContract={selectedContract} />;
  }

  if (documentsOpen) {
    return (
      <DocumentsPage
        onBack={() => setDocumentsOpen(false)}
        onDone={onRefresh}
        selectedContract={selectedContract}
      />
    );
  }

  if (chatTicket) {
    return (
      <div className="cliente-attendance-page">
        <AttendanceStepper currentStep={3} />
        <div className="cliente-attendance-layout">
          <div className="cliente-attendance-main">
            <section className="cliente-attendance-flow-card">
              <div className="cliente-attendance-card-head">
                <span>ATENDIMENTO EM ANDAMENTO</span>
                <h3>{createdTicketView ? "Atendimento aberto" : "Você já possui um atendimento em andamento."}</h3>
                <p>{createdTicketView ? "Nossa equipe recebeu sua solicitação. O chat será aberto quando um atendente iniciar a conversa." : "Continue o acompanhamento com a equipe AcessaNet."}</p>
              </div>
              <InlineNotice
                tone={createdTicketView ? "success" : "warning"}
                title={createdTicketView ? `Protocolo #${chatTicket.protocol || chatTicket.id}` : `Chamado #${chatTicket.protocol || chatTicket.id}`}
                message={createdTicketView ? "Chamado criado com sucesso." : "Para evitar duplicidade, use o chamado já aberto."}
              />
            </section>
            <TicketPanel ticket={chatTicket} />
            <DocumentsEntry onOpen={() => setDocumentsOpen(true)} onOpenTermo={() => setTermoOpen(true)} />
            {/* Chat desativado temporariamente na abertura/acompanhamento de chamado (pedido do NOC, 2026-09-28) */}
          </div>
          <AttendanceSidebar
            latestTicket={latestTicket}
            loading={dataLoading}
            onRefresh={onRefresh}
            selectedCategoryId={selectedCategoryId || chatTicket.categoryId}
          />
        </div>
      </div>
    );
  }

  if (!connectionChecked) {
    return (
      <div className="cliente-attendance-page">
        <AttendanceStepper currentStep={1} />
        <div className="cliente-attendance-layout">
          <section className="cliente-attendance-flow-card">
            <div className="cliente-attendance-card-head">
              <span>VERIFICANDO CONEXÃO</span>
              <h3>Preparando seu atendimento</h3>
              <p>Consultando o status atual da sua conexão.</p>
            </div>
            <LoadingInline label="Verificando conexão" />
          </section>
          <AttendanceSidebar
            latestTicket={latestTicket}
            loading={dataLoading}
            onRefresh={onRefresh}
            selectedCategoryId={selectedCategoryId}
          />
        </div>
      </div>
    );
  }

  if (isOfflineConnection(connection, selectedContract) && !diagnosis) {
    return (
      <div className="cliente-attendance-page">
        <AttendanceStepper currentStep={1} />
        <div className="cliente-attendance-layout">
          <section className="cliente-attendance-flow-card">
            <div className="cliente-attendance-card-head">
              <span>DIAGNÓSTICO AUTOMÁTICO</span>
              <h3>Cliente sem conexão</h3>
              <p>Detectamos que você está sem internet. Consegue me descrever o que está acontecendo?</p>
            </div>
            {error ? <InlineNotice tone="danger" title="Atendimento" message={error} /> : null}
            <OfflineAttendanceStep loading={loading} onSubmit={handleOfflineDetails} />
          </section>
          <AttendanceSidebar
            latestTicket={latestTicket}
            loading={dataLoading}
            onRefresh={onRefresh}
            selectedCategoryId="no_internet"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="cliente-attendance-page">
      <AttendanceStepper currentStep={currentStep} />
      <div className="cliente-attendance-layout">
        <section className="cliente-attendance-flow-card">
          <div className="cliente-attendance-card-head">
            <span>PASSO {currentStep} DE 3</span>
            <h3>{attendanceStepTitle(currentStep, diagnosis)}</h3>
            <p>{attendanceStepDescription(currentStep, diagnosis)}</p>
          </div>

          {error ? <InlineNotice tone="danger" title="Atendimento" message={error} /> : null}

          {currentStep === 1 ? (
            <IssueSelectionStep
              categories={orderedCategories}
              financialCategories={financialCategories}
              loading={dataLoading}
              onOpenDocuments={() => setDocumentsOpen(true)}
              onOpenTermo={() => setTermoOpen(true)}
              onSelect={(categoryId) => void handleSelectCategory(categoryId)}
              selectedCategoryId={selectedCategoryId}
              selectedContract={selectedContract}
            />
          ) : null}

          {currentStep === 2 ? (
            <AttendanceDetailsStep
              diagnosis={diagnosis}
              loading={loading}
              onAnswer={(value) => void handleQuestionAnswer(value)}
              onBack={resetAttendanceFlow}
              selectedCategory={selectedCategory}
              selectedContract={selectedContract}
              onTicketOpened={onRefresh}
              textAnswer={textAnswer}
              onTextAnswerChange={setTextAnswer}
            />
          ) : null}

          {currentStep === 3 ? (
            <AttendanceReviewStep
              answerTrail={answerTrail}
              creatingTicket={creatingTicket}
              diagnosis={diagnosis}
              onBack={resetAttendanceFlow}
              contactPhone={contactPhone}
              preferredPeriod={preferredPeriod}
              onPreferredPeriodChange={(value) => {
                setPreferredPeriod(value);
                setFieldErrors((current) => ({ ...current, period: undefined }));
              }}
              observation={observation}
              onObservationChange={setObservation}
              locationDraft={locationDraft}
              onLocationDraftChange={setLocationDraft}
              fieldErrors={fieldErrors}
              onContactPhoneChange={(value) => {
                setContactPhone(formatBrazilianPhone(value));
                setFieldErrors((current) => ({ ...current, phone: undefined }));
              }}
              onCreateTicket={handleCreateTicket}
              selectedCategory={selectedCategory}
              selectedContract={selectedContract}
            />
          ) : null}
        </section>

        <AttendanceSidebar
          latestTicket={latestTicket}
          loading={dataLoading}
          onRefresh={onRefresh}
          selectedCategoryId={selectedCategoryId}
        />
      </div>
    </div>
  );
}

const DOCUMENT_MAX_FILES = 5;
/** Mesmos limites do servidor (documentsService.ts). */
const DOCUMENT_MAX_FILE_BYTES = 8 * 1024 * 1024;
const DOCUMENT_ACCEPT = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";
const DOCUMENT_EXTENSIONS = ["pdf", "jpg", "jpeg", "png"];

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function DocumentsEntry({ onOpen, onOpenTermo }) {
  return (
    <section className="cliente-issue-section" aria-labelledby="cliente-documentos-title">
      <div className="cliente-issue-section-head">
        <h4 id="cliente-documentos-title">Documentos</h4>
        <p>Envie documentos para a nossa equipe, como RG, comprovante de residência ou contrato assinado.</p>
      </div>
      <div className="cliente-issue-grid">
        <button className="cliente-issue-card tone-blue" type="button" onClick={onOpen}>
          <span className="cliente-issue-icon">
            <Paperclip size={20} />
          </span>
          <span className="cliente-issue-copy">
            <strong>Anexar documentos</strong>
            <small>Envie PDF, JPG ou PNG pelo celular ou computador.</small>
          </span>
          <ChevronRight size={18} className="cliente-issue-chevron" />
        </button>
        {onOpenTermo ? (
          <button className="cliente-issue-card tone-blue" type="button" onClick={onOpenTermo}>
            <span className="cliente-issue-icon">
              <FileText size={20} />
            </span>
            <span className="cliente-issue-copy">
              <strong>Termo de adesão</strong>
              <small>Leia e aceite o termo do seu contrato.</small>
            </span>
            <ChevronRight size={18} className="cliente-issue-chevron" />
          </button>
        ) : null}
      </div>
    </section>
  );
}

/** Aceite desligado até confirmarmos qual termo o SGP devolve e se ele informa quem já aceitou (sem isso, todo cliente antigo veria "aceitar"). */
const TERMO_ACEITE_ENABLED = false;

function TermoAdesaoPage({ onBack, selectedContract }) {
  const [state, setState] = useState({ loading: true, error: "", termo: null });
  const [agree, setAgree] = useState(false);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  // Termo de adesão já assinado (assinatura eletrônica do SGP), se existir: PDF com a assinatura e os documentos.
  const [signed, setSigned] = useState(null);
  const [sigLoading, setSigLoading] = useState(true);
  const contractId = selectedContract?.id;
  // O SGP nem sempre diz se o termo já foi aceito: guardamos neste aparelho a data do último aceite feito por aqui.
  const localKey = `acessanet.termo.aceito.${contractId}`;
  const [localAcceptedAt, setLocalAcceptedAt] = useState(() => {
    try { return window.localStorage.getItem(localKey) || ""; } catch { return ""; }
  });

  useEffect(() => {
    if (!contractId) return undefined;
    const controller = new AbortController();
    setState({ loading: true, error: "", termo: null });
    getTermoAdesao(contractId, controller.signal)
      .then((termo) => setState({ loading: false, error: "", termo }))
      .catch((caught) => {
        if (controller.signal.aborted) return;
        setState({ loading: false, error: resolveErrorMessage(caught, "Não foi possível carregar o termo agora."), termo: null });
      });
    return () => controller.abort();
  }, [contractId]);

  useEffect(() => {
    if (!contractId) return undefined;
    const controller = new AbortController();
    setSigned(null);
    setSigLoading(true);
    listContractSignatures(contractId, controller.signal)
      .then((result) => {
        const found = (result?.signatures || []).find(
          (item) => /ades[aã]o/i.test(item.title || "") && ["signed", "awaiting_validation", "finished", "pending"].includes(item.status)
        );
        if (!controller.signal.aborted) setSigned(found || null);
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setSigLoading(false);
      });
    return () => controller.abort();
  }, [contractId]);

  async function handleAccept() {
    if (!agree || sending) return;
    setSending(true);
    try {
      const result = await acceptTermoAdesao(contractId);
      try { window.localStorage.setItem(localKey, result?.acceptedAt || new Date().toISOString()); } catch { /* sem armazenamento: só não lembra */ }
      setLocalAcceptedAt(result?.acceptedAt || new Date().toISOString());
      setDone(true);
      showToast({ tone: "success", title: "Termo aceito", message: "Seu aceite foi registrado." });
    } catch (caught) {
      const message = resolveErrorMessage(caught, "Não foi possível registrar o aceite.");
      setState((current) => ({ ...current, error: message }));
      showToast({ tone: "danger", title: "Não foi possível aceitar", message });
    } finally {
      setSending(false);
    }
  }

  const { loading, error, termo } = state;
  const alreadyAccepted = done || termo?.accepted === true || Boolean(signed);
  const localDate = localAcceptedAt ? new Date(localAcceptedAt).toLocaleString("pt-BR") : "";

  return (
    <div className="cliente-attendance-page">
      <section className="cliente-attendance-flow-card">
        <div className="cliente-attendance-card-head">
          <span>CONTRATO {contractId}</span>
          <h3>Termo de adesão</h3>
          <p>{TERMO_ACEITE_ENABLED ? "Leia o termo com atenção. Ao aceitar, seu aceite fica registrado no seu contrato." : "Veja o termo de adesão assinado do seu contrato."}</p>
        </div>

        {signed ? (
          <div className="cliente-termo-assinado">
            {signed.status === "pending" ? (
              <InlineNotice tone="info" title="Termo de adesão" message="Seu termo de adesão foi enviado para assinatura e ainda aguarda a sua assinatura." />
            ) : signed.documentUrl ? (
              <InlineNotice
                tone="success"
                title="Termo de adesão assinado"
                message={signed.signedAt ? `Assinado em ${signed.signedAt.split("-").reverse().join("/")}.` : "Seu termo de adesão está assinado."}
              />
            ) : (
              <InlineNotice
                tone="info"
                title="Termo de adesão assinado"
                message={`${signed.signedAt ? `Assinado em ${signed.signedAt.split("-").reverse().join("/")}. ` : ""}O documento assinado fica disponível depois da validação pela nossa equipe.`}
              />
            )}
            {signed.documentUrl || signed.originalUrl ? (
              <div className="cliente-attendance-actions">
                <a
                  className="cliente-primary-action"
                  href={signed.documentUrl || signed.originalUrl}
                  rel="noopener noreferrer"
                  target="_blank"
                  onClick={() => void logSignatureEvent(contractId, signed.id, "document_view").catch(() => {})}
                >
                  <FileText size={18} />
                  {signed.documentUrl ? "Ver termo assinado (PDF)" : "Ver documento original (PDF)"}
                </a>
              </div>
            ) : null}
          </div>
        ) : null}
        {error && !signed ? <InlineNotice tone="danger" title="Termo de adesão" message={error} /> : null}
        {loading ? (
          <p><Loader2 size={16} className="cliente-spin" /> Carregando o termo...</p>
        ) : null}
        {!loading && !error && !signed && !sigLoading && (!TERMO_ACEITE_ENABLED || !termo?.available) ? (
          <InlineNotice
            tone="info"
            title="Termo de adesão"
            message="Não encontramos um termo de adesão digital para este contrato. Se você precisa de uma cópia, fale com a nossa equipe pelo Atendimento."
          />
        ) : null}
        {TERMO_ACEITE_ENABLED && termo?.available && !signed ? (
          <div
            className="cliente-termo-texto"
            role="region"
            aria-label="Texto do termo de adesão"
            tabIndex={0}
          >
            {termo.text}
          </div>
        ) : null}
        {alreadyAccepted && !signed ? (
          <InlineNotice
            tone="success"
            title="Termo aceito"
            message={termo?.acceptedAt && !done ? `Aceito em ${termo.acceptedAt}.` : "Seu aceite foi registrado. Obrigado!"}
          />
        ) : null}
        {TERMO_ACEITE_ENABLED && !alreadyAccepted && termo?.available && localDate ? (
          <InlineNotice tone="info" title="Aceite anterior" message={`Você já aceitou este termo por este aparelho em ${localDate}.`} />
        ) : null}
        {TERMO_ACEITE_ENABLED && termo?.available && !alreadyAccepted ? (
          <label className="cliente-termo-concordo">
            <input type="checkbox" checked={agree} disabled={sending} onChange={(event) => setAgree(event.target.checked)} />
            <span>Li o termo de adesão e concordo com o seu conteúdo.</span>
          </label>
        ) : null}

        <div className="cliente-attendance-actions">
          <button className="cliente-soft-action" disabled={sending} type="button" onClick={onBack}>
            <ArrowLeft size={18} />
            Voltar
          </button>
          {TERMO_ACEITE_ENABLED && termo?.available && !alreadyAccepted ? (
            <button className="cliente-primary-action" disabled={!agree || sending} type="button" onClick={() => void handleAccept()}>
              {sending ? <Loader2 size={18} className="cliente-spin" /> : <Check size={18} />}
              {sending ? "Registrando..." : "Aceitar termo"}
            </button>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function DocumentsPage({ onBack, onDone, selectedContract }) {
  const [files, setFiles] = useState([]);
  const [description, setDescription] = useState("");
  const [phone, setPhone] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  // O que falta preencher, por campo: { files?: texto, phone?: texto }. Mostrado em vermelho.
  const [fieldErrors, setFieldErrors] = useState({});

  function handlePick(event) {
    const picked = Array.from(event.target.files || []);
    event.target.value = "";
    const accepted = [];
    let message = "";

    for (const file of picked) {
      const extension = file.name.split(".").pop()?.toLowerCase() || "";
      if (!DOCUMENT_EXTENSIONS.includes(extension)) {
        message = "Envie apenas arquivos PDF, JPG ou PNG.";
      } else if (file.size > DOCUMENT_MAX_FILE_BYTES) {
        message = `O arquivo "${file.name}" passa de 8 MB.`;
      } else if (file.size === 0) {
        message = `O arquivo "${file.name}" está vazio.`;
      } else {
        accepted.push(file);
      }
    }

    const next = [...files, ...accepted];
    if (next.length > DOCUMENT_MAX_FILES) {
      message = `Envie até ${DOCUMENT_MAX_FILES} arquivos por vez.`;
    }
    setFiles(next.slice(0, DOCUMENT_MAX_FILES));
    setError(message);
    if (next.length > 0) setFieldErrors((current) => ({ ...current, files: undefined }));
  }

  async function handleSubmit() {
    if (!selectedContract?.id || sending) return;
    const missing = {};
    if (!files.length) missing.files = "Escolha ao menos um arquivo (PDF, JPG ou PNG).";
    if (!isValidBrazilianPhone(phone)) {
      missing.phone = phone.trim()
        ? "Telefone inválido. Informe o DDD e o número, por exemplo (11) 99999-9999."
        : "Informe um telefone ou celular para contato.";
    }
    setFieldErrors(missing);
    if (Object.keys(missing).length > 0) {
      setError("");
      window.requestAnimationFrame(() => {
        const target = document.getElementById(missing.files ? "cliente-documents-files" : "cliente-documents-phone");
        target?.scrollIntoView({ behavior: "smooth", block: "center" });
        target?.focus({ preventScroll: true });
      });
      return;
    }

    setSending(true);
    setError("");
    try {
      const encoded = await Promise.all(
        files.map(async (file) => ({ name: file.name, contentBase64: await readFileAsBase64(file) }))
      );
      const response = await clienteRequest("/v1/support/documents", {
        method: "POST",
        body: {
          contractId: selectedContract.id,
          contactPhone: phone,
          ...(description.trim() ? { description: description.trim() } : {}),
          files: encoded
        }
      });
      setResult(response);
      setFiles([]);
      setDescription("");
      setFieldErrors({});
      const partial = response?.failed?.length > 0;
      showToast({
        tone: partial ? "danger" : "success",
        title: partial ? "Chamado aberto, mas faltou enviar arquivo" : "Documentos enviados com sucesso!",
        message: partial
          ? `Protocolo #${response.protocol}. Não enviamos: ${response.failed.join(", ")}. Envie esses arquivos de novo.`
          : `Protocolo #${response.protocol}. Nossa equipe recebeu seus documentos.`
      });
      await onDone?.();
    } catch (caughtError) {
      const message = resolveErrorMessage(caughtError, "Não foi possível enviar os documentos.");
      setError(message);
      showToast({ tone: "danger", title: "Não foi possível enviar os documentos", message });
    } finally {
      setSending(false);
    }
  }

  if (result) {
    const partial = result.failed?.length > 0;
    return (
      <div className="cliente-attendance-page">
        <section className="cliente-attendance-flow-card">
          <div className="cliente-attendance-card-head">
            <span>DOCUMENTOS</span>
            <h3>{partial ? "Envio parcial" : "Documentos enviados"}</h3>
            <p>Nossa equipe recebeu seu chamado e vai analisar os arquivos.</p>
          </div>
          <InlineNotice
            tone={partial ? "warning" : "success"}
            title={`Protocolo #${result.protocol}`}
            message={
              partial
                ? `Não conseguimos enviar: ${result.failed.join(", ")}. Abra "Anexar documentos" de novo para reenviar só esses arquivos.`
                : `${result.sent} ${result.sent === 1 ? "arquivo enviado" : "arquivos enviados"} com sucesso.`
            }
          />
          <div className="cliente-attendance-actions">
            <button className="cliente-primary-action" type="button" onClick={onBack}>
              <Check size={18} />
              Concluir
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="cliente-attendance-page">
      <section className="cliente-attendance-flow-card">
        <div className="cliente-attendance-card-head">
          <span>DOCUMENTOS</span>
          <h3>Anexar documentos</h3>
          <p>Envie até {DOCUMENT_MAX_FILES} arquivos (PDF, JPG ou PNG, de até 8 MB cada) para o contrato {selectedContract?.id}.</p>
        </div>

        {error ? <InlineNotice tone="danger" title="Documentos" message={error} /> : null}

        {fieldErrors.files || fieldErrors.phone ? (
          <div className="cliente-errors-summary" role="alert">
            <strong>Falta preencher para enviar:</strong>
            <ul>
              {fieldErrors.files ? <li>Arquivos</li> : null}
              {fieldErrors.phone ? <li>Telefone/Celular para contato</li> : null}
            </ul>
          </div>
        ) : null}

        <div className="cliente-attendance-text-form">
          <label htmlFor="cliente-documents-files">Arquivos <span className="cliente-required">(obrigatório)</span></label>
          <input
            aria-invalid={fieldErrors.files ? true : undefined}
            accept={DOCUMENT_ACCEPT}
            disabled={sending || files.length >= DOCUMENT_MAX_FILES}
            id="cliente-documents-files"
            multiple
            type="file"
            onChange={handlePick}
          />
          {fieldErrors.files ? <p className="cliente-field-error">{fieldErrors.files}</p> : null}
          {files.length ? (
            <ul className="cliente-review-list">
              {files.map((file, index) => (
                <li className="cliente-review-item" key={`${file.name}-${index}`}>
                  <span>
                    <FileText size={16} /> {file.name}
                  </span>
                  <span>
                    {formatFileSize(file.size)}{" "}
                    <button
                      aria-label={`Remover ${file.name}`}
                      className="cliente-soft-action"
                      disabled={sending}
                      type="button"
                      onClick={() => setFiles((current) => current.filter((_, position) => position !== index))}
                    >
                      <X size={14} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div className="cliente-attendance-text-form">
          <label htmlFor="cliente-documents-description">Observação (opcional)</label>
          <textarea
            className="cliente-offline-description"
            id="cliente-documents-description"
            maxLength={500}
            placeholder="Ex.: RG e comprovante de residência para atualizar o cadastro."
            rows={3}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>

        <div className="cliente-attendance-text-form cliente-contact-phone-field">
          <label htmlFor="cliente-documents-phone">Telefone/Celular para contato <span className="cliente-required">(obrigatório)</span></label>
          <input
            aria-describedby={fieldErrors.phone ? "cliente-documents-phone-error" : undefined}
            aria-invalid={fieldErrors.phone ? true : phone ? !isValidBrazilianPhone(phone) : undefined}
            autoComplete="tel"
            id="cliente-documents-phone"
            inputMode="tel"
            maxLength={16}
            placeholder="(11) 99999-9999"
            type="tel"
            value={phone}
            onChange={(event) => {
              setPhone(formatBrazilianPhone(event.target.value));
              setFieldErrors((current) => ({ ...current, phone: undefined }));
            }}
          />
          {fieldErrors.phone ? (
            <p className="cliente-field-error" id="cliente-documents-phone-error">{fieldErrors.phone}</p>
          ) : phone && !isValidBrazilianPhone(phone) ? (
            <small>Informe DDD e telefone ou celular.</small>
          ) : null}
        </div>

        <div className="cliente-attendance-actions">
          <button className="cliente-soft-action" disabled={sending} type="button" onClick={onBack}>
            <ArrowLeft size={18} />
            Voltar
          </button>
          <button
            className="cliente-primary-action"
            disabled={sending}
            type="button"
            onClick={() => void handleSubmit()}
          >
            {sending ? <Loader2 size={18} className="cliente-spin" /> : <Send size={18} />}
            {sending ? "Enviando..." : "Enviar documentos"}
          </button>
        </div>
      </section>
    </div>
  );
}

function OfflineAttendanceStep({ loading, onSubmit }) {
  const [optionId, setOptionId] = useState("");
  const [description, setDescription] = useState("");

  return (
    <div className="cliente-attendance-step-panel">
      <div className="cliente-attendance-question">
        <label>O que você observa no modem ou ONU?</label>
        <div className="cliente-answer-options">
          {offlineDiagnosticOptions.map((option) => (
            <button
              aria-pressed={option.id === optionId}
              className={`cliente-answer-card ${option.id === optionId ? "is-selected" : ""}`}
              key={option.id}
              type="button"
              disabled={loading}
              onClick={() => setOptionId(option.id)}
            >
              <span>{option.label}</span>
              {option.id === optionId ? <Check size={17} /> : <ChevronRight size={17} />}
            </button>
          ))}
        </div>
      </div>

      {optionId ? (
        <div className="cliente-attendance-question">
          <label htmlFor="cliente-offline-description">Conte mais detalhes do que está acontecendo</label>
          <textarea
            className="cliente-offline-description"
            id="cliente-offline-description"
            rows={5}
            maxLength={500}
            placeholder="Descreva o que aconteceu antes de ficar sem internet..."
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
          <div className="cliente-attendance-actions">
            <button
              className="cliente-primary-action"
              type="button"
              disabled={!description.trim() || loading}
              onClick={() => onSubmit(optionId, description)}
            >
              {loading ? <Loader2 size={18} className="cliente-spin" /> : <ChevronRight size={18} />}
              Continuar
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AttendanceStepper({ currentStep }) {
  const steps = [
    ["Escolha o problema", "O que está acontecendo?"],
    ["Detalhes", "Nos conte mais sobre o caso"],
    ["Abrir atendimento", "Revise e envie"]
  ];

  return (
    <nav className="cliente-attendance-stepper" aria-label="Etapas do atendimento">
      {steps.map(([title, description], index) => {
        const step = index + 1;
        const isActive = step === currentStep;
        const isDone = step < currentStep;

        return (
          <div
            className={`cliente-attendance-step ${isActive ? "is-active" : ""} ${isDone ? "is-done" : ""}`}
            key={title}
            aria-current={isActive ? "step" : undefined}
          >
            <span className="cliente-attendance-step-number">
              {isDone ? <Check size={15} /> : step}
            </span>
            <div>
              <strong>{title}</strong>
              <small>{description}</small>
            </div>
          </div>
        );
      })}
    </nav>
  );
}

function IssueSelectionStep({ categories, financialCategories, loading, onOpenDocuments, onOpenTermo, onSelect, selectedCategoryId, selectedContract }) {
  if (loading && !categories.length) {
    return (
      <div className="cliente-issue-grid" aria-label="Carregando opções de atendimento">
        {Array.from({ length: 6 }).map((_, index) => (
          <div className="cliente-issue-card is-skeleton" key={index} />
        ))}
      </div>
    );
  }

  if (!categories.length) {
    return (
      <InlineNotice
        tone="warning"
        title="Categorias indisponíveis"
        message="Não foi possível carregar as opções de atendimento agora. Tente atualizar a página."
      />
    );
  }

  return (
    <div className="cliente-issue-stack">
      <div className="cliente-issue-grid">
        {categories.map((category) => (
          <IssueCard
            category={category}
            key={category.id}
            onSelect={onSelect}
            selected={category.id === selectedCategoryId}
          />
        ))}
      </div>

      <section className="cliente-issue-section" aria-labelledby="cliente-financeiro-title">
        <div className="cliente-issue-section-head">
          <h4 id="cliente-financeiro-title">Financeiro</h4>
          <p>Assuntos relacionados a boleto e cobranças.</p>
        </div>
        <div className="cliente-issue-grid">
          {financialCategories.map((category) => (
            <IssueCard
              category={category}
              key={category.id}
              onSelect={onSelect}
              selected={category.id === selectedCategoryId}
              whatsappHref={getFinancialAttendanceWhatsappUrl(category.id, selectedContract)}
            />
          ))}
        </div>
      </section>

      <DocumentsEntry onOpen={onOpenDocuments} onOpenTermo={onOpenTermo} />
    </div>
  );
}

function IssueCard({ category, onSelect, selected, whatsappHref }) {
  const meta = issueMeta(category);
  const Icon = meta.icon;
  const content = (
    <>
      <span className="cliente-issue-icon">
        <Icon size={20} />
      </span>
      <span className="cliente-issue-copy">
        <strong>{category.title}</strong>
        <small>{category.description}</small>
      </span>
      {whatsappHref ? (
        <MessageCircle size={18} className="cliente-issue-chevron" />
      ) : selected ? (
        <CheckCircle2 size={18} className="cliente-issue-check" />
      ) : (
        <ChevronRight size={18} className="cliente-issue-chevron" />
      )}
    </>
  );

  if (whatsappHref) {
    return (
      <a
        className={`cliente-issue-card tone-${meta.tone}`}
        href={whatsappHref}
        rel="noopener noreferrer"
        target="_blank"
      >
        {content}
      </a>
    );
  }

  return (
    <button
      className={`cliente-issue-card tone-${meta.tone} ${selected ? "is-selected" : ""}`}
      type="button"
      onClick={() => onSelect(category.id)}
      aria-pressed={selected}
    >
      {content}
    </button>
  );
}

/** Mesma regra do backend (src/diagnosis/engine.ts validateRouterPassword) -- nunca deixar divergir, o backend continua sendo a fonte de verdade. */
function validateRouterPasswordClientSide(value) {
  if (!value) return "";
  if (value.length < 8) return "A senha precisa ter pelo menos 8 caracteres.";
  if (value.length > 63) return "A senha pode ter no máximo 63 caracteres.";
  if (!/[A-Z]/.test(value)) return "A senha precisa ter pelo menos uma letra maiúscula.";
  if (!/[0-9]/.test(value)) return "A senha precisa ter pelo menos um número.";
  if (!/[^A-Za-z0-9]/.test(value)) return "A senha precisa ter pelo menos um caractere especial.";
  return "";
}

const routerPasswordRules = [
  { id: "length", label: "Pelo menos 8 caracteres", test: (value) => value.length >= 8 },
  { id: "uppercase", label: "Uma letra maiúscula", test: (value) => /[A-Z]/.test(value) },
  { id: "number", label: "Um número", test: (value) => /[0-9]/.test(value) },
  { id: "special", label: "Um caractere especial", test: (value) => /[^A-Za-z0-9]/.test(value) }
];

/** Mostra os 4 criterios de uma vez (nao um erro por vez): evita o cliente achar que cada regra exige caracteres A MAIS depois dos 8. */
function RouterPasswordRequirements({ value }) {
  return (
    <ul className="cliente-password-requirements">
      {routerPasswordRules.map((rule) => {
        const met = rule.test(value);
        return (
          <li key={rule.id} className={met ? "is-met" : "is-pending"}>
            {met ? <Check size={14} /> : <X size={14} />}
            {rule.label}
          </li>
        );
      })}
    </ul>
  );
}

function AttendanceDetailsStep({ diagnosis, loading, onAnswer, onBack, onTextAnswerChange, onTicketOpened, selectedCategory, selectedContract, textAnswer }) {
  const question = diagnosis?.question;
  const isRouterPassword = question?.id === "router_password_new";
  const routerPasswordError = isRouterPassword ? validateRouterPasswordClientSide(textAnswer) : "";

  // "Troca de senha/nome do roteador": primeiro a Central tenta trocar sozinha (mesma funcao da aba Internet); se nao der,
  // ela memoriza os dados e abre o chamado. Se a troca automatica nao serve (modelo, piloto, servico fora), segue o pedido normal.
  const wantsAuto = selectedCategory?.id === "router_password";
  const [manual, setManual] = useState(false);
  const [autoAvailable, setAutoAvailable] = useState(null);
  useEffect(() => {
    if (!wantsAuto || !selectedContract?.id) {
      setAutoAvailable(false);
      return undefined;
    }
    const controller = new AbortController();
    getWifiAvailability(selectedContract.id, controller.signal)
      .then((r) => setAutoAvailable(r?.available === true && r?.agentOnline === true))
      .catch(() => setAutoAvailable(false));
    return () => controller.abort();
  }, [wantsAuto, selectedContract?.id]);
  const autoMode = !wantsAuto || manual ? "manual" : autoAvailable === null ? "checking" : autoAvailable ? "auto" : "manual";

  return (
    <div className="cliente-attendance-step-panel">
      <SelectedIssueSummary category={selectedCategory} />
      {autoMode === "checking" ? <LoadingInline label="Verificando a troca automática" /> : null}
      {autoMode === "auto" ? (
        <>
          <WifiManagerCard contract={selectedContract} embedded onUnavailable={() => setManual(true)} onTicketOpened={onTicketOpened} />
          <div className="cliente-attendance-actions">
            <button className="cliente-soft-action" type="button" onClick={onBack}>
              <ArrowLeft size={17} />
              Voltar
            </button>
            <button className="cliente-soft-action" type="button" onClick={() => setManual(true)}>
              Prefiro pedir pelo atendimento
            </button>
          </div>
        </>
      ) : null}
      {autoMode !== "auto" && loading && !question ? <LoadingInline label="Preparando perguntas da triagem" /> : null}
      {autoMode === "manual" && diagnosis?.customerMessage ? (
        <InlineNotice tone="info" title="Triagem AcessaNet" message={diagnosis.customerMessage} />
      ) : null}

      {autoMode === "manual" && question ? (
        <div className="cliente-attendance-question">
          <label>{question.text || "Conte mais detalhes"}</label>
          {question.helperText ? <p>{question.helperText}</p> : null}

          {question.inputType === "text" || question.inputType === "password" ? (
            <div className="cliente-attendance-text-form">
              {question.inputType === "password" ? (
                <input
                  type="password"
                  value={textAnswer}
                  onChange={(event) => onTextAnswerChange(event.target.value)}
                />
              ) : (
                <textarea
                  rows={5}
                  placeholder="Conte um pouco mais sobre o que está acontecendo..."
                  value={textAnswer}
                  onChange={(event) => onTextAnswerChange(event.target.value)}
                />
              )}
              {isRouterPassword ? <RouterPasswordRequirements value={textAnswer} /> : null}
              <div className="cliente-attendance-actions">
                <button className="cliente-soft-action" type="button" onClick={onBack}>
                  <ArrowLeft size={17} />
                  Voltar
                </button>
                <button
                  className="cliente-primary-action"
                  type="button"
                  disabled={!textAnswer.trim() || loading || (isRouterPassword && Boolean(routerPasswordError))}
                  onClick={() => onAnswer(textAnswer.trim())}
                >
                  {loading ? <Loader2 size={18} className="cliente-spin" /> : <ChevronRight size={18} />}
                  Continuar
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="cliente-answer-options">
                {question.options?.map((option) => (
                  <button
                    className="cliente-answer-card"
                    key={option.id}
                    type="button"
                    disabled={loading}
                    onClick={() => onAnswer(option.value)}
                  >
                    <span>{option.label}</span>
                    <ChevronRight size={17} />
                  </button>
                ))}
              </div>
              <div className="cliente-attendance-actions">
                <button className="cliente-soft-action" type="button" onClick={onBack}>
                  <ArrowLeft size={17} />
                  Voltar
                </button>
                {loading ? <LoadingInline label="Atualizando triagem" /> : null}
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

const PREFERRED_PERIOD_OPTIONS = [
  { value: "MORNING", label: "Manhã", hint: "Até o meio-dia" },
  { value: "AFTERNOON", label: "Tarde", hint: "Depois do meio-dia" },
  { value: "EVENING", label: "Noite", hint: "Fim do dia" },
  { value: "FULL_DAY", label: "Integral", hint: "Qualquer horário" }
];

function AttendanceReviewStep({
  answerTrail,
  contactPhone,
  creatingTicket,
  diagnosis,
  onBack,
  onContactPhoneChange,
  onCreateTicket,
  onPreferredPeriodChange,
  observation,
  onObservationChange,
  locationDraft,
  onLocationDraftChange,
  fieldErrors = {},
  preferredPeriod,
  selectedCategory,
  selectedContract
}) {
  const address = selectedContract ? `${selectedContract.addressLine}, ${selectedContract.city} - ${selectedContract.state}` : undefined;
  const description = answerTrail.length ? (
    <ul className="cliente-review-answers">
      {answerTrail.map((item) => (
        <li key={item.id}>
          <span>{item.label}</span>
          {item.value}
        </li>
      ))}
    </ul>
  ) : diagnosis?.customerMessage || "Triagem concluída.";

  if (diagnosis?.state === "BLOCKED" || !diagnosis?.canOpenTicket) {
    return (
      <div className="cliente-attendance-step-panel">
        <SelectedIssueSummary category={selectedCategory} />
        <InlineNotice
          tone="warning"
          title="Chamado não aberto"
          message={diagnosis?.customerMessage || "A triagem não permitiu abrir um chamado agora."}
        />
        <div className="cliente-attendance-actions">
          <button className="cliente-soft-action" type="button" onClick={onBack}>
            <ArrowLeft size={17} />
            Voltar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="cliente-attendance-step-panel">
      <SelectedIssueSummary category={selectedCategory} />
      {diagnosis?.customerMessage ? (
        <InlineNotice tone="success" title="Triagem concluída" message={diagnosis.customerMessage} />
      ) : null}

      <div className="cliente-review-list">
        <ReviewItem label="Problema" value={selectedCategory?.title} />
        <ReviewItem label="Contrato" value={selectedContract?.id} />
        <ReviewItem label="Endereço" value={address} />
        <ReviewItem label="Descrição" value={description} />
      </div>

      {fieldErrors.phone || fieldErrors.period ? (
        <div className="cliente-errors-summary" role="alert">
          <strong>Falta preencher para abrir o atendimento:</strong>
          <ul>
            {fieldErrors.phone ? <li>Telefone/Celular para contato</li> : null}
            {fieldErrors.period ? <li>Horário preferencial de atendimento</li> : null}
          </ul>
        </div>
      ) : null}

      <div className="cliente-attendance-text-form cliente-contact-phone-field">
        <label htmlFor="cliente-contact-phone">Telefone/Celular para contato <span className="cliente-required">(obrigatório)</span></label>
        <input
          aria-describedby={fieldErrors.phone ? "cliente-contact-phone-error" : undefined}
          aria-invalid={fieldErrors.phone ? true : contactPhone ? !isValidBrazilianPhone(contactPhone) : undefined}
          autoComplete="tel"
          id="cliente-contact-phone"
          inputMode="tel"
          maxLength={16}
          placeholder="(11) 99999-9999"
          required
          type="tel"
          value={contactPhone}
          onChange={(event) => onContactPhoneChange(event.target.value)}
        />
        {fieldErrors.phone ? (
          <p className="cliente-field-error" id="cliente-contact-phone-error">{fieldErrors.phone}</p>
        ) : contactPhone && !isValidBrazilianPhone(contactPhone) ? (
          <small>Informe DDD e telefone ou celular.</small>
        ) : null}
      </div>

      {/* Troca de senha/nome do roteador nao tem visita: nao pede a localizacao da casa. */}
      {!isNativeApp() && selectedCategory?.id !== "router_password" ? (
        <LocationCaptureField value={locationDraft} onChange={onLocationDraftChange} disabled={creatingTicket} />
      ) : null}

      <fieldset className={`cliente-period-field ${fieldErrors.period ? "has-error" : ""}`} id="cliente-period-field" tabIndex={-1}>
        <legend>Horário preferencial de atendimento <span className="cliente-required">(obrigatório)</span></legend>
        <div className="cliente-period-options" role="radiogroup" aria-label="Horário preferencial de atendimento" aria-required="true">
          {PREFERRED_PERIOD_OPTIONS.map((option) => {
            const selected = preferredPeriod === option.value;
            return (
              <button
                aria-checked={selected}
                className={`cliente-period-option ${selected ? "is-selected" : ""}`}
                disabled={creatingTicket}
                key={option.value}
                role="radio"
                type="button"
                onClick={() => onPreferredPeriodChange(option.value)}
              >
                <strong>{option.label}</strong>
                <small>{option.hint}</small>
              </button>
            );
          })}
        </div>
        {fieldErrors.period ? <p className="cliente-field-error" role="alert">{fieldErrors.period}</p> : null}
        <small className="cliente-period-note">É uma preferência: a nossa equipe confirma a data e a hora da visita.</small>
      </fieldset>

      <div className="cliente-attendance-text-form cliente-observation-field">
        <label htmlFor="cliente-observation">
          Observação <span className="cliente-optional">(opcional)</span>
        </label>
        <textarea
          disabled={creatingTicket}
          id="cliente-observation"
          maxLength={OBSERVATION_MAX_LENGTH}
          placeholder="Ex.: não vou estar em casa hoje das 14h às 17h"
          rows={3}
          value={observation}
          onChange={(event) => onObservationChange(event.target.value)}
        />
        <small className="cliente-observation-count">
          {observation.length}/{OBSERVATION_MAX_LENGTH}
        </small>
      </div>

      <div className="cliente-attendance-actions">
        <button className="cliente-soft-action" type="button" onClick={onBack} disabled={creatingTicket}>
          <ArrowLeft size={17} />
          Voltar
        </button>
        <button
          className="cliente-primary-action"
          type="button"
          onClick={onCreateTicket}
          disabled={creatingTicket}
        >
          {creatingTicket ? <Loader2 size={18} className="cliente-spin" /> : <MessageCircle size={18} />}
          {creatingTicket ? "Abrindo atendimento..." : "Abrir atendimento"}
        </button>
      </div>
    </div>
  );
}

function SelectedIssueSummary({ category }) {
  if (!category) return null;
  const meta = issueMeta(category);
  const Icon = meta.icon;

  return (
    <div className={`cliente-selected-issue tone-${meta.tone}`}>
      <span className="cliente-issue-icon">
        <Icon size={19} />
      </span>
      <div>
        <small>Problema selecionado</small>
        <strong>{category.title}</strong>
      </div>
    </div>
  );
}

function ReviewItem({ label, value }) {
  return (
    <div className="cliente-review-item">
      <span>{label}</span>
      {typeof value === "object" && value ? value : <strong>{value || "Não informado"}</strong>}
    </div>
  );
}

function AttendanceSidebar({ latestTicket, loading, onRefresh, selectedCategoryId }) {
  return (
    <aside className="cliente-attendance-sidebar" aria-label="Ajuda e histórico">
      <RatingPrompt />
      <LatestTicketCard latestTicket={latestTicket} loading={loading} onRefresh={onRefresh} />
      <QuickTipCard selectedCategoryId={selectedCategoryId} />
    </aside>
  );
}

function LatestTicketCard({ latestTicket, loading, onRefresh }) {
  const ticket = normalizeTicketVisit(latestTicket);
  const tone = ticketStatusTone(ticket?.status, ticket?.statusInterno);

  return (
    <section className="cliente-attendance-side-card">
      <div className="cliente-side-card-head">
        <h3>Último chamado</h3>
        <Link to="/cliente/chamados">Ver todos <ArrowRight size={15} /></Link>
      </div>

      {loading && !ticket ? (
        <div className="cliente-side-skeleton" aria-label="Carregando último chamado" />
      ) : ticket ? (
        <div className="cliente-latest-ticket">
          <div className="cliente-latest-ticket-meta">
            <span className={`cliente-ticket-badge tone-${tone}`}>{ticketStatusLabel(ticket.status, ticket.statusInterno)}</span>
            <small>{formatTicketOpenedAt(ticket.createdAt || ticket.updatedAt) || "Data não informada"}</small>
          </div>
          <strong>#{ticket.protocol || ticket.id}</strong>
          <h4>{ticket.title || "Atendimento"}</h4>
          {isTicketFinished(ticket) ? null : <AppointmentNotice appointment={ticket.appointment} compact />}
          <p>{latestTicketDescription(ticket)}</p>
        </div>
      ) : (
        <div className="cliente-empty-ticket">
          <p>Nenhum atendimento anterior.</p>
          <button className="cliente-soft-action" type="button" onClick={onRefresh}>
            <RefreshCw size={16} />
            Atualizar
          </button>
        </div>
      )}
    </section>
  );
}

function QuickTipCard({ selectedCategoryId }) {
  const meta = issueMeta({ id: selectedCategoryId });

  return (
    <section className="cliente-attendance-side-card">
      <div className="cliente-tip-head">
        <span>
          <Lightbulb size={18} />
        </span>
        <h3>Dica rápida</h3>
      </div>
      <p>{meta.tip || "Escolha o problema para ver uma dica rápida antes de abrir o atendimento."}</p>
    </section>
  );
}

function CustomerChat({ contractId, onClosed, ticket = {} }) {
  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [chatToken, setChatToken] = useState("");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [waitingForAgent, setWaitingForAgent] = useState(false);
  const [notice, setNotice] = useState("");

  const loadMessages = useCallback(async (token, conversationId) => {
    const payload = await chatRequest(`/api/customer/chat/conversations/${conversationId}/messages`, token);
    setMessages((current) => mergeChatMessages(current, extractMessageArray(payload).map((item) => normalizeChatMessage(item, conversationId))));
    if (payload?.conversation?.status === "closed") {
      setConversation(normalizeConversation(payload.conversation, ticket));
      setNotice("Este atendimento foi encerrado.");
      onClosed?.();
    }
  }, [onClosed, ticket]);

  const loadConversation = useCallback(async (silent = false) => {
    if (!contractId) {
      return;
    }

    if (!silent) {
      setLoading(true);
      setError("");
    }

    try {
      const token = await getChatToken(contractId, ticket?.id);
      setChatToken(token);
      const payload = await chatRequest("/api/customer/chat/conversations/active", token);
      const nextConversation = normalizeConversation(payload?.conversation || payload, ticket);

      setConversation(nextConversation);
      setWaitingForAgent(false);
      setError("");
      if (silent) {
        setNotice("Um atendente iniciou uma conversa com você.");
      }
      await loadMessages(token, nextConversation.id);
    } catch (caughtError) {
      if (caughtError instanceof ClienteApiError && caughtError.status === 404) {
        setConversation(null);
        setMessages([]);
        setWaitingForAgent(true);
        setError("");
      } else {
        setError(resolveErrorMessage(caughtError, "Não foi possível abrir a conversa."));
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [contractId, loadMessages, ticket]);

  useEffect(() => {
    void loadConversation();
  }, [loadConversation]);

  useEffect(() => {
    if (!chatToken || conversation?.id) {
      return undefined;
    }

    const timer = window.setInterval(() => {
      void loadConversation(true);
    }, 4500);

    return () => window.clearInterval(timer);
  }, [chatToken, conversation?.id, loadConversation]);

  useEffect(() => {
    if (!chatToken || !conversation?.id) {
      return undefined;
    }

    const timer = window.setInterval(() => {
      void loadMessages(chatToken, conversation.id).catch(() => undefined);
    }, 4500);

    return () => window.clearInterval(timer);
  }, [chatToken, conversation?.id, loadMessages]);

  async function handleSend(event) {
    event.preventDefault();
    const body = input.trim();
    if (!body || !chatToken || !conversation?.id || sending) {
      return;
    }

    const clientMessageId = createClientMessageId();
    setInput("");
    setSending(true);
    setMessages((current) =>
      mergeChatMessages(current, [
        {
          id: clientMessageId,
          clientMessageId,
          conversationId: conversation.id,
          role: "customer",
          authorName: "Você",
          body,
          createdAt: new Date().toISOString(),
          pending: true
        }
      ])
    );

    try {
      const payload = await chatRequest(`/api/customer/chat/conversations/${conversation.id}/messages`, chatToken, {
        method: "POST",
        body: {
          message: body,
          clientMessageId
        }
      });
      setMessages((current) => mergeChatMessages(current, [normalizeChatMessage(payload?.message || payload, conversation.id)]));
      await loadMessages(chatToken, conversation.id);
    } catch (caughtError) {
      setError(resolveErrorMessage(caughtError, "Não foi possível enviar a mensagem."));
      setMessages((current) =>
        current.map((message) =>
          message.clientMessageId === clientMessageId ? { ...message, failed: true, pending: false } : message
        )
      );
    } finally {
      setSending(false);
    }
  }

  if (loading) {
    return (
      <section className="cliente-panel cliente-chat-panel">
        <LoadingInline label="Abrindo atendimento" />
      </section>
    );
  }

  // Enquanto a AcessaNet nao abre o atendimento, o cliente nao ve nada (nem "aguardando"): o chat aparece sozinho quando abrir.
  if (waitingForAgent && !conversation) {
    return null;
  }

  if (conversation?.status === "closed") {
    return (
      <section className="cliente-panel cliente-chat-panel">
        <InlineNotice tone="success" title="Atendimento realizado com sucesso!" />
      </section>
    );
  }

  return (
    <section className="cliente-panel cliente-chat-panel">
      <div className="cliente-chat-head">
        <div>
          <span>Chat AcessaNet</span>
          <h3>{conversation?.ticketTitle || ticket.title || (ticket.id ? `Chamado #${ticket.protocol || ticket.id}` : "Atendimento AcessaNet")}</h3>
        </div>
        <span className="cliente-live-chip">Atualização automática</span>
      </div>

      {error ? <InlineNotice tone="danger" title="Chat" message={error} /> : null}
      {notice ? <InlineNotice tone="success" title="Chat iniciado" message={notice} /> : null}

      <div className="cliente-chat-messages">
        {!messages.length ? <p className="cliente-muted">Nenhuma mensagem ainda.</p> : null}
        {messages.map((message) => (
          <article
            className={`cliente-message cliente-message-${message.role} ${message.pending ? "is-pending" : ""} ${message.failed ? "is-failed" : ""}`}
            key={message.clientMessageId || message.id}
          >
            <span>{message.role === "customer" ? "Você" : message.authorName || "AcessaNet"}</span>
            <p>{message.body}</p>
            <small>{message.failed ? "Falha no envio" : message.pending ? "Enviando..." : formatTime(message.createdAt)}</small>
          </article>
        ))}
      </div>

      <form className="cliente-chat-composer" onSubmit={handleSend}>
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Digite sua mensagem"
          disabled={sending}
        />
        <button type="submit" disabled={!input.trim() || sending}>
          {sending ? <Loader2 size={18} className="cliente-spin" /> : <Send size={18} />}
        </button>
      </form>
    </section>
  );
}

/**
 * Chat de atendimento que so aparece quando a AcessaNet abre a conversa. Enquanto nao houver conversa aberta por um
 * atendente, nao renderiza nada. Consulta de tempos em tempos (e ao voltar para o app, como ao tocar na notificacao).
 */
const GATE_POLL_MS = 25_000;

function AtendimentoChatGate({ contractId }) {
  const [active, setActive] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!contractId) {
      return undefined;
    }

    let cancelled = false;
    const seenKey = "acessanet:chat-visto";

    async function check() {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }

      try {
        const token = await getChatToken(contractId);
        const payload = await chatRequest("/api/customer/chat/conversations/active", token);
        const conversation = payload?.conversation || payload;
        const id = String(conversation?.id || "");
        const isOpen = Boolean(id) && conversation?.status !== "closed";

        if (cancelled) {
          return;
        }

        setActive(isOpen);

        // Primeira vez que esta conversa aparece: abre o painel sozinho para o cliente ver que o atendimento comecou.
        if (isOpen) {
          try {
            if (window.sessionStorage.getItem(seenKey) !== id) {
              window.sessionStorage.setItem(seenKey, id);
              setOpen(true);
            }
          } catch {
            // sem sessionStorage: o botao continua disponivel
          }
        } else {
          setOpen(false);
        }
      } catch {
        // Sem conversa (404), sem sessao, chat desligado ou sem rede: nada aparece.
        if (!cancelled) {
          setActive(false);
        }
      }
    }

    void check();
    const timer = window.setInterval(() => void check(), GATE_POLL_MS);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [contractId]);

  if (!active) {
    return null;
  }

  return (
    <div className="cliente-chat-gate">
      {open ? (
        <div className="cliente-chat-gate-panel" role="dialog" aria-label="Atendimento AcessaNet">
          <button className="cliente-chat-gate-close" type="button" aria-label="Minimizar o chat" onClick={() => setOpen(false)}>
            <X size={18} />
          </button>
          <CustomerChat contractId={contractId} onClosed={() => window.setTimeout(() => setActive(false), 6000)} />
        </div>
      ) : (
        <button className="cliente-chat-gate-fab" type="button" onClick={() => setOpen(true)}>
          <MessageCircle size={20} aria-hidden="true" />
          <span>Atendimento</span>
          <i className="cliente-chat-gate-dot" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function ChamadosPage({ currentTicket, loading, tickets }) {
  const activeTicket = getActiveTicket(currentTicket, tickets);
  const allTickets = dedupeTickets([activeTicket, ...(tickets || [])].filter(Boolean));

  return (
    <div className="cliente-page-stack">
      <RatingPrompt />
      {loading ? <LoadingInline label="Carregando chamados" /> : null}
      {!allTickets.length ? (
        <InlineNotice tone="success" title="Nenhum chamado encontrado" message="Aqui aparecem todos os seus chamados, abertos e encerrados." />
      ) : null}
      {allTickets.map((ticket) => (
        <TicketPanel key={ticket.id} ticket={ticket} actionTo="/cliente/atendimento" actionLabel="Abrir atendimento" />
      ))}
    </div>
  );
}

function PerfilPage({ contracts, customer, onLogout, onSelectContract, selectedContractId }) {
  const appExtras = useContext(AppExtrasContext);
  return (
    <div className="cliente-page-grid">
      <section className="cliente-panel">
        <h3>Dados cadastrais</h3>
        <InfoList
          items={[
            ["Nome", customer?.name],
            ["CPF/CNPJ", customer?.maskedCpf],
            ["Telefone", customer?.maskedPhone]
          ]}
        />
      </section>

      <section className="cliente-panel">
        <h3>Contratos</h3>
        <div className="cliente-contract-list">
          {contracts.map((contract) => (
            <button
              className={`cliente-contract-card ${contract.id === selectedContractId ? "is-selected" : ""}`}
              key={contract.id}
              type="button"
              onClick={() => onSelectContract(contract.id)}
            >
              <strong>{contract.planName}</strong>
              <span>{contract.addressLine}</span>
              <small>
                <span className={`cliente-contract-dot tone-${contractStatusTone(contract.status)}`} aria-hidden="true" />
                {contractStatusLabel(contract.status)}
              </small>
            </button>
          ))}
        </div>
        <button className="cliente-danger-action" type="button" onClick={onLogout}>
          <LogOut size={17} />
          Encerrar sessão
        </button>
      </section>

      <SecurityPasswordSection />

      {appExtras?.ProfileExtras ? <appExtras.ProfileExtras customer={customer} contracts={contracts} /> : null}
    </div>
  );
}

function SecurityPasswordSection() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setSuccess(false);

    if (newPassword !== confirmPassword) {
      setError("Nova senha e confirmação não coincidem.");
      return;
    }

    setLoading(true);
    try {
      await changePassword(currentPassword, newPassword, confirmPassword);
      setSuccess(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (caughtError) {
      setError(resolveErrorMessage(caughtError, "Não foi possível alterar a senha agora."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="cliente-panel">
      <h3>Segurança</h3>
      <form className="cliente-attendance-text-form" onSubmit={handleSubmit}>
        <div>
          <label htmlFor="perfil-current-password">Senha atual</label>
          <ClientePasswordField
            autoComplete="current-password"
            id="perfil-current-password"
            value={currentPassword}
            onChange={(event) => {
              setError("");
              setSuccess(false);
              setCurrentPassword(event.target.value);
            }}
          />
        </div>

        <div>
          <label htmlFor="perfil-new-password">Nova senha</label>
          <ClientePasswordField
            autoComplete="new-password"
            id="perfil-new-password"
            value={newPassword}
            onChange={(event) => {
              setError("");
              setSuccess(false);
              setNewPassword(event.target.value);
            }}
          />
          <small>Pelo menos 8 caracteres, com letras e números.</small>
        </div>

        <div>
          <label htmlFor="perfil-confirm-password">Confirmar nova senha</label>
          <ClientePasswordField
            autoComplete="new-password"
            id="perfil-confirm-password"
            value={confirmPassword}
            onChange={(event) => {
              setError("");
              setSuccess(false);
              setConfirmPassword(event.target.value);
            }}
          />
        </div>

        {error ? <p className="cliente-form-error">{error}</p> : null}
        {success ? <p className="cliente-form-success">Senha alterada com sucesso.</p> : null}

        <button className="cliente-primary-action" type="submit" disabled={loading}>
          {loading ? <Loader2 size={18} className="cliente-spin" /> : <KeyRound size={18} />}
          {loading ? "Alterando..." : "Alterar senha"}
        </button>
      </form>
    </section>
  );
}

/** Campo de senha com botao mostrar/ocultar para telas ja autenticadas (dentro do shell do app). Equivalente a LoginPasswordField, mas com as classes cliente-* (fora da tela de login). */
function ClientePasswordField({ autoComplete, id, onChange, value }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="cliente-password-field">
      <input
        autoComplete={autoComplete}
        id={id}
        placeholder="••••••••"
        type={visible ? "text" : "password"}
        value={value}
        onChange={onChange}
      />
      <button
        aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
        className="cliente-password-toggle"
        type="button"
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}

/** Troca de senha do Wi-Fi/roteador nao tem visita: nao pede a localizacao da casa. */
function isRouterPasswordTicket(ticket) {
  return /troca\s+(de\s+)?senha|senha\s+d[oa]\s+(roteador|wi-?\s?fi)/i.test(String(ticket?.title ?? ""));
}

function TicketPanel({ actionLabel, actionTo, ticket }) {
  const isClosed = ticket.statusInterno === "closed";

  return (
    <section className="cliente-panel cliente-ticket-panel">
      <div className="cliente-panel-head">
        <Ticket size={22} />
        <div>
          <span>Chamado #{ticket.protocol || ticket.id}</span>
          <h3>{ticket.title || "Atendimento"}</h3>
        </div>
      </div>
      {isTicketFinished(ticket) ? null : <AppointmentNotice appointment={ticket.appointment} />}
      {/* O aplicativo Android não pede a localização da casa; só o site. */}
      {!isNativeApp() && !isTicketFinished(ticket) && ticket.protocol && !isRouterPasswordTicket(ticket) ? <VisitLocationCard ticket={ticket} /> : null}
      {isClosed ? <InlineNotice tone="success" title="Atendimento realizado com sucesso!" /> : null}
      <InfoList
        items={[
          ["Status", ticketStatusLabel(ticket.status, ticket.statusInterno)],
          ["Contrato", ticket.contractId],
          ["Aberto em", formatTicketOpenedAt(ticket.createdAt || ticket.openedAt)],
          formatAppointmentSchedule(ticket.appointment)
            ? ["Agendado", formatAppointmentSchedule(ticket.appointment)]
            : ["Atualizado em", formatDateTime(ticket.updatedAt)],
          ...(!isClosed && ticket.preferredPeriod ? [["Horário preferencial", ticket.preferredPeriod]] : [])
        ]}
      />
      {actionTo && !isClosed ? (
        <Link className="cliente-soft-action cliente-soft-action-link" to={actionTo}>
          {actionLabel || "Ver atendimento"}
          <ArrowRight size={17} />
        </Link>
      ) : null}
    </section>
  );
}

function AppointmentNotice({ appointment, compact = false }) {
  const schedule = formatAppointmentSchedule(appointment);

  if (!schedule) {
    return null;
  }

  return (
    <div className={`cliente-appointment-notice ${compact ? "is-compact" : ""}`}>
      <span className="cliente-appointment-icon">
        <CalendarClock size={compact ? 17 : 19} />
      </span>
      <div>
        <small>Visita técnica agendada</small>
        <strong>{schedule}</strong>
      </div>
    </div>
  );
}

function InfoList({ items }) {
  return (
    <dl className="cliente-info-list">
      {items
        .filter(([, value]) => value !== undefined && value !== null && value !== "")
        .map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  );
}

function InlineNotice({ message, title, tone = "info" }) {
  const Icon = tone === "danger" ? AlertCircle : tone === "success" ? CheckCircle2 : CalendarClock;
  return (
    <section className={`cliente-notice tone-${tone}`}>
      <Icon size={20} />
      <div>
        <strong>{title}</strong>
        {message ? <p>{message}</p> : null}
      </div>
    </section>
  );
}

function LoadingInline({ label }) {
  return (
    <div className="cliente-loading-inline">
      <Loader2 size={20} className="cliente-spin" />
      <span>{label}</span>
    </div>
  );
}

function ClienteLoadingScreen() {
  return (
    <main className="login login-loading">
      <img src={logo} alt="AcessaNet" className="login-loading-logo" />
      <LoadingInline label="Carregando Área do Cliente" />
    </main>
  );
}

const pageTitles = {
  inicio: { eyebrow: "Resumo", title: "Início" },
  internet: { eyebrow: "Minha conexão", title: "Internet" },
  faturas: { eyebrow: "Financeiro", title: "Faturas" },
  plano: { eyebrow: "Assinatura", title: "Meu plano" },
  atendimento: {
    eyebrow: "Suporte",
    title: "Atendimento",
    description: "Estamos aqui para ajudar. Abra seu atendimento de forma rápida e descomplicada."
  },
  chamados: { eyebrow: "Histórico", title: "Chamados" },
  assinaturas: { eyebrow: "Contratos", title: "Assinaturas" },
  perfil: { eyebrow: "Conta", title: "Perfil" }
};

function orderAttendanceCategories(categories = []) {
  const knownOrder = new Map(attendanceCategoryOrder.map((id, index) => [id, index]));

  return categories.filter((category) => !isFinancialAttendanceCategory(category.id)).sort((left, right) => {
    const leftOrder = knownOrder.has(left.id) ? knownOrder.get(left.id) : Number.MAX_SAFE_INTEGER;
    const rightOrder = knownOrder.has(right.id) ? knownOrder.get(right.id) : Number.MAX_SAFE_INTEGER;

    if (leftOrder !== rightOrder) return leftOrder - rightOrder;
    return String(left.title || "").localeCompare(String(right.title || ""), "pt-BR");
  });
}

function resolveFinancialAttendanceCategories(categories = []) {
  const categoriesById = new Map(categories.map((category) => [category.id, category]));

  return financialAttendanceCategories.map((fallbackCategory) => ({
    ...categoriesById.get(fallbackCategory.id),
    ...fallbackCategory
  }));
}

function isFinancialAttendanceCategory(categoryId) {
  return financialAttendanceCategoryIds.has(categoryId);
}

function createFinancialFallbackDiagnosis(categoryId) {
  const category = financialAttendanceCategories.find((item) => item.id === categoryId);

  if (!category) {
    return null;
  }

  return {
    state: "BLOCKED",
    canOpenTicket: false,
    customerMessage: `${category.title} selecionado. Esse assunto financeiro será direcionado pelo atendimento AcessaNet.`
  };
}

const financialAttendanceWhatsappMessages = {
  billing_second_copy: "Olá! Preciso da 2ª via de um boleto.",
  billing_dispute: "Olá! Gostaria de contestar uma cobrança."
};

/** Mesmo numero usado no restante do site (rodape, chatbot, planos). */
function getFinancialAttendanceWhatsappUrl(categoryId, contract) {
  const baseMessage = financialAttendanceWhatsappMessages[categoryId];
  if (!baseMessage) {
    return undefined;
  }

  const message = contract?.id ? `${baseMessage} Contrato: ${contract.id}` : baseMessage;
  return `https://wa.me/5508004445799?text=${encodeURIComponent(message)}`;
}

/** Mesmo numero usado no restante do site (rodape, chatbot, planos). */
function getPlanUpgradeWhatsappUrl(contract) {
  const planLabel = contract?.planName ? ` do plano ${contract.planName}` : "";
  const contractLabel = contract?.id ? ` Contrato: ${contract.id}.` : "";
  const message = `Olá! Sou assinante${planLabel} e quero fazer upgrade para o plano 800 Mega.${contractLabel}`;
  return `https://wa.me/5508004445799?text=${encodeURIComponent(message)}`;
}

function issueMeta(category) {
  return attendanceIssueVisuals[category?.id] || {
    icon: LifeBuoy,
    tone: "slate",
    tip: "Escolha o problema para ver uma dica rápida antes de abrir o atendimento."
  };
}

function getAttendanceStep({ chatTicket, diagnosis, selectedCategoryId }) {
  if (chatTicket) return 3;
  if (!selectedCategoryId) return 1;
  if (diagnosis?.state === "SUMMARY" || diagnosis?.state === "BLOCKED") return 3;
  return 2;
}

function attendanceStepTitle(step, diagnosis) {
  if (step === 1) return "Escolha o problema";
  if (step === 2) return "Conte mais detalhes";
  if (diagnosis?.state === "BLOCKED") return "Não foi possível abrir agora";
  return "Revise seu atendimento";
}

function attendanceStepDescription(step, diagnosis) {
  if (step === 1) {
    return "Selecione abaixo o que melhor descreve o seu problema para que possamos te ajudar mais rápido.";
  }

  if (step === 2) {
    return "Responda as perguntas da triagem para direcionarmos o atendimento corretamente.";
  }

  if (diagnosis?.state === "BLOCKED") {
    return "A triagem encontrou uma orientação antes de abrir um novo atendimento.";
  }

  return "Confira as informações e confirme para abrir o atendimento com a equipe AcessaNet.";
}

function getLatestTicket(tickets = [], contractId) {
  return [...tickets]
    .filter((ticket) => !contractId || ticket.contractId === contractId)
    .sort((left, right) => {
      const leftDate = new Date(left.updatedAt || left.createdAt || left.openedAt || 0).getTime();
      const rightDate = new Date(right.updatedAt || right.createdAt || right.openedAt || 0).getTime();
      return rightDate - leftDate;
    })[0];
}

// Chamado encerrado, concluído ou cancelado não tem mais visita pendente.
function isTicketFinished(ticket) {
  return ticket?.statusInterno === "closed" || ticket?.status === "RESOLVED" || ticket?.status === "CANCELED";
}

function ticketStatusTone(status, internalStatus) {
  if (internalStatus === "closed" || status === "RESOLVED") return "green";
  if (status === "CANCELED") return "red";
  if (status === "WAITING_CUSTOMER" || status === "SCHEDULING" || status === "SCHEDULED") return "amber";
  return "blue";
}

function latestTicketDescription(ticket) {
  if (!ticket) return "";
  const label = ticketStatusLabel(ticket.status, ticket.statusInterno).toLowerCase();
  if (ticket.statusInterno === "closed" || ticket.status === "RESOLVED") return "Atendimento realizado com sucesso!";
  if (ticket.status === "WAITING_CUSTOMER") return "Seu atendimento está aguardando uma resposta.";
  return `Seu atendimento está ${label}.`;
}

function getPageKey(pathname) {
  const [, first, second] = pathname.split("/");
  if (first !== "cliente") return "inicio";
  return second || "inicio";
}

async function settle(promise) {
  try {
    return { ok: true, data: await promise };
  } catch (error) {
    return { ok: false, error };
  }
}

function resolveErrorMessage(error, fallback) {
  if (error instanceof ClienteApiError) {
    return error.message;
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}

function firstName(name) {
  return String(name || "cliente").trim().split(/\s+/)[0] || "cliente";
}

function formatDate(value) {
  if (!value) return undefined;
  const dateOnly = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    return `${dateOnly[3]}/${dateOnly[2]}/${dateOnly[1]}`;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return new Intl.DateTimeFormat("pt-BR").format(date);
}

function formatBrazilianPhone(value) {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    digits = digits.slice(2);
  }
  digits = digits.slice(0, 11);

  if (digits.length <= 2) return digits ? `(${digits}` : "";
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function isValidBrazilianPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length === 10 || digits.length === 11;
}

// Turno da visita: sempre a partir da hora que a equipe agendou no SGP (nunca da preferência do cliente, que
// aparece à parte como "Horário preferencial"). Mesma regra do push (server/src/support/preferredPeriod.ts).
function shiftFromTime(start) {
  if (!start || start === "00:00") return "";
  const hour = Number(start.slice(0, 2));
  if (hour < 12) return "Manhã";
  if (hour < 18) return "Tarde";
  return "Noite";
}

function formatAppointmentSchedule(appointment) {
  const date = appointment?.date ? formatDate(appointment.date) : "";
  if (!date) return undefined;
  const shift = shiftFromTime(formatClockTime(appointment.windowStart));
  return shift ? `${date} · Horário agendado: ${shift}` : `${date} · Horário a confirmar`;
}

function formatClockTime(value) {
  if (!value) return "";
  const match = String(value).match(/(?:^|T)(\d{1,2}):(\d{2})/);
  if (!match) return "";
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

/** Abertura do chamado: sem hora conhecida o SGP vem como 00:00 -- mostra só a data em vez de "00:00". */
function formatTicketOpenedAt(value) {
  if (typeof value === "string" && /T00:00(:00)?$/.test(value)) return formatDate(value.slice(0, 10));
  return formatDateTime(value);
}

function formatDateTime(value) {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short"
  }).format(date);
}

function formatTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

/**
 * Contrato cancelado/suspenso nunca deve aparecer como "offline": o
 * equipamento de um contrato encerrado costuma mesmo estar desligado/sem
 * sinal no SGP, mas isso nao e uma FALHA -- e o esperado. Mostrar "Internet
 * Offline" nesse caso da a impressao de problema tecnico onde nao ha
 * nenhum servico ativo pra falhar.
 */
function isServiceEnded(contract) {
  return contract?.status === "CANCELED" || contract?.status === "SUSPENDED";
}

function connectionLabel(connection, contract) {
  if (!connection) return "Indisponível";
  if (isOfflineConnection(connection, contract)) return "Offline";
  if (connection.health === "NORMAL") return "Online";
  if (connection.health === "WARNING") return "Atenção";
  if (connection.health === "CRITICAL") return "Instável";
  // UNKNOWN (sem diagnóstico técnico recente) é deliberadamente diferente de
  // "Indisponível" (falha ao carregar) -- aqui os dados carregaram normalmente,
  // só não há sinal confiável pra dizer online/offline agora. Nunca mostrar
  // "Online" nesse caso só porque o contrato está ativo.
  if (connection.health === "UNKNOWN") return "Não confirmado";
  return "Não informado";
}

function connectionDetail(connection, contract) {
  if (!connection) return "Dados de conexão não carregados";
  if (connection.knownIncident) return "Há um incidente conhecido na região";
  if (connection.onu === "OFFLINE" || connection.pppoe === "OFFLINE") return "Equipamento ou autenticação offline";
  if (connection.health === "NORMAL") return "Serviço operando normalmente";
  if (connection.health === "UNKNOWN") {
    return "Não foi possível confirmar o status técnico agora. Isso não significa que a conexão esteja com problema.";
  }
  return "Verifique os detalhes técnicos";
}

function connectionTone(connection) {
  if (!connection) return "blue";
  if (connection.health === "NORMAL") return "green";
  if (connection.health === "CRITICAL") return "red";
  if (connection.health === "UNKNOWN") return "slate";
  return "amber";
}

function billingValue(billing) {
  if (!billing) return "Indisponível";
  if (billing.amountOpen !== undefined) return formatCurrency(billing.amountOpen) || "Indisponível";
  return billingStatusLabel(billing.status);
}

function billingDetail(billing) {
  if (!billing) return "Resumo financeiro não carregado";
  if (billing.nextDueDate) return `Vence em ${formatDate(billing.nextDueDate)}`;
  if (billing.dueDay) return `Vencimento todo dia ${billing.dueDay}`;
  return billingStatusLabel(billing.status);
}

function billingTone(billing) {
  if (billing?.status === "PAID") return "green";
  if (billing?.status === "OVERDUE") return "red";
  if (billing?.status === "OPEN") return "amber";
  return "blue";
}

function isOfflineConnection(connection, contract) {
  if (isServiceEnded(contract)) {
    return false;
  }

  return Boolean(
    connection &&
      (connection.onu === "OFFLINE" ||
        connection.pon === "OFFLINE" ||
        connection.pppoe === "OFFLINE" ||
        connection.opticalSignal === "LOS")
  );
}

function billingStatusLabel(status) {
  const labels = {
    OPEN: "Em aberto",
    PAID: "Pago",
    OVERDUE: "Em atraso",
    UNKNOWN: "Não informado"
  };
  return labels[status] || "Não informado";
}

function invoiceStatusLabel(status) {
  const labels = {
    OPEN: "EM ABERTO",
    OVERDUE: "VENCIDA",
    PAID: "PAGA"
  };
  return labels[status] || "NÃO INFORMADO";
}

function invoiceStatusTone(status) {
  if (status === "PAID") return "green";
  if (status === "OVERDUE") return "red";
  return "amber";
}

function invoiceLateNotice(invoice) {
  const daysLate = Number(invoice?.daysLate);
  if (invoice?.status !== "OVERDUE" || !Number.isFinite(daysLate) || daysLate < 5) {
    return undefined;
  }

  if (daysLate >= 15) {
    return {
      tone: "red",
      message: "SUSPENSÃO POR CONTA DE ATRASO DE PAGAMENTO"
    };
  }

  return {
    tone: "amber",
    message: "REDUÇÃO DE INTERNET POR CONTA DE ATRASO DE PAGAMENTO"
  };
}

function invoiceEmptyTitle(status) {
  if (status === "PAID") return "Nenhuma fatura paga";
  if (status === "OVERDUE") return "Nenhuma fatura vencida";
  return "Nenhuma fatura em aberto";
}

function invoiceEmptyDescription(status) {
  if (status === "PAID") return "Os pagamentos confirmados pelo SGP aparecerão aqui.";
  if (status === "OVERDUE") return "Não há cobranças vencidas para este contrato.";
  return "Não há cobranças aguardando pagamento para este contrato.";
}

function invoiceListSummary(groupedInvoices) {
  const overdueCount = groupedInvoices.OVERDUE.length;
  const openCount = groupedInvoices.OPEN.length;

  if (overdueCount > 0 && openCount > 0) {
    return `${overdueCount} ${overdueCount === 1 ? "fatura vencida" : "faturas vencidas"} e ${openCount} em aberto`;
  }
  if (overdueCount > 0) {
    return `${overdueCount} ${overdueCount === 1 ? "fatura vencida" : "faturas vencidas"}`;
  }
  if (openCount > 0) {
    return `${openCount} ${openCount === 1 ? "fatura em aberto" : "faturas em aberto"}`;
  }
  return "Nenhuma fatura em aberto";
}

async function copyToClipboard(value) {
  const text = String(value || "").trim();
  if (!text) return false;

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // The fallback below also works when Clipboard API is blocked on local HTTP.
  }

  const input = document.createElement("textarea");
  input.value = text;
  input.setAttribute("readonly", "");
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.appendChild(input);
  input.select();

  try {
    return document.execCommand("copy");
  } finally {
    document.body.removeChild(input);
  }
}

function contractStatusLabel(status) {
  const labels = {
    ACTIVE: "Ativo",
    SUSPENDED: "Suspenso",
    CANCELED: "Cancelado",
    UNKNOWN: "Não informado"
  };
  return labels[status] || "Não informado";
}

function technicalLabel(status) {
  const labels = {
    ONLINE: "Online",
    OFFLINE: "Offline",
    DEGRADED: "Degradado",
    UNKNOWN: "Não informado"
  };
  return labels[status] || "Não informado";
}

function opticalLabel(status) {
  const labels = {
    NORMAL: "Normal",
    WEAK: "Fraco",
    LOS: "LOS",
    UNKNOWN: "Não informado"
  };
  return labels[status] || "Não informado";
}

/**
 * Transparência sobre de onde ONU/PON/PPPoE vieram. OLT_EQUIPMENT é leitura
 * em tempo real do equipamento; as demais fontes nunca são telemetria ao
 * vivo (o SGP não expõe isso, só texto de chamado). Ver ConnectionStatusSource
 * no backend (types.ts).
 */
function statusSourceLabel(source) {
  const labels = {
    OLT_EQUIPMENT: "Leitura em tempo real do equipamento",
    SGP_TICKET_DIAGNOSIS: "Último chamado técnico com diagnóstico",
    CONTRACT_STATUS: "Situação administrativa do contrato",
    NO_EVIDENCE: "Sem diagnóstico técnico recente disponível"
  };
  return labels[source] || "Não informado";
}

function ticketStatusLabel(status, internalStatus) {
  const internalLabels = {
    open: "Aberto",
    scheduled: "Agendado",
    in_progress: "Em atendimento",
    closed: "Encerrado"
  };
  const labels = {
    RECEIVED: "Recebido",
    ANALYZING: "Em análise",
    WAITING_CUSTOMER: "Aguardando cliente",
    FORWARDED: "Encaminhado",
    SCHEDULING: "Em agendamento",
    SCHEDULED: "Visita agendada",
    TECH_ON_THE_WAY: "Técnico a caminho",
    IN_PROGRESS: "Em atendimento",
    RESOLVED: "Concluído",
    CANCELED: "Cancelado"
  };

  return internalLabels[internalStatus] || labels[status] || status || "Não informado";
}

function normalizeTicketVisit(ticket, fallbackContractId) {
  if (!ticket) return null;
  const source = ticket.ticket || ticket;
  return {
    id: String(source.id || source.protocol || ""),
    protocol: source.protocol,
    contractId: source.contractId || fallbackContractId,
    status: source.status,
    statusInterno: source.statusInterno,
    title: source.title || "Atendimento",
    createdAt: source.createdAt || source.openedAt,
    updatedAt: source.updatedAt,
    appointment: source.appointment,
    preferredPeriod: source.preferredPeriod
  };
}

function getActiveTicket(currentTicket, tickets = [], contractId) {
  const current = normalizeTicketVisit(currentTicket, contractId);
  if (currentTicket?.active && current && (!contractId || current.contractId === contractId)) {
    const matchingTicket = tickets.find(
      (ticket) => ticket.id === current.id || (ticket.protocol && ticket.protocol === current.protocol)
    );
    const richerAppointment = appointmentScore(matchingTicket?.appointment) > appointmentScore(current.appointment)
      ? matchingTicket.appointment
      : current.appointment;

    return {
      ...matchingTicket,
      ...current,
      appointment: richerAppointment
    };
  }

  return tickets.find((ticket) => {
    if (contractId && ticket.contractId !== contractId) return false;
    return ticket.statusInterno !== "closed" && ticket.status !== "RESOLVED" && ticket.status !== "CANCELED";
  });
}

function appointmentScore(appointment) {
  if (!appointment?.date) return 0;
  if (appointment.windowStart && appointment.windowEnd) return 3;
  if (appointment.windowStart) return 2;
  return 1;
}

function dedupeTickets(tickets) {
  const map = new Map();
  tickets.forEach((ticket) => {
    if (ticket?.id) map.set(ticket.id, ticket);
  });
  return [...map.values()];
}

function normalizeConversation(input, ticket) {
  const now = new Date().toISOString();
  return {
    id: String(input?.id || input?.conversationId || input?.conversation_id || ""),
    ticketId: String(input?.ticketId || input?.ticket_id || ticket?.id || ""),
    ticketTitle: input?.ticketTitle || input?.ticket_title || ticket?.title,
    status: input?.status || "open",
    createdAt: input?.createdAt || input?.created_at || now,
    updatedAt: input?.updatedAt || input?.updated_at || now
  };
}

function extractMessageArray(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.messages)) return payload.messages;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
}

function normalizeChatMessage(input, fallbackConversationId) {
  const source = input?.message && typeof input.message === "object" ? input.message : input;
  const role = source?.role || source?.authorRole || source?.author_role || source?.senderType || source?.sender_type;
  return {
    id: String(source?.id || source?.messageId || source?.message_id || source?.clientMessageId || source?.client_message_id || createClientMessageId()),
    conversationId: String(source?.conversationId || source?.conversation_id || fallbackConversationId),
    clientMessageId: source?.clientMessageId || source?.client_message_id,
    role: role === "customer" || role === "agent" || role === "system" ? role : "system",
    authorName: source?.authorName || source?.author_name || source?.senderName || source?.sender_name,
    body: String(source?.body || source?.message || source?.text || ""),
    createdAt: source?.createdAt || source?.created_at || new Date().toISOString(),
    pending: Boolean(source?.pending)
  };
}

function mergeChatMessages(current, incoming) {
  const map = new Map();

  [...current, ...incoming].forEach((message) => {
    const key = message.clientMessageId || message.id;
    map.set(key, { ...(map.get(key) || {}), ...message });
  });

  return [...map.values()].sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime());
}
