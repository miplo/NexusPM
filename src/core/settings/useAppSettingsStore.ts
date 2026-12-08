import { create } from "zustand";

export type ColorTemplateId = "gray" | "violet" | "orange" | "red" | "blue" | "green";

export interface ColorTemplateOption {
  id: ColorTemplateId;
  labelKey: string;
  descriptionKey: string;
  swatches: {
    bg: string;
    surface: string;
    accent: string;
    accentSoft: string;
    border: string;
  };
}

export const COLOR_TEMPLATES: ColorTemplateOption[] = [
  {
    id: "gray",
    labelKey: "appSettings.colors.templates.gray.name",
    descriptionKey: "appSettings.colors.templates.gray.desc",
    swatches: {
      bg: "#f8fafc",
      surface: "#ffffff",
      accent: "#4f46e5",
      accentSoft: "#eef2ff",
      border: "#cbd5e1",
    },
  },
  {
    id: "violet",
    labelKey: "appSettings.colors.templates.violet.name",
    descriptionKey: "appSettings.colors.templates.violet.desc",
    swatches: {
      bg: "#faf8ff",
      surface: "#ffffff",
      accent: "#7c3aed",
      accentSoft: "#f3e8ff",
      border: "#ddd6fe",
    },
  },
  {
    id: "orange",
    labelKey: "appSettings.colors.templates.orange.name",
    descriptionKey: "appSettings.colors.templates.orange.desc",
    swatches: {
      bg: "#fffaf5",
      surface: "#ffffff",
      accent: "#ea580c",
      accentSoft: "#ffedd5",
      border: "#fed7aa",
    },
  },
  {
    id: "red",
    labelKey: "appSettings.colors.templates.red.name",
    descriptionKey: "appSettings.colors.templates.red.desc",
    swatches: {
      bg: "#fff8f8",
      surface: "#ffffff",
      accent: "#dc2626",
      accentSoft: "#fee2e2",
      border: "#fecaca",
    },
  },
  {
    id: "blue",
    labelKey: "appSettings.colors.templates.blue.name",
    descriptionKey: "appSettings.colors.templates.blue.desc",
    swatches: {
      bg: "#f5f9ff",
      surface: "#ffffff",
      accent: "#2563eb",
      accentSoft: "#dbeafe",
      border: "#bfdbfe",
    },
  },
  {
    id: "green",
    labelKey: "appSettings.colors.templates.green.name",
    descriptionKey: "appSettings.colors.templates.green.desc",
    swatches: {
      bg: "#f4fbf7",
      surface: "#ffffff",
      accent: "#059669",
      accentSoft: "#d1fae5",
      border: "#a7f3d0",
    },
  },
];

export interface OrganizationInfo {
  companyName: string;
  legalForm: string;
  siret: string;
  vatNumber: string;
  address: string;
  postalCode: string;
  city: string;
  country: string;
  phone: string;
  email: string;
  website: string;
  managerName: string;
  managerTitle: string;
  dpoContact: string;
  itSupportEmail: string;
  itSupportPhone: string;
  legalNotice: string;
}

export const DEFAULT_ORGANIZATION_INFO: OrganizationInfo = {
  companyName: "",
  legalForm: "",
  siret: "",
  vatNumber: "",
  address: "",
  postalCode: "",
  city: "",
  country: "France",
  phone: "",
  email: "",
  website: "",
  managerName: "",
  managerTitle: "",
  dpoContact: "",
  itSupportEmail: "",
  itSupportPhone: "",
  legalNotice: "",
};

/** Jours ouvrés par défaut : Lundi (1) à Vendredi (5) selon Date.getDay(). */
export const DEFAULT_WORKING_DAYS: number[] = [1, 2, 3, 4, 5];

const STORAGE_KEY = "nexuspm.appSettings.v1";
const VALID_TEMPLATES = new Set<string>(COLOR_TEMPLATES.map((t) => t.id));

interface PersistedAppSettings {
  workingDays: number[];
  colorTemplate: ColorTemplateId;
  organization: OrganizationInfo;
  spaceOrder: string[];
  projectOrderByScope: Record<string, string[]>;
}

/**
 * Trie un tableau selon un ordre personnalisé d'identifiants mémorisé,
 * tout en conservant les nouveaux éléments non encore classés à la fin.
 */
export function applyCustomOrder<T>(
  items: T[],
  getId: (item: T) => string,
  order: string[] | undefined,
): T[] {
  if (!order || order.length === 0) return items;
  const rank = new Map<string, number>();
  order.forEach((id, idx) => rank.set(id, idx));
  return [...items].sort((a, b) => {
    const ra = rank.get(getId(a));
    const rb = rank.get(getId(b));
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return 0;
  });
}

function safeLocalStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    const ls = window.localStorage;
    if (ls && typeof ls.getItem === "function" && typeof ls.setItem === "function") {
      return ls;
    }
  } catch {
    return null;
  }
  return null;
}

export function applyColorTemplate(template: ColorTemplateId): void {
  if (typeof document === "undefined") return;
  if (template === "gray") {
    document.documentElement.removeAttribute("data-color-template");
  } else {
    document.documentElement.setAttribute("data-color-template", template);
  }
}

