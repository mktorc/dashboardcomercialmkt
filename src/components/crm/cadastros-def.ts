import {
  CalendarDays,
  Clock,
  Contact,
  FileText,
  ListChecks,
  MessageSquareReply,
  Plug,
  Shield,
  Smartphone,
  Star,
  Tag,
  UserPlus,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";

export type Grupo = "Cadastros" | "Atendimento" | "Vendas";

export type DefCadastro = {
  tipo: string;
  titulo: string;
  descricao: string;
  grupo: Grupo;
  icone: LucideIcon;
  /** Rota própria (Horário, Pipelines); sem ela, usa a lista genérica. */
  rota?: string;
  rotuloNome?: string;
  rotuloTexto?: string;
  textoLongo?: boolean;
  cor?: boolean;
  copiar?: boolean;
  /** Configura o motor de conversa do ClickMassa: aqui ainda só registra. */
  soNoClickMassa?: boolean;
};

export const AVISO_CLICKMASSA =
  "Vale no ClickMassa; passa a valer aqui quando o WhatsApp migrar para o CRM.";

export const CADASTROS: DefCadastro[] = [
  {
    tipo: "canais",
    titulo: "Canais",
    descricao: "Gerenciar canais de atendimento",
    grupo: "Cadastros",
    icone: Smartphone,
    rotuloTexto: "Tipo",
    soNoClickMassa: true,
  },
  {
    tipo: "departamentos",
    titulo: "Departamento",
    descricao: "Cadastro de departamentos",
    grupo: "Cadastros",
    icone: Workflow,
    soNoClickMassa: true,
  },
  {
    tipo: "perfis",
    titulo: "Perfil",
    descricao: "Cadastro de perfil",
    grupo: "Cadastros",
    icone: Shield,
    soNoClickMassa: true,
  },
  {
    tipo: "usuarios",
    titulo: "Usuários",
    descricao: "Cadastrar usuários",
    grupo: "Cadastros",
    icone: Users,
    rotuloTexto: "E-mail",
  },
  {
    tipo: "campos",
    titulo: "Campos Customizados",
    descricao: "Cadastro de campos customizados",
    grupo: "Cadastros",
    icone: ListChecks,
    rotuloNome: "Campo",
    rotuloTexto: "Tipo",
  },
  {
    tipo: "horario",
    titulo: "Horário de Atendimento",
    descricao: "Definir horário de atendimento",
    grupo: "Cadastros",
    icone: Clock,
    rota: "/crm/configuracoes/horario",
    soNoClickMassa: true,
  },
  {
    tipo: "feriados",
    titulo: "Feriados",
    descricao: "Definir feriados",
    grupo: "Cadastros",
    icone: CalendarDays,
    rotuloTexto: "Data (AAAA-MM-DD)",
    soNoClickMassa: true,
  },
  {
    tipo: "avaliacao",
    titulo: "Avaliação",
    descricao: "Cadastro de avaliação",
    grupo: "Cadastros",
    icone: Star,
    rotuloNome: "Pergunta",
    rotuloTexto: "Tipo",
    soNoClickMassa: true,
  },
  {
    tipo: "mensagens",
    titulo: "Mensagens Rápidas",
    descricao: "Configurar as mensagens rápidas",
    grupo: "Atendimento",
    icone: MessageSquareReply,
    rotuloNome: "Atalho",
    rotuloTexto: "Mensagem",
    textoLongo: true,
    copiar: true,
  },
  {
    tipo: "motivos",
    titulo: "Motivos de Fechamento",
    descricao: "Configurar os motivos de fechamento",
    grupo: "Atendimento",
    icone: FileText,
    rotuloNome: "Motivo",
    rotuloTexto: "Mensagem de despedida",
    textoLongo: true,
  },
  {
    tipo: "etiquetas",
    titulo: "Etiquetas",
    descricao: "Configurar as etiquetas",
    grupo: "Atendimento",
    icone: Tag,
    rotuloNome: "Etiqueta",
    cor: true,
  },
  {
    tipo: "plugins",
    titulo: "Plug-in",
    descricao: "Configurar os plug-ins",
    grupo: "Atendimento",
    icone: Plug,
    rotuloTexto: "URL",
    soNoClickMassa: true,
  },
  {
    tipo: "origens",
    titulo: "Origens do Lead",
    descricao: "Origens de chegada dos leads",
    grupo: "Vendas",
    icone: UserPlus,
    rotuloNome: "Origem",
  },
  {
    tipo: "status-cliente",
    titulo: "Status Cliente",
    descricao: "Configurar os status para leads",
    grupo: "Vendas",
    icone: Contact,
    cor: true,
  },
];

export const defDe = (tipo: string) => CADASTROS.find((c) => c.tipo === tipo);