function readStoredSettings(): PersistedAppSettings {
  const fallback: PersistedAppSettings = {
    workingDays: [...DEFAULT_WORKING_DAYS],
    colorTemplate: "gray",
    organization: { ...DEFAULT_ORGANIZATION_INFO },
    spaceOrder: [],
    projectOrderByScope: {},
  };
  try {
    const raw = safeLocalStorage()?.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedAppSettings>;
    const workingDays = Array.isArray(parsed.workingDays)
      ? Array.from(
          new Set(
            parsed.workingDays.filter(
              (d): d is number => typeof d === "number" && Number.isInteger(d) && d >= 0 && d <= 6,
            ),
          ),
        ).sort((a, b) => a - b)
      : [...DEFAULT_WORKING_DAYS];

    const colorTemplate: ColorTemplateId =
      typeof parsed.colorTemplate === "string" && VALID_TEMPLATES.has(parsed.colorTemplate)
        ? (parsed.colorTemplate as ColorTemplateId)
        : "gray";

    const organization: OrganizationInfo = {
      ...DEFAULT_ORGANIZATION_INFO,
      ...(parsed.organization && typeof parsed.organization === "object"
        ? parsed.organization
        : {}),
    };

    const spaceOrder = Array.isArray(parsed.spaceOrder)
      ? parsed.spaceOrder.filter((id): id is string => typeof id === "string")
      : [];

    const projectOrderByScope: Record<string, string[]> = {};
    if (parsed.projectOrderByScope && typeof parsed.projectOrderByScope === "object") {
      for (const [k, v] of Object.entries(parsed.projectOrderByScope)) {
        if (Array.isArray(v)) {
          projectOrderByScope[k] = v.filter((id): id is string => typeof id === "string");
        }
      }
    }

    return { workingDays, colorTemplate, organization, spaceOrder, projectOrderByScope };
  } catch {
    return fallback;
  }
}

function persistSettings(settings: PersistedAppSettings): void {
  try {
    safeLocalStorage()?.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

interface AppSettingsState {
  workingDays: number[];
  colorTemplate: ColorTemplateId;
  organization: OrganizationInfo;
  spaceOrder: string[];
  projectOrderByScope: Record<string, string[]>;
  initSettings: () => void;
  toggleWorkingDay: (dayOfWeek: number) => void;
  setWorkingDays: (days: number[]) => void;
  setColorTemplate: (template: ColorTemplateId) => void;
  setOrganization: (org: OrganizationInfo) => void;
  setSpaceOrder: (ids: string[]) => void;
  setProjectOrder: (scopeKey: string, ids: string[]) => void;
}

const initial = readStoredSettings();

export const useAppSettingsStore = create<AppSettingsState>((set, get) => ({
  workingDays: initial.workingDays,
  colorTemplate: initial.colorTemplate,
  organization: initial.organization,
  spaceOrder: initial.spaceOrder,
  projectOrderByScope: initial.projectOrderByScope,

  initSettings: () => {
    const fresh = readStoredSettings();
    applyColorTemplate(fresh.colorTemplate);
    set(fresh);
  },

  toggleWorkingDay: (dayOfWeek) => {
    const current = get().workingDays;
    const exists = current.includes(dayOfWeek);
    const next = exists
      ? current.filter((d) => d !== dayOfWeek)
      : [...current, dayOfWeek].sort((a, b) => a - b);
    const state: PersistedAppSettings = {
      workingDays: next,
      colorTemplate: get().colorTemplate,
      organization: get().organization,
      spaceOrder: get().spaceOrder,
      projectOrderByScope: get().projectOrderByScope,
    };
    persistSettings(state);
    set({ workingDays: next });
  },

  setWorkingDays: (days) => {
    const cleaned = Array.from(
      new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)),
    ).sort((a, b) => a - b);
    const state: PersistedAppSettings = {
      workingDays: cleaned,
      colorTemplate: get().colorTemplate,
      organization: get().organization,
      spaceOrder: get().spaceOrder,
      projectOrderByScope: get().projectOrderByScope,
    };
    persistSettings(state);
    set({ workingDays: cleaned });
  },

  setColorTemplate: (template) => {
    applyColorTemplate(template);
    const state: PersistedAppSettings = {
      workingDays: get().workingDays,
      colorTemplate: template,
      organization: get().organization,
      spaceOrder: get().spaceOrder,
      projectOrderByScope: get().projectOrderByScope,
    };
    persistSettings(state);
    set({ colorTemplate: template });
  },

  setOrganization: (organization) => {
    const state: PersistedAppSettings = {
      workingDays: get().workingDays,
      colorTemplate: get().colorTemplate,
      organization,
      spaceOrder: get().spaceOrder,
      projectOrderByScope: get().projectOrderByScope,
    };
    persistSettings(state);
    set({ organization });
  },

  setSpaceOrder: (spaceOrder) => {
    const state: PersistedAppSettings = {
      workingDays: get().workingDays,
      colorTemplate: get().colorTemplate,
      organization: get().organization,
      spaceOrder,
      projectOrderByScope: get().projectOrderByScope,
    };
    persistSettings(state);
    set({ spaceOrder });
  },

  setProjectOrder: (scopeKey, ids) => {
    const projectOrderByScope = {
      ...get().projectOrderByScope,
      [scopeKey]: ids,
    };
    const state: PersistedAppSettings = {
      workingDays: get().workingDays,
      colorTemplate: get().colorTemplate,
      organization: get().organization,
      spaceOrder: get().spaceOrder,
      projectOrderByScope,
    };
    persistSettings(state);
    set({ projectOrderByScope });
  },
}));
